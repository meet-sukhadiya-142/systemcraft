import type {
  BudgetSummary,
  CancelJobResponse,
  CreateJobRequest,
  CreateJobResponse,
  Job,
  ListRecordingsResponse,
  ProjectTracesResponse,
  PromptRecordResponse,
  ReplayRecording,
  TraceResponse,
} from '@systemcraft/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { useMe } from '@/shared/api/queries';

// Module 08 server state (CONTRACTS §5.8, §5.10, §5.13): jobs, traces, prompt records, the budget and
// replay recordings. The live state of a running job comes from its event stream (sse/), not from polling.

export const jobsKeys = {
  job: (jobId: string) => ['jobs', jobId] as const,
  projectTraces: (projectId: string) => ['projects', projectId, 'traces'] as const,
  trace: (traceId: string) => ['traces', traceId] as const,
  prompt: (traceId: string, spanId: string) =>
    ['traces', traceId, 'spans', spanId, 'prompt'] as const,
  /** Prefix: each budget is keyed by the active workspace, whose share it shows. */
  budget: ['budget'] as const,
  /** Prefix: each list is keyed by the active workspace, whose recordings it holds. */
  recordings: ['recordings'] as const,
};

/** After a workspace switch nothing cached for the previous workspace may show. */
const useWorkspaceId = (): string | null => useMe().data?.activeWorkspace.workspaceId ?? null;

/** A job's trace shares the job's 16-character suffix (`job_x…` → `trc_x…`). */
export const traceIdOf = (jobId: string): string => `trc_${jobId.slice('job_'.length)}`;

const TRACE_LIST_LIMIT = 50;
const LIVE_REFRESH_MS = 3_000;

const enc = encodeURIComponent;

export const fetchJob = (jobId: string) => api<Job>('GET', `/api/jobs/${enc(jobId)}`);

export const cancelJob = (jobId: string) =>
  api<CancelJobResponse>('POST', `/api/jobs/${enc(jobId)}/cancel`);

export const submitJob = (body: CreateJobRequest) =>
  api<CreateJobResponse>('POST', '/api/jobs', body);

export const useJob = (jobId: string | null) =>
  useQuery({
    queryKey: jobsKeys.job(jobId ?? ''),
    queryFn: () => fetchJob(jobId ?? ''),
    enabled: Boolean(jobId),
  });

/** Newest first; refreshed while any run is still queued or running. */
export const useProjectTraces = (projectId: string) =>
  useQuery({
    queryKey: jobsKeys.projectTraces(projectId),
    queryFn: () =>
      api<ProjectTracesResponse>(
        'GET',
        `/api/projects/${enc(projectId)}/traces?limit=${TRACE_LIST_LIMIT}`,
      ),
    refetchInterval: (query) =>
      query.state.data?.runs.some((r) => r.status === 'queued' || r.status === 'running')
        ? LIVE_REFRESH_MS
        : false,
  });

/** Refreshed while a span is still open, so its bar keeps growing to "now". */
export const useTrace = (traceId: string) =>
  useQuery({
    queryKey: jobsKeys.trace(traceId),
    queryFn: () => api<TraceResponse>('GET', `/api/traces/${enc(traceId)}`),
    refetchInterval: (query) =>
      query.state.data?.spans.some((s) => s.status === 'open') ? LIVE_REFRESH_MS : false,
  });

/** A prompt record never changes until it expires; 404 (expired or another project) is an answer. */
export const usePromptRecord = (traceId: string, spanId: string) =>
  useQuery({
    queryKey: jobsKeys.prompt(traceId, spanId),
    queryFn: () =>
      api<PromptRecordResponse>('GET', `/api/traces/${enc(traceId)}/spans/${enc(spanId)}/prompt`),
    staleTime: Infinity,
    retry: false,
  });

export function useBudget() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: [...jobsKeys.budget, workspaceId],
    queryFn: () => api<BudgetSummary>('GET', '/api/budget'),
    enabled: workspaceId !== null,
    staleTime: 30_000,
  });
}

/** A judge session receives the published recordings only (the server filters). */
export function useRecordings() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: [...jobsKeys.recordings, workspaceId],
    queryFn: () => api<ListRecordingsResponse>('GET', '/api/recordings'),
    enabled: workspaceId !== null,
  });
}

export function usePublishRecording() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (recordingId: string) =>
      api<ReplayRecording>('POST', `/api/recordings/${enc(recordingId)}/publish`),
    onSuccess: () => client.invalidateQueries({ queryKey: jobsKeys.recordings }),
  });
}

export function useSubmitJob() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: submitJob,
    onSuccess: (_created, body) =>
      client.invalidateQueries({ queryKey: jobsKeys.projectTraces(body.projectId) }),
  });
}
