import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { graphVersions, projects } from './editor.js';
import { jobs } from './jobs.js';

// Module 12 (scenarios and search).
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const scenarioSets = pgTable('scenario_sets', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  versionId: text('version_id')
    .notNull()
    .references(() => graphVersions.id),
  basisId: text('basis_id').notNull(),
  basis: jsonb('basis').notNull(),
  kind: text('kind').notNull(),
  spec: jsonb('spec').notNull(),
  options: jsonb('options').notNull(),
  runIds: text('run_ids').array().notNull(),
  comparison: jsonb('comparison').notNull(),
  surge: jsonb('surge'),
  versions: jsonb('versions').notNull(),
  createdAt: createdAt(),
});

export const searchRecords = pgTable(
  'search_records',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    jobId: text('job_id').references(() => jobs.id),
    scopeId: text('scope_id').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('search_records_kind', sql`${t.kind} IN ('scope','coverage','certificate')`)],
);

export const candidateEvals = pgTable(
  'candidate_evals',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id),
    source: text('source').notNull(),
    baseVersionId: text('base_version_id'),
    baselineRunId: text('baseline_run_id').notNull(),
    slice: integer('slice'),
    branchId: text('branch_id'),
    positionIndex: integer('position_index'),
    moves: jsonb('moves').notNull(),
    sizingPatch: jsonb('sizing_patch').notNull(),
    inputHash: text('input_hash').notNull(),
    resultHash: text('result_hash'),
    runId: text('run_id'),
    verdict: text('verdict'),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'bigint' }),
    decision: text('decision').notNull(),
    reasonCode: text('reason_code').notNull(),
    reason: jsonb('reason'),
    createdAt: createdAt(),
  },
  (t) => [
    index('candidate_evals_job').on(t.jobId, t.createdAt),
    uniqueIndex('candidate_evals_position')
      .on(t.jobId, t.branchId, t.positionIndex)
      .where(sql`${t.positionIndex} IS NOT NULL`),
    check('candidate_evals_source', sql`${t.source} IN ('enumerator','agent','pinned')`),
  ],
);
