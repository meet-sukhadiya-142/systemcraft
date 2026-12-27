import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { workspaces } from './tenancy.js';

// Module 04 (editor and projects). CONTRACTS §9 is the source of truth; contract check 13 compares them.
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    /** The tenant (IAM-02). Null only for global, read-only templates. */
    workspaceId: text('workspace_id').references(() => workspaces.id),
    isTemplate: boolean('is_template').notNull().default(false),
    /** The account that created the project; a plain ID, so an account change never blocks the project. */
    createdBy: text('created_by'),
    name: text('name').notNull(),
    headVersionId: text('head_version_id'),
    requirementRev: integer('requirement_rev'),
    requirementRevSeq: integer('requirement_rev_seq').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Soft delete: a deleted project is hidden from every list and lookup, and its history stays intact. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    check('projects_owner', sql`${t.isTemplate} OR ${t.workspaceId} IS NOT NULL`),
    index('projects_workspace_updated').on(t.workspaceId, t.updatedAt.desc()),
  ],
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
    primaryKey({ columns: [t.projectId, t.rev] }),
    check('requirement_revisions_source', sql`${t.source} IN ('draft','user','sample')`),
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
    index('graph_versions_project_created').on(t.projectId, t.createdAt.desc()),
    check(
      'graph_versions_origin',
      sql`${t.origin} IN ('user','ai_draft','reference_template','ai_architect','reviewer_fix','import')`,
    ),
  ],
);
