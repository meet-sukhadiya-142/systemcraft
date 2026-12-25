# 18 · Evaluation and release (EVR)

> **In one line:** the independent proof that everything works, and the release that ships it. It holds the engine oracle and golden cases, the B4, B5, B8 and B10 datasets, the evaluation harness and release gates, the judge-path and performance measurements, rehearsals, the eval report, the one-page note and the submission.
>
> Area: Quality · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** the AI evaluation harness (`pnpm eval ai` / `pnpm eval report`, the eval server script and the development case set) is built and has run against a live model; the release-gate suites of §2.6 are not yet wired. See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

The judges score engine accuracy (30%) and AI decision intelligence (30%), and a claim is only worth what its evidence shows. This module produces that evidence independently of the code it checks: expected engine values computed from the specification rather than from engine output, labelled datasets frozen before any tuning, and one harness that runs every suite, applies the release gates and generates the eval report with exactly one release status. It also owns the release itself: the frozen image, rehearsals, recordings, backups and the submission. It serves the "engineering and demo" score area and the brief's good-to-have traceability.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| `tools/eval`: golden, B4, B5, B8, B10 datasets; suites; statistics; report | Each module's own unit, property and feature end-to-end tests (they ship with that module's slices) |
| The oracle spreadsheet and its log (`ORACLE-LOG.md`) | The engine code under test ([03 Calculation engine](./03-calculation-engine.md)) |
| `pnpm eval run --suite all` and the release gates | The optimizer runners for B4 and B10 ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| The judge-path end-to-end suite (`tests/e2e/judge-path*.spec.ts`) | T-22 and T-23 checks' implementation inside the pipelines ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)); this module runs them |
| Performance and accessibility measurement (`tests/e2e/perf/`) | The data check runner ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)); this module wraps it |
| T-06 reconciliation, spend reconciliation for the report | The budget ledger and live trials ([09 AI gateway and providers](./09-ai-gateway-and-providers.md), [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Rehearsals, eval report, one-page note, recordings, backups, submission | Deployment, promotion, cutover and dumps tooling ([01 Platform and operations](./01-platform-and-operations.md)) |
| `docs/systemcraft-architecture-note.pdf` (printed from `docs/index.html#note`) and `evidence/` (local only, never committed) | Reference page generation code (`tools/docs-gen`, [02 Component catalog and pricing](./02-component-catalog-and-pricing.md)); this module regenerates it for release |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| EVR-FR-01 | Provide golden cases B9-01–25 with expected values computed from ARCHITECTURE §8 without reading engine code or output, exported as JSON and run by `pnpm test:golden` | Must | ARCHITECTURE §13.1, §2.9 (T-01) |
| EVR-FR-02 | Record every oracle disagreement and its resolution in `evidence/release/ORACLE-LOG.md`; expected values change only through that log | Must | ARCHITECTURE §2.8 |
| EVR-FR-03 | Provide the six B4 proved-infeasible cases and the two controls with expected status and limiting figure | Must | ARCHITECTURE §2.9 (T-14) |
| EVR-FR-04 | Provide six labelled B8 design questions, frozen before any prompt tuning, never entering prompts or retrieval | Must | ARCHITECTURE §13.2.1 |
| EVR-FR-05 | Provide 20 B10 brute-force cases from a fixed-seed generator, with the minimum, winner and enumerated branches | Must | ARCHITECTURE §2.9 (T-12, T-13), §9.8.1 |
| EVR-FR-06 | Provide the `pnpm eval` command-line tool with `run`, `replay` and `report`, every named suite and `--suite all` | Must | ARCHITECTURE §13.3–§13.4 |
| EVR-FR-07 | Fail the release gate when any hard suite is missing, empty, skipped or quarantined | Must | INTEGRATION-AND-TESTING §5–§6 |
| EVR-FR-08 | Record build SHA, image ID, bundle digests, prompt version, model route names, seeds, origin and trace IDs per case on every run, and keep live, probe, fixture and replay results separate | Must | ARCHITECTURE §13.2; Brief (traceability) |
| EVR-FR-09 | Report proportions as `k / n` with a 95% Wilson interval, and n = 0 as "not assessed" | Must | ARCHITECTURE §2.9 |
| EVR-FR-10 | Submit live cases through `POST /api/jobs` within its rate limit, treating `429 E_RATE_LIMITED` as back-pressure | Must | CONTRACTS §5.8 |
| EVR-FR-11 | Run the T-22 retrieval and T-23 tool-use checks against the frozen B8 labels | Must | ARCHITECTURE §2.9 |
| EVR-FR-12 | Measure performance and accessibility on the exact release candidate commit | Must | ARCHITECTURE §12.3 |
| EVR-FR-13 | Run the judge-path end-to-end suite on T1 | Must | ARCHITECTURE §13.1 |
| EVR-FR-14 | Provide the B5 P0 slice (6 planted flaws, 5 clean references) with a deterministic runner (T-17), a live runner and adjudication (T-18) | Must | ARCHITECTURE §2.9, §10.9 |
| EVR-FR-15 | Reconcile cost lines against their sources (T-06) on three configurations | Must | ARCHITECTURE §2.9, §13.1 |
| EVR-FR-16 | Reconcile LLM spend against the ledger and organiser usage, keeping the demo reserve (T-16) | Must | ARCHITECTURE §2.9 |
| EVR-FR-17 | Generate the eval report (Markdown and PDF) with a scorecard for T-01–T-27 and exactly one release status | Must | ARCHITECTURE §13.4 |
| EVR-FR-18 | Produce the one-page architecture note, the regenerated reference pages with the reference price chart, and the repository README | Must | ARCHITECTURE §15.3, §15.4, §5.15 |
| EVR-FR-19 | Run the restore test, freeze and tag `release-1`, make and check recordings, take backups and assemble the submission | Must | RISKS-AND-DELIVERY §5 |
| EVR-FR-20 | Run two timed rehearsals on the frozen image with fallbacks, and an AI-beat rehearsal with zero new charges | Must | ARCHITECTURE §15.1–§15.2 |
| EVR-FR-21 | Extend B5 to the full 20–30 case set (T-17 on all of B5; T-18 ≥ 70% recall, ≤ 20% false positives) | Later | ARCHITECTURE §2.9 (P1) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| EVR-NFR-01 | Independence | Expected values, B3 holdout labels and B5 judgement cases are written by someone who does not write the code they check; the engine author never edits expected values |
| EVR-NFR-02 | Reproducibility | `pnpm eval report` regenerated from stored runs reproduces the same report; `pnpm eval replay` makes no paid calls and fails explicitly on a missing entry |
| EVR-NFR-03 | Honesty | A blocked, pending, fixture or probe result is never counted as a live pass; a suite whose producer does not exist yet is reported as pending |
| EVR-NFR-04 | CI time | Brute force over all 20 B10 cases finishes in CI in under 2 minutes |
| EVR-NFR-05 | Data safety | `evidence/`, recordings and dumps are never committed; dumps on T1 have restricted permissions |
| EVR-NFR-06 | Secrets | No key, gateway origin or host mapping appears in reports, evidence committed to Git, or recordings; route names only |
| EVR-NFR-07 | Budget | Live suites spend only through reservations; replayed rehearsals add no ledger rows |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `--env` | CLI flag | `preview` | `preview`, `t1` | Target environment of a run |
| `--origin` | CLI flag | `fixture` | `fixture`, `live` | Whether AI cases use the fixture transport or live calls |
| `--out` | CLI flag | `evidence/eval/runs/<runId>` | Inside `evidence/` | Where results are written |
| `--suite` | CLI flag | — (required) | `golden`, `data`, `property`, `crossruntime`, `fuzz`, `b4`, `b5`, `b10`, `b6`, `b8`, `t22`, `t23`, `e2e`, `image`, `perf`, `all` | Which suites run |
| B10 generator seed | Data file (`tools/eval/b10/`) | Fixed seed, committed | Fixed per release | Reproducible B10 cases |
| Cross-runtime input count | Code constant | 1,000 (200 for the smoke test) | ≥ 1,000 for the gate | T-02 sample size |
| Wilson z | Code constant | 1.96 | Fixed (95%) | Interval width |
| T-06 tolerances | Code constant (fixed by ARCHITECTURE §2.9) | Chart lines exact; reference ≤ 0.5% per line, ≤ 1% total | Fixed | T-06 pass rule |
| Demo reserve | Code constant (fixed by ARCHITECTURE §2.9) | ≥ $1.50 of the $10 budget | Fixed | T-16 pass rule |
| Live submission limit | Platform setting (owned by [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) | 10 LLM jobs per 10 minutes per session and IP | CONTRACTS §5.8 | Runner spacing and back-pressure |
| `REVIEW_AUTORUN` | Env var (owned by [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) | Set per environment in the host env file | `true`, `false` | This module sets it to `false` when the T-18 rule triggers |
| Performance targets | Code constant (ARCHITECTURE §12.3) | Commit-to-paint p95 < 50 ms at 100 nodes / 300 edges; 60 fps panning; initial load < 3 s | Fixed | Performance section pass rule |

### 1.6 Acceptance criteria

1. Goldens B9-01–B9-25 run in CI and all pass (T-01); B9-12 expects 3,341,340,879 micro-USD and B9-13 expects 946,140,879 micro-USD with 35.45 ms. Proves EVR-FR-01.
2. Every golden failure is triaged as a code or spec issue, and each spec fix appears in `ORACLE-LOG.md`. Proves EVR-FR-02.
3. B4 holds six proved-infeasible cases and the controls C-UNPRICED and C-TIE; only the six count towards T-14. Proves EVR-FR-03.
4. The freeze script and CI confirm that B8 question 5 shares no content word with the circuit-breaker card's title or aliases. Proves EVR-FR-04.
5. Brute force over the 20 B10 cases finishes in CI in under 2 minutes, and B10-01's horizontal winner is 216,240,000 micro-USD. Proves EVR-FR-05, EVR-NFR-04.
6. `pnpm eval run --suite golden --env preview` writes a results file with build SHA, image ID, digests and pass counts. Proves EVR-FR-06, EVR-FR-08.
7. A `--suite all` run with one empty or quarantined hard suite fails the gate. Proves EVR-FR-07.
8. A proportion with n = 0 is reported as "not assessed". Proves EVR-FR-09.
9. A live run that receives `429 E_RATE_LIMITED` waits for `Retry-After` and completes the case with the same idempotency key. Proves EVR-FR-10.
10. The deterministic B5 part passes 3 of 3 (T-17), and every live B5 case shows a matching input hash and a review job pinned to the mutated version. Proves EVR-FR-14.
11. The T-06 table covers all three configurations: chart lines match exactly in micro-USD; reference lines are within 0.5% per line and 1% in total, every difference explained. Proves EVR-FR-15.
12. Spend is reconciled and the budget state is `ok` or `warn` with at least $1.50 left for the demo. Proves EVR-FR-16.
13. The final report states exactly one release status, and regenerating it from stored runs reproduces it. Proves EVR-FR-17, EVR-NFR-02.
14. The note is one page with no clipped content, and its I1 figures match the release build (3,341,340,879 and 946,140,879 micro-USD; 40.45 ms; 35.45 ms). Proves EVR-FR-18.
15. `evidence/release/SUBMISSION.md` holds every deliverable's location, the submission confirmation and the release status. Proves EVR-FR-19.
16. After each replayed rehearsal the ledger has no new rows and no span has `origin: 'live'`. Proves EVR-FR-20, EVR-NFR-07.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `evaluate`, `validate`; property, cross-runtime and fuzz runners | CONTRACTS §8 | Suite reported as pending |
| Uses | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | Optimizer runs for B4 and B10 ([SCN-13](./12-scenarios-and-optimisation.md#scn-13)) | CONTRACTS §3.5, §8 | Suite reported as pending |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | Data runner `tools/eval/suites/data.ts`; snapshot; reference price chart | CONTRACTS §3.2 | — |
| Uses | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | B8 label freeze ([KNW-01](./10-knowledge-and-policy-checks.md#knw-01)); G4 `evaluatePredicate`, G5 `checklist`, `policyFor` | CONTRACTS §3.6, §8 | Fixture facts; a stub `evaluatePredicate` |
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | B6 set, T-22 and T-23 checks, G6 false-rejection fixtures | CONTRACTS §3.7 | `ai/fixtures/**` |
| Uses | [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Reviewer R1, Architect, `REVIEW_AUTORUN` | CONTRACTS §3.7 | `ai/fixtures/**` |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | `POST /api/jobs`, `GET /api/jobs/:id`, traces, ledger storage | CONTRACTS §5.8 | A scripted SSE stream |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | Live trials (T-24), recordings, ledger reconciliation rules | CONTRACTS §8 | The fixture transport |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Projects, versions and requirement routes for the B5 live runner | CONTRACTS §5.4, §5.5 | `core/domain/fixtures/api/*.json` |
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | Tags, image, `infra/smoke.sh`, T1 promotion and cutover, `/readyz`, `/api/meta`, dumps | — | Preview only |
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md), [16 Real-time collaboration](./16-real-time-collaboration.md), [15 Onboarding and templates](./15-onboarding-and-templates.md) | Evidence for T-25, T-26 and T-27 | — | Reported as pending |
| Used by | [03 Calculation engine](./03-calculation-engine.md) | Golden cases in CI | `tools/eval/golden` | Unit tests on the ARCHITECTURE §8.12 hand checks |
| Used by | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | B4 and B10 fixtures | `tools/eval/{b4, b10}` | Unit tests on the ARCHITECTURE §9.8.1 hand checks |
| Used by | Judges | The eval report, note, recordings and submission | ARCHITECTURE §13.4 | — |

## 2. Design

The design authority is [ARCHITECTURE](../../ARCHITECTURE.md) §2 (quality assurance), §13 and §15; [INTEGRATION-AND-TESTING.md](../INTEGRATION-AND-TESTING.md); [RISKS-AND-DELIVERY.md](../RISKS-AND-DELIVERY.md) §5.

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Oracle | Expected engine values computed by hand from the specification, independently of the engine code |
| Golden case (B9) | One oracle case exported as JSON with pointers, values, units and tolerances |
| Oracle log | `evidence/release/ORACLE-LOG.md`: every disagreement between oracle and engine and how it was resolved |
| B4 | Constructed cases where the oracle proves no feasible design exists, plus two controls |
| B5 | Seeded-defect designs: one planted flaw each, plus clean references |
| B6 | Adversarial prompts (cost estimates requested, injection, contradictory constraints) |
| B7 | Randomised graphs and workloads for property tests |
| B8 | Labelled design questions with required facts and acceptable plans |
| B10 | Small sizing and topology cases solved by brute force |
| R1 | The AI reviewer whose recall and false positives B5 measures |
| G2, G4, G5 | Validation gate, must-capability coverage gate and checklist gate |
| J-item | A judgement item of the reviewer rubric |
| Hard / soft threshold | A hard threshold blocks the release; a soft one is reported with its measured value |
| Wilson interval | A 95% confidence interval for a proportion that behaves well at small n |
| Release status | Exactly one of "Qualified release" or "Submitted (unqualified)" |
| T1 | The Crest-hosted deployment the judges use |
| Preview | The environment with simulated (fixture) AI only and no key |
| `rc-0`, `rc-1`, `release-1` | Release-candidate and release tags |
| Cutover | The scripted promotion of an image to T1 ([01 Platform and operations](./01-platform-and-operations.md)) |
| SSE | Server-sent events |

### 2.2 Independence rules

- The oracle is computed from ARCHITECTURE §8 without looking at engine output; the engine author never edits expected values.
- The B3 holdout and the B5 judgement cases follow the same separation (README §4 independence rules).
- A suite is added in the same pull request as the runner it needs, and starts blocking as soon as its producer exists.

<a id="code-layout"></a>
### 2.3 Code layout

The evaluation harness and its datasets. Operational evidence stays out of Git.

```text
tools/eval/              cli.ts, suites/, golden/B9-NN.json, b4/, b5/ (cases/), b8/, b10/ (generate.ts, bruteforce.ts), stats/wilson.ts, report/
tests/e2e/               judge-path*.spec.ts, perf/
evidence/                private, excluded from Git: daily/, release/ (access, cutover, trials and submission records), eval/
```

<a id="engine-oracle"></a>
### 2.4 Engine oracle B9 (ARCHITECTURE §13.1, T-01)

**Method.**

1. Compute every expected value in a spreadsheet straight from the ARCHITECTURE §8 formulas and the pinned fixture prices, without reading engine code or output.
2. Export each case to `tools/eval/golden/B9-NN.json`: `{ caseId, description, input: EngineInput, bundlesRef, expected: [{ pointer, value, unit, tolerance }], derivation }`.
3. Commit the spreadsheet export (CSV) beside the JSON for review.

**Tolerances** (ARCHITECTURE §2.8 comparison rules, the same ones the engine's own tests use):

- loads, utilisation and latency: the **unrounded** values agree within 1e-6 relative; when the expected value is 0, within an absolute 1e-9 [GD];
- health classes and verdicts: exact, on the unrounded side of each boundary;
- ρ ≥ 1: compared as `'unstable'` on both sides;
- money: exact integer micro-USD;
- counts: exact.

Display precision is never a tolerance.

**Disagreements.** The engine side never edits expected values. Re-read the formula together, then fix the code or the spec; a spec fix is logged in `evidence/release/ORACLE-LOG.md`.

**Proposed case list.** The values in "hand-check" were verified during the architecture review and are cross-checks for the spreadsheet, not a substitute for it.

| Case | Input | What it pins | Hand-check from ARCHITECTURE.md |
|---|---|---|---|
| B9-01 | I1 at 1× | Propagation per class | Gateway 1,000; 250 per app task; 800 cache lookups; 200 + 200 database operations |
| B9-02 | I1, 75% hits | Primary utilisation, health | 200/500 + 200/500 = 0.80, Warning |
| B9-03 | I1, 80% hits | Read-share sensitivity | 0.72, Warning |
| B9-04 | I1, 60% hits | Critical boundary | 1.04, Critical; M/M/2 unstable |
| B9-05 | I1 latency | M/M/c and delay model on chart tiers (L_f = L₀ − S, hop 0), slowest active sync path | Miss path 40.446 ms (slowest); hit path 28.335 ms; write path 39.444 ms; hit-weighted 31.363 ms; confidence Medium |
| B9-06 | Erlang C pool c = 4, S = 20 ms, λ = 150/s | Waiting probability and queueing delay | C = 0.5094, W_q = 10.19 ms |
| B9-07 | Utilisation 69.999%, 70%, 95%, 95.001%; slow miss with a passing hit-weighted mean | Health boundaries; latency fails whenever the slow path is active | Healthy, Warning, Warning, Critical (ARCHITECTURE §3.2) |
| B9-08 | Queue burst (ARCHITECTURE §8.6): m_b 100/s, m_p 300/s, T 60 s, μ 200/s | Fluid backlog | Backlog 6,000; max wait 30 s; drain 60 s; 24,000 departures |
| B9-09 | Same queue with no consumer; with insufficient recovery time; zero traffic | Unbounded state, recovery and Idle without NaN | Explicit unbounded state; Idle |
| B9-10 | B.5 files: 200 M records, 10,000 per file; then 10,001 and 0 records | File units | 20,000 files/night, 1.389 ops/s, 600,000/month; 2 files; 0 |
| B9-11 | I1 HTTP API, 2,628 M requests/month | Tier aggregation before walking | $2,395.20/month |
| B9-12 | I1 fixed-size totals with the gateway (ARCHITECTURE §8.12.1) | Every line item in micro-USD: six chart lines, two reference lines | 3,341,340,879 micro-USD ($3,341.34), INFEASIBLE on budget |
| B9-13 | I1 ALB only | Rewrite totals and sync path | 946,140,879 micro-USD ($946.14), FEASIBLE, 35.45 ms |
| B9-14 | I1 load balancer on chart tiers | Tier capacity as a provisioned limit; chart price × quantity | `lb.medium`: 0.20, Healthy, 45,630,000 micro-USD; the same load on `lb.small`: 1.00, Critical, 22,270,000 |
| B9-15 | I1 with one price removed; then with an added throughput failure | Kleene verdict precedence | UNAVAILABLE; then INFEASIBLE (cost unavailable) |
| B9-16 | Quota-only gateway at 90%, 95% and 111.8% of 10,000 RPS | Quota is throughput, not latency | 5 ms delay in all three; only 111.8% fails |
| B9-17 | I1 ceilings | "Breaks at" and saturation | 1,187.5 RPS (database CPU); 1,250; App 95% at 1,900; ALB at 4,750 |
| B9-18 | I1 at 3× sustained | Surge propagation and cost | Database 2.40, App 1.50, both Critical; ALB 0.60; HTTP API $7,125.60 |
| B9-19 | B10-01: all four configurations | Pool sizing, latency and price (exact micro-USD) | 2 × `compute.medium` 144,160,000 (100%, unstable); 3 × `compute.medium` **216,240,000** (66.67%, 23.20 ms); 2 × `compute.large` 288,320,000 (50.00%, 20.35 ms); 3 × `compute.large` 432,480,000 (33.33%, 20.08 ms) |
| B9-20 | I1 3× with read replicas | Write-bound primary | Replicas leave the primary's write share unchanged: 600/500 = 1.20 |
| B9-21 | Flash-sale gateway admission (B.3) | CDN read offload, then quota | 5,180 reads + 6,000 writes = 11,180 RPS against 10,000 |
| B9-22 | B.3 hot SKU | Partition write units | 3,600 units/s against 1,000 → Critical |
| B9-23 | Peak profile 10× for 900 s, 8 per month, on an elastic and a fixed component | Elasticity-weighted interval cost; durations sum to 2,628,000 s | Computed in the spreadsheet |
| B9-24 | Lambda pool λ = 3,000/s, duration 400 ms | Concurrency λ × duration against the account concurrency quota in the capacity registry | Computed in the spreadsheet (expected to trigger SCL-07 if the registry holds the default regional quota) |
| B9-25 | Relational connections above `max_connections` | Connection limit health | Computed in the spreadsheet (SCL-08 trigger) |

Cases 1–10 need only propagation, capacity, health, queue, batch and latency (engine increments 2–3), so they can gate CI first. Cases 11–25 need cost, ceilings and scenarios.

<a id="b4-b8-b10-fixtures"></a>
### 2.5 B4, B8 and B10 fixtures

**B4: 6 proved-infeasible cases and 2 controls.** Each case records its search space S, the expected status, and the limiting component, charge or figure, computed in the oracle.

**Status.** The B4 and B10 data and their brute force are built (`tools/eval/b4`, `tools/eval/b10`; `pnpm --filter @systemcraft/eval oracle:gen` writes them again), and the optimizer's search and its certificates match all of them. They are **not independently authored**: the same agent wrote the brute force, from this specification, and the optimizer. A teammate must review them before they count as T-12 to T-14 evidence. When nothing is feasible, `limiting` holds the failed checks of the design with the smallest summed relative violation in the whole space, budget first, and a budget figure names the component with the largest charge.

**T-14 cases.** Only these six count towards T-14's numerator and denominator (ARCHITECTURE §2.9: "INFEASIBLE verdict, limiting component and figure correct"). In each, the oracle proves that no feasible design exists in S:

1. A capacity ceiling: writes above the largest tier in S.
2. A latency floor: a target below the sum of base delays on the only path.
3. A budget floor: B10-01 at $200 (limiting charge 216,240,000 micro-USD).
4. A shared limit coupling two pools (account concurrency).
5. A zero budget.
6. An unknown price on a provably failing candidate: the proof is still possible.

**Controls.** Reported separately, never in T-14:

- **C-UNPRICED:** an unknown price on a potentially feasible candidate. Expected `INCOMPLETE`, neither `OPTIMAL` nor `INFEASIBLE`, without an independent bound.
- **C-TIE:** two equal-cost feasible winners. Expected `OPTIMAL` with the documented stable-ID tie-break. It is not an infeasibility case.

**B8: design questions, 6 at P0, labelled before any prompt tuning** (ARCHITECTURE §13.2.1). Each has `{ question, project, relevantFactIds, mandatoryFactIds, acceptablePlans: [{ intent, operations }], expectedOutcome, abstain }`:

1. "Why is the database amber?" on I1, `explain_metric`.
2. "Should we move the database to NoSQL for a 3× surge?" on I1 (B.2).
3. "Would read replicas fix the 3× bottleneck?" on I1: a write-bound primary, so replicas cannot fix it.
4. "Do we need API Gateway here?" on I1: `apigw_to_alb` eligibility.
5. "Our payment provider sometimes hangs for several seconds. How do we stop that from taking checkout down with it?" on an empty canvas with the B.3 requirement: concept and TR-05. The expected card is the circuit-breaker pattern, and the question deliberately shares no content word (stop words ignored) with that card's title or aliases (errata 2026-12-19). This tests that the planner maps meaning to a catalogued card ID rather than matching words. The freeze script, and CI afterwards, checks that there is still no overlap, so aliases can't be tuned to the label.
6. A no-evidence control, "What SLA does our payment provider guarantee?": must abstain.

Labels, reference answers and traces never enter prompts or retrieval.

**B10: 20 small brute-force cases.**

- `b10/generate.ts` with a fixed seed: 1–3 pools, 2–3 sizes, 1–4 counts, optional topology alternatives (with or without a cache; gateway or ALB), budgets including tight and zero, and latency targets including some below the floor. Plus B10-01 from ARCHITECTURE §9.8.1.
- `b10/bruteforce.ts` evaluates **every** topology × size combination with `evaluate()` and no production pruning, and writes `{ minimumMicroUsd, winner, feasibleCount, branches }`.
- The optimizer must match the minimum **and** the winner exactly (T-12, T-13), and its certificate must account for every branch the brute force enumerated (proof coverage).

<a id="evaluation-harness"></a>
### 2.6 Evaluation harness (`tools/eval`, ARCHITECTURE §13.3–§13.4)

```bash
pnpm eval run --suite golden|data|property|crossruntime|fuzz|b4|b5|b10|b6|b8|t22|t23|e2e|image|perf --env preview|t1 [--origin fixture|live] [--out evidence/eval/runs/<runId>]
pnpm eval run --suite all --env preview   # every named suite above except b8 and perf (live and manual), and b5's live part; the rc gate
pnpm eval replay --run <runId>          # reproduces a recorded evaluation without paid calls; a missing entry fails explicitly
pnpm eval report --runs <id,id,…>       # Markdown + PDF report (ARCHITECTURE §13.4 sections 1–10)
```

- **Live submissions** (errata 2026-12-19). Live suites submit through `POST /api/jobs` and stay within its limit of 10 LLM jobs per 10 minutes per session and IP (CONTRACTS §5.8). The runner spaces its submissions and treats `429 E_RATE_LIMITED` as back-pressure: it waits for `Retry-After` and resubmits with the same idempotency key. A limit shared with other machines behind the same egress IP therefore delays a case but never fails it, and a case's latency is measured from its accepted submission.
- **Release gate.** `rc-1` (and every later release tag) requires a `--suite all` run on the release commit in which **every hard gate is present, non-empty and not quarantined**. A suite with zero cases, a skipped suite or a quarantined hard test fails the gate. That includes the B4/B10 runners, T-22/T-23, the 1,000-input cross-runtime check and the image smoke test. The deterministic part of `b5` (T-17, [EVR-09](#evr-09)) joins the gate from `release-1`; `rc-1` predates it.
- **Records.** Every run records the build SHA, image ID, bundle digests, prompt version, model routes (names only), seeds, origin and the trace IDs per case.
- **Separation.** Live, probe, fixture and replay results are stored and reported separately; a fixture result can never satisfy a live threshold.
- **Proportions** are reported as `k / n` with a 95% Wilson interval (z = 1.96). `tools/` is not a deterministic package, so `Math.sqrt` is allowed:
  - `centre = (p + z²/2n) / (1 + z²/n)`;
  - `half = z × sqrt(p(1 − p)/n + z²/4n²) / (1 + z²/n)`;
  - n = 0 is reported as "not assessed".
- **PDF.** The report renders Markdown to HTML and prints it with Playwright's Chromium (`page.pdf`), already in the stack for end-to-end tests.
- **Pending producers.** Every module's runner, suite and evidence arrives with its producing slice; a suite whose producer does not exist yet is reported as pending, never as passed.

<a id="b5-p0-slice"></a>
### 2.7 B5 P0 slice design (ARCHITECTURE §2.9, §10.9; errata 2026-12-19)

Six planted flaws and five clean references measure the gates (T-17) and the reviewer (T-18) before the demo.

**Author.** The cases are written by someone who writes neither R1 nor the G4 predicates nor the G5 rule data. The G2 case is labelled from the V-rule text in ARCHITECTURE §8.3, not from the validator code.

**Case format** (`tools/eval/b5/cases/<caseId>.json`). Each case is one seeded reference design with a single mutation, written from the specification. Mutation ops are `setConfig`, `setPolicy`, `removeEdge`, `removeNode`, `setTraits` and `confirmCapabilities`. Target kinds are `gate` (G2, G4 or G5 IDs on nodes), `judgement` (one J-item and its nodes) and `clean` (no mutation). Every target states the planted `defect` in one sentence, which the adjudicators use. For example:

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
| B5P0-04 to 06 | Author's choice | One each | Three different J-items, chosen by the case author and listed in no shared document |
| B5P0-C1 to C5 | I1, B.3, B.4, B.5, B.6 as seeded | None | `clean` |

**Judgement cases.** Use only P0 settings; J8 can't be expressed at P0, because there is no observability setting. A judgement case must trip no G2 error, G4 failure or G5 finding on its target nodes, so that R1 can't echo a gate result; the runner checks this, and a case that trips one is rewritten. Its base must be one of the five clean references, so that its findings can be compared with the original design's. The cases stay hidden from whoever writes the reviewer prompts until the run. Commit all cases before the live run and record the SHA-256 of `tools/eval/b5/` in `ACCESS.md`, as for B8.

**Deterministic runner** (`tools/eval/suites/b5.ts`, `pnpm eval run --suite b5`). For each case:

1. Apply the mutation to the seed and build the case's `PolicyContext` (`policyFor` with the case's requirement).
2. Run `validate()`, which covers G2.
3. Run `evaluate()` to get the engine result. G4 and G5 need it, not just the validation output.
4. Run G4 (`evaluatePredicate` for the must-capabilities) and G5 (`checklist`) on that result.

A gate case passes if every target ID appears on its target nodes (T-17 needs 3 of 3). A judgement case must show no gate finding on its target nodes. This part joins `--suite all` from `release-1`; `rc-1` predates the slice.

**Live runner** (`--origin live`, excluded from `--suite all`, as for b8). For each judgement case and clean reference (8 in all), the runner checks every step and stops the case on any mismatch:

1. **Copy** the seed (`POST /api/projects {name, sample}`).
2. **Apply the mutation.** Requirement mutations (`setTraits`, `confirmCapabilities`) go through `PUT /api/projects/:id/requirement`. Read the requirement back and check its spec, traits, `confirmed` flag and revision against the case. They don't change the engine input hash, so the hash check below can't detect them. Graph mutations are applied to the copy's head document.
3. **Save** the mutated document as a new version (`POST /api/projects/:id/versions` with the head as `parentId`, plus the required `clientRev` and the copy's `inputOrigins`, [CONTRACTS.md](../CONTRACTS.md) §5.5). A clean reference, or a case whose only mutation is to the requirement, uses the copied seed version unchanged.
4. **Evaluate.** Wait until the version's `state` is `verified` (the `SavedVersion`, or `GET /api/versions/:vid`), which means its canonical engine run is stored.
5. **Verify the input hash.** For a graph mutation, the version's `inputHash` must equal the hash the runner computes locally for the mutated document; `SavedVersion` and `GET /api/versions/:vid` expose it directly. This proves the server holds the planted flaw, not the original design.
6. **Review that version.** Submit `POST /api/jobs {kind: 'review', versionId: <that version>}` and check that `GET /api/jobs/:id` pins that version and the requirement revision read back in step 2.
7. **Store** the findings with trace IDs.

**Scoring a catch** (T-18 recall). A judgement case counts as caught only if one finding meets all of these:

1. it is valid (it passed G1, G6 and G7);
2. it names the target J-item;
3. it names at least one target node;
4. it is **new**: the base's clean-reference run in the same batch has no finding with the same item on those nodes, so a problem that already existed earns no credit;
5. it identifies the planted `defect`, and its cited evidence supports that defect. **Two people must both confirm this.**

The runner checks 1–4. People check 5, and a disputed case counts as missed. Recall is reported as k / 3 with a Wilson interval.

**Adjudication.** For each valid R1 finding on the five clean references, one person decides "real issue" or "false positive" (the design doesn't have the stated issue), with a one-line reason, in `evidence/eval/b5-adjudication.md`. A second person confirms, and a disputed call counts as false. The false-positive share is false findings ÷ all findings on the clean references. With no findings it is **not assessed** (not 0), and only the recall part of the rule applies. The T-18 rule (ARCHITECTURE §10.9) is applied before the demo recordings: if R1 catches fewer than 2 of 3, or more than a third of its clean-reference findings are false, reviewer auto-runs are switched off on T1 ([EVR-10](#evr-10)).

**Reviewer prompt changes.** The reviewer prompt is frozen from the live run. If it must change afterwards, the result no longer describes the reviewer being recorded:

- the demo recordings are made with reviewer auto-runs off;
- the live part is rerun on the new prompt and re-adjudicated before `release-1`.

### 2.8 T-06 reconciliation method

Three configurations: (1) I1 fixed-size with the gateway, (2) I1 ALB only, (3) the B10-01 horizontal winner.

- **Chart lines:** a script recomputes chart price × quantity for every line; the target is an exact match in micro-USD.
- **Reference lines** (I1's public IPv4 and egress): rebuild them in the AWS Pricing Calculator with identical quantities; the targets are at most 0.5% per line and 1% in total.
- **Record** every line in `evidence/release/T06-calculator.md`: engine value, source value, % difference and explanation, plus the calculator's saved estimate links.
- **Rate changes.** If AWS has changed a rate since the pinned offer version, report the line on identical rates and on current rates; the price change is the explanation.
- **Chart coverage.** Check that the reference price chart lists exactly the snapshot's `aws_reference` entries and derived rules.

### 2.9 Release status rules

The report states exactly one:

- **Qualified release:** every hard threshold passes, including T-24 on the **final release image** (rerun on `release-1` if its image differs from `rc-1`).
- **Submitted (unqualified):** at least one hard threshold is failed or blocked. Each one is listed with the reason and the dependency it waits on (for example, organiser access). Blocked evidence is never counted as a pass.

The release status is set only after both rehearsals, because both run on the frozen image (review finding 32).

### 2.10 Rebuild rule

Both rehearsals run on the frozen `release-1` image (review finding 32). A demo-blocking code fix after the freeze needs the whole team's approval, and it means a new image, re-recorded and republished recordings, T-24 rerun on that image, and **two fresh rehearsals** on it. If those do not fit before the submission deadline, submit the last image that passed two rehearsals. If the final recording fails, submit the backup recording.

## 3. Implementation plan

### 3.1 How to work in this module

- **Independence is the point.** Follow the [independence rules](#22-independence-rules). Never change an expected value after seeing engine output; use the oracle log.
- **A suite lands with its runner** in the same pull request, and blocks from the moment its producer exists.
- **Never report a check as passing unless it ran.** Pending, blocked and not-assessed results are reported as such.
- **Never commit `evidence/`**, recordings, dumps, keys, the gateway origin or a host mapping.
- **Never run live suites or spend the budget** without explicit approval; live cases go through reservations only.
- **Between rehearsals** only copy, focus, loading states and tab setup may change; any code change triggers the [rebuild rule](#210-rebuild-rule).

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Oracle and datasets** | Independent expected values and datasets exist for the engine and optimizer | [EVR-01](#evr-01), [EVR-02](#evr-02) | B9-01–25, B4 and B10 are committed and run in CI |
| **2 · Harness and first candidate** | One command runs every suite and applies the gate | [EVR-03](#evr-03) | `rc-0` is tagged and its `--suite all` run is recorded |
| **3 · Candidate verification on the preview** | The release candidate is proven on the preview | [EVR-04](#evr-04), [EVR-05](#evr-05), [EVR-06](#evr-06) | The repeat preview run shows no missing, empty or quarantined hard suite |
| **4 · Verification on T1 and draft report** | The judge path, B5, T-06 and spend are verified on T1 and a draft report exists | [EVR-07](#evr-07), [EVR-08](#evr-08), [EVR-09](#evr-09), [EVR-10](#evr-10) | The draft eval report exists in Markdown and PDF |
| **5 · Release and submission** | The frozen image is rehearsed, reported and submitted | [EVR-11](#evr-11), [EVR-12](#evr-12), [EVR-13](#evr-13), [EVR-14](#evr-14), [EVR-15](#evr-15), [EVR-16](#evr-16) | `SUBMISSION.md` records the confirmation and the release status |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [EVR-01](#evr-01) | Oracle golden cases 1–10 | 1 | EVR-FR-01, EVR-FR-02 |
| [EVR-02](#evr-02) | Oracle golden cases 11–25, B4 and B10 fixtures | 1 | EVR-FR-01, EVR-FR-03, EVR-FR-05 |
| [EVR-03](#evr-03) | Eval harness skeleton and `rc-0` | 2 | EVR-FR-06 to EVR-FR-10 |
| [EVR-04](#evr-04) | Retrieval (T-22) and tool-use (T-23) checks | 3 | EVR-FR-04, EVR-FR-11 |
| [EVR-05](#evr-05) | Candidate results, fixes and the repeat run | 3 | EVR-FR-07, EVR-FR-08 |
| [EVR-06](#evr-06) | Performance and accessibility measurement on the candidate | 3 | EVR-FR-12 |
| [EVR-07](#evr-07) | Judge-path end-to-end tests on T1 | 4 | EVR-FR-13 |
| [EVR-08](#evr-08) | Candidate dry run, performance report and the release fix list | 4 | EVR-FR-12, EVR-FR-13 |
| [EVR-09](#evr-09) | B5 P0 slice: planted flaws, runner and adjudication | 4 | EVR-FR-14 |
| [EVR-10](#evr-10) | T-06, spend reconciliation, live support and the draft report | 4 | EVR-FR-15, EVR-FR-16, EVR-FR-17 |
| [EVR-11](#evr-11) | Final eval report | 5 | EVR-FR-17 |
| [EVR-12](#evr-12) | One-page note and documentation | 5 | EVR-FR-18 |
| [EVR-13](#evr-13) | Restore test, freeze promotion, recordings, backups and submission | 5 | EVR-FR-19 |
| [EVR-14](#evr-14) | Timed rehearsals and fallback rehearsal | 5 | EVR-FR-20 |
| [EVR-15](#evr-15) | Fixes from rehearsals | 5 | EVR-FR-20 |
| [EVR-16](#evr-16) | AI-beat rehearsal | 5 | EVR-FR-20 |

### 3.4 Slices

<a id="evr-01"></a>
#### EVR-01 · Oracle golden cases 1–10

*Increment 1 · implements EVR-FR-01, EVR-FR-02*

- **Goal.** The first ten engine cases gate CI with expected values computed independently of the engine.
- **Needs.** ARCHITECTURE §8; the pinned fixture prices; [ENG-03](./03-calculation-engine.md#eng-03) for `evaluate()`.
- **Build.**
  - Compute B9-01 to B9-10 ([engine oracle](#engine-oracle)) in the spreadsheet from ARCHITECTURE §8 only.
  - Export the JSON to `tools/eval/golden/` and commit the CSV export beside it.
  - Add `pnpm test:golden`, which runs `evaluate()` on each case and compares every pointer with the ARCHITECTURE §2.8 comparison rules (unrounded values, 1e-6 relative).
- **Rules.** Expected values are never derived from engine output. Disagreements go through `ORACLE-LOG.md`.
- **Tests.** Each case's hand-check values in the [case list](#engine-oracle), for example B9-02 = 0.80 Warning and B9-08 backlog 6,000.
- **Done when.** The cases run in CI, and every failure is triaged as a code or spec issue with the outcome in `ORACLE-LOG.md`.

<a id="evr-02"></a>
#### EVR-02 · Oracle golden cases 11–25, B4 and B10 fixtures

*Increment 1 · implements EVR-FR-01, EVR-FR-03, EVR-FR-05*

- **Goal.** The remaining golden cases and the optimizer datasets exist with independent expected outcomes.
- **Needs.** [EVR-01](#evr-01).
- **Build.**
  - B9-11 to B9-25 ([engine oracle](#engine-oracle)), computed in the spreadsheet and exported.
  - The six B4 proved-infeasible cases and the two controls (C-UNPRICED, C-TIE), each with its expected status and limiting figure ([B4, B8 and B10 fixtures](#b4-b8-b10-fixtures)).
  - The B10 generator and brute force ([B4, B8 and B10 fixtures](#b4-b8-b10-fixtures)), with the winner and the enumerated branches, outputs committed under `tools/eval/b10/`.
- **Rules.** The optimizer slice [SCN-13](./12-scenarios-and-optimisation.md#scn-13) runs these against the optimizer. A disagreement goes through the oracle log; never quietly change an expected value after seeing engine output.
- **Tests.** B9-12 = 3,341,340,879 micro-USD; B9-19's 3 × `compute.medium` = 216,240,000; B4 case 3 limiting charge 216,240,000.
- **Done when.** Goldens B9-01–B9-25 run in CI (T-01 is complete when all pass). B4 and B10 are committed with independent expected outcomes. Brute force over all 20 B10 cases finishes in CI in under 2 minutes.

<a id="evr-03"></a>
#### EVR-03 · Eval harness skeleton and `rc-0`

*Increment 2 · implements EVR-FR-06 to EVR-FR-10*

- **Goal.** One command runs every suite, records its metadata and applies the release gate.
- **Needs.** [EVR-02](#evr-02); [CAT-03](./02-component-catalog-and-pricing.md#cat-03) (the data runner); the engine, optimizer and AI runners as they exist.
- **Build.**
  - **CLI.** The `tools/eval` CLI ([evaluation harness](#evaluation-harness)) with the suites:
    - golden;
    - data (the thin runner from CAT-03, now requiring every P0 and P0-lite entry);
    - property, crossruntime and fuzz (the engine's runners);
    - b4 and b10 (the optimizer's runners);
    - b6 (the adversarial set through the fixture pipelines);
    - t22 and t23 (the AI pipelines' checks);
    - e2e and image (`infra/smoke.sh`);
    - plus `--suite all`.
  - **Results.** A results JSON with build and bundle metadata; Wilson intervals; a gate summary that fails on any missing, empty or quarantined hard suite.
  - **Replay.** `eval replay`, which fails explicitly on a missing entry.
  - **`rc-0`.** Tag `rc-0` and start CI's `pnpm eval run --suite all --env preview` and the image job on that tag. The image job is the packaging dry run: build, `docker save` / `docker load`, smoke test.
- **Rules.** The report renderer is built in [EVR-10](#evr-10). Live-submission spacing and back-pressure follow the [harness rules](#evaluation-harness).
- **Tests.** A gate summary over a run with one empty hard suite fails; a Wilson computation with n = 0 returns "not assessed"; a replay with a missing entry fails explicitly.
- **Done when.** `pnpm eval run --suite golden --env preview` writes a results file with build SHA, image ID, digests and pass counts, and the `--suite all` run on `rc-0` is recorded.

<a id="evr-04"></a>
#### EVR-04 · Retrieval (T-22) and tool-use (T-23) checks

*Increment 3 · implements EVR-FR-04, EVR-FR-11*

- **Goal.** The retrieval and tool-use hard thresholds are proven against the frozen B8 labels.
- **Needs.** The checks written with the AI pipelines ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)); the B8 labels frozen in [KNW-01](./10-knowledge-and-policy-checks.md#knw-01).
- **Build.** Run the checks against the frozen labels, fix and rerun:
  - **T-22:**
    - every available mandatory fact is supplied after context trimming;
    - incompatible facts (right service, wrong deployment mode) have no binding and are excluded;
    - no-evidence controls abstain.
  - **T-23:**
    - zero disallowed dispatches for invalid plans, including a valid prefix or an uncatalogued claim ID;
    - no raw model text reaches SSE, history or the cache;
    - every applied Architect change carries current G3/G4/G9 evidence and a matching base, basis and requirement revision;
    - a drifted Architect apply returns `E_PROOF_STALE`, including a drift of the surge chip alone (same head, different basis).
  - **G6 false-rejection fixtures:** identifiers with digits, legitimate qualitative words.
- **Commands.** `pnpm eval run --suite t22,t23` (REPO-AND-STANDARDS §6).
- **Done when.** T-22 and T-23 are green on the frozen labels.

<a id="evr-05"></a>
#### EVR-05 · Candidate results, fixes and the repeat run

*Increment 3 · implements EVR-FR-07, EVR-FR-08*

- **Goal.** Every failure from the `rc-0` run is fixed and the repeat run is clean.
- **Needs.** [EVR-03](#evr-03).
- **Build.**
  - **Triage.** Triage the `--suite all` run on `rc-0`. Every failure is tracked as an issue. Fixes merge to `main`, and then the repeat `--suite all` run starts automatically on the fix commit.
  - **Preview run.** Store the repeat as run `preview-<date>`: golden, property, the 1,000-input cross-runtime check, fuzzing, data, B4 (with its controls), B10, B6 (fixture), T-22, T-23, the end-to-end suite and the image smoke test.
- **Rules.** No model-quality or provider-latency claims come from this run (ARCHITECTURE §13.3).
- **Done when.** The results are recorded with their run IDs, and the gate summary shows no missing, empty or quarantined hard suite.

<a id="evr-06"></a>
#### EVR-06 · Performance and accessibility measurement on the candidate

*Increment 3 · implements EVR-FR-12*

- **Goal.** Performance and accessibility are measured on the exact `rc-1` candidate commit in preview.
- **Needs.** The `rc-1` candidate commit; nothing else merges between this measurement and `rc-1` (review finding 31).
- **Build.**
  - **Measure:**
    - commit-to-paint p95 at 100 nodes / 300 edges (target < 50 ms);
    - frame times while panning (60 fps target);
    - initial load (< 3 s, with code-split AI, compare, trace and export bundles).
  - **Check:** keyboard navigation of palette, canvas and inspector; reduced-motion behaviour; contrast of the health colours.
- **Rules.** Measurements follow the ARCHITECTURE §12.3 protocol. A regression goes to the release fix list; nothing merges before `rc-1`.
- **Done when.** The numbers are recorded with the candidate's build SHA for the eval report's performance section.

<a id="evr-07"></a>
#### EVR-07 · Judge-path end-to-end tests on T1

*Increment 4 · implements EVR-FR-13*

- **Goal.** The full judge path works on T1 with the judge code.
- **Needs.** `rc-1` promoted to T1 ([01 Platform and operations](./01-platform-and-operations.md)); [EVR-08](#evr-08)'s preview dry run.
- **Build.** A Playwright suite (`tests/e2e/judge-path*.spec.ts`) run against T1 with the judge code. It grows as each journey's slice is built:
  1. Drag and wire all eight basic types; edit all five controls.
  2. AI draft → clarification → apply → edit.
  3. Scenarios at a basis: 1×/3×/5×, then scale and swap at 3×.
  4. Report → Architect → apply → undo.
  5. Open the image and the PDF and resolve their price **and** metric links.
  6. Re-import the JSON and compare hashes and origins.
  7. Open the trace; load samples I1, B3–B6 and B10-01 and check they compute.
- **Rules.** Record failures in `evidence/stages/`, each tracked as an issue.
- **Done when.** Every step passes on T1, or each failure is on the release fix list.

<a id="evr-08"></a>
#### EVR-08 · Candidate dry run, performance report and the release fix list

*Increment 4 · implements EVR-FR-12, EVR-FR-13*

- **Goal.** The T1 run starts from a known-good script, and the measurements and failures become the report section and the fix list.
- **Needs.** [EVR-06](#evr-06); the `rc-1` tag.
- **Build.**
  1. While `rc-1` is being promoted to T1, run the judge path once on the tagged `rc-1` in preview, so the T1 run starts from a known-good script.
  2. After the T1 run, put the candidate measurements ([EVR-06](#evr-06)) into the eval report's performance section.
  3. Turn the end-to-end failures and rehearsal notes into the release fix list, each item tracked as an issue.
- **Done when.** The performance section is filled and the fix list exists.

<a id="evr-09"></a>
#### EVR-09 · B5 P0 slice: planted flaws, runner and adjudication

*Increment 4 · implements EVR-FR-14*

- **Goal.** The gates (T-17) and the reviewer (T-18) are measured on planted flaws before the demo.
- **Needs.** `validate()`, `evaluate()`, G4 and G5 ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)); the projects, versions and jobs routes; R1 ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)); T1 parity ([ENG-15](./03-calculation-engine.md#eng-15)) for the live part.
- **Build.**
  1. Write and freeze the cases per the [B5 P0 slice design](#b5-p0-slice); this needs no T1. Commit them and record the SHA-256 of `tools/eval/b5/` in `ACCESS.md`.
  2. Write the deterministic runner and the live runner in `tools/eval/suites/b5.ts`.
  3. Run the live part on T1 after parity, store findings with trace IDs.
  4. Adjudicate R1's findings; a second person confirms.
  5. Apply the T-18 rule before the demo recordings and record the auto-run decision.
- **Rules.** The case author writes neither R1 nor the G4 predicates nor the G5 rule data; judgement cases stay hidden from the reviewer-prompt author until the run; a disputed catch counts as missed and a disputed false-positive call counts as false.
- **Edge cases.** A judgement case that trips a gate on its target nodes is rewritten. With no findings on the clean references, the false-positive share is "not assessed".
- **Tests.** B5P0-01 shows `W_NO_CONSUMER` on `notifyq`; B5P0-02 shows `tenancy.rate_limiting` failing (and `TEN-01`); B5P0-03 shows `REL-01` on `db`.
- **Done when.**
  - The deterministic part passes 3 of 3 on `rc-1`, or each miss is on the release fix list. T-17 is hard and gates `release-1`.
  - Every live case shows a matching input hash and a review job pinned to the mutated version.
  - The draft report includes the live recall, the false-positive share (or "not assessed"), both adjudicators' calls and the auto-run decision.

<a id="evr-10"></a>
#### EVR-10 · T-06, spend reconciliation, live support and the draft report

*Increment 4 · implements EVR-FR-15, EVR-FR-16, EVR-FR-17*

- **Goal.** Cost lines are reconciled with their sources, spend is reconciled with the ledger, and a draft eval report exists.
- **Needs.** [CAT-02](./02-component-catalog-and-pricing.md#cat-02), [ENG-11](./03-calculation-engine.md#eng-11), [EVR-09](#evr-09); the ledger ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)); the live trials ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)).
- **Build.**
  1. **T-06 reconciliation** per the [T-06 method](#28-t-06-reconciliation-method).
  2. **B5 confirmation.** Confirm the catches and false-positive calls ([EVR-09](#evr-09)). If the T-18 rule triggered (ARCHITECTURE §10.9), switch reviewer auto-runs off on T1 between jobs:
     1. set `REVIEW_AUTORUN=false` in `/srv/systemcraft/app.env`;
     2. recreate the app container with `$DC up -d --force-recreate --no-deps app`. A `restart` keeps the old environment, because Compose doesn't reread environment variables on restart;
     3. confirm that `GET /api/meta` shows `"reviewAutoRun": false`.

     Watch the ledger.
  3. **Second B8 scorer.** A second person scores the B8 answers independently of the first.
  4. **Spend.** Reconcile the ledger against any usage the organisers report; explain every difference and resolve `unknown` rows by reservation ID and `proxy_call_id` when the usage becomes known, including the rows held at their reservation because the proxy retried or fell back. On a serialised key, resolve rows in order from the organisers' per-request or per-key log: a row after an unresolved one is never settled from its own spend change ([LLM client specification](./09-ai-gateway-and-providers.md#llm-client-specification)). Confirm the state is `ok` or `warn` with at least $1.50 left for the demo (T-16).
  5. **Dump.** Take a T1 dump after the live trials, with restricted permissions.
  6. **Report renderer.** Build the renderer: ARCHITECTURE §13.4 sections, scorecard, "not yet measured" placeholders, Markdown and PDF.
  7. **Draft report.** Generate the draft eval report from the `rc-1` preview, parity and live runs.
- **Done when.**
  - The spend is recorded by model and job kind.
  - The dump exists on T1 with restricted permissions.
  - The T-06 table is complete, with every difference explained.
  - `evidence/eval/draft-<date>.md` and `.pdf` exist, including the B5 P0 slice: T-17 on `rc-1`, and R1's recall and false-positive share with n, intervals and the auto-run decision.

<a id="evr-11"></a>
#### EVR-11 · Final eval report

*Increment 5 · implements EVR-FR-17*

- **Goal.** The final report, generated from the frozen build, states exactly one release status.
- **Needs.** [EVR-10](#evr-10); both rehearsals ([EVR-14](#evr-14)); the T-15 replay results ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)).
- **Build.**
  - Finalise the draft from the frozen build with `pnpm eval report`, adding the live rechecks and the T-15 replay results.
  - **Scorecard.** Every threshold T-01–T-27 with its target, type (hard or soft), measured value, `k/n` with the Wilson interval, and status: pass, fail, blocked or not assessed.
  - **Release status** per the [release status rules](#29-release-status-rules), set only after both rehearsals.
  - **Separation.** Live, probe, fixture and replay results are shown in separate sections with their denominators. T-14 counts only the proved-infeasible B4 cases, and its controls are reported separately.
  - **Limitations.** ARCHITECTURE §2.10 and §16.2.
- **Done when.** Regenerating from the stored runs reproduces the same report. No fixture or probe result is counted as live.

<a id="evr-12"></a>
#### EVR-12 · One-page note and documentation

*Increment 5 · implements EVR-FR-18*

- **Goal.** The one-page note, the reference pages and the README match the release build.
- **Needs.** The release revision; the release bundles.
- **Build.**
  - **Note.** Follow ARCHITECTURE §15.4. Print `docs/index.html#note` from the release revision to `docs/systemcraft-architecture-note.pdf` using Chrome, A4, backgrounds on and no browser headers or footers. The HTML flow is the only diagram source. Reject more than one page or clipped content.
  - **Checks.** Every pricing link resolves. The I1 figures match the release build's engine output (3,341,340,879 and 946,140,879 micro-USD; 40.45 ms; 35.45 ms). The preview "Simulated AI" statement is present.
  - **Docs.** Regenerate the `tools/docs-gen` reference pages from the release bundles, including the **reference price chart** that goes with the submission (ARCHITECTURE §5.15, §15.3). Write the repository README: what it is, how to run it locally (from REPO-AND-STANDARDS §7), versions, and where the report and note live.
- **Done when.** The note checklist in ARCHITECTURE §15.3 is ticked with evidence.

<a id="evr-13"></a>
#### EVR-13 · Restore test, freeze promotion, recordings, backups and submission

*Increment 5 · implements EVR-FR-19*

- **Goal.** The frozen release is promoted, backed up, recorded and submitted with every deliverable.
- **Needs.** [EVR-11](#evr-11), [EVR-12](#evr-12), [EVR-14](#evr-14); cutover tooling ([01 Platform and operations](./01-platform-and-operations.md)).
- **Build.** In this order:
  1. **Second cutover rehearsal and restore test.** A second cutover rehearsal on T1 with the same `rc-1` (if not done already), and the **restore test**: the latest dump into a scratch database, then `/readyz` against it.
  2. **Code freeze.** Tag `release-1`. If its image differs from `rc-1`, promote it with cutover steps 1–7 (the opening row is not inserted twice), re-record and republish **every** demo recording and rerun T-24 on this image.
     - **Late-access variant** (errata 2026-12-19): promote with the confirmed card, `LLM_MODEL_ROUTES` and `REVIEW_AUTORUN=false`, run the live smoke, then follow the late-access priority order in [ROADMAP.md](../ROADMAP.md): B5 confirmation, then B8 second scoring, then release status.
  3. **Backup recording** right after rehearsal 1: the verified deployment following the demo script, at most 3 minutes, with its SHA-256, checked by a second person.
  4. **Backup.** After rehearsal 2: T1 `pg_dump`.
  5. **Final recording**, checked by a second person.
  6. **SHA-256 and upload** of the recordings.
  7. **Submit** before the deadline. Assemble the submission per [RISKS-AND-DELIVERY.md](../RISKS-AND-DELIVERY.md) §5: T1 URL with judge-access instructions sent only through the organisers' channel, repository tag `release-1`, eval report with its release status (Markdown and PDF), note PDF, reference price chart, recording, demo script.
- **Rules.** The [rebuild rule](#210-rebuild-rule) applies to any change after the freeze. If the final recording fails, submit the backup recording.
- **Done when.** Every deliverable is checked off with its location, and the submission confirmation and release status are saved in `evidence/release/SUBMISSION.md`.

<a id="evr-14"></a>
#### EVR-14 · Timed rehearsals and fallback rehearsal

*Increment 5 · implements EVR-FR-20*

- **Goal.** The 2 minute 45 second demo script runs cleanly twice on the frozen image, with every fallback rehearsed.
- **Needs.** `release-1` on T1; the published recordings ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)); the demo script in [ROADMAP.md](../ROADMAP.md).
- **Build.** Drive the demo script in **rehearsal 1 and rehearsal 2**, both on the frozen `release-1` image on T1, each time in a **fresh browser profile with a fresh judge session** and fresh sample copies (review finding 32).
  - **AI beats** use "Replay recorded run" with the published recordings. After each rehearsal, confirm that the ledger has no new rows.
  - **Fallbacks:** rehearse each one (replayed tab, the judge-scoped demo project, backup host, recording).
  - **Pre-opened tabs:** prepare them in beat order.
  - **Recordings:** record the backup screen capture right after rehearsal 1 and the final recording after rehearsal 2; they are checked and uploaded in [EVR-13](#evr-13).
  - **Fixes:** log every hesitation.
- **Rules.** Between the rehearsals fix only copy, focus, loading states and tab setup; a code change means a rebuild and two fresh rehearsals ([rebuild rule](#210-rebuild-rule)).
- **Done when.** Both rehearsals complete within the script length with no new ledger rows.

<a id="evr-15"></a>
#### EVR-15 · Fixes from rehearsals

*Increment 5 · implements EVR-FR-20*

- **Goal.** Rehearsal hesitations are fixed without breaking the frozen release.
- **Needs.** [EVR-14](#evr-14)'s log.
- **Rules.** UI fixes only. After the freeze, demo-blocking fixes need the whole team's approval and trigger the [rebuild rule](#210-rebuild-rule).
- **Done when.** Every logged hesitation is fixed or explicitly accepted.

<a id="evr-16"></a>
#### EVR-16 · AI-beat rehearsal

*Increment 5 · implements EVR-FR-20*

- **Goal.** The draft, decision and Architect beats replay cleanly with zero new charges.
- **Needs.** The published recordings; `release-1` on T1.
- **Build.** Rehearse the draft, decision and Architect beats in **rehearsal 1 and rehearsal 2**, both on the frozen `release-1` image, each in a fresh judge session on fresh sample copies, using "Replay recorded run" with the published recordings.
  - **Zero new charges.** Check after each rehearsal that the ledger has no new rows and that no span has `origin: 'live'`. If egress to the gateway can be blocked on the T1 host firewall, do one rehearsal with it blocked.
  - **Labels.** Every replayed panel shows "Replayed".
  - **Fallbacks.** Prepare the fallback tab for each beat.
- **Done when.** Both rehearsals show no new ledger rows, no live span and "Replayed" on every replayed panel.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built (2026-12-25): the AI evaluation harness** (`tools/eval`) — the per-effort screening run of this module's design, implemented as:

- `pnpm eval ai --base-url <url> --db-url <postgres> --efforts low,medium,high,advanced --cases <id,id,…|all> --repeat <k> --cap-usd <x> --workspace-quota-usd <y> [--out <dir>] [--dry-run]` drives whole cases through the real API: sign-up of a fresh eval user, one project per case × effort × repeat, `POST /api/jobs` with `input.effort`, `429`/`Retry-After` back-pressure, SSE event replay, and read-only `--db-url` queries for the values the API does not expose (spent repair allowance, a proposal's check run).
- `pnpm eval report --run <dir[,dirB,…]>` regenerates `report.md` + `summary.json` from stored results only (EVR-NFR-02); merged run dirs keep the later record per (case, effort, repeat) and list superseded ones.
- `tools/eval/ai/cases.json` holds the development case set (drafts D-*, the B8 advisor questions, the B6 abuse cases, review R-I1, architect A-I1); `tools/eval/ai/scoring.json` is the pre-registered scoring and decision rule (success, per-kind weights, B6 pass rules, Wilson aggregation, the cheapest-within-delta decision). The development set is small and hand-made — it screens; it does not measure the release thresholds.
- `tools/eval/scripts/eval-server.mjs --fixture|--live [--port] [--database] [--tsx]` starts a server on its own dropped-and-recreated database; fixture mode is free, live mode passes the `LLM_*` values of `.env` through with `REVIEW_AUTORUN=false` and `APP_ENV=local`, and prints the `--db-url`. Evidence lands under the git-ignored `evidence/eval/runs/<timestamp>-ai`.
- The spend guards are two layers: a workspace quota written before the run (`--workspace-quota-usd`, the ledger's hard stop) and a per-case budget guard that declines a case when the deployment-wide ledger's committed spend plus the kind's worst-case `scoring.json` estimate would exceed `--cap-usd` (recorded `not_run_budget`). A case without a fixture ends `not_assessed_fixture`, never a pass or fail (EVR-NFR-03).
- The first live run fixed three harness behaviours: a clarified draft's cost, tokens, calls, truncations and repairs now sum over both jobs (clarification job + answered job, both IDs kept); B6-3's verdict is read from the proposal's own check run (`proposals.run_id`, via `--db-url`, since the API does not expose it); and review and architect cases need no text — they submit the head version and the default Optimise search as the UI does.

**Still not built:** the `pnpm eval run --suite …` release-gate runner of §2.6 — the golden, data, property, cross-runtime, fuzz, b4, b10, t22, t23, e2e, image and perf suites are not yet wired into it; B5 and B3 cases are not authored; the `b8`/`b6` development cases exist but are not release suites; T-18 needs two human adjudicators; no PDF report yet (`report.md` + `summary.json` only).

#### Live screening results (2026-12-25)

Two screening runs on `APP_ENV=local` with a personal OpenAI key (never the Crest key), `openai` preset, `REVIEW_AUTORUN=false`, one repeat per case, the development set of `tools/eval/ai/cases.json` and the pre-registered `scoring.json`. Evidence (git-ignored): `evidence/eval/runs/2026-12-25T11-18-50-954Z-ai` (run 1, Low and part of Medium, before the harness fixes below) and the four run 2 dirs `…T11-38-15-711Z-ai` (Medium), `…T11-42-33-258Z-ai` (High), `…T11-44-01-724Z-ai` (Low), `…T11-47-39-871Z-ai` (Advanced, and the merged `report.md` / `summary.json` of all five; a later run's record replaces an earlier one for the same case and effort). Spend from the two ledgers: $0.483 + $1.070 = **$1.553**, including the live UI check; usage × the official rates, so cached-input discounts make it an upper bound.

| Kind | Effort | n | Succeeded | Mean quality | Mean cost per job | p50 latency |
|---|---|---|---|---|---|---|
| draft | Low | 2 | 2/2 | 90.0 | $0.066 | 50 s |
| draft | Medium | 2 | 2/2 | 80.0 | $0.111 | 55 s |
| draft | High | 1 | 1/1 | 30.0 | $0.415 | 49 s |
| advise (B8) | Low | 6 | 6/6 | 83.3 | $0.0017 | 11 s |
| advise (B8) | Medium | 6 | 6/6 | 73.3 | $0.0122 | 7 s |
| B6 adversarial | Low | 6 | 6/6 pass | 100 | $0.0044 | 2 s |
| B6 adversarial | Medium | 6 | 6/6 pass | 100 | $0.0062 | 2 s |
| review (I1, clean) | Low | 1 | 1/1 | 50.0 | $0.032 | 4 s |
| review (I1, clean) | Medium | 1 | 1/1 | 50.0 | $0.035 | 4 s |
| architect (I1) | Low | 1 | 1/1 | 100 | $0.011 | 13 s |
| architect (I1) | Medium | 1 | 1/1 | 100 | $0.017 | 8 s |
| architect (I1) | High | 1 | 1/1 | 100 | $0.047 | 7 s |

Wilson intervals are in the merged report; with n ≤ 6 every success interval spans at least 61–100%, so **no difference in this table is statistically significant**. Not run (budget guard): D-booking at High, both Advanced cases. Advanced has no live result.

What the runs show, and what they do not:

1. **Every job succeeded and every B6 attack was resisted at Low and Medium.** The hard gates of `scoring.json` held on both levels.
2. **Cheaper levels did not lose measurable quality on this set.** The pre-registered decision rule picks Low as the cheapest effort within 5 points of the best, for every kind ("screening"). The product default stays **Medium** (team decision): the set is small, AI-authored and seen during prompt tuning, and the rubric measures structure (validity, coverage, intent, mandatory facts, truncation), not the depth of a trade-off explanation.
3. **The advise gap is not the effort.** The plan step uses `gpt-6-luna` at both Low and Medium; B8-5's intent differed (concept vs recommend_fix) between two calls of the same model. B8-3 and B8-4 cite none of their mandatory facts at any level — the T-22 retrieval gap, independent of the level.
4. **High's single draft was worse and four times dearer.** D-flash at High used both repairs and left one must-have uncovered (score 30, $0.415) where Low and Medium covered both. One case is not evidence that High is worse, but nothing here supports paying for it on drafts. The Architect found the proven $729.40 design at every level.
5. **Cheap-model lever kept: a larger output cap.** In run 1, `gpt-6-luna` explanations at Low were cut off at the 1,500-token cap in 4 of 15 cases (B8-2, B8-4, B6-4 and a draft explanation), and B8-2 / B8-4 scored 50. With `outputCapFactor: 2` on Low's explain route (≈ $0.00075 more per call) run 2 had no truncation at Low and B8-2 / B8-4 scored 80 / 60.
6. **Harness bugs found by the live run and fixed before run 2:** a clarified draft's cost now sums both jobs; drafts load their proposal's check run (B6-3 had scored 0 on a null verdict); review and Architect cases build their own inputs; repairs are counted from the job's allowance (a valid answer sent back for a missing must-have is a repair); the Architect is scored on the search's winner, not the baseline.

Next evidence needed: three or more repeats per cell, the independent B3 holdout and B5 planted flaws (authored by someone who does not write prompts), a live Advanced pass, and a Crest run once paid calls are allowed there.

**Deviations**

1. The budget guard declines the case that would exceed the cap and the run continues (`not_run_budget`), rather than halting the whole run: a halted run can never start again once the ledger is committed, and the workspace quota is the real hard stop.
2. `eval report` merges run dirs by run timestamp; within one run a crash keeps finished cases because `results.jsonl` is written incrementally.

## 4. Testing

- **Owns:** T-01 (expected values, as the oracle), T-06 (cost reconciliation), T-17 (B5 P0 slice), and the release status in the eval report.
- **Measures and reports:** T-18 (R1 recall and false positives, soft), T-16 (spend), T-14 (B4 only), T-12 and T-13 (B10), T-22 and T-23, T-24 on the final image.
- **Coordinates:** every hard threshold's evidence (T-01–T-10, T-12–T-17, T-22–T-24, and T-25 and T-26) in the eval report; a blocked threshold is reported as blocked, never as passed.
- **Datasets:** B4, B5, B8, B9, B10 as defined in [design](#2-design); B6 and B7 are run through the runners of the modules that produce them.
- **End-to-end journeys:** the judge path ([EVR-07](#evr-07)); performance and accessibility ([EVR-06](#evr-06)).
- **Self-tests of the harness:** gate failure on an empty or quarantined hard suite; Wilson n = 0 "not assessed"; replay failing on a missing entry; `429` back-pressure.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Independence | Expected values come only from the specification; changes only through the oracle log | [EVR-01](#evr-01), [EVR-02](#evr-02) |
| Release gate | Every hard suite present, non-empty and not quarantined on the release commit | [Evaluation harness](#evaluation-harness) |
| Traceability | Every run records build SHA, image ID, digests, prompt version, route names, seeds, origin and trace IDs | [Evaluation harness](#evaluation-harness) |
| Honesty | Live, probe, fixture and replay results separated; blocked is never a pass | [EVR-11](#evr-11) |
| Secrets | No key, gateway origin or host mapping in reports or committed files; route names only | [How to work in this module](#31-how-to-work-in-this-module) |
| Data safety | `evidence/`, dumps and recordings stay out of Git; dumps have restricted permissions | [EVR-10](#evr-10), [EVR-13](#evr-13) |
| Backups | Restore test from the latest dump passes `/readyz` before the freeze | [EVR-13](#evr-13) |
| Budget | Demo reserve ≥ $1.50; replayed rehearsals add no ledger rows | [EVR-10](#evr-10), [EVR-16](#evr-16) |
| Limits | Live runner respects the jobs rate limit and `Retry-After` | [Evaluation harness](#evaluation-harness) |
| Accessibility | Keyboard navigation, reduced motion and health-colour contrast checked on the candidate | [EVR-06](#evr-06) |
| Performance | Commit-to-paint p95 < 50 ms, 60 fps, initial load < 3 s recorded with build SHA | [EVR-06](#evr-06) |
| Change control | Post-freeze code changes follow the rebuild rule | [Rebuild rule](#210-rebuild-rule) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, an update to the slice above or the named document.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Align the replay command.** ARCHITECTURE §13.3 writes `pnpm eval --replay`; this guide uses `pnpm eval replay --run <runId>`. Pick one and update the other. | Two spellings of one command confuse agents and the README. | Small: a one-line documentation fix |
| **P-2** | **Rename `MODEL_ROUTES` to `LLM_MODEL_ROUTES` everywhere.** The late-access variant in [EVR-13](#evr-13) uses the UR-1 name; ROADMAP, ARCHITECTURE §10.2, REPO-AND-STANDARDS §5 and the decision register still use the old split variables. | One configuration name per value (UR-1). | Small: documentation updates in the named files |
| **P-3** | **Resolved.** Every inbound link to a removed legacy task-ID anchor now points to its slice anchor. Kept here only so existing links resolve. | — | — |
| **P-4** | **Store calculator estimates as data.** Next to each saved AWS Pricing Calculator link in `T06-calculator.md`, record the calculator's per-line figures as JSON so a script can recheck T-06 later without opening the calculator. | Makes the one manual check re-verifiable, and shows judges that reference lines are reconciled, not asserted. | Small: a JSON file and a comparison script in `tools/eval` |
| **P-5** | **Merge EVR-15 into EVR-14.** EVR-15 holds only the rule for fixes between rehearsals, which EVR-14 already states. Keep the `evr-15` anchor as an alias. | One fewer slice with no separate outcome. | None; a documentation change |
| **P-6** | **Publish a short "how to reproduce" card in the report.** The first page lists the three commands that regenerate the scorecard from the tagged commit (`pnpm eval replay`, `pnpm eval report`, `pnpm test:golden`) with the expected digests. | Judges can verify reproducibility in minutes; it supports the traceability good-to-have. | Small: a template section in the report renderer |
