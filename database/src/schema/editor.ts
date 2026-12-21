import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { createdAt, tstz } from './columns.js';

// CONTRACTS §9 tables owned by module 04 Canvas editor and projects. Foreign keys to other modules' tables import them from their file.

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    accessScope: text('access_scope').notNull(),
    name: text('name').notNull(),
    headVersionId: text('head_version_id'),
    requirementRev: integer('requirement_rev'),
    requirementRevSeq: integer('requirement_rev_seq').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  () => [check('projects_access_scope_check', sql`access_scope IN ('team', 'judge', 'sample')`)],
);

export const requirementRevisions = pgTable(
  'requirement_revisions',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    rev: integer('rev').notNull(),
    spec: jsonb('spec').notNull(),
    traits: text('traits').array().notNull(),
    source: text('source').notNull(),
    confirmed: boolean('confirmed').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'requirement_revisions_pkey', columns: [t.projectId, t.rev] }),
    check('requirement_revisions_source_check', sql`source IN ('draft', 'user', 'sample')`),
  ],
);

export const graphVersions = pgTable(
  'graph_versions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    parentId: text('parent_id').references((): AnyPgColumn => graphVersions.id),
    doc: jsonb('doc').notNull(),
    docHash: text('doc_hash').notNull(),
    issues: jsonb('issues').notNull().default([]),
    inputHash: text('input_hash'),
    runId: text('run_id'),
    inputOrigins: jsonb('input_origins').notNull().default({}),
    requirementRev: integer('requirement_rev'),
    origin: text('origin').notNull(),
    changeSummary: text('change_summary'),
    jobId: text('job_id'),
    createdAt: createdAt(),
  },
  (t) => [
    // §9 says `created_at DESC`, which PostgreSQL orders NULLS FIRST; drizzle-kit would otherwise emit NULLS LAST.
    index('graph_versions_project_created').on(t.projectId, t.createdAt.desc().nullsFirst()),
    check(
      'graph_versions_origin_check',
      sql`origin IN ('user', 'ai_draft', 'reference_template', 'ai_architect', 'reviewer_fix', 'import')`,
    ),
  ],
);
