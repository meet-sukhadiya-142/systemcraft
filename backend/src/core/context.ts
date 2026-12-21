import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@systemcraft/db';
import type { EngineApi } from './compute/engine.js';
import type { ComputePool } from './compute/pool.js';
import type { VerifiedBundles } from './config/bundles.js';
import type { AppConfig } from './config/env.js';
import type { LoginFailureLimiter, SlidingWindowLimiter } from './security/rate-limit.js';

/** What the request services share: the database, the verified bundles and the engine. */
export type ServiceDeps = {
  db: Db;
  bundles: VerifiedBundles;
  engine: EngineApi;
  compute: ComputePool;
};

/** What every module plugin receives from the kernel (backend/src/modules/index.ts registers them). */
export type ModuleContext = {
  config: AppConfig;
  deps: ServiceDeps;
  now: () => number;
  loginLimiter: LoginFailureLimiter;
  /** RATE_LIMIT_AI_JOBS, used by the AI job route of module 08. */
  aiJobLimiter: SlidingWindowLimiter;
};

export type Log = FastifyBaseLogger;
