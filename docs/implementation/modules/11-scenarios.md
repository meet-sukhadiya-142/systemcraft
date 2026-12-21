# 11 · Scenarios and optimisation (SCN)

> **Module guide** · owner **E1**; **E4** reviews engine-adjacent PRs as the oracle author · area: Modelling · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> One-click what-ifs and the deterministic search behind the Architect: surge, scaling, swaps, compare and rank, failure tests and N+1, the sizer, the enumerator and its certificates, and the screens that show them.

## 1. Scope

| | |
|---|---|
| **Owns** | `core/scenarios`, `core/optimizer` (sizer, moves, enumerator, bounds, G9 certificates, G10 alternatives), the shared `apigw_to_alb` predicate, scenario and search-record routes, `alternatives` and `continue` jobs; in the web app, the scenario bar, bottleneck banner, scale and swap dialogs, compare view and failure controls |
| **Paths** | `core/scenarios/**`, `core/optimizer/**`, `core/knowledge/src/predicates/apigw-to-alb.ts` (with [Knowledge](./06-knowledge.md)), `backend/src/modules/scenarios/**` (basis, scenario sets, searches), `database/src/schema/scenarios.ts`, `frontend/src/features/scenarios/**` (scenario bar, compare) |
| **Not here** | The engine itself ([Engine](./03-engine.md)); the Architect's LLM agent and its explanation ([AI decisions](./13-ai-decisions.md)); the job runner ([Jobs](./08-jobs.md)) |
| **Design authority** | A§9 (all), A§9.8 sizer, A§10.8 search and certificates, A§2.7; CONTRACTS §3.4, §3.5, §5.7, §5.12, §8 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `sizeAll` (always with `asBuilt`), `applyMove`, `declareSpace`, `enumerate` with `ContinuationRecord` resume | CONTRACTS §3.5, §8 | AI assistant (draft sizing), AI decisions (Architect), Onboarding (sized seeds) |
| `surge`, `scaling`, `swap`, `compare` as pure `ScenarioComputation` | CONTRACTS §3.4, §8 | Scenario routes, AI assistant (Advisor tools), AI decisions (report) |
| Scenario routes and persisted `ScenarioSet`; search scopes, coverage and certificates | CONTRACTS §5.7, §5.12 | Web scenario and compare views, AI decisions UI |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `evaluate` and results | [Engine](./03-engine.md) | CONTRACTS §8 | I1 surge fixtures (`scenario-computation.surge.i1.json`, `scenario-set.surge.i1.json`) |
| `evaluatePredicate`, `PolicyContext` | [Knowledge](./06-knowledge.md) | CONTRACTS §3.6, §8 | A stub `evaluatePredicate` returning `pass` for every predicate except the `apigw_to_alb` one owned here |
| B4 and B10 fixtures, brute force | [Evaluation](./15-evaluation.md) | `tools/eval` | Unit tests on the I1 and B10-01 hand checks (A§9.8.1) |

## 3. Working independently

- Pure functions first, routes second, screens third: each is its own PR, and the screens are built against the committed scenario-set fixture, so the UI slices never wait for the functions.
- A new move or swap is one PR touching the move library, its tests and contract check 8's registry.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [SCN-01](#scn-01) | Sizer `sizeAll` | E1 | 3 h | D3 | planned | E1-D3-04 |
| [SCN-02](#scn-02) | Scenario routes | E4 | 0.5 h | D3 | planned | part of E4-D3-04 |
| [SCN-03](#scn-03) | Scenario bar, bottleneck banner and "Breaks at" | E2 | 2 h | D3 | planned | E2-D3-03 |
| [SCN-04](#scn-04) | Surge scenario with survival sizing | E1 | 2 h | D4 | planned | E1-D4-01 |
| [SCN-05](#scn-05) | Scaling and four manual swaps, including `apigw_to_alb` | E1 | 2 h | D4 | planned | E1-D4-02 |
| [SCN-06](#scn-06) | Compare, ranking and no-fit action | E1 | 1.5 h | D4 | planned | E1-D4-03 |
| [SCN-07](#scn-07) | Enumerator with branch and bound; G10 | E1 | 2.5 h | D4 | planned | E1-D4-04 |
| [SCN-08](#scn-08) | Five failure tests and N+1 | E1 | 1.5 h | D4 | planned | E1-D4-06 |
| [SCN-09](#scn-09) | Search records, `alternatives` jobs and Architect `continue` | E4 | 0.5 h | D4 | planned | part of E4-D4-03 |
| [SCN-10](#scn-10) | Compare view | E2 | 2 h | D4 | planned | E2-D4-01 |
| [SCN-11](#scn-11) | Scale and swap dialogs | E2 | 2 h | D4 | planned | E2-D4-02 |
| [SCN-12](#scn-12) | Failure controls and N+1 | E2 | 1 h | D4 | planned | E2-D4-06 |
| [SCN-13](#scn-13) | G9 certificates; B4 and B10 against the oracle | E1 | 2.5 h | D5 12:30 | planned | E1-D5A-01 |

## 5. Tests and thresholds

- **Owns:** T-12 (feasible design found on B10), T-13 (exact cost and winner with certificates; no false certificate on interruption), T-14 (INFEASIBLE verdicts on B4).
- Contract check 10 (scenario persistence) and the check 8 move registry.

## 6. Reference

<a id="code-layout"></a>
### Code layout

Scenario functions, the optimizer and the one shared ALB eligibility predicate, which lives in `knowledge` but is authored here.

```text
core/scenarios/src/       surge.ts, scaling.ts, swap.ts (type, queueWorker), compare.ts, eligibility.ts (PolicyContext), rank.ts,
                          nofit.ts (A§9.7.1); failure diagnostics reuse EngineInput and evaluate (no IDs, no clock)
core/optimizer/src/       moves/<moveId>.ts (incl. apigw_to_alb.ts), apply-move.ts (new edges via edgeId()), sizer/size-all.ts,
                          space/declare.ts (presets i1_ingress, b10_01), enumerate/enumerate.ts (policy-aware, resumable),
                          bounds/{capacity,latency,cost}.ts, certificate/g9.ts, alternatives/g10.ts
core/knowledge/src/predicates/apigw-to-alb.ts       the one shared ALB eligibility predicate (you author it, E4 reviews; pure)
```

## 7. Slice specifications

<a id="scn-01"></a>
<a id="e1-d3-04"></a>
### SCN-01 · Sizer `sizeAll` (3 h)

*Was E1-D3-04 · assignee E1 · due D3*

- **What.** `optimizer/sizer/size-all.ts` per A§9.8, used by survival sizing, swaps, drafts and the Architect.
- **Business logic.**
  1. Freeze: keep the baseline; generate the finite choice set per node (tiers × counts within catalog ranges, partitions, units, consumers) under locks; thresholds from §8.7–§8.10; survival sizing ignores the budget (`enforceBudget: false`), the Architect enforces it. The pinned `PolicyContext` filters ineligible choices **while** sizing (a cheaper choice that breaks a MUST/MUST NOT predicate is never selected).
  2. Fast feasible candidate: for nodes whose load is independent of other sizing, compute the minimum sufficient count per tier and price each; try the cheapest combination; on a slow path try free improvements, then latency saved per added micro-dollar; re-evaluate every complete configuration with `evaluate()`.
  3. Exact fast path: when costs are additive and independent minima use valid lower bounds, their sum is a cost floor; a full engine pass meeting all constraints at that floor proves `OPTIMAL` (coverage complete).
  4. Otherwise return `FEASIBLE_CANDIDATE` with `coverage: 'partial'` (the coupled search lands in the enumerator on D4), `NO_SOLUTION` only with complete coverage, `UNPRICED` when a needed rate is missing.
  5. **Always return a valid `asBuilt`** ([CONTRACTS.md](../CONTRACTS.md) §3.5): the best feasible configuration if one exists, otherwise the closest configuration in S (fewest failed checks, then smallest normalised violation, then cost) with its `failed` checks. It is never relabelled feasible.
     - **Why:** a 10,000 RPS gateway quota cannot be fixed by replica counts (B.3 at 11,180 RPS, B.5 at 25,000 RPS). Drafts and seeds therefore always have an editable document to save, and the structural fix (`apigw_to_alb`) is offered separately.
- **Tests.**
  - S-B1001 (target 1,000 RPS, 25 ms, $300), over a complete 4-configuration space, compares integers. The four pool costs are chart price × count: 144,160,000 (2 × `compute.medium`), **216,240,000** (3 × `compute.medium`), 288,320,000 (2 × `compute.large`) and 432,480,000 (3 × `compute.large`) micro-USD.
  - The result is `OPTIMAL` 3 × `compute.medium` at 216,240,000 (23.20 ms).
  - At 21 ms only vertical passes (20.35 ms). At 20 ms nothing passes: `NO_SOLUTION` limited by latency, because the chart's 20 ms is a floor.
  - At $200 → `NO_SOLUTION` limited by the 216,240,000 minimum sufficient charge, with `asBuilt` = 3 × `compute.medium` and a failed budget check.
  - B.3 at peak: `NO_SOLUTION` with a valid `asBuilt` failing gateway throughput.

<a id="scn-02"></a>
### SCN-02 · Scenario routes (0.5 h)

*Split from E4-D3-04 (the rest: [ONB-02](./14-onboarding.md#onb-02), [KNW-04](./06-knowledge.md#knw-04)) · assignee E4 · due D3*

- **Scenario routes.** [CONTRACTS.md](../CONTRACTS.md) §5.7: surge, scaling, swap, compare and `GET /api/scenarios/:id`. Each route:
  1. resolves the `BasisRequest` into a stored `ScenarioBasis` (`backend/src/modules/scenarios/basis.ts`);
  2. builds the `PolicyContext`;
  3. runs E1's pure function in the pool;
  4. stores each option's run deduplicated by input hash;
  5. assigns `scenarioSetId` and the run IDs and resolves delta operands in **one** transaction;
  6. persists the **complete** set: basis, patches, blocked options, sizing outcomes, surge details and comparison.

  Build against E3's I1 surge fixtures on D3, and switch to E1's functions when [SCN-04](#scn-04) merges. The D4 failure controls use the existing `POST /api/engine/runs` document form (§5.6), not another route, job kind or scenario set.
- **Acceptance.**
  - The surge route returns the fixture set shape, and the base version is unchanged afterwards.

<a id="scn-03"></a>
<a id="e2-d3-03"></a>
### SCN-03 · Scenario bar, bottleneck banner and "Breaks at" (2 h)

*Was E2-D3-03 · assignee E2 · due D3*

- **Policy checks.** Show existing G4 coverage and G5 checklist findings together. Distinguish mandatory gaps from advisory findings, including “No confirmed requirements” when coverage is absent. Do not calculate a grade.
- **What.**
  - **`ScenarioBar`:** 1×, 3×, 5× and custom chips plus a sustained/burst toggle.
    - A click runs `surgePreview` in the worker immediately, with the chip's `mode` and, for burst, its `durationSec`, exactly as the surge request sends them.
    - It then flushes autosave ([Editor: state and data flow](./04-editor.md#state-and-data-flow) step 6) and calls `POST /api/scenarios/surge` with `basis: {versionId: head}` (1×) for the canonical set.
    - It sets `view.basis.{multiplier, mode, durationSec}` to the chosen chip, so every later scale, swap and compare request runs at that load. The bar always shows the current basis, e.g. "Basis: v12 · 3× sustained".
  - **New bottlenecks** pulse.
  - **`SurgeSummary`** card: cost to survive (monthly and window, with the coverage label `found` / `best found` / `not found` / `unavailable`), structural limits and "Breaks at".
  - **`BottleneckBanner`:** the top 3 nodes by utilisation with binding dimension and a "Fix…" menu (Scale, Swap, Ask the Architect), and "Breaks at N RPS, limited by <node> (<dimension>)" with the system ceiling.
- **Acceptance.** S-I1 1× → 3× → 5× → 1× shows App and PostgreSQL as new bottlenecks at 3× and restores the baseline and its `inputHash` at 1×.

<a id="scn-04"></a>
<a id="e1-d4-01"></a>
### SCN-04 · Surge scenario with survival sizing (2 h)

*Was E1-D4-01 · assignee E1 · due D4*

- **What.** `scenarios/surge.ts` per A§9.1: `surge(basis, spec, bundles, policy): ScenarioComputation` ([CONTRACTS.md](../CONTRACTS.md) §3.4).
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

<a id="scn-05"></a>
<a id="e1-d4-02"></a>
### SCN-05 · Scaling and four manual swaps, including `apigw_to_alb` (2 h)

*Was E1-D4-02 · assignee E1 · due D4*

Limit the manual menu to the three brief swaps and gateway → ALB. REST → HTTP and ALB → NLB shortcuts are deferred; keep existing optimiser predicates and moves. This frees 1 h for [SCN-08](#e1-d4-06).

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
  - **`apigw_to_alb`.** One shared eligibility predicate (`core/knowledge/src/predicates/apigw-to-alb.ts`) and one rewrite (`optimizer/moves/apigw_to_alb.ts`, used through `applyMove`). Both are shared by the swap dialog, COST-08, the no-fit selector and the Architect.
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

<a id="scn-06"></a>
<a id="e1-d4-03"></a>
### SCN-06 · Compare, ranking and no-fit action (1.5 h)

*Was E1-D4-03 · assignee E1 · due D4*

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
- **Sensitivity.** Return `{kind: 'none', reason: 'No verified break-even'}` where applicable. Report binding margins from the runs. Defer crossover search, freeing 0.5 h for [SCN-08](#scn-08). COST-04/06 still compare priced alternatives.
- **Deltas** carry both operands. Zero denominators give `null`.
- **Tests.**
  - **A§13.1 selector cases:** blocked first move, non-improvement, verified improvement, none; option reordering invariance; a write-bound primary never gets a read-replica fix.
  - **Policy:** a cheaper FEASIBLE option that violates a confirmed MUST predicate vs a more expensive FEASIBLE qualified one. The recommendation is the qualified one, and the cheaper one stays listed with its failed predicate (fixture `compare.policy.json`, oracle E4).
  - **All blocked:** returns `all_blocked` with null recommendation and no-fit.
  - **Two blocked swaps after a reload:** compare them with the baseline. Neither gets an input, a run, a rank or the closest-option slot, and the baseline is not duplicated. Under a newer requirement revision both are marked `stale`.
  - **S-NOSQL** returns `try_move apigw_to_alb` with an `effectPointer` linking both runs.

<a id="scn-07"></a>
<a id="e1-d4-04"></a>
### SCN-07 · Enumerator with branch and bound; G10 (2.5 h)

*Was E1-D4-04 · assignee E1 · due D4*

- **What.** `space/declare.ts`, `enumerate/enumerate.ts`, `bounds/*` and `alternatives/g10.ts` per A§10.8: `declareSpace(baseline, request, bundles, policy): DeclaredSpace` (no `scopeId`: the server's `declareScope` port assigns it) and `enumerate(input, space, bundles, policy, resume?: ContinuationRecord): Generator<SearchEvent, SearchSummary, EnumerateControl | undefined>`, a pure synchronous generator that the server's `search` port runs in the pool ([CONTRACTS.md](../CONTRACTS.md) §3.5, §8).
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
- **Day 4 status (C4.5 is provisional).** Today the enumerator reports `complete` coverage from its own branch accounting, but without G9 there is no certificate. The server therefore stores the result as `INCOMPLETE` with the reason "certificate pending" and the best verified candidate. The UI shows that candidate and "coverage complete — verdict pending certificate", never an `OPTIMAL` or `INFEASIBLE` label (finding 30), and offers no Architect Apply. That changes when G9 verifies the certificate on D5A ([SCN-13](#e1-d5a-01)).
- **Tests** (on the pure summary; the labels above apply to the stored result until G9).
  - S-B1001 returns `OPTIMAL` horizontal at 216,240,000 micro-USD ($216.24 displayed); the $200 budget returns `INFEASIBLE` with the limiting charge.
  - The I1 two-topology space (`i1_ingress`) returns `OPTIMAL` ALB-only at 946,140,879 micro-USD (sync path 35.45 ms).
  - The same space with a confirmed usage-plans MUST excludes ALB-only as `BLOCKED_REQUIREMENT`. Only the unchanged graph remains, and it fails the $1,500 budget, so the result is `INFEASIBLE` with the budget figure. ALB-only is never the answer.
  - **Interrupted B10-01.** Run with `maxEvaluations: 2`, so slice 1 stops after two sizings with cursor `{branchId: 'b', index: 2}`. Serialise the record to JSON and resume it in a **new worker thread** as slice 2. Slice 2 evaluates exactly positions 2 and 3, and the winner equals the uninterrupted run's. The covered ranges `[0, 2)` (slice 1) and `[2, 4)` (slice 2) are disjoint and tile the branch. A stop after one sizing gives cursor index 1, a different state.
  - **Retry within a slice.** Replaying the last checkpoint keeps the slice and its remainder, so the total evaluations never exceed the uninterrupted run's.
  - Every candidate appears in the event stream with a reason code and a position.

<a id="scn-08"></a>
<a id="e1-d4-06"></a>
### SCN-08 · Five failure tests and N+1 (1.5 h)

*Was E1-D4-06 · assignee E1 · due D4*

- **45 min:** resolve the [five closed overrides](../../ARCHITECTURE.md#failure-tests) inside normal evaluation: one serving instance lost, cold cache, primary failure, slower dependency or zone loss. Apply the saved demand plus any selected surge once. Keep provisioned quantities separate from surviving capacity. Reject incompatible targets. Never feed zero servers into Erlang C.
- **15 min:** enumerate eligible loaded pools and primary IDs in stable order. Return independent `EngineInput`s from the same pinned basis for the worker to evaluate one at a time. Use existing operational checks, not the budget or a new score, to report survival.
- **30 min:** run [cases 48–49](../INTEGRATION-AND-TESTING.md#product-cases) with E2, including a singleton, standby promotion, no eligible tiers, stale input and the original hash after reset. Hand off the input builder before the UI check at C4.7.

<a id="scn-09"></a>
### SCN-09 · Search records, `alternatives` jobs and Architect `continue` (0.5 h)

*Split from E4-D4-03 (the rest: [JOB-05](./08-jobs.md#job-05), [EDT-09](./04-editor.md#edt-09), [ONB-03](./14-onboarding.md#onb-03), [KNW-09](./06-knowledge.md#knw-09)) · assignee E4 · due D4*

- **What.**
  - **Search records.** `GET /api/search/scopes/:id`, `/coverage/:id` and `/certificates/:id` (CONTRACTS §5.12), project-scoped and immutable.
  - **`alternatives` jobs and Architect `continue`.** On the `jobs.alt` queue: enumerator only, through the `search` port in the pool. The G10 result (verified alternative, cost gap, coverage status) is stored in `result` and `search`. A `continue` job inherits the resumed job's pins and proposal reference and runs under its scope's stored `policy` (errata 2026-12-19). It loads the INCOMPLETE job's `CoverageRecord.continuation`, checks that the stored policy still hashes to its `policyDigest`, that the scope, space digest and versions match, and that the running `build.sha` equals the scope's `buildSha` (`409 E_PROOF_STALE` otherwise; a project change since then is caught at apply), and runs the next slice with a fresh evaluation allowance (CONTRACTS §3.5). A continued `from_proposal` search carries that proposal's `proposedRequirement` into its result, as the first slice would have. No LLM, no ledger rows.
- **Tests.**
  - A foreign project's scope or coverage → 404.
  - **Continuation on an unapplied draft** (errata 2026-12-19): interrupt a `from_proposal` search whose draft added a trait, and `continue` it; the job inherits `proposal_id` and the scope's policy, is accepted (no `E_PROOF_STALE`), and its result carries the draft's `proposedRequirement`. A `continue` after the knowledge version or the build SHA changes → `409 E_PROOF_STALE`.
- **Acceptance.** E2's Architect scope views render real data.

<a id="scn-10"></a>
<a id="e2-d4-01"></a>
### SCN-10 · Compare view (2 h)

*Was E2-D4-01 · assignee E2 · due D4*

- **What.** Up to 4 columns from a scenario set or saved versions: `POST /api/scenarios/compare {projectId, target: toBasisRequest(view.basis), options}`. The target is always explicit, and the view header shows it ("Compared at v12 · 3× sustained").
- **Rows:**
  - verdict per check and regime;
  - monthly cost and Δ; node and system ceilings and Δ; binding bottleneck;
  - slowest sync latency and hit-weighted mean; maximum utilisation.
- **Time trade:** show qualitative differences in the cited report, not twice. Move 0.5 h to [SCN-12](#scn-12).
- **Traded for Day 5 capacity** (finding 31): the per-column mini canvas and the "best value" stars move to P1; the outcome card and Δ links stay P0.
- **Outcome rendering** by `comparison.outcome`:
  - `recommended` → badge **only** `comparison.recommendation`;
  - `no_fit` → the no-fit card with "Try …" as a comparison link;
  - `withheld` → the reason and missing prices;
  - `all_blocked` → "Every option is blocked by your confirmed requirements", with each option's failed predicates and no closest option.
- **Blocked options** stay in the table, greyed, with their failed predicates and the attempted target. A blocked option is never ranked, recommended or shown as closest; when it is `stale` (blocked under an older requirement revision) the cell offers "Re-run this swap under the current requirements".
- **Report.** One-click "Generate decision report" (`POST /api/jobs {kind: 'report', input: {kind: 'report', scenarioSetId}}`).
- **Rules.** Δ values come from `comparison.deltas`, never computed in the UI. Each Δ links to both operand runs. `value: null` shows "n/a" with the reason.
- **Acceptance.** S-NOSQL shows four options, all INFEASIBLE on budget, no recommendation badge, and the no-fit action "Try: replace API Gateway with ALB" linking to its effect.

<a id="scn-11"></a>
<a id="e2-d4-02"></a>
### SCN-11 · Scale and swap dialogs (2 h)

*Was E2-D4-02 · assignee E2 · due D4*

- **Scale dialog.**
  - **Request:** `POST /api/scenarios/scaling {projectId, basis: toBasisRequest(view.basis), nodeId}`.
  - **Options:** baseline ("As built") / vertical / horizontal / hybrid at the basis load, each with Δ monthly cost and Δ sustainable entry RPS against the baseline option, step size, limiting dimension, next bottleneck and notes ("cannot fix: writes are bound to the primary").
  - **"Apply this option"** is enabled only while the head and `view.basis` still equal the scenario set's basis (finding 16); otherwise it says "Computed at 1× on v12: recompute at your current view". When enabled, it flushes autosave, builds the option's document from the basis version's doc + `patch` (`applyMove` and the sizing choices from `optimizer`, the same pure functions the server used) and saves it as a new user version (one undo step). The workload stays the saved one: a dialog note says "Applied at your saved workload; the 3× surge is a scenario and is not saved".
- **Swap dialog.**
  - **Targets:** use the four scheduled manual targets from `catalog.swapMatrix` ([SCN-05](#scn-05)). `queueWorker` is for a selected sync **edge**, sent as `{edgeId: <that edge's ID>, target: 'queueWorker'}`. Blocked targets stay visible, greyed, with the blocking rule and a card link.
  - **Running it:** choosing a target runs `POST /api/scenarios/swap {projectId, basis, target}` and opens the side-by-side compare.
- **Acceptance.**
  - C4.2 and C4.3 in [ROADMAP.md](../ROADMAP.md).
  - **Basis tests** (finding 09):
    - two tabs at different loads (1× and 3×) each get scaling results at their own load, and the requests carry `surge` only at 3×, with no `kind` and no `null` field;
    - at 3× every option shows the same demand of 600 writes/s on the primary, while the ratio follows each option's tier (1.20, 0.40 or 0.20 write-only on `sql.small`, `.medium` and `.large`), never 9×;
    - 1× → 3× → scale → swap → 1× returns to the original `inputHash` and basis ID.

<a id="scn-12"></a>
<a id="e2-d4-06"></a>
### SCN-12 · Failure controls and N+1 (1 h)

*Was E2-D4-06 · assignee E2 · due D4*

- **30 min:** reuse the scenario selector, dock and metric rows. Offer the five [failure tests](../../ARCHITECTURE.md#failure-tests) with target compatibility and a Reset action. Show the active load and before/after evidence. Disable Apply on diagnostics.
- **15 min:** use E1's independent N+1 inputs with the existing worker `evaluate`, serially. Label preview rows. Verify a selected row using `POST /api/engine/runs` with `doc` and `scenario`, never `versionId` plus `scenario`. Keep budget separate from survival and show missing or errored rows explicitly.
- **15 min:** exercise C4.7 with E1. Switching version or workload invalidates the sweep; Reset restores the original hash without a save. See [cases 48–49](../INTEGRATION-AND-TESTING.md#product-cases).

<a id="scn-13"></a>
<a id="e1-d5a-01"></a>
### SCN-13 · G9 certificates; B4 and B10 against the oracle (2.5 h)

*Was E1-D5A-01 · assignee E1 · due D5 12:30*

- **Imported baselines (A§10.8.1).** Run the original alongside the candidate. Apply only moves whose preconditions, original contract and locks can be verified. Locking an ingress variant also prohibits deleting it. Verify the I1 ingress-only delta and the negative cases in [46–47](../INTEGRATION-AND-TESTING.md#product-cases).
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
