import { type Executor, schema } from '@systemcraft/db';
import { hashCanonical } from '@systemcraft/domain';
import { and, eq } from 'drizzle-orm';

const { llmCache } = schema;

// Module 08 §2.5 "LLM cache port" (CONTRACTS §8 `LlmCachePort`): only admitted (validated) content is
// written, and every read is scoped by project, so another project can never hit an entry (JOB-NFR-06).
// The cache is never the demo mechanism; replays use explicit recordings.

export interface CacheKeyInput {
  task: string;
  model: string;
  promptVersion: string;
  contextHash: string;
  messages: { role: string; content: string }[];
}

export const cacheKeyOf = (input: CacheKeyInput) => hashCanonical(input);

export interface LlmCache {
  get(db: Executor, projectId: string, keyHash: string): Promise<{ response: unknown } | null>;
  put(
    db: Executor,
    entry: {
      projectId: string;
      keyHash: string;
      model: string;
      promptVersion: string;
      contextHash: string;
      response: unknown;
      usage: { inputTokens: number; outputTokens: number } | null;
    },
  ): Promise<void>;
}

export function createLlmCache(): LlmCache {
  return {
    async get(db, projectId, keyHash) {
      const [row] = await db
        .select({ response: llmCache.response })
        .from(llmCache)
        .where(and(eq(llmCache.projectId, projectId), eq(llmCache.keyHash, keyHash)));
      return row ? { response: row.response } : null;
    },

    async put(db, entry) {
      await db
        .insert(llmCache)
        .values({
          projectId: entry.projectId,
          keyHash: entry.keyHash,
          model: entry.model,
          promptVersion: entry.promptVersion,
          contextHash: entry.contextHash,
          response: entry.response,
          usage: entry.usage,
        })
        .onConflictDoNothing();
    },
  };
}
