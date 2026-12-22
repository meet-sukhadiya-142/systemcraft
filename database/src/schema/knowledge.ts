import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { graphVersions, projects } from './editor.js';
import { proposals } from './jobs.js';

// Module 10 (knowledge and review findings).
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
    nodeIds: text('node_ids').array().notNull().default([]),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull().default('open'),
  },
  (t) => [
    check('findings_one_target', sql`(${t.versionId} IS NULL) <> (${t.proposalId} IS NULL)`),
    check('findings_source', sql`${t.source} IN ('checklist','reviewer')`),
  ],
);
