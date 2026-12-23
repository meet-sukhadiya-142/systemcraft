import { sql } from 'drizzle-orm';
import { bigint, check, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

// Module 06 (IAM-02): the workspace is the tenant. In its own file so projects (editor.ts) and the identity
// tables can both reference it without a circular import. CONTRACTS §9 is the source of truth.
export const workspaces = pgTable(
  'workspaces',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    /** IAM-08 soft LLM quota; null = none (the global $10 cap stays the hard limit). */
    llmQuotaMicroUsd: bigint('llm_quota_micro_usd', { mode: 'bigint' }),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('workspaces_kind', sql`${t.kind} IN ('standard','demo')`),
    // Exactly one Judges workspace, even when two first judge sign-ins race.
    uniqueIndex('workspaces_one_demo')
      .on(t.kind)
      .where(sql`${t.kind} = 'demo'`),
  ],
);
