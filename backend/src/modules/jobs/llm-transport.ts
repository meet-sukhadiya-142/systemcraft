import {
  type ChatMessage,
  costMicroUsd,
  createDirectTransport,
  createLlmClient,
  type DirectTransport,
  INPUT_TOKEN_LIMIT,
  inputTokenBound,
  OUTPUT_CAPS,
  type ProviderConfig,
  RATES,
  type Routes,
  TASK_PROFILE,
  type Task,
} from '@systemcraft/llm';
import type { FixtureSource } from './fixture-tags.js';

// The transport half of a job's LLM port. `plan` decides the model and the upper-bound reservation before
// anything is reserved; `send` makes the one attempt. Fixture calls are free and answered from recordings;
// live calls go through module 09's client with a budget that holds exactly the reservation already
// written to the ledger, so the client's own cap check and the shared ledger agree.

export type Plan =
  | { ok: true; model: string; reservationMicroUsd: number }
  | {
      ok: false;
      code: 'E_ROUTE_UNAVAILABLE' | 'E_CONTEXT_LIMIT' | 'E_RATES_UNCONFIRMED' | 'E_FIXTURE_MISSING';
      model: string | null;
    };

export interface TransportAnswer {
  status: 'ok' | 'refused' | 'incomplete' | 'error' | 'blocked';
  code: string | null;
  /** The parsed output (JSON) for `ok`; undefined when the text was not JSON. */
  value: unknown;
  servedModel: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  /** Null = unknown: the reservation keeps counting. */
  costMicroUsd: number | null;
  costSource: 'proxy' | 'usage_rates' | null;
  latencyMs: number;
}

export interface SendContext {
  scenarioId: string | null;
  /** 1 for the first call of this task in the job, 2 for the next, and so on. */
  attempt: number;
  signal: AbortSignal;
}

export interface JobLlmTransport {
  origin: 'fixture' | 'live';
  plan(task: string, messages: ChatMessage[]): Plan;
  send(
    task: string,
    messages: ChatMessage[],
    plan: Plan & { ok: true },
    context: SendContext,
  ): Promise<TransportAnswer>;
}

const isTask = (task: string): task is Task => Object.hasOwn(TASK_PROFILE, task);

const parseJson = (text: string | null): unknown => {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export function fixtureTransport(source: FixtureSource): JobLlmTransport {
  return {
    origin: 'fixture',
    plan: () => ({ ok: true, model: 'fixture', reservationMicroUsd: 0 }),
    async send(task, _messages, _plan, context) {
      const started = performance.now();
      const output =
        context.scenarioId === null
          ? undefined
          : await source.read(task, context.scenarioId, context.attempt);
      const latencyMs = Math.round(performance.now() - started);
      const base = { servedModel: null, usage: null, costMicroUsd: 0, costSource: null, latencyMs };
      return output === undefined
        ? { ...base, status: 'error', code: 'E_FIXTURE_MISSING', value: undefined }
        : { ...base, status: 'ok', code: null, value: output };
    },
  };
}

export function liveTransport(provider: ProviderConfig, routes: () => Routes): JobLlmTransport {
  const direct: DirectTransport = createDirectTransport(provider);
  const request = (task: Task, messages: ChatMessage[]) => {
    const route = routes()[TASK_PROFILE[task]];
    return {
      route,
      chat: {
        model: route.primary ?? '',
        messages,
        maxOutputTokens: OUTPUT_CAPS[task],
        reasoningEffort: route.reasoningEffort,
      },
    };
  };

  return {
    origin: 'live',
    plan(task, messages) {
      if (!isTask(task)) return { ok: false, code: 'E_ROUTE_UNAVAILABLE', model: null };
      const { route, chat } = request(task, messages);
      if (route.primary === null) return { ok: false, code: 'E_ROUTE_UNAVAILABLE', model: null };
      const bound = inputTokenBound(direct.body(chat));
      if (bound > INPUT_TOKEN_LIMIT)
        return { ok: false, code: 'E_CONTEXT_LIMIT', model: chat.model };
      const rate = RATES[chat.model];
      if (!rate) return { ok: false, code: 'E_RATES_UNCONFIRMED', model: chat.model };
      return {
        ok: true,
        model: chat.model,
        reservationMicroUsd: costMicroUsd(rate, bound, chat.maxOutputTokens),
      };
    },

    async send(task, messages, plan, context) {
      if (!isTask(task)) throw new Error(`unknown task ${task}`);
      // The ledger already holds this reservation; the client's budget admits exactly that amount once.
      let settled: { cost: number | null } | null = null;
      const prepaid = {
        reserve: (amount: number) => (amount <= plan.reservationMicroUsd ? 'prepaid' : null),
        settle: (_id: string, actual: number | null) => {
          settled = { cost: actual };
        },
        summary: () => ({
          capMicroUsd: plan.reservationMicroUsd,
          committedMicroUsd: plan.reservationMicroUsd,
          openReservations: settled ? 0 : 1,
        }),
      };
      const client = createLlmClient({ provider, budget: prepaid, routes, transport: direct });
      const result = await client.complete({ task, messages, signal: context.signal });
      if (result.status === 'blocked') {
        return {
          status: 'blocked',
          code: result.code,
          value: undefined,
          servedModel: null,
          usage: null,
          costMicroUsd: 0,
          costSource: null,
          latencyMs: 0,
        };
      }
      if (result.status === 'error') {
        return {
          status: 'error',
          code: result.code,
          value: undefined,
          servedModel: null,
          usage: null,
          costMicroUsd: null,
          costSource: null,
          latencyMs: result.latencyMs,
        };
      }
      const known = result.costSource !== 'unknown';
      return {
        status: result.status,
        code: result.code,
        value: result.status === 'ok' ? parseJson(result.text) : undefined,
        servedModel: result.servedModel,
        usage: result.usage,
        costMicroUsd: known ? result.costMicroUsd : null,
        costSource: result.costSource === 'unknown' ? null : result.costSource,
        latencyMs: result.latencyMs,
      };
    },
  };
}
