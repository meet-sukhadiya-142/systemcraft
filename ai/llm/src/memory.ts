import type { Budget } from './budget.js';
import type { AttemptInfo, CallRecorder } from './call.js';
import type { TransportAnswer } from './transport.js';

// An in-memory recorder for the call chain: tests, `tools/probe` and anything outside a job. Module 08's recorder
// stores the same records in PostgreSQL inside the job's ownership transactions.

export interface MemorySpan {
  spanId: string;
  info: AttemptInfo;
  reservationId: string | null;
  status: 'open' | 'ok' | 'error';
  code: string | null;
  answer: TransportAnswer | null;
}

export interface MemoryEvent {
  spanId: string;
  task: string;
  model: string;
  attempt: number;
  retry: number;
  status: string;
  cached: boolean;
  costMicroUsd: number | null;
}

export function createMemoryRecorder(
  budget: Budget,
  options: { allowance?: number; cache?: Map<string, unknown> } = {},
): CallRecorder & {
  spans: MemorySpan[];
  events: MemoryEvent[];
  cache: Map<string, unknown>;
  prompts: { spanId: string; messages: unknown }[];
} {
  const spans: MemorySpan[] = [];
  const events: MemoryEvent[] = [];
  const cache = options.cache ?? new Map<string, unknown>();
  const prompts: { spanId: string; messages: unknown }[] = [];
  let allowance = options.allowance ?? Number.POSITIVE_INFINITY;
  let next = 0;
  const spanId = () => `spn_memory${String(++next).padStart(6, '0')}`;
  const event = (
    id: string,
    info: AttemptInfo,
    status: string,
    cached: boolean,
    cost: number | null,
  ) =>
    events.push({
      spanId: id,
      task: info.task,
      model: info.model,
      attempt: info.callNo,
      retry: info.retry,
      status,
      cached,
      costMicroUsd: cost,
    });

  return {
    spans,
    events,
    cache,
    prompts,
    async cached(keyHash) {
      return cache.get(keyHash);
    },
    async hit(info) {
      const id = spanId();
      spans.push({ spanId: id, info, reservationId: null, status: 'ok', code: null, answer: null });
      event(id, info, 'ok', true, 0);
    },
    async refuse(info, code) {
      const id = spanId();
      spans.push({ spanId: id, info, reservationId: null, status: 'error', code, answer: null });
      event(id, info, 'blocked', false, null);
    },
    async admit(info, request) {
      if (info.retry === 0) {
        if (allowance <= 0) return { ok: false, code: 'E_ALLOWANCE_EXHAUSTED' };
        allowance -= 1;
      }
      const reservationId = budget.reserve(request.reservationMicroUsd);
      if (reservationId === null) {
        if (info.retry === 0) allowance += 1;
        return { ok: false, code: 'E_BUDGET_BLOCKED' };
      }
      const id = spanId();
      prompts.push({ spanId: id, messages: request.messages });
      spans.push({ spanId: id, info, reservationId, status: 'open', code: null, answer: null });
      return { ok: true, reservationId, spanId: id };
    },
    async settle(reservationId, _spanId, answer) {
      budget.settle(reservationId, answer.costMicroUsd);
    },
    async release(reservationId) {
      budget.release(reservationId);
    },
    async finish(info, id, outcome) {
      if (outcome.restoreAllowance) allowance += 1;
      if (outcome.cache) cache.set(outcome.cache.keyHash, outcome.cache.value);
      const span = spans.find((s) => s.spanId === id);
      if (span) {
        span.status = outcome.status === 'ok' ? 'ok' : 'error';
        span.code = outcome.code;
        span.answer = outcome.answer;
      }
      event(id, info, outcome.status, false, outcome.answer.costMicroUsd);
    },
  };
}
