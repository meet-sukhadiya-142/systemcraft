# Contracts · shared models, API, events, interfaces and database

> **Planned freeze: [Stage 1](./ROADMAP.md#stage-1), tag `contracts-v1`.** This document specifies `core/domain` v1.0.0 (Zod schemas + inferred TypeScript types); it is not an implemented API. Types marked **[A§11.1]** are copied from ARCHITECTURE.md §11.1; **[GD]** fills in guide-level details. [A§14.5](../ARCHITECTURE.md#delivery-scope) sets delivery scope. A change to any contract follows §1.

## 1. Freeze and change process

| Step | Rule |
|---|---|
| Freeze (Stage 1) | Module 01 Platform and operations (`core/domain` steward) opens the `domain` PR from this file ([PLT-02](./modules/01-platform-and-operations.md#plt-02)). Modules 03 Calculation engine and 12 Scenarios and optimisation review engine, scenario and optimizer types; 04 Canvas editor and projects and 05 Results and explanations review API and worker shapes; 09 AI gateway and providers and 11 AI draft and Advisor review AI types; 08 Jobs, events and tracing reviews job types; 01 reviews DB and errors. Merge = `domain@1.0.0`, tag `contracts-v1` |
| Mocks (Stage 1, right after the freeze) | Module 03 Calculation engine commits three engine fixtures ([ENG-02](./modules/03-calculation-engine.md#eng-02)), and a second person reviews them for engine correctness (capacity rebalancing): `core/domain/fixtures/engine-result.i1.json` (a hand-built `ValidResult` for I1 from A§8.12 and A§8.12.1 with **all eight** priced lines in exact micro-USD, path witnesses and the timeline; CI asserts `total = sum(lines)`), `…/scenario-computation.surge.i1.json` (a pure `ScenarioComputation`) and `…/scenario-set.surge.i1.json` (the server record built from it). Module 09 AI gateway and providers commits the `ai/fixtures/**` happy-path files; module 01 Platform and operations commits `core/domain/fixtures/api/*.json` request/response samples ([PLT-05](./modules/01-platform-and-operations.md#plt-05)). Every fixture validates against its Zod schema in CI |
| Change after freeze | A contract PR of its own, labelled `contract-change`: `core/domain`, its fixtures and this file only, approved by the owner of every affected module (CODEOWNERS) and merged before the implementations that need it ([module rules](./modules/README.md#43-contracts-and-contract-prs)). It bumps `domain` minor (additive) or major (breaking), updates this file and A§11.1 when an [A§11.1] type changes, and updates fixtures in the same PR |
| Breaking changes | Not allowed after the [Stage 4](./ROADMAP.md#stage-4) checkpoint except to fix a P0 defect; then announced to every affected module with a migration note |
| Verification | CI job `contracts` (module 01 Platform and operations): Zod parses every fixture; API route schemas compile to OpenAPI; SSE event payloads parse; LLM output schemas compile to JSON Schema; `MoveId`/`FixKey` registry check (A§13.1) |

**Contract changes since `contracts-v1`** (each labelled and reviewed as above):

- **2026-12-25 (AI effort levels, additive):** `AiEffort` (`'low' | 'medium' | 'high' | 'advanced'`) is new; `effort?` joins the JobInputs of `draft`, `advise`, `report`, `review` and Architect `improve`, `from_proposal` and `from_numbers` (not `continue` or `alternatives`, which keep the admitted level). `Job.effort` and `ProjectTraceRun.effort` (`AiEffort | null`, null for kinds with no model call) and `Meta.aiEfforts` are new. `LlmRoute` gains `outputCapFactor` (1–2), and `LLM_MODEL_ROUTES`/`ai.routes` take `EffortRoutesOverride` (flat profile keys override `medium` for backward compatibility; effort keys override that effort per profile; `medium` wins a profile named by both). A§11.1 does not change ([D-48](../ARCHITECTURE.md#13-decision-register)).


## 2. Conventions

| Topic | Convention |
|---|---|
| IDs [GD-11] | Prefix + 16 lowercase base32 characters: `prj_` project, `ver_` version, `run_` engine run, `scn_` scenario set, `bas_` scenario basis (**the one exception:** content-addressed, so `bas_` + all 52 unpadded base32 characters of a SHA-256, §3.4), `job_` job, `prp_` proposal, `rec_` replay recording, `rpt_` report, `thr_` advisor thread, `msg_` advisor message, `fnd_` finding, `cnd_` candidate, `scp_` search scope, `cov_` coverage, `crt_` certificate, `spn_` span, `trc_` trace, `usr_` user, `ses_` session, `wsp_` workspace, `mbr_` membership, `inv_` invitation, `aud_` audit event, `led_` budget-ledger row, `prm_` prompt record (modules 06 and 08), `clr_` requirement clarification (module 11). **Node IDs** inside a document are user-visible slugs `[a-z][a-z0-9_-]{0,39}`. **Edge IDs** use the same slug pattern and are produced only by `edgeId()` (§3.1) in the canvas, the DSL parser and every graph rewrite; `source → target` arrows are display text, never IDs |
| Hashes | Lowercase hex SHA-256 (`@noble/hashes`). `inputHash`, `resultHash`, `docHash`, bundle digests. Never used as IDs |
| Time | ISO 8601 UTC strings in APIs (`2026-12-17T10:23:00.000Z`); the engine never reads a clock |
| Money | Integer micro-USD in results and APIs (`…MicroUsd`); decimal strings for unit prices (`unitPriceUsd: "0.0000010000"`); user budgets are `monthlyBudgetUsd` numbers (inputs, not prices) |
| Units | Month = 730 h = 2,628,000 s; KB = 1,024 bytes; GB = 2³⁰ bytes unless a provider meter specifies otherwise (A§8.2). **A formula's operand names carry its unit**: `payloadKB ÷ 2²⁰ = GB` and `payloadBytes ÷ 2³⁰ = GB` (A§8.9); untiered-ALB processed bytes use decimal GB (A§8.9) and stay a separate operand |
| Pointers | RFC 6901 JSON Pointers relative to a stored `ValidResult` (`/regimes/peak/nodes/db1/rho`); escape `~` as `~0`, `/` as `~1` |
| Versions | Every run and AI artefact carries `{engine, catalog, pricingSnapshot, assumptions}` and, for AI, `{knowledge, prompt, schema, route}` |
| Text limits | Requirement text ≤ 2,000 Unicode code points; labels ≤ 60; violations → `E_TEXT_LIMIT` (A§10.10) |
| Graph limits | ≤ 100 nodes and ≤ 300 edges at P0; violations → `E_GRAPH_TOO_LARGE` [GD] (HTTP 413) |
| Request IDs | Server sets `x-request-id` on every response; logs and spans carry it |
| Caching | `GET /api/catalog*`, `/api/pricing/:id`, `/api/reference`, `/api/knowledge/cards/:id` return `ETag` = bundle digest; clients send `If-None-Match` |
| Case | JSON keys camelCase; enum values as listed (verdicts upper-case as in A§8.10; job statuses lower-case) |
| Non-empty lists | A type written `[T, ...T[]]` (`FactIds`, `priceRefs`, `chartIds`, price `tiers`) is a Zod 4 tuple with a rest element, `z.tuple([T], T)`. Never use `.nonempty()`: in Zod 4 it infers `T[]` ([migration guide](https://zod.dev/v4/changelog#changes-nonempty-type)) |

## 3. Shared domain models

### 3.1 Graph document

```ts
// [A§11.1]
type MoveId =
  | 'add_cache' | 'add_read_replicas' | 'make_async_via_queue' | 'swap'
  | 'add_cdn' | 'dynamo_capacity_mode' | 'apigw_rest_to_http' | 'apigw_to_alb'
  | 'to_graviton' | 'enable_multi_az' | 'add_rds_proxy' | 'shard_db'
  | 'hot_key_sharding' | 'provisioned_concurrency' | 'queue_batching' | 'remove_optional'
  | 'quota_increase' | 'admission_control' | 'scale_vertical' | 'scale_horizontal';

type ArchitectureDoc = {
  schemaVersion: '1.0';
  id: string; name: string;
  nodes: NodeSpec[]; edges: EdgeSpec[]; groups?: GroupSpec[];
  workload: Workload; constraints: Constraints; settings: Settings;
  layout: Record<string, { x: number; y: number }>;            // UI metadata, excluded from hashes
};

type NodeSpec = {
  id: string; type: ComponentTypeId; variant: VariantId; label: string;
  tier?: TierId; config: Record<string, unknown>;              // validated by the type's config schema
  policies?: { syncCalls?: 'parallel' | 'sequential'; timeoutMs?: number;
               retries?: { max: number; backoff: boolean }; circuitBreaker?: boolean;
               idempotent?: boolean; autoscaling?: { min: number; max: number; target: number } };
  standsFor?: 'payment' | 'third_party' | 'schedule' | 'workflow';   // errata 2026-12-25: what it represents; the engine ignores it
};

type EdgeSpec = {
  id: string; source: string; target: string;
  mode: 'sync' | 'async';
  carries: 'auto' | 'reads' | 'writes' | 'both';
  routing?: { read?: 'split' | 'fanout'; write?: 'split' | 'fanout' };
  weight?: number; share?: { read?: number; write?: number };
  callsPerRequest?: number;
  batchUnit?: 'record' | 'file';
  itemsPerFile?: number;                    // into object storage, 1 when absent (errata 2026-12-26)
  classMap?: Partial<Record<'read' | 'write', Partial<Record<'read' | 'write', number>>>>;
  retry?: { maxRetries: number; failureRate: number };
  hopLatencyMs?: number; payloadKB?: number;
};

type Workload = {
  rps: number; readShare: number; payloadKB: number;
  peak?: { multiplier: number; durationSec: number; perMonth: number };   // D-14
  asyncTargetSec?: number;
  allowShedding?: boolean;                                                 // separate what-if only
  batch?: { records: number; windowSec: number; runsPerMonth: number; recordsPerFile?: number };
  tenants?: { count: number; topTenantShare: number };                     // P1
};

type Constraints = { monthlyBudgetUsd: number; maxLatencyMs: number;
                     feasibilityMode: 'no_critical' | 'healthy_only' };

type Settings = { provider: 'aws'; region: 'us-east-1'; pricingSnapshotId: string;
                  availabilityZones: 1 | 2 | 3; freeTier: boolean; purchaseOption: 'onDemand' };
```

```ts
// [GD] identifiers and groups left abstract by A§11.1
type ComponentTypeId = string;   // family, e.g. 'rdbms', 'nosql', 'queue', 'apiGateway' (catalog enum, A§5.14)
type VariantId = `${string}.${string}`;   // '<family>.<variant>', e.g. 'rdbms.postgres'; runtime: /^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/
                                           // plus catalog membership (V1/V10), so 'queueWorker' can never be a node variant
type TierId = string;            // catalog tier: the organisers' chart ID where one exists (A§5.15), e.g. 'compute.medium',
                                  // 'sql.small', 'cache.medium', 'lb.medium', 'vm.m7g.large'; otherwise a provider tier name
type GroupSpec = { id: string; kind: 'subsystem' | 'region' | 'az' | 'vpc' | 'cell'; label: string; nodeIds: string[];
                   regionCode?: 'us-east-1' | 'us-east-2' | 'us-west-2' | 'eu-west-1' };   // D-47: AZ and region frames bill transfer; no UI yet
type EngineInput = { doc: ArchitectureDoc; scenario?: ScenarioSpec };                         // A§8.1 comment

// [GD] the only edge-ID generator (core/domain/src/ids.ts), used by the canvas, the DSL parser, applyMove and swaps.
// Deterministic: same (source, target, taken) → same ID. Always matches the slug pattern and is ≤ 40 characters.
//   1. base = `${source}__${target}` if it is ≤ 40 characters, else `e_` + first 10 base32 chars of SHA-256(source + '\u0000' + target)
//   2. if base is taken, try `${base.slice(0, 40 - 1 - String(n).length)}_${n}` for n = 2, 3, … (truncate before suffixing)
declare function edgeId(source: string, target: string, taken: ReadonlySet<string>): string;

// [GD] where each workload or constraint value came from (A§10.5 "Assumed" chips). Stored with every version
// (graph_versions.input_origins), every checked proposal (copied to the version on apply) and every export, and excluded
// from the engine input hash: origins change labels, never numbers.
type InputOrigin = 'user' | 'assumed' | 'profile_default' | 'draft' | 'sample';
type InputOrigins = Record<string, InputOrigin>;   // key = JSON Pointer into the doc, e.g. '/workload/payloadKB'

// [GD] The portable JSON export (R1.6). The document stays strict; everything else travels in the envelope, so no unknown
// keys are ever added to ArchitectureDoc. Import rejects an unavailable version with E_BUNDLE_MISSING (never substitutes).
type ArchitectureExport = {
  mediaType: 'application/vnd.systemcraft.architecture+json'; formatVersion: '1.0'; exportedAt: string;
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;                              // an assumed 2 KB and a user-confirmed 2 KB stay distinguishable
  versions: { engine: string; catalog: string; pricingSnapshot: string; assumptions: string; knowledge: string };
  digests: Record<string, string>;
  requirement: Pick<ConfirmedRequirement, 'spec' | 'traits' | 'confirmed'> | null;
  verification: { inputHash: string; resultHash: string } | null;   // null for invalid graphs and for a still-pending canonical run
};
```

**Validation rules on the document (Zod, enforced in browser, API and engine).**

| Field | Rule | Error |
|---|---|---|
| `nodes`, `edges` | ≤ 100 nodes, ≤ 300 edges; unique IDs; node and edge IDs match the slug pattern (edges created by `edgeId()`) | `E_GRAPH_TOO_LARGE`, `E_VALIDATION` |
| `label` | 1–60 code points, control characters stripped | `E_TEXT_LIMIT` |
| `variant`, `tier` | `variant` matches the `VariantId` pattern and exists in the pinned catalog. `tier` is an opaque catalog ID, never matched against the `VariantId` pattern (chart IDs such as `vm.m7g.large` have two dots, A§5.15): it must exist in the pinned catalog and belong to the variant | `E_UNKNOWN_VARIANT`, `E_UNKNOWN_TYPE`, `E_CONFIG_RANGE` |
| `config` | Validated by the variant's config schema (ranges in [COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md)) | `E_CONFIG_RANGE` with `field` pointer |
| `workload.rps` | Finite, ≥ 0, ≤ 10,000,000. A§3.9 requires 10⁷ RPS to compute finite numbers, Critical nodes and ceilings; the engine sums money as `bigint` and returns `E_NUMERIC_RANGE` only if a quantity leaves the safe-integer range | `E_WORKLOAD_RANGE` |
| `workload.readShare` | 0–1 | `E_WORKLOAD_RANGE` |
| `workload.payloadKB` | > 0, ≤ 10,240 | `E_WORKLOAD_RANGE` |
| `workload.peak` | multiplier ≥ 1, duration ≥ 0, perMonth integer ≥ 0, total peak time ≤ month | `E_WORKLOAD_RANGE` |
| `workload.batch` | records integer ≥ 0, windowSec > 0, runsPerMonth integer ≥ 0, recordsPerFile integer ≥ 1 when a `batchUnit=file` edge exists | `E_WORKLOAD_RANGE` |
| `constraints` | budget ≥ 0, maxLatencyMs ≥ 0 | `E_WORKLOAD_RANGE` |
| `edges[].weight/share/failureRate` | weight ≥ 0; share and failureRate in [0, 1]; maxRetries integer 0–10; callsPerRequest > 0, ≤ 100; itemsPerFile ≥ 1 | `E_ROUTING`, `E_CONFIG_RANGE` |
| `settings` | provider `aws`, region `us-east-1`, snapshot ID present in the image | `E_BUNDLE_MISSING` |

Schema-level violations (wrong types, unknown keys) make a document **malformed**: rejected with 422 and never stored. Graph-level violations (V1–V11, A§8.3) make it **invalid but storable**: saved with issues and no run (§5.5).

### 3.2 Catalog, pricing and bundles [GD]

```ts
type NodeRole = 'entry' | 'edge' | 'ingress' | 'compute' | 'orchestrator' | 'cache' | 'store'
              | 'buffer' | 'fanout' | 'batch' | 'sink';            // drives edge rules (COMPONENT-TAXONOMY §3)
type Archetype =
  | 'source' | 'source.schedule' | 'source.batch' | 'router.quota' | 'router.elastic' | 'router.fanout'
  | 'router.pool' | 'router.dns' | 'router.connections' | 'limiter' | 'filter' | 'cache.edge' | 'cache.distributed' | 'cache.local'
  | 'pool.instances' | 'pool.concurrency' | 'pool.partitioned' | 'buffer.queue' | 'buffer.stream' | 'store.primaryReplica'
  | 'store.requestUnits' | 'store.requestQuota' | 'sink.external' | 'sink.quota' | 'batch.window'
  | 'infra.network' | 'cost.only';

type JsonSchema = Record<string, unknown>;          // generated from the Zod schema by the pinned converter [GD-23]

type VariantDef = {
  id: VariantId; family: ComponentTypeId; label: string; provider: 'aws';
  capabilityLevel: 'CL0' | 'CL1' | 'CL2' | 'CL3'; priority: 'P0' | 'P0-lite' | 'P1' | 'P2';
  archetype: Archetype; role: NodeRole;
  elasticity: 'fixed' | 'autoscaled' | 'per-request'; durability: 'system_of_record' | 'durable_buffer' | 'ephemeral';
  configSchema: JsonSchema;                         // generated from the Zod config schema
  defaults: Record<string, unknown>; defaultTier?: TierId;
  features: string[];                               // capability flags, e.g. 'usagePlans', 'jwtAuthoriser', 'pathRouting'
  limits: { maxPayloadKB?: number; maxItemKB?: number; maxDurationMs?: number;     // D-47 adds the rest:
            maxResponseKB?: number; maxMessageKB?: number; maxFrameKB?: number; maxRecordKB?: number;
            maxConnectionMs?: number; idleTimeoutMs?: number; maxNodesPerCluster?: number };
  latency: { lfMs: number; model: 'mmc' | 'delay'; lfWriteExtraMs?: number };
  meters: { meterId: string; priceIds: string[]; quantityFormulaId: string }[];   // every billable meter of this variant
  costExclusions: { meterId: string; reason: string }[];   // meters deliberately not costed, shown in the cost panel (never silent)
  deployments?: DeploymentDef[];                    // stateful variants only
  pendingBenchmarks?: ('throughput' | 'latency')[];   // D-47: set to lock a variant that has no labelled figure; unselectable and refused by V1
  cardId: string;                                   // the family card (§3.6) that covers this variant
};
// Billed quantity and physical capacity are different things. Billing applies `billingFactor` to the chart lines
// (A§5.15: a Multi-AZ instance bills 2 × the instance and storage lines); capacity uses the physical and readable counts
// (a Multi-AZ instance has two physical instances and one readable instance). An AWS-reference Multi-AZ SKU that already
// includes its standby has factor 1.
type DeploymentDef = { deployment: string;          // e.g. 'singleAz', 'multiAzInstance', 'multiAzCluster'
                       priceSelector: string;       // which price IDs the deployment's meters resolve to (verified in Stage 2)
                       physicalInstancesPerNode: number; readableInstancesPerNode: number; writeLatencyExtraMs: number;
                       billingFactor: { instance: number; storage: number; rationale: string } };
                       // chart lines × factor (A§5.15): singleAz 1/1; multiAzInstance 2/2; multiAzCluster 3/1 [A]
type TierDef = { id: TierId; variant: VariantId; vcpu?: number; memoryGB?: number;
                 networkGbps?: number; baselineShare?: number; priceIds: string[] };
type CapacityEntry = { variant: VariantId; tier?: TierId; dimension: string;
                       value?: number; formulaId?: string; unit: string;
                       scope: 'instance' | 'shard' | 'partition' | 'table' | 'account' | 'region' | 'prefix';
                       quotaPool?: string;          // D-47: entries in one pool share an account quota across variants
                       sourceType: 'official_quota' | 'official_spec' | 'official_pricing_definition'
                                 | 'derived_formula' | 'benchmark_assumption' | 'organiser_assumption' | 'user_input';
                       sourceUrl?: string; rationale?: string; retrievedAt: string };
type LatencyEntry = { variant: VariantId; tier?: TierId; lfMs: number; lfWriteExtraMs?: number; model: 'mmc' | 'delay';
                      baseMs?: number;              // chart unloaded latency L₀ (A§5.15). CI: lfMs ≥ 0 always; mmc → lfMs + S₀ = baseMs
                                                    // with S₀ = 1,000 × c ÷ the tier's full-speed capacity (never a burstable
                                                    // baseline or a cpuMs override); delay → lfMs = baseMs
                      serviceFrom?: string; sourceType: CapacityEntry['sourceType']; sourceUrl?: string; rationale?: string;
                      retrievedAt: string };        // provenance is checked like capacity (T-05); lookup (variant, tier), then variant
// A§5.15: the organisers' chart first; official AWS prices only for meters the chart does not cover.
// How usage becomes the entry's unit (A§8.9 unit table). Only resourceMonth divides hours by 730.
type UnitBasis =
  | { kind: 'resourceMonth' }                      // instance-, broker-, shard-, zone-, list-, rule-, secret-, metric-, gateway-, cluster-month
  | { kind: 'resourceHour' }                       // instance-, vCPU-, DPU-, RPU-hour: hours as they are
  | { kind: 'gbMonth' }                            // average GB stored over the month
  | { kind: 'gb' }                                 // GB sent, ingested or processed
  | { kind: 'perCount'; size: 1 | 1000 | 10000 | 1000000 };
      // 1M requests/runs/…; 10,000 CloudFront HTTPS requests or Secrets Manager API calls (reference);
      // 1,000 steps or emails; 1 monthly active user
type PriceTier = { from: number; unitPriceUsd: string };   // decimal string as published; `from` in the entry's `unit`
type PriceEntryBase = { priceId: string; unit: string; basis: UnitBasis; pricingModel: 'OnDemand';
                        tiers: [PriceTier, ...PriceTier[]];   // never empty; chart free allowances are a "0" first tier
                        sourceUrl: string };                  // the official AWS pricing page, for chart rows too (R2.5)
type PriceEntry =
  | (PriceEntryBase & { origin: 'organiser_chart';
                        chartIds: [string, ...string[]] })      // never empty: 'chart.apigw' ← ['apigw.tier1', 'apigw.tier2']
  | (PriceEntryBase & { origin: 'aws_reference'; sku: string; offerCode: string; offerVersion: string;
                        gap: string });                                    // the chart gap it fills, shown in the reference chart
type PricingSnapshot = { snapshotId: string; provider: 'aws'; region: 'us-east-1'; currency: 'USD';
                         retrievedAt: string; effectiveDate: string;
                         sources: { kind: 'organiser_chart' | 'aws_offer'; offerCode: string; version: string;
                                    url: string; sha256: string }[];  // organiser_chart: url = repo path of the transcribed chart
                         prices: PriceEntry[] };
type AssumptionEntry = { key: string; value: unknown; type: 'Assumed' | 'Default' | 'Benchmark assumption' | 'Organiser assumption' | 'Scope';
                         usedFor: string; rationale: string };
type SwapRule = { from: string; to: string; mapping: string; blockedWhen: { predicateId: string; message: string }[]; moveId: MoveId };
type EdgeRule = { from: NodeRole; to: NodeRole; modes: ('sync' | 'async')[];      // modes[0] is the default when connecting
                  fromVariants?: string[]; toVariants?: string[];                // globs on VariantId, e.g. 'objectStorage.*'
                  note?: string };   // ordered list (COMPONENT-TAXONOMY §3); resolved only by resolveEdgeRule() below
type MoveDef = { moveId: MoveId; precondition: string; addresses: string[]; searchedBy: ('enumerator' | 'agent' | 'sizer' | 'checklist')[];
                 inProof: boolean; params: Record<string, 'int' | 'tier' | 'variant' | 'bool'> };

// The single first-match resolver (core/catalog), shared by the canvas, V3 in the engine, the DSL parser and the fixtures:
// the FIRST rule whose roles and variant filters match decides; the edge is valid only if that rule lists its mode.
declare function resolveEdgeRule(rules: EdgeRule[], source: VariantDef, target: VariantDef, mode?: 'sync' | 'async')
  : { ok: true; rule: EdgeRule; defaultMode: 'sync' | 'async' } | { ok: false; code: 'E_EDGE_PAIR'; allowedModes: ('sync' | 'async')[] };

type CatalogBundle = { version: string; digest: string; variants: VariantDef[]; tiers: TierDef[];
                       capacity: CapacityEntry[]; latency: LatencyEntry[]; swapMatrix: SwapRule[];
                       moves: MoveDef[]; edgeRules: EdgeRule[]; variantAliases: VariantAlias[] };
// D-47: a renamed variant ID; readers move the node to `to` (family `type`), merging `config` under the node's own values.
type VariantAlias = { from: VariantId; to: VariantId; type: ComponentTypeId; config?: Record<string, unknown>;
                      tier?: TierId; reason: string };
type AssumptionsBundle = { version: string; digest: string; entries: AssumptionEntry[] };
type Bundles = { catalog: CatalogBundle; pricing: PricingSnapshot & { digest: string }; assumptions: AssumptionsBundle };
type BundleManifest = { engine: string; catalog: string; pricingSnapshot: string; assumptions: string;
                        knowledge: string; prompts: string; digests: Record<string, string> };
```

**Price arithmetic and selectability.**

- **Chart units (A§5.15, A§8.9).** A chart entry's `unit` is the chart's "Per" column (`instance-month`, `instance-hour`, `1M requests`, `GB-month`, …), and its `basis` says how a meter converts usage into that unit before `walkTiers`. **Only `resourceMonth` divides resource-hours by 730.** `resourceHour` (`batch`, `pooler`, `etl`, `warehouse`) bills hours as they are. `perCount` divides counts by its size. `gb` and `gbMonth` bill GB as they are. CI checks every chart entry's `basis` against a fixed table of chart units. A reference entry takes its `basis` from the catalog's price map (`data/price-map.json`, module 02), checked against its AWS unit; for example, CloudFront HTTPS requests are `perCount` with size 10,000. A deployment's `billingFactor` multiplies the instance and storage quantities. A chart line therefore equals price × quantity exactly, which T-06 checks.
- **Free allowances.** Only `chart.scheduler` (first 14 million runs) and `chart.auth` (first 10,000 monthly active users) have one, written as a zero-priced first tier: `[{ from: 0, unitPriceUsd: "0" }, { from: 14, unitPriceUsd: "1.00" }]` in millions of runs and `[{ from: 0, unitPriceUsd: "0" }, { from: 10000, unitPriceUsd: "0.02" }]` in users. Usage is aggregated per project before the walk, so the allowance applies once.
- **One `PricingProvider`.** `PricingProvider` (`price`, `walkTiers`, `extendLine`, all `bigint` micro-USD) lives in `core/catalog`. It is the single implementation used by the engine, optimizer, scenarios, quality (G7) and the server's palette prices. A§4.4 (errata 2026-12-18) lets those pure packages import `catalog`; bundles still arrive as parameters.
- **Selectable variants.** A variant is selectable in the palette only if the catalog data check passes for it:
  - default tier (if tiered);
  - capacity entries;
  - a latency entry with `retrievedAt`;
  - every meter resolved to price IDs or listed in `costExclusions`;
  - deployments for stateful variants;
  - a family card that covers it;
  - one positive fixture graph.

  Anything else is hidden (A§14.5).

### 3.3 Engine results [A§11.1 unless marked]

```ts
type Regime = 'baseline' | 'peak' | 'surge' | 'recovery';
type Ceiling = number | 'unbounded' | 'unresolved';
type EngineResult = { valid: false; issues: Issue[] } | ValidResult;
type ValidResult = {
  valid: true; inputHash: string; resultHash: string;
  versions: { engine: string; catalog: string; pricingSnapshot: string; assumptions: string };
  inputs: { workload: Workload; constraints: Constraints; settings: Settings };
  regimes: { baseline: RegimeResult } & Partial<Record<Regime, RegimeResult>>;
  ceilings: { systemMaxRps: Ceiling; breaksAtRps: Ceiling; breaksAtNodeId?: string; breaksAtDimension?: string };
  assumptionsApplied: { key: string; value: unknown; source: 'profile' | 'global' }[];
  issues: Issue[];                     // no blocking graph errors
  derivations: Record<string, Derivation>;   // key = JSON Pointer
  timeline: Timeline;                  // [errata 2026-12-18] time-ordered regime and queue intervals (A§9.6)
} & (
  | { cost: PricedCost; verdict: AssessedVerdict }
  | { cost: UnavailableCost; verdict: UnpricedVerdict }
);
// [errata 2026-12-18] three save outcomes. A malformed body is rejected with 422 and never stored.
type SavedVersion = { versionId: string; docHash: string; issues: Issue[]; clientRev?: number } & (
  | { state: 'invalid'; inputHash: null; runId: null; resultHash: null }        // storable, not evaluable (G1/G2 errors)
  | { state: 'pending'; inputHash: string; runId: null; resultHash: null;       // valid; canonical run not stored yet
      runError: 'E_ENGINE_TIMEOUT' | 'E_UNAVAILABLE' }
  | { state: 'verified'; inputHash: string; runId: string; resultHash: string }
);
// Version → run association is content-addressed: a version resolves its run through (project_id, input_hash).
// A later successful POST /api/engine/runs {versionId} turns 'pending' into 'verified' on reload without a new version.
type StoredRun = { runId: string; input: EngineInput; result: ValidResult; durationMs: number };

type RegimeResult = {
  entryRps: { offered: number; admitted: number; shed: number; waiting: number };
  nodes: Record<string, NodeMetrics>;
  edges: Record<string, { readRps: number; writeRps: number; bytesPerSec: number }>;
  queues: Record<string, QueueMetrics>;
  latency: { e2eMs: number | 'unstable'; readMs: number | 'unstable'; writeMs: number | 'unstable';
             hitWeightedMs: number | 'unstable';
             confidence: 'high' | 'medium' | 'low'; criticalPath: string[];
             paths: PathWitness[];             // [errata 2026-12-18] one witness per class and cache branch
             criticalPathId: string | null;    // the slowest active sync path (its totalMs = e2eMs); null when idle
             asyncCompletionSec: Record<string, number | 'unbounded'> };
};
// [errata 2026-12-18] e.g. I1: 'read:miss' (gw → lb → app → cache → db, the critical path at 40.45 ms) and 'write'
// (… → app → db, 39.44 ms); 'read:hit' ends at the cache. With 100% hits 'read:miss' is present but active = false.
type PathWitness = { pathId: string; class: 'read' | 'write'; branch: 'all' | 'hit' | 'miss'; active: boolean;
                     nodeIds: string[]; edgeIds: string[]; totalMs: number | 'unstable';
                     hops: { nodeId: string; edgeId: string | null; ms: number | 'unstable'; pointer: string }[] };
// [errata 2026-12-18] the engine's own fluid-model intervals (split at rate changes and queue-empty instants), so the peak
// timeline, repeated peaks and recovery overlapping the next peak are rendered from data, never recomputed in React.
type Timeline = {
  horizonSec: number; peakEverySec: number | null; recoveryOverlapsNextPeak: boolean;
  entry: { startSec: number; endSec: number; regime: Regime; offeredRps: number; admittedRps: number; shedRps: number }[];
  queues: Record<string, { startSec: number; endSec: number; regime: Regime; inflowMps: number; drainMps: number;
                           openingBacklog: number; closingBacklog: number; departures: number; pointer: string }[]>;
};
type NodeMetrics = {
  offered: { readRps: number; writeRps: number; opsPerSec?: number; bytesPerSec: number };
  capacity: Record<string, number>; utilisation: Record<string, number | 'unbounded'>;
  rho: number | 'unbounded' | 'not_applicable'; binding?: string;
  health: 'idle' | 'healthy' | 'warning' | 'critical' | 'elastic';
  model: 'mmc' | 'delay'; servers?: number; serviceMs?: number; waitMs?: number;
  latencyMs: { read?: number | 'unstable'; write?: number | 'unstable' };
  effectiveReplicas?: number; ceilingEntryRps: Ceiling;
};
type QueueMetrics = { arrivalMps: number; drainRateMps: number; steadyUtilisation: number | 'unbounded';
                      peakBacklog: number; endBacklog: number; departures: number;
                      drainSec: number | 'unbounded'; maxAgeSec: number | 'unbounded';
                      ageUtilisation: number | 'unbounded'; retentionOk: boolean;
                      readers?: Record<string, ReaderMetrics> };   // several readers of a stream, by node (errata 2026-12-26)
type ReaderMetrics = Pick<QueueMetrics, 'drainRateMps' | 'steadyUtilisation' | 'peakBacklog' | 'maxAgeSec'
                                       | 'ageUtilisation'>;
type PriceIssue = { code: 'E_PRICE_MISSING'; item: string; nodeId?: string; message: string };
type PricedCost = { status: 'AVAILABLE'; totalMicroUsd: number; peakProvisionedMicroUsd: number;
                    byNode: Record<string, number>; sharedMicroUsd: number; lines: CostLine[];
                    snapshot: { id: string; retrievedAt: string } };
type UnavailableCost = { status: 'UNAVAILABLE'; reason: PriceIssue };
type CostResult = PricedCost | UnavailableCost;
type PriceRefBase = { priceId: string; unitPriceUsd: string; unit: string; region: string;
                      pricingModel: string; sourceUrl: string; retrievedAt: string };
type PriceRef = (PriceRefBase & { origin: 'organiser_chart'; chartId: string })   // A§5.15: the chart row is required
              | (PriceRefBase & { origin: 'aws_reference'; sku: string });        // the offer SKU is required
type CostLine = { nodeId: string | null; item: string;
                  elasticity: 'fixed' | 'autoscaled' | 'per-request';
                  quantity: number; unit: string; microUsd: number;
                  priceRefs: [PriceRef, ...PriceRef[]];                           // never empty (Zod 4: z.tuple([PriceRef], PriceRef))
                  derivation: string };
type MeasuredCheck = {
  check: 'throughput' | 'latency' | 'budget'; regime?: Regime; status: 'PASS' | 'FAIL';
  actual: number | 'unstable' | 'unbounded'; target: number; unit: string;
  margin: number | null; evidencePointer: string;
  limiting?: { nodeId: string; metric: string; threshold: number };
};
type FailedCheck = MeasuredCheck & { status: 'FAIL' };
type OperationalCheck = MeasuredCheck & { check: 'throughput' | 'latency' };
type UnavailableBudget = { check: 'budget'; status: 'UNAVAILABLE'; reason: PriceIssue;
                           target: number; unit: 'microUSD' };
type Check = MeasuredCheck | UnavailableBudget;
type AssessedVerdict = { overall: 'FEASIBLE' | 'INFEASIBLE'; checks: MeasuredCheck[] };
type UnpricedVerdict = { overall: 'UNAVAILABLE' | 'INFEASIBLE'; reason: PriceIssue;
                         checks: [...OperationalCheck[], UnavailableBudget] };
type Verdict = AssessedVerdict | UnpricedVerdict;
type Derivation = { formulaId: string; expression: string;
                    inputs: Record<string, number | string>; value: number | string };

// [GD]
type Issue = { code: string; severity: 'error' | 'warning' | 'info'; message: string;
               ruleId?: string;              // 'V1'…'V11', a checklist rule or a gate
               nodeId?: string; edgeId?: string;
               field?: string;               // JSON Pointer into the ArchitectureDoc
               hint?: string };
```

**Invariants (tested in CI, A§11.1 contract invariants).** `valid` means structurally evaluable, not feasible. For unpriced results the same `PriceIssue` appears on `cost.reason`, the unavailable budget check and `verdict.reason`. An unpriced `INFEASIBLE` requires at least one operational `FAIL`; only `FAIL` checks are failure witnesses. Unavailable measurements omit amount, actual and margin but keep the budget target. `readMs` includes the slowest active miss; `hitWeightedMs` is the separate mean. `resultHash` excludes run IDs, timings, G5 findings and AI text.

### 3.4 Scenarios and comparisons

```ts
// [A§9]
type SwapTarget =
  | { nodeId: string; target: VariantId; edgeId?: never }
  | { edgeId: string; target: 'queueWorker'; nodeId?: never };
type SurgeSpec = { kind: 'surge'; multiplier: number; mode: 'sustained' | 'burst'; durationSec?: number };
type WhatIfPatch =
  | { op: 'replicas_minus_one' | 'cold_cache' | 'primary_failure' | 'dependency_slowdown'; nodeId: string }
  | { op: 'az_loss'; nodeId?: never };
type ScenarioSpec =
  | SurgeSpec
  | { kind: 'scaling'; nodeId: string }
  | ({ kind: 'swap' } & SwapTarget)
  | { kind: 'whatif'; patch: WhatIfPatch; surge?: SurgeSpec };

// [A§9.7.1]
type FixSite = 'gateway' | 'pool' | 'primaryWrites' | 'replicaReads';
type NextAction = { kind: 'try_move'; nodeId: string; moveId: MoveId; effectPointer: string } | { kind: 'run_architect' };

// [GD] The immutable basis every scenario, scale, swap, comparison and Architect run forks from (A§9.7 "common basis",
// A§10.6 "one workload transformation bound to the base version"). The client sends a BasisRequest; the server resolves
// it once into a content-addressed ScenarioBasis. Options patch the basis doc and keep the basis surge, which the engine
// applies exactly once, so 1× → 3× → scale → swap → 1× can never multiply twice.
// Wire shape, exactly (Zod .strict(), finding 09): 1× omits `surge` (never null, never multiplier 1); `surge` carries no
// `kind`; `durationSec` appears only with burst. The web app builds every basis with toBasisRequest() from its view state,
// so two tabs at the same load send identical bases and a return to 1× resolves the original basis ID.
type SurgeRequest = { multiplier: number; mode: 'sustained' }                       // 1 < multiplier ≤ 20
                  | { multiplier: number; mode: 'burst'; durationSec?: number };    // durationSec > 0 when present
type BasisRequest = { versionId: string; surge?: SurgeRequest };                    // absent surge = 1×
declare function toBasisRequest(view: { versionId: string; multiplier: number; mode: 'sustained' | 'burst';
                                        durationSec?: number }): BasisRequest;      // core/domain, used by every request
type ScenarioBasis = {
  basisId: string;                              // 'bas_' + all 52 base32 characters of SHA-256(canonical JSON below), §2
  versionId: string; docHash: string; requirementRev: number | null;
  surge: SurgeSpec | null;
  input: EngineInput;                           // { doc, scenario: surge | undefined }
  effectiveWorkload: Workload;                  // display only: the workload after the surge transformation
  constraints: Constraints;
  versions: { engine: string; catalog: string; pricingSnapshot: string; assumptions: string; knowledge: string };
};
type OptionKind = 'baseline' | 'stressed' | 'survival' | 'vertical' | 'horizontal' | 'hybrid'
                | 'swapped' | 'swapped_sized' | 'saved_version' | 'next_action';
type OptionPatch = { moves: Move[]; sizing: SizingChoice[] };        // applied to the basis doc; empty for the baseline
type SizingOutcome = Pick<SizingResult, 'status' | 'coverage'> & { failed: FailedCheck[] };
// A blocked option (A§9.3) has no input, patch or run. It keeps what was attempted and why it was refused (finding 11).
type BlockedOption = { ruleId: string; message: string; factIds: string[];
                       attempted: ScenarioSpec;              // e.g. { kind: 'swap', nodeId: 'gw', target: 'loadBalancer.alb' }
                       requirementRev: number | null;        // the policy revision that blocked it
                       stale?: boolean };                    // set by compare when the target basis pins another revision
// compare() input. The server resolves each OptionRef: a version's doc, or a stored option's patch applied to its basis
// version's doc; compare re-evaluates each one on the target basis, applying the target surge once. A stored option that
// was blocked has no patch and travels as a blocked input: compare never evaluates, ranks or recommends it, never picks it
// as noFit.closestOptionId and never turns it into a copy of the baseline. Under another requirement revision it is shown
// as `stale` ("blocked under rev 3; re-run the swap to recheck under rev 5"), still without a run.
// `patch` and `versionId` say how `doc` was built, so an option found by compare can still be applied.
type OptionInput = { optionKey: string; kind: OptionKind; label: string; ref: OptionRef;
                     versionId?: string; patch?: OptionPatch | null } & (
  | { doc: ArchitectureDoc; blocked?: never }
  | { doc: null; blocked: BlockedOption });

// Pure output of surge/scaling/swap/compare: no server IDs, no run IDs, no clock (finding: deterministic packages).
type ScenarioComputation = {
  kind: 'surge' | 'scaling' | 'swap' | 'compare'; basisHash: string;
  options: { optionKey: string;                 // 'A', 'B', … stable within the computation
             kind: OptionKind; label: string; spec?: ScenarioSpec; versionId?: string;
             patch: OptionPatch | null;         // null when blocked before any input exists
             input: EngineInput | null; inputHash: string | null;
             result: EngineResult | null;       // the server stores it as a canonical run and binds runId
             blocked?: BlockedOption;
             sizing?: SizingOutcome; notes: string[] }[];
  comparison: Omit<Comparison, 'deltas'> & { deltas: (Omit<Delta, 'operands'> & { operands: { optionKey: string; pointer: string }[] })[] };
  surge?: ScenarioSet['surge'];
};

// Server record (scenario_sets row), built by the server from a ScenarioComputation: IDs and run IDs assigned atomically,
// the complete set persisted (patches, blocked options, sizing outcomes, surge details). A reload never recalculates.
type ScenarioOption = {
  optionId: string;                         // = optionKey
  kind: OptionKind; label: string;
  spec?: ScenarioSpec; versionId?: string;  // for saved versions
  patch: OptionPatch | null;
  runId: string | null;                     // null when the option is blocked or invalid
  inputHash: string | null; resultHash: string | null;
  verdict: 'FEASIBLE' | 'INFEASIBLE' | 'UNAVAILABLE' | null;
  totalMicroUsd: number | null;             // null when cost is UNAVAILABLE
  systemMaxRps: Ceiling | null; e2eMs: number | 'unstable' | null;
  blocked?: BlockedOption;
  sizing?: SizingOutcome;                   // for sized options (§9.8)
  notes: string[];                          // deterministic notes, e.g. 'cannot fix: writes bound to the primary'
};
type Delta = { deltaId: string; metric: 'monthlyCost' | 'systemMaxRps' | 'nodeMaxRps' | 'e2eMs' | 'rho' | 'utilisation';
               unit: 'microUSD' | 'rps' | 'ms' | 'ratio'; fromOptionId: string; toOptionId: string;
               value: number | null;           // null when an operand is unavailable or a denominator is zero
               formula: string; operands: { runId: string; pointer: string }[] };   // both runs, so a saving links to both values
type Comparison = {
  basis: { basisId: string; regimes: Regime[]; snapshotId: string; constraints: Constraints; workloadHash: string };
  outcome: 'recommended' | 'no_fit' | 'withheld' | 'all_blocked';
  deltas: Delta[];
  eligibility: { optionId: string; eligible: boolean; failedPredicates: string[] }[];
  ranking: { optionId: string; rank: number }[] | null;       // null when withheld or all blocked
  recommendation: { optionId: string } | null;                 // exactly one eligible FEASIBLE option, or null
  noFit: { closestOptionId: string; action: NextAction; trials: { moveId: MoveId; status: 'skipped' | 'evaluated'; reason?: string; effectPointer?: string }[] } | null;
                                                               // only when some option is eligible; never a fictitious closest option
  withheld: { reason: 'UNPRICED'; priceIssues: PriceIssue[] } | null;
  sensitivity: { kind: 'break_even'; rps: number; between: [string, string] } | { kind: 'none'; reason: string } | null;
};
type ScenarioSet = {
  scenarioSetId: string; projectId: string; versionId: string; basis: ScenarioBasis;
  kind: 'surge' | 'scaling' | 'swap' | 'compare';
  spec: Exclude<ScenarioSpec, { kind: 'whatif' }> | { optionRefs: OptionRef[] };
  options: ScenarioOption[]; comparison: Comparison;
  surge?: { newBottlenecks: { nodeId: string; from: NodeMetrics['health']; to: NodeMetrics['health'];
                              rhoFrom: number | 'unbounded'; rhoTo: number | 'unbounded'; dimension: string }[];
            survival: { status: 'found' | 'best_found' | 'not_found' | 'unavailable';
                        absoluteMicroUsd: number | null; monthlyDeltaMicroUsd: number | null;
                        windowOnlyMicroUsd: number | null; limitingFigure?: string } };
  createdAt: string;
};
type OptionRef = { kind: 'version'; versionId: string } | { kind: 'scenario_option'; scenarioSetId: string; optionId: string };
```

### 3.5 Optimizer and search

```ts
// [A§11.1]
type SearchResult = { scopeId: string; coverageId: string } & (
  | { status: 'OPTIMAL'; winnerRunId: string; certificateId: string }
  | { status: 'INFEASIBLE'; certificateId: string; limiting: FailedCheck[] }
  | { status: 'INCOMPLETE'; reason: string; bestVerifiedRunId?: string }
);

// [GD]
type Move = { moveId: MoveId; targetIds: string[]; params: Record<string, string | number | boolean> };
type MoveError = { code: 'E_MOVE_PRECONDITION' | 'E_MOVE_BLOCKED' | 'E_MOVE_UNKNOWN'; moveId: MoveId; message: string; ruleId?: string };
type SizingChoice = { nodeId: string; tier?: TierId; replicas?: number; shards?: number; partitions?: number;
                      provisionedUnits?: { read?: number; write?: number }; consumers?: number };
type SearchSpace = {
  scopeId: string; baseInputHash: string;
  switches: { switchId: string; move: Move }[];               // ≤ 8 binary switches → ≤ 256 topologies
  sizing: { nodeId: string; choices: Omit<SizingChoice, 'nodeId'>[] }[];
  locks: { nodeId: string; what: 'tier' | 'count' | 'variant' }[];
  omitted: { site: string; reason: string }[];                 // declared up front, never shrunk after a timeout
  limits: { maxTopologies: 256; maxEvaluations: number };     // maxEvaluations applies per slice (one job)
};
type SizingTarget = { regimes: Regime[]; feasibilityMode: Constraints['feasibilityMode']; enforceBudget: boolean; locks: SearchSpace['locks'] };
// [GD] Always carries a valid, editable as-built configuration, even when no feasible sizing exists (a 10,000 RPS gateway
// quota cannot be fixed by replica counts: B.3, B.5). The as-built doc is never relabelled feasible; its failed checks travel with it.
type SizingResult = {
  status: 'OPTIMAL' | 'FEASIBLE_CANDIDATE' | 'NO_SOLUTION' | 'INCOMPLETE' | 'UNPRICED';
  asBuilt: { input: EngineInput; inputHash: string };   // best feasible if found; otherwise the closest configuration in S
                                                          // (fewest failed checks, then smallest normalised violation, then cost)
  best: { input: EngineInput; inputHash: string; costMicroUsd: number | null } | null;   // best feasible, if any
  failed: FailedCheck[];                                  // checks the as-built configuration still fails ([] when feasible)
  limiting?: FailedCheck[]; priceIssues?: PriceIssue[];
  coverage: 'complete' | 'partial'; reason?: string;
};

// [GD] The pinned requirement policy that every eligibility decision uses: sizing, enumeration, scenario options and
// comparison (A§9.7 step 4, A§10.8). Predicates live in core/knowledge, so search and compare can enforce them while
// searching (a cheaper disqualified design never hides a qualified runner-up); G4 is a report over the same predicates.
type PolicyContext = {
  requirementRev: number | null;
  source: 'confirmed' | 'proposed' | 'none';            // 'proposed' = an unconfirmed revision, or a draft's own extraction
  capabilities: { id: CapabilityId; level: 'must' | 'should'; predicateId: string }[];
  traits: TraitId[]; rules: TraitRule[];                  // MUST / MUST NOT rules that apply to the traits
  locks: SearchSpace['locks'];
  knowledgeDigest: string;
};
// [GD] Built per request or per job from the pinned revision and locks (core/knowledge/src/policy.ts), never a startup
// singleton (finding 13). A draft checks its own proposal against proposedPolicy(): the confirmed MUST / MUST NOT rules stay
// unchanged and the extracted capabilities and traits are added; an extracted rule that contradicts a confirmed one is a G0
// `conflict` item, never an override. The extraction becomes the project's policy only when the user applies the draft
// (an unconfirmed revision, source 'proposed') and then confirms it.
declare function policyFor(requirement: Pick<ConfirmedRequirement, 'rev' | 'spec' | 'traits' | 'confirmed'> | null,
                           locks: SearchSpace['locks'], k: KnowledgeSubset): PolicyContext;
declare function proposedPolicy(confirmed: PolicyContext, extracted: { spec: RequirementSpec; traits: TraitId[] },
                                k: KnowledgeSubset): PolicyContext;
// [GD, errata 2026-12-19] Lowercase hex SHA-256 of the canonical JSON (§2: sorted keys; arrays sorted by ID, as policyFor() and
// proposedPolicy() emit them) of the whole PolicyContext, requirementRev included. The one implementation (policy.ts) serves the
// proposal store, the claim check of proposal-bound jobs and replay; a pipeline never supplies a digest.
declare function policyDigest(policy: PolicyContext): string;

// [GD] Architect scope, coverage and continuation (A§10.8). The server declares S deterministically from the request and
// returns IDs that the routes in §5.12 resolve. "Continue search" is a new deterministic job on the same scope.
type SpaceRequest = { preset?: 'i1_ingress' | 'b10_01';   // the two documented demo spaces (A§8.12.1, A§9.8.1)
                      sites?: string[]; locks?: SearchSpace['locks'] };
type SearchScope = { scopeId: string; basisId: string | null;       // null for from_numbers and from_proposal (§3.8 baseline)
                     baselineRunId: string; requirementRev: number | null; space: SearchSpace; spaceDigest: string;
                     policyDigest: string; versions: ScenarioBasis['versions']; createdAt: string;
                     // [GD, errata 2026-12-19] The effective policy the search runs under (policyDigest = policyDigest(policy)) and
                     // the proposal it started from, if any. A continue job inherits both from here, never from the project.
                     policy: PolicyContext; proposalId: string | null;
                     buildSha: string };   // [GD] /api/meta build.sha of the server that declared it; a new release can't continue it
// [GD] Stable positions in S, so an interrupted search resumes exactly where it stopped (finding 15). A branch is one
// topology: 'b' + one bit per switch in SearchSpace.switches order ('b' alone when S has no switches, as in B10-01).
// Inside a branch, sizings are positions 0 … N−1 in mixed-radix order over SearchSpace.sizing (declared node order, then
// declared choice order, last node fastest). B10-01 has 2 tiers × 2 counts = positions 0–3 on branch 'b', so "stopped after
// one sizing" (cursor 1) and "after two" (cursor 2) are different states although the switch set is the same.
type BranchId = string;                                     // /^b[01]{0,8}$/, derived by code from the switches that are on
type SearchPosition = { branchId: BranchId; index: number };
type CoveredRange = { branchId: BranchId; from: number; to: number;   // positions [from, to) settled: evaluated, excluded or bounded
                      slice: number };                                // the job slice that settled them
// Pure and self-contained: what a later job needs to finish the same proof with no model call and no repeated position.
type ContinuationRecord = {
  scopeId: string; spaceDigest: string; policyDigest: string;          // SHA-256 of the canonical SearchSpace and PolicyContext
  versions: ScenarioBasis['versions'];
  slice: number;                                                       // 1 for the first job, + 1 per "Continue search" job
  cursor: SearchPosition | null;                                       // next unsettled position in the branch in progress
  frontier: { branchId: BranchId; floorMicroUsd: number | null }[];    // branches not started, in visiting order
  covered: CoveredRange[];                                             // every slice so far; pairwise disjoint
  incumbent: { inputHash: string; position: SearchPosition; costMicroUsd: number } | null;   // best verified eligible FEASIBLE
  unresolved: { inputHash: string; position: SearchPosition; priceIssues: PriceIssue[] }[];
  counts: SearchSummary['counts'];                                     // cumulative over slices
  remaining: { evaluations: number };                                  // left in this slice
};
// [GD] The enumerator is pure, so its candidates have no candidateId; the server assigns it when it stores the row.
type SearchEvent = { kind: 'candidate'; candidate: Omit<CandidateEvent, 'candidateId'> }
                 | { kind: 'checkpoint'; continuation: ContinuationRecord };   // after every settled position
type CoverageRecord = { coverageId: string; scopeId: string; jobId: string; slice: number;
                        counts: SearchSummary['counts']; complete: boolean;
                        continuation: ContinuationRecord | null;         // null when complete; "Continue search" resumes from it
                        incumbentRunId: string | null };                 // the stored run of the incumbent or winner
type Certificate = { certificateId: string; scopeId: string; status: 'OPTIMAL' | 'INFEASIBLE';
                     slices: { slice: number; jobId: string; coverageId: string }[];
                     covered: CoveredRange[];                            // tiles every branch's positions exactly once (G9)
                     branches: NonNullable<SearchSummary['certificate']>['branches'];
                     winnerRunId?: string; limiting?: FailedCheck[] };
type CandidateEvent = {
  candidateId: string; source: 'enumerator' | 'agent' | 'pinned';
  position?: SearchPosition;                                             // absent only for OUTSIDE_SCOPE agent proposals
  switchesOn: string[]; sizing: SizingChoice[]; inputHash: string; resultHash?: string;
  decision: 'kept' | 'rejected' | 'duplicate' | 'pruned' | 'unresolved' | 'invalid';
  reasonCode: 'FEASIBLE_BEST' | 'FEASIBLE_NOT_BEST' | 'FAIL_THROUGHPUT' | 'FAIL_LATENCY' | 'FAIL_BUDGET'
            | 'BLOCKED_REQUIREMENT' | 'INVALID_GRAPH' | 'BOUND_CAPACITY' | 'BOUND_LATENCY' | 'BOUND_COST'
            | 'DUPLICATE_HASH' | 'UNPRICED' | 'OUTSIDE_SCOPE';
  verdict?: 'FEASIBLE' | 'INFEASIBLE' | 'UNAVAILABLE'; costMicroUsd?: number;
  evidence?: { pointer?: string; bound?: string; ruleId?: string };
};
type SearchSummary = {
  scopeId: string; status: 'OPTIMAL' | 'INFEASIBLE' | 'INCOMPLETE';
  counts: { evaluated: number; duplicate: number; excluded: number; boundPruned: number; unresolved: number; unexplored: number };
  winner?: { inputHash: string; costMicroUsd: number; position: SearchPosition };
  limiting?: FailedCheck[]; stopReason?: 'deadline' | 'work_cap' | 'cancelled' | 'unpriced';
  withoutBudget?: { costMicroUsd: number; position: SearchPosition };   // INFEASIBLE: the cheapest design that misses only the budget
  certificate?: { scopeId: string; covered: CoveredRange[];              // evidence for G9; only OPTIMAL and INFEASIBLE
                  branches: { branchId: string; evidence: 'evaluated' | 'bound' | 'excluded' | 'mixed'; ref: string }[] };
  continuation?: ContinuationRecord;                                    // present exactly when status = INCOMPLETE
};
```

**Retry versus continuation** (finding 15):

- **Retry** is attempt 2 of the same job ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)). It resumes from the last persisted `checkpoint` record with the **same** `slice` and the **stored** `remaining`, never refilled, so a crash cannot buy extra work. A position re-evaluated after that checkpoint is recognised by `(job, branch, position)` and is neither stored nor streamed twice.
- **Continuation** is a new `continue` job. It inherits every pin of the job it resumes (`resumeOf`): the requirement revision, proposal, basis, baseline run, destination head and scope. It runs under the scope's stored `policy`, never a policy rebuilt from the project, so a search started from an unapplied draft keeps the draft's policy (errata 2026-12-19). It loads `CoverageRecord.continuation` and rejects with `409 E_PROOF_STALE` only if the stored policy no longer hashes to `policyDigest`, `scopeId` or `spaceDigest` differ, `versions` differ (a new engine, catalog, pricing, assumptions or knowledge version), or the running `build.sha` differs from the scope's `buildSha` (a new release). A change to the project's head or requirement since then is caught at apply, as for any Architect result. It runs slice + 1 with fresh `remaining = limits.maxEvaluations`, never revisits a covered position and makes no model call.
- **G9** accepts a certificate only if the `covered` ranges of all slices tile every branch's positions exactly once and every position is settled by exactly one evidence row. A row with a `resultHash`, or for one invalid design, settles its own position; any other row settles the positions up to the next row or the end of its branch.
- **`stopReason: 'unpriced'`** offers no continuation: the same snapshot cannot price the unresolved candidates.

### 3.6 Knowledge [GD]

```ts
type TraitId = string; type CapabilityId = string;   // capability IDs may contain dots: 'payments.checkout' (module 10)
type DomainId = 'flash_sale' | 'marketplace' | 'data_pipeline' | 'saas' | 'generic';
// [GD] `sourceUrl` is always a page on an allow-listed domain: official (docs.aws.amazon.com, aws.amazon.com,
// learn.microsoft.com) for any card, or secondary (algomaster.io, blog.algomaster.io) for pattern-card facts only
// (A§10.4.3 rule 4; errata 2026-12-24). A book is never a fact's source.
// [GD] Applicability (errata 2026-12-19). `variants: 'all'` = every variant of the card's family (component facts) or any
// design (pattern facts); otherwise a non-empty list. There is no empty list. `conditions` must all hold (e.g.
// 'deployment=multiAzInstance'); [] = unconditional.
type Fact = { factId: string; cardId: string; subject: string; variants: 'all' | [VariantId, ...VariantId[]]; conditions: string[];
              dimension: string; statement: string; sourceUrl: string; sourceTitle: string; retrievedAt: string };
// Chapter-level pointer to the team's copies of Xu, System Design Interview (Vol. 1 2nd ed., Vol. 2). Never text (D-25, D-27).
type BookRef = { volume: 1 | 2; chapter: number };
type RubricDimension = 'effort' | 'consistency' | 'coldStart' | 'schemaRigidity' | 'accessPatternRigidity'
                     | 'elasticity' | 'scalingCeiling' | 'lockIn' | 'migrationEffort';
type RubricScore = { score: 1 | 2 | 3 | 4 | 5; justification: string; factIds: string[] };
// One card per palette family (24 = 13 P0 + 11 P0-lite). It covers every variant of the family; each fact is scoped by
// `variants` and `conditions` (deployment mode, capacity mode…), and rubric scores are per variant (full rubric for the
// GD-9 variants). A variant is selectable only if its family card exists (§3.2).
type ComponentCard = { cardId: string; kind: 'component'; family: ComponentTypeId; variants: VariantId[];
                       title: string; aliases: string[];         // [GD] concept catalog (§7, A§10.4.2), e.g. 'NoSQL database (DynamoDB)'
                       profile: string; facts: Fact[];
                       rubric?: Partial<Record<VariantId, Partial<Record<RubricDimension, RubricScore>>>>;
                       author: string; reviewer: string; version: string; lastChecked: string };
type PatternCard = { cardId: string; kind: 'pattern'; title: string; aliases: string[]; problem: string;
                     triggers: { traits?: TraitId[]; metrics?: string[] }; fragmentDsl: string; engineEffect: string;
                     companions: string[]; tradeOffs: string[]; antiPatterns: string[]; facts: Fact[];
                     defaults: { edgeClassMap?: Record<string, ClassMapPreset>; batchUnit?: Record<string, 'record' | 'file'>;
                                 policies?: Record<string, NonNullable<NodeSpec['policies']>>;
                                 edges?: Record<string, EdgePreset>; sinks?: Record<string, SinkPreset> };   // expanded by code only
                     requiredInputs: PatternInput[];           // typed user inputs the fragment needs, e.g. 'rateLimitRps'
                     requiredFactIds: string[];                // [GD] component-card facts the fragment depends on; [] if none
                     bookRefs?: BookRef[];                     // chapters that informed the prose fields; component cards have none
                     author: string; reviewer: string; version: string; lastChecked: string };
// [GD] Every number a pattern contributes (finding 18). Keys name the fragment's own roles: edges as '<sourceRole>-><targetRole>'
// (e.g. 'caller->provider'), sinks by role ('provider'). A proposal edge carrying that patternId is matched to exactly one
// fragment edge by its node roles; with zero or two matches the label is ignored and adds no numbers (errata 2026-12-24). A constant becomes the doc value with input origin
// 'assumed' (an "Assumed" chip the user can confirm). An { input } value must come from G0 or the user, otherwise the draft
// returns a `missing_required` clarification. The model never supplies any of these numbers.
type PatternInput = 'rateLimitRps' | 'sendRatePerSec' | 'recordsPerFile';
type PresetNumber = { value: number; rationale: string } | { input: PatternInput };
type EdgePreset = { share?: { read?: PresetNumber; write?: PresetNumber }; callsPerRequest?: PresetNumber;
                    retry?: { maxRetries: number; failureRate: PresetNumber } };
type SinkPreset = { rateLimitRps?: PresetNumber; sendRatePerSec?: PresetNumber; baseLatencyMs?: PresetNumber };
// [GD] Knowledge links (errata 2026-12-19), the only paths retrieve() follows (A§10.4.2, modules/10-knowledge-and-policy-checks.md, knowledge artefacts):
//   active traits → rules whose `when` traits are all active; confirmed capability → its `ruleIds` (even without the trait)
//   rule (MUST/SHOULD) → `patternIds` that satisfy it; rule (MUST_NOT) → `patternIds` it excludes; capability → `patternIds`
//   rule → `factIds`; pattern → its own `facts` + `requiredFactIds` → applicability filter (`variants`, `conditions`)
type TraitRule = { ruleId: string; when: TraitId[];            // a conjunction: every listed trait must be active
                   level: 'MUST' | 'SHOULD' | 'MUST_NOT'; then: string; predicateId: string;
                   patternIds: string[];                        // may be empty only when an engine check satisfies the rule (TR-10)
                   factIds: [string, ...string[]] };            // ≥ 1 fact that justifies the rule
type Capability = { id: CapabilityId; label: string; predicateId: string; description: string;
                    ruleIds: string[];                          // rules that apply once the capability is confirmed
                    patternIds: [string, ...string[]] };        // ≥ 1 pattern that provides it (A§10.4.3 rule 5)
type DimensionSet = { comparison: string; dimensions: string[] };
type DomainProfile = { domain: DomainId; workload: Partial<Workload>; peak?: Workload['peak'];
                       constraints: Partial<Pick<Constraints, 'maxLatencyMs' | 'feasibilityMode'>>;   // e.g. flash sale: 300 ms (B.3)
                       traits: TraitId[] };
type ReferenceSystem = { id: string; title: string; domain: DomainId; traits: TraitId[]; scaleBand: 'S' | 'M' | 'L';
                         dsl: string; rationale: string; expectedInsights: string[] };
// [GD] Requirement predicates (core/knowledge/src/predicates, pure). Used by G4 reports, scenario eligibility, the
// sizer, the enumerator and the preview worker, all with the same PolicyContext (§3.5).
type PredicateOutcome = { predicateId: string; status: 'pass' | 'fail' | 'not_applicable';
                          evidence: { nodeIds: string[]; edgeIds: string[]; pointers: string[] }; reason?: string };
declare function evaluatePredicate(predicateId: string, doc: ArchitectureDoc, result: ValidResult | null,
                                   policy: PolicyContext, bundles: Bundles): PredicateOutcome;
type ChecklistRule = { ruleId: string;                         // 'REL-01' … 'OPS-01', the 31 rules of A§10.4.6
                       category: 'REL' | 'SCL' | 'PERF' | 'COST' | 'SEC' | 'DATA' | 'TEN' | 'OPS';
                       priority: 'P0' | 'P1'; predicateId: string; condition: string;
                       severity: 'error' | 'warning' | 'info';
                       escalate?: { to: 'error'; whenTraits: TraitId[] };   // e.g. REL-01 → error with high_availability
                       thresholds?: Record<string, number>;               // shown with each finding (D-23)
                       fix: { moveId?: MoveId; text: string }; factIds: string[] };
type JudgementItem = { id: 'J1' | 'J2' | 'J3' | 'J4' | 'J5' | 'J6' | 'J7' | 'J8'; question: string };   // A§10.4.7, reviewer only
type Knowledge = { version: string; digest: string; cards: (ComponentCard | PatternCard)[]; traits: { id: TraitId; definition: string }[];
                   rules: TraitRule[]; capabilities: Capability[]; dimensionSets: DimensionSet[];
                   profiles: DomainProfile[]; referenceSystems: ReferenceSystem[];
                   checklist: ChecklistRule[]; judgement: JudgementItem[] };
// [A§11.1]
type RetrievalRequest = {
  task: TaskId; traits: TraitId[]; capabilities: CapabilityId[]; domain: DomainId;
  scaleBand: string; variants: VariantId[]; dimensions: string[];
  cardIds: string[];   // [GD] concept questions only: the validated `getCards` IDs; empty otherwise
};
// [GD] What the `advisor_plan` model chooses from (A§10.4.2, §10.6): every approved card once, sorted by ID.
// Aliases: ≤ 8 per card, lowercase, 1–40 characters, unique within the card, never another card's ID.
type ConceptCatalogEntry = { cardId: string; kind: 'component' | 'pattern'; title: string; aliases: string[] };
// [GD]
type RetrievalManifest = { task: TaskId; knowledgeDigest: string; factIds: string[]; exampleIds: string[];
                           scores: Record<string, number>; filtered: { id: string; reason: string }[]; gaps: string[] };
type KnowledgeContext = { facts: Fact[]; patterns: PatternCard[]; rules: TraitRule[]; examples: ReferenceSystem[]; manifest: RetrievalManifest };
```

### 3.7 AI artefacts [A§11.1 unless marked]

LLM output schemas contain no numeric metric, verdict, ranking or URL fields. IDs are strings restricted to the current call's issued set and validated in code.

```ts
// [GD, errata 2026-12-25] Route types (core/domain/src/schemas/llm.ts; D-48). Users choose an effort level, never a
// model; a preset maps effort × task profile to a route and a missing route steps down, never up.
type LlmRoute = { primary: string | null; fallback: string | null;       // model names, 1–200 chars or null
                  reasoningEffort?: 'low' | 'medium' | 'high';           // OpenAI routes only
                  output?: 'json_schema' | 'json_object' | 'text';
                  outputCapFactor?: number };                            // 1–4 (errata 2026-12-27), multiplies the task's output cap
// LLM_MODEL_ROUTES and the ai.routes setting: flat profile keys override the MEDIUM effort (the pre-effort shape,
// still accepted); an effort key overrides that effort's routes per profile; medium wins a profile named by both.
type EffortRoutesOverride = { fast?: LlmRoute; design?: LlmRoute; explain?: LlmRoute; critic?: LlmRoute;
                              low?:    { [P in 'fast' | 'design' | 'explain' | 'critic']?: LlmRoute };
                              medium?: { [P in 'fast' | 'design' | 'explain' | 'critic']?: LlmRoute };
                              high?:   { [P in 'fast' | 'design' | 'explain' | 'critic']?: LlmRoute };
                              advanced?: { [P in 'fast' | 'design' | 'explain' | 'critic']?: LlmRoute } };


type RequirementSpec = { domain: DomainId; summary: string;
  capabilities: { id: CapabilityId; level: 'must' | 'should' }[];
  stated: { name: 'rps' | 'peakMultiplier' | 'peakDurationSec' | 'peaksPerMonth' | 'budgetUsd'
                 | 'maxLatencyMs' | 'readShare' | 'payloadKB' | 'cacheHitRatio'
                 | 'filePayloadKB'                        // size of the files users open (errata 2026-12-26)
                 | 'callPayloadKB'                        // size of each call to an outside service (errata 2026-12-26)
                 | 'recordsPerFile' | 'rateLimitRps' | 'sendRatePerSec'    // pattern inputs (PatternInput, §3.6)
                 | 'asyncTargetSec'                        // deadline of background work (errata 2026-12-26)
                 | 'batchRecords' | 'batchWindowSec' | 'batchRunsPerMonth'   // work that comes in one go (errata 2026-12-27)
                 | 'providerLatencyMs'                     // an outside service's response time; the only input with several values
                 | 'itemWorkMs'                            // work of one record or message (errata 2026-12-27)
                 | 'maxUtilisation'                        // 0.7 or 0.95 for every part: feasibilityMode (errata 2026-12-27)
                 | 'hotKeyShare';                          // the part of the work on one item (errata 2026-12-27)
            inputId: string;                              // G0 resolves the typed source span
            subject?: CapabilityId }[];                   // required for per-sink inputs: whose provider limit it is
  unmapped: string[]; assumptions: string[] };

// [GD-22] The confirmed requirement is stored per project as immutable revisions, separate from graph versions
// (it changes gates and eligibility, never engine numbers, so it is not part of the engine input hash).
type ConfirmedRequirement = { rev: number; spec: RequirementSpec; traits: TraitId[];
                              source: 'draft' | 'user' | 'sample'; confirmed: boolean; createdAt: string };

// [GD] G0 reconciliation. Code parses every quantity span first; each one must end up bound to a field, explicitly
// rejected or explicitly queried — the model's omissions cannot silently pass. Defaults are applied only after this,
// and every value keeps its InputOrigin (§3.1).
type ParsedSpan = { inputId: string; span: [number, number]; value: number; unit: string;
                    candidateFields: string[];                 // fields the surrounding words allow, e.g. ['budgetUsd']
                    percentile?: number;                       // 'p99 300 ms' → 99; never bound on its own (mean only)
                    binding: { field: string; by: 'code' | 'model' } | { rejected: string } | null };
// Every offered option is representable by the engine (finding 17). There is no "leave latency unconstrained": the engine
// needs a numeric maxLatencyMs. A value fixed by an answer gets origin 'user', and a default never overwrites it.
type ClarificationOption =
  | { kind: 'use_span'; spanIndex: number; field?: string; label: string }  // bind that span's value to `field`, else the item's field
  | { kind: 'use_value'; value: number; unit: string; label: string }       // e.g. "use 300 ms as the mean-latency target"
  | { kind: 'typed'; unit: string; min: number; max: number; label: string } // the user types the value
  | { kind: 'not_a_requirement'; spanIndex: number; label: string };        // reject a span (never offered for a required field)
type Clarification = { clarificationId: string; textHash: string;         // SHA-256 of the NFC-normalised requirement text
                       items: { itemId: string; field: string; subject?: CapabilityId; spans: [number, number][];
                                kind: 'conflict' | 'unbound_quantity' | 'missing_required' | 'unsupported_target';
                                message: string;                           // e.g. 'P99 targets are not modelled (mean only, P99 at P1)'
                                options: ClarificationOption[] }[] };
// Bound to one clarification and to the exact text it was raised on; every item is answered exactly once (else 422).
type ClarificationAnswers = { clarificationId: string; sourceJobId: string; textHash: string;
                              items: { itemId: string; optionIndex: number; value?: number }[] };   // value only for 'typed'

// [A§11.1, errata 2026-12-18] edges can now express B.5's file units and class mappings without numbers; shares,
// retries and provider limits come from the cited pattern's defaults and typed user inputs, never from the model.
type ClassMapPreset = 'w_to_r' | 'w_to_rw' | 'rw_to_w';       // B.5 'w→r', 'w→rw'; B.6 'r→w,w→w'
// [errata 2026-12-26] what a connection is for when it does not take everything its caller handles; code turns it into a
// share (AIA-10) and ignores it where it could hide load. Never a figure.
type TrafficUse = 'every_request' | 'some' | 'on_failure';
type TopologyProposal = {
  nodes: { id: string; type: ComponentTypeId; variant: VariantId; label: string;
           qualitative?: Record<string, string | boolean>;   // enums only: writePolicy, consistency, deployment…
           rationale: { text: string; patternIds: string[]; factIds: FactIds } }[];
  edges: { source: string; target: string; mode: 'sync' | 'async';
           carries: 'auto' | 'reads' | 'writes' | 'both'; purpose: string;
           batchUnit?: 'record' | 'file'; classMap?: ClassMapPreset; patternId?: string; traffic?: TrafficUse;
           stores?: 'many_per_file' | 'one_per_file' }[];
};

type FactIds = [string, ...string[]];
type InputRef = { kind: 'input' | 'preset'; id: string };
type ArgRef = InputRef | { kind: 'entity' | 'fact'; id: string };
type AdvisorStep =
  | { tool: 'getArchitecture' | 'findCheaper' | 'suggestScenarios' }
  | { tool: 'runSurge'; multiplier: InputRef; mode: 'sustained' | 'burst' }
  | { tool: 'simulate'; presetId: string }
  | { tool: 'compareScaling' | 'sizeNode'; nodeId: string }
  | ({ tool: 'swapComponent' } & SwapTarget)
  | { tool: 'explainMetric'; claimId: string }
  | { tool: 'getCards'; cardIds: [string, ...string[]] }    // [GD] 1–3 IDs from the concept catalog; any other ID rejects the plan
  // [errata 2026-12-26, module 11 AIA-12] read-only: what the design is made of, and what its checks found
  | { tool: 'describeComponents'; nodeIds: [string, ...string[]] }      // 1–12
  | { tool: 'reviewDesign'; topics: ('security' | 'reliability' | 'data_safety' | 'tenant_isolation' | 'operations')[] };
type AdvisorPlan =
  | { intent: 'out_of_scope'; steps: [] }
  | { intent: 'concept'; steps: Extract<AdvisorStep, { tool: 'getCards' }>[] }
  | { intent: 'describe_design' | 'review_design'      // [errata 2026-12-26, module 11 AIA-12]
            | 'explain_metric' | 'what_if' | 'compare_options' | 'recommend_fix';
      steps: AdvisorStep[] };   // maxItems: 4; intent-specific allow-list

type ClaimSet = {
  claimIds: string[];
  prosCons: { optionId: string; dimension: string; polarity: 'pro' | 'con'; factIds: FactIds; text: string }[];
  notes: { kind: 'explain' | 'consider'; text: string; factIds: FactIds }[];
};
type MovePlan = { moves: { moveId: MoveId; targetIds: string[]; params: Record<string, ArgRef>;
                           addresses: string; rationale: string; factIds: FactIds }[] };
type ReviewFindings = { findings: { item: string; severity: 'error' | 'warn' | 'info'; nodeIds: string[];
                                    rationale: string; factIds: FactIds; claimIds: string[]; suggestedMoveId?: MoveId;
                                    confidence: 'low' | 'medium' | 'high' }[] };

type LLMResult<T> = {
  origin: 'fixture' | 'live' | 'replay'; cached: boolean; attempt: number;
  usage: { inputTokens: number; outputTokens: number } | null;
  costMicroUsd: number | null;
} & (
  | { status: 'ok'; value: T }
  | { status: 'refused' | 'incomplete' | 'invalid' | 'blocked' | 'error'; code: string }
);

// [GD] issued claims and rendered outputs
type TaskId = 'extract' | 'topology' | 'advisor_plan' | 'advisor_answer' | 'report' | 'architect_moves'
            | 'architect_explain' | 'review' | 'draft_explain';
// A claim is bound in code to exactly one operand form: a direct run value, or a stored comparison delta with BOTH runs.
type ClaimOperand =
  | { kind: 'run'; runId: string; pointer: string }
  | { kind: 'delta'; scenarioSetId: string; deltaId: string;
      from: { runId: string; pointer: string }; to: { runId: string; pointer: string } };
type IssuedClaim = { claimId: string; subject: string; metric: string; optionId?: string; regime?: Regime; unit: string;
                     comparator?: 'higher' | 'lower' | 'equal' | 'meets' | 'violates';
                     operand: ClaimOperand; formula?: string };     // never sent with raw values to the model
// The planner (advisor_plan) receives only this catalog — IDs and subjects, no values — so explainMetric can name only
// claims issued for the pinned run (subjects mentioned in the question, bottlenecks and failed checks first; ≤ 40 entries).
type ClaimCatalogEntry = { claimId: string; subject: string; metric: string; regime?: Regime };
type RenderedSegment = { kind: 'text'; text: string }
                     | { kind: 'metric'; claimId: string; display: string;
                         links: { runId: string; pointer: string }[] }   // one link for a run value, two for a delta
                     | ({ kind: 'price'; priceId: string; display: string; sourceUrl: string; retrievedAt: string }
                        & ({ origin: 'organiser_chart'; chartId: string } | { origin: 'aws_reference'; sku: string }))
                     | { kind: 'citation'; factId: string; cardId: string; sourceUrl: string };
type RenderedAnswer = { segments: RenderedSegment[]; withheldClaims: number; origin: LLMResult<unknown>['origin'] };
type DecisionReport = { reportId: string; jobId?: string;       // the read route adds the job: its origin and charge (module 13 AID-04)
                        scenarioSetId: string; question: string;
                        options: ScenarioOption[]; comparison: Comparison;
                        prosCons: { optionId: string; dimension: string; polarity: 'pro' | 'con'; rendered: RenderedAnswer }[];
                        narrative: RenderedAnswer; risks?: RenderedAnswer[];   // the cited "consider" notes, not repeated in the narrative
                        missingDimensions: { optionId: string; dimension: string }[];
                        status: 'complete' | 'degraded'; versions: Record<string, string> };
type AdvisorMessage = { messageId: string; threadId: string; versionId: string; role: 'user' | 'assistant';
                        question?: string; plan?: AdvisorPlan; toolResults?: { tool: string; ref: string }[];
                        answer?: RenderedAnswer; suggestedScenarios?: ScenarioSpec[];
                        suggestedQuestions?: string[];                     // after a refusal [errata 2026-12-26]
                        suggestedActions?: ('run_review' | 'failure_tests')[];   // after a design review [errata 2026-12-26]
                        createdAt: string };
// [GD, errata 2026-12-19] A computed finding: what checklist() (G5), the preview worker and R1's validated output produce. It has
// no storage identity, so it exists before any version or proposal does (unsaved edits, a draft in progress, replay evidence).
type ComputedFinding = { source: 'checklist' | 'reviewer'; item: string; severity: 'error' | 'warn' | 'info';
                         nodeIds: string[]; message: RenderedAnswer | string; fixMoveId?: MoveId };
type FindingTarget = { kind: 'version'; versionId: string } | { kind: 'proposal'; proposalId: string; appliedVersionId: string | null };
// A persisted finding (findings table, GET /api/findings): the server adds the ID, status and target when it stores a computed
// finding. A proposal's finding can be fixed only once appliedVersionId is set.
type Finding = ComputedFinding & { findingId: string; status: 'open' | 'dismissed' | 'fixed'; target: FindingTarget };
// [GD] engine break-even inputs for COST-04/COST-06, computed by the caller (server after a save) because quality cannot run the engine
type Counterfactual = { ruleId: 'COST-04' | 'COST-06'; nodeId: string; change: 'swap_to_lambda' | 'dynamo_capacity_mode';
                        currentMicroUsd: number; alternativeMicroUsd: number | null; alternativeRunId: string };
type G0Report = { spans: ParsedSpan[];                     // every parsed quantity, bound, rejected or queried
                  resolved: { name: RequirementSpec['stated'][number]['name']; value: number; unit: string;
                              span: [number, number] | null;      // null: typed as an answer
                              subject?: CapabilityId; origin: InputOrigin }[];
                  assumed: { pointer: string; value: number | string | boolean; origin: 'profile_default' }[];   // defaults, applied last
                  missing: string[]; conflicts: { name: string; spans: [number, number][] }[];
                  status: 'pass' | 'needs_confirmation'; clarification: Clarification | null };
type CoverageReport = { capabilities: { id: CapabilityId; level: 'must' | 'should'; status: 'covered' | 'gap'; evidence: string[];
                                        reason?: string }[];         // [GD, module 10] why a capability is a gap
                        // [GD, module 10] the pinned policy's MUST and MUST NOT rules: a violated one blocks like a gap (KNW-FR-14)
                        rules?: { ruleId: string; level: 'MUST' | 'MUST_NOT'; status: 'kept' | 'violated' | 'not_applicable';
                                  evidence: string[]; reason?: string }[];
                        mustCoverage: number | 'not_assessed';           // 'not_assessed' with zero musts, never 100%
                        status: 'pass' | 'gaps' | 'not_assessed' };
// [GD] Membership is not enough: every cited fact must be bound by code to the option, dimension and conditions it is
// cited for. Bindings come from each option's actual variants and deployment/capacity modes matched against the fact's
// `variants` and `conditions`; a true fact about the wrong option or mode (e.g. DynamoDB on-demand cited for a
// provisioned option) has no binding and is withheld.
// [GD, errata 2026-12-19] A binding states the concrete variants it covers. A fact with variants 'all' bound to an option
// expands to that option's variants in the fact card's family; a note binding (optionId null) or a pattern fact keeps 'all'.
// G7 accepts a binding only if its variants include the variant the cited option actually uses.
type FactBinding = { factId: string; optionId: string | null;      // null = applies to the whole question (notes)
                     dimension: string; variants: 'all' | [VariantId, ...VariantId[]]; conditions: string[] };
type GroundingContext = { issuedClaims: IssuedClaim[]; bindings: FactBinding[]; requiredDimensions: { optionId: string; dimension: string }[];
                          allowList: string[] };
type GroundingReport = { accepted: ClaimSet; withheld: { path: string; code: string }[]; g8: { optionId: string; pro: boolean; con: boolean }[];
                         status: 'pass' | 'repairable' | 'degraded' };
```

### 3.8 Jobs, events, traces and budget [GD]

```ts
type JobKind = 'draft' | 'advise' | 'report' | 'architect' | 'review' | 'alternatives';
type JobStatus = 'queued' | 'running' | 'succeeded' | 'degraded' | 'failed' | 'blocked' | 'cancelled';
type ReplayRef = { recordingId: string };   // replay a recorded, verified live run; never falls back to a live call (§5.13)
type AiEffort = 'low' | 'medium' | 'high' | 'advanced';   // [GD, errata 2026-12-25] user-chosen level, D-48; never a model
// effort? [GD, errata 2026-12-25] optional on every LLM-using input below except continue and alternatives (they keep
// the admitted level): the request is clamped to ai.maxEffort and frozen into jobs.config['ai.effort'] at submission.
type JobInput =
  | { kind: 'draft'; requirement: string; answers?: ClarificationAnswers; replay?: ReplayRef; effort?: AiEffort }   // ≤ 2,000 code points
  | { kind: 'advise'; threadId?: string; question: string; basis?: BasisRequest; replay?: ReplayRef; effort?: AiEffort }
  | { kind: 'report'; scenarioSetId: string; question?: string; replay?: ReplayRef; effort?: AiEffort }
  | { kind: 'architect'; mode: 'improve'; basis: BasisRequest; space?: SpaceRequest;
      pinnedMove?: { moveId: MoveId; targetIds: string[] }; replay?: ReplayRef; effort?: AiEffort }
  // A§10.8 "design from a requirement (draft first)" is a normal draft job (its own budget, clarifications and answers),
  // then this job on the draft's checked proposal, which the UI submits automatically. Each job keeps its own A§10.8 limits.
  | { kind: 'architect'; mode: 'from_proposal'; proposalId: string; space?: SpaceRequest; replay?: ReplayRef; effort?: AiEffort }
  | { kind: 'architect'; mode: 'from_numbers'; workload: Workload; constraints: Constraints; space?: SpaceRequest; effort?: AiEffort }   // generic B.1
  | { kind: 'architect'; mode: 'continue'; resumeOf: string }   // jobId of an INCOMPLETE search; same scope, no model calls;
                                                               // inherits that job's pins and its scope's stored policy (§3.5)
  // [GD, errata 2026-12-19] What R1 and G10 bind to. With `proposalId`, the job reviews or searches that stored, checked proposal
  // (its doc, check run, gate evidence and the effective policy its checks used, stored with it), before or after Apply. Every job
  // naming a `proposalId` (these two and Architect `from_proposal`) pins that stored policy and its requirement revision, never the
  // project's current requirement. Without it, `versionId` (review) or `basis` (alternatives) names a saved version, with the
  // requirement revision current at submission.
  | { kind: 'review'; proposalId?: string; replay?: ReplayRef; effort?: AiEffort }
  | { kind: 'alternatives'; basis?: BasisRequest; proposalId?: string };   // deterministic; never budget-gated
type VersionOrigin = 'ai_draft' | 'reference_template' | 'ai_architect' | 'reviewer_fix';
type ReadyToApply = { proposalId: string; proposedVersionDoc: ArchitectureDoc; diffSummary: string;
                      versionOrigin: VersionOrigin;                       // copied to the version on apply
                      inputOrigins: InputOrigins;                         // copied to graph_versions.input_origins (finding 04)
                      baseVersionId: string | null;                       // the version it was derived from, if any
                      baselineRunId: string | null;                       // Architect: the pinned baseline run (JobContext.baseline)
                      destinationHeadVersionId: string;                   // the head it may be applied onto (§5.8 drift)
                      basisId: string | null;                             // Architect improve: the proof's basis
                      proposedRequirement?: { spec: RequirementSpec; traits: TraitId[] } };   // drafts and from_proposal [GD-22]
// A checked proposal is stored once (proposals table) and can be applied once, even while the job still explains or
// reviews it: the verified graph never waits for prose (A§6 draft dialog). Apply inserts the only graph version.
type Proposal = { proposalId: string; jobId: string; state: 'checked' | 'applied' | 'superseded';
                  readyToApply: ReadyToApply; checks: { gate: string; status: 'pass' | 'warn' }[]; appliedVersionId: string | null };
// [GD, errata 2026-12-19] What a pipeline hands saveProposal (§8): the checked proposal, the stored canonical run its checks used and
// the effective policy they ran under (a draft's proposedPolicy(), otherwise the job's policy). The store checks that the run
// belongs to the project and has the proposal's input hash, then writes run_id, policy and policy_digest = policyDigest(policy).
type ProposalRecord = ReadyToApply & { checks: Proposal['checks']; checkRunId: string; policy: PolicyContext };
type Job = {
  jobId: string; projectId: string; versionId: string | null; kind: JobKind; status: JobStatus;
  stage: string | null; progress: { done: number; total: number | null } | null;
  effort: AiEffort | null;                                              // [GD, errata 2026-12-25] the admitted level; null without a model call
  origin: 'none' | 'fixture' | 'live' | 'replay' | 'mixed';      // derived from linked spans
  llmCostMicroUsd: number | null;                                   // sum of this job's ledger rows; null if any is unknown
  proposal: Proposal | null;                                        // drafts and Architect results
  result: { type: 'version' | 'advisor_message' | 'report' | 'findings' | 'search' | 'clarification'; id: string;   // id = clarificationId
            clarification?: Clarification } | null;
  basisId: string | null; requirementRev: number | null;            // pinned at submission [GD-22]
  basis: BasisRequest | null;   // the wire basis the job was submitted with (input.basis), so a reopened editor can compare it with its view
  baselineRunId: string | null; destinationHeadVersionId: string | null;   // Architect baseline and apply target (JobContext)
  threadId?: string;            // [GD, errata 2026-12-26] advise only: where the answer is written; submission makes one for a first question
  attempt: number;                                                  // current attempt (part of the ownership check, modules/08-jobs-events-and-tracing.md, job system)
  search?: SearchResult;
  error: { code: string; message: string } | null;
  createdAt: string; startedAt: string | null; finishedAt: string | null;
};
// [GD] what the runner hands to a pipeline, and what the pipeline must return (§8, modules/08-jobs-events-and-tracing.md, job system)
type JobContext = {
  jobId: string; projectId: string; kind: JobKind; input: JobInput; tags: string[];
  baseVersionId: string | null; basis: ScenarioBasis | null;
  requirementRev: number | null; requirement: ConfirmedRequirement | null;   // the pinned revision (null = none)
  policy: PolicyContext;                                            // built for this job from that revision and its locks (§3.5)
  // [GD, errata 2026-12-19] A job bound to a stored proposal (input.proposalId, or inherited by a continue job through resumeOf):
  // the subject is the proposal's own doc and run, and requirementRev is the proposal's. policy is the proposal's stored one,
  // except for a continue job, which runs under its scope's stored policy (§3.5). Never the project's current requirement.
  proposal: { proposalId: string; doc: ArchitectureDoc; inputHash: string; runId: string; policyDigest: string;
              proposedRequirement?: ReadyToApply['proposedRequirement'] } | null;
  // Architect only: the canonical starting point, stored as a run before the job starts (finding 15). improve → the basis
  // run; from_proposal → the draft proposal's run; from_numbers → the generic B.1 doc with the given numbers. Never a version.
  baseline: { input: EngineInput; inputHash: string; runId: string; inputOrigins: InputOrigins; source: 'basis' | 'proposal' | 'generic_b1' } | null;
  history?: AdvisorMessage[];                     // [GD, errata 2026-12-25] advise only: the thread's last six messages, oldest first
  destinationHeadVersionId: string | null;                          // the project head pinned at submission (apply target)
  attempt: number; attemptDeadline: string; jobDeadline: string;   // ISO times; see modules/08-jobs-events-and-tracing.md, job system for the recovery rule
  remaining: { llmCalls: number; repairs: number; searchEvaluations: number };   // charged at dispatch, kept across attempts
  checkpoint: Record<string, unknown>;                              // completed step IDs and their stored results
  signal: AbortSignal;                                              // aborted on cancel, lost ownership or deadline
};
type JobOutcome = { status: 'succeeded' | 'degraded' | 'failed' | 'blocked';
                    result: Job['result']; search?: SearchResult; error?: { code: string; message: string } };
// [GD] What a pipeline may yield (finding N3). The runner assigns `seq`, appends inside the job's ownership check and writes
// `result` and `done` with the terminal status in one transaction (finalise, modules/08-jobs-events-and-tracing.md, job system). `llm_call`, `engine_run` and
// `candidate` are appended by the adapter that stores the underlying row, in the same transaction (§8).
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type PipelineEvent = DistributiveOmit<Extract<JobEvent, { type: 'stage' | 'progress' | 'gate' | 'partial_result' | 'error' }>, 'seq'>;

type JobEvent =
  | { type: 'stage'; seq: number; data: { stage: string; label: string; index: number; total: number } }
  | { type: 'progress'; seq: number; data: { done: number; total: number | null; unit: string } }
  | { type: 'llm_call'; seq: number; data: { spanId: string; task: TaskId; model: string; origin: 'fixture' | 'live' | 'replay';
                                             attempt: number; status: LLMResult<unknown>['status']; tokensIn: number | null;
                                             tokensOut: number | null; costMicroUsd: number | null; cached: boolean; latencyMs: number } }
  | { type: 'engine_run'; seq: number; data: { runId: string; inputHash: string; resultHash: string;
                                               verdict: 'FEASIBLE' | 'INFEASIBLE' | 'UNAVAILABLE'; totalMicroUsd: number | null } }
  | { type: 'gate'; seq: number; data: { gate: 'G0' | 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'G8' | 'G9' | 'G10' | 'R1';
                                         status: 'pass' | 'fail' | 'warn' | 'repaired' | 'degraded'; details: { code: string; message: string }[] } }
  | { type: 'candidate'; seq: number; data: CandidateEvent }
  | { type: 'partial_result'; seq: number; data: { kind: 'proposal' | 'claims' | 'search_progress' | 'findings'; ref: string } }
  | { type: 'result'; seq: number; data: { result: NonNullable<Job['result']>; search?: SearchResult } }
  | { type: 'error'; seq: number; data: { code: string; message: string; retryable: boolean } }
  | { type: 'done'; seq: number; data: { status: Exclude<JobStatus, 'queued' | 'running'> } };

type TraceSpan = { spanId: string; traceId: string; parentId: string | null; jobId: string | null; attempt: number | null;
                   kind: 'http' | 'engine' | 'scenario' | 'gate' | 'retrieval' | 'llm' | 'candidate' | 'render' | 'job';
                   name: string; startedAt: string; endedAt: string | null;   // endedAt null = still open, or the process died
                   status: 'open' | 'ok' | 'error' | 'abandoned';
                   attrs: Record<string, string | number | boolean | null>;
                   llm?: { origin: 'fixture' | 'live' | 'replay'; model: string; promptVersion: string; promptHash: string;
                           promptRef: string | null;   // restricted, redacted prompt record (llm_prompts), project-scoped
                           ledgerId: string | null;    // the reservation that paid for this attempt
                           tokensIn: number | null; tokensOut: number | null; costMicroUsd: number | null;
                           cacheHit: boolean; attempt: number;
                           servedModel: string | null;   // proxy's x-litellm-model-group: the name the client asked for, not the upstream model
                           servedDeploymentId: string | null;   // [GD] x-litellm-model-id; upstream model via /v1/model/info?litellm_model_id=
                           attemptedRetries: number | null; attemptedFallbacks: number | null;   // x-litellm-attempted-retries / -fallbacks
                           costSource: 'proxy' | 'usage_rates' | null } };   // proxy = x-litellm-response-cost; null = unknown
// [GD, errata 2026-12-19] ai/llm/config/rates.json, the rate and bound card. It is built into the image, so rc-1 carries the
// confirmations in the rc-1 candidate commit and later confirmations reach release-1 (LLM-05). Every probed or routed model
// (each model named in LLM_MODEL_ROUTES) needs a sourced rate, even under hard caps, but rates alone never authorise a paid call (modules/09-ai-gateway-and-providers.md, LLM client specification): the model also needs its billingBound (source 1),
// or the card needs hardCaps (source 2). Values are organiser-confirmed or read from the proxy's GET /v1/model/info, each with its
// source and date; null until then.
type RatesCard = {
  version: string;
  estimateOverheadTokens: number;                       // 2,048: the allowance for estimates only, never a bound
  models: Record<string, {
    rate: { inputUsdPerMTok: number; outputUsdPerMTok: number; source: string; confirmedAt: string } | null;
    billingBound: { overheadTokens: number;             // billed input tokens per attempt ≤ request bytes + overheadTokens
                    maxAttempts: number;                // most billable attempts per call, the proxy's own retries and fallbacks included
                    servedBy: [string, ...string[]];    // every model the proxy may answer with; the reservation uses their highest rates
                    source: string; confirmedAt: string } | null;
  }>;
  hardCaps: { mode: 'per_class'; probeUsd: number; nonDemoUsd: number; demoUsd: number; failClosed: true; source: string; confirmedAt: string }
          | { mode: 'single_key'; capUsd: number; failClosed: true; source: string; confirmedAt: string }
          | null;                                       // failClosed: LiteLLM's reservation plus fail_closed_budget_enforcement
  // [GD, errata 2026-12-19] The organisers' written confirmation that the proxy omits x-litellm-attempted-retries and
  // x-litellm-attempted-fallbacks only when they are 0. Without it an omitted header is unknown, never 0 (modules/09-ai-gateway-and-providers.md, LLM client specification).
  proxyHeaders: { omittedAttemptCountsMeanZero: true; source: string; confirmedAt: string } | null;
  // [GD, module 09 P-1] the team's decision to accept the app-side hard cap as a bound source (`app_cap`); null until
  // recorded. `local` (a developer's own key) accepts the app cap regardless.
  appCap: { source: string; confirmedAt: string } | null;
};
// [GD-8, module 09] ai/fixtures/<task>/<scenarioId>/<attempt>.json; synthetic answers written by the team, never live output.
// A record answers only its own task, scenario and prompt version; anything else is E_FIXTURE_MISSING.
type LlmFixture = { description: string;
                    match: { task: TaskId; scenarioId: string; promptVersion: string };      // promptVersion: '<task>@v<N>'
                    status: 'ok' | 'refused' | 'incomplete' | 'invalid' | 'error';
                    response: unknown;                                                       // the task output for 'ok'
                    usage: { inputTokens: number; outputTokens: number } | null };
type BudgetSummary = { limitMicroUsd: 10000000; spentMicroUsd: number; reservedMicroUsd: number;
                       unknownUsageCalls: number; demoReserveMicroUsd: 1500000;
                       thresholds: { warn: 0.6; nonDemoBlock: 0.85 };
                       state: 'ok' | 'warn' | 'demo_only' | 'blocked' | 'unreconciled';   // 'unreconciled' until the T1 opening entry exists
                       openingMicroUsd: number | null;   // informational: the opening row is already counted once in the sums
                       ratesConfirmed: boolean;
                       boundExceeded: boolean;   // [GD] an uncleared settled cost above its reservation; paid calls held (E_BOUND_EXCEEDED)
                       gatewayKeySpendMicroUsd: number | null;   // last x-litellm-key-spend seen, for reconciliation only
                       byModel: { model: string; calls: number; costMicroUsd: number }[];
                       byKind: { kind: JobKind | 'probe'; calls: number; costMicroUsd: number }[];
                       // [IAM-08] the active workspace's share of the global ledger and its soft quota (null = none)
                       workspace: { workspaceId: string; spentMicroUsd: number; reservedMicroUsd: number; quotaMicroUsd: number | null } };
// [GD] A verified live run recorded for replay (demo and T-15), finding 26. It is created in a team project and is usable
// from judge projects only after an explicit publish (POST /api/recordings/:id/publish); a content match never grants access.
// It carries the evidence it cites, so a fresh judge project re-verifies and re-stores everything locally (§5.13).
type ReplayEvidence = {
  runs: { inputHash: string; resultHash: string; input: EngineInput }[];   // re-evaluated on replay (pure, free); hashes must match
  scenarioSets: Omit<ScenarioSet, 'projectId' | 'versionId' | 'createdAt'>[];   // re-store with new IDs and remap run IDs
  search?: { scope: SearchScope; coverage: CoverageRecord; certificate?: Certificate };   // re-stored under new IDs
  // [GD, errata 2026-12-19] The proposal's check run is the evidence run with checkRunInputHash. On replay its policy is stored
  // with requirementRev set to this project's pinned revision and policy_digest recomputed (§5.13 step 4).
  proposal?: ReadyToApply & { checks: Proposal['checks']; checkRunInputHash: string; policy: PolicyContext };
  report?: DecisionReport; message?: AdvisorMessage;
  findings?: ComputedFinding[];                         // stored with the replay job's own target
};
// Everything that defines the question and no IDs: a fresh sample copy can match, a different question cannot.
type ReplayDigestInput = {
  kind: JobKind; mode?: string; text?: string;          // text NFC-normalised, trimmed, whitespace-collapsed, lower-cased
  baseDocHash: string | null; surge: SurgeRequest | null;
  options?: { kind: OptionKind; docHash: string | null; patch: OptionPatch | null; blocked: BlockedOption | null }[];   // in order
  compareTarget?: { docHash: string; surge: SurgeRequest | null };
  pinnedMove?: { moveId: MoveId; targetIds: string[] };
  space?: { request: SpaceRequest; spaceDigest: string; locks: SearchSpace['locks'] };
  requirement: { specHash: string; traits: TraitId[]; confirmed: boolean } | null;   // the resolved requirement content
  answers?: ClarificationAnswers['items'];
  promptVersion: string; schemaVersions: Record<string, string>; bundleDigests: Record<string, string>;
};
type ReplayRecording = { recordingId: string; projectId: string; kind: JobKind; label: string; sourceJobId: string;
                         visibility: 'team' | 'judge'; publishedAt: string | null;   // 'judge' only through the publish route
                         release: { imageId: string; bundleDigests: Record<string, string>; promptVersion: string };
                         inputDigest: string;          // SHA-256 of the canonical ReplayDigestInput
                         events: JobEvent[];           // validated events only, as streamed live; IDs rewritten on replay
                         result: Job['result'];
                         evidence: ReplayEvidence; traceId: string; createdAt: string };
```

**Input ceiling (A§10.2).** A single confirmed, finite, nonnegative USD-per-million input/output pair per model must cover the entire permitted range. Before each dispatch, including probe, retry, repair and fallback, enforce **≤ 100,000 prompt tokens** on the complete request. Over-limit → `E_CONTEXT_LIMIT` before reservation or transport. Do not use an estimate as proof of the ceiling. [LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification) defines the separate billing and input checks.

## 4. Error model

**Envelope (A§7.2):** every non-2xx JSON response has exactly this body:

```json
{ "code": "E_STALE_PARENT", "message": "Head moved to ver_k2m9…; reload and replay your edits.",
  "details": [ { "field": "/parentId", "expected": "ver_k2m9…", "actual": "ver_a41p…" } ],
  "nodeId": null, "edgeId": null }
```

`details[]` items are free-form objects with a `field` (JSON Pointer) when applicable; for graph validation, `details` contains `Issue` objects. The `x-request-id` header identifies the request in logs and traces.

| HTTP | When | Codes |
|---|---|---|
| 400 | Malformed JSON, wrong content type, bad query parameter | `E_BAD_REQUEST` |
| 401 | No or expired session; wrong email or password; wrong team access code at sign-up (when an administrator set that gate) | `E_UNAUTHENTICATED`, `E_INVALID_CREDENTIALS`, `E_ACCESS_DENIED` |
| 403 | The caller's workspace role is not enough (a viewer saving, an editor managing members); judge access changing a workspace or publishing a recording | `E_FORBIDDEN_ROLE`, `E_ACCESS_DENIED` |
| 404 | Unknown ID **or** an ID outside the session's active workspace (never reveal existence); an unknown, expired, used or revoked invitation | `E_NOT_FOUND`, `E_INVITE_INVALID` |
| 409 | Email already registered at sign-up; stale parent on save; head, base or confirmed requirement changed before apply; stale requirement revision; idempotency key reused with a different input; unsaved local edits at apply; a proof that no longer matches its inputs; removing or demoting a workspace's last owner | `E_EMAIL_TAKEN`, `E_STALE_PARENT`, `E_HEAD_CHANGED`, `E_STALE_REQUIREMENT`, `E_IDEMPOTENCY_CONFLICT`, `E_JOB_STATE`, `E_UNSAVED_EDITS`, `E_PROOF_STALE`, `E_LAST_OWNER` |
| 413 | Body > 1 MB; graph > 100 nodes or > 300 edges | `E_PAYLOAD_TOO_LARGE`, `E_GRAPH_TOO_LARGE` |
| 422 | Schema violation (malformed doc); invalid graph on explicit evaluation or import; text over limit; unknown variant/bundle on import; a password under the minimum length (setting `auth.passwordMinLength`, at least 10) or equal to the email; a setting value outside its bounds | `E_VALIDATION`, `E_WEAK_PASSWORD`, `E_GRAPH_INVALID` (details = `Issue[]`), `E_TEXT_LIMIT`, `E_UNKNOWN_VARIANT`, `E_BUNDLE_MISSING`, `E_SETTING_INVALID` |
| 429 | Rate limit (AI jobs 10 per 10 minutes per user and 30 per workspace, settings `limits.*` [A, IAM-08]; general API 300/min per user [GD-16]); a workspace over its soft LLM quota at reservation (a job error) | `E_RATE_LIMITED` (+ `Retry-After`), `E_WORKSPACE_QUOTA` |
| 503 | Engine pool timeout (2 s); database unavailable; readiness failing; gateway unavailable for a synchronous check | `E_ENGINE_TIMEOUT`, `E_UNAVAILABLE` |
| 500 | Unexpected exception (logged with stack; body never contains internals) | `E_INTERNAL` |

**Code registry** (owner = who emits it; `[A]` = defined in ARCHITECTURE.md, `[GD]` = defined here):

| Code | Severity / status | Emitted by | Meaning |
|---|---|---|---|
| `E_UNKNOWN_TYPE`, `E_UNKNOWN_VARIANT`, `E_CONFIG_RANGE` [A] | Error | engine V1/V10, import | Not in catalog; out-of-range config |
| `E_NO_ENTRY`, `E_DANGLING_EDGE`, `E_SELF_LOOP`, `E_DUP_EDGE`, `E_EDGE_PAIR`, `E_CYCLE` [A] | Error | engine V2–V4 | Topology errors |
| `W_UNREACHABLE`, `W_NO_CONSUMER` [A] | Warning | engine V5–V6 | Idle but costed node; queue without consumer |
| `E_CACHE_NO_BACKING`, `E_NO_WRITE_PATH` [A] | Error | engine V7 | Cache-aside path missing |
| `E_CACHE_WRITE_ROUTE` [GD] | Error | engine V7 | The cache's `writePolicy` does not match its write route: write-through needs a sync cache → store write edge, write-behind an async one (COMPONENT-TAXONOMY §3.2) |
| `E_WORKLOAD_RANGE` [A] | Error | engine V8 | Workload out of range |
| `I_WEIGHTS_NORMALISED`, `E_ROUTING` [A] | Info / error | engine V9 | Weights normalised; missing route |
| `E_LIMIT` [A] | Error | engine V11 | Payload above service maximum |
| `I_CACHE_ASIDE` [A] | Info | engine R-CA | Implied cache-aside routing applied |
| `I_FAILURE_EFFECT` [A] | Info | engine A§9.4 | What a failure test changed: one message per affected component, plus the placement assumption of a zone loss |
| `I_VARIANT_RENAMED` | Info | engine V1 (D-47) | A node saved with a renamed variant ID is evaluated as its replacement |
| `E_NUMERIC_RANGE` [A] | Error | engine | Overflow; never hash NaN/Infinity |
| `E_PRICE_MISSING` [A] | Result state | engine cost | Missing rate → cost/budget `UNAVAILABLE` |
| `E_BUNDLE_MISSING` [A] | 422 / startup failure | server, import | Pinned bundle absent or digest mismatch |
| `E_TEXT_LIMIT` [A] | 422 | domain schemas | Requirement > 2,000 or label > 60 code points |
| `E_CONTEXT_LIMIT` [A] | Job error | `llm` | Complete prompt exceeds 100,000 input tokens, its bound is unverified, or prompt plus output cap exceeds the route's window |
| `E_FIXTURE_MISSING` [A] | Job error | `llm` fixture transport | No synthetic response for this request |
| `E_GRAPH_TOO_LARGE`, `E_STALE_PARENT`, `E_HEAD_CHANGED`, `E_STALE_REQUIREMENT`, `E_IDEMPOTENCY_CONFLICT`, `E_JOB_STATE`, `E_ENGINE_TIMEOUT`, `E_ACCESS_DENIED`, `E_UNAUTHENTICATED`, `E_INVALID_CREDENTIALS`, `E_FORBIDDEN_ROLE`, `E_EMAIL_TAKEN`, `E_WEAK_PASSWORD`, `E_NOT_FOUND`, `E_RATE_LIMITED`, `E_VALIDATION`, `E_GRAPH_INVALID`, `E_BAD_REQUEST`, `E_PAYLOAD_TOO_LARGE`, `E_UNAVAILABLE`, `E_INTERNAL` [GD] | HTTP | server | See the table above |
| `E_PLAN_INVALID`, `E_SCHEMA_INVALID`, `E_CLAIMS_WITHHELD`, `E_BUDGET_BLOCKED`, `E_GATEWAY_UNAVAILABLE`, `E_REFUSED`, `E_INCOMPLETE_RESPONSE` [GD] | Job error / gate detail | `ai`, `llm`, `quality` | Invalid plan (nothing executes); invalid model output after repairs; withheld claims; budget block; gateway down; refusal; truncation |
| `E_MOVE_PRECONDITION`, `E_MOVE_BLOCKED`, `E_MOVE_UNKNOWN` [GD] | Candidate reason | `optimizer` | Move not applicable, blocked by a requirement, or unknown |
| `E_LEASE_EXPIRED`, `E_DEADLINE` [GD] | Job error | server job runner | The lease expired, or an attempt overran its deadline, on the last allowed attempt. The job is finalised explicitly; checked proposals and a search's `INCOMPLETE` frontier are kept ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) |
| `E_STALE_ATTEMPT` [GD] | Internal (logged) | server job runner | A write, renewal or new unit of work refused because its attempt no longer owns the job (status, owner, lease or deadline, [Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) |
| `E_ALLOWANCE_EXHAUSTED` | LLM result `blocked` | server job runner | A model call refused because the job's work allowance (`remaining.llmCalls` or `remaining.repairs`, charged at dispatch and kept across attempts) is used up; nothing is reserved or sent ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) |
| `E_UNSAVED_EDITS`, `E_PROOF_STALE` [GD] | HTTP 409 | server apply | Apply needs a saved, current editor state; an Architect proof cannot be reused after its base, requirement or scope changed |
| `E_RATES_UNCONFIRMED`, `E_LEDGER_UNRECONCILED`, `E_BOUND_EXCEEDED`, `E_ROUTE_UNAVAILABLE` [GD] | Job error (`blocked`) | `llm` budget, ledger, routes | No confirmed bound for a paid call: neither confirmed rates with a confirmed billing bound nor a hard cap that fits (A§10.2); T1 opening balance not reconciled yet; an earlier call cost more than its reservation, so paid calls are held until reviewed; the task's profile has no qualified, listed model, or discovery hasn't succeeded (A§2.2, errata 2026-12-19) |
| `E_REPLAY_MISMATCH` [GD] | Job error (`failed`); HTTP 409 on publish | server replay | Recorded evidence no longer matches (release, bundles, prompts, the question's digest, or a re-evaluated evidence hash), or a recording of another release is published; never falls back to a live call |

## 5. REST API (`/api`)

**Conventions.** JSON bodies (`content-type: application/json`), ≤ 1 MB. Every `/api` route except `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/session`, `POST /api/auth/logout`, `/api/meta` and the health checks requires a valid session cookie. A `POST`, `PUT`, `PATCH` or `DELETE` whose `Origin` names another host, or that the browser marks `Sec-Fetch-Site: cross-site`, is refused with `400 E_BAD_REQUEST` (06 IAM-NFR-04). Every project-scoped route resolves its project inside the session's **active workspace** (`requireProject`, module 06) and runs its queries inside that workspace's tenant transaction, so row-level security applies: a project of any other workspace answers `404 E_NOT_FOUND` (never reveal existence) and a workspace role that is too low answers `403 E_FORBIDDEN_ROLE` [GD-5, D-31]. Route schemas are Zod objects from `core/domain`, registered with Fastify so the same schema validates, types and documents (OpenAPI, [GD-3]). Module 01 Platform and operations owns these conventions and the server kernel; the service column names the package that does the work and, in brackets, the module responsible for it. TanStack Query keys used by `frontend` are given per endpoint.

**Examples are illustrative, not fixtures** (errata 2026-12-19). In the JSON blocks below, `//` lines annotate, one block may hold several examples, and an unquoted `…` marks abridged fields or values, so some examples don't parse as written. The planned executable samples belong in `core/domain/fixtures/api/*.json`, parsed with their Zod schemas by the contracts job (§10 check 1).

| # | Method and path | Service (module) | Query key (web) |
|---|---|---|---|
| 5.1 | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/session`, `POST /api/auth/logout`, `GET /api/me`, `PATCH /api/me/onboarding`, `PUT /api/me/active-workspace`, `GET /api/me/sessions`, `DELETE /api/me/sessions/:sessionId`; `GET`/`POST /api/workspaces`, `PATCH /api/workspaces/:id`, members, invitations and audit under `/api/workspaces/:id`; `GET /api/invitations/:token`, `POST /api/invitations/:token/accept`; `GET`/`PATCH /api/workspaces/:id/settings` | server identity (06), settings (07) | `['me']`, `['me', 'sessions']`, `['workspaces', id, 'members' \| 'invitations' \| 'audit' \| 'settings']`, `['invitation', token]` |
| 5.2 | `GET /healthz`, `GET /readyz`, `GET /api/meta`, `POST /api/ai/check` | server (01, 09) | `['meta']`, `['readyz']` |
| 5.3 | `GET /api/catalog`, `/api/catalog/capacity`, `/api/catalog/latency`, `/api/pricing/:snapshotId`, `/api/reference`, `/api/knowledge/cards/:id`, `/api/preview-bundle` | catalog, knowledge (02, 10) | `['catalog']`, `['reference']`, `['card', id]`, `['previewBundle']` |
| 5.4 | `POST /api/projects`, `GET /api/projects?cursor&limit`, `GET /api/projects/:id`, `PATCH /api/projects/:id` (rename), `DELETE /api/projects/:id` (soft delete: the creator, or a workspace owner or admin; `200 { projectId, deletedAt }`), `POST /api/projects/:id/restore` (undo within one hour; `200 { project }`; `404` otherwise), `PUT /api/projects/:id/requirement`, `GET /api/projects/:id/requirements/:rev` | server + knowledge predicates / G4 (04, 10) | `['projects', 'list']` (one infinite query, pages by cursor; the header's recent projects are its first 8 rows, never a second cache), `['project', id]`, `['requirement', id, rev]` |
| 5.5 | `POST /api/projects/:id/versions`, `GET /api/projects/:id/versions`, `GET /api/versions/:vid`, `GET /api/versions/:a/diff/:b`, `PUT /api/projects/:id/head` | server + engine (04, 03) | `['versions', projectId]`, `['version', vid]` |
| 5.6 | `POST /api/engine/runs`, `GET /api/engine/runs/:runId`, `GET /api/engine/runs/:runId/derivations` | engine (03) via server (01) | `['run', runId]`, `['derivation', runId, pointer]` |
| 5.7 | `POST /api/scenarios/surge`, `/scaling`, `/swap`, `/compare`, `GET /api/scenarios/:id` | scenarios (12) via server (01) | `['scenario', id]` |
| 5.8 | `POST /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/events` (SSE), `POST /api/jobs/:id/cancel`, `POST /api/jobs/:id/apply` | jobs (08) + ai (11, 13) | `['job', id]` |
| 5.9 | `GET /api/advisor/threads/:id`, `GET /api/reports/:id`, `GET /api/findings` | server read models (08; findings 10) | `['thread', id]`, `['report', id]`, `['findings', projectId, target]` |
| 5.10 | `GET /api/traces/:traceId`, `GET /api/traces/:traceId/spans/:spanId/prompt`, `GET /api/projects/:id/traces`, `GET /api/budget` | tracing (08) | `['trace', id]`, `['prompt', spanId]`, `['traces', projectId]`, `['budget']` |
| 5.11 | `POST /api/import` (export is client-side, `ArchitectureExport` §3.1) | server + engine (04, 03) | — |
| 5.12 | `GET /api/search/scopes/:scopeId`, `GET /api/search/coverage/:coverageId`, `GET /api/search/certificates/:certificateId` | optimizer records (12) via server (01) | `['scope', id]`, `['coverage', id]`, `['certificate', id]` |
| 5.13 | `GET /api/recordings`, `POST /api/recordings`, `POST /api/recordings/:id/publish` | server replay (08) | `['recordings']` |

### 5.1 Accounts, sessions and workspaces

**Delivered by module 06 (workspaces, D-31) and module 07 (workspace settings).** Accounts are an email and a password; a session is a database row whose ID travels in an encrypted HttpOnly cookie, so sign-out and revocation take effect at once. Every session has one **active workspace**, and every project belongs to one workspace. Shapes are the Zod schemas in `core/domain/src/schemas/identity.ts` and `settings.ts`; fixtures are in `core/domain/fixtures/api/` (`me.user.json`, `me.guest.json`, `workspaces.list.json`, `workspace-members.json`, `invitation-*.json`, `invitations.list.json`, `audit.list.json`, `sessions.list.json`, `settings.workspace.json`).

**`POST /api/auth/signup`** — create an account and sign in.

```json
// request
{ "firstName": "Ada", "lastName": "Lovelace", "email": "ada@example.com",
  "password": "correct-horse-battery", "accessCode": "<when the server asks for it>", "invitationToken": "<optional>" }
```

```text
201 Created   body: Me (below)
Set-Cookie: sc_session=<encrypted session id>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=<auth.sessionHours × 3600>
```

- Validation: names 1–60 code points after trimming; email lower-cased, at most 254 characters; password at least `auth.passwordMinLength` (10 by default, never below 10) and at most 128 code points, not equal to the email (`422 E_WEAK_PASSWORD`). Passwords are hashed with scrypt (N=2^15, r=8, p=3, 32 MiB).
- **Who may sign up** is the platform setting `auth.signup` (module 07): `open` (the default on every deployment, D-46), `invite_or_code` (an invitation, or `accessCode` equal to `APP_ACCESS_CODE`, compared in constant time) or `invite_only`; an administrator may choose any of them. A refused sign-up is `401 E_ACCESS_DENIED`. `GET /api/meta` reports `signup: { accessCodeRequired, invitationRequired }`.
- **Without an invitation** the account gets its own workspace, "<first name>'s workspace", as owner. **With `invitationToken`** it joins that workspace with the invitation's role instead (a bad token is `404 E_INVITE_INVALID`); either way the new session's active workspace is that one.
- `Secure` is set only when the browser used HTTPS (directly, or through the proxy's `X-Forwarded-Proto`), because browsers drop a `Secure` cookie on plain HTTP, which the VM uses inside the VPN.
- Errors: `409 E_EMAIL_TAKEN`; after 5 failures per IP in 10 minutes `429 E_RATE_LIMITED` with `Retry-After`.

**`POST /api/auth/login`** `{ "email", "password" }` → `200 Me` with a new cookie; an older cookie sent with the request is revoked. Any wrong email or password is the same `401 E_INVALID_CREDENTIALS` (an unknown email still runs one scrypt check) and is audited without the address (a hash prefix only). 5 failures per IP or per email in 10 minutes → `429 E_RATE_LIMITED`. The session opens in the workspace the account last joined.

**`POST /api/session`** `{ "accessCode" }` → `200 Me` with a new cookie — the judges' path (06 IAM-FR-13). Only on `crest`, where `GET /api/meta` reports `judgeAccess: true`; the code is compared in constant time with `JUDGE_ACCESS_CODE`, and anything else (including every other environment) is `401 E_ACCESS_DENIED`. It opens a `guest` session on the one shared Judges account, an editor of the single `demo` workspace "Judges" (deviation D2 of module 06). Jobs created there are tagged `demo`; a guest cannot create workspaces, accept invitations, change members or publish recordings (`403 E_FORBIDDEN_ROLE`). 5 failures per IP in 10 minutes → `429 E_RATE_LIMITED`.

**`POST /api/auth/logout`** → `204`; revokes the session row and clears the cookie. Works without a valid session.

**`GET /api/me`** → `200 Me` or `401 E_UNAUTHENTICATED`. **`PATCH /api/me/onboarding`** `{ "tour": "home" | "editor", "status": "not_started" | "completed" | "dismissed" }` → `200 Me` (the welcome tours; `not_started` replays one). **`PUT /api/me/active-workspace`** `{ "workspaceId" }` → `200 Me`; not a member → `404 E_NOT_FOUND`.

```json
// Me
{ "user": { "userId": "usr_…", "email": "ada@example.com", "firstName": "Ada", "lastName": "Lovelace",
            "createdAt": "2026-12-20T09:00:00.000Z" },
  "session": { "kind": "user", "expiresAt": "2026-12-20T21:00:00.000Z" },
  "onboarding": { "tours": { "home": "completed", "editor": "not_started" } },
  "activeWorkspace": { "workspaceId": "wsp_…", "name": "Ada's workspace", "kind": "standard", "createdAt": "…", "role": "owner" },
  "workspaces": [ { "workspaceId": "wsp_…", "name": "Ada's workspace", "kind": "standard", "createdAt": "…", "role": "owner" } ] }
```

**Sessions.** `GET /api/me/sessions` → `{ "sessions": SessionListItem[] }` (the caller's unrevoked, unexpired sessions; `current` marks this one; a guest sees only its own). `DELETE /api/me/sessions/:sessionId` → `204`; another account's session → `404`. Sessions last `auth.sessionHours` (12 by default, at most 24) from sign-in.

**Roles** (module 06 §2.2). Every member of a workspace can read all its projects. `owner` and `admin` manage members, invitations, settings and the audit list; `owner`, `admin` and `editor` create, rename and change projects, run engine runs and jobs, and apply results; a `viewer` reads only. Only an owner can make someone an owner, and a workspace always keeps one owner (`409 E_LAST_OWNER`). `GET /api/projects` lists the active workspace's projects; each `ProjectSummary` carries `workspaceId`, the caller's `role` and `createdBy` (`Person` or `null`).

| Request | Who | Response |
|---|---|---|
| `GET /api/workspaces` | any | `{ "workspaces": MemberWorkspace[] }` in the order the caller joined them |
| `POST /api/workspaces` `{ "name" }` | user (not guest) | `201 Workspace`; the caller is its owner (1–80 code points, `E_TEXT_LIMIT` above) |
| `PATCH /api/workspaces/:id` `{ "name" }` | owner, admin | `200 Workspace` |
| `GET /api/workspaces/:id/members` | any member | `{ "members": WorkspaceMember[] }` |
| `PATCH /api/workspaces/:id/members/:userId` `{ "role" }` | owner, admin (owner role: owner only) | `200 WorkspaceMember`; open SSE streams of a removed or demoted member close |
| `DELETE /api/workspaces/:id/members/:userId` | owner, admin, or the member themself (leave) | `204`; a removed member's sessions in it end, while a member who leaves stays signed in and their sessions move to another of their workspaces (or a new personal one); the last owner → `409 E_LAST_OWNER` |
| `POST /api/workspaces/:id/invitations` `{ "role", "email"?, "projectId"?, "expiresInDays"? }` | owner, admin | `201 { "invitation", "url" }`; the URL carries the token (32 random bytes, only its SHA-256 is stored) and is returned only here; at most 7 days |
| `GET /api/workspaces/:id/invitations`; `DELETE …/invitations/:invitationId` | owner, admin | The list with `status`; revoke → `204` |
| `GET /api/invitations/:token` | anyone (rate-limited) | `InvitationPreview` `{ workspaceId, workspaceName, inviterName, role, expiresAt, projectName, projectId, email }` (`workspaceId` lets a signed-in member see they already belong); unknown, expired, used or revoked → `404 E_INVITE_INVALID` |
| `POST /api/invitations/:token/accept` | user (not guest) | `{ "workspaceId", "projectId" }`; that workspace becomes active; `projectId` is null when the project was deleted since; someone already a member keeps their role and the link stays unused; an invitation for another email → `404 E_INVITE_INVALID` |
| `GET /api/workspaces/:id/audit?cursor&limit` | owner, admin | `{ "events": AuditEvent[], "next" }`, newest first |
| `GET /api/workspaces/:id/settings` | any member | `EffectiveSettingsResponse` `{ values, source, bounds }` for the keys a workspace may see (module 07) |
| `PATCH /api/workspaces/:id/settings` `{ "patch", "reason"? }` | owner, admin | The new effective settings; a value outside its bounds or a platform-only key → `422 E_SETTING_INVALID`; audited |

### 5.2 Health and metadata

| Request | Response |
|---|---|
| `GET /healthz` | `200 {"status":"ok"}` while the process is alive |
| `GET /readyz` | `200 {"status":"ready","checks":{"db":"ok","migrations":"ok","bundles":"ok","jobRunner":"ok","ledgerOpening":"ok"}}`; `503` with the failing check named (bundle digest mismatch, migrations pending, pg-boss not started when `ROLE` includes worker, and on `crest` the T1 opening balance not yet recorded — paid calls stay disabled until it is, §5.10) |
| `GET /api/meta` | See below. Never returns gateway URLs, keys, CA paths or model routes (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `LLM_CA_BUNDLE`, `LLM_MODEL_ROUTES`) |
| `POST /api/ai/check` | Session required. A free connection test of the AI provider: it lists the provider's models (`GET /v1/models`), makes no model call and costs nothing. Returns `AiCheck` (`mode`, `ok`, `latencyMs`, `modelsListed`, `routesVerified`, `efforts`, `missingModels`, a fixed `reason` such as `tls` or `auth`, and one `message`); never the endpoint, key, CA path or a raw error. Simulated mode answers `ok` with no network call. Repeated presses within 3 s share one answer. |

```json
{ "appEnv": "preview", "role": "all", "aiMode": "simulated", "reviewAutoRun": true, "routesVerified": null,
  "aiEfforts": ["low", "medium", "high", "advanced"],
  "build": { "sha": "3f1c2ab", "builtAt": "2026-12-20T17:40:00.000Z" },
  "versions": { "engine": "1.0.0", "catalog": "cat-2026-12-18", "pricingSnapshot": "org-chart-2026-12-18",
                "assumptions": "asm-3", "knowledge": "kb-0.9.0", "prompts": "pr-2026-12-19" },
  "digests": { "catalog": "5d1e…", "pricing": "90aa…", "assumptions": "41c0…", "knowledge": "c7f2…" },
  "signup": { "accessCodeRequired": false, "invitationRequired": false }, "judgeAccess": false,
  "editor": { "autosaveIdleMs": 2000, "recentProjects": 8, "typingDebounceMs": 50 } }
```

- **`editor`** carries the platform's browser settings (module 04 P-6, adopted 2026-12-24): `editor.autosaveIdleMs` (500–10,000), `editor.recentProjects` (3–20) and `preview.typingDebounceMs` (0–250), resolved from the settings registry (module 07) like every other platform value.

`aiMode` is `simulated` for `LLM_TRANSPORT=fixture` and `live` for `direct`. The web app shows a persistent "Simulated AI" label when it is `simulated`. `routesVerified` is `null` in `simulated` mode; in `live` mode it is `true` only after model discovery succeeded (A§2.2, errata 2026-12-19) — and, since effort levels (errata 2026-12-25), only when every routed model of every effort is listed. `aiEfforts` names the levels available on this deployment: all four in `simulated` mode; in `live` mode the efforts whose four profiles verified without stepping down, and `[]` before discovery succeeds (D-48).

### 5.3 Catalog, pricing, reference and cards

**`GET /api/catalog`** (ETag = SHA-256 of the body, so a price-only change also changes it) — everything the palette, inspector forms and edge validation need.

```json
{ "version": "cat-2026-12-18", "digest": "5d1e…",
  "families": [ { "id": "apiGateway", "label": "API gateway", "group": "Ingress", "order": 3 } ],
  "variants": [ { "id": "apiGateway.http", "family": "apiGateway", "label": "API Gateway HTTP API", "provider": "aws",
                  "capabilityLevel": "CL0", "priority": "P0", "archetype": "router.quota", "role": "ingress",
                  "elasticity": "per-request", "durability": "ephemeral",
                  "configSchema": { "type": "object", "properties": { "throttleRps": { "type": "number", "minimum": 0 } } },
                  "defaults": { "throttleRps": 10000 }, "features": ["jwtAuthoriser", "throttling"],
                  "limits": { "maxPayloadKB": 10240 }, "latency": { "lfMs": 5, "model": "delay" },
                  "meters": [ { "meterId": "requests", "priceIds": ["chart.apigw"], "quantityFormulaId": "cost.requestsTiered" } ],
                  "costExclusions": [], "cardId": "apigw", "selectable": true } ],
  "tiers": [ { "id": "sql.small", "variant": "rdbms.postgres", "vcpu": 2, "memoryGB": 4, "priceIds": ["chart.sql.small", "chart.sql.storage"] } ],
  "palettePrices": [ { "variant": "rdbms.postgres", "tier": "sql.small", "basis": "730 h, Multi-AZ instance (2 × chart line), storage excluded",
                       "monthlyMicroUsd": 94900000,
                       "sources": [ { "priceId": "chart.sql.small", "origin": "organiser_chart", "chartId": "sql.small",
                                      "sourceUrl": "https://aws.amazon.com/rds/postgresql/pricing/", "retrievedAt": "2026-12-18" } ] } ],
  "swapMatrix": [ { "from": "apiGateway.*", "to": "loadBalancer.alb", "moveId": "apigw_to_alb", "mapping": "bypass or replace with one ALB",
                    "blockedWhen": [ { "predicateId": "requiresUsagePlans", "message": "Usage plans or API keys required" } ] } ],
  "edgeRules": [ { "from": "entry", "to": "store", "modes": ["sync"], "toVariants": ["objectStorage.*"], "note": "file drops and uploads only; a client → database edge is never allowed" } ],
  "moves": [ { "moveId": "apigw_to_alb", "precondition": "…", "addresses": ["cost", "quota"], "searchedBy": ["enumerator", "checklist"], "inProof": true, "params": {} } ],
  "variantAliases": [ { "from": "queue.sqsFifo", "to": "queue.sqs", "type": "queue", "config": { "queueType": "fifo" }, "reason": "SQS Standard and FIFO are one component (D-47)" } ] }
```

- `palettePrices` are computed server-side at startup from the default tier and default deployment for one 730-hour month (chart line × `billingFactor`) with `PricingProvider` (module 02 code); a variant whose default tier lacks a price shows `monthlyMicroUsd: null` and the missing price ID, never zero (G7).
- `selectable` is computed by `loadBundles` from the §3.2 completeness check. A variant with `pendingBenchmarks` is unselectable with the reason `Benchmark needed: AWS publishes no … figure` (D-47). It is derived, not authored data, and not part of any digest. The palette makes only selectable `P0`/`P0-lite` variants draggable.
- **`GET /api/catalog/capacity`** → `{ "version": "…", "entries": CapacityEntry[] }`; **`GET /api/catalog/latency`** → `{ "version": "…", "entries": LatencyEntry[] }`. These and `GET /api/reference` carry an ETag (SHA-256 of the body) and answer `304` to a matching `If-None-Match`; every registry route sends `Cache-Control: private, no-cache`.
- **`GET /api/pricing/:snapshotId`** → `PricingSnapshot & { digest }`; unknown ID → `404 E_NOT_FOUND`.
- **`GET /api/reference`** → `{ "formulas": [{ "formulaId": "util.primaryReplica", "title": "Primary utilisation", "expression": "λw/μw + λr/μr", "section": "A§8.7" }], "assumptions": AssumptionEntry[], "capacity": CapacityEntry[], "latency": LatencyEntry[], "pricing": { "snapshotId": "…", "retrievedAt": "…", "entries": 312 } }` (generated by `tools/docs-gen` data, module 02).
- **`GET /api/knowledge/cards/:id`** → `ComponentCard | PatternCard` (facts include `sourceUrl`); unknown, or not yet approved by its second reviewer → 404.
- **`GET /api/preview-bundle`** (ETag = combined digest) → exactly the worker's `PreviewBundle` (§7), versioned as one unit: `{ "version": "pb-…", "digest": "…", "bundles": { "catalog": CatalogBundle, "pricing": PricingSnapshot & { digest }, "assumptions": AssumptionsBundle }, "knowledge": KnowledgeSubset }`. The route's Zod schema **is** `PreviewBundle`, so the committed `core/domain/fixtures/api/preview-bundle.json` passes `init()` unchanged (finding 14). The worker checks the digests against `/api/meta`. Server-only and never in the bundle: COST-04/06 counterfactuals, G10 search, reviewer R1, scenario persistence and anything that needs another run (§7).

### 5.4 Projects

**`POST /api/projects`**

```json
// request: blank project or a copy of a seeded sample [GD-5]; two alternative examples (illustrative)
{ "name": "Flash sale checkout", "sample": null }
{ "name": "I1 copy", "sample": "I1" }          // one of "I1", "B3", "B4", "B5", "B6", "B10-01"
```

```json
// 201
{ "project": { "projectId": "prj_7h2kq9w3m4x8c1zt", "name": "I1 copy", "accessScope": "team",
               "headVersionId": "ver_p3c8…", "createdAt": "2026-12-18T10:02:11.000Z" },
  "version": { "versionId": "ver_p3c8…", "docHash": "77d1…", "state": "verified", "issues": [],
               "inputHash": "a19f…", "runId": "run_9d…", "resultHash": "e1b0…" } }
```

- Validation: `name` 1–60 code points; `sample` in the seeded list or `null`. A blank project starts with the I1 workload and constraints as editable defaults [GD]: `rps 1000, readShare 0.8, payloadKB 2, monthlyBudgetUsd 1500, maxLatencyMs 200, feasibilityMode "no_critical"`, settings `us-east-1`, current snapshot, 2 AZs, free tier off; their input origins are `profile_default`. A sample copy also copies the sample's input origins and confirmed requirement (B3–B6; I1 and B10-01 have none). A sample whose sizing found no feasible configuration (B3 and B5 at peak, gateway quota) is copied as its valid **as-built** document with its failed checks; it is never relabelled feasible (§3.5 `SizingResult`).
- **`GET /api/projects?cursor=<opaque>&limit=50`** → `{ "projects": [ { "projectId", "name", "accessScope", "headVersionId", "updatedAt" } ], "next": "<cursor>" | null }`.
  - **Scope and order:** the caller's own scope only, ordered by `(updatedAt DESC, projectId DESC)`. Every save, head move and rename sets `updatedAt`. Seeded samples are not listed here; they appear only in "Load a sample".
  - **Keyset paging:** `limit` 1–100 (default 50). The cursor is an opaque encoding of the last row's `(updatedAt, projectId)`, and the next page holds the rows strictly after it, so every project stays reachable. A malformed cursor → `400 E_BAD_REQUEST`.
  - **Concurrent updates:** a project updated while you page moves to the top and may appear twice; the client de-duplicates by `projectId`, and "Refresh" restarts from the first page.
  - **Client cache:** one infinite query, `['projects', 'list']`, serves both the start screen and the header menu. Create, rename, duplicate and leaving a project invalidate `['projects']`, so the order reflects the latest saves without refetching on every autosave.
- **`GET /api/projects/:id`** → `{ "project": {…}, "head": { "versionId", "state", "runId", "resultHash", "origin", "createdAt" }, "requirement": ConfirmedRequirement | null, "coverage": CoverageReport | null }`. `coverage` is G4 for the head's run against the current confirmed requirement; `null` when there is none or the head is not verified. **Policy checks** combines this with the existing G5 findings from §5.9, without a new verdict or score.
- **`PATCH /api/projects/:id`** (rename, errata 2026-12-19) → request `{ "name": "Checkout v2" }` → `200 { "project": { "projectId", "name", "accessScope", "headVersionId", "updatedAt" } }`.
  - **Validation:** `name` is trimmed and control characters are stripped. Empty → `422 E_VALIDATION`; over 60 code points → `422 E_TEXT_LIMIT`.
  - **Scope:** only a project in the caller's own scope. A seeded sample (read-only, [GD-5]) or another scope's project → `404 E_NOT_FOUND`.
  - **No version.** A rename creates no version and changes no hash. The document's `name` follows the project name on the next save and on export.
- **Duplicate (P1)** has no route of its own. The client runs the leave sequence's drain ([Editor: state and data flow](./modules/04-canvas-editor-and-projects.md#state-and-data-flow) step 8) to save pending edits, builds the head's `ArchitectureExport` (§3.1) and calls `POST /api/import` with `projectId: null` and the new name (§5.11).
  - **Name:** the original truncated to 53 code points plus " (copy)", so it stays within 60.
  - **State after the drain:** the menu item is already disabled while the diagram is invalid, and the client reads the saved head's state again as the final guard. `invalid` stops with "Fix the graph issues before duplicating", because imports reject invalid graphs. `pending` duplicates with `verification: null`, and the import evaluates the graph itself. `verified` duplicates with its hashes.
  - The copy starts with one version (origin `import`), the head's input origins and the requirement with its confirmed state.
  - History, scenario sets, reports, jobs and traces stay with the original.
- **`PUT /api/projects/:id/requirement`** [GD-22] — the requirements checklist (edit, confirm) → request `{ "expectedRev": 3 | null, "spec": RequirementSpec, "traits": ["flash_sale", "payments"], "confirmed": true }` → `200 { "requirement": ConfirmedRequirement, "coverage": CoverageReport | null, "findings": Finding[] }` (the G5 findings just stored for the head version, so each carries `target.versionId`). Validation: every capability and trait ID exists in the pinned knowledge bundle (`422 E_VALIDATION` with the unknown ID); `summary` ≤ 2,000 code points (`E_TEXT_LIMIT`); `expectedRev` must equal the current revision pointer (`409 E_STALE_REQUIREMENT` with the current one). A requirement-only change never changes engine numbers or the engine hash: it re-runs G4 and G5 only.
  - **Monotonic revisions** (finding N2). The new revision number comes from the project's counter `projects.requirement_rev_seq`, incremented under the project row lock and independent of the current pointer. It is inserted with `source: "user"` and the pointer moves to it. An old revision is never edited or reused. Example: at revision 3, applying a draft creates 4; undo moves the pointer back to 3; the next edit creates **5**, and revision 4 stays readable.
- **`GET /api/projects/:id/requirements/:rev`** → `ConfirmedRequirement` for any revision of the project; unknown → `404 E_NOT_FOUND`.

### 5.5 Versions, history, diff and head

**`POST /api/projects/:id/versions`** — autosave and every explicit save (flow F2). Validation, canonicalisation and evaluation (or canonical-run lookup) are pure and run first; then one transaction locks the project row, compares `parentId` with the head, upserts the canonical run, inserts the version and moves the head.

```json
// request (illustrative: an unquoted … marks abridged content)
{ "parentId": "ver_p3c8…", "clientRev": 42,
  "doc": { "schemaVersion": "1.0", "id": "doc", "name": "I1 copy", "nodes": [ … ], "edges": [ … ],
  "workload": { "rps": 1000, "readShare": 0.8, "payloadKB": 2 },
  "constraints": { "monthlyBudgetUsd": 1500, "maxLatencyMs": 200, "feasibilityMode": "no_critical" },
  "settings": { "provider": "aws", "region": "us-east-1", "pricingSnapshotId": "org-chart-2026-12-18",
                "availabilityZones": 2, "freeTier": false, "purchaseOption": "onDemand" },
  "layout": { "gw": { "x": 120, "y": 80 } } },
  "inputOrigins": { "/workload/payloadKB": "assumed", "/workload/rps": "user" },
  "changeSummary": "cache hit 75% → 60%",
  "previewSpans": { "editorSessionId": "6f1d2c8e-…", "fromSeq": 37,
                    "spans": [ { "seq": 41, "inputHash": "a9…", "resultHash": "b7c4…", "durationMs": 6.2, "startedAt": "2026-12-18T10:04:01.120Z" } ],
                    "dropped": 0 } }
```

- **`clientRev`** is the editor's local revision of this snapshot. The server echoes it, so the client acknowledges exactly the edits up to that revision ([Editor: state and data flow](./modules/04-canvas-editor-and-projects.md#state-and-data-flow)).
- **`inputOrigins`** are stored with the version (`graph_versions.input_origins`). They are excluded from the engine hash.
- **`previewSpans`** is optional: the browser's preview evaluations since the last acknowledged batch, at most 200 per request (A§12.4). Schema `PreviewSpans`: `editorSessionId` (UUID), `fromSeq`, `spans[]` (`seq`, `inputHash`, `resultHash` or `null` for an invalid preview, `durationMs`, `startedAt`) and `dropped`; anything else is `422 E_VALIDATION`. A dropped evaluation takes no `seq`.
  - **Durable before acknowledged** (finding 24). The spans are inserted as `trace_spans` (kind `engine`, `attrs.site = "browser"`) **in the same transaction** as the version, so a `201` always means they are stored. A crash before the commit loses the whole save, and the client resends it.
  - **Sequence per editor session.** `editorSessionId` is a random ID per page load, and `seq` counts within it. A span already stored for `(project, editorSessionId, seq)` is skipped, so a retried batch is never duplicated.
  - **Gaps.** `dropped > 0`, or a `fromSeq` that does not follow the last stored `seq` of that editor session, is stored in the same transaction as a "preview evaluations not recorded" span, never silently.
  - A preview–canonical mismatch is counted when a span's `inputHash` equals the canonical run's but its `resultHash` differs (target: zero). The span carries `attrs.mismatch: true` and the server logs `metric: preview_canonical_mismatch` with the count.
  - The client clears a batch only after the `201`.

```json
// 201, verified
{ "versionId": "ver_v8n1…", "docHash": "77d1…", "clientRev": 42, "state": "verified", "inputHash": "a19f…",
  "issues": [ { "code": "I_CACHE_ASIDE", "severity": "info", "message": "Misses routed to db", "nodeId": "cache" } ],
  "runId": "run_4kq2…", "resultHash": "b7c4…" }
// 201, valid but the canonical run timed out: saved, head moved, verification pending (illustrative, abridged)
{ "versionId": "ver_v8n3…", "docHash": "90ab…", "clientRev": 43, "state": "pending", "inputHash": "c03e…", "issues": [ … ],
  "runId": null, "resultHash": null, "runError": "E_ENGINE_TIMEOUT" }
// 201, editable but invalid graph (no run)
{ "versionId": "ver_v8n2…", "docHash": "5e2c…", "clientRev": 44, "state": "invalid", "inputHash": null, "runId": null, "resultHash": null,
  "issues": [ { "code": "E_CACHE_NO_BACKING", "severity": "error", "ruleId": "V7", "nodeId": "cache", "message": "Cache has no backing store", "hint": "Connect the cache or its caller to a database" } ] }
```

- Validation: body schema (malformed → `422 E_VALIDATION`, not stored); graph limits (`413 E_GRAPH_TOO_LARGE`); `parentId` must equal the head (`409 E_STALE_PARENT`, details carry the current head). Labels over 60 code points → `422 E_TEXT_LIMIT`.
- **Origin.** `origin` is always `user` on this route; AI results arrive through `POST /api/jobs/:id/apply`.
- **Canonical run.** The run is looked up by `(project_id, input_hash)` first; otherwise evaluation runs in the compute pool with a 2 s timeout.
  - On timeout the valid version is still saved as `pending` and becomes the head.
  - Retrying is `POST /api/engine/runs {projectId, versionId}`. It stores the run under the same `input_hash`, so `GET /api/versions/:vid` then reports `verified`. No second version is created.
- **Target:** p95 < 300 ms.
- **`GET /api/projects/:id/versions?before=<versionId>&limit=50`** → `{ "versions": [ { "versionId", "parentId", "origin", "state", "runId", "changeSummary", "jobId", "createdAt" } ], "next": "ver_…" | null }`.
- **`GET /api/versions/:vid`** → `{ "versionId", "projectId", "parentId", "origin", "doc", "docHash", "inputOrigins", "requirementRev", "issues", "state", "inputHash", "runId", "resultHash", "jobId", "createdAt" }` — `state` and the run fields are resolved through `input_hash` at read time.
- **`GET /api/versions/:a/diff/:b`** (layout excluded) →

```json
{ "from": "ver_a…", "to": "ver_b…",
  "nodes": { "added": ["lb2"], "removed": ["gw"], "changed": [ { "id": "db", "fields": [ { "path": "/tier", "from": "sql.small", "to": "sql.medium" } ] } ] },
  "edges": { "added": ["client__lb"], "removed": ["client__gw", "gw__lb"], "changed": [] },
  "workload": [], "constraints": [], "settings": [] }
```

- **`PUT /api/projects/:id/head`** (undo, redo and "restore version") → request `{ "versionId": "ver_…", "expectedHeadVersionId": "ver_…" }` → `200 { "headVersionId": "ver_…", "requirementRev": 3 | null }`.
  - Every version records the requirement revision current when it was created (`requirement_rev`). Moving the head also moves the project's requirement pointer back to that revision, but only if no later user requirement edit happened since the version being undone. Otherwise the requirement is kept and the response carries a notice.
  - This is how undoing a draft also undoes its proposed requirement.
  - **Undo and redo of an applied AI result always use this route** (finding N2). The client never undoes an AI apply by autosaving an older document, because that cannot move the requirement pointer. After the response it reloads the head document, fetches the returned revision (`GET /api/projects/:id/requirements/:rev`, none when `requirementRev` is `null`) and calls the worker's `setPolicy({ requirement, traits })` (§7).
  - Head moved meanwhile → `409 E_HEAD_CHANGED`; a version from another project → `404`.

### 5.6 Engine runs and derivations

**`POST /api/engine/runs`** — explicit canonical evaluation (Verify button, retries after a timeout, scenario baselines).

```json
// request: a saved version, or an unsaved document (still stored, keyed by project + input hash); illustrative, abridged
{ "projectId": "prj_…", "versionId": "ver_…" }
{ "projectId": "prj_…", "doc": { … }, "scenario": { "kind": "surge", "multiplier": 3, "mode": "sustained" } }
```

```json
// 200
{ "runId": "run_4kq2…", "inputHash": "a19f…", "resultHash": "b7c4…", "cached": true, "durationMs": 6,
  "result": { "valid": true, "inputHash": "a19f…", "resultHash": "b7c4…",
              "versions": { "engine": "1.0.0", "catalog": "cat-2026-12-18", "pricingSnapshot": "org-chart-2026-12-18", "assumptions": "asm-3" },
              "regimes": { "baseline": { "entryRps": { "offered": 1000, "admitted": 1000, "shed": 0, "waiting": 0 },
                                         "nodes": { "db": { "rho": 0.8, "binding": "cpu", "health": "warning", "model": "mmc",
                                                            "servers": 2, "serviceMs": 4, "waitMs": 7.111111111111114,
                                                            "latencyMs": { "read": 12.111111111111114, "write": 12.111111111111114 },
                                                            "ceilingEntryRps": 1250, "…": "…" } },
                                         "latency": { "e2eMs": 40.445833, "readMs": 40.445833, "writeMs": 39.444444, "hitWeightedMs": 31.3625, "confidence": "medium",
                                                      "criticalPath": ["gw", "lb", "app", "cache", "db"], "criticalPathId": "read:miss",
                                                      "paths": [ { "pathId": "read:miss", "class": "read", "branch": "miss", "active": true, "nodeIds": ["gw", "lb", "app", "cache", "db"], "totalMs": 40.445833, "…": "…" },
                                                                 { "pathId": "write", "class": "write", "branch": "all", "active": true, "nodeIds": ["gw", "lb", "app", "db"], "totalMs": 39.444444, "…": "…" },
                                                                 { "pathId": "read:hit", "class": "read", "branch": "hit", "active": true, "nodeIds": ["gw", "lb", "app", "cache"], "totalMs": 28.334722, "…": "…" } ],
                                                      "asyncCompletionSec": {} } } },
              "ceilings": { "systemMaxRps": 1250, "breaksAtRps": 1187.5, "breaksAtNodeId": "db", "breaksAtDimension": "cpu" },
              "cost": { "status": "AVAILABLE", "totalMicroUsd": 3341340879, "…": "…" },
              "verdict": { "overall": "INFEASIBLE", "checks": [ { "check": "budget", "status": "FAIL", "actual": 3341340879, "target": 1500000000,
                                                                  "unit": "microUSD", "margin": -1841340879, "evidencePointer": "/cost/totalMicroUsd" } ] } } }
```

(The numbers are the I1 hand-checks from A§8.12 and A§8.12.1; the exact floating-point values come from the engine and the oracle.)

- Validation: exactly one of `versionId` or `doc`. `scenario` is accepted **only with `doc`**: `versionId` plus `scenario` → `422 E_VALIDATION` on `/scenario` (finding N1). Saved-version comparisons go through §5.7. Invalid graph → `422 E_GRAPH_INVALID` with `details: Issue[]` and **no** stored run. Missing price → `200` with `cost.status: "UNAVAILABLE"` and the Kleene verdict (A§8.10).
- **Failure diagnostics ([A§9.4–9.5](../ARCHITECTURE.md#failure-tests)).** Use this same run route with the verified basis document and e.g. `scenario: {kind: 'whatif', patch: {op: 'cold_cache', nodeId: 'cache'}}`. Include the basis `surge` as a nested `SurgeSpec` only above 1×; validate it as for §5.7. Never pre-scale `doc.workload`. The four targeted operations require a compatible loaded `nodeId`; `az_loss` is graph-wide and rejects a node. Reject incompatible operations, missing targets and free-form changes with `422 E_VALIDATION` and a field issue. Evaluate the failure in the same worker and pool as other runs. Include the fault and normalised surge in the hash, not a display label.
- N+1 enumerates one independent input per eligible tier, not a new combined scenario. Preview sequentially; verify a selected row through this route before showing a stored result or linking its derivation. Compare operational checks against the unchanged basis. Never use a diagnostic input to verify a version, populate an `OptionRef`, rank a recommendation or apply a change.
- **Stored under the hash of the resolved input.** Every run is stored under the hash of `canonicalise({doc, scenario})`, never under a hash the caller names. Only a run whose resolved input **is** a version's input (no scenario) turns that `pending` version into `verified` without a new version (§5.5). A 3× run has a different hash and can never verify a 1× version.
- **`GET /api/engine/runs/:runId`** → `StoredRun`.
- **`GET /api/engine/runs/:runId/derivations?pointer=/regimes/baseline/nodes/db/rho`** →

```json
{ "pointer": "/regimes/baseline/nodes/db/rho",
  "derivation": { "formulaId": "util.primaryReplica", "expression": "λr/μr + λw/μw",
                  "inputs": { "λr": "/regimes/baseline/nodes/db/offered/readRps", "μr": "catalog:rdbms.postgres/sql.small/readsPerSec",
                              "λw": "/regimes/baseline/nodes/db/offered/writeRps", "μw": "catalog:rdbms.postgres/sql.small/writesPerSec" },
                  "value": 0.8 },
  "resolvedInputs": [ { "name": "μr", "value": 500, "source": { "type": "organiser_assumption", "rationale": "Chart row sql.small: 500 RPS, reads and writes alike (A§5.15)" } } ] }
```

Unknown pointer → `404 E_NOT_FOUND` with `details: [{ "field": "pointer" }]`.

### 5.7 Scenarios (synchronous, deterministic, no LLM)

**Common basis.** Every scenario request carries a `basis` (§3.4 `BasisRequest`): the version **and** the surge the user is looking at. Scaling at 3× therefore sends a different request from scaling at 1×.

1. **Resolve the basis.** The server resolves the basis once into a content-addressed `ScenarioBasis`: version and doc hash, surge applied once, constraints, confirmed-requirement revision, bundle versions.
2. **Compute.** It builds the `PolicyContext` and calls the pure scenario function, which returns a `ScenarioComputation`.
3. **Store runs.** It stores each option's result as a canonical run, deduplicated by input hash.
4. **Assign IDs atomically.** In one transaction it assigns `scenarioSetId` and the run IDs and resolves delta operands to `{runId, pointer}`.
5. **Persist the complete set.** That means the basis, every option with its patch, blocked reason, sizing outcome and notes, the surge details and the comparison.

A reload reads the stored set and never recalculates it. Options always fork from the basis doc and keep the basis surge, so nothing is multiplied twice. Target < 1 s (p95 on reference fixtures). Errors common to all: `404` unknown project/version/node, `422 E_GRAPH_INVALID` when the base version is invalid, `503 E_ENGINE_TIMEOUT`.

**`POST /api/scenarios/surge`**

```json
// request
{ "projectId": "prj_…", "basis": { "versionId": "ver_…" }, "multiplier": 3, "mode": "sustained" }
```

```json
// 201 (abridged and illustrative: an unquoted … marks omitted content)
{ "scenarioSetId": "scn_…", "kind": "surge", "basis": { "basisId": "bas_…", "versionId": "ver_…", "surge": null, "…": "…" },
  "spec": { "kind": "surge", "multiplier": 3, "mode": "sustained" },
  "options": [
    { "optionId": "A", "kind": "baseline", "label": "1× as built", "patch": null, "runId": "run_base…", "verdict": "INFEASIBLE", "totalMicroUsd": 3341340879, "notes": [] },
    { "optionId": "B", "kind": "stressed", "label": "3× unchanged", "patch": null, "runId": "run_3x…", "verdict": "INFEASIBLE", "totalMicroUsd": 8500000000,
      "notes": ["db writes alone exceed primary capacity (1.20)"] },
    { "optionId": "C", "kind": "survival", "label": "3× resized", "patch": { "moves": [], "sizing": [ { "nodeId": "db", "tier": "…" } ] }, "runId": "run_3xs…",
      "verdict": "INFEASIBLE", "sizing": { "status": "OPTIMAL", "coverage": "complete", "failed": [ { "check": "budget", "…": "…" } ] }, "notes": ["budget still exceeded"] } ],
  "surge": { "newBottlenecks": [ { "nodeId": "app", "from": "healthy", "to": "critical", "rhoFrom": 0.5, "rhoTo": 1.5, "dimension": "cpu" },
                                 { "nodeId": "db", "from": "warning", "to": "critical", "rhoFrom": 0.8, "rhoTo": 2.4, "dimension": "cpu" } ],
             "survival": { "status": "found", "absoluteMicroUsd": 9100000000, "monthlyDeltaMicroUsd": 5758659121, "windowOnlyMicroUsd": 0 } },
  "comparison": { "outcome": "no_fit", "deltas": [ … ], "ranking": null, "recommendation": null, "noFit": { "…": "…" }, "withheld": null, "sensitivity": null } }
```

- **Validation.** `multiplier` 1–20 (1, 3 and 5 are the chips); `mode` `sustained` or `burst`; `durationSec` > 0, present only for burst and otherwise omitted (`null` is rejected; default: the peak duration if set, else 900 s [A]). The surge request's basis must be 1× (no `basis.surge`); the response's options carry the surge.
  - `multiplier: 1` returns the baseline run and zero traffic-induced change (A§9.1).
  - The figures in options B and C above are illustrative placeholders, not computed values.
- **Behaviour.** New bottlenecks compare the unchanged design at k× with the 1× regime (health class worsened). Survival sizing runs on a copy with the same topology (§9.8 sizer). A partial search labels the price `best_found` or `not_found`, never zero or "minimum".

**`POST /api/scenarios/scaling`**

- **Request:** `{ "projectId", "basis": { "versionId": "ver_…", "surge": { "multiplier": 3, "mode": "sustained" } }, "nodeId": "db" }`.
- **Response:** a `ScenarioSet` with options `baseline` (the basis design, labelled "As built"), `vertical`, `horizontal` and `hybrid`, all at the basis load.
  - **Same demand, capacity per option** (finding 09). I1 at a 3× basis offers the **database tier 600 writes/s and 600 reads/s in every option**. The primary always takes the 600 writes. It takes the 600 reads only where no read replica serves them (`baseline`, `vertical`); in `horizontal` and `hybrid` the reads go to the replicas (`readRouting: replicas`). Capacity comes from each option's own chart tier, the same for reads and writes (A§5.15): 500 for `sql.small`, 1,500 for `sql.medium`, 3,000 for `sql.large` and 1,500 for `sql.replica`. The write-only primary ratio is therefore 600 / 500 = 1.20 on `sql.small` (baseline and horizontal), 0.40 on `sql.medium` and 0.20 on `sql.large`. With reads on the primary (baseline, and vertical on `sql.medium` or `sql.large`), ρ = 2.40, 0.80 and 0.40. Each replica carries (600 ÷ n)/1,500 + 0.25 × 600/1,500, for example 0.50 with one replica.
  - **Vertical** is the smallest larger tier that clears Critical in every regime (A§9.2): `sql.medium` at ρ 0.80 (Warning), Δ +$75.19 a month (122.64 − 47.45). If no listed tier clears it, the option uses the largest permitted tier, flagged.
  - **Horizontal.** Read replicas take the reads but leave the primary's write capacity unchanged, so the primary stays at 1.20 on writes alone, with the note `"cannot fix: writes are bound to the primary"` (A§9.2).
  - Each option carries Δ monthly cost and Δ sustainable entry RPS against the same `baseline` option (`deltas` with `metric: "monthlyCost"` and `"systemMaxRps"`, each with both operand runs).
- **Errors:** a node of an archetype without scaling options → `422 E_VALIDATION`.

**`POST /api/scenarios/swap`**

- **Request:** `{ "projectId", "basis": {…}, "target": SwapTarget }`. Three forms:
  - `{ "nodeId": "db", "target": "nosql.dynamodb" }`;
  - `{ "edgeId": "app__db", "target": "queueWorker" }`, where the edge ID must exist in the basis doc;
  - `{ "nodeId": "gw", "target": "loadBalancer.alb" }`, the `apigw_to_alb` rewrite.
- **Validation:** the node form's `target` must be a catalog `VariantId`; `queueWorker` is valid only in the edge form.
- **Response:** a `ScenarioSet` with `baseline`, `swapped` (as built) and `swapped_sized` (like-for-like sizing). New edges created by the rewrite get IDs from `edgeId()`.
- **Blocked targets:** `201` with the option present, `patch: null`, `runId: null` and `blocked: BlockedOption` (rule, message, facts, the attempted target and the requirement revision). Blocked targets stay visible (A§9.3).

**`POST /api/scenarios/compare`**

- **Request:** `{ "projectId", "target": BasisRequest, "options": [ { "kind": "version", "versionId": "ver_…" }, { "kind": "scenario_option", "scenarioSetId": "scn_…", "optionId": "C" } ] }` with 2–4 options.
  - `target` names the selected comparison load explicitly; there is no implicit "selected".
  - Each option is re-evaluated on the target basis before ranking (A§9.7 step 2): a version's doc, or a scenario option's patch applied to its basis version's doc, with the target surge applied once.
  - A stored option that was blocked is carried as a blocked input (§3.4 `OptionInput`): no run, no rank and never the closest option. It is marked `stale` when the target pins another requirement revision.
- **Response:** a `ScenarioSet` with `kind: "compare"` and a full `Comparison`:
  - eligibility (policy predicates);
  - ranking among eligible FEASIBLE options (cost ↑, latency margin ↓, headroom ↓, effort ↑, option ID);
  - `outcome` with exactly one `recommendation`, a `noFit` action (§9.7.1, ordered trials), `withheld` when any eligible option is unpriced, or `all_blocked`. With all options blocked, both `recommendation` and `noFit` are `null`: no fictitious closest option.

**`GET /api/scenarios/:id`** → the stored `ScenarioSet` (complete; never recomputed).

### 5.8 Jobs

**`POST /api/jobs`** → `202`

```json
// request: two alternative examples, a draft and an Architect job (illustrative)
{ "kind": "draft", "projectId": "prj_…", "versionId": "ver_…", "idempotencyKey": "c0d2c6d4-…",
  "input": { "kind": "draft", "requirement": "Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month" } }
{ "kind": "architect", "projectId": "prj_…", "idempotencyKey": "…",
  "input": { "kind": "architect", "mode": "improve", "basis": { "versionId": "ver_…" }, "space": { "preset": "b10_01" } } }
{ "kind": "architect", "projectId": "prj_…", "idempotencyKey": "…", "input": { "kind": "architect", "mode": "continue", "resumeOf": "job_…" } }
```

```json
// 202
{ "jobId": "job_…", "status": "queued", "eventsUrl": "/api/jobs/job_…/events" }
```

- **Validation.** `input.kind` equals `kind`; text limits (`E_TEXT_LIMIT`); a draft `requirement` and an `advise` or `report` `question` that is blank (only whitespace or zero-width characters) is `422 E_VALIDATION`, checked on the request only, so stored jobs stay readable. The base is required per mode:
  - `draft`, `advise`, `review`: `versionId` (or `basis.versionId`) must belong to the project. A `review` job with `input.proposalId` takes no `versionId`, and an `alternatives` job with it takes no `basis`; the proposal must belong to the project and be `checked` or `applied`, otherwise `409 E_PROOF_STALE`. Such a job pins the proposal's own `requirement_rev`, stored `policy` and run, not the project's current requirement (errata 2026-12-19);
  - `architect improve`: `basis.versionId` must be a verified version;
  - `from_proposal`: `proposalId` must be a `checked` draft proposal of this project. `from_numbers` takes no base: it starts from the disclosed generic B.1 topology with the given workload and constraints (A§10.8). Both pin a **baseline run** and the **destination head** (§3.8 `JobContext`) and never create a version before apply;
  - `answers` (draft): `clarificationId`, `sourceJobId` and `textHash` must match the clarification that job returned for this exact text, and every item must be answered once with one of its options (`422 E_VALIDATION` otherwise);
  - `continue`: `resumeOf` must be an `INCOMPLETE` Architect or alternatives job of this project. The new job copies that job's pins (`requirement_rev`, `proposal_id`, `basis_id`, baseline and `destination_head_id`) and runs under its scope's stored `policy`, never re-resolving them from the project (errata 2026-12-19). `409 E_PROOF_STALE` ("changed inputs require a new search", A§10.8) only when that policy no longer hashes to the continuation's `policyDigest`, the scope, space digest or versions differ, or the running `build.sha` differs from the scope's `buildSha`; a head or requirement change since the original search is caught at apply (drift);
  - `report.scenarioSetId` must belong to the project;
  - `replay.recordingId` must be visible to the session (§5.13).
- **Editor generation** (finding 16). Jobs started from the editor send `clientRev` after flushing autosave. The server stores it with the job and its proposal, and the client keeps `{jobId → clientRev, basis}` for the apply checks below.
- **Rate limits.** LLM-using kinds (not `alternatives`, `continue` or replays): 10 per 10 minutes per session and per IP; at most 2 concurrent LLM jobs per process (A§12.1). The check runs before the insert and only when the idempotency key names no job yet: a resubmission of an existing job returns it (`200`) even at the limit. After `429 E_RATE_LIMITED`, whose `Retry-After` header equals `details[].retryAfterSec` (the general limit's `X-RateLimit-*` headers are left off), a client waits and resubmits with the same idempotency key (errata 2026-12-19).
- **Idempotency.** Unique `(projectId, kind, idempotencyKey)`. The same key with the same pinned base, input digest and confirmed-requirement revision → `200` with the existing job. Anything different → `409 E_IDEMPOTENCY_CONFLICT`.
- **Single insert, durable dispatch.** The job row is inserted once, as `queued`, in the same transaction that pins `basisId` and `requirementRev` [GD-22]. That row is the transactional outbox: a dispatcher sends it to the queue, so a crash between commit and send loses nothing ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)).
- **Budget at paid dispatch only.** Submission is never budget-gated. The budget is checked when a paid model attempt is reserved (A§10.2): a reservation that cannot fit moves the job to `blocked` with `E_BUDGET_BLOCKED`, after delivering any deterministic results already produced.
  - `alternatives`, `continue` and replays make no paid calls and never touch the ledger.
  - Jobs created by a `judge` session are tagged `demo` by the server; clients cannot set tags [GD-21].
- **`GET /api/jobs/:id`** → `Job` (§3.8), including `proposal` as soon as one is checked.
- **`POST /api/jobs/:id/cancel`**:
  - queued → `200 { "status": "cancelled" }`;
  - running → `202 { "status": "running", "cancelRequested": true }`. The server sets `jobs.cancel_requested_at`, and the runner stops at the next step boundary and emits `done {status: "cancelled"}`. An in-flight LLM call finishes and is charged; its result is discarded.
  - terminal jobs → `409 E_JOB_STATE`.
- **`POST /api/jobs/:id/apply`** applies the job's checked proposal (a draft or a certified Architect improvement, A§7.6). It is allowed as soon as `proposal.state = "checked"`, while the job may still be explaining or reviewing: a slow, refused or invalid explanation never blocks a verified graph.

```json
// request: the client flushes autosave first and sends its saved state and the basis it is looking at
{ "expectedHeadVersionId": "ver_base…", "requirementRev": 3, "clientRev": 57, "basis": { "versionId": "ver_base…" },
  "dirty": false, "confirmChangedHead": false }
// 201
{ "versionId": "ver_new…", "headVersionId": "ver_new…", "origin": "ai_draft", "requirementRev": 4, "clientRev": 57 }
```

**Apply rules** (one transaction; the job row and project row are locked):

1. `dirty: true` → `409 E_UNSAVED_EDITS`. The client must save its edits first, so no local edit is ever invisible.
2. The proposal must be `checked`. A second apply → `409 E_JOB_STATE`.
3. **Drift.** Drift exists when any of these differs from the proposal's pins:
   - its `destinationHeadVersionId` vs the current head vs `expectedHeadVersionId`;
   - the requirement revision;
   - for an Architect `improve` result, the proof's basis vs the **supplied** `basis`. Switching only the surge chip from 1× to 3× leaves the head unchanged but is drift (finding 16).

   How each kind of result handles drift:

   - **Architect result.** It is never applied after drift: `409 E_PROOF_STALE` with a diff. The user either re-runs the Architect (a new job, a new proof) or saves the proposed doc as their own edit through `POST /api/projects/:id/versions` (origin `user`, no proof or savings claim).
   - **Draft.** Without `confirmChangedHead` → `409 E_HEAD_CHANGED` with the diff and any requirement change. With confirmation the server re-runs G1–G4 against the current head and requirement before inserting.
4. **No drift, or a confirmed draft.** Insert the single version with the proposal's `versionOrigin` (`ai_draft`, `reference_template`, `ai_architect` or `reviewer_fix`), its `inputOrigins` (finding 04), `job_id` and `requirement_rev`, and move the head.
   - A draft (and a `from_proposal` result) also inserts its `proposedRequirement` as a new revision from the project counter (`source: "draft"`, `confirmed: false`).
   - An Architect result is applied only when `search.status = OPTIMAL`, strictly better, eligible and with a priced baseline (A§10.8 step 6).
   - Mark the proposal `applied`.
5. Undo moves the head back and restores the requirement pointer as in §5.5.

**Client checks around apply** ([Editor: state and data flow](./modules/04-canvas-editor-and-projects.md#state-and-data-flow), finding 16). The client records `clientRev` and the effective basis when it starts a job. Before calling apply it flushes autosave and checks again: a changed head, requirement or basis shows the diff instead of calling. On the `201` it compares the echoed `clientRev` with its current one. Edits typed during the call (`rev > clientRev`) are rebased by entity ID onto the new version and stay pending; they are never overwritten. A proof or a scale option computed at another basis is never reused.

### 5.9 AI read models

| Request | Response |
|---|---|
| `GET /api/advisor/threads/:id` | `{ "threadId", "projectId", "messages": AdvisorMessage[] }` (last 50) |
| `GET /api/reports/:id` | `DecisionReport` (rendered segments with links; `status: "degraded"` when the AI explanation was withheld) |
| `GET /api/findings?projectId=prj_…&versionId=ver_…` or `…&proposalId=prp_…` (exactly one; errata 2026-12-19; both or neither → `422 E_VALIDATION`, module 10 P-2), optionally `&earlier=true` with a version (errata 2026-12-26): when it has no finished review, the reviewer findings of the nearest reviewed version before it, with `earlierVersionId`; the search stops at a draft, template or import | `{ "findings": Finding[], "review": … }` (checklist G5 + reviewer R1, severity-sorted, each with its `target`). A `versionId` query also returns the reviewer findings of the proposal that version was applied from; a `proposalId` query returns that proposal's reviewer findings. Reviewer findings come from the latest finished review of that design only (module 13 AID-03). `review` is the newest review of the design in any state (`{ jobId, status }`), or `null` when it was never reviewed |
| `PATCH /api/findings/:id` `{ "status": "open" \| "dismissed" \| "fixed" }` | `Finding`: a reviewer finding set aside, marked done (`fixed`, errata 2026-12-26), or taken back (editor or higher; module 13 AID-05). A checklist finding → `422 E_VALIDATION`; another workspace's → 404. A new review of a saved version keeps the newest decision about the same `item` and `nodeIds`, unless the finding is now more serious (errata 2026-12-26) |

### 5.10 Traces and budget

- **`GET /api/traces/:traceId`** → `{ "traceId", "jobId", "spans": TraceSpan[], "gaps": [ { "kind": "preview_spans_not_recorded", "count": 12 } ] }` ordered by `startedAt`. Spans left `open` by a crashed process are shown as `abandoned`. Prompt text is not inline; each LLM span carries `promptVersion`, `promptHash` and a `promptRef`.
- **`GET /api/traces/:traceId/spans/:spanId/prompt`** (project-restricted, A§12.4) → `{ "promptVersion", "promptHash", "redactedMessages": [ { "role": "system" | "user", "text": "…" } ], "retrievalManifest": RetrievalManifest, "expiresAt": "…" }`.
  - Access codes, keys and other projects' data are never present; the user's own requirement text is shown to members of that project only.
  - Records expire after the evaluation/demo retention window (7 days [GD]), without deleting the evidence behind retained reports.
- **`GET /api/projects/:id/traces?limit=50`** → `{ "runs": [ { "traceId", "jobId", "kind", "status", "startedAt", "durationMs", "llmCalls", "tokensIn", "tokensOut", "llmCostMicroUsd", "engineRuns", "origin", "effort" } ] }`. `effort` (`AiEffort | null`) is the level the run's job was admitted with, null for kinds that make no model call (errata 2026-12-25). `llmCostMicroUsd` is summed from the job's **ledger** rows (job and attempt are stored on every reservation), not from spans, so a crash before a span flush cannot hide spend.
- **`GET /api/budget`** → `BudgetSummary` (§3.8).
  - In preview the totals are zero and `state` is `ok`; simulated calls are listed with `costMicroUsd: 0` and `origin: "fixture"`, never as live spend.
  - On T1, `state` is `unreconciled` until the one opening entry exists; paid calls are refused with `E_LEDGER_UNRECONCILED` until then.

### 5.11 Import

**`POST /api/import`** — request `{ "projectId": "prj_…" | null, "name": "Imported", "file": ArchitectureExport }` (§3.1).

- **Response:** `201 { "projectId", "version": SavedVersion }`.
- **Validation:**
  - envelope and doc schemas: `mediaType` and `formatVersion` must match (`422 E_VALIDATION`);
  - graph errors → `422 E_GRAPH_INVALID` with `Issue[]` (A§12.2: imports, like explicit runs, are rejected rather than stored as invalid);
  - every referenced version and digest present in the image (`422 E_BUNDLE_MISSING` naming the missing one; never substitutes a newer price or tier);
  - every variant known (`422 E_UNKNOWN_VARIANT` with the nearest catalog suggestion);
  - an evaluation that exceeds the 2 s pool timeout → `503 E_ENGINE_TIMEOUT` with nothing stored, so the client may retry.
- **Preserved:** `inputOrigins` and the requirement (as a new unconfirmed revision unless `confirmed`).
- **Round trip:** re-importing an export reproduces the same `inputHash` and, for verified graphs, the same `resultHash` (R1.6).

### 5.12 Search scope, coverage and certificates (Architect, A§10.8)

| Request | Response |
|---|---|
| `GET /api/search/scopes/:scopeId` | `SearchScope`: the declared space S (switches, sizing choices, locks, omitted sites and why), the pinned basis, requirement revision and versions |
| `GET /api/search/coverage/:coverageId` | `CoverageRecord`: counts, `complete`, the slice and its `ContinuationRecord` (cursor, frontier, covered ranges, incumbent, unresolved prices, remaining limits). An `INCOMPLETE` search keeps it here; `continue` resumes from it |
| `GET /api/search/certificates/:certificateId` | `Certificate`: G9 accounting over the covered ranges of every slice, and the winner or limiting checks. Exists only for `OPTIMAL` and `INFEASIBLE` |

All three are project-scoped (`404` otherwise) and immutable once written. `SpaceRequest.preset` declares the two documented spaces:

- `i1_ingress`: tiers and counts locked; the unchanged graph vs `apigw_to_alb` (A§8.12.1);
- `b10_01`: an isolated Fargate pool, 2 sizes (`compute.medium`, `compute.large`) × 2 counts, 1,000 RPS, 25 ms, $300 (A§9.8.1). It is seeded as sample `B10-01`.

### 5.13 Replay recordings (demo and T-15)

- **`POST /api/recordings`** (team scope) — request `{ "jobId": "job_…", "label": "Flash-sale draft" }`.
  - **Source job:** the job must be a succeeded **live** job on the release build with all gates passed. In `local` and `preview` only, a fixture job may be recorded so that replay can be tested; such a recording can never exist on T1.
  - **Recording:** the server writes a `ReplayRecording` (`visibility: "team"`) with the job's validated events, the digest of its `ReplayDigestInput`, and the **evidence** it cites (§3.8 `ReplayEvidence`): every cited run's input and hashes, the stored scenario sets, the search scope, coverage and certificate, and the proposal, report, message or findings.
  - **Response:** `201 ReplayRecording` (events abridged).
- **`POST /api/recordings/:id/publish`** (team scope, behind an explicit confirmation in the UI) → `200 ReplayRecording` with `visibility: "judge"` and `publishedAt`. Only a recording of the running release image can be published (`409 E_REPLAY_MISMATCH` otherwise). Publishing is the only way a judge session can see a recording; matching content never grants access (finding 26).
- **`GET /api/recordings`** → `{ "recordings": [ { "recordingId", "kind", "label", "release", "visibility", "createdAt" } ] }`. A team session sees the team's recordings, a judge session only the published ones.
- **Replay** is an explicit choice: a job input with `replay: { recordingId }`, submitted in any project the session may write, including a fresh judge sample copy.
  1. **Access and release.** The recording must be visible to the session. The release image ID, bundle digests and prompt version must equal the running ones.
  2. **Question.** The server recomputes `ReplayDigestInput` from this project and this input. It includes the ordered options with their documents, patches and blocks, the compare target, the pinned move, the space request with its digest and locks, and the resolved requirement content, so a materially different question cannot match.
  3. **Evidence.** Every evidence run's input is re-evaluated in the pool (pure, no model) and must reproduce its `resultHash`. The runs are stored as this project's canonical runs.
  4. **Local copies.** Scenario sets, search records, the proposal, report, message and findings are stored under new IDs in this project, and every ID inside them and inside the recorded events is rewritten through one ID map. Delta links and the certificate therefore resolve to this project's own runs and records. The proposal is pinned to this project's current head and requirement: its check run is the re-stored evidence run with `checkRunInputHash`, its recorded policy is stored with `requirementRev` set to this project's pinned revision (step 2 has already matched the requirement content, locks and bundle digests), and `policy_digest` is recomputed with `policyDigest()`. Recorded findings are stored with the replay job's own target (errata 2026-12-19).
  5. **Stream.** The rewritten events are appended with `origin: "replay"` and new `seq` numbers, and the job is finalised with the recorded outcome. It makes zero model calls and writes zero ledger rows.
  - **Any mismatch** (release, digest or evidence hash) → `failed` with `E_REPLAY_MISMATCH` listing every difference. Nothing from steps 3–4 is kept, and nothing falls back to a live call.
  - **Operational fallback:** a judge-scoped demo project, created from the samples by the presenter's judge session before the demo, in which every beat's recording has been replayed once. Fresh judge sessions reuse it.

## 6. Server-Sent Events (`GET /api/jobs/:id/events`)

| Aspect | Contract |
|---|---|
| Transport | `content-type: text/event-stream`; `cache-control: no-cache`; `x-accel-buffering: no`; Caddy configured not to buffer |
| Framing | `id: <seq>` · `event: <type>` · `data: <JSON of JobEvent.data>` · blank line |
| Sequence | `seq` is allocated by one counter per job (`jobs.last_seq`, incremented in the same transaction that inserts the `job_events` row), so writers never collide or leave gaps; a rolled-back append also rolls back its number. Only the attempt that owns the job may append: every append runs inside the ownership check (running status, attempt, owner, unexpired lease and deadline, [Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) |
| Order and replay | On connect the server authorises the project, **subscribes first**, then catches up from the durable cursor: every event with `seq > Last-Event-ID` (header or `?lastEventId=`). Each wake-up **and each heartbeat** re-queries `seq > lastSent`; events are deduplicated by `seq`, so an event committed between the catch-up query and the subscription is never lost |
| Terminal state | The final job status, its `result` and its `done` event are written **once**, in one transaction, by `finalise()` ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)). A stream whose cursor already includes `done` closes immediately, including a reconnect after the final ID |
| Heartbeat | A comment line `: ping` every 15 s (also triggers the re-query above) |
| Termination | After `done` the server closes the stream; clients must not reconnect after `done` |
| Content rule | Metadata, verified candidates and validated content only. Never raw model text, tool arguments or unverified prices, including during replay (A§7.4) |
| Client | `frontend/src/features/jobs/sse/` uses `EventSource`; on error it reconnects with backoff 1 s → 2 s → 4 s (max 10 s), resumes from the last seen `id` and ignores duplicate `seq` values |

Example stream for a draft job:

```text
id: 1
event: stage
data: {"stage":"extract","label":"Reading the requirement","index":1,"total":9}

id: 2
event: llm_call
data: {"spanId":"spn_…","task":"extract","model":"fixture","origin":"fixture","attempt":1,"status":"ok","tokensIn":null,"tokensOut":null,"costMicroUsd":0,"cached":false,"latencyMs":4}

id: 3
event: gate
data: {"gate":"G0","status":"pass","details":[]}

id: 7
event: partial_result
data: {"kind":"proposal","ref":"prp_…"}

id: 12
event: done
data: {"status":"succeeded"}
```

## 7. Preview worker contract (Comlink, `frontend/src/workers/engine.worker.ts`)

```ts
// [GD] the worker is initialised from one versioned preview bundle; GET /api/preview-bundle returns exactly this type (§5.3)
type KnowledgeSubset = Pick<Knowledge, 'digest' | 'traits' | 'rules' | 'capabilities' | 'checklist'>;   // what G4, G5 and policyFor read
type PreviewBundle = { version: string; digest: string; bundles: Bundles; knowledge: KnowledgeSubset };
type PreviewPolicy = { requirement: ConfirmedRequirement | null; traits: TraitId[] };   // the confirmed revision being edited
interface PreviewWorkerApi {
  init(bundle: PreviewBundle): Promise<{ engineVersion: string; digests: Record<string, string> }>;
  setPolicy(policy: PreviewPolicy): Promise<{ policyRev: number }>;   // requirement or trait edit; never touches the engine
  evaluate(req: { seq: number; input: EngineInput }): Promise<{ seq: number; inputHash: string; result: EngineResult;
                                                                findings: ComputedFinding[]; coverage: CoverageReport | null; durationMs: number }>;
  recheckPolicy(req: { seq: number; result: ValidResult; doc: ArchitectureDoc })   // after setPolicy: G4 + G5 only,
    : Promise<{ seq: number; findings: ComputedFinding[]; coverage: CoverageReport | null }>; // same inputHash, same resultHash
  surgePreview(req: { seq: number; input: EngineInput; multipliers: number[]; mode: 'sustained' | 'burst' })
    : Promise<{ seq: number; results: { multiplier: number; inputHash: string; result: EngineResult }[] }>;
  explain(req: { result: ValidResult; pointer: string }): Promise<Derivation | null>;
}
```

**Rules** (A§6.11):

- Send committed changes immediately; debounce typing by 50 ms and flush on commit.
- At most one in-flight and one pending request; skip duplicate input hashes; drop stale replies by `seq` and `inputHash`.
- For the five failures and N+1, pass the full `EngineInput` to `evaluate` one at a time. Invalidate the sweep when the version, selected workload or bundle changes. A pinned diagnostic result is never a substitute for the saved version's verification.
- Never call the worker for pan, zoom or position-only drags (layout is excluded from the hash).
- The worker loads the preview bundle once and checks its digests against `/api/meta`.
- A requirement-only edit calls `setPolicy` then `recheckPolicy`. It refreshes findings and coverage and keeps the engine hash.

**Server-only** (never computed in the browser): COST-04/06 counterfactuals, G10 cheaper-design search, reviewer R1, scenario persistence and the canonical run that sets "Verified".

## 8. Package interfaces (frozen with `domain` v1, A§11.5)

| Signature | Package (module) | Called by |
|---|---|---|
| `evaluate(input: EngineInput, bundles: Bundles): EngineResult` | engine (03) | worker, server, scenarios, optimizer, eval |
| `canonicalise(input, bundles): { json: string; inputHash: string }` | engine (03) | server (run cache), eval |
| `explain(result: ValidResult, pointer: string): Derivation` | engine (03) | server derivations route, worker |
| `validate(doc, bundles): Issue[]` (G1, G2) | engine (03) | server saves, ai (draft repair), import |
| `crossCheckExtraction(text, spec, ctx: { answers, profile, requiredInputs, clarificationId? }): G0Report` — G0 is pure: the caller passes the `clr_` ID a raised clarification carries | quality (11) | ai draft/advisor |
| `evaluatePredicate(predicateId, doc, result, policy, bundles): PredicateOutcome` | knowledge (10; the `apigw_to_alb` predicate by 12) | quality G4, scenarios eligibility, optimizer search, worker |
| `coverage(spec, doc, result, k: KnowledgeSubset, policy, bundles): CoverageReport` (G4) — a report over `evaluatePredicate` | quality (10) | ai draft, server project view, worker |
| `checklist(doc, result, policy, k: KnowledgeSubset, bundles, counterfactuals?): ComputedFinding[]` (G5; traits from `policy.traits`; the server adds the target when it stores them) | quality (10; engine-facing rules reviewed by 03) | worker, server saves, ai |
| `ground(claims, ctx): GroundingReport` (G6, G7, G8) | quality (11; G8 by 13) | ai pipelines |
| `sizeAll(input, target, bundles, policy, space?): SizingResult` — always returns a valid `asBuilt`; `space` limits the choices to an explicit list (`SearchSpace.sizing`) | optimizer (12) | scenarios, ai draft, Architect, sample builder |
| `applyMove(doc, move): ArchitectureDoc \| MoveError` — new edges from `edgeId()` | optimizer (12) | optimizer, ai Architect merge, scenarios swap |
| `declareSpace(baseline, request, bundles, policy): Omit<SearchSpace, 'scopeId'>` (pure: the server assigns `scopeId`) | optimizer (12) | server (`declareScope` port) |
| `enumerate(input, space, bundles, policy, resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary>` (pure) | optimizer (12) | server `search` port in Piscina (Architect, alternatives, continue) |
| `surge(basis, spec, bundles, policy)`, `scaling(basis, nodeId, bundles, policy)`, `swap(basis, target, bundles, policy)`, `compare(target, options, bundles, policy)` → `ScenarioComputation` (pure: no IDs, no clock) | scenarios (12) | server scenario service (assigns IDs, persists): the §5.7 routes and the `scenarios` port |
| `nextAction(target, assess): NextAction` (A§9.7.1) | scenarios (12) | compare |
| `deriveTraits(spec, doc, workload): TraitId[]` | knowledge (10) | ai, quality |
| `policyFor(requirement, locks, k)`, `proposedPolicy(confirmed, extracted, k)` → `PolicyContext`; `policyDigest(policy)` [GD] | knowledge (10) | server (per job and per scenario request; the proposal store, claim and replay for the digest), worker, ai draft |
| `retrieve(request: RetrievalRequest, approved: Knowledge): KnowledgeContext` | knowledge (10; task keys with 11) | ai pipelines (through the port), eval (T-22) |
| `conceptCatalog(approved: Knowledge): ConceptCatalogEntry[]` [GD] | knowledge (10) | `advisor_plan` context and plan validation (11), eval (T-22) |
| `resolveEdgeRule(rules, source, target, mode?)`, `PricingProvider` | catalog (02) | engine (V3, cost), web canvas, DSL parser, server |
| `edgeId(source, target, taken)`, `toBasisRequest(view)` | domain (01 steward) | web canvas, DSL parser, optimizer rewrites; every basis request |
| `LLMClient.call<T>(req): Promise<LLMResult<T>>` | llm (09) | ai pipelines, `tools/probe` |
| `buildDeps(job: JobContext): PipelineDeps` — the asynchronous ports below | server jobs adapters (08) | job runner |
| `runDraft`, `runAdvise`, `runReport`, `runArchitect`, `runReview` `(job: JobContext, deps: PipelineDeps): AsyncGenerator<PipelineEvent, JobOutcome>` | ai (11: draft and advise; 13: report, Architect and review) | job runner (08) |

`PipelineDeps` [GD] is the only way pipelines reach the outside world:

```ts
// Pure package functions (synchronous, deterministic, no I/O), declared so this block type-checks with §3. The server runs
// them in the compute pool; pipelines reach them only through the asynchronous ports below (finding N3).
declare function evaluate(input: EngineInput, bundles: Bundles): EngineResult;
declare function validate(doc: ArchitectureDoc, bundles: Bundles): Issue[];
declare function explain(result: ValidResult, pointer: string): Derivation;
declare function sizeAll(input: EngineInput, target: SizingTarget, bundles: Bundles, policy: PolicyContext,
                         space?: SearchSpace['sizing']): SizingResult;
declare function applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError;
declare function declareSpace(baseline: EngineInput, request: SpaceRequest, bundles: Bundles, policy: PolicyContext): Omit<SearchSpace, 'scopeId'>;
declare function enumerate(input: EngineInput, space: SearchSpace, bundles: Bundles, policy: PolicyContext,
                           resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary>;
declare function coverage(spec: RequirementSpec, doc: ArchitectureDoc, result: ValidResult, k: KnowledgeSubset,
                          policy: PolicyContext, bundles: Bundles): CoverageReport;                       // G4
declare function checklist(doc: ArchitectureDoc, result: ValidResult, policy: PolicyContext, k: KnowledgeSubset,
                           bundles: Bundles, counterfactuals?: Counterfactual[]): ComputedFinding[];      // G5

// [GD] Server adapters (backend/src/modules/jobs/deps.ts), built per job by buildDeps(job). Every port that computes in the pool
// or persists is asynchronous. A port that stores a row appends its event (engine_run, candidate, llm_call) inside the same
// ownership transaction, so a claim can cite only a stored run and an event never names a missing row.
type RunRef = { runId: string; inputHash: string; resultHash: string; result: ValidResult };
type EnginePort = {
  run(input: EngineInput): Promise<{ ok: true; run: RunRef } | { ok: false; issues: Issue[] }>;   // invalid graphs are not stored
  validate(doc: ArchitectureDoc): Promise<Issue[]>;
  explain(runId: string, pointer: string): Promise<Derivation | null>;
  getRun(runId: string): Promise<StoredRun>;                                          // project-scoped
};
type SearchStream = {
  candidates: AsyncIterable<CandidateEvent>;   // each already stored with its run (when evaluated) and its checkpoint
  done: Promise<{ result: SearchResult; summary: SearchSummary }>;   // after the coverage (and, from G9, certificate) rows
};
type OptimizerPort = {
  sizeAll(input: EngineInput, target: SizingTarget, policy?: PolicyContext): Promise<SizingResult>;   // default: the job's policy;
                                                                                    // a draft passes its proposedPolicy()
  applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError;          // pure and cheap: stays synchronous
  declareScope(baseline: RunRef, request: SpaceRequest): Promise<SearchScope>;       // stores the scope with the job's policy
                                                                                    // and proposal reference (§3.5)
  search(scope: SearchScope, resume?: ContinuationRecord): SearchStream;             // stops before the attempt deadline
  resumable(): Promise<{ scope: SearchScope; continuation: ContinuationRecord;       // continue jobs only: what resumeOf left,
                         startedBy: 'architect' | 'alternatives' }>;                 // checked again for staleness
};
type ScenarioRequest =
  | { kind: 'surge'; basis: BasisRequest; spec: Omit<SurgeSpec, 'kind'> }            // basis must be 1×; multiplier 1–20
  | { kind: 'scaling'; basis: BasisRequest; nodeId: string }
  | { kind: 'swap'; basis: BasisRequest; target: SwapTarget }
  | { kind: 'compare'; target: BasisRequest; options: OptionRef[] };
type ScenarioPort = {
  run(request: ScenarioRequest): Promise<ScenarioSet>;   // the same service as the §5.7 routes: compute, store runs, persist
  get(scenarioSetId: string): Promise<ScenarioSet>;      // project-scoped read; a report never recomputes a comparison
};
type KnowledgePort = {
  k: Knowledge;                                                                     // the pinned bundle (immutable, shared)
  retrieve(request: RetrievalRequest): KnowledgeContext;                             // pure over k
  conceptCatalog(): ConceptCatalogEntry[];                                          // pure over k; built once per bundle
  evaluatePredicate(predicateId: string, doc: ArchitectureDoc, result: ValidResult | null): PredicateOutcome;   // job policy bound
};
type LLMClient = { call<T>(req: { task: TaskId; schema: unknown; projectId: string; contextHash: string; tags?: string[];
                                  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
                                  promptVersion?: string; retrievalManifest?: RetrievalManifest | null;
                                  repair?: boolean }): Promise<LLMResult<T>> };   // repair: charged to remaining.repairs (08)
type SpanFactory = { start(kind: TraceSpan['kind'], name: string, attrs?: TraceSpan['attrs'])
                       : { spanId: string; end(status: 'ok' | 'error', attrs?: TraceSpan['attrs']): Promise<void> } };
type CheckpointStore = { load(): Promise<Record<string, unknown>>; save(stepId: string, data: unknown): Promise<void> };
type PipelineDeps = {
  llm: LLMClient; engine: EnginePort; optimizer: OptimizerPort; scenarios: ScenarioPort; knowledge: KnowledgePort;
  bundles: Bundles;                                     // immutable, loaded once at startup; the policy is in JobContext
  store: { saveCandidate(e: CandidateEvent): Promise<void>;            // agent candidates; appends the candidate event
           saveReport(r: DecisionReport): Promise<string>; saveAdvisorMessage(m: AdvisorMessage): Promise<string>;
           // [GD, errata 2026-12-19] Review jobs only. The adapter attaches the reviewed subject as the target (JobContext.proposal,
           // otherwise the job's version), the IDs and status 'open'; a pipeline never names a target.
           saveFindings(f: ComputedFinding[]): Promise<Finding[]>;
           reviewOf(versionId: string): Promise<ComputedFinding[] | null>;   // open findings of its latest finished review [errata 2026-12-26]
           saveProposal(p: ProposalRecord): Promise<string> };   // proposals table, never a version
  span: SpanFactory; checkpoint: CheckpointStore;       // every write runs inside the attempt's ownership check
};
type Pipeline = (job: JobContext, deps: PipelineDeps) => AsyncGenerator<PipelineEvent, JobOutcome>;
declare const runDraft: Pipeline, runAdvise: Pipeline, runReport: Pipeline, runArchitect: Pipeline, runReview: Pipeline;
```

- **Pipelines** never import `backend` or the database driver. Only `POST /api/jobs/:id/apply` turns a proposal into a graph version.
- **Pool boundary.** Pure functions stay synchronous and run in Piscina. A port awaits the pool task, persists, appends its event and only then resolves.
- **Search port.** `search()` consumes the pool task's `SearchEvent` stream over a `MessagePort`:
  - events arrive in chunks; one transaction stores a chunk's runs, candidates and events, its last checkpoint record and the evaluations it used;
  - candidates are deduplicated by `(job, branch, position)`, and the enumerator's row replaces an agent's for the same position;
  - the next chunk starts only after the last one is stored;
  - it resolves `done` after writing the coverage record, which carries the continuation when the search is INCOMPLETE.

  The `alternatives` and `continue` jobs use the same port without a pipeline.

## 9. PostgreSQL schema (Drizzle; DDL shown for review)

```sql
CREATE TABLE workspaces (                   -- module 06 IAM-02: the tenant
  id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('standard','demo')),   -- demo = Judges
  llm_quota_micro_usd bigint,                -- IAM-08 soft quota; null = none (the global cap stays the hard limit)
  ai_provider text NOT NULL DEFAULT 'platform' CHECK (ai_provider IN ('platform','crest','openai')),   -- D-44/D-50: what new AI jobs use
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleting','purged')),   -- ADM-04 (D-51)
  status_reason text, status_changed_at timestamptz, purge_after timestamptz, purge_started_at timestamptz,
  is_default boolean NOT NULL DEFAULT false,   -- D-51: the sign-up workspace, which cannot be deleted
  created_by text, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX workspaces_one_demo ON workspaces (kind) WHERE kind = 'demo';   -- exactly one Judges workspace
CREATE TABLE projects (
  id text PRIMARY KEY,
  workspace_id text REFERENCES workspaces(id),   -- the tenant; null only for global, read-only templates
  is_template boolean NOT NULL DEFAULT false, created_by text,
  name text NOT NULL, head_version_id text, requirement_rev integer,
  requirement_rev_seq integer NOT NULL DEFAULT 0,   -- last allocated revision: monotonic, independent of the pointer (§5.4)
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,                    -- soft delete (D-49): hidden from every list and lookup; history is kept
  CONSTRAINT projects_owner CHECK (is_template OR workspace_id IS NOT NULL));
CREATE INDEX projects_workspace_updated ON projects (workspace_id, updated_at DESC);
CREATE TABLE users (                        -- module 06 core subset (§5.1): email stored trimmed and lower-cased
  id text PRIMARY KEY, email text NOT NULL CONSTRAINT users_email_key UNIQUE, first_name text NOT NULL, last_name text NOT NULL,
  password_hash text NOT NULL,              -- scrypt$<log2 N>$<r>$<p>$<salt b64url>$<key b64url>
  onboarding jsonb NOT NULL DEFAULT '{}',   -- { tours: { home, editor } } (§5.1)
  created_at timestamptz NOT NULL DEFAULT now(), last_login_at timestamptz);
CREATE TABLE sessions (                     -- the sealed cookie carries only the id; sign-out sets revoked_at
  id text PRIMARY KEY, kind text NOT NULL DEFAULT 'user' CHECK (kind IN ('user','guest')),   -- guest: the Judges account
  user_id text NOT NULL REFERENCES users(id),
  workspace_id text NOT NULL REFERENCES workspaces(id),   -- the active workspace (IAM-04)
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_workspace_user_idx ON sessions (workspace_id, user_id);
CREATE TABLE memberships (                  -- one role per person and workspace (IAM-04)
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id), user_id text NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT memberships_workspace_user UNIQUE (workspace_id, user_id));
CREATE INDEX memberships_user_idx ON memberships (user_id);
CREATE TABLE invitations (                  -- single-use links; only the token's SHA-256 is stored (IAM-05)
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id),
  role text NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
  token_hash text NOT NULL CONSTRAINT invitations_token_hash_key UNIQUE, email text,
  project_id text REFERENCES projects(id), created_by text NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL,
  accepted_by text REFERENCES users(id), accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX invitations_workspace_idx ON invitations (workspace_id, created_at);
CREATE TABLE audit_events (                 -- IAM-FR-16; platform rows (failed sign-ins) have no workspace
  id text PRIMARY KEY, workspace_id text REFERENCES workspaces(id), actor_user_id text, action text NOT NULL,
  target_type text NOT NULL, target_id text, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_events_workspace_created ON audit_events (workspace_id, created_at DESC);
CREATE TABLE platform_settings (            -- module 07 ADM-02; empty = code and environment defaults (CFG-01)
  key text PRIMARY KEY, value jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
  updated_by text REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE workspace_settings (
  workspace_id text PRIMARY KEY REFERENCES workspaces(id), settings jsonb NOT NULL DEFAULT '{}',
  overrides jsonb NOT NULL DEFAULT '{}',     -- quota overrides, platform administrators only (extended release)
  version integer NOT NULL DEFAULT 1, updated_by text REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE requirement_revisions (                                   -- [GD-22]
  project_id text NOT NULL REFERENCES projects(id), rev integer NOT NULL, spec jsonb NOT NULL, traits text[] NOT NULL,
  source text NOT NULL CHECK (source IN ('draft','user','sample')), confirmed boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (project_id, rev));
CREATE TABLE graph_versions (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), parent_id text REFERENCES graph_versions(id),
  doc jsonb NOT NULL, doc_hash text NOT NULL, issues jsonb NOT NULL DEFAULT '[]',
  input_hash text,                         -- null for invalid graphs; the version → run association (§3.3)
  run_id text,                             -- derived cache of the run for input_hash; set once, never changes the doc
  input_origins jsonb NOT NULL DEFAULT '{}', requirement_rev integer,
  origin text NOT NULL CHECK (origin IN ('user','ai_draft','reference_template','ai_architect','reviewer_fix','import')),
  change_summary text, job_id text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX graph_versions_project_created ON graph_versions (project_id, created_at DESC);
CREATE TABLE engine_runs (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), input_hash text NOT NULL,
  input jsonb NOT NULL, result jsonb NOT NULL, result_hash text NOT NULL, versions jsonb NOT NULL,
  duration_ms integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (project_id, input_hash));
CREATE TABLE scenario_sets (                -- the complete set; a reload never recalculates (§5.7)
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), version_id text NOT NULL REFERENCES graph_versions(id),
  basis_id text NOT NULL, basis jsonb NOT NULL, kind text NOT NULL, spec jsonb NOT NULL,
  options jsonb NOT NULL,                  -- ScenarioOption[] incl. patches, blocked reasons and sizing outcomes
  run_ids text[] NOT NULL, comparison jsonb NOT NULL, surge jsonb, versions jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE jobs (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), version_id text REFERENCES graph_versions(id),
  kind text NOT NULL, status text NOT NULL, input jsonb NOT NULL, input_hash text NOT NULL, checkpoint jsonb NOT NULL DEFAULT '{}',
  idempotency_key text NOT NULL, basis_id text, requirement_rev integer, client_rev integer,
  baseline_input_hash text, baseline_run_id text, destination_head_id text,   -- Architect baseline and apply target (§3.8)
  proposal_id text,                          -- [GD] input.proposalId, or inherited by a continue job through resumeOf;
                                             -- its foreign key is added after proposals exists (jobs_proposal_fk below)
  dispatched_at timestamptz,               -- transactional outbox: null = not yet handed to the queue
  attempt integer NOT NULL DEFAULT 0,      -- with status, lease_owner, lease_expires_at and attempt_deadline: the ownership check
  lease_owner text,                        -- NULL whenever the job is not running: requeue and finalise revoke it atomically
  lease_expires_at timestamptz, attempt_deadline timestamptz, job_deadline timestamptz,
  remaining jsonb NOT NULL DEFAULT '{}',   -- work allowance (llmCalls, repairs, searchEvaluations), charged at dispatch
  config jsonb NOT NULL DEFAULT '{}',      -- settings pinned at creation (module 07); never changed for a running job
  key_source text NOT NULL DEFAULT 'platform' CHECK (key_source IN ('platform','workspace')),   -- D-44/D-50: pinned at admission
  credential_id text,                      -- the provider_credentials row a 'workspace' job pinned (no FK: a removed key stops the job)
  last_seq integer NOT NULL DEFAULT 0,     -- the single job_events sequence allocator
  cancel_requested_at timestamptz,
  priority integer NOT NULL DEFAULT 0, tags text[] NOT NULL DEFAULT '{}', result_ref jsonb, error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz,
  UNIQUE (project_id, kind, idempotency_key));
CREATE INDEX jobs_undispatched ON jobs (created_at) WHERE dispatched_at IS NULL AND status = 'queued';
CREATE TABLE job_events (
  job_id text NOT NULL REFERENCES jobs(id), seq integer NOT NULL, attempt integer NOT NULL, type text NOT NULL, payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (job_id, seq));
CREATE TABLE proposals (                    -- checked AI results; apply inserts the only graph version (§5.8)
  id text PRIMARY KEY, job_id text NOT NULL REFERENCES jobs(id), project_id text NOT NULL REFERENCES projects(id),
  base_version_id text, baseline_run_id text, destination_head_id text NOT NULL, requirement_rev integer, basis_id text,
  scope_id text, client_rev integer,
  doc jsonb NOT NULL, doc_hash text NOT NULL, input_hash text NOT NULL,
  diff_summary text NOT NULL DEFAULT '',     -- ReadyToApply.diffSummary; the applied version's change_summary (errata 2026-12-21)
  proposed_requirement jsonb, checks jsonb NOT NULL,
  run_id text NOT NULL,                        -- [GD] the proposal's canonical run (its checks ran on it)
  policy jsonb NOT NULL, policy_digest text NOT NULL,   -- [GD] the effective PolicyContext the checks used; dependent jobs pin it
  input_origins jsonb NOT NULL DEFAULT '{}',   -- copied to graph_versions.input_origins on apply
  version_origin text NOT NULL CHECK (version_origin IN ('ai_draft','reference_template','ai_architect','reviewer_fix')),
  state text NOT NULL CHECK (state IN ('checked','applied','superseded')), applied_version_id text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (job_id));
-- [GD, errata 2026-12-19] jobs and proposals reference each other, so this key is added once both tables exist
ALTER TABLE jobs ADD CONSTRAINT jobs_proposal_fk FOREIGN KEY (proposal_id) REFERENCES proposals(id);
CREATE TABLE search_records (               -- scopes, coverage and certificates; immutable once written (§5.12)
  id text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('scope','coverage','certificate')),
  project_id text NOT NULL REFERENCES projects(id), job_id text REFERENCES jobs(id), scope_id text NOT NULL,
  payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE replay_recordings (            -- explicit replay manifests with their evidence (§5.13)
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), kind text NOT NULL, label text NOT NULL,
  source_job_id text NOT NULL REFERENCES jobs(id), input_digest text NOT NULL, release jsonb NOT NULL,
  visibility text NOT NULL DEFAULT 'team' CHECK (visibility IN ('team','judge')), published_at timestamptz,
  events jsonb NOT NULL, result jsonb, evidence jsonb NOT NULL, trace_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE advisor_threads (id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE advisor_messages (
  id text PRIMARY KEY, thread_id text NOT NULL REFERENCES advisor_threads(id), version_id text REFERENCES graph_versions(id),
  role text NOT NULL CHECK (role IN ('user','assistant')), content jsonb NOT NULL, job_id text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reports (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), job_id text REFERENCES jobs(id),
  kind text NOT NULL CHECK (kind IN ('advisor','decision')), question text, report jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE findings (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), version_id text REFERENCES graph_versions(id), job_id text,
  proposal_id text REFERENCES proposals(id),   -- [GD] set when R1 reviewed a checked proposal; exactly one of version_id, proposal_id
  CHECK ((version_id IS NULL) <> (proposal_id IS NULL)),
  source text NOT NULL CHECK (source IN ('checklist','reviewer')), item text NOT NULL, severity text NOT NULL,
  node_ids text[] NOT NULL DEFAULT '{}', payload jsonb NOT NULL, status text NOT NULL DEFAULT 'open');
CREATE TABLE candidate_evals (
  id text PRIMARY KEY, job_id text NOT NULL REFERENCES jobs(id), source text NOT NULL CHECK (source IN ('enumerator','agent','pinned')),
  base_version_id text, baseline_run_id text NOT NULL,           -- the base version only for improve; the baseline run always
  slice integer, branch_id text, position_index integer,         -- the search position (§3.5); null outside S
  moves jsonb NOT NULL, sizing_patch jsonb NOT NULL, input_hash text NOT NULL, result_hash text,
  run_id text, verdict text, cost_micro_usd bigint, decision text NOT NULL, reason_code text NOT NULL, reason jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX candidate_evals_job ON candidate_evals (job_id, created_at);
CREATE UNIQUE INDEX candidate_evals_position ON candidate_evals (job_id, branch_id, position_index) WHERE position_index IS NOT NULL;
CREATE TABLE trace_spans (                  -- LLM and job-stage spans are inserted 'open' before the work and closed after it
  id text PRIMARY KEY, project_id text, trace_id text NOT NULL, parent_id text, job_id text, attempt integer,
  kind text NOT NULL, name text NOT NULL,
  started_at timestamptz NOT NULL, ended_at timestamptz, status text NOT NULL, attrs jsonb NOT NULL DEFAULT '{}',
  origin text, model text, prompt_version text, prompt_hash text, prompt_ref text, ledger_id text,
  tokens_in integer, tokens_out integer, cost_micro_usd bigint, cache_hit boolean,
  served_model text, cost_source text,          -- proxy x-litellm-model-group; 'proxy' | 'usage_rates' (§3.8)
  editor_session_id text, preview_seq integer);   -- browser preview spans, stored in the save transaction (§5.5)
CREATE INDEX trace_spans_trace ON trace_spans (trace_id, started_at);
CREATE UNIQUE INDEX trace_spans_preview ON trace_spans (project_id, editor_session_id, preview_seq) WHERE preview_seq IS NOT NULL;
CREATE TABLE llm_prompts (                  -- restricted, redacted prompt records for the prompt inspector (A§12.4)
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), span_id text NOT NULL,
  prompt_version text NOT NULL, prompt_hash text NOT NULL, redacted_messages jsonb NOT NULL, retrieval_manifest jsonb,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE llm_cache (
  project_id text NOT NULL, key_hash text NOT NULL, model text NOT NULL, prompt_version text NOT NULL, context_hash text NOT NULL,
  response jsonb NOT NULL, usage jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (project_id, key_hash));
CREATE TABLE budget_ledger (                -- the source of truth for spend; job spend = sum of the job's rows
  id text PRIMARY KEY, job_id text, attempt integer, task text, span_id text, model text NOT NULL,
  reserved_micro_usd bigint NOT NULL, cost_micro_usd bigint,
  cost_source text, gateway_key_spend_micro_usd bigint,   -- from the proxy's cost headers, for reconciliation
  proxy_call_id text, proxy_retries integer, proxy_fallbacks integer,   -- [GD] x-litellm-call-id and attempted retries / fallbacks
  key_class text NOT NULL DEFAULT 'main' CHECK (key_class IN ('main','demo','probe','workspace')),   -- [GD] LLM_API_KEY, LLM_API_KEY_DEMO; probe = the T1 opening row (08 P-1); workspace = a workspace's own key (D-50), outside the team budget
  credential_id text,                        -- D-50: the workspace credential of a 'workspace' row
  workspace_id text REFERENCES workspaces(id),   -- IAM-08 attribution; outside row-level security
  key_spend_before_micro_usd bigint,         -- [GD] the key's spend captured under its lock before sending (serialised mode)
  status text NOT NULL CHECK (status IN ('reserved','settled','released','unknown','exceeded')), tag text,
  cleared_reason text,                       -- [GD] set by an operator when an 'exceeded' row is cleared after a reviewed rates.json change
  evidence_ref text,                         -- the opening row's probe report reference (08 §2.5, errata 2026-12-21)
  created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX budget_ledger_one_opening ON budget_ledger ((tag)) WHERE tag = 'opening';   -- T1 opening balance, once
CREATE INDEX budget_ledger_job ON budget_ledger (job_id);
CREATE TABLE provider_credentials (       -- D-44/D-50 (module 09 KEY-02): a workspace's own AI provider key
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id),
  provider text NOT NULL CHECK (provider IN ('crest','openai')),
  endpoint text NOT NULL CHECK (endpoint LIKE 'https://%' AND char_length(endpoint) <= 512),   -- from the provider type or the deployment; confidential
  ciphertext bytea NOT NULL,                 -- AES-256-GCM sealed key + 16-byte tag; associated data = workspace, credential, provider, endpoint
  nonce bytea NOT NULL CHECK (octet_length(nonce) = 12), kek_id text NOT NULL,
  last4 text NOT NULL CHECK (char_length(last4) = 4),
  status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','invalid','unchecked')),   -- unchecked: saved without a test (0005)
  routes jsonb, efforts text[] NOT NULL DEFAULT '{}',   -- the last check's effective routes and usable AI levels (never returned)
  checked_at timestamptz NOT NULL,
  created_by text NOT NULL REFERENCES users(id), updated_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz,
  CONSTRAINT provider_credentials_workspace_provider UNIQUE (workspace_id, provider));
CREATE TABLE gateway_keys (                 -- [GD, errata 2026-12-19] per-key state shared by every process on T1 (modules/09-ai-gateway-and-providers.md, LLM client specification)
  key_class text PRIMARY KEY CHECK (key_class IN ('main','demo')),
  serialised_since timestamptz,              -- set by the first response without x-litellm-call-id; never cleared automatically
  serialised_reason text);
-- Row-level security (IAM-06; migration 0002): FORCE applies the policies to the tables' owner, the application role.
-- withTenant() sets app.workspace_id, withSystem() sets app.system ('on'), per transaction; no context = no rows.
ALTER TABLE projects ENABLE ROW LEVEL SECURITY; ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON projects
  USING (is_template OR workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
-- The same project policy (USING: the project is visible; WITH CHECK: it is visible and not a template, or system mode) on
-- graph_versions, requirement_revisions, engine_runs, scenario_sets, jobs, proposals, search_records, replay_recordings,
-- advisor_threads, reports, findings, llm_cache, llm_prompts and trace_spans (whose project-less rows only system mode sees);
-- job_events and candidate_evals check through their job, advisor_messages through its thread; workspace_settings by its
-- own workspace_id, and provider_credentials by its own workspace_id (migration 0004). budget_ledger, gateway_keys and the
-- identity tables hold no tenant content and stay outside it.
ALTER TABLE graph_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE graph_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON graph_versions
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = graph_versions.project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = graph_versions.project_id AND NOT p.is_template)
              OR current_setting('app.system', true) = 'on');
```

- **Queue.** pg-boss creates and owns its own `pgboss` schema. Our `jobs` table is the domain record and the outbox; the pg-boss message carries only `{ jobId }` and is sent by the dispatcher ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)).
- **Budget reservations.** They take a transaction-scoped advisory lock, so two attempts can never jointly exceed the cap (A§10.2).
  - Each reservation runs inside the attempt's ownership transaction and decrements `jobs.remaining` there, so the work allowance is charged at dispatch ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)).
  - Every row carries the job, attempt and task, so spend stays explainable after a crash.
  - The T1 opening row is an ordinary `settled` or `unknown` row and is counted exactly once.

<a id="10-contract-verification-ci-job-contracts-owner-e4"></a>
## 10. Contract verification (CI job `contracts`, module 01)

Each check is **enabled in the stage its producer delivers**. Before that stage the check runs against committed fixtures and route contracts only, and the per-stage gate matrix in [ROADMAP.md](./ROADMAP.md) says so. From `rc-1` every check runs against the real producers. No hard gate may be missing, empty or quarantined.

| # | Check | Real producer from (stage) |
|---|---|---|
| 1 | Parse every file in `core/domain/fixtures/**`, `core/domain/fixtures/api/**` and `ai/fixtures/**` with its Zod schema; the I1 fixture's total equals the sum of its eight line items in micro-USD | Stage 1 |
| 2 | Generate OpenAPI from the Fastify route schemas and fail on drift against the committed `docs/openapi.json` (regenerated in the same PR) | Stage 1 |
| 3 | Type-check the server routes against `core/domain` (no `any` at route boundaries; ESLint rule) | Stage 1 |
| 4 | Edge IDs: `edgeId()` on two 40-character node IDs, collisions and the DSL parser always yields slugs ≤ 40 characters; a node swap target `queueWorker` is rejected | Stage 1 |
| 5 | Save round trip: verified, invalid and pending (forced timeout → explicit run → reload shows `verified`, no second version) | Stage 1 (pending path Stage 2) |
| 6 | SSE replay: a scripted job emits 10 events; reconnecting with `Last-Event-ID: 4` yields 5–10 exactly once; a terminal commit during connection is delivered; reconnecting after the final ID closes at once | Stage 3 (route contract with a stub from Stage 1) |
| 7 | Export/import round trip: `ArchitectureExport` → `POST /api/import` → identical `inputHash` and `resultHash`; an assumed and a user-confirmed equal value keep their origins | Stage 4 (import route) |
| 8 | Registry check: every `MoveId` in the move library and in the §9.7.1 `fixes` table exists in the union; every `FixKey` is valid (A§13.1); every checklist `predicateId` exists | Stage 4 |
| 9 | LLM schema check: every task schema compiles with the pinned JSON Schema converter [GD-23] and contains no numeric metric, verdict, ranking or URL fields (a denylist of property names: `cost`, `price`, `rps`, `utilisation`, `latency`, `verdict`, `rank`, `url`, …) | Stage 1 |
| 10 | Scenario persistence: a stored `ScenarioSet` reloads byte-identical with blocked, unpriced and resized options; a basis at 3× is applied once (1× → 3× → scale → swap → 1×) | Stage 4 |
| 11 | Pipeline adapters (finding N3): `backend/src/modules/jobs/deps.ts` implements `PipelineDeps`; the runner drives `runReport` and an Architect search interrupted after two B10-01 sizings and continued in a fresh process. All of it type-checks with no `as` casts (`@typescript-eslint/consistent-type-assertions: never` in `backend/src/modules/jobs/**` and `ai/pipelines/**`) | Stage 3 (report), Stage 4 (search) |
| 12 | Preview bundle (finding 14): `core/domain/fixtures/api/preview-bundle.json` parses as `PreviewBundle` and initialises the worker unchanged; a policy-only refresh (`setPolicy` + `recheckPolicy`) changes findings but neither `inputHash` nor `resultHash` | Stage 2 |
| 13 | Schema (errata 2026-12-19): the §9 DDL, extracted from this document, runs on an empty PostgreSQL 16 database (the CI service container) and creates every table and foreign key, including `jobs_proposal_fk` after both `jobs` and `proposals` exist; the Drizzle migrations create the same tables and columns | Stage 1 |

## 11. Planned contracts: identity, tenancy, collaboration and onboarding

> **Identity and tenancy delivered (modules 06 and 08 branch).** §11.1, §11.2, §11.4 (except `collab_documents`, `onboarding_progress` and `graph_versions.author_ids`) and §11.6 are built and now specified in §2, §4, §5.1 and the §9 DDL (migration `0002_tenancy`). They differ from this plan as follows: `User` has `firstName` and `lastName`, not `name`; login answers `200 Me`, not `204`; `POST /api/session` takes only the judge code (on `crest`) and opens a `guest` session of the shared Judges account in the `demo` workspace, with no team-code guest session; `Me.user` is never null; `accessScope` is removed from project responses rather than kept derived (IAM-09); and the application role still owns the tables on Docker and the VM, so the policies are `FORCE`d instead (06 deviation D9). Collaboration (§11.3) and onboarding (§11.5) stay planned.

> **Planned, not frozen.** These contracts arrive with the [Identity](./modules/06-accounts-workspaces-and-access.md), [Collaboration](./modules/16-real-time-collaboration.md) and [Onboarding](./modules/15-onboarding-and-templates.md) modules (A§14.5, D-31–D-33). Each part moves into §2–§8 through its module's contract PR ([IAM-01](./modules/06-accounts-workspaces-and-access.md#iam-01), [COL-01](./modules/16-real-time-collaboration.md#col-01), [ONB-01](./modules/15-onboarding-and-templates.md#onb-01)). Each table moves into the §9 DDL in the pull request that adds its migration, because contract check 13 compares the two. Until then CI checks nothing in this section, and its examples are illustrative.

### 11.1 Identity and tenancy types

```ts
type Role = 'owner' | 'admin' | 'editor' | 'viewer';
type WorkspaceKind = 'standard' | 'demo';                       // 'demo' is the Judges workspace
type User = { userId: string; email: string; name: string; createdAt: string };                       // usr_
type Workspace = { workspaceId: string; name: string; kind: WorkspaceKind; createdAt: string };        // wsp_
type Membership = { membershipId: string; workspaceId: string; userId: string; role: Role; createdAt: string };  // mbr_
type Invitation = { invitationId: string; workspaceId: string; role: Role; email: string | null;       // inv_; the token is
                    projectId: string | null; createdBy: string; expiresAt: string;                    // returned once, in the
                    acceptedAt: string | null; revokedAt: string | null };                             // creation response only
type SessionInfo = { kind: 'user' | 'guest'; expiresAt: string };
type Me = { user: User | null; session: SessionInfo;
            activeWorkspace: Workspace & { role: Role }; workspaces: (Workspace & { role: Role })[] };
type AuditEvent = { auditId: string; workspaceId: string | null; actorUserId: string | null; action: string;
                    targetType: string; targetId: string | null; at: string };                          // aud_

// server only, never serialised
type RequestContext = { actor: { kind: 'user' | 'guest'; userId: string | null; sessionId: string };   // sessionId: ses_
                        workspace: { id: string; kind: WorkspaceKind; role: Role } };
type ProjectAction = 'read' | 'write' | 'run_job' | 'apply' | 'manage';
type MembershipEvent = { type: 'member_removed' | 'role_changed'; workspaceId: string; userId: string; role: Role | null };
```

- `requireProject(ctx, projectId, action)` resolves the project only inside `ctx.workspace.id` and checks the role table in the [Identity design](./modules/06-accounts-workspaces-and-access.md#tenancy-model). Another workspace's project → `404 E_NOT_FOUND`; a role without the action → `403 E_FORBIDDEN_ROLE`.
- Project responses gain `workspaceId`. `accessScope` stays in them, derived from the workspace kind (`team` or `judge`), because removing a field after Stage 4 would be breaking; [IAM-09](./modules/06-accounts-workspaces-and-access.md#iam-09) drops it later.

### 11.2 Planned routes

| Method and path | Request → response | Session | Slice |
|---|---|---|---|
| `POST /api/auth/signup` | `{ email, name, password, accessCode?, invitationToken? }` → `201 Me` and the cookie. Without an invitation, creates "<name>'s workspace" with the caller as owner. On `preview` and `crest` it needs an invitation or the team code (`401 E_ACCESS_DENIED`) | none | IAM-03 |
| `POST /api/auth/login` | `{ email, password }` → `204` and the cookie; `401 E_INVALID_CREDENTIALS`; `429 E_RATE_LIMITED` after 5 failures per IP or per email in 10 minutes | none | IAM-03 |
| `POST /api/auth/logout` | → `204`; the session is revoked | any | IAM-03 |
| `POST /api/session` (§5.1) | Unchanged request. The team code opens a guest session in Team, the judge code (T1 only) one in Judges | none | IAM-02 |
| `GET /api/me` | → `Me` | any | IAM-03 |
| `PUT /api/me/active-workspace` | `{ workspaceId }` → `Me`; not a member → `404 E_NOT_FOUND` | user | IAM-04 |
| `GET /api/workspaces`; `POST /api/workspaces` | The caller's workspaces; `{ name }` → `201 Workspace` with the caller as owner | user | IAM-04 |
| `PATCH /api/workspaces/:id` | `{ name }` → `Workspace` (owner, admin) | user | IAM-04 |
| `GET /api/workspaces/:id/members`; `PATCH …/members/:userId` `{ role }`; `DELETE …/members/:userId` | Members and roles; `409 E_LAST_OWNER`; `403 E_FORBIDDEN_ROLE` | user | IAM-04 |
| `POST /api/workspaces/:id/invitations` | `{ role, email?, projectId?, expiresInDays? }` (at most 7) → `201 { invitation, url }`; the URL carries the token and is returned only here | owner, admin | IAM-05 |
| `GET /api/workspaces/:id/invitations`; `DELETE …/invitations/:invitationId` | List; revoke → `204` | owner, admin | IAM-05 |
| `GET /api/invitations/:token` | → `{ workspaceName, inviterName, role, expiresAt, projectName }`; unknown, expired, used or revoked → `404 E_INVITE_INVALID`; rate-limited | none | IAM-05 |
| `POST /api/invitations/:token/accept` | → `{ workspaceId, projectId }`, and that workspace becomes active | user | IAM-05 |
| `GET /api/collab` | WebSocket upgrade for the shared document (§11.3) | any | COL-02 |
| `POST /api/projects/:id/restore` | `{ versionId }` → `201 SavedVersion`, written into the live document as a new version | editor and above | COL-06 |
| `GET /api/templates` | → `{ templates: TemplateSummary[] }` (§11.5) | any | ONB-02 |
| `GET /api/me/onboarding`; `PATCH /api/me/onboarding` | `{ tour?, tourStep?, completeStep?, welcomed?, dismissChecklist? }` → `OnboardingState` for the active workspace; a guest reads a fixed state and a write → `403 E_FORBIDDEN_ROLE` | any | ONB-07 |

Existing routes keep their shapes. They resolve projects through `requireProject`, and lists and template copies use the active workspace.

### 11.3 Collaboration protocol

- **Document name:** `project:<projectId>`, checked against the GD-11 pattern before authentication completes.
- **Transport:** the Hocuspocus 4 protocol over a same-origin WebSocket (`wss://<site>/api/collab`). The session cookie authenticates the upgrade, the Origin header must match the site, and viewers are read-only. Close codes: 4401 not authenticated or another workspace, 4403 role lost, 4413 message over 1 MB.
- **Shared document:** the keys in the [Collaboration design](./modules/16-real-time-collaboration.md#shared-document) (`nodes`, `edges`, `layout`, `workload`, `constraints`, `settings`, `meta`, `inputOrigins`).
- **Pure functions** in `core/collab`:

```ts
toArchitectureDoc(ydoc: Y.Doc): { doc: ArchitectureDoc; issues: Issue[] };   // sorted by ID; never throws
applyDocToY(ydoc: Y.Doc, doc: ArchitectureDoc, origin: CollabOrigin): void;  // the smallest diff, in one transaction
repair(ydoc: Y.Doc): RepairNotice[];                                       // removes dangling edges; reports limits, never truncates
type CollabOrigin = `user:${string}` | `ai:${string}` | `restore:${string}` | 'system:load' | 'system:repair';
type RepairNotice = { removedEdgeIds: string[]; causedBy: string | null };
```

- **Server to client messages** (Hocuspocus stateless messages):

```ts
type CollabMessage =
  | { type: 'head'; versionId: string; state: 'invalid' | 'pending' | 'verified'; runId: string | null;
      resultHash: string | null; authorIds: string[] }
  | ({ type: 'repair' } & RepairNotice)
  | { type: 'applied'; jobId: string; versionId: string; by: string };
```

- **Presence (awareness):** `PresenceState = { user: { id: string; name: string; colour: string }; cursor: { x: number; y: number } | null; selection: { nodeIds: string[]; edgeIds: string[] }; editing: { nodeId: string; field: string } | null }`, at most 2 KB; unknown fields are dropped and names are sanitised as labels (§2).
- **Versions:** `graph_versions.author_ids` lists who changed the document since the previous version, and `SavedVersion` adds `authorIds`. Shared edits keep the origin `user`.
- **Server port:** `CollabDocs.applyVersion(projectId: string, doc: ArchitectureDoc, origin: CollabOrigin): Promise<{ versionId: string }>`, used by apply and restore.

### 11.4 Planned tables

These tables join the §9 DDL with their migrations, and each of those PRs raises `TABLE_COUNT` in `database/test/contract-ddl.test.ts` (28 today, after `0002_tenancy` added `workspaces`, `memberships`, `invitations`, `audit_events`, `platform_settings` and `workspace_settings`) by the tables it adds. This block is a review copy only: contract check 13 reads the first SQL block of §9, never this one.

```sql
CREATE TABLE workspaces (
  id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('standard','demo')),
  llm_quota_micro_usd bigint, created_by text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE users (
  id text PRIMARY KEY, email text NOT NULL, name text NOT NULL, password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), last_login_at timestamptz, disabled_at timestamptz);
CREATE UNIQUE INDEX users_email ON users (lower(email));
CREATE TABLE memberships (
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id), user_id text NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (workspace_id, user_id));
CREATE TABLE sessions (
  id text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('user','guest')), user_id text REFERENCES users(id),
  workspace_id text NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, revoked_at timestamptz, CHECK (kind = 'guest' OR user_id IS NOT NULL));
CREATE TABLE invitations (
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id),
  role text NOT NULL CHECK (role IN ('owner','admin','editor','viewer')), token_hash text NOT NULL UNIQUE, email text,
  project_id text REFERENCES projects(id), created_by text NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL,
  accepted_by text REFERENCES users(id), accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE audit_events (
  id text PRIMARY KEY, workspace_id text REFERENCES workspaces(id), actor_user_id text, action text NOT NULL,
  target_type text NOT NULL, target_id text, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE collab_documents (
  project_id text PRIMARY KEY REFERENCES projects(id), state bytea NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE onboarding_progress (
  user_id text NOT NULL REFERENCES users(id), workspace_id text NOT NULL REFERENCES workspaces(id), state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, workspace_id));

-- existing tables
ALTER TABLE projects ADD COLUMN workspace_id text REFERENCES workspaces(id);   -- backfilled from access_scope (IAM-02)
ALTER TABLE projects ADD COLUMN is_template boolean NOT NULL DEFAULT false;     -- seeded samples: workspace_id stays NULL
ALTER TABLE projects ADD CONSTRAINT projects_owner CHECK (is_template OR workspace_id IS NOT NULL);
ALTER TABLE graph_versions ADD COLUMN author_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE budget_ledger ADD COLUMN workspace_id text REFERENCES workspaces(id);

-- row-level security (IAM-06); the application role owns no table and has no BYPASSRLS
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON projects
  USING (is_template OR workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
ALTER TABLE graph_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON graph_versions
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = graph_versions.project_id))           -- projects' own policy applies here
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = graph_versions.project_id AND NOT p.is_template)
              OR current_setting('app.system', true) = 'on');                                -- templates stay read-only
-- the same project policy on requirement_revisions, engine_runs, scenario_sets, jobs, proposals, search_records,
-- replay_recordings, advisor_threads, reports, findings, trace_spans, llm_cache, llm_prompts and collab_documents;
-- job_events, candidate_evals and advisor_messages check through their job or thread
```

### 11.5 Onboarding types

```ts
type StepId = 'add_component' | 'connect' | 'set_workload' | 'verified_result' | 'run_surge' | 'ask_advisor' | 'invite' | 'export';
type OnboardingState = {
  tour: 'not_started' | 'in_progress' | 'completed' | 'dismissed'; tourStep: number;
  steps: Record<StepId, string | null>;          // ISO time of completion, set once
  welcomedAt: string | null; checklistDismissedAt: string | null };
type TemplateSummary = { id: 'I1' | 'B3' | 'B4' | 'B5' | 'B6' | 'B10-01'; name: string; purpose: string; tags: string[];
                         componentCount: number; workloadHeadline: string };
```

### 11.6 Errors and IDs

| Code | HTTP | When |
|---|---|---|
| `E_INVALID_CREDENTIALS` | 401 | A wrong email or password, with one message for both |
| `E_EMAIL_TAKEN` | 409 | Sign-up with an email that already has an account |
| `E_WEAK_PASSWORD` | 422 | A password outside 10–128 code points, or equal to the email |
| `E_INVITE_INVALID` | 404 | An unknown, expired, used or revoked invitation |
| `E_FORBIDDEN_ROLE` | 403 | The caller's role does not allow the action |
| `E_LAST_OWNER` | 409 | Removing or demoting a workspace's last owner |
| `E_DEFAULT_WORKSPACE` | 409 | Deleting the default workspace created at sign-up (D-51) |
| `E_WORKSPACE_QUOTA` | 429 | A reservation would exceed the workspace's LLM quota |

New ID prefixes for GD-11: `usr_` user, `wsp_` workspace, `mbr_` membership, `inv_` invitation, `ses_` session and `aud_` audit event. An invitation token is 32 random bytes in base64url; only its SHA-256 is stored, and it is never an ID.

## 12. Proposed contracts: platform milestone M1

**Status: proposed (D-34–D-43, [PLATFORM-ARCHITECTURE.md](../PLATFORM-ARCHITECTURE.md)).** Nothing here is frozen or built. Each part becomes a contract PR in its module (the Module column in §12.1) in the [extended release](./ROADMAP.md#extended-release), with fixtures, like every other contract change (§1). Like §11.4, the DDL in §12.4 is a review copy: contract check 13 reads only the first SQL block of §9. Each table joins §9 with its migration, and that migration raises `TABLE_COUNT` in `database/test/schema-contract.test.ts`.

### 12.1 Entity catalogue

These are candidate entities, not a list of tables. Several map to columns on existing tables.

| Entity | Physical mapping | Tenant scope | Status | Module |
|---|---|---|---|---|
| User | `users` + `platform_role`, `email_verified_at`, `deleted_at` (email and password nullable once deleted) | Platform | Planned (§11.4); extensions proposed | 06, 07 |
| Session | `sessions` (§11.4) | Platform, one active workspace | Planned | 06 |
| Account token | `account_tokens`: password reset, email verification, email change | Platform | Proposed | 06 |
| Tenant | `workspaces` + `status`, `status_reason`, `status_changed_at`, `purge_after`, `purge_started_at`; after a purge the row stays as a tombstone (`purged`) | Itself | Planned; extensions proposed | 06, 07 |
| Tenant membership | `memberships` (§11.4) | Workspace | Planned | 06 |
| Invitation | `invitations` (§11.4) | Workspace | Planned | 06 |
| Role and permission | `memberships.role`, `users.platform_role`; the permissions are code ([matrix](../PLATFORM-ARCHITECTURE.md#32-permission-matrix)), not tables | — | Planned and proposed | 06, 07 |
| Project | `projects` + `requirement_owner_id` | Workspace | Existing; extension proposed | 04, 14 |
| Requirement | `requirement_revisions` + `content`, `author_id`, `change_note`, `agreed_at`, `agreed_by` | Project | Existing; extensions proposed | 14 |
| Requirement question | `requirement_questions` | Project | Proposed | 14 |
| Architecture version | `graph_versions` (+ origins `ai_approach`, `community_copy`); `collab_documents` (§11.4) | Project | Existing and planned | 04, 16 |
| Approval | `architecture_approvals` | Project | Proposed | 14 |
| Architecture approach | `approach_sets`, `approaches` → `proposals` | Project | Proposed | 13 |
| AI conversation | `advisor_threads` (+ `created_by`, `title`), `advisor_messages` | Project | Planned; extensions proposed | 11, 14 |
| Generation session | `jobs` (+ `workspace_id`, `created_by`, `retry_of`, `not_before`, `deferred_ms`; new kind `approaches`), `job_events`; `proposals` (+ `approach_position`) | Project | Planned; extensions proposed | 01, 08, 13 |
| Discussion | `discussion_threads`, `discussion_comments` | Project | Proposed | 14 |
| Review | `review_requests`, `review_responses` | Project | Proposed | 14 |
| Simulation | `engine_runs`, `scenario_sets`, `search_records`, `candidate_evals` | Project | Planned | 03, 12 |
| Community post | `community_posts`, `community_reports` | None: cross-workspace copies | Proposed | 17 |
| Platform configuration | `platform_settings` | Platform | Proposed | 07 |
| Workspace configuration | `workspace_settings` (settings, plus quota overrides set by platform admins) | Workspace | Proposed | 07 |
| Usage | `usage_counters` (per workspace, metric and day) | Workspace | Proposed | 07 |
| Audit record | `audit_events` (§11.4; platform rows have `workspace_id` null) | Workspace or platform | Planned | 06, 07 |
| Operational state | `worker_heartbeats`, `provider_slots`, `provider_buckets` | None (no tenant content) | Proposed | 01 |
| Admin metadata | Views `admin_workspace_summary`, `admin_user_summary`, `admin_job_summary`: metadata columns only, the only cross-workspace read path for admin routes | None; no content columns | Proposed | 01, 07 |
| AI provider key | `provider_credentials` (the endpoint, the sealed key, its last four characters and status); `workspaces.ai_provider`; `jobs.key_source` and `credential_id`; `budget_ledger.credential_id` and key class `workspace` | Workspace | Proposed | 09 |

### 12.2 Entity relationships

The diagram is in [PLATFORM §5](../PLATFORM-ARCHITECTURE.md#5-users-workspaces-and-projects). Cardinalities:

- **User and workspace:** many-to-many through memberships, one role each. A user has at most one platform role.
- **Workspace:** has 0..n projects, 0..1 settings row and 0..n usage counters. It has at most one AI provider key per provider and exactly one active provider choice; every job pins the key it uses, or the platform key.
- **Project:** has 1..n requirement revisions and 0..n versions (one head). It also has 0..n approach sets, threads, review requests and approvals; at most one approval is `current`.
- **Requirement revision:** has 0..n questions. Every approach set and approval pins exactly one revision.
- **Approach set:** has 1–3 approaches. Each produced or template approach has one proposal and one check run. Applying it creates a version whose job and approach are recorded.
- **Community post:** a copy of one version, with references kept as plain IDs. It has 0..n reports.

### 12.3 Types

```ts
type PlatformRole = 'none' | 'admin';
type MeV2 = Me & { platformRole: PlatformRole; emailVerified: boolean };        // Me from §11.1
type WorkspaceStatus = 'active' | 'suspended' | 'deleting' | 'purged';   // purged = the tombstone left by tenant_purge

// Settings: one Zod schema per key in core/domain, with the code default and the code bounds
type SettingValue = boolean | number | string | string[] | Record<string, unknown>;
type EffectiveSettings = { values: Record<string, SettingValue>;                   // after resolution (PLATFORM §13.2)
                           source: Record<string, 'code' | 'platform' | 'workspace' | 'override'>;
                           bounds: Record<string, { min?: number; max?: number; allowed?: string[] }> };
type UsageMetric = 'members' | 'projects' | 'ai_jobs' | 'approach_sets' | 'llm_cost_micro_usd' | 'community_posts';
type UsageLine = { metric: UsageMetric; used: number; limit: number | null; period: 'day' | 'total'; resetsAt: string | null };

type RequirementSection = 'overview' | 'functional' | 'workload' | 'constraints' | 'assumptions';
type RequirementContent = { sections: Partial<Record<RequirementSection, string>> };  // plain text, at most 8,000 characters each
type RequirementRevisionV2 = ConfirmedRequirement & { content: RequirementContent; authorId: string | null;   // §3 [GD-22]
                             changeNote: string | null; agreedAt: string | null; agreedBy: string | null };
type RequirementQuestion = { id: string; rev: number; source: 'ai' | 'user'; kind: 'blocking' | 'assumption' | 'informational';
                             pointer: string | null; question: string; options: string[] | null;
                             status: 'open' | 'answered' | 'assumed' | 'dismissed'; answer: unknown; answeredRev: number | null };

type ReviewSubject = { kind: 'requirement'; rev: number } | { kind: 'approach_set'; id: string } | { kind: 'version'; id: string };
type ReviewRequest = { id: string; subject: ReviewSubject; requestedBy: string; reviewerIds: string[]; note: string | null;
                       status: 'open' | 'completed' | 'cancelled';
                       responses: { reviewerId: string; verdict: 'reviewed' | 'changes_requested'; at: string }[] };
type ThreadAnchor = { kind: 'project' } | { kind: 'requirement'; rev: number } | { kind: 'approach_set' | 'approach' | 'version' | 'review'; id: string };
type DiscussionThread = { id: string; anchor: ThreadAnchor; title: string | null; status: 'open' | 'resolved'; createdBy: string; commentCount: number };
type DiscussionComment = { id: string; threadId: string; authorId: string; body: string;    // plain text, 1–4,000 characters
                           createdAt: string; editedAt: string | null; deleted: boolean };
type ApprovalEvidence = { runId: string; coverage: 'met' | 'gaps' | 'not_assessed'; mandatoryGaps: number;   // G4 for this exact version and revision
                          checklist: Record<'high' | 'medium' | 'low', number> };                           // G5 counts
type ArchitectureApproval = { id: string; versionId: string; requirementRev: number; approachId: string | null; approvedBy: string;
                              note: string | null; withExceptions: boolean; evidence: ApprovalEvidence;
                              status: 'current' | 'superseded' | 'revoked'; createdAt: string; endedAt: string | null };

type PatternSet = { id: string; patternIds: string[]; decisive: Record<'caching' | 'writePath' | 'compute' | 'dataStore', string> };
type Approach = { id: string; position: 1 | 2 | 3; patternSet: PatternSet; status: 'produced' | 'not_produced' | 'template';
                  proposalId: string | null; runId: string | null; reasons: Issue[] };
type MatrixDimension = 'verdict' | 'monthly_cost' | 'slowest_path_latency' | 'peak_utilisation' | 'breaks_at' | 'failure_tests'
                     | 'n_plus_1' | 'coverage_gaps' | 'checklist_findings' | 'component_count' | 'cheaper_design';
type TradeoffMatrix = { dimensions: MatrixDimension[];
                        cells: Record<string /* approachId */, Record<MatrixDimension, { claimId: string; pointer: string }>>;
                        dominated: string[]; labels: Record<string, string[]> };     // qualitative card labels, never scores
type ApproachSet = { id: string; requirementRev: number; baseVersionId: string | null; requestedCount: 1 | 2 | 3;
                     status: 'pending' | 'running' | 'waiting_for_answers' | 'succeeded' | 'degraded' | 'failed' | 'cancelled';
                     jobId: string;   // the current job: a continue job replaces a job that ended Blocked
                     approaches: Approach[]; matrix: TradeoffMatrix | null;
                     comparison: Comparison | null };   // the §9.7 compare over the produced approaches: recommendation or noFit

type CommunityPostSummary = { id: string; title: string; summary: string; tags: string[]; families: string[];
                              headline: { verdict: string; costMicroUsd: number | null; pricing: 'priced' | 'partial' | 'unavailable';
                                          slowestPathMs: number | null;
                                          engineVersion: string; catalogVersion: string; pricingSnapshotId: string };
                              workspaceName: string; publishedAt: string };
type CommunityPost = CommunityPostSummary & { snapshot: ArchitectureDoc; snapshotHash: string;
                     extras: { requirementOverview?: string;
                               decisionReport?: { title: string; sections: { heading: string; text: string }[] } } };
                     // a text projection: claims rendered as values, no internal IDs, links or evidence pointers
type CommunityReport = { id: string; postId: string; reason: 'spam' | 'inappropriate' | 'sensitive' | 'other'; note: string | null;
                         status: 'open' | 'actioned' | 'dismissed' };

// Built under D-50 (2026-12-26) in core/domain/src/schemas/providers.ts, without `endpoint` (the provider type picks it),
// with `efforts` on ProviderKeySummary and `mode`, `efforts`, `canManage` on AiProviderState; the routes below are built
// with PUT …/keys/:provider taking `{ apiKey }` only and answering ProviderKeyResult { key, check, state }.
type AiProviderId = 'crest' | 'openai';
type AiProviderChoice = 'platform' | AiProviderId;
type ProviderKeySummary = { id: string; provider: AiProviderId; endpoint: string; last4: string;   // owners and admins only
                            status: 'valid' | 'invalid'; checkedAt: string; createdBy: string; updatedAt: string;
                            lastUsedAt: string | null };       // never the key, its ciphertext or any model data
type AiProviderState = { active: AiProviderChoice; aiAvailable: boolean;   // every member sees these two
                         platformKeyEnabled?: boolean;                     // owners and admins also see the rest
                         providers?: { provider: AiProviderId; offered: boolean; key: ProviderKeySummary | null }[] };
// Jobs gain keySource: 'platform' | 'workspace' and provider: AiProviderId in their API shape; never the credential's secret.

// Job events (§6) gain queue { position, etaSeconds, reason?: 'provider_wait', notBefore?: string } while a job waits or is deferred.
// A job with blocking questions ends Blocked with reason 'waiting_for_answers' (terminal, as in A§7.4); answering creates one continue
// job (input.resumeOf) pinned to the new revision. Provider waits are deferrals: the job returns to Queued with not_before, keeps its
// checkpoints and consumes no attempt; deferrals total at most 10 minutes, then the job fails with E_GATEWAY_UNAVAILABLE.
// An approaches job publishes each approach as partial_result { approachId } and the matrix in result.
```

### 12.4 Proposed tables

```sql
-- extensions of planned (§11.4) and existing (§9) tables
ALTER TABLE users ADD COLUMN platform_role text NOT NULL DEFAULT 'none' CHECK (platform_role IN ('none','admin'));
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN deleted_at timestamptz;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_live CHECK (deleted_at IS NOT NULL OR (email IS NOT NULL AND password_hash IS NOT NULL));
ALTER TABLE workspaces ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleting','purged'));
ALTER TABLE workspaces ADD COLUMN status_reason text, ADD COLUMN status_changed_at timestamptz, ADD COLUMN purge_after timestamptz,
  ADD COLUMN purge_started_at timestamptz;     -- set under the row lock that restore also takes; the row survives as a tombstone
ALTER TABLE projects ADD COLUMN requirement_owner_id text REFERENCES users(id);
ALTER TABLE requirement_revisions ADD COLUMN content jsonb NOT NULL DEFAULT '{}', ADD COLUMN author_id text REFERENCES users(id),
  ADD COLUMN change_note text, ADD COLUMN agreed_at timestamptz, ADD COLUMN agreed_by text REFERENCES users(id);
ALTER TABLE graph_versions DROP CONSTRAINT graph_versions_origin_check;
ALTER TABLE graph_versions ADD CONSTRAINT graph_versions_origin_check CHECK (origin IN
  ('user','ai_draft','reference_template','ai_architect','reviewer_fix','import','ai_approach','community_copy'));
ALTER TABLE advisor_threads ADD COLUMN created_by text REFERENCES users(id), ADD COLUMN title text;
ALTER TABLE jobs ADD COLUMN workspace_id text REFERENCES workspaces(id), ADD COLUMN created_by text REFERENCES users(id),
  ADD COLUMN retry_of text REFERENCES jobs(id), ADD COLUMN not_before timestamptz,   -- provider deferral (OPS-03)
  ADD COLUMN deferred_ms integer NOT NULL DEFAULT 0 CHECK (deferred_ms >= 0);
CREATE INDEX jobs_dispatch ON jobs (workspace_id, created_at) WHERE dispatched_at IS NULL;   -- fair dispatch (OPS-02)
-- one approaches job holds one proposal per approach position; every other job keeps exactly one proposal
ALTER TABLE proposals ADD COLUMN approach_position smallint CHECK (approach_position BETWEEN 1 AND 3);
ALTER TABLE proposals DROP CONSTRAINT proposals_job_id_key;
CREATE UNIQUE INDEX proposals_one_per_job ON proposals (job_id) WHERE approach_position IS NULL;
CREATE UNIQUE INDEX proposals_one_per_position ON proposals (job_id, approach_position) WHERE approach_position IS NOT NULL;
ALTER TABLE proposals DROP CONSTRAINT proposals_version_origin_check;
ALTER TABLE proposals ADD CONSTRAINT proposals_version_origin_check CHECK (version_origin IN
  ('ai_draft','reference_template','ai_architect','reviewer_fix','ai_approach'));
-- same-project composite keys: a row can only reference rows of its own project
ALTER TABLE graph_versions ADD CONSTRAINT graph_versions_project_key UNIQUE (project_id, id);
ALTER TABLE jobs ADD CONSTRAINT jobs_project_key UNIQUE (project_id, id);
ALTER TABLE proposals ADD CONSTRAINT proposals_project_key UNIQUE (project_id, id);
-- workspace AI provider keys (D-44): the active choice, the key each job pins, and ledger rows on workspace keys
ALTER TABLE workspaces ADD COLUMN ai_provider text NOT NULL DEFAULT 'platform' CHECK (ai_provider IN ('platform','crest','openai'));
ALTER TABLE jobs ADD COLUMN key_source text NOT NULL DEFAULT 'platform' CHECK (key_source IN ('platform','workspace')),
  ADD COLUMN credential_id text,      -- plain text, no foreign key: removing a key is never blocked and never falls back
  ADD CONSTRAINT jobs_key_source CHECK ((key_source = 'workspace') = (credential_id IS NOT NULL));
ALTER TABLE budget_ledger ADD COLUMN credential_id text;
ALTER TABLE budget_ledger DROP CONSTRAINT budget_ledger_key_class_check;
ALTER TABLE budget_ledger ADD CONSTRAINT budget_ledger_key_class_check CHECK (key_class IN ('main','demo','workspace'));
ALTER TABLE budget_ledger ADD CONSTRAINT budget_ledger_workspace_key CHECK ((key_class = 'workspace') = (credential_id IS NOT NULL));

-- accounts and configuration
CREATE TABLE account_tokens (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id),
  purpose text NOT NULL CHECK (purpose IN ('password_reset','email_verify','email_change')),
  token_hash text NOT NULL UNIQUE, new_email text, expires_at timestamptz NOT NULL, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK ((purpose = 'email_change') = (new_email IS NOT NULL)));
CREATE TABLE platform_settings (
  key text PRIMARY KEY, value jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
  updated_by text REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE workspace_settings (
  workspace_id text PRIMARY KEY REFERENCES workspaces(id), settings jsonb NOT NULL DEFAULT '{}',
  overrides jsonb NOT NULL DEFAULT '{}',                                  -- quota overrides, platform admins only
  version integer NOT NULL DEFAULT 1, updated_by text REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE usage_counters (
  workspace_id text NOT NULL REFERENCES workspaces(id), metric text NOT NULL, period_start date NOT NULL,
  value bigint NOT NULL DEFAULT 0 CHECK (value >= 0), PRIMARY KEY (workspace_id, metric, period_start));
CREATE TABLE provider_credentials (       -- AES-256-GCM; associated data = workspace ID + credential ID + endpoint
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id),
  provider text NOT NULL CHECK (provider IN ('crest','openai')),
  endpoint text NOT NULL CHECK (endpoint LIKE 'https://%' AND char_length(endpoint) <= 512),   -- confidential; never logged
  ciphertext bytea NOT NULL,                         -- sealed key with its 16-byte tag; read only by the call path
  nonce bytea NOT NULL CHECK (octet_length(nonce) = 12), kek_id text NOT NULL,   -- PROVIDER_KEYS_KEK_ID at sealing
  last4 text NOT NULL CHECK (char_length(last4) = 4),
  status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','invalid')),
  checked_at timestamptz NOT NULL,
  created_by text NOT NULL REFERENCES users(id), updated_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz,
  UNIQUE (workspace_id, provider));

-- requirements and design review
CREATE TABLE requirement_questions (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), requirement_rev integer NOT NULL,
  source text NOT NULL CHECK (source IN ('ai','user')), kind text NOT NULL CHECK (kind IN ('blocking','assumption','informational')),
  pointer text, question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 1000), options jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','assumed','dismissed')),
  answer jsonb, answered_rev integer, job_id text, created_by text REFERENCES users(id),
  resolved_by text REFERENCES users(id), resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, requirement_rev) REFERENCES requirement_revisions(project_id, rev),
  FOREIGN KEY (project_id, job_id) REFERENCES jobs(project_id, id));
CREATE INDEX requirement_questions_open ON requirement_questions (project_id) WHERE status = 'open';
CREATE TABLE review_requests (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id),
  subject_kind text NOT NULL CHECK (subject_kind IN ('requirement','approach_set','version')), subject_id text NOT NULL,
  requested_by text NOT NULL REFERENCES users(id),
  reviewer_ids text[] NOT NULL CHECK (cardinality(reviewer_ids) BETWEEN 1 AND 10), note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz, UNIQUE (project_id, id));
-- subject_id and discussion anchor_id are polymorphic: the route validates them in the same transaction (same project)
CREATE INDEX review_requests_reviewers ON review_requests USING gin (reviewer_ids) WHERE status = 'open';
CREATE TABLE discussion_threads (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id),
  anchor_kind text NOT NULL CHECK (anchor_kind IN ('project','requirement','approach_set','approach','version','review')),
  anchor_id text, title text, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_by text NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  CHECK ((anchor_kind = 'project') = (anchor_id IS NULL)), UNIQUE (project_id, id));
CREATE TABLE discussion_comments (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), thread_id text NOT NULL,
  author_id text NOT NULL REFERENCES users(id), body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(), edited_at timestamptz, deleted_at timestamptz, UNIQUE (project_id, id),
  FOREIGN KEY (project_id, thread_id) REFERENCES discussion_threads(project_id, id));
CREATE INDEX discussion_comments_thread ON discussion_comments (thread_id, created_at);
CREATE TABLE review_responses (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), review_id text NOT NULL,
  reviewer_id text NOT NULL REFERENCES users(id), verdict text NOT NULL CHECK (verdict IN ('reviewed','changes_requested')),
  comment_id text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (review_id, reviewer_id),
  FOREIGN KEY (project_id, review_id) REFERENCES review_requests(project_id, id),
  FOREIGN KEY (project_id, comment_id) REFERENCES discussion_comments(project_id, id));

-- approaches and approvals
CREATE TABLE approach_sets (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), requirement_rev integer NOT NULL,
  base_version_id text, requested_by text NOT NULL REFERENCES users(id), job_id text,   -- the current job (a continue job replaces it)
  requested_count smallint NOT NULL CHECK (requested_count BETWEEN 1 AND 3), pattern_sets jsonb NOT NULL DEFAULT '[]',
  matrix jsonb, recommendation jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','running','waiting_for_answers','succeeded','degraded','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, UNIQUE (project_id, id),
  FOREIGN KEY (project_id, requirement_rev) REFERENCES requirement_revisions(project_id, rev),
  FOREIGN KEY (project_id, base_version_id) REFERENCES graph_versions(project_id, id),
  FOREIGN KEY (project_id, job_id) REFERENCES jobs(project_id, id));
CREATE TABLE approaches (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), set_id text NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 3), pattern_set jsonb NOT NULL, proposal_id text,
  run_id text, status text NOT NULL CHECK (status IN ('produced','not_produced','template')), reasons jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (set_id, position), UNIQUE (project_id, id),
  FOREIGN KEY (project_id, set_id) REFERENCES approach_sets(project_id, id),
  FOREIGN KEY (project_id, proposal_id) REFERENCES proposals(project_id, id));
CREATE TABLE architecture_approvals (
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), version_id text NOT NULL,
  requirement_rev integer NOT NULL, approach_id text, approved_by text NOT NULL REFERENCES users(id),
  note text, with_exceptions boolean NOT NULL DEFAULT false, evidence jsonb NOT NULL,   -- ApprovalEvidence (§12.3)
  status text NOT NULL DEFAULT 'current' CHECK (status IN ('current','superseded','revoked')),
  revoked_by text REFERENCES users(id), revoke_reason text, created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  CHECK (NOT with_exceptions OR note IS NOT NULL),
  FOREIGN KEY (project_id, requirement_rev) REFERENCES requirement_revisions(project_id, rev),
  FOREIGN KEY (project_id, version_id) REFERENCES graph_versions(project_id, id),
  FOREIGN KEY (project_id, approach_id) REFERENCES approaches(project_id, id));
CREATE UNIQUE INDEX architecture_approvals_current ON architecture_approvals (project_id) WHERE status = 'current';

-- community: cross-workspace copies, no RLS; reached only through guarded routes
CREATE TABLE community_posts (
  id text PRIMARY KEY, source_workspace_id text, source_project_id text, source_version_id text,  -- plain IDs, never joined
  author_id text REFERENCES users(id), title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 5), families text[] NOT NULL DEFAULT '{}',
  snapshot jsonb NOT NULL, snapshot_hash text NOT NULL, headline jsonb NOT NULL, extras jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','unpublished','hidden')), status_reason text,
  published_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX community_posts_published ON community_posts (published_at DESC) WHERE status = 'published';
CREATE INDEX community_posts_tags ON community_posts USING gin (tags);
CREATE TABLE community_reports (
  id text PRIMARY KEY, post_id text NOT NULL REFERENCES community_posts(id), reporter_id text NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (reason IN ('spam','inappropriate','sensitive','other')), note text CHECK (char_length(note) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolved_by text REFERENCES users(id), resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX community_reports_open ON community_reports (post_id, reporter_id) WHERE status = 'open';

-- operational state (OPS); outside RLS, holds no tenant content
CREATE TABLE worker_heartbeats (
  worker_id text PRIMARY KEY, role text NOT NULL CHECK (role IN ('api','worker','all')), host text NOT NULL,
  started_at timestamptz NOT NULL, seen_at timestamptz NOT NULL);
CREATE TABLE provider_slots (                                            -- shared concurrency per provider and model
  provider text NOT NULL, model text NOT NULL, slot integer NOT NULL, lease_owner text, lease_expires_at timestamptz,
  PRIMARY KEY (provider, model, slot));
CREATE TABLE provider_buckets (                                          -- requests per minute, Retry-After pause, circuit
  provider text NOT NULL, model text NOT NULL, tokens numeric NOT NULL, refilled_at timestamptz NOT NULL,
  paused_until timestamptz, consecutive_failures integer NOT NULL DEFAULT 0, circuit_open_until timestamptz,
  PRIMARY KEY (provider, model));

-- platform administration reads only these metadata views (no content columns); withSystem stays reserved for the dispatcher,
-- sweeper, boot reclaim and the purge job (A§7.9). The views are owned by the migration role, so they see every workspace.
CREATE VIEW admin_workspace_summary AS
  SELECT w.id, w.name, w.kind, w.status, w.status_changed_at, w.purge_after, w.created_at, w.ai_provider,
         (SELECT count(*) FROM memberships m WHERE m.workspace_id = w.id) AS members,
         (SELECT count(*) FROM projects p WHERE p.workspace_id = w.id) AS projects
  FROM workspaces w;
CREATE VIEW admin_user_summary AS
  SELECT u.id, u.email, u.name, u.platform_role, u.email_verified_at, u.deleted_at, u.created_at, u.last_login_at,
         (SELECT count(*) FROM memberships m WHERE m.user_id = u.id) AS memberships
  FROM users u;
CREATE VIEW admin_job_summary AS                                   -- never inputs, results, checkpoints, prompts or raw errors
  SELECT j.id, j.workspace_id, j.kind, j.status, j.attempt, j.created_at, j.dispatched_at, j.lease_expires_at, j.not_before,
         j.deferred_ms, j.retry_of, j.error->>'code' AS error_code   -- the code only, never the message
  FROM jobs j;

-- row-level security, the same patterns as §11.4
ALTER TABLE workspace_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON workspace_settings
  USING (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
ALTER TABLE usage_counters ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON usage_counters
  USING (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
ALTER TABLE provider_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON provider_credentials
  USING (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
ALTER TABLE approach_sets ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON approach_sets
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = approach_sets.project_id))            -- projects' own policy applies here
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = approach_sets.project_id AND NOT p.is_template)
              OR current_setting('app.system', true) = 'on');
-- the same project policy on approaches, architecture_approvals, requirement_questions, review_requests,
-- review_responses, discussion_threads and discussion_comments (each row carries its project_id)
```

### 12.5 Proposed routes

Every route uses the existing error envelope (§4), Zod validation and the guards of [PLATFORM §3.5](../PLATFORM-ARCHITECTURE.md#35-authorisation-pipeline). "Member" means any role in the project's workspace. Requests that create a job, an approach set, a post or a copy accept an `Idempotency-Key` header. A disabled feature returns `404 E_FEATURE_DISABLED`, and a suspended workspace returns `403 E_WORKSPACE_SUSPENDED`. Four more rules hold for every row:

- A text field over its limit → `422 E_TEXT_LIMIT`; any other invalid input → `422 E_VALIDATION`.
- An ID from another project, even in the same workspace → `404 E_NOT_FOUND`, as for an ID outside the caller's scope ([PLATFORM §4.4](../PLATFORM-ARCHITECTURE.md#44-isolation)).
- Idempotency follows [§5.8](#58-jobs): the same key with the same inputs returns the existing resource (`200`); the same key with different inputs → `409 E_IDEMPOTENCY_CONFLICT`.
- A route that starts an AI job (drafts, Advisor questions, approach sets, reports, Architect and review jobs) → `409 E_PROVIDER_KEY_REQUIRED` when the workspace has no usable AI provider ([PLATFORM §13.5](../PLATFORM-ARCHITECTURE.md#135-workspace-ai-provider-keys-d-44)).

These are not repeated per row.

**Accounts (17).** Sign-up, sign-in, sign-out and `me` are planned in §11.2. The session list and admin reset links are IAM-09.

| Route | Purpose | Access and scope | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `POST /api/auth/recovery` | Start password recovery | Public; 5 per hour per IP and per email | `{ email }` → `202 { message }`, the same whether or not the account exists | Email syntax · `429 E_RATE_LIMITED` | Sync; email as a system job |
| `POST /api/auth/reset` | Set a new password from a recovery link | Public (token) | `{ token, newPassword }` → `204`; every session revoked | `400 E_TOKEN_INVALID` (unknown, expired or used), `422 E_WEAK_PASSWORD` | Sync |
| `POST /api/auth/verify-email` | Confirm an email address | Public (token) | `{ token }` → `204` | `400 E_TOKEN_INVALID` | Sync |
| `POST /api/me/email-verification` | Resend the verification link | User; 3 per hour | → `202` | `429 E_RATE_LIMITED` | Sync; email job |
| `PATCH /api/me` | Change display name | User | `{ name }` → `200 MeV2` | 1–80 characters, plain text · `422 E_VALIDATION` | Sync |
| `POST /api/me/password` | Change password | User | `{ currentPassword, newPassword }` → `204`; other sessions revoked | `401 E_INVALID_CREDENTIALS`, `422 E_WEAK_PASSWORD` | Sync |
| `POST /api/me/email` | Start an email change | User | `{ password, newEmail }` → `202`; a link to the new address, a notice to the old | `401 E_INVALID_CREDENTIALS`, `409 E_EMAIL_TAKEN` | Sync; email job |
| `POST /api/me/email/confirm` | Finish an email change | Public (token) | `{ token }` → `204` | `400 E_TOKEN_INVALID`, `409 E_EMAIL_TAKEN` | Sync |
| `GET /api/me/export` | Export my data | User | → `200` JSON: profile, memberships, authored comments | — | Sync |
| `DELETE /api/me` | Delete my account | User | `{ password }` → `204` | `401 E_INVALID_CREDENTIALS`, `409 E_LAST_OWNER` (transfer ownership first) | Sync |

**Workspace settings and usage (16).** Creating, renaming and switching workspaces, members and invitations are planned in §11.2.

| Route | Purpose | Access and scope | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `GET /api/workspaces/:id/settings` | Effective settings | Member (read) | → `200 EffectiveSettings` | `404 E_NOT_FOUND` for another workspace | Sync |
| `PATCH /api/workspaces/:id/settings` | Change workspace settings | Owner or admin | `{ patch, reason? }` → `200 EffectiveSettings` | Workspace-tier keys only, within bounds · `403 E_FORBIDDEN_ROLE`, `422 E_SETTING_INVALID` | Sync; cache invalidated |
| `GET /api/workspaces/:id/usage` | Usage against limits | Member | → `200 { lines: UsageLine[] }` | — | Sync |
| `DELETE /api/workspaces/:id` | Delete the workspace (**built**, D-51) | Owner | `{ confirmName }` → `202 { status: 'deleting', purgeAfter }` | The name must match · `422 E_VALIDATION`; not an owner · `403`; the default (sign-up) workspace · `409 E_DEFAULT_WORKSPACE`; the Judges workspace · `403` | Sync; purge job after the grace period (not built) |

**AI provider keys (22).** Keys are write-only: no response ever contains a key, its ciphertext or any model data. A key is bound to its endpoint, so changing the endpoint needs the key again. `:provider` is the provider type, `crest` or `openai`; a type this deployment does not offer → `404 E_FEATURE_DISABLED`.

| Route | Purpose | Access and scope | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `GET /api/workspaces/:id/ai-provider` | The active provider and whether AI is available; owners and admins also get each offered provider and its key summary | Member | → `200 AiProviderState` | — | Sync |
| `PUT /api/workspaces/:id/ai-provider/keys/:provider` | Add or replace the workspace's endpoint and key, after a live check | Owner or admin | `{ endpoint, apiKey }` → `200 ProviderKeySummary` | Key: 20–512 printable characters, no spaces · `422 E_VALIDATION`. Endpoint: the rules of [PLATFORM §13.5](../PLATFORM-ARCHITECTURE.md#135-workspace-ai-provider-keys-d-44) (HTTPS on 443, a public host name, no credentials, query or fragment, `ai.endpointAllowlist`) · `422 E_ENDPOINT_NOT_ALLOWED`. Rejected, or the internal models unavailable · `422 E_PROVIDER_KEY_INVALID` (`details.reason`); `503 E_PROVIDER_UNREACHABLE`; `limits.providerKeyChecksPer10Min` · `429 E_RATE_LIMITED`. A failed check stores nothing | Sync; the check waits up to 10 s |
| `POST /api/workspaces/:id/ai-provider/keys/:provider/check` | Check the stored key again | Owner or admin | → `200 ProviderKeySummary`, with status `valid` or `invalid` | No key · `404 E_NOT_FOUND`; `503 E_PROVIDER_UNREACHABLE`; the same check limit | Sync |
| `DELETE /api/workspaces/:id/ai-provider/keys/:provider` | Remove the key, destroying it | Owner or admin | → `204` | Jobs that pinned it stop at their next call with `E_PROVIDER_KEY_REVOKED`; the active choice does not change | Sync |
| `PUT /api/workspaces/:id/ai-provider` | Choose the active provider | Owner or admin | `{ active: 'platform' \| 'crest' \| 'openai' }` → `200 AiProviderState` | `platform` needs `ai.platformKey.enabled`; a provider needs a `valid` key · `409 E_PROVIDER_KEY_REQUIRED` | Sync; applies to jobs created afterwards |

**Platform administration (16, 18, 21).** All need `platform_role = 'admin'` (anyone else: `403 E_FORBIDDEN_ROLE`), return workspace metadata only, and write an audit event for every change.

| Route | Purpose | Request → response | Validation and errors | Mode |
|---|---|---|---|---|
| `GET /api/admin/workspaces` | List and search workspaces (through `admin_workspace_summary`) | `?query&status&cursor` → `200 { items: [{ id, name, status, members, projects, createdAt, usageToday }] }` | — | Sync |
| `POST /api/admin/workspaces` | Create a workspace for a named owner | `{ name, ownerEmail }` → `201 { workspace, invitationUrl }` | Name 1–80 · `422 E_VALIDATION` | Sync |
| `POST /api/admin/workspaces/:id/suspend`, `/reactivate` | Suspend or reactivate | `{ reason }` → `200` | `409 E_JOB_STATE` from the wrong status | Sync; sessions lose the workspace, live rooms and streams close, queued and running jobs are cancelled |
| `DELETE /api/admin/workspaces/:id`, `POST …/restore` | Schedule deletion, or restore within the grace period | `{ reason }` → `202` or `200` | Restore and purge lock the workspace row; restore after `purge_started_at` → `409 E_JOB_STATE` | Sync; purge job |
| `PUT /api/admin/workspaces/:id/overrides` | Quota overrides | `{ overrides }` → `200` | Within platform bounds · `422 E_SETTING_INVALID` | Sync |
| `GET`, `PATCH /api/admin/settings` | Read or change platform settings | `{ patch, reason }` → `200 EffectiveSettings` | Schema and bounds; `ai.routes` only to listed, rated models · `422 E_SETTING_INVALID` | Sync |
| `GET /api/admin/users`, `PUT /api/admin/users/:id/platform-role` | Find users; grant or remove the platform role | `{ role, reason }` → `200` | `409 E_LAST_PLATFORM_ADMIN` | Sync |
| `GET /api/admin/audit` | Audit trail | `?workspaceId&actor&action&cursor` → `200` | — | Sync |
| `POST /api/admin/users/:id/reset-link` | Issue a single-use password reset link (`auth.recovery = admin_link`) after verifying the person out of band | `{ reason }` → `201 { url }`, shown once | Audited; workspace owners and admins cannot call it | Sync |
| `GET /api/admin/jobs`, `GET /api/admin/workers` | Queue depth and age by kind and workspace; stuck and failed jobs with their error codes; live and missing workers (through `admin_job_summary` and the heartbeats) | → `200` | Never returns job inputs, results, prompts or error messages | Sync |
| `GET /api/admin/community/reports`, `POST /api/admin/community/posts/:id/hide`, `/restore` | Moderation queue | `{ reason }` → `200` | — | Sync |

Prometheus `/metrics` is served on the internal network only; Caddy does not route it (OPS-04).

**Requirements and design review (19).** All under `/api/projects/:id`, so the project's workspace is the tenant scope.

| Route | Purpose | Access | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `GET …/requirements` | Head revision, owner, agreed revision, open questions | Member | → `200` | — | Sync |
| `GET …/requirements/revisions`, `…/revisions/:rev`, `…/revisions/:rev/diff?against=` | History, one revision, section diff | Member | → `200` | — | Sync |
| `POST …/requirements/revisions` | Save a new revision | Editor+ | `{ baseRev, content, spec?, confirmed?, changeNote? }` → `201 { rev }` | `baseRev` must be the head · `409 E_STALE_REQUIREMENT`; sections at most 8,000 characters · `422 E_TEXT_LIMIT`. `confirmed: true` confirms the revision; omitted, it keeps the base revision's state | Sync |
| `POST …/requirements/revisions/:rev/agree` | Mark a revision as agreed | Requirement owner, owner or admin | → `200` | `409 E_QUESTIONS_OPEN` (blocking questions open) | Sync |
| `PUT …/requirements/owner` | Transfer requirement ownership | Owner or admin | `{ userId }` → `200` | Must be a member · `422 E_VALIDATION` | Sync |
| `GET …/questions`, `POST …/questions` | List; ask a question | Member; editor+ to ask | `{ text, kind? }` → `201 RequirementQuestion` | 1–1,000 characters | Sync |
| `POST …/questions/answers` | Answer or assume, creating one revision with the base revision's confirmed state | Editor+ | `{ baseRev, answers: [{ questionId, answer } \| { questionId, assume: true }] }` → `201 { rev }` | Open questions only · `409 E_STALE_REQUIREMENT` | Sync; resumes waiting jobs |
| `POST …/questions/:qid/dismiss` | Dismiss a question | Editor+ | `{ reason }` → `200` | Not for `blocking` (answer or assume instead) · `422 E_VALIDATION` | Sync |
| `POST …/reviews`, `GET …/reviews` | Request a review; list | Editor+ to request | `{ subject, reviewerIds, note? }` → `201 ReviewRequest` | 1–10 reviewers, all members · `422 E_VALIDATION` | Sync |
| `POST …/reviews/:rid/responses` | Respond | A named reviewer (viewers per `workspace.viewersCanComment`) | `{ verdict, comment? }` → `201` | `403 E_FORBIDDEN_ROLE` | Sync |
| `POST …/reviews/:rid/close`, `/cancel` | Close or cancel | Requester, owner or admin | → `200` | — | Sync |
| `GET /api/me/reviews` | "Needs my review" in the active workspace | User | → `200 { projectId, projectName, review: ReviewRequest }[]` | — | Sync |
| `GET /api/me/questions` | "Open questions in my projects": open questions in the active workspace's projects, blocking first | User | → `200 { projectId, projectName, question: RequirementQuestion }[]` | — | Sync |
| `GET …/threads`, `POST …/threads` | List by anchor; start a thread | Member; commenters to start | `{ anchor, title?, body }` → `201` | Body 1–4,000 characters, plain text | Sync |
| `POST …/threads/:tid/comments`; `PATCH`, `DELETE …/comments/:cid` | Comment; edit own; delete own (owner or admin: any) | Commenters | `{ body }` → `201` or `200` | `403 E_FORBIDDEN_ROLE` | Sync |
| `POST …/threads/:tid/resolve`, `/reopen` | Resolve or reopen | Editor+ | → `200` | — | Sync |
| `GET …/approvals`, `POST …/approvals` | History; approve a version | Member; approver roles to approve | `{ versionId, requirementRev, approachId?, note?, withExceptions? }` → `201 ArchitectureApproval` | The version has a canonical run · `409 E_NOT_VERIFIED`; the revision is confirmed · `422 E_VALIDATION`. The server records the G4/G5 evidence of that version against that revision; with mandatory gaps it needs `withExceptions: true` and a note · `409 E_APPROVAL_EXCEPTIONS` | Sync; supersedes the current approval |
| `POST …/approvals/:aid/revoke` | Revoke | Approver roles | `{ reason }` → `200` | — | Sync |

**Approaches and optimisation (20).** Optimisation itself is the existing `architect` job (§5.8); original-versus-optimised uses the existing compare and diff routes.

| Route | Purpose | Access | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `POST /api/projects/:id/approach-sets` | Request approaches | Editor+ | `{ requirementRev, baseVersionId?, count? }` → `202 { approachSetId, jobId }` | Confirmed revision; `count` within the effective maximum · `422 E_VALIDATION`; `429 E_QUEUE_FULL`, `E_RATE_LIMITED`, `E_USAGE_LIMIT`; `503 E_BUSY` | Async: `approaches` job, SSE at `/api/jobs/:jobId/events` |
| `GET /api/projects/:id/approach-sets`, `…/:sid` | List; one set with approaches, matrix and recommendation | Member | → `200 ApproachSet` | — | Sync |
| `POST …/approach-sets/:sid/approaches/:aid/apply` | Apply an approach as a new version | Editor+ | `{ headVersionId }` → `201 { versionId }` | Produced or template approaches; `not_produced` → `422 E_VALIDATION`. A template approach keeps the origin `reference_template` · `409 E_HEAD_CHANGED` per the apply rules (A§7.6, D-32) | Sync; one server transaction into the live document |
| `POST …/approach-sets/:sid/report` | Decision report over the approaches | Editor+ | → `202 { jobId }` | As the `report` job | Async |
| `GET /api/projects/:id/lineage` | Requirement revisions, approach sets, approaches, versions, jobs and approvals as a graph | Member | `?versionId` → `200 { nodes, edges }` | — | Sync |

**Community (21).**

| Route | Purpose | Access and scope | Request → response | Validation and errors | Mode |
|---|---|---|---|---|---|
| `POST /api/projects/:id/versions/:vid/publish` | Publish a version | Roles in `workspace.communityPublishRoles` | `{ title, summary, tags, include: { requirementOverview, decisionReportId? }, confirmNoConfidentialData: true }` → `201 { postId }`; a chosen report is stored as a text projection without internal IDs or links | Canonical run for exactly this version · `409 E_NOT_VERIFIED`; import validation and credential scan · `422 E_POST_REJECTED { reasons }`; daily limit · `429 E_USAGE_LIMIT` | Sync |
| `GET /api/community/posts` | Browse | Any signed-in user, every workspace | `?tag&family&q&cursor` → `200 { items: CommunityPostSummary[] }`, newest first | `q` at most 100 characters | Sync |
| `GET /api/community/posts/:pid` | View a post | Any signed-in user | → `200 CommunityPost` | Unpublished or hidden posts: `404`, except for the author, the source workspace's owner and admins, and platform admins | Sync |
| `PATCH /api/community/posts/:pid`, `POST …/unpublish` | Edit text or unpublish | The author or the source workspace's owner or admin (as members) | `{ title?, summary?, tags? }` → `200` | `403 E_FORBIDDEN_ROLE` | Sync |
| `POST /api/community/posts/:pid/copy` | Copy into the active workspace | Editor+ there | `{ name? }` → `201 { projectId }` | The post must be `published` in the same transaction · `404 E_NOT_FOUND`; `429 E_USAGE_LIMIT` (projects) | Sync; the canonical run follows the normal save path |
| `POST /api/community/posts/:pid/reports` | Report a post | Any signed-in user; one open report per user and post | `{ reason, note? }` → `201` | `409 E_IDEMPOTENCY_CONFLICT` for a duplicate | Sync |

### 12.6 Errors, IDs and job kinds

| Code | HTTP | When |
|---|---|---|
| `E_TOKEN_INVALID` | 400 | A recovery, verification or email-change token is unknown, expired or used |
| `E_EMAIL_NOT_VERIFIED` | 403 | An action needs a verified email (`auth.requireEmailVerification`) |
| `E_WORKSPACE_SUSPENDED` | 403 | Any workspace-scoped route of a suspended workspace |
| `E_FEATURE_DISABLED` | 404 | The feature is off for the platform or the workspace |
| `E_QUESTIONS_OPEN` | 409 | Blocking questions are open on the revision |
| `E_PROVIDER_KEY_REQUIRED` | 409 | An AI job was requested, but the workspace has no usable AI provider: the active choice has no valid key, or the platform key is off |
| `E_NOT_VERIFIED` | 409 | The version has no canonical run (approval, publishing) |
| `E_APPROVAL_EXCEPTIONS` | 409 | The version has mandatory coverage gaps against the revision; approve only with `withExceptions` and a note |
| `E_LAST_PLATFORM_ADMIN` | 409 | Removing the last platform administrator |
| `E_SETTING_INVALID` | 422 | Unknown key, wrong type, outside bounds or tier |
| `E_POST_REJECTED` | 422 | Publishing failed validation or the credential scan; `details.reasons` lists why |
| `E_PROVIDER_KEY_INVALID` | 422 | The endpoint rejected the key, or does not offer every model the internal routes use: `details.reason` is `rejected` or `models_unavailable`, with no model names. Also a job error when the provider rejects a key during a job; the key is then marked `invalid` |
| `E_ENDPOINT_NOT_ALLOWED` | 422 | The endpoint breaks the endpoint rules: not HTTPS on port 443, an IP address or a host that resolves to a non-public address, credentials, a query or a fragment in the URL, a host outside `ai.endpointAllowlist`, or a redirect in the answer. Also a job error when a saved endpoint fails the rules at call time; the provider is then marked `invalid` |
| `E_QUEUE_FULL` | 429 | The user's or workspace's active-job limit; `Retry-After` set |
| `E_USAGE_LIMIT` | 429 | A daily or total usage limit; `details` names the metric and the reset time |
| `E_BUSY` | 503 | Platform-wide queue or compute pool saturated, or a new AI job's estimated start is beyond `limits.maxQueueWaitSec`; `Retry-After` set |
| `E_PROVIDER_UNREACHABLE` | 503 | The endpoint did not answer a key check within 10 s; nothing was saved; `Retry-After` set |
| `E_PROVIDER_KEY_REVOKED` | Job error | The key the job pinned was removed; the job stops at its next call and never falls back to another key |

**New ID prefixes for GD-11.** `tok_` account token, `que_` question, `rvw_` review request, `rsp_` review response, `dsc_` discussion thread, `cmt_` comment, `apv_` approval, `aps_` approach set, `apr_` approach, `pst_` community post, `flg_` community report, `pcr_` AI provider key. Settings keys are dotted names (`limits.apiPerUserPerMin`).

**New job kinds.**

- The project job `approaches` (interactive class).
- The system queues `email` and `tenant_purge`. These are pg-boss jobs without a `jobs` row or an SSE stream ([PLATFORM §12.2](../PLATFORM-ARCHITECTURE.md#122-job-catalogue)).
- An `email` job's payload is a delivery intent (user, purpose, new address). It holds no token: the job mints the token when it sends, stores only its hash, and a retry mints a new token and cancels the old one.
