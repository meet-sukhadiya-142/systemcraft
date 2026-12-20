import type { PreviewBundle, PreviewPolicy } from './schemas/api.js';
import type {
  AdvisorMessage,
  ComputedFinding,
  ConfirmedRequirement,
  Counterfactual,
  CoverageReport,
  DecisionReport,
  Finding,
  G0Report,
  LLMResult,
  RequirementSpec,
} from './schemas/ai.js';
import type { Bundles, EdgeMode, EdgeRule, VariantDef } from './schemas/catalog.js';
import type { ArchitectureDoc, EngineInput, SwapTarget } from './schemas/graph.js';
import type {
  JobContext,
  JobOutcome,
  PipelineEvent,
  ProposalRecord,
  TraceSpan,
} from './schemas/jobs.js';
import type {
  ConceptCatalogEntry,
  Knowledge,
  KnowledgeContext,
  KnowledgeSubset,
  PredicateOutcome,
  RetrievalRequest,
  TaskId,
  TraitId,
} from './schemas/knowledge.js';
import type {
  CandidateEvent,
  ContinuationRecord,
  Move,
  MoveError,
  PolicyContext,
  SearchEvent,
  SearchResult,
  SearchScope,
  SearchSpace,
  SearchSummary,
  SizingResult,
  SizingTarget,
  SpaceRequest,
} from './schemas/optimizer.js';
import type { Derivation, EngineResult, Issue, StoredRun, ValidResult } from './schemas/results.js';
import type { BasisRequest, OptionRef, ScenarioSet, SurgeRequest } from './schemas/scenarios.js';

// CONTRACTS §7 (preview worker) and §8 (package interfaces, frozen with domain v1, A§11.5). Types only: the owning
// packages implement them, and `satisfies` against these types keeps every implementation on the contract. §8 rows
// without parameter types in the contract (surge/scaling/swap/compare, nextAction, deriveTraits, ground,
// PricingProvider) are typed by their owners.

// §7 Preview worker (Comlink, apps/web/src/workers/engine.worker.ts)

export interface PreviewWorkerApi {
  init(bundle: PreviewBundle): Promise<{ engineVersion: string; digests: Record<string, string> }>;
  /** A requirement or trait edit; never touches the engine. */
  setPolicy(policy: PreviewPolicy): Promise<{ policyRev: number }>;
  evaluate(req: { seq: number; input: EngineInput }): Promise<{
    seq: number;
    inputHash: string;
    result: EngineResult;
    findings: ComputedFinding[];
    coverage: CoverageReport | null;
    durationMs: number;
  }>;
  /** After setPolicy: G4 and G5 only, with the same inputHash and resultHash. */
  recheckPolicy(req: {
    seq: number;
    result: ValidResult;
    doc: ArchitectureDoc;
  }): Promise<{ seq: number; findings: ComputedFinding[]; coverage: CoverageReport | null }>;
  surgePreview(req: {
    seq: number;
    input: EngineInput;
    multipliers: number[];
    mode: 'sustained' | 'burst';
  }): Promise<{
    seq: number;
    results: { multiplier: number; inputHash: string; result: EngineResult }[];
  }>;
  explain(req: { result: ValidResult; pointer: string }): Promise<Derivation | null>;
}

// §8 Pure package functions: synchronous, deterministic, no I/O. The server runs them in the compute pool.

/** engine (E1) */
export type EvaluateFn = (input: EngineInput, bundles: Bundles) => EngineResult;
/** engine (E1) */
export type CanonicaliseFn = (
  input: EngineInput,
  bundles: Bundles,
) => { json: string; inputHash: string };
/** engine (E1) */
export type ExplainFn = (result: ValidResult, pointer: string) => Derivation;
/** engine (E1): G1 and G2. */
export type ValidateFn = (doc: ArchitectureDoc, bundles: Bundles) => Issue[];
/** quality (E3) */
export type CrossCheckExtractionFn = (text: string, spec: RequirementSpec) => G0Report;
/** knowledge (E4; the apigw_to_alb predicate by E1) */
export type EvaluatePredicateFn = (
  predicateId: string,
  doc: ArchitectureDoc,
  result: ValidResult | null,
  policy: PolicyContext,
  bundles: Bundles,
) => PredicateOutcome;
/** quality (E4): G4, a report over evaluatePredicate. */
export type CoverageFn = (
  spec: RequirementSpec,
  doc: ArchitectureDoc,
  result: ValidResult,
  k: KnowledgeSubset,
  policy: PolicyContext,
  bundles: Bundles,
) => CoverageReport;
/** quality: G5, traits from policy.traits; the server adds the target when it stores them. */
export type ChecklistFn = (
  doc: ArchitectureDoc,
  result: ValidResult,
  policy: PolicyContext,
  k: KnowledgeSubset,
  bundles: Bundles,
  counterfactuals?: Counterfactual[],
) => ComputedFinding[];
/** optimizer (E1): always returns a valid asBuilt. */
export type SizeAllFn = (
  input: EngineInput,
  target: SizingTarget,
  bundles: Bundles,
  policy: PolicyContext,
) => SizingResult;
/** optimizer (E1): new edges from edgeId(). */
export type ApplyMoveFn = (doc: ArchitectureDoc, move: Move) => ArchitectureDoc | MoveError;
/** optimizer (E1) */
export type DeclareSpaceFn = (
  baseline: EngineInput,
  request: SpaceRequest,
  bundles: Bundles,
  policy: PolicyContext,
) => SearchSpace;
/** optimizer (E1): pure; the server's search port runs it in Piscina. */
export type EnumerateFn = (
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
  resume?: ContinuationRecord,
) => Generator<SearchEvent, SearchSummary>;
/** knowledge (E4): built per request or per job, never a startup singleton (finding 13). */
export type PolicyForFn = (
  requirement: Pick<ConfirmedRequirement, 'rev' | 'spec' | 'traits' | 'confirmed'> | null,
  locks: SearchSpace['locks'],
  k: KnowledgeSubset,
) => PolicyContext;
/** knowledge (E4): a draft's policy; confirmed MUST / MUST NOT rules stay unchanged. */
export type ProposedPolicyFn = (
  confirmed: PolicyContext,
  extracted: { spec: RequirementSpec; traits: TraitId[] },
  k: KnowledgeSubset,
) => PolicyContext;
/** knowledge (E4) [GD]: lowercase hex SHA-256 of the canonical JSON of the whole PolicyContext. */
export type PolicyDigestFn = (policy: PolicyContext) => string;
/** knowledge (E4; task keys with E3) */
export type RetrieveFn = (request: RetrievalRequest, approved: Knowledge) => KnowledgeContext;
/** knowledge (E4) [GD] */
export type ConceptCatalogFn = (approved: Knowledge) => ConceptCatalogEntry[];
/** catalog (E1): the single first-match resolver; the edge is valid only if the first matching rule lists its mode. */
export type ResolveEdgeRuleFn = (
  rules: EdgeRule[],
  source: VariantDef,
  target: VariantDef,
  mode?: EdgeMode,
) =>
  | { ok: true; rule: EdgeRule; defaultMode: EdgeMode }
  | { ok: false; code: 'E_EDGE_PAIR'; allowedModes: EdgeMode[] };

// §8 [GD] PipelineDeps: the only way pipelines reach the outside world. Server adapters (apps/server/src/jobs/deps.ts)
// are built per job by buildDeps(job). Every port that computes in the pool or persists is asynchronous, and a port
// that stores a row appends its event inside the same ownership transaction.

export type RunRef = { runId: string; inputHash: string; resultHash: string; result: ValidResult };

export type EnginePort = {
  /** Invalid graphs are not stored. */
  run(input: EngineInput): Promise<{ ok: true; run: RunRef } | { ok: false; issues: Issue[] }>;
  validate(doc: ArchitectureDoc): Promise<Issue[]>;
  explain(runId: string, pointer: string): Promise<Derivation | null>;
  /** Project-scoped. */
  getRun(runId: string): Promise<StoredRun>;
};

export type SearchStream = {
  /** Each already stored with its run (when evaluated) and its checkpoint. */
  candidates: AsyncIterable<CandidateEvent>;
  /** Resolves after the coverage (and, from G9, certificate) rows are written. */
  done: Promise<{ result: SearchResult; summary: SearchSummary }>;
};

export type OptimizerPort = {
  /** Default: the job's policy; a draft passes its proposedPolicy(). */
  sizeAll(input: EngineInput, target: SizingTarget, policy?: PolicyContext): Promise<SizingResult>;
  /** Pure and cheap: stays synchronous. */
  applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError;
  /** Stores the scope with the job's policy and proposal reference (§3.5). */
  declareScope(baseline: RunRef, request: SpaceRequest): Promise<SearchScope>;
  /** Stops before the attempt deadline. */
  search(scope: SearchScope, resume?: ContinuationRecord): SearchStream;
};

export type ScenarioRequest =
  /** The basis must be 1×. */
  | { kind: 'surge'; basis: BasisRequest; spec: SurgeRequest }
  | { kind: 'scaling'; basis: BasisRequest; nodeId: string }
  | { kind: 'swap'; basis: BasisRequest; target: SwapTarget }
  | { kind: 'compare'; target: BasisRequest; options: OptionRef[] };

export type ScenarioPort = {
  /** The same service as the §5.7 routes: compute, store runs, persist. */
  run(request: ScenarioRequest): Promise<ScenarioSet>;
  /** Project-scoped read; a report never recomputes a comparison. */
  get(scenarioSetId: string): Promise<ScenarioSet>;
};

export type KnowledgePort = {
  /** The pinned bundle (immutable, shared). */
  k: Knowledge;
  /** Pure over k. */
  retrieve(request: RetrievalRequest): KnowledgeContext;
  /** Pure over k; built once per bundle. */
  conceptCatalog(): ConceptCatalogEntry[];
  /** Bound to the job's policy. */
  evaluatePredicate(
    predicateId: string,
    doc: ArchitectureDoc,
    result: ValidResult | null,
  ): PredicateOutcome;
};

export type LLMMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type LLMRequest = {
  task: TaskId;
  schema: unknown;
  projectId: string;
  contextHash: string;
  tags?: string[];
  messages: LLMMessage[];
};

/** llm (E3) */
export type LLMClient = { call<T>(req: LLMRequest): Promise<LLMResult<T>> };

export type SpanAttrs = TraceSpan['attrs'];

export type SpanFactory = {
  start(
    kind: TraceSpan['kind'],
    name: string,
    attrs?: SpanAttrs,
  ): { spanId: string; end(status: 'ok' | 'error', attrs?: SpanAttrs): Promise<void> };
};

export type CheckpointStore = {
  load(): Promise<Record<string, unknown>>;
  save(stepId: string, data: unknown): Promise<void>;
};

export type PipelineStore = {
  /** Agent candidates; appends the candidate event. */
  saveCandidate(e: CandidateEvent): Promise<void>;
  saveReport(r: DecisionReport): Promise<string>;
  saveAdvisorMessage(m: AdvisorMessage): Promise<string>;
  /**
   * [GD, errata 2026-12-19] Review jobs only. The adapter attaches the reviewed subject as the target, the IDs and
   * status 'open'; a pipeline never names a target.
   */
  saveFindings(f: ComputedFinding[]): Promise<Finding[]>;
  /** The proposals table, never a version. */
  saveProposal(p: ProposalRecord): Promise<string>;
};

export type PipelineDeps = {
  llm: LLMClient;
  engine: EnginePort;
  optimizer: OptimizerPort;
  scenarios: ScenarioPort;
  knowledge: KnowledgePort;
  /** Immutable, loaded once at startup; the policy is in JobContext. */
  bundles: Bundles;
  store: PipelineStore;
  /** Every write runs inside the attempt's ownership check. */
  span: SpanFactory;
  checkpoint: CheckpointStore;
};

/** server (E4) */
export type BuildDepsFn = (job: JobContext) => PipelineDeps;

/** runDraft, runAdvise, runReport, runArchitect and runReview (ai, E3), driven by the job runner (E4). */
export type Pipeline = (
  job: JobContext,
  deps: PipelineDeps,
) => AsyncGenerator<PipelineEvent, JobOutcome>;
