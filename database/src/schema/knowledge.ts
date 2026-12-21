import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { emptyTextArray } from './columns.js';
import { graphVersions, projects } from './editor.js';
import { proposals } from './jobs.js';

// CONTRACTS §9 tables owned by module 10 Knowledge and policy checks. Foreign keys to other modules' tables import them from their file.

export const findings = pgTable(
  'findings',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    versionId: text('version_id').references(() => graphVersions.id),
    jobId: text('job_id'),
    proposalId: text('proposal_id').references(() => proposals.id),
    source: text('source').notNull(),
    item: text('item').notNull(),
    severity: text('severity').notNull(),
    nodeIds: text('node_ids').array().notNull().default(emptyTextArray),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull().default('open'),
  },
  () => [
    check('findings_check', sql`(version_id IS NULL) <> (proposal_id IS NULL)`),
    check('findings_source_check', sql`source IN ('checklist', 'reviewer')`),
  ],
);
