import { z } from 'zod';

// CONTRACTS §2 primitives shared by several schema areas.

/** ISO 8601 UTC timestamp, e.g. '2026-12-17T10:23:00.000Z'. */
export const Timestamp = z.iso.datetime();
/** Provenance dates in catalog data, e.g. '2026-12-17', or a full timestamp. */
export const DateOrTimestamp = z.union([z.iso.date(), z.iso.datetime()]);
/** Unit prices are decimal strings as published, e.g. '0.0000010000'. */
export const DecimalString = z
  .string()
  .regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/, 'Expected a decimal string');
/** Integer micro-USD in results and APIs. */
export const MicroUsd = z.number().int();
export const HttpUrl = z.url({ protocol: /^https?$/ });
export const Elasticity = z.enum(['fixed', 'autoscaled', 'per-request']);
export type Elasticity = z.infer<typeof Elasticity>;
/** Integer ≥ 0 revision counters (requirementRev, clientRev). */
export const Revision = z.number().int().nonnegative();
