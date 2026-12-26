import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { graphVersions, projects } from './editor.js';
import { workspaces } from './tenancy.js';

// Module 08 (jobs, events, tracing and the budget ledger), with the AI tables it persists for 09, 11 and 13.
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts('created_at').notNull().defaultNow();
const microUsd = (name: string) => bigint(name, { mode: 'bigint' });

export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    versionId: text('version_id').references(() => graphVersions.id),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    input: jsonb('input').notNull(),
    inputHash: text('input_hash').notNull(),
    checkpoint: jsonb('checkpoint').notNull().default({}),
    idempotencyKey: text('idempotency_key').notNull(),
    basisId: text('basis_id'),
    requirementRev: integer('requirement_rev'),
    clientRev: integer('client_rev'),
    baselineInputHash: text('baseline_input_hash'),
    baselineRunId: text('baseline_run_id'),
    destinationHeadId: text('destination_head_id'),
    proposalId: text('proposal_id'),
    dispatchedAt: ts('dispatched_at'),
    attempt: integer('attempt').notNull().default(0),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: ts('lease_expires_at'),
    attemptDeadline: ts('attempt_deadline'),
    jobDeadline: ts('job_deadline'),
    remaining: jsonb('remaining').notNull().default({}),
    /** Settings pinned at creation (module 07 ADM-FR-02); a later change never reaches a running job. */
    config: jsonb('config').notNull().default({}),
    /** D-44/D-50: the key the job was pinned to at admission; never changes, never falls back. */
    keySource: text('key_source').notNull().default('platform'),
    /** The workspace credential a `workspace` job pinned; no foreign key, so removing the key stops the job. */
    credentialId: text('credential_id'),
    lastSeq: integer('last_seq').notNull().default(0),
    cancelRequestedAt: ts('cancel_requested_at'),
    priority: integer('priority').notNull().default(0),
    tags: text('tags').array().notNull().default([]),
    resultRef: jsonb('result_ref'),
    error: jsonb('error'),
    createdAt: createdAt(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    unique('jobs_idempotency').on(t.projectId, t.kind, t.idempotencyKey),
    check('jobs_key_source', sql`${t.keySource} IN ('platform','workspace')`),
    index('jobs_undispatched')
      .on(t.createdAt)
      .where(sql`${t.dispatchedAt} IS NULL AND ${t.status} = 'queued'`),
    // jobs and proposals reference each other; Drizzle adds every foreign key after all tables exist.
    foreignKey({
      name: 'jobs_proposal_fk',
      columns: [t.proposalId],
      foreignColumns: [proposals.id],
    }),
  ],
);

export const jobEvents = pgTable(
  'job_events',
  {
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id),
    seq: integer('seq').notNull(),
    attempt: integer('attempt').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.seq] })],
);

export const proposals = pgTable(
  'proposals',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references((): AnyPgColumn => jobs.id),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    baseVersionId: text('base_version_id'),
    baselineRunId: text('baseline_run_id'),
    destinationHeadId: text('destination_head_id').notNull(),
    requirementRev: integer('requirement_rev'),
    basisId: text('basis_id'),
    scopeId: text('scope_id'),
    clientRev: integer('client_rev'),
    doc: jsonb('doc').notNull(),
    docHash: text('doc_hash').notNull(),
    inputHash: text('input_hash').notNull(),
    /** ReadyToApply.diffSummary; becomes the applied version's change summary. */
    diffSummary: text('diff_summary').notNull().default(''),
    proposedRequirement: jsonb('proposed_requirement'),
    checks: jsonb('checks').notNull(),
    runId: text('run_id').notNull(),
    policy: jsonb('policy').notNull(),
    policyDigest: text('policy_digest').notNull(),
    inputOrigins: jsonb('input_origins').notNull().default({}),
    versionOrigin: text('version_origin').notNull(),
    state: text('state').notNull(),
    appliedVersionId: text('applied_version_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('proposals_job').on(t.jobId),
    check(
      'proposals_version_origin',
      sql`${t.versionOrigin} IN ('ai_draft','reference_template','ai_architect','reviewer_fix')`,
    ),
    check('proposals_state', sql`${t.state} IN ('checked','applied','superseded')`),
  ],
);

export const replayRecordings = pgTable(
  'replay_recordings',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    sourceJobId: text('source_job_id')
      .notNull()
      .references(() => jobs.id),
    inputDigest: text('input_digest').notNull(),
    release: jsonb('release').notNull(),
    visibility: text('visibility').notNull().default('team'),
    publishedAt: ts('published_at'),
    events: jsonb('events').notNull(),
    result: jsonb('result'),
    evidence: jsonb('evidence').notNull(),
    traceId: text('trace_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('replay_recordings_visibility', sql`${t.visibility} IN ('team','judge')`)],
);

export const advisorThreads = pgTable('advisor_threads', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  createdAt: createdAt(),
});

export const advisorMessages = pgTable(
  'advisor_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => advisorThreads.id),
    versionId: text('version_id').references(() => graphVersions.id),
    role: text('role').notNull(),
    content: jsonb('content').notNull(),
    jobId: text('job_id'),
    createdAt: createdAt(),
  },
  (t) => [check('advisor_messages_role', sql`${t.role} IN ('user','assistant')`)],
);

export const reports = pgTable(
  'reports',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    jobId: text('job_id').references(() => jobs.id),
    kind: text('kind').notNull(),
    question: text('question'),
    report: jsonb('report').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('reports_kind', sql`${t.kind} IN ('advisor','decision')`)],
);

export const traceSpans = pgTable(
  'trace_spans',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    traceId: text('trace_id').notNull(),
    parentId: text('parent_id'),
    jobId: text('job_id'),
    attempt: integer('attempt'),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    startedAt: ts('started_at').notNull(),
    endedAt: ts('ended_at'),
    status: text('status').notNull(),
    attrs: jsonb('attrs').notNull().default({}),
    origin: text('origin'),
    model: text('model'),
    promptVersion: text('prompt_version'),
    promptHash: text('prompt_hash'),
    promptRef: text('prompt_ref'),
    ledgerId: text('ledger_id'),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    costMicroUsd: microUsd('cost_micro_usd'),
    cacheHit: boolean('cache_hit'),
    servedModel: text('served_model'),
    costSource: text('cost_source'),
    editorSessionId: text('editor_session_id'),
    previewSeq: integer('preview_seq'),
  },
  (t) => [
    index('trace_spans_trace').on(t.traceId, t.startedAt),
    uniqueIndex('trace_spans_preview')
      .on(t.projectId, t.editorSessionId, t.previewSeq)
      .where(sql`${t.previewSeq} IS NOT NULL`),
  ],
);

export const llmPrompts = pgTable('llm_prompts', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  spanId: text('span_id').notNull(),
  promptVersion: text('prompt_version').notNull(),
  promptHash: text('prompt_hash').notNull(),
  redactedMessages: jsonb('redacted_messages').notNull(),
  retrievalManifest: jsonb('retrieval_manifest'),
  expiresAt: ts('expires_at').notNull(),
  createdAt: createdAt(),
});

export const llmCache = pgTable(
  'llm_cache',
  {
    projectId: text('project_id').notNull(),
    keyHash: text('key_hash').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    contextHash: text('context_hash').notNull(),
    response: jsonb('response').notNull(),
    usage: jsonb('usage'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.keyHash] })],
);

export const budgetLedger = pgTable(
  'budget_ledger',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id'),
    attempt: integer('attempt'),
    task: text('task'),
    spanId: text('span_id'),
    model: text('model').notNull(),
    reservedMicroUsd: microUsd('reserved_micro_usd').notNull(),
    costMicroUsd: microUsd('cost_micro_usd'),
    costSource: text('cost_source'),
    gatewayKeySpendMicroUsd: microUsd('gateway_key_spend_micro_usd'),
    proxyCallId: text('proxy_call_id'),
    proxyRetries: integer('proxy_retries'),
    proxyFallbacks: integer('proxy_fallbacks'),
    keyClass: text('key_class').notNull().default('main'),
    /** D-44/D-50: the workspace credential a `workspace` row was spent on; outside the team budget. */
    credentialId: text('credential_id'),
    /** IAM-08: the workspace the spend is attributed to; outside row-level security. */
    workspaceId: text('workspace_id').references(() => workspaces.id),
    keySpendBeforeMicroUsd: microUsd('key_spend_before_micro_usd'),
    status: text('status').notNull(),
    tag: text('tag'),
    clearedReason: text('cleared_reason'),
    /** The opening row's probe report reference (module 08 §2.5, errata 2026-12-21). */
    evidenceRef: text('evidence_ref'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('budget_ledger_one_opening')
      .on(t.tag)
      .where(sql`${t.tag} = 'opening'`),
    // 'probe': the T1 opening row (module 08 P-1), spent on the probe's own key.
    // 'workspace': spent on a workspace's own key (D-44/D-50), outside the team budget and its caps.
    check('budget_ledger_key_class', sql`${t.keyClass} IN ('main','demo','probe','workspace')`),
    index('budget_ledger_job').on(t.jobId),
    check(
      'budget_ledger_status',
      sql`${t.status} IN ('reserved','settled','released','unknown','exceeded')`,
    ),
  ],
);

export const gatewayKeys = pgTable(
  'gateway_keys',
  {
    keyClass: text('key_class').primaryKey(),
    serialisedSince: ts('serialised_since'),
    serialisedReason: text('serialised_reason'),
  },
  (t) => [check('gateway_keys_key_class', sql`${t.keyClass} IN ('main','demo')`)],
);
