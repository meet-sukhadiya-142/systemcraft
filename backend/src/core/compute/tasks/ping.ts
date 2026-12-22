import { threadId } from 'node:worker_threads';

/** Proves the pool plumbing; `delayMs` lets tests exercise time limits. */
export async function ping(
  input: { delayMs?: number } = {},
): Promise<{ pong: true; threadId: number }> {
  if (input.delayMs) await new Promise((resolve) => setTimeout(resolve, input.delayMs));
  return { pong: true, threadId };
}
