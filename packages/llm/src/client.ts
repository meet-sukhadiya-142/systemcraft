import { z } from 'zod';
import {
  canonicalJson,
  sha256Hex,
  TASK_OUTPUT_SCHEMA,
  type BudgetLedgerPort,
  type LLMClient,
  type LLMRequest,
  type LLMResult,
  type LlmCachePort,
  type LlmFailureStatus,
  type LlmSpanPort,
  type PromptStorePort,
  type RatesCard,
  type TaskId,
} from '@systemcraft/domain';
import { authorisePaidAttempt, settlementFor, type Authorisation } from './budget.js';
import { llmCacheKey } from './cache-key.js';
import {
  NO_PROXY_HEADERS,
  type PreparedRequest,
  type Transport,
  type TransportOutcome,
  type Usage,
} from './port.js';
import { OUTPUT_CAPS, routeFor, type ModelRoutes } from './routes.js';
import { guardInputTokens, utf8Bytes, type TokenCounter } from './tokens.js';
import { FIXTURE_MODEL } from './transports/fixture.js';

// DEV-3 §4 call order: authorise scope → route by task → trace → exact cache → bounded attempts, each with an input
// check, a reservation, a timeout and the transport → local parse against the task's Zod schema → LLMResult<T>. Gates
// run in the pipeline afterwards. Refused, incomplete, invalid, blocked and error results stay distinct, and nothing
// partial is ever parsed.

/** At most 2 transport retries; the second uses the task's fallback route when one is set (DEV-3 §4 "Retries"). */
export const MAX_TRANSPORT_RETRIES = 2;
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 30_000;
const BACKOFF_MS = 500;

export type LlmClientDeps = {
  /** APP_ENV, part of the cache key. */
  environment: string;
  /** The server builds one client per job; the probe has no job. */
  scope: { projectId: string; jobId: string | null; attempt: number | null };
  transport: Transport;
  /** MODEL_ROUTES; unused by the fixture transport. */
  routes: ModelRoutes;
  rates: RatesCard;
  ledger: BudgetLedgerPort;
  spans: LlmSpanPort;
  prompts: PromptStorePort;
  cache: LlmCachePort;
  /** Verified tokenizers per model; without one, a model needs a confirmed billing bound to pass the input guard. */
  tokenCounters?: readonly TokenCounter[];
  /** LLM_API_KEY_DEMO is configured, so demo-tagged calls use the demo key class. */
  demoKey?: boolean;
  attemptTimeoutMs?: number;
  /** The job attempt's deadline (epoch ms): no attempt or retry starts after it. */
  deadlineMs?: number | null;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** A held attempt's estimate, recorded for headroom and display only (never a reservation). */
  recordEstimate?: (estimate: { task: TaskId; model: string; microUsd: number | null }) => void;
};

const SECRET_PATTERNS = [/\bsk-[A-Za-z0-9_-]{8,}/g, /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi];

function redact(text: string): string {
  return SECRET_PATTERNS.reduce((out, pattern) => out.replace(pattern, '[REDACTED]'), text);
}

/** One paid attempt at a time per process under a single-key hard cap (DEV-3 §4 source 2). */
function createLock() {
  let tail: Promise<void> = Promise.resolve();
  return {
    async acquire(): Promise<() => void> {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const previous = tail;
      tail = previous.then(() => held);
      await previous;
      return release;
    },
  };
}
const singleKeyLock = createLock();

function parseContent<T>(content: unknown, schema: z.ZodType<T>) {
  let value: unknown = content;
  if (typeof content === 'string') {
    try {
      value = JSON.parse(content);
    } catch {
      return null;
    }
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed : null;
}

async function sendWithTimeout(
  prepared: PreparedRequest,
  timeoutMs: number,
): Promise<TransportOutcome> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<TransportOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({
        kind: 'error',
        code: 'E_GATEWAY_UNAVAILABLE',
        retryable: true,
        retryAfterMs: null,
        proxy: NO_PROXY_HEADERS,
      });
    }, timeoutMs);
  });
  try {
    return await Promise.race([prepared.send(controller.signal), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export function createLlmClient(deps: LlmClientDeps): LLMClient {
  const now = deps.now ?? Date.now;
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const origin = deps.transport.origin;
  const live = origin === 'live';
  // Fixtures have no tokenizer: their bound is the body's UTF-8 bytes plus the estimate allowance.
  const counters: readonly TokenCounter[] = live
    ? (deps.tokenCounters ?? [])
    : [
        {
          model: FIXTURE_MODEL,
          countInputTokens: (body) => utf8Bytes(body) + deps.rates.estimateOverheadTokens,
        },
      ];

  async function call<T>(req: LLMRequest<T>): Promise<LLMResult<T>> {
    let costMicroUsd: number | null = 0;
    const fail = (
      status: LlmFailureStatus,
      code: string,
      attempt: number,
      usage: Usage | null = null,
    ): LLMResult<T> => ({ origin, cached: false, attempt, usage, costMicroUsd, status, code });

    if (req.projectId !== deps.scope.projectId) return fail('blocked', 'E_ACCESS_DENIED', 0);
    const route = live
      ? routeFor(deps.routes, req.task)
      : { primary: FIXTURE_MODEL, fallback: null };
    if (route === null) return fail('blocked', 'E_ROUTE_UNAVAILABLE', 0);

    const tags = req.tags ?? [];
    const tag = tags.includes('demo') ? 'demo' : null;
    const keyClass = tag === 'demo' && deps.demoKey === true ? 'demo' : 'main';
    const outputCap = OUTPUT_CAPS[req.task];
    const schemaName = TASK_OUTPUT_SCHEMA[req.task];
    const jsonSchema = z.toJSONSchema(req.schema);
    const promptHash = sha256Hex(canonicalJson(req.messages));
    const keyHash = llmCacheKey({
      environment: deps.environment,
      projectId: req.projectId,
      task: req.task,
      route: `${deps.transport.revision({ task: req.task, model: route.primary, tags })}|${route.fallback ?? ''}`,
      settings: { outputCap, keyClass },
      promptVersion: req.promptVersion,
      schemaDigest: sha256Hex(canonicalJson(jsonSchema)),
      messages: req.messages,
      tools: [],
      contextHash: req.contextHash,
      retrievalManifest: req.retrievalManifest,
    });

    const hit = await deps.cache.get(req.projectId, keyHash);
    const cachedValue = hit === null ? null : req.schema.safeParse(hit.response);
    if (hit !== null && cachedValue?.success === true) {
      const { spanId } = await deps.spans.open({
        task: req.task,
        ledgerId: null,
        attempt: 0,
        origin,
        model: route.primary,
        promptVersion: req.promptVersion,
        promptHash,
      });
      await deps.spans.close(spanId, 'ok', {
        origin,
        model: route.primary,
        promptVersion: req.promptVersion,
        promptHash,
        promptRef: null,
        ledgerId: null,
        tokensIn: null,
        tokensOut: null,
        costMicroUsd: 0,
        cacheHit: true,
        attempt: 0,
        servedModel: null,
        servedDeploymentId: null,
        attemptedRetries: null,
        attemptedFallbacks: null,
        costSource: null,
      });
      return {
        origin,
        cached: true,
        attempt: 0,
        usage: hit.usage,
        costMicroUsd: 0,
        status: 'ok',
        value: cachedValue.data,
      };
    }

    for (let attempt = 1; ; attempt += 1) {
      const deadline = deps.deadlineMs ?? null;
      const remainingMs = deadline === null ? Number.POSITIVE_INFINITY : deadline - now();
      if (remainingMs <= 0) return fail('error', 'E_DEADLINE', attempt);
      const model =
        attempt > MAX_TRANSPORT_RETRIES && route.fallback !== null ? route.fallback : route.primary;
      const prepared = deps.transport.prepare({
        task: req.task,
        model,
        messages: req.messages,
        schemaName,
        jsonSchema,
        outputCap,
        promptVersion: req.promptVersion,
        tags,
        keyClass,
      });

      const auth: Authorisation | null = live
        ? authorisePaidAttempt({
            card: deps.rates,
            model,
            requestBytes: prepared.requestBytes,
            outputCap,
          })
        : null;
      const bound = auth?.ok === true && auth.source === 'billing_bound' ? auth : null;
      const guard = guardInputTokens({
        body: prepared.body,
        requestBytes: prepared.requestBytes,
        messages: req.messages,
        servedBy: bound?.servedBy ?? [model],
        counters,
        confirmedOverheadTokens: bound?.overheadTokens ?? null,
        outputCap,
      });
      if (!guard.ok) return fail('blocked', 'E_CONTEXT_LIMIT', attempt);

      let reservationId: string | null = null;
      let release: (() => void) | null = null;
      if (auth !== null) {
        if (!auth.ok) {
          deps.recordEstimate?.({ task: req.task, model, microUsd: auth.estimateMicroUsd });
          return fail('blocked', auth.code, attempt);
        }
        if (auth.source === 'hard_caps_single_key') release = await singleKeyLock.acquire();
        const reservation = await deps.ledger.reserve({
          jobId: deps.scope.jobId,
          attempt: deps.scope.attempt,
          task: req.task,
          model,
          microUsd: auth.reserveMicroUsd,
          tag,
          keyClass,
          keySpendBeforeMicroUsd: null,
        });
        if (!reservation.ok) {
          release?.();
          // A single-key cap that does not fit the class headroom bounds nothing: the call is held.
          const held =
            auth.source === 'hard_caps_single_key' && reservation.code === 'E_BUDGET_BLOCKED';
          return fail('blocked', held ? 'E_RATES_UNCONFIRMED' : reservation.code, attempt);
        }
        reservationId = reservation.reservationId;
      }

      let outcome: TransportOutcome;
      try {
        const { spanId } = await deps.spans.open({
          task: req.task,
          ledgerId: reservationId,
          attempt,
          origin,
          model,
          promptVersion: req.promptVersion,
          promptHash,
        });
        const promptRef = await deps.prompts.save({
          spanId,
          promptVersion: req.promptVersion,
          promptHash,
          redactedMessages: req.messages.map(({ role, content }) => ({
            role,
            text: redact(content),
          })),
          retrievalManifest: req.retrievalManifest,
        });
        outcome = await sendWithTimeout(
          prepared,
          Math.min(deps.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS, remainingMs),
        );
        const usage = outcome.kind === 'error' ? null : outcome.usage;
        let attemptCost: number | null = 0;
        let costSource: 'proxy' | 'usage_rates' | null = null;
        if (reservationId !== null && auth?.ok === true) {
          const settlement = settlementFor({
            card: deps.rates,
            model,
            proxy: outcome.proxy,
            usage,
            spanId,
            maxAttempts: auth.source === 'billing_bound' ? auth.maxAttempts : null,
          });
          await deps.ledger.settle(reservationId, settlement.costMicroUsd, settlement.meta);
          attemptCost = settlement.costMicroUsd;
          costSource = settlement.meta.costSource;
        }
        costMicroUsd =
          costMicroUsd === null || attemptCost === null ? null : costMicroUsd + attemptCost;
        await deps.spans.close(spanId, outcome.kind === 'error' ? 'error' : 'ok', {
          origin,
          model,
          promptVersion: req.promptVersion,
          promptHash,
          promptRef,
          ledgerId: reservationId,
          tokensIn: usage?.inputTokens ?? null,
          tokensOut: usage?.outputTokens ?? null,
          costMicroUsd: attemptCost,
          cacheHit: false,
          attempt,
          servedModel: outcome.proxy.modelGroup,
          servedDeploymentId: outcome.proxy.modelId,
          attemptedRetries: outcome.proxy.attemptedRetries,
          attemptedFallbacks: outcome.proxy.attemptedFallbacks,
          costSource,
        });
      } finally {
        release?.();
      }

      if (outcome.kind === 'error') {
        if (outcome.code === 'E_BUDGET_BLOCKED') return fail('blocked', outcome.code, attempt);
        if (outcome.code === 'E_FIXTURE_MISSING') return fail('error', outcome.code, attempt);
        if (outcome.retryable && attempt <= MAX_TRANSPORT_RETRIES) {
          const waitMs = outcome.retryAfterMs ?? BACKOFF_MS * attempt;
          if (deadline === null || now() + waitMs < deadline) {
            await sleep(waitMs);
            continue;
          }
        }
        return fail('error', outcome.code, attempt);
      }
      if (outcome.kind === 'refusal') return fail('refused', 'E_REFUSED', attempt, outcome.usage);
      if (outcome.finish === 'length') {
        return fail('incomplete', 'E_INCOMPLETE_RESPONSE', attempt, outcome.usage);
      }
      const parsed = parseContent(outcome.content, req.schema);
      if (parsed === null) return fail('invalid', 'E_SCHEMA_INVALID', attempt, outcome.usage);
      await deps.cache.put({
        projectId: req.projectId,
        keyHash,
        model,
        promptVersion: req.promptVersion,
        contextHash: req.contextHash,
        response: parsed.data,
        usage: outcome.usage,
      });
      return {
        origin,
        cached: false,
        attempt,
        usage: outcome.usage,
        costMicroUsd,
        status: 'ok',
        value: parsed.data,
      };
    }
  }

  return { call };
}
