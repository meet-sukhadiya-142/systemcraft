// Input guard (ARCHITECTURE §10.2) and the reservation's input bound (module 09 client specification).

/** Every fully assembled prompt is limited to this many input tokens, whatever the model's window. */
export const INPUT_TOKEN_LIMIT = 100_000;
/** `estimateOverheadTokens` of the rates card: protocol framing a provider may bill on top of the body. */
export const OVERHEAD_TOKENS = 2048;

/**
 * Safe upper bound on billed input tokens: the UTF-8 length of the exact request body plus the overhead.
 * A token is at least one byte for every tokenizer in use, so bytes never under-count.
 */
export const inputTokenBound = (body: string): number =>
  Buffer.byteLength(body, 'utf8') + OVERHEAD_TOKENS;

/** Context-fitting estimate only (GD-24); never a bound. */
export const estimateTokens = (messages: { content: string }[]): number =>
  messages.reduce((sum, m) => sum + Buffer.byteLength(m.content, 'utf8') + 16, 64);
