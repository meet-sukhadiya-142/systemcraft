import {
  type CancelJobResponse,
  type Job,
  type JobEvent,
  type JobOrigin,
  type JobResult,
  type JobStatus,
  type SearchResult,
  TERMINAL_JOB_STATUSES,
} from '@systemcraft/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useReducer, useRef } from 'react';
import { toast } from 'sonner';
import { isApiError } from '@/shared/api/client';
import { cancelJob, jobsKeys, useJob } from '../api';
import { type EventSourceConstructor, type StreamTimers, openJobStream } from './jobStream';

// Module 08 JOB-04: one job's live state, reduced from its events (CONTRACTS §6). The job record
// (`GET /api/jobs/:id`) seeds it and settles it at the end: the charge then comes from the ledger.

type EventData<T extends JobEvent['type']> = Extract<JobEvent, { type: T }>['data'];

export type JobStage = EventData<'stage'>;
export type JobGate = EventData<'gate'>;
export type JobCandidate = EventData<'candidate'>;
export type JobEngineRun = EventData<'engine_run'>;

export interface JobState {
  status: JobStatus;
  stage: JobStage | null;
  progress: { done: number; total: number | null; unit: string | null } | null;
  origin: JobOrigin;
  /** The streamed `llm_call` charges summed; null when any of them is unknown. */
  llmCostMicroUsd: number | null;
  llmCalls: number;
  gates: JobGate[];
  candidates: JobCandidate[];
  engineRuns: JobEngineRun[];
  proposalRef: string | null;
  result: JobResult | null;
  search: SearchResult | null;
  error: { code: string; message: string; retryable?: boolean } | null;
  cancelRequested: boolean;
  lastSeq: number;
  done: boolean;
}

const TERMINAL: ReadonlySet<JobStatus> = new Set(TERMINAL_JOB_STATUSES);
export const isTerminal = (status: JobStatus): boolean => TERMINAL.has(status);

const stageOf = (job: Job): JobStage | null =>
  job.stage ? { stage: job.stage, label: job.stage, index: 0, total: 0 } : null;
const progressOf = (job: Job): JobState['progress'] =>
  job.progress ? { ...job.progress, unit: null } : null;

/**
 * The state before any event. A live job's events are replayed from the start, so its sums start at zero;
 * a finished job is not streamed and keeps the record's ledger charge.
 */
export function initialJobState(job?: Job): JobState {
  const ended = job !== undefined && isTerminal(job.status);
  return {
    status: job?.status ?? 'queued',
    stage: job ? stageOf(job) : null,
    progress: job ? progressOf(job) : null,
    origin: job?.origin ?? 'none',
    llmCostMicroUsd: job && ended ? job.llmCostMicroUsd : 0,
    llmCalls: 0,
    gates: [],
    candidates: [],
    engineRuns: [],
    proposalRef: job?.proposal?.proposalId ?? null,
    result: job?.result ?? null,
    search: job?.search ?? null,
    error: job?.error ?? null,
    cancelRequested: job?.cancelRequested ?? false,
    lastSeq: 0,
    done: ended,
  };
}

/** Origins combine like the server's: one kind of model call keeps its name, several are `mixed`. */
const withOrigin = (current: JobOrigin, added: JobOrigin): JobOrigin =>
  current === 'none' || current === added ? added : 'mixed';

/** Applies one event; a duplicate or older `seq`, or anything after `done`, changes nothing. */
export function reduceJobEvent(state: JobState, event: JobEvent): JobState {
  if (state.done || event.seq <= state.lastSeq) return state;
  const next: JobState = {
    ...state,
    lastSeq: event.seq,
    status: state.status === 'queued' ? 'running' : state.status,
  };
  switch (event.type) {
    case 'stage':
      return { ...next, stage: event.data };
    case 'progress':
      return { ...next, progress: event.data };
    case 'llm_call': {
      const cost = event.data.costMicroUsd;
      return {
        ...next,
        llmCalls: next.llmCalls + 1,
        llmCostMicroUsd:
          next.llmCostMicroUsd === null || cost === null ? null : next.llmCostMicroUsd + cost,
        origin: withOrigin(next.origin, event.data.origin),
      };
    }
    case 'engine_run':
      return { ...next, engineRuns: [...next.engineRuns, event.data] };
    case 'gate':
      return { ...next, gates: [...next.gates, event.data] };
    case 'candidate':
      return { ...next, candidates: [...next.candidates, event.data] };
    case 'partial_result':
      return event.data.kind === 'proposal' ? { ...next, proposalRef: event.data.ref } : next;
    case 'result':
      return { ...next, result: event.data.result, search: event.data.search ?? null };
    case 'error':
      return { ...next, error: event.data };
    case 'done':
      return { ...next, status: event.data.status, done: true };
  }
}

/**
 * Folds a fresh job record into the live state. While the job runs the stream leads and the record adds
 * only a cancel request; once it has ended the record is authoritative, and its charge is the ledger's.
 */
export function mergeJobRecord(state: JobState, job: Job): JobState {
  if (!isTerminal(job.status)) {
    const status = state.status === 'queued' && job.status === 'running' ? 'running' : state.status;
    const cancelRequested = state.cancelRequested || job.cancelRequested;
    return status === state.status && cancelRequested === state.cancelRequested
      ? state
      : { ...state, status, cancelRequested };
  }
  return {
    ...state,
    status: job.status,
    done: true,
    origin: job.origin === 'none' ? state.origin : job.origin,
    llmCostMicroUsd: job.llmCostMicroUsd,
    stage: state.stage ?? stageOf(job),
    progress: state.progress ?? progressOf(job),
    proposalRef: job.proposal?.proposalId ?? state.proposalRef,
    result: job.result ?? state.result,
    search: job.search ?? state.search,
    error: job.error ?? state.error,
  };
}

/** `200`: cancelled at once (it was queued); `202`: the runner stops at its next step and sends `done`. */
export function applyCancel(state: JobState, outcome: CancelJobResponse): JobState {
  if (state.done) return state;
  return outcome.status === 'cancelled'
    ? { ...state, status: 'cancelled', done: true, cancelRequested: false }
    : { ...state, cancelRequested: true };
}

interface Store {
  jobId: string | null;
  state: JobState | null;
}

type Action =
  | { type: 'record'; jobId: string; job: Job }
  | { type: 'event'; jobId: string; event: JobEvent }
  | { type: 'cancel'; jobId: string; outcome: CancelJobResponse };

function storeReducer(store: Store, action: Action): Store {
  const current = store.jobId === action.jobId ? store.state : null;
  const state =
    action.type === 'record'
      ? current
        ? mergeJobRecord(current, action.job)
        : initialJobState(action.job)
      : action.type === 'event'
        ? reduceJobEvent(current ?? initialJobState(), action.event)
        : applyCancel(current ?? initialJobState(), action.outcome);
  return state === current ? store : { jobId: action.jobId, state };
}

export interface JobHandle {
  jobId: string | null;
  /** Null until the job record has loaded. */
  state: JobState | null;
  record: Job | undefined;
  /** Loading the job record failed (404: no such job in this workspace). */
  error: Error | null;
  /** `POST /api/jobs/:id/cancel`; a 409 (the job already ended) refreshes the record instead. */
  cancel: () => void;
  cancelPending: boolean;
}

export interface UseJobStateOptions {
  /** For tests; keep them stable across renders. */
  EventSourceImpl?: EventSourceConstructor;
  timers?: StreamTimers;
}

/**
 * Follows one job: seeds from its record, streams its events unless it has already ended, and offers
 * Cancel. A dropped stream refreshes the record, so a job that ended meanwhile stops reconnecting.
 */
export function useJobState(jobId: string | null, options: UseJobStateOptions = {}): JobHandle {
  const client = useQueryClient();
  const record = useJob(jobId);
  const [store, dispatch] = useReducer(storeReducer, { jobId: null, state: null });
  const state = jobId !== null && store.jobId === jobId ? store.state : null;
  const job = record.data?.jobId === jobId ? record.data : undefined;

  useEffect(() => {
    if (jobId && job) dispatch({ type: 'record', jobId, job });
  }, [jobId, job]);

  // Where a reopened stream resumes; it only ever moves forward for one job.
  const cursor = useRef({ jobId: '', seq: 0 });
  const seeded = state !== null;
  const done = state?.done ?? false;
  const gone = isApiError(record.error) && record.error.status >= 400 && record.error.status < 500;
  const projectId = job?.projectId;
  const { EventSourceImpl, timers } = options;

  useEffect(() => {
    if (!jobId || !seeded || done || gone) return;
    if (cursor.current.jobId !== jobId) cursor.current = { jobId, seq: 0 };
    const refresh = () =>
      void client.invalidateQueries({ queryKey: jobsKeys.job(jobId), exact: true });
    const stream = openJobStream(jobId, {
      lastEventId: cursor.current.seq,
      EventSourceImpl,
      timers,
      onEvent: (event) => {
        cursor.current.seq = event.seq;
        dispatch({ type: 'event', jobId, event });
      },
      onDone: () => {
        refresh();
        void client.invalidateQueries({ queryKey: jobsKeys.budget });
        if (projectId)
          void client.invalidateQueries({ queryKey: jobsKeys.projectTraces(projectId) });
      },
      onError: refresh,
    });
    return () => stream.close();
  }, [jobId, seeded, done, gone, projectId, client, EventSourceImpl, timers]);

  const cancel = useMutation({
    mutationFn: (id: string) => cancelJob(id),
    onSuccess: (outcome, id) => {
      dispatch({ type: 'cancel', jobId: id, outcome });
      if (outcome.status === 'cancelled')
        void client.invalidateQueries({ queryKey: jobsKeys.job(id), exact: true });
    },
    onError: (error, id) => {
      if (isApiError(error) && error.status === 409) {
        void client.invalidateQueries({ queryKey: jobsKeys.job(id), exact: true });
        return;
      }
      toast.error('Could not cancel the job', { description: error.message });
    },
  });

  return {
    jobId,
    state,
    record: job,
    error: record.error,
    cancel: () => {
      if (jobId) cancel.mutate(jobId);
    },
    cancelPending: cancel.isPending,
  };
}
