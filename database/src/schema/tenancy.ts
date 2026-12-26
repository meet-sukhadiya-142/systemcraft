import { sql } from 'drizzle-orm';
import { bigint, boolean, check, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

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
    /** D-44/D-50: which AI new jobs use, `platform` or the workspace's own `crest` or `openai` key. */
    aiProvider: text('ai_provider').notNull().default('platform'),
    /** ADM-04 (D-51): `deleting` hides the workspace at once; its data is purged after `purge_after`. */
    status: text('status').notNull().default('active'),
    statusReason: text('status_reason'),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }),
    purgeAfter: timestamp('purge_after', { withTimezone: true }),
    purgeStartedAt: timestamp('purge_started_at', { withTimezone: true }),
    /** D-51: the personal workspace created at sign-up; nobody can delete it. */
    isDefault: boolean('is_default').notNull().default(false),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('workspaces_kind', sql`${t.kind} IN ('standard','demo')`),
    check('workspaces_ai_provider', sql`${t.aiProvider} IN ('platform','crest','openai')`),
    check('workspaces_status', sql`${t.status} IN ('active','suspended','deleting','purged')`),
    // Exactly one Judges workspace, even when two first judge sign-ins race.
    uniqueIndex('workspaces_one_demo')
      .on(t.kind)
      .where(sql`${t.kind} = 'demo'`),
  ],
);
