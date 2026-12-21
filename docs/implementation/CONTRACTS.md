# Contracts · shared models, API, events, interfaces and database

> **Planned freeze: Day 1 by 12:00.** This document specifies `packages/domain` v1.1.0 (Zod schemas + inferred TypeScript types): v1.0.0 was frozen as `contracts-v1`, and each later change is marked **[contract-change 1.1.0]** where it applies. Types marked **[A§11.1]** are copied from ARCHITECTURE.md §11.1; **[GD]** fills in guide-level details. [A§14.5](../ARCHITECTURE.md#delivery-scope) sets delivery scope. A change to any contract follows §1.

## 1. Freeze and change process

| Step | Rule |
|---|---|
| Freeze (D1 09:30–12:00) | E4 opens the `domain` PR from this file. E1 reviews engine/scenario/optimizer types, E2 reviews API and worker shapes, E3 reviews AI and job types, E4 reviews DB and errors. Merge = `domain@1.0.0`, tag `contracts-v1` |
| Mocks (D1 by 13:00) | E3 commits, and E1 reviews for engine correctness (capacity rebalancing, DAILY-PLAN §2), three engine fixtures: `packages/domain/fixtures/engine-result.i1.json` (a hand-built `ValidResult` for I1 from A§8.12 and A§8.12.1 with **all eight** priced lines in exact micro-USD, path witnesses and the timeline; CI asserts `total = sum(lines)`), `…/scenario-computation.surge.i1.json` (a pure `ScenarioComputation`) and `…/scenario-set.surge.i1.json` (the server record built from it). E3 also commits the `fixtures/llm/**` happy-path files; E4 commits `fixtures/api/*.json` request/response samples. Every fixture validates against its Zod schema in CI |
| Change after freeze | A `contract-change` commit on the E4 day branch, moved to the top of the shared line first and approved in the day's pull request by every owner of an affected package (CODEOWNERS); it bumps `domain` minor (additive) or major (breaking), updates this file and A§11.1 when an [A§11.1] type changes, and updates fixtures in the same commit |
| Breaking changes | Not allowed after D4 18:00 except to fix a P0 defect; then announced at stand-up with a migration note |
| Verification | CI job `contracts` (owner E4): Zod parses every fixture; API route schemas compile to OpenAPI; SSE event payloads parse; LLM output schemas compile to JSON Schema; `MoveId`/`FixKey` registry check (A§13.1) |

## 2. Conventions

| Topic | Convention |
|---|---|
| IDs [GD-11] | Prefix + 16 lowercase base32 characters (the RFC 4648 alphabet in lowercase, `a–z` and `2–7`, unpadded): `prj_` project, `ver_` version, `run_` engine run, `scn_` scenario set, `bas_` scenario basis (**the one exception:** content-addressed, so `bas_` + all 52 unpadded base32 characters of a SHA-256, §3.4), `job_` job, `prp_` proposal, `rec_` replay recording, `rpt_` report, `thr_` advisor thread, `msg_` advisor message, `fnd_` finding, `cnd_` candidate, `scp_` search scope, `cov_` coverage, `crt_` certificate, `spn_` span, `trc_` trace, `led_` budget-ledger row (the reservation ID), `prm_` prompt record, `clr_` clarification (the last three errata 2026-12-21). **Node IDs** inside a document are user-visible slugs `[a-z][a-z0-9_-]{0,39}`. **Edge IDs** use the same slug pattern and are produced only by `edgeId()` (§3.1) in the canvas, the DSL parser and every graph rewrite; `source → target` arrows are display text, never IDs |
| Hashes | Lowercase hex SHA-256 (`@noble/hashes`). `inputHash`, `resultHash`, `docHash`, bundle digests. Never used as IDs, except as the base32 body of the content-addressed `bas_` (errata 2026-12-21) |
| Canonical JSON [GD] | The text every content hash and digest is taken over: `JSON.stringify` with object keys sorted by UTF-16 code unit at every level and `undefined` members dropped; arrays keep their order (producers sort ID-keyed arrays first); −0 is written as 0 and a non-finite number is an error. One pure implementation, `canonicalJson()` with `sha256Hex()` (lowercase hex SHA-256 of the UTF-8 text) in `packages/domain`, serves the server and every pure package. `docHash = sha256Hex(canonicalJson(doc))` over the stored document, layout and labels included; `inputHash` and `resultHash` follow A§8.2 |
| Time | ISO 8601 UTC strings in APIs (`2026-12-17T10:23:00.000Z`); the engine never reads a clock |
| Money | Integer micro-USD in results and APIs (`…MicroUsd`); decimal strings for unit prices (`unitPriceUsd: "0.0000010000"`); user budgets are `monthlyBudgetUsd` numbers (inputs, not prices) |
| Units | Month = 730 h = 2,628,000 s; KB = 1,024 bytes; GB = 2³⁰ bytes unless a provider meter specifies otherwise (A§8.2). **A formula's operand names carry its unit**: `payloadKB ÷ 2²⁰ = GB` and `payloadBytes ÷ 2³⁰ = GB` (A§8.9); untiered-ALB processed bytes use decimal GB (A§8.9) and stay a separate operand |
| Pointers | RFC 6901 JSON Pointers relative to a stored `ValidResult` (`/regimes/peak/nodes/db1/rho`); escape `~` as `~0`, `/` as `~1` |
| Versions | Every run and AI artefact carries `{engine, catalog, pricingSnapshot, assumptions}` and, for AI, `{knowledge, prompt, schema, route}` |
| Text limits | Requirement text ≤ 2,000 Unicode code points; labels ≤ 60; violations → `E_TEXT_LIMIT` (A§10.10) |
| Graph limits | ≤ 100 nodes and ≤ 300 edges at P0; violations → `E_GRAPH_TOO_LARGE` [GD] (HTTP 413) |
| Request IDs | Server sets `x-request-id` on every response: `req_` + 16 lowercase base32 characters. Request IDs are never stored, so `req_` is outside GD-11. Logs and spans carry it |
| Caching | `GET /api/catalog/capacity`, `/api/catalog/latency`, `/api/pricing/:id`, `/api/reference` and `/api/knowledge/cards/:id` return `ETag` = bundle digest. `GET /api/catalog` returns `ETag` = `sha256Hex(canonicalJson(body))`, because its body adds palette prices and `selectable`, which no bundle digest covers; its `digest` field stays the catalog bundle digest (errata 2026-12-21). Clients send `If-None-Match` |
| Case | JSON keys camelCase; enum values as listed (verdicts upper-case as in A§8.10; job statuses lower-case) |
| Non-empty lists | A type written `[T, ...T[]]` (`FactIds`, `priceRefs`, `chartIds`, price `tiers`, `EdgeRule.modes`) is a Zod 4 tuple with a rest element, `z.tuple([T], T)`. Never use `.nonempty()`: in Zod 4 it infers `T[]` ([migration guide](https://zod.dev/v4/changelog#changes-nonempty-type)) |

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
  layout: Record<string, { x: number; y: number }>;            // UI metadata: excluded from inputHash and resultHash; included in docHash
};

type NodeSpec = {
  id: string; type: ComponentTypeId; variant: VariantId; label: string;
  tier?: TierId; config: Record<string, unknown>;              // validated by the type's config schema
  policies?: { syncCalls?: 'parallel' | 'sequential'; timeoutMs?: number;
               retries?: { max: number; backoff: boolean }; circuitBreaker?: boolean;
               idempotent?: boolean; autoscaling?: { min: number; max: number; target: number } };
};

type EdgeSpec = {
  id: string; source: string; target: string;
  mode: 'sync' | 'async';
  carries: 'auto' | 'reads' | 'writes' | 'both';
  routing?: { read?: 'split' | 'fanout'; write?: 'split' | 'fanout' };
  weight?: number; share?: { read?: number; write?: number };
  callsPerRequest?: number;
  batchUnit?: 'record' | 'file';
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
type GroupSpec = { id: string; kind: 'subsystem' | 'az'; label: string; nodeIds: string[] };   // P1 UI only, excluded from inputHash
// [errata 2026-12-21] A§8.1: evaluate() applies only a surge or a what-if (with its optional surge). Scaling and swaps
// are document patches made by packages/scenarios before evaluation, so they never reach the engine.
type EngineScenario = SurgeSpec | Extract<ScenarioSpec, { kind: 'whatif' }>;
type EngineInput = { doc: ArchitectureDoc; scenario?: EngineScenario };

// [GD] the only edge-ID generator (packages/domain/src/ids.ts), used by the canvas, the DSL parser, applyMove and swaps.
// Deterministic: same (source, target, taken) → same ID. Always matches the slug pattern and is ≤ 40 characters.
//   1. base = `${source}__${target}` if it is ≤ 40 characters, else `e_` + the first 10 characters of the lowercase,
//      unpadded RFC 4648 base32 encoding of SHA-256(UTF-8(source + '\u0000' + target))
//   2. if base is taken, try `${base.slice(0, 40 - 1 - String(n).length)}_${n}` for n = 2, 3, … (truncate before suffixing)
// `source` and `target` must be node slugs; edgeId() throws AppError('E_VALIDATION') on a non-slug endpoint (a caller
// bug: the DSL parser and importers validate node IDs first).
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

**Validation rules on the document.** *Schema* rows are the Zod `ArchitectureDoc` schema, enforced in the browser, API and engine: a violation makes the document **malformed** (422, never stored). *V-rule* rows are graph-level checks in the engine's `validate()` (A§8.3, G1/G2): the document is **invalid but storable**, and each violation is an `Issue` with the listed code; their numeric limits are exported as `DOC_LIMITS`. *Server* rows are checked by the API at save, run and import.

| Field | Rule | Layer | Error |
|---|---|---|---|
| `nodes`, `edges` | ≤ 100 nodes, ≤ 300 edges; unique IDs; node and edge IDs match the slug pattern (edges created by `edgeId()`) | Schema | `E_GRAPH_TOO_LARGE`, `E_VALIDATION` |
| `label` | 1–60 code points; producers (canvas, DSL parser, import, AI merge) apply `sanitiseLabel()` (NFC, control characters removed, whitespace collapsed and trimmed); the schema rejects blank labels or control characters (422 `E_VALIDATION`) and more than 60 code points (422 `E_TEXT_LIMIT`) (errata 2026-12-21) | Schema | `E_VALIDATION`, `E_TEXT_LIMIT` |
| `variant`, `tier` | `variant` matches the `VariantId` pattern and exists in the pinned catalog. `tier` is an opaque catalog ID, never matched against the `VariantId` pattern (chart IDs such as `vm.m7g.large` have two dots, A§5.15): it must exist in the pinned catalog and belong to the variant | Schema (pattern); V1, V10 (catalog) | `E_VALIDATION` (pattern); `E_UNKNOWN_VARIANT`, `E_UNKNOWN_TYPE`, `E_CONFIG_RANGE` |
| `config` | Validated by the variant's config schema (ranges in [COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md)) | V1, V10 | `E_CONFIG_RANGE` with `field` pointer |
| `workload.rps` | Finite, ≥ 0, ≤ 10,000,000. A§3.9 requires 10⁷ RPS to compute finite numbers, Critical nodes and ceilings; the engine sums money as `bigint` and returns `E_NUMERIC_RANGE` only if a quantity leaves the safe-integer range | V8 (finite: schema) | `E_WORKLOAD_RANGE` |
| `workload.readShare` | 0–1 | V8 | `E_WORKLOAD_RANGE` |
| `workload.payloadKB` | > 0, ≤ 10,240 | V8 | `E_WORKLOAD_RANGE` |
| `workload.peak` | multiplier ≥ 1, duration ≥ 0, perMonth integer ≥ 0, total peak time ≤ month | V8 | `E_WORKLOAD_RANGE` |
| `workload.batch` | records integer ≥ 0, windowSec > 0, runsPerMonth integer ≥ 0, recordsPerFile integer ≥ 1 when a `batchUnit=file` edge exists | V8 | `E_WORKLOAD_RANGE` |
| `constraints` | budget ≥ 0, maxLatencyMs ≥ 0 | V8 | `E_WORKLOAD_RANGE` |
| `edges[].weight/share/failureRate` | weight ≥ 0; share and failureRate in [0, 1]; maxRetries integer 0–10; callsPerRequest > 0, ≤ 100 | V9 (weight, share, failureRate); V1 (maxRetries, callsPerRequest) | `E_ROUTING`, `E_CONFIG_RANGE` |
| `settings` | provider `aws` and region `us-east-1` (literals); the snapshot ID is present in the image | Schema (provider, region); server (snapshot) | `E_VALIDATION`; `E_BUNDLE_MISSING` |

Schema-level violations (wrong types, unknown keys) make a document **malformed**: rejected with 422 and never stored. Graph-level violations (V1–V11, A§8.3) make it **invalid but storable**: saved with issues and no run (§5.5).

### 3.2 Catalog, pricing and bundles [GD]

```ts
type NodeRole = 'entry' | 'edge' | 'ingress' | 'compute' | 'orchestrator' | 'cache' | 'store'
              | 'buffer' | 'fanout' | 'batch' | 'sink';            // drives edge rules (COMPONENT-TAXONOMY §3)
type Archetype =
  | 'source' | 'source.schedule' | 'source.batch' | 'router.quota' | 'router.elastic' | 'router.fanout'
  | 'router.pool' | 'router.dns' | 'limiter' | 'filter' | 'cache.edge' | 'cache.distributed' | 'cache.local'
  | 'pool.instances' | 'pool.concurrency' | 'buffer.queue' | 'buffer.stream' | 'store.primaryReplica'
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
  limits: { maxPayloadKB?: number; maxItemKB?: number; maxDurationMs?: number };
  latency: { lfMs: number; model: 'mmc' | 'delay'; lfWriteExtraMs?: number };
  meters: { meterId: string; priceIds: string[]; quantityFormulaId: string }[];   // every billable meter of this variant
  costExclusions: { meterId: string; reason: string }[];   // meters deliberately not costed, shown in the cost panel (never silent)
  deployments?: DeploymentDef[];                    // stateful variants only
  cardId: string;                                   // the family card (§3.6) that covers this variant
  fixture?: true;                                   // [errata 2026-12-21] labelled stub data (finding 30), see "Fixture entries"
};
// Billed quantity and physical capacity are different things. Billing applies `billingFactor` to the chart lines
// (A§5.15: a Multi-AZ instance bills 2 × the instance and storage lines); capacity uses the physical and readable counts
// (a Multi-AZ instance has two physical instances and one readable instance). An AWS-reference Multi-AZ SKU that already
// includes its standby has factor 1.
type DeploymentDef = { deployment: string;          // e.g. 'singleAz', 'multiAzInstance', 'multiAzCluster'
                       priceSelector: string;       // which price IDs the deployment's meters resolve to (verified on D2)
                       physicalInstancesPerNode: number; readableInstancesPerNode: number; writeLatencyExtraMs: number;
                       billingFactor: { instance: number; storage: number; rationale: string } };
                       // chart lines × factor (A§5.15): singleAz 1/1; multiAzInstance 2/2; multiAzCluster 3/1 [A]
type TierDef = { id: TierId; variant: VariantId; vcpu?: number; memoryGB?: number;
                 networkGbps?: number; baselineShare?: number; priceIds: string[] };
type CapacityEntry = { variant: VariantId; tier?: TierId; dimension: string;
                       value?: number; formulaId?: string; unit: string;
                       scope: 'instance' | 'shard' | 'partition' | 'table' | 'account' | 'region' | 'prefix';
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
type EdgeRule = { from: NodeRole; to: NodeRole;
                  modes: ['sync' | 'async', ...('sync' | 'async')[]];             // never empty; modes[0] is the default when connecting
                  fromVariants?: string[]; toVariants?: string[];                // globs on VariantId, e.g. 'objectStorage.*'
                  note?: string };   // ordered list (COMPONENT-TAXONOMY §3); resolved only by resolveEdgeRule() below
type MoveDef = { moveId: MoveId; precondition: string; addresses: string[]; searchedBy: ('enumerator' | 'agent' | 'sizer' | 'checklist')[];
                 inProof: boolean; params: Record<string, 'int' | 'tier' | 'variant' | 'bool'> };

// The single first-match resolver (packages/catalog), shared by the canvas, V3 in the engine, the DSL parser and the fixtures:
// the FIRST rule whose roles and variant filters match decides; the edge is valid only if that rule lists its mode.
declare function resolveEdgeRule(rules: EdgeRule[], source: VariantDef, target: VariantDef, mode?: 'sync' | 'async')
  : { ok: true; rule: EdgeRule; defaultMode: 'sync' | 'async' } | { ok: false; code: 'E_EDGE_PAIR'; allowedModes: ('sync' | 'async')[] };

// [GD, errata 2026-12-21] The single price arithmetic (packages/catalog), built from the pinned pricing bundle that arrives
// in Bundles (A§8.9). All amounts are bigint micro-USD. A missing rate is a PriceIssue, never zero; a negative or unsafe
// quantity is an E_NUMERIC_RANGE Issue. Nothing throws.
type PricingProvider = {
  readonly snapshotId: string;
  price(priceId: string): PriceEntry | PriceIssue;
  walkTiers(quantity: number, tiers: PriceEntry['tiers']): bigint | PriceIssue | Issue;  // units below tiers[0].from → E_PRICE_MISSING
  extendLine(quantity: number, unitPriceUsd: string): bigint | Issue;                    // round_half_even(q × p × 10⁶), exact decimals
};
declare function createPricingProvider(pricing: Bundles['pricing']): PricingProvider;
// [GD, errata 2026-12-21] Pure (packages/catalog, E1-D1-02): the caller reads the data files and the family cards; the
// loader validates, recomputes every digest, derives `selectable` (below) and prices the palette (§5.3) through
// PricingProvider. The server's startup gate compares the digests with the manifest (A§7.7).
declare function loadBundles(raw: { catalog: unknown; pricing: unknown; assumptions: unknown;
                                    cards: readonly { cardId: string; variants: readonly string[] }[] })
  : { ok: true; bundles: Bundles; selectable: VariantId[]; palettePrices: PalettePrice[] } | { ok: false; issues: Issue[] };

type CatalogFamily = { id: ComponentTypeId; label: string; group: string; order: number };   // a palette family and its group
type CatalogBundle = { version: string; digest: string;
                       families: CatalogFamily[];   // [errata 2026-12-21] labels, groups and order sit inside the catalog digest
                       variants: VariantDef[]; tiers: TierDef[];
                       capacity: CapacityEntry[]; latency: LatencyEntry[]; swapMatrix: SwapRule[];
                       moves: MoveDef[]; edgeRules: EdgeRule[] };
type AssumptionsBundle = { version: string; digest: string; entries: AssumptionEntry[] };
type Bundles = { catalog: CatalogBundle; pricing: PricingSnapshot & { digest: string }; assumptions: AssumptionsBundle };
type BundleManifest = { engine: string; catalog: string; pricingSnapshot: string; assumptions: string;
                        knowledge: string; prompts: string; digests: Record<string, string> };
```

**Price arithmetic and selectability.**

- **Chart units (A§5.15, A§8.9).** A chart entry's `unit` is the chart's "Per" column (`instance-month`, `instance-hour`, `1M requests`, `GB-month`, …), and its `basis` says how a meter converts usage into that unit before `walkTiers`. **Only `resourceMonth` divides resource-hours by 730.** `resourceHour` (`batch`, `pooler`, `etl`, `warehouse`) bills hours as they are. `perCount` divides counts by its size. `gb` and `gbMonth` bill GB as they are. CI checks every chart entry's `basis` against a fixed table of chart units. A reference entry takes its `basis` from E1's price map, checked against its AWS unit; for example, CloudFront HTTPS requests are `perCount` with size 10,000. A deployment's `billingFactor` multiplies the instance and storage quantities. A chart line therefore equals price × quantity exactly, which T-06 checks.
- **Free allowances.** Only `chart.scheduler` (first 14 million runs) and `chart.auth` (first 10,000 monthly active users) have one, written as a zero-priced first tier: `[{ from: 0, unitPriceUsd: "0" }, { from: 14, unitPriceUsd: "1.00" }]` in millions of runs and `[{ from: 0, unitPriceUsd: "0" }, { from: 10000, unitPriceUsd: "0.02" }]` in users. Usage is aggregated per project before the walk, so the allowance applies once.
- **One `PricingProvider`.** `PricingProvider` (`price`, `walkTiers`, `extendLine`, all `bigint` micro-USD; typed above) lives in `packages/catalog`, and `createPricingProvider(bundles.pricing)` builds it from the pinned snapshot. It is the single implementation used by the engine, optimizer, scenarios, quality (G7) and the server's palette prices. A§4.4 (errata 2026-12-18) lets those pure packages import `catalog`; bundles still arrive as parameters.
- **Selectable variants.** A variant is selectable in the palette only if the catalog data check passes for it. `loadBundles` derives `selectable` at load time from:
  - default tier (if tiered);
  - capacity entries;
  - a latency entry with `retrievedAt`;
  - every meter resolved to price IDs present in the snapshot, or listed in `costExclusions`;
  - deployments for stateful variants;
  - a family card that covers it.

  A seventh condition, one positive fixture graph per variant, is checked in CI by `pnpm data:check`, not at load time. Anything else is hidden (A§14.5).
- **Fixture entries** [errata 2026-12-21]. `fixture: true` marks labelled stub data (finding 30): until an entry is delivered, `/api/catalog` serves it with `fixture: true`, and the palette lets `P0`/`P0-lite` fixture entries be dragged, labelled as fixture data. `selectable` stays the derived completeness flag and applies from D2 to delivered entries and from D4 to all.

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
                      ageUtilisation: number | 'unbounded'; retentionOk: boolean };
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

**Invariants (tested in CI, A§11.1 contract invariants).** `valid` means structurally evaluable, not feasible. For unpriced results the same `PriceIssue` appears on `cost.reason`, the unavailable budget check and `verdict.reason`. `overall` follows the A§8.10 precedence exactly, on ingestion as well as generation [errata 2026-12-21]: `INFEASIBLE` if and only if some check is `FAIL`; otherwise `FEASIBLE` when priced and `UNAVAILABLE` when unpriced. So an unpriced `INFEASIBLE` requires at least one operational `FAIL`; only `FAIL` checks are failure witnesses. Unavailable measurements omit amount, actual and margin but keep the budget target. A priced cost satisfies `totalMicroUsd = sum(lines) = sum(byNode) + sharedMicroUsd` exactly (A§8.9), and `criticalPathId` is `null` or one of the regime's `paths[].pathId`. `readMs` includes the slowest active miss; `hitWeightedMs` is the separate mean. `resultHash` excludes run IDs, timings, G5 findings and AI text.

### 3.4 Scenarios and comparisons

```ts
// [A§9]
type SwapTarget =
  | { nodeId: string; target: VariantId; edgeId?: never }
  | { edgeId: string; target: 'queueWorker'; nodeId?: never };
type SurgeSpec = { kind: 'surge'; multiplier: number; mode: 'sustained' | 'burst'; durationSec?: number };
                 // [GD, errata 2026-12-21] 1 ≤ multiplier ≤ 20 (§5.7); durationSec > 0 and only with burst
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
type FixTarget = { check: FailedCheck['check']; nodeId: string; site: FixSite };
type FixKey = `${FixTarget['check']}:${FixSite}`;   // keys of the A§9.7.1 `fixes` table (registry check, §10 check 8)
type Trial = { status: 'skipped'; reason: string }
  | { status: 'evaluated'; beforeGap: number | null; afterGap: number | null;
      regression: boolean; effectPointer: string };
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
                                        durationSec?: number }): BasisRequest;      // packages/domain, used by every request
// [GD, errata 2026-12-21] Content-addressed: basisId = 'bas_' + all 52 base32 characters (§2) of
// SHA-256(canonicalJson({ versionId, docHash, requirementRev, surge, versions })), so the same load on the same version
// and bundles always resolves the same basis. ScenarioComputation.basisHash is the lowercase hex of that same digest, and
// Comparison.basis.workloadHash = sha256Hex(canonicalJson(effectiveWorkload)) of the target basis.
type ScenarioBasis = {
  basisId: string;
  versionId: string; docHash: string; requirementRev: number | null;
  surge: SurgeSpec | null;
  input: EngineInput;                           // { doc, scenario: surge | undefined }: exactly the basis surge, absent at 1×
  effectiveWorkload: Workload;                  // display only: the workload after the surge transformation
  constraints: Constraints;
  versions: { engine: string; catalog: string; pricingSnapshot: string; assumptions: string; knowledge: string };
};
type OptionKind = 'baseline' | 'stressed' | 'survival' | 'vertical' | 'horizontal' | 'hybrid'
                | 'swapped' | 'swapped_sized' | 'saved_version' | 'next_action';
type OptionPatch = { moves: Move[]; sizing: SizingChoice[] };        // applied to the basis doc; empty for baseline and stressed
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
type OptionInput = { optionKey: string; kind: OptionKind; label: string; ref: OptionRef } & (
  | { doc: ArchitectureDoc; blocked?: never }
  | { doc: null; blocked: BlockedOption });

// Pure output of surge/scaling/swap/compare: no server IDs, no run IDs, no clock (finding: deterministic packages).
type ScenarioComputation = {
  kind: 'surge' | 'scaling' | 'swap' | 'compare'; basisHash: string;
  options: { optionKey: string;                 // 'A', 'B', … stable within the computation
             kind: OptionKind; label: string; spec?: ScenarioSpec; versionId?: string;
             patch: OptionPatch | null;         // null exactly when blocked or saved_version (the version's own doc)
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
  patch: OptionPatch | null;                // [errata 2026-12-21] null exactly when blocked or saved_version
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
// [GD, errata 2026-12-21] What the pure declareSpace() returns: no server ID. The declareScope port assigns scopeId when
// it stores the scope; spaceDigest = sha256Hex(canonicalJson(DeclaredSpace)), so equal spaces have equal digests.
type DeclaredSpace = Omit<SearchSpace, 'scopeId'>;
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
// comparison (A§9.7 step 4, A§10.8). Predicates live in packages/knowledge, so search and compare can enforce them while
// searching (a cheaper disqualified design never hides a qualified runner-up); G4 is a report over the same predicates.
type PolicyContext = {
  requirementRev: number | null;
  source: 'confirmed' | 'proposed' | 'none';            // 'proposed' = an unconfirmed revision, or a draft's own extraction
  capabilities: { id: CapabilityId; level: 'must' | 'should'; predicateId: string }[];
  traits: TraitId[]; rules: TraitRule[];                  // MUST / MUST NOT rules that apply to the traits
  locks: SearchSpace['locks'];
  knowledgeDigest: string;
};
// [GD] Built per request or per job from the pinned revision and locks (packages/knowledge/src/policy.ts), never a startup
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
  scopeId: string; spaceDigest: string; policyDigest: string;          // SHA-256 of the canonical DeclaredSpace and PolicyContext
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
type SearchEvent = { kind: 'candidate'; candidate: ComputedCandidate }             // [errata 2026-12-21] no candidateId yet
                 | { kind: 'checkpoint'; continuation: ContinuationRecord };   // after every settled position
type CoverageRecord = { coverageId: string; scopeId: string; jobId: string; slice: number;
                        counts: SearchSummary['counts']; complete: boolean;
                        continuation: ContinuationRecord | null;         // null when complete or stopped unpriced; "Continue search" resumes from it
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
// [GD, errata 2026-12-21] A candidate as the pure enumerate() or an agent pipeline produces it. The server assigns
// candidateId (the candidate_evals row) when it stores it; streamed and stored candidates are CandidateEvents.
type ComputedCandidate = Omit<CandidateEvent, 'candidateId'>;
type SearchSummary = {
  scopeId: string; status: 'OPTIMAL' | 'INFEASIBLE' | 'INCOMPLETE';
  counts: { evaluated: number; duplicate: number; excluded: number; boundPruned: number; unresolved: number; unexplored: number };
  winner?: { inputHash: string; costMicroUsd: number };
  limiting?: FailedCheck[]; stopReason?: 'deadline' | 'work_cap' | 'cancelled' | 'unpriced';
  certificate?: { scopeId: string; covered: CoveredRange[];              // evidence for G9; only OPTIMAL and INFEASIBLE
                  branches: { branchId: string; evidence: 'evaluated' | 'bound' | 'excluded' | 'mixed'; ref: string }[] };
  continuation?: ContinuationRecord;   // present exactly when status = INCOMPLETE and stopReason ≠ 'unpriced' [errata 2026-12-21]
};
```

**Retry versus continuation** (finding 15):

- **Retry** is attempt 2 of the same job (DEV-4 §3.5). It resumes from the last persisted `checkpoint` record with the **same** `slice` and the **stored** `remaining`, never refilled, so a crash cannot buy extra work. A position re-evaluated after that checkpoint is recognised by `(job, branch, position)` and is neither stored nor streamed twice.
- **Continuation** is a new `continue` job. It inherits every pin of the job it resumes (`resumeOf`): the requirement revision, proposal, basis, baseline run, destination head and scope. It runs under the scope's stored `policy`, never a policy rebuilt from the project, so a search started from an unapplied draft keeps the draft's policy (errata 2026-12-19). It loads `CoverageRecord.continuation` and rejects with `409 E_PROOF_STALE` only if the stored policy no longer hashes to `policyDigest`, `scopeId` or `spaceDigest` differ, `versions` differ (a new engine, catalog, pricing, assumptions or knowledge version), or the running `build.sha` differs from the scope's `buildSha` (a new release). A change to the project's head or requirement since then is caught at apply, as for any Architect result. It runs slice + 1 with fresh `remaining = limits.maxEvaluations`, never revisits a covered position and makes no model call.
- **G9** accepts a certificate only if the `covered` ranges of all slices tile every branch's positions exactly once and every position has exactly one evidence row.
- **`stopReason: 'unpriced'`** offers no continuation: the same snapshot cannot price the unresolved candidates, so the summary has no `continuation` and the coverage record stores `null` (errata 2026-12-21).
- **Stops** [errata 2026-12-21]. `enumerate()` has no clock. At the attempt deadline or on cancel, the search port passes `{ stop: 'deadline' | 'cancelled' }` to the generator's `next()` (`EnumerateControl`, §8), and the generator returns an `INCOMPLETE` summary with that `stopReason` and the last continuation. A `work_cap` stop comes from `remaining.evaluations` inside the generator.

### 3.6 Knowledge [GD]

```ts
type TraitId = string; type CapabilityId = string; type DomainId = 'flash_sale' | 'marketplace' | 'data_pipeline' | 'saas' | 'generic';
// [GD] `sourceUrl` is always an official page on an allow-listed domain (docs.aws.amazon.com, aws.amazon.com,
// learn.microsoft.com; A§10.4.3 rule 4). A book is never a fact's source.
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
// [GD, errata 2026-12-21] A card's other names for the concept catalog (§7, A§10.4.2): ≤ 8, lowercase, 1–40 characters,
// unique within the card. The Knowledge bundle also rejects an alias equal to another card's ID.
type ConceptAliases = string[];
type ComponentCard = { cardId: string; kind: 'component'; family: ComponentTypeId; variants: VariantId[];
                       title: string; aliases: ConceptAliases;   // e.g. 'NoSQL database (DynamoDB)'; ['key-value store', 'dynamodb']
                       profile: string; facts: Fact[];
                       rubric?: Partial<Record<VariantId, Partial<Record<RubricDimension, RubricScore>>>>;
                       author: string; reviewer: string; version: string; lastChecked: string };
type PatternCard = { cardId: string; kind: 'pattern'; title: string; aliases: ConceptAliases; problem: string;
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
// fragment edge by its node roles; zero or two matches is a G1 error. A constant becomes the doc value with input origin
// 'assumed' (an "Assumed" chip the user can confirm). An { input } value must come from G0 or the user, otherwise the draft
// returns a `missing_required` clarification. The model never supplies any of these numbers.
type PatternInput = 'rateLimitRps' | 'sendRatePerSec' | 'recordsPerFile';
type PresetNumber = { value: number; rationale: string } | { input: PatternInput };
type EdgePreset = { share?: { read?: PresetNumber; write?: PresetNumber }; callsPerRequest?: PresetNumber;
                    retry?: { maxRetries: number; failureRate: PresetNumber } };
type SinkPreset = { rateLimitRps?: PresetNumber; sendRatePerSec?: PresetNumber; baseLatencyMs?: PresetNumber };
// [GD] Knowledge links (errata 2026-12-19), the only paths retrieve() follows (A§10.4.2, DEV-4 §4.1):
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
// [GD] Requirement predicates (packages/knowledge/src/predicates, pure). Used by G4 reports, scenario eligibility, the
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
// [GD, errata 2026-12-21] No card's alias equals another card's ID, so the concept catalog stays unambiguous.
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
type ConceptCatalogEntry = { cardId: string; kind: 'component' | 'pattern'; title: string; aliases: ConceptAliases };
// [GD] cardIds (errata 2026-12-21): the pattern and concept cards selected (A§10.4.2 rule 3)
type RetrievalManifest = { task: TaskId; knowledgeDigest: string; cardIds: string[]; factIds: string[]; exampleIds: string[];
                           scores: Record<string, number>; filtered: { id: string; reason: string }[]; gaps: string[] };
type KnowledgeContext = { facts: Fact[]; patterns: PatternCard[]; rules: TraitRule[]; examples: ReferenceSystem[]; manifest: RetrievalManifest };
```

### 3.7 AI artefacts [A§11.1 unless marked]

LLM output schemas contain no numeric metric, verdict, ranking or URL fields. IDs are strings restricted to the current call's issued set and validated in code.

```ts
type RequirementSpec = { domain: DomainId; summary: string;
  capabilities: { id: CapabilityId; level: 'must' | 'should' }[];
  stated: { name: 'rps' | 'peakMultiplier' | 'peakDurationSec' | 'peaksPerMonth' | 'budgetUsd'
                 | 'maxLatencyMs' | 'readShare' | 'payloadKB' | 'cacheHitRatio'
                 | 'recordsPerFile' | 'rateLimitRps' | 'sendRatePerSec';   // pattern inputs (PatternInput, §3.6)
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
// [GD, errata 2026-12-21] Every span is [start, end) in UTF-16 code units of the NFC-normalised requirement text, end-exclusive
// (String#slice), so G0 and the UI's highlights agree. A percentile is recorded on its span ('p99 300ms' → 99), and a span
// bound through a clarification answer has by: 'user'.
type ParsedSpan = { inputId: string; span: [number, number]; value: number; unit: string;
                    percentile: number | null;                 // 1–99; null when the text names none
                    candidateFields: string[];                 // fields the surrounding words allow, e.g. ['budgetUsd']
                    binding: { field: string; by: 'code' | 'model' | 'user' } | { rejected: string } | null };
// Every offered option is representable by the engine (finding 17). There is no "leave latency unconstrained": the engine
// needs a numeric maxLatencyMs. A value fixed by an answer gets origin 'user', and a default never overwrites it.
type ClarificationOption =
  | { kind: 'use_span'; spanIndex: number; field?: string; label: string }  // bind that span's value to the item's field, or to
                                                                            // `field` [contract-change 1.1.0]: a span with several
                                                                            // candidate fields gets one option per candidate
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
type TopologyProposal = {
  nodes: { id: string; type: ComponentTypeId; variant: VariantId; label: string;
           qualitative?: Record<string, string | boolean>;   // enums only: writePolicy, consistency, deployment…
           rationale: { text: string; patternIds: string[]; factIds: FactIds } }[];
  edges: { source: string; target: string; mode: 'sync' | 'async';
           carries: 'auto' | 'reads' | 'writes' | 'both'; purpose: string;
           batchUnit?: 'record' | 'file'; classMap?: ClassMapPreset; patternId?: string }[];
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
  | { tool: 'getCards'; cardIds: [string, ...string[]] };   // [GD] 1–3 IDs from the concept catalog; any other ID rejects the plan
type AdvisorPlan =
  | { intent: 'out_of_scope'; steps: [] }
  | { intent: 'concept'; steps: [Extract<AdvisorStep, { tool: 'getCards' }>] }   // exactly one step (A§10.6; errata 2026-12-21)
  | { intent: 'explain_metric' | 'what_if' | 'compare_options' | 'recommend_fix';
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
// [GD, errata 2026-12-21] The output schema per task (DEV-3 §5), exported by packages/domain and re-exported by packages/ai;
// §10 check 9 runs over every one. extract → RequirementSpec, topology → TopologyProposal, advisor_plan → AdvisorPlan,
// architect_moves → MovePlan, review → ReviewFindings; advisor_answer, report, draft_explain and architect_explain → ClaimSet.
declare const TASK_OUTPUT_SCHEMA: Record<TaskId, 'RequirementSpec' | 'TopologyProposal' | 'AdvisorPlan' | 'ClaimSet'
                                                 | 'MovePlan' | 'ReviewFindings'>;
// [GD-8, errata 2026-12-21] fixtures/llm/<task>/<scenarioId>/<attempt>.json (DEV-3 §4). The status is never 'blocked': budget,
// context and rate blocks happen before any transport. An 'ok' response parses with its task's output schema; the other
// statuses carry what the transport would have received. CI checks that `match` names the file's own path (§10 check 1).
type LlmFixture = { match: { task: TaskId; scenarioId: string; promptVersion: string };   // scenarioId: a slug, e.g. 'flash-sale'
                    status: 'ok' | 'refused' | 'incomplete' | 'invalid' | 'error';
                    response: unknown;                                                       // task output JSON, or raw text
                    usage: { inputTokens: number; outputTokens: number } | null };
// fixtures/llm/index.json: routing key → scenarioId. At submission the server tags a job `fixture:<scenarioId>`: text inputs
// by `text:<SHA-256 of the normalised text>`, jobs without text by `<kind>:<inputHash of the pinned version>`, then
// `<kind>:default` (kind: draft, advise, report, architect or review). Anything else is `fixture:unknown` (E_FIXTURE_MISSING).
type LlmFixtureIndex = Record<string, string>;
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
type DecisionReport = { reportId: string; scenarioSetId: string; question: string;
                        options: ScenarioOption[]; comparison: Comparison;
                        prosCons: { optionId: string; dimension: string; polarity: 'pro' | 'con'; rendered: RenderedAnswer }[];
                        narrative: RenderedAnswer; missingDimensions: { optionId: string; dimension: string }[];
                        status: 'complete' | 'degraded'; versions: Record<string, string> };
type AdvisorMessage = { messageId: string; threadId: string; versionId: string; role: 'user' | 'assistant';
                        question?: string; plan?: AdvisorPlan; toolResults?: { tool: string; ref: string }[];
                        answer?: RenderedAnswer; suggestedScenarios?: ScenarioSpec[];
                        versions?: Record<string, string>;   // [errata 2026-12-21] an assistant message's pins (A§12.5); none on a user's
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
// [errata 2026-12-21] status is 'needs_confirmation' exactly when the clarification has items. A typed answer has no source
// span; origin 'user' marks every answered value, and a default never overwrites it.
// [contract-change 1.1.0] `subject` names the capability a per-sink input belongs to (whose rateLimitRps); `assumed` lists
// the domain-profile defaults G0 applied last (DEV-3 E3-D1-04 step 6), only to fields still unset, never repeating a
// resolved field. A 1.0.0 report without `assumed` parses with an empty list.
type G0Report = { spans: ParsedSpan[];                     // every parsed quantity, bound, rejected or queried
                  resolved: { name: RequirementSpec['stated'][number]['name']; value: number; unit: string;
                              span: [number, number] | null; origin: 'draft' | 'user'; subject?: CapabilityId }[];
                  assumed: { name: RequirementSpec['stated'][number]['name']; value: number; unit: string;
                             origin: 'profile_default' }[];
                  missing: string[]; conflicts: { name: string; spans: [number, number][] }[];
                  status: 'pass' | 'needs_confirmation'; clarification: Clarification | null };
type CoverageReport = { capabilities: { id: CapabilityId; level: 'must' | 'should'; status: 'covered' | 'gap'; evidence: string[] }[];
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
type JobInput =
  | { kind: 'draft'; requirement: string; answers?: ClarificationAnswers; replay?: ReplayRef }   // ≤ 2,000 code points
  | { kind: 'advise'; threadId?: string; question: string; basis?: BasisRequest; replay?: ReplayRef }   // 1–2,000 code points
  | { kind: 'report'; scenarioSetId: string; question?: string; replay?: ReplayRef }   // ≤ 2,000 code points (errata 2026-12-21)
  | { kind: 'architect'; mode: 'improve'; basis: BasisRequest; space?: SpaceRequest;
      pinnedMove?: { moveId: MoveId; targetIds: string[] }; replay?: ReplayRef }
  // A§10.8 "design from a requirement (draft first)" is a normal draft job (its own budget, clarifications and answers),
  // then this job on the draft's checked proposal, which the UI submits automatically. Each job keeps its own A§10.8 limits.
  | { kind: 'architect'; mode: 'from_proposal'; proposalId: string; space?: SpaceRequest; replay?: ReplayRef }
  | { kind: 'architect'; mode: 'from_numbers'; workload: Workload; constraints: Constraints; space?: SpaceRequest }   // generic B.1
  | { kind: 'architect'; mode: 'continue'; resumeOf: string }   // jobId of an INCOMPLETE search; same scope, no model calls;
                                                               // inherits that job's pins and its scope's stored policy (§3.5)
  // [GD, errata 2026-12-19] What R1 and G10 bind to. With `proposalId`, the job reviews or searches that stored, checked proposal
  // (its doc, check run, gate evidence and the effective policy its checks used, stored with it), before or after Apply. Every job
  // naming a `proposalId` (these two and Architect `from_proposal`) pins that stored policy and its requirement revision, never the
  // project's current requirement. Without it, `versionId` (review) or `basis` (alternatives) names a saved version, with the
  // requirement revision current at submission.
  | { kind: 'review'; proposalId?: string; replay?: ReplayRef }
  | { kind: 'alternatives'; basis?: BasisRequest; proposalId?: string };   // deterministic; never budget-gated
type VersionOrigin = 'ai_draft' | 'reference_template' | 'ai_architect' | 'reviewer_fix';
type ReadyToApply = { proposalId: string; proposedVersionDoc: ArchitectureDoc;
                      diffSummary: string;                                // the applied version's changeSummary (errata 2026-12-21)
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
  origin: 'none' | 'fixture' | 'live' | 'replay' | 'mixed';      // derived from linked spans
  llmCostMicroUsd: number | null;                                   // sum of this job's ledger rows; null if any is unknown
  proposal: Proposal | null;                                        // drafts and Architect results
  result: { type: 'version' | 'advisor_message' | 'report' | 'findings' | 'search' | 'clarification'; id: string;   // id = clarificationId
            clarification?: Clarification } | null;
  basisId: string | null; requirementRev: number | null;            // pinned at submission [GD-22]
  basis: BasisRequest | null;   // the wire basis the job was submitted with (input.basis), so a reopened editor can compare it with its view
  baselineRunId: string | null; destinationHeadVersionId: string | null;   // Architect baseline and apply target (JobContext)
  attempt: number;                                                  // current attempt (part of the ownership check, DEV-4 §3.5)
  search?: SearchResult;
  error: { code: ErrorCode; message: string } | null;   // [errata 2026-12-21] ErrorCode: a code registered in §4
  createdAt: string; startedAt: string | null; finishedAt: string | null;
};
// [GD] what the runner hands to a pipeline, and what the pipeline must return (§8, DEV-4 §3.5)
type JobContext = {
  jobId: string; projectId: string; kind: JobKind; input: JobInput; tags: string[];
  baseVersionId: string | null; basis: ScenarioBasis | null;
  requirementRev: number | null; requirement: ConfirmedRequirement | null;   // the pinned revision (null = none)
  policy: PolicyContext;                                            // built for this job from that revision and its locks (§3.5)
  // [GD, errata 2026-12-19] A job bound to a stored proposal (input.proposalId, or inherited by a continue job through resumeOf):
  // the subject is the proposal's own doc and run, and requirementRev is the proposal's. policy is the proposal's stored one,
  // except for a continue job, which runs under its scope's stored policy (§3.5). Never the project's current requirement.
  proposal: { proposalId: string; doc: ArchitectureDoc; inputHash: string; runId: string; policyDigest: string } | null;
  // Architect only: the canonical starting point, stored as a run before the job starts (finding 15). improve → the basis
  // run; from_proposal → the draft proposal's run; from_numbers → the generic B.1 doc with the given numbers. Never a version.
  baseline: { input: EngineInput; inputHash: string; runId: string; source: 'basis' | 'proposal' | 'generic_b1' } | null;
  destinationHeadVersionId: string | null;                          // the project head pinned at submission (apply target)
  attempt: number; attemptDeadline: string; jobDeadline: string;   // ISO times; see DEV-4 §3.5 for the recovery rule
  remaining: { llmCalls: number; repairs: number; searchEvaluations: number };   // charged at dispatch, kept across attempts
  checkpoint: Record<string, unknown>;                              // completed step IDs and their stored results
  signal: AbortSignalLike;                                          // aborted on cancel, lost ownership or deadline
};
// [errata 2026-12-21] packages/domain has no DOM or Node types, so the signal is typed by the members pipelines use. A runner's
// AbortController.signal is assignable to it; a pipeline that needs a real AbortSignal makes its own controller.
interface AbortSignalLike { readonly aborted: boolean; readonly reason: unknown; throwIfAborted(): void;
                            addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
                            removeEventListener(type: 'abort', listener: () => void): void }
type JobOutcome = { status: 'succeeded' | 'degraded' | 'failed' | 'blocked';
                    result: Job['result']; search?: SearchResult; error?: { code: ErrorCode; message: string } };
// [GD] What a pipeline may yield (finding N3). The runner assigns `seq`, appends inside the job's ownership check and writes
// `result` and `done` with the terminal status in one transaction (finalise, DEV-4 §3.5). `llm_call`, `engine_run` and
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
  | { type: 'error'; seq: number; data: { code: ErrorCode; message: string; retryable: boolean } }
  | { type: 'done'; seq: number; data: { status: Exclude<JobStatus, 'queued' | 'running'> } };

type TraceSpan = { spanId: string; traceId: string; parentId: string | null; jobId: string | null;
                   attempt: number | null;   // the job attempt (DEV-4 §3.5 ownership); llm.attempt counts attempts within one call
                   kind: 'http' | 'engine' | 'scenario' | 'gate' | 'retrieval' | 'llm' | 'candidate' | 'render' | 'job';
                   name: string; startedAt: string; endedAt: string | null;   // endedAt null = still open, or the process died
                   status: 'open' | 'ok' | 'error' | 'abandoned';
                   attrs: Record<string, string | number | boolean | null>;
                   llm?: { origin: 'fixture' | 'live' | 'replay'; model: string; promptVersion: string; promptHash: string;
                           promptRef: string | null;   // a prm_ ID: restricted, redacted prompt record (llm_prompts), project-scoped
                           ledgerId: string | null;    // the led_ reservation that paid for this attempt
                           tokensIn: number | null; tokensOut: number | null; costMicroUsd: number | null;
                           cacheHit: boolean;
                           attempt: number;              // the attempt within this model call (transport retries, fallback)
                           servedModel: string | null;   // proxy's x-litellm-model-group: the name the client asked for, not the upstream model
                           servedDeploymentId: string | null;   // [GD] x-litellm-model-id; upstream model via /v1/model/info?litellm_model_id=
                           attemptedRetries: number | null; attemptedFallbacks: number | null;   // x-litellm-attempted-retries / -fallbacks
                           costSource: 'proxy' | 'usage_rates' | null } };   // proxy = x-litellm-response-cost; null = unknown
// [GD, errata 2026-12-19] packages/llm/config/rates.json, the rate and bound card. It is built into the image, so rc-1 carries the
// D5 12:30 commit and later confirmations reach release-1 (DEV-3 E3-D5A-02). Every probed or routed model needs a sourced rate,
// even under hard caps, but rates alone never authorise a paid call (DEV-3 §4): the model also needs its billingBound (source 1),
// or the card needs hardCaps (source 2). Values are organiser-confirmed or read from the proxy's GET /v1/model/info, each with its
// source and date; null until then. [errata 2026-12-21] USD amounts are decimal strings (§2 Money), e.g. "3.00": the
// reservation is computed in decimal arithmetic and rounded up to the micro-USD once (DEV-3 §4).
type RatesCard = {
  version: string;
  estimateOverheadTokens: number;                       // 2,048: the allowance for estimates only, never a bound
  models: Record<string, {
    rate: { inputUsdPerMTok: string; outputUsdPerMTok: string; source: string; confirmedAt: string } | null;
    billingBound: { overheadTokens: number;             // billed input tokens per attempt ≤ request bytes + overheadTokens
                    maxAttempts: number;                // most billable attempts per call, the proxy's own retries and fallbacks included
                    servedBy: [string, ...string[]];    // every model the proxy may answer with; the reservation uses their highest rates
                    source: string; confirmedAt: string } | null;
  }>;
  hardCaps: { mode: 'per_class'; probeUsd: string; nonDemoUsd: string; demoUsd: string; failClosed: true; source: string; confirmedAt: string }
          | { mode: 'single_key'; capUsd: string; failClosed: true; source: string; confirmedAt: string }
          | null;                                       // failClosed: LiteLLM's reservation plus fail_closed_budget_enforcement
  // [GD, errata 2026-12-19] The organisers' written confirmation that the proxy omits x-litellm-attempted-retries and
  // x-litellm-attempted-fallbacks only when they are 0. Without it an omitted header is unknown, never 0 (DEV-3 §4).
  proxyHeaders: { omittedAttemptCountsMeanZero: true; source: string; confirmedAt: string } | null;
};
type BudgetSummary = { limitMicroUsd: 10000000; spentMicroUsd: number; reservedMicroUsd: number;
                       unknownUsageCalls: number; demoReserveMicroUsd: 1500000;
                       thresholds: { warn: 0.6; nonDemoBlock: 0.85 };
                       state: 'ok' | 'warn' | 'demo_only' | 'blocked' | 'unreconciled';   // 'unreconciled' until the T1 opening entry exists
                       openingMicroUsd: number | null;   // informational: the opening row is already counted once in the sums
                       ratesConfirmed: boolean;
                       boundExceeded: boolean;   // [GD] an uncleared settled cost above its reservation; paid calls held (E_BOUND_EXCEEDED)
                       gatewayKeySpendMicroUsd: number | null;   // last x-litellm-key-spend seen, for reconciliation only
                       byModel: { model: string; calls: number; costMicroUsd: number }[];
                       byKind: { kind: JobKind | 'probe'; calls: number; costMicroUsd: number }[] };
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

**Input ceiling (A§10.2).** A single confirmed, finite, nonnegative USD-per-million input/output pair per model must cover the entire permitted range. Before each dispatch, including probe, retry, repair and fallback, enforce **≤ 100,000 prompt tokens** on the complete request. Over-limit → `E_CONTEXT_LIMIT` before reservation or transport. Do not use an estimate as proof of the ceiling. [DEV-3 §4](./DEV-3-AI.md) defines the separate billing and input checks.

## 4. Error model

**Envelope (A§7.2):** every non-2xx JSON response has exactly this body, except `GET /readyz`, whose `503` carries the §5.2 readiness body naming each failing check (errata 2026-12-21):

```json
{ "code": "E_STALE_PARENT", "message": "Head moved to ver_k2m9…; reload and replay your edits.",
  "details": [ { "field": "/parentId", "expected": "ver_k2m9…", "actual": "ver_a41p…" } ],
  "nodeId": null, "edgeId": null }
```

`details[]` items are free-form objects with a `field` (JSON Pointer) when applicable; for graph validation, `details` contains `Issue` objects. The `x-request-id` header identifies the request in logs and traces.

| HTTP | When | Codes |
|---|---|---|
| 400 | Malformed JSON, wrong content type (any body that is not `application/json`), bad query parameter (a query string that fails its schema; `details` name each field) (errata 2026-12-21) | `E_BAD_REQUEST` |
| 401 | No or expired session; wrong access code | `E_UNAUTHENTICATED`, `E_ACCESS_DENIED` |
| 403 | Authenticated session lacks permission for a team-only action such as publishing a demo recording | `E_ACCESS_DENIED` |
| 404 | Unknown ID **or** an ID outside the session's scope (never reveal existence); a path parameter that fails its pattern is an unknown ID (errata 2026-12-21) | `E_NOT_FOUND` |
| 409 | Stale parent on save; head, base or confirmed requirement changed before apply; stale requirement revision; idempotency key reused with a different input; unsaved local edits at apply; a proof that no longer matches its inputs | `E_STALE_PARENT`, `E_HEAD_CHANGED`, `E_STALE_REQUIREMENT`, `E_IDEMPOTENCY_CONFLICT`, `E_JOB_STATE`, `E_UNSAVED_EDITS`, `E_PROOF_STALE` |
| 413 | Body > 1 MB; graph > 100 nodes or > 300 edges | `E_PAYLOAD_TOO_LARGE`, `E_GRAPH_TOO_LARGE` |
| 422 | Schema violation (malformed doc); invalid graph on explicit evaluation or import; text over limit; unknown variant/bundle on import; a pricing snapshot not in the image on save or run (§3.1) | `E_VALIDATION`, `E_GRAPH_INVALID` (details = `Issue[]`), `E_TEXT_LIMIT`, `E_UNKNOWN_VARIANT`, `E_BUNDLE_MISSING` |
| 429 | Rate limit (AI jobs 10 per 10 minutes per session and IP [A]; general API 300/min per session [GD-16]) | `E_RATE_LIMITED` (+ `Retry-After`; `details: [{ "retryAfterSec": n }]` carries the same wait, errata 2026-12-21) |
| 503 | Engine pool timeout (2 s); database unavailable; gateway unavailable for a synchronous check (`GET /readyz` answers `503` with its own body, §5.2) | `E_ENGINE_TIMEOUT`, `E_UNAVAILABLE` |
| 500 | Unexpected exception (logged with stack; body never contains internals) | `E_INTERNAL` |

**Code registry** (owner = who emits it; `[A]` = defined in ARCHITECTURE.md, `[A§11.1]` = in its §11.1 types, `[GD]` = defined here; a tag covers the codes between it and the previous tag in its cell, errata 2026-12-21):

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
| `E_NUMERIC_RANGE` [A] | Error | engine | Overflow; never hash NaN/Infinity |
| `E_PRICE_MISSING` [A] | Result state | engine cost | Missing rate → cost/budget `UNAVAILABLE` |
| `E_BUNDLE_MISSING` [A] | 422 / startup failure | server, import | Pinned bundle absent or digest mismatch |
| `E_TEXT_LIMIT` [A] | 422 | domain schemas | Requirement > 2,000 or label > 60 code points |
| `E_CONTEXT_LIMIT` [A] | Job error | `llm` | Complete prompt exceeds 100,000 input tokens, its bound is unverified, or prompt plus output cap exceeds the route's window |
| `E_FIXTURE_MISSING` [A] | Job error | `llm` fixture transport | No synthetic response for this request |
| `E_GRAPH_TOO_LARGE`, `E_STALE_PARENT`, `E_HEAD_CHANGED`, `E_STALE_REQUIREMENT`, `E_IDEMPOTENCY_CONFLICT`, `E_JOB_STATE`, `E_ACCESS_DENIED`, `E_UNAUTHENTICATED`, `E_NOT_FOUND`, `E_RATE_LIMITED`, `E_VALIDATION`, `E_GRAPH_INVALID`, `E_BAD_REQUEST`, `E_PAYLOAD_TOO_LARGE`, `E_INTERNAL` [GD] | HTTP | server | See the table above |
| `E_ENGINE_TIMEOUT`, `E_UNAVAILABLE` [A§11.1] | HTTP 503; also a pending save's `runError` (§3.3) | server | Engine pool timeout; engine worker, database or gateway unavailable (errata 2026-12-21: defined by A§11.1 `SavedVersion`) |
| `E_PLAN_INVALID`, `E_SCHEMA_INVALID`, `E_CLAIMS_WITHHELD`, `E_BUDGET_BLOCKED`, `E_GATEWAY_UNAVAILABLE`, `E_REFUSED`, `E_INCOMPLETE_RESPONSE` [GD] | Job error / gate detail | `ai`, `llm`, `quality` | Invalid plan (nothing executes); invalid model output after repairs; withheld claims; budget block; gateway down; refusal; truncation |
| `E_MOVE_PRECONDITION`, `E_MOVE_BLOCKED`, `E_MOVE_UNKNOWN` [GD] | Candidate reason | `optimizer` | Move not applicable, blocked by a requirement, or unknown |
| `E_LEASE_EXPIRED`, `E_DEADLINE` [GD] | Job error | server job runner | The lease expired, or an attempt overran its deadline, on the last allowed attempt. The job is finalised explicitly; checked proposals and a search's `INCOMPLETE` frontier are kept (DEV-4 §3.5) |
| `E_STALE_ATTEMPT` [GD] | Internal (logged) | server job runner | A write, renewal or new unit of work refused because its attempt no longer owns the job (status, owner, lease or deadline, DEV-4 §3.5) |
| `E_UNSAVED_EDITS` [GD], `E_PROOF_STALE` [A] | HTTP 409 | server apply | Apply needs a saved, current editor state; an Architect proof cannot be reused after its base, requirement or scope changed |
| `E_RATES_UNCONFIRMED` [A], `E_LEDGER_UNRECONCILED` [GD], `E_BOUND_EXCEEDED` [A], `E_ROUTE_UNAVAILABLE` [A] | Job error (`blocked`) | `llm` budget, ledger, routes | No confirmed bound for a paid call: neither confirmed rates with a confirmed billing bound nor a hard cap that fits (A§10.2); T1 opening balance not reconciled yet; an earlier call cost more than its reservation, so paid calls are held until reviewed; the task's profile has no qualified, listed model, or discovery hasn't succeeded (A§2.2, errata 2026-12-19) |
| `E_REPLAY_MISMATCH` [GD] | Job error (`failed`); HTTP 409 on publish | server replay | Recorded evidence no longer matches (release, bundles, prompts, the question's digest, or a re-evaluated evidence hash), or a recording of another release is published; never falls back to a live call |

## 5. REST API (`/api`)

**Conventions.** JSON bodies (`content-type: application/json`), ≤ 1 MB. Every `/api` route except `POST /api/session`, `/api/meta` and the health checks requires a valid session cookie. Every project-scoped route checks the session's scope against `projects.access_scope` and answers `404 E_NOT_FOUND` for foreign IDs [GD-5]. Route schemas are Zod objects from `packages/domain`, registered with Fastify so the same schema validates, types and documents (OpenAPI, [GD-3]). **Route owner: E4** for every endpoint; the service column names the package that does the work. TanStack Query keys used by `apps/web` are given per endpoint.

**Examples are illustrative, not fixtures** (errata 2026-12-19). In the JSON blocks below, `//` lines annotate, one block may hold several examples, and an unquoted `…` marks abridged fields or values, so some examples don't parse as written. The planned executable samples belong in `fixtures/api/*.json`, parsed with their Zod schemas by the contracts job (§10 check 1).

| # | Method and path | Service (owner) | Query key (web) |
|---|---|---|---|
| 5.1 | `POST /api/session`, `GET /api/session`, `DELETE /api/session` | server access (E4) | `['session']` |
| 5.2 | `GET /healthz`, `GET /readyz`, `GET /api/meta` | server (E4) | `['meta']` |
| 5.3 | `GET /api/catalog`, `/api/catalog/capacity`, `/api/catalog/latency`, `/api/pricing/:snapshotId`, `/api/reference`, `/api/knowledge/cards/:id`, `/api/preview-bundle` | catalog, knowledge (E1, E4) | `['catalog']`, `['reference']`, `['card', id]`, `['previewBundle']` |
| 5.4 | `POST /api/projects`, `GET /api/projects?cursor&limit`, `GET /api/projects/:id`, `PATCH /api/projects/:id` (rename), `PUT /api/projects/:id/requirement` and `GET /api/projects/:id/requirements/:rev` (both from D3, DEV-4 E4-D3-01; errata 2026-12-21) | server + knowledge predicates / G4 (E4) | `['projects', 'list']` (one infinite query, pages by cursor; the header's recent projects are its first 8 rows, never a second cache), `['project', id]`, `['requirement', id, rev]` |
| 5.5 | `POST /api/projects/:id/versions`, `GET /api/projects/:id/versions`, `GET /api/versions/:vid`, `GET /api/versions/:a/diff/:b`, `PUT /api/projects/:id/head` | server + engine (E4, E1) | `['versions', projectId]`, `['version', vid]` |
| 5.6 | `POST /api/engine/runs`, `GET /api/engine/runs/:runId`, `GET /api/engine/runs/:runId/derivations` | engine (E1) via server (E4) | `['run', runId]`, `['derivation', runId, pointer]` |
| 5.7 | `POST /api/scenarios/surge`, `/scaling`, `/swap`, `/compare`, `GET /api/scenarios/:id` | scenarios (E1) via server (E4) | `['scenario', id]` |
| 5.8 | `POST /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/events` (SSE), `POST /api/jobs/:id/cancel`, `POST /api/jobs/:id/apply` | jobs (E4) + ai (E3) | `['job', id]` |
| 5.9 | `GET /api/advisor/threads/:id`, `GET /api/reports/:id`, `GET /api/findings` | server read models (E4) | `['thread', id]`, `['report', id]`, `['findings', projectId, target]` |
| 5.10 | `GET /api/traces/:traceId`, `GET /api/traces/:traceId/spans/:spanId/prompt`, `GET /api/projects/:id/traces`, `GET /api/budget` | tracing (E4) | `['trace', id]`, `['prompt', spanId]`, `['traces', projectId]`, `['budget']` |
| 5.11 | `POST /api/import` (export is client-side, `ArchitectureExport` §3.1) | server + engine (E4, E1) | — |
| 5.12 | `GET /api/search/scopes/:scopeId`, `GET /api/search/coverage/:coverageId`, `GET /api/search/certificates/:certificateId` | optimizer records (E1) via server (E4) | `['scope', id]`, `['coverage', id]`, `['certificate', id]` |
| 5.13 | `GET /api/recordings`, `POST /api/recordings`, `POST /api/recordings/:id/publish` | server replay (E4) | `['recordings']` |

### 5.1 Session

**`POST /api/session`** — exchange an access code for an encrypted HttpOnly cookie [GD-4].

```json
// request
{ "accessCode": "<team or judge code, provided out of band>" }
```

```text
204 No Content
Set-Cookie: sc_session=<encrypted>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200
```

- Validation: `accessCode` 8–128 characters. Compare in constant time against `APP_ACCESS_CODE` (scope `team`) and `JUDGE_ACCESS_CODE` (scope `judge`, T1 only). `Secure` is omitted only when `APP_ENV=local`.
- Errors: `401 E_ACCESS_DENIED`; after 5 failures per IP in 10 minutes `429 E_RATE_LIMITED` with `Retry-After`.
- **`GET /api/session`** → `200 {"scope":"team","expiresAt":"2026-12-18T09:00:00.000Z"}` or `401 E_UNAUTHENTICATED`. **`DELETE /api/session`** → `204` and clears the cookie.

### 5.2 Health and metadata

| Request | Response |
|---|---|
| `GET /healthz` | `200 {"status":"ok"}` while the process is alive |
| `GET /readyz` | `200 {"status":"ready","checks":{"db":"ok","migrations":"ok","bundles":"ok","jobRunner":"ok","ledgerOpening":"ok"}}`; `503 {"status":"not_ready","checks":{…}}` (errata 2026-12-21) with each failing check named in place of `"ok"` (bundle digest mismatch, migrations pending, migrations drifted (an applied migration's committed file changed or is gone, errata 2026-12-21), pg-boss not started when `ROLE` includes worker, and on `crest` the T1 opening balance not yet recorded — paid calls stay disabled until it is, §5.10) |
| `GET /api/meta` | See below. Never returns gateway URLs, keys, CA paths or model routes |

```json
{ "appEnv": "preview", "role": "all", "aiMode": "simulated", "reviewAutoRun": true, "routesVerified": null,
  "build": { "sha": "3f1c2ab", "builtAt": "2026-12-20T17:40:00.000Z" },
  "versions": { "engine": "1.0.0", "catalog": "cat-2026-12-18", "pricingSnapshot": "org-chart-2026-12-18",
                "assumptions": "asm-3", "knowledge": "kb-0.9.0", "prompts": "pr-2026-12-19" },
  "digests": { "catalog": "5d1e…", "pricing": "90aa…", "assumptions": "41c0…", "knowledge": "c7f2…" } }
```

`aiMode` is `simulated` for `LLM_TRANSPORT=fixture` and `live` for `direct`. The web app shows a persistent "Simulated AI" label when it is `simulated`. `routesVerified` is `null` exactly in `simulated` mode; in `live` mode it is `false` until model discovery succeeds, then `true` (A§2.2, errata 2026-12-19; both ways, errata 2026-12-21). The body is `MetaResponse` in `packages/domain`; the preview worker's `init()` returns its `digests` in the same shape (§7).

### 5.3 Catalog, pricing, reference and cards

**`GET /api/catalog`** (ETag = `sha256Hex(canonicalJson(body))`, errata 2026-12-21: the body adds palette prices and `selectable`, which the catalog digest doesn't cover; the `digest` field stays the catalog bundle digest) — everything the palette, inspector forms and edge validation need.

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
  "moves": [ { "moveId": "apigw_to_alb", "precondition": "…", "addresses": ["cost", "quota"], "searchedBy": ["enumerator", "checklist"], "inProof": true, "params": {} } ] }
```

```ts
// [GD, errata 2026-12-21] One palette row and its price sources (packages/domain PaletteSource, PalettePrice)
type PaletteSource = { priceId: string; sourceUrl: string; retrievedAt: string }   // the official page and its date (G7)
  & ({ origin: 'organiser_chart'; chartId: string } | { origin: 'aws_reference'; sku: string });
type PalettePrice = { variant: VariantId;
                      tier: TierId | null;               // null for a usage-priced variant (no default tier)
                      basis: string;                     // e.g. "730 h, Multi-AZ instance (2 × chart line), storage excluded"
                      monthlyMicroUsd: number | null;    // null when usage-priced or when a price is missing, never 0
                      sources: PaletteSource[];          // a usage-priced row lists its unit prices
                      missingPriceIds?: string[] };      // non-empty ⇒ monthlyMicroUsd null
```

- `families` come from the catalog bundle (`CatalogBundle.families`, §3.2), so their labels, groups and order are inside the catalog digest (errata 2026-12-21).
- `palettePrices` are computed server-side at startup by `loadBundles` (E1 code, §3.2) with `PricingProvider`: one row per palette variant that has billable meters (errata 2026-12-21).
  - A **tiered** variant is priced at its default tier and default deployment for one 730-hour month (chart line × `billingFactor`), or has `monthlyMicroUsd: null` with `missingPriceIds` naming the missing prices, never zero (G7).
  - A **usage-priced** variant (no default tier) has `tier: null`, `monthlyMicroUsd: null`, `basis: "usage-priced: …"` and no `missingPriceIds`; its `sources` are its unit prices.
  - The schema enforces two rules: a non-empty `missingPriceIds` means `monthlyMicroUsd: null`, and a tiered row with `monthlyMicroUsd: null` names its missing prices.
- `selectable` is computed by `loadBundles` from the §3.2 completeness check. It is derived, not authored data, and not part of any digest. The palette makes only selectable `P0`/`P0-lite` variants draggable, plus, until entries are delivered, `fixture: true` stub entries labelled as fixture data (§3.2 "Fixture entries", errata 2026-12-21).
- **`GET /api/catalog/capacity`** → `{ "version": "…", "entries": CapacityEntry[] }`; **`GET /api/catalog/latency`** → `{ "version": "…", "entries": LatencyEntry[] }`.
- **`GET /api/pricing/:snapshotId`** → `PricingSnapshot & { digest }`; unknown ID → `404 E_NOT_FOUND`.
- **`GET /api/reference`** → `{ "formulas": [{ "formulaId": "util.primaryReplica", "title": "Primary utilisation", "expression": "λw/μw + λr/μr", "section": "A§8.7" }], "assumptions": AssumptionEntry[], "capacity": CapacityEntry[], "latency": LatencyEntry[], "pricing": { "snapshotId": "…", "retrievedAt": "…", "entries": 312 } }` (generated by `tools/docs-gen` data, E4).
- **`GET /api/knowledge/cards/:id`** → `ComponentCard | PatternCard` (facts include `sourceUrl`); unknown → 404.
- **`GET /api/preview-bundle`** (ETag = combined digest) → exactly the worker's `PreviewBundle` (§7), versioned as one unit: `{ "version": "pb-…", "digest": "…", "bundles": { "catalog": CatalogBundle, "pricing": PricingSnapshot & { digest }, "assumptions": AssumptionsBundle }, "knowledge": KnowledgeSubset }`. The route's Zod schema **is** `PreviewBundle`, so the committed `fixtures/api/preview-bundle.json` passes `init()` unchanged (finding 14). The worker checks the digests against `/api/meta`. Server-only and never in the bundle: COST-04/06 counterfactuals, G10 search, reviewer R1, scenario persistence and anything that needs another run (§7).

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

- Validation: `name` is sanitised and checked as for a rename (below; errata 2026-12-21); `sample` in the seeded list or `null`. A blank project starts with the I1 workload and constraints as editable defaults [GD]: `rps 1000, readShare 0.8, payloadKB 2, monthlyBudgetUsd 1500, maxLatencyMs 200, feasibilityMode "no_critical"`, settings `us-east-1`, current snapshot, 2 AZs, free tier off; their input origins are `profile_default`. A sample copy also copies the sample's input origins (I1: `assumed` for `/workload/payloadKB` and `/constraints/maxLatencyMs`, as A§8.12 and Appendix B.1 mark them, and `sample` for the rest; errata 2026-12-21) and confirmed requirement (B3–B6; I1 and B10-01 have none). A sample whose sizing found no feasible configuration (B3 and B5 at peak, gateway quota) is copied as its valid **as-built** document with its failed checks; it is never relabelled feasible (§3.5 `SizingResult`).
- **`GET /api/projects?cursor=<opaque>&limit=50`** → `{ "projects": [ { "projectId", "name", "accessScope", "headVersionId", "updatedAt" } ], "next": "<cursor>" | null }`.
  - **Scope and order:** the caller's own scope only, ordered by `(updatedAt DESC, projectId DESC)`. Every save, head move and rename sets `updatedAt`. Seeded samples are not listed here; they appear only in "Load a sample".
  - **Keyset paging:** `limit` 1–100 (default 50). The cursor is an opaque encoding of the last row's `(updatedAt, projectId)`, and the next page holds the rows strictly after it, so every project stays reachable. A malformed cursor → `400 E_BAD_REQUEST`.
  - **Concurrent updates:** a project updated while you page moves to the top and may appear twice; the client de-duplicates by `projectId`, and "Refresh" restarts from the first page.
  - **Client cache:** one infinite query, `['projects', 'list']`, serves both the start screen and the header menu. Create, rename, duplicate and leaving a project invalidate `['projects']`, so the order reflects the latest saves without refetching on every autosave.
- **`GET /api/projects/:id`** → `{ "project": {…}, "head": { "versionId", "state", "runId", "resultHash", "origin", "createdAt" }, "requirement": ConfirmedRequirement | null, "coverage": CoverageReport | null }`. `coverage` is G4 for the head's run against the current confirmed requirement; `null` when there is none or the head is not verified. **Policy checks** combines this with the existing G5 findings from §5.9, without a new verdict or score.
- **`PATCH /api/projects/:id`** (rename, errata 2026-12-19) → request `{ "name": "Checkout v2" }` → `200 { "project": { "projectId", "name", "accessScope", "headVersionId", "updatedAt" } }`.
  - **Validation:** the server is the label's producer (§3.1): it applies `sanitiseLabel()` (NFC, control characters removed, whitespace collapsed and trimmed), then the label rule, so a blank name → `422 E_VALIDATION` and over 60 code points → `422 E_TEXT_LIMIT` (errata 2026-12-21).
  - **Scope:** only a project in the caller's own scope. A seeded sample (read-only, [GD-5]) or another scope's project → `404 E_NOT_FOUND`.
  - **No version.** A rename creates no version and changes no hash. The document's `name` follows the project name on the next save and on export.
- **Duplicate (P1)** has no route of its own. The client runs the leave sequence's drain (DEV-2 §3 step 8) to save pending edits, builds the head's `ArchitectureExport` (§3.1) and calls `POST /api/import` with `projectId: null` and the new name (§5.11).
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

- **Fields** (errata 2026-12-21): `parentId`, `clientRev`, `doc` and `inputOrigins` are required, as in A§11.3; `changeSummary` and `previewSpans` are optional.
- **`clientRev`** is the editor's local revision of this snapshot. The server echoes it, so the client acknowledges exactly the edits up to that revision (DEV-2 §3).
- **`inputOrigins`** are stored with the version (`graph_versions.input_origins`), `{}` when none is recorded. They are excluded from the engine hash.
- **`previewSpans`** is optional: the browser's preview evaluations since the last acknowledged batch, at most 200 per request (A§12.4).
  - **Durable before acknowledged** (finding 24). The spans are inserted as `trace_spans` (kind `engine`, `attrs.site = "browser"`) **in the same transaction** as the version, so a `201` always means they are stored. A crash before the commit loses the whole save, and the client resends it.
  - **Sequence per editor session.** `editorSessionId` is a random ID per page load, and `seq` counts within it. A span already stored for `(project, editorSessionId, seq)` is skipped, so a retried batch is never duplicated.
  - **Invalid previews.** A span's `resultHash` is `null` when its preview result was invalid (no run) (errata 2026-12-21).
  - **Gaps.** `dropped > 0`, or a `fromSeq` that does not follow the last stored `seq` of that editor session, is stored in the same transaction as a "preview evaluations not recorded" span, never silently.
  - A preview–canonical mismatch is counted when a span's `inputHash` equals the canonical run's but its `resultHash` differs (target: zero).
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

- Validation: body schema (malformed → `422 E_VALIDATION`, not stored); graph limits (`413 E_GRAPH_TOO_LARGE`); `parentId` must equal the head (`409 E_STALE_PARENT`; `details` carry the current head as `{ "field": "/parentId", "expected": <head>, "actual": <parentId> }`); a `settings.pricingSnapshotId` not in the image → `422 E_BUNDLE_MISSING` on `/doc/settings/pricingSnapshotId`, not stored (§3.1, errata 2026-12-21). Labels over 60 code points → `422 E_TEXT_LIMIT`.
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

- **`PUT /api/projects/:id/head`** (undo, redo and "restore version") → request `{ "versionId": "ver_…", "expectedHeadVersionId": "ver_…" }` → `200 { "headVersionId": "ver_…", "requirementRev": 3 | null }`, plus `"notice"` when the requirement was kept (below).
  - Every version records the requirement revision current when it was created (`requirement_rev`). Moving the head also moves the project's requirement pointer back to that revision, but only if no later user requirement edit happened since the version being undone. Otherwise the requirement is kept and the response carries `"notice"`, a message for the user (absent otherwise; errata 2026-12-21).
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

Each `resolvedInputs[].source` is the catalog entry's provenance, `{ "type", "sourceUrl"?, "rationale"?, "retrievedAt"? }` (errata 2026-12-21). Unknown pointer → `404 E_NOT_FOUND` with `details: [{ "field": "/pointer" }]` (a JSON Pointer to the query parameter, as §4 requires; errata 2026-12-21).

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
    { "optionId": "A", "kind": "baseline", "label": "1× as built", "patch": { "moves": [], "sizing": [] }, "runId": "run_base…", "verdict": "INFEASIBLE", "totalMicroUsd": 3341340879, "notes": [] },
    { "optionId": "B", "kind": "stressed", "label": "3× unchanged", "patch": { "moves": [], "sizing": [] }, "runId": "run_3x…", "verdict": "INFEASIBLE", "totalMicroUsd": 8500000000,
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

- **Validation.** `input.kind` equals `kind`; text limits (`E_TEXT_LIMIT`). The base is required per mode:
  - `draft`, `advise`, `review`: `versionId` (or `basis.versionId`) must belong to the project. A `review` job with `input.proposalId` takes no `versionId`, and an `alternatives` job with it takes no `basis`; the proposal must belong to the project and be `checked` or `applied`, otherwise `409 E_PROOF_STALE`. Such a job pins the proposal's own `requirement_rev`, stored `policy` and run, not the project's current requirement (errata 2026-12-19);
  - `architect improve`: `basis.versionId` must be a verified version;
  - `from_proposal`: `proposalId` must be a `checked` draft proposal of this project. `from_numbers` takes no base: it starts from the disclosed generic B.1 topology with the given workload and constraints (A§10.8). Both pin a **baseline run** and the **destination head** (§3.8 `JobContext`) and never create a version before apply;
  - `answers` (draft): `clarificationId`, `sourceJobId` and `textHash` must match the clarification that job returned for this exact text, and every item must be answered once with one of its options (`422 E_VALIDATION` otherwise);
  - `continue`: `resumeOf` must be an `INCOMPLETE` Architect or alternatives job of this project. The new job copies that job's pins (`requirement_rev`, `proposal_id`, `basis_id`, baseline and `destination_head_id`) and runs under its scope's stored `policy`, never re-resolving them from the project (errata 2026-12-19). `409 E_PROOF_STALE` ("changed inputs require a new search", A§10.8) only when that policy no longer hashes to the continuation's `policyDigest`, the scope, space digest or versions differ, or the running `build.sha` differs from the scope's `buildSha`; a head or requirement change since the original search is caught at apply (drift);
  - `report.scenarioSetId` must belong to the project;
  - `replay.recordingId` must be visible to the session (§5.13).
- **Editor generation** (finding 16). Jobs started from the editor send `clientRev` after flushing autosave. The server stores it with the job and its proposal, and the client keeps `{jobId → clientRev, basis}` for the apply checks below.
- **Rate limits.** LLM-using kinds (not `alternatives`, `continue` or replays): 10 per 10 minutes per session and per IP; at most 2 concurrent LLM jobs per process (A§12.1). The check runs before the insert, so after `429 E_RATE_LIMITED` a client waits for `Retry-After` and resubmits with the same idempotency key (errata 2026-12-19).
- **Idempotency.** Unique `(projectId, kind, idempotencyKey)`. The same key with the same pinned base, input digest and confirmed-requirement revision → `200` with the existing job's `{ "jobId", "status", "eventsUrl" }`, the same shape as the `202` (errata 2026-12-21). Anything different → `409 E_IDEMPOTENCY_CONFLICT`.
- **Single insert, durable dispatch.** The job row is inserted once, as `queued`, in the same transaction that pins `basisId` and `requirementRev` [GD-22]. That row is the transactional outbox: a dispatcher sends it to the queue, so a crash between commit and send loses nothing (DEV-4 §3.5).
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
4. **No drift, or a confirmed draft.** Insert the single version with the proposal's `versionOrigin` (`ai_draft`, `reference_template`, `ai_architect` or `reviewer_fix`), its `inputOrigins` (finding 04), its `diffSummary` as the version's `changeSummary` (errata 2026-12-21), `job_id` and `requirement_rev`, and move the head.
   - A draft (and a `from_proposal` result) also inserts its `proposedRequirement` as a new revision from the project counter (`source: "draft"`, `confirmed: false`).
   - An Architect result is applied only when `search.status = OPTIMAL`, strictly better, eligible and with a priced baseline (A§10.8 step 6).
   - Mark the proposal `applied`.
5. Undo moves the head back and restores the requirement pointer as in §5.5.

**Client checks around apply** (DEV-2 §3, finding 16). The client records `clientRev` and the effective basis when it starts a job. Before calling apply it flushes autosave and checks again: a changed head, requirement or basis shows the diff instead of calling. On the `201` it compares the echoed `clientRev` with its current one. Edits typed during the call (`rev > clientRev`) are rebased by entity ID onto the new version and stay pending; they are never overwritten. A proof or a scale option computed at another basis is never reused.

### 5.9 AI read models

| Request | Response |
|---|---|
| `GET /api/advisor/threads/:id` | `{ "threadId", "projectId", "messages": AdvisorMessage[] }` (last 50) |
| `GET /api/reports/:id` | `DecisionReport` (rendered segments with links; `status: "degraded"` when the AI explanation was withheld) |
| `GET /api/findings?projectId=prj_…&versionId=ver_…` or `…&proposalId=prp_…` (exactly one; errata 2026-12-19) | `{ "findings": Finding[] }` (checklist G5 + reviewer R1, severity-sorted, each with its `target`). A `versionId` query also returns the reviewer findings of the proposal that version was applied from; a `proposalId` query returns that proposal's reviewer findings |

### 5.10 Traces and budget

- **`GET /api/traces/:traceId`** → `{ "traceId", "jobId", "spans": TraceSpan[], "gaps": [ { "kind": "preview_spans_not_recorded", "count": 12 } ] }` ordered by `startedAt`. Spans left `open` by a crashed process are shown as `abandoned`. Prompt text is not inline; each LLM span carries `promptVersion`, `promptHash` and a `promptRef`.
- **`GET /api/traces/:traceId/spans/:spanId/prompt`** (project-restricted, A§12.4) → `{ "promptVersion", "promptHash", "redactedMessages": [ { "role": "system" | "user" | "assistant", "text": "…" } ], "retrievalManifest": RetrievalManifest | null, "expiresAt": "…" }` (errata 2026-12-21: a request may carry `assistant` turns, such as history or a repair, as `LLMMessage` allows; a task that retrieves nothing, such as `extract` or `advisor_plan`, has no manifest).
  - Access codes, keys and other projects' data are never present; the user's own requirement text is shown to members of that project only.
  - Records expire after the evaluation/demo retention window (7 days [GD]), without deleting the evidence behind retained reports.
- **`GET /api/projects/:id/traces?limit=50`** → `{ "runs": [ { "traceId", "jobId", "kind", "status", "startedAt", "durationMs", "llmCalls", "tokensIn", "tokensOut", "llmCostMicroUsd", "engineRuns", "origin" } ] }`. `llmCostMicroUsd` is summed from the job's **ledger** rows (job and attempt are stored on every reservation), not from spans, so a crash before a span flush cannot hide spend.
- **`GET /api/budget`** → `BudgetSummary` (§3.8).
  - In preview the totals are zero and `state` is `ok`; simulated calls are listed with `costMicroUsd: 0` and `origin: "fixture"`, never as live spend.
  - On T1, `state` is `unreconciled` until the one opening entry exists; paid calls are refused with `E_LEDGER_UNRECONCILED` until then.

### 5.11 Import

**`POST /api/import`** — request `{ "projectId": "prj_…" | null, "name": "Imported", "file": ArchitectureExport }` (§3.1).

- **Response:** `201 { "projectId", "version": SavedVersion }`.
- **Validation:**
  - `name` is sanitised and checked as for a rename (§5.4; errata 2026-12-21);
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
| Sequence | `seq` is allocated by one counter per job (`jobs.last_seq`, incremented in the same transaction that inserts the `job_events` row), so writers never collide or leave gaps; a rolled-back append also rolls back its number. Only the attempt that owns the job may append: every append runs inside the ownership check (running status, attempt, owner, unexpired lease and deadline, DEV-4 §3.5) |
| Order and replay | On connect the server authorises the project, **subscribes first**, then catches up from the durable cursor: every event with `seq > Last-Event-ID` (header or `?lastEventId=`). Each wake-up **and each heartbeat** re-queries `seq > lastSent`; events are deduplicated by `seq`, so an event committed between the catch-up query and the subscription is never lost |
| Terminal state | The final job status, its `result` and its `done` event are written **once**, in one transaction, by `finalise()` (DEV-4 §3.5). A stream whose cursor already includes `done` closes immediately, including a reconnect after the final ID |
| Heartbeat | A comment line `: ping` every 15 s (also triggers the re-query above) |
| Termination | After `done` the server closes the stream; clients must not reconnect after `done` |
| Content rule | Metadata, verified candidates and validated content only. Never raw model text, tool arguments or unverified prices, including during replay (A§7.4) |
| Client | `apps/web/src/sse/` uses `EventSource`; on error it reconnects with backoff 1 s → 2 s → 4 s (max 10 s), resumes from the last seen `id` and ignores duplicate `seq` values |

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

## 7. Preview worker contract (Comlink, `apps/web/src/workers/engine.worker.ts`)

```ts
// [GD] the worker is initialised from one versioned preview bundle; GET /api/preview-bundle returns exactly this type (§5.3)
type KnowledgeSubset = Pick<Knowledge, 'digest' | 'traits' | 'rules' | 'capabilities' | 'checklist'>;   // what G4, G5 and policyFor read
type PreviewBundle = { version: string; digest: string; bundles: Bundles; knowledge: KnowledgeSubset };
type PreviewPolicy = { requirement: ConfirmedRequirement | null; traits: TraitId[] };   // the confirmed revision being edited
interface PreviewWorkerApi {
  init(bundle: PreviewBundle): Promise<{ engineVersion: string; digests: MetaResponse['digests'] }>;   // [errata 2026-12-21] as /api/meta (§5.2)
  setPolicy(policy: PreviewPolicy): Promise<{ policyRev: number }>;   // requirement or trait edit; never touches the engine
  evaluate(req: { seq: number; input: EngineInput }): Promise<{ seq: number; inputHash: string; result: EngineResult;
                                                                findings: ComputedFinding[]; coverage: CoverageReport | null; durationMs: number }>;
  recheckPolicy(req: { seq: number; result: ValidResult; doc: ArchitectureDoc })   // after setPolicy: G4 + G5 only,
    : Promise<{ seq: number; findings: ComputedFinding[]; coverage: CoverageReport | null }>; // same inputHash, same resultHash
  surgePreview(req: { seq: number; input: EngineInput; multipliers: number[]; mode: 'sustained' | 'burst';
                      durationSec?: number })   // [errata 2026-12-21] burst only, > 0; omitted → as §5.7 resolves it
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

| Signature | Package (owner) | Called by |
|---|---|---|
| `evaluate(input: EngineInput, bundles: Bundles): EngineResult` | engine (E1) | worker, server, scenarios, optimizer, eval |
| `canonicalise(input, bundles): { json: string; inputHash: string }` | engine (E1) | server (run cache), eval |
| `explain(result: ValidResult, pointer: string): Derivation` — defined for pointers in `result.derivations`; callers check first (the server answers 404, the worker `null`) | engine (E1) | server derivations route, worker |
| `validate(doc, bundles): Issue[]` (G1, G2) | engine (E1) | server saves, ai (draft repair), import |
| `crossCheckExtraction(text, spec, ctx: { answers, profile, requiredInputs, clarificationId? }): G0Report` — a draft with answers re-runs G0 on the same text (errata 2026-12-21); `clarificationId` is the server-generated `clr_` ID G0 stamps on a clarification it raises, because a pure function cannot mint one, and G0 throws without it rather than invent one [contract-change 1.1.0] | quality (E3) | ai draft/advisor |
| `evaluatePredicate(predicateId, doc, result, policy, bundles): PredicateOutcome` | knowledge (E4; the `apigw_to_alb` predicate by E1) | quality G4, scenarios eligibility, optimizer search, worker |
| `coverage(spec, doc, result, k: KnowledgeSubset, policy, bundles): CoverageReport` (G4) — a report over `evaluatePredicate` | quality (E4) | ai draft, server project view, worker |
| `checklist(doc, result, policy, k: KnowledgeSubset, bundles, counterfactuals?): ComputedFinding[]` (G5; traits from `policy.traits`; the server adds the target when it stores them) | quality (E1 engine-facing rules, E4 catalogue data) | worker, server saves, ai |
| `ground(claims: ClaimSet, ctx: GroundingContext): GroundingReport` (G6, G7, G8) | quality (E3) | ai pipelines |
| `sizeAll(input, target, bundles, policy): SizingResult` — always returns a valid `asBuilt` | optimizer (E1) | scenarios, ai draft, Architect, sample builder |
| `applyMove(doc, move): ArchitectureDoc \| MoveError` — new edges from `edgeId()` | optimizer (E1) | optimizer, ai Architect merge, scenarios swap |
| `declareSpace(baseline, request, bundles, policy): DeclaredSpace` (pure: no `scopeId`, errata 2026-12-21) | optimizer (E1) | server (`declareScope` port, which assigns `scopeId`) |
| `enumerate(input, space, bundles, policy, resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary, EnumerateControl \| undefined>` (pure) | optimizer (E1) | server `search` port in Piscina (Architect, alternatives, continue) |
| `surge(basis, spec, bundles, policy)`, `scaling(basis, nodeId, bundles, policy)`, `swap(basis, target, bundles, policy)`, `compare(target, options, bundles, policy)` → `ScenarioComputation` (pure: no IDs, no clock; typed as in A§11.5) | scenarios (E1) | server scenario service (assigns IDs, persists): the §5.7 routes and the `scenarios` port |
| `nextAction(target: FixTarget \| undefined, assess: (nodeId, moveId) => Trial): NextAction` (A§9.7.1, §3.4) | scenarios (E1) | compare |
| `deriveTraits(spec, doc, workload): TraitId[]` | knowledge (E4) | ai, quality |
| `policyFor(requirement, locks, k)`, `proposedPolicy(confirmed, extracted, k)` → `PolicyContext`; `policyDigest(policy)` [GD] | knowledge (E4) | server (per job and per scenario request; the proposal store, claim and replay for the digest), worker, ai draft |
| `retrieve(request: RetrievalRequest, approved: Knowledge): KnowledgeContext` | knowledge (E4; task keys with E3) | ai pipelines (through the port), eval (T-22) |
| `conceptCatalog(approved: Knowledge): ConceptCatalogEntry[]` [GD] | knowledge (E4) | `advisor_plan` context and plan validation (E3), eval (T-22) |
| `resolveEdgeRule(rules, source, target, mode?)`, `createPricingProvider(pricing): PricingProvider`, `loadBundles(raw)` (§3.2) | catalog (E1) | engine (V3, cost), web canvas, DSL parser, server |
| `edgeId(source, target, taken)`, `toBasisRequest(view)` | domain (E4 steward) | web canvas, DSL parser, optimizer rewrites; every basis request |
| `LLMClient.call<T>(req: LLMRequest<T>): Promise<LLMResult<T>>` | llm (E3) | ai pipelines, `tools/probe` |
| `BudgetLedgerPort`, `LlmSpanPort`, `PromptStorePort`, `LlmCachePort` [GD] (errata 2026-12-21) | server (E4); in-memory doubles in llm tests (E3) | `LLMClient` |
| `buildDeps(job: JobContext): PipelineDeps` — the asynchronous ports below | server (E4) | job runner |
| `runDraft`, `runAdvise`, `runReport`, `runArchitect`, `runReview` `(job: JobContext, deps: PipelineDeps): AsyncGenerator<PipelineEvent, JobOutcome>` | ai (E3) | job runner (E4) |

`PipelineDeps` [GD] is the only way pipelines reach the outside world:

```ts
// Pure package functions (synchronous, deterministic, no I/O), declared so this block type-checks with §3. The server runs
// them in the compute pool; pipelines reach them only through the asynchronous ports below (finding N3). [errata 2026-12-21]
// The exceptions are coverage and checklist, which are cheap: pipelines call them in-process with deps.knowledge.k,
// deps.bundles and the job's (or a draft's proposed) policy.
declare function evaluate(input: EngineInput, bundles: Bundles): EngineResult;
declare function validate(doc: ArchitectureDoc, bundles: Bundles): Issue[];
declare function explain(result: ValidResult, pointer: string): Derivation;   // pointer ∈ result.derivations (callers check)
declare function sizeAll(input: EngineInput, target: SizingTarget, bundles: Bundles, policy: PolicyContext): SizingResult;
declare function applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError;
declare function declareSpace(baseline: EngineInput, request: SpaceRequest, bundles: Bundles, policy: PolicyContext): DeclaredSpace;
// [errata 2026-12-21] The search port passes a stop to next() at the attempt deadline or on cancel (§3.5 "Stops").
type EnumerateControl = { stop?: 'deadline' | 'cancelled' };
declare function enumerate(input: EngineInput, space: SearchSpace, bundles: Bundles, policy: PolicyContext,
                           resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary, EnumerateControl | undefined>;
declare function coverage(spec: RequirementSpec, doc: ArchitectureDoc, result: ValidResult, k: KnowledgeSubset,
                          policy: PolicyContext, bundles: Bundles): CoverageReport;                       // G4
declare function checklist(doc: ArchitectureDoc, result: ValidResult, policy: PolicyContext, k: KnowledgeSubset,
                           bundles: Bundles, counterfactuals?: Counterfactual[]): ComputedFinding[];      // G5

// [GD] Server adapters (apps/server/src/jobs/deps.ts), built per job by buildDeps(job). Every port that computes in the pool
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
  declareScope(baseline: RunRef, request: SpaceRequest): Promise<SearchScope>;       // assigns scopeId; stores the scope with
                                                                                    // the job's policy and proposal reference (§3.5)
  search(scope: SearchScope, resume?: ContinuationRecord): SearchStream;             // stops before the attempt deadline
};
type ScenarioRequest =
  | { kind: 'surge'; basis: BasisRequest; spec: SurgeRequest }                       // basis must be 1×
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
// [errata 2026-12-21] `schema` types the value (A§11.5). The request also names its prompt version (fixture match, span, cache
// entry) and the retrieval manifest stored with the redacted prompt record (§5.10).
type LLMMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type LLMRequest<T> = { task: TaskId; schema: ZodType<T>; promptVersion: string;          // the prompt file's version, e.g. 'extract@v1'
                       retrievalManifest: RetrievalManifest | null;                    // null when the task retrieves nothing
                       projectId: string; contextHash: string; tags?: string[]; messages: LLMMessage[] };
type LLMClient = { call<T>(req: LLMRequest<T>): Promise<LLMResult<T>> };
// [GD, errata 2026-12-21] The LLM client's ports (DEV-3 E3-D1-02). The server implements them with PostgreSQL (DEV-4 §3.7) and
// builds them per job, binding the attempt's owner so every write runs inside its ownership check; llm tests use in-memory doubles.
type LedgerReservation = { jobId: string | null; attempt: number | null; task: TaskId | null;   // null for the probe and T1 opening
                           model: string; microUsd: number;                // a true upper bound, rounded up to the micro-USD
                           tag: string | null; keyClass: 'main' | 'demo';
                           keySpendBeforeMicroUsd: number | null };        // serialised mode only (DEV-3 §4)
type LedgerSettlement = { spanId: string | null;                           // the attempt's LLM span (budget_ledger.span_id)
                          costSource: 'proxy' | 'usage_rates' | null; gatewayKeySpendMicroUsd: number | null;
                          proxyCallId: string | null; attemptedRetries: number | null; attemptedFallbacks: number | null;
                          maxAttempts: number | null };                    // the billing bound's (source 1); null under hard caps
type BudgetLedgerPort = {
  reserve(r: LedgerReservation): Promise<{ ok: true; reservationId: string }   // the row's led_ ID
    | { ok: false; code: 'E_BUDGET_BLOCKED' | 'E_LEDGER_UNRECONCILED' | 'E_BOUND_EXCEEDED' }>;
  settle(reservationId: string, costMicroUsd: number | null, meta: LedgerSettlement): Promise<void>;   // null cost → 'unknown'
  release(reservationId: string): Promise<void>;                          // never sent: a budget, context or cache decision
};
type LlmSpanPort = {   // one spn_ span per attempt, inserted 'open' with its ledgerId before the transport call
  open(span: { task: TaskId; ledgerId: string | null; attempt: number; origin: LLMResult<unknown>['origin']; model: string;
               promptVersion: string; promptHash: string }): Promise<{ spanId: string }>;
  close(spanId: string, status: 'ok' | 'error', llm: NonNullable<TraceSpan['llm']>): Promise<void>;
};
type PromptStorePort = {   // the restricted, redacted prompt record (llm_prompts); resolves to its prm_ ID, the span's promptRef
  save(record: { spanId: string; promptVersion: string; promptHash: string;
                 redactedMessages: { role: LLMMessage['role']; text: string }[]; retrievalManifest: RetrievalManifest | null })
    : Promise<string>;
};
type LlmCachePort = {   // the exact response cache (llm_cache): admitted, validated content only, always scoped by project
  get(projectId: string, keyHash: string): Promise<{ response: unknown; usage: LLMResult<unknown>['usage'] } | null>;
  put(entry: { projectId: string; keyHash: string; model: string; promptVersion: string; contextHash: string;
               response: unknown; usage: LLMResult<unknown>['usage'] }): Promise<void>;
};
// [errata 2026-12-21] start() resolves once an LLM or job-stage span is stored 'open', before the work starts; other kinds are
// buffered (DEV-4 §3.7). parentId names the enclosing span.
type SpanFactory = { start(kind: TraceSpan['kind'], name: string, attrs?: TraceSpan['attrs'], parentId?: string)
                       : Promise<{ spanId: string; end(status: 'ok' | 'error', attrs?: TraceSpan['attrs']): Promise<void> }> };
type CheckpointStore = { load(): Promise<Record<string, unknown>>; save(stepId: string, data: unknown): Promise<void> };
type PipelineDeps = {
  llm: LLMClient; engine: EnginePort; optimizer: OptimizerPort; scenarios: ScenarioPort; knowledge: KnowledgePort;
  bundles: Bundles;                                     // immutable, loaded once at startup; the policy is in JobContext
  store: { saveCandidate(e: ComputedCandidate): Promise<void>;         // agent candidates; assigns candidateId, appends the event
           saveReport(r: DecisionReport): Promise<string>; saveAdvisorMessage(m: AdvisorMessage): Promise<string>;
           // [GD, errata 2026-12-19] Review jobs only. The adapter attaches the reviewed subject as the target (JobContext.proposal,
           // otherwise the job's version), the IDs and status 'open'; a pipeline never names a target.
           saveFindings(f: ComputedFinding[]): Promise<Finding[]>;
           saveProposal(p: ProposalRecord): Promise<string> };   // proposals table, never a version
  span: SpanFactory; checkpoint: CheckpointStore;       // every write runs inside the attempt's ownership check
};
type Pipeline = (job: JobContext, deps: PipelineDeps) => AsyncGenerator<PipelineEvent, JobOutcome>;
declare const runDraft: Pipeline, runAdvise: Pipeline, runReport: Pipeline, runArchitect: Pipeline, runReview: Pipeline;
```

- **Pipelines** never import `apps/server` or the database driver. Only `POST /api/jobs/:id/apply` turns a proposal into a graph version.
- **Pool boundary.** Pure functions stay synchronous and run in Piscina. A port awaits the pool task, persists, appends its event and only then resolves.
- **Search port.** `search()` consumes the pool task's `SearchEvent` stream over a `MessagePort`:
  - it stores each candidate, deduplicated by `(job, branch, position)`, and assigns its `candidateId` (errata 2026-12-21);
  - it persists each checkpoint record before acknowledging the next event;
  - at the attempt deadline or on cancel it passes `{ stop }` to the generator's `next()` and takes the `INCOMPLETE` summary it returns;
  - it resolves `done` after writing the coverage record, which carries the continuation when the search is INCOMPLETE.

  The `alternatives` and `continue` jobs use the same port without a pipeline.

## 9. PostgreSQL schema (Drizzle; DDL shown for review)

```sql
CREATE TABLE projects (
  id text PRIMARY KEY, access_scope text NOT NULL CHECK (access_scope IN ('team','judge','sample')),
  name text NOT NULL, head_version_id text, requirement_rev integer,
  requirement_rev_seq integer NOT NULL DEFAULT 0,   -- last allocated revision: monotonic, independent of the pointer (§5.4)
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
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
  kind text NOT NULL CHECK (kind IN ('draft','advise','report','architect','review','alternatives')),
  status text NOT NULL CHECK (status IN ('queued','running','succeeded','degraded','failed','blocked','cancelled')),
  input jsonb NOT NULL, input_hash text NOT NULL, checkpoint jsonb NOT NULL DEFAULT '{}',
  idempotency_key text NOT NULL, basis_id text, requirement_rev integer, client_rev integer,
  baseline_input_hash text, baseline_run_id text, destination_head_id text,   -- Architect baseline and apply target (§3.8)
  proposal_id text,                          -- [GD] input.proposalId, or inherited by a continue job through resumeOf;
                                             -- its foreign key is added after proposals exists (jobs_proposal_fk below)
  dispatched_at timestamptz,               -- transactional outbox: null = not yet handed to the queue
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 2),   -- at most 2 attempts (DEV-4 §3.5); with status,
                                           -- lease_owner, lease_expires_at and attempt_deadline: the ownership check
  lease_owner text,                        -- NULL whenever the job is not running: requeue and finalise revoke it atomically
  CHECK (status = 'running' OR lease_owner IS NULL),
  lease_expires_at timestamptz, attempt_deadline timestamptz, job_deadline timestamptz,
  remaining jsonb NOT NULL DEFAULT '{}',   -- work allowance (llmCalls, repairs, searchEvaluations), charged at dispatch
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
  doc jsonb NOT NULL, doc_hash text NOT NULL, input_hash text NOT NULL, proposed_requirement jsonb, checks jsonb NOT NULL,
  diff_summary text NOT NULL,                  -- [GD] ReadyToApply.diffSummary; becomes graph_versions.change_summary on apply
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
  id text PRIMARY KEY, thread_id text NOT NULL REFERENCES advisor_threads(id), version_id text NOT NULL REFERENCES graph_versions(id),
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
  CHECK ((branch_id IS NULL) = (position_index IS NULL)),        -- a position has both parts, so candidate_evals_position dedupes it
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
  llm_attempt integer,                          -- TraceSpan.llm.attempt, the attempt within one model call; `attempt` is the job's
  served_model text, served_deployment_id text, cost_source text,   -- x-litellm-model-group, x-litellm-model-id; 'proxy' | 'usage_rates' (§3.8)
  attempted_retries integer, attempted_fallbacks integer,           -- x-litellm-attempted-retries / -fallbacks; null = header absent
  editor_session_id text, preview_seq integer);   -- browser preview spans, stored in the save transaction (§5.5)
CREATE INDEX trace_spans_trace ON trace_spans (trace_id, started_at);
CREATE UNIQUE INDEX trace_spans_preview ON trace_spans (project_id, editor_session_id, preview_seq) WHERE preview_seq IS NOT NULL;
CREATE TABLE llm_prompts (                  -- restricted, redacted prompt records for the prompt inspector (A§12.4)
  id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id), span_id text NOT NULL,
  prompt_version text NOT NULL, prompt_hash text NOT NULL, redacted_messages jsonb NOT NULL,
  retrieval_manifest jsonb,                  -- null when the task retrieves nothing (§8 LLMRequest, §5.10)
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE llm_cache (
  project_id text NOT NULL, key_hash text NOT NULL, model text NOT NULL, prompt_version text NOT NULL, context_hash text NOT NULL,
  response jsonb NOT NULL, usage jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (project_id, key_hash));
CREATE TABLE budget_ledger (                -- the source of truth for spend; job spend = sum of the job's rows
  id text PRIMARY KEY, job_id text, attempt integer, task text, span_id text, model text NOT NULL,
  reserved_micro_usd bigint NOT NULL, cost_micro_usd bigint,
  cost_source text, gateway_key_spend_micro_usd bigint,   -- from the proxy's cost headers, for reconciliation
  proxy_call_id text, proxy_retries integer, proxy_fallbacks integer,   -- [GD] x-litellm-call-id and attempted retries / fallbacks
  key_class text NOT NULL DEFAULT 'main' CHECK (key_class IN ('main','demo','probe')),   -- [GD] LLM_API_KEY or LLM_API_KEY_DEMO;
                                             -- 'probe' only on the T1 opening row: the probe's own key (errata 2026-12-21)
  key_spend_before_micro_usd bigint,         -- [GD] the key's spend captured under its lock before sending (serialised mode)
  status text NOT NULL CHECK (status IN ('reserved','settled','released','unknown','exceeded')), tag text,
  cleared_reason text,                       -- [GD] set by E4 when an 'exceeded' row is cleared after a reviewed rates.json change
  evidence_ref text,                         -- [GD] the opening row's probe report (ledger-opening --source), or the
                                             -- organisers' log that resolved an 'unknown' row (errata 2026-12-21)
  CHECK ((key_class = 'probe') = (tag IS NOT DISTINCT FROM 'opening')),
  CHECK (tag IS DISTINCT FROM 'opening' OR status IN ('settled','unknown')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX budget_ledger_one_opening ON budget_ledger ((tag)) WHERE tag = 'opening';   -- T1 opening balance, once
CREATE TABLE gateway_keys (                 -- [GD, errata 2026-12-19] per-key state shared by every process on T1 (DEV-3 §4)
  key_class text PRIMARY KEY CHECK (key_class IN ('main','demo')),
  serialised_since timestamptz,              -- set by the first response without x-litellm-call-id; never cleared automatically
  serialised_reason text);
```

- **Queue.** pg-boss creates and owns its own `pgboss` schema. Our `jobs` table is the domain record and the outbox; the pg-boss message carries only `{ jobId }` and is sent by the dispatcher (DEV-4 §3.5).
- **Budget reservations.** They take a transaction-scoped advisory lock, so two attempts can never jointly exceed the cap (A§10.2).
  - Each reservation runs inside the attempt's ownership transaction and decrements `jobs.remaining` there, so the work allowance is charged at dispatch (DEV-4 §3.5).
  - Every row carries the job, attempt and task, so spend stays explainable after a crash.
  - The T1 opening row is an ordinary `settled` or `unknown` row and is counted exactly once. `tools/ledger-opening.ts` writes it (DEV-4 §3.7, errata 2026-12-21) with:
    - `tag = 'opening'` and `key_class = 'probe'`: the probe spent on its own key, so no per-key serialised-mode rule on `main` or `demo` (DEV-3 §4) waits for this row;
    - `job_id`, `attempt`, `task` and `span_id` NULL, and `model = 'probe'`;
    - `reserved_micro_usd` = the amount, and `cost_micro_usd` = the amount when `settled` or NULL when `unknown`;
    - `evidence_ref` = the probe report reference.
  - Two CHECKs keep `key_class = 'probe'` for that row only and its status `settled` or `unknown`.
- **Gateway keys** (errata 2026-12-21). No rows are seeded, and a key without a row is not serialised. The first response without `x-litellm-call-id` upserts its key's row: `INSERT INTO gateway_keys (key_class, serialised_since, serialised_reason) VALUES ($1, now(), $2) ON CONFLICT (key_class) DO UPDATE SET serialised_since = COALESCE(gateway_keys.serialised_since, EXCLUDED.serialised_since), serialised_reason = COALESCE(gateway_keys.serialised_reason, EXCLUDED.serialised_reason)`.
- **Constraint names** are not part of the contract, except `jobs_proposal_fk` (errata 2026-12-21). Check 13 compares definitions, not names: this DDL gets PostgreSQL's names, such as `graph_versions_project_id_fkey`, while the Drizzle migration names foreign keys `<table>_<column>_<referenced table>_<column>_fk`, such as `graph_versions_project_id_projects_id_fk`.

## 10. Contract verification (CI job `contracts`, owner E4)

Each check is **enabled on the day its producer delivers**. Before that day the check runs against committed fixtures and route contracts only, and the daily gate matrix in [DAILY-PLAN.md](./DAILY-PLAN.md) §1 says so. From `rc-1` every check runs against the real producers. No hard gate may be missing, empty or quarantined.

| # | Check | Real producer from |
|---|---|---|
| 1 | Parse every file in `packages/domain/fixtures/**`, `fixtures/api/**` and `fixtures/llm/**` with its Zod schema; the I1 fixture's total equals the sum of its eight line items in micro-USD | D1 |
| 2 | Generate OpenAPI from the Fastify route schemas and fail on drift against the committed `docs/openapi.json` (regenerated in the same commit) | D1 |
| 3 | Type-check the server routes against `packages/domain` (no `any` at route boundaries; ESLint rule) | D1 |
| 4 | Edge IDs: `edgeId()` on two 40-character node IDs, collisions and the DSL parser always yields slugs ≤ 40 characters; a node swap target `queueWorker` is rejected | D1 |
| 5 | Save round trip: verified, invalid and pending (forced timeout → explicit run → reload shows `verified`, no second version) | D1 (pending path D2) |
| 6 | SSE replay: a scripted job emits 10 events; reconnecting with `Last-Event-ID: 4` yields 5–10 exactly once; a terminal commit during connection is delivered; reconnecting after the final ID closes at once | D3 (route contract with a stub from D1) |
| 7 | Export/import round trip: `ArchitectureExport` → `POST /api/import` → identical `inputHash` and `resultHash`; an assumed and a user-confirmed equal value keep their origins | D4 (import route) |
| 8 | Registry check: every `MoveId` in the move library and in the §9.7.1 `fixes` table exists in the union; every `FixKey` is valid (A§13.1); every checklist `predicateId` exists | D4 |
| 9 | LLM schema check: every task schema in `TASK_OUTPUT_SCHEMA` (§3.7) compiles with the pinned JSON Schema converter [GD-23], for input and output, and lets a model author no numeric metric, verdict, ranking, recommendation or URL (errata 2026-12-21). Anywhere in the JSON Schema, through unions, arrays and records: no property name, and no record key declared by an enum or literal, with a camelCase, snake_case or kebab-case token (or a token's singular) in `LLM_PROPERTY_DENYLIST` (`packages/domain/src/llm-schema-check.ts`, the list of record: `cost`, `price`, `pricing`, `usd`, `budget`, `rps`, `qps`, `tps`, `throughput`, `utilisation`, `utilization`, `rho`, `latency`, `headroom`, `capacity`, `margin`, `verdict`, `feasibility`, `feasible`, `infeasible`, `healthy`, `rank`, `ranking`, `ranked`, `score`, `recommendation`, `recommended`, `winner`, `best`, `preferred`, `url`, `uri`, `href`, `link`); no `number` or `integer` type; no `uri`, `url`, `uri-reference`, `iri` or `iri-reference` format | D1 |
| 10 | Scenario persistence: a stored `ScenarioSet` reloads byte-identical with blocked, unpriced and resized options; a basis at 3× is applied once (1× → 3× → scale → swap → 1×) | D4 |
| 11 | Pipeline adapters (finding N3): `apps/server/src/jobs/deps.ts` implements `PipelineDeps`; the runner drives `runReport` and an Architect search interrupted after two B10-01 sizings and continued in a fresh process. All of it type-checks with no `as` casts (`@typescript-eslint/consistent-type-assertions: never` in `jobs/**` and `packages/ai/**`) | D3 (report), D4 (search) |
| 12 | Preview bundle (finding 14): `fixtures/api/preview-bundle.json` parses as `PreviewBundle` and initialises the worker unchanged; a policy-only refresh (`setPolicy` + `recheckPolicy`) changes findings but neither `inputHash` nor `resultHash` | D2 |
| 13 | Schema (errata 2026-12-19): the §9 DDL, extracted from this document, runs on an empty PostgreSQL 16 database (the CI service container) and creates every table and foreign key, including `jobs_proposal_fk` after both `jobs` and `proposals` exist; the Drizzle migrations create the same tables and columns | D1 |
