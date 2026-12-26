import type {
  AdvisorMessage,
  ComputedFinding,
  ConfirmedRequirement,
  DecisionReport,
  Finding,
} from './schemas/ai.js';
import type { Bundles } from './schemas/catalog.js';
import type {
  ConceptCatalogEntry,
  Knowledge,
  KnowledgeContext,
  PolicyContext,
  PredicateOutcome,
  RetrievalManifest,
  RetrievalRequest,
} from './schemas/knowledge.js';
import type { TaskId } from './schemas/llm.js';
import type { Derivation, Issue, StoredRun, ValidResult } from './schemas/engine.js';
import type { ArchitectureDoc, EngineInput, InputOrigins } from './schemas/graph.js';
import type {
  BasisRequest,
  CandidateEvent,
  ContinuationRecord,
  Move,
  MoveError,
  ScenarioRequest,
  ScenarioSet,
  SearchResult,
  SearchScope,
  SearchSummary,
  SizingResult,
  SizingTarget,
  SpaceRequest,
} from './schemas/scenarios.js';
import type {
  JobInput,
  JobKind,
  JobResult,
  LlmOrigin,
  PipelineEvent,
  ReadyToApply,
  SpanAttrs,
  SpanKind,
} from './schemas/jobs.js';

// CONTRACTS §8: what the job runner (module 08) hands a pipeline, and the asynchronous ports a pipeline
// uses to reach the outside world. Pipelines (modules 11, 13) never import the server or the database.

/**
 * The part of the platform's `AbortSignal` a pipeline reads. Declared here because the deterministic packages
 * compile without DOM or Node types; a real `AbortSignal` satisfies it.
 */
export interface JobSignal {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface WorkAllowance {
  llmCalls: number;
  repairs: number;
  searchEvaluations: number;
}

export interface JobContext {
  jobId: string;
  projectId: string;
  workspaceId: string;
  kind: JobKind;
  input: JobInput;
  tags: string[];
  baseVersionId: string | null;
  basis: BasisRequest | null;
  requirementRev: number | null;
  requirement: ConfirmedRequirement | null;
  policy: PolicyContext;
  proposal: {
    proposalId: string;
    doc: ArchitectureDoc;
    inputHash: string;
    runId: string;
    policyDigest: string;
    /** A draft's own requirement: a design proved from it carries it to Apply. */
    proposedRequirement?: ReadyToApply['proposedRequirement'];
  } | null;
  baseline: {
    input: EngineInput;
    inputHash: string;
    runId: string;
    inputOrigins: InputOrigins;
    source: 'basis' | 'proposal' | 'generic_b1';
  } | null;
  destinationHeadVersionId: string | null;
  attempt: number;
  attemptDeadline: string;
  jobDeadline: string;
  remaining: WorkAllowance;
  checkpoint: Readonly<Record<string, unknown>>;
  /** `advise` only: the thread's last messages before this question, oldest first. */
  history?: AdvisorMessage[];
  /** Settings pinned when the job was created (module 07); later changes never reach a running job. */
  config: Readonly<Record<string, unknown>>;
  /** Aborted on cancel, on lost ownership, and `JOBS_DEADLINE_MARGIN_SEC` before the attempt deadline. */
  signal: JobSignal;
}

export interface JobOutcome {
  status: 'succeeded' | 'degraded' | 'failed' | 'blocked';
  result: JobResult | null;
  search?: SearchResult;
  error?: { code: string; message: string };
}

export interface RunRef {
  runId: string;
  inputHash: string;
  resultHash: string;
  result: ValidResult;
}

export interface EnginePort {
  /** Stores the canonical run and appends `engine_run`; an invalid graph is not stored. */
  run(input: EngineInput): Promise<{ ok: true; run: RunRef } | { ok: false; issues: Issue[] }>;
  validate(doc: ArchitectureDoc): Promise<Issue[]>;
  explain(runId: string, pointer: string): Promise<Derivation | null>;
  /** Project-scoped. */
  getRun(runId: string): Promise<StoredRun>;
}

export interface SearchStream {
  /** Each candidate is already stored, with its run when it was evaluated. */
  candidates: AsyncIterable<CandidateEvent>;
  /** Resolves after the coverage record, and the certificate when there is one, are stored. */
  done: Promise<{ result: SearchResult; summary: SearchSummary }>;
}

export interface OptimizerPort {
  /** Uses the job's policy unless the caller passes its own (a draft's `proposedPolicy`). */
  sizeAll(input: EngineInput, target: SizingTarget, policy?: PolicyContext): Promise<SizingResult>;
  applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError;
  declareScope(baseline: RunRef, request: SpaceRequest): Promise<SearchScope>;
  /** Stops before the attempt deadline. */
  search(scope: SearchScope, resume?: ContinuationRecord): SearchStream;
  /** `continue` jobs only: the search that `resumeOf` names, checked again for staleness. */
  resumable(): Promise<ResumableSearch>;
}

export interface ResumableSearch {
  scope: SearchScope;
  continuation: ContinuationRecord;
  /** The job that began the search: only an Architect result becomes a proposal. */
  startedBy: 'architect' | 'alternatives';
}

/** The same service as the §5.7 routes, bound to the job's project. */
export interface ScenarioPort {
  run(request: ScenarioRequest): Promise<ScenarioSet>;
  get(scenarioSetId: string): Promise<ScenarioSet>;
}

/** Module 10's knowledge, bound to the job's pinned policy (§3.6, §8). */
export interface KnowledgePort {
  /** The pinned, approved bundle: immutable and shared. */
  k: Knowledge;
  retrieve(request: RetrievalRequest): KnowledgeContext;
  /** Every approved card once, sorted by ID; built once per bundle. */
  conceptCatalog(): ConceptCatalogEntry[];
  evaluatePredicate(
    predicateId: string,
    doc: ArchitectureDoc,
    result: ValidResult | null,
  ): PredicateOutcome;
}

/** Anything with Zod's `safeParse`: the port validates model output with the task's schema. */
export interface OutputSchema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export interface LlmCallRequest<T> {
  task: TaskId;
  schema: OutputSchema<T>;
  projectId: string;
  contextHash: string;
  tags?: string[];
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  /** The versioned prompt file the messages came from (`<task>@vN`). */
  promptVersion?: string;
  /** What was retrieved for the prompt; null when the task retrieves nothing. */
  retrievalManifest?: RetrievalManifest | null;
  /** A repair of an invalid answer: charged to `remaining.repairs` instead of `remaining.llmCalls`. */
  repair?: boolean;
}

export type LlmCallResult<T> = {
  origin: LlmOrigin;
  cached: boolean;
  attempt: number;
  usage: { inputTokens: number; outputTokens: number } | null;
  costMicroUsd: number | null;
} & (
  | { status: 'ok'; value: T }
  | { status: 'refused' | 'incomplete' | 'invalid' | 'blocked' | 'error'; code: string }
);

export interface LlmPort {
  call<T>(request: LlmCallRequest<T>): Promise<LlmCallResult<T>>;
}

export interface SpanHandle {
  spanId: string;
  end(status: 'ok' | 'error', attrs?: SpanAttrs): Promise<void>;
}

export interface SpanFactory {
  /** LLM and job-stage spans resolve only after their `open` row is stored (errata 2026-12-21). */
  start(kind: SpanKind, name: string, attrs?: SpanAttrs, parentId?: string): Promise<SpanHandle>;
}

export interface CheckpointStore {
  load(): Promise<Record<string, unknown>>;
  save(stepId: string, data: unknown): Promise<void>;
}

/** What a pipeline hands `saveProposal`: the checked proposal, its check run and its effective policy. */
export type ProposalRecord = Omit<ReadyToApply, 'proposalId'> & {
  checks: { gate: string; status: 'pass' | 'warn' }[];
  checkRunId: string;
  policy: PolicyContext;
};

export interface PipelineStore {
  saveCandidate(event: CandidateEvent): Promise<void>;
  saveReport(report: Omit<DecisionReport, 'reportId'>): Promise<string>;
  saveAdvisorMessage(message: Omit<AdvisorMessage, 'messageId'>): Promise<string>;
  /** Review jobs only: the adapter attaches the reviewed subject as the target. */
  saveFindings(findings: ComputedFinding[]): Promise<Finding[]>;
  saveProposal(record: ProposalRecord): Promise<string>;
  /** The open findings of the latest finished AI review of a saved version; null when it was never reviewed. */
  reviewOf(versionId: string): Promise<ComputedFinding[] | null>;
}

export interface PipelineDeps {
  llm: LlmPort;
  engine: EnginePort;
  optimizer: OptimizerPort;
  scenarios: ScenarioPort;
  knowledge: KnowledgePort;
  bundles: Bundles;
  store: PipelineStore;
  span: SpanFactory;
  checkpoint: CheckpointStore;
}

export type Pipeline = (
  job: JobContext,
  deps: PipelineDeps,
) => AsyncGenerator<PipelineEvent, JobOutcome, void>;
