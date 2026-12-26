# 12 · Scenarios and optimisation (SCN)

> **In one line:** one-click what-ifs and the deterministic search behind the AI Architect. It covers traffic surge (1×, 3×, 5×), vertical and horizontal scaling, component swaps, compare and rank, five failure tests and an N+1 sweep, the sizer, the enumerator with its proof certificates (G9) and cheaper-design check (G10), and the screens that show them: the scenario bar, the bottleneck banner with "Breaks at", the scale and swap dialogs, the compare view and the failure controls.
>
> **Status:** SCN-01 to SCN-13 are built. The search runs as `alternatives` and `continue` jobs; its screens come with [module 13](./13-ai-decisions-and-approaches.md). See [build status](#build-status).
>
> Area: Modelling · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The brief asks for one-click scenarios (traffic surge 1×/3×/5×, vertical vs horizontal scaling, component swap) and for an AI Architect that finds the lowest-cost design meeting the constraints or proves the problem INFEASIBLE. This module provides every one of those as pure, deterministic functions over the engine, so that scenario numbers, rankings, recommendations and proofs are computed by code, never by the model. It serves **engine accuracy** (30%), the deterministic half of **AI decision intelligence** (30%) and **UX** (15%) through the scenario screens.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| `core/scenarios`: surge, scaling, swap, compare, eligibility, ranking, no-fit, failure-test inputs | The engine itself ([03 Calculation engine](./03-calculation-engine.md)) |
| `core/optimizer`: sizer, moves, `applyMove`, space declaration, enumerator, bounds, G9 certificates, G10 alternatives | The Architect's LLM agent, its explanation and its timeline ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| The shared `apigw_to_alb` predicate (`core/knowledge/src/predicates/apigw-to-alb.ts`, written here, reviewed by [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) | `PolicyContext`, other predicates, G4 and G5 ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) |
| Scenario routes, search-record routes, `alternatives` and `continue` jobs | The job runner, SSE and the pool's search port plumbing ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| **The scenario bar, the bottleneck banner and "Breaks at" ([SCN-03](#scn-03)).** The bottleneck banner is built here, not in Results. The results module's proposal for a bottleneck banner (its P-1, "RES-07") is already covered by SCN-03; see [P-1](#proposals-for-review) | Health rings, path overlays, cost and latency panels, the run inspector ([05 Results and explanations](./05-results-and-explanations.md)) |
| Scale and swap dialogs, compare view, failure controls and N+1 | The decision report built from a compare set ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| B4 and B10 runners in `tools/eval` | The oracle's independent fixtures and brute force ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| — | `approachMatrix` for approach sets (extended release, [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md), APR-04) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| SCN-FR-01 | Size a design with `sizeAll`, filtering choices by the pinned policy while sizing, and always return a valid `asBuilt` configuration that is never relabelled feasible | Must | ARCHITECTURE §9.8; CONTRACTS §3.5 |
| SCN-FR-02 | Run surge at a multiplier k in sustained or burst mode, returning baseline, stressed and survival options, new bottlenecks and the cost to survive | Must | Brief; ARCHITECTURE §9.1 |
| SCN-FR-03 | Run scaling for one node with baseline, vertical, horizontal and hybrid options at a common load, each with Δ cost and Δ sustainable entry RPS against the same baseline | Must | Brief; ARCHITECTURE §9.2 |
| SCN-FR-04 | Run the three brief swaps (RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker) and API Gateway → ALB, checking eligibility before rewriting | Must | Brief; ARCHITECTURE §9.3, §5.13 |
| SCN-FR-05 | Compare options on a common basis, exclude ineligible options, rank eligible feasible ones, recommend exactly one or return a no-fit, all-blocked or withheld outcome | Must | ARCHITECTURE §9.7, §9.7.1 |
| SCN-FR-06 | Store each scenario set completely (basis, patches, blocked options, sizing outcomes, surge details, comparison) with runs deduplicated by input hash, in one transaction | Must | CONTRACTS §5.7 |
| SCN-FR-07 | Declare a finite search space S and enumerate it with branch and bound under the pinned policy, yielding every candidate and resumable checkpoints | Must | ARCHITECTURE §10.8; CONTRACTS §3.5 |
| SCN-FR-08 | Run G10: the same search without the LLM, reporting the verified cheaper alternative, the gap and the completion status | Must | ARCHITECTURE §10.8 |
| SCN-FR-09 | Serve search scopes, coverage and certificates; run `alternatives` and `continue` jobs with no LLM and no ledger rows | Must | CONTRACTS §5.12 |
| SCN-FR-10 | Produce G9 certificates (`OPTIMAL`, `INFEASIBLE` or `INCOMPLETE`) and allow Architect Apply only with a stored certificate | Must | ARCHITECTURE §10.8 |
| SCN-FR-11 | Apply the five failure tests (one serving instance lost, cold cache, primary failure, slower dependency, zone loss) inside normal evaluation | Must | ARCHITECTURE [failure tests](../../ARCHITECTURE.md#failure-tests) |
| SCN-FR-12 | Produce independent N+1 inputs from one pinned basis and report survival with operational checks only | Must | ARCHITECTURE [failure tests](../../ARCHITECTURE.md#failure-tests) |
| SCN-FR-13 | Show the scenario bar with 1×, 3×, 5× and custom chips and a sustained/burst toggle, previewing instantly and storing the canonical set | Must | Brief |
| SCN-FR-14 | Show the bottleneck banner (top 3 nodes by utilisation with a "Fix…" menu) and "Breaks at N RPS, limited by <node> (<dimension>)" | Must | Brief ("clear bottleneck cues") |
| SCN-FR-15 | Show the compare view with up to 4 columns, outcome rendering and Δ values linked to both runs | Must | ARCHITECTURE §9.7 |
| SCN-FR-16 | Show the scale and swap dialogs, with "Apply this option" guarded by the basis | Must | ARCHITECTURE §9.2, §9.3 |
| SCN-FR-17 | Show failure controls and the N+1 sweep with reset to the original hash | Must | ARCHITECTURE [failure tests](../../ARCHITECTURE.md#failure-tests) |
| SCN-FR-18 | Verify imported baselines before optimising them (A§10.8.1) | Must | ARCHITECTURE §10.8.1 |
| SCN-FR-19 | Run the B4 (T-14) and B10 (T-12, T-13) suites against the oracle | Must | ARCHITECTURE §13 |
| SCN-FR-20 | Offer the REST → HTTP API and ALB → NLB swap shortcuts in the manual menu | Later | Old guide (deferred) |
| SCN-FR-21 | Search for verified crossover (break-even) points in compare sensitivity | Later | Old guide (deferred) |
| SCN-FR-22 | Show a per-column mini canvas and "best value" stars in the compare view | Later | Old guide (P1, finding 31) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| SCN-NFR-01 | Determinism | Scenario and optimizer functions are pure: no IDs, no clock, no randomness; two calls give byte-identical canonical JSON |
| SCN-NFR-02 | Base safety | Running a scenario never changes the base version; 1× returns the basis input unchanged (identity `inputHash`) |
| SCN-NFR-03 | Proof soundness (T-13) | Zero false certificates on interrupted runs; an interrupted search is never certified |
| SCN-NFR-04 | Feasibility (T-12) | The Architect finds a feasible design whenever one exists on B10 |
| SCN-NFR-05 | Exactness (T-13) | Exact oracle cost **and** winner on B10, with certificates accounting for every brute-force branch |
| SCN-NFR-06 | Infeasibility (T-14) | Verdict, limiting component and figure correct on every proved-infeasible B4 case |
| SCN-NFR-07 | Responsiveness | The enumerator, `sizeAll` and scenario sets run in the compute pool, never on the event loop; candidates stream as events; the Architect search respects `simulation.architectSearchSec` |
| SCN-NFR-08 | Isolation | Scenario sets and searches are stored by project; a foreign project's scope or coverage → 404 |
| SCN-NFR-09 | UI never computes | Δ values, rankings, ceilings and paths come from the stored comparison or result, never from React |
| SCN-NFR-10 | Money | Integer micro-USD with `bigint` in cost arithmetic; a missing price is an error, never a bound or an estimate |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Surge chips | Code constant (brief) | 1×, 3×, 5× | — | The scenario bar's fixed chips |
| Custom surge multiplier k | Request field | — | k ≥ 1; k < 1 → `E_VALIDATION` | Custom chip value |
| Burst duration T_s | Data file (assumptions register) | The peak duration if set, else 900 s [A] | Workload schema | Length of a burst surge |
| `simulation.architectSearchSec` | Platform setting ([07 Settings and administration](./07-settings-and-administration.md)) | 60 | 10–120 | Architect search time budget (A§10.8); in the core release the code default |
| `limits.scenarioConcurrencyPerUser` | Platform setting ([07 Settings and administration](./07-settings-and-administration.md)) | 4 | 1–16 | Synchronous scenario sets per user; above it `503 E_BUSY` |
| `limits.maxEvaluations` | Job input (per slice) | Not fixed in the source documents ([P-2](#proposals-for-review)) | ≥ 1 | Work cap for one search slice; a continuation gets a fresh allowance |
| `limits.maxTopologies` | Code constant (contract) | 256 | — | Maximum topologies in a declared space |
| Binary switches per declared space | Code constant (A§10.8) | ≤ 8 | — | Size of S outside the presets |
| Compare columns | Code constant | ≤ 4 | — | Options shown side by side |
| Ranking order | Code constant (A§9.7) | Cost ↑, latency margin ↓, minimum headroom ↓, operational effort ↑, option key | — | Recommendation order |
| Lambda swap defaults | Catalog data (A§5.13) | 512 MB; duration = max(28 ms chart, cpuMs ÷ memory share) | Catalog limits | Compute → Lambda mapping |
| Health bands | Code constant (brief) | Healthy < 70%, Warning 70–95% inclusive, Critical > 95% | — | New-bottleneck classification |

### 1.6 Acceptance criteria

1. S-B1001 (target 1,000 RPS, 25 ms, $300) over its complete 4-configuration space gives `OPTIMAL` 3 × `compute.medium` at 216,240,000 micro-USD (23.20 ms); at 21 ms only vertical passes (20.35 ms); at 20 ms `NO_SOLUTION` limited by latency; at $200 `NO_SOLUTION` limited by the 216,240,000 charge with `asBuilt` = 3 × `compute.medium` and a failed budget check. (SCN-FR-01)
2. B.3 at peak gives `NO_SOLUTION` with a valid `asBuilt` failing gateway throughput. (SCN-FR-01)
3. S-I1 1× → 3× → 5× → 1×: App (0.50 → 1.50) and PostgreSQL (0.80 → 2.40) become Critical at 3×, the ALB (0.20 → 1.00) at 5×; returning to 1× restores the original `inputHash` and run; the output has no `scn_`/`run_` IDs and two calls produce byte-identical canonical JSON. (SCN-FR-02, SCN-FR-13)
4. The I1 gateway swap gives one ALB, two IPv4 addresses and 946,140,879 micro-USD, with the new edge ID `client__lb`; B.3 keeps WAF and the waiting room; B.4 and B.6 (usage plans) are blocked in the dialog, COST-08 and the Architect. (SCN-FR-04)
5. Scaling I1's `db` at a 3× basis: every option offers the database tier 600 writes/s and 600 reads/s; write-only ratios 1.20 / 0.40 / 0.20 on `sql.small` / `.medium` / `.large`; primary ρ with reads 2.40 / 0.80 / 0.40; vertical picks `sql.medium` at Δ +75,190,000 micro-USD a month; horizontal replicas at 0.50 each with one replica while the primary stays at 1.20 with "cannot fix: writes are bound to the primary". (SCN-FR-03, SCN-FR-16)
6. A cheaper FEASIBLE option violating a confirmed MUST loses the recommendation to a more expensive qualified one, and stays listed with its failed predicate (`compare.policy.json`). (SCN-FR-05)
7. S-NOSQL shows four options, all INFEASIBLE on budget, no recommendation badge, and the no-fit action "Try: replace API Gateway with ALB" (`try_move apigw_to_alb`) linking to its effect on both runs. (SCN-FR-05, SCN-FR-15)
8. The I1 two-topology space (`i1_ingress`) returns `OPTIMAL` ALB-only at 946,140,879 micro-USD (sync path 35.45 ms); with a confirmed usage-plans MUST, ALB-only is `BLOCKED_REQUIREMENT` and the result is `INFEASIBLE` with the $1,500 budget figure. (SCN-FR-07)
9. Interrupted B10-01 (`maxEvaluations: 2`) returns `INCOMPLETE` with no certificate and no auto-apply; resuming in a new worker thread evaluates exactly positions 2 and 3 and reaches the uninterrupted winner; covered ranges `[0, 2)` and `[2, 4)` tile the branch. (SCN-FR-07, SCN-FR-10)
10. B10: the same minimum cost and winner as brute force on all 20 cases, with full coverage. B4: verdict, limiting component and figure correct on every proved-infeasible case, with C-UNPRICED (`INCOMPLETE`) and C-TIE (`OPTIMAL` by stable ID) reported separately. (SCN-FR-10, SCN-FR-19)
11. Failure tests on I1 at 1× match product case 48 (for example three tasks serve 1,500 RPS at 66.67% while four remain billed; PostgreSQL sees 840 operations/s, 168%, on a cold cache). (SCN-FR-11, SCN-FR-17)
12. N+1 on I1 at 3× uses 3,000 RPS, never 9,000; reset restores the original hash, bill, graph and history (product case 49). (SCN-FR-12, SCN-FR-17)
13. Re-importing verified I1 and optimising with `i1_ingress` goes from 3,341,340,879 µUSD and 40.45 ms to 946,140,879 µUSD and 35.45 ms, changing only the gateway and incident wiring, with PostgreSQL staying at 80% (product case 46). (SCN-FR-18)

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `evaluate` and results | CONTRACTS §8 | I1 surge fixtures (`scenario-computation.surge.i1.json`, `scenario-set.surge.i1.json`) |
| Uses | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | `evaluatePredicate`, `PolicyContext`, G4 | CONTRACTS §3.6, §8 | A stub `evaluatePredicate` returning `pass` for every predicate except `apigw_to_alb` (owned here) |
| Uses | [18 Evaluation and release](./18-evaluation-and-release.md) | B4 and B10 fixtures, brute force | `tools/eval` | Unit tests on the I1 and B10-01 hand checks (A§9.8.1) |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | Tiers, `swapMatrix`, prices | CONTRACTS §3.2 | The labelled stub catalog |
| Uses | [05 Results and explanations](./05-results-and-explanations.md) | Preview worker (`surgePreview`, `evaluate`) | CONTRACTS §7 | The I1 result fixture |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Autosave flush, `view.basis`, saving a version | CONTRACTS §5.4, §5.5 | `core/domain/fixtures/api/*.json` |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | `alternatives` and `continue` jobs, the `search` port, the pool | CONTRACTS §5.8, §8 | A scripted search event stream |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | `sizeAll` for drafts; scenario services for Advisor tools | CONTRACTS §3.4, §3.5, §8 | — |
| Used by | [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Enumerator, certificates and moves for the Architect; compare sets for reports; `approachMatrix` (extended) | CONTRACTS §3.4, §3.5, §5.12 | — |
| Used by | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | `sizeAll` for `samples:build`; `apigw_to_alb`; swap and `applyMove` for COST-04/06 counterfactuals | CONTRACTS §3.5, §8 | — |
| Used by | [15 Onboarding and templates](./15-onboarding-and-templates.md) | Sized seeds | — | — |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | Sizer options for its proposed "Fix this bottleneck" chips | CONTRACTS §3.4 | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Basis | The saved version, workload multiplier, mode and duration a scenario runs at (`BasisRequest` → stored `ScenarioBasis`) |
| Scenario set | A stored, complete scenario result: basis, options, patches, blocked options, sizing, surge details and comparison |
| Option | One alternative in a set (`optionKey` A, B, C …), the basis doc plus its `patch` |
| Sustained / burst | Surge mode: every regime × k / a one-off k × the highest regime for T_s, then recovery |
| Survival sizing | Sizing a copy of the design so it survives the surge, budget not enforced |
| As-built | The sizer's best configuration: feasible if one exists, otherwise the closest with its failed checks |
| Blocked option | An option that breaks a confirmed MUST/MUST NOT rule: shown, never ranked or recommended |
| No-fit | The compare outcome when no eligible option is feasible: the closest option and a verified fix or "run the Architect" |
| S (search space) | The finite, declared set of topologies and sizings the enumerator covers |
| Branch / position | A topology choice (`'b'` + one bit per switch) / one sizing within it, in mixed-radix order |
| Continuation record | A pure checkpoint that lets a stopped search resume exactly where it stopped |
| G9 certificate | Replayable proof that S is covered, making a result `OPTIMAL` or `INFEASIBLE` |
| G10 | A cheaper-design check: the same search without the LLM |
| Failure test | One of five closed overrides applied inside normal evaluation |
| N+1 | Independent single-loss inputs over every eligible pool and primary |
| ρ | Utilisation |

<a id="code-layout"></a>
### 2.2 Code layout

```text
core/scenarios/src/       surge.ts, scaling.ts, swap.ts (type, queueWorker), compare.ts, eligibility.ts (PolicyContext), rank.ts,
                          nofit.ts (A§9.7.1); failure diagnostics reuse EngineInput and evaluate (no IDs, no clock)
core/optimizer/src/       moves/<moveId>.ts (incl. apigw_to_alb.ts), apply-move.ts (new edges via edgeId()), sizer/size-all.ts,
                          space/declare.ts (presets i1_ingress, b10_01), enumerate/enumerate.ts (policy-aware, resumable),
                          bounds/{capacity,latency,cost}.ts, certificate/g9.ts, alternatives/g10.ts
core/knowledge/src/predicates/apigw-to-alb.ts   the one shared ALB eligibility predicate (written here, reviewed by Knowledge; pure)
backend/src/modules/scenarios/   basis.ts, scenario sets, searches (scopes, coverage, certificates), alternatives and continue jobs
database/src/schema/scenarios.ts scenario_sets, search_records, candidate_evals
frontend/src/features/scenarios/ ScenarioBar, SurgeSummary, BottleneckBanner, scale and swap dialogs, compare view, failure controls
tools/eval/               B4 and B10 runners
```

<a id="sizer"></a>
### 2.3 Sizer (`sizeAll`, A§9.8)

Used by survival sizing, swaps, drafts, seeds and the Architect.

1. **Freeze.** Keep the baseline; generate the finite choice set per node (tiers × counts within catalog ranges, partitions, units, consumers) under locks; thresholds from §8.7–§8.10. Survival sizing ignores the budget (`enforceBudget: false`); the Architect enforces it. The pinned `PolicyContext` filters ineligible choices **while** sizing: a cheaper choice that breaks a MUST/MUST NOT predicate is never selected.
2. **Fast feasible candidate.** For nodes whose load is independent of other sizing, compute the minimum sufficient count per tier and price each; try the cheapest combination; on a slow path try free improvements, then latency saved per added micro-dollar; re-evaluate every complete configuration with `evaluate()`.
3. **Exact fast path.** When costs are additive and independent minima use valid lower bounds, their sum is a cost floor; a full engine pass meeting all constraints at that floor proves `OPTIMAL` (coverage complete).
4. **Otherwise** return `FEASIBLE_CANDIDATE` with `coverage: 'partial'` (the coupled search is the enumerator's, [SCN-07](#scn-07)), `NO_SOLUTION` only with complete coverage, `UNPRICED` when a needed rate is missing.
5. **Always return a valid `asBuilt`** (CONTRACTS §3.5): the best feasible configuration if one exists, otherwise the closest configuration in S (fewest failed checks, then smallest normalised violation, then cost) with its `failed` checks. It is never relabelled feasible.
   - **Why:** a 10,000 RPS gateway quota cannot be fixed by replica counts (B.3 at 11,180 RPS, B.5 at 25,000 RPS). Drafts and seeds therefore always have an editable document to save, and the structural fix (`apigw_to_alb`) is offered separately.

<a id="surge"></a>
### 2.4 Surge (A§9.1)

`surge(basis, spec, bundles, policy): ScenarioComputation` (CONTRACTS §3.4).

- **Options:** `baseline` (1×, the basis input), `stressed` (k×, unchanged design) and `survival` (sized copy; `patch.sizing` = the sizer's choices). Surge details: `surge.newBottlenecks` and `surge.survival`.
- **Purity:** the function assigns `optionKey`s A, B, C but no IDs and reads no clock. The server stores the runs and assigns `scenarioSetId` and run IDs.
- **Basis.** The saved version at 1× (the surge route rejects a surged basis). Each multiplier starts from that saved workload, never from a previous click, and 1× returns the basis input unchanged (identity `inputHash`).
- **Sustained mode:** baseline × k and peak × k, peak schedule unchanged; fixed sizes stay fixed while usage and autoscaling follow.
- **Burst mode:** a one-off surge at k × the highest regime for T_s (the peak duration if set, else 900 s [A]) replacing scheduled traffic over its window, then recovery. Any added fixed capacity is paid for the whole month.
- **New bottlenecks:** the health class is worse than in the 1× regime, reported with old/new ρ and dimension.
- **Survival:** `sizeAll(…, policy)` on a copy with the same topology, meeting traffic, sync latency, async deadlines and confirmed requirements (budget not enforced). `monthly delta = surviving total − original 1× total`, with window-only usage kept separate from monthly fixed upgrades.
- **Survival outcomes:** partial coverage → `best_found` / `not_found`; unpriced → `unavailable`. When no feasible sizing exists the option still carries the sizer's `asBuilt` patch and its `failed` checks.
- **Edge cases.** k < 1 → `E_VALIDATION`. Independent schedules and batch volumes do not scale with request traffic. A structural limit with complete coverage names the binding component and figure and suggests Swap or the Architect.

<a id="scaling-and-swaps"></a>
### 2.5 Scaling and swaps (A§9.2, §9.3, §5.13)

**Scaling:** `scaling(basis, nodeId, bundles, policy)`.

- **Options:** `baseline` (the basis design), `vertical` (a larger permitted tier), `horizontal` (replicas, shards, partitions or read replicas) and `hybrid` (tier × count search) for the selected node, every other node fixed.
- **Common load:** every option is the basis doc plus its `patch`, evaluated with the basis surge applied once. At a 3× basis all four options run at 3×: the **demand** is the same in every option, and each option's **capacity** comes from its own tier.
- **Report:** monthly cost, node and system ceilings, **Δ monthly cost and Δ sustainable entry RPS against the same `baseline` option** (delta operands `{optionKey, pointer}` on both sides), utilisation and latency by regime, step size, limiting dimension and the next bottleneck.
- **Rules:**
  - if writes alone exceed the primary at the selected threshold, horizontal says "cannot fix: writes are bound to the primary";
  - replica options include replay cost;
  - burstable tiers are modelled at baseline capacity;
  - autoscaled nodes scale by raising the maximum;
  - quota increases are advice, never assumed.

**Swaps:** `swap(basis, target, bundles, policy)`. The manual menu offers the three brief swaps and gateway → ALB only.

- **Eligibility first.** Check eligibility **before** rewriting, through `evaluatePredicate` with the pinned `PolicyContext`. A blocked target stays visible with `patch: null`, `input: null` and a `BlockedOption`: the rule and fact IDs, the attempted target and the requirement revision that blocked it.
- **Type swaps** map configuration by rule: item size, consistency, capacity mode, Lambda at 512 MB with duration = the larger of the chart's 28 ms and cpuMs ÷ memory share (A§5.13).
- **Structural `queueWorker`** (edge form only): insert a queue, worker and DLQ and make the edge async; the caller receives an acknowledgement, not completion.
- **`apigw_to_alb`.** One shared eligibility predicate (`core/knowledge/src/predicates/apigw-to-alb.ts`) and one rewrite (`optimizer/moves/apigw_to_alb.ts`, used through `applyMove`), shared by the swap dialog, COST-08, the no-fit selector and the Architect.
  - **Existing ALB:** remove only the gateway and its outgoing hop and retarget the incoming edge to the immediate successor. Routing, payload, policies and intermediate controls are preserved (I1 → `client → lb → app`; B.3 → `cdn → waf → room → lb → checkout`), and the existing ALB is reused and charged once.
  - **No ALB:** add one catalog ALB with a valid listener, reachability and scheme.
  - **Blocked** when usage plans, API keys, authorisers, request validation, gateway caching or per-client throttling are required.
- **Edge IDs.** Every edge the rewrite creates or retargets gets its ID from `edgeId(source, target, taken)`.
- **Revalidate** G1/G2 and G4, then run the full engine on the basis workload and snapshot.

<a id="compare-and-rank"></a>
### 2.6 Compare, ranking and no-fit (A§9.7, §9.7.1)

`compare(target, options: OptionInput[], bundles, policy): ScenarioComputation`.

- **Common basis.** Rank only on a common basis: the `target` basis's load, snapshot, constraints and billing scope. Every option is re-evaluated on the target basis, with the target surge applied once.
- **Eligibility.** Confirmed MUST/MUST NOT predicates through `evaluatePredicate` with the `PolicyContext`, plus G4. Blocked options stay in the table with `failedPredicates`, excluded from ranking.
- **Blocked inputs.** A stored option that was blocked arrives as `OptionInput` with `doc: null` and its `BlockedOption`. Compare never evaluates, ranks or recommends it and never chooses it as `noFit.closestOptionId`; it is never replaced by a copy of the baseline. When the target basis pins another requirement revision, the option is marked `stale` and the UI offers to re-run that swap.
- **Ranking.** Among eligible FEASIBLE options, sort by:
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
- **All blocked:** every option is blocked → `outcome: 'all_blocked'`, with `ranking`, `recommendation` and `noFit` all `null`. There is no fictitious closest option.
- **Withheld:** any eligible option without pricing → `withheld` (no ranking, savings or no-fit), but every known failure stays visible.
- **Sensitivity.** Return `{kind: 'none', reason: 'No verified break-even'}` where applicable and report binding margins from the runs. Crossover search is Later (SCN-FR-21). COST-04/06 still compare priced alternatives.
- **Deltas** carry both operands. Zero denominators give `null`.

<a id="scenario-routes"></a>
### 2.7 Scenario routes and persistence (CONTRACTS §5.7)

Routes: `POST /api/scenarios/surge`, `/scaling`, `/swap`, `/compare` and `GET /api/scenarios/:id`. Each POST route:

1. resolves the `BasisRequest` into a stored `ScenarioBasis` (`backend/src/modules/scenarios/basis.ts`);
2. builds the `PolicyContext`;
3. runs the pure function in the pool;
4. stores each option's run, deduplicated by input hash;
5. assigns `scenarioSetId` and the run IDs and resolves delta operands in **one** transaction;
6. persists the **complete** set: basis, patches, blocked options, sizing outcomes, surge details and comparison.

Failure controls use the existing `POST /api/engine/runs` document form (CONTRACTS §5.6), not another route, job kind or scenario set.

<a id="search"></a>
### 2.8 Search: declaring S, enumerating, bounds and continuation (A§10.8)

- **Signatures.** `declareSpace(baseline, request, bundles, policy): DeclaredSpace` (no `scopeId`: the server's `declareScope` port assigns it) and `enumerate(input, space, bundles, policy, resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary, EnumerateControl | undefined>`, a pure synchronous generator that the server's `search` port runs in the pool (CONTRACTS §3.5, §8).
- **Declaring S** (`declare.ts`), deterministically from a `SpaceRequest`.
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
  - Sizes that change the traffic of another node (buffers, what reads from them, caches with a working set) get one model per size (`boundsOf`, 2026-12-26), so designs with queues and workers are pruned too. A store's open connections follow its callers' counts, so they enter a bound only where no caller is sized; before that, a design with about 80 or more connections per client replica could be certified at a cost that was not the lowest.
  - The least workable budget: after an INFEASIBLE search that misses the budget, `cheapestWithoutBudget` repeats it with the budget lifted. These runs are not charged to the job’s allowance, and only an Architect job makes them, because only its report names the figure.
  - Exhaustion.
- **Missing-price rule.** A fully specified candidate with a failed operational check is ruled out even if unpriced. A potentially feasible unpriced candidate stays unresolved.
- **Output.** Yield `{kind: 'candidate'}` for every evaluation, duplicate, invalid move and pruned branch, each with its `SearchPosition` and no `candidateId` (a `ComputedCandidate`; the server assigns the ID when it stores the candidate), and return a `SearchSummary` with counts.
- **Positions.** A branch is `'b'` + one bit per switch in declared order. Inside a branch, sizings are positions 0 … N−1 in mixed-radix order over `SearchSpace.sizing`: declared node order, then declared choice order, last node fastest. Positions are settled in increasing order; a bound may settle a contiguous range or a whole branch at once.
- **Checkpoints.** After every settled position, yield `{kind: 'checkpoint', continuation}`: a pure `ContinuationRecord` with the cursor, the frontier with floors, the covered ranges, the incumbent, unresolved prices, cumulative counts and the evaluations left in this slice.
- **Stop.** On a stop (work cap, deadline or cancel), return `INCOMPLETE` with `continuation` set; it is never certified. The generator reads no clock: the search port passes `{ stop: 'deadline' | 'cancelled' }` to `next()` (`EnumerateControl`), and a work-cap stop comes from `remaining.evaluations`. An unpriced stop also returns `INCOMPLETE` with its record, which lists the unresolved positions; there is nothing left to visit, so continuing it cannot help.
- **Resume.** `resume` restarts at exactly `continuation.cursor` and the frontier, never revisiting a covered position: no model calls, same S. A **retry** (attempt 2) passes the last persisted record unchanged (same slice, the stored remainder). A **continuation** job passes it with `slice + 1` and a fresh `remaining`, after the server has checked the digests.
- **G10.** Run the same search without the LLM and report the verified cheaper alternative, the gap and the completion status.
- **A refused proof.** The server certifies every finished search with G9 ([§2.10](#certificates)). When G9 refuses, the result is `INCOMPLETE` with its reason and the best verified candidate: never `OPTIMAL` or `INFEASIBLE`, and no Architect Apply.

<a id="search-records-and-jobs"></a>
### 2.9 Search records, `alternatives` and `continue` jobs (CONTRACTS §5.12)

- **Search records.** `GET /api/search/scopes/:id`, `/coverage/:id` and `/certificates/:id`, project-scoped and immutable.
- **`alternatives` jobs** run on the `jobs.alt` queue: enumerator only, through the `search` port in the pool. The G10 result (verified alternative, cost gap, coverage status) is stored in `result` and `search`.
- **`continue` jobs** inherit the resumed job's pins and proposal reference and run under the scope's stored `policy`. A continue job:
  - loads the INCOMPLETE job's `CoverageRecord.continuation`;
  - checks that the stored policy still hashes to its `policyDigest`, that the scope, space digest and versions match, and that the running `build.sha` equals the scope's `buildSha` (`409 E_PROOF_STALE` otherwise; a project change since then is caught at apply);
  - runs the next slice with a fresh evaluation allowance (CONTRACTS §3.5);
  - for a continued `from_proposal` search, carries that proposal's `proposedRequirement` into its result, as the first slice would have.
- No LLM calls and no ledger rows for either job kind.

<a id="certificates"></a>
### 2.10 G9 certificates and the oracle suites

- **`certificate/g9.ts`.** Replay the winner through G1–G3, check eligibility (G4 via the same predicates), verify that the covered ranges of every slice tile each branch's positions exactly once, with no gap or overlap and one evidence row per position, and return `OPTIMAL`, `INFEASIBLE` or `INCOMPLETE` with the A§10.8 evidence. The server stores it as a `Certificate`; from then on Architect Apply is offered only with a stored certificate.
- **Imported baselines (A§10.8.1).** Run the original alongside the candidate. Apply only moves whose preconditions, original contract and locks can be verified. Locking an ingress variant also prohibits deleting it.
- **B4 / T-14 denominator.** It counts only the cases the oracle **proves infeasible** (6). For each: verdict `INFEASIBLE`, the limiting component and figure, and a stored certificate. Two controls are **reported separately**, never in T-14's numerator or denominator:
  - **C-UNPRICED** (unresolved-unpriced): a potentially feasible candidate with a missing price. Expected `INCOMPLETE`, with neither `OPTIMAL` nor `INFEASIBLE`;
  - **C-TIE** (tie-break): two equal-cost winners. Expected `OPTIMAL` with the stable-ID winner.
- **B10 checks.** Verify **both** the winner (cost and configuration equal to brute force) **and** the proof coverage (the certificate's branches account for every branch the brute force enumerated).

<a id="failure-tests-and-n-plus-1"></a>
### 2.11 Failure tests and N+1

- **Five closed overrides** ([failure tests](../../ARCHITECTURE.md#failure-tests)) resolved inside normal evaluation: one serving instance lost, cold cache, primary failure, slower dependency or zone loss.
  - Apply the saved demand plus any selected surge once.
  - Keep provisioned quantities separate from surviving capacity.
  - Reject incompatible targets.
  - Never feed zero servers into Erlang C.
- **N+1.** Enumerate eligible loaded pools and primary IDs in stable order. Return independent `EngineInput`s from the same pinned basis for the worker to evaluate one at a time. Use existing operational checks, not the budget or a new score, to report survival.

<a id="scenario-screens"></a>
### 2.12 Scenario screens

**Policy checks on scenario screens.** Show existing G4 coverage and G5 findings together. Distinguish mandatory gaps from advisory findings, including "No confirmed requirements" when coverage is absent. Never calculate a grade.

**Scenario bar (`ScenarioBar`).** 1×, 3×, 5× and custom chips plus a sustained/burst toggle.

- A click runs `surgePreview` in the worker immediately, with the chip's `mode` and, for burst, its `durationSec`, exactly as the surge request sends them.
- It then flushes autosave ([Editor: state and data flow](./04-canvas-editor-and-projects.md#state-and-data-flow) step 6) and calls `POST /api/scenarios/surge` with `basis: {versionId: head}` (1×) for the canonical set.
- It sets `view.basis.{multiplier, mode, durationSec}` to the chosen chip, so every later scale, swap and compare request runs at that load. The bar always shows the current basis, for example "Basis: v12 · 3× sustained".
- New bottlenecks pulse.

**`SurgeSummary` card.** Cost to survive (monthly and window, with the coverage label `found` / `best found` / `not found` / `unavailable`), structural limits and "Breaks at".

**`BottleneckBanner`.** The top 3 nodes by utilisation with binding dimension and a "Fix…" menu (Scale, Swap, Ask the Architect), and "Breaks at N RPS, limited by <node> (<dimension>)" with the system ceiling, read from the engine's ceilings.

**Compare view.** Up to 4 columns from a scenario set or saved versions: `POST /api/scenarios/compare {projectId, target: toBasisRequest(view.basis), options}`. The target is always explicit, and the header shows it ("Compared at v12 · 3× sustained").

- **Rows:** verdict per check and regime; monthly cost and Δ; node and system ceilings and Δ; binding bottleneck; slowest sync latency and hit-weighted mean; maximum utilisation.
- Qualitative differences appear only in the cited decision report, not twice.
- **Outcome rendering** by `comparison.outcome`:
  - `recommended` → badge **only** `comparison.recommendation`;
  - `no_fit` → the no-fit card with "Try …" as a comparison link;
  - `withheld` → the reason and missing prices;
  - `all_blocked` → "Every option is blocked by your confirmed requirements", with each option's failed predicates and no closest option.
- **Blocked options** stay in the table, greyed, with their failed predicates and the attempted target. A blocked option is never ranked, recommended or shown as closest; when it is `stale` the cell offers "Re-run this swap under the current requirements".
- **Report.** One-click "Generate decision report" (`POST /api/jobs {kind: 'report', input: {kind: 'report', scenarioSetId}}`).
- **Rules.** Δ values come from `comparison.deltas`, never computed in the UI. Each Δ links to both operand runs. `value: null` shows "n/a" with the reason.

**Scale dialog.**

- **Request:** `POST /api/scenarios/scaling {projectId, basis: toBasisRequest(view.basis), nodeId}`.
- **Options:** baseline ("As built") / vertical / horizontal / hybrid at the basis load, each with Δ monthly cost and Δ sustainable entry RPS against the baseline option, step size, limiting dimension, next bottleneck and notes ("cannot fix: writes are bound to the primary").
- **"Apply this option"** is enabled only while the head and `view.basis` still equal the scenario set's basis; otherwise it says "Computed at 1× on v12: recompute at your current view". When enabled, it flushes autosave, builds the option's document from the basis version's doc + `patch` (`applyMove` and the sizing choices from `optimizer`, the same pure functions the server used) and saves it as a new user version (one undo step). The workload stays the saved one; a dialog note says "Applied at your saved workload; the 3× surge is a scenario and is not saved".

**Swap dialog.**

- **Targets:** the four manual targets from `catalog.swapMatrix`. `queueWorker` is for a selected sync **edge**, sent as `{edgeId: <that edge's ID>, target: 'queueWorker'}`. Blocked targets stay visible, greyed, with the blocking rule and a card link.
- **Running it:** choosing a target runs `POST /api/scenarios/swap {projectId, basis, target}` and opens the side-by-side compare.

**Failure controls and N+1.**

- Reuse the scenario selector, dock and metric rows. Offer the five failure tests with target compatibility and a Reset action. Show the active load and before/after evidence. Disable Apply on diagnostics.
- N+1 uses the independent inputs with the existing worker `evaluate`, serially. Label preview rows. Verify a selected row using `POST /api/engine/runs` with `doc` and `scenario`, never `versionId` plus `scenario`. Keep budget separate from survival and show missing or errored rows explicitly.
- Switching version or workload invalidates the sweep; Reset restores the original hash without a save.

## 3. Implementation plan

### 3.1 How to work in this module

- **Pure functions first, routes second, screens third,** each its own pull request. Screens are built against the committed scenario-set fixture, so UI slices never wait for the functions.
- **A new move or swap** is one pull request touching the move library, its tests and contract check 8's registry.
- **Engine-adjacent changes** (sizer, scenarios, enumerator, certificates) are reviewed by a second person against the oracle's independent fixtures.
- **Never certify** an interrupted or unpriced search, and never relabel an as-built design feasible.
- **Never compute in the UI:** Δ values, rankings and ceilings come from stored results.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Surge** | One click shows how the design behaves at 3× and 5× and what it costs to survive | [SCN-01](#scn-01), [SCN-04](#scn-04), [SCN-02](#scn-02), [SCN-03](#scn-03) | S-I1 1× → 3× → 5× → 1× shows App and PostgreSQL as new bottlenecks at 3× and restores the baseline `inputHash` at 1× |
| **2 · Scale, swap and compare** | Users try scaling and swaps and get one recommendation or an honest no-fit | [SCN-05](#scn-05), [SCN-06](#scn-06), [SCN-10](#scn-10), [SCN-11](#scn-11) | The I1 gateway swap costs 946,140,879 micro-USD; S-NOSQL shows the no-fit "Try: replace API Gateway with ALB" |
| **3 · Search** | The Architect's deterministic search runs, streams and resumes | [SCN-07](#scn-07), [SCN-09](#scn-09) | S-B1001 finds horizontal at 216,240,000 micro-USD; an interrupted run resumes to the same winner |
| **4 · Failure tests** | The five failure tests and N+1 run without changing the design | [SCN-08](#scn-08), [SCN-12](#scn-12) | Product cases 48–49 pass |
| **5 · Proof** | Results carry certificates, and the oracle suites pass | [SCN-13](#scn-13) | B10 matches brute force on all 20 cases; B4 verdicts are correct; Architect Apply needs a certificate |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [SCN-01](#scn-01) | Sizer `sizeAll` | 1 | SCN-FR-01 |
| [SCN-04](#scn-04) | Surge scenario with survival sizing | 1 | SCN-FR-02 |
| [SCN-02](#scn-02) | Scenario routes | 1 | SCN-FR-06 |
| [SCN-03](#scn-03) | Scenario bar, bottleneck banner and "Breaks at" | 1 | SCN-FR-13, SCN-FR-14 |
| [SCN-05](#scn-05) | Scaling and four manual swaps, including `apigw_to_alb` | 2 | SCN-FR-03, SCN-FR-04 |
| [SCN-06](#scn-06) | Compare, ranking and no-fit action | 2 | SCN-FR-05 |
| [SCN-10](#scn-10) | Compare view | 2 | SCN-FR-15 |
| [SCN-11](#scn-11) | Scale and swap dialogs | 2 | SCN-FR-16 |
| [SCN-07](#scn-07) | Enumerator with branch and bound; G10 | 3 | SCN-FR-07, SCN-FR-08 |
| [SCN-09](#scn-09) | Search records, `alternatives` jobs and Architect `continue` | 3 | SCN-FR-09 |
| [SCN-08](#scn-08) | Five failure tests and N+1 | 4 | SCN-FR-11, SCN-FR-12 |
| [SCN-12](#scn-12) | Failure controls and N+1 | 4 | SCN-FR-17 |
| [SCN-13](#scn-13) | G9 certificates; B4 and B10 against the oracle | 5 | SCN-FR-10, SCN-FR-18, SCN-FR-19 |

### 3.4 Slices

<a id="scn-01"></a>
#### SCN-01 · Sizer `sizeAll`

*Increment 1 · implements SCN-FR-01*

- **Goal.** Any design can be sized to meet its targets at the lowest cost found, and always yields a valid as-built document.
- **Needs.** The engine ([03 Calculation engine](./03-calculation-engine.md)); `evaluatePredicate` (stub until [KNW-07](./10-knowledge-and-policy-checks.md#knw-07)).
- **Build.** `optimizer/sizer/size-all.ts` as in [Sizer](#sizer).
- **Rules.** Policy filters choices while sizing; `NO_SOLUTION` only with complete coverage; `asBuilt` is never relabelled feasible.
- **Tests.**
  - S-B1001 (target 1,000 RPS, 25 ms, $300) over a complete 4-configuration space compares integers. The four pool costs are chart price × count: 144,160,000 (2 × `compute.medium`), **216,240,000** (3 × `compute.medium`), 288,320,000 (2 × `compute.large`) and 432,480,000 (3 × `compute.large`) micro-USD.
  - The result is `OPTIMAL` 3 × `compute.medium` at 216,240,000 (23.20 ms).
  - At 21 ms only vertical passes (20.35 ms). At 20 ms nothing passes: `NO_SOLUTION` limited by latency, because the chart's 20 ms is a floor.
  - At $200 → `NO_SOLUTION` limited by the 216,240,000 minimum sufficient charge, with `asBuilt` = 3 × `compute.medium` and a failed budget check.
  - B.3 at peak: `NO_SOLUTION` with a valid `asBuilt` failing gateway throughput.
- **Done when.** All tests pass.

<a id="scn-04"></a>
#### SCN-04 · Surge scenario with survival sizing

*Increment 1 · implements SCN-FR-02*

- **Goal.** A surge at k× shows the stressed design, the new bottlenecks and the cheapest surviving sizing.
- **Needs.** [SCN-01](#scn-01).
- **Build.** `scenarios/surge.ts` as in [Surge](#surge).
- **Rules.** Each multiplier starts from the saved workload; 1× is the identity; no IDs, no clock.
- **Edge cases.** k < 1 → `E_VALIDATION`; schedules and batch volumes do not scale; a structural limit names the binding component and suggests Swap or the Architect.
- **Tests.** S-I1 1× → 3× → 5× → 1×: App (0.50 → 1.50) and PostgreSQL (0.80 → 2.40) become Critical at 3×, and the ALB (0.20 → 1.00) at 5×; returning to 1× restores the original `inputHash` and run. The output contains no `scn_`/`run_` IDs, and two calls produce byte-identical canonical JSON.
- **Done when.** All tests pass.

<a id="scn-02"></a>
#### SCN-02 · Scenario routes

*Increment 1 · implements SCN-FR-06*

- **Goal.** Scenario requests are resolved, computed in the pool and stored as complete sets.
- **Needs.** The I1 surge fixtures first; then [SCN-04](#scn-04). Related: reference systems ([KNW-04](./10-knowledge-and-policy-checks.md#knw-04)), templates ([ONB-02](./15-onboarding-and-templates.md#onb-02)).
- **Build.** `backend/src/modules/scenarios/` routes and `basis.ts`, and `database/src/schema/scenarios.ts`, as in [Scenario routes and persistence](#scenario-routes). Build against the I1 surge fixtures, and switch to the real functions once [SCN-04](#scn-04) exists.
- **Rules.** IDs and delta operands are assigned in one transaction; runs are deduplicated by input hash; failure controls use `POST /api/engine/runs`, not a new route.
- **Tests.** The surge route returns the fixture set shape, and the base version is unchanged afterwards; a foreign project → 404.
- **Done when.** The tests pass.

<a id="scn-03"></a>
#### SCN-03 · Scenario bar, bottleneck banner and "Breaks at"

*Increment 1 · implements SCN-FR-13, SCN-FR-14*

- **Goal.** One click changes the load, and the user sees at once which components break, where, and what to do about it.
- **Needs.** The preview worker ([05 Results and explanations](./05-results-and-explanations.md)); the scenario-set fixture, then [SCN-02](#scn-02); the editor's autosave flush ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)).
- **Build.** `ScenarioBar`, `SurgeSummary` and `BottleneckBanner` in `frontend/src/features/scenarios/`, plus the policy-checks display, as in [Scenario screens](#scenario-screens). This slice is the one place the bottleneck banner is built.
- **Rules.** The bar always shows the current basis; every later scale, swap and compare runs at it. Health uses the brief's bands. No grade is calculated.
- **Tests.** S-I1 1× → 3× → 5× → 1× shows App and PostgreSQL as new bottlenecks at 3× and restores the baseline and its `inputHash` at 1×; the banner lists the top 3 nodes with their binding dimension and the "Breaks at" ceiling from the result.
- **Done when.** The tests pass.

<a id="scn-05"></a>
#### SCN-05 · Scaling and four manual swaps, including `apigw_to_alb`

*Increment 2 · implements SCN-FR-03, SCN-FR-04*

- **Goal.** Users compare vertical, horizontal and hybrid scaling for one node, and the three brief swaps plus gateway → ALB, at a common load.
- **Needs.** [SCN-01](#scn-01); `evaluatePredicate` and `PolicyContext` ([KNW-07](./10-knowledge-and-policy-checks.md#knw-07), stub until then); `catalog.swapMatrix`.
- **Build.** `scaling.ts`, `swap.ts`, `optimizer/moves/apigw_to_alb.ts`, `apply-move.ts` and `core/knowledge/src/predicates/apigw-to-alb.ts`, as in [Scaling and swaps](#scaling-and-swaps). The manual menu has the three brief swaps and gateway → ALB only; existing optimiser predicates and moves are kept.
- **Rules.** Eligibility before rewriting; blocked targets stay visible with a `BlockedOption`; every new or retargeted edge ID from `edgeId()`; revalidate G1/G2 and G4.
- **Tests.**
  - The three brief swaps produce `baseline`, `swapped` and `swapped_sized`.
  - The I1 gateway swap gives one ALB, two IPv4 addresses and 946,140,879 micro-USD, with the new edge ID `client__lb`.
  - B.3 keeps WAF and the waiting room. B.4 and B.6 (usage plans) are blocked in the dialog, COST-08 and the Architect.
  - **Scaling at a 3× basis.** Scale I1's `db`. Every option offers the database tier 600 writes/s and 600 reads/s. The primary takes all 600 writes in every option, and the 600 reads only where no read replica serves them (`baseline`, `vertical`). Each option's ratio comes from its own chart tier (μw = μr = 500, 1,500 or 3,000; `sql.replica` 1,500), never a shared denominator:
    - write-only ratio 600 / 500 = 1.20 on `sql.small` (baseline and horizontal), 0.40 on `sql.medium` and 0.20 on `sql.large`;
    - primary ρ with the reads on it: 2.40 (`baseline`), 0.80 and 0.40 (`vertical` candidates `sql.medium` and `sql.large`);
    - vertical picks the smallest tier that clears Critical: `sql.medium`, Δ +75,190,000 micro-USD a month;
    - horizontal: the replicas take the reads, each at (600 ÷ n)/1,500 + 0.25 × 600/1,500 (0.50 with one replica), while the primary keeps 1.20 on writes alone, with "cannot fix: writes are bound to the primary".
  - **Basis test.** 1× → 3× → scale → swap → back to 1×: every option's `inputHash` equals the hash of (basis doc + patch, surge applied once), nothing is multiplied twice, and the return to 1× resolves the original basis ID.
- **Done when.** All tests pass.

<a id="scn-06"></a>
#### SCN-06 · Compare, ranking and no-fit action

*Increment 2 · implements SCN-FR-05*

- **Goal.** Options are compared fairly on one basis, and the user gets exactly one recommendation or an honest, actionable no-fit.
- **Needs.** [SCN-05](#scn-05).
- **Build.** `compare.ts`, `eligibility.ts`, `rank.ts` and `nofit.ts` as in [Compare, ranking and no-fit](#compare-and-rank).
- **Rules.** Blocked options are never evaluated, ranked, recommended or chosen as closest; `withheld` when an eligible option is unpriced; deltas carry both operands.
- **Tests.**
  - **A§13.1 selector cases:** blocked first move, non-improvement, verified improvement, none; option reordering invariance; a write-bound primary never gets a read-replica fix.
  - **Policy:** a cheaper FEASIBLE option that violates a confirmed MUST predicate vs a more expensive FEASIBLE qualified one. The recommendation is the qualified one, and the cheaper one stays listed with its failed predicate (fixture `compare.policy.json`, authored by the oracle).
  - **All blocked:** returns `all_blocked` with null recommendation and no-fit.
  - **Two blocked swaps after a reload:** compared with the baseline, neither gets an input, a run, a rank or the closest-option slot, and the baseline is not duplicated. Under a newer requirement revision both are marked `stale`.
  - **S-NOSQL** returns `try_move apigw_to_alb` with an `effectPointer` linking both runs.
- **Done when.** All tests pass.

<a id="scn-10"></a>
#### SCN-10 · Compare view

*Increment 2 · implements SCN-FR-15*

- **Goal.** Users see options side by side with the outcome, Δ values linked to both runs, and blocked options explained.
- **Needs.** The scenario-set fixture, then [SCN-06](#scn-06) and [SCN-02](#scn-02).
- **Build.** The compare view as in [Scenario screens](#scenario-screens).
- **Rules.** Δ values from `comparison.deltas` only; the recommendation badge only on `comparison.recommendation`; the per-column mini canvas and "best value" stars are Later.
- **Tests.** S-NOSQL shows four options, all INFEASIBLE on budget, no recommendation badge, and the no-fit action "Try: replace API Gateway with ALB" linking to its effect; the policy fixture shows the qualified option recommended over the cheaper disqualified one; `all_blocked` shows the stated message with no closest option.
- **Done when.** The tests pass.

<a id="scn-11"></a>
#### SCN-11 · Scale and swap dialogs

*Increment 2 · implements SCN-FR-16*

- **Goal.** Users run scaling and swaps from a node or edge and apply a chosen option as one undoable version.
- **Needs.** [SCN-05](#scn-05), [SCN-02](#scn-02) (or fixtures); the editor's save path.
- **Build.** Scale and swap dialogs as in [Scenario screens](#scenario-screens).
- **Rules.** "Apply this option" only while the head and `view.basis` equal the set's basis; applied at the saved workload; the surge is never saved.
- **Tests.**
  - Scaling PostgreSQL at the 3× basis shows the same demand of 600 writes/s on the primary in every option, with ratios following each option's tier (1.20, 0.40 or 0.20 write-only on `sql.small`, `.medium` and `.large`), never 9×; vertical and hybrid show Δ cost and Δ sustainable RPS against the same `baseline` option.
  - Two tabs at different loads (1× and 3×) each get scaling results at their own load, and the requests carry `surge` only at 3×, with no `kind` and no `null` field.
  - Swaps RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker (edge `app__db`) and API Gateway → ALB produce side-by-side options; on B.4/B.6 (usage plans) the gateway swap is visible but blocked with its rule.
  - 1× → 3× → scale → swap → 1× returns to the original `inputHash` and basis ID.
- **Done when.** All tests pass.

<a id="scn-07"></a>
#### SCN-07 · Enumerator with branch and bound; G10

*Increment 3 · implements SCN-FR-07, SCN-FR-08*

- **Goal.** A declared space is searched exhaustively under the pinned policy, with every candidate visible and resumable checkpoints.
- **Needs.** [SCN-01](#scn-01), [SCN-05](#scn-05), [SCN-06](#scn-06).
- **Build.** `space/declare.ts`, `enumerate/enumerate.ts`, `bounds/*` and `alternatives/g10.ts` as in [Search](#search). The B4 and B10 runners in `tools/eval` are written alongside.
- **Rules.** Policy enforced while searching; prune strictly above the budget or incumbent, never on a tie; a missing price is never a bound; a stop is `INCOMPLETE`, never certified; until G9 exists, results are stored as `INCOMPLETE` with "certificate pending".
- **Tests** (on the pure summary; the stored-result labels above apply until G9).
  - S-B1001 returns `OPTIMAL` horizontal at 216,240,000 micro-USD ($216.24 displayed); the $200 budget returns `INFEASIBLE` with the limiting charge.
  - The I1 two-topology space (`i1_ingress`) returns `OPTIMAL` ALB-only at 946,140,879 micro-USD (sync path 35.45 ms).
  - The same space with a confirmed usage-plans MUST excludes ALB-only as `BLOCKED_REQUIREMENT`. Only the unchanged graph remains, and it fails the $1,500 budget, so the result is `INFEASIBLE` with the budget figure. ALB-only is never the answer.
  - **Interrupted B10-01.** Run with `maxEvaluations: 2`, so slice 1 stops after two sizings with cursor `{branchId: 'b', index: 2}`. Serialise the record to JSON and resume it in a **new worker thread** as slice 2. Slice 2 evaluates exactly positions 2 and 3, and the winner equals the uninterrupted run's. The covered ranges `[0, 2)` (slice 1) and `[2, 4)` (slice 2) are disjoint and tile the branch. A stop after one sizing gives cursor index 1, a different state.
  - **Retry within a slice.** Replaying the last checkpoint keeps the slice and its remainder, so total evaluations never exceed the uninterrupted run's.
  - Every candidate appears in the event stream with a reason code and a position.
- **Done when.** All tests pass.

<a id="scn-09"></a>
#### SCN-09 · Search records, `alternatives` jobs and Architect `continue`

*Increment 3 · implements SCN-FR-09*

- **Goal.** Search scopes, coverage and certificates are readable, and G10 and continuation jobs run without the LLM.
- **Needs.** [SCN-07](#scn-07); the job runner ([JOB-05](./08-jobs-events-and-tracing.md#job-05)). Related: [KNW-09](./10-knowledge-and-policy-checks.md#knw-09), [EDT-09](./04-canvas-editor-and-projects.md#edt-09), [ONB-03](./15-onboarding-and-templates.md#onb-03).
- **Build.** Routes and jobs as in [Search records, alternatives and continue jobs](#search-records-and-jobs).
- **Rules.** Records are project-scoped and immutable; `continue` runs under the scope's stored policy; `409 E_PROOF_STALE` on a digest or build mismatch; no LLM, no ledger rows.
- **Tests.**
  - A foreign project's scope or coverage → 404.
  - **Continuation on an unapplied draft:** interrupt a `from_proposal` search whose draft added a trait, and `continue` it; the job inherits `proposal_id` and the scope's policy, is accepted (no `E_PROOF_STALE`), and its result carries the draft's `proposedRequirement`.
  - A `continue` after the knowledge version or the build SHA changes → `409 E_PROOF_STALE`.
- **Done when.** The tests pass and the Architect scope views render real data.

<a id="scn-08"></a>
#### SCN-08 · Five failure tests and N+1

*Increment 4 · implements SCN-FR-11, SCN-FR-12*

- **Goal.** The five failure tests and an N+1 sweep run as ordinary evaluations on copies, never changing the design or the bill.
- **Needs.** The engine; the pinned basis ([SCN-02](#scn-02)).
- **Build.** As in [Failure tests and N+1](#failure-tests-and-n-plus-1):
  1. resolve the five closed overrides inside normal evaluation;
  2. build independent N+1 `EngineInput`s in stable order from the same pinned basis (the input builder that [SCN-12](#scn-12) uses).
- **Rules.** Demand plus surge applied once; provisioned and surviving capacity kept apart; incompatible targets rejected; never zero servers into Erlang C; survival judged by operational checks, not budget.
- **Tests** ([product cases 48–49](../INTEGRATION-AND-TESTING.md#product-cases)), on fresh copies at 1×:
  - lose one of four I1 tasks: three tasks serve 1,500 RPS at 66.67% load, but four remain billed;
  - cool Redis to 20%: PostgreSQL sees 840 operations/s (168%);
  - fail the primary: single-AZ fails; an equal Multi-AZ standby preserves writer capacity;
  - slow a 50 ms dependency: the dependency delay becomes 250 ms;
  - lose one of two zones: two I1 tasks remain (100% load) and the single-AZ primary is lost;
  - no automatic resizing;
  - N+1 at 1×: the task-loss row passes operational checks despite the existing budget failure; the database-loss row fails. At 3×, 3,000 RPS, never 9,000; no cumulative losses; a singleton, standby promotion and no eligible tiers (not a pass) behave as stated.
- **Done when.** All tests pass.

<a id="scn-12"></a>
#### SCN-12 · Failure controls and N+1

*Increment 4 · implements SCN-FR-17*

- **Goal.** Users run each failure test and the N+1 sweep from the scenario screens and reset to the original state.
- **Needs.** [SCN-08](#scn-08); the preview worker; [SCN-03](#scn-03).
- **Build.** Failure controls and the N+1 table as in [Scenario screens](#scenario-screens).
- **Rules.** Apply disabled on diagnostics; preview rows labelled; server verification with `doc` and `scenario`, never `versionId` plus `scenario`; budget kept separate from survival; missing or errored rows shown.
- **Tests** ([product case 49](../INTEGRATION-AND-TESTING.md#product-cases)): sweep I1 at 1× and 3×; select a row for server verification (worker and server hashes match for that row, not the baseline); an idle graph, an incompatible target (→ 422) and a version change before completion (stale replies dropped); Reset leaves the original hash, bill, graph and history unchanged and no fault changes paid capacity, project state or ranking.
- **Done when.** All tests pass.

<a id="scn-13"></a>
#### SCN-13 · G9 certificates; B4 and B10 against the oracle

*Increment 5 · implements SCN-FR-10, SCN-FR-18, SCN-FR-19*

- **Goal.** Architect results carry replayable proofs, and the optimizer matches the independent oracle.
- **Needs.** [SCN-07](#scn-07), [SCN-09](#scn-09); the oracle's B4 and B10 fixtures and brute force ([18 Evaluation and release](./18-evaluation-and-release.md#b4-b8-b10-fixtures)).
- **Build.**
  - `certificate/g9.ts` and imported-baseline verification as in [G9 certificates and the oracle suites](#certificates). Once certificates are stored, the "certificate pending" state from [SCN-07](#scn-07) ends.
  - Run the B4 runner (T-14) and the B10 runner (T-12, T-13) against the oracle and fix any difference.
- **Rules.** Architect Apply only with a stored certificate; T-14 counts only proved-infeasible cases; controls reported separately.
- **Tests.**
  - B10: the same minimum cost and winner as brute force on all 20 cases, with full coverage.
  - Forced interruption of B10-01 returns `INCOMPLETE` with no certificate and no auto-apply. The continuation slice reaches the uninterrupted result, and the certificate's covered ranges from both slices tile every position once.
  - B4: verdict, limiting component and figure correct on every proved-infeasible case; C-UNPRICED and C-TIE behave as specified and are reported separately.
  - An unknown price on a provably failing candidate does not block a proof; on a potentially feasible one it prevents both `OPTIMAL` and `INFEASIBLE`.
  - **Imported baselines** ([product cases 46–47](../INTEGRATION-AND-TESTING.md#product-cases)): re-import verified I1, run `improve` at 1× with `i1_ingress`: before 3,341,340,879 µUSD and 40.45 ms, after 946,140,879 µUSD and 35.45 ms; only the gateway and incident wiring change; PostgreSQL stays at 80%; cancel makes no version, Apply creates one, undo restores the original. Gateway-only dependencies, a locked node, a missing price, an incomplete search and a changed head block incompatible removals and offer no Apply.
- **Done when.** All tests pass.

<a id="build-status"></a>

### 3.5 Build status and recorded deviations

**Built:** [SCN-01](#scn-01) sizer, [SCN-04](#scn-04) surge, [SCN-02](#scn-02) routes and stored sets for all four kinds, [SCN-03](#scn-03) scenario bar, bottleneck banner and surge summary, [SCN-05](#scn-05) scaling and swaps, [SCN-06](#scn-06) compare, ranking and no-fit action, [SCN-07](#scn-07) search, bounds and G10, [SCN-08](#scn-08) five failure tests and the N+1 inputs, [SCN-09](#scn-09) search records, `alternatives` and `continue` jobs, [SCN-10](#scn-10) compare view, [SCN-11](#scn-11) scale and swap dialogs with apply and undo, [SCN-12](#scn-12) failure controls and the N+1 table, and [SCN-13](#scn-13) G9 certificates. The Playwright journeys `surge`, `options`, `failures` and `search` in `tests/e2e/` run S-I1 in Chromium against the built server.

| # | Deviation | Why |
|---|---|---|
| D1 | The preview client carries the chosen load through every edit instead of the bar calling `surgePreview`. While surged it also evaluates the design at 1×, which the save status compares with the server. | `surgePreview` has no burst duration, and an edit made during a surge must keep the load |
| D2 | The bar shows the load ("At 3× sustained") without a version number. | Versions have no number |
| D3 | The banner's "Fix…" menu offers Scale and Swap; its Architect action waits for module 13, and so does the compare view's report button. | Neither exists yet |
| D4 | The PDF export is refused above 1×, and an image export states the load. | A report must show the saved workload |
| D5 | A verified no-fit move is stored as one more option, `next` (kind `next_action`). It is never eligible, ranked or recommended. `effectPointer` is `/comparison/deltas/<index>`, the change against the closest option. | The effect must link two stored runs, and a set can only link the runs of its options |
| D6 | `requiresMultiRowTransactions` cannot block a swap: no design or requirement records it, so the DynamoDB option carries a note instead. | A block needs evidence |
| D7 | `swapped_sized` resizes only new, changed or overloaded components. It frees the rest only when a throughput or latency check still fails, and a note lists what else changed. | Like-for-like sizing must not credit the swap with savings from unrelated components |
| D8 | The policy fixture is `core/domain/fixtures/api/scenario-set.compare-policy.json`, computed by the engine rather than by the oracle. | Fixtures are found by their schema name; its winner follows from the high-availability rule alone |
| D9 | Scale, swap and compare share one dialog and one table, and a difference is shown only where the stored comparison has one. The design on the canvas is always named "As built"; an option that ends in the same design as an earlier one says so, and one that would change nothing has no Apply. | The three show the same figures for the same kind of option |
| D10 | A failure test runs in the preview client like a surge (D1), so the whole editor shows it, at the load on screen. It is never saved, it ends when an edit removes its target, and the PDF export is refused while it runs. The N+1 table is a dialog beside it, computed in the browser; a row's figures link to their derivation once the server has verified that row. | One place holds what the editor is showing, and only a stored run has a derivation to link to |
| D11 | `add_cdn` is reported as unavailable, and a cache's replicas per shard are never searched. | The CDN needs traffic shares no design records, and `SizingValues` has no field for the replicas |
| D12 | Bounds may settle a run of positions in one row: a row without a `resultHash` covers the positions up to the next row, or to the end of its branch. An excluded topology is one row for the whole branch. | A default space holds about 35,000 positions, and one stored row for each would add nothing |
| D13 | When nothing is feasible, the limiting figures come from the design closest to feasible in the whole space, evaluated after the search. The budget figure names the component with the largest charge. | Pruned designs are never evaluated, and the answer must not depend on the order of the search |
| D14 | A design that breaks a requirement whatever its load is ruled out without an evaluation, as a `BLOCKED_REQUIREMENT` row without a `resultHash`. G9 checks each of those positions again. | With a confirmed requirement the 256 evaluations went on cheap designs that it forbids, and the search never finished |
| D15 | A job searches one scope, and its result `id` is the coverage record's. The search runs as one pool task that sends its rows in chunks and waits until each is stored. | Preparing a large space takes seconds, so it is done once; one transaction per chunk keeps rows, runs, progress and allowance together |
| D16 | G9 reads the rows of the job and of those it continues, never those of another continuation of the same search. It rechecks every bound, duplicate and forbidden design, not only the winner. | The same unfinished search may be continued twice, and a proof must not rest on the search's own account |
| D17 | Submission pins the basis; the runner evaluates it and pins the baseline run. | A request never waits for the engine |
| D18 | A continued Architect search that proves a strictly better design saves the proposal itself; an `alternatives` job only reports. | `continue` has no pipeline of module 13 to do it |
| D19 | An unfinished search with nothing left to visit (a missing price, a refused proof) cannot be continued: `422 E_VALIDATION`. | Its continuation could only repeat the same answer |
| D20 | When no size of a component carries its load, `sizeAll` leaves the least overloaded tier with the fewest replicas that come as close, whatever it costs. The cheaper tier is not kept for being within the budget. | It used to leave the cheapest tier, so a database that needed `sql.large` was shown at 480% on `sql.small`. CONTRACTS §3.5 asks for the closest configuration |
| D21 | A cache is sized after the queue worker that writes to the store behind it, and `limiting` names only what the returned design still overloads. | Each write clears a cache entry (A§8.5), so the worker's size changes the cache's load. The flash sale was reported as having no solution for its cache although the returned size carried it |
| D22 | **No price for speed out of reach** (2026-12-26, errata). `improve` keeps every size it tries; when the last one still misses the latency target and carries the load, `worthwhile` returns the cheapest within 5% of its latency (`AS_FAST`, proposed). An overload keeps the closest size (D20), so the two rules never meet | Waiting for an outside provider bought 24 servers that saved 16 ms |
| D23 | **The backlog counts** (2026-12-26, errata). `backlogRho` (`core/optimizer/src/sizer/backlog.ts`) is how far a worker is behind its buffers: arrivals ÷ drain rate, or during a burst the oldest message ÷ the asynchronous target. Scaling (`nodeSizer`) takes the larger of it and the worker's own load. `sizeAll` uses it for the readers of a stream that has several, which it left at one copy before | A buffer hands a worker no more than it takes, so one that was six times too small looked 95% busy |

## 4. Testing

- **Owns:** T-12 (feasible design found on B10), T-13 (exact cost and winner with certificates; no false certificate on interruption), T-14 (INFEASIBLE verdicts on the 6 proved-infeasible B4 cases; C-UNPRICED and C-TIE reported separately).
- **Contract checks:** check 10 (scenario persistence) and check 8 (the move registry).
- **Unit tests:** S-B1001, S-I1, S-NOSQL, `compare.policy.json`, the scaling-at-3× demand and ratio checks, the selector cases of A§13.1.
- **Property tests:** option reordering invariance; byte-identical canonical JSON on repeat calls; resume never revisits a covered position.
- **Product cases:** 4 and 9 (gateway swap and unknown prices), 46–47 (import and optimise), 48–49 (failure tests and N+1) in [product cases](../INTEGRATION-AND-TESTING.md#product-cases).
- **Shared:** engine cross-runtime hashes with [03 Calculation engine](./03-calculation-engine.md); Architect journeys with [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Correctness | Pure, deterministic functions; byte-identical output; no IDs or clock | [§2.4](#surge), [SCN-04](#scn-04) |
| Proof soundness | No certificate for interrupted, unpriced or uncovered searches; Apply only with a stored certificate | [§2.8](#search), [SCN-13](#scn-13) |
| Policy | Requirements enforced while sizing and searching; blocked options never ranked or closest | [§2.3](#sizer), [§2.6](#compare-and-rank) |
| Data safety | Scenarios never change the base version; Apply guarded by head and basis; failure tests never change paid capacity | [§2.12](#scenario-screens) |
| Limits | Scenario sets limited per user (`limits.scenarioConcurrencyPerUser`, `503 E_BUSY`); Architect search time bounded | [§1.5](#15-configuration) |
| Performance | Heavy work in the compute pool; candidates streamed | SCN-NFR-07 |
| Security | Scenario sets and search records by project; foreign scope → 404 | [SCN-02](#scn-02), [SCN-09](#scn-09) |
| Staleness | `409 E_PROOF_STALE` on changed digests or build; stale blocked options flagged | [§2.9](#search-records-and-jobs) |
| Honesty | Never relabel as-built feasible; "verdict pending certificate" until G9; "n/a" with reason for null deltas | [§2.3](#sizer), [§2.8](#search) |
| Accessibility | Health as colour, icon and text on the banner and compare rows | [SCN-03](#scn-03) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not decisions**. Each needs approval and, if accepted, a change to this guide.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Close the duplicate bottleneck-banner proposal.** [SCN-03](#scn-03) already builds the bottleneck banner and "Breaks at"; withdraw the results module's proposal to add a separate RES-07 for it. Also settle the file location: the results guide's code layout lists `features/results/BottleneckBanner.tsx`, while this module owns `features/scenarios/`. Add a concrete test value to SCN-03, for example "Breaks at 1,187.5 RPS, limited by PostgreSQL (cpu)" on S-I1 (95% ÷ 80% × 1,000 RPS), once the engine's ceiling definition confirms the threshold. | Avoids building the banner twice and gives SCN-03 an exact expected value. | Small |
| **P-2** | **Set a default for `limits.maxEvaluations` per slice** and make it a platform setting (UR-3), alongside `simulation.architectSearchSec`. CONTRACTS types it as `number` but no document gives a value. | The work cap decides when a search stops and continues; it needs a default and bounds. | Small |
| **P-3** | **Offer the results module's "Fix this bottleneck" chips from scaling.** Back the chips ("+1 replica → 68%, +$72/mo") with a small call to `scaling()` for the selected Critical node, reusing the stored set, and route a click through the scale dialog's guarded apply. | The brief scores low-cost fixes; this reuses deterministic code already planned here. | Medium |
| **P-4** | **Show S up front in the Architect view.** Display the declared switches, locks, omitted sites and position count before the search starts, then fill coverage as positions settle. | Makes "proved over this space" concrete for judges; the data already exists in `DeclaredSpace`. | Small |
