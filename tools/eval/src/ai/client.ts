import {
  type AiEffort,
  budgetSummarySchema,
  type CreateJobRequest,
  createJobResponseSchema,
  type Job,
  type JobEvent,
  jobEventData,
  type JobEventType,
  jobSchema,
  metaSchema,
  type Meta,
  storedRunSchema,
} from '@systemcraft/domain';

// EVR-FR-10: the runner goes through the real API — session cookie from sign-up, `Origin` on every write
// (the same-origin check), idempotent submissions and SSE events — plus read-only DB queries only where the
// API does not expose a value (see db.ts).

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`HTTP ${status} ${code}: ${message}`);
  }
}

export interface EvalClientOptions {
  baseUrl: string;
  cookie: string;
  /** Milliseconds between job polls. */
  pollMs?: number;
}

export class EvalClient {
  readonly baseUrl: string;
  #cookie: string;
  readonly pollMs: number;

  constructor(options: EvalClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.#cookie = options.cookie;
    this.pollMs = options.pollMs ?? 500;
  }

  async json<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const headers: Record<string, string> = { cookie: this.#cookie };
    if (method !== 'GET') headers['origin'] = this.baseUrl;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      let code = 'E_HTTP';
      let message = text.slice(0, 300);
      try {
        const parsed = JSON.parse(text) as { error?: { code?: string; message?: string } };
        code = parsed.error?.code ?? code;
        message = parsed.error?.message ?? message;
      } catch {
        /* non-JSON error body */
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after') ?? '60');
        throw new RateLimited(code, message, Number.isFinite(retryAfter) ? retryAfter : 60);
      }
      throw new ApiError(response.status, code, message);
    }
    return JSON.parse(text) as T;
  }

  async meta(): Promise<Meta> {
    return metaSchema.parse(await this.json('GET', '/api/meta'));
  }

  async me(): Promise<{ workspaceId: string }> {
    const me = (await this.json('GET', '/api/me')) as {
      activeWorkspace: { workspaceId: string };
    };
    return { workspaceId: me.activeWorkspace.workspaceId };
  }

  async budget() {
    return budgetSummarySchema.parse(await this.json('GET', '/api/budget'));
  }

  async workspaceSettings(workspaceId: string): Promise<Record<string, unknown>> {
    const response = (await this.json('GET', `/api/workspaces/${workspaceId}/settings`)) as {
      values: Record<string, unknown>;
    };
    return response.values;
  }

  async createProject(name: string, sample: 'I1' | 'B3' | null) {
    const created = (await this.json('POST', '/api/projects', { name, sample })) as {
      project: { projectId: string; headVersionId: string };
      version: { versionId: string };
    };
    return {
      projectId: created.project.projectId,
      headVersionId: created.version.versionId,
    };
  }

  /**
   * Submits a job, honouring `429 E_RATE_LIMITED` back-pressure: it waits `Retry-After` and resubmits
   * with the same idempotency key (module 18 §2.6 "live submissions").
   */
  async submitJob(request: CreateJobRequest, maxWaits = 60): Promise<{ jobId: string }> {
    for (let waits = 0; ; waits += 1) {
      try {
        const accepted = createJobResponseSchema.parse(
          await this.json('POST', '/api/jobs', request),
        );
        return { jobId: accepted.jobId };
      } catch (error) {
        if (!(error instanceof RateLimited) || waits >= maxWaits) throw error;
        await sleep(error.retryAfterSec * 1000);
      }
    }
  }

  async job(jobId: string): Promise<Job> {
    return jobSchema.parse(await this.json('GET', `/api/jobs/${jobId}`));
  }

  /** Polls until a terminal status or `timeoutMs`; latency is measured from submission. */
  async settleJob(jobId: string, timeoutMs: number): Promise<Job> {
    const started = Date.now();
    for (;;) {
      const job = await this.job(jobId);
      if (['succeeded', 'degraded', 'failed', 'blocked', 'cancelled'].includes(job.status)) {
        return job;
      }
      if (Date.now() - started > timeoutMs) {
        throw new ApiError(0, 'E_TIMEOUT', `job ${jobId} did not finish within ${timeoutMs} ms`);
      }
      await sleep(this.pollMs);
    }
  }

  /**
   * Reads the job's stored events by replaying its SSE stream from seq 0; the stream closes after
   * `done` (CONTRACTS §6), so a finished job's whole history is one request.
   */
  async jobEvents(jobId: string): Promise<JobEvent[]> {
    const response = await fetch(`${this.baseUrl}/api/jobs/${jobId}/events?lastEventId=0`, {
      headers: { cookie: this.#cookie, accept: 'text/event-stream' },
    });
    if (!response.ok) throw new ApiError(response.status, 'E_EVENTS', await response.text());
    const text = await response.text();
    const events: JobEvent[] = [];
    let type: JobEventType | null = null;
    for (const line of text.split('\n')) {
      if (line.startsWith('event: ')) type = line.slice(7).trim() as JobEventType;
      else if (line.startsWith('data: ') && type !== null) {
        const data = jobEventData[type].parse(JSON.parse(line.slice(6)));
        events.push({ type, seq: events.length + 1, data } as JobEvent);
      } else if (line.trim() === '') type = null;
    }
    return events;
  }

  async advisorThread(threadId: string) {
    return (await this.json('GET', `/api/advisor/threads/${threadId}`)) as {
      threadId: string;
      messages: {
        messageId: string;
        role: 'user' | 'assistant';
        answer?: {
          segments: { kind: string; text?: string; factId?: string }[];
          withheldClaims: number;
        };
        plan?: { intent: string; steps: unknown[] };
      }[];
    };
  }

  async report(reportId: string) {
    return (await this.json('GET', `/api/reports/${reportId}`)) as {
      reportId: string;
      narrative: {
        segments: { kind: string; text?: string }[];
        withheldClaims: number;
      };
      status: 'complete' | 'degraded';
    };
  }

  async findings(projectId: string, target: { versionId: string } | { proposalId: string }) {
    const key =
      'versionId' in target ? `versionId=${target.versionId}` : `proposalId=${target.proposalId}`;
    return (await this.json('GET', `/api/findings?projectId=${projectId}&${key}`)) as {
      findings: { findingId: string; source: string; severity: 'error' | 'warn' | 'info' }[];
    };
  }

  async engineRun(runId: string) {
    return storedRunSchema.parse(await this.json('GET', `/api/engine/runs/${runId}`));
  }

  async version(versionId: string) {
    return (await this.json('GET', `/api/versions/${versionId}`)) as { runId: string | null };
  }

  async projectTraces(projectId: string) {
    return (await this.json('GET', `/api/projects/${projectId}/traces`)) as {
      runs: { traceId: string; jobId: string }[];
    };
  }

  async traceSpans(traceId: string) {
    const trace = (await this.json('GET', `/api/traces/${traceId}`)) as {
      spans: { kind: string; llm?: { model: string } }[];
    };
    return trace.spans;
  }
}

export class RateLimited extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryAfterSec: number,
  ) {
    super(`429 ${code}: ${message}`);
  }
}

/** Signs up one fresh eval user and returns its session cookie (open sign-up, IAM). */
export async function signUpEvalUser(baseUrl: string, runTag: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({
      firstName: 'Eval',
      lastName: 'Runner',
      email: `eval-${runTag}@example.com`,
      password: 'eval-runner-password-1',
    }),
  });
  if (response.status !== 201) {
    throw new Error(`sign-up failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
  }
  const cookie = response.headers
    .getSetCookie()
    .find((c) => c.startsWith('sc_session='))
    ?.split(';')[0];
  if (!cookie) throw new Error('sign-up returned no session cookie');
  return cookie;
}

export type { AiEffort };
