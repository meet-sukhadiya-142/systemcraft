import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { Database } from '@systemcraft/db';
import type { FastifyBaseLogger } from 'fastify';
import {
  type JobsOptions,
  type JobTimings,
  type ModuleContext,
  requireDb,
} from '#core/http/context.js';
import { paths } from '#core/config/paths.js';
import { providerConfig } from '#core/config/env.js';
import type { RunService } from '#modules/engine/index.js';
import type { VersionService } from '#modules/editor/index.js';
import type { Checks } from '#modules/knowledge/index.js';
import type { ProviderKeys } from '#modules/providers/index.js';
import {
  type ScenarioService,
  searchPipelines,
  type SearchService,
} from '#modules/scenarios/index.js';
import { createMemoryBus, type EventBus } from './events/bus.js';
import { createEvents, type Events } from './events.js';
import { fileFixtures, fixtureTransport, type LlmTransport, liveTransport } from '@systemcraft/llm';
import type { FixtureSource } from './fixture-tags.js';
import { createLedger, type Ledger } from './tracing/ledger.js';
import { createLlmCache, type LlmCache } from './tracing/llm-cache.js';
import { createPromptStore, type PromptStore } from './tracing/prompts.js';
import { createSpanWriter, type SpanWriter } from './tracing/span.js';

// The services every part of the jobs module shares, built once per process.

/** Code constants of module 08 §1.5: the lease and the SSE heartbeat. */
export const LEASE_SEC = 60;
export const HEARTBEAT_MS = 15_000;

export interface JobsCore {
  ctx: ModuleContext;
  db: Database;
  events: Events;
  bus: EventBus;
  ledger: Ledger;
  spans: SpanWriter;
  prompts: PromptStore;
  cache: LlmCache;
  fixtures: FixtureSource;
  transport: LlmTransport;
  runs: RunService;
  versions: VersionService;
  /** Module 10's policy context, coverage and findings. */
  checks: Checks;
  /** Module 12's scenario service, shared with its routes. */
  scenarios: ScenarioService;
  /** Module 12's search: the optimiser port, its stored records and what may be continued. */
  search: SearchService;
  /** Module 09 KEY-03: pins each job to its workspace's key and opens that key for the job's calls. */
  keys: ProviderKeys;
  pipelines: JobsOptions['pipelines'];
  timings: JobTimings;
  /** `hostId:bootId`, the lease owner of this process (boot reclaim reads the host part). */
  owner: string;
  hostId: string;
  /** Wakes the dispatcher (after a submission or a requeue). */
  wake(): void;
  onWake(fn: () => void): void;
  log(): FastifyBaseLogger;
}

export function createJobsCore(
  ctx: ModuleContext,
  services: {
    runs: RunService;
    versions: VersionService;
    checks: Checks;
    scenarios: ScenarioService;
    search: SearchService;
    keys: ProviderKeys;
    log: () => FastifyBaseLogger;
  },
): JobsCore {
  const env = ctx.env;
  const timings: JobTimings = {
    dispatchIntervalMs: env.jobs.dispatchIntervalMs,
    sweepIntervalMs: env.jobs.sweepIntervalMs,
    redispatchAfterSec: env.jobs.redispatchAfterSec,
    leaseSec: LEASE_SEC,
    leaseRenewSec: env.jobs.leaseRenewSec,
    deadlineMarginSec: env.jobs.deadlineMarginSec,
    heartbeatMs: HEARTBEAT_MS,
    traceFlushMs: env.jobs.traceFlushMs,
    traceFlushMaxSpans: env.jobs.traceFlushMaxSpans,
    promptRetentionDays: env.jobs.promptRetentionDays,
    ...ctx.jobs.timings,
  };
  const fixtures = ctx.jobs.fixtures ?? fileFixtures(join(paths.backend, '..', 'ai', 'fixtures'));
  const provider = providerConfig(env.llm);
  const transport: LlmTransport = provider
    ? liveTransport({
        provider,
        routes: () => ctx.ai.routes() ?? provider.efforts,
        appEnv: env.appEnv,
      })
    : fixtureTransport(fixtures);
  const wakers: (() => void)[] = [];
  const secrets = [
    env.accessCode,
    env.judgeAccessCode,
    env.llm.apiKey,
    env.llm.apiKeyDemo,
    env.sessionKey.toString('base64'),
  ].filter((value): value is string => typeof value === 'string');

  return {
    ctx,
    // Lazy: the OpenAPI generator registers the routes without a database.
    get db() {
      return requireDb(ctx);
    },
    events: createEvents(services.log),
    bus: createMemoryBus(),
    // On T1 no paid call happens before the one opening entry exists (A§4.7, A§10.2).
    ledger: createLedger({ requireOpening: env.appEnv === 'crest' }),
    spans: createSpanWriter({
      db: ctx.db?.db ?? null,
      flushMs: timings.traceFlushMs,
      maxSpans: timings.traceFlushMaxSpans,
      log: services.log,
    }),
    prompts: createPromptStore({ retentionDays: timings.promptRetentionDays, secrets }),
    cache: createLlmCache(),
    fixtures,
    transport,
    runs: services.runs,
    versions: services.versions,
    checks: services.checks,
    scenarios: services.scenarios,
    search: services.search,
    keys: services.keys,
    pipelines: { ...searchPipelines, ...ctx.jobs.pipelines },
    timings,
    hostId: env.hostId,
    owner: `${env.hostId}:${randomBytes(6).toString('hex')}`,
    wake: () => {
      for (const fn of wakers) fn();
    },
    onWake: (fn) => {
      wakers.push(fn);
    },
    log: services.log,
  };
}
