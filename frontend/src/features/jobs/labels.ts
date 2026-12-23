import type { JobKind, JobOrigin, JobStatus, SpanKind, TraceSpan } from '@systemcraft/domain';
import type { ComponentProps } from 'react';
import { ms, seconds } from '@/shared/format';
import { type Badge, formatMoney } from '@/shared/ui';

// Words shared by the job chip, the trace views and the replay picker. Every state is text, never colour alone.

export type Tone = NonNullable<ComponentProps<typeof Badge>['tone']>;

export const KIND_LABEL: Record<JobKind, string> = {
  draft: 'AI draft',
  advise: 'Advisor answer',
  report: 'Decision report',
  architect: 'AI Architect',
  review: 'Design review',
  alternatives: 'Alternatives search',
};

export const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Succeeded',
  degraded: 'Degraded',
  failed: 'Failed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
};

export const STATUS_TONE: Record<JobStatus, Tone> = {
  queued: 'neutral',
  running: 'info',
  succeeded: 'healthy',
  degraded: 'warning',
  failed: 'critical',
  blocked: 'warning',
  cancelled: 'neutral',
};

/** Fixture output always says "Simulated" (EDT-NFR-08); a job without model calls has no origin label. */
export const ORIGIN_LABEL: Record<JobOrigin, string | null> = {
  none: null,
  fixture: 'Simulated',
  live: 'Live',
  replay: 'Replayed',
  mixed: 'Mixed origin',
};

export const ORIGIN_TONE: Record<JobOrigin, Tone> = {
  none: 'neutral',
  fixture: 'elastic',
  live: 'accent',
  replay: 'info',
  mixed: 'warning',
};

export const SPAN_KIND_LABEL: Record<SpanKind, string> = {
  http: 'Request',
  engine: 'Engine run',
  scenario: 'Scenario',
  gate: 'Check',
  retrieval: 'Retrieval',
  llm: 'LLM call',
  candidate: 'Candidate',
  render: 'Render',
  job: 'Job stage',
};

export const SPAN_STATUS_LABEL: Record<TraceSpan['status'], string> = {
  open: 'Running',
  ok: 'OK',
  error: 'Error',
  abandoned: 'Abandoned',
};

/** An AI charge in dollars; an unknown charge is "unknown", never $0.00 (CONTRACTS §3.8). */
export const charge = (microUsd: number | null): string =>
  microUsd === null ? 'unknown' : formatMoney(microUsd);

/** A token or call count; `null` is unknown, never zero. */
export const count = (n: number | null): string =>
  n === null ? 'unknown' : n.toLocaleString('en-US');

export const duration = (milliseconds: number): string =>
  milliseconds < 1000 ? ms(milliseconds) : seconds(milliseconds / 1000);

export const fullTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
