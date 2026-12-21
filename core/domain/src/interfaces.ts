import type { z } from 'zod';
import type { MetaResponse, PalettePrice, PreviewBundle, PreviewPolicy } from './schemas/api.js';
import type {
  AdvisorMessage,
  ClaimSet,
  ClarificationAnswers,
  ComputedFinding,
  ConfirmedRequirement,
  Counterfactual,
  CoverageReport,
  DecisionReport,
  Finding,
  G0Report,
  GroundingContext,
  GroundingReport,
  LLMResult,
  LlmOrigin,
  RequirementSpec,
} from './schemas/ai.js';
import type { Bundles, EdgeMode, EdgeRule, PriceEntry, VariantDef } from './schemas/catalog.js';
import type {
  ArchitectureDoc,
  EngineInput,
  MoveId,
  SurgeSpec,
  SwapTarget,
  VariantId,
  Workload,
} from './schemas/graph.js';
import type {
  JobContext,
  JobOutcome,
  PipelineEvent,
  ProposalRecord,
  TraceSpan,
} from './schemas/jobs.js';
import type {
  ConceptCatalogEntry,
  DomainProfile,
  Knowledge,
  KnowledgeContext,
  KnowledgeSubset,
  PatternInput,
  PredicateOutcome,
  RetrievalManifest,
  RetrievalRequest,
  TaskId,
  TraitId,
} from './schemas/knowledge.js';
import type {
  CandidateEvent,
  ComputedCandidate,
  ContinuationRecord,
  DeclaredSpace,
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
import type {
  Derivation,
  EngineResult,
  FailedCheck,
  Issue,
  PriceIssue,
  StoredRun,
  ValidResult,
} from './schemas/results.js';
import type {
  BasisRequest,
  FixSite,
  NextAction,
  OptionInput,
  OptionRef,
  ScenarioBasis,
  ScenarioComputation,
  ScenarioSet,
  SurgeRequest,
} from './schemas/scenarios.js';

// CONTRACTS §7 (preview worker) and §8 (package interfaces, frozen with domain v1, A§11.5). Types only: the owning
// packages implement them, and `satisfies` against these types keeps every implementation on the contract.

// §7 Preview worker (Comlink, frontend/src/workers/engine.worker.ts)

export interface PreviewWorkerApi {
  /** The digests are the ones `/api/meta` reports, so the client compares them key by key. */
  init(bundle: PreviewBundle): Promise<{ engineVersion: string; digests: MetaResponse['digests'] }>;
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
    /** Burst only (> 0); omitted → the peak duration if set, else 900 s, as the server resolves it (§5.7). */
    durationSec?: number;
  }): Promise<{
    seq: number;
    results: { multiplier: number; inputHash: string; result: EngineResult }[];
  }>;
  explain(req: { result: ValidResult; pointer: string }): Promise<Derivation | null>;
}

// §8 Pure package functions: synchronous, deterministic, no I/O. The server runs them in the compute pool.

/** engine (03) */
export type EvaluateFn = (input: EngineInput, bundles: Bundles) => EngineResult;
/** engine (03) */
export type CanonicaliseFn = (
  input: EngineInput,
  bundles: Bundles,
) => { json: string; inputHash: string };
/** engine (03): defined for pointers in `result.derivations`; callers check first (server 404, worker null). */
export type ExplainFn = (result: ValidResult, pointer: string) => Derivation;
/** engine (03): G1 and G2. */
export type ValidateFn = (doc: ArchitectureDoc, bundles: Bundles) => Issue[];
/**
 * quality (module 11): G0 span reconciliation (AIA-01). A draft with answers re-runs it on the same text; the profile
 * and the retrieved patterns' required inputs decide which missing fields have no default (A§11.5 errata 2026-12-21).
 */
export type CrossCheckExtractionFn = (
  text: string,
  spec: RequirementSpec,
  ctx: {
    answers: ClarificationAnswers | null;
    profile: DomainProfile | null;
    requiredInputs: PatternInput[];
    /**
     * [contract-change 1.1.0] The server-generated `clr_` ID (GD-11) that G0 stamps on a clarification it raises: G0
     * is pure and cannot mint one. A caller that may receive a clarification passes it; G0 throws a RangeError rather
     * than invent an ID when it must raise one without it.
     */
    clarificationId?: string;
  },
) => G0Report;
/** knowledge (10; the apigw_to_alb predicate by 12) */
export type EvaluatePredicateFn = (
  predicateId: string,
  doc: ArchitectureDoc,
  result: ValidResult | null,
  policy: PolicyContext,
  bundles: Bundles,
) => PredicateOutcome;
/** quality (10): G4, a report over evaluatePredicate. */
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
/** quality (module 11): G6, G7 and G8 over a model's claims (A§11.5). */
export type GroundFn = (claims: ClaimSet, ctx: GroundingContext) => GroundingReport;
/** optimizer (12): always returns a valid asBuilt. */
export type SizeAllFn = (
  input: EngineInput,
  target: SizingTarget,
  bundles: Bundles,
  policy: PolicyContext,
) => SizingResult;
/** optimizer (12): new edges from edgeId(). */
export type ApplyMoveFn = (doc: ArchitectureDoc, move: Move) => ArchitectureDoc | MoveError;
/** optimizer (12): pure, so it returns the space without its server ID; declareScope assigns scopeId. */
export type DeclareSpaceFn = (
  baseline: EngineInput,
  request: SpaceRequest,
  bundles: Bundles,
  policy: PolicyContext,
) => DeclaredSpace;
/**
 * What the search port passes to `next()`: a stop at the attempt deadline or on cancel. The generator then returns an
 * INCOMPLETE summary with that stopReason and the last continuation; work_cap stops come from `remaining`.
 */
export type EnumerateControl = { stop?: 'deadline' | 'cancelled' };
/** optimizer (12): pure; the server's search port runs it in Piscina. */
export type EnumerateFn = (
  input: EngineInput,
  space: SearchSpace,
  bundles: Bundles,
  policy: PolicyContext,
  resume?: ContinuationRecord,
) => Generator<SearchEvent, SearchSummary, EnumerateControl | undefined>;
/** knowledge (10), A§11.5 */
export type DeriveTraitsFn = (
  spec: RequirementSpec,
  doc: ArchitectureDoc,
  workload: Workload,
) => TraitId[];
/** knowledge (10): built per request or per job, never a startup singleton (finding 13). */
export type PolicyForFn = (
  requirement: Pick<ConfirmedRequirement, 'rev' | 'spec' | 'traits' | 'confirmed'> | null,
  locks: SearchSpace['locks'],
  k: KnowledgeSubset,
) => PolicyContext;
/** knowledge (10): a draft's policy; confirmed MUST / MUST NOT rules stay unchanged. */
export type ProposedPolicyFn = (
  confirmed: PolicyContext,
  extracted: { spec: RequirementSpec; traits: TraitId[] },
  k: KnowledgeSubset,
) => PolicyContext;
/** knowledge (10) [GD]: lowercase hex SHA-256 of the canonical JSON of the whole PolicyContext. */
export type PolicyDigestFn = (policy: PolicyContext) => string;
/** knowledge (10; task keys with 11) */
export type RetrieveFn = (request: RetrievalRequest, approved: Knowledge) => KnowledgeContext;
/** knowledge (10) [GD] */
export type ConceptCatalogFn = (approved: Knowledge) => ConceptCatalogEntry[];
/** catalog (02): the single first-match resolver; the edge is valid only if the first matching rule lists its mode. */
export type ResolveEdgeRuleFn = (
  rules: EdgeRule[],
  source: VariantDef,
  target: VariantDef,
  mode?: EdgeMode,
) =>
  | { ok: true; rule: EdgeRule; defaultMode: EdgeMode }
  | { ok: false; code: 'E_EDGE_PAIR'; allowedModes: EdgeMode[] };
/**
 * catalog (02): the only price arithmetic, all amounts `bigint` micro-USD (§3.2). A missing rate is a PriceIssue, never
 * zero; a negative or unsafe quantity is an `E_NUMERIC_RANGE` Issue. Nothing throws.
 */
export type PricingProvider = {
  readonly snapshotId: string;
  price(priceId: string): PriceEntry | PriceIssue;
  /** Marginal walk in the entry's unit; units below the first tier's `from` are E_PRICE_MISSING, never free. */
  walkTiers(quantity: number, tiers: PriceEntry['tiers']): bigint | PriceIssue | Issue;
  /** round_half_even(quantity × unitPriceUsd × 10⁶) with exact decimal arithmetic. */
  extendLine(quantity: number, unitPriceUsd: string): bigint | Issue;
};
/** catalog (02): A§8.9 errata 2026-12-21, the provider over the pinned pricing bundle; nothing else is loaded. */
export type CreatePricingProviderFn = (pricing: Bundles['pricing']) => PricingProvider;
/**
 * catalog (CAT-01): pure; the caller reads the data files. Validates and recomputes the digests. `selectable` lists the
 * variants that pass the §3.2 completeness check (default tier, capacity, latency with retrievedAt, every meter priced
 * in the snapshot or excluded, deployments for stateful variants, a covering family card); palette prices come from
 * the default tier and deployment for one 730-hour month.
 */
export type LoadBundlesFn = (raw: {
  catalog: unknown;
  pricing: unknown;
  assumptions: unknown;
  cards: readonly { cardId: string; variants: readonly string[] }[];
}) =>
  | { ok: true; bundles: Bundles; selectable: VariantId[]; palettePrices: PalettePrice[] }
  | { ok: false; issues: Issue[] };

/** scenarios (12), A§11.5: pure, no IDs, no clock; the server persists the ScenarioSet. */
export type SurgeFn = (
  basis: ScenarioBasis,
  spec: SurgeSpec,
  bundles: Bundles,
  policy: PolicyContext,
) => ScenarioComputation;
/** scenarios (12) */
export type ScalingFn = (
  basis: ScenarioBasis,
  nodeId: string,
  bundles: Bundles,
  policy: PolicyContext,
) => ScenarioComputation;
/** scenarios (12) */
export type SwapFn = (
  basis: ScenarioBasis,
  target: SwapTarget,
  bundles: Bundles,
  policy: PolicyContext,
) => ScenarioComputation;
/** scenarios (12): re-evaluates every option on the target basis; blocked inputs are never evaluated or ranked. */
export type CompareFn = (
  target: ScenarioBasis,
  options: OptionInput[],
  bundles: Bundles,
  policy: PolicyContext,
) => ScenarioComputation;

// [A§9.7.1] The deterministic no-fit action.
export type FixTarget = { check: FailedCheck['check']; nodeId: string; site: FixSite };
export type FixKey = `${FixTarget['check']}:${FixSite}`;
export type Trial =
  | { status: 'skipped'; reason: string }
  | {
      status: 'evaluated';
      beforeGap: number | null;
      afterGap: number | null;
      regression: boolean;
      effectPointer: string;
    };
/** scenarios (12), A§9.7.1: called by compare; `assess` is a pure move-and-engine check on a copy. */
export type NextActionFn = (
  target: FixTarget | undefined,
  assess: (nodeId: string, moveId: MoveId) => Trial,
) => NextAction;

// §8 [GD] PipelineDeps: the only way pipelines reach the outside world. Server adapters (backend/src/modules/jobs/deps.ts)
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
  /** Assigns scopeId to the declared space; stores the scope with the job's policy and proposal reference (§3.5). */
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

/** `schema` types the value (A§11.5); errata 2026-12-21 adds the prompt version and the retrieval manifest. */
export type LLMRequest<T> = {
  task: TaskId;
  schema: z.ZodType<T>;
  /** The prompt file's version, e.g. 'extract@v1': matches fixtures and is recorded on the span and cache entry. */
  promptVersion: string;
  /** Stored with the redacted prompt record (§5.10); null when the task retrieves nothing. */
  retrievalManifest: RetrievalManifest | null;
  projectId: string;
  contextHash: string;
  tags?: string[];
  messages: LLMMessage[];
};

/** llm (09) */
export type LLMClient = { call<T>(req: LLMRequest<T>): Promise<LLMResult<T>> };

// §8 [GD] The LLM client's ports (LLM-02). The server implements them with PostgreSQL (module 08, tracing) and builds
// them per job, binding the attempt's owner so every write runs inside its ownership check; tests use in-memory doubles.

/** One paid attempt's reservation (budget_ledger). The probe and the T1 opening row have no job. */
export type LedgerReservation = {
  jobId: string | null;
  attempt: number | null;
  task: TaskId | null;
  model: string;
  /** A true upper bound, already rounded up to the micro-USD (module 09, LLM client specification). */
  microUsd: number;
  tag: string | null;
  keyClass: 'main' | 'demo';
  /** Serialised mode only: the key's spend captured under its lock before sending. */
  keySpendBeforeMicroUsd: number | null;
};

export type LedgerSettlement = {
  /** The attempt's LLM span (budget_ledger.span_id). */
  spanId: string | null;
  costSource: 'proxy' | 'usage_rates' | null;
  gatewayKeySpendMicroUsd: number | null;
  proxyCallId: string | null;
  attemptedRetries: number | null;
  attemptedFallbacks: number | null;
  /** The billing bound's maxAttempts (upper-bound source 1); null under hard caps. */
  maxAttempts: number | null;
};

export type BudgetLedgerPort = {
  /** Atomic in the shared ledger; `reservationId` is the row's `led_` ID. */
  reserve(
    r: LedgerReservation,
  ): Promise<
    | { ok: true; reservationId: string }
    | { ok: false; code: 'E_BUDGET_BLOCKED' | 'E_LEDGER_UNRECONCILED' | 'E_BOUND_EXCEEDED' }
  >;
  /** Always by reservation ID; a null cost settles 'unknown' at the reservation. */
  settle(reservationId: string, costMicroUsd: number | null, meta: LedgerSettlement): Promise<void>;
  /** The attempt was never sent (budget, context or cache decision). */
  release(reservationId: string): Promise<void>;
};

/** One `spn_` span per attempt, inserted 'open' before the transport call; a cache hit has no ledger row. */
export type LlmSpanPort = {
  open(span: {
    task: TaskId;
    ledgerId: string | null;
    attempt: number;
    origin: LlmOrigin;
    model: string;
    promptVersion: string;
    promptHash: string;
  }): Promise<{ spanId: string }>;
  close(spanId: string, status: 'ok' | 'error', llm: NonNullable<TraceSpan['llm']>): Promise<void>;
};

/** The restricted, redacted prompt record (llm_prompts, §5.10); resolves to its `prm_` ID, the span's promptRef. */
export type PromptStorePort = {
  save(record: {
    spanId: string;
    promptVersion: string;
    promptHash: string;
    redactedMessages: { role: LLMMessage['role']; text: string }[];
    retrievalManifest: RetrievalManifest | null;
  }): Promise<string>;
};

/** The exact response cache (llm_cache): admitted, validated content only, always scoped by project. */
export type LlmCachePort = {
  get(
    projectId: string,
    keyHash: string,
  ): Promise<{ response: unknown; usage: LLMResult<unknown>['usage'] } | null>;
  put(entry: {
    projectId: string;
    keyHash: string;
    model: string;
    promptVersion: string;
    contextHash: string;
    response: unknown;
    usage: LLMResult<unknown>['usage'];
  }): Promise<void>;
};

export type SpanAttrs = TraceSpan['attrs'];

export type SpanFactory = {
  /**
   * Resolves once an LLM or job-stage span is stored 'open'; other kinds are buffered (module 08, tracing). `parentId` names
   * the enclosing span.
   */
  start(
    kind: TraceSpan['kind'],
    name: string,
    attrs?: SpanAttrs,
    parentId?: string,
  ): Promise<{ spanId: string; end(status: 'ok' | 'error', attrs?: SpanAttrs): Promise<void> }>;
};

export type CheckpointStore = {
  load(): Promise<Record<string, unknown>>;
  save(stepId: string, data: unknown): Promise<void>;
};

export type PipelineStore = {
  /** Agent candidates (no server ID yet); the adapter assigns candidateId and appends the candidate event. */
  saveCandidate(e: ComputedCandidate): Promise<void>;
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

/** server (08) */
export type BuildDepsFn = (job: JobContext) => PipelineDeps;

/** runDraft, runAdvise, runReport, runArchitect and runReview (ai, 11 and 13), driven by the job runner (08). */
export type Pipeline = (
  job: JobContext,
  deps: PipelineDeps,
) => AsyncGenerator<PipelineEvent, JobOutcome>;
