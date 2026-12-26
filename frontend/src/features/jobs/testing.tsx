import {
  type Job,
  type JobEvent,
  type Me,
  budgetSummarySchema,
  jobEventSchema,
  jobSchema,
  listRecordingsResponseSchema,
  projectTracesResponseSchema,
  promptRecordResponseSchema,
  traceResponseSchema,
} from '@systemcraft/domain';
import e01 from '@systemcraft/domain/fixtures/api/job-event.01-stage.json' with { type: 'json' };
import e02 from '@systemcraft/domain/fixtures/api/job-event.02-progress.json' with { type: 'json' };
import e03 from '@systemcraft/domain/fixtures/api/job-event.03-llm-call.json' with { type: 'json' };
import e04 from '@systemcraft/domain/fixtures/api/job-event.04-gate.json' with { type: 'json' };
import e05 from '@systemcraft/domain/fixtures/api/job-event.05-stage.json' with { type: 'json' };
import e06 from '@systemcraft/domain/fixtures/api/job-event.06-engine-run.json' with { type: 'json' };
import e07 from '@systemcraft/domain/fixtures/api/job-event.07-progress.json' with { type: 'json' };
import e08 from '@systemcraft/domain/fixtures/api/job-event.08-stage.json' with { type: 'json' };
import e09 from '@systemcraft/domain/fixtures/api/job-event.09-result.json' with { type: 'json' };
import e10 from '@systemcraft/domain/fixtures/api/job-event.10-done.json' with { type: 'json' };
import budgetJson from '@systemcraft/domain/fixtures/api/budget.preview.json' with { type: 'json' };
import queuedJson from '@systemcraft/domain/fixtures/api/job.queued.json' with { type: 'json' };
import succeededJson from '@systemcraft/domain/fixtures/api/job.succeeded.json' with { type: 'json' };
import guestJson from '@systemcraft/domain/fixtures/api/me.guest.json' with { type: 'json' };
import userJson from '@systemcraft/domain/fixtures/api/me.user.json' with { type: 'json' };
import tracesJson from '@systemcraft/domain/fixtures/api/project-traces.json' with { type: 'json' };
import promptJson from '@systemcraft/domain/fixtures/api/prompt.json' with { type: 'json' };
import recordingsJson from '@systemcraft/domain/fixtures/api/recordings.list.json' with { type: 'json' };
import traceJson from '@systemcraft/domain/fixtures/api/trace.json' with { type: 'json' };
import type { StreamTimers } from './sse/jobStream';

export * from '@/shared/testing';

// Test support for module 08's web client: the committed scripted stream, API fixtures and manual
// timers; the fake API and EventSource are shared. Only tests import this file.

/** CONTRACTS §10 check 6: the scripted review job's ten events, in order. */
export const SCRIPTED: JobEvent[] = [e01, e02, e03, e04, e05, e06, e07, e08, e09, e10].map((e) =>
  jobEventSchema.parse(e),
);
export const queuedJob: Job = jobSchema.parse(queuedJson);
export const succeededJob: Job = jobSchema.parse(succeededJson);
export const runningJob: Job = {
  ...queuedJob,
  status: 'running',
  attempt: 1,
  startedAt: queuedJob.createdAt,
};
export const JOB_ID = queuedJob.jobId;
export const PROJECT_ID = queuedJob.projectId;
export const VERSION_ID = queuedJob.versionId ?? '';

export const budget = budgetSummarySchema.parse(budgetJson);
export const projectTraces = projectTracesResponseSchema.parse(tracesJson);
export const trace = traceResponseSchema.parse(traceJson);
export const prompt = promptRecordResponseSchema.parse(promptJson);
export const recordings = listRecordingsResponseSchema.parse(recordingsJson);
// Module 06 and 01 shapes, as the API serves them.
export const meUser = userJson as Me;
export const meGuest = guestJson as Me;

/** An event as the server writes it after a different scripted event. */
export const at = (event: JobEvent, seq: number): JobEvent => ({ ...event, seq });

/** Timers that run only when the test says so, recording every requested delay. */
export function manualTimers() {
  let next = 0;
  const pending = new Map<number, () => void>();
  const delays: number[] = [];
  const timers: StreamTimers = {
    setTimeout: (callback, delayMs) => {
      next += 1;
      pending.set(next, callback);
      delays.push(delayMs);
      return next;
    },
    clearTimeout: (handle) => void pending.delete(handle as number),
  };
  return {
    timers,
    delays,
    pending: () => pending.size,
    /** Runs the oldest pending timer. */
    runNext() {
      const first = pending.entries().next();
      if (first.done) throw new Error('No timer is pending');
      const [id, callback] = first.value;
      pending.delete(id);
      callback();
    },
  };
}
