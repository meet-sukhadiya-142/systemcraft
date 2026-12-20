# Daily plan · what must be true at the end of every day

> One file for the whole team. Each day lists the objective, every developer's tasks (IDs link to the full specification in the developer files), integration checkpoints, shared test scenarios, measurable acceptance criteria, deliverables and the definition of done that must be **demonstrated at the 18:00 integration**. Nothing here is implemented yet; this is the plan. It expands A§14.3 (ARCHITECTURE.md, v1.4) without changing its day boundaries.

## 1. Daily rhythm

| Time | Activity | Owner |
|---|---|---|
| 09:00 | Fetch, start your day branch at the top of the shared line (`git switch -c <branch> <top branch>`), read today's section of this file and your DEV file, then build | Everyone |
| 10:00 | Stand-up (10 min): yesterday's DoD status, today's blockers, contract changes needed | E4 facilitates |
| 10:10–17:45 | Build on your day branch: move it to the top by rebase and commit each task there, one task per commit; one reviewer (engine commits reviewed by the oracle author, E4) | Everyone |
| 13:00 | Integration sync: every developer moves to the top and runs the checks; the top of the shared line must stay green | Everyone |
| 17:45 | Checkpoint build: everything the 18:00 checkpoint exercises is at the top of the line; open the day's pull request from the top branch into `main` so CI runs on it | Everyone |
| 18:00–18:30 | **Integration checkpoint** on the stack built from the top branch (the protected preview redeploys from `main` after the day's merge; from D5 afternoon: on T1): run the day's shared scenarios live, record pass/fail in `evidence/daily/DAY-n.md` | E4 runs; all attend |
| 18:30–19:30 | Second reviews within the booked owner hours (§2); use the remaining minutes for checkpoint fixes, committed at the top | Everyone |
| 19:30 | The day's merge: the top branch's pull request merges into `main` with **Create a merge commit** (never squash or rebase-merge) once CI is green; the preview redeploys from `main` | Everyone |
| 19:45 | Tag `day-n` on the merge commit; failed checkpoint items that were not re-run green are listed with owner and fix time; E4 posts the DoD table | E4 |

D1–D4 use 09:00–19:30 with 30 minutes for breaks. The ten owner-hours include stand-up, integration and reviews, not ten coding hours plus meetings (GD-14). Protect the 17:45 checkpoint build. A missed required check is recorded and displaces optional work, not a review.

**Rules that keep the team integrated.**

1. **Contracts first.** `packages/domain` is frozen on Day 1 at 12:00 ([CONTRACTS.md](./CONTRACTS.md) §1). Every cross-team call goes through a typed contract with a committed fixture.
2. **Mocks before dependencies.** Each consumer starts against fixtures (`ValidResult` for I1, scenario sets, fixture LLM responses, API samples) and switches to the real producer the day it lands. Nobody waits.
3. **`main` is always deployable.** CI (lint, types, unit, layer rules, contracts, and each eval suite from the day the gate matrix below enables it) blocks merges. A red `main` is fixed before any new work.
4. **The checkpoint is binary.** Each item passes on the preview (or T1) or it is listed as failing with an owner and a fix time. A failing P0 item takes priority the next morning over new work.
5. **Tests are written with the feature.** The task that builds a feature also adds its unit, property, golden-runner or E2E case. Day 5 runs and fixes; it does not author suites from scratch.
6. **Scope pressure.** If a developer's day overruns, the overflow follows the cut order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3. P1 items are cut before any P0 item slips a day.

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
| E2E judge path (grows daily) | login, drag, connect, save, reload, undo | + five controls, "Verified", rebase after 409 | + cost/latency, scenario bar, fixture draft with clarification and apply, project menu (switch, rename) and samples | + compare, scale and swap at a basis, report, Architect (no apply, verdict pending), basic trace list, fixture replay picker | **full**: + exports and re-import with origins, PDF metric links, Architect apply, a published recording replayed in a fresh judge sample copy | full, on T1 |
| Image smoke test | real: check-config, migrate, health, static, engine run | real | + fixture job | + `rc-0` save/load dry run (overnight) | real (required) | real |
| `--suite all` gate summary | — | — | — | overnight on `rc-0` | required green on the exact 12:30 candidate commit (T-06, a scripted chart check plus a manual calculator reconciliation, runs on D5 PM and gates the release status, not `rc-1`) | required |

## 2. Capacity and schedule

Task timeboxes are capped at **10 h per day** per developer (GD-14). The Day 5 morning window is 09:00–14:00 (5 h), with the `rc-1` checkpoint at 14:00.

| Day | E1 | E2 | E3 | E4 |
|---|---|---|---|---|
| D1 | 10 (mock **review** 0.5 h; E3 builds the I1 mock) | 10 | 10 (I1 fixtures 1 h replace the probe skeleton) | 10 |
| D2 | 10 | 10 | 10 | 10 |
| D3 | 10 | 10 (peak timeline 1 h; project menu with samples +0.5 h) | 10 | 10 |
| D4 | 10 (includes 1.5 h failure tests) | 10 (compare 2 h, report 1.5 h, failure controls 1 h, replay picker/trace list/reference 1 h) | 10 | 10 (eval harness 1 h; renderer moved to D5 PM) |
| D5 AM 09:00–14:00 (candidate cutoff 12:30) | 5 | 5 (exports 2.5 h; trace and onboarding 1 h; measuring the candidate 1.5 h) | 5 | 5 (replay with publishing 1.5 h; `rc-1` 1.5 h) |
| D5 PM 14:00–19:00 | 5 | 5 | 5 | 5 |
| D6 | 4 + fix buffer ≤ 4 h | 4 + fix buffer ≤ 3 h | 5 | 6 (restore test moved here) |
| Flexible task | — | — | E3-PROBE-01, ≤ 1 h within a booked slot below, not an eleventh hour. Rubric and route decision in E3-D5A-02 | T1 preparation is included in E4-D5A-03 |
| **Task hours** | **54 + up to 4 fixes** | **54 + up to 3 fixes** | **56** including the 1 h probe | **56** |

- **Probe slot.** Reserve 60 of E3-D4-04's 90 minutes for E3-PROBE-01 or the work it displaces. Use 16:00–17:00 on the first eligible day with a working client, approved VPN host, input bound, attribution and spending authority (DEV-3 §4). Protect the D1 freeze, mocks and daily gates. If access arrives only on D5, use the E3-D5A-02 fallback before cutover step 5. Do not book a second probe hour. Score the rubric and decide routes on D5 morning under the existing late-access rules.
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

  E4 reviews engine PRs as the oracle author. E2 reviews because E2 authors no knowledge. The other 30 minutes of E3-D4-04 are for the remaining required pattern cards, not optional cards or review overflow.
- **T1 pre-staging.** Confirm access as soon as possible. Use up to one hour of [E4-D5A-03](./DEV-4-PLATFORM.md#e4-d5a-03) after the `rc-0` dry run. No extra “any day” platform hour. Missing access follows the escalation and late-access rules.
- **Day 4 evening.** E4 tags `rc-0` at 18:30. CI runs `--suite all` overnight, plus the image job as the packaging dry run (`docker save`/`load`, smoke test). Results are ready at 09:00 on D5, so D5 morning is for fixes and one repeat, not for first runs.
- **Day 5 afternoon.** Promotion is pre-staged, so it takes about 1 h (14:00–15:00, at most 15:30). The five hours of dependent AI work start at 15:00 (§Day 5 afternoon), and checkpoint C5P runs at 19:00, when the draft report it checks is due.

<a id="product-integration"></a>
### Allocated work and trade-offs

[A§14.5](../ARCHITECTURE.md#delivery-scope) fixes the scope. **112 tasks** (30 / 28 / 25 / 29) have nominal estimates of 220 h before fix buffers, at most 227 h including them. These are ceilings, not additive calendar bookings: E3's flexible probe replaces an hour, it never extends a day. The only added task IDs are on D4. Neither uses the D1 freeze, D5 proof window, probe allowance or rehearsal time.

- **E1-D4-06 · 1.5 h.** D4-02 falls from 3 to 2 h by limiting manual swaps to the three brief cases and guarded API Gateway → ALB. Defer dedicated REST → HTTP and ALB → NLB dialog variants, not the optimiser's existing moves or guards. D4-03 falls from 2 to 1.5 h by leaving optional cost crossover search out. Use that 1.5 h for five fixed changes, a loop over eligible tiers and fixture checks.
- **E2-D4-06 · 1 h.** D4-01 falls from 2.5 to 2 h by showing qualitative trade-offs in the report only, not duplicating those rows in Compare. D4-03 falls from 2 to 1.5 h by reusing Compare's outcome and metric components without a custom sensitivity display. Use the hour for failure selection, sweep rows, reset and a browser check.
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
| 09:00–10:00 | Monorepo scaffold pushed (workspaces, Turborepo, TS strict, ESLint, Prettier, Vitest, dependency-cruiser) | E4 (E4-D1-01) |
| 09:30–12:00 | `packages/domain` v1 written from [CONTRACTS.md](./CONTRACTS.md) §3; reviews in parallel by package owner; merge and tag `contracts-v1` at 12:00 | E4 (E4-D1-02) with E1, E2, E3 (E1-D1-01, E3-D1-01) |
| 10:00 | Stand-up; access requests sent to organisers (VPN machine for the probe, T1 host, judge route) | E4 (E4-D1-07) |
| 12:00–13:00 | Fixtures committed: the I1 `ValidResult` (all eight cost lines, path witnesses, timeline) and the surge `ScenarioComputation` (E3, reviewed by E1); fixture LLM happy paths (E3); API samples (E4) | E3, E1, E4 |

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D1-01](./DEV-1-ENGINE.md#e1-d1-01) contract review and mock review (0.5 h) · [E1-D1-02](./DEV-1-ENGINE.md#e1-d1-02) catalog schemas, loaders, `PricingProvider` and the edge-rule resolver (2 h) · [E1-D1-03](./DEV-1-ENGINE.md#e1-d1-03) engine skeleton, canonicalise, hashing (1.5 h) · [E1-D1-04](./DEV-1-ENGINE.md#e1-d1-04) validation V1–V11 (2 h) · [E1-D1-05](./DEV-1-ENGINE.md#e1-d1-05) resolve, order, propagation (2.5 h) · [E1-D1-06](./DEV-1-ENGINE.md#e1-d1-06) capacity, utilisation, health for core archetypes (1.5 h) |
| **E2** | [E2-D1-01](./DEV-2-FRONTEND.md#e2-d1-01) app scaffold, session screen, "Simulated AI" banner (2 h) · [E2-D1-02](./DEV-2-FRONTEND.md#e2-d1-02) ID-keyed store with grouped undo and the edit-cycle tests (2 h) · [E2-D1-03](./DEV-2-FRONTEND.md#e2-d1-03) canvas nodes, edges (`edgeId()`), connect, delete (3 h) · [E2-D1-04](./DEV-2-FRONTEND.md#e2-d1-04) catalog palette with drag-and-drop (1.5 h) · [E2-D1-05](./DEV-2-FRONTEND.md#e2-d1-05) inspector shell with schema-generated forms (1.5 h) |
| **E3** | [E3-D1-01](./DEV-3-AI.md#e3-d1-01) AI/job contract review (1 h) · [E3-D1-02](./DEV-3-AI.md#e3-d1-02) `llm` package: port, decorators, upper-bound reservations, fixture and direct transports (3 h) · [E3-D1-03](./DEV-3-AI.md#e3-d1-03) fixture library v1 (2 h) · [E3-D1-04](./DEV-3-AI.md#e3-d1-04) G0 quantity parser, span reconciliation and extraction task (3 h) · [E3-D1-05](./DEV-3-AI.md#e3-d1-05) I1 result and scenario fixtures (1 h, 12:00–13:00) |
| **E4** | [E4-D1-01](./DEV-4-PLATFORM.md#e4-d1-01) monorepo scaffold (1.5 h) · [E4-D1-02](./DEV-4-PLATFORM.md#e4-d1-02) domain PR and freeze (1.5 h) · [E4-D1-03](./DEV-4-PLATFORM.md#e4-d1-03) CI pipeline (1 h) · [E4-D1-04](./DEV-4-PLATFORM.md#e4-d1-04) database, Drizzle, migrations, local Compose (1.5 h) · [E4-D1-05](./DEV-4-PLATFORM.md#e4-d1-05) Fastify skeleton and core routes (2.5 h) · [E4-D1-06](./DEV-4-PLATFORM.md#e4-d1-06) protected preview deployment (1.5 h) · [E4-D1-07](./DEV-4-PLATFORM.md#e4-d1-07) access requests and bundle manifest (0.5 h) |

### Integration checkpoints (18:00)

| ID | Producer → consumer | Must work |
|---|---|---|
| C1.1 | E4 CI → everyone | `contracts-v1` tag on `main`; CI green with the D1 column of the gate matrix (§1.1), where SSE and import are route contracts on fixtures until D3/D4; a deliberate `import 'openai'` in `packages/engine` fails the layer check |
| C1.2 | E4 preview → E2 | `https://<preview>/` asks for the access code; after login `/api/meta` shows `aiMode: "simulated"` and the banner is visible |
| C1.3 | E4 catalog route → E2 palette | Palette shows the 13 P0 items grouped by family from the **labelled D1 stub catalog** (fixture data: `fixture: true` on each stub variant; chart tiers with organiser-assumption capacity and latency, no prices yet; P0-lite may still be missing); dragging an item creates a node; connecting two nodes creates a slug edge ID from `edgeId()`. Selectability is enforced from D2 for delivered entries and from D4 for all (finding 30) |
| C1.4 | E2 store → E4 versions | Edit → autosave or Save → `201` with `versionId`, `state` and the echoed `clientRev`; reload restores the graph; a stale `parentId` returns `409 E_STALE_PARENT`, and the rebase keeps the edit |
| C1.5 | E1 engine → E4 engine route | `POST /api/engine/runs` on the I1 fixture returns a stored run whose PostgreSQL node has `rho` 0.8 and `health: "warning"` (cost and latency may be absent until D2–D3) |
| C1.6 | E3 `llm` → tests | `LLMClient.call` with `LLM_TRANSPORT=fixture` returns `{origin: "fixture", status: "ok"}` for a known request and `E_FIXTURE_MISSING` for an unknown one |

### Acceptance criteria

- CI completes in < 10 minutes; dependency-cruiser and the restricted-globals rule run on every package.
- Engine unit tests: V1–V11 each have a passing and a failing fixture; I1 propagation gives 1,000 RPS at the gateway, 250 RPS per app task, 800 cache lookups, 200 + 200 database operations.
- G0 parser passes ≥ 20 phrase fixtures ("2k RPS", "2,000 requests per second", "10× peaks", "$3,000/month", "80% reads"). "300 ms p99" alone yields an `unsupported_target` clarification item, never a mean-latency target.
- `edgeId()` on two 40-character node IDs yields a slug of at most 40 characters; the second edge on the same pair gets `_2`.
- The web app renders 100 synthetic nodes without console errors (performance measured on D2).
- No environment other than the probe and T1 has any gateway variable set (startup validation enforces it).

### Deliverables

`packages/domain@1.0.0`; `packages/catalog` loaders with 13 P0 variant stubs; engine stages for validate, propagate and core capacity; `apps/web` shell with canvas, palette, store and inspector; `packages/llm` with fixture transport; `apps/server` with session, meta, catalog, projects, versions and engine-run routes; PostgreSQL migrations; Dockerfile and Compose files; preview URL; `evidence/daily/DAY-1.md`.

### Definition of done (demonstrated at 18:00)

Log in to the preview → open a blank project → drag API gateway, load balancer, compute, relational DB from the palette → connect them → save → reload the page and see the same graph → run the engine on the I1 fixture from the API (or a test) and see the database flagged Warning → show the "Simulated AI" banner.

---

## Day 2 · Engine depth, live recompute and the first draft topology

**Objective.** Every P0 archetype computes load, capacity and latency; edits recolour the canvas through the preview worker with no visible lag; autosave produces a server hash that matches the preview ("Verified"); the pricing snapshot v1 and verified registries are in the image; golden cases 1–10 pass; the fixture draft pipeline turns a requirement into a valid, unsized graph.

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D2-01](./DEV-1-ENGINE.md#e1-d2-01) queue and stream fluid model (3 h) · [E1-D2-02](./DEV-1-ENGINE.md#e1-d2-02) batch, file units, schedules (1.5 h) · [E1-D2-03](./DEV-1-ENGINE.md#e1-d2-03) DynamoDB, Lambda, replicas, connections, sinks, fan-out, limiter wait mode (2 h) · [E1-D2-04](./DEV-1-ENGINE.md#e1-d2-04) latency: Erlang C, delay model, slowest active sync path (2.5 h) · [E1-D2-05](./DEV-1-ENGINE.md#e1-d2-05) P0 component cards batch A (1 h) |
| **E2** | [E2-D2-01](./DEV-2-FRONTEND.md#e2-d2-01) preview worker with the preview bundle and policy channel (2.5 h) · [E2-D2-02](./DEV-2-FRONTEND.md#e2-d2-02) health visuals with path-witness overlays (2 h) · [E2-D2-03](./DEV-2-FRONTEND.md#e2-d2-03) workload bar with peaks and "Assumed" chips from input origins (2 h) · [E2-D2-04](./DEV-2-FRONTEND.md#e2-d2-04) verdict banner, status bar, autosave, verification states, history list (2 h) · [E2-D2-05](./DEV-2-FRONTEND.md#e2-d2-05) SSE client and job-state component (1.5 h) |
| **E3** | [E3-D2-01](./DEV-3-AI.md#e3-d2-01) graph DSL printer/parser with `edgeId()` (1.5 h) · [E3-D2-02](./DEV-3-AI.md#e3-d2-02) topology task and proposal mapping via pattern defaults (2.5 h) · [E3-D2-03](./DEV-3-AI.md#e3-d2-03) G1/G2 repair loop and template fallback (2 h) · [E3-D2-04](./DEV-3-AI.md#e3-d2-04) deterministic layout and the checked proposal (1.5 h) · [E3-D2-05](./DEV-3-AI.md#e3-d2-05) pattern cards batch A and dimension sets (2.5 h) |
| **E4** | [E4-D2-01](./DEV-4-PLATFORM.md#e4-d2-01) pricing snapshot v1 (3 h) · [E4-D2-02](./DEV-4-PLATFORM.md#e4-d2-02) registries verified against sources (1.5 h) · [E4-D2-03](./DEV-4-PLATFORM.md#e4-d2-03) oracle golden cases 1–10 (3 h) · [E4-D2-04](./DEV-4-PLATFORM.md#e4-d2-04) knowledge v1 and frozen B8 labels (2.5 h) |
| **Any day** | [E3-PROBE-01](./DEV-3-AI.md#e3-probe-01) build and paid run of the isolated O-2/O-8 probe and route checks as soon as an approved VPN machine exists **and** a confirmed bound exists (confirmed rates with a billing bound, or a hard-capped probe key) (1 h, ≤ $1.00; §2 probe-day rule; rubric and route decision in E3-D5A-02) |

### Integration checkpoints (18:00)

| ID | Producer → consumer | Must work |
|---|---|---|
| C2.1 | E1 engine → E2 worker | Changing RPS from 1,000 to 3,000 on I1 recolours App and PostgreSQL to Critical; committed-edit-to-paint p95 < 50 ms at 100 nodes on a developer laptop |
| C2.2 | E2 autosave → E4 → E1 | After 2 s idle a version is saved; server `resultHash` equals the worker's; status bar shows "Verified". An edit made during the save keeps "Unsaved changes", and a forced timeout shows "Unverified" until the retried run lands |
| C2.3 | E4 snapshot → E1 cost inputs | `PricingProvider.price("chart.apigw")` returns origin `organiser_chart`, chart IDs `apigw.tier1` and `apigw.tier2`, the two tiers ($1.00 per million from 0, $0.90 per million from 300, in millions of requests) and the official URL; `price("aws.vpc.publicIPv4")` returns its offer and SKU. The AWS HTTP API offer stays only as T-06's cross-check |
| C2.4 | E4 oracle → E1 CI | Golden cases B9-01–B9-10 run in CI against the engine; all pass, or each failure is triaged as code or spec at the checkpoint |
| C2.5 | E3 draft (fixture) → E1 validate | Fixture requirement "flash-sale checkout…" produces a `TopologyProposal` that maps to an `ArchitectureDoc` passing G1/G2 with zero errors and a deterministic layout |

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

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D3-01](./DEV-1-ENGINE.md#e1-d3-01) cost model and line items (3 h) · [E1-D3-02](./DEV-1-ENGINE.md#e1-d3-02) ceilings and "Breaks at" (1.5 h) · [E1-D3-03](./DEV-1-ENGINE.md#e1-d3-03) verdict and derivations (1.5 h) · [E1-D3-04](./DEV-1-ENGINE.md#e1-d3-04) sizer (3 h) · [E1-D3-05](./DEV-1-ENGINE.md#e1-d3-05) G5 evaluator and cards batch B (1 h) |
| **E2** | [E2-D3-01](./DEV-2-FRONTEND.md#e2-d3-01) cost (meters, exclusions) and latency (path witnesses) panels (2.5 h) · [E2-D3-02](./DEV-2-FRONTEND.md#e2-d3-02) run inspector with deep links (2 h) · [E2-D3-03](./DEV-2-FRONTEND.md#e2-d3-03) scenario bar with the basis, bottleneck banner, "Breaks at" (2 h) · [E2-D3-04](./DEV-2-FRONTEND.md#e2-d3-04) peak timeline from engine intervals (1 h) · [E2-D3-05](./DEV-2-FRONTEND.md#e2-d3-05) draft dialog, clarification form, Advisor chat v1 and the project menu (2.5 h) |
| **E3** | [E3-D3-01](./DEV-3-AI.md#e3-d3-01) issued claims, bindings, renderer, G6/G7 (3 h) · [E3-D3-02](./DEV-3-AI.md#e3-d3-02) draft pipeline end to end with checked proposals (2.5 h) · [E3-D3-03](./DEV-3-AI.md#e3-d3-03) Advisor v1 (2.5 h) · [E3-D3-04](./DEV-3-AI.md#e3-d3-04) pattern cards batch B and B6 adversarial set (2 h) |
| **E4** | [E4-D3-01](./DEV-4-PLATFORM.md#e4-d3-01) job runner (outbox, fencing, deadlines) and requirement route (3 h) · [E4-D3-02](./DEV-4-PLATFORM.md#e4-d3-02) SSE and event bus (1.5 h) · [E4-D3-03](./DEV-4-PLATFORM.md#e4-d3-03) tracing, budget ledger, prompt records and `GET /api/budget` (1.5 h) · [E4-D3-04](./DEV-4-PLATFORM.md#e4-d3-04) reference systems, seeded samples and scenario routes (1.5 h) · [E4-D3-05](./DEV-4-PLATFORM.md#e4-d3-05) P0-lite catalog entries and cards (2.5 h) |

### Integration checkpoints (18:00)

| ID | Producer → consumer | Must work |
|---|---|---|
| C3.1 | E1 cost → E2 cost panel | I1 cost panel lists all eight lines with the HTTP API line at **$2,395.20** (2,395,200,000 micro-USD), each as its own row (public IPv4 and internet data transfer included) and labelled with its source (organiser chart or AWS reference) and a working official link, the snapshot date and exclusions; the visible rows sum exactly to the displayed total ($3,341.34), with a note that lines outside the organisers' chart use AWS's official price; verdict banner shows budget FAIL with margin |
| C3.2 | E1 derivations → E4 route → E2 inspector | Clicking PostgreSQL utilisation opens `λr/μr + λw/μw = 200/500 + 200/500` with clickable inputs and the capacity source (organiser chart, `sql.small`) |
| C3.3 | E2 draft dialog → E4 jobs/SSE → E3 draft → E1 sizer | Submit the flash-sale requirement. Stages stream over SSE, and the **checked proposal** appears with Apply enabled before the explanation finishes. Its graph is the sizer's as-built design: at 10× peaks the gateway sees 11,180 RPS against the 10,000 RPS quota, so it is labelled INFEASIBLE with that failure, never feasible. Apply creates exactly one version with origin `ai_draft` as one undo step. The explanation renders with linked numbers, and the job shows `origin: fixture`. A two-budget requirement returns the clarification form instead of a graph |
| C3.4 | E3 Advisor → E1 engine | Advisor question "Why is the database amber?" (fixture plan `explain_metric` naming a catalogued claim) returns an answer whose number chip opens the same derivation |
| C3.5 | E4 samples and projects → E2 project menu | The project menu (E2-D3-05) lists the session's projects, opens and renames them, and saves a pending edit before switching. Its "Load a sample" entry creates copies of I1, B.3, B.5 and B10-01 in the caller's scope; all compute without validation errors, and B.3 shows its gateway-throughput failure. B.3 and B.5 come from their **declared seed fixtures** today (labelled in the menu); the sized seeds replace them on D4 (finding 30). The full onboarding screen is D5 |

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

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D4-01](./DEV-1-ENGINE.md#e1-d4-01) surge scenario with survival sizing (2 h) · [E1-D4-02](./DEV-1-ENGINE.md#e1-d4-02) scaling and four manual swaps at a basis (2 h) · [E1-D4-03](./DEV-1-ENGINE.md#e1-d4-03) policy, ranking and no-fit action (1.5 h) · [E1-D4-04](./DEV-1-ENGINE.md#e1-d4-04) enumerator with branch and bound, resume, G10 (2.5 h) · [E1-D4-05](./DEV-1-ENGINE.md#e1-d4-05) cards batch C (0.5 h) · [E1-D4-06](./DEV-1-ENGINE.md#e1-d4-06) failure tests and N+1 (1.5 h) |
| **E2** | [E2-D4-01](./DEV-2-FRONTEND.md#e2-d4-01) compare view (2 h) · [E2-D4-02](./DEV-2-FRONTEND.md#e2-d4-02) scale and swap dialogs (2 h) · [E2-D4-03](./DEV-2-FRONTEND.md#e2-d4-03) decision report view (1.5 h) · [E2-D4-04](./DEV-2-FRONTEND.md#e2-d4-04) Architect timeline, apply flow and reviewer findings (2.5 h) · [E2-D4-05](./DEV-2-FRONTEND.md#e2-d4-05) fixture-backed replay picker, basic trace list and reference page (1 h) · [E2-D4-06](./DEV-2-FRONTEND.md#e2-d4-06) failure selector and sweep rows (1 h) |
| **E3** | [E3-D4-01](./DEV-3-AI.md#e3-d4-01) decision report pipeline with G8 (2.5 h) · [E3-D4-02](./DEV-3-AI.md#e3-d4-02) Architect agent rounds, modes, merge and explanation (4 h) · [E3-D4-03](./DEV-3-AI.md#e3-d4-03) reviewer R1 (2 h) · [E3-D4-04](./DEV-3-AI.md#e3-d4-04) pattern cards batch C (1.5 h) |
| **E4** | [E4-D4-01](./DEV-4-PLATFORM.md#e4-d4-01) requirement predicates, `PolicyContext` and G4 coverage (2 h) · [E4-D4-02](./DEV-4-PLATFORM.md#e4-d4-02) G5 rule catalogue data (1 h) · [E4-D4-03](./DEV-4-PLATFORM.md#e4-d4-03) trace, search and read-model endpoints, `alternatives` jobs and import (2 h) · [E4-D4-04](./DEV-4-PLATFORM.md#e4-d4-04) oracle 11–25, B4 and B10 fixtures (4 h) · [E4-D4-05](./DEV-4-PLATFORM.md#e4-d4-05) eval harness skeleton and `rc-0` (1 h) |

### Integration checkpoints (18:00)

| ID | Producer → consumer | Must work |
|---|---|---|
| C4.1 | E1 scenarios → E4 routes → E2 scenario bar | I1 1× → 3× → 5× → 1×: App and PostgreSQL flagged as new bottlenecks at 3×; survival cost shown with its coverage label; 1× restores the original run (same hash). Then 1× → 3× → scale → swap → 1× multiplies the load exactly once in every option |
| C4.2 | E1 scaling → E2 scale dialog | Scaling PostgreSQL at the **3× basis**: every option offers the database tier the same **600 writes/s** and 600 reads/s. The primary takes all writes, and the reads only where no read replica serves them. Each option's ratio comes from its own chart tier: write-only 1.20 on `sql.small`, 0.40 on `sql.medium`, 0.20 on `sql.large`; with the reads on the primary (baseline, vertical) 2.40, 0.80, 0.40. Horizontal moves the reads to replicas (0.50 each with one replica), but the primary stays at 1.20 on writes alone, with "cannot fix: writes are bound to the primary"; vertical and hybrid show Δ cost and Δ sustainable RPS against the same `baseline` option. Two tabs at different loads get results at their own load, and only the 3× tab's requests carry `surge` (finding 09) |
| C4.3 | E1 swap → E2 swap dialog | Swaps RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker (edge `app__db`) and API Gateway → ALB produce side-by-side options; on B.4/B.6 (usage plans) the gateway swap is visible but blocked with its rule |
| C4.4 | E1 compare → E3 report → E2 report view | S-NOSQL: four options at 3×, all over budget; report shows the deterministic no-fit action (`try_move apigw_to_alb` with its linked effect), G8 pro and con per option with per-option fact bindings (fixture prose), every number a link and every saving linked to both runs. The policy fixture recommends the qualified option over a cheaper disqualified one |
| C4.5 (**provisional**) | E3 Architect + E1 enumerator → E4 jobs → E2 timeline | S-B1001: candidates stream (kept/rejected with reasons) and the view shows the best verified candidate, horizontal at 216,240,000 micro-USD, with coverage counts and **"verdict pending certificate"**. Without G9 there is no `OPTIMAL` or `INFEASIBLE` label, because the result type requires a certificate for both (finding 30); there is no Apply. The $200-budget variant shows no feasible candidate, its limiting checks and the same pending verdict. A forced interruption returns `INCOMPLETE` with its continuation and no certificate, and "Continue search" reaches the same best candidate with zero model calls. Verdicts, certificates and Apply are verified at C5A.1 |
| C4.6 | E4 trace API → E2 basic trace list | `GET /api/traces/:id` for the Architect job lists spans for each candidate, gate and fixture LLM call with `origin: fixture` and `costMicroUsd: 0`, opened from E2-D4-05's basic list (the D5 timeline view is not needed); scope and coverage open from the timeline |
| C4.7 | E1 evaluation → E2 dock | Run instance loss, cold cache, primary failure, dependency slowdown and zone loss. Sweep eligible tiers independently. Verify reset restores the initial hash and no fault changes paid capacity, project state or ranking. Cases 48–49; use the existing worker and run route. |

### Acceptance criteria

- COST-08 fires on I1 and B.3, is suppressed on B.4/B.6 (usage plans), and the I1 rewrite produces `client → lb → app` with one ALB charged once and two public IPv4 addresses.
- §9.7.1 selector tests: blocked first move, non-improvement, verified improvement and none each produce the documented action; reordering options or changing fixture prose cannot change the action.
- Enumerator: ≤ 256 topologies declared up front; every evaluation, duplicate, invalid move and pruned branch logged in `candidate_evals` with a reason code.
- Golden B9-01–B9-25 green in CI (T-01 complete); B4 and B10 fixtures committed with independent expected outcomes.
- Exit criterion (A§14.3): three real scenarios and simulated AI flows run end to end; COST-08 guards verified; every candidate decision logged.

### Deliverables

`packages/scenarios` (surge, scaling, swap, compare, no-fit and N+1 over independent engine runs); `packages/optimizer` enumerator with `ContinuationRecord` resume and G10; compare view, failure controls, dialogs, report view, Architect timeline with the apply flow, findings cards, fixture-backed replay picker, basic trace list and reference page; report, Architect (four modes) and reviewer pipelines; predicates, `PolicyContext`, G4 and G5 data; trace, search and read-model endpoints, `alternatives`/`continue` jobs and the import route; golden 1–25; B4 (6 cases + 2 controls), B10; eval harness; `rc-0` with the overnight suite; `evidence/daily/DAY-4.md`. **Escalation rule:** if T1 access is still unconfirmed at the 18:00 checkpoint, E4 escalates to the organisers for an approved alternative host the same evening (RK-6).

### Definition of done (demonstrated at 18:00)

On the preview: run I1 through 1×/3×/5×; open the scale dialog for PostgreSQL at 3×; swap the gateway for an ALB and see the side-by-side; ask the NoSQL question and open its report; run the Architect on B10-01 and on the I1 two-topology space and see "coverage complete — verdict pending certificate"; interrupt and continue a search; open the trace of the Architect run. Architect Apply and undo are demonstrated at the D5 14:00 checkpoint, once G9 certifies.

---

## Day 5 morning · Proofs, exports and release candidate (09:00–14:00)

**Objective.** Fixes and one repeat of the overnight run, not first runs. Deterministic correctness is proven on the preview: B10 matches brute force with full proof coverage, interruption returns INCOMPLETE, B4 gives its limiting evidence, property tests pass, the same 1,000 inputs hash identically in both runtimes, and fuzzing finds no crash. Exports, import and replay work; retrieval and tool-use checks pass; `rc-1` is pinned at 14:00 with every hard gate present; T1 is pre-staged.

### Schedule

| Time | Step | Who |
|---|---|---|
| 09:00 | Overnight `--suite all` results on `rc-0` triaged; every failure gets an owner at the 09:15 stand-up | E4 (E4-D5A-01), all |
| 09:15–11:00 | Fixes; G9 certificates; B4/B10 against the oracle; exports; T-22/T-23 | E1, E2, E3 |
| 11:00 | Fixes are at the top of the line; the repeat `--suite all` starts on it | E4 |
| 11:00–12:30 | Replay recordings, judge publishing and the evidence-checking runner (E4-D5A-02); trace timeline, onboarding and the live replay picker (E2-D5A-02) | E4, E2 |
| 12:30 | **Candidate cutoff.** The last D5A commits at the top of the line (G9, exports, replay) form the `rc-1` candidate commit. The final `--suite all` and the image job start on **that exact commit**, and nothing else lands on the line before 14:00 | All; E4 runs |
| 12:30–14:00 | T1 pre-staged (if not done earlier) and readiness checklist (E4-D5A-03); performance and accessibility measured on the candidate (E2-D5A-03) | E4, E2 |
| 14:00 | **Checkpoint C5A**, then tag `rc-1` on the candidate commit only if green | All |

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D5A-01](./DEV-1-ENGINE.md#e1-d5a-01) G9 certificates, B4 and B10 against the oracle (2.5 h) · [E1-D5A-02](./DEV-1-ENGINE.md#e1-d5a-02) property tests, cross-runtime hashes (1,000 × 2 runtimes), hidden-input fuzzing (2.5 h) |
| **E2** | [E2-D5A-01](./DEV-2-FRONTEND.md#e2-d5a-01) exports (envelope, origins, PDF metric links) and import (2.5 h) · [E2-D5A-02](./DEV-2-FRONTEND.md#e2-d5a-02) trace timeline, prompt inspector, onboarding and the live replay picker (1 h) · [E2-D5A-03](./DEV-2-FRONTEND.md#e2-d5a-03) performance and accessibility measured on the candidate (1.5 h) |
| **E3** | [E3-D5A-01](./DEV-3-AI.md#e3-d5a-01) retrieval (T-22) and tool-use (T-23) checks (3 h) · [E3-D5A-02](./DEV-3-AI.md#e3-d5a-02) probe findings applied and the route decision (rubric scoring, `MODEL_ROUTES`), with no paid call before the T1 opening entry; the probe's fallback slot (2 h) |
| **E4** | [E4-D5A-01](./DEV-4-PLATFORM.md#e4-d5a-01) overnight results, fixes and the repeat run (2 h) · [E4-D5A-02](./DEV-4-PLATFORM.md#e4-d5a-02) replay recordings, judge publishing and the runner (1.5 h) · [E4-D5A-03](./DEV-4-PLATFORM.md#e4-d5a-03) `rc-1`, T1 pre-staging and readiness checklist (1.5 h) |

### Integration checkpoint (14:00, replaces the evening checkpoint)

| ID | Must work |
|---|---|
| C5A.1 | T-12 and T-13 on B10 (winner **and** proof coverage) and T-14 on the six proved-infeasible B4 cases, with C-UNPRICED and C-TIE reported separately. The forced interruption of B10-01 gives INCOMPLETE, and continuing reaches the same winner. G9 certificates are stored, and Architect Apply plus undo work on B10-01, so **C4.5 is no longer provisional** |
| C5A.2 | T-02, T-03, T-07: the same 1,000 seeded inputs hash identically, twice each in Node and Chromium; ≥ 1,000 property cases; no NaN or crash on hidden inputs |
| C5A.3 | PNG, SVG and PDF open; PDF price **and** metric links resolve, and a saving links to both values; the JSON `ArchitectureExport` → import reproduces `inputHash`, `resultHash` and the input origins |
| C5A.4 | T-22 and T-23 pass in CI with fixtures (retrieval coverage and abstention; zero disallowed dispatches; `E_PROOF_STALE` on a drifted Architect apply, including a surge-only drift). A **published** fixture recording replays in a fresh judge sample copy with "Replayed" and zero ledger rows, and its delta links and certificate resolve in that project |
| C5A.5 | The 12:30 candidate commit passes `--suite all`, run on **that exact commit**, with **zero missing, empty or quarantined CI hard gates**, including the image smoke test. The image ID and bundle hashes are recorded in `evidence/release/RC-1.md`. I1 ingress totals (3,341,340,879 / 946,140,879 micro-USD) and B10-01 (216,240,000) are verified on the release build |

### Definition of done

The release candidate is tagged `rc-1` at 14:00 on the 12:30 candidate commit. Every CI hard threshold (T-01–T-05, T-07, T-12–T-14, T-22, T-23) is green on the preview. T-06, the scripted chart check plus the manual calculator reconciliation, follows on D5 PM and gates the release status, not `rc-1` (finding 30). The T1 readiness checklist ([DEV-4-PLATFORM.md](./DEV-4-PLATFORM.md#e4-d5a-03)) has no open item except access the organisers still owe. T1 is pre-staged, or the reason it is not is recorded.

---

## Day 5 afternoon · Promotion to T1 and live AI qualification (14:00–19:00)

**Objective.** The same image runs on the approved Crest host (T1) by 15:00 and engine parity is confirmed against the preview. The first uncached live AI trials (T-24) run on the release build. Prompts are fixed and frozen. Demo **recordings** are made from verified live runs on the frozen release; there is no cache warm-up.

### Schedule

| Time | Step | Who |
|---|---|---|
| 14:00–15:00 (≤ 15:30) | Promotion of `rc-1` to the pre-staged T1, cutover steps 1–7 | E4 (E4-D5P-01) |
| 14:00–15:00 | Judge-path dry run of `rc-1` in preview; live case list prepared and B8 sheet final (moved from E3-D5A-02) | E2, E3 |
| 14:00–15:00 | B5 P0 slice: six planted flaws and five clean references written and frozen (SHA-256 in `ACCESS.md`); `b5` runner | E1 (E1-D5P-03) |
| 15:00–16:00 | Engine parity on T1 | E1 (E1-D5P-01) |
| 15:00–17:00 | Uncached live runs, staggered to the limit of 10 LLM jobs per 10 minutes per session and IP: the `b5` live part at 15:00 (8 review jobs), T-24 and the three B1 drafts at 15:11 (7 jobs), B8 at 15:22 (6 jobs) | E3 (E3-D5P-01) |
| 15:00–18:00 | Judge-path E2E on T1 | E2 (E2-D5P-01) |
| 15:30–16:30 | T-06 chart check and calculator reconciliation | E4 (E4-D5P-02) |
| 16:00–16:30 | Adjudication of R1's catches and of its findings on the clean references (`b5` results are ready by about 15:30) | E1 (E1-D5P-03) |
| 16:30–16:45 | Confirmation of E1's calls; T-18 slice rule applied | E4 (E4-D5P-02) |
| 16:45–17:00 | If the rule triggered: `REVIEW_AUTORUN=false`, container recreated, `/api/meta` checked. The reviewer prompt stays frozen from the 15:00 `b5` run; a later change means recordings with auto-runs off and a D6 rerun | E4 |
| 17:00–18:00 | B8 scoring (E4 second reviewer); prompt fixes; affected T-24 cases rerun; prompts frozen | E3, E4 |
| 18:00–19:00 | Demo recordings: each AI beat run live once on frozen prompts, recorded and **published** for judges; each replayed once in a fresh judge session on a fresh sample copy | E3 |
| 18:00–19:00 | Spend reconciliation; T1 dump; draft eval report from the `rc-1` runs, due 19:00 | E4 |
| 18:00–19:00 | Performance numbers into the report; the D6 fix list | E2 (E2-D5P-02) |
| 19:00–19:30 | **Checkpoint C5P on T1**, including the draft report it checks (C5P.6) | All |

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D5P-01](./DEV-1-ENGINE.md#e1-d5p-01) golden, B10 and hash parity on T1 (1 h) · [E1-D5P-02](./DEV-1-ENGINE.md#e1-d5p-02) engine defect fixes and live-trial support (2.5 h) · [E1-D5P-03](./DEV-1-ENGINE.md#e1-d5p-03) B5 P0 slice: planted flaws, runner and adjudication (1.5 h) |
| **E2** | [E2-D5P-01](./DEV-2-FRONTEND.md#e2-d5p-01) judge-path end-to-end tests on T1 (3 h) · [E2-D5P-02](./DEV-2-FRONTEND.md#e2-d5p-02) candidate dry run, performance report and the D6 fix list (2 h) |
| **E3** | [E3-D5P-01](./DEV-3-AI.md#e3-d5p-01) uncached live trials T-24 and B8 live runs (2 h) · [E3-D5P-02](./DEV-3-AI.md#e3-d5p-02) B8 scoring, prompt freeze and demo recordings (3 h) |
| **E4** | [E4-D5P-01](./DEV-4-PLATFORM.md#e4-d5p-01) promotion to T1 (1.5 h) · [E4-D5P-02](./DEV-4-PLATFORM.md#e4-d5p-02) T-06, spend reconciliation, live support and the draft report (3.5 h) |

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

### Developer tasks

| Developer | Tasks (estimate) |
|---|---|
| **E1** | [E1-D6-01](./DEV-1-ENGINE.md#e1-d6-01) final parity and engine v1.0.0 freeze (2 h) · [E1-D6-02](./DEV-1-ENGINE.md#e1-d6-02) demo numbers verified on T1 (2 h) · [E1-D6-03](./DEV-1-ENGINE.md#e1-d6-03) fix buffer (≤ 4 h, demo-blocking engine defects only) |
| **E2** | [E2-D6-01](./DEV-2-FRONTEND.md#e2-d6-01) timed rehearsals and fallback rehearsal (4 h) · [E2-D6-02](./DEV-2-FRONTEND.md#e2-d6-02) fixes from rehearsals (≤ 3 h) |
| **E3** | [E3-D6-01](./DEV-3-AI.md#e3-d6-01) live recheck, re-recording and T-15 replay (3 h) · [E3-D6-02](./DEV-3-AI.md#e3-d6-02) AI-beat rehearsal (2 h) |
| **E4** | [E4-D6-01](./DEV-4-PLATFORM.md#e4-d6-01) final eval report with release status (2 h) · [E4-D6-02](./DEV-4-PLATFORM.md#e4-d6-02) one-page note and docs (1.5 h) · [E4-D6-03](./DEV-4-PLATFORM.md#e4-d6-03) restore test, freeze promotion, recordings, backups, submission (2.5 h) |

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

**Late-access variant** (errata 2026-12-19; DEV-3 E3-D5A-02). If the confirmed bound reached only `release-1`, no live evaluation ran on D5 and no recording exists. `release-1` then differs from `rc-1`, so E4 promotes it at 10:30. Rehearsals must add no ledger rows, so live work runs only outside them, in this priority order:

| Priority | When | Work | Owner | Threshold |
|---|---|---|---|---|
| 1 | 10:30–11:15 | Promote `release-1` with the confirmed card, `MODEL_ROUTES` and `REVIEW_AUTORUN=false`; live smoke (one call) | E4 | Prerequisite |
| 2 | 11:15–11:45 | T-24's uncached draft, decision report and Architect proposal. Record and publish each passing job: these are the demo recordings | E3 (E4 checks) | T-24 (hard); rehearsal 1 needs the recordings |
| 3 | 11:45–12:30 | Rehearsal 1 replays every new recording in a fresh judge session; its replay jobs are T-15's evidence | E2, E3 | T-15 (hard) |
| 4 | 12:30–12:45 | T-24's Advisor answer and the three B1 live drafts, submitted together at 12:30 (4 LLM jobs); T-15's two mismatch controls (replays, outside the job limit) | E3 | T-24 and T-10 (hard); T-11 from the same drafts |
| 5 | 12:45 submit; 13:00–13:30 adjudication | The B5 live part: 8 review jobs at 12:45, once the 12:30 jobs have left the 10-minute window. E1 adjudicates 13:00–13:20 and E4 confirms 13:20–13:30 | E3, E1, E4 | T-18 (soft), reported; the reviewer stays on demand for the demo |
| 6 | 12:56 submit; 14:15–14:45 scoring | B8's six live questions at 12:56, once B5's eight have left the window; scored by E3 and E4 after rehearsal 2 | E3, E4 | Reported |

No 10-minute window holds more than 10 LLM jobs (CONTRACTS §5.8: 10 per 10 minutes per session and IP), and the runner waits out any `429` rather than failing a case (DEV-4 §4.4). A beat without a recording at 11:45 uses its fallback tab in rehearsal 1. Work not finished by its slot is reported as not run, never squeezed into a rehearsal. A missing hard threshold (T-24, T-10 or T-15) makes the release "Submitted (unqualified)" with the reason. The release status moves to 14:45–15:15.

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
3. A replay into a fresh sample copy fails → the judge-scoped demo project, where every beat's recording has already been replayed (DEV-4 §3.2).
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
