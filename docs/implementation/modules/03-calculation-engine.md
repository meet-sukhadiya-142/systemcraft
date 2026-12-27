# 03 · Calculation engine (ENG)

> **In one line:** the calculator that produces every number in SystemCraft. Given a diagram and a workload, it computes the requests per second reaching each component, how busy each one is and its health colour, latency, queue backlogs, monthly cost, the traffic level where the system breaks, the FEASIBLE / INFEASIBLE verdict, and *how* each number was calculated. It uses **no AI, no clock and no randomness**: the same input always gives the same output, in the browser and on the server, bit for bit.
>
> Area: Modelling · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The brief's key mandate is that every number comes from deterministic code and the AI only reasons and explains. This module is that code. It turns a diagram, a workload and the catalog into loads, utilisation, health, latency, queue behaviour, cost, ceilings, a verdict and a derivation for every number. Engine accuracy is **30%** of the judging score, and the AI decision intelligence (another 30%) cites only engine output. Every product module, and the judges through the "Explain this number" links, consumes it.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| `evaluate`, `canonicalise`, `validate`, `explain` (pure, isomorphic) | Catalog data, prices and `PricingProvider` ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)) |
| Validation rules V1–V11 (gates G1, G2) | Scenarios, sizing and search ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| Propagation, capacity, health, latency, queues, batch, cost, ceilings, verdict, derivations | Drawing results, the preview worker and the run inspector ([05 Results and explanations](./05-results-and-explanations.md)) |
| Engine-run routes and the `engine_runs` table | Golden expected values, written independently as the oracle ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| The I1 result and scenario fixtures every module builds against | The server kernel and compute pool ([01 Platform and operations](./01-platform-and-operations.md)) |
| Property, cross-runtime and fuzz suites; parity on T1; `engine@1.0.0` | Policy predicates that read results ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| ENG-FR-01 | Provide committed I1 result, surge computation and surge set fixtures before the engine exists | Must | CONTRACTS §1 |
| ENG-FR-02 | Canonicalise the input and compute `inputHash` and `resultHash`, so equal inputs give equal fingerprints | Must | ARCHITECTURE §8.2 |
| ENG-FR-03 | Validate a document with rules V1–V11 and return node-specific `Issue[]`, never wrong numbers or a crash | Must | ARCHITECTURE §8.3 |
| ENG-FR-04 | Propagate offered reads, writes and bytes per second from the entry points through every edge, per regime | Must | ARCHITECTURE §8.4; Brief |
| ENG-FR-05 | Compute utilisation per resource, the binding resource and health (Healthy < 70%, Warning 70–95%, Critical > 95%, Idle, Elastic) | Must | ARCHITECTURE §8.7; Brief |
| ENG-FR-06 | Compute latency from each component's base latency rising with utilisation (Erlang C, delay model) along the slowest active sync path | Must | ARCHITECTURE §8.8; Brief; D-15 |
| ENG-FR-07 | Model queues and streams with a fluid model: backlog, drain time, message age, retention, departures and a timeline | Must | ARCHITECTURE §8.6 |
| ENG-FR-08 | Model scheduled and batch sources, file units and batch windows | Must | ARCHITECTURE §8.4 |
| ENG-FR-09 | Model DynamoDB, Lambda, replicas, connections, sinks, fan-out, filters and limiter wait mode | Must | ARCHITECTURE §8.7 |
| ENG-FR-10 | Compute monthly cost per component and in total from the price snapshot, with `total = sum(lines)` and `UNAVAILABLE` on any missing in-scope price | Must | ARCHITECTURE §8.9; Brief; D-13, D-24 |
| ENG-FR-11 | Report ceilings: the entry RPS where the first node goes Critical ("Breaks at") and where it saturates | Must | ARCHITECTURE §8.7 |
| ENG-FR-12 | Produce a FEASIBLE / INFEASIBLE / UNAVAILABLE verdict against throughput, latency and budget targets with Kleene precedence | Must | ARCHITECTURE §8.10; Brief |
| ENG-FR-13 | Give every reported number a derivation addressed by JSON Pointer, returned by `explain` | Must | ARCHITECTURE §8.11 |
| ENG-FR-14 | Serve `POST /api/engine/runs`, `GET /api/engine/runs/:runId` and the derivations route | Must | CONTRACTS §5.6 |
| ENG-FR-15 | Prove determinism, conservation and robustness with property, cross-runtime and fuzz suites | Must | ARCHITECTURE §2.8, §3.9 |
| ENG-FR-16 | Give identical result hashes on T1 and on the preview, and release a tagged `engine@1.0.0` | Must | ARCHITECTURE §12.5 |
| ENG-FR-17 | Report a sensitivity output for the binding check (see [proposal P-3](#proposals-for-review)) | Later | Proposal |
| ENG-FR-18 | Report headroom per node and cost per 1,000 requests (see [proposal P-4](#proposals-for-review)) | Later | Proposal |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| ENG-NFR-01 | Determinism | Same input → same `resultHash` in Node and Chromium on 1,000 seeded inputs (T-02) |
| ENG-NFR-02 | Purity | No I/O, clock, randomness, `Math.pow`, `Math.exp`, `Math.log*`, `Math.sqrt` or `**`; enforced by lint |
| ENG-NFR-03 | Layering | `core/engine` imports only `domain` and `catalog` (`pnpm lint:layers`) |
| ENG-NFR-04 | Robustness | Invalid input returns `Issue[]`; extreme inputs give finite numbers, no NaN and no unflagged infinity (T-07) |
| ENG-NFR-05 | Exact money | Integer micro-USD in `bigint`; `total = sum(lines) = sum(byNode) + shared` |
| ENG-NFR-06 | Performance | Canonical run p95 < 300 ms through the API; `evaluate` within the 2 s compute-pool limit (ARCHITECTURE §12.3) |
| ENG-NFR-07 | Versioning | Engine semver plus git SHA recorded on every run; a formula change bumps the version |
| ENG-NFR-08 | Input size | ≤ 100 nodes and ≤ 300 edges, enforced by the domain schema before `validate()` (`413 E_GRAPH_TOO_LARGE`) |

### 1.5 Configuration

The engine is pure, so it reads nothing from the environment. Every tunable value arrives through the input (workload, constraints, settings) or the bundles.

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Health bands | Code constant (fixed by the brief) | 0.70 / 0.95 | Fixed | Healthy, Warning, Critical classification |
| Confidence bands | Code constant | High < 0.70, Medium 0.70–0.85, Low > 0.85 | Fixed | Latency confidence from the critical path's highest ρ |
| Engine version | Code constant | semver, `1.0.0` at release | Bumped on every formula change | Part of `inputHash` |
| Month length | Code constant | 2,628,000 s; 730 h | Fixed (ARCHITECTURE §8.9) | Clock total and monthly quantities |
| Comparison tolerances | Code constant | 1e-6 relative; 1e-9 absolute at 0 | Fixed (ARCHITECTURE §2.8) | Engine tests and oracle comparison |
| Bisection limit | Code constant | 40 iterations | Fixed | Ceiling search on nonlinear intervals |
| Autoscale padding | Data file (assumptions) | 900 s per peak | ≥ 0 | Autoscaled billing quantities |
| `hopLatencyMs` | Data file (assumptions) / input setting | 0 | ≥ 0 | Network hop added per edge |
| CDN cacheable share q, edge hit hₑ | Data file (assumptions) | 0.6, 0.9 | 0–1 | `cdn.origin` |
| Drain reserve ρ_t | Data file (assumptions) | 0.7 | 0–1 | `queue.drainHint` |
| Write-behind `coalesceFactor` | Node config | 1.0 | 0 < f ≤ 1 | Writes forwarded to the store |
| CPU profile `cpuMs` | Data file (capacity registry) | 4 ms (light 2, heavy 20) | > 0 | Pool CPU capacity and service time |
| Replica replay factor | Data file (capacity registry) | 0.25 | 0–1 | Replica utilisation |
| Account and service quotas | Data file (capacity registry) | Lambda account concurrency 1,000; DynamoDB on-demand table 40,000 units *(verify)*; SQS Standard in-flight 120,000 | Per registry entry | Quota checks |
| Notification payload | Data file (assumptions) | 1 KB [A] | > 0 | Bytes on file-notification edges |
| Graph limits | Code constant (domain schema) | 100 nodes, 300 edges | Fixed | `E_GRAPH_TOO_LARGE` |

### 1.6 Acceptance criteria

1. The three I1 fixtures parse with the Zod schemas, and CI asserts `total = sum(lines)` = 3,341,340,879 micro-USD. Proves ENG-FR-01.
2. Renaming a label, moving a node or permuting node order keeps `inputHash`; changing a tier, a capacity entry or the snapshot changes it. Proves ENG-FR-02.
3. Every Appendix B reference system validates with zero errors through the full `validate()`, so all 80 reference edges pass V3; removing B.1's `app → db` write edge gives `E_NO_WRITE_PATH`. Proves ENG-FR-03.
4. S-I1 baseline: gateway 1,000 RPS; each of 4 app tasks 250 RPS; cache 800 lookups, 200 fills, 200 invalidations; PostgreSQL 200 reads + 200 writes. Proves ENG-FR-04.
5. I1: PostgreSQL ρ = 0.80 Warning (CPU, 400 ÷ 500); App 0.50 Healthy; ALB `lb.medium` 0.20 Healthy; boundaries 69.999%, 70%, 95%, 95.001% → Healthy, Warning, Warning, Critical. Proves ENG-FR-05.
6. I1 latency: `read:miss` 40.4458 ms (critical), `read:hit` 28.3347 ms, `write` 39.4444 ms, hit-weighted 31.3625 ms; Erlang C check c = 4, S = 20 ms, λ = 150/s → C = 0.5094, W_q = 10.19 ms. Proves ENG-FR-06.
7. Queue oracle: m_b 100, m_p 300, T 60, μ 200 → backlog 6,000, age 30 s, drain 60 s, 24,000 departures. Proves ENG-FR-07.
8. S-PIPE: 20,000 uploads, notices and reads per run; 1.389 ops/s; 600,000 per month. Proves ENG-FR-08.
9. Flash-sale hot SKU gives 3,600 units/s on one partition → ρ 3.6 Critical; Lambda 500/s × 200 ms = 100 concurrency. Proves ENG-FR-09.
10. I1 costs exactly 3,341,340,879 micro-USD; ALB-only 946,140,879; removing the ElastiCache price → `UNAVAILABLE` naming `chart.cache.medium`. Proves ENG-FR-10.
11. I1 breaks at 1,187.5 RPS on `db` CPU, saturation 1,250. Proves ENG-FR-11.
12. I1 budget FAIL with margin −1,841,340,879 micro-USD; the Kleene truth table holds. Proves ENG-FR-12.
13. Every numeric leaf under `/regimes/*/nodes/*` has a derivation. Proves ENG-FR-13.
14. T-02, T-03 and T-07 are green on 1,000 seeds. Proves ENG-FR-15.
15. Every golden and B10 hash on T1 matches the preview, and `engine@1.0.0` is tagged. Proves ENG-FR-14, ENG-FR-16.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | `contracts-v1`, server route ([PLT-05](./01-platform-and-operations.md#plt-05)), compute pool, T1 ([PLT-10](./01-platform-and-operations.md#plt-10)) | CONTRACTS §2–§4 | — |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | `Bundles`, `PricingProvider`, `resolveEdgeRule` | CONTRACTS §3.2 | The labelled stub catalog; I1 fixture prices (ARCHITECTURE §8.12.1) |
| Uses | [18 Evaluation and release](./18-evaluation-and-release.md) | Golden cases B9-01–25 | `tools/eval/golden` | The module's own unit tests; never edit golden expected values |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | `evaluate` in the preview worker ([RES-01](./05-results-and-explanations.md#res-01)), run inspector, timeline | CONTRACTS §3.3, §5.6, §8 | `core/domain/fixtures/engine-result.i1.json` |
| Used by | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `evaluate`, results | CONTRACTS §8 | The I1 fixtures |
| Used by | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | Results read by predicates | CONTRACTS §3.3 | The I1 fixtures |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Claims bound to results and derivations | CONTRACTS §3.3, §5.6 | The I1 fixtures |
| Used by | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Engine runs in jobs | CONTRACTS §5.6 | The I1 fixtures |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Verification of saved versions | CONTRACTS §5.6 | The I1 fixtures |

## 2. Design

The design authority is [ARCHITECTURE](../../ARCHITECTURE.md) §8 (all), §2.8 and §11.5; CONTRACTS §3.3, §5.6 and §8.

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Pure / isomorphic | No I/O, clock or randomness / the same code runs in the browser and on Node |
| Canonicalise | Put the input in one fixed form (sorted keys and IDs, defaults resolved) so it can be hashed |
| `inputHash` / `resultHash` | SHA-256 fingerprints of the canonical input and of the result; equal hashes prove identical results |
| Regime | A traffic situation evaluated separately: baseline, peak, surge, recovery |
| Propagation | Pushing requests per second from the entry points through every edge to the data stores |
| Archetype | The engine's behaviour class for a component (for example `pool.instances`, `store.primaryReplica`, `cache.distributed`) |
| ρ (rho) / binding dimension | Utilisation (load ÷ capacity) / the resource (CPU, connections, quota…) with the highest ρ |
| Erlang C (M/M/c) | The standard queueing formula: waiting time rises sharply as a server pool gets busy |
| Fluid queue model | Backlog grows when arrivals exceed the drain rate and shrinks when they don't, interval by interval |
| Path witness | One traced request path (for example `read:miss`) with each hop's latency; the slowest active one is the critical path |
| Ceiling / "Breaks at" | The entry RPS at which the first node goes Critical (95%) or saturates (100%) |
| Kleene verdict | Three-valued logic: any FAIL → INFEASIBLE; otherwise any missing price → UNAVAILABLE; otherwise FEASIBLE |
| Derivation | The record behind a number: formula, inputs (each linkable) and sources, addressed by a JSON Pointer |
| Golden case | A hand-checked expected result written independently of the engine (the oracle); engine pull requests never edit it |
| R-CA | The implied cache-aside edges resolved before cycle and reachability checks |
| WRU / RRU / WCU / RCU | DynamoDB write and read request units / write and read capacity units |
| [A] | An assumption, listed in the assumptions register (ARCHITECTURE §8.13) |

### 2.2 What this module provides

| What | Contract | Used by |
|---|---|---|
| `evaluate(input, bundles)`, `canonicalise`, `validate`, `explain` | CONTRACTS §8 | Results (worker), Scenarios, Knowledge, AI assistant and decisions, server routes |
| `POST /api/engine/runs`, `GET /api/engine/runs/:runId`, `GET /api/engine/runs/:runId/derivations?pointer=…` | CONTRACTS §5.6 | Editor (verification), Results (run inspector), Jobs |
| I1 result, surge computation and surge set fixtures | CONTRACTS §1 (mocks) | Every consumer until the real engine lands |

### 2.3 Pipeline

`evaluate()` runs these stages in order: canonicalise → validate → resolve → order → regimes → propagate → queues → capacity → latency → cost → ceilings → verdict → derivations → assemble. The server route ([PLT-05](./01-platform-and-operations.md#plt-05)) and the browser worker ([RES-01](./05-results-and-explanations.md#res-01)) are thin adapters around it.

### 2.4 Canonicalisation and hashing (ARCHITECTURE §8.2)

- **Canonical input:** resolve explicit defaults and record their origin; sort object keys; sort nodes and edges by ID; normalise −0 to 0; reject NaN and Infinity with `E_NUMERIC_RANGE`.
- **Excluded:** the document `id`, `name`, labels, `layout`, `groups` and colours. **Included:** every effective policy, the workload, constraints, settings and the scenario.
- `inputHash = sha256(canonicalJson + engineVersion + catalog, pricing and assumptions digests)`.
- `resultHash = sha256(canonical result without resultHash)`. Run IDs, timings, findings and AI text are not part of the result.

### 2.5 Data structures

- `Flow = { read: number; write: number; bytesPerSec: number }` per node (in and out) and per edge, per regime.
- `Timeline` (CONTRACTS §3.3): every constant-rate interval per queue and for the entry.
- `PathWitness`: hops, hop latencies and pointers per class and cache branch; `criticalPathId` and `criticalPath`.
- `CostLine`, `PricedCost` or `UnavailableCost { reason: PriceIssue }`.
- `MeasuredCheck` per active interval; derivations as `Record<string, Derivation>` keyed by JSON Pointer.

### 2.6 Comparison rules (ARCHITECTURE §2.8)

Used by every engine test and the oracle comparison:

- loads, utilisation and latency compare **unrounded** values within 1e-6 relative; when the expected value is 0, use an absolute 1e-9, because a relative tolerance is undefined there;
- health classes and verdicts agree exactly, on the unrounded side of each boundary;
- ρ ≥ 1 compares as `'unstable'` on both sides;
- money compares exact micro-USD integers; counts compare exactly.

### 2.7 Reference values

These must not move without an explanation in the pull request: I1 at 1,000 RPS costs $3,341.34 a month with a 40.45 ms slowest path; with ALB-only ingress it costs $946.14 with 35.45 ms, and PostgreSQL stays at 80%.

<a id="code-layout"></a>
### 2.8 Code layout

The engine imports only `domain` and `catalog` ([layer rules](../REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)).

```text
core/engine/src/
  index.ts            evaluate, canonicalise, explain, validate
  canonical/          canonicalise.ts, hash.ts, numeric.ts (finite checks, −0, E_NUMERIC_RANGE)
  validate/           v01-catalog.ts … v11-limits.ts, issues.ts, implied-edges.ts (R-CA before V4/V5)
  resolve/            resolve.ts (variant, tier, defaults with origin, assumptions applied)
  graph/              order.ts (Kahn, ID tie-break), carries.ts (auto inference), routing.ts (defaults per source archetype)
  regimes/            regimes.ts (baseline, peak, surge, recovery), clock.ts (disjoint intervals, ARCHITECTURE §8.4 clock model)
  propagate/          seed.ts, transfer/<archetype>.ts, route.ts (split, fan-out, classMap, calls, retries), batch.ts (file units)
  queue/              fluid.ts (interval balance, departures, recovery), sqs-units.ts, kinesis-shards.ts
  capacity/           <archetype>.ts, shared-pools.ts, health.ts (unrounded classification)
  latency/            erlang.ts (Erlang B recursion → C, W_q), delay.ts, path.ts (slowest active sync path, T_mean), completion.ts
  cost/               elasticity.ts, quantities.ts, lines.ts, tiers-scope.ts (aggregate before walking), allocate.ts
  ceilings/           beta.ts (unit-load pass), bisect.ts (monotone, bracketed only)
  verdict/            checks.ts, kleene.ts (FAIL > UNAVAILABLE > PASS)
  derivations/        registry.ts (formulaId → expression), explain.ts (pointer → Derivation)
  assemble/           assemble.ts, result-hash.ts
core/engine/test/     property/, fuzz/
core/domain/fixtures/ engine-result.i1.json, scenario-computation.surge.i1.json, scenario-set.surge.i1.json
backend/src/modules/engine/   engine-run routes and services, the compute-pool task
database/src/schema/engine.ts engine_runs
```

<a id="formula-reference"></a>
<a id="engine-formula-reference"></a>
### 2.9 Engine formula reference

Every formula is documented in ARCHITECTURE §8 and exposed through `explain()` with a `formulaId`. The justification column is what the "How the engine works" page and the eval report repeat. Do not add a formula outside this table without an architecture decision record.

| formulaId | Formula | Engineering justification | Assumptions and limits |
|---|---|---|---|
| `seed.client` | reads = R·share·r, writes = R·share·(1 − r), shares normalised over request clients | Definition of the workload's read share; conservation at the entry | Batch and scheduler sources seed separately and never take a share of live RPS |
| `route.split` / `route.fanout` | Split pool by normalised weight; each fan-out edge gets its share of the original flow | "A read takes one path, a write reaches every store" (ARCHITECTURE §8.4 routing defaults) | Override per edge; V9 normalises weights |
| `route.attempts` | A = 1 + p + p² + … + pⁿ (computed with a loop) | Expected attempts with independent failure probability p and n retries (geometric series) | Independence of failures [A] |
| `cache.backing` | reads_store = reads × (1 − h) (layered: × Π(1 − hᵢ)) | Definition of hit ratio | Hit ratio is an input; memory check warns when the working set > 80% of memory |
| `cache.ops` | lookups + fills (reads × (1 − h)) + write operations by policy | Cache-aside reads look up, misses fill; invalidations cost one operation each | Write-behind forwards writes over an **async** cache → store edge × `coalesceFactor` (0 < f ≤ 1, default 1.0 = no coalescing); write-through over a sync cache → store edge |
| `cdn.origin` | reads × (1 − q·hₑ) | Cacheable share × edge hit ratio served at the edge | q = 0.6, hₑ = 0.9 defaults [A] |
| `util.law` | ρ_d = Σₖ λₖ ÷ μ_{k,d}; node ρ = max over dimensions (binding) | Utilisation law from operational analysis (U = X·S) per resource | Capacities from the registry (official, organiser chart or benchmark, labelled) |
| `cap.pool` | CPU: replicas × vCPU × 1,000 ÷ cpuMs. Burstable tiers add `cpuBaseline` = CPU × baseline share | Each vCPU completes 1,000/cpuMs requests per second; a burstable instance sustains only its baseline share (CPU credits) | Default chart profile 4 ms = the chart's 250 RPS per vCPU (organiser assumption); light 2 and heavy 20 ms are benchmark overrides. `cpuBaseline` sets health and ceilings but never S; ρ ≥ 1 on it makes the node's latency `unstable` |
| `cap.primary` (capacity) and `util.primaryReplica` (ρ, the formulaId CONTRACTS §5.6 reports) | Chart tiers: μ_w = μ_r = the chart rate per instance (`sql.small` 500, `sql.medium` 1,500, `sql.large` 3,000, `sql.replica` 1,500); other variants: μ_w = vCPU × 150, μ_r = vCPU × 500. ρ = λw/μw + λr/μr; replica ρ = (λr/n)/μr + 0.25·λw/μw | Writes stay on the primary; replicas also replay writes | Chart rates are organiser assumptions; per-vCPU rates and the 0.25 replay factor are benchmark assumptions to calibrate |
| `cap.ddb` | WRU = ⌈item KB⌉ (× 2 transactional); RRU = ⌈item KB ÷ 4⌉ × (0.5 / 1 / 2); hot partition: share × units/s vs 3,000 RCU / 1,000 WCU | Official unit sizes and partition limits (ARCHITECTURE §5.11) | Default table quota 40,000 units *(verify)* |
| `cap.lambda` | N = invocations/s × duration (s); check vs reserved/remaining/account; sync rate ≤ 10 × concurrency | Little's law L = λW; official concurrency and sync-rate quotas | Default account concurrency 1,000 (verify per account) |
| `cap.s3` | prefixes × 3,500 writes, 5,500 reads per second | AWS planning baseline per prefix | Not a hard quota; labelled |
| `cap.lbTier` | ρ = λ ÷ chart tier RPS (`lb.small` 1,000, `lb.medium` 5,000, `lb.large` 20,000) | The chart sizes the load balancer; treated as a provisioned limit like a quota: health and ceilings, no queueing | Untiered ALB and NLB stay Elastic with LCU cost |
| `queue.balance` | Q′ = max(0, Q + (m − μ)Δ); departures = Q + mΔ − Q′ per constant-rate interval; split at queue-empty instants | Deterministic fluid approximation of a FIFO buffer; conserves messages exactly for piecewise-constant rates | Strict FIFO delivery not asserted for every service. Every interval is also emitted in `result.timeline` |
| `queue.drainHint` | μ_min = m_p·T ÷ (T + ρ_t·S_a); μ* = max(m_b ÷ 0.7, μ_min) | From B = (m_p − μ)T and A = B/μ ≤ ρ_t·S_a; a starting point for sizing, never credited as capacity | ρ_t = 0.7 reserves part of the deadline for processing [A] |
| `latency.erlangC` | Erlang B: B₀ = 1, Bₖ = a·Bₖ₋₁ ÷ (k + a·Bₖ₋₁); C = B_c ÷ (1 − ρ(1 − B_c)); W_q = C·S̄ ÷ (c(1 − ρ)) | M/M/c: Poisson arrivals, exponential service, c servers; waiting rises sharply as ρ → 1 (the brief's "latency rising with utilisation"). The recursion avoids factorials and `pow` | Mean latency only (P99 later); per-replica independent queues are more conservative than one pooled queue |
| `latency.node` | L = L_f + S_class + W_q (M/M/c); L = L_f per admitted operation (delay model) | Service contention lives in server pools; a quota is a throughput limit, not a queueing curve (ADR-12) | Unstable (ρ ≥ 1) → no finite latency on that path |
| `latency.chartBase` | S₀ = 1,000 × c ÷ C at the tier's full-speed capacity; L_f = L₀ − S₀, fixed per tier, with L₀ the chart latency | An idle node shows exactly the chart latency and Erlang C adds the wait under load | L_f ≥ 0 always (CI). A cpuMs profile changes S and the CPU capacity; a burstable baseline changes only `cpuBaseline`, never S; neither changes L_f. L₀ is read as including the network hop [A], so `hopLatencyMs` defaults to 0 |
| `latency.path` | T(v) = L(v) + AGG over active calls of attempts × calls × (hop + T(target)); AGG = max (parallel/alternatives) or sum (sequential); cache read uses the miss path when misses are possible; async stops at dispatch | Slowest active sync path is the brief's definition; the miss path is the slowest active path (D-15) | Hit-weighted mean reported separately; mean per-hop values. One `PathWitness` per class and cache branch; `criticalPathId` names the slowest active one |
| `ceiling.beta` | β = ρ per unit of entry RPS; saturation 1/β, no-Critical 0.95/β; min over nodes and dimensions | Linearity of offered load in entry RPS at fixed mix and resources | Nonlinear cases split at known changes; bisection only on monotone, bracketed intervals |
| `cost.elasticity` | fixed: sized for highest regime × 730 h; autoscaled: Σ replicas × interval hours (+ 900 s padding per peak); per-request: ∫ rate × time over intervals | Pay for what each billing model actually charges (D-13) | Padding [A]; free tier off except the chart's printed allowances; on-demand only |
| `cost.tiers` | Aggregate usage per price ID at the billing scope, walk tiers once per month, allocate to nodes by usage share | AWS tiers apply per account per month, not per node | Stable node-ID tie-break for residual micro-dollars |
| `cost.line` | micro-USD = round_half_even(quantity × unit price × 10⁶) with exact decimal arithmetic | Avoids float drift; integer sums reproduce exactly (D-24) | Chart lines: quantity in the chart's unit by the entry's `basis` (ARCHITECTURE §8.9): only "-month" units divide hours by 730; hourly units bill hours; per-count units divide by 10⁶, 1,000 or 1. Display rounds to cents only at presentation; sums are `bigint` |
| `cost.egress` | GB out = read RPS × payloadKB × seconds ÷ 2²⁰ (equivalently payloadBytes ÷ 2³⁰), tiered | ARCHITECTURE §8.9 data-transfer line; the operand name carries its unit, so a KB input is never divided by 2³⁰ | I1: 800 × 2 KB × 2,628,000 s ÷ 2²⁰ = 4,010.009765625 GB. Untiered-ALB processed bytes use decimal GB and are a separate operand |
| `verdict.overall` | Any FAIL → INFEASIBLE; else any UNAVAILABLE → UNAVAILABLE; else FEASIBLE | Three-valued (Kleene) logic: a known failure cannot be rescued by a missing price (ARCHITECTURE §8.10) | Budget UNAVAILABLE omits actual and margin |

**Limitations to state in the eval report** (ARCHITECTURE §2.10): steady-state regimes, fluid queues and mean latency. Failure tests change a serving assumption, not real infrastructure. Capacities and latencies are mostly the [organisers' chart](../../pricing.html) assumptions, the rest benchmark-graded; account quotas are defaults that differ per account; no inter-AZ or NAT data processing. Chart prices with on-demand us-east-1 prices only for gaps. Predictive fidelity against real infrastructure is not claimed.

## 3. Implementation plan

<a id="3-how-to-work-in-this-module"></a>
### 3.1 How to work in this module

- **Every slice is a package pull request plus its tests.** The engine owns no I/O; the server route ([PLT-05](./01-platform-and-operations.md#plt-05)) and the browser worker ([RES-01](./05-results-and-explanations.md#res-01)) are thin adapters around it.
- **A formula change bumps the engine version** and regenerates the recorded hashes in the same pull request. Golden **expected values** change only through the oracle log.
- **Consumers never wait.** They build against the I1 fixtures in `core/domain/fixtures/` and switch to the real engine by changing only the import.
- **Independent check.** Every engine pull request is reviewed against the independent oracle (golden cases written separately from the engine), by a second person.
- **Never** use a banned maths function, read the clock or add randomness; never round before comparing against a health boundary; never return a partial cost total.
- The [reference values](#27-reference-values) must not move without an explanation in the pull request.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Fixtures for everyone** | Other modules can build against realistic I1 results before the engine exists | [ENG-01](#eng-01), [ENG-02](#eng-02) | The three fixtures parse and render |
| **2 · Core calculator** | A diagram gets validated, loads propagated, utilisation, health and latency computed | [ENG-03](#eng-03), [ENG-04](#eng-04), [ENG-05](#eng-05), [ENG-06](#eng-06), [ENG-07](#eng-07) | I1 shows PostgreSQL at 80% Warning and a 40.45 ms critical path |
| **3 · Traffic models** | Queues, batch jobs and the remaining service types behave correctly | [ENG-08](#eng-08), [ENG-09](#eng-09), [ENG-10](#eng-10) | The queue oracle (backlog 6,000, cleared after 60 s) and the sample-system tests pass |
| **4 · Cost, limits and verdict** | Every result has priced lines, "Breaks at" figures, a verdict and a derivation for every number | [ENG-11](#eng-11), [ENG-12](#eng-12), [ENG-13](#eng-13) | I1 costs exactly 3,341,340,879 micro-USD, breaks at 1,187.5 RPS, and every number has a derivation |
| **5 · Proof of correctness** | Property, cross-runtime and fuzz tests prove determinism and conservation | [ENG-14](#eng-14) | T-02, T-03 and T-07 are green on 1,000 seeds |
| **6 · Release** | The engine on T1 gives the same results as the preview, and the demo numbers are verified | [ENG-15](#eng-15), [ENG-16](#eng-16), [ENG-17](#eng-17), [ENG-18](#eng-18), [ENG-19](#eng-19) | `engine@1.0.0` is tagged and parity is recorded |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [ENG-01](#eng-01) | Contract review and fixture review | 1 | ENG-FR-01 |
| [ENG-02](#eng-02) | I1 result and scenario fixtures | 1 | ENG-FR-01 |
| [ENG-03](#eng-03) | Engine skeleton, canonicalisation and hashing | 2 | ENG-FR-02, ENG-FR-14 |
| [ENG-04](#eng-04) | Validation rules V1–V11 (gates G1, G2) | 2 | ENG-FR-03 |
| [ENG-05](#eng-05) | Resolve, order and propagate | 2 | ENG-FR-04 |
| [ENG-06](#eng-06) | Capacity, utilisation and health for the core archetypes | 2 | ENG-FR-05 |
| [ENG-07](#eng-07) | Latency: Erlang C, delay model, slowest active sync path | 2 | ENG-FR-06 |
| [ENG-08](#eng-08) | Queue and stream fluid model | 3 | ENG-FR-07 |
| [ENG-09](#eng-09) | Batch sources, file units and schedules | 3 | ENG-FR-08 |
| [ENG-10](#eng-10) | DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode | 3 | ENG-FR-09 |
| [ENG-11](#eng-11) | Cost model and line items | 4 | ENG-FR-10 |
| [ENG-12](#eng-12) | Ceilings and "Breaks at" | 4 | ENG-FR-11 |
| [ENG-13](#eng-13) | Verdict and derivations | 4 | ENG-FR-12, ENG-FR-13 |
| [ENG-14](#eng-14) | Property tests, cross-runtime hashes and fuzzing | 5 | ENG-FR-15 |
| [ENG-15](#eng-15) | Parity on T1 | 6 | ENG-FR-16 |
| [ENG-16](#eng-16) | Engine defect fixes and live-trial support | 6 | ENG-FR-16 |
| [ENG-17](#eng-17) | Final parity and engine v1.0.0 | 6 | ENG-FR-16 |
| [ENG-18](#eng-18) | Demo numbers verified on T1 | 6 | ENG-FR-16 |
| [ENG-19](#eng-19) | Post-freeze defect control | 6 | ENG-FR-16 |

### 3.4 Slices

<a id="eng-01"></a>
#### ENG-01 · Contract review and fixture review

*Increment 1 · implements ENG-FR-01*

> **Status: built.** CONTRACTS §3.1–§3.3 and the §5.3–§5.6 route shapes are transcribed in `core/domain` with parse tests; `contracts-v1` is not tagged yet.

- **Goal.** The contracts and the hand-built I1 fixtures are correct from the engine's point of view before anyone builds on them.
- **Needs.** [PLT-02](./01-platform-and-operations.md#plt-02); [ENG-02](#eng-02) for the fixtures.
- **Build.**
  - Review CONTRACTS §3.1–§3.5 for every engine, scenario and optimizer type.
  - Review the I1 fixtures ([ENG-02](#eng-02)) for engine correctness: all eight priced lines and their exact micro-USD, the path witnesses and timeline, and the surge `ScenarioComputation`.
- **Tests.** CI asserts `total = sum(lines)` = 3,341,340,879 micro-USD.
- **Done when.** Both fixtures are approved and the CI assertion passes.

<a id="eng-02"></a>
#### ENG-02 · I1 result and scenario fixtures

*Increment 1 · implements ENG-FR-01*

> **Status: partly built.** The I1 document fixture and its golden values are tests (`core/engine/test/i1.test.ts`). Scenario fixtures wait for module 12.

- **Goal.** Frontend and AI work can start immediately against realistic engine output.
- **Needs.** The `contracts-v1` freeze ([PLT-02](./01-platform-and-operations.md#plt-02)).
- **Build.**
  - **`core/domain/fixtures/engine-result.i1.json`:** a complete `ValidResult` for S-I1 from the ARCHITECTURE §8.12 numbers.
    - **Cost:** `PricedCost` with **all eight** priced lines in micro-USD and their `priceRefs` (origin and chart ID, ARCHITECTURE §5.15): HTTP API 2,395,200,000; `lb.medium` 45,630,000; 4 × `compute.medium` 288,320,000; 2 × `cache.medium` 184,540,000; `sql.small` 47,450,000; `sql.storage` 12,000,000; IPv4 7,300,000 and egress 360,900,879 (both `aws_reference`). Total 3,341,340,879.
    - **Latency:** path witnesses `read:miss` (critical, 40.4458 ms, through `cache`), `write` (39.4444 ms) and `read:hit` (28.3347 ms).
    - **Timeline** for the I1 regimes.
    - **Derivation** for `/regimes/baseline/nodes/db/rho`.
  - **`scenario-computation.surge.i1.json`:** the pure output, with 1× and 3× options and new bottlenecks App and PostgreSQL.
  - **`scenario-set.surge.i1.json`:** the server record built from it, with IDs and the basis.
- **Tests.** All three fixtures parse with the Zod schemas in CI; CI asserts `total = sum(lines)` (CONTRACTS §10 check 1).
- **Done when.** The frontend renders node health and the cost panel from the I1 fixture.

<a id="eng-03"></a>
#### ENG-03 · Engine skeleton, canonicalisation and hashing

*Increment 2 · implements ENG-FR-02, ENG-FR-14*

> **Status: built.** Canonical JSON and a pure-JS SHA-256 shared by the browser and Node; label and layout changes leave `inputHash` unchanged.

- **Goal.** Equal inputs always produce equal fingerprints, so results can be cached, compared and verified.
- **Needs.** [CAT-01](./02-component-catalog-and-pricing.md#cat-01).
- **Build.** The `evaluate()` [pipeline](#23-pipeline) with empty stages; `canonicalise(input, bundles)`; `inputHash` and `resultHash`; the engine-run routes and the `engine_runs` table as thin adapters.
- **Rules.** As in [canonicalisation and hashing](#24-canonicalisation-and-hashing-architecture-82).
- **Tests.** Renaming a label or moving a node keeps `inputHash`; permuting node order keeps it; changing a tier, a capacity entry or the snapshot changes it; the same input hashed twice in Node is identical.
- **Done when.** All tests pass.

<a id="eng-04"></a>
#### ENG-04 · Validation rules V1–V11 (gates G1, G2)

*Increment 2 · implements ENG-FR-03*

> **Status: built.** V6 warns `W_NO_CONSUMER`; V10 checks autoscaling (instance pools only, 1 ≤ min ≤ max, target in (0, 1]) ([E3](#build-status)).

- **Goal.** An invalid diagram returns clear, node-specific issues instead of wrong numbers or a crash.
- **Needs.** [ENG-03](#eng-03); `resolveEdgeRule` ([CAT-01](./02-component-catalog-and-pricing.md#cat-01)).
- **Build.** One function per rule from ARCHITECTURE §8.3, each returning `Issue[]` with the codes in CONTRACTS §4; `validate(doc, bundles)` runs them in order. The graph limits (≤ 100 nodes, ≤ 300 edges) are enforced by the domain schema before `validate()` (`413 E_GRAPH_TOO_LARGE`), so `validate()` does not repeat them.
- **Rules.**
  - Resolve implied cache-aside edges (R-CA) **before** the cycle (V4) and reachability (V5) checks.
  - **V3 pair check** calls `resolveEdgeRule` ([COMPONENT-TAXONOMY](../COMPONENT-TAXONOMY.md) §3). The **first** rule whose roles and variant filters match decides; the edge is valid only if that rule lists its `mode`. A client → database edge, a synchronous enqueue or a synchronous scheduler call is `E_EDGE_PAIR`, with a hint naming the allowed modes or targets.
  - **V6:** a processing queue with arrivals and no consumer → `W_NO_CONSUMER`. A node with `role=deadLetter` stores failures and needs no consumer.
  - **V7** checks that each cache's write policy matches its route: write-through needs a sync cache → store write edge, write-behind an async one. Invalidation needs a separate write path to the store **only when the cache or its backing store receives writes**. A cache whose inbound edges carry only reads, with a store that receives no writes, is a read-only lookup cache with zero invalidations (like B.5's `refcache`). A mismatch is `E_CACHE_WRITE_ROUTE`; a missing write path is `E_NO_WRITE_PATH`.
  - **V8** includes `recordsPerFile` when any `batchUnit=file` edge exists. **V11** uses the catalog `limits`.
  - Errors make the result `{ valid: false, issues }`; warnings and info never invalidate.
- **Edge cases.** Empty graph → `E_NO_ENTRY`; duplicate edge (same source, target and mode) → `E_DUP_EDGE`; split weights summing to 0 → `E_ROUTING`.
- **Tests.**
  - For each rule: one minimal failing document and one passing document.
  - Every Appendix B reference system validates with zero errors through the **full** `validate()` (V1–V11, including V7 write policies, V8, V11 and the required sink inputs on the seeds), so all 80 reference edges pass V3.
  - Negative controls: removing B.1's `app → db` write edge → `E_NO_WRITE_PATH`; a write edge into B.5's `refcache` with no path to `ref` → `E_NO_WRITE_PATH`; a B.3 payment sink without `rateLimitRps` → `E_CONFIG_RANGE` on that field.
  - Every scheduler destination in both modes: only the async rules are accepted.
  - A node swap target `queueWorker` and an edge ID that is not a slug are both rejected.
- **Done when.** All tests pass.

<a id="eng-05"></a>
#### ENG-05 · Resolve, order and propagate

*Increment 2 · implements ENG-FR-04*

> **Status: built.**

- **Goal.** Every node and edge knows how many reads, writes and bytes per second reach it in each regime.
- **Needs.** [ENG-04](#eng-04).
- **Build.** `resolve` (variant, tier, defaults with origin, assumptions applied); topological order (Kahn's algorithm, ties broken by ID); the regime set (baseline, plus peak when set); seeding; routing; and transfer functions for `source`, `router.*`, `filter`, `limiter` (shed mode), `cache.edge`, `cache.distributed`, `pool.*`, `store.*` and `sink.*`. Flows use the `Flow` [structure](#25-data-structures).
- **Rules** (ARCHITECTURE §8.4).
  - Propagate **offered** load per class (reads, writes) and bytes.
  - Routing defaults per source archetype, and `carries=auto` inference.
  - R-CA routing and `classMap` conversion.
  - `callsPerRequest` and expected attempts on sync edges.
  - Lost entry requests are counted once, before amplification.
  - A cache hit is served, not shed.
  - Write-through forwards writes synchronously; write-behind forwards `writes × coalesceFactor` over the async cache → store edge (ARCHITECTURE §5.4).
- **Tests.** S-I1 baseline: gateway 1,000 RPS; each of 4 app tasks 250 RPS; cache 800 lookups, 200 fills, 200 invalidations; PostgreSQL 200 reads + 200 writes. Retries with p = 0.1, n = 2 → 1.11 attempts. Fan-out to two stores doubles writes; a split across two read edges halves reads.
- **Done when.** All tests pass.

<a id="eng-06"></a>
#### ENG-06 · Capacity, utilisation and health for the core archetypes

*Increment 2 · implements ENG-FR-05*

> **Status: built** for `pool.instances`, `router.quota`, `router.elastic`, `cache.distributed` and `store.primaryReplica`.

- **Goal.** Every node gets a utilisation per resource, a binding resource and a health colour.
- **Needs.** [ENG-05](#eng-05); the capacity registry ([CAT-01](./02-component-catalog-and-pricing.md#cat-01)).
- **Build.** Capacity models for `pool.instances`, `store.primaryReplica`, `cache.distributed`, `router.quota` (an account quota shared by all nodes of the service), `router.elastic` (reported Elastic unless a chart tier sets a provisioned limit, `cap.lbTier`) and `store.requestQuota` (ARCHITECTURE §8.7). Per node: utilisation per dimension, the binding dimension and health.
- **Rules.**
  - **Physical vs billed instances.** Capacity uses the deployment's **physical** and **readable** instance counts (`DeploymentDef`, CONTRACTS §3.2). A Multi-AZ instance has one readable instance plus a standby that adds 1 ms to writes; a Multi-AZ DB cluster has readable standbys. Billing uses the deployment's price IDs ([ENG-11](#eng-11)) and never multiplies a Multi-AZ SKU by the physical count.
  - **Health on unrounded values.** Healthy if ρ < 0.70; Warning if 0.70 ≤ ρ ≤ 0.95; Critical if ρ > 0.95; Idle when there is no work, including backlog; Elastic when no ceiling is modelled. Compare scaled values (`100·λ` against `70·μ` and `95·μ`), so exact boundaries classify identically in every runtime.
- **Tests.**
  - I1: PostgreSQL ρ = 0.80 Warning (binding CPU, 400 ÷ 500); App ρ = 0.50 Healthy; ALB `lb.medium` ρ = 0.20 Healthy; `lb.small` at 1,000 RPS is 1.00 Critical.
  - Boundaries 69.999%, 70%, 95%, 95.001% → Healthy, Warning, Warning, Critical. The Healthy-only feasibility cut is strict (< 0.70).
  - A `vm.t3.micro` pool (2 vCPU, 10% baseline) has CPU capacity 500 RPS and `cpuBaseline` 50 RPS; at 40 RPS `cpuBaseline` binds at 0.80 (Warning).
- **Done when.** All tests pass.

<a id="eng-07"></a>
#### ENG-07 · Latency: Erlang C, delay model, slowest active sync path

*Increment 2 · implements ENG-FR-06*

> **Status: built.**

- **Goal.** End-to-end latency along the slowest active sync path, starting from each component's base latency and rising with utilisation, as the brief requires.
- **Needs.** [ENG-06](#eng-06); the latency registry.
- **Build.** `latency/erlang.ts`, `delay.ts`, `path.ts` and `completion.ts` per ARCHITECTURE §8.8.
- **Rules.**
  - **Server pools.** Compute and workers per replica (c = vCPUs, load split equally); functions pooled (c = concurrency limit); relational instances (c = vCPUs); cache shards (c = 1). Service time S = 1,000 × c ÷ capacity (ms); a fractional vCPU becomes one slower server with the same total capacity. With several classes: S̄ = Σλₖ Sₖ ÷ Σλₖ for the wait, each class keeps its own Sₖ; a = Σλₖ Sₖ ÷ 1,000; ρ = a ÷ c.
  - **Waiting time.** Erlang B recursion (stop once Bₖ underflows to 0), then Erlang C and W_q (ARCHITECTURE §8.8). ρ ≥ 1 → `'unstable'` for that node and every path through it.
  - **Delay model** for managed services without a server pool: L = L_f per admitted operation; a quota breach fails throughput only, not latency.
  - **Path.** Evaluate in reverse topological order per class: `T(v) = L(v) + AGG over active calls of attempts × calls × (hop + T(target))`.
    - AGG = max for alternatives and parallel siblings, sum for `syncCalls: sequential`; repeated calls on one edge run one after another [A].
    - A cache read includes the miss path whenever misses are possible; the hit-weighted mean is reported as `hitWeightedMs`.
    - Async edges add the dispatch hop plus enqueue latency and stop there. Client round-trip time counts only if configured. Zero-flow branches are skipped (a 100% hit path never reaches the store).
  - **End-to-end** = max over active request entries and classes, per regime.
  - **Path witnesses.** One per class and cache branch: `write`, `read:miss`, `read:hit`, or `read` when there is no cache. Each carries its hops, hop latencies and pointers. `criticalPathId` names the slowest active one, and `criticalPath` lists its node IDs.
  - **Confidence** comes from the highest server-pool ρ on the critical path: High < 0.70, Medium 0.70–0.85, Low > 0.85.
  - **Async completion:** waiting time plus consumer and downstream service time, each hop once, including later required async stages.
- **Tests.**
  - Check value: c = 4, S = 20 ms, λ = 150/s → C = 0.5094, W_q = 10.19 ms.
  - I1 (chart tiers, hop 0): App 21.3333 ms, Redis 1.0014 ms, PostgreSQL 12.1111 ms for reads and writes; `read:miss` 40.4458 ms, `read:hit` 28.3347 ms, `write` 39.4444 ms; hit-weighted 31.3625 ms.
  - I1 witnesses: `read:miss` (gw → lb → app → cache → db) is critical; `write` (gw → lb → app → db) is 1.0014 ms shorter.
  - Every chart-tier node at zero load shows exactly its chart latency (`lfMs` + S₀ = `baseMs`), and no latency entry has `lfMs` < 0.
  - A `vm.t3.micro` keeps S = 4 ms and L_f = 16 ms at any load: about 20.0 ms at 40 RPS, `unstable` at 50 RPS (`cpuBaseline` ρ = 1).
  - A write-dominant graph keeps `write` critical.
  - With 100% hits, `read:miss` is present but `active: false`, and the read class is the hit path.
  - A gateway at 111.8% of quota still adds 5 ms, with a throughput failure; a saturated app pool produces `'unstable'`.
- **Done when.** All tests pass.

<a id="eng-08"></a>
#### ENG-08 · Queue and stream fluid model

*Increment 3 · implements ENG-FR-07*

> **Status: built** (`core/engine/src/queue.ts`): backlog, drain, oldest age, retention, departures at most μ, SQS request units and Kinesis/MSK shard limits. The A§8.6 oracle (6,000 messages, 30 s, 60 s) is a test ([E6](#build-status)).

- **Goal.** Queues absorb write bursts correctly: backlog, drain time, message age and retention are computed exactly, and departures flow downstream.
- **Needs.** [ENG-05](#eng-05), [ENG-06](#eng-06).
- **Build.** `queue/fluid.ts` implementing ARCHITECTURE §8.6 for `buffer.queue` and `buffer.stream` nodes per regime and interval; `sqs-units.ts`; `kinesis-shards.ts`; the recovery regime; downstream propagation of **departures**.
- **Inputs.** Arrivals m per interval (from upstream flows); the clock's disjoint intervals (baseline, peak, surge, recovery); consumer capacity from the worker node (effective concurrency × batch size ÷ seconds per batch); optional `drainCapMps`; applicable read and partition quotas and any enforced sink rate limit; retention; async target S_a.
- **Rules.**
  1. **Drain rate** μ = min(drain cap if set, consumer capacity, quotas, sink limit). Never credit μ* (the drain hint) as capacity.
  2. **Balance per interval** Δ with opening backlog Q: `Q′ = max(0, Q + (m − μ)Δ)`, `departures = Q + mΔ − Q′`. Split the interval at the instant the queue empties; carry Q′ forward.
  3. **Metrics.**
     - `steadyUtilisation = m_b/μ` (`'unbounded'` if μ = 0 and m_b > 0);
     - `peakBacklog`;
     - `drainSec = B/(μ − m_b)` when μ > m_b, else `'unbounded'` (0 when B = 0);
     - `maxAgeSec = B/μ` (time from arrival to departure of the same cumulative count when rates vary); `ageUtilisation = maxAgeSec ÷ S_a`;
     - `retentionOk = oldest age < retention`;
     - in-flight = receive rate × processing seconds ≤ in-flight quota (120,000 for SQS Standard).
  4. **SQS request units:** count send, receive and delete actions separately, including final partial batches; per action `max(1, ⌈payload bytes ÷ 65,536⌉)`; include configured retries and empty receives. **Kinesis provisioned shards** = `ceil(max(writeMB/s ÷ 1, writeRecords/s ÷ 1,000, readMB/s ÷ 2, readRecords/s ÷ 2,000))`, with read figures shared across consumer applications.
  5. **Health:** Critical on an unstable baseline, an undrained recurring backlog, a retention breach, or demand with μ = 0. Idle with no arrivals and no backlog, even if μ = 0.
  6. **Timeline output** (CONTRACTS §3.3 `Timeline`):
     - emit every constant-rate interval computed, in time order, per queue and for the entry: start and end, inflow, drain, opening and closing backlog, departures, and the pointer to its derivation;
     - `peakEverySec = 2,628,000 ÷ peaksPerMonth`;
     - when recovery is still running at the next peak, set `recoveryOverlapsNextPeak` and carry the backlog into that peak instead of resetting it.

     The peak timeline ([RES-05](./05-results-and-explanations.md#res-05)) draws exactly these intervals; the UI never recomputes them.
- **Edge cases.** Zero traffic → Idle, no NaN. No consumer → `W_NO_CONSUMER` and a throughput failure with `'unbounded'`. A sustained surge raises m_b itself: a queue cannot reduce the required processing rate forever.
- **Tests.**
  - Queue oracle: m_b 100, m_p 300, T 60, μ 200 → backlog 6,000, age 30 s, drain 60 s, departures 12,000 + 12,000 = 24,000.
  - Capacity dropping to 100/s at recovery leaves 6,000 queued, and the timeline shows the rate change mid-drain as a new interval.
  - A recovery that outlasts the gap to the next peak sets `recoveryOverlapsNextPeak` and carries the backlog.
  - Property test: `arrivals + initial backlog = departures + final backlog`.
- **Done when.** All tests pass.

<a id="eng-09"></a>
#### ENG-09 · Batch sources, file units and schedules

*Increment 3 · implements ENG-FR-08*

> **Status: built:** `source.schedule`, `source.batch` with records per file and `batch.window` (Glue, Redshift Serverless). B.5's 20,000 files a run and 600,000 a month are a test.

- **Goal.** Scheduled jobs and batch uploads (the data-pipeline sample) produce the right operation counts, independently of live traffic.
- **Needs.** [ENG-05](#eng-05), [ENG-08](#eng-08).
- **Build.** `source.schedule` seeding (`invocationsPerMinute ÷ 60`, independent of RPS); `source.batch` seeding over its window intervals; `batchUnit` conversion on edges; `batch.window` capacity and completion.
- **Rules** (ARCHITECTURE §8.4 "Batch operations vs records").
  - `files = ceil(V ÷ F)` per run. A `batchUnit=file` edge carries `files ÷ W` operations per second during the window and `files × runsPerMonth` per month.
  - Storage edges transfer the bytes of all V records (the last partial file is not padded). Notification edges carry only their reference payload (1 KB [A]).
  - Queue departures are already messages: never divide by F again.
  - Schedules and file notifications trigger the **same** batch. ETL and warehouse work stay V records per run. Never apply file grouping to the live stream.
  - `batch.window`: ρ = (V ÷ W) ÷ capacity; completion time V ÷ capacity, checked against W.
- **Tests.** S-PIPE: 20,000 uploads, notices and reads per run; 1.389 ops/s; 600,000 per month. V = 10,001 → 2 files; V = 0 → 0 files and no NaN. ETL processes 200 M records once even with two triggers.
- **Done when.** All tests pass.

<a id="eng-10"></a>
#### ENG-10 · DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode

*Increment 3 · implements ENG-FR-09*

> **Status: built:** DynamoDB request units with GSIs and the hot partition, Lambda concurrency with the shared account pool and cold starts, replicas, S3 request quotas, external sinks and quotas, fan-out, the WAF filter share and the limiter reject and wait modes. B.3's hot SKU (3.6, Critical) and gateway throttle (11,180 RPS against 10,000) are tests.

- **Goal.** The remaining capacity models the sample systems need (ARCHITECTURE §8.7) give correct utilisation and failures.
- **Needs.** [ENG-06](#eng-06), [ENG-08](#eng-08).
- **Build.** `store.requestUnits`, `pool.concurrency`, replica reads and write replay on `store.primaryReplica`, database connections, `sink.external` and `sink.quota`, `router.fanout`, the `filter` block share, and the `limiter` wait mode. See [proposal P-1](#proposals-for-review) for splitting this slice.
- **Rules.**
  - **DynamoDB.** Per item WRU = ⌈item KB⌉ × (2 if transactional); RRU = ⌈item KB ÷ 4⌉ × (0.5 eventual, 1 strong, 2 transactional); weighted by `transactionalShare`; each GSI (global secondary index) computed separately. Hot partition = `hotKeyShare × units/s` against 1,000 WCU / 3,000 RCU. On-demand table quota 40,000 units *(verify)*; provisioned: demand ÷ provisioned units.
  - **Lambda.** Concurrency N = invocations/s × duration (s). Check reserved concurrency, shared unreserved demand against the remaining account pool, the total against the account limit, and the synchronous invocation rate ≤ 10 × concurrency. Cold starts add `coldStartRate × coldStartMs` to latency (none with enough provisioned concurrency).
  - **Connections.** Σ callers × pool size (functions: their concurrency) against `LEAST(DBInstanceClassMemory ÷ 9,531,392, 5,000)`.
  - **Limiter wait mode.** Admit up to L; the excess enters a queue balance (reuse `fluid.ts`); waiting time is added to the caller's latency.
- **Tests.** Flash-sale hot SKU: 30% × 6,000 writes/s × 2 WRU = 3,600 units/s on one partition → ρ 3.6 Critical. Lambda 500/s × 200 ms = 100 concurrency. A function above the account limit flags every member of the shared pool.
- **Done when.** All tests pass.

<a id="eng-11"></a>
#### ENG-11 · Cost model and line items

*Increment 4 · implements ENG-FR-10*

> **Status: built for every selectable variant.** 30 cost builders, from `cost.tierInstance` and `cost.requestsTiered` to SQS requests, Kinesis PUT units, DynamoDB reads and writes, Lambda requests and duration, NLCU-hours, CloudFront egress, Step Functions steps and monthly active users. Provider-billed sinks have no AWS line ([E7](#build-status)).

- **Goal.** A monthly cost per component and in total, from the price snapshot, with every line traceable and the total exactly the sum of its lines.
- **Needs.** [CAT-02](./02-component-catalog-and-pricing.md#cat-02) (the snapshot), [ENG-08](#eng-08) (the clock and intervals).
- **Build.** `cost/` per ARCHITECTURE §8.9: elasticity-weighted monthly quantities, quantity builders per service, billing-scope aggregation and the tier walk, allocation back to nodes, `CostLine` output, the peak-provisioned alternative and `UNAVAILABLE` handling. See [proposal P-1](#proposals-for-review) for building it in stages.
- **Rules.**
  1. **Clock.** The intervals must total exactly 2,628,000 s (assert; no negative baseline).
  2. **Quantities by elasticity.**
     - `fixed`: sized for the highest regime × 730 h;
     - `autoscaled`: Σ effective replicas × interval hours, plus 900 s padding per peak (overlapping padded windows take the larger allocation);
     - `per-request`: ∫ billable rate × seconds over the intervals; queued consumers are billed on processed work, including recovery.
  3. **Builders per meter** (`VariantDef.meters`, CONTRACTS §3.2), from the ARCHITECTURE §8.9 line-item table. **Chart first:** a meter with a chart row bills chart price × quantity in the chart's unit.
     - EC2 (`vm.*`); Fargate (`compute.*`); EKS = `k8s.cluster` plus the node group's instances.
     - Lambda: `function` per million requests at 512 MB and ≤ 100 ms billed; otherwise reference requests plus GB-seconds with ⌈duration ms⌉.
     - API Gateway HTTP in 512 KB units; REST.
     - ALB: `lb.<tier>` per load balancer for chart tiers; LCU (load balancer capacity unit) = the max of four dimensions (decimal GB for processed bytes), only for an untiered ALB. NLB.
     - DNS load balancing = hosted-zone months; queries are costed only when `queriesPerMonth` is set, otherwise listed as a `costExclusions` entry.
     - Public IPv4 address-hours.
     - RDS: `sql.<tier>` and `sql.storage` × the **deployment's** `billingFactor` (Multi-AZ instance: 2 and 2); one `sql.replica` per read replica; never multiply by `physicalInstancesPerNode`. Aurora from the reference.
     - DynamoDB on demand: `nosql.read` and `nosql.write` per million request units, plus `nosql.storage`. ElastiCache `cache.<tier>` × shards × (1 + replicas).
     - SQS request units; SNS and EventBridge; Kinesis and MSK.
     - S3 object operations (Firehose PUT per flush); CloudFront.
     - Data transfer out = read RPS × payloadKB × seconds ÷ 2²⁰ GB (`cost.egress`), tiered.
     - WAF, Step Functions, SES, Cognito, OpenSearch, Firehose, Glue, Redshift Serverless.
     - External services: a published rate or an explicit scope exclusion.

     A meter with neither a price nor an exclusion is a catalog data error, caught by the selectable check, never a silent zero.
  4. **Aggregate before walking tiers.** Aggregate usage per `priceId` across the whole project, walk the tiers once per month, then allocate cost back to nodes by usage share; residual micro-dollars go to nodes in ID order. `total = sum(lines) = sum(byNode) + shared`.
  5. **Missing price.** Any missing in-scope price → `UnavailableCost { reason: PriceIssue }` for the whole result (never a partial total); operational checks still run.
  6. **Peak-provisioned figure.** Capacity held at peak size for 730 h, request volumes unchanged.
- **Tests.**
  - **I1 fixed-size fixture** (ARCHITECTURE §8.12.1), compared as integers before any formatting: HTTP API 2,395,200,000; `lb.medium` 45,630,000; 4 × `compute.medium` 288,320,000; 2 × `cache.medium` 184,540,000; `sql.small` 47,450,000; 100 GB `sql.storage` 12,000,000; IPv4 7,300,000 (reference); egress 360,900,879 (reference) from **4,010.009765625 GB** (payloadKB 2, not 2,048, and not ÷ 2³⁰ of KB).
  - Totals 3,341,340,879 and, ALB-only, 946,140,879 micro-USD, asserted as the sum of the lines.
  - The same database as a Multi-AZ instance bills 2 × 47,450,000 + 2 × 12,000,000 = 118,900,000 micro-USD.
  - Two API Gateway nodes in one project walk the tiers once; two scheduler nodes totalling 15 million runs bill 1,000,000 micro-USD (the free allowance applies once).
  - Removing the ElastiCache price → `UNAVAILABLE` naming `chart.cache.medium`.
  - 10⁷ RPS on I1 gives finite numbers, Critical nodes and ceilings, with `bigint` sums inside the safe-integer range. `E_NUMERIC_RANGE` appears only when a quantity really exceeds it.
- **Done when.** All tests pass.

<a id="eng-12"></a>
#### ENG-12 · Ceilings and "Breaks at"

*Increment 4 · implements ENG-FR-11*

> **Status: built.**

- **Goal.** Every result says at what traffic level the system first goes Critical and where it saturates, naming the node and resource.
- **Needs.** [ENG-06](#eng-06), [ENG-10](#eng-10).
- **Build.** `ceilings/beta.ts`: a unit-load pass computing β (utilisation per entry RPS) for every node and dimension, including shared pools; saturation ceiling 1/β and the no-Critical boundary 0.95/β; the system values are the minimum, with node, dimension and regime. `bisect.ts` for nonlinear cases (limiters, autoscaling steps, queue drains).
- **Rules.** Split at known changes, and bisect only monotone, bracketed intervals (≤ 40 iterations); otherwise report `'unbounded'` or `'unresolved'`. A limiter's rejected traffic never counts as throughput.
- **Tests.** I1 breaks at 1,187.5 RPS on `db` CPU, saturation 1,250; the App ceiling at 95% = 1,900 RPS; the ALB at 4,750 RPS. A zero-RPS input still yields ceilings from the unit pass (no division by zero).
- **Done when.** All tests pass.

<a id="eng-13"></a>
#### ENG-13 · Verdict and derivations

*Increment 4 · implements ENG-FR-12, ENG-FR-13*

> **Status: built.** Derivations are served by pointer from `GET /api/engine/runs/:runId/derivations?pointer=`.

- **Goal.** A FEASIBLE / INFEASIBLE / UNAVAILABLE verdict against the RPS, latency and budget targets, and a linkable derivation behind every reported number.
- **Needs.** [ENG-07](#eng-07), [ENG-11](#eng-11), [ENG-12](#eng-12).
- **Build.**
  - `verdict/checks.ts` builds `MeasuredCheck`s per ARCHITECTURE §8.10 for each active interval:
    - **throughput:** the full target is admitted with no hidden drops; every limited dimension ≤ 0.95 (< 0.70 in Healthy-only mode); quotas respected; queues stable, drained on schedule, no retention failure;
    - **latency and deadlines:** slowest active sync end-to-end ≤ max latency; async completion ≤ target; batch window met;
    - **budget:** total ≤ budget.
  - `kleene.ts` combines them; `unpricedVerdict()` from ARCHITECTURE §11.1.
  - `derivations/registry.ts` maps `formulaId` → expression (the [formula reference](#engine-formula-reference)). Every reported metric gets a JSON Pointer derivation with its inputs as pointers or catalog references; `explain(result, pointer)` returns it.
- **Tests.**
  - Kleene truth table: all PASS; one FAIL; no FAIL + missing price; FAIL + missing price → INFEASIBLE.
  - I1 budget FAIL with margin −1,841,340,879 micro-USD (1,500,000,000 − 3,341,340,879).
  - Property test: every numeric leaf under `/regimes/*/nodes/*` has a derivation.
- **Done when.** All tests pass.

<a id="eng-14"></a>
#### ENG-14 · Property tests, cross-runtime hashes and fuzzing

*Increment 5 · implements ENG-FR-15*

> **Status: partly built.** Property tests run with their slices ([P-2](#proposals-for-review)); the 1,000-seed suites, the cross-runtime hash check and fuzzing are not built.

- **Goal.** Prove, not just claim, that the engine is deterministic, conserves traffic and survives unexpected inputs.
- **Needs.** Increments 2–4. The generators and properties are added per archetype as each slice lands; this slice runs the full suites and fixes what they find. See [proposal P-2](#proposals-for-review).
- **Build.**
  - **B7 generator:** fast-check arbitraries for valid graphs and workloads.
  - **Properties** (ARCHITECTURE §2.8): determinism; invariance to labels, positions and JSON or edge order; conservation on splits, fan-out amplification and buffers; monotonicity at fixed resources; scoped linearity; scenario invariants.
  - **T-02 cross-runtime check:** the **same 1,000 seeded inputs**, evaluated twice in Node and twice in Chromium through Playwright, with all four `resultHash` values equal per input. A 200-input variant is the earlier smoke test.
  - **T-07:** hidden-input fuzzing per ARCHITECTURE §3.9.
- **Rules.** Every comparison uses the [comparison rules](#26-comparison-rules-architecture-28).
- **Tests.** T-02, T-03 and T-07 on 1,000 seeds.
- **Done when.** T-02, T-03 and T-07 are green in CI on 1,000 seeds, with the seeds and the commit recorded in the eval report.

<a id="eng-15"></a>
#### ENG-15 · Parity on T1

*Increment 6 · implements ENG-FR-16*

> **Status: not built** (T1 release work).

- **Goal.** The engine on T1 produces exactly the same results as on the preview.
- **Needs.** [PLT-10](./01-platform-and-operations.md#plt-10).
- **Build.** Run the golden suite and B10 against the T1 deployment through the API; compare result hashes with the preview; record both in `evidence/release/PARITY.md`.
- **Done when.** Every hash matches. Any difference blocks the release until explained.

<a id="eng-16"></a>
#### ENG-16 · Engine defect fixes and live-trial support

*Increment 6 · implements ENG-FR-16*

> **Status: not built** (T1 release work).

- **Goal.** Defects found by the evaluation and judge-path tests are fixed without breaking traceability.
- **Needs.** [ENG-15](#eng-15); the evaluation runs in [18 Evaluation and release](./18-evaluation-and-release.md).
- **Rules.**
  - Every formula change bumps the engine version and updates the recorded result hashes in the same commit.
  - Expected golden values change only through the oracle log, never in an engine pull request. Each such change re-runs the parity check.
  - Support the live AI trials by checking that issued claims and scenario tools reference the right runs.
- **Done when.** No open engine defect blocks the release.

<a id="eng-17"></a>
#### ENG-17 · Final parity and engine v1.0.0

*Increment 6 · implements ENG-FR-16*

> **Status: not built** (T1 release work).

- **Goal.** A frozen, tagged engine whose reference documentation matches its formulas.
- **Needs.** [ENG-16](#eng-16).
- **Build.** Rerun the golden, B4, B10, property and cross-runtime suites on the frozen build; tag `engine@1.0.0`; confirm the reference page data (`tools/docs-gen`) matches the frozen formulas.
- **Done when.** Every suite is green on the frozen build and the tag exists.

<a id="eng-18"></a>
#### ENG-18 · Demo numbers verified on T1

*Increment 6 · implements ENG-FR-16*

> **Status: not built** (T1 release work).

- **Goal.** Every number shown in the demo is verified on T1 before rehearsal.
- **Needs.** [ENG-17](#eng-17).
- **Build.** A one-page numbers sheet, each figure with its run ID on T1 and its exact micro-USD where it is money:

  | Figure | Value |
  |---|---|
  | I1 | at 75% and 60% cache hits |
  | Surge | 3× and 5× bottlenecks |
  | Scaling | deltas at 1× and at the 3× basis |
  | Gateway swap | 946,140,879 micro-USD and 35.45 ms |
  | B10-01 | horizontal at 216,240,000 micro-USD (25 ms target) |
  | B10-01 witness | the $200 infeasibility witness, for the eval report only |

- **Done when.** The sheet is complete and used in rehearsals.

<a id="eng-19"></a>
#### ENG-19 · Post-freeze defect control

*Increment 6 · implements ENG-FR-16*

> **Status: not built** (T1 release work).

- **Goal.** After the final freeze, only demo-blocking engine defects are fixed.
- **Needs.** [ENG-17](#eng-17).
- **Rules.** Any engine change after the final freeze needs the whole team's approval, follows the [ENG-16](#eng-16) rules and triggers the release rebuild rule ([EVR-13](./18-evaluation-and-release.md#evr-13)).
- **Done when.** No unapproved engine change exists after the freeze.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [ENG-01](#eng-01), [ENG-03](#eng-03) to [ENG-13](#eng-13), plus part of [ENG-02](#eng-02) and [ENG-14](#eng-14). Engine version **0.6.0** models (since 0.5.0, D-47) the 33-component AWS palette: the WebSocket gateway (`router.connections`) and the partitioned stream processor (`pool.partitioned`, Kinesis Data Analytics and EMR Flink), plus shared quota pools, the max_connections dimension, CloudFront, SQS FIFO, Kinesis on-demand, MSK partition and Express limits, OpenSearch vector memory and inter-AZ and inter-Region transfer (`core/engine/test/d47.test.ts`). All 33 delivered variants are selectable; the five whose figures AWS does not publish run on labelled assumptions (`benchmark_assumption`), and `pendingBenchmarks` stays available to lock a variant that has none. Dimensions that do not grow with traffic (open connections, cluster size, vector memory) are reported but left out of the per-RPS ceiling search. It also evaluates the five failure tests of [SCN-08](./12-scenarios-and-optimisation.md#scn-08). The I1 story is unchanged: $3,341.34 a month, $946.14 with ALB-only ingress, the database at 80% (Warning), breaking at 1,187.5 RPS, 40.4 ms, and Infeasible against a $1,500 budget. The Appendix B samples B.3–B.6 evaluate with their oracle checks in `core/engine/test/breadth.test.ts`.

The routes are `POST /api/engine/runs` (`versionId` xor `doc`), `GET /api/engine/runs/:runId` and the derivations route. They run on the Piscina `evaluate` task with the 2 s limit, and runs are keyed by `(project, inputHash)`.

**Not built:** the rest of [ENG-14](#eng-14) (1,000-seed suites, fuzzing, the Node-versus-Chromium hash check), bisection for ceilings over nonlinear regions (ceilings still come from the linear unit pass), the per-queue `Timeline` series, and [ENG-15](#eng-15) to [ENG-19](#eng-19) (T1 release work).

These choices differ from the slice text above. They were approved with the modules 02–04 plan; the slice text is kept as the original intent.

| # | Deviation | Why |
|---|---|---|
| E1 | **I1 end to end before breadth.** Cost, ceilings and verdict ([ENG-11](#eng-11) to [ENG-13](#eng-13)) were built for the core archetypes first, then widened by the breadth pass ([ENG-08](#eng-08) to [ENG-10](#eng-10), engine 0.2.0). This is [P-1](#proposals-for-review). | The demo story needed only the core archetypes first |
| E2 | [P-2](#proposals-for-review) **adopted:** property tests (fast-check) for determinism, flow conservation and load monotonicity live in `core/engine/test/properties.test.ts`, with 25–50 runs each. | Engine bugs found late are the most expensive |
| E3 | **V6 and V10 built with the breadth pass.** V6 is a warning, not an error, so a half-drawn pipeline still evaluates. V10 accepts autoscaling on instance pools only; the effective replicas per interval hold the target utilisation between min and max. | A queue without a consumer is a common drawing step |
| E4 | **Extra V9 check:** every traffic class a client sends must leave that client by at least one edge. Otherwise the request share would silently vanish from the flow. | Found while testing the canvas; without it a drawn client could carry no load and still pass |
| E5 | **Flat source layout:** `core/engine/src/{evaluate,validate,propagate,regimes,capacity,paths,cost,derive,model,numeric}.ts` instead of one folder per stage. The pipeline order and the public API (`evaluate`, `validate`, `canonicalise`, `explain`, `inputHashOf`) are as specified. | Each stage is one file today; folders add nothing yet |
| E6 | **Queue simplifications.** Autoscaled pools behind a queue are costed on the unclamped arrivals; a chained queue does not see the upstream recovery tail; the `steadyDrain` check is skipped in burst regimes; the Fargate worker's `drainCapMps` is not honoured. | Conservative and simple; each is a small, explained gap |
| E7 | **Cost simplifications.** Provisioned-concurrency invocations are billed at the on-demand duration rate (the provisioned-duration prices are in the snapshot but unused). The third-party API and payment provider cost nothing on the AWS bill and say "billed by the provider". | Keeps one Lambda duration path; never a $0 line |
| E8 | **Not modelled:** `workload.tenants` (tenant count and top share). Sample parameters that Appendix B does not state are assumptions recorded in the sample's notes. | No sample result depends on them |
| E9 | **Review fixes in 0.3.0** (team review of PR #10). The engine normalises the document first (nodes and edges sorted by ID, object keys sorted), so edge order can no longer change the critical path (A§2.8 B7). Issue messages name nodes by variant and ID, never by label, so a rename keeps the result hash. V7 follows write traffic through each connection's class map: a read-only lookup cache whose store receives no writes needs no write path (A§8.3 errata, B.5 refcache). A burst surge runs at k × the highest regime from the first peak (or month start) for the scenario's duration, else the peak's, else 900 s (A§8.4 clock model, A§10). Read replicas are `sql.replica` (2 vCPU, 1,500 ops/s, 5 ms) whatever the primary tier; Multi-AZ cluster standbys keep the primary's class (A§5.15, A§8.7). | Each was a reproduced defect against the architecture |
| E10 | **Failure tests in 0.4.0** (`failure.ts`, SCN-08). A fault marks the resolved component; only serving capacity and latency read the mark, so traffic, retries and the bill stay as they are. Each effect is reported as an `I_FAILURE_EFFECT` info message. A target that does not fit the test, or has no traffic, is rejected on its `/scenario/patch` field, which the API returns as `422 E_VALIDATION`. `az_loss` assumes even placement over the zones, a Redis replica in another zone and all OpenSearch nodes in one. The version bump changed every hash and no baseline or surge figure. | [A§9.4](../../ARCHITECTURE.md#94-five-failure-tests) fixes the effects; where instances sit is not in the design, so it is stated |
| E11 | **Change feeds in 0.6.0** (2026-12-25, errata). A write to a store leaves as one event on every outgoing asynchronous connection (DynamoDB stream → function, S3 event → queue); before, the work behind it had no load and no cost. Such a connection carries writes only, whatever it is set to, and a `share` limits it. The warehouse is left out: it loads batches. With the old version label, the five reference designs give the same bits as 0.4.0 at 1×, 3× and a 3× burst, because none has a feed. Tests: `core/engine/test/change-feed.test.ts`. | The edge rules allowed the connection, and validation already counted writes past a store |
| E12 | **Storage of read replicas in 0.7.0** (2026-12-26, errata). A PostgreSQL or MySQL read replica bills its own copy of the storage as a separate line, one zone whatever the primary's deployment. The meter is in the catalog, so Aurora, whose replicas share one volume, has none. | AWS bills it, and a design with replicas looked cheaper than it is |
| E13 | **Outside systems in 0.8.0** (2026-12-26, errata). A node that stands for a payment provider or an outside API has no cost lines. The caller pays for the data each connection sends there: internet transfer and, inside the VPC, NAT data and an equal part of two NAT gateways. Services on instances are inside the VPC; a function is inside only when it reaches an SQL database, a cache or an instance service. The canonical input keeps `standsFor` for these nodes only | The node was billed as a server of ours and the data was free, which hid most of the cost of a design that talks to other companies |
| E14 | **Items per file in 0.9.0** (2026-12-26, errata). `edges[].itemsPerFile` divides the write requests that reach object storage. It means nothing into another component and must be 1 or more | Log lines were billed as one PUT each |
| E15 | **Item sizes in 0.10.0** (2026-12-26, errata). DynamoDB read units use the mean size of the reads and write units that of the writes (`Flow.writeBytes`), and a size within 10⁻⁹ of a whole block counts as that block | One mean size billed small writes as large ones, and rounding noise added a whole unit to every write |
| E16 | **Data out at the size of its connection in 0.11.0** (2026-12-26, errata). `cost.cdnEgress`, `cost.egress` and `cost.shieldEgress` sum the reads of each connection at its own payload | A CDN billed 2 KB and 80 KB files the same |
| E17 | **A pace for each reader in 0.12.0** (2026-12-26, errata). `readerRates` gives every connection out of a stream its own drain rate, in messages of the stream: the consumer's rate ÷ the part it takes. The fluid model runs once per reader; the stream's own metrics are those of the reader furthest behind, and `readers` lists all when there are several. In `recovery` only the readers with a backlog run at their full pace | A slow reader slowed the others down in the model, which hid their load |
| E18 | **A batch has to end within its window in 0.13.0** (2026-12-27, errata). A queue or stream that receives the workload batch gets a `batchWindow` dimension in the regime the batch runs in: (batch + other arrivals within the window) ÷ window ÷ consumer rate, where the consumer rate is μ ÷ 0.95, so Critical means that the load ends too late at μ. `callsPerRequest` out of a queue divides its drain rate. The queue's own backlog figures still show request traffic only. Tests: `core/engine/test/batch-window.test.ts` | Workers are handed no more than they can take, which hid a load that ends hours late |
| E19 | **The hand-off to a queue, stream or topic in 0.13.0** (2026-12-27, errata). `delay` adds the target's own latency to an asynchronous connection into a buffer or fan-out, and the witness ends with that step, so its hops still add up. Not for a connection out of a store, nor for an asynchronous call to a service. Tests: `core/engine/test/hand-off.test.ts` | The slice text and A§8.8 ask for it; a request that only queued its work took 0 ms |
| E20 | **Aurora clusters in 0.13.0** (2026-12-27, errata). `isAurora` nodes bill one instance plus `readReplicas`; their readers are modelled as servers of the writer's class and are promoted in the failure tests. `withoutRdsDeployment` (`core/domain/src/aliases.ts`) reads designs saved with an RDS deployment, for the engine, the hash and the policy checks. Tests: `core/engine/test/aurora.test.ts` | The three-instance RDS cluster was the default, and replicas came on top |
| E21 | **Egress behind DNS and a firewall in 0.13.0** (2026-12-27, errata). `pastCdn` follows `router.dns` and `filter` nodes to what answers, by the reads each connection takes, so `cost.egress` leaves out what a CDN behind them sends. Tests: `core/engine/test/dns.test.ts` | With Route 53 → CloudFront allowed, the answers would have been billed twice |

## 4. Testing

- **Owns:** T-01 (code side; the oracle owns expected values), T-02 (cross-runtime determinism), T-03 (property and metamorphic), T-07 (hidden-input fuzzing). All are hard CI gates.
- **Contributes:** T-06 (cost quantities for the chart and calculator checks).
- **Unit tests:** every value in the slices above, colocated as `*.test.ts`; property tests in `core/engine/test/property/`, fuzz tests in `core/engine/test/fuzz/`.
- **Golden suite:** `pnpm test:golden` runs `evaluate()` on B9-01–25 with the [comparison rules](#26-comparison-rules-architecture-28) ([EVR-01](./18-evaluation-and-release.md#evr-01), [EVR-02](./18-evaluation-and-release.md#evr-02)).
- **Contract checks:** fixtures parse with the Zod schemas; `total = sum(lines)` (CONTRACTS §10 check 1).
- **Parity:** golden and B10 hashes on T1 equal the preview ([ENG-15](#eng-15)).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Determinism | Same input → same `resultHash` in Node and Chromium (T-02) | [ENG-03](#eng-03), [ENG-14](#eng-14) |
| Purity | No I/O, clock, randomness, `Math.pow`, `Math.exp`, `Math.log*`, `Math.sqrt` or `**`; enforced by lint | AGENTS.md, [PLT-01](./01-platform-and-operations.md#plt-01) |
| Robustness | Invalid input returns `Issue[]`, never a crash; extreme inputs give finite numbers (T-07) | [ENG-04](#eng-04), [ENG-14](#eng-14) |
| Exact money | Integer micro-USD in `bigint`; total = sum of lines | [ENG-11](#eng-11) |
| Traceability | Every reported number has a derivation with linkable inputs and sources | [ENG-13](#eng-13) |
| Performance | Canonical run p95 < 300 ms through the API; `evaluate` under its 2 s pool limit | ARCHITECTURE §12.3, [01 Platform and operations](./01-platform-and-operations.md#compute-pool-and-bundles) |
| Versioning | Engine semver plus git SHA recorded on every run; a formula change bumps it | [ENG-16](#eng-16), ARCHITECTURE §12.5 |
| Independent check | Every engine pull request is reviewed against the independent oracle (golden cases written separately from the engine); golden values change only through the oracle log | [How to work in this module](#31-how-to-work-in-this-module) |
| Release parity | T1 hashes equal the preview before release | [ENG-15](#eng-15), [ENG-17](#eng-17) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, an update to the slice above.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Build ENG-10 and ENG-11 in two passes.** First pass: only what I1 and the three sample systems use (the 8 basic components plus the sample needs). Second pass: the rest of the ENG-11 service list (WAF, Step Functions, SES, Cognito, OpenSearch, Firehose, Glue, Redshift Serverless…). Until the second pass, those variants stay non-selectable, so their cost is never wrong, just unavailable. | ENG-10 bundles seven capacity models and ENG-11 about 25 service builders; each is too large to review as one pull request. The first pass covers everything the demo and the sample systems show. | None; it only reorders work. Split each into `ENG-10a/b` and `ENG-11a/b` |
| **P-2** | **Add each property test with its slice,** not at the end. For example, conservation with ENG-08, monotonicity with ENG-06, determinism with ENG-03. ENG-14 then only runs the full 1,000-seed suites and the cross-runtime check. | Engine accuracy is 30% of the score; bugs found at the end are the most expensive. | None; same work, earlier |
| **P-3** | **Sensitivity output:** for the verdict's binding check, report which single input moves it most (for example "cache hit ratio −10% → PostgreSQL Critical"), computed by re-evaluating with each input nudged. | Deep, deterministic trade-off insight that most solutions won't have; feeds the AI Advisor with engine numbers. | Medium: a new result section and a contract change |
| **P-4** | **Headroom and cost per 1,000 requests** in the result: per node "2.4× until Critical" (from the ceilings), and the total cost divided by monthly requests. | Two easy-to-read numbers for the UI and the demo, derived from values the engine computes anyway. | Small: a contract change and two derivations |
| **P-5** | **Fold ENG-19 into ENG-16.** ENG-19 is a rule about post-freeze changes rather than an outcome; ENG-16 already holds the defect-fix rules. Keep the `eng-19` anchor as an alias. | One fewer slice with no build work; the rule stays in one place. | None; a documentation change |
