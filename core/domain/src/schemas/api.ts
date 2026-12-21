import { z } from 'zod';
import {
  CertificateId,
  CoverageId,
  JobId,
  NodeId,
  ProjectId,
  ProposalId,
  RecordingId,
  ReportId,
  RunId,
  ScenarioSetId,
  SearchScopeId,
  Sha256Hex,
  SpanId,
  ThreadId,
  TraceId,
  VersionId,
} from '../ids.js';
import { JsonPointer } from '../pointer.js';
import { Label } from '../text.js';
import {
  AdvisorMessage,
  ConfirmedRequirement,
  CoverageReport,
  Finding,
  RequirementSpec,
} from './ai.js';
import {
  AssumptionEntry,
  Bundles,
  CapacityEntry,
  CatalogFamily,
  EdgeRule,
  LatencyEntry,
  MoveDef,
  SourceType,
  SwapRule,
  TierDef,
  VariantDef,
} from './catalog.js';
import { DateOrTimestamp, HttpUrl, MicroUsd, Revision, Timestamp } from './common.js';
import {
  ArchitectureDoc,
  EngineScenario,
  InputOrigins,
  SurgeSpec,
  SwapTarget,
  TierId,
  VariantId,
} from './graph.js';
import {
  Job,
  JobInput,
  JobKind,
  JobStatus,
  RecordingVisibility,
  ReplayRelease,
  TraceSpan,
  VersionOrigin,
} from './jobs.js';
import { KnowledgeSubset, RetrievalManifest, TraitId } from './knowledge.js';
import { Derivation, Issue, SavedVersion, ValidResult } from './results.js';
import { BasisRequest, OptionRef } from './scenarios.js';

// CONTRACTS §5 REST API request, response, params and query schemas, plus the §3.1 portable export and the §7 preview
// bundle. A route whose body is a §3 type (Job, ScenarioSet, StoredRun, SearchScope, …) uses that schema directly.
// No transforms: every schema here converts with z.toJSONSchema for the OpenAPI document [GD-3].

/** §5: JSON bodies are at most 1 MB (Fastify's default bodyLimit). */
export const API_BODY_LIMIT_BYTES = 1_048_576;

const Count = z.number().int().nonnegative();
const NonEmpty = z.string().min(1);

export const PAGE_LIMIT_MAX = 100;
export const PAGE_LIMIT_DEFAULT = 50;
/** Query strings arrive as text, so `limit` is coerced. */
const PageLimit = z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT);

export const VersionState = z.enum(['invalid', 'pending', 'verified']);
export type VersionState = z.infer<typeof VersionState>;

/** Every graph version origin (§9 graph_versions.origin). Proposals carry the AI subset, VersionOrigin (§3.8). */
export const GRAPH_VERSION_ORIGINS = [
  'user',
  'ai_draft',
  'reference_template',
  'ai_architect',
  'reviewer_fix',
  'import',
] as const;
export const GraphVersionOrigin = z.enum(GRAPH_VERSION_ORIGINS);
export type GraphVersionOrigin = z.infer<typeof GraphVersionOrigin>;

type StateFields = {
  state: VersionState;
  inputHash?: string | null;
  runId: string | null;
  resultHash?: string | null;
};

/** The SavedVersion state rules (§3.3) for read models that flatten them; absent fields are not checked. */
function versionStateIssues(value: StateFields, ctx: z.RefinementCtx): void {
  const verified = value.state === 'verified';
  const expectations: [keyof StateFields, boolean][] = [
    ['runId', verified],
    ['resultHash', verified],
    ['inputHash', value.state !== 'invalid'],
  ];
  for (const [field, present] of expectations) {
    const actual = value[field];
    if (actual === undefined) {
      continue;
    }
    if ((actual !== null) !== present) {
      ctx.addIssue({
        code: 'custom',
        message: `${field} must be ${present ? 'set' : 'null'} when state is ${value.state}`,
        path: [field],
      });
    }
  }
}

// §5.1 Session

export const ACCESS_CODE_MIN_LENGTH = 8;
export const ACCESS_CODE_MAX_LENGTH = 128;

export const SessionRequest = z.strictObject({
  accessCode: z.string().min(ACCESS_CODE_MIN_LENGTH).max(ACCESS_CODE_MAX_LENGTH),
});
export type SessionRequest = z.infer<typeof SessionRequest>;

export const SessionScope = z.enum(['team', 'judge']);
export type SessionScope = z.infer<typeof SessionScope>;

export const SessionResponse = z.strictObject({ scope: SessionScope, expiresAt: Timestamp });
export type SessionResponse = z.infer<typeof SessionResponse>;

// §5.2 Health and metadata

export const HealthResponse = z.strictObject({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof HealthResponse>;

/** 'ok' when the check passes or does not apply to this role or environment; otherwise the failure, named. */
const ReadyCheck = NonEmpty;
export const ReadyResponse = z
  .strictObject({
    status: z.enum(['ready', 'not_ready']),
    checks: z.strictObject({
      db: ReadyCheck,
      migrations: ReadyCheck,
      bundles: ReadyCheck,
      jobRunner: ReadyCheck,
      ledgerOpening: ReadyCheck,
      /** Present only from SIGTERM or SIGINT until exit, as `shutting down` (PLT-11). */
      shutdown: ReadyCheck.optional(),
    }),
  })
  .refine(
    (ready) =>
      (ready.status === 'ready') === Object.values(ready.checks).every((check) => check === 'ok'),
    {
      message: 'status is ready exactly when every check is ok (503 otherwise)',
      path: ['status'],
    },
  );
export type ReadyResponse = z.infer<typeof ReadyResponse>;

export const AppEnv = z.enum(['local', 'preview', 'crest']);
export type AppEnv = z.infer<typeof AppEnv>;
export const ServerRole = z.enum(['all', 'api', 'worker']);
export type ServerRole = z.infer<typeof ServerRole>;
/** `simulated` for LLM_TRANSPORT=fixture, `live` for direct. */
export const AiMode = z.enum(['simulated', 'live']);
export type AiMode = z.infer<typeof AiMode>;

/** Never carries gateway URLs, keys, CA paths or model routes. */
export const MetaResponse = z
  .strictObject({
    appEnv: AppEnv,
    role: ServerRole,
    aiMode: AiMode,
    reviewAutoRun: z.boolean(),
    /** null exactly in simulated mode; in live mode false until model discovery succeeds, then true. */
    routesVerified: z.boolean().nullable(),
    build: z.strictObject({ sha: NonEmpty, builtAt: Timestamp }),
    versions: z.strictObject({
      engine: NonEmpty,
      catalog: NonEmpty,
      pricingSnapshot: NonEmpty,
      assumptions: NonEmpty,
      knowledge: NonEmpty,
      prompts: NonEmpty,
    }),
    digests: z.strictObject({
      catalog: Sha256Hex,
      pricing: Sha256Hex,
      assumptions: Sha256Hex,
      knowledge: Sha256Hex,
    }),
  })
  .refine((meta) => (meta.aiMode === 'simulated') === (meta.routesVerified === null), {
    message: 'routesVerified is null exactly in simulated mode',
    path: ['routesVerified'],
  });
export type MetaResponse = z.infer<typeof MetaResponse>;

// §5.3 Catalog, pricing, reference and cards

/** `selectable` is derived by loadBundles from the §3.2 completeness check: not authored, not in any digest. */
export const CatalogVariant = VariantDef.extend({ selectable: z.boolean() });
export type CatalogVariant = z.infer<typeof CatalogVariant>;

const paletteSourceBase = { priceId: NonEmpty, sourceUrl: HttpUrl, retrievedAt: DateOrTimestamp };
export const PaletteSource = z.discriminatedUnion('origin', [
  z.strictObject({ ...paletteSourceBase, origin: z.literal('organiser_chart'), chartId: NonEmpty }),
  z.strictObject({ ...paletteSourceBase, origin: z.literal('aws_reference'), sku: NonEmpty }),
]);
export type PaletteSource = z.infer<typeof PaletteSource>;

/**
 * One row per palette variant with billable meters. A tiered variant is priced at its default tier and deployment for
 * one 730-hour month, or is null with the missing price IDs, never zero (G7). A usage-priced variant (no default tier)
 * has tier null, monthlyMicroUsd null and basis "usage-priced: …"; its sources are its unit prices.
 */
export const PalettePrice = z
  .strictObject({
    variant: VariantId,
    tier: TierId.nullable(),
    basis: NonEmpty,
    monthlyMicroUsd: MicroUsd.nullable(),
    sources: z.array(PaletteSource),
    missingPriceIds: z.array(NonEmpty).optional(),
  })
  .refine((price) => (price.missingPriceIds?.length ?? 0) === 0 || price.monthlyMicroUsd === null, {
    message: 'A row with missing prices has monthlyMicroUsd null, never a partial price',
    path: ['monthlyMicroUsd'],
  })
  .refine(
    (price) =>
      price.tier === null ||
      price.monthlyMicroUsd !== null ||
      (price.missingPriceIds?.length ?? 0) > 0,
    {
      message: 'A tiered row without a monthly price names its missing price IDs',
      path: ['missingPriceIds'],
    },
  );
export type PalettePrice = z.infer<typeof PalettePrice>;

/** GET /api/catalog (ETag = SHA-256 of the canonical body; `digest` stays the catalog bundle digest). */
export const CatalogResponse = z.strictObject({
  version: NonEmpty,
  digest: Sha256Hex,
  families: z.array(CatalogFamily),
  variants: z.array(CatalogVariant),
  tiers: z.array(TierDef),
  palettePrices: z.array(PalettePrice),
  swapMatrix: z.array(SwapRule),
  edgeRules: z.array(EdgeRule),
  moves: z.array(MoveDef),
});
export type CatalogResponse = z.infer<typeof CatalogResponse>;

export const CapacityResponse = z.strictObject({
  version: NonEmpty,
  entries: z.array(CapacityEntry),
});
export type CapacityResponse = z.infer<typeof CapacityResponse>;

export const LatencyResponse = z.strictObject({
  version: NonEmpty,
  entries: z.array(LatencyEntry),
});
export type LatencyResponse = z.infer<typeof LatencyResponse>;

export const PricingParams = z.strictObject({ snapshotId: NonEmpty });
export type PricingParams = z.infer<typeof PricingParams>;

/** GET /api/pricing/:snapshotId → PricingSnapshot & { digest }, the same shape as Bundles.pricing. */
export const PricingResponse = Bundles.shape.pricing;
export type PricingResponse = z.infer<typeof PricingResponse>;

export const ReferenceFormula = z.strictObject({
  formulaId: NonEmpty,
  title: NonEmpty,
  expression: NonEmpty,
  section: NonEmpty,
});
export type ReferenceFormula = z.infer<typeof ReferenceFormula>;

export const ReferenceResponse = z.strictObject({
  formulas: z.array(ReferenceFormula),
  assumptions: z.array(AssumptionEntry),
  capacity: z.array(CapacityEntry),
  latency: z.array(LatencyEntry),
  pricing: z.strictObject({ snapshotId: NonEmpty, retrievedAt: DateOrTimestamp, entries: Count }),
});
export type ReferenceResponse = z.infer<typeof ReferenceResponse>;

/** GET /api/knowledge/cards/:id → Card (§3.6). */
export const CardParams = z.strictObject({ id: NonEmpty });
export type CardParams = z.infer<typeof CardParams>;

/**
 * §7 [GD] GET /api/preview-bundle (ETag = combined digest): exactly what the preview worker's init() takes, versioned
 * as one unit, so the committed fixture passes init() unchanged.
 */
export const PreviewBundle = z.strictObject({
  version: NonEmpty,
  digest: Sha256Hex,
  bundles: Bundles,
  knowledge: KnowledgeSubset,
});
export type PreviewBundle = z.infer<typeof PreviewBundle>;

/** §7 The confirmed revision being edited; setPolicy() never touches the engine. */
export const PreviewPolicy = z.strictObject({
  requirement: ConfirmedRequirement.nullable(),
  traits: z.array(TraitId),
});
export type PreviewPolicy = z.infer<typeof PreviewPolicy>;

// §5.4 Projects

export const SAMPLE_IDS = ['I1', 'B3', 'B4', 'B5', 'B6', 'B10-01'] as const;
export const SampleId = z.enum(SAMPLE_IDS);
export type SampleId = z.infer<typeof SampleId>;

export const AccessScope = z.enum(['team', 'judge', 'sample']);
export type AccessScope = z.infer<typeof AccessScope>;

const projectFields = {
  projectId: ProjectId,
  name: Label,
  accessScope: AccessScope,
  headVersionId: VersionId,
};

export const ProjectCreated = z.strictObject({ ...projectFields, createdAt: Timestamp });
export type ProjectCreated = z.infer<typeof ProjectCreated>;

/** List rows and the rename response. */
export const ProjectListItem = z.strictObject({ ...projectFields, updatedAt: Timestamp });
export type ProjectListItem = z.infer<typeof ProjectListItem>;

export const Project = z.strictObject({
  ...projectFields,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Project = z.infer<typeof Project>;

export const ProjectParams = z.strictObject({ id: ProjectId });
export type ProjectParams = z.infer<typeof ProjectParams>;

/**
 * A blank project (I1 workload and constraints as editable defaults) or a copy of a seeded sample [GD-5]. The server
 * sanitises `name` as for a rename, then applies the Label rules (blank → 422 E_VALIDATION, > 60 → 422 E_TEXT_LIMIT).
 */
export const CreateProjectRequest = z.strictObject({
  name: z.string(),
  sample: SampleId.nullable(),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequest>;

export const CreateProjectResponse = z.strictObject({
  project: ProjectCreated,
  version: SavedVersion,
});
export type CreateProjectResponse = z.infer<typeof CreateProjectResponse>;

/** Keyset paging by (updatedAt DESC, projectId DESC); the cursor is opaque (malformed → 400 E_BAD_REQUEST). */
export const ListProjectsQuery = z.strictObject({ cursor: NonEmpty.optional(), limit: PageLimit });
export type ListProjectsQuery = z.infer<typeof ListProjectsQuery>;

export const ListProjectsResponse = z.strictObject({
  projects: z.array(ProjectListItem),
  next: NonEmpty.nullable(),
});
export type ListProjectsResponse = z.infer<typeof ListProjectsResponse>;

export const ProjectHead = z
  .strictObject({
    versionId: VersionId,
    state: VersionState,
    runId: RunId.nullable(),
    resultHash: Sha256Hex.nullable(),
    origin: GraphVersionOrigin,
    createdAt: Timestamp,
  })
  .superRefine(versionStateIssues);
export type ProjectHead = z.infer<typeof ProjectHead>;

export const GetProjectResponse = z.strictObject({
  project: Project,
  head: ProjectHead,
  requirement: ConfirmedRequirement.nullable(),
  /** G4 for the head's run against the current confirmed requirement; null without one or when the head is unverified. */
  coverage: CoverageReport.nullable(),
});
export type GetProjectResponse = z.infer<typeof GetProjectResponse>;

/** The server trims and sanitises: empty → 422 E_VALIDATION; over 60 code points → 422 E_TEXT_LIMIT. */
export const RenameProjectRequest = z.strictObject({ name: z.string() });
export type RenameProjectRequest = z.infer<typeof RenameProjectRequest>;

export const RenameProjectResponse = z.strictObject({ project: ProjectListItem });
export type RenameProjectResponse = z.infer<typeof RenameProjectResponse>;

/** [GD-22] expectedRev must equal the current revision pointer (409 E_STALE_REQUIREMENT otherwise). */
export const PutRequirementRequest = z.strictObject({
  expectedRev: Revision.nullable(),
  spec: RequirementSpec,
  traits: z.array(TraitId),
  confirmed: z.boolean(),
});
export type PutRequirementRequest = z.infer<typeof PutRequirementRequest>;

export const PutRequirementResponse = z.strictObject({
  requirement: ConfirmedRequirement,
  coverage: CoverageReport.nullable(),
  /** The G5 findings just stored for the head version. */
  findings: z.array(Finding),
});
export type PutRequirementResponse = z.infer<typeof PutRequirementResponse>;

/** GET /api/projects/:id/requirements/:rev → ConfirmedRequirement. */
export const RequirementParams = z.strictObject({
  id: ProjectId,
  rev: z.coerce.number().int().nonnegative(),
});
export type RequirementParams = z.infer<typeof RequirementParams>;

// §5.5 Versions, history, diff and head

export const PREVIEW_SPANS_MAX = 200;

export const PreviewSpan = z.strictObject({
  /** Counts within one editor session. */
  seq: Count,
  inputHash: Sha256Hex,
  /** null when the preview result was invalid (no run). */
  resultHash: Sha256Hex.nullable(),
  durationMs: z.number().nonnegative(),
  startedAt: Timestamp,
});
export type PreviewSpan = z.infer<typeof PreviewSpan>;

/** Stored in the same transaction as the version (finding 24); a retried (editorSessionId, seq) is skipped. */
export const PreviewSpans = z.strictObject({
  /** A random ID per page load. */
  editorSessionId: z.string().min(1).max(64),
  fromSeq: Count,
  spans: z.array(PreviewSpan).max(PREVIEW_SPANS_MAX),
  dropped: Count,
});
export type PreviewSpans = z.infer<typeof PreviewSpans>;

/**
 * Origin is always `user` on this route; AI results arrive through POST /api/jobs/:id/apply. Responds with SavedVersion.
 * `clientRev` and `inputOrigins` are required (A§11.3); `changeSummary` and `previewSpans` are optional.
 */
export const SaveVersionRequest = z.strictObject({
  /** Must equal the head (409 E_STALE_PARENT). */
  parentId: VersionId,
  /** Echoed, so the client acknowledges exactly the edits up to this revision. */
  clientRev: Revision,
  doc: ArchitectureDoc,
  /** Stored with the version and excluded from the engine hash; `{}` when none is recorded. */
  inputOrigins: InputOrigins,
  changeSummary: z.string().optional(),
  previewSpans: PreviewSpans.optional(),
});
export type SaveVersionRequest = z.infer<typeof SaveVersionRequest>;

export const ListVersionsQuery = z.strictObject({ before: VersionId.optional(), limit: PageLimit });
export type ListVersionsQuery = z.infer<typeof ListVersionsQuery>;

export const VersionListItem = z
  .strictObject({
    versionId: VersionId,
    parentId: VersionId.nullable(),
    origin: GraphVersionOrigin,
    state: VersionState,
    runId: RunId.nullable(),
    changeSummary: z.string().nullable(),
    jobId: JobId.nullable(),
    createdAt: Timestamp,
  })
  .superRefine(versionStateIssues);
export type VersionListItem = z.infer<typeof VersionListItem>;

export const ListVersionsResponse = z.strictObject({
  versions: z.array(VersionListItem),
  next: VersionId.nullable(),
});
export type ListVersionsResponse = z.infer<typeof ListVersionsResponse>;

export const VersionParams = z.strictObject({ vid: VersionId });
export type VersionParams = z.infer<typeof VersionParams>;

/** `state` and the run fields are resolved through input_hash at read time. */
export const VersionDetail = z
  .strictObject({
    versionId: VersionId,
    projectId: ProjectId,
    parentId: VersionId.nullable(),
    origin: GraphVersionOrigin,
    doc: ArchitectureDoc,
    docHash: Sha256Hex,
    inputOrigins: InputOrigins,
    requirementRev: Revision.nullable(),
    issues: z.array(Issue),
    state: VersionState,
    inputHash: Sha256Hex.nullable(),
    runId: RunId.nullable(),
    resultHash: Sha256Hex.nullable(),
    jobId: JobId.nullable(),
    createdAt: Timestamp,
  })
  .superRefine(versionStateIssues);
export type VersionDetail = z.infer<typeof VersionDetail>;

export const DiffParams = z.strictObject({ a: VersionId, b: VersionId });
export type DiffParams = z.infer<typeof DiffParams>;

export const DiffField = z.strictObject({ path: JsonPointer, from: z.unknown(), to: z.unknown() });
export type DiffField = z.infer<typeof DiffField>;

export const DiffSection = z.strictObject({
  added: z.array(NonEmpty),
  removed: z.array(NonEmpty),
  changed: z.array(z.strictObject({ id: NonEmpty, fields: z.array(DiffField) })),
});
export type DiffSection = z.infer<typeof DiffSection>;

/** GET /api/versions/:a/diff/:b (layout excluded); also the diff in E_HEAD_CHANGED and E_PROOF_STALE details. */
export const VersionDiff = z.strictObject({
  from: VersionId,
  to: VersionId,
  nodes: DiffSection,
  edges: DiffSection,
  workload: z.array(DiffField),
  constraints: z.array(DiffField),
  settings: z.array(DiffField),
});
export type VersionDiff = z.infer<typeof VersionDiff>;

/** Undo, redo and "restore version"; head moved meanwhile → 409 E_HEAD_CHANGED. */
export const SetHeadRequest = z.strictObject({
  versionId: VersionId,
  expectedHeadVersionId: VersionId,
});
export type SetHeadRequest = z.infer<typeof SetHeadRequest>;

export const SetHeadResponse = z.strictObject({
  headVersionId: VersionId,
  requirementRev: Revision.nullable(),
  /** Set when a later user requirement edit kept the requirement pointer where it was. */
  notice: NonEmpty.optional(),
});
export type SetHeadResponse = z.infer<typeof SetHeadResponse>;

// §5.6 Engine runs and derivations

/** Exactly one of versionId or doc; scenario only with doc (finding N1). */
export const RunRequest = z
  .strictObject({
    projectId: ProjectId,
    versionId: VersionId.optional(),
    doc: ArchitectureDoc.optional(),
    /** A surge or what-if only: scaling and swaps go through /api/scenarios (A§8.1 errata 2026-12-21). */
    scenario: EngineScenario.optional(),
  })
  .superRefine((request, ctx) => {
    if ((request.versionId === undefined) === (request.doc === undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Send exactly one of versionId or doc',
        path: ['versionId'],
      });
    }
    if (request.scenario !== undefined && request.doc === undefined) {
      ctx.addIssue({
        code: 'custom',
        message:
          'scenario is accepted only with doc; compare saved versions through /api/scenarios',
        path: ['scenario'],
      });
    }
  });
export type RunRequest = z.infer<typeof RunRequest>;

/** An invalid graph is 422 E_GRAPH_INVALID with no stored run, so a 200 always carries a valid result. */
export const RunResponse = z.strictObject({
  runId: RunId,
  inputHash: Sha256Hex,
  resultHash: Sha256Hex,
  cached: z.boolean(),
  durationMs: z.number().nonnegative(),
  result: ValidResult,
});
export type RunResponse = z.infer<typeof RunResponse>;

/** GET /api/engine/runs/:runId → StoredRun. */
export const RunParams = z.strictObject({ runId: RunId });
export type RunParams = z.infer<typeof RunParams>;

export const DerivationQuery = z.strictObject({ pointer: JsonPointer });
export type DerivationQuery = z.infer<typeof DerivationQuery>;

export const ResolvedInput = z.strictObject({
  name: NonEmpty,
  value: z.union([z.number(), z.string()]),
  source: z.strictObject({
    type: SourceType,
    sourceUrl: HttpUrl.optional(),
    rationale: z.string().optional(),
    retrievedAt: DateOrTimestamp.optional(),
  }),
});
export type ResolvedInput = z.infer<typeof ResolvedInput>;

/** Unknown pointer → 404 E_NOT_FOUND with details [{ field: '/pointer' }]. */
export const DerivationResponse = z.strictObject({
  pointer: JsonPointer,
  derivation: Derivation,
  resolvedInputs: z.array(ResolvedInput),
});
export type DerivationResponse = z.infer<typeof DerivationResponse>;

// §5.7 Scenarios: every route responds 201 with a ScenarioSet

const surgeRouteFields = {
  projectId: ProjectId,
  basis: BasisRequest,
  /** 1 returns the baseline run and zero traffic-induced change (A§9.1). */
  multiplier: SurgeSpec.shape.multiplier,
};

/** durationSec (> 0) only for burst and otherwise omitted; null is rejected. The basis must be 1×. */
export const SurgeScenarioRequest = z
  .discriminatedUnion('mode', [
    z.strictObject({ ...surgeRouteFields, mode: z.literal('sustained') }),
    z.strictObject({
      ...surgeRouteFields,
      mode: z.literal('burst'),
      durationSec: SurgeSpec.shape.durationSec,
    }),
  ])
  .refine((request) => request.basis.surge === undefined, {
    message: 'The surge basis must be 1× (no basis.surge); the options carry the surge',
    path: ['basis', 'surge'],
  });
export type SurgeScenarioRequest = z.infer<typeof SurgeScenarioRequest>;

export const ScalingScenarioRequest = z.strictObject({
  projectId: ProjectId,
  basis: BasisRequest,
  nodeId: NodeId,
});
export type ScalingScenarioRequest = z.infer<typeof ScalingScenarioRequest>;

/** The node form takes a catalog VariantId; queueWorker is valid only in the edge form (SwapTarget, §3.1). */
export const SwapScenarioRequest = z.strictObject({
  projectId: ProjectId,
  basis: BasisRequest,
  target: SwapTarget,
});
export type SwapScenarioRequest = z.infer<typeof SwapScenarioRequest>;

export const COMPARE_OPTIONS_MIN = 2;
export const COMPARE_OPTIONS_MAX = 4;

/** `target` names the comparison load explicitly; each option is re-evaluated on it before ranking (A§9.7). */
export const CompareScenarioRequest = z.strictObject({
  projectId: ProjectId,
  target: BasisRequest,
  options: z.array(OptionRef).min(COMPARE_OPTIONS_MIN).max(COMPARE_OPTIONS_MAX),
});
export type CompareScenarioRequest = z.infer<typeof CompareScenarioRequest>;

/** GET /api/scenarios/:id → the stored ScenarioSet, never recomputed. */
export const ScenarioParams = z.strictObject({ id: ScenarioSetId });
export type ScenarioParams = z.infer<typeof ScenarioParams>;

// §5.8 Jobs

export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** Unique (projectId, kind, idempotencyKey). Clients cannot set tags [GD-21]; the strict shape rejects them. */
export const CreateJobRequest = z
  .strictObject({
    kind: JobKind,
    projectId: ProjectId,
    versionId: VersionId.optional(),
    /** Sent by jobs started from the editor after flushing autosave (finding 16). */
    clientRev: Revision.optional(),
    idempotencyKey: z.string().min(1).max(IDEMPOTENCY_KEY_MAX_LENGTH),
    input: JobInput,
  })
  .refine((request) => request.input.kind === request.kind, {
    message: 'input.kind must equal kind',
    path: ['input', 'kind'],
  });
export type CreateJobRequest = z.infer<typeof CreateJobRequest>;

/** 202 for a new job (status queued); 200 with the existing job for a repeated idempotency key. */
export const CreateJobResponse = z.strictObject({
  jobId: JobId,
  status: JobStatus,
  eventsUrl: NonEmpty,
});
export type CreateJobResponse = z.infer<typeof CreateJobResponse>;

/** GET /api/jobs/:id → Job; GET /api/jobs/:id/events streams JobEvent (§6). */
export const JobParams = z.strictObject({ id: JobId });
export type JobParams = z.infer<typeof JobParams>;

/** The SSE resume cursor when the Last-Event-ID header is unavailable. */
export const JobEventsQuery = z.strictObject({
  lastEventId: z.coerce.number().int().nonnegative().optional(),
});
export type JobEventsQuery = z.infer<typeof JobEventsQuery>;

/** queued → 200 cancelled; running → 202 with cancelRequested; terminal → 409 E_JOB_STATE. */
export const CancelJobResponse = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('cancelled') }),
  z.strictObject({ status: z.literal('running'), cancelRequested: z.literal(true) }),
]);
export type CancelJobResponse = z.infer<typeof CancelJobResponse>;

/** The client flushes autosave first and sends its saved state and the basis it is looking at. */
export const ApplyJobRequest = z.strictObject({
  expectedHeadVersionId: VersionId,
  requirementRev: Revision.nullable(),
  clientRev: Revision,
  basis: BasisRequest,
  /** true → 409 E_UNSAVED_EDITS. */
  dirty: z.boolean(),
  /** Drafts only: re-runs G1–G4 against the current head instead of 409 E_HEAD_CHANGED. */
  confirmChangedHead: z.boolean(),
});
export type ApplyJobRequest = z.infer<typeof ApplyJobRequest>;

export const ApplyJobResponse = z.strictObject({
  versionId: VersionId,
  headVersionId: VersionId,
  origin: VersionOrigin,
  requirementRev: Revision.nullable(),
  clientRev: Revision,
});
export type ApplyJobResponse = z.infer<typeof ApplyJobResponse>;

// §5.9 AI read models

export const ADVISOR_THREAD_MAX_MESSAGES = 50;

export const ThreadParams = z.strictObject({ id: ThreadId });
export type ThreadParams = z.infer<typeof ThreadParams>;

export const AdvisorThreadResponse = z.strictObject({
  threadId: ThreadId,
  projectId: ProjectId,
  messages: z.array(AdvisorMessage).max(ADVISOR_THREAD_MAX_MESSAGES),
});
export type AdvisorThreadResponse = z.infer<typeof AdvisorThreadResponse>;

/** GET /api/reports/:id → DecisionReport. */
export const ReportParams = z.strictObject({ id: ReportId });
export type ReportParams = z.infer<typeof ReportParams>;

/** Exactly one of versionId or proposalId (errata 2026-12-19). */
export const FindingsQuery = z
  .strictObject({
    projectId: ProjectId,
    versionId: VersionId.optional(),
    proposalId: ProposalId.optional(),
  })
  .refine((query) => (query.versionId === undefined) !== (query.proposalId === undefined), {
    message: 'Send exactly one of versionId or proposalId',
    path: ['versionId'],
  });
export type FindingsQuery = z.infer<typeof FindingsQuery>;

/** Checklist G5 and reviewer R1, severity-sorted, each with its target. */
export const FindingsResponse = z.strictObject({ findings: z.array(Finding) });
export type FindingsResponse = z.infer<typeof FindingsResponse>;

// §5.10 Traces and budget (GET /api/budget → BudgetSummary)

export const TraceParams = z.strictObject({ traceId: TraceId });
export type TraceParams = z.infer<typeof TraceParams>;

export const TraceGap = z.strictObject({
  kind: z.literal('preview_spans_not_recorded'),
  count: z.number().int().positive(),
});
export type TraceGap = z.infer<typeof TraceGap>;

/** Ordered by startedAt; spans left open by a crashed process are shown as abandoned. */
export const TraceResponse = z.strictObject({
  traceId: TraceId,
  jobId: JobId.nullable(),
  spans: z.array(TraceSpan),
  gaps: z.array(TraceGap),
});
export type TraceResponse = z.infer<typeof TraceResponse>;

export const PromptParams = z.strictObject({ traceId: TraceId, spanId: SpanId });
export type PromptParams = z.infer<typeof PromptParams>;

/** Project-restricted (A§12.4); never access codes, keys or other projects' data. */
export const PromptResponse = z.strictObject({
  promptVersion: NonEmpty,
  promptHash: Sha256Hex,
  redactedMessages: z.array(
    z.strictObject({ role: z.enum(['system', 'user', 'assistant']), text: z.string() }),
  ),
  /** null for a task that retrieves nothing (extract, advisor_plan). */
  retrievalManifest: RetrievalManifest.nullable(),
  expiresAt: Timestamp,
});
export type PromptResponse = z.infer<typeof PromptResponse>;

export const ProjectTracesQuery = z.strictObject({ limit: PageLimit });
export type ProjectTracesQuery = z.infer<typeof ProjectTracesQuery>;

export const TraceRunSummary = z.strictObject({
  traceId: TraceId,
  jobId: JobId,
  kind: JobKind,
  status: JobStatus,
  startedAt: Timestamp.nullable(),
  durationMs: z.number().nonnegative().nullable(),
  llmCalls: Count,
  tokensIn: Count,
  tokensOut: Count,
  /** Summed from the job's ledger rows, not from spans. */
  llmCostMicroUsd: Job.shape.llmCostMicroUsd,
  engineRuns: Count,
  origin: Job.shape.origin,
});
export type TraceRunSummary = z.infer<typeof TraceRunSummary>;

export const ProjectTracesResponse = z.strictObject({ runs: z.array(TraceRunSummary) });
export type ProjectTracesResponse = z.infer<typeof ProjectTracesResponse>;

// §5.11 Import and the §3.1 portable export

export const ARCHITECTURE_EXPORT_MEDIA_TYPE = 'application/vnd.systemcraft.architecture+json';

/**
 * §3.1 [GD] The portable JSON export (R1.6). The document stays strict; everything else travels in the envelope. Import
 * rejects an unavailable version with E_BUNDLE_MISSING and never substitutes.
 */
export const ArchitectureExport = z.strictObject({
  mediaType: z.literal(ARCHITECTURE_EXPORT_MEDIA_TYPE),
  formatVersion: z.literal('1.0'),
  exportedAt: Timestamp,
  doc: ArchitectureDoc,
  /** An assumed 2 KB and a user-confirmed 2 KB stay distinguishable. */
  inputOrigins: InputOrigins,
  versions: z.strictObject({
    engine: NonEmpty,
    catalog: NonEmpty,
    pricingSnapshot: NonEmpty,
    assumptions: NonEmpty,
    knowledge: NonEmpty,
  }),
  digests: z.record(z.string(), Sha256Hex),
  requirement: ConfirmedRequirement.pick({ spec: true, traits: true, confirmed: true }).nullable(),
  /** null for invalid graphs and for a still-pending canonical run. */
  verification: z.strictObject({ inputHash: Sha256Hex, resultHash: Sha256Hex }).nullable(),
});
export type ArchitectureExport = z.infer<typeof ArchitectureExport>;

/** projectId null creates a project (also how Duplicate works, §5.4). The server sanitises `name` as for a rename. */
export const ImportRequest = z.strictObject({
  projectId: ProjectId.nullable(),
  name: z.string(),
  file: ArchitectureExport,
});
export type ImportRequest = z.infer<typeof ImportRequest>;

export const ImportResponse = z.strictObject({ projectId: ProjectId, version: SavedVersion });
export type ImportResponse = z.infer<typeof ImportResponse>;

// §5.12 Search scope, coverage and certificates → SearchScope, CoverageRecord, Certificate (project-scoped)

export const SearchScopeParams = z.strictObject({ scopeId: SearchScopeId });
export type SearchScopeParams = z.infer<typeof SearchScopeParams>;

export const CoverageParams = z.strictObject({ coverageId: CoverageId });
export type CoverageParams = z.infer<typeof CoverageParams>;

export const CertificateParams = z.strictObject({ certificateId: CertificateId });
export type CertificateParams = z.infer<typeof CertificateParams>;

// §5.13 Replay recordings (POST → 201 ReplayRecording; publish → 200 ReplayRecording)

export const CreateRecordingRequest = z.strictObject({ jobId: JobId, label: Label });
export type CreateRecordingRequest = z.infer<typeof CreateRecordingRequest>;

export const RecordingParams = z.strictObject({ id: RecordingId });
export type RecordingParams = z.infer<typeof RecordingParams>;

export const RecordingListItem = z.strictObject({
  recordingId: RecordingId,
  kind: JobKind,
  label: NonEmpty,
  release: ReplayRelease,
  visibility: RecordingVisibility,
  createdAt: Timestamp,
});
export type RecordingListItem = z.infer<typeof RecordingListItem>;

/** A team session sees the team's recordings; a judge session only the published ones. */
export const ListRecordingsResponse = z.strictObject({ recordings: z.array(RecordingListItem) });
export type ListRecordingsResponse = z.infer<typeof ListRecordingsResponse>;
