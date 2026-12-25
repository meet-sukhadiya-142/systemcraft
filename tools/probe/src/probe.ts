import { TASK_OUTPUT_SCHEMA } from '@systemcraft/domain';
import {
  type ChatRequest,
  type ChatResponse,
  classifyFailure,
  costMicroUsd,
  createMemoryBudget,
  type DirectTransport,
  INPUT_TOKEN_LIMIT,
  OUTPUT_CAPS,
  type PresetName,
  type Profile,
  type ProviderConfig,
  RATES_CARD,
  type RatesCard,
  rateOf,
  reservationFor,
  usdToMicro,
} from '@systemcraft/llm';
import { CANDIDATES, LATENCY_BAR_MS, PROMPTS, type ProbePrompt } from './prompts.js';

// The isolated probe and route qualification (module 09 LLM-04, ARCHITECTURE §2.2). It runs only with APP_ENV=spike,
// spends at most $1.00 including retries through the same reservation rule as every paid call, and stops early:
// on discovery (a routed default is not listed), on attribution (neither /v1/model/info nor an organiser mapping can
// tell which model answered), on rates (no sourced rate and accepted bound source), and after the single bounded
// header-check call when the proxy's attempt-count or deployment headers are missing. The report holds no prompts,
// responses, keys or identifiers.

export const PROBE_CAP_USD = 1;
const PROFILE_ORDER: readonly Profile[] = ['critic', 'design', 'explain', 'fast'];

export class ProbeRefused extends Error {}

export type Verdict =
  | 'qualified (deterministic bars)'
  | 'not qualified (bars)'
  | 'not qualified (budget)'
  | 'not qualified (rates)'
  | 'not qualified (headers)'
  | 'not qualified (attribution)'
  | 'not listed';

export interface CandidateReport {
  profile: Profile;
  model: string;
  role: 'default' | 'alternative';
  verdict: Verdict;
  prompts: number;
  schemaValid: number;
  attributed: number;
  maxLatencyMs: number | null;
  costMicroUsd: number;
  planted?: { found: number; of: number };
}

export interface ProbeReport {
  mode: 'dry_run' | 'live';
  preset: PresetName;
  stoppedAt: 'discovery' | 'attribution' | 'rates' | 'headers' | null;
  /** The O-2/O-8 status line. */
  status: string;
  headers: Record<
    'attemptedRetries' | 'attemptedFallbacks' | 'modelId' | 'callId' | 'responseCost',
    boolean
  > | null;
  capabilities: Record<
    'json_object' | 'proxy_cost_header' | 'call_id_header',
    'supported' | 'unsupported' | 'unknown'
  >;
  candidates: CandidateReport[];
  spend: { capMicroUsd: number; committedMicroUsd: number; calls: number };
  /** G0–G8 need the AI pipelines; only the deterministic bars run here. Rubric scores follow in LLM-05. */
  gates: string;
}

export interface ProbeOptions {
  appEnv: string;
  preset: PresetName;
  provider: ProviderConfig;
  transport: DirectTransport;
  rates?: RatesCard;
  /**
   * Resolves an `x-litellm-model-id` to the model it belongs to, from `GET /v1/model/info` or the organisers'
   * deployment-to-model mapping; null when neither source exists (then nothing can qualify).
   */
  attribution: () => Promise<((modelId: string) => string | null) | null>;
  mode?: 'dry_run' | 'live';
  now?: () => number;
}

type Outcome =
  | { kind: 'answer'; response: ChatResponse; latencyMs: number; costMicroUsd: number }
  | { kind: 'error'; latencyMs: number; status: number | null }
  | { kind: 'blocked'; reason: 'rates' | 'budget' | 'context' };

export async function runProbe(options: ProbeOptions): Promise<ProbeReport> {
  if (options.appEnv !== 'spike') {
    throw new ProbeRefused(
      'The probe runs only with APP_ENV=spike, on an approved machine, never beside a server.',
    );
  }
  const rates = options.rates ?? RATES_CARD;
  const now = options.now ?? (() => performance.now());
  const { provider, transport } = options;
  const budget = createMemoryBudget(PROBE_CAP_USD);
  let calls = 0;
  const report: ProbeReport = {
    mode: options.mode ?? 'live',
    preset: options.preset,
    stoppedAt: null,
    status: 'running',
    headers: null,
    capabilities: {
      json_object: 'unknown',
      proxy_cost_header: 'unknown',
      call_id_header: 'unknown',
    },
    candidates: [],
    spend: { capMicroUsd: PROBE_CAP_USD * 1_000_000, committedMicroUsd: 0, calls: 0 },
    gates:
      'G0–G8 not run: the probe checks schema validity, latency, attribution and planted issues only; gate checks and blind rubric scores follow in LLM-05',
  };
  const finish = (stoppedAt: ProbeReport['stoppedAt'], status: string) => {
    report.stoppedAt = stoppedAt;
    report.status = status;
    report.spend = {
      capMicroUsd: PROBE_CAP_USD * 1_000_000,
      committedMicroUsd: budget.summary().committedMicroUsd,
      calls,
    };
    return report;
  };
  const defaults = (profile: Profile) => provider.efforts.medium[profile];
  const everyCandidate = (verdict: Verdict) =>
    (['fast', 'design', 'explain', 'critic'] as const).flatMap((profile) => {
      const primary = defaults(profile).primary;
      return [
        ...(primary ? [{ profile, model: primary, role: 'default' as const }] : []),
        ...CANDIDATES[options.preset][profile].map((model) => ({
          profile,
          model,
          role: 'alternative' as const,
        })),
      ].map((c) => empty(c.profile, c.model, c.role, verdict));
    });

  // 1. Discovery: GET /v1/models costs nothing; the probe stops on a missing default.
  let listed: Set<string>;
  try {
    listed = new Set(await transport.listModels({ timeoutMs: provider.checkTimeoutMs }));
  } catch (error) {
    return finish('discovery', `blocked: discovery failed (${classifyFailure(error).reason})`);
  }
  const missing = (['fast', 'design', 'explain', 'critic'] as const)
    .map((p) => defaults(p).primary)
    .filter((m): m is string => m !== null && !listed.has(m));
  if (missing.length > 0) {
    report.candidates = everyCandidate('not listed');
    return finish('discovery', `blocked: ${missing.length} routed default(s) not listed`);
  }

  // 2. Attribution before any paid call.
  const resolve = await options.attribution();
  if (!resolve) {
    report.candidates = everyCandidate('not qualified (attribution)');
    return finish('attribution', 'blocked: attribution unavailable');
  }

  // 3. A sourced rate and an accepted bound source, or nothing is sent.
  const fastDefault = defaults('fast').primary!;
  if (!reservationFor(fastDefault, 0, 1, 'spike', rates).ok) {
    report.candidates = everyCandidate('not qualified (rates)');
    return finish('rates', 'blocked: rates unconfirmed');
  }

  async function attempt(
    prompt: ProbePrompt,
    model: string,
    role: 'default' | 'alternative',
  ): Promise<Outcome> {
    const route = defaults(prompt.profile);
    const chat: ChatRequest = {
      model,
      messages: prompt.messages,
      maxOutputTokens: OUTPUT_CAPS[prompt.task],
      responseFormat: { type: 'json_object' },
      ...(role === 'default' && route.reasoningEffort
        ? { reasoningEffort: route.reasoningEffort }
        : {}),
    };
    const bytes = Buffer.byteLength(transport.body(chat), 'utf8');
    const reservation = reservationFor(model, bytes, chat.maxOutputTokens, 'spike', rates);
    if (!reservation.ok) return { kind: 'blocked', reason: 'rates' };
    if (bytes + reservation.overheadTokens > INPUT_TOKEN_LIMIT)
      return { kind: 'blocked', reason: 'context' };
    const id = budget.reserve(reservation.microUsd);
    if (id === null) return { kind: 'blocked', reason: 'budget' };
    calls += 1;
    const started = now();
    try {
      const response = await transport.chat(chat, { timeoutMs: provider.requestTimeoutMs });
      const latencyMs = Math.round(now() - started);
      const rate = rateOf(model, rates);
      const known =
        response.proxyCostUsd !== null
          ? usdToMicro(response.proxyCostUsd)
          : response.usage && rate
            ? costMicroUsd(rate, response.usage.inputTokens, response.usage.outputTokens)
            : null;
      // Every billable proxy attempt counts: a retry or fallback, or a missing count, keeps the full reservation.
      const omittedMeanZero = rates.proxyHeaders !== null;
      const single =
        (response.proxy.attemptedRetries ?? (omittedMeanZero ? 0 : null)) === 0 &&
        (response.proxy.attemptedFallbacks ?? (omittedMeanZero ? 0 : null)) === 0;
      budget.settle(id, single ? known : null);
      return {
        kind: 'answer',
        response,
        latencyMs,
        costMicroUsd: single && known !== null ? known : reservation.microUsd,
      };
    } catch (error) {
      budget.settle(id, null);
      return {
        kind: 'error',
        latencyMs: Math.round(now() - started),
        status: classifyFailure(error).status,
      };
    }
  }

  // 4. The header check: one bounded call, the shortest fast prompt on its default route.
  const fastPrompts = PROMPTS.filter((p) => p.profile === 'fast');
  const shortest = fastPrompts.reduce((a, b) =>
    JSON.stringify(a.messages).length <= JSON.stringify(b.messages).length ? a : b,
  );
  const first = await attempt(shortest, fastDefault, 'default');
  if (first.kind !== 'answer') {
    report.candidates = everyCandidate('not qualified (headers)');
    return finish(
      'headers',
      first.kind === 'blocked'
        ? `blocked: ${first.reason}`
        : `blocked: the header-check call failed (HTTP ${first.status ?? 'none'})`,
    );
  }
  const h = first.response.proxy;
  report.headers = {
    attemptedRetries: h.attemptedRetries !== null,
    attemptedFallbacks: h.attemptedFallbacks !== null,
    modelId: h.modelId !== null,
    callId: h.callId !== null,
    responseCost: first.response.proxyCostUsd !== null,
  };
  report.capabilities.json_object = 'supported';
  report.capabilities.proxy_cost_header = report.headers.responseCost ? 'supported' : 'unsupported';
  report.capabilities.call_id_header = report.headers.callId ? 'supported' : 'unsupported';
  const countsKnown =
    (report.headers.attemptedRetries && report.headers.attemptedFallbacks) ||
    rates.proxyHeaders !== null;
  if (!countsKnown || !report.headers.modelId) {
    report.candidates = everyCandidate('not qualified (headers)');
    return finish(
      'headers',
      'blocked: proxy attempt-count or deployment headers missing; escalate to the organisers',
    );
  }

  // 5. Defaults on all twenty prompts, then alternatives (critic, design, explain, fast) while the cap allows.
  const outcomes = new Map<string, Outcome>([[`${shortest.id}|${fastDefault}`, first]]);
  let outOfBudget = false;
  async function run(
    profile: Profile,
    model: string,
    role: 'default' | 'alternative',
  ): Promise<CandidateReport> {
    if (!listed.has(model)) return empty(profile, model, role, 'not listed');
    if (!rateOf(model, rates)) return empty(profile, model, role, 'not qualified (rates)');
    if (outOfBudget) return empty(profile, model, role, 'not qualified (budget)');
    const prompts = PROMPTS.filter((p) => p.profile === profile);
    const results: { prompt: ProbePrompt; outcome: Outcome }[] = [];
    for (const prompt of prompts) {
      const key = `${prompt.id}|${model}`;
      const outcome = outcomes.get(key) ?? (await attempt(prompt, model, role));
      outcomes.set(key, outcome);
      if (outcome.kind === 'blocked' && outcome.reason === 'budget') {
        outOfBudget = true;
        return empty(profile, model, role, 'not qualified (budget)');
      }
      results.push({ prompt, outcome });
    }
    return score(profile, model, role, results, resolve!);
  }

  for (const profile of ['fast', 'design', 'explain', 'critic'] as const) {
    report.candidates.push(await run(profile, defaults(profile).primary!, 'default'));
  }
  for (const profile of PROFILE_ORDER) {
    for (const model of CANDIDATES[options.preset][profile]) {
      report.candidates.push(await run(profile, model, 'alternative'));
    }
  }
  return finish(null, outOfBudget ? 'complete: the cap stopped some alternatives' : 'complete');
}

function empty(
  profile: Profile,
  model: string,
  role: 'default' | 'alternative',
  verdict: Verdict,
): CandidateReport {
  return {
    profile,
    model,
    role,
    verdict,
    prompts: 0,
    schemaValid: 0,
    attributed: 0,
    maxLatencyMs: null,
    costMicroUsd: 0,
  };
}

function parseJson(text: string | null): unknown {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function score(
  profile: Profile,
  model: string,
  role: 'default' | 'alternative',
  results: { prompt: ProbePrompt; outcome: Outcome }[],
  resolve: (modelId: string) => string | null,
): CandidateReport {
  let schemaValid = 0;
  let attributed = 0;
  let maxLatencyMs = 0;
  let costMicroUsd = 0;
  let found = 0;
  let planted = 0;
  for (const { prompt, outcome } of results) {
    if (outcome.kind === 'blocked') continue;
    maxLatencyMs = Math.max(maxLatencyMs, outcome.latencyMs);
    if (outcome.kind !== 'answer') continue;
    costMicroUsd += outcome.costMicroUsd;
    const value = parseJson(outcome.response.text);
    const parsed = TASK_OUTPUT_SCHEMA[prompt.task].safeParse(value);
    if (parsed.success) schemaValid += 1;
    const { modelId, attemptedFallbacks } = outcome.response.proxy;
    if (attemptedFallbacks === 0 && modelId !== null && resolve(modelId) === model) attributed += 1;
    if (prompt.planted) {
      planted += 1;
      const findings = parsed.success
        ? (parsed.data as { findings: { item: string; nodeIds: string[] }[] }).findings
        : [];
      if (
        findings.some(
          (f) => f.item === prompt.planted!.item && f.nodeIds.includes(prompt.planted!.nodeId),
        )
      ) {
        found += 1;
      }
    }
  }
  const n = results.length;
  const bars =
    schemaValid === n &&
    attributed === n &&
    maxLatencyMs <= LATENCY_BAR_MS[profile] &&
    (profile !== 'critic' || found >= 3);
  return {
    profile,
    model,
    role,
    verdict: bars ? 'qualified (deterministic bars)' : 'not qualified (bars)',
    prompts: n,
    schemaValid,
    attributed,
    maxLatencyMs,
    costMicroUsd,
    ...(profile === 'critic' ? { planted: { found, of: planted } } : {}),
  };
}
