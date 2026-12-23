import { type Executor, schema, type Tx, withSystem, type Database } from '@systemcraft/db';
import type { PromptRecordResponse } from '@systemcraft/domain';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { newId } from '#core/ids.js';

const { llmPrompts } = schema;

// Module 08 §2.5 "Prompt records" (A§12.4): before each model call the redacted messages and the retrieval
// manifest are stored, project-scoped, for PROMPT_RETENTION_DAYS (7); a daily purge deletes expired rows.

export const REDACTED = '[redacted]';

/** Key-shaped strings: provider keys, bearer tokens and long base64url secrets. */
const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
  /\b[A-Za-z0-9_-]{43}\b/g,
];

/**
 * Removes the configured secrets (access codes, keys, the session secret) and key-shaped strings. The
 * messages hold only this project's data by construction; this is the defence behind that.
 */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 8) out = out.split(secret).join(REDACTED);
  }
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

const messagesSchema = z.array(
  z.strictObject({ role: z.enum(['system', 'user', 'assistant']), text: z.string() }),
);

export interface PromptStore {
  /** Inside the owning transaction, before the transport call; returns the `prm_` reference. */
  store(
    tx: Tx,
    record: {
      projectId: string;
      spanId: string;
      promptVersion: string;
      promptHash: string;
      messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
      retrievalManifest: unknown;
    },
  ): Promise<string>;
  /** The unexpired record of one span, visible only in its project's workspace (row-level security). */
  get(db: Executor, spanId: string): Promise<(PromptRecordResponse & { projectId: string }) | null>;
  /** Deletes expired records (system mode; the sweeper runs it daily). */
  purge(db: Database): Promise<number>;
}

export function createPromptStore(options: {
  retentionDays: number;
  secrets: readonly string[];
}): PromptStore {
  return {
    async store(tx, record) {
      const id = newId('prm');
      await tx.insert(llmPrompts).values({
        id,
        projectId: record.projectId,
        spanId: record.spanId,
        promptVersion: record.promptVersion,
        promptHash: record.promptHash,
        redactedMessages: record.messages.map((m) => ({
          role: m.role,
          text: redact(m.content, options.secrets),
        })),
        retrievalManifest: record.retrievalManifest ?? null,
        expiresAt: sql`now() + make_interval(days => ${options.retentionDays})`,
      });
      return id;
    },

    async get(db, spanId) {
      const [row] = await db
        .select()
        .from(llmPrompts)
        .where(and(eq(llmPrompts.spanId, spanId), gt(llmPrompts.expiresAt, sql`now()`)));
      if (!row) return null;
      return {
        projectId: row.projectId,
        promptVersion: row.promptVersion,
        promptHash: row.promptHash,
        redactedMessages: messagesSchema.parse(row.redactedMessages),
        retrievalManifest: row.retrievalManifest ?? null,
        expiresAt: row.expiresAt.toISOString(),
      };
    },

    async purge(db) {
      const deleted = await withSystem(db, (tx) =>
        tx
          .delete(llmPrompts)
          .where(lt(llmPrompts.expiresAt, sql`now()`))
          .returning({ id: llmPrompts.id }),
      );
      return deleted.length;
    },
  };
}
