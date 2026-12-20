# Developer 1 (E1) · Engine lead

> Your files:
>
> - `packages/engine`, `packages/scenarios`, `packages/optimizer`.
> - The code in `packages/catalog`: loaders, schemas, `PricingProvider`, `resolveEdgeRule`.
> - Your gates: G1/G2 in `engine/validate`, the G5 evaluator in `packages/quality`, and G9/G10 in `optimizer`.
> - The `apigw_to_alb` predicate in `packages/knowledge/src/predicates/`.
> - The B7 random-graph generator, the property and cross-runtime tests, and the 13 P0 family component cards.
>
> You are accountable for `tools/pricing-snapshot`; E4 implements and runs it on D2 from your price-ID mapping. Design authority: A§5, A§8, A§9 and A§10.8 in [ARCHITECTURE.md](../ARCHITECTURE.md) (including the 2026-12-18 errata). Day-level expectations: [DAILY-PLAN.md](./DAILY-PLAN.md). Nothing here is implemented yet.

## 1. Role summary

| Aspect | Detail |
|---|---|
| Primary ownership | Deterministic core: everything that produces a number, verdict, ranking, recommendation or proof |
| Secondary responsibilities | Review E4's catalog and registry data PRs. Second reviewer of E4's rules, reference designs and checklist, 7 of E4's 11 P0-lite cards (D3) and E3's I1 mock fixtures; E2 now reviews the pattern cards (DAILY-PLAN §2, errata 2026-12-19). Pair with E2 on the preview worker (D2); support E3's Architect merge (D4) |
| Technologies | TypeScript (strict), Zod, `@noble/hashes`, Vitest, fast-check, Playwright (cross-runtime test), Piscina (the enumerator runs in the server pool, but your code stays pure) |
| Hard constraints | **Pure functions only:** no I/O, no clock, no randomness, no `Math.exp`, `Math.log`, `Math.pow`, `Math.sqrt` or `**` (A§8.2). **Inputs:** bundles and the pinned `PolicyContext` arrive as parameters. **Outputs:** scenario functions return a pure `ScenarioComputation` (no IDs, no clock); the server assigns IDs. **Failure mode:** invalid input never throws; it returns structured issues |
| Depends on | **E4:** catalog/registry data verification (D2), pricing snapshot v1 (D2), oracle goldens (D2, D4), G5 rule data (D4), knowledge predicates and `PolicyContext` content (D4; stub until then). **E3:** the I1 mock fixtures (D1 13:00). Until they land, use the fixtures named in each task |
| Consumed by | E2 preview worker (D2), E4 server routes (D1 onward), E3 pipelines (D3 onward), `tools/eval` (D4) |
| Integration duties | Keep `evaluate()` and the scenario/optimizer signatures exactly as in [CONTRACTS.md](./CONTRACTS.md) §8. Publish the engine semver in every result. On any formula change, bump it and update the recorded result hashes in the same commit (expected values change only through the oracle log). Every rewrite creates edges with `edgeId()` |
| Testing duties | Unit tests per archetype and formula, written **with** each feature. Golden suite runner (the oracle owns expected values). Property and metamorphic tests (B7): generators and properties added per archetype from D2, 1,000 seeded inputs run in both runtimes on D5A. Cross-runtime hash test. Hidden-input fuzzing (T-07). B4/B10 runners for T-12–T-14 |

## 2. Package layout you create

```text
packages/catalog/src/
  schemas.ts          catalog-internal file shapes only (the price map, data-file wrappers); the §3.2 schemas (VariantDef, TierDef,
                      CapacityEntry, LatencyEntry, PriceEntry, PricingSnapshot, AssumptionEntry, SwapRule, EdgeRule, MoveDef,
                      CatalogFamily) are imported from @systemcraft/domain
  load.ts             loadBundles(raw) → { bundles, selectable, palettePrices } | { issues } (validates, computes digests)
  pricing.ts          createPricingProvider(pricing) → PricingProvider: price(priceId), walkTiers(qty, tiers), extendLine(qty, unitPriceUsd) → bigint micro-USD
  data/               variants/*.json, tiers/*.json, capacity.json, latency.json, swap-matrix.json, moves.json,
                      edge-rules.json, assumptions.json, price-map.json, pricing/<snapshotId>.json   (data owned with E4)
packages/engine/src/
  index.ts            evaluate, canonicalise, explain, validate
  canonical/          canonicalise.ts, hash.ts, numeric.ts (finite checks, −0, E_NUMERIC_RANGE)
  validate/           v01-catalog.ts … v11-limits.ts, issues.ts, implied-edges.ts (R-CA before V4/V5)
  resolve/            resolve.ts (variant, tier, defaults with origin, assumptions applied)
  graph/              order.ts (Kahn, ID tie-break), carries.ts (auto inference), routing.ts (defaults per source archetype)
  regimes/            regimes.ts (baseline, peak, surge, recovery), clock.ts (disjoint intervals, A§8.4 clock model)
  propagate/          seed.ts, transfer/<archetype>.ts, route.ts (split, fan-out, classMap, calls, retries), batch.ts (file units)
  queue/              fluid.ts (interval balance, departures, recovery), sqs-units.ts, kinesis-shards.ts
  capacity/           <archetype>.ts, shared-pools.ts, health.ts (unrounded classification)
  latency/            erlang.ts (Erlang B recursion → C, W_q), delay.ts, path.ts (slowest active sync path, T_mean), completion.ts
  cost/               elasticity.ts, quantities.ts, lines.ts, tiers-scope.ts (aggregate before walking), allocate.ts
  ceilings/           beta.ts (unit-load pass), bisect.ts (monotone, bracketed only)
  verdict/            checks.ts, kleene.ts (FAIL > UNAVAILABLE > PASS)
  derivations/        registry.ts (formulaId → expression), explain.ts (pointer → Derivation)
  assemble/           assemble.ts, result-hash.ts
packages/scenarios/src/   surge.ts, scaling.ts, swap.ts (type, queueWorker), compare.ts, eligibility.ts (PolicyContext), rank.ts,
                          nofit.ts (§9.7.1); failure diagnostics reuse EngineInput and evaluate (no IDs, no clock)
packages/optimizer/src/   moves/<moveId>.ts (incl. apigw_to_alb.ts), apply-move.ts (new edges via edgeId()), sizer/size-all.ts,
                          space/declare.ts (presets i1_ingress, b10_01), enumerate/enumerate.ts (policy-aware, resumable),
                          bounds/{capacity,latency,cost}.ts, certificate/g9.ts, alternatives/g10.ts
packages/catalog/src/     resolve-edge-rule.ts (the single first-match resolver, CONTRACTS §3.2), pricing.ts (PricingProvider)
packages/quality/src/     g5/evaluate.ts (rule predicates; data from knowledge; COST-04/06 read caller-supplied counterfactuals)
                          — G1/G2 live in engine/validate and G9/G10 in optimizer (A§4.4)
packages/knowledge/src/predicates/apigw-to-alb.ts   the one shared ALB eligibility predicate (you author it, E4 reviews; pure)
```

## 3. Engine formula reference (what you implement and why)

Every formula below is documented in A§8 and exposed through `explain()` with a `formulaId`. The justification column is what the "How the engine works" page and the eval report repeat; do not invent formulas outside this table without an ADR.

| formulaId | Formula | Engineering justification | Assumptions and limits |
|---|---|---|---|
| `seed.client` | reads = R·share·r, writes = R·share·(1 − r), shares normalised over request clients | Definition of the workload's read share; conservation at the entry | Batch and scheduler sources seed separately and never take a share of live RPS |
| `route.split` / `route.fanout` | Split pool by normalised weight; each fan-out edge gets its share of the original flow | "A read takes one path, a write reaches every store" (A§8.4 routing defaults, matching the reference simulator) | Override per edge; V9 normalises weights |
| `route.attempts` | A = 1 + p + p² + … + pⁿ (computed with a loop) | Expected attempts with independent failure probability p and n retries (geometric series) | Independence of failures [A] |
| `cache.backing` | reads_store = reads × (1 − h) (layered: × Π(1 − hᵢ)) | Definition of hit ratio | Hit ratio is an input; memory check warns when the working set > 80% of memory |
| `cache.ops` | lookups + fills (reads × (1 − h)) + write operations by policy | Cache-aside reads look up, misses fill; invalidations cost one operation each | Write-behind forwards writes over an **async** cache → store edge × `coalesceFactor` (0 < f ≤ 1, default 1.0 = no coalescing, [GD] conservative); write-through over a sync cache → store edge |
| `cdn.origin` | reads × (1 − q·hₑ) | Cacheable share × edge hit ratio served at the edge | q = 0.6, hₑ = 0.9 defaults [A] |
| `util.law` | ρ_d = Σₖ λₖ ÷ μ_{k,d}; node ρ = max over dimensions (binding) | Utilisation law from operational analysis (U = X·S) per resource | Capacities from the registry (official, organiser chart or benchmark, labelled) |
| `cap.pool` | CPU: replicas × vCPU × 1,000 ÷ cpuMs. Burstable tiers add `cpuBaseline` = CPU × baseline share | CPU-bound request service: each vCPU completes 1,000/cpuMs requests per second. A burstable instance sustains only its baseline share (CPU credits) | Default chart profile 4 ms = the chart's 250 RPS per vCPU (organiser assumption, A§5.15); light 2 and heavy 20 ms are benchmark overrides. `cpuBaseline` sets health and ceilings but never S; ρ ≥ 1 on it makes the node's latency `unstable` |
| `cap.primary` (capacity) and `util.primaryReplica` (ρ, the formulaId CONTRACTS §5.6 reports) | Chart tiers: μ_w = μ_r = the chart rate per instance (`sql.small` 500, `sql.medium` 1,500, `sql.large` 3,000, `sql.replica` 1,500); other variants: μ_w = vCPU × 150, μ_r = vCPU × 500. ρ = λw/μw + λr/μr; replica ρ = (λr/n)/μr + 0.25·λw/μw | Writes stay on the primary; replicas also replay writes | Chart rates are organiser assumptions (A§5.15); per-vCPU rates and the 0.25 replay factor are benchmark assumptions to calibrate |
| `cap.ddb` | WRU = ⌈item KB⌉ (× 2 transactional); RRU = ⌈item KB ÷ 4⌉ × (0.5 / 1 / 2); hot partition: share × units/s vs 3,000 RCU / 1,000 WCU | Official unit sizes and partition limits (A§5.11) | Default table quota 40,000 units *(verify)* |
| `cap.lambda` | N = invocations/s × duration (s); check vs reserved/remaining/account; sync rate ≤ 10 × concurrency | Little's law L = λW; official concurrency and sync-rate quotas | Default account concurrency 1,000 (verify per account) |
| `cap.s3` | prefixes × 3,500 writes, 5,500 reads per second | AWS planning baseline per prefix | Not a hard quota; labelled |
| `cap.lbTier` | ρ = λ ÷ chart tier RPS (`lb.small` 1,000, `lb.medium` 5,000, `lb.large` 20,000) | The chart sizes the load balancer; treated as a provisioned limit like a quota: health and ceilings, no queueing (A§5.15) | Untiered ALB and NLB stay Elastic with LCU cost |
| `queue.balance` | Q′ = max(0, Q + (m − μ)Δ); departures = Q + mΔ − Q′ per constant-rate interval; split at queue-empty instants | Deterministic fluid approximation of a FIFO buffer; conserves messages exactly for piecewise-constant rates | Strict FIFO delivery not asserted for every service. Every interval is also emitted in `result.timeline` (rates, opening/closing backlog, pointer) |
| `queue.drainHint` | μ_min = m_p·T ÷ (T + ρ_t·S_a); μ* = max(m_b ÷ 0.7, μ_min) | From B = (m_p − μ)T and A = B/μ ≤ ρ_t·S_a; a starting point for sizing, never credited as capacity | ρ_t = 0.7 reserves part of the deadline for processing [A] |
| `latency.erlangC` | Erlang B: B₀ = 1, Bₖ = a·Bₖ₋₁ ÷ (k + a·Bₖ₋₁); C = B_c ÷ (1 − ρ(1 − B_c)); W_q = C·S̄ ÷ (c(1 − ρ)) | M/M/c: Poisson arrivals, exponential service, c servers; waiting rises sharply as ρ → 1 (the brief's "latency rising with utilisation"). The recursion avoids factorials and `pow` | Mean latency only (P99 at P1); per-replica independent queues are more conservative than one pooled queue |
| `latency.node` | L = L_f + S_class + W_q (M/M/c); L = L_f per admitted operation (delay model) | Service contention lives in server pools; a quota is a throughput limit, not a queueing curve (ADR-12) | Unstable (ρ ≥ 1) → no finite latency on that path |
| `latency.chartBase` | S₀ = 1,000 × c ÷ C at the tier's full-speed capacity; L_f = L₀ − S₀, fixed per tier, with L₀ the chart latency | An idle node shows exactly the chart latency and Erlang C adds the wait under load (R2.7, A§5.15) | L_f ≥ 0 always (CI). A cpuMs profile changes S and the CPU capacity; a burstable baseline changes only the sustained `cpuBaseline` capacity, never S; neither changes L_f. L₀ is read as including the network hop [A], so `hopLatencyMs` defaults to 0 |
| `latency.path` | T(v) = L(v) + AGG over active calls of attempts × calls × (hop + T(target)); AGG = max (parallel/alternatives) or sum (sequential); cache read uses the miss path when misses are possible; async stops at dispatch | Slowest active sync path is the brief's definition; the miss path is the slowest active path (D-15) | Hit-weighted mean reported separately; mean per-hop values. One `PathWitness` per class and cache branch is emitted; `criticalPathId` names the slowest active one |
| `ceiling.beta` | β = ρ per unit of entry RPS; saturation 1/β, no-Critical 0.95/β; min over nodes and dimensions | Linearity of offered load in entry RPS at fixed mix and resources | Nonlinear cases split at known changes; bisection only on monotone, bracketed intervals |
| `cost.elasticity` | fixed: sized for highest regime × 730 h; autoscaled: Σ replicas × interval hours (+ 900 s padding per peak); per-request: ∫ rate × time over intervals | Pay for what each billing model actually charges (D-13) | Padding [A]; free tier off except the chart's printed allowances; on-demand only |
| `cost.tiers` | Aggregate usage per price ID at the billing scope, walk tiers once per month, allocate to nodes by usage share | AWS tiers apply per account per month, not per node | Stable node-ID tie-break for residual micro-dollars |
| `cost.line` | micro-USD = round_half_even(quantity × unit price × 10⁶) with exact decimal arithmetic | Avoids float drift; integer sums reproduce exactly (D-24) | Chart lines: quantity in the chart's unit by the entry's `basis` (A§8.9 table): only "-month" units divide hours by 730; hourly units bill hours; per-count units divide by 10⁶, 1,000 or 1. A line equals price × quantity (A§5.15). Display rounds to cents only at presentation; sums are `bigint` |
| `cost.egress` | GB out = read RPS × payloadKB × seconds ÷ 2²⁰ (equivalently payloadBytes ÷ 2³⁰), tiered | A§8.9 data-transfer line; the operand name carries its unit, so a KB input is never divided by 2³⁰ | I1: 800 × 2 KB × 2,628,000 s ÷ 2²⁰ = 4,010.009765625 GB. Untiered-ALB processed bytes use decimal GB and are a separate operand (A§8.9) |
| `verdict.overall` | Any FAIL → INFEASIBLE; else any UNAVAILABLE → UNAVAILABLE; else FEASIBLE | Three-valued (Kleene) logic: a known failure cannot be rescued by a missing price (A§8.10) | Budget UNAVAILABLE omits actual and margin |

**Engine-wide limitations to state in the eval report** (A§2.10): use steady-state regimes, fluid queues and mean latency. Failure tests change a serving assumption, not actual infrastructure. Capacities and latencies are largely the [organisers' chart](../pricing.html) assumptions, the rest benchmark-graded; account quotas are defaults that differ per account; no inter-AZ or NAT data processing at P0. Use chart prices with on-demand us-east-1 prices only for gaps. Predictive fidelity against real infrastructure is not claimed.

---

## 4. Day 1 · contracts and the deterministic skeleton

<a id="e1-d1-01"></a>
### E1-D1-01 · Contract review and mock review (0.5 h: contracts during the freeze, mocks by 13:00)

- **What.** Review [CONTRACTS.md](./CONTRACTS.md) §3.1–§3.5 for every engine, scenario and optimizer type. Then review E3's hand-built I1 fixtures (E3-D1-05) for engine correctness:
  - all eight priced lines and their exact micro-USD;
  - the path witnesses and timeline;
  - the surge `ScenarioComputation`.
- **Why the mock moved.** Building the mock moved to E3 so your Day 1 fits 10 hours (DAILY-PLAN capacity table); E3 also consumes it first (claims and renderer).
- **Acceptance.** You approve both fixtures by 13:00. CI asserts `total = sum(lines)` = 3,341,340,879 micro-USD.

<a id="e1-d1-02"></a>
### E1-D1-02 · Catalog schemas, loaders, `PricingProvider` and the edge-rule resolver (2 h)

- **What.** The catalog structures of [CONTRACTS.md](./CONTRACTS.md) §3.2 are the Zod schemas in `@systemcraft/domain`, frozen in `contracts-v1`: import them. `catalog/src/schemas.ts` holds only catalog-internal file shapes, such as the price map.
  - `loadBundles(raw): { ok: true; bundles; selectable; palettePrices } | { ok: false; issues }` (CONTRACTS §3.2) is pure: the caller reads the data files and the family cards. It validates and computes each bundle's SHA-256 digest over canonical JSON (`canonicalJson()` from `@systemcraft/domain`). It derives **selectable** for each variant only when the §3.2 completeness rule holds (default tier, capacity, latency with `retrievedAt`, every meter priced in the snapshot or excluded, deployments for stateful variants, a covering family card); E2's palette hides the rest. The positive-fixture-graph condition is checked in CI by `pnpm data:check`, not at load time. It prices one palette row per variant with billable meters, as `PalettePrice` in [CONTRACTS.md](./CONTRACTS.md) §5.3 specifies: a tiered variant at its default tier and deployment, or `null` with `missingPriceIds`; a usage-priced variant with `tier: null`, `monthlyMicroUsd: null` and `basis: "usage-priced: …"` (errata 2026-12-21).
  - `createPricingProvider(bundles.pricing)` → `PricingProvider` with `price(priceId)`, `walkTiers(quantity, tiers)` and `extendLine(quantity, unitPriceUsd)`. It is the only price arithmetic; engine, optimizer, scenarios, quality and the server import it (A§4.4 errata).
  - `resolveEdgeRule(rules, source, target, mode?)`: the **single first-match resolver** used by V3, the canvas and the DSL parser.
- **Business logic.**
  - `price(priceId)` returns the entry or a `PriceIssue { code: 'E_PRICE_MISSING', item: priceId }`; it never returns zero for a missing rate.
  - `extendLine`: parse `unitPriceUsd` (decimal string) into a `bigint` with scale k; convert `quantity` to its ECMAScript shortest round-trip decimal string (exactly specified, identical in every engine) and parse it into a `bigint` with scale s; multiply; rescale to micro-USD with round-half-even using `bigint` division. Return `bigint`; convert to `number` only after checking `≤ Number.MAX_SAFE_INTEGER` (else `E_NUMERIC_RANGE`).
  - `walkTiers(q, tiers)`: tiers sorted by `from`; for each tier take `min(remaining, nextFrom − from)` units at that tier's rate; sum the extended lines.
- **Edge cases.** Quantity 0 → 0 micro-USD; negative quantity → `E_NUMERIC_RANGE`; tier list starting above 0 → treat units below the first `from` as missing price (`E_PRICE_MISSING`), never free.
- **Tests.**
  - 2,628,000,000 HTTP requests → $2,395.20 exactly (300 M × $1.00/M + 2,328 M × $0.90/M).
  - 4,010.009765625 GB × $0.09 = $360.900879 (micro-USD 360,900,879).
  - Chart lines are price × quantity: 4 × `compute.medium` $72.08 = 288,320,000 micro-USD; 100 GB × `sql.storage` $0.12 = 12,000,000; 2,628 million requests on `chart.apigw` (unit 1M requests) = 2,395,200,000.
  - Units follow the entry's `basis`, and only `resourceMonth` divides hours by 730: 2,920 replica-hours of `compute.medium` = 4 instance-months = 288,320,000; `pooler` for a 2-vCPU database over a month = 2 × 730 vCPU-hours × $0.02 = 29,200,000; `etl` 10 DPUs × 0.5 h × 30 runs × $0.44 = 66,000,000; 5 `batch` instance-hours × $0.10 = 500,000.
  - A reference entry with basis `perCount` size 10,000 (CloudFront HTTPS requests) bills 26,280,000 requests as 2,628 units, never as 26.28 per-million units.
  - Zero-priced first tiers: `chart.scheduler` at 14,000,000 runs = 0, at 14,000,001 runs = 1 micro-USD, at 15,000,000 runs = 1,000,000; `chart.auth` at 10,000 users = 0, at 10,001 = 20,000, at 12,500 = 50,000,000.
  - `resolveEdgeRule` returns the first matching rule even when a later rule would accept the mode. The canvas, V3 and the DSL parser share one fixture table of (source, target, mode) → verdict.
- **Output.**
  - `packages/catalog` with 13 P0 variant stubs: IDs, family, archetype, role, config schema skeleton, `meters` and `deployments` skeletons, chart tiers (A§5.15) with organiser-assumption capacity and latency but no prices yet, plus the palette families (`CatalogBundle.families`). They are **labelled fixture data** (finding 30): each stub carries `fixture: true`, so `/api/catalog` serves it labelled and the palette may drag it (CONTRACTS §3.2 "Fixture entries"). From D2 the derived `selectable` flag applies to entries marked delivered, and from D4 to every entry, once the family cards are complete.
  - `data/price-map.json` by 18:00, so E4 can run `tools/pricing-snapshot` on D2 ([DEV-4-PLATFORM.md](./DEV-4-PLATFORM.md#e4-d2-01)). For every `priceId` the P0 meters and deployments reference, give either `{ origin: 'organiser_chart', chartIds, unit, sourceUrl }` (the default: every meter with a chart row, A§5.15; its `basis` comes from the fixed chart-unit table in A§8.9) or, for gaps only, `{ origin: 'aws_reference', offerCode, filters: { productFamily, usagetype, operation, … }, unit, basis: UnitBasis, sourceUrl, gap }` ([CONTRACTS.md](./CONTRACTS.md) §3.2; for example `{ kind: 'perCount', size: 10000 }` for CloudFront HTTPS requests). Map I1's two reference lines (public IPv4, egress) exactly as in A§8.12.1.

<a id="e1-d1-03"></a>
### E1-D1-03 · Engine skeleton, canonicalisation and hashing (1.5 h)

- **What.** `evaluate()` pipeline with empty stages; `canonicalise(input, bundles)`; `inputHash` and `resultHash`.
- **Canonical input rules** (A§8.2): resolve explicit defaults and record their origin; sort object keys; sort nodes and edges by ID; normalise −0 to 0; reject NaN/Infinity with `E_NUMERIC_RANGE`; **exclude** document `id`, `name`, labels, `layout`, `groups`, colours; **include** all effective policies, workload, constraints, settings and the scenario.
- **Hashes.** `inputHash = sha256(canonicalJson + engineVersion + catalog/pricing/assumptions digests)`; `resultHash = sha256(canonical result without resultHash)`; run IDs, timings, G5 findings and AI text are not part of the result.
- **Tests.** Renaming a label or moving a node keeps `inputHash`; permuting node order keeps it; changing a tier, a capacity entry or the snapshot changes it; the same input hashed in Node twice is identical.

<a id="e1-d1-04"></a>
### E1-D1-04 · Validation V1–V11 (G1, G2) (2 h)

- **What.** One function per rule from A§8.3 returning `Issue[]` with the codes in [CONTRACTS.md](./CONTRACTS.md) §4; `validate(doc, bundles)` runs them in order. The graph limits (≤ 100 nodes, ≤ 300 edges) are enforced by the domain schema before `validate()` (`E_GRAPH_TOO_LARGE`, 413), so `validate()` does not repeat them.
- **Business logic.**
  - Resolve implied cache-aside edges (R-CA) **before** cycle (V4) and reachability (V5) checks.
  - V3 pair check calls `resolveEdgeRule` ([COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) §3). The **first** rule whose roles and variant filters match decides, and the edge is valid only if that rule lists its `mode`. A client → relational/NoSQL edge, a synchronous enqueue or a synchronous scheduler call is `E_EDGE_PAIR`; the hint names the allowed modes or targets.
  - V7 also checks that each cache's write policy matches its route: write-through needs a sync cache → store write edge, and write-behind an async one. Invalidate needs a separate write path to the store **only when the cache receives writes or its backing store does** (finding 18, ARCHITECTURE errata 2026-12-18, recheck). A cache whose inbound edges carry only reads and whose store receives no writes in the design is a read-only lookup cache with zero invalidations, like B.5's `refcache` (fed `w→r` reads only). A mismatch is `E_CACHE_WRITE_ROUTE`; a missing write path is `E_NO_WRITE_PATH`.
  - V6: a processing queue with positive arrivals and no consumer → `W_NO_CONSUMER`; a node configured `role=deadLetter` is a terminal store of failures and does not need a consumer.
  - V8 includes `recordsPerFile` when any `batchUnit=file` edge exists; V11 uses catalog `limits`.
  - Errors make the result `{ valid: false, issues }`; warnings and info never invalidate.
- **Edge cases.** Empty graph → `E_NO_ENTRY`; duplicate edge (same source, target, mode) → `E_DUP_EDGE`; weights summing to 0 on a split → `E_ROUTING`.
- **Tests.**
  - For each V-rule: one minimal failing doc and one passing doc.
  - Every Appendix B reference system validates with zero errors through **full** `validate()` (V1–V11, including V7 write policies, V8, V11 and the required sink inputs E4 pins on the seeds), not just the pair table. Fixtures come from E4 on D3; use B.1 today. So all 80 reference edges pass V3.
  - Negative controls stay: removing B.1's `app → db` write edge → `E_NO_WRITE_PATH`; a write edge into B.5's `refcache` with no path to `ref` → `E_NO_WRITE_PATH`; a B.3 payment sink without `rateLimitRps` → `E_CONFIG_RANGE` on that field.
  - Every scheduler destination in both modes, with only the async rules accepted.
  - A node swap target `queueWorker` and an edge ID that is not a slug are both rejected.

<a id="e1-d1-05"></a>
### E1-D1-05 · Resolve, order and propagate (2.5 h)

- **What.** `resolve` (variant, tier, defaults with origin, assumptions applied), Kahn topological order with ID tie-break, regime set (baseline; peak when set), seeding, routing and transfer functions for `source`, `router.*`, `filter`, `limiter` (shed mode), `cache.edge`, `cache.distributed`, `pool.*`, `store.*`, `sink.*`.
- **Business logic** (A§8.4):
  - offered-load propagation per class (reads, writes) and bytes;
  - routing defaults per source archetype and `carries=auto` inference;
  - R-CA routing and `classMap` conversion;
  - `callsPerRequest` and expected attempts on sync edges;
  - lost entry requests tracked once, before amplification;
  - a cache hit is served, not shed;
  - write-through forwards writes synchronously, and write-behind forwards `writes × coalesceFactor` over the async cache → store edge (A§5.4).
- **Data structures.** `Flow = { read: number; write: number; bytesPerSec: number }` per node inbound/outbound and per edge, per regime.
- **Tests.** S-I1 baseline: gateway 1,000 RPS; each of 4 app tasks 250 RPS; cache 800 lookups, 200 fills, 200 invalidations; PostgreSQL 200 reads + 200 writes. Retry with p = 0.1, n = 2 → A = 1.11. Fan-out to two stores doubles writes; split across two read edges halves reads.

<a id="e1-d1-06"></a>
### E1-D1-06 · Capacity, utilisation and health for core archetypes (1.5 h)

- **What.** Capacity models for `pool.instances`, `store.primaryReplica`, `cache.distributed`, `router.quota` (a shared account quota across all nodes of the service), `router.elastic` (reported Elastic unless a chart tier sets a provisioned limit, `cap.lbTier`) and `store.requestQuota` (A§8.7 table); per-node utilisation per dimension, binding dimension and health.
- **Physical vs billed instances.** Capacity uses the deployment's **physical** and **readable** instance counts (`DeploymentDef`, CONTRACTS §3.2). A Multi-AZ instance has one readable instance plus a standby that adds +1 ms to writes. A Multi-AZ DB cluster has readable standbys. Billing uses the deployment's price IDs on D3 and never multiplies a Multi-AZ SKU by the physical count.
- **Health classification on unrounded values.** Healthy if ρ < 0.70; Warning if 0.70 ≤ ρ ≤ 0.95; Critical if ρ > 0.95; Idle when there is no work including backlog; Elastic when no ceiling is modelled. Compare scaled demand against capacity (`100·λ` vs `70·μ` and `95·μ`) so exact boundaries classify identically in every runtime.
- **Tests.** I1 PostgreSQL ρ = 0.80 Warning (binding cpu, 400 ÷ 500); App ρ = 0.50 Healthy; ALB `lb.medium` ρ = 0.20 Healthy, and `lb.small` at 1,000 RPS is 1.00 Critical; boundary fixture 69.999%, 70%, 95%, 95.001% → Healthy, Warning, Warning, Critical; the Healthy-only feasibility cut is strict (< 0.70). A `vm.t3.micro` pool (2 vCPU, 10% baseline) has CPU capacity 500 RPS and `cpuBaseline` 50 RPS; at 40 RPS `cpuBaseline` binds at 0.80 (Warning).

## 5. Day 2 · every archetype and the latency model

<a id="e1-d2-01"></a>
### E1-D2-01 · Queue and stream fluid model (3 h)

- **What.** `queue/fluid.ts` implementing A§8.6 for `buffer.queue` and `buffer.stream` nodes per regime and interval; `sqs-units.ts`; `kinesis-shards.ts`; recovery regime; downstream propagation of **departures**.
- **Inputs.** Arrivals m per interval (from upstream flows), the clock's disjoint intervals (baseline, peak, surge, recovery), consumer capacity from the worker node (effective concurrency × batch size ÷ seconds per batch), optional `drainCapMps`, applicable read/partition quotas and any enforced sink rate limit, retention, async target S_a.
- **Business logic.**
  1. Actual drain μ = min(drain cap if set, consumer capacity, quotas, sink limit). Never credit μ* (the drain hint) as capacity.
  2. For each interval Δ with opening backlog Q: `Q′ = max(0, Q + (m − μ)Δ)`, `departures = Q + mΔ − Q′`; split the interval at the instant the queue empties; carry Q′ forward.
  3. Metrics: `steadyUtilisation = m_b/μ` (`'unbounded'` if μ = 0 and m_b > 0); `peakBacklog`; `drainSec = B/(μ − m_b)` when μ > m_b, else `'unbounded'` (0 when B = 0); `maxAgeSec = B/μ` (time from arrival to departure of the same cumulative count when rates vary); `ageUtilisation = maxAgeSec ÷ S_a`; `retentionOk = oldest age < retention`; in-flight = receive rate × processing seconds ≤ in-flight quota (120,000 for SQS Standard).
  4. SQS request units: count send, receive and delete actions separately including final partial batches; per action `max(1, ⌈payload bytes ÷ 65,536⌉)`; include configured retries and empty receives. Kinesis provisioned shards = `ceil(max(writeMB/s ÷ 1, writeRecords/s ÷ 1,000, readMB/s ÷ 2, readRecords/s ÷ 2,000))`, read figures shared across consumer applications.
  5. Health: Critical on unstable baseline, undrained recurring backlog, retention breach or positive demand with μ = 0; Idle with no arrivals and no backlog even if μ = 0.
  6. **Timeline output** (CONTRACTS §3.3 `Timeline`):
     - emit every constant-rate interval you computed, in time order, per queue and for the entry: start and end, inflow, drain, opening and closing backlog, departures and the pointer to its derivation;
     - `peakEverySec = 2,628,000 ÷ peaksPerMonth`;
     - when recovery is still running at the next peak, set `recoveryOverlapsNextPeak` and carry the backlog into that peak instead of resetting it.

     The peak timeline renders exactly these intervals; React never recomputes them.
- **Edge cases.** Zero traffic → Idle, no NaN; no consumer → `W_NO_CONSUMER` and throughput failure with `'unbounded'`; sustained surge raises m_b itself (a queue cannot reduce the required processing rate indefinitely).
- **Tests.**
  - Queue oracle: m_b 100, m_p 300, T 60, μ 200 → B 6,000, A 30 s, D 60 s, departures 12,000 + 12,000 = 24,000.
  - Capacity dropping to 100/s at recovery leaves 6,000 queued, and the timeline shows the rate change mid-drain as a new interval.
  - Peaks whose recovery outlasts the gap to the next peak set `recoveryOverlapsNextPeak` and carry the backlog.
  - Property test: conservation `arrivals + initial backlog = departures + final backlog`.

<a id="e1-d2-02"></a>
### E1-D2-02 · Batch sources, file units and schedules (1.5 h)

- **What.** `source.schedule` seeding (`invocationsPerMinute ÷ 60`, independent of RPS); `source.batch` seeding over its window intervals; `batchUnit` conversion on edges; `batch.window` capacity and completion.
- **Business logic** (A§8.4 "Batch operations vs records"): `files = ceil(V ÷ F)` per run; a `batchUnit=file` edge carries `files ÷ W` operations/s during the window and `files × runsPerMonth` per month; storage edges transfer the bytes of all V records (partial last file not padded); notification edges carry only their reference payload (1 KB [A]); queue departures are already messages (never divide by F again); schedules and file notifications trigger the **same** batch; ETL and warehouse work stay V records per run; never apply file grouping to the live stream. `batch.window`: ρ = (V ÷ W) ÷ capacity; completion time V ÷ capacity checked against W (TR-10).
- **Tests.** S-PIPE: 20,000 uploads, notices and reads per run; 1.389 ops/s; 600,000/month; V = 10,001 → 2 files; V = 0 → 0 files and no NaN; ETL processes 200 M records once even with two triggers.

<a id="e1-d2-03"></a>
### E1-D2-03 · DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode (2 h)

- **What.** Remaining capacity models from A§8.7: `store.requestUnits`, `pool.concurrency`, replica reads and replay on `store.primaryReplica`, database connections, `sink.external`/`sink.quota`, `router.fanout`, `filter` block share, `limiter` wait mode.
- **Business logic.**
  - DynamoDB: per item WRU = ⌈item KB⌉ × (2 if transactional), RRU = ⌈item KB ÷ 4⌉ × (0.5 eventual, 1 strong, 2 transactional); weight by `transactionalShare`; each GSI computed separately; hot partition = `hotKeyShare × units/s` against 1,000 WCU / 3,000 RCU; on-demand table quota (40,000 units *(verify)*); provisioned: demand ÷ provisioned units.
  - Lambda: N = invocations/s × duration s; check reserved concurrency, shared unreserved demand against the remaining account pool, total against the account limit, and the synchronous invocation rate ≤ 10 × concurrency; cold starts add `coldStartRate × coldStartMs` to latency (none with sufficient provisioned concurrency).
  - Connections: Σ callers × pool size (functions: their concurrency) vs `LEAST(DBInstanceClassMemory ÷ 9,531,392, 5,000)`.
  - Limiter wait mode: admitted up to L; excess enters a queue balance (reuse `fluid.ts`); waiting time is added to the caller's latency.
- **Tests.** Flash-sale hot SKU: 30% × 6,000 writes/s × 2 WRU = 3,600 units/s on one partition → ρ 3.6 Critical; Lambda 500/s × 200 ms = 100 concurrency; a function above the account limit flags every member of the shared pool.

<a id="e1-d2-04"></a>
### E1-D2-04 · Latency: Erlang C, delay model, slowest active sync path (2.5 h)

- **What.** `latency/erlang.ts`, `delay.ts`, `path.ts`, `completion.ts` per A§8.8.
- **Business logic.**
  - Server pools: compute and workers per replica (c = vCPUs, λ split equally), functions pooled (c = concurrency limit), relational instances (c = vCPUs), cache shards (c = 1). Service time S = 1,000 × c ÷ capacity (ms); fractional vCPU → one slower server with the same total capacity. Multi-class: S̄ = Σλₖ Sₖ ÷ Σλₖ for W_q, each class keeps its own Sₖ; a = Σλₖ Sₖ ÷ 1,000; ρ = a ÷ c.
  - Erlang B recursion (stop once Bₖ underflows to 0), Erlang C, W_q (A§8.8). ρ ≥ 1 → `'unstable'` for that node and any path through it.
  - Delay model for managed services without a server pool: L = L_f per admitted operation; a quota breach fails throughput only.
  - Path: evaluate in reverse topological order per class; `T(v) = L(v) + AGG over active calls of attempts × calls × (hop + T(target))`; AGG = max for alternatives and parallel siblings, sum for `syncCalls: sequential`; repeated calls on one edge run serially [A]; cache read path includes the miss path whenever misses are possible, `T_mean` reported as `hitWeightedMs`; async edges add the dispatch hop + enqueue latency and stop; client RTT only if configured; skip zero-flow branches (a 100% hit path never reaches the store).
  - E2E = max over active request entries and classes per regime.
  - Emit one `PathWitness` per class and cache branch: `write`, `read:miss`, `read:hit`, or `read` when there is no cache. Each carries its hops, hop latencies and pointers. Set `criticalPathId` to the slowest active one, with `criticalPath` = its node IDs.
  - Confidence comes from the highest server-pool ρ on the critical path (High < 0.70, Medium 0.70–0.85, Low > 0.85).
  - Async completion: waiting time + consumer and downstream service time, each hop once, including later required async stages.
- **Tests.**
  - Check value c = 4, S = 20 ms, λ = 150/s → C = 0.5094, W_q = 10.19 ms.
  - I1 latencies (chart tiers, hop 0): App 21.3333 ms, Redis 1.0014 ms, PostgreSQL 12.1111 ms for reads and writes, `read:miss` 40.4458 ms, `read:hit` 28.3347 ms, `write` 39.4444 ms, hit-weighted 31.3625 ms.
  - I1 witnesses: `read:miss` (gw → lb → app → cache → db) is critical; `write` (gw → lb → app → db) is 1.0014 ms shorter.
  - Every chart-tier node at zero load shows exactly its chart latency (`lfMs` + S₀ = `baseMs`), and no latency entry has `lfMs` < 0.
  - A `vm.t3.micro` keeps S = 4 ms and L_f = 16 ms at any load, never a negative L_f. At 40 RPS it shows about 20.0 ms; at 50 RPS (`cpuBaseline` ρ = 1) its latency is `unstable`.
  - A write-dominant graph keeps `write` critical.
  - With 100% hits `read:miss` is present but `active: false` and the read class is the hit path.
  - A gateway at 111.8% of quota still adds 5 ms, with a throughput failure; a saturated app pool produces `'unstable'`.

<a id="e1-d2-05"></a>
### E1-D2-05 · P0 component cards, batch A (1 h)

- **What.** **Family** cards for relational database, NoSQL, API gateway, load balancer and compute (5 of the 13 P0 palette items) in `packages/knowledge/data/cards/component/<cardId>.json` ([CONTRACTS.md](./CONTRACTS.md) §3.6 `ComponentCard`). One card covers every variant of its family; each fact is scoped by `variants` and `conditions`. For example, the RDS card covers `rdbms.postgres`, `.mysql` and `.aurora`, and a Multi-AZ fact carries `conditions: ['deployment=multiAzInstance']`.
- **Rules.**
  - Facts are in your own words, from official documentation only, each with `sourceUrl` and `retrievedAt`. D-25: no book text; book chapters may be cited only on pattern cards for trade-offs, never as engine inputs.
  - Follow the five-step writing process and the worked example in A§10.4.3 (errata 2026-12-19). An AI assistant may help draft candidate facts from official pages only; you check each one against the page and rewrite it, and book text never goes into any AI tool (D-27).
  - A full 1–5 rubric per variant, with justifications, for the swap-relevant variants [GD-9].
  - Second reviewer: E3.
- **Acceptance.** Knowledge schema CI passes; every fact cited by a swap dimension in A§10.4.5 exists for these variants.

## 6. Day 3 · cost, ceilings, verdict, derivations and the sizer

<a id="e1-d3-01"></a>
### E1-D3-01 · Cost model and line items (3 h)

- **What.** `cost/` per A§8.9: elasticity-weighted monthly quantities, service quantity builders, billing-scope aggregation and tier walk, allocation back to nodes, `CostLine` output, peak-provisioned alternative, `UNAVAILABLE` handling.
- **Business logic.**
  1. Intervals from the clock must total exactly 2,628,000 s (assert; no negative baseline).
  2. Quantities by elasticity: `fixed` sized for the highest regime × 730 h; `autoscaled` Σ effective replicas × interval hours plus 900 s padding per peak (overlapping padded windows take the larger allocation); `per-request` ∫ billable rate × seconds over intervals, queued consumers billed on processed work including recovery.
  3. **Builders per service.** Build quantities per **meter** (`VariantDef.meters`, CONTRACTS §3.2) from the A§8.9 line-item table:
     - **Chart first (A§5.15):** a meter with a chart row bills chart price × quantity in the chart's unit; the builders below produce those quantities and the reference lines;
     - EC2 (`vm.*`); Fargate (`compute.*`); **EKS = `k8s.cluster` plus the node group's instances**;
     - Lambda: `function` per million requests at 512 MB and ≤ 100 ms billed; otherwise reference requests plus GB-s with ⌈duration ms⌉;
     - API Gateway HTTP in 512 KB units; REST;
     - ALB: `lb.<tier>` per load balancer for chart tiers; LCU = max of four dimensions, with decimal GB for processed bytes, only for an untiered ALB; NLB;
     - **DNS load balancing = hosted-zone months; queries are costed only when `queriesPerMonth` is set, otherwise listed as a `costExclusions` entry in the cost panel**;
     - public IPv4 address-hours;
     - RDS: `sql.<tier>` and `sql.storage` × the **deployment's** `billingFactor` (Multi-AZ instance 2 and 2), one `sql.replica` per read replica; never multiply by `physicalInstancesPerNode`; Aurora from the reference;
     - DynamoDB on demand: `nosql.read` and `nosql.write` per million request units, `nosql.storage`; ElastiCache `cache.<tier>` × shards × (1 + replicas);
     - SQS request units; SNS/EventBridge; Kinesis/MSK;
     - S3 object operations (Firehose PUT per flush); CloudFront;
     - **data transfer out = read RPS × payloadKB × seconds ÷ 2²⁰ GB (`cost.egress`; payloadBytes ÷ 2³⁰ is the same thing), tiered**;
     - WAF, Step Functions, SES, Cognito, OpenSearch, Firehose, Glue, Redshift Serverless;
     - external services: a published rate or an explicit scope exclusion.

     A meter with neither a price nor an exclusion is a catalog data error, caught by the selectable check, never a silent zero.
  4. Aggregate usage per `priceId` across the whole project before walking tiers once per month; allocate the cost back to nodes proportionally by usage; residual micro-dollars go to nodes in ID order; `total = sum(lines) = sum(byNode) + shared`.
  5. Any missing in-scope price → `UnavailableCost { reason: PriceIssue }` for the whole result (never a partial total); operational checks still run.
  6. `peakProvisionedMicroUsd`: capacity held at peak size for 730 h, request volumes unchanged.
- **Tests.**
  - **I1 fixed-size fixture (A§8.12.1)** in micro-USD, compared as integers before any formatting: HTTP API 2,395,200,000; `lb.medium` 45,630,000; 4 × `compute.medium` 288,320,000; 2 × `cache.medium` 184,540,000; `sql.small` 47,450,000; 100 GB `sql.storage` 12,000,000; IPv4 7,300,000 (reference); egress 360,900,879 (reference) from **4,010.009765625 GB** (payloadKB 2, not 2,048 and not ÷ 2³⁰ of KB).
  - Totals: 3,341,340,879 and, ALB-only, 946,140,879 micro-USD, asserted as the sum of the lines.
  - The same database as a Multi-AZ instance bills 2 × 47,450,000 + 2 × 12,000,000 = 118,900,000 micro-USD (`billingFactor` 2 and 2).
  - Two API Gateway nodes in one project walk the tiers once; two scheduler nodes totalling 15 million runs bill 1,000,000 micro-USD, so the free allowance applies once.
  - Removing the ElastiCache price → `UNAVAILABLE` naming `chart.cache.medium`.
  - 10⁷ RPS on I1 gives finite numbers, Critical nodes and ceilings, with `bigint` sums inside the safe-integer range (A§3.9). `E_NUMERIC_RANGE` appears only when a quantity really exceeds it.

<a id="e1-d3-02"></a>
### E1-D3-02 · Ceilings and "Breaks at" (1.5 h)

- **What.** `ceilings/beta.ts`: a unit-load pass computing β (utilisation per entry RPS) for every node and dimension including shared pools; saturation ceiling 1/β and no-Critical boundary 0.95/β; system values = minimum, with node, dimension and regime. `bisect.ts` for nonlinear cases (limiters, autoscaling steps, queue drains): split at known changes and bisect only monotone, bracketed intervals (≤ 40 iterations); otherwise report `'unbounded'` or `'unresolved'`.
- **Tests.** I1: breaks at 1,187.5 RPS on `db` cpu, saturation 1,250; App ceiling at 95% = 1,900 RPS; ALB at 4,750 RPS; zero RPS input still yields ceilings from the unit pass (no division by zero); a limiter's rejected traffic never counts as throughput.

<a id="e1-d3-03"></a>
### E1-D3-03 · Verdict and derivations (1.5 h)

- **What.** `verdict/checks.ts` builds `MeasuredCheck`s per A§8.10 for each active interval: throughput (admit the full target with no hidden drops; every limited dimension ≤ 0.95, or < 0.70 in Healthy-only mode; quotas respected; queues stable, drained within schedule, no retention failure), latency and deadlines (slowest active sync E2E ≤ max latency; async completion ≤ target; batch window), budget (total ≤ budget). `kleene.ts` combines them; `unpricedVerdict()` from A§11.1. `derivations/registry.ts` maps `formulaId` → expression; every reported metric gets a JSON Pointer derivation with inputs as pointers or catalog references; `explain(result, pointer)`.
- **Tests.** Kleene truth table (all PASS; one FAIL; no FAIL + missing price; FAIL + missing price → INFEASIBLE); I1 budget FAIL with margin −1,841,340,879 micro-USD (1,500,000,000 − 3,341,340,879); every numeric leaf under `/regimes/*/nodes/*` has a derivation (property test).

<a id="e1-d3-04"></a>
### E1-D3-04 · Sizer `sizeAll` (3 h)

- **What.** `optimizer/sizer/size-all.ts` per A§9.8, used by survival sizing, swaps, drafts and the Architect.
- **Business logic.**
  1. Freeze: keep the baseline; generate the finite choice set per node (tiers × counts within catalog ranges, partitions, units, consumers) under locks; thresholds from §8.7–§8.10; survival sizing ignores the budget (`enforceBudget: false`), the Architect enforces it. The pinned `PolicyContext` filters ineligible choices **while** sizing (a cheaper choice that breaks a MUST/MUST NOT predicate is never selected).
  2. Fast feasible candidate: for nodes whose load is independent of other sizing, compute the minimum sufficient count per tier and price each; try the cheapest combination; on a slow path try free improvements, then latency saved per added micro-dollar; re-evaluate every complete configuration with `evaluate()`.
  3. Exact fast path: when costs are additive and independent minima use valid lower bounds, their sum is a cost floor; a full engine pass meeting all constraints at that floor proves `OPTIMAL` (coverage complete).
  4. Otherwise return `FEASIBLE_CANDIDATE` with `coverage: 'partial'` (the coupled search lands in the enumerator on D4), `NO_SOLUTION` only with complete coverage, `UNPRICED` when a needed rate is missing.
  5. **Always return a valid `asBuilt`** ([CONTRACTS.md](./CONTRACTS.md) §3.5): the best feasible configuration if one exists, otherwise the closest configuration in S (fewest failed checks, then smallest normalised violation, then cost) with its `failed` checks. It is never relabelled feasible.
     - **Why:** a 10,000 RPS gateway quota cannot be fixed by replica counts (B.3 at 11,180 RPS, B.5 at 25,000 RPS). Drafts and seeds therefore always have an editable document to save, and the structural fix (`apigw_to_alb`) is offered separately.
- **Tests.**
  - S-B1001 (target 1,000 RPS, 25 ms, $300), over a complete 4-configuration space, compares integers. The four pool costs are chart price × count: 144,160,000 (2 × `compute.medium`), **216,240,000** (3 × `compute.medium`), 288,320,000 (2 × `compute.large`) and 432,480,000 (3 × `compute.large`) micro-USD.
  - The result is `OPTIMAL` 3 × `compute.medium` at 216,240,000 (23.20 ms).
  - At 21 ms only vertical passes (20.35 ms). At 20 ms nothing passes: `NO_SOLUTION` limited by latency, because the chart's 20 ms is a floor.
  - At $200 → `NO_SOLUTION` limited by the 216,240,000 minimum sufficient charge, with `asBuilt` = 3 × `compute.medium` and a failed budget check.
  - B.3 at peak: `NO_SOLUTION` with a valid `asBuilt` failing gateway throughput.

<a id="e1-d3-05"></a>
### E1-D3-05 · G5 checklist evaluator and cards batch B (1 h)

- **What.** `quality/src/g5/evaluate.ts`: evaluates the rule catalogue (data from E4, A§10.4.6) as predicate IDs over `(doc, result, policy)`, with the traits taken from `policy.traits`, and returns `ComputedFinding[]` (no ID or target: the server adds them when it stores a finding; CONTRACTS §3.7, errata 2026-12-19) with severity rules (e.g. REL-01 is an error with `high_availability`, otherwise a warning). Implement the predicates for all 31 rules (P1 rules return nothing at P0), including COST-08 using the shared `apigw_to_alb` eligibility predicate in `packages/knowledge/src/predicates/apigw-to-alb.ts` (stub returning "not eligible" until D4). COST-04 and COST-06 need an engine break-even, which `quality` may not compute (A§4.4), so they read the optional `counterfactuals` argument ([CONTRACTS.md](./CONTRACTS.md) §8; the server computes them with your swap and `applyMove` functions after a save) and return nothing when it is absent. Cards batch B: in-memory cache, message queue / event broker, serverless function, external API.
- **Tests.** One positive and one negative fixture per P0 rule; findings are not part of `resultHash`.

**Policy checks.** Return G5 findings with severity and evidence for display alongside E4's G4 coverage. Do not merge them into a grade or let an advisory finding override a mandatory check.

## 7. Day 4 · scenarios, decisions and search

<a id="e1-d4-01"></a>
### E1-D4-01 · Surge scenario with survival sizing (2 h)

- **What.** `scenarios/surge.ts` per A§9.1: `surge(basis, spec, bundles, policy): ScenarioComputation` ([CONTRACTS.md](./CONTRACTS.md) §3.4).
  - **Options:** `baseline` (1×, the basis input), `stressed` (k×, unchanged design) and `survival` (sized copy; `patch.sizing` = the sizer's choices).
  - **Surge details:** `surge.newBottlenecks` and `surge.survival`.
  - **Purity:** the function assigns `optionKey`s A, B, C but no IDs and reads no clock. The server stores the runs and assigns `scenarioSetId` and run IDs (CONTRACTS §5.7).
- **Business logic.**
  - **Basis.** The basis is the saved version at 1× (the surge route rejects a surged basis). Each multiplier starts from that saved workload, never from a previous click, and 1× returns the basis input unchanged (identity `inputHash`).
  - **Sustained mode:** baseline × k and peak × k, peak schedule unchanged; fixed sizes stay fixed while usage and autoscaling follow.
  - **Burst mode:** a one-off surge at k × the highest regime for T_s (the peak duration if set, else 900 s [A]) replacing scheduled traffic over its window, then recovery. Any added fixed capacity is paid for the whole month.
  - **New bottlenecks:** the health class is worse than in the 1× regime, reported with old/new ρ and dimension.
  - **Survival:** `sizeAll(…, policy)` on a copy with the same topology, meeting traffic, sync latency, async deadlines and confirmed requirements (budget not enforced). `monthly delta = surviving total − original 1× total`, with window-only usage kept separate from monthly fixed upgrades.
  - **Survival outcomes:** partial coverage → `best_found` / `not_found`; unpriced → `unavailable`. When no feasible sizing exists the option still carries the sizer's `asBuilt` patch and its `failed` checks.
- **Edge cases.** k < 1 → `E_VALIDATION`. Independent schedules and batch volumes do not scale with request traffic. A structural limit with complete coverage names the binding component and figure and suggests Swap or the Architect.
- **Tests.** S-I1 1× → 3× → 5× → 1×: App (0.50 → 1.50) and PostgreSQL (0.80 → 2.40) become Critical at 3×, and the ALB (0.20 → 1.00) at 5×; returning to 1× restores the original `inputHash` and run. The output contains no `scn_`/`run_` IDs, and two calls produce byte-identical canonical JSON.

<a id="e1-d4-02"></a>
### E1-D4-02 · Scaling and four manual swaps, including `apigw_to_alb` (2 h)

Limit the manual menu to the three brief swaps and gateway → ALB. REST → HTTP and ALB → NLB shortcuts are deferred; keep existing optimiser predicates and moves. This frees 1 h for [E1-D4-06](#e1-d4-06).

- **Scaling** (`scaling.ts`, A§9.2): `scaling(basis, nodeId, bundles, policy)`.
  - **Options:** `baseline` (the basis design), `vertical` (a larger permitted tier), `horizontal` (replicas, shards, partitions or read replicas) and `hybrid` (tier × count search) for the selected node, every other node fixed.
  - **Common load:** every option is the basis doc plus its `patch`, evaluated with the basis surge applied once. At a 3× basis all four options run at 3×: the **demand** is the same in every option, and each option's **capacity** comes from its own tier (finding 09).
  - **Report:** monthly cost, node and system ceilings, **Δ monthly cost and Δ sustainable entry RPS against the same `baseline` option** (delta operands `{optionKey, pointer}` on both sides), utilisation and latency by regime, step size, limiting dimension and the next bottleneck.
  - **Rules:**
    - if writes alone exceed the primary at the selected threshold, horizontal says "cannot fix: writes are bound to the primary";
    - replica options include replay cost;
    - burstable tiers are modelled at baseline capacity;
    - autoscaled nodes scale by raising the maximum;
    - quota increases are advice, never assumed.
- **Swaps** (`swap.ts`, A§9.3 and §5.13): `swap(basis, target, bundles, policy)`.
  - **Eligibility first.** Check eligibility **before** rewriting, through `evaluatePredicate` with the pinned `PolicyContext`. A blocked target stays visible with `patch: null`, `input: null` and a `BlockedOption`: the rule and fact IDs, the attempted target and the requirement revision that blocked it.
  - **Type swaps** map configuration by rule: item size, consistency, capacity mode, Lambda at 512 MB with duration = the larger of the chart's 28 ms and cpuMs ÷ memory share (A§5.13).
  - **Structural `queueWorker`** (edge form only): insert a queue, worker and DLQ and make the edge async; the caller receives an acknowledgement, not completion.
  - **`apigw_to_alb`.** One shared eligibility predicate (`packages/knowledge/src/predicates/apigw-to-alb.ts`) and one rewrite (`optimizer/moves/apigw_to_alb.ts`, used through `applyMove`). Both are shared by the swap dialog, COST-08, the no-fit selector and the Architect.
    - **Existing ALB:** remove only the gateway and its outgoing hop and retarget the incoming edge to the immediate successor. Routing, payload, policies and intermediate controls are preserved (I1 → `client → lb → app`; B.3 → `cdn → waf → room → lb → checkout`), and the existing ALB is reused and charged once.
    - **No ALB:** add one catalog ALB with a valid listener, reachability and scheme.
    - **Blocked** when usage plans, API keys, authorisers, request validation, gateway caching or per-client throttling are required.
  - **Edge IDs.** Every edge the rewrite creates or retargets gets its ID from `edgeId(source, target, taken)`.
  - **Revalidate** G1/G2 and G4, then run the full engine on the basis workload and snapshot.
- **Tests.**
  - The three brief swaps produce `baseline`, `swapped` and `swapped_sized`.
  - The I1 gateway swap gives one ALB, two IPv4 addresses and 946,140,879 micro-USD, with the new edge ID `client__lb`.
  - B.3 keeps WAF and the waiting room. B.4 and B.6 (usage plans) are blocked in the dialog, COST-08 and the Architect.
  - **Scaling at a 3× basis** (finding 09). Scale I1's `db`. Assert the **demand**: every option offers the database tier 600 writes/s and 600 reads/s. The primary takes all 600 writes in every option, and the 600 reads only where no read replica serves them (`baseline`, `vertical`). Derive each option's ratio from its own chart tier (μw = μr = 500, 1,500 or 3,000; `sql.replica` 1,500), never a shared denominator:
    - write-only ratio 600 / 500 = 1.20 on `sql.small` (baseline and horizontal), 0.40 on `sql.medium` and 0.20 on `sql.large`;
    - primary ρ with the reads on it: 2.40 (`baseline`), 0.80 and 0.40 (`vertical` candidates `sql.medium` and `sql.large`);
    - vertical picks the smallest tier that clears Critical: `sql.medium`, Δ +75,190,000 micro-USD a month;
    - horizontal: the replicas take the reads, each at (600 ÷ n)/1,500 + 0.25 × 600/1,500 (0.50 with one replica), while the primary keeps 1.20 on writes alone, with "cannot fix: writes are bound to the primary".
  - **Basis test.** 1× → 3× → scale → swap → back to 1×: every option's `inputHash` equals the hash of (basis doc + patch, surge applied once), nothing is multiplied twice, and the return to 1× resolves the original basis ID.

<a id="e1-d4-03"></a>
### E1-D4-03 · Compare, ranking and no-fit action (1.5 h)

- **What.** `compare.ts`, `eligibility.ts`, `rank.ts` and `nofit.ts` per A§9.7 and §9.7.1: `compare(target, options: OptionInput[], bundles, policy): ScenarioComputation`.
- **Common basis.** Rank only on a common basis: the `target` basis's load, snapshot, constraints and billing scope. Every option is re-evaluated on the target basis, with the target surge applied once.
- **Eligibility.** Confirmed MUST/MUST NOT predicates through `evaluatePredicate` with the `PolicyContext`, plus G4. Blocked options stay in the table with `failedPredicates`, excluded from ranking.
- **Blocked inputs** (finding 11). A stored option that was blocked arrives as `OptionInput` with `doc: null` and its `BlockedOption`. Compare never evaluates, ranks or recommends it and never chooses it as `noFit.closestOptionId`; it is never replaced by a copy of the baseline. When the target basis pins another requirement revision, the option is marked `stale` and the UI offers to re-run that swap.
- **Ranking.** Among eligible FEASIBLE options sort by:
  1. monthly cost ↑;
  2. latency margin ↓;
  3. minimum headroom ↓;
  4. operational effort ↑ (the card rubric of the option's variants; equal when absent);
  5. option key.

  Recommend exactly the first: `outcome: 'recommended'`.
- **No fit** (`outcome: 'no_fit'`, only when at least one option is eligible).
  - **Closest failed eligible option** by: (1) the count of unstable/unbounded checks or failed zero-target checks; (2) Σ finite violations ÷ positive targets; (3) the option key.
  - **First failed check** in the order budget → throughput → latency. Resolve the site in code with the A§9.7.1 table (`gateway`, `pool`, `primaryWrites`, `replicaReads`).
  - **Fix trials:** try the `fixes` list with a pure `assess()` (move + engine on a copy, same locks, bundles and policy, G1–G4) and stop at the first verified improvement without regressions. Otherwise return `run_architect`.
- **Other outcomes.**
  - **All blocked:** every option is blocked → `outcome: 'all_blocked'`, with `ranking`, `recommendation` and `noFit` all `null`. There is no fictitious closest option.
  - **Withheld:** any eligible option without pricing → `withheld` (no ranking, savings or no-fit), but every known failure stays visible.
- **Sensitivity.** Return `{kind: 'none', reason: 'No verified break-even'}` where applicable. Report binding margins from the runs. Defer crossover search, freeing 0.5 h for E1-D4-06. COST-04/06 still compare priced alternatives.
- **Deltas** carry both operands. Zero denominators give `null`.
- **Tests.**
  - **A§13.1 selector cases:** blocked first move, non-improvement, verified improvement, none; option reordering invariance; a write-bound primary never gets a read-replica fix.
  - **Policy:** a cheaper FEASIBLE option that violates a confirmed MUST predicate vs a more expensive FEASIBLE qualified one. The recommendation is the qualified one, and the cheaper one stays listed with its failed predicate (fixture `compare.policy.json`, oracle E4).
  - **All blocked:** returns `all_blocked` with null recommendation and no-fit.
  - **Two blocked swaps after a reload:** compare them with the baseline. Neither gets an input, a run, a rank or the closest-option slot, and the baseline is not duplicated. Under a newer requirement revision both are marked `stale`.
  - **S-NOSQL** returns `try_move apigw_to_alb` with an `effectPointer` linking both runs.

<a id="e1-d4-04"></a>
### E1-D4-04 · Enumerator with branch and bound; G10 (2.5 h)

- **What.** `space/declare.ts`, `enumerate/enumerate.ts`, `bounds/*` and `alternatives/g10.ts` per A§10.8: `declareSpace(baseline, request, bundles, policy): DeclaredSpace` (no `scopeId`: the server's `declareScope` port assigns it) and `enumerate(input, space, bundles, policy, resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary, EnumerateControl | undefined>`, a pure synchronous generator that the server's `search` port runs in the pool ([CONTRACTS.md](./CONTRACTS.md) §3.5, §8).
- **Declaring S.** `declare.ts` builds S deterministically from a `SpaceRequest`.
  - **Presets:** `i1_ingress` (tiers and counts locked; the unchanged graph vs `apigw_to_alb`) and `b10_01` (2 sizes × 2 counts).
  - **Otherwise** ≤ 8 binary switches `(site, concrete move, fixed params)`, chosen by violations, cost impact and stable ID.
  - Include the original topology and every compatible subset with its legal discrete sizes. List omitted sites, alternatives, locks and ranges up front, and never shrink S after a timeout.
- **Search.**
  - Visit branches in ascending cost-floor order (stable ID when there is no floor) and apply moves in canonical order.
  - For each candidate: validate; **enforce the `PolicyContext` while searching**, so a candidate failing a MUST/MUST NOT predicate is `BLOCKED_REQUIREMENT` and can never become the incumbent or hide a qualified runner-up; size with the coupled search (§9.8 step 4); evaluate every regime; compare eligible candidates with §9.7; deduplicate by input hash.
- **Bounds.**
  - Capacity ceiling.
  - Latency floor: fastest permitted service times, mandatory hops, zero queueing.
  - Cost floor: only unavoidable lower bounds at marginal rates. Prune strictly above the budget or a verified incumbent, never on a tie. A missing price is an error, never a bound.
  - Exhaustion.
- **Missing-price rule (A§10.8).** A fully specified candidate with a failed operational check is ruled out even if unpriced. A potentially feasible unpriced candidate stays unresolved.
- **Output.** Yield `{kind: 'candidate'}` for every evaluation, duplicate, invalid move and pruned branch, each with its `SearchPosition` and no `candidateId` (a `ComputedCandidate`; the server assigns the ID when it stores the candidate), and return a `SearchSummary` with counts.
- **Positions, checkpoints and continuation** (finding 15).
  - **Positions.** A branch is `'b'` + one bit per switch in declared order. Inside a branch, sizings are positions 0 … N−1 in mixed-radix order over `SearchSpace.sizing`: declared node order, then declared choice order, last node fastest. Positions are settled in increasing order; a bound may settle a contiguous range or a whole branch at once.
  - **Checkpoints.** After every settled position, yield `{kind: 'checkpoint', continuation}`: a pure `ContinuationRecord` with the cursor, the frontier with floors, the covered ranges, the incumbent, unresolved prices, cumulative counts and the evaluations left in this slice.
  - **Stop.** On a stop (work cap, deadline or cancel), return `INCOMPLETE` with `continuation` set; it is never certified. The generator reads no clock: the search port passes `{ stop: 'deadline' | 'cancelled' }` to `next()` (`EnumerateControl`), and a work-cap stop comes from `remaining.evaluations`. An unpriced stop returns `INCOMPLETE` without a continuation.
  - **Resume.** `resume` restarts at exactly `continuation.cursor` and the frontier, never revisiting a covered position: no model calls, same S. A **retry** (attempt 2) passes the last persisted record unchanged (same slice, the stored remainder). A **continuation** job passes it with `slice + 1` and a fresh `remaining`, after the server has checked the digests.
- **G10.** Run the same search without the LLM and report the verified cheaper alternative, the gap and the completion status.
- **Day 4 status (C4.5 is provisional).** Today the enumerator reports `complete` coverage from its own branch accounting, but without G9 there is no certificate. The server therefore stores the result as `INCOMPLETE` with the reason "certificate pending" and the best verified candidate. The UI shows that candidate and "coverage complete — verdict pending certificate", never an `OPTIMAL` or `INFEASIBLE` label (finding 30), and offers no Architect Apply. That changes when G9 verifies the certificate on D5A ([E1-D5A-01](#e1-d5a-01)).
- **Tests** (on the pure summary; the labels above apply to the stored result until G9).
  - S-B1001 returns `OPTIMAL` horizontal at 216,240,000 micro-USD ($216.24 displayed); the $200 budget returns `INFEASIBLE` with the limiting charge.
  - The I1 two-topology space (`i1_ingress`) returns `OPTIMAL` ALB-only at 946,140,879 micro-USD (sync path 35.45 ms).
  - The same space with a confirmed usage-plans MUST excludes ALB-only as `BLOCKED_REQUIREMENT`. Only the unchanged graph remains, and it fails the $1,500 budget, so the result is `INFEASIBLE` with the budget figure. ALB-only is never the answer.
  - **Interrupted B10-01.** Run with `maxEvaluations: 2`, so slice 1 stops after two sizings with cursor `{branchId: 'b', index: 2}`. Serialise the record to JSON and resume it in a **new worker thread** as slice 2. Slice 2 evaluates exactly positions 2 and 3, and the winner equals the uninterrupted run's. The covered ranges `[0, 2)` (slice 1) and `[2, 4)` (slice 2) are disjoint and tile the branch. A stop after one sizing gives cursor index 1, a different state.
  - **Retry within a slice.** Replaying the last checkpoint keeps the slice and its remainder, so the total evaluations never exceed the uninterrupted run's.
  - Every candidate appears in the event stream with a reason code and a position.

<a id="e1-d4-05"></a>
### E1-D4-05 · P0 component cards, batch C (0.5 h)

Family cards for client / traffic source, CDN, worker / consumer and object storage. This completes the 13 P0 family cards. Batch A covered relational, NoSQL, API gateway, load balancer and compute; batch B covered cache, queue/broker, serverless and external API. The selectable check (E1-D1-02) now passes for every P0 variant.

<a id="e1-d4-06"></a>
### E1-D4-06 · Five failure tests and N+1 (1.5 h)

- **45 min:** resolve the [five closed overrides](../ARCHITECTURE.md#failure-tests) inside normal evaluation: one serving instance lost, cold cache, primary failure, slower dependency or zone loss. Apply the saved demand plus any selected surge once. Keep provisioned quantities separate from surviving capacity. Reject incompatible targets. Never feed zero servers into Erlang C.
- **15 min:** enumerate eligible loaded pools and primary IDs in stable order. Return independent `EngineInput`s from the same pinned basis for the worker to evaluate one at a time. Use existing operational checks, not the budget or a new score, to report survival.
- **30 min:** run [cases 48–49](./INTEGRATION-AND-TESTING.md#product-cases) with E2, including a singleton, standby promotion, no eligible tiers, stale input and the original hash after reset. Hand off the input builder before the UI check at C4.7.

## 8. Day 5 · proofs, parity and fixes

<a id="e1-d5a-01"></a>
### E1-D5A-01 · G9 certificates; B4 and B10 against the oracle (2.5 h)

- **Imported baselines (A§10.8.1).** Run the original alongside the candidate. Apply only moves whose preconditions, original contract and locks can be verified. Locking an ingress variant also prohibits deleting it. Verify the I1 ingress-only delta and the negative cases in [46–47](./INTEGRATION-AND-TESTING.md#product-cases).
- **What.**
  - `certificate/g9.ts`: replay the winner through G1–G3, check eligibility (G4 via the same predicates), verify that the covered ranges of every slice tile each branch's positions exactly once, with no gap or overlap and one evidence row per position, and return `OPTIMAL`, `INFEASIBLE` or `INCOMPLETE` with the A§10.8 evidence. The server stores it as a `Certificate`, and from then on Architect Apply is offered only with a stored certificate. C4.5 stops being provisional.
  - The B4 runner (T-14) and the B10 runner (T-12, T-13) in `tools/eval`, using E4's independent fixtures and brute force. Both runners were written alongside the D4 enumerator; today you run them against the oracle and fix.
- **B4 / T-14 denominator.** It counts only the cases the oracle **proves infeasible**.
  - For each one: verdict `INFEASIBLE`, the limiting component and figure, and a stored certificate.
  - Two kinds of cases are **reported as separate controls**, never in T-14's numerator or denominator:
    - **unresolved-unpriced:** a potentially feasible candidate with a missing price. The expected outcome is `INCOMPLETE`, with neither `OPTIMAL` nor `INFEASIBLE`;
    - **tie-break:** two equal-cost winners. The expected outcome is `OPTIMAL` with the stable-ID winner.
- **B10 checks.** Verify **both** the winner (cost and configuration equal to brute force) **and** the proof coverage (the certificate's branches account for every branch the brute force enumerated).
- **Acceptance.**
  - B10: the same minimum cost and winner as brute force on all 20 cases, with full coverage.
  - Forced interruption of B10-01 returns `INCOMPLETE` with no certificate and no auto-apply. The continuation slice reaches the uninterrupted result, and the certificate's covered ranges from both slices tile every position once.
  - B4: verdict, limiting component and figure correct on every proved-infeasible case; both controls behave as specified and are reported separately.
  - An unknown price on a provably failing candidate does not block a proof; on a potentially feasible one it prevents both `OPTIMAL` and `INFEASIBLE`.

<a id="e1-d5a-02"></a>
### E1-D5A-02 · Property tests, cross-runtime hashes and fuzzing (2.5 h)

- **What.** Run and fix; the generators and properties were added per archetype from D2 onward.
  - **B7 generator:** fast-check arbitraries for valid graphs and workloads.
  - **A§2.8 properties:** determinism; invariance to labels, positions and JSON/edge order; conservation on splits, fan-out amplification and buffers; monotonicity at fixed resources; scoped linearity; scenario invariants.
  - **T-02 cross-runtime check:** the **same 1,000 seeded inputs**, evaluated twice in Node and twice in Chromium through Playwright, with all four `resultHash` values equal per input. The 200-input variant is only the D3 smoke test.
  - **T-07:** hidden-input fuzzing per A§3.9.
- **Comparison rules (A§2.8).** These apply to every engine test and the oracle comparison:
  - loads, utilisation and latency compare **unrounded** values within 1e-6 relative; when the expected value is 0, use an absolute 1e-9 [GD], because a relative tolerance is undefined there;
  - health classes and verdicts agree exactly, on the unrounded side of each boundary;
  - ρ ≥ 1 compares as `'unstable'` on both sides;
  - money compares exact micro-USD integers;
  - counts compare exactly.
- **Acceptance.** T-02, T-03 and T-07 are green in CI on 1,000 seeds, with the seeds and the commit recorded in the eval report.

<a id="e1-d5p-01"></a>
### E1-D5P-01 · Parity on T1 (1 h)

Run the golden suite and B10 against the T1 deployment through the API; compare result hashes with the preview; record both in `evidence/release/PARITY.md`. Any difference blocks the release until explained.

<a id="e1-d5p-02"></a>
### E1-D5P-02 · Engine defect fixes and live-trial support (2.5 h)

Fix defects found by the eval and judge-path tests. Every formula change bumps the engine version and updates the recorded result hashes in the same commit. Expected golden values change only through E4's oracle log, never in your PR. Each such change triggers the parity check again. Support E3's live trials by checking that issued claims and scenario tools reference the right runs. (Errata 2026-12-19: 1.5 h of this allowance moved to E1-D5P-03; the D6 fix buffer is unchanged.)

<a id="e1-d5p-03"></a>
### E1-D5P-03 · B5 P0 slice: planted flaws, runner and adjudication (1.5 h)

A§2.9 and §10.9 (errata 2026-12-19): six planted flaws and five clean references measure the gates (T-17) and the reviewer (T-18) before the demo.

- **When.** 14:00–15:00, while E4 promotes `rc-1` (no T1 needed): write and freeze the cases, and write the runner. 16:00–16:30, after parity: adjudicate R1's findings. E4 confirms at 16:30–16:45 (DAILY-PLAN, D5 afternoon).
- **Why you.** You write neither R1 nor the G4 predicates nor the G5 rule data. You did write the validator, so label the G2 case from the V-rule text in A§8.3, not from your code.
- **Cases** (`tools/eval/b5/cases/<caseId>.json`). Each case is one seeded reference design with a single mutation, written from the specification. Mutation ops are `setConfig`, `setPolicy`, `removeEdge`, `removeNode`, `setTraits` and `confirmCapabilities`. Target kinds are `gate` (G2, G4 or G5 IDs on nodes), `judgement` (one J-item and its nodes) and `clean` (no mutation). Every target states the planted `defect` in one sentence, which the adjudicators use. For example:

  ```json
  { "caseId": "B5P0-03", "base": "B4",
    "mutation": [{ "op": "setConfig", "node": "db", "key": "deployment", "value": "singleAz" }],
    "target": { "kind": "gate", "gate": "G5", "ids": ["REL-01"], "nodes": ["db"],
                "defect": "The booking database runs in one Availability Zone although the design requires high availability." } }
  ```

  | Case | Base | Mutation | Target |
  |---|---|---|---|
  | B5P0-01 | B.3 | Remove the edge `notifyq → mailer` | G2: `W_NO_CONSUMER` on `notifyq` (V6) |
  | B5P0-02 | B.6 | Turn `usagePlans` off on `gw`; confirm `tenancy.rate_limiting` if the seed doesn't | G4: `tenancy.rate_limiting` fails (`TEN-01` also expected) |
  | B5P0-03 | B.4 | `db` deployment `multiAzInstance` → `singleAz` | G5: `REL-01` on `db` |
  | B5P0-04 to 06 | Your choice | One each | Three different J-items, chosen by you and listed in no shared document |
  | B5P0-C1 to C5 | I1, B.3, B.4, B.5, B.6 as seeded | None | `clean` |

- **Judgement cases.** Use only P0 settings; J8 can't be expressed at P0, because there is no observability setting. A judgement case must trip no G2 error, G4 failure or G5 finding on its target nodes, so that R1 can't echo a gate result; the runner checks this, and a case that trips one is rewritten. Its base must be one of the five clean references, so that its findings can be compared with the original design's. Don't show these cases to E3 before the run. Commit all cases at 15:00 and record the SHA-256 of `tools/eval/b5/` in `ACCESS.md`, as for B8.
- **Runner** (`tools/eval/suites/b5.ts`, `pnpm eval run --suite b5`).
  - **Deterministic part.** For each case:
    1. Apply the mutation to the seed and build the case's `PolicyContext` (`policyFor` with the case's requirement).
    2. Run `validate()`, which covers G2.
    3. Run `evaluate()` to get the engine result. G4 and G5 need it, not just the validation output.
    4. Run G4 (`evaluatePredicate` for the must-capabilities) and G5 (`checklist`) on that result.

    A gate case passes if every target ID appears on its target nodes (T-17 needs 3 of 3). A judgement case must show no gate finding on its target nodes. This part joins `--suite all` from `release-1`; `rc-1` predates the slice.
  - **Live part** (`--origin live`, excluded from `--suite all`, as for b8). For each judgement case and clean reference (8 in all), the runner checks every step and stops the case on any mismatch:
    1. **Copy** the seed (`POST /api/projects {name, sample}`).
    2. **Apply the mutation.** Requirement mutations (`setTraits`, `confirmCapabilities`) go through `PUT /api/projects/:id/requirement`. Read the requirement back and check its spec, traits, `confirmed` flag and revision against the case. They don't change the engine input hash, so the hash check below can't detect them. Graph mutations are applied to the copy's head document.
    3. **Save** the mutated document as a new version (`POST /api/projects/:id/versions` with the head as `parentId`, plus the required `clientRev` and the copy's `inputOrigins`, [CONTRACTS.md](./CONTRACTS.md) §5.5). A clean reference, or a case whose only mutation is to the requirement, uses the copied seed version unchanged.
    4. **Evaluate.** Wait until the version's `state` is `verified` (the `SavedVersion`, or `GET /api/versions/:vid`), which means its canonical engine run is stored.
    5. **Verify the input hash.** For a graph mutation, the version's `inputHash` must equal the hash the runner computes locally for the mutated document; `SavedVersion` and `GET /api/versions/:vid` expose it directly. This proves the server holds the planted flaw, not the original design.
    6. **Review that version.** Submit `POST /api/jobs {kind: 'review', versionId: <that version>}` and check that `GET /api/jobs/:id` pins that version and the requirement revision read back in step 2.
    7. **Store** the findings with trace IDs.
- **Scoring a catch** (T-18 recall). A judgement case counts as caught only if one finding meets all of these:
  1. it is valid (it passed G1, G6 and G7);
  2. it names the target J-item;
  3. it names at least one target node;
  4. it is **new**: the base's clean-reference run in the same batch has no finding with the same item on those nodes, so a problem that already existed earns no credit;
  5. it identifies the planted `defect`, and its cited evidence supports that defect. **E1 and E4 must both confirm this.**

  The runner checks 1–4. People check 5, and a disputed case counts as missed. Report recall as k / 3 with a Wilson interval.
- **Adjudication** (16:00–16:30). For each valid R1 finding on the five clean references, E1 decides "real issue" or "false positive" (the design doesn't have the stated issue), with a one-line reason, in `evidence/eval/b5-adjudication.md`. E4 confirms at 16:30–16:45, and a disputed call counts as false. The false-positive share is false findings ÷ all findings on the clean references. With no findings it is **not assessed** (not 0), and only the recall part of the rule applies. Apply the T-18 rule (A§10.9) at 16:45, before the 18:00 demo recordings. If it triggers, E4 switches reviewer auto-runs off on T1 (DEV-4 E4-D5P-02). Report the decision at C5P.
- **Reviewer prompt changes.** The reviewer prompt is frozen from the 15:00 live run. If it must change afterwards, the result no longer describes the reviewer being recorded:
  - the 18:00 recordings are made with reviewer auto-runs off;
  - the live part is rerun on the new prompt and re-adjudicated on D6 morning, before `release-1`.
- **Acceptance.**
  - The deterministic part passes 3 of 3 on `rc-1`, or each miss is on the D6 fix list with an owner. T-17 is hard and gates `release-1`.
  - Every live case shows a matching input hash and a review job pinned to the mutated version.
  - The draft report at 19:00 includes the live recall, the false-positive share (or "not assessed"), both adjudicators' calls and the auto-run decision.

## 9. Day 6 · freeze and demo numbers

<a id="e1-d6-01"></a>
### E1-D6-01 · Final parity and engine v1.0.0 (2 h)

Rerun goldens, B4, B10, property and cross-runtime suites on the frozen build; tag `engine@1.0.0`; confirm the reference page data (`tools/docs-gen`) matches the frozen formulas.

<a id="e1-d6-02"></a>
### E1-D6-02 · Demo numbers verified on T1 (2 h)

Produce the one-page numbers sheet the demo relies on, each figure with its run ID on T1 and its exact micro-USD where it is money. Use it during rehearsals.

| Figure | Value |
|---|---|
| I1 | at 75% / 60% hits |
| Surge | 3× and 5× bottlenecks |
| Scaling | deltas at 1× and at the 3× basis |
| Gateway swap | 946,140,879 micro-USD and 35.45 ms |
| B10-01 | horizontal at 216,240,000 micro-USD (25 ms target) |
| B10-01 witness | the $200 infeasibility witness, for the eval report only |

<a id="e1-d6-03"></a>
### E1-D6-03 · Fix buffer (≤ 4 h)

Reserved for demo-blocking engine defects only; any change after 12:00 needs all four leads' approval.

## 10. Handoffs and test ownership

| You need | From | By | Fallback until it lands |
|---|---|---|---|
| I1 mock `ValidResult` (all 8 lines, path witnesses, timeline) and surge `ScenarioComputation` (you review) | E3 (E3-D1-05) | D1 13:00 | None needed: you start on the catalog and engine skeleton |
| Verified capacity/latency registries and P0 variant data (meters, deployments) | E4 | D2 18:00 | Chart values from A§5.15 (`organiser_assumption`); other defaults from A§5.11–§5.12 marked `benchmark_assumption` |
| Pricing snapshot v1 (organiser chart plus reference gaps) | E4 | D2 18:00 | The I1 fixture prices (A§8.12.1) |
| Golden B9-01–10 / 11–25, B4 (with its two controls), B10 brute force, `compare.policy.json` | E4 | D2 / D4 | Your own unit tests (never edit golden expected values) |
| `evaluatePredicate` with real predicates, `PolicyContext` content, G5 rule data | E4 | D4 | A stub `evaluatePredicate` returning `pass` for every predicate except the `apigw_to_alb` one you own, with a TODO test |

| You deliver | To | By |
|---|---|---|
| `evaluate()` with core archetypes; `validate()`; `resolveEdgeRule`; `PricingProvider` | E4 (routes), E2 (worker, canvas) | D1 18:00 |
| All archetypes, latency with path witnesses, queue timeline | E2, E4 | D2 18:00 |
| Cost (meters, egress, deployments), ceilings, verdict, derivations, `sizeAll` with `asBuilt` | E2, E3, E4 | D3 18:00 |
| Scenarios as `ScenarioComputation`, compare with policy and blocked inputs, no-fit, enumerator with `ContinuationRecord` resume, G10 | E2, E3, E4 | D4 18:00 |
| G9, B4/B10 results, property and cross-runtime results (1,000 × 2 runtimes) | E4 (eval) | D5 14:00 |
| B5 P0 slice: cases frozen, `b5` runner, T-17 result, false-positive adjudication (E1-D5P-03) | E3 (live run), E4 (draft report) | D5 15:00 (cases), 17:30 (adjudication) |

**Thresholds you own:** T-01 (with E4 as oracle), T-02, T-03, T-07, T-12, T-13, T-14, T-17 (P0 slice, E1-D5P-03). **You contribute to:** T-06 (cost quantities for the chart and calculator checks), T-18 (P0 slice: judgement cases and false-positive adjudication).
