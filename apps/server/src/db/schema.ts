import { sql } from 'drizzle-orm';
import {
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
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// CONTRACTS §9, table by table. Primary-key, unique and check-constraint names follow PostgreSQL's own defaults for the
// DDL there; foreign keys keep drizzle-kit's `<table>_<column>_<table>_<column>_fk` names. Names are not contract except
// `jobs_proposal_fk`, and the contract check (CONTRACTS §10 check 13) compares definitions, not names.
// No persistent database has applied 0000_init.sql yet, so a change here regenerates it (DEV-4 E4-D1-04); once one has,
// changes go into a new migration, and the migrator refuses an edited, applied one ("migrations drifted").

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const tstz = (name: string) => timestamp(name, { withTimezone: true });
const microUsd = (name: string) => bigint(name, { mode: 'number' });
const emptyTextArray = sql`'{}'::text[]`;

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

export const engineRuns = pgTable(
  'engine_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    inputHash: text('input_hash').notNull(),
    input: jsonb('input').notNull(),
    result: jsonb('result').notNull(),
    resultHash: text('result_hash').notNull(),
    versions: jsonb('versions').notNull(),
    durationMs: integer('duration_ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('engine_runs_project_id_input_hash_key').on(t.projectId, t.inputHash)],
);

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
    // jobs_proposal_fk below: jobs and proposals reference each other (errata 2026-12-19).
    proposalId: text('proposal_id'),
    dispatchedAt: tstz('dispatched_at'),
    attempt: integer('attempt').notNull().default(0),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: tstz('lease_expires_at'),
    attemptDeadline: tstz('attempt_deadline'),
    jobDeadline: tstz('job_deadline'),
    remaining: jsonb('remaining').notNull().default({}),
    lastSeq: integer('last_seq').notNull().default(0),
    cancelRequestedAt: tstz('cancel_requested_at'),
    priority: integer('priority').notNull().default(0),
    tags: text('tags').array().notNull().default(emptyTextArray),
    resultRef: jsonb('result_ref'),
    error: jsonb('error'),
    createdAt: createdAt(),
    startedAt: tstz('started_at'),
    finishedAt: tstz('finished_at'),
  },
  (t) => [
    unique('jobs_project_id_kind_idempotency_key_key').on(t.projectId, t.kind, t.idempotencyKey),
    index('jobs_undispatched')
      .on(t.createdAt)
      .where(sql`dispatched_at IS NULL AND status = 'queued'`),
    foreignKey({
      name: 'jobs_proposal_fk',
      columns: [t.proposalId],
      foreignColumns: [proposals.id],
    }),
    check(
      'jobs_kind_check',
      sql`kind IN ('draft', 'advise', 'report', 'architect', 'review', 'alternatives')`,
    ),
    check(
      'jobs_status_check',
      sql`status IN ('queued', 'running', 'succeeded', 'degraded', 'failed', 'blocked', 'cancelled')`,
    ),
    check('jobs_attempt_check', sql`attempt BETWEEN 0 AND 2`),
    // The fencing rule's revocation (DEV-4 §3.5): only a running job has a lease owner.
    check('jobs_check', sql`status = 'running' OR lease_owner IS NULL`),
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
  (t) => [primaryKey({ name: 'job_events_pkey', columns: [t.jobId, t.seq] })],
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
    proposedRequirement: jsonb('proposed_requirement'),
    checks: jsonb('checks').notNull(),
    diffSummary: text('diff_summary').notNull(),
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
    unique('proposals_job_id_key').on(t.jobId),
    check(
      'proposals_version_origin_check',
      sql`version_origin IN ('ai_draft', 'reference_template', 'ai_architect', 'reviewer_fix')`,
    ),
    check('proposals_state_check', sql`state IN ('checked', 'applied', 'superseded')`),
  ],
);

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
  () => [check('search_records_kind_check', sql`kind IN ('scope', 'coverage', 'certificate')`)],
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
    publishedAt: tstz('published_at'),
    events: jsonb('events').notNull(),
    result: jsonb('result'),
    evidence: jsonb('evidence').notNull(),
    traceId: text('trace_id').notNull(),
    createdAt: createdAt(),
  },
  () => [check('replay_recordings_visibility_check', sql`visibility IN ('team', 'judge')`)],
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
    versionId: text('version_id')
      .notNull()
      .references(() => graphVersions.id),
    role: text('role').notNull(),
    content: jsonb('content').notNull(),
    jobId: text('job_id'),
    createdAt: createdAt(),
  },
  () => [check('advisor_messages_role_check', sql`role IN ('user', 'assistant')`)],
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
  () => [check('reports_kind_check', sql`kind IN ('advisor', 'decision')`)],
);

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
    costMicroUsd: microUsd('cost_micro_usd'),
    decision: text('decision').notNull(),
    reasonCode: text('reason_code').notNull(),
    reason: jsonb('reason'),
    createdAt: createdAt(),
  },
  (t) => [
    index('candidate_evals_job').on(t.jobId, t.createdAt),
    uniqueIndex('candidate_evals_position')
      .on(t.jobId, t.branchId, t.positionIndex)
      .where(sql`position_index IS NOT NULL`),
    check('candidate_evals_source_check', sql`source IN ('enumerator', 'agent', 'pinned')`),
    check('candidate_evals_check', sql`(branch_id IS NULL) = (position_index IS NULL)`),
  ],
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
    startedAt: tstz('started_at').notNull(),
    endedAt: tstz('ended_at'),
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
    // TraceSpan.llm.attempt: the attempt within one model call; `attempt` above is the job's.
    llmAttempt: integer('llm_attempt'),
    servedModel: text('served_model'),
    servedDeploymentId: text('served_deployment_id'),
    costSource: text('cost_source'),
    attemptedRetries: integer('attempted_retries'),
    attemptedFallbacks: integer('attempted_fallbacks'),
    editorSessionId: text('editor_session_id'),
    previewSeq: integer('preview_seq'),
  },
  (t) => [
    index('trace_spans_trace').on(t.traceId, t.startedAt),
    uniqueIndex('trace_spans_preview')
      .on(t.projectId, t.editorSessionId, t.previewSeq)
      .where(sql`preview_seq IS NOT NULL`),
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
  expiresAt: tstz('expires_at').notNull(),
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
  (t) => [primaryKey({ name: 'llm_cache_pkey', columns: [t.projectId, t.keyHash] })],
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
    keySpendBeforeMicroUsd: microUsd('key_spend_before_micro_usd'),
    status: text('status').notNull(),
    tag: text('tag'),
    clearedReason: text('cleared_reason'),
    evidenceRef: text('evidence_ref'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('budget_ledger_one_opening')
      .on(t.tag)
      .where(sql`tag = 'opening'`),
    // 'probe' marks the T1 opening row only: the probe spent on its own key (CONTRACTS §9).
    check('budget_ledger_key_class_check', sql`key_class IN ('main', 'demo', 'probe')`),
    check(
      'budget_ledger_status_check',
      sql`status IN ('reserved', 'settled', 'released', 'unknown', 'exceeded')`,
    ),
    check('budget_ledger_check', sql`(key_class = 'probe') = (tag IS NOT DISTINCT FROM 'opening')`),
    check(
      'budget_ledger_check1',
      sql`tag IS DISTINCT FROM 'opening' OR status IN ('settled', 'unknown')`,
    ),
  ],
);

export const gatewayKeys = pgTable(
  'gateway_keys',
  {
    keyClass: text('key_class').primaryKey(),
    serialisedSince: tstz('serialised_since'),
    serialisedReason: text('serialised_reason'),
  },
  () => [check('gateway_keys_key_class_check', sql`key_class IN ('main', 'demo')`)],
);
