import {
  type AiEffort,
  hashCanonical,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
  type RetrievalManifest,
  TASK_OUTPUT_SCHEMA,
} from '@systemcraft/domain';
import { z } from 'zod';
import { cacheKeyOf } from './cache-key.js';
import { TASK_PROFILE, type Task } from './routes.js';
import type { AttemptRequest, LlmTransport, Plan, TransportAnswer } from './transport.js';
import type { ChatMessage } from './transports/direct.js';

// LLMClient.call<T> (CONTRACTS §8, module 09 client specification): route by task → exact cache lookup → bounded
// attempts, each with an input check, a reservation, a span opened before the call, the transport and settlement →
// local validation with the task's schema → LLMResult<T>. The client is the one retry owner (the SDK has
// `maxRetries: 0`): at most two transport retries on `429`, `5xx` and transport failures, honouring `Retry-After` and
// the attempt deadline, the second on the task's fallback route; each retry is a new reserved attempt. A schema
// failure is returned as `invalid` for the pipeline to repair; it is never rerouted. An answer cut off at its output cap
// is asked for once more with twice the room (errata 2026-12-27): thinking counts towards the cap, so the same request
// can need more than the answer itself. Where spans, ledger rows, prompt
// records and cache entries are stored is the recorder's business (module 08 implements it with PostgreSQL).

export const MAX_TRANSPORT_RETRIES = 2;
/** A longer `Retry-After` than this ends the call as an error rather than holding the job. */
export const MAX_RETRY_WAIT_MS = 30_000;
/** A longer answer takes longer: another one is only asked for when this many times the last one still fit. */
export const MORE_ROOM_TIME = 2;
/** Waits before retries 1 and 2 when the provider gives no `Retry-After`. */
export const RETRY_BACKOFF_MS = [1_000, 4_000] as const;

export interface AttemptInfo {
  task: string;
  /** The effective effort of the attempt (after any step-down), for the recorder. */
  effort: AiEffort;
  /** The nth call of this task in the job (the fixture `<attempt>.json`). */
  callNo: number;
  /** 0 for the first attempt of the call, then counting its transport retries and the one with more room. */
  retry: number;
  route: 'primary' | 'fallback';
  model: string;
  origin: 'fixture' | 'live';
  promptVersion: string;
  promptHash: string;
  /** The pipeline's digest of its pinned inputs (kept with a cache entry for diagnosis). */
  contextHash: string;
  repair: boolean;
  /** The output cap of the attempt; null for fixtures and calls that were never planned. */
  maxOutputTokens?: number | null;
  startedAt: Date;
}

export type Admission =
  { ok: true; reservationId: string; spanId: string } | { ok: false; code: string };

export interface CallRecorder {
  /** The cached answer for this key in the call's project, or undefined. The caller validates it before use. */
  cached(keyHash: string): Promise<unknown>;
  /** A validated cache hit: a span and an `llm_call` event at no charge. */
  hit(info: AttemptInfo): Promise<void>;
  /** A call refused before anything was sent (route, input guard, rates, allowance, budget). */
  refuse(info: AttemptInfo, code: string): Promise<void>;
  /**
   * One step before the transport: the job allowance (first attempt of a call only), the reservation, the redacted
   * prompt record and the span inserted `open` with its ledger ID (LLM-NFR-11).
   */
  admit(
    info: AttemptInfo,
    request: {
      reservationMicroUsd: number;
      messages: readonly ChatMessage[];
      retrievalManifest: RetrievalManifest | null;
    },
  ): Promise<Admission>;
  /** Settles a sent attempt by reservation ID; an unknown cost keeps the full reservation. */
  settle(reservationId: string, spanId: string, answer: TransportAnswer): Promise<void>;
  /** Releases the reservation of an attempt that was never charged. */
  release(reservationId: string): Promise<void>;
  /** Ends the span, stores validated content under the key and appends the `llm_call` event. */
  finish(
    info: AttemptInfo,
    spanId: string,
    outcome: {
      status: LlmCallResult<unknown>['status'];
      code: string | null;
      answer: TransportAnswer;
      /** Set only when the answer validated: the content to cache under the key. */
      cache: { keyHash: string; value: unknown } | null;
      /** The first attempt of a call that was never sent gives its allowance back. */
      restoreAllowance: boolean;
    },
  ): Promise<void>;
}

export interface CallerOptions {
  transport: LlmTransport;
  recorder: CallRecorder;
  /** The AI effort the job was admitted with (default `medium`). */
  effort?: AiEffort;
  /** The job's fixture scenario (`fixture:<id>` tag); null when none. */
  scenarioId: string | null;
  signal?: AbortSignal;
  /** Epoch milliseconds after which no retry starts (the job's attempt deadline). */
  deadline?: () => number | null;
  /** Per-attempt timeout; the transport's default when absent. */
  timeoutMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

const isTask = (task: string): task is Task => Object.hasOwn(TASK_PROFILE, task);

const jsonSchemas = new Map<Task, object>();
/** The task's output schema as JSON Schema, for routes with strict structured output. */
function jsonSchemaOf(task: Task): object {
  let schema = jsonSchemas.get(task);
  if (!schema) {
    schema = z.toJSONSchema(TASK_OUTPUT_SCHEMA[task], { io: 'output' }) as object;
    jsonSchemas.set(task, schema);
  }
  return schema;
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

export function createCaller(options: CallerOptions): LlmPort {
  const { transport, recorder } = options;
  const requestedEffort = options.effort ?? 'medium';
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const calls = new Map<string, number>();

  return {
    async call<T>(req: LlmCallRequest<T>): Promise<LlmCallResult<T>> {
      const origin = transport.origin;
      const callNo = (calls.get(req.task) ?? 0) + 1;
      calls.set(req.task, callNo);
      const promptVersion = req.promptVersion ?? `${req.task}@unversioned`;
      const promptHash = hashCanonical(req.messages);
      const base = { origin, cached: false, attempt: callNo, usage: null, costMicroUsd: null };
      const info = (
        retry: number,
        route: 'primary' | 'fallback',
        model: string,
        effort: AiEffort = requestedEffort,
      ): AttemptInfo => ({
        task: req.task,
        effort,
        callNo,
        retry,
        route,
        model: model.slice(0, 120),
        origin,
        promptVersion,
        promptHash,
        contextHash: req.contextHash,
        repair: req.repair === true,
        startedAt: new Date(now()),
      });
      const blocked = async (at: AttemptInfo, code: string): Promise<LlmCallResult<T>> => {
        await recorder.refuse(at, code);
        return { ...base, status: 'blocked', code };
      };

      if (!isTask(req.task)) return blocked(info(0, 'primary', 'unrouted'), 'E_ROUTE_UNAVAILABLE');
      const task = req.task;
      /** Set once an answer was cut off, and kept for the rest of the call. */
      let moreRoom = false;
      const attemptRequest = (route: 'primary' | 'fallback'): AttemptRequest => ({
        task,
        effort: requestedEffort,
        messages: req.messages,
        promptVersion,
        route,
        callNo,
        scenarioId: options.scenarioId,
        jsonSchema: () => jsonSchemaOf(task),
        ...(moreRoom ? { moreRoom } : {}),
      });

      const first = transport.plan(attemptRequest('primary'));
      if (!first.ok) return blocked(info(0, 'primary', first.model ?? 'unrouted'), first.code);

      const keyHash = cacheKeyOf({
        origin,
        source: origin === 'fixture' ? (options.scenarioId ?? 'unknown') : first.model,
        task,
        promptVersion,
        contextHash: req.contextHash,
        messages: req.messages,
        retrievalManifest: req.retrievalManifest ?? null,
        settings: {
          maxOutputTokens: first.maxOutputTokens,
          output: first.output,
          reasoningEffort: first.reasoningEffort,
        },
      });
      const cached = await recorder.cached(keyHash);
      if (cached !== undefined) {
        const parsed = req.schema.safeParse(cached);
        if (parsed.success) {
          await recorder.hit(info(0, 'primary', first.model));
          return { ...base, cached: true, costMicroUsd: 0, status: 'ok', value: parsed.data };
        }
      }

      let plan: Extract<Plan, { ok: true }> = first;
      let route: 'primary' | 'fallback' = 'primary';
      /** Attempts that failed on the way, not on their length. */
      let failures = 0;
      for (let retry = 0; ; retry++) {
        if (retry > 0) {
          // The second retry moves to the fallback route when the task has one (A§10.2).
          const fallback =
            failures === MAX_TRANSPORT_RETRIES ? transport.plan(attemptRequest('fallback')) : null;
          const next = fallback?.ok ? fallback : transport.plan(attemptRequest('primary'));
          route = fallback?.ok ? 'fallback' : 'primary';
          if (!next.ok) return blocked(info(retry, route, next.model ?? 'unrouted'), next.code);
          plan = next;
        }
        const at = {
          ...info(retry, route, plan.model, plan.effort),
          maxOutputTokens: plan.maxOutputTokens,
        };
        const admitted = await recorder.admit(at, {
          reservationMicroUsd: plan.reservationMicroUsd,
          messages: req.messages,
          retrievalManifest: req.retrievalManifest ?? null,
        });
        if (!admitted.ok) return blocked(at, admitted.code);

        let answer: TransportAnswer;
        try {
          answer = await transport.send(attemptRequest(route), plan, {
            ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
            ...(options.signal ? { signal: options.signal } : {}),
          });
        } catch {
          // The request may have reached the provider: the reservation keeps counting (unknown).
          answer = {
            status: 'error',
            code: 'E_GATEWAY_UNAVAILABLE',
            value: undefined,
            servedModel: null,
            usage: null,
            costMicroUsd: null,
            costSource: null,
            latencyMs: Math.max(0, now() - at.startedAt.getTime()),
            retryable: false,
            retryAfterMs: null,
          };
        }
        const charged = answer.status !== 'blocked';
        if (charged) await recorder.settle(admitted.reservationId, admitted.spanId, answer);
        else await recorder.release(admitted.reservationId);

        let status: LlmCallResult<T>['status'] = answer.status;
        let code = answer.code;
        let value: T | undefined;
        if (answer.status === 'ok') {
          const parsed = req.schema.safeParse(answer.value);
          if (parsed.success) value = parsed.data;
          else {
            status = 'invalid';
            code = 'E_SCHEMA_INVALID';
          }
        }
        await recorder.finish(at, admitted.spanId, {
          status,
          code,
          answer,
          cache: status === 'ok' ? { keyHash, value: answer.value } : null,
          restoreAllowance: retry === 0 && !charged,
        });

        const outcome = { ...base, usage: answer.usage, costMicroUsd: answer.costMicroUsd };
        if (status === 'ok' && value !== undefined) return { ...outcome, status: 'ok', value };

        const until = options.deadline?.() ?? null;
        if (
          status === 'incomplete' &&
          !moreRoom &&
          transport.origin === 'live' &&
          !options.signal?.aborted &&
          (until === null || now() + answer.latencyMs * MORE_ROOM_TIME < until)
        ) {
          moreRoom = true;
          continue;
        }

        const wait = answer.retryAfterMs ?? RETRY_BACKOFF_MS[failures] ?? 0;
        const retryable =
          status === 'error' &&
          answer.retryable &&
          failures < MAX_TRANSPORT_RETRIES &&
          !options.signal?.aborted &&
          wait <= MAX_RETRY_WAIT_MS &&
          (until === null || now() + wait < until);
        if (!retryable) {
          const failure = status === 'ok' ? 'invalid' : status;
          return {
            ...outcome,
            status: failure,
            code: code ?? (failure === 'invalid' ? 'E_SCHEMA_INVALID' : 'E_GATEWAY_UNAVAILABLE'),
          };
        }
        failures += 1;
        await sleep(wait, options.signal);
      }
    },
  };
}
