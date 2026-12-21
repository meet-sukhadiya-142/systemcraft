import type { LLMMessage } from '@systemcraft/domain';

// DEV-3 §4 input guard and A§10.3: every fully assembled prompt is limited to 100,000 input tokens, counted with the
// serving route's verified tokenizer (framing included) or an organiser-confirmed upper bound such as
// requestBytes + overheadTokens. A count that cannot be established is a block (E_CONTEXT_LIMIT), never a pass.

export const MAX_INPUT_TOKENS = 100_000;

/** A verified tokenizer for one model: counts the exact body, protocol framing included. */
export type TokenCounter = {
  model: string;
  countInputTokens(body: string, messages: readonly LLMMessage[]): number;
  /** The route's context window, when known: the input bound plus the output cap must fit it. */
  contextWindowTokens?: number;
};

const encoder = new TextEncoder();

export function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/** GD-24: for context fitting only (UTF-8 bytes + 16 per message + 64). It authorises neither the prompt nor a charge. */
export function estimateFittingTokens(messages: readonly LLMMessage[]): number {
  return messages.reduce((total, message) => total + utf8Bytes(message.content) + 16, 64);
}

export type InputGuard =
  | { ok: true; tokens: number }
  | {
      ok: false;
      reason: 'over_limit' | 'unverified' | 'no_room_for_output';
      tokens: number | null;
    };

/**
 * The upper bound over every model that may serve the request. A model is covered by its verified counter, else by
 * the routed model's confirmed billing bound (`confirmedOverheadTokens`); otherwise the bound cannot be established.
 */
export function guardInputTokens(input: {
  body: string;
  requestBytes: number;
  messages: readonly LLMMessage[];
  servedBy: readonly string[];
  counters: readonly TokenCounter[];
  confirmedOverheadTokens: number | null;
  outputCap: number;
}): InputGuard {
  let bound = 0;
  for (const model of input.servedBy) {
    const counter = input.counters.find((candidate) => candidate.model === model);
    let tokens: number;
    if (counter !== undefined) {
      tokens = counter.countInputTokens(input.body, input.messages);
      if (!Number.isSafeInteger(tokens) || tokens < 0) {
        return { ok: false, reason: 'unverified', tokens: null };
      }
      if (
        counter.contextWindowTokens !== undefined &&
        tokens + input.outputCap > counter.contextWindowTokens
      ) {
        return { ok: false, reason: 'no_room_for_output', tokens };
      }
    } else if (input.confirmedOverheadTokens !== null) {
      tokens = input.requestBytes + input.confirmedOverheadTokens;
    } else {
      return { ok: false, reason: 'unverified', tokens: null };
    }
    bound = Math.max(bound, tokens);
  }
  if (input.servedBy.length === 0) return { ok: false, reason: 'unverified', tokens: null };
  return bound > MAX_INPUT_TOKENS
    ? { ok: false, reason: 'over_limit', tokens: bound }
    : { ok: true, tokens: bound };
}
