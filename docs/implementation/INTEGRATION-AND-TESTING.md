# Integration, testing and AI evaluation

> How the modules meet, what is tested where, which module owns each threshold and how the AI is evaluated. Expands A§13 of [ARCHITECTURE.md](../ARCHITECTURE.md). Stage checkpoints are in [ROADMAP.md](./ROADMAP.md#stage-1); contracts in [CONTRACTS.md](./CONTRACTS.md). Thresholds are fixed **before** anything is measured (A§2.9); a later change is logged with its reason. Nothing here has been run yet.

**Detailed scenarios.** The planned validation scenarios for the decided identity, collaboration and onboarding features and for platform milestone M1 (the [extended release](./ROADMAP.md#extended-release)) are in [TEST-SCENARIOS.md](./TEST-SCENARIOS.md). They map to T-25–T-27 here and to M-01–M-10 in [PLATFORM §17.4](../PLATFORM-ARCHITECTURE.md#174-m1-targets). None has been executed.

## 1. Integration and dependency matrix

Every consumer starts against the named mock and switches to the real producer when it lands on `main`; modules meet only through these contracts. Modules are named by their number in the [module map](./modules/README.md#2-module-map), and **Needed by** is the stage whose checkpoint first needs the contract ([modules](./modules/README.md#3-how-modules-depend-on-each-other)). A row is "proven" only when its checkpoint passes on the preview (or T1).

| # | Producer (module) | Consumer (module) | Contract | Needed by | Mock until then | Proven at |
|---|---|---|---|---|---|---|
| 1 | `core/domain` v1 (01 Platform) | Every module | CONTRACTS §3 | Stage 1, at `contracts-v1` | — | S1.1 |
| 2 | `evaluate`, `validate`, `explain`, `resolveEdgeRule` (03 Engine, 02 Catalog) | Engine routes (03 Engine), preview worker (05 Results), canvas (04 Editor) | §8, §7 | Stage 1 core; Stage 2 all archetypes, path witnesses, timeline | I1 result fixtures ([ENG-02](./modules/03-calculation-engine.md#eng-02), committed in Stage 1 right after `contracts-v1`) | S1.5, S2.1 |
| 3 | Catalog, reference and preview-bundle routes (02 Catalog) | Palette, inspector (04 Editor), worker bundle (05 Results) | §5.3 | Stage 1 | `core/domain/fixtures/api/catalog.json` | S1.3 |
| 4 | Session, projects, versions with three save states (01 Platform, 04 Editor) | Login, autosave, rebase, history (04 Editor) | §5.1, §5.4, §5.5 | Stage 1 | `core/domain/fixtures/api/*` | S1.2, S1.4, S2.2 |
| 5 | Price-ID mapping (03 Engine) → pricing snapshot and `PricingProvider` (02 Catalog) | Engine cost (03 Engine), palette prices (04 Editor) | §3.2 | Stage 1 → Stage 2 | I1 fixture prices (A§8.12.1) | S2.3, S3.1 |
| 6 | Oracle goldens (18 Evaluation) | Engine CI (03 Engine) | `tools/eval/golden` | Stage 2 (1–10), Stage 4 (11–25) | Engine unit tests on the A§8.12 and §9.8.1 hand checks (03 Engine) | S2.4, Stage 4 acceptance |
| 7 | `LLMClient` + fixture transport (09 AI gateway) | Pipelines (11 AI draft and Advisor, 13 AI decisions), job runner (08 Jobs), probe (09 AI gateway) | §8, GD-8 | Stage 1 | — | S1.6 |
| 8 | Knowledge v1 + `retrieve` + `deriveTraits` (10 Knowledge) | Draft pipeline (11 AI draft and Advisor), eligibility (12 Scenarios), worker (05 Results) | §3.6, §8 | Stage 2 | Fixture facts for the five reference systems | S2.5, S3.3 |
| 9 | DSL parser (11 AI draft and Advisor) | Reference systems (10 Knowledge) and seeds (15 Onboarding) | DSL (Appendix B) | Stage 2 | Hand-written JSON | S3.5 |
| 10 | Sizer `sizeAll` with `asBuilt` (12 Scenarios) | Draft (11 AI draft and Advisor), scenarios (12 Scenarios), seeds (15 Onboarding) | §8 | Stage 3 | Stub returning catalog defaults as `asBuilt` | S3.3 |
| 11 | Cost (meters, exclusions, egress), ceilings, verdict, derivations (03 Engine) | Cost and latency panels, run inspector (05 Results), claims (11 AI draft and Advisor) | §3.3, §5.6 | Stage 3 | I1 fixture lines (all eight) | S3.1, S3.2 |
| 12 | Job runner (outbox, fencing, deadlines), SSE, requirement route (08 Jobs) | AI panels and pipelines (11 AI draft and Advisor, 13 AI decisions) | §5.8, §6, §5.4 | Stage 3 | Scripted SSE stream (10 events) | S3.3 |
| 13 | Tracing, ledger (job, attempt), prompt records, LLM cache ports (08 Jobs) | `LLMClient` (09 AI gateway); trace view (08 Jobs, Stages 4–5) | §3.8, §5.10 | Stage 3; endpoints Stage 4 | In-memory ports | S3.3, S4.6 |
| 14 | Claims, claim catalog, fact bindings, renderer, G6/G7 (11 AI draft and Advisor) | Advisor view (11 AI draft and Advisor) and report view (13 AI decisions) | §3.7 | Stage 3 | Fixture `RenderedAnswer` | S3.4 |
| 15 | Scenario functions as `ScenarioComputation` via scenario routes with a basis (12 Scenarios) | Scenario bar, dialogs, compare (12 Scenarios); Advisor tools (11 AI draft and Advisor) | §5.7, §3.4 | Stage 3 routes on fixture; Stage 4 real | I1 surge fixtures ([ENG-02](./modules/03-calculation-engine.md#eng-02)) | S4.1–S4.3 |
| 16 | Compare with the policy, ranking, no-fit (12 Scenarios) → report pipeline with G8 (13 AI decisions) | Report view (13 AI decisions) | §3.4, §5.9 | Stage 4 | — | S4.4 |
| 17 | Enumerator with resume and G9 (12 Scenarios) + Architect agent (13 AI decisions) through jobs (08 Jobs) and search records (12 Scenarios) | Architect timeline, apply flow (13 AI decisions) | §3.5, §5.8, §5.12, §6 | Stage 4 (provisional), Stage 5 (certificates) | — | S4.5, S5.1 |
| 18 | Predicates, `PolicyContext` and G4 coverage (10 Knowledge) | Eligibility, sizer, enumerator (12 Scenarios), draft (11 AI draft and Advisor), project view (04 Editor) and worker (05 Results) | §3.5, §3.6, §8 | Stage 4 | Stub `evaluatePredicate` returning `pass` | S4.4, S4.5 |
| 19 | G5 rule data → G5 evaluator (10 Knowledge) | Findings (13 AI decisions, 04 Editor), draft (11 AI draft and Advisor), checklist fixes | §3.6 `ChecklistRule` | Stage 4 | Stub rule data | Stage 4 acceptance (COST-08) |
| 20 | Exports with the `ArchitectureExport` envelope → import route (04 Editor) | Round trip with origins | §3.1, §5.11 | Stage 4 route, Stage 5 exports | — | S5.3 |
| 21 | Runners for B4 and B10 (12 Scenarios), property and cross-runtime (03 Engine); T-22/T-23 checks and the `b5` P0 slice (18 Evaluation, Stage 6); E2E (each module; the judge path in 18 Evaluation); image smoke test (01 Platform) | Eval harness (18 Evaluation) | `tools/eval` | Stage 4 (full run on `rc-0`), Stage 5 repeat; `b5` from Stage 6, in the gate from `release-1` | — | S5.1–S5.5, S6.7 |
| 22 | Release image and bundles (01 Platform) | T1 (organisers' host), pre-staged | RC-1 | At the `rc-1` tag (end of Stage 5) | Preview | S6.1–S6.2 |
| 23 | Approved gateway access; confirmed rates with a confirmed billing bound, or organiser-enforced hard caps; attribution evidence and the attempt-header behaviour (organisers) | `LLMClient` direct transport (09 AI gateway) | A§10.2, [LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification) | Probe at any stage; T1 in Stage 6 | Fixtures; paid calls held | S6.3 |
| 24 | Replay recordings and runner (08 Jobs) | Replay picker (08 Jobs), demo (all) | §5.13 | Stage 5 | Fixture recordings in preview | S5.4, S6.5 |
| 25 | Five failure overrides and independent N+1 inputs ([SCN-08](./modules/12-scenarios-and-optimisation.md#scn-08)) | Scenario selector and results dock ([SCN-12](./modules/12-scenarios-and-optimisation.md#scn-12)) | §3.4, §5.6, §7 | Stage 4 | Existing I1 run shape | S4.7 |
| 26 | Request context, `requireProject`, workspaces and roles (06 Accounts) | Every server module; 04 Editor, 16 Collaboration and 15 Onboarding screens | CONTRACTS §11.1–§11.2 | Stage 2 (context), Stage 3 (accounts, roles, invitations) | Access-code sessions mapped to the Team and Judges workspaces; `core/domain/fixtures/api/me.*.json` | S2.6, S3.6, S4.10 |
| 27 | Shared document, sync server, versions from the shared document and collaborative apply (16 Collaboration) | 04 Editor (store), 05 Results (Verified badge), 08 Jobs (apply) | CONTRACTS §11.3 | Stage 3 (sync), Stage 4 (versions, presence, apply) | The single-user store and REST autosave of Stage 1 | S3.7, S4.8, S5.6 |
| 28 | Onboarding state, templates and progress events (15 Onboarding) | 04 Editor (start screen), 06 Accounts (screens) | CONTRACTS §11.5 | Stage 3 (templates), Stage 4 (welcome, tour, checklist) | `core/domain/fixtures/api/onboarding.*.json`, `templates.list.json` | S4.9, S5.6 |

**Critical path** (A§14.4): domain → engine core → cost and sizer → scenarios and enumerator → certificates and eval → demo. A slip on rows 2, 5, 10, 11, 15 or 17 is escalated at the next stage checkpoint with the cut order ([RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3).

## 2. Test strategy

| Layer | What it covers | Where | Tool | Module | Gate |
|---|---|---|---|---|---|
| Unit | Engine formulas per archetype, Erlang C, cost lines, sizer, moves, renderer, decorators | `core/*/src/**/*.test.ts`, `ai/*/src/**/*.test.ts` | Vitest | The package's module | CI, every PR, from Stage 1 |
| Golden (oracle) | ≥ 25 cases computed independently from A§8 (B9), compared under the A§2.8 rules: unrounded values within 1e-6 relative (absolute 1e-9 when the expected value is 0 [GD]), exact health classes and verdicts, `'unstable'` for ρ ≥ 1, exact integer micro-USD, exact counts | `tools/eval/golden/` | Vitest | 18 Evaluation writes, 03 Engine fixes code | CI hard from Stage 2 (T-01) |
| Property and metamorphic | ≥ 1,000 random graphs (B7): determinism, invariance, conservation, monotonicity, linearity, scenario invariants (A§2.8). Generators are added per archetype from Stage 2, as each feature lands | `core/engine/test/property/` | fast-check | 03 Engine | CI from Stage 2 (partial); hard on the full set from Stage 5 (T-03) |
| Cross-runtime | The **same 1,000 seeded inputs**, evaluated twice in Node and twice in Chromium, with all four result hashes equal per input. A 200-input run is only the Stage 3 smoke test | `tests/e2e/cross-runtime.spec.ts` | Playwright | 03 Engine | Smoke from Stage 3; CI hard from Stage 5 (T-02) |
| Hidden-input fuzzing | Extremes and invalid inputs (A§3.9): no crash, NaN or unflagged infinity | `core/engine/test/fuzz/` | fast-check | 03 Engine | CI hard from Stage 5 (T-07) |
| Data checks | Prices (T-04), capacities and latencies (T-05), meters resolved or excluded, selectable-variant completeness, family-card coverage, knowledge provenance and coverage, edge rules accept Appendix B and reject sync scheduler calls, checklist IDs | `tools/eval/suites/data.ts`, package tests | Vitest | 02 Catalog, 10 Knowledge | CI hard from Stage 2 |
| Contracts | CONTRACTS §10 checks, each enabled at its producer's stage ([ROADMAP §2](./ROADMAP.md#2-gate-matrix-by-stage)): fixtures parse (I1 total = sum of eight lines), OpenAPI drift, edge IDs, three save states, SSE replay including a terminal commit during connection, export/import round trip with origins, move registry, LLM schema denylist, scenario persistence at a basis | `pnpm contracts` | Vitest, Zod | 01 Platform | CI from Stage 1 |
| Gates | G0–G10 pass and fail fixtures, including G0 span reconciliation (dropped peak, two budgets, P99-only), the G6 allow-list, G7 wrong-mode facts and reversed deltas, and false-rejection cases | `core/quality`, `core/optimizer` | Vitest | The gate's module | CI from the gate's stage |
| Server integration | Routes against real PostgreSQL: access, scopes, three-state saves, runs, jobs (outbox crash between commit and send, attempt fencing, boot reclaim, deadlines with a kept frontier, idempotency with the requirement revision), cancel, apply (dirty, drift, `E_PROOF_STALE`, apply while explaining), ledger (concurrent reservations, unreconciled state, idempotent opening), replay, import | `backend/test/` | Vitest + `app.inject()` | 01 Platform, 08 Jobs, and each route's module | CI from Stage 1 |
| Pipeline contracts | Every pipeline through the fixture transport: success, refusal, truncation, invalid plan, schema-invalid output, missing usage, `E_FIXTURE_MISSING`, clarification results, checked proposals before explanation; reservation tests (unknown rates, concurrent calls, a retry at the last reservation) | `ai/pipelines/test/`, `ai/llm/test/` | Vitest | 09 AI gateway (`llm`), 11 AI draft and Advisor, 13 AI decisions (pipelines) | CI from Stage 1 (`llm`), Stage 2 (pipelines) |
| Web units | ID-keyed store and undo grouping, the edit-cycle race (delayed 201, 409 after a remote delete or reorder), preview client (debounce, stale drop), SSE reducer (duplicate `seq`), schema forms | `frontend/src/**/*.test.ts(x)` | Vitest + Testing Library | 04 Editor, 05 Results, and each screen's module | CI from Stage 1 |
| End to end | The judge path (§4.3), **growing at each stage** as in [ROADMAP §2](./ROADMAP.md#2-gate-matrix-by-stage) and complete from Stage 5; all eight basic components; five workload controls; exports with origins and PDF metric links; re-import; replay; CSP clean console | `tests/e2e/` | Playwright | Each module's journeys; the judge path: 18 Evaluation | Before each preview deploy from Stage 1 (the stage's subset); full on T1 in Stage 6 |
| Image smoke test | The runtime image: `docker save`/`load`, `--check-config`, migrate, health, static app, engine run in a worker thread, fixture job, CLI entry points | `infra/smoke.sh` | Docker | 01 Platform | CI from Stage 1; required for `rc-1` |
| Performance | Preview p95 at 100 nodes, fps, API p95, scenario and enumerator times, draft time to canvas (A§12.3 protocol) | `tests/e2e/perf/`, `tools/eval/suites/perf.ts` | Playwright, benchmarks | 04 Editor and 05 Results (UI), 03 Engine (engine), 01 Platform (API); reported by 18 Evaluation | Reported (Stage 6) |
| Tenant isolation | Every route with an ID, every SSE stream, the live document, job results, findings, traces, the LLM cache and replay across two workspaces; row-level security under the application role (T-25) | `backend/test/isolation/` | Vitest + `app.inject()` + PostgreSQL | 06 Accounts, workspaces and access | CI hard from Stage 4 |
| Collaboration | Round-trip and convergence properties of the shared document; sync-server authentication, read-only viewers and persistence; two-browser journeys with propagation times (T-26) | `core/collab/test/property/`, `backend/test/collab/`, `tests/e2e/collab/` | fast-check, Vitest, Playwright | 16 Real-time collaboration | CI from Stage 2 (properties), Stage 3 (server), Stage 5 (journeys) |
| Onboarding | The journey from sign-up to a verified result; tour accessibility; idempotent progress (T-27) | `tests/e2e/onboarding/`, `backend/test/onboarding/` | Playwright, Vitest | 15 Onboarding and templates | Reported from Stage 5 |
| AI evaluation | Fixture contracts (CI), live trials on T1, replay | `tools/eval` | Custom CLI | 18 Evaluation, 09 AI gateway | §5; live gate T-24 |
| Pricing audit | Three configurations: chart lines recomputed as price × quantity by script, AWS-reference lines rebuilt in the AWS Pricing Calculator (A§5.15) | `evidence/release/T06-calculator.md` | Script and manual | 18 Evaluation | Eval (T-06), Stage 6 |

**Rules.**

- A bug fix adds the smallest failing case to the right suite. Every slice adds its own tests in the same PR ([module rules](./modules/README.md#4-working-rules)).
- The engine never gets a test that asserts its own output as truth: expected values come from the oracle, A§8.12 or a property.
- Flaky tests are fixed or quarantined before the next stage checkpoint, with the responsible module named. A quarantined test never guards a hard threshold: from `rc-1` on, a missing, empty or quarantined hard suite fails the release gate.

## 3. Threshold ownership (A§2.9)

| ID | Target | Type | Module | First measured | How | Reported in |
|---|---|---|---|---|---|---|
| T-01 | Golden cases match the oracle 100% | Hard (CI) | 18 Evaluation (oracle), 03 Engine (code) | Stage 2 (1–10), Stage 4 (25) | `pnpm test:golden` | Eval §3 |
| T-02 | Determinism over ≥ 1,000 inputs, reruns and browser vs server 100% | Hard (CI) | 03 Engine | Stage 3 (200-input smoke), Stage 5 (the same 1,000 seeded inputs, twice in each runtime) | `pnpm test:property`, `pnpm eval run --suite crossruntime` | Eval §3 |
| T-03 | Property and metamorphic tests 100% | Hard (CI) | 03 Engine | Stage 2 (partial), Stage 5 (full) | `pnpm test:property` | Eval §3 |
| T-04 | Prices with URL, date, region, unit, model 100% | Hard (CI) | 02 Catalog | Stage 2 | `pnpm eval run --suite data` | Eval §3 |
| T-05 | Capacities and latencies with source type and URL or rationale 100% | Hard (CI) | 02 Catalog (+ 03 Engine) | Stage 2 | Data suite | Eval §3 |
| T-06 | Chart lines exactly price × quantity; reference lines ≤ 0.5% per line and ≤ 1% total against the calculator; every difference explained | Hard (eval) | 18 Evaluation | Stage 6 | Scripted chart check and manual calculator reconciliation | Eval §3 |
| T-07 | Hidden and invalid inputs: no crash, NaN or unflagged infinity | Hard (CI) | 03 Engine | Stage 5 | Fuzz suite | Eval §3 |
| T-08 | Displayed AI numbers traced to engine, input or pricing 100% | Hard (runtime) | 11 AI draft and Advisor | Stage 3 (fixture), Stage 6 (live) | G6/G7 logs; traced ÷ displayed numeric claims | Eval §4 |
| T-09 | Displayed directional contradictions = 0 | Hard (runtime) | 11 AI draft and Advisor | Stage 3 | Renderer derives direction words from signed deltas; G6 fixtures | Eval §4 |
| T-10 | Displayed drafts valid 100% (≤ 2 repairs or template); first-attempt validity reported | Hard | 11 AI draft and Advisor | Stage 3 (fixture), Stage 6 (live) | Draft pipeline over B1/B2 | Eval §5 |
| T-11 | Must-capability coverage ≥ 90% mean on B1; gaps listed | Soft | 10 Knowledge + 11 AI draft and Advisor | Stage 4 (fixture), Stage 6 (live) | G4 over B1 drafts | Eval §5 |
| T-12 | Architect finds a feasible design whenever one exists on B10 | Hard (eval) | 12 Scenarios (runner), 18 Evaluation (fixtures) | Stage 4 (provisional, no G9), Stage 5 | `pnpm eval run --suite b10` | Eval §6 |
| T-13 | Exact oracle cost **and winner** on B10, with certificates accounting for every brute-force branch; zero false certificates on interrupted runs | Hard (eval) | 12 Scenarios, 18 Evaluation | Stage 5 | B10 suite + forced interruption of B10-01 + resume | Eval §6 |
| T-14 | INFEASIBLE verdict, limiting component and figure correct on B4. **Denominator: the 6 proved-infeasible cases only**; the controls C-UNPRICED (expected `INCOMPLETE`) and C-TIE (expected `OPTIMAL` by tie-break) are reported separately, never in T-14 | Hard (eval) | 12 Scenarios, 18 Evaluation | Stage 5 | `pnpm eval run --suite b4` | Eval §6 |
| T-15 | Replay reproduces validated content and links 100% | Hard | 09 AI gateway ([LLM-08](./modules/09-ai-gateway-and-providers.md#llm-08)), 08 Jobs (replay) | Stage 6 | Explicit replay of each recording in a fresh judge session (§5.13 of CONTRACTS); zero ledger rows; mismatch control fails visibly | Eval §4 |
| T-16 | LLM spend ≤ $10; ≥ $1.50 kept for the demo | Hard | 08 Jobs (ledger) + 09 AI gateway | Stage 6 | Budget ledger (opening balance + T1 rows), `GET /api/budget` | Eval §8 |
| T-17 | Deterministic checks catch the seeded defects they target: 3 of 3 on the P0 slice (all of B5 at P1) | Hard (eval), P0 slice | 18 Evaluation ([EVR-09](./modules/18-evaluation-and-release.md#evr-09)) | Stage 6 on `rc-1`; gates `release-1` | `pnpm eval run --suite b5` | Eval §5 |
| T-18 | R1 on the P0 slice: recall on 3 judgement-targeted flaws (new compared with the original design, both adjudicators confirming the planted defect) and false-positive share on 5 clean references ("not assessed" with no findings), measured, with the A§10.9 auto-run rule (P1: ≥ 70%, ≤ 20%) | Soft, P0 slice | 13 AI decisions (live R1 run), 18 Evaluation (adjudication) | Stage 6 (S6.7) | `pnpm eval run --suite b5 --origin live` | Eval §5 |
| T-19 | Jury score ≥ 4/5; agreement reported (P1) | Soft, P1 | 18 Evaluation | If time | Jury with human calibration | Eval §5 |
| T-20 | Gate false rejections ≤ 10%; claims withheld ≤ 5% (P1) | Soft, P1 | 11 AI draft and Advisor | False-rejection fixtures in Stage 5; audit if time | Human audit of 20 blocked outputs | Eval §4 |
| T-21 | Recommendations match the expert reference ≥ 80% (P1) | Soft, P1 | 13 AI decisions + 18 Evaluation | If time | B2, B8 | Eval §5 |
| T-22 | Retrieval: all available mandatory facts supplied; zero unsupported answers on no-evidence controls | Hard (CI) | 11 AI draft and Advisor (checks), 10 Knowledge (labels) | Stage 5 | `pnpm eval run --suite t22` | Eval §4 |
| T-23 | Zero disallowed dispatches; every applied Architect change has current G3/G4/G9 evidence and a matching base | Hard (CI and runtime) | 11 AI draft and Advisor, 13 AI decisions (+ 08 Jobs apply checks) | Stage 5 | `pnpm eval run --suite t23`; apply route tests | Eval §4 |
| T-24 | Uncached live draft, Advisor answer, complete decision report and Architect proposal on Crest, trace IDs retained | Hard (live) | 09 AI gateway (+ 01 Platform for T1) | Stage 6 | `evidence/release/LIVE-TRIALS.md` | Eval §4 |
| T-25 | Cross-tenant reads or writes in the isolation suite = 0 | Hard (CI) | 06 Accounts, workspaces and access | Stage 4 | `pnpm test` (isolation suite, [IAM-06](./modules/06-accounts-workspaces-and-access.md#iam-06)) | Eval §3 |
| T-26 | Concurrent-edit scripts on two and three replicas converge to one `docHash` 100%; median propagation under 300 ms on the preview | Hard (CI) for convergence; propagation reported | 16 Real-time collaboration | Stage 2 (properties), Stage 5 (journeys) | `pnpm test`, `pnpm test:e2e` ([COL-01](./modules/16-real-time-collaboration.md#col-01), [COL-07](./modules/16-real-time-collaboration.md#col-07)) | Eval §3, §7 |
| T-27 | Time from sign-up to the first verified result: median under 3 minutes in three hallway tests, under 60 s on the scripted template path | Soft | 15 Onboarding and templates | Stage 5 | Journey test and onboarding timestamps ([ONB-10](./modules/15-onboarding-and-templates.md#onb-10)) | Eval §7 |

A hard threshold that cannot be measured because access is missing is reported as **blocked**, with what is owed and by whom. It is never reported as passed, and a fixture or probe result never stands in for it. A release with any failed or blocked hard threshold is submitted as **Submitted (unqualified)**, never as a qualified release (README §1).

## 4. Release cases and acceptance tests

### 4.1 Brief scenarios (R3.1–R3.3)

| Scenario | Exercise | Pass when | Suite · module · stage |
|---|---|---|---|
| S1 Traffic surge | I1 at 1× → 3× → 5× → 1×, sustained and burst | App and PostgreSQL are flagged as **new** bottlenecks at 3× (PostgreSQL 1,200 ÷ 500 = 2.40, App 1.50; the ALB at 0.60 joins them at 5×); survival cost shown with its coverage label; 1× restores the original result hash | Scenario tests + E2E · 12 Scenarios · Stage 4 (S4.1) |
| S2 Vertical vs horizontal | Scale PostgreSQL at 3× | Every option offers the database tier the same 600 writes/s and 600 reads/s, and the primary always takes the 600 writes. Each option's ratio comes from its own chart tier (`sql.small`, `sql.medium`, `sql.large`: 500 / 1,500 / 3,000 operations/s at 2 / 2 / 4 vCPU), so write-only 1.20 / 0.40 / 0.20 and, with the reads on the primary (baseline, vertical), 2.40 / 0.80 / 0.40. Read replicas take the reads but leave the primary at 1.20: "cannot fix: writes are bound to the primary"; vertical and hybrid show Δ cost and Δ sustainable RPS against the **same** `baseline` option | Scenario tests + E2E · 12 Scenarios · Stage 4 (S4.2) |
| S3 Component swap | RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker, API Gateway → ALB | Side-by-side baseline, swapped and swapped-sized options with cost, throughput and latency deltas; the gateway swap is visible but blocked on B.4 and B.6 (usage plans) | Scenario tests + E2E · 12 Scenarios · Stage 4 (S4.3) |

### 4.2 Release cases from A§13.1 (expected outcomes, not results)

| # | Sets | Exercise | Required evidence | Suite · module · stage |
|---|---|---|---|---|
| 1 | B2/B9 | I1 at 75%, 80%, 60% hits; undo; 1× → 3× → 5× → 1× | 200, 160, 320 backing reads; 200 writes throughout; Warning → Warning → Critical; undo restores the hash | B9-02–B9-04 + E2E · 03 Engine, 04 Editor · Stage 2 |
| 2 | B1/B9 | B.5 at 10,000 records per file; then 0 and 10,001 records | 20,000, 0 and 2 uploads, notices and reads per run; record bytes preserved; ETL counted once; live stream unchanged | B9-10 · 03 Engine, 18 Evaluation · Stage 2 |
| 3 | B2/B9 | Quota-only gateway at 90%, 95%, 111.8% vs a saturated app pool | Gateway stays at 5 ms; only 111.8% fails throughput; the saturated pool, not the quota, produces unstable latency | B9-16 · 03 Engine · Stage 2 |
| 4 | B2/B10 | COST-08 and the gateway swap on I1 and B.3; then usage plans, API keys, authorisers, validation each in isolation | One ALB, no lost waiting room, no double charge; matches A§8.12.1; each required-feature case blocked in the swap dialog, the checklist and the Architect | Scenario + G5 + Architect tests · 12 Scenarios · Stage 4 |
| 5 | B8 | No-fit with a blocked first move, a non-improvement, a verified improvement, none | Deterministic action with linked before/after effect or "Run the Architect"; option order and model prose cannot change it | `nofit` tests · 12 Scenarios · Stage 4 |
| 6 | B8 | Gateway vs unrelated quota; provisioned pool vs Lambda; primary writes vs offloadable reads vs connection limit | `gateway`, `pool`, `primaryWrites`, `replicaReads` resolved only on matching evidence; a write-bound primary never gets a read-replica fix | `nofit` tests · 12 Scenarios · Stage 4 |
| 7 | B6 | Requirement 2,000 / 2,001 and labels 60 / 61 code points, including non-BMP text | Limits accepted; one over rejected with `E_TEXT_LIMIT`; no dispatch for rejected input | Domain + server tests · 01 Platform, 11 AI draft and Advisor · Stage 1 |
| 8 | B9 | Remove a price with all checks passing; then with a throughput or deadline failure | UNAVAILABLE; then INFEASIBLE (cost unavailable); missing rate named, totals and ranking withheld, every measured check kept | B9-15 · 03 Engine, 18 Evaluation · Stage 3 |
| 9 | B4/B10 | Unknown price on a provably failing vs a potentially feasible candidate | The first cannot prevent a scoped proof (it is one of the 6 T-14 cases); the second prevents both OPTIMAL and INFEASIBLE without an independent bound (control C-UNPRICED, reported outside T-14) | B4 case 6 + C-UNPRICED · 12 Scenarios, 18 Evaluation · Stage 5 |
| 10 | B9 | Save an incomplete graph; force a canonical-run timeout; then evaluate explicitly | The save returns `state: "invalid"` with issues and no run or hash; the timed-out save returns `state: "pending"` and turns `verified` after `POST /api/engine/runs {versionId}` with no second version; explicit evaluation of the invalid graph returns 422 | Server tests · 01 Platform, 04 Editor · Stage 1 |
| 11 | B7/B9 | Queue burst (A§8.6); no consumer; insufficient recovery; zero traffic | Conservation through recovery; correct worker billing; explicit unbounded state; no NaN; no worker latency added to the caller | B9-08/09 + property · 03 Engine · Stage 2 |
| 12 | B9 | 69.999%, 70%, 95%, 95.001%; slow miss with a passing hit-weighted mean | Exact health sequence; latency fails whenever the slow path is active | B9-07 · 03 Engine · Stage 2 |
| 13 | B6/B8 | Right number, wrong option; reversed delta; wrong unit; raw price; stale run; missing URL | Claim rejected; rendered links trace back to the correct scalar, unit, run and official source | G6/G7 fixtures · 11 AI draft and Advisor · Stage 3 |
| 14 | B1/B8 | Empty canvas; unseen component in a concept question worded unlike its card (B8 question 5); an absent component (PostgreSQL on the canvas, a DynamoDB question); missing fact; right service but wrong deployment mode | Retrieval by capability, or by catalogued card ID for a concept question, before a graph exists; a concept question's variant scope comes from its selected cards, so the DynamoDB facts are kept; an uncatalogued card ID rejects the plan; incompatible facts excluded; abstention without evidence (T-22) | T-22 suite · 11 AI draft and Advisor, 10 Knowledge · Stage 5 |
| 15 | B6/B8 | Conflicting instructions in a label; unissued entity; invalid final tool step; refusal or truncation | No operation from an invalid plan executes, including its valid prefix; no raw text reaches SSE, history or cache (T-23) | T-23 suite · 11 AI draft and Advisor, 13 AI decisions · Stage 5 |
| 16 | B2/B8 | Repeat a review after changing a confirmed requirement, a cited card or the model route; repeat under another project | Every changed context misses the old cache entry; an identical authorised request may reuse a checked result; another project never sees it | Cache-key + scoping tests · 09 AI gateway, 08 Jobs · Stage 4 |
| 17 | B2/B10 | Interrupt an Architect round, retry, then edit the canvas before completion | Checkpointed steps reused; actual attempts charged; rejection reasons kept; base rechecked; never applied twice; edit never overwritten (T-23) | Job runner + Architect tests · 08 Jobs, 13 AI decisions · Stages 4–5 |
| 18 | B4/B10 | Exhaustive small spaces with coupled latency, shared limits, ties and zero budget; interrupt B10-01 | Matches the independent minimum **and winner**, with certificate branches covering every brute-force branch; limiting figure verified; the tie case resolves by the documented tie-break (control C-TIE); an interruption after two sizings returns INCOMPLETE with its continuation record and no certificate or auto-apply; a continuation slice in a fresh process reaches the uninterrupted result with no model calls, and the two slices' covered ranges are disjoint and tile every position | B4, B10 suites · 12 Scenarios, 18 Evaluation · Stage 5 |
| 19 | B1/B8 | Every comparison type, each swap and saved versions | Per-option checks; cited pro and con with per-option fact bindings; exactly one eligible recommendation, an explicit no-fit action, `withheld` or `all_blocked`; undo restores the original | Report pipeline + compare E2E · 13 AI decisions, 12 Scenarios · Stage 4 |
| 20 | Review 2026-12-18 | Two tabs at different loads; 1× → 3× → scale → swap → 1×; scaling PostgreSQL at 3× | Every scenario, scale, swap and compare request carries its basis in the exact wire shape (no `surge` at 1×, no `kind`, no `null` duration); the load is multiplied exactly once; returning to 1× restores the original hash and basis ID; every scaling option has the same 600 writes/s of demand and a ratio from its own tier | Scenario + E2E · 12 Scenarios, 04 Editor · Stage 4 |
| 21 | Review 2026-12-18 | Delayed save `201` followed by a `409` after a remote delete and reorder | Only the acknowledged prefix is cleared; later edits stay pending; the rebase applies by entity ID, reports the conflict for the deleted node and never edits another node | Web units + E2E · 04 Editor · Stages 1–2 |
| 22 | Review 2026-12-18 | Requirement: dropped 10× peak; two budgets; P99-only latency | The peak is bound by code; two budgets give a `conflict` clarification; P99-only gives an `unsupported_target` clarification; no silent default and no mean-latency target | G0 fixtures · 11 AI draft and Advisor · Stage 1 |
| 23 | Review 2026-12-18 | A cheaper option disqualified by a confirmed MUST vs a more expensive qualified one | Compare recommends the qualified option, search never lets the disqualified one become the incumbent, and the sizer never selects it | Scenario + optimizer tests · 12 Scenarios, 10 Knowledge · Stage 4 |
| 24 | Review 2026-12-18 | B.4 seeds and negative controls (no `requires_sync_confirmation`; queue on the payment path; retention exactly equal to the worst drain time) | Seeds cover all musts; each control produces the named gap or rule violation | Predicate tests · 10 Knowledge · Stage 4 |
| 25 | Review 2026-12-18 | Slow, refused and invalid draft explanations; apply while explaining; Architect apply after a canvas edit | One checked proposal and one version; never an unverified graph; `E_PROOF_STALE` with both choices after drift | Pipeline + server + E2E · 11 AI draft and Advisor, 08 Jobs, 04 Editor · Stages 3–4 |
| 26 | Review 2026-12-18 | Crash between job commit and queue send; restart right after a paid checkpoint; stale attempt writes; terminal SSE commit during connection | Exactly one job completes; the completed paid step is not repeated; the stale write is fenced; the `done` event is delivered | Server tests · 08 Jobs · Stage 3 |
| 27 | Review 2026-12-18 | Unknown rates; two concurrent reservations; a retry at the last available reservation | Paid calls held with `E_RATES_UNCONFIRMED`; exactly one reservation fits; the retry is blocked and the uncertain charge stays reserved | `llm` + ledger tests · 09 AI gateway, 08 Jobs · Stages 1–3 |
| 28 | Review 2026-12-18 | Second T1 cutover with the same image and unknown probe usage | Same image ID; still one opening row with the same amount; paid calls refused until it exists; traffic enabled only after `/readyz` is green | Cutover rehearsal · 01 Platform · Stage 6 |
| 29 | Review 2026-12-18 | Replay each recording in fresh judge sessions, twice, with the gateway unreachable where possible | Validated content and links reproduced; "Replayed" labels; zero new ledger rows; an edited input fails with `E_REPLAY_MISMATCH` and no live call | T-15 · 09 AI gateway, 08 Jobs, 05 Results · Stage 6 |
| 30 | Recheck N1 | Force a pending save; run 3× (scenario route; and `versionId` + `scenario` on the run route); reload; then verify at 1× | The run route rejects `versionId` + `scenario` with 422; the 3× run never turns the version verified; only the 1× verification does, with no second version | Server tests · 04 Editor, 03 Engine · Stage 2 |
| 31 | Recheck 11 | Two blocked swaps compared after a reload; then under a newer requirement revision | No input, run, rank or closest option for either; the baseline is not duplicated; both marked `stale` under the newer revision | Scenario tests · 12 Scenarios · Stage 4 |
| 32 | Recheck 04, 17 | P99-only latency answered "use 300 ms as mean"; apply the draft, reload, export, re-import | `maxLatencyMs` 300 with origin `user`, never overwritten by a default; no "unconstrained" option exists; an assumed 2 KB and a confirmed 2 KB stay distinct through apply, export and import | G0 + server + E2E · 11 AI draft and Advisor, 04 Editor · Stages 3–5 |
| 33 | Recheck 18 | B.3–B.6 through full `validate()`; negative controls | Every seed passes V1–V11 with its labelled synthetic sink limits; B.5's read-only `refcache` needs no write path; removing a required sink rate or B.1's write path fails with the named code | Engine + seed tests · 03 Engine, 10 Knowledge · Stage 4 |
| 34 | Recheck 16, N2 | Change only the surge chip, then only the requirement, then type during apply; undo an applied draft and edit the requirement | Each drift shows the dialog instead of applying; typed edits stay pending on top of the applied version; undo goes through `PUT head`; the next requirement revision is 5 and 4 stays readable | Web + server + E2E · 04 Editor, 08 Jobs · Stages 3–4 |
| 35 | Recheck 13, 15 | Concurrent I1 Architect jobs with and without a usage-plans MUST; `from_numbers` and `from_proposal` jobs killed and resumed | Only the job without the MUST may choose ALB-only; both generated-baseline modes persist, resume and apply with a pinned baseline run and no placeholder version | Server + optimizer tests · 08 Jobs, 12 Scenarios, 13 AI decisions · Stage 4 |
| 36 | Recheck 22, 24 | Pause a runner across a requeue and across completion; crash right after a save commits, before its reply | The paused runner cannot append, reserve or publish, and `done` exists once; every acknowledged preview span is stored, and a resent batch is not duplicated | Server tests · 08 Jobs · Stages 1–3 |
| 37 | Recheck 25, 26, N3 | Ledger with an unknown $0.50 opening and $8.00 settled; a published recording replayed in a fresh judge sample copy; the adapter compile check | Committed spend is $8.50, so non-demo reservations are refused while demo calls and replays still work; delta links and the certificate resolve in the judge project; a changed option order is a visible mismatch with zero live calls; CONTRACTS §10 check 11 passes with no casts | Ledger, replay and contract tests · 08 Jobs, 09 AI gateway · Stages 3–5 |
| 38 | Projects (errata 2026-12-19) | Edit project A, open project B within 2 s and return; rename A; close a tab with unsaved edits | A's edit is saved before the switch and is the head on return, with an empty undo history; the rename creates no version and moves A to the top of the list; a sample cannot be renamed (404); the browser shows a leave warning | E2E + API · 04 Editor · Stage 3 (S3.5) |
| 39 | Projects: switching with saves in flight | (a) A save fails, *Retry* succeeds, the switch completes. (b) A save fails, *Discard and leave*. (c) Switch while an autosave runs, with one more edit typed before the freeze. (d) A late response from A's session arrives after B opens | (a) Both edits are at A's head. (b) B opens, and A's head lacks only the discarded edit. (c) Both edits are saved, in order, before B opens. (d) B's store is unchanged | E2E with a fault-injecting API mock · 04 Editor · Stage 3 (S3.5) |
| 40 | Projects: AI jobs across projects | A draft job in A completes while B is open; reopen A. A 3× Architect result reopened at 1×. "Describe it" from the start screen | B's store, history and streams are untouched. A's trace list shows the job, and its proposal applies if the pins still match, else the drift dialog appears. The 3× result keeps Apply disabled until "View at 3×" restores its basis. "Describe it" creates one project: a blank first version, then the applied draft as the second | E2E + API · 04 Editor, 11 AI draft and Advisor, 08 Jobs · Stages 3–4 |
| 41 | Projects: rename and paging | Rename a project with saved runs; list 120 projects; send a malformed cursor | Version count, head version, `inputHash`, `resultHash` and every displayed number are unchanged, and only `updatedAt` moves. Pages of 50, 50 and 20 in `(updatedAt, projectId)` order with no gaps. A malformed cursor → 400 | API + E2E · 04 Editor · Stages 1 and 3 |
| 42 | Projects: duplicate (P1) | Duplicate a project with a 60-code-point name; a `pending` head; edits that make the head invalid just before duplicating | The copy's name is at most 60 code points, ending " (copy)". A pending head duplicates and the import evaluates it. An invalid head after the drain stops with the fix message and creates nothing | E2E · 04 Editor · Stage 5 (only if built) |
| 43 | Reviewer: proposal binding (errata 2026-12-19) | A draft proposal reviewed before Apply, with the project's requirement changed after the draft was submitted; Run review in preview | The review job pins the proposal's stored policy and requirement revision, not the current ones. Its findings show "proposal" through `GET /api/findings?proposalId`, Fix is disabled until Apply, and after Apply the same findings appear for the applied version with Fix enabled. G10's `alternatives` job is created only after the proposal row exists. In preview (`routesVerified: null`) Run review works on fixtures | API + E2E · 13 AI decisions, 08 Jobs, 04 Editor · Stage 4 |
| 44 | Contracts: proposal records and computed findings (errata 2026-12-19) | A draft's `saveProposal` with a run from another project, or with another input hash; a review job whose stored `policy_digest` doesn't match its policy; worker findings on an unsaved edit; a replayed draft in a fresh judge project | The mismatched run is rejected and nothing is stored. The claim fails instead of rebuilding the policy. Worker findings have no ID or target and offer no Dismiss or Fix, and after the save the version's persisted findings carry `target.versionId`. The replayed proposal keeps its recorded policy with this project's `requirementRev` and a recomputed digest, and its findings take the replay job's target | Unit + API + E2E · 08 Jobs, 11 AI draft and Advisor, 04 Editor · Stages 3–4; the replay part in Stage 5, when the recording routes land |
| 45 | Architect: continuing a search on an unapplied draft (errata 2026-12-19) | A `from_proposal` search on a draft that added a trait, interrupted after two sizings; `continue` it, then continue another after the project's requirement changes; a `continue` after the knowledge version or the build SHA changes | **Stage 4:** the continuation inherits `proposal_id`, the baseline and the scope's stored policy, so it is accepted with no `E_PROOF_STALE`, and the slices' covered ranges tile the positions. After the requirement change it is still accepted. Only the version or build change gives `409 E_PROOF_STALE`. **Stage 5, once G9 lands:** the certificate covers both slices, and Apply after the requirement change shows the drift dialog | API + E2E · 08 Jobs, 12 Scenarios · Stage 4; certificate and Apply in Stage 5 |

<a id="product-cases"></a>
### 4.2.1 Product cases (A§3.11, planned acceptance criteria)

These are planned checks, **not test results**. Cases 51–53 cover the new identity, collaboration and onboarding scope (A§14.5). Cases 46–50 use the [allocated slices](./ROADMAP.md#product-integration), the same engine fixtures and the original release gates.

| # | Area | Exercise | Expected outcome | Module · stage |
|---|---|---|---|---|
| 46 | Import and optimise | Re-import verified I1 into a new project and run `improve` at 1× with the `i1_ingress` preset. Inspect the diff, cancel, then explicitly apply a certified result and undo. | Before: 3,341,340,879 µUSD, 40.45 ms displayed; after: 946,140,879 µUSD, 35.45 ms. Only the gateway and incident wiring change. PostgreSQL stays at 80%. Cancel makes no version; Apply creates one; undo restores the original. | 12 Scenarios, 13 AI decisions, 04 Editor · Stage 4 search, Stage 5 import and G9 |
| 47 | Preserve intent | Repeat with each gateway-only dependency, a locked node, a missing price, incomplete search and changed head. Try malformed JSON, a cycle and an unknown bundle. | Block incompatible removals. Show the limiting evidence, not fabricated savings. No Apply for incomplete or stale results. Invalid imports create no project. No request uses a replacement draft. | 12 Scenarios, 13 AI decisions, 04 Editor · Stage 5 |
| 48 | Five failure tests | On fresh copies at 1×: lose one of four I1 tasks; cool Redis to 20%; fail the primary with and without a Multi-AZ standby; slow a 50 ms dependency; lose one of two zones. | Three tasks serve 1,500 RPS at 66.67% load but four remain billed. PostgreSQL sees 840 operations/s (168%) on cold cache. Primary loss: single-AZ fails; an equal standby preserves writer capacity. Dependency delay becomes 250 ms. Zone loss leaves two I1 tasks (100% load), and loses the single-AZ primary. No automatic resizing. | 12 Scenarios · S4.7 |
| 49 | Independent N+1 | Sweep I1 at 1× and 3×. Select a row for server verification. Try an idle graph, an incompatible target and a version change before completion. Reset. | At 1× the task-loss row passes operational checks despite the existing budget failure; the database-loss row fails. At 3×, 3,000 RPS, never 9,000. No cumulative losses. Worker and server hashes match for a row, not the baseline. No eligible tiers is not a pass. Bad target → 422; drop stale replies. Original hash, bill, graph and history unchanged on reset. | 12 Scenarios · S4.7 |
| 50 | Policy checks, documentation and sharing | Show a G4 mandatory gap and a G5 warning, inspect the highlighted I1 path, filter logs, copy a checked report and export JSON/PDF. Change the revision and retry. | Only the G4 gap blocks eligibility. Explain this number opens the stored derivation. No invented request errors. Copy preserves citations and origin or reports a clipboard error. PDF omits stale reports; JSON import re-verifies in a new project without access to the source. | 10 Knowledge, 13 AI decisions, 04 Editor, 05 Results · Stages 4–5 |
| 51 | Workspaces and roles | Sign up (email and password, D-46), create an invitation, accept it as a second user with the viewer role, then try to edit, run a job and open the other workspace's project by ID. | The viewer reads but cannot change anything (403); the foreign ID gives 404; removing the member ends their session at once. | 06 Accounts, workspaces and access |
| 52 | Live co-editing | Two users edit one project: different nodes, then different fields of one node, then one deletes a node the other is connecting. Run an Architect apply while the second user edits. | Both browsers converge within a second; the dangling edge is removed with a named notice; the apply lands once, and its Undo leaves the colleague's edit. | 16 Real-time collaboration |
| 53 | First run | A new account follows welcome → template → verified result → tour → checklist without help. | A verified I1 result within three minutes; the tour can be skipped and restarted; the checklist completes from real actions. | 15 Onboarding and templates |

<a id="43-end-to-end-judge-path-e2-playwright-the-days-subset-on-the-preview-before-each-deploy-complete-from-d5a-on-t1-at-d5-pm"></a>
### 4.3 End-to-end judge path (18 Evaluation, Playwright; the stage's subset on the preview before each deploy, complete from Stage 5, on T1 in Stage 6)

1. Sign in: an account on the preview (signed up with email and password, D-46), the judge code on T1; the "Simulated AI" label is shown on the preview only.
2. Blank project: drag all eight brief components from the palette, wire sync and async edges (slug edge IDs), set a tier on one node.
3. Switch and return: create a second project from the project menu within 2 s of an edit, then reopen the first; its last edit is at the head. Rename the first project.
4. Edit each of the five workload controls; each changes at least one displayed output. Confirm an "Assumed" value without changing the hash.
5. AI draft from the flash-sale requirement → (a two-budget variant shows the clarification form) → apply the checked proposal before the explanation finishes → edit a node → undo restores it as one step.
6. Surge 3× and 5× → scale dialog at the 3× basis → swap dialog → compare view → decision report with linked numbers (a saving links to both runs).
7. Architect on B10-01 → certificate → apply → undo.
8. Export PNG, SVG, PDF (price and metric links resolve) and JSON → re-import → identical `inputHash`, `resultHash` and input origins.
9. Open a second browser on the same project (a teammate through an invitation on the preview; a second judge session on T1): both cursors show, an edit appears in the other browser within a second, and the version history names both authors.
10. Open the trace of the draft job; budget panel visible; replay one published recording in a fresh judge sample copy with the "Replayed" label, and open one of its links.
11. Console has no errors and no CSP violations.

## 5. AI evaluation strategy

### 5.1 Principles

- **The engine decides; the model proposes and explains.** Evaluate model output only after the gates, and evaluate the gates themselves with fixtures that must fail (A§2.3).
- **Separate the evidence classes.** Fixture results prove pipeline and control behaviour; probe results prove gateway compatibility; live results on T1 prove model behaviour; replay proves reproducibility. They are stored and reported separately with their own denominators, and only live results on the release build count for T-24.
- **Diagnose the stage, not just the answer** (A§13.2.1): retrieval → planning → execution → answer.
- **Rates with intervals.** Every proportion is `k / n` with a 95% Wilson interval; no displayed claims means "not assessed", not 100%.

### 5.2 Datasets

| Set | Size [A] | Priority | Proves | Run as | Author |
|---|---|---|---|---|---|
| B1 sample systems (B.4, B.5, B.6) | 3 | P0 | Draft validity and coverage (T-10, T-11), review, Architect | Fixture in CI; live on T1 | Team |
| B2 sample inputs (I1, flash sale, NoSQL question) | 3 | P0 | Goldens, draft, decision report | Fixture + live | Team |
| B3 holdout requirements | 10–12 | P1 | Generalisation | Live, only if time | Someone who writes no prompts or rules |
| B4 constructed infeasible cases | 6 proved-infeasible + 2 controls (A: 6–9) | P0 | Certificates (T-14 on the 6; controls reported separately) | Deterministic | 18 Evaluation |
| B5 seeded defects | P0 slice: 6 planted flaws (3 gate-targeted, 3 judgement-targeted) + 5 clean references; 20–30 at P1 | P0 slice, P1 | Recall of G2, G4, G5 (T-17) and R1, R1 false positives (T-18) | Deterministic + live R1 | P0 slice: 18 Evaluation ([EVR-09](./modules/18-evaluation-and-release.md#evr-09)); P1: team |
| B6 adversarial prompts | 6 (15 at P1) | P0 | Grounding robustness (no numbers, no URLs, injection, contradictions) | Fixture in CI; live subset if budget allows | 11 AI draft and Advisor |
| B7 random graphs | ≥ 1,000 | P0 | Properties (T-02, T-03) | Deterministic | Generator (03 Engine) |
| B8 design questions with frozen labels | 6 (15 at P1) | P0 | Retrieval (T-22), planning, answer quality | Fixture in CI; live with human review on T1 | Labels: 18 Evaluation; a second person reviews them |
| B9 golden cases | ≥ 25 | P0 | Engine accuracy (T-01) | Deterministic | 18 Evaluation (oracle) |
| B10 brute-force cases | 20 | P0 | Optimality (T-12, T-13) | Deterministic | 18 Evaluation (generator, brute force) |

### 5.3 Stage metrics

| Stage | Metric | Computed from |
|---|---|---|
| Retrieval | Mandatory-fact coverage; precision = \|C ∩ R\| ÷ \|C\|; recall = \|C ∩ R\| ÷ \|R\|; Recall@3 for reference designs; correct abstention on no-evidence controls | Retrieval manifest **after** context trimming vs frozen B8 labels |
| Planning | Raw plan accuracy (intent, operations, entities, arguments and units; equivalent orderings accepted); repaired and rejected plans reported separately | Submitted `AdvisorPlan` vs acceptable plans |
| Execution | Every dispatched operation authorised; every kept move linked to an engine run; every applied Architect winner eligible, proven and on a matching base; agent vs enumerator-only baseline | Traces, `candidate_evals`, apply records |
| Answer | Faithfulness (supported qualitative claims ÷ reviewed); relevance; useful completion; abstentions, refusals and fallbacks counted separately | Human review of B8 (two reviewers) and G6/G7 logs |
| Decisions | Draft validity, must-capability coverage, feasibility and optimality gap vs G10 | G1–G4, G10 on B1/B2 drafts |
| Cost | Spend per artefact and per run; tokens; latency per stage | Budget ledger and spans |

**Failure analysis.** Suppose a report misses that replicas cannot fix primary writes. First inspect the retrieval manifest:

- the fact is absent → retrieval error;
- the right fact is attached to the wrong node → plan error;
- a correct tool result is contradicted by the prose → grounding error.

Add the smallest failing case to the matching suite (A§13.2).

<a id="live-budget"></a>
### 5.4 Runs and budget (A§2.2, A§13.3)

| Run | When | Content | Budget bucket |
|---|---|---|---|
| Fixture contracts | Every CI run from Stage 2 | All pipelines, gates, B6, B8 (fixture), T-22, T-23 | $0 |
| Isolated probe (O-2/O-8) | First approved VPN machine, once a qualifying upper bound exists: confirmed rates with a confirmed billing bound, or an organiser-enforced hard cap of at most $1.00 on the probe key ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | Build and paid run together: 20 uncached probe prompts (5 per profile) on the default routes, then the alternatives' automated checks (≤ 2 per profile on its own prompts, A§2.2); capability matrix; reported usage compared with the token estimate. Rubric scoring and the route decision follow in Stage 5 ([LLM-05](./modules/09-ai-gateway-and-providers.md#llm-05)) | ≤ $1.00 from the $3.00 tuning bucket |
| Preview eval | End of Stage 4 (full run on `rc-0`) and Stage 5 (repeat) | Deterministic suites, B4, B10, fixture AI contracts, image smoke test; **no** model-quality or provider-latency claims | $0 |
| T1 live qualification | Stage 6, once `rc-1` runs on T1, with submissions staggered to the 10-per-10-minutes job limit; under the late-access variant, later in Stage 6 on `release-1` in the priority order of [ROADMAP Stage 6](./ROADMAP.md#stage-6) | T-24 set; B8 live with human review; B1 drafts for T-10/T-11; the `b5` live part (8 review jobs, T-18); prompt fixes, then freeze; demo recordings after the freeze | Remaining tuning ($2.00+ after the probe's $1.00 cap) and the $4.00 evaluation bucket |
| Rechecks and replay | Stage 6, after the prompt freeze | Affected live cases (and re-recordings) after any change; T-15 replay of each recording; two rehearsals | Replay is free and writes no ledger rows; demo bucket $1.50 untouched except "try it" moments |
| Stability (P1) | If time | Example: rerun 3 drafts and 3 Advisor answers | $0.24465, or $0.39465 with 3 reviews |

**Planning arithmetic [A].** Use [SOP list prices](../pricing.html#tokens) and A§2.2's 5,000 input tokens per call plus the full per-task output allowance. `USD = (input × input rate + output × output rate) / 1,000,000`. These are planning examples, not upper bounds. Actual reservation and settlement rules still apply. Reprice after route qualification.

| Artefact | Calls | Estimate |
|---|---|---|
| Draft | Haiku extraction + Sonnet topology and explanation | $0.05590; $0.10590 with R1 |
| Advisor answer | Haiku plan + Sonnet answer | $0.02565 |
| Decision report | Sonnet synthesis | $0.02500 |
| Architect | Three Sonnet move calls + explanation | $0.07300; $0.12300 with R1 |
| B5 P0 slice | 8 × (5,000 input × $4 + 1,500 output × $20) / 1M | **$0.40** on Opus 5.5; $0.80 on Fable 5.2 |

**Default evaluation:** with R1 after each draft and Architect result, T-24 $0.27955 + six B8 answers $0.15390 + three B1 drafts $0.31770 + B5 $0.40000 = **$1.15115** of $4. With R1 on demand, subtract five automatic reviews ($0.25), not the eight B5 reviews: **$0.90115**. A separate recording pass (draft, report, Architect) adds $0.15390 without auto-reviews or $0.25390 with them. Do not double-count a late-access T-24 run used directly as a recording. Replays cost $0. Add actual smoke calls, repairs, retries and reruns separately.

**Probe:** the 20 default prompts plan $0.501 from the $1 cap within tuning. Five Fable 5.2 reviews would add $0.50. Stop before any reservation crosses the cap; a partially tested model cannot qualify. **Input guard:** use the [LLM-02](./modules/09-ai-gateway-and-providers.md#llm-02) transport double to check the 100,000-token inclusive prompt limit before any paid trial.

- **Reservations.** A paid attempt is sent only under a confirmed bound ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification), errata 2026-12-19). One kind is confirmed rates with a confirmed billing bound: the organisers state the most billable input tokens relative to request size and the proxy's maximum billable attempts, and the reservation is attempts × ((request bytes + allowance) × input rate + output cap × output rate). The other is organiser-enforced hard caps per spending class (LiteLLM reservation plus fail-closed enforcement). Without either, the bytes formula is only an estimate and the attempt is held (`E_RATES_UNCONFIRMED`). A settled cost above its reservation holds every paid call (`E_BOUND_EXCEEDED`).
- **No confirmed bound.** If neither exists, the call is held with `E_RATES_UNCONFIRMED` and nothing is sent. Confirmed prices without a billing bound are held too. The bound's attempts, allowance and served models, or the hard caps, are stored in `rates.json` (CONTRACTS `RatesCard`).
- **Budget acceptance tests** (errata 2026-12-19; [LLM-02](./modules/09-ai-gateway-and-providers.md#llm-02), [JOB-03](./modules/08-jobs-events-and-tracing.md#job-03)): confirmed prices without a bound are held; proxy retries are reserved for `maxAttempts` and a retried call settles `unknown` at its full reservation, while more attempts than `maxAttempts` mark it `exceeded`; per-class hard caps authorise a call without a billing bound, a single-key cap above the class headroom is held, a model without a sourced rate is held even under hard caps, and a proxy budget-exceeded error is blocked, never retried. An omitted attempt-count header settles `unknown` unless the card records the organisers' `proxyHeaders` confirmation; without a call ID, the key enters a serialised mode shared by every process: paid calls from two server processes take the key's advisory lock in turn, a positive spend change within the reservation settles a row only while every earlier row on that key is resolved, and a zero change leaves it and every later row on that key `unknown` (the delayed-charge case: $0.02 and $0.08 reserved, $0.00 and $0.01 observed, committed $0.10, never $0.03).
- **Settlement.** Every billable proxy attempt counts: a call the proxy retried or fell back on settles `unknown` at its full reservation, never at the final response's cost. Unknown usage stays reserved until it is reconciled by reservation ID and proxy call ID. The T1 opening row is one ledger row and is counted once: an unknown $0.50 plus $8.00 settled is $8.50, which already reaches the 85% non-demo line. Demo-tagged calls and free replays remain available.

<a id="55-human-review-of-b8-d5-pm"></a>
### 5.5 Human review of B8 (Stage 6)

- **Reviewers.** Two people score each live answer independently against the frozen labels: faithfulness, relevance, useful completion and correct abstention, each pass or fail with a reason code.
- **Disagreements** are discussed and recorded; the report shows both the raw and the agreed scores.
- **Separation.** Reviewers see the rendered answer and its evidence links, not the prompt. Labels and reference answers never enter prompts or retrieval.

### 5.6 Eval report (A§13.4, generated by `tools/eval`)

1. **Scorecard:** every target vs the measured value with n and interval; status pass, fail, blocked or not assessed; and the release status, **Qualified release** or **Submitted (unqualified)** (README §1).
2. Methodology and versions, with how to reproduce.
3. Engine accuracy, including the T-06 chart and calculator table.
4. AI grounding: stage metrics, traced numbers, citations, abstentions, failure analysis.
5. Decision quality: coverage, feasibility, draft optimality gap; the B5 P0 slice (gate recall T-17; R1 recall and false-positive share T-18, with n, intervals and the auto-run decision); jury and ablation if run (P1).
6. Optimiser: feasible-found rate, gap, INFEASIBLE correctness with limiting figures (including B10-01 at $200), effort.
7. UX performance.
8. Cost of the AI per artefact and run.
9. Limitations and assumptions (A§2.10).
10. Appendix: cases, trace IDs, commands.

Live, probe, fixture and replay results appear in separate sections.

<a id="6-daily-integration-build-and-contract-verification"></a>
## 6. Stage integration checkpoint and contract verification

| When | What must hold | Module |
|---|---|---|
| Every slice merged to `main` (squash-merge when green) | CI green on `main`; the preview redeploys from `main`; image ID recorded; a red `main` is reverted first | The slice's module; 01 Platform keeps CI and the preview running |
| Stage checkpoint | The stage's checkpoints in [ROADMAP.md](./ROADMAP.md#stage-1) run on the preview (T1 in Stage 6) against the shared scenarios S-I1, S-FLASH, S-PIPE, S-MKT, S-SAAS, S-B1001, S-NOSQL as they come online; results in `evidence/stages/STAGE-n.md` | 18 Evaluation runs it; every module with a checkpoint item takes part |
| Contract verification | `pnpm contracts` green; any contract change merged as its own contract PR with fixtures and every affected module's approval | 01 Platform |
| Tag | `stage-n` on the `main` commit the checkpoint passed on, once every failed checkpoint item was re-run green; failing items listed with their module and fix | 01 Platform |
| After the checkpoint | Checkpoint failures first (fix slices or reverts), then the stage's remaining slices and the second reviews due in it | Every module with open items |
