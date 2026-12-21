# 03 · Engine (ENG)

> **Module guide** · owner **E1**; **E4** reviews every engine PR as the independent oracle author · area: Modelling · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The pure, isomorphic engine that produces every number: validation, propagation, capacity, latency, cost, verdict and derivations. The same package runs in the browser worker and on the server, and the two must agree bit for bit.

## 1. Scope

| | |
|---|---|
| **Owns** | `evaluate`, `canonicalise`, `validate` (G1, G2), `explain` and the engine semver; the canonical run service and its routes; the I1 engine fixtures; property, metamorphic, fuzz and cross-runtime tests; engine parity on T1 and the demo numbers sheet |
| **Paths** | `packages/engine/**` (with `test/property/` and `test/fuzz/`), `e2e/cross-runtime.spec.ts`, `packages/domain/fixtures/{engine-result,scenario-computation,scenario-set}.*.json` (with Platform as steward), `apps/server/src/{services/engine-runs.ts, services/runs.ts, services/hash.ts, compute/engine.ts, http/routes/engine.ts}` |
| **Not here** | Data ([Catalog](./02-catalog.md)); scenarios, sizing and search ([Scenarios](./11-scenarios.md)); how results are drawn ([Results](./05-results.md)); golden expected values ([Evaluation](./15-evaluation.md), oracle author only) |
| **Design authority** | A§8 (all), A§2.8, A§11.5; CONTRACTS §3.3, §5.6, §8 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `evaluate(input, bundles)`, `canonicalise`, `validate`, `explain` | CONTRACTS §8 | Results (worker), Scenarios, Knowledge (predicates read results), AI assistant and decisions (claims), server routes |
| `POST /api/engine/runs`, `GET /api/engine/runs/:id`, derivations by JSON Pointer | CONTRACTS §5.6 | Editor (verification), Results (run inspector), Jobs |
| I1 result, surge computation and surge set fixtures | CONTRACTS §1 (mocks) | Every consumer until the real engine lands |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `Bundles`, `PricingProvider`, `resolveEdgeRule` | [Catalog](./02-catalog.md) | CONTRACTS §3.2 | The labelled Day 1 stub catalog; I1 fixture prices (A§8.12.1) |
| Golden cases B9-01–25 | [Evaluation](./15-evaluation.md) | `tools/eval/golden` | Your own unit tests; never edit golden expected values |

## 3. Working independently

- The engine is pure and owns no I/O, so every slice is a package PR plus its unit tests; the server route and the worker are thin adapters that already exist.
- A formula change bumps the engine version and regenerates recorded hashes in the same PR; golden **expected values** change only through the oracle log ([AGENTS.md](https://github.com/meet-sukhadiya-142/systemcraft/blob/main/AGENTS.md)).
- Consumers never wait: they build against the I1 fixtures in `packages/domain/fixtures/` and switch to the real engine by changing nothing but the import.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [ENG-01](#eng-01) | Contract review and mock review | E1 | 0.5 h | D1 | landed (Day 1 line) | E1-D1-01 |
| [ENG-02](#eng-02) | I1 result and scenario fixtures | E3 | 1 h | D1 | landed (Day 1 line) | E3-D1-05 |
| [ENG-03](#eng-03) | Engine skeleton, canonicalisation and hashing | E1 | 1.5 h | D1 | landed (Day 1 line) | E1-D1-03 |
| [ENG-04](#eng-04) | Validation V1–V11 (G1, G2) | E1 | 2 h | D1 | landed (Day 1 line) | E1-D1-04 |
| [ENG-05](#eng-05) | Resolve, order and propagate | E1 | 2.5 h | D1 | landed (Day 1 line) | E1-D1-05 |
| [ENG-06](#eng-06) | Capacity, utilisation and health for core archetypes | E1 | 1.5 h | D1 | landed (Day 1 line) | E1-D1-06 |
| [ENG-07](#eng-07) | Latency: Erlang C, delay model, slowest active sync path | E1 | 2.5 h | D1 | landed (Day 1 line) | E1-D2-04 |
| [ENG-08](#eng-08) | Queue and stream fluid model | E1 | 3 h | D2 | planned | E1-D2-01 |
| [ENG-09](#eng-09) | Batch sources, file units and schedules | E1 | 1.5 h | D2 | planned | E1-D2-02 |
| [ENG-10](#eng-10) | DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode | E1 | 2 h | D2 | planned | E1-D2-03 |
| [ENG-11](#eng-11) | Cost model and line items | E1 | 3 h | D3 | planned | E1-D3-01 |
| [ENG-12](#eng-12) | Ceilings and "Breaks at" | E1 | 1.5 h | D3 | planned | E1-D3-02 |
| [ENG-13](#eng-13) | Verdict and derivations | E1 | 1.5 h | D3 | planned | E1-D3-03 |
| [ENG-14](#eng-14) | Property tests, cross-runtime hashes and fuzzing | E1 | 2.5 h | D5 12:30 | planned | E1-D5A-02 |
| [ENG-15](#eng-15) | Parity on T1 | E1 | 1 h | D5 19:00 | planned | E1-D5P-01 |
| [ENG-16](#eng-16) | Engine defect fixes and live-trial support | E1 | 2.5 h | D5 19:00 | planned | E1-D5P-02 |
| [ENG-17](#eng-17) | Final parity and engine v1.0.0 | E1 | 2 h | D6 | planned | E1-D6-01 |
| [ENG-18](#eng-18) | Demo numbers verified on T1 | E1 | 2 h | D6 | planned | E1-D6-02 |
| [ENG-19](#eng-19) | Fix buffer | E1 | ≤ 4 h | D6 | planned | E1-D6-03 |

## 5. Tests and thresholds

- **Owns:** T-01 (code side; the oracle owns expected values), T-02 (cross-runtime determinism), T-03 (property and metamorphic), T-07 (hidden-input fuzzing).
- **Contributes:** T-06 (cost quantities for the chart and calculator checks).
- Reference values that must not move without an explanation in the PR: I1 at 1,000 RPS costs $3,341.34 a month with a 40.45 ms slowest path; with ALB-only ingress $946.14 and 35.45 ms, PostgreSQL at 80%.

## 6. Reference

<a id="code-layout"></a>
### Code layout

The pure engine. It imports only `domain` and `catalog` ([layer rules](../REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)).

```text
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
```

<a id="formula-reference"></a>
### Engine formula reference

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

**Engine-wide limitations to state in the eval report** (A§2.10): use steady-state regimes, fluid queues and mean latency. Failure tests change a serving assumption, not actual infrastructure. Capacities and latencies are largely the [organisers' chart](../../pricing.html) assumptions, the rest benchmark-graded; account quotas are defaults that differ per account; no inter-AZ or NAT data processing at P0. Use chart prices with on-demand us-east-1 prices only for gaps. Predictive fidelity against real infrastructure is not claimed.

## 7. Slice specifications

<a id="eng-01"></a>
<a id="e1-d1-01"></a>
### ENG-01 · Contract review and mock review (0.5 h: contracts during the freeze, mocks by 13:00)

*Was E1-D1-01 · assignee E1 · landed on the Day 1 line*

- **What.** Review [CONTRACTS.md](../CONTRACTS.md) §3.1–§3.5 for every engine, scenario and optimizer type. Then review E3's hand-built I1 fixtures ([ENG-02](#eng-02)) for engine correctness:
  - all eight priced lines and their exact micro-USD;
  - the path witnesses and timeline;
  - the surge `ScenarioComputation`.
- **Why the mock moved.** Building the mock moved to E3 so your Day 1 fits 10 hours (ROADMAP capacity table); E3 also consumes it first (claims and renderer).
- **Acceptance.** You approve both fixtures by 13:00. CI asserts `total = sum(lines)` = 3,341,340,879 micro-USD.

<a id="eng-02"></a>
<a id="e3-d1-05"></a>
### ENG-02 · I1 result and scenario fixtures (1 h, 12:00–13:00, right after the freeze)

*Was E3-D1-05 · assignee E3 · landed on the Day 1 line*

- **What.** Hand-build the mock results that E2 and E3 consume until the engine lands. E1 reviews them for engine correctness by 13:00 ([ENG-01](#eng-01)).
  - **`packages/domain/fixtures/engine-result.i1.json`:** a complete `ValidResult` for S-I1 from the A§8.12 numbers.
    - **Cost:** `PricedCost` with **all eight** priced lines in micro-USD and their `priceRefs` (origin and chart ID, A§5.15): HTTP API 2,395,200,000; `lb.medium` 45,630,000; 4 × `compute.medium` 288,320,000; 2 × `cache.medium` 184,540,000; `sql.small` 47,450,000; `sql.storage` 12,000,000; IPv4 7,300,000 and egress 360,900,879 (both `aws_reference`). Total 3,341,340,879.
    - **Latency:** path witnesses `read:miss` (critical, 40.4458 ms, through `cache`), `write` (39.4444 ms) and `read:hit` (28.3347 ms).
    - **Timeline:** for the I1 regimes.
    - **Derivation:** one for `/regimes/baseline/nodes/db/rho`.
  - **`scenario-computation.surge.i1.json`:** the pure output, with 1×/3× options and new bottlenecks App and PostgreSQL.
  - **`scenario-set.surge.i1.json`:** the server record built from it, with IDs and the basis.
- **Why.** E2 and E3 build against these from 13:00 without waiting for the engine. CI asserts `total = sum(lines)` (CONTRACTS §10 check 1).
- **Acceptance.** All three fixtures parse with the Zod schemas in CI; E2 renders node health and the cost panel from the I1 fixture by 15:00.

<a id="eng-03"></a>
<a id="e1-d1-03"></a>
### ENG-03 · Engine skeleton, canonicalisation and hashing (1.5 h)

*Was E1-D1-03 · assignee E1 · landed on the Day 1 line*

- **What.** `evaluate()` pipeline with empty stages; `canonicalise(input, bundles)`; `inputHash` and `resultHash`.
- **Canonical input rules** (A§8.2): resolve explicit defaults and record their origin; sort object keys; sort nodes and edges by ID; normalise −0 to 0; reject NaN/Infinity with `E_NUMERIC_RANGE`; **exclude** document `id`, `name`, labels, `layout`, `groups`, colours; **include** all effective policies, workload, constraints, settings and the scenario.
- **Hashes.** `inputHash = sha256(canonicalJson + engineVersion + catalog/pricing/assumptions digests)`; `resultHash = sha256(canonical result without resultHash)`; run IDs, timings, G5 findings and AI text are not part of the result.
- **Tests.** Renaming a label or moving a node keeps `inputHash`; permuting node order keeps it; changing a tier, a capacity entry or the snapshot changes it; the same input hashed in Node twice is identical.

<a id="eng-04"></a>
<a id="e1-d1-04"></a>
### ENG-04 · Validation V1–V11 (G1, G2) (2 h)

*Was E1-D1-04 · assignee E1 · landed on the Day 1 line*

- **What.** One function per rule from A§8.3 returning `Issue[]` with the codes in [CONTRACTS.md](../CONTRACTS.md) §4; `validate(doc, bundles)` runs them in order. The graph limits (≤ 100 nodes, ≤ 300 edges) are enforced by the domain schema before `validate()` (`E_GRAPH_TOO_LARGE`, 413), so `validate()` does not repeat them.
- **Business logic.**
  - Resolve implied cache-aside edges (R-CA) **before** cycle (V4) and reachability (V5) checks.
  - V3 pair check calls `resolveEdgeRule` ([COMPONENT-TAXONOMY.md](../COMPONENT-TAXONOMY.md) §3). The **first** rule whose roles and variant filters match decides, and the edge is valid only if that rule lists its `mode`. A client → relational/NoSQL edge, a synchronous enqueue or a synchronous scheduler call is `E_EDGE_PAIR`; the hint names the allowed modes or targets.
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

<a id="eng-05"></a>
<a id="e1-d1-05"></a>
### ENG-05 · Resolve, order and propagate (2.5 h)

*Was E1-D1-05 · assignee E1 · landed on the Day 1 line*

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

<a id="eng-06"></a>
<a id="e1-d1-06"></a>
### ENG-06 · Capacity, utilisation and health for core archetypes (1.5 h)

*Was E1-D1-06 · assignee E1 · landed on the Day 1 line*

- **What.** Capacity models for `pool.instances`, `store.primaryReplica`, `cache.distributed`, `router.quota` (a shared account quota across all nodes of the service), `router.elastic` (reported Elastic unless a chart tier sets a provisioned limit, `cap.lbTier`) and `store.requestQuota` (A§8.7 table); per-node utilisation per dimension, binding dimension and health.
- **Physical vs billed instances.** Capacity uses the deployment's **physical** and **readable** instance counts (`DeploymentDef`, CONTRACTS §3.2). A Multi-AZ instance has one readable instance plus a standby that adds +1 ms to writes. A Multi-AZ DB cluster has readable standbys. Billing uses the deployment's price IDs on D3 and never multiplies a Multi-AZ SKU by the physical count.
- **Health classification on unrounded values.** Healthy if ρ < 0.70; Warning if 0.70 ≤ ρ ≤ 0.95; Critical if ρ > 0.95; Idle when there is no work including backlog; Elastic when no ceiling is modelled. Compare scaled demand against capacity (`100·λ` vs `70·μ` and `95·μ`) so exact boundaries classify identically in every runtime.
- **Tests.** I1 PostgreSQL ρ = 0.80 Warning (binding cpu, 400 ÷ 500); App ρ = 0.50 Healthy; ALB `lb.medium` ρ = 0.20 Healthy, and `lb.small` at 1,000 RPS is 1.00 Critical; boundary fixture 69.999%, 70%, 95%, 95.001% → Healthy, Warning, Warning, Critical; the Healthy-only feasibility cut is strict (< 0.70). A `vm.t3.micro` pool (2 vCPU, 10% baseline) has CPU capacity 500 RPS and `cpuBaseline` 50 RPS; at 40 RPS `cpuBaseline` binds at 0.80 (Warning).

<a id="eng-07"></a>
<a id="e1-d2-04"></a>
### ENG-07 · Latency: Erlang C, delay model, slowest active sync path (2.5 h)

*Was E1-D2-04 · assignee E1 · landed on the Day 1 line*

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

<a id="eng-08"></a>
<a id="e1-d2-01"></a>
### ENG-08 · Queue and stream fluid model (3 h)

*Was E1-D2-01 · assignee E1 · due D2*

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

<a id="eng-09"></a>
<a id="e1-d2-02"></a>
### ENG-09 · Batch sources, file units and schedules (1.5 h)

*Was E1-D2-02 · assignee E1 · due D2*

- **What.** `source.schedule` seeding (`invocationsPerMinute ÷ 60`, independent of RPS); `source.batch` seeding over its window intervals; `batchUnit` conversion on edges; `batch.window` capacity and completion.
- **Business logic** (A§8.4 "Batch operations vs records"): `files = ceil(V ÷ F)` per run; a `batchUnit=file` edge carries `files ÷ W` operations/s during the window and `files × runsPerMonth` per month; storage edges transfer the bytes of all V records (partial last file not padded); notification edges carry only their reference payload (1 KB [A]); queue departures are already messages (never divide by F again); schedules and file notifications trigger the **same** batch; ETL and warehouse work stay V records per run; never apply file grouping to the live stream. `batch.window`: ρ = (V ÷ W) ÷ capacity; completion time V ÷ capacity checked against W (TR-10).
- **Tests.** S-PIPE: 20,000 uploads, notices and reads per run; 1.389 ops/s; 600,000/month; V = 10,001 → 2 files; V = 0 → 0 files and no NaN; ETL processes 200 M records once even with two triggers.

<a id="eng-10"></a>
<a id="e1-d2-03"></a>
### ENG-10 · DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode (2 h)

*Was E1-D2-03 · assignee E1 · due D2*

- **What.** Remaining capacity models from A§8.7: `store.requestUnits`, `pool.concurrency`, replica reads and replay on `store.primaryReplica`, database connections, `sink.external`/`sink.quota`, `router.fanout`, `filter` block share, `limiter` wait mode.
- **Business logic.**
  - DynamoDB: per item WRU = ⌈item KB⌉ × (2 if transactional), RRU = ⌈item KB ÷ 4⌉ × (0.5 eventual, 1 strong, 2 transactional); weight by `transactionalShare`; each GSI computed separately; hot partition = `hotKeyShare × units/s` against 1,000 WCU / 3,000 RCU; on-demand table quota (40,000 units *(verify)*); provisioned: demand ÷ provisioned units.
  - Lambda: N = invocations/s × duration s; check reserved concurrency, shared unreserved demand against the remaining account pool, total against the account limit, and the synchronous invocation rate ≤ 10 × concurrency; cold starts add `coldStartRate × coldStartMs` to latency (none with sufficient provisioned concurrency).
  - Connections: Σ callers × pool size (functions: their concurrency) vs `LEAST(DBInstanceClassMemory ÷ 9,531,392, 5,000)`.
  - Limiter wait mode: admitted up to L; excess enters a queue balance (reuse `fluid.ts`); waiting time is added to the caller's latency.
- **Tests.** Flash-sale hot SKU: 30% × 6,000 writes/s × 2 WRU = 3,600 units/s on one partition → ρ 3.6 Critical; Lambda 500/s × 200 ms = 100 concurrency; a function above the account limit flags every member of the shared pool.

<a id="eng-11"></a>
<a id="e1-d3-01"></a>
### ENG-11 · Cost model and line items (3 h)

*Was E1-D3-01 · assignee E1 · due D3*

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

<a id="eng-12"></a>
<a id="e1-d3-02"></a>
### ENG-12 · Ceilings and "Breaks at" (1.5 h)

*Was E1-D3-02 · assignee E1 · due D3*

- **What.** `ceilings/beta.ts`: a unit-load pass computing β (utilisation per entry RPS) for every node and dimension including shared pools; saturation ceiling 1/β and no-Critical boundary 0.95/β; system values = minimum, with node, dimension and regime. `bisect.ts` for nonlinear cases (limiters, autoscaling steps, queue drains): split at known changes and bisect only monotone, bracketed intervals (≤ 40 iterations); otherwise report `'unbounded'` or `'unresolved'`.
- **Tests.** I1: breaks at 1,187.5 RPS on `db` cpu, saturation 1,250; App ceiling at 95% = 1,900 RPS; ALB at 4,750 RPS; zero RPS input still yields ceilings from the unit pass (no division by zero); a limiter's rejected traffic never counts as throughput.

<a id="eng-13"></a>
<a id="e1-d3-03"></a>
### ENG-13 · Verdict and derivations (1.5 h)

*Was E1-D3-03 · assignee E1 · due D3*

- **What.** `verdict/checks.ts` builds `MeasuredCheck`s per A§8.10 for each active interval: throughput (admit the full target with no hidden drops; every limited dimension ≤ 0.95, or < 0.70 in Healthy-only mode; quotas respected; queues stable, drained within schedule, no retention failure), latency and deadlines (slowest active sync E2E ≤ max latency; async completion ≤ target; batch window), budget (total ≤ budget). `kleene.ts` combines them; `unpricedVerdict()` from A§11.1. `derivations/registry.ts` maps `formulaId` → expression; every reported metric gets a JSON Pointer derivation with inputs as pointers or catalog references; `explain(result, pointer)`.
- **Tests.** Kleene truth table (all PASS; one FAIL; no FAIL + missing price; FAIL + missing price → INFEASIBLE); I1 budget FAIL with margin −1,841,340,879 micro-USD (1,500,000,000 − 3,341,340,879); every numeric leaf under `/regimes/*/nodes/*` has a derivation (property test).

<a id="eng-14"></a>
<a id="e1-d5a-02"></a>
### ENG-14 · Property tests, cross-runtime hashes and fuzzing (2.5 h)

*Was E1-D5A-02 · assignee E1 · due D5 12:30*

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

<a id="eng-15"></a>
<a id="e1-d5p-01"></a>
### ENG-15 · Parity on T1 (1 h)

*Was E1-D5P-01 · assignee E1 · due D5 19:00*

Run the golden suite and B10 against the T1 deployment through the API; compare result hashes with the preview; record both in `evidence/release/PARITY.md`. Any difference blocks the release until explained.

<a id="eng-16"></a>
<a id="e1-d5p-02"></a>
### ENG-16 · Engine defect fixes and live-trial support (2.5 h)

*Was E1-D5P-02 · assignee E1 · due D5 19:00*

Fix defects found by the eval and judge-path tests. Every formula change bumps the engine version and updates the recorded result hashes in the same commit. Expected golden values change only through E4's oracle log, never in your PR. Each such change triggers the parity check again. Support E3's live trials by checking that issued claims and scenario tools reference the right runs. (Errata 2026-12-19: 1.5 h of this allowance moved to [EVR-09](./15-evaluation.md#evr-09); the D6 fix buffer is unchanged.)

<a id="eng-17"></a>
<a id="e1-d6-01"></a>
### ENG-17 · Final parity and engine v1.0.0 (2 h)

*Was E1-D6-01 · assignee E1 · due D6*

Rerun goldens, B4, B10, property and cross-runtime suites on the frozen build; tag `engine@1.0.0`; confirm the reference page data (`tools/docs-gen`) matches the frozen formulas.

<a id="eng-18"></a>
<a id="e1-d6-02"></a>
### ENG-18 · Demo numbers verified on T1 (2 h)

*Was E1-D6-02 · assignee E1 · due D6*

Produce the one-page numbers sheet the demo relies on, each figure with its run ID on T1 and its exact micro-USD where it is money. Use it during rehearsals.

| Figure | Value |
|---|---|
| I1 | at 75% / 60% hits |
| Surge | 3× and 5× bottlenecks |
| Scaling | deltas at 1× and at the 3× basis |
| Gateway swap | 946,140,879 micro-USD and 35.45 ms |
| B10-01 | horizontal at 216,240,000 micro-USD (25 ms target) |
| B10-01 witness | the $200 infeasibility witness, for the eval report only |

<a id="eng-19"></a>
<a id="e1-d6-03"></a>
### ENG-19 · Fix buffer (≤ 4 h)

*Was E1-D6-03 · assignee E1 · due D6*

Reserved for demo-blocking engine defects only; any change after 12:00 needs all four leads' approval.
