import {
  type Job,
  type JobEvent,
  type Me,
  type Meta,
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
import metaJson from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import tracesJson from '@systemcraft/domain/fixtures/api/project-traces.json' with { type: 'json' };
import promptJson from '@systemcraft/domain/fixtures/api/prompt.json' with { type: 'json' };
import recordingsJson from '@systemcraft/domain/fixtures/api/recordings.list.json' with { type: 'json' };
import traceJson from '@systemcraft/domain/fixtures/api/trace.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import type { EventSourceLike, StreamTimers } from './sse/jobStream';

// Test support for module 08's web client: the committed scripted stream and API fixtures, a fake
// EventSource, manual timers and a fake `/api`. Only tests import this file.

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
export const meta = metaJson as Meta;

/** An event as the server writes it after a different scripted event. */
export const at = (event: JobEvent, seq: number): JobEvent => ({ ...event, seq });

/** A browser EventSource that tests drive by hand: frames, connection failures and the server closing. */
export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];
  static reset() {
    FakeEventSource.instances = [];
  }
  static get latest(): FakeEventSource {
    const source = FakeEventSource.instances.at(-1);
    if (!source) throw new Error('No EventSource was opened');
    return source;
  }

  closed = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  /** One frame exactly as CONTRACTS §6 frames it: `id: <seq>`, `event: <type>`, `data: <JSON of data>`. */
  emit(event: JobEvent) {
    this.frame(event.type, JSON.stringify(event.data), String(event.seq));
  }

  frame(type: string, data: string, id: string) {
    this.dispatch(new MessageEvent(type, { data, lastEventId: id }));
  }

  /** The connection drops, or the server ends it. */
  fail() {
    this.dispatch(new Event('error'));
  }

  private dispatch(event: Event) {
    for (const listener of this.listeners.get(event.type) ?? []) listener(event);
  }
}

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

export interface FakeRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface FakeReply {
  status: number;
  body?: unknown;
}

export const reply = (body: unknown, status = 200): FakeReply => ({ status, body });
export const problem = (status: number, code: string, message: string): FakeReply => ({
  status,
  body: { code, message, details: [] },
});

/** A `fetch` for `vi.stubGlobal` answering from `handle`; anything unhandled is a 404 envelope. */
export function fakeApi(handle: (request: FakeRequest) => FakeReply | undefined) {
  const requests: FakeRequest[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, 'http://localhost');
    const request: FakeRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    requests.push(request);
    const answer = handle(request) ?? problem(404, 'E_NOT_FOUND', `No route ${request.path}`);
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  const calls = (method: string, path: string) =>
    requests.filter((r) => r.method === method && r.path === path);
  return { fetch, requests, calls };
}

export function testClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.meta, meta);
  return client;
}

export const wrapper = (client: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    );
  };

export const renderWithClient = (ui: ReactNode, client = testClient()) =>
  render(ui, { wrapper: wrapper(client) });
