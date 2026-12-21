# Roadmap · module milestones and daily checkpoints

> One file for the whole team. Each day lists its objective, the **module slices** that must be on `main` by the checkpoint, the integration checkpoints between modules, shared test scenarios, measurable acceptance criteria, deliverables and the definition of done that must be **demonstrated at the 18:00 integration**. Work is organised by module ([modules/README.md](./modules/README.md)): every slice is one small pull request, and modules meet only through contracts and fixtures, so no slice waits for another person's unfinished task. Nothing here is implemented beyond the Day 1 line; this is the plan. It expands A§14.3 (ARCHITECTURE.md) without changing its day boundaries.

## 1. Daily rhythm

| Time | Activity | Owner |
|---|---|---|
| 09:00 | Pull `main`. Pick your next slice from your rows in today's module table, and branch `<module>/<slice-id>-<slug>` from `main` ([module rules](./modules/README.md#42-branches-and-merging)) | Everyone |
| 10:00 | Stand-up (10 min), by module: what merged, what is in review, which contract PRs are needed today | E4 facilitates |
| 10:10–17:45 | Build slices. Open each pull request early as a draft, and **squash-merge** it as soon as CI is green and the module owner approves (engine and scenario slices also need E4, the oracle author). There are no merge windows: integration happens continuously on `main` | Everyone |
| 13:00 | Contract sync (5 min, only while a contract PR is open): the affected module owners approve or adjust it | Affected owners |
| 17:45 | Checkpoint cut: every slice the 18:00 checkpoint exercises is merged on `main`, and the preview has redeployed from it | Everyone |
| 18:00–18:30 | **Integration checkpoint** on the preview built from `main` (from the D5 afternoon: on T1): run the day's shared scenarios live and record pass or fail per module in `evidence/daily/DAY-n.md` | E4 runs; all attend |
| 18:30–19:30 | Reviews within the booked owner hours (§2); checkpoint fixes as small fix slices, or a revert | Everyone |
| 19:45 | Tag `day-n` on the `main` commit the checkpoint passed on. Failed items not re-run green are listed with their module, owner and fix time; E4 posts the module status table | E4 |

D1–D4 use 09:00–19:30 with 30 minutes for breaks. The ten owner-hours include stand-up, integration and reviews, not ten coding hours plus meetings (GD-14). Protect the 17:45 checkpoint cut. A missed required check is recorded and displaces optional work, not a review.

**Rules that keep the modules integrated.**

1. **Contracts first.** `core/domain` was frozen as `contracts-v1` on Day 1 ([CONTRACTS.md](./CONTRACTS.md) §1). Every cross-module call goes through a typed contract with a committed fixture. A change is its own small contract PR, merged before the implementations that need it ([module rules](./modules/README.md#43-contracts-and-contract-prs)).
2. **Fixtures before producers.** Each consumer starts against fixtures (`ValidResult` for I1, scenario sets, fixture LLM responses, API samples) and switches to the real producer once it is on `main`. Nobody waits.
3. **`main` is always deployable.** CI (lint, types, unit, layer rules, contracts, and each eval suite from the day the gate matrix below enables it) blocks merges. A red `main` is fixed before any new work, first by reverting the pull request that broke it.
4. **The checkpoint is binary.** Each item passes on the preview (or T1) or it is listed as failing with its module, owner and fix time. A failing P0 item takes priority the next morning over new slices.
5. **Tests ship with the slice.** The slice that builds a feature also adds its unit, property, golden-runner or end-to-end case. Day 5 runs and fixes; it does not author suites from scratch.
6. **Scope pressure.** If a module's slices overrun, the overflow follows the cut order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3. P1 items are cut before any P0 item slips a day.

### 1.1 Daily gate matrix

A gate is **fixture** (runs against committed fixtures and route contracts) until its producer lands, then **real**. A hard gate may never be missing, empty or quarantined from `rc-1` on ([CONTRACTS.md](./CONTRACTS.md) §10, [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §8).

| Gate (suite) | D1 | D2 | D3 | D4 | D5 (`rc-1` candidate 12:30, tag 14:00) | D6 (`release-1`) |
|---|---|---|---|---|---|---|
| Lint, types, layers, unit, `pnpm audit` report | real | real | real | real | real (audit blocks tags) | real |
| Contracts §10 checks 1–5, 9 and 13 | real (check 5 pending path from D2) | real | real | real | real | real |
| Contracts check 6 (SSE) | fixture: route contract with a stub stream | fixture | real | real | real | real |
| Contracts checks 7, 8 and 10 (export/import, registries, scenario persistence) | fixture | fixture | fixture | real | real | real |
| Contracts check 11 (pipeline adapters, no casts) | fixture: stub adapter | fixture | real: report pipeline | real: + interrupted and continued search | real | real |
| Contracts check 12 (preview bundle) | fixture | real | real | real | real | real |
| Golden B9 (T-01) | — | real: B9-01–10 | real: 01–10 | real: 01–25 | real | real |
| Data T-04/T-05 and selectability (`pnpm data:check`) | — (the D1 palette is labelled fixture data) | real: delivered entries | real: delivered entries | real: **all** P0 and P0-lite entries | real | real |
| Property and metamorphic (T-03) | — | real, per archetype as generators land | real | real | real: full B7 | real |
| Cross-runtime (T-02) | — | — | smoke: 200 inputs | smoke: 200 | real: the same 1,000 seeded inputs, twice in Node and twice in Chromium | real |
| Hidden-input fuzz (T-07) | — | partial | partial | real | real | real |
| B4 and B10 runners (T-12–T-14) | — | — | — | real, without G9 (C4.5 provisional) | real, with G9 certificates | real |
| B6 adversarial (fixture) | — | — | real | real | real | real |
| T-22/T-23 checks | — | — | — | real (written with the pipelines) | real | real |
| Tenant isolation (T-25) | — | partial: `requireProject` route tests (C2.6) | partial: + accounts, roles and invitations | real: the isolation suite (C4.10) | real | real |
| Collaboration convergence (T-26) | — | real: three-replica properties | real: + sync-server tests | real | real: + two-browser journeys (C5A.6) | real |
| E2E judge path (grows daily) | login, drag, connect, save, reload, undo | + five controls, "Verified", rebase after 409 | + cost/latency, scenario bar, fixture draft with clarification and apply, project menu (switch, rename) and samples | + compare, scale and swap at a basis, report, Architect (no apply, verdict pending), basic trace list, fixture replay picker | **full**: + exports and re-import with origins, PDF metric links, Architect apply, a published recording replayed in a fresh judge sample copy | full, on T1 |
| Image smoke test | real: check-config, migrate, health, static, engine run | real | + fixture job | + `rc-0` save/load dry run (overnight) | real (required) | real |
| `--suite all` gate summary | — | — | — | overnight on `rc-0` | required green on the exact 12:30 candidate commit (T-06, a scripted chart check plus a manual calculator reconciliation, runs on D5 PM and gates the release status, not `rc-1`) | required |

## 2. Capacity and schedule

Slices are timeboxed at **10 h per day** per person (GD-14). The Day 5 morning window is 09:00–14:00 (5 h), with the `rc-1` checkpoint at 14:00. The table is generated from the slice estimates in the module guides: hours per assignee and due day, whichever module the slice belongs to.

| Day | E1 | E2 | E3 | E4 |
|---|---|---|---|---|
| D1 (landed) | 12.5 | 10 | 10 | 10 |
| D2 | 10 + **2** | 10 + **0.5** | 10 | 10 + **2.5** |
| D3 | 10 | 10 + **4.5** | 10 | 10 + **6.5** |
| D4 | 10 | 10 + **8.25** | 10 | 10 + **6.75** |
| D5 AM | 5 | 4.75 + **2** | 5 | 5 |
| D5 PM | 5 | 5 | 5 | 5 |
| D6 | 8 | 7 | 5 | 6 |
| Any day | — | — | LLM-04 ≤ 1 h inside a booked slot | — |
| **Slice hours** | **60.5** + **2** | **56.75** + **15.25** | **55** | **56** + **15.75** |

Cells show existing-scope hours + **new-scope hours**. D6 includes the fix buffers as their ceilings.

- **Day 1** is above 10 h for E1 because [ENG-07](./modules/03-engine.md#eng-07) (latency) was pulled forward from D2. E1 uses the freed D2 time for [PLT-08](./modules/01-platform.md#plt-08), which moves the code into the layer-first layout and adds the module seams that let modules add tables and routes without sharing files. [COL-01](./modules/12-collaboration.md#col-01), the shared document model, is E1's new-scope work on top.
- **Fix buffers** on D6 ([ENG-19](./modules/03-engine.md#eng-19) ≤ 4 h, [EVR-15](./modules/15-evaluation.md#evr-15) ≤ 3 h) are ceilings, not bookings.
- **New scope.** The identity, collaboration and onboarding modules add the hours in the second figure of each cell. They do not fit into the existing ten-hour days; see [New scope: capacity and the decision it needs](#new-scope).

- **Probe slot.** Reserve 60 of [KNW-11](./modules/06-knowledge.md#knw-11)'s 90 minutes for [LLM-04](./modules/09-llm.md#llm-04) or the work it displaces. Use 16:00–17:00 on the first eligible day with a working client, approved VPN host, input bound, attribution and spending authority ([LLM: client specification](./modules/09-llm.md#llm-client-specification)). Protect the D1 freeze, mocks and daily gates. If access arrives only on D5, use the [LLM-05](./modules/09-llm.md#llm-05) fallback before cutover step 5. Do not book a second probe hour. Score the rubric and decide routes on D5 morning under the existing late-access rules.
- **Review slots.** Reserve the durations in the table below within the leads' D2–D4 task estimates, beginning at 18:30. E3's longest review ends at 19:25; it does not consume the probe slot.
  - **The standard doesn't bend to the clock.** The reviewer opens every source at its linked section and checks every fact (A§10.4.3, step 4).
  - **Deadline.** A card not approved by the D5 12:30 candidate commit is excluded from the bundle and reported as a gap; it is never shipped unreviewed.
  - **Overflow.** A review that doesn't fit is the reviewer's first work at 09:00 the next morning, so no review waits more than one day.
  - **B8 scoring** has its own slot (E4 17:00–18:00 on D5 PM).

  Planned reviews, at about 1 minute per fact:

  | Day | E1 | E2 | E3 |
  |---|---|---|---|
  | D2 | Rules TR-01–TR-20, catalog PRs (≈ 35 min) | Pattern batch A, 8 cards (≈ 35 min) | E1's component batch A, 5 cards with rubrics (≈ 40 min); B8 labels (≈ 15 min) |
  | D3 | 7 of the 11 P0-lite cards, reference designs (≈ 40 min) | Pattern batch B, 8 cards (≈ 35 min) | E1's batch B, 4 cards (≈ 30 min) |
  | D4 | Checklist; traits, capabilities and profiles (≈ 35 min) | The other 4 P0-lite cards and pattern batch C (≈ 30 min) | E1's batch C, 4 cards, and the judgement items (≈ 30 min) |

  E4 reviews engine PRs as the oracle author. E2 reviews because E2 authors no knowledge. The other 30 minutes of [KNW-11](./modules/06-knowledge.md#knw-11) are for the remaining required pattern cards, not optional cards or review overflow.
- **T1 pre-staging.** Confirm access as soon as possible. Use up to one hour of [PLT-09](./modules/01-platform.md#e4-d5a-03) after the `rc-0` dry run. No extra “any day” platform hour. Missing access follows the escalation and late-access rules.
- **Day 4 evening.** E4 tags `rc-0` at 18:30. CI runs `--suite all` overnight, plus the image job as the packaging dry run (`docker save`/`load`, smoke test). Results are ready at 09:00 on D5, so D5 morning is for fixes and one repeat, not for first runs.
- **Day 5 afternoon.** Promotion is pre-staged, so it takes about 1 h (14:00–15:00, at most 15:30). The five hours of dependent AI work start at 15:00 (§Day 5 afternoon), and checkpoint C5P runs at 19:00, when the draft report it checks is due.

<a id="new-scope"></a>
### New scope: capacity and the decision it needs

At the team's direction (2026-12-21) the plan adds three modules: [Identity and tenancy](./modules/07-identity.md), [Real-time collaboration](./modules/12-collaboration.md) and [Onboarding](./modules/14-onboarding.md) (A§14.5, D-31–D-33). Their 23 P0 slices add **33 hours**: E1 2 h (in the D2 time freed by ENG-07), E2 15.25 h and E4 15.75 h, due D2 to D5 morning so that they are in `rc-1`. The days in the table above are already full, so this needs a decision at the D2 stand-up.

| Option | What it means | Effect |
|---|---|---|
| **A. Add a contributor (recommended)** | A fifth person takes the server-side slices of the new modules: IAM-01 to IAM-06, IAM-08, COL-02, COL-04, COL-06 and ONB-07 (about 15.75 h), and, if possible, IAM-07 | The new modules are independent by design, so a newcomer needs only their three guides and the contracts. The existing plan and every existing estimate stay as they are |
| B. Longer days for E2 and E4 | About 4 extra hours a day for E2 and E4 on D2–D4 | Puts review quality and the D4 overnight run at risk; not recommended beyond D4 |
| C. The new-scope cut order | Cut in this order until it fits: (1) IAM-06 row-level security → P1, keeping API-level isolation and the T-25 suite; (2) IAM-08 limits → P1, keeping the per-session limits; (3) COL-05 live cursors → P1, keeping avatars and selections; (4) ONB-09 and ONB-10 → P1; (5) COL-06 restore and repair → P1, keeping collaborative apply; (6) ONB-06 tour → P1, keeping the checklist | Keeps every hard gate and the demo, and identity and collaboration stay demonstrable |

**Until the decision is made,** an assignee starts new-scope slices only after their critical-path slices for the day. None of them may take time from a hard gate, the D5 proof window, live qualification or the rehearsals, and the existing cut order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3 still governs the existing scope.

**Demo.** The 2:45 script is unchanged. Presence is visible when a second browser is open, but no live collaboration beat is added that could cost the demo its timing; collaboration and workspaces are shown in questions, or in the recorded backup.

<a id="product-integration"></a>
### Allocated work and trade-offs

[A§14.5](../ARCHITECTURE.md#delivery-scope) fixes the scope. **112 tasks** (30 / 28 / 25 / 29) have nominal estimates of 220 h before fix buffers, at most 227 h including them. These are ceilings, not additive calendar bookings: E3's flexible probe replaces an hour, it never extends a day. The only added task IDs are on D4. Neither uses the D1 freeze, D5 proof window, probe allowance or rehearsal time.

- **[SCN-08](./modules/11-scenarios.md#scn-08) · 1.5 h.** D4-02 falls from 3 to 2 h by limiting manual swaps to the three brief cases and guarded API Gateway → ALB. Defer dedicated REST → HTTP and ALB → NLB dialog variants, not the optimiser's existing moves or guards. D4-03 falls from 2 to 1.5 h by leaving optional cost crossover search out. Use that 1.5 h for five fixed changes, a loop over eligible tiers and fixture checks.
- **[SCN-12](./modules/11-scenarios.md#scn-12) · 1 h.** D4-01 falls from 2.5 to 2 h by showing qualitative trade-offs in the report only, not duplicating those rows in Compare. D4-03 falls from 2 to 1.5 h by reusing Compare's outcome and metric components without a custom sensitivity display. Use the hour for failure selection, sweep rows, reset and a browser check.
- **D4 handoff.** E1 works 09:00–10:00 on the overrides and independent inputs, E2 09:30–10:00 on the selector using the existing run shape. After stand-up both integrate and check the results from 10:10–10:40. Recheck the merged path at C4.7. The task IDs below are not execution order.
- **Existing work.** Keep the D1 domain freeze to the existing scenario and run contracts. Use the D2 critical path and D3 inspector, the D4 G4/G5 and report panels, and the D5A export/import and proof tests for [cases 46–50](./INTEGRATION-AND-TESTING.md#product-cases). No new persistence, AI jobs or paid checks.

**Shared scenarios used at every checkpoint** (fixtures committed by E4 on D1 and extended daily):

| ID | Scenario | First day exercised |
|---|---|---|
| S-I1 | Sample input I1 (A§8.12) on the organisers' chart tiers (A§5.15): client → API Gateway HTTP → ALB `lb.medium` → 4 × `compute.medium` → Redis `cache.medium` → PostgreSQL `sql.small`, single-AZ; 1,000 RPS, 80% reads, 75% hits, 2 KB, $1,500, 200 ms | D1 |
| S-FLASH | Flash-sale checkout reference system (A Appendix B.3), 2,000 RPS, 10× peaks, $3,000 | D2 |
| S-PIPE | Data pipeline (B.5) with 10,000 records per file | D2 |
| S-MKT, S-SAAS | Booking marketplace (B.4), SaaS multitenancy (B.6) | D3 |
| S-B1001 | B10-01 isolated Fargate pool: 2 sizes (`compute.medium`, `compute.large`) × 2 counts, 1,000 RPS, 25 ms, $300 (A§9.8.1) | D4 |
| S-NOSQL | "Should we move the database to NoSQL for a 3× surge?" on I1 (B.2) | D4 |

**Expected reference numbers** (hand-checks from ARCHITECTURE.md; the oracle recomputes them independently):

| Check | Expected |
|---|---|
| I1 PostgreSQL utilisation (75% hits) | 200 reads + 200 writes on `sql.small` (500 operations/s) → **0.80** (Warning) |
| I1 at 80% / 60% hits | 160 reads → 0.72 (Warning); 320 reads → **1.04** (Critical, latency unstable) |
| I1 latency | Read miss path **40.45 ms** (slowest, < 200 ms), write path **39.44 ms**, hit path 28.33 ms, hit-weighted 31.36 ms, confidence Medium (chart latencies, hop 0) |
| I1 ceilings | Breaks at **1,187.5 RPS** (95% on PostgreSQL CPU); saturation 1,250 RPS; App crosses 95% at 1,900 RPS, the ALB at 4,750 RPS |
| I1 HTTP API line | 2,628 million requests on the chart's `apigw` rows → **$2,395.20/month** (free tier off) |
| I1 totals (fixed-size fixture, A§8.12.1) | Eight lines: six chart lines, plus public IPv4 and egress from the AWS reference. With gateway **3,341,340,879 micro-USD ($3,341.34)**, INFEASIBLE on budget; ALB only **946,140,879 ($946.14)**, FEASIBLE, sync path 35.45 ms. Compare the integers, never the display |
| I1 at 3× sustained | PostgreSQL 1,200 ÷ 500 = **2.40** (writes alone 1.20), App **1.50** → both Critical; ALB 0.60; HTTP API alone **$7,125.60/month** |
| Queue oracle (A§8.6) | m_b 100/s, m_p 300/s, T 60 s, μ 200/s → backlog **6,000**, max wait **30 s**, drain **60 s**, 24,000 departures |
| B10-01 (A§9.8.1) | Target 25 ms. Horizontal 3 × `compute.medium`: 66.67%, **23.20 ms**, **216,240,000 micro-USD** ($216.24) → FEASIBLE, lowest in S. The four pool costs: 144,160,000 / 216,240,000 / 288,320,000 / 432,480,000. Vertical 20.35 ms (the only pass at 21 ms); 3 × `compute.large` over budget; nothing passes at 20 ms; $200 budget → INFEASIBLE |
| B.5 files | 200 M records ÷ 10,000 = **20,000 files/night**, 1.389 operations/s, 600,000/month |
| Flash sale gateway | 5,180 reads + 6,000 writes = **11,180 RPS** vs 10,000 quota → throughput failure only (no latency penalty) |

---

## Day 1 · Contracts, skeletons and the first vertical slice

**Objective.** By 18:00 the frozen contracts are merged, CI enforces layer rules, the protected preview is reachable with the team access code and labelled "Simulated AI", the canvas draws and edits a graph from the catalog, saves create versions on the server, the engine returns health for the I1 fixture, and a fixture `LLMClient` call returns a typed result. No live model calls anywhere.

### Morning sequence (all four, 09:00–12:00)

| Time | Step | Who |
|---|---|---|
| 09:00–10:00 | Monorepo scaffold pushed (workspaces, Turborepo, TS strict, ESLint, Prettier, Vitest, dependency-cruiser) | E4 ([PLT-01](./modules/01-platform.md#plt-01)) |
| 09:30–12:00 | `core/domain` v1 written from [CONTRACTS.md](./CONTRACTS.md) §3; reviews in parallel by package owner; merge and tag `contracts-v1` at 12:00 | E4 ([PLT-02](./modules/01-platform.md#plt-02)) with E1, E2, E3 ([ENG-01](./modules/03-engine.md#eng-01), [LLM-01](./modules/09-llm.md#llm-01)) |
| 10:00 | Stand-up; access requests sent to organisers (VPN machine for the probe, T1 host, judge route) | E4 ([PLT-07](./modules/01-platform.md#plt-07)) |
| 12:00–13:00 | Fixtures committed: the I1 `ValidResult` (all eight cost lines, path witnesses, timeline) and the surge `ScenarioComputation` (E3, reviewed by E1); fixture LLM happy paths (E3); API samples (E4) | E3, E1, E4 |

### Module slices (landed on the Day 1 line)

| Module | Slices on the Day 1 line |
|---|---|
| [01 · Platform and delivery](./modules/01-platform.md) | [PLT-01](./modules/01-platform.md#plt-01) Monorepo scaffold (E4, 1.5 h) · [PLT-02](./modules/01-platform.md#plt-02) `core/domain` PR and freeze (E4, 1.5 h) · [PLT-03](./modules/01-platform.md#plt-03) CI pipeline (E4, 1 h) · [PLT-04](./modules/01-platform.md#plt-04) Database, Drizzle, migrations and local Compose (E4, 1.5 h) · [PLT-05](./modules/01-platform.md#plt-05) Fastify skeleton and core routes (E4, 2.5 h) · [PLT-06](./modules/01-platform.md#plt-06) Protected preview deployment (E4, 1.5 h) · [PLT-07](./modules/01-platform.md#plt-07) Access requests and bundle manifest (E4, 0.5 h) |
| [02 · Catalog and pricing](./modules/02-catalog.md) | [CAT-01](./modules/02-catalog.md#cat-01) Catalog schemas, loaders, `PricingProvider` and the edge-rule resolver (E1, 2 h) |
| [03 · Engine](./modules/03-engine.md) | [ENG-01](./modules/03-engine.md#eng-01) Contract review and mock review (E1, 0.5 h) · [ENG-02](./modules/03-engine.md#eng-02) I1 result and scenario fixtures (E3, 1 h) · [ENG-03](./modules/03-engine.md#eng-03) Engine skeleton, canonicalisation and hashing (E1, 1.5 h) · [ENG-04](./modules/03-engine.md#eng-04) Validation V1–V11 (G1, G2) (E1, 2 h) · [ENG-05](./modules/03-engine.md#eng-05) Resolve, order and propagate (E1, 2.5 h) · [ENG-06](./modules/03-engine.md#eng-06) Capacity, utilisation and health for core archetypes (E1, 1.5 h) · [ENG-07](./modules/03-engine.md#eng-07) Latency: Erlang C, delay model, slowest active sync path (E1, 2.5 h) |
| [04 · Editor and projects](./modules/04-editor.md) | [EDT-01](./modules/04-editor.md#edt-01) App scaffold, session and "Simulated AI" banner (E2, 2 h) · [EDT-02](./modules/04-editor.md#edt-02) Project store with grouped undo (E2, 2 h) · [EDT-03](./modules/04-editor.md#edt-03) Canvas: nodes, edges, connect and delete (E2, 3 h) · [EDT-04](./modules/04-editor.md#edt-04) Catalog-driven palette with drag and drop (E2, 1.5 h) · [EDT-05](./modules/04-editor.md#edt-05) Inspector shell with schema-generated forms (E2, 1.5 h) |
| [09 · LLM gateway and live AI](./modules/09-llm.md) | [LLM-01](./modules/09-llm.md#llm-01) AI and job contract review (E3, 1 h) · [LLM-02](./modules/09-llm.md#llm-02) `ai/llm`: port, decorators and transports (E3, 3 h) · [LLM-03](./modules/09-llm.md#llm-03) Fixture library v1 (E3, 2 h) |
| [10 · AI draft and Advisor](./modules/10-ai-assistant.md) | [AIA-01](./modules/10-ai-assistant.md#aia-01) G0 quantity parser and the extraction task (E3, 3 h) |

### Integration checkpoints (18:00)

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| C1.1 | Platform (CI) → every module | `contracts-v1` tag on `main`; CI green with the D1 column of the gate matrix (§1.1), where SSE and import are route contracts on fixtures until D3/D4; a deliberate `import 'openai'` in `core/engine` fails the layer check |
| C1.2 | Platform (preview) → Editor | `https://<preview>/` asks for the access code; after login `/api/meta` shows `aiMode: "simulated"` and the banner is visible |
| C1.3 | Catalog (route) → Editor (palette) | Palette shows the 13 P0 items grouped by family from the **labelled D1 stub catalog** (fixture data: `fixture: true` on each stub variant; chart tiers with organiser-assumption capacity and latency, no prices yet; P0-lite may still be missing); dragging an item creates a node; connecting two nodes creates a slug edge ID from `edgeId()`. Selectability is enforced from D2 for delivered entries and from D4 for all (finding 30) |
| C1.4 | Editor (store) → Editor (versions API) | Edit → autosave or Save → `201` with `versionId`, `state` and the echoed `clientRev`; reload restores the graph; a stale `parentId` returns `409 E_STALE_PARENT`, and the rebase keeps the edit |
| C1.5 | Engine → Engine (run route) | `POST /api/engine/runs` on the I1 fixture returns a stored run whose PostgreSQL node has `rho` 0.8 and `health: "warning"` (cost and latency may be absent until D2–D3) |
| C1.6 | LLM → tests | `LLMClient.call` with `LLM_TRANSPORT=fixture` returns `{origin: "fixture", status: "ok"}` for a known request and `E_FIXTURE_MISSING` for an unknown one |

### Acceptance criteria

- CI completes in < 10 minutes; dependency-cruiser and the restricted-globals rule run on every package.
- Engine unit tests: V1–V11 each have a passing and a failing fixture; I1 propagation gives 1,000 RPS at the gateway, 250 RPS per app task, 800 cache lookups, 200 + 200 database operations.
- G0 parser passes ≥ 20 phrase fixtures ("2k RPS", "2,000 requests per second", "10× peaks", "$3,000/month", "80% reads"). "300 ms p99" alone yields an `unsupported_target` clarification item, never a mean-latency target.
- `edgeId()` on two 40-character node IDs yields a slug of at most 40 characters; the second edge on the same pair gets `_2`.
- The web app renders 100 synthetic nodes without console errors (performance measured on D2).
- No environment other than the probe and T1 has any gateway variable set (startup validation enforces it).

### Deliverables

`core/domain@1.0.0`; `core/catalog` loaders with 13 P0 variant stubs; engine stages for validate, propagate and core capacity; `frontend` shell with canvas, palette, store and inspector; `ai/llm` with fixture transport; `backend` with session, meta, catalog, projects, versions and engine-run routes; PostgreSQL migrations; Dockerfile and Compose files; preview URL; `evidence/daily/DAY-1.md`.

### Definition of done (demonstrated at 18:00)

Log in to the preview → open a blank project → drag API gateway, load balancer, compute, relational DB from the palette → connect them → save → reload the page and see the same graph → run the engine on the I1 fixture from the API (or a test) and see the database flagged Warning → show the "Simulated AI" banner.

---

## Day 2 · Engine depth, live recompute and the first draft topology

**Objective.** Every P0 archetype computes load, capacity and latency; edits recolour the canvas through the preview worker with no visible lag; autosave produces a server hash that matches the preview ("Verified"); the pricing snapshot v1 and verified registries are in the image; golden cases 1–10 pass; the fixture draft pipeline turns a requirement into a valid, unsized graph.

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [01 · Platform and delivery](./modules/01-platform.md) | [PLT-08](./modules/01-platform.md#plt-08) Layer-first layout and module seams: folders, schema files, route registration and migration order (E1, 2.5 h) |
| [02 · Catalog and pricing](./modules/02-catalog.md) | [CAT-02](./modules/02-catalog.md#cat-02) Pricing snapshot v1 (E4, 3 h) · [CAT-03](./modules/02-catalog.md#cat-03) Registries verified against sources (E4, 1.5 h) |
| [03 · Engine](./modules/03-engine.md) | [ENG-08](./modules/03-engine.md#eng-08) Queue and stream fluid model (E1, 3 h) · [ENG-09](./modules/03-engine.md#eng-09) Batch sources, file units and schedules (E1, 1.5 h) · [ENG-10](./modules/03-engine.md#eng-10) DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode (E1, 2 h) |
| [04 · Editor and projects](./modules/04-editor.md) | [EDT-06](./modules/04-editor.md#edt-06) Workload bar with peaks and "Assumed" chips (E2, 2 h) · [EDT-07](./modules/04-editor.md#edt-07) Verdict banner, status bar, autosave, verification states and history (E2, 2 h) |
| [05 · Results and explanations](./modules/05-results.md) | [RES-01](./modules/05-results.md#res-01) Preview worker (E2, 2.5 h) · [RES-02](./modules/05-results.md#res-02) Health visuals (E2, 2 h) |
| [06 · Knowledge and policy](./modules/06-knowledge.md) | [KNW-01](./modules/06-knowledge.md#knw-01) Knowledge v1 and frozen B8 labels (E4, 2.5 h) · [KNW-02](./modules/06-knowledge.md#knw-02) P0 component cards, batch A (E1, 1 h) · [KNW-03](./modules/06-knowledge.md#knw-03) Pattern cards batch A and dimension sets (E3, 2.5 h) |
| [07 · Identity and tenancy](./modules/07-identity.md) | [IAM-01](./modules/07-identity.md#iam-01) ◆ Contracts: identity, workspaces and invitations (E4, 1 h) · [IAM-02](./modules/07-identity.md#iam-02) ◆ Request context and workspace scoping (E4, 1.5 h) |
| [08 · Jobs, events and traces](./modules/08-jobs.md) | [JOB-04](./modules/08-jobs.md#job-04) SSE client and job state (E2, 1.5 h) |
| [10 · AI draft and Advisor](./modules/10-ai-assistant.md) | [AIA-02](./modules/10-ai-assistant.md#aia-02) Graph DSL printer and parser (E3, 1.5 h) · [AIA-03](./modules/10-ai-assistant.md#aia-03) Topology task and proposal mapping (E3, 2.5 h) · [AIA-04](./modules/10-ai-assistant.md#aia-04) G1/G2 repair loop and template fallback (E3, 2 h) · [AIA-05](./modules/10-ai-assistant.md#aia-05) Deterministic layout and the checked proposal (E3, 1.5 h) |
| [12 · Real-time collaboration](./modules/12-collaboration.md) | [COL-01](./modules/12-collaboration.md#col-01) ◆ Contracts and the shared document model (E1, 2 h) |
| [14 · Onboarding](./modules/14-onboarding.md) | [ONB-01](./modules/14-onboarding.md#onb-01) ◆ Contracts: onboarding state and templates (E2, 0.5 h) |
| [15 · Evaluation and release](./modules/15-evaluation.md) | [EVR-01](./modules/15-evaluation.md#evr-01) Oracle golden cases 1–10 (E4, 3 h) |

◆ New scope (identity, collaboration, onboarding); its capacity is in [§2](#new-scope).

**Any day:** [LLM-04](./modules/09-llm.md#llm-04) Build and run the isolated O-2/O-8 probe and route qualification (E3, 1 h, inside a booked slot; see "Probe slot" in §2).

### Integration checkpoints (18:00)

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| C2.1 | Engine → Results (preview worker) | Changing RPS from 1,000 to 3,000 on I1 recolours App and PostgreSQL to Critical; committed-edit-to-paint p95 < 50 ms at 100 nodes on a developer laptop |
| C2.2 | Editor (autosave) → Engine (canonical run) → Results | After 2 s idle a version is saved; server `resultHash` equals the worker's; status bar shows "Verified". An edit made during the save keeps "Unsaved changes", and a forced timeout shows "Unverified" until the retried run lands |
| C2.3 | Catalog (snapshot) → Engine (cost inputs) | `PricingProvider.price("chart.apigw")` returns origin `organiser_chart`, chart IDs `apigw.tier1` and `apigw.tier2`, the two tiers ($1.00 per million from 0, $0.90 per million from 300, in millions of requests) and the official URL; `price("aws.vpc.publicIPv4")` returns its offer and SKU. The AWS HTTP API offer stays only as T-06's cross-check |
| C2.4 | Evaluation (oracle) → Engine (CI) | Golden cases B9-01–B9-10 run in CI against the engine; all pass, or each failure is triaged as code or spec at the checkpoint |
| C2.5 | AI assistant (fixture draft) → Engine (validate) | Fixture requirement "flash-sale checkout…" produces a `TopologyProposal` that maps to an `ArchitectureDoc` passing G1/G2 with zero errors and a deterministic layout |
| C2.6 | Identity (request context) → every module | After IAM-02 every route resolves projects through the active workspace: a Team session cannot list, open or stream a Judges project (404), templates copy into the caller's workspace, and the Day 1 checkpoints still pass |

### Acceptance criteria

- Queue oracle (A§8.6) reproduces backlog 6,000, max wait 30 s, drain 60 s and 24,000 departures; zero traffic gives Idle without NaN.
- B.5 file units: 20,000 uploads, notices and reads per run; 10,001 records → 2 files; zero records → 0.
- Erlang C check value: c = 4, S = 20 ms, λ = 150/s → C = 0.5094, W_q = 10.19 ms. The I1 latencies match the reference table under the A§2.8 rules (unrounded, 1e-6 relative), and the I1 path witnesses are `read:miss` (critical), `write` and `read:hit`. Every chart-tier node at zero load shows exactly its chart latency.
- A quota-only gateway at 90%, 95% and 111.8% keeps a 5 ms delay; only the 111.8% case fails throughput.
- Every price entry in snapshot v1 has its origin (chart row or AWS reference), URL, retrieval date, region, unit and pricing model, and every chart entry equals its transcribed row (T-04 for the included services); every capacity entry has a source type and URL or rationale (T-05).
- Pattern cards and P0 cards created so far pass the knowledge schema check (sources present, reviewer named).

### Deliverables

Engine archetypes complete except cost and ceilings; latency module; preview worker; workload bar; verdict banner (throughput and latency, budget shown as pending); `pricing/org-chart-2026-12-18.json` with the transcribed organiser chart; verified registries; `tools/eval/golden/B9-01…10.json`; knowledge v1 (traits, rules TR-01–TR-20, capabilities, domain profiles); B8 labels; DSL module; topology task and repair loop; first pattern cards; `evidence/daily/DAY-2.md`.

### Definition of done (demonstrated at 18:00)

On the preview: open I1, drag the cache hit ratio and watch PostgreSQL turn red at 60% within a frame; undo restores Warning; status bar shows "Verified" after autosave; CI shows golden 1–10 green; run the fixture draft from a test command and open its graph JSON in the app via import or a seeded project.

---

## Day 3 · Cost, explanations and the first complete AI flow

**Objective.** The engine prices every P0 component with official links and the elasticity-weighted model, reports ceilings and "Breaks at", and explains any number; the UI shows cost, latency, the run inspector, the scenario bar and the peak timeline; the draft job runs end to end through the job runner and SSE with fixture AI and lands an editable, sized, verified graph; the Advisor answers with linked numbers; I1 shows its budget failure.

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [02 · Catalog and pricing](./modules/02-catalog.md) | [CAT-04](./modules/02-catalog.md#cat-04) P0-lite catalog entries and their cards (E4, 2.5 h) |
| [03 · Engine](./modules/03-engine.md) | [ENG-11](./modules/03-engine.md#eng-11) Cost model and line items (E1, 3 h) · [ENG-12](./modules/03-engine.md#eng-12) Ceilings and "Breaks at" (E1, 1.5 h) · [ENG-13](./modules/03-engine.md#eng-13) Verdict and derivations (E1, 1.5 h) |
| [04 · Editor and projects](./modules/04-editor.md) | [EDT-08](./modules/04-editor.md#edt-08) Project menu (E2, 0.5 h) |
| [05 · Results and explanations](./modules/05-results.md) | [RES-03](./modules/05-results.md#res-03) Cost and latency panels (E2, 2.5 h) · [RES-04](./modules/05-results.md#res-04) Run inspector (E2, 2 h) · [RES-05](./modules/05-results.md#res-05) Peak timeline (E2, 1 h) |
| [06 · Knowledge and policy](./modules/06-knowledge.md) | [KNW-04](./modules/06-knowledge.md#knw-04) Reference systems (E4, 0.5 h) · [KNW-05](./modules/06-knowledge.md#knw-05) G5 checklist evaluator and cards batch B (E1, 1 h) · [KNW-06](./modules/06-knowledge.md#knw-06) Pattern cards batch B and the B6 adversarial set (E3, 2 h) |
| [07 · Identity and tenancy](./modules/07-identity.md) | [IAM-03](./modules/07-identity.md#iam-03) ◆ Accounts and sessions (E4, 2 h) · [IAM-04](./modules/07-identity.md#iam-04) ◆ Workspaces, memberships and roles (E4, 1.5 h) · [IAM-05](./modules/07-identity.md#iam-05) ◆ Invitations (E4, 1 h) |
| [08 · Jobs, events and traces](./modules/08-jobs.md) | [JOB-01](./modules/08-jobs.md#job-01) Job runner and requirement route (E4, 3 h) · [JOB-02](./modules/08-jobs.md#job-02) SSE and the event bus (E4, 1.5 h) · [JOB-03](./modules/08-jobs.md#job-03) Tracing, budget ledger, prompt records and `GET /api/budget` (E4, 1.5 h) |
| [10 · AI draft and Advisor](./modules/10-ai-assistant.md) | [AIA-06](./modules/10-ai-assistant.md#aia-06) Issued claims, bindings, renderer, G6 and G7 (E3, 3 h) · [AIA-07](./modules/10-ai-assistant.md#aia-07) Draft pipeline end to end (E3, 2.5 h) · [AIA-08](./modules/10-ai-assistant.md#aia-08) Advisor v1 (E3, 2.5 h) · [AIA-09](./modules/10-ai-assistant.md#aia-09) Draft dialog, clarification form, requirements checklist and Advisor chat v1 (E2, 2 h) |
| [11 · Scenarios and optimisation](./modules/11-scenarios.md) | [SCN-01](./modules/11-scenarios.md#scn-01) Sizer `sizeAll` (E1, 3 h) · [SCN-02](./modules/11-scenarios.md#scn-02) Scenario routes (E4, 0.5 h) · [SCN-03](./modules/11-scenarios.md#scn-03) Scenario bar, bottleneck banner and "Breaks at" (E2, 2 h) |
| [12 · Real-time collaboration](./modules/12-collaboration.md) | [COL-02](./modules/12-collaboration.md#col-02) ◆ Sync server (E4, 2 h) · [COL-03](./modules/12-collaboration.md#col-03) ◆ Store binding and per-user undo (E2, 3 h) |
| [14 · Onboarding](./modules/14-onboarding.md) | [ONB-02](./modules/14-onboarding.md#onb-02) Seeded samples (E4, 0.5 h) · [ONB-04](./modules/14-onboarding.md#onb-04) ◆ Start screen and template gallery (E2, 1.5 h) |

◆ New scope (identity, collaboration, onboarding); its capacity is in [§2](#new-scope).

### Integration checkpoints (18:00)

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| C3.1 | Engine (cost) → Results (cost panel) | I1 cost panel lists all eight lines with the HTTP API line at **$2,395.20** (2,395,200,000 micro-USD), each as its own row (public IPv4 and internet data transfer included) and labelled with its source (organiser chart or AWS reference) and a working official link, the snapshot date and exclusions; the visible rows sum exactly to the displayed total ($3,341.34), with a note that lines outside the organisers' chart use AWS's official price; verdict banner shows budget FAIL with margin |
| C3.2 | Engine (derivations, route) → Results (run inspector) | Clicking PostgreSQL utilisation opens `λr/μr + λw/μw = 200/500 + 200/500` with clickable inputs and the capacity source (organiser chart, `sql.small`) |
| C3.3 | AI assistant (draft dialog and pipeline) → Jobs (jobs, SSE) → Scenarios (sizer) | Submit the flash-sale requirement. Stages stream over SSE, and the **checked proposal** appears with Apply enabled before the explanation finishes. Its graph is the sizer's as-built design: at 10× peaks the gateway sees 11,180 RPS against the 10,000 RPS quota, so it is labelled INFEASIBLE with that failure, never feasible. Apply creates exactly one version with origin `ai_draft` as one undo step. The explanation renders with linked numbers, and the job shows `origin: fixture`. A two-budget requirement returns the clarification form instead of a graph |
| C3.4 | AI assistant (Advisor) → Engine | Advisor question "Why is the database amber?" (fixture plan `explain_metric` naming a catalogued claim) returns an answer whose number chip opens the same derivation |
| C3.5 | Onboarding (samples) → Editor (project menu) | The project menu ([EDT-08](./modules/04-editor.md#edt-08)) lists the session's projects, opens and renames them, and saves a pending edit before switching. Its "Load a sample" entry creates copies of I1, B.3, B.5 and B10-01 in the caller's scope; all compute without validation errors, and B.3 shows its gateway-throughput failure. B.3 and B.5 come from their **declared seed fixtures** today (labelled in the menu); the sized seeds replace them on D4 (finding 30). The full onboarding screen is D5 |
| C3.6 | Identity (accounts, invitations) → Identity screens | Through the API, because the screens land on D4: sign up with the team code on the preview, sign out and in again; create an invitation and accept it as a second user; a viewer's write returns `403 E_FORBIDDEN_ROLE` |
| C3.7 | Collaboration (sync server) → Editor (store) | Two browsers on one project: edits to different nodes, and to different fields of one node, merge within 500 ms; a viewer cannot change the document; a reload keeps the shared state |

### Acceptance criteria

- Cost: interval durations sum to 2,628,000 s; API Gateway tiers aggregated before walking (one tier walk per month); `total = sum(lines) = sum(byNode) + shared` in integer micro-USD; egress for I1 = 4,010.009765625 GB; removing one price makes cost and budget `UNAVAILABLE` with the item named, never zero.
- Kleene verdict fixtures: all PASS → FEASIBLE; any FAIL → INFEASIBLE (even with a missing price); no FAIL + missing price → UNAVAILABLE.
- "Breaks at" for I1 = 1,187.5 RPS limited by `db`/cpu; saturation 1,250.
- Sizer: B10-01 returns horizontal 3 × `compute.medium` at **216,240,000** micro-USD as the cheapest feasible configuration, and the $200 variant returns `NO_SOLUTION` with a valid `asBuilt`.
- Draft job: graph appears in < 20 s median with fixture latency stubbed at realistic values. The job survives a server restart mid-run: boot reclaim (or lease expiry) re-queues it once, and a completed fixture step is not repeated.
- Cross-runtime smoke: 200 seeded inputs give identical hashes in Node and Chromium.
- G6 rejects a fixture answer containing "about $900/month", "twice as fast" or a URL; the answer renders with "1 claim withheld". G7 withholds a wrong-mode fact.

### Deliverables

Cost, ceilings, verdict, derivations and the sizer (with `asBuilt`) in the engine; G5 evaluator; cost/latency panels, run inspector, scenario bar (preview), peak timeline, draft dialog with clarification, Advisor chat, project menu with samples; claims, bindings, renderer, G6/G7, draft and Advisor pipelines; job runner, requirement route, SSE, tracing, prompt records, budget ledger; five reference systems, seeded samples (B.3–B.6 sized as-built once `sizeAll` merges) and scenario routes (against E3's fixtures until D4); P0-lite catalog and cards; `evidence/daily/DAY-3.md`.

### Definition of done (demonstrated at 18:00)

Exit criterion of A§14.3 Day 3: on the preview, generate a draft from the flash-sale requirement (Simulated AI), edit it, open I1 and show the gateway price link explaining the budget failure, click a number to see its derivation, and read the first linked explanation.

---

## Day 4 · Scenarios, decisions and the AI Architect

**Objective.** All three brief scenarios (surge, scaling, swap including `apigw_to_alb`) run canonically and side by side. Run the five independent failure checks and N+1 sweep on the same engine. Compare and ranking are deterministic, with the no-fit action; the decision report (G8), the Architect (fixture agent proposals plus the real enumerator) and the reviewer run end to end with every candidate decision logged; traces and budget are queryable; golden cases reach 25 and the eval harness runs the deterministic suites.

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [04 · Editor and projects](./modules/04-editor.md) | [EDT-09](./modules/04-editor.md#edt-09) Import route (E4, 0.25 h) |
| [05 · Results and explanations](./modules/05-results.md) | [RES-06](./modules/05-results.md#res-06) Engine reference page (E2, 0.4 h) |
| [06 · Knowledge and policy](./modules/06-knowledge.md) | [KNW-07](./modules/06-knowledge.md#knw-07) Requirement predicates, `PolicyContext` and G4 coverage (E4, 2 h) · [KNW-08](./modules/06-knowledge.md#knw-08) G5 rule catalogue data (E4, 1 h) · [KNW-09](./modules/06-knowledge.md#knw-09) Policy checks and findings storage (E4, 0.5 h) · [KNW-10](./modules/06-knowledge.md#knw-10) P0 component cards, batch C (E1, 0.5 h) · [KNW-11](./modules/06-knowledge.md#knw-11) Pattern cards batch C (E3, 1.5 h) |
| [07 · Identity and tenancy](./modules/07-identity.md) | [IAM-06](./modules/07-identity.md#iam-06) ◆ Row-level security and the isolation suite (E4, 1.5 h) · [IAM-07](./modules/07-identity.md#iam-07) ◆ Identity screens (E2, 2.5 h) · [IAM-08](./modules/07-identity.md#iam-08) ◆ Per-user and per-workspace limits (E4, 1 h) |
| [08 · Jobs, events and traces](./modules/08-jobs.md) | [JOB-05](./modules/08-jobs.md#job-05) Trace and report read models (E4, 0.5 h) · [JOB-06](./modules/08-jobs.md#job-06) Fixture-backed replay picker and basic trace list (E2, 0.6 h) |
| [11 · Scenarios and optimisation](./modules/11-scenarios.md) | [SCN-04](./modules/11-scenarios.md#scn-04) Surge scenario with survival sizing (E1, 2 h) · [SCN-05](./modules/11-scenarios.md#scn-05) Scaling and four manual swaps, including `apigw_to_alb` (E1, 2 h) · [SCN-06](./modules/11-scenarios.md#scn-06) Compare, ranking and no-fit action (E1, 1.5 h) · [SCN-07](./modules/11-scenarios.md#scn-07) Enumerator with branch and bound; G10 (E1, 2.5 h) · [SCN-08](./modules/11-scenarios.md#scn-08) Five failure tests and N+1 (E1, 1.5 h) · [SCN-09](./modules/11-scenarios.md#scn-09) Search records, `alternatives` jobs and Architect `continue` (E4, 0.5 h) · [SCN-10](./modules/11-scenarios.md#scn-10) Compare view (E2, 2 h) · [SCN-11](./modules/11-scenarios.md#scn-11) Scale and swap dialogs (E2, 2 h) · [SCN-12](./modules/11-scenarios.md#scn-12) Failure controls and N+1 (E2, 1 h) |
| [12 · Real-time collaboration](./modules/12-collaboration.md) | [COL-04](./modules/12-collaboration.md#col-04) ◆ Versions from the shared document (E4, 2 h) · [COL-05](./modules/12-collaboration.md#col-05) ◆ Presence (E2, 2 h) · [COL-06](./modules/12-collaboration.md#col-06) ◆ Collaborative apply, restore and repair (E4, 1.5 h) |
| [13 · AI decisions: report, Architect and reviewer](./modules/13-ai-decisions.md) | [AID-01](./modules/13-ai-decisions.md#aid-01) Decision report pipeline with G8 (E3, 2.5 h) · [AID-02](./modules/13-ai-decisions.md#aid-02) Architect agent rounds, modes, merge and explanation (E3, 4 h) · [AID-03](./modules/13-ai-decisions.md#aid-03) Reviewer R1 (E3, 2 h) · [AID-04](./modules/13-ai-decisions.md#aid-04) Decision report view (E2, 1.5 h) · [AID-05](./modules/13-ai-decisions.md#aid-05) Architect timeline, apply flow and reviewer findings (E2, 2.5 h) |
| [14 · Onboarding](./modules/14-onboarding.md) | [ONB-03](./modules/14-onboarding.md#onb-03) Sized seeds (E4, 0.25 h) · [ONB-05](./modules/14-onboarding.md#onb-05) ◆ Welcome and workspace set-up (E2, 1 h) · [ONB-06](./modules/14-onboarding.md#onb-06) ◆ Guided tour (E2, 2 h) · [ONB-07](./modules/14-onboarding.md#onb-07) ◆ Onboarding progress API (E4, 0.75 h) · [ONB-08](./modules/14-onboarding.md#onb-08) ◆ Getting-started checklist (E2, 0.75 h) |
| [15 · Evaluation and release](./modules/15-evaluation.md) | [EVR-02](./modules/15-evaluation.md#evr-02) Oracle golden cases 11–25, B4 and B10 fixtures (E4, 4 h) · [EVR-03](./modules/15-evaluation.md#evr-03) Eval harness skeleton and `rc-0` (E4, 1 h) |

◆ New scope (identity, collaboration, onboarding); its capacity is in [§2](#new-scope).

### Integration checkpoints (18:00)

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| C4.1 | Scenarios (functions → routes → scenario bar) | I1 1× → 3× → 5× → 1×: App and PostgreSQL flagged as new bottlenecks at 3×; survival cost shown with its coverage label; 1× restores the original run (same hash). Then 1× → 3× → scale → swap → 1× multiplies the load exactly once in every option |
| C4.2 | Scenarios (scaling → scale dialog) | Scaling PostgreSQL at the **3× basis**: every option offers the database tier the same **600 writes/s** and 600 reads/s. The primary takes all writes, and the reads only where no read replica serves them. Each option's ratio comes from its own chart tier: write-only 1.20 on `sql.small`, 0.40 on `sql.medium`, 0.20 on `sql.large`; with the reads on the primary (baseline, vertical) 2.40, 0.80, 0.40. Horizontal moves the reads to replicas (0.50 each with one replica), but the primary stays at 1.20 on writes alone, with "cannot fix: writes are bound to the primary"; vertical and hybrid show Δ cost and Δ sustainable RPS against the same `baseline` option. Two tabs at different loads get results at their own load, and only the 3× tab's requests carry `surge` (finding 09) |
| C4.3 | Scenarios (swap → swap dialog) | Swaps RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker (edge `app__db`) and API Gateway → ALB produce side-by-side options; on B.4/B.6 (usage plans) the gateway swap is visible but blocked with its rule |
| C4.4 | Scenarios (compare) → AI decisions (report → report view) | S-NOSQL: four options at 3×, all over budget; report shows the deterministic no-fit action (`try_move apigw_to_alb` with its linked effect), G8 pro and con per option with per-option fact bindings (fixture prose), every number a link and every saving linked to both runs. The policy fixture recommends the qualified option over a cheaper disqualified one |
| C4.5 (**provisional**) | AI decisions (Architect) + Scenarios (enumerator) → Jobs → AI decisions (timeline) | S-B1001: candidates stream (kept/rejected with reasons) and the view shows the best verified candidate, horizontal at 216,240,000 micro-USD, with coverage counts and **"verdict pending certificate"**. Without G9 there is no `OPTIMAL` or `INFEASIBLE` label, because the result type requires a certificate for both (finding 30); there is no Apply. The $200-budget variant shows no feasible candidate, its limiting checks and the same pending verdict. A forced interruption returns `INCOMPLETE` with its continuation and no certificate, and "Continue search" reaches the same best candidate with zero model calls. Verdicts, certificates and Apply are verified at C5A.1 |
| C4.6 | Jobs (trace API → basic trace list) | `GET /api/traces/:id` for the Architect job lists spans for each candidate, gate and fixture LLM call with `origin: fixture` and `costMicroUsd: 0`, opened from [JOB-06](./modules/08-jobs.md#job-06)'s basic list (the D5 timeline view is not needed); scope and coverage open from the timeline |
| C4.7 | Scenarios (failure inputs → failure controls) | Run instance loss, cold cache, primary failure, dependency slowdown and zone loss. Sweep eligible tiers independently. Verify reset restores the initial hash and no fault changes paid capacity, project state or ranking. Cases 48–49; use the existing worker and run route. |
| C4.8 | Collaboration (versions, presence, apply) → Editor, Results, Jobs | Shared edits make one version per idle period with both authors; the Verified badge matches in both browsers; cursors and avatars show; an Architect apply lands once while another user edits, and its Undo leaves the colleague's change |
| C4.9 | Onboarding → Identity, Editor | A new account goes welcome → template → verified result → tour → checklist without help, in under three minutes on the preview |
| C4.10 | Identity (row-level security) → every module | The T-25 isolation suite is green in CI |

### Acceptance criteria

- COST-08 fires on I1 and B.3, is suppressed on B.4/B.6 (usage plans), and the I1 rewrite produces `client → lb → app` with one ALB charged once and two public IPv4 addresses.
- §9.7.1 selector tests: blocked first move, non-improvement, verified improvement and none each produce the documented action; reordering options or changing fixture prose cannot change the action.
- Enumerator: ≤ 256 topologies declared up front; every evaluation, duplicate, invalid move and pruned branch logged in `candidate_evals` with a reason code.
- Golden B9-01–B9-25 green in CI (T-01 complete); B4 and B10 fixtures committed with independent expected outcomes.
- Exit criterion (A§14.3): three real scenarios and simulated AI flows run end to end; COST-08 guards verified; every candidate decision logged.

### Deliverables

`core/scenarios` (surge, scaling, swap, compare, no-fit and N+1 over independent engine runs); `core/optimizer` enumerator with `ContinuationRecord` resume and G10; compare view, failure controls, dialogs, report view, Architect timeline with the apply flow, findings cards, fixture-backed replay picker, basic trace list and reference page; report, Architect (four modes) and reviewer pipelines; predicates, `PolicyContext`, G4 and G5 data; trace, search and read-model endpoints, `alternatives`/`continue` jobs and the import route; golden 1–25; B4 (6 cases + 2 controls), B10; eval harness; `rc-0` with the overnight suite; `evidence/daily/DAY-4.md`. **Escalation rule:** if T1 access is still unconfirmed at the 18:00 checkpoint, E4 escalates to the organisers for an approved alternative host the same evening (RK-6).

### Definition of done (demonstrated at 18:00)

On the preview: run I1 through 1×/3×/5×; open the scale dialog for PostgreSQL at 3×; swap the gateway for an ALB and see the side-by-side; ask the NoSQL question and open its report; run the Architect on B10-01 and on the I1 two-topology space and see "coverage complete — verdict pending certificate"; interrupt and continue a search; open the trace of the Architect run. Architect Apply and undo are demonstrated at the D5 14:00 checkpoint, once G9 certifies.

---

## Day 5 morning · Proofs, exports and release candidate (09:00–14:00)

**Objective.** Fixes and one repeat of the overnight run, not first runs. Deterministic correctness is proven on the preview: B10 matches brute force with full proof coverage, interruption returns INCOMPLETE, B4 gives its limiting evidence, property tests pass, the same 1,000 inputs hash identically in both runtimes, and fuzzing finds no crash. Exports, import and replay work; retrieval and tool-use checks pass; `rc-1` is pinned at 14:00 with every hard gate present; T1 is pre-staged.

### Schedule

| Time | Step | Who |
|---|---|---|
| 09:00 | Overnight `--suite all` results on `rc-0` triaged; every failure gets an owner at the 09:15 stand-up | E4 ([EVR-05](./modules/15-evaluation.md#evr-05)), all |
| 09:15–11:00 | Fixes; G9 certificates; B4/B10 against the oracle; exports; T-22/T-23 | E1, E2, E3 |
| 11:00 | Fixes are merged to `main`; the repeat `--suite all` starts on it | E4 |
| 11:00–12:30 | Replay recordings, judge publishing and the evidence-checking runner ([JOB-07](./modules/08-jobs.md#job-07)); trace timeline and the live replay picker ([JOB-08](./modules/08-jobs.md#job-08)) | E4, E2 |
| 12:30 | **Candidate cutoff.** The last D5A merges to `main` (G9, exports, replay) form the `rc-1` candidate commit. The final `--suite all` and the image job start on **that exact commit**, and nothing else merges to `main` before 14:00 | All; E4 runs |
| 12:30–14:00 | T1 pre-staged (if not done earlier) and readiness checklist ([PLT-09](./modules/01-platform.md#plt-09)); performance and accessibility measured on the candidate ([EVR-06](./modules/15-evaluation.md#evr-06)) | E4, E2 |
| 14:00 | **Checkpoint C5A**, then tag `rc-1` on the candidate commit only if green | All |

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [01 · Platform and delivery](./modules/01-platform.md) | [PLT-09](./modules/01-platform.md#plt-09) `rc-1`, T1 pre-staging and the readiness checklist (E4, 1.5 h) |
| [03 · Engine](./modules/03-engine.md) | [ENG-14](./modules/03-engine.md#eng-14) Property tests, cross-runtime hashes and fuzzing (E1, 2.5 h) |
| [04 · Editor and projects](./modules/04-editor.md) | [EDT-10](./modules/04-editor.md#edt-10) Exports and import (E2, 2.5 h) |
| [08 · Jobs, events and traces](./modules/08-jobs.md) | [JOB-07](./modules/08-jobs.md#job-07) Replay recordings, judge publishing and the replay runner (E4, 1.5 h) · [JOB-08](./modules/08-jobs.md#job-08) Trace timeline, prompt inspector and the live replay picker (E2, 0.75 h) |
| [09 · LLM gateway and live AI](./modules/09-llm.md) | [LLM-05](./modules/09-llm.md#llm-05) Probe findings and route decision (E3, 2 h) |
| [11 · Scenarios and optimisation](./modules/11-scenarios.md) | [SCN-13](./modules/11-scenarios.md#scn-13) G9 certificates; B4 and B10 against the oracle (E1, 2.5 h) |
| [12 · Real-time collaboration](./modules/12-collaboration.md) | [COL-07](./modules/12-collaboration.md#col-07) ◆ Two-browser journey tests (E2, 1 h) |
| [14 · Onboarding](./modules/14-onboarding.md) | [ONB-09](./modules/14-onboarding.md#onb-09) ◆ Judge quick start (E2, 0.5 h) · [ONB-10](./modules/14-onboarding.md#onb-10) ◆ Journey test and time to first result (E2, 0.5 h) |
| [15 · Evaluation and release](./modules/15-evaluation.md) | [EVR-04](./modules/15-evaluation.md#evr-04) Retrieval (T-22) and tool-use (T-23) checks (E3, 3 h) · [EVR-05](./modules/15-evaluation.md#evr-05) Overnight results, fixes and the repeat run (E4, 2 h) · [EVR-06](./modules/15-evaluation.md#evr-06) Performance and accessibility measurement on the candidate (E2, 1.5 h) |

◆ New scope (identity, collaboration, onboarding); its capacity is in [§2](#new-scope).

### Integration checkpoint (14:00, replaces the evening checkpoint)

| ID | Must work |
|---|---|
| C5A.1 | T-12 and T-13 on B10 (winner **and** proof coverage) and T-14 on the six proved-infeasible B4 cases, with C-UNPRICED and C-TIE reported separately. The forced interruption of B10-01 gives INCOMPLETE, and continuing reaches the same winner. G9 certificates are stored, and Architect Apply plus undo work on B10-01, so **C4.5 is no longer provisional** |
| C5A.2 | T-02, T-03, T-07: the same 1,000 seeded inputs hash identically, twice each in Node and Chromium; ≥ 1,000 property cases; no NaN or crash on hidden inputs |
| C5A.3 | PNG, SVG and PDF open; PDF price **and** metric links resolve, and a saving links to both values; the JSON `ArchitectureExport` → import reproduces `inputHash`, `resultHash` and the input origins |
| C5A.4 | T-22 and T-23 pass in CI with fixtures (retrieval coverage and abstention; zero disallowed dispatches; `E_PROOF_STALE` on a drifted Architect apply, including a surge-only drift). A **published** fixture recording replays in a fresh judge sample copy with "Replayed" and zero ledger rows, and its delta links and certificate resolve in that project |
| C5A.5 | The 12:30 candidate commit passes `--suite all`, run on **that exact commit**, with **zero missing, empty or quarantined CI hard gates**, including the image smoke test. The image ID and bundle hashes are recorded in `evidence/release/RC-1.md`. I1 ingress totals (3,341,340,879 / 946,140,879 micro-USD) and B10-01 (216,240,000) are verified on the release build |
| C5A.6 | The T-26 two-browser scripts converge, and the onboarding journey reports T-27, on the candidate commit |

### Definition of done

The release candidate is tagged `rc-1` at 14:00 on the 12:30 candidate commit. Every CI hard threshold (T-01–T-05, T-07, T-12–T-14, T-22, T-23, T-25, T-26) is green on the preview. T-06, the scripted chart check plus the manual calculator reconciliation, follows on D5 PM and gates the release status, not `rc-1` (finding 30). The T1 readiness checklist ([PLT-09](./modules/01-platform.md#e4-d5a-03)) has no open item except access the organisers still owe. T1 is pre-staged, or the reason it is not is recorded.

---

## Day 5 afternoon · Promotion to T1 and live AI qualification (14:00–19:00)

**Objective.** The same image runs on the approved Crest host (T1) by 15:00 and engine parity is confirmed against the preview. The first uncached live AI trials (T-24) run on the release build. Prompts are fixed and frozen. Demo **recordings** are made from verified live runs on the frozen release; there is no cache warm-up.

### Schedule

| Time | Step | Who |
|---|---|---|
| 14:00–15:00 (≤ 15:30) | Promotion of `rc-1` to the pre-staged T1, cutover steps 1–7 | E4 ([PLT-10](./modules/01-platform.md#plt-10)) |
| 14:00–15:00 | Judge-path dry run of `rc-1` in preview; live case list prepared and B8 sheet final (moved from [LLM-05](./modules/09-llm.md#llm-05)) | E2, E3 |
| 14:00–15:00 | B5 P0 slice: six planted flaws and five clean references written and frozen (SHA-256 in `ACCESS.md`); `b5` runner | E1 ([EVR-09](./modules/15-evaluation.md#evr-09)) |
| 15:00–16:00 | Engine parity on T1 | E1 ([ENG-15](./modules/03-engine.md#eng-15)) |
| 15:00–17:00 | Uncached live runs, staggered to the limit of 10 LLM jobs per 10 minutes per session and IP: the `b5` live part at 15:00 (8 review jobs), T-24 and the three B1 drafts at 15:11 (7 jobs), B8 at 15:22 (6 jobs) | E3 ([LLM-06](./modules/09-llm.md#llm-06)) |
| 15:00–18:00 | Judge-path E2E on T1 | E2 ([EVR-07](./modules/15-evaluation.md#evr-07)) |
| 15:30–16:30 | T-06 chart check and calculator reconciliation | E4 ([EVR-10](./modules/15-evaluation.md#evr-10)) |
| 16:00–16:30 | Adjudication of R1's catches and of its findings on the clean references (`b5` results are ready by about 15:30) | E1 ([EVR-09](./modules/15-evaluation.md#evr-09)) |
| 16:30–16:45 | Confirmation of E1's calls; T-18 slice rule applied | E4 ([EVR-10](./modules/15-evaluation.md#evr-10)) |
| 16:45–17:00 | If the rule triggered: `REVIEW_AUTORUN=false`, container recreated, `/api/meta` checked. The reviewer prompt stays frozen from the 15:00 `b5` run; a later change means recordings with auto-runs off and a D6 rerun | E4 |
| 17:00–18:00 | B8 scoring (E4 second reviewer); prompt fixes; affected T-24 cases rerun; prompts frozen | E3, E4 |
| 18:00–19:00 | Demo recordings: each AI beat run live once on frozen prompts, recorded and **published** for judges; each replayed once in a fresh judge session on a fresh sample copy | E3 |
| 18:00–19:00 | Spend reconciliation; T1 dump; draft eval report from the `rc-1` runs, due 19:00 | E4 |
| 18:00–19:00 | Performance numbers into the report; the D6 fix list | E2 ([EVR-08](./modules/15-evaluation.md#evr-08)) |
| 19:00–19:30 | **Checkpoint C5P on T1**, including the draft report it checks (C5P.6) | All |

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [01 · Platform and delivery](./modules/01-platform.md) | [PLT-10](./modules/01-platform.md#plt-10) Promotion to T1 (E4, 1.5 h) |
| [03 · Engine](./modules/03-engine.md) | [ENG-15](./modules/03-engine.md#eng-15) Parity on T1 (E1, 1 h) · [ENG-16](./modules/03-engine.md#eng-16) Engine defect fixes and live-trial support (E1, 2.5 h) |
| [09 · LLM gateway and live AI](./modules/09-llm.md) | [LLM-06](./modules/09-llm.md#llm-06) Uncached live trials on T1 (T-24) and B8 live runs (E3, 2 h) · [LLM-07](./modules/09-llm.md#llm-07) B8 scoring, prompt freeze and demo recordings (E3, 3 h) |
| [15 · Evaluation and release](./modules/15-evaluation.md) | [EVR-07](./modules/15-evaluation.md#evr-07) Judge-path end-to-end tests on T1 (E2, 3 h) · [EVR-08](./modules/15-evaluation.md#evr-08) Candidate dry run, performance report and the Day 6 fix list (E2, 2 h) · [EVR-09](./modules/15-evaluation.md#evr-09) B5 P0 slice: planted flaws, runner and adjudication (E1, 1.5 h) · [EVR-10](./modules/15-evaluation.md#evr-10) T-06, spend reconciliation, live support and the draft report (E4, 3.5 h) |

### Integration checkpoints (19:00, on T1)

| ID | Must work |
|---|---|
| C5P.1 | `/readyz` green on T1, including `ledgerOpening`; `/api/meta` shows the release digests and `aiMode: "live"`; the judge access code works through the approved route |
| C5P.2 | Golden and B10 suites produce the same result hashes on T1 as on the preview |
| C5P.3 | T-24: at least one uncached, non-template draft, Advisor answer, complete decision report and Architect proposal evaluated by the engine, with trace IDs recorded in `evidence/release/LIVE-TRIALS.md` |
| C5P.4 | The budget ledger reconciles the opening balance (probe) and T1 spend; state is `ok` or `warn`; ≥ $1.50 remains for the demo reserve (T-16) |
| C5P.5 | Prompts frozen (`prompts@<version>`). Demo recordings exist for the draft, decision report and Architect beats, made after the freeze on the same release and **published** for judges. Each one replays in a fresh judge session on a fresh sample copy with zero ledger rows, and its links resolve in that project |
| C5P.6 | The draft eval report (Markdown and PDF) is generated from the `rc-1` preview, parity and live runs, with its release status provisional; it is due at 19:00, when this checkpoint starts |
| C5P.7 | B5 P0 slice (errata 2026-12-19): the deterministic part catches 3 of 3 gate-targeted flaws on `rc-1`, or each miss is on the D6 fix list with an owner (T-17 gates `release-1`). Every live case shows a matching input hash and a review pinned to its mutated version. The report gives R1's recall on the 3 judgement-targeted flaws (both adjudicators' calls) and its false-positive share on the 5 clean references ("not assessed" when there are no findings). The T-18 rule's decision on reviewer auto-runs is recorded, and `GET /api/meta` matches it |

**If access is missing at 19:00:** escalate, and mark live qualification **blocked** in the DoD table, never passed. Keep the preview demo labelled "Simulated AI", and continue in the next approved window. The release can then only be submitted as **unqualified** (README §1).

### Definition of done

On T1 with the judge code: run the AI draft live once (uncached), open I1 and its cost links, run a surge, show the trace of the live draft with real tokens and spend, and replay one recording with "Replayed" and no new charge.

---

## Day 6 · Stabilise, verify, rehearse, submit

**Objective.** Only fixes. The final build passes every hard threshold or reports it as failed or blocked. Affected live cases are rechecked, and recordings are re-recorded, after any change. Replay reproduces validated content (T-15). The eval report, one-page note and recordings are produced from the final build, two timed rehearsals succeed in fresh judge sessions, and the deliverables are submitted with an honest release status.

### Module slices

| Module | Slices due on `main` by the checkpoint (assignee, estimate) |
|---|---|
| [03 · Engine](./modules/03-engine.md) | [ENG-17](./modules/03-engine.md#eng-17) Final parity and engine v1.0.0 (E1, 2 h) · [ENG-18](./modules/03-engine.md#eng-18) Demo numbers verified on T1 (E1, 2 h) · [ENG-19](./modules/03-engine.md#eng-19) Fix buffer (E1, ≤ 4 h) |
| [09 · LLM gateway and live AI](./modules/09-llm.md) | [LLM-08](./modules/09-llm.md#llm-08) Live recheck, re-recording and T-15 replay (E3, 3 h) |
| [15 · Evaluation and release](./modules/15-evaluation.md) | [EVR-11](./modules/15-evaluation.md#evr-11) Final eval report (E4, 2 h) · [EVR-12](./modules/15-evaluation.md#evr-12) One-page note and documentation (E4, 1.5 h) · [EVR-13](./modules/15-evaluation.md#evr-13) Restore test, freeze promotion, recordings, backups and submission (E4, 2.5 h) · [EVR-14](./modules/15-evaluation.md#evr-14) Timed rehearsals and fallback rehearsal (E2, 4 h) · [EVR-15](./modules/15-evaluation.md#evr-15) Fixes from rehearsals (E2, ≤ 3 h) · [EVR-16](./modules/15-evaluation.md#evr-16) AI-beat rehearsal (E3, 2 h) |

### Timeline

Both rehearsals run on the **frozen** `release-1` image, and the release status is set only after both (finding 32).

| Time | Activity |
|---|---|
| 08:30–09:00 | Second cutover rehearsal on T1 with the same `rc-1`, if not done on D5 evening: same image ID, a single opening-balance row. Restore test of the D5 dump into a scratch database (E4) |
| 09:00–10:30 | Fix list from Day 5 (P0 defects only); every fix rebuilds the image and reruns the affected preview checks. E4 writes the note and docs |
| 10:30 | **Code freeze**: tag `release-1`. If its image differs from `rc-1`, E4 promotes it (cutover steps 1–7, about 45 min). After this, only demo-blocking fixes with approval from all four leads, and each one restarts the two-rehearsal count |
| 10:30–11:45 | Image changed: E1 reruns parity on T1; E3 reruns **all** T-24 cases on `release-1` and re-records and republishes **every** demo recording (old ones fail with `E_REPLAY_MISMATCH`). Image unchanged: E3 runs T-15. E4 drafts the report from the frozen build |
| 11:45–12:30 | **Rehearsal 1** on `release-1`: timed, fresh browser profile, fresh judge session, fresh sample copies, AI beats through "Replay recorded run". Log every hesitation; the ledger must show no new rows |
| 12:30–13:00 | **Backup recording** of the verified deployment (E2 records, E4 checks) |
| 13:00–13:30 | Presentation fixes only (script, tabs, copy); E4 continues the report |
| 13:30–14:15 | **Rehearsal 2** on the same image: fresh judge session; the gateway made unreachable if E4 can block egress on the T1 firewall; zero new ledger rows either way. T1 `pg_dump` after it |
| 14:15–15:15 | **Release status** set after both rehearsals; final eval report generated (E4); demo numbers sheet on T1 (E1) |
| 15:15–15:45 | **Final recording** (E2 records, E4 checks) |
| 15:45–15:55 | SHA-256 and upload |
| 16:00 | **Submit**: the package checked against [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §5, with the release status |

Adjust the clock times to the organisers' submission deadline; keep the order and the gaps. If a rebuild after the freeze cannot get its re-recordings and two fresh rehearsals before the deadline, submit the last image that passed two rehearsals.

**Late-access variant** (errata 2026-12-19; [LLM-05](./modules/09-llm.md#e3-d5a-02)). If the confirmed bound reached only `release-1`, no live evaluation ran on D5 and no recording exists. `release-1` then differs from `rc-1`, so E4 promotes it at 10:30. Rehearsals must add no ledger rows, so live work runs only outside them, in this priority order:

| Priority | When | Work | Owner | Threshold |
|---|---|---|---|---|
| 1 | 10:30–11:15 | Promote `release-1` with the confirmed card, `MODEL_ROUTES` and `REVIEW_AUTORUN=false`; live smoke (one call) | E4 | Prerequisite |
| 2 | 11:15–11:45 | T-24's uncached draft, decision report and Architect proposal. Record and publish each passing job: these are the demo recordings | E3 (E4 checks) | T-24 (hard); rehearsal 1 needs the recordings |
| 3 | 11:45–12:30 | Rehearsal 1 replays every new recording in a fresh judge session; its replay jobs are T-15's evidence | E2, E3 | T-15 (hard) |
| 4 | 12:30–12:45 | T-24's Advisor answer and the three B1 live drafts, submitted together at 12:30 (4 LLM jobs); T-15's two mismatch controls (replays, outside the job limit) | E3 | T-24 and T-10 (hard); T-11 from the same drafts |
| 5 | 12:45 submit; 13:00–13:30 adjudication | The B5 live part: 8 review jobs at 12:45, once the 12:30 jobs have left the 10-minute window. E1 adjudicates 13:00–13:20 and E4 confirms 13:20–13:30 | E3, E1, E4 | T-18 (soft), reported; the reviewer stays on demand for the demo |
| 6 | 12:56 submit; 14:15–14:45 scoring | B8's six live questions at 12:56, once B5's eight have left the window; scored by E3 and E4 after rehearsal 2 | E3, E4 | Reported |

No 10-minute window holds more than 10 LLM jobs (CONTRACTS §5.8: 10 per 10 minutes per session and IP), and the runner waits out any `429` rather than failing a case ([Evaluation: evaluation harness](./modules/15-evaluation.md#evaluation-harness)). A beat without a recording at 11:45 uses its fallback tab in rehearsal 1. Work not finished by its slot is reported as not run, never squeezed into a rehearsal. A missing hard threshold (T-24, T-10 or T-15) makes the release "Submitted (unqualified)" with the reason. The release status moves to 14:45–15:15.

### Definition of done

- **Build and report.** The final build is tagged. The eval report shows live, probe, fixture and replay results separately with denominators, and states one release status, set after both rehearsals:
  - **Qualified release:** every hard threshold passes, including T-24 on the final release image;
  - **Submitted (unqualified):** each failed or blocked hard threshold is listed with its reason and owner.
- **Note.** The one-page note is regenerated from §15.4 with the release version.
- **Rehearsals and recordings.** Two rehearsals on the frozen image take ≤ 2:45 with zero new charges. The backup and final recordings are saved with checksums.
- **Submission** is complete. A fixture or early probe never qualifies the release.

---

## Day 6 demo execution plan

**Script (≈ 2:45, A§15.1).** Presenter: **E2** (drives the UI). **E3** watches job events and spend; **E4** watches T1 health and is ready to switch to the fallback; **E1** holds the reference numbers sheet and answers numeric questions.

| Time | Beat | What the judges see | Prepared state |
|---|---|---|---|
| 0:00 | Promise (10 s) | "Test your architecture before you build it: the engine decides, the LLM explains." | Start screen |
| 0:10 | AI first draft (30 s) | "Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month": the verified as-built graph lands with traits, "Assumed" chips, coverage and a verdict per regime. The gateway quota failure at peak is shown honestly | **Replay recorded run** (explicit action) of a verified live run on the release build; panels labelled "Replayed" |
| 0:40 | Engine live (25 s) | Open I1; drag cache hits 75% → 60%: PostgreSQL amber (80%) → red (104%, unstable); inspect reads; undo; open the gateway charge to explain the budget failure | I1 project pre-opened in a tab; uncached engine edit (deterministic, instant) |
| 1:05 | Surge and scale (25 s) | 1× → 3× → 5×: new bottlenecks and survival cost; at the 3× basis, larger primary vs read replicas with cost and node vs system throughput deltas | Same tab |
| 1:30 | Swap and decision (30 s) | 20 s: I1 NoSQL-for-3× report with the linked gateway charge and no-fit action; 10 s: pre-opened B10-01 decision — **horizontal** wins at 25 ms and $300 | Report via its recording; B10-01 report pre-opened |
| 2:00 | AI Architect (30 s) | I1 at 1×, original budget: two-topology comparison (A§8.12.1, preset `i1_ingress`) removes the gateway, reuses the ALB, shows linked savings and the certificate; apply and undo | Only if the release snapshot and engine confirm every check, G4 and G9; otherwise show the certified B10-01 result and say the I1 result is unresolved. Never raise I1's budget |
| 2:30 | Trust and export (15 s) | Export PDF; trace timeline with tokens and spend; measured eval scorecard and release status | Trace and scorecard tabs pre-opened |

**Rules.**

- Label replayed calls and pre-opened results.
- Demonstrate at least one uncached engine edit.
- Never imply that replay time is live AI latency.
- Keep ≥ $1.50 of budget for "try it" moments (T-16).
- The B10-01 $200 infeasibility witness is **not** in the timed script; it lives in the eval report.

**Cut order if rehearsal exceeds 2:45** (cut only scheduled items, in this order):

1. the 5× surge step (keep 1× → 3×);
2. trace-timeline detail (keep the scorecard).

The timed script exports only the PDF, so there are no image or JSON export clicks to cut (finding 32). Never cut the positive B10-01 recommendation or the I1 verification.

**Fallbacks (in order).**

1. T1 slow or a job stuck → switch to the pre-opened replayed result tab for that beat and continue.
2. Gateway down → engine and scenarios still run, and AI beats use their published recordings through the explicit replay action, labelled "Replayed". There is never a cache hit or a live retry.
3. A replay into a fresh sample copy fails → the judge-scoped demo project, where every beat's recording has already been replayed ([Identity: access, sessions and scopes](./modules/07-identity.md#access-sessions-and-scopes)).
4. T1 unreachable → the approved VPN backup host with the same image and the latest dump.
5. Everything down → the recording of the verified deployment.

Never present preview fixture output as live AI.

**Pre-demo checklist (E4, 30 minutes before).**

- `/readyz` green, including `ledgerOpening`; budget state `ok`/`warn` with ≥ $1.50.
- Demo projects present (I1, flash sale, B10-01).
- The replay picker in a judge session lists the **published** draft, report and Architect recordings for **this** release, and one replays in a fresh sample copy with a digest match.
- The judge-scoped demo project exists as the replay fallback.
- Browser zoom 100%, notifications off, a fresh profile logged in with the judge code.
- Tabs pre-opened in beat order; the recording file and backup host URL at hand; database dumped.

<a id="platform-milestone-m1"></a>
## After the hackathon · Platform milestone M1 (proposed)

**Proposed, not scheduled. Nothing here starts before `release-1`** (D-34). The design is in [PLATFORM-ARCHITECTURE.md](../PLATFORM-ARCHITECTURE.md), and the work is in modules 16–22. M1 has no day plan. Modules integrate in their numbered order, every slice is one pull request against `main` as in the hackathon, and contract PRs come first in each module.

**Entry criteria.**

- `release-1` is tagged, and the Day 1 line and modules 01–15 are on `main`.
- The open decisions that block a slice are decided: OD-3 (email provider) before ACC-02, OD-6 (provider limits) before OPS-03 and the load tests.

**Exit criteria.**

- Every M1 slice below is accepted.
- M-01–M-10 are met at 1.5× the assumed peak ([PLATFORM §17.4](../PLATFORM-ARCHITECTURE.md#174-m1-targets)).
- The scenarios in [TEST-SCENARIOS.md](./TEST-SCENARIOS.md) pass on a release candidate. None has been executed yet.

### M1 slices in order

| Module | Slices in order (assignee, estimate) |
|---|---|
| [16 · Administration and configuration](./modules/16-administration.md) | [ADM-01](./modules/16-administration.md#adm-01) Contracts: settings, platform role, usage and admin routes (E4, 1 h) · [ADM-02](./modules/16-administration.md#adm-02) Settings store and resolver (E4, 2.5 h) · [ADM-03](./modules/16-administration.md#adm-03) Platform administrator role and bootstrap (E4, 1.5 h) · [ADM-04](./modules/16-administration.md#adm-04) Workspace lifecycle: create for an owner, suspend, delete and purge (E4, 2.5 h) · [ADM-05](./modules/16-administration.md#adm-05) Feature availability and model routing in settings (E3, 2 h) · [ADM-06](./modules/16-administration.md#adm-06) Usage metering and limits (E1, 2.5 h) · [ADM-07](./modules/16-administration.md#adm-07) Admin console and workspace settings screens (E2, 3 h) |
| [17 · Accounts and recovery](./modules/17-accounts.md) | [ACC-01](./modules/17-accounts.md#acc-01) Contracts and the email port (E4, 1 h) · [ACC-02](./modules/17-accounts.md#acc-02) Password recovery (E4, 2 h) · [ACC-03](./modules/17-accounts.md#acc-03) Profile, password change and email change (E4, 2 h) · [ACC-04](./modules/17-accounts.md#acc-04) Email verification (E4, 1 h) · [ACC-05](./modules/17-accounts.md#acc-05) Account deletion and data export (E1, 2 h) · [ACC-06](./modules/17-accounts.md#acc-06) Account screens (E2, 2.5 h) |
| [18 · Scale and operations](./modules/18-operations.md) | [OPS-01](./modules/18-operations.md#ops-01) Worker role, job classes and graceful shutdown (E4, 2 h) · [OPS-02](./modules/18-operations.md#ops-02) Fair dispatch and admission control (E4, 2.5 h) · [OPS-03](./modules/18-operations.md#ops-03) Shared provider limiter and circuit breaker (E3, 2 h) · [OPS-04](./modules/18-operations.md#ops-04) Metrics, job monitor and alerts (E4, 2.5 h) · [OPS-05](./modules/18-operations.md#ops-05) Load-test suite and capacity report (E1, 3 h) · [OPS-06](./modules/18-operations.md#ops-06) Backups, restore drill and migration safety (E4, 2 h) · [OPS-07](./modules/18-operations.md#ops-07) Dependency and image scanning (E3, 1 h) |
| [19 · Requirements and design review](./modules/19-requirements.md) | [REQ-01](./modules/19-requirements.md#req-01) Contracts: requirement documents, questions, reviews, threads and approvals (E2, 1 h) · [REQ-02](./modules/19-requirements.md#req-02) Requirement documents and revisions (E4, 2.5 h) · [REQ-03](./modules/19-requirements.md#req-03) Clarifying questions (E3, 2 h) · [REQ-04](./modules/19-requirements.md#req-04) Review requests and discussion threads (E4, 2.5 h) · [REQ-05](./modules/19-requirements.md#req-05) Architecture approvals (E3, 1.5 h) · [REQ-06](./modules/19-requirements.md#req-06) Requirements, review and approval screens (E2, 3.5 h) |
| [20 · Architecture approaches and optimisation](./modules/20-approaches.md) | [APR-01](./modules/20-approaches.md#apr-01) Contracts: approach sets, approaches and the trade-off matrix (E3, 1 h) · [APR-02](./modules/20-approaches.md#apr-02) Pattern-set selection (E1, 2 h) · [APR-03](./modules/20-approaches.md#apr-03) Approach-set pipeline (E3, 3 h) · [APR-04](./modules/20-approaches.md#apr-04) Trade-off matrix and recommendation (E1, 2 h) · [APR-05](./modules/20-approaches.md#apr-05) Approach comparison and apply screens (E2, 3 h) · [APR-06](./modules/20-approaches.md#apr-06) Shared optimisation and lineage (E3, 2 h) |
| [21 · Community posts](./modules/21-community.md) | [CMY-01](./modules/21-community.md#cmy-01) Contracts: posts and reports (E2, 0.5 h) · [CMY-02](./modules/21-community.md#cmy-02) Publishing and post management (E1, 2 h) · [CMY-03](./modules/21-community.md#cmy-03) Browsing, viewing and copying (E1, 1.5 h) · [CMY-04](./modules/21-community.md#cmy-04) Reports and moderation (E4, 1.5 h) · [CMY-05](./modules/21-community.md#cmy-05) Community screens (E2, 3 h) |
| [22 · AI provider keys](./modules/22-provider-keys.md) | [KEY-01](./modules/22-provider-keys.md#key-01) Contracts: provider keys and AI provider routes (E3, 1 h) · [KEY-02](./modules/22-provider-keys.md#key-02) Endpoint rules, encrypted key store and key check (E1, 3.5 h) · [KEY-03](./modules/22-provider-keys.md#key-03) Per-job key selection, spend and limits (E3, 2.5 h) · [KEY-04](./modules/22-provider-keys.md#key-04) AI provider settings and "AI is not set up" states (E2, 2 h) |

### M1 hours per person

| E1 | E2 | E3 | E4 | Total |
|---|---|---|---|---|
| 18.5 | 18.5 | 18 | 29 | **84** |

E4 carries the most M1 work (29 h). The others pick up E4's later slices when their own modules are done; reassigning a slice keeps its module owner as reviewer.

### Decided slices that M1 schedules

These are unchanged; M1 only schedules them:

- [IAM-09](./modules/07-identity.md#iam-09) (P1 of D-31): session list, admin reset links and audit view. It provides the recovery fallback and the session list that [Accounts](./modules/17-accounts.md) links to.
- [COL-08](./modules/12-collaboration.md#col-08) (P1 of D-32): only its cross-process relay, needed before a second API process ([OPS-08](./modules/18-operations.md#ops-08)). Its other items stay P1.

### Later (M2+), not scheduled

- [ADM-08](./modules/16-administration.md#adm-08) Settings history view and time-limited support access (E4, about 3 h)
- [ACC-07](./modules/17-accounts.md#acc-07) Multi-factor authentication and personal access tokens (E4, about 4 h)
- [OPS-08](./modules/18-operations.md#ops-08) A second API process and a connection pooler (E4, about 3 h)
- [REQ-07](./modules/19-requirements.md#req-07) Email notifications and mentions (E2, about 3 h)
- [APR-07](./modules/20-approaches.md#apr-07) More approaches and custom pattern sets (E3, about 3 h)
- [CMY-06](./modules/21-community.md#cmy-06) Public read-only links (E2, about 2 h)
- [KEY-05](./modules/22-provider-keys.md#key-05) Personal keys, more providers, re-sealing and spend caps (E3, about 3 h)
