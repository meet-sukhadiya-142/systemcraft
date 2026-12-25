import type { TaskId } from '@systemcraft/domain';
import {
  type ChatRequest,
  type DirectTransport,
  type PresetName,
  PRESETS,
  type RatesCard,
  RATES_CARD,
} from '@systemcraft/llm';
import { CANDIDATES, PROMPTS } from './prompts.js';

// The dry run (module 09 LLM-04 "If no bound exists"): the probe end to end against a local double that answers
// every prompt with a synthetic, schema-valid answer and the full proxy headers, at no cost and with no network.

const ANSWERS: Record<TaskId, unknown> = {
  extract: {
    domain: 'generic',
    summary: 'Dry-run extraction',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  },
  advisor_plan: {
    intent: 'what_if',
    steps: [{ tool: 'runSurge', multiplier: { kind: 'input', id: 'q1' }, mode: 'sustained' }],
  },
  topology: { nodes: [], edges: [] },
  architect_moves: { moves: [] },
  report: { claimIds: [], prosCons: [], notes: [] },
  draft_explain: { claimIds: [], prosCons: [], notes: [] },
  advisor_answer: { claimIds: [], prosCons: [], notes: [] },
  architect_explain: { claimIds: [], prosCons: [], notes: [] },
  review: { findings: [] },
};

function answerFor(request: ChatRequest): unknown {
  const prompt = PROMPTS.find(
    (p) => p.messages.at(-1)?.content === request.messages.at(-1)?.content,
  );
  if (!prompt) return {};
  if (prompt.task === 'review' && prompt.planted) {
    return {
      findings: [
        {
          item: prompt.planted.item,
          severity: 'warn',
          nodeIds: [prompt.planted.nodeId],
          rationale: 'Dry run: the planted issue.',
          factIds: ['cb-stop-calling'],
          claimIds: [],
          confidence: 'high',
        },
      ],
    };
  }
  return ANSWERS[prompt.task];
}

export function dryRunTransport(
  preset: PresetName,
  options: { headers?: boolean } = {},
): DirectTransport & { calls: number } {
  const headers = options.headers ?? true;
  const models = [
    ...Object.values(PRESETS[preset].efforts.medium).flatMap((r) => [r.primary, r.fallback]),
    ...Object.values(CANDIDATES[preset]).flat(),
  ].filter((m): m is string => typeof m === 'string');
  const state = {
    calls: 0,
    body: (request: ChatRequest) =>
      JSON.stringify({ ...request, max_tokens: request.maxOutputTokens }),
    async listModels() {
      return [...new Set(models)].sort();
    },
    async chat(request: ChatRequest) {
      state.calls += 1;
      return {
        text: JSON.stringify(answerFor(request)),
        refusal: null,
        finishReason: 'stop',
        usage: { inputTokens: 100, outputTokens: 50 },
        servedModel: request.model,
        proxyCostUsd: headers ? 0 : null,
        proxy: headers
          ? {
              attemptedRetries: 0,
              attemptedFallbacks: 0,
              modelId: `dry-${request.model}`,
              callId: `dry-${state.calls}`,
              keySpendUsd: null,
            }
          : {
              attemptedRetries: null,
              attemptedFallbacks: null,
              modelId: null,
              callId: null,
              keySpendUsd: null,
            },
      };
    },
  };
  return state;
}

/** The dry run sends nothing, so the app cap is its bound source. */
export const dryRunRates = (): RatesCard => ({
  ...RATES_CARD,
  appCap: { source: 'Dry run: the probe double sends no request', confirmedAt: '2026-12-23' },
});

export const dryRunAttribution = async () => (modelId: string) =>
  modelId.startsWith('dry-') ? modelId.slice(4) : null;
