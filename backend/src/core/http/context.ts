import type { Database, DbHandle } from '@systemcraft/db';
import {
  AppError,
  type JobKind,
  type Pipeline,
  type Role,
  type SettingValues,
  type WorkspaceKind,
} from '@systemcraft/domain';
import type { Env } from '../config/env.js';
import type { AiStatus } from '../llm/discovery.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { ComputePool } from '../compute/pool.js';
import type { Lifecycle } from '../lifecycle/shutdown.js';
import type { createAiJobLimiter, createLoginLimiter } from '../security/rate-limit.js';
import type { Readiness } from './readiness.js';

/**
 * IAM-FR-01: who is calling and in which workspace, built by the identity module from the session row before
 * validation. No route reads a workspace ID from the client to choose the tenant.
 */
export interface RequestContext {
  actor: {
    /** `guest`: the shared Judges account opened by the judge access code (module 06 deviation D2). */
    kind: 'user' | 'guest';
    userId: string;
    sessionId: string;
  };
  workspace: { id: string; kind: WorkspaceKind; role: Role; name: string };
  session: { expiresAt: Date };
  /** Effective settings for this request's workspace (module 07 ADM-02), resolved once per request. */
  config: SettingValues;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Null on public routes and before sign-in; every other /api route has it. */
    ctx: RequestContext | null;
  }
  interface FastifyContextConfig {
    /** Exempt from the sign-in check: sign-up, sign-in, sign-out, /api/meta and the health checks. */
    public?: boolean;
  }
}

/** Module 07's settings resolver as the kernel and the other modules use it. */
export interface SettingsSource {
  /** Platform-level values: for public routes (sign-up) and anything outside a workspace. */
  platform(): Promise<SettingValues>;
  /** One workspace's effective values, cached for up to 30 s and refreshed sooner on NOTIFY. */
  forWorkspace(workspaceId: string): Promise<SettingValues>;
}

/** Timings of the job runner (module 08 §1.5); tests shorten them. */
export interface JobTimings {
  dispatchIntervalMs: number;
  sweepIntervalMs: number;
  redispatchAfterSec: number;
  leaseSec: number;
  leaseRenewSec: number;
  deadlineMarginSec: number;
  heartbeatMs: number;
  traceFlushMs: number;
  traceFlushMaxSpans: number;
  promptRetentionDays: number;
}

/** Where synthetic model answers come from with LLM_TRANSPORT=fixture (module 09 fixture library, GD-8). */
export interface FixtureSource {
  /** Lookup key (`text:<sha256>`, `<kind>:<inputHash>`, `<kind>:default`) → scenario ID. */
  index(): Promise<Readonly<Record<string, string>>>;
  /** The fixture record (`LlmFixture`) of the `attempt`-th call of `task` in a scenario; undefined when absent. */
  read(task: string, scenarioId: string, attempt: number): Promise<unknown>;
}

export interface JobsOptions {
  /** Start the dispatcher, workers, sweeper and boot reclaim (ROLE all or worker). Tests opt in. */
  runner: boolean;
  /**
   * Pipelines by job kind: modules 11 and 13 register theirs; tests inject a scripted one. The jobs module adds the
   * two that make no model call, `alternatives` and an Architect's `continue` (module 12).
   */
  pipelines: Partial<Record<JobKind | 'continue', Pipeline>>;
  timings?: Partial<JobTimings>;
  /** Defaults to the files under ai/fixtures; tests inject their own. */
  fixtures?: FixtureSource;
  /**
   * D-50: the Crest gateway CA trusted for workspace Crest keys; defaults to the committed
   * `infra/certs/crest-gateway-ca.pem`. Tests whose stand-in provider is a plain `fetch` pass null.
   */
  crestCa?: string | null;
}

/** Everything the kernel hands to module plugins (backend/src/modules/index.ts). */
export interface ModuleContext {
  env: Env;
  /** Null only when generating the OpenAPI document. */
  db: DbHandle | null;
  bundles: VerifiedBundles;
  readiness: Readiness;
  lifecycle: Lifecycle;
  compute: ComputePool | null;
  /** Model discovery (module 09); simulated when LLM_TRANSPORT=fixture. */
  ai: AiStatus;
  limiters: {
    login: ReturnType<typeof createLoginLimiter>;
    aiJobs: ReturnType<typeof createAiJobLimiter>;
  };
  settings: SettingsSource;
  jobs: JobsOptions;
}

export function requireDb(ctx: ModuleContext): Database {
  if (!ctx.db) throw new AppError('E_UNAVAILABLE', 'The database is not configured.');
  return ctx.db.db;
}

/** `request.ctx` on a route the sign-in check guards. */
export function ctxOf(request: { ctx: RequestContext | null }): RequestContext {
  if (!request.ctx) throw new AppError('E_UNAUTHENTICATED', 'Sign in first.');
  return request.ctx;
}
