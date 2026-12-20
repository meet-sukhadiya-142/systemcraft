import type { FastifyBaseLogger } from 'fastify';
import type { EnginePort } from '../compute/engine.js';
import type { ComputePool } from '../compute/pool.js';
import type { VerifiedBundles } from '../config/bundles.js';
import type { Db } from '../db/client.js';

/** What the request services share: the database, the verified bundles and the engine. */
export type ServiceDeps = {
  db: Db;
  bundles: VerifiedBundles;
  engine: EnginePort;
  compute: ComputePool;
};

export type Log = FastifyBaseLogger;
