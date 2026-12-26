# Roadmap · stage checklist

> The build order for the whole product, as a checklist. The work is split into **six stages** for the core (hackathon) release and one **extended release** afterwards. Each stage lists the module slices to finish, the checkpoints where modules must work together, the acceptance criteria, the deliverables and the definition of done. A stage is finished when every box in it is ticked on the preview (from Stage 6: on the Crest host, T1).
>
> There are no dates and no names here. The slices themselves (goal, build steps, tests) are in the [module guides](./modules/README.md); this file only says **in which order** they come together and **how to prove** that they do.

## 1. How to use this roadmap

1. **Work in stage order.** Start a stage's slices only when the previous stage's checkpoints pass, except slices that need nothing from it (every slice's "Needs" line in its module guide says what it depends on).
2. **Tick a slice** when it is merged to `main` with CI green and its "Done when" passes on the preview ([module rules](./modules/README.md#47-definition-of-done-for-a-slice)).
3. **Run the stage checkpoints** on the preview built from `main`, and record pass or fail per module in `evidence/stages/STAGE-n.md`. A checkpoint is binary: it passes, or it is listed as failing with its module and fix.
4. **Tag** `stage-n` on the `main` commit the checkpoint passed on. Release tags `contracts-v1`, `rc-0`, `rc-1` and `release-1` are named in the stage where they happen.
5. **Should** items (marked *(Should)*) are done only after every Must item in the same stage passes. If a stage overruns, cut in the order of [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3; never cut a hard gate.

**Rules that keep the modules integrated.**

1. **Contracts first.** `core/domain` is frozen as `contracts-v1` in Stage 1 ([CONTRACTS.md](./CONTRACTS.md) §1). Every cross-module call goes through a typed contract with a committed fixture. A change is its own small contract pull request, merged before the implementations that need it ([module rules](./modules/README.md#43-contracts-and-contract-prs)).
2. **Fixtures before producers.** Each consumer starts against fixtures (`ValidResult` for I1, scenario sets, fixture LLM responses, API samples) and switches to the real producer once it is on `main`. Nobody waits.
3. **`main` is always deployable.** CI blocks merges (lint, types, unit, layer rules, contracts, and each eval suite from the stage the gate matrix enables it). A red `main` is fixed before any new work, first by reverting the pull request that broke it.
4. **Tests ship with the slice.** The slice that builds a feature also adds its unit, property, golden-runner or end-to-end case. Stage 5 runs and fixes suites; it does not write them from scratch.
5. **No live model calls** until the AI gateway is configured for a real provider ([09 AI gateway](./modules/09-ai-gateway-and-providers.md)). The preview always uses simulated (fixture) AI.

<a id="new-scope"></a>
### Scope of the core release

[ARCHITECTURE §14.5](../ARCHITECTURE.md#delivery-scope) fixes the scope. The 2026-12-21 scope decision adds three capabilities to the core release: **multi-tenancy** ([06 Accounts, workspaces and access](./modules/06-accounts-workspaces-and-access.md), D-31), **real-time collaboration** ([16 Real-time collaboration](./modules/16-real-time-collaboration.md), D-32) and **guided onboarding** ([15 Onboarding and templates](./modules/15-onboarding-and-templates.md), D-33). Their slices are placed in Stages 2–5 below.

If the core release does not fit, cut the new scope in this order before touching any other Must item, keeping every hard gate and the demo:

1. IAM-06 row-level security → extended, keeping API-level isolation and the T-25 suite;
2. IAM-08 limits → extended, keeping the per-session limits;
3. COL-05 live cursors → extended, keeping avatars and selections;
4. ONB-09 and ONB-10 → extended;
5. COL-06 restore and repair → extended, keeping collaborative apply;
6. ONB-06 tour → extended, keeping the checklist.

**Demo.** The 2:45 script is unchanged. Presence is visible when a second browser is open, but no live collaboration beat is added that could cost the demo its timing; collaboration and workspaces are shown in questions, or in the recorded backup.

## 2. Gate matrix by stage

A gate is **fixture** (runs against committed fixtures and route contracts) until its producer lands, then **real**. A hard gate may never be missing, empty or quarantined from `rc-1` on ([CONTRACTS.md](./CONTRACTS.md) §10, [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §8).

| Gate (suite) | Stage 1 | Stage 2 | Stage 3 | Stage 4 | Stage 5 (`rc-1`) | Stage 6 (`release-1`) |
|---|---|---|---|---|---|---|
| Lint, types, layers, unit, `pnpm audit` report | real | real | real | real | real (audit blocks tags) | real |
| Contracts §10 checks 1–5, 9 and 13 | real (check 5 pending path from Stage 2) | real | real | real | real | real |
| Contracts check 6 (SSE) | fixture: route contract with a stub stream | fixture | real | real | real | real |
| Contracts checks 7, 8 and 10 (export/import, registries, scenario persistence) | fixture | fixture | fixture | real | real | real |
| Contracts check 11 (pipeline adapters, no casts) | fixture: stub adapter | fixture | real: report pipeline | real: + interrupted and continued search | real | real |
| Contracts check 12 (preview bundle) | fixture | real | real | real | real | real |
| Golden B9 (T-01) | — | real: B9-01–10 | real: 01–10 | real: 01–25 | real | real |
| Data T-04/T-05 and selectability (`pnpm data:check`) | — (the Stage 1 palette is labelled fixture data) | real: delivered entries | real: delivered entries | real: **all** P0 and P0-lite entries | real | real |
| Property and metamorphic (T-03) | — | real, per archetype as generators land | real | real | real: full B7 | real |
| Cross-runtime (T-02) | — | — | smoke: 200 inputs | smoke: 200 | real: the same 1,000 seeded inputs, twice in Node and twice in Chromium | real |
| Hidden-input fuzz (T-07) | — | partial | partial | real | real | real |
| B4 and B10 runners (T-12–T-14) | — | — | — | real, without G9 (S4.5 provisional) | real, with G9 certificates | real |
| B6 adversarial (fixture) | — | — | real | real | real | real |
| T-22/T-23 checks | — | — | — | real (written with the pipelines) | real | real |
| Tenant isolation (T-25) | — | partial: `requireProject` route tests (S2.6) | partial: + accounts, roles and invitations | real: the isolation suite (S4.10) | real | real |
| Collaboration convergence (T-26) | — | real: three-replica properties | real: + sync-server tests | real | real: + two-browser journeys (S5.6) | real |
| E2E judge path (grows daily) | login, drag, connect, save, reload, undo | + five controls, "Verified", rebase after 409 | + cost/latency, scenario bar, fixture draft with clarification and apply, project menu (switch, rename) and samples | + compare, scale and swap at a basis, report, Architect (no apply, verdict pending), basic trace list, fixture replay picker | **full**: + exports and re-import with origins, PDF metric links, Architect apply, a published recording replayed in a fresh judge sample copy | full, on T1 |
| Image smoke test | real: check-config, migrate, health, static, engine run | real | + fixture job | + `rc-0` save/load dry run | real (required) | real |
| `--suite all` gate summary | — | — | — | on the `rc-0` dry run | required green on the exact candidate commit (T-06, a scripted chart check plus a manual calculator reconciliation, runs in Stage 6 and gates the release status, not `rc-1`) | required |

<a id="product-integration"></a>
## 3. Shared scenarios and reference numbers

**Shared scenarios used at every checkpoint** (fixtures committed in Stage 1 and extended at each stage):

| ID | Scenario | First stage |
|---|---|---|
| S-I1 | Sample input I1 (A§8.12) on the organisers' chart tiers (A§5.15): client → API Gateway HTTP → ALB `lb.medium` → 4 × `compute.medium` → Redis `cache.medium` → PostgreSQL `sql.small`, single-AZ; 1,000 RPS, 80% reads, 75% hits, 2 KB, $1,500, 200 ms | Stage 1 |
| S-FLASH | Flash-sale checkout reference system (A Appendix B.3), 2,000 RPS, 10× peaks, $3,000 | Stage 2 |
| S-PIPE | Data pipeline (B.5) with 10,000 records per file | Stage 2 |
| S-MKT, S-SAAS | Booking marketplace (B.4), SaaS multitenancy (B.6) | Stage 3 |
| S-B1001 | B10-01 isolated Fargate pool: 2 sizes (`compute.medium`, `compute.large`) × 2 counts, 1,000 RPS, 25 ms, $300 (A§9.8.1) | Stage 4 |
| S-NOSQL | "Should we move the database to NoSQL for a 3× surge?" on I1 (B.2) | Stage 4 |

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

<a id="stage-1"></a>
## Stage 1 · Foundations and first vertical slice

**Goal.** The frozen contracts are merged, CI enforces layer rules, the protected preview is reachable with an account (open sign-up, D-46) and labelled "Simulated AI", the canvas draws and edits a graph from the catalog, saves create versions on the server, the engine returns health for the I1 fixture, and a fixture `LLMClient` call returns a typed result. No live model calls anywhere.

### Slices

- **01 Platform and operations**
  - [ ] [PLT-01](./modules/01-platform-and-operations.md#plt-01) Monorepo scaffold
  - [ ] [PLT-08](./modules/01-platform-and-operations.md#plt-08) Module seams: folders, composition roots, schema files and migration order
  - [ ] [PLT-02](./modules/01-platform-and-operations.md#plt-02) `core/domain` contracts and freeze
  - [ ] [PLT-03](./modules/01-platform-and-operations.md#plt-03) CI pipeline
  - [ ] [PLT-04](./modules/01-platform-and-operations.md#plt-04) Database, Drizzle, migrations and local Compose
  - [ ] [PLT-05](./modules/01-platform-and-operations.md#plt-05) Fastify skeleton and core routes
  - [ ] [PLT-06](./modules/01-platform-and-operations.md#plt-06) Protected preview deployment
  - [ ] [PLT-07](./modules/01-platform-and-operations.md#plt-07) Access requests and bundle manifest
  - [ ] [PLT-13](./modules/01-platform-and-operations.md#plt-13) One-command local setup, embedded database and `pnpm doctor`
- **02 Component catalog and pricing**
  - [ ] [CAT-01](./modules/02-component-catalog-and-pricing.md#cat-01) Catalog schemas, loader, `PricingProvider` and edge-rule resolver
- **03 Calculation engine**
  - [ ] [ENG-01](./modules/03-calculation-engine.md#eng-01) Contract review and fixture review
  - [ ] [ENG-02](./modules/03-calculation-engine.md#eng-02) I1 result and scenario fixtures
  - [ ] [ENG-03](./modules/03-calculation-engine.md#eng-03) Engine skeleton, canonicalisation and hashing
  - [ ] [ENG-04](./modules/03-calculation-engine.md#eng-04) Validation rules V1–V11 (gates G1, G2)
  - [ ] [ENG-05](./modules/03-calculation-engine.md#eng-05) Resolve, order and propagate
  - [ ] [ENG-06](./modules/03-calculation-engine.md#eng-06) Capacity, utilisation and health for the core archetypes
  - [ ] [ENG-07](./modules/03-calculation-engine.md#eng-07) Latency: Erlang C, delay model, slowest active sync path
- **04 Canvas editor and projects**
  - [ ] [EDT-01](./modules/04-canvas-editor-and-projects.md#edt-01) App shell, session and "Simulated AI" banner
  - [ ] [EDT-02](./modules/04-canvas-editor-and-projects.md#edt-02) Project store with grouped undo
  - [ ] [EDT-03](./modules/04-canvas-editor-and-projects.md#edt-03) Canvas: nodes, edges, connect and delete
  - [ ] [EDT-04](./modules/04-canvas-editor-and-projects.md#edt-04) Catalog-driven palette with drag and drop
  - [ ] [EDT-05](./modules/04-canvas-editor-and-projects.md#edt-05) Inspector with schema-generated forms
- **09 AI gateway and providers**
  - [ ] [LLM-01](./modules/09-ai-gateway-and-providers.md#llm-01) AI and job contract review
  - [ ] [LLM-02](./modules/09-ai-gateway-and-providers.md#llm-02) `ai/llm`: port, decorators, transports and the provider configuration
  - [ ] [LLM-03](./modules/09-ai-gateway-and-providers.md#llm-03) Fixture library v1
- **11 AI draft and Advisor**
  - [ ] [AIA-01](./modules/11-ai-draft-and-advisor.md#aia-01) G0 quantity parser and the extraction task

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| S1.1 | Platform (CI) → every module | `contracts-v1` tag on `main`; CI green with the Stage 1 column of the gate matrix (§2), where SSE and import are route contracts on fixtures until Stage 3/Stage 4; a deliberate `import 'openai'` in `core/engine` fails the layer check |
| S1.2 | Platform (preview) → Editor | `https://<preview>/` asks for sign-in or sign-up (email and password, D-46); after login `/api/meta` shows `aiMode: "simulated"` and the banner is visible |
| S1.3 | Catalog (route) → Editor (palette) | Palette shows the 13 P0 items grouped by family from the **labelled stub catalog** (fixture data: `fixture: true` on each stub variant; chart tiers with organiser-assumption capacity and latency, no prices yet; P0-lite may still be missing); dragging an item creates a node; connecting two nodes creates a slug edge ID from `edgeId()`. Selectability is enforced from Stage 2 for delivered entries and from Stage 4 for all |
| S1.4 | Editor (store) → Editor (versions API) | Edit → autosave or Save → `201` with `versionId`, `state` and the echoed `clientRev`; reload restores the graph; a stale `parentId` returns `409 E_STALE_PARENT`, and the rebase keeps the edit |
| S1.5 | Engine → Engine (run route) | `POST /api/engine/runs` on the I1 fixture returns a stored run whose PostgreSQL node has `rho` 0.8 and `health: "warning"` (cost and latency may be absent until Stage 2–Stage 3) |
| S1.6 | LLM → tests | `LLMClient.call` with `LLM_TRANSPORT=fixture` returns `{origin: "fixture", status: "ok"}` for a known request and `E_FIXTURE_MISSING` for an unknown one |

### Acceptance criteria

- [ ] CI completes in < 10 minutes; dependency-cruiser and the restricted-globals rule run on every package.
- [ ] Engine unit tests: V1–V11 each have a passing and a failing fixture; I1 propagation gives 1,000 RPS at the gateway, 250 RPS per app task, 800 cache lookups, 200 + 200 database operations.
- [ ] G0 parser passes ≥ 20 phrase fixtures ("2k RPS", "2,000 requests per second", "10× peaks", "$3,000/month", "80% reads"). "300 ms p99" alone yields an `unsupported_target` clarification item, never a mean-latency target.
- [ ] `edgeId()` on two 40-character node IDs yields a slug of at most 40 characters; the second edge on the same pair gets `_2`.
- [ ] The web app renders 100 synthetic nodes without console errors (performance measured in Stage 2).
- [ ] The preview has no `LLM_*` variable and no key (simulated AI only); a local machine may set a personal provider through the `LLM_*` variables; only T1 and the probe hold the Crest key (startup validation enforces it; [configuration and startup rules](./modules/01-platform-and-operations.md#configuration-and-startup-rules)).

### Deliverables

`core/domain@1.0.0`; `core/catalog` loaders with 13 P0 variant stubs; engine stages for validate, propagate and core capacity; `frontend` shell with canvas, palette, store and inspector; `ai/llm` with fixture transport; `backend` with session, meta, catalog, projects, versions and engine-run routes; PostgreSQL migrations; Dockerfile and Compose files; preview URL; `evidence/stages/STAGE-1.md`.

### Definition of done

Log in to the preview → open a blank project → drag API gateway, load balancer, compute, relational DB from the palette → connect them → save → reload the page and see the same graph → run the engine on the I1 fixture from the API (or a test) and see the database flagged Warning → show the "Simulated AI" banner.

---

<a id="stage-2"></a>
## Stage 2 · Engine depth, live recompute and first draft

**Goal.** Every P0 archetype computes load, capacity and latency; edits recolour the canvas through the preview worker with no visible lag; autosave produces a server hash that matches the preview ("Verified"); the pricing snapshot v1 and verified registries are in the image; golden cases 1–10 pass; the fixture draft pipeline turns a requirement into a valid, unsized graph.

### Slices

- **01 Platform and operations**
  - [ ] [PLT-11](./modules/01-platform-and-operations.md#plt-11) Graceful shutdown *(Should)*
- **02 Component catalog and pricing**
  - [ ] [CAT-02](./modules/02-component-catalog-and-pricing.md#cat-02) Price snapshot v1
  - [ ] [CAT-03](./modules/02-component-catalog-and-pricing.md#cat-03) Registries verified against sources
- **03 Calculation engine**
  - [ ] [ENG-08](./modules/03-calculation-engine.md#eng-08) Queue and stream fluid model
  - [ ] [ENG-09](./modules/03-calculation-engine.md#eng-09) Batch sources, file units and schedules
  - [ ] [ENG-10](./modules/03-calculation-engine.md#eng-10) DynamoDB, Lambda, replicas, connections, sinks, fan-out and limiter wait mode
- **04 Canvas editor and projects**
  - [ ] [EDT-06](./modules/04-canvas-editor-and-projects.md#edt-06) Workload bar with peaks and "Assumed" chips
  - [ ] [EDT-07](./modules/04-canvas-editor-and-projects.md#edt-07) Verdict banner, status bar, autosave, verification states and history
- **05 Results and explanations**
  - [ ] [RES-01](./modules/05-results-and-explanations.md#res-01) Preview worker
  - [ ] [RES-02](./modules/05-results-and-explanations.md#res-02) Health visuals and path overlays
- **06 Accounts, workspaces and access**
  - [ ] [IAM-01](./modules/06-accounts-workspaces-and-access.md#iam-01) Contracts: identity, workspaces and invitations
  - [ ] [IAM-02](./modules/06-accounts-workspaces-and-access.md#iam-02) Request context and workspace scoping
- **08 Jobs, events and tracing**
  - [ ] [JOB-04](./modules/08-jobs-events-and-tracing.md#job-04) SSE client and job state
- **09 AI gateway and providers**
  - [ ] [LLM-04](./modules/09-ai-gateway-and-providers.md#llm-04) Build and run the isolated probe and route qualification
- **10 Knowledge and policy checks**
  - [ ] [KNW-01](./modules/10-knowledge-and-policy-checks.md#knw-01) Knowledge v1 and frozen B8 labels
  - [ ] [KNW-02](./modules/10-knowledge-and-policy-checks.md#knw-02) Component cards, batch A
  - [ ] [KNW-03](./modules/10-knowledge-and-policy-checks.md#knw-03) Pattern cards batch A and dimension sets
- **11 AI draft and Advisor**
  - [ ] [AIA-02](./modules/11-ai-draft-and-advisor.md#aia-02) Graph DSL printer and parser
  - [ ] [AIA-03](./modules/11-ai-draft-and-advisor.md#aia-03) Topology task and proposal mapping
  - [ ] [AIA-04](./modules/11-ai-draft-and-advisor.md#aia-04) G1/G2 repair loop and template fallback
  - [ ] [AIA-05](./modules/11-ai-draft-and-advisor.md#aia-05) Deterministic layout and the checked proposal
- **15 Onboarding and templates**
  - [ ] [ONB-01](./modules/15-onboarding-and-templates.md#onb-01) Contracts: onboarding state and templates
- **16 Real-time collaboration**
  - [ ] [COL-01](./modules/16-real-time-collaboration.md#col-01) Contracts and the shared document model
- **18 Evaluation and release**
  - [ ] [EVR-01](./modules/18-evaluation-and-release.md#evr-01) Oracle golden cases 1–10

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| S2.1 | Engine → Results (preview worker) | Changing RPS from 1,000 to 3,000 on I1 recolours App and PostgreSQL to Critical; committed-edit-to-paint p95 < 50 ms at 100 nodes on a developer laptop |
| S2.2 | Editor (autosave) → Engine (canonical run) → Results | After 2 s idle a version is saved; server `resultHash` equals the worker's; status bar shows "Verified". An edit made during the save keeps "Unsaved changes", and a forced timeout shows "Unverified" until the retried run lands |
| S2.3 | Catalog (snapshot) → Engine (cost inputs) | `PricingProvider.price("chart.apigw")` returns origin `organiser_chart`, chart IDs `apigw.tier1` and `apigw.tier2`, the two tiers ($1.00 per million from 0, $0.90 per million from 300, in millions of requests) and the official URL; `price("aws.vpc.publicIPv4")` returns its offer and SKU. The AWS HTTP API offer stays only as T-06's cross-check |
| S2.4 | Evaluation (oracle) → Engine (CI) | Golden cases B9-01–B9-10 run in CI against the engine; all pass, or each failure is triaged as code or spec at the checkpoint |
| S2.5 | AI assistant (fixture draft) → Engine (validate) | Fixture requirement "flash-sale checkout…" produces a `TopologyProposal` that maps to an `ArchitectureDoc` passing G1/G2 with zero errors and a deterministic layout |
| S2.6 | Identity (request context) → every module | After IAM-02 every route resolves projects through the active workspace: a Team session cannot list, open or stream a Judges project (404), templates copy into the caller's workspace, and the Stage 1 checkpoints still pass |

### Acceptance criteria

- [ ] Queue oracle (A§8.6) reproduces backlog 6,000, max wait 30 s, drain 60 s and 24,000 departures; zero traffic gives Idle without NaN.
- [ ] B.5 file units: 20,000 uploads, notices and reads per run; 10,001 records → 2 files; zero records → 0.
- [ ] Erlang C check value: c = 4, S = 20 ms, λ = 150/s → C = 0.5094, W_q = 10.19 ms. The I1 latencies match the reference table under the A§2.8 rules (unrounded, 1e-6 relative), and the I1 path witnesses are `read:miss` (critical), `write` and `read:hit`. Every chart-tier node at zero load shows exactly its chart latency.
- [ ] A quota-only gateway at 90%, 95% and 111.8% keeps a 5 ms delay; only the 111.8% case fails throughput.
- [ ] Every price entry in snapshot v1 has its origin (chart row or AWS reference), URL, retrieval date, region, unit and pricing model, and every chart entry equals its transcribed row (T-04 for the included services); every capacity entry has a source type and URL or rationale (T-05).
- [ ] Pattern cards and P0 cards created so far pass the knowledge schema check (sources present, reviewer named).

### Deliverables

Engine archetypes complete except cost and ceilings; latency module; preview worker; workload bar; verdict banner (throughput and latency, budget shown as pending); `pricing/org-chart-2026-12-18.json` with the transcribed organiser chart; verified registries; `tools/eval/golden/B9-01…10.json`; knowledge v1 (traits, rules TR-01–TR-20, capabilities, domain profiles); B8 labels; DSL module; topology task and repair loop; first pattern cards; `evidence/stages/STAGE-2.md`.

### Definition of done

On the preview: open I1, drag the cache hit ratio and watch PostgreSQL turn red at 60% within a frame; undo restores Warning; status bar shows "Verified" after autosave; CI shows golden 1–10 green; run the fixture draft from a test command and open its graph JSON in the app via import or a seeded project.

---

<a id="stage-3"></a>
## Stage 3 · Cost, explanations and the first complete AI flow

**Goal.** The engine prices every P0 component with official links and the elasticity-weighted model, reports ceilings and "Breaks at", and explains any number; the UI shows cost, latency, the run inspector, the scenario bar and the peak timeline; the draft job runs end to end through the job runner and SSE with fixture AI and lands an editable, sized, verified graph; the Advisor answers with linked numbers; I1 shows its budget failure.

### Slices

- **02 Component catalog and pricing**
  - [ ] [CAT-04](./modules/02-component-catalog-and-pricing.md#cat-04) P0-lite catalog entries and their cards
- **03 Calculation engine**
  - [ ] [ENG-11](./modules/03-calculation-engine.md#eng-11) Cost model and line items
  - [ ] [ENG-12](./modules/03-calculation-engine.md#eng-12) Ceilings and "Breaks at"
  - [ ] [ENG-13](./modules/03-calculation-engine.md#eng-13) Verdict and derivations
- **04 Canvas editor and projects**
  - [ ] [EDT-08](./modules/04-canvas-editor-and-projects.md#edt-08) Project menu
- **05 Results and explanations**
  - [ ] [RES-03](./modules/05-results-and-explanations.md#res-03) Results dock, cost and latency panels
  - [ ] [RES-04](./modules/05-results-and-explanations.md#res-04) Run inspector ("Explain this number")
  - [ ] [RES-05](./modules/05-results-and-explanations.md#res-05) Peak timeline
- **06 Accounts, workspaces and access**
  - [ ] [IAM-03](./modules/06-accounts-workspaces-and-access.md#iam-03) Accounts and sessions
  - [ ] [IAM-04](./modules/06-accounts-workspaces-and-access.md#iam-04) Workspaces, memberships and roles
  - [ ] [IAM-05](./modules/06-accounts-workspaces-and-access.md#iam-05) Invitations
- **07 Settings and administration**
  - [ ] [ADM-01](./modules/07-settings-and-administration.md#adm-01) Contracts: settings, platform role, usage and admin routes *(Should)*
  - [ ] [ADM-02](./modules/07-settings-and-administration.md#adm-02) Settings store and resolver *(Should)*
- **08 Jobs, events and tracing**
  - [ ] [JOB-01](./modules/08-jobs-events-and-tracing.md#job-01) Job runner and requirement routes
  - [ ] [JOB-02](./modules/08-jobs-events-and-tracing.md#job-02) SSE and the event bus
  - [ ] [JOB-03](./modules/08-jobs-events-and-tracing.md#job-03) Tracing, budget ledger, prompt records and `GET /api/budget`
- **10 Knowledge and policy checks**
  - [ ] [KNW-04](./modules/10-knowledge-and-policy-checks.md#knw-04) Reference systems
  - [ ] [KNW-05](./modules/10-knowledge-and-policy-checks.md#knw-05) G5 checklist evaluator and cards batch B
  - [ ] [KNW-06](./modules/10-knowledge-and-policy-checks.md#knw-06) Pattern cards batch B and the B6 adversarial set
- **11 AI draft and Advisor**
  - [ ] [AIA-06](./modules/11-ai-draft-and-advisor.md#aia-06) Issued claims, bindings, renderer, G6 and G7
  - [ ] [AIA-07](./modules/11-ai-draft-and-advisor.md#aia-07) Draft pipeline end to end
  - [ ] [AIA-08](./modules/11-ai-draft-and-advisor.md#aia-08) Advisor v1
  - [ ] [AIA-09](./modules/11-ai-draft-and-advisor.md#aia-09) Draft dialog, clarification form, requirements checklist and Advisor chat v1
  - [ ] [AIA-10](./modules/11-ai-draft-and-advisor.md#aia-10) Traffic assumptions of a draft
  - [ ] [AIA-11](./modules/11-ai-draft-and-advisor.md#aia-11) A draft over its budget is made cheaper
  - [ ] [AIA-12](./modules/11-ai-draft-and-advisor.md#aia-12) Questions about the design itself
- **12 Scenarios and optimisation**
  - [ ] [SCN-01](./modules/12-scenarios-and-optimisation.md#scn-01) Sizer `sizeAll`
  - [ ] [SCN-02](./modules/12-scenarios-and-optimisation.md#scn-02) Scenario routes
  - [ ] [SCN-03](./modules/12-scenarios-and-optimisation.md#scn-03) Scenario bar, bottleneck banner and "Breaks at"
- **15 Onboarding and templates**
  - [ ] [ONB-02](./modules/15-onboarding-and-templates.md#onb-02) Seeded samples
  - [ ] [ONB-04](./modules/15-onboarding-and-templates.md#onb-04) Start screen and template gallery
- **16 Real-time collaboration**
  - [ ] [COL-02](./modules/16-real-time-collaboration.md#col-02) Sync server
  - [ ] [COL-03](./modules/16-real-time-collaboration.md#col-03) Store binding and per-user undo

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| S3.1 | Engine (cost) → Results (cost panel) | I1 cost panel lists all eight lines with the HTTP API line at **$2,395.20** (2,395,200,000 micro-USD), each as its own row (public IPv4 and internet data transfer included) and labelled with its source (organiser chart or AWS reference) and a working official link, the snapshot date and exclusions; the visible rows sum exactly to the displayed total ($3,341.34), with a note that lines outside the organisers' chart use AWS's official price; verdict banner shows budget FAIL with margin |
| S3.2 | Engine (derivations, route) → Results (run inspector) | Clicking PostgreSQL utilisation opens `λr/μr + λw/μw = 200/500 + 200/500` with clickable inputs and the capacity source (organiser chart, `sql.small`) |
| S3.3 | AI assistant (draft dialog and pipeline) → Jobs (jobs, SSE) → Scenarios (sizer) | Submit the flash-sale requirement. Stages stream over SSE, and the **checked proposal** appears with Apply enabled before the explanation finishes. Its graph is the sizer's as-built design: at 10× peaks the gateway sees 11,180 RPS against the 10,000 RPS quota, so it is labelled INFEASIBLE with that failure, never feasible. Apply creates exactly one version with origin `ai_draft` as one undo step. The explanation renders with linked numbers, and the job shows `origin: fixture`. A two-budget requirement returns the clarification form instead of a graph |
| S3.4 | AI assistant (Advisor) → Engine | Advisor question "Why is the database amber?" (fixture plan `explain_metric` naming a catalogued claim) returns an answer whose number chip opens the same derivation |
| S3.5 | Onboarding (samples) → Editor (project menu) | The project menu ([EDT-08](./modules/04-canvas-editor-and-projects.md#edt-08)) lists the session's projects, opens and renames them, and saves a pending edit before switching. Its "Load a sample" entry creates copies of I1, B.3, B.5 and B10-01 in the caller's scope; all compute without validation errors, and B.3 shows its gateway-throughput failure. B.3 and B.5 come from their **declared seed fixtures** today (labelled in the menu); the sized seeds replace them in Stage 4. The full onboarding screen is Stage 5 |
| S3.6 | Identity (accounts, invitations) → Identity screens | Through the API, because the screens land in Stage 4: sign up with email and password on the preview (D-46), sign out and in again; create an invitation and accept it as a second user; a viewer's write returns `403 E_FORBIDDEN_ROLE` |
| S3.7 | Collaboration (sync server) → Editor (store) | Two browsers on one project: edits to different nodes, and to different fields of one node, merge within 500 ms; a viewer cannot change the document; a reload keeps the shared state |

### Acceptance criteria

- [ ] Cost: interval durations sum to 2,628,000 s; API Gateway tiers aggregated before walking (one tier walk per month); `total = sum(lines) = sum(byNode) + shared` in integer micro-USD; egress for I1 = 4,010.009765625 GB; removing one price makes cost and budget `UNAVAILABLE` with the item named, never zero.
- [ ] Kleene verdict fixtures: all PASS → FEASIBLE; any FAIL → INFEASIBLE (even with a missing price); no FAIL + missing price → UNAVAILABLE.
- [ ] "Breaks at" for I1 = 1,187.5 RPS limited by `db`/cpu; saturation 1,250.
- [ ] Sizer: B10-01 returns horizontal 3 × `compute.medium` at **216,240,000** micro-USD as the cheapest feasible configuration, and the $200 variant returns `NO_SOLUTION` with a valid `asBuilt`.
- [ ] Draft job: graph appears in < 20 s median with fixture latency stubbed at realistic values. The job survives a server restart mid-run: boot reclaim (or lease expiry) re-queues it once, and a completed fixture step is not repeated.
- [ ] Cross-runtime smoke: 200 seeded inputs give identical hashes in Node and Chromium.
- [ ] G6 rejects a fixture answer containing "about $900/month", "twice as fast" or a URL; the answer renders with "1 claim withheld". G7 withholds a wrong-mode fact.

### Deliverables

Cost, ceilings, verdict, derivations and the sizer (with `asBuilt`) in the engine; G5 evaluator; cost/latency panels, run inspector, scenario bar (preview), peak timeline, draft dialog with clarification, Advisor chat, project menu with samples; claims, bindings, renderer, G6/G7, draft and Advisor pipelines; job runner, requirement route, SSE, tracing, prompt records, budget ledger; five reference systems, seeded samples (B.3–B.6 sized as-built once `sizeAll` merges) and scenario routes (against the scenario fixtures until Stage 4); P0-lite catalog and cards; `evidence/stages/STAGE-3.md`.

### Definition of done

Exit criterion of A§14.3 Stage 3: on the preview, generate a draft from the flash-sale requirement (Simulated AI), edit it, open I1 and show the gateway price link explaining the budget failure, click a number to see its derivation, and read the first linked explanation.

---

<a id="stage-4"></a>
## Stage 4 · Scenarios, decisions and the AI Architect

**Goal.** All three brief scenarios (surge, scaling, swap including `apigw_to_alb`) run canonically and side by side. Run the five independent failure checks and N+1 sweep on the same engine. Compare and ranking are deterministic, with the no-fit action; the decision report (G8), the Architect (fixture agent proposals plus the real enumerator) and the reviewer run end to end with every candidate decision logged; traces and budget are queryable; golden cases reach 25 and the eval harness runs the deterministic suites.

### Slices

- **04 Canvas editor and projects**
  - [ ] [EDT-09](./modules/04-canvas-editor-and-projects.md#edt-09) Import route
- **05 Results and explanations**
  - [ ] [RES-06](./modules/05-results-and-explanations.md#res-06) Engine reference page
- **06 Accounts, workspaces and access**
  - [ ] [IAM-06](./modules/06-accounts-workspaces-and-access.md#iam-06) Row-level security and the isolation suite
  - [ ] [IAM-07](./modules/06-accounts-workspaces-and-access.md#iam-07) Identity screens
  - [ ] [IAM-08](./modules/06-accounts-workspaces-and-access.md#iam-08) Per-user and per-workspace limits
- **08 Jobs, events and tracing**
  - [ ] [JOB-05](./modules/08-jobs-events-and-tracing.md#job-05) Trace and report read models
  - [ ] [JOB-06](./modules/08-jobs-events-and-tracing.md#job-06) Fixture-backed replay picker and basic trace list
- **10 Knowledge and policy checks**
  - [ ] [KNW-07](./modules/10-knowledge-and-policy-checks.md#knw-07) Requirement predicates, `PolicyContext` and G4 coverage
  - [ ] [KNW-08](./modules/10-knowledge-and-policy-checks.md#knw-08) G5 rule catalogue data
  - [ ] [KNW-09](./modules/10-knowledge-and-policy-checks.md#knw-09) Policy checks and findings storage
  - [ ] [KNW-10](./modules/10-knowledge-and-policy-checks.md#knw-10) Component cards, batch C
  - [ ] [KNW-11](./modules/10-knowledge-and-policy-checks.md#knw-11) Pattern cards batch C
- **12 Scenarios and optimisation**
  - [ ] [SCN-04](./modules/12-scenarios-and-optimisation.md#scn-04) Surge scenario with survival sizing
  - [ ] [SCN-05](./modules/12-scenarios-and-optimisation.md#scn-05) Scaling and four manual swaps, including `apigw_to_alb`
  - [ ] [SCN-06](./modules/12-scenarios-and-optimisation.md#scn-06) Compare, ranking and no-fit action
  - [ ] [SCN-07](./modules/12-scenarios-and-optimisation.md#scn-07) Enumerator with branch and bound; G10
  - [ ] [SCN-08](./modules/12-scenarios-and-optimisation.md#scn-08) Five failure tests and N+1
  - [ ] [SCN-09](./modules/12-scenarios-and-optimisation.md#scn-09) Search records, `alternatives` jobs and Architect `continue`
  - [ ] [SCN-10](./modules/12-scenarios-and-optimisation.md#scn-10) Compare view
  - [ ] [SCN-11](./modules/12-scenarios-and-optimisation.md#scn-11) Scale and swap dialogs
  - [ ] [SCN-12](./modules/12-scenarios-and-optimisation.md#scn-12) Failure controls and N+1
- **13 AI decisions and approaches**
  - [ ] [AID-01](./modules/13-ai-decisions-and-approaches.md#aid-01) Decision report pipeline with G8
  - [ ] [AID-02](./modules/13-ai-decisions-and-approaches.md#aid-02) Architect agent rounds, modes, merge and explanation
  - [ ] [AID-03](./modules/13-ai-decisions-and-approaches.md#aid-03) Reviewer R1
  - [ ] [AID-04](./modules/13-ai-decisions-and-approaches.md#aid-04) Decision report view
  - [ ] [AID-05](./modules/13-ai-decisions-and-approaches.md#aid-05) Architect timeline, apply flow and reviewer findings
- **15 Onboarding and templates**
  - [ ] [ONB-03](./modules/15-onboarding-and-templates.md#onb-03) Sized seeds
  - [ ] [ONB-05](./modules/15-onboarding-and-templates.md#onb-05) Welcome and workspace set-up
  - [ ] [ONB-06](./modules/15-onboarding-and-templates.md#onb-06) Guided tour
  - [ ] [ONB-07](./modules/15-onboarding-and-templates.md#onb-07) Onboarding progress API
  - [ ] [ONB-08](./modules/15-onboarding-and-templates.md#onb-08) Getting-started checklist
  - [ ] [ONB-11](./modules/15-onboarding-and-templates.md#onb-11) Contextual tips, template tours and "What's new" *(Should)*
- **16 Real-time collaboration**
  - [ ] [COL-04](./modules/16-real-time-collaboration.md#col-04) Versions from the shared document
  - [ ] [COL-05](./modules/16-real-time-collaboration.md#col-05) Presence
  - [ ] [COL-06](./modules/16-real-time-collaboration.md#col-06) Collaborative apply, restore and repair
- **18 Evaluation and release**
  - [ ] [EVR-02](./modules/18-evaluation-and-release.md#evr-02) Oracle golden cases 11–25, B4 and B10 fixtures
  - [ ] [EVR-03](./modules/18-evaluation-and-release.md#evr-03) Eval harness skeleton and `rc-0`

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Producer → consumer (modules) | Must work |
|---|---|---|
| S4.1 | Scenarios (functions → routes → scenario bar) | I1 1× → 3× → 5× → 1×: App and PostgreSQL flagged as new bottlenecks at 3×; survival cost shown with its coverage label; 1× restores the original run (same hash). Then 1× → 3× → scale → swap → 1× multiplies the load exactly once in every option |
| S4.2 | Scenarios (scaling → scale dialog) | Scaling PostgreSQL at the **3× basis**: every option offers the database tier the same **600 writes/s** and 600 reads/s. The primary takes all writes, and the reads only where no read replica serves them. Each option's ratio comes from its own chart tier: write-only 1.20 on `sql.small`, 0.40 on `sql.medium`, 0.20 on `sql.large`; with the reads on the primary (baseline, vertical) 2.40, 0.80, 0.40. Horizontal moves the reads to replicas (0.50 each with one replica), but the primary stays at 1.20 on writes alone, with "cannot fix: writes are bound to the primary"; vertical and hybrid show Δ cost and Δ sustainable RPS against the same `baseline` option. Two tabs at different loads get results at their own load, and only the 3× tab's requests carry `surge` |
| S4.3 | Scenarios (swap → swap dialog) | Swaps RDBMS → DynamoDB, compute → Lambda, sync → queue-backed worker (edge `app__db`) and API Gateway → ALB produce side-by-side options; on B.4/B.6 (usage plans) the gateway swap is visible but blocked with its rule |
| S4.4 | Scenarios (compare) → AI decisions (report → report view) | S-NOSQL: four options at 3×, all over budget; report shows the deterministic no-fit action (`try_move apigw_to_alb` with its linked effect), G8 pro and con per option with per-option fact bindings (fixture prose), every number a link and every saving linked to both runs. The policy fixture recommends the qualified option over a cheaper disqualified one |
| S4.5 (**provisional**) | AI decisions (Architect) + Scenarios (enumerator) → Jobs → AI decisions (timeline) | S-B1001: candidates stream (kept/rejected with reasons) and the view shows the best verified candidate, horizontal at 216,240,000 micro-USD, with coverage counts and **"verdict pending certificate"**. Without G9 there is no `OPTIMAL` or `INFEASIBLE` label, because the result type requires a certificate for both; there is no Apply. The $200-budget variant shows no feasible candidate, its limiting checks and the same pending verdict. A forced interruption returns `INCOMPLETE` with its continuation and no certificate, and "Continue search" reaches the same best candidate with zero model calls. Verdicts, certificates and Apply are verified at S5.1 |
| S4.6 | Jobs (trace API → basic trace list) | `GET /api/traces/:id` for the Architect job lists spans for each candidate, gate and fixture LLM call with `origin: fixture` and `costMicroUsd: 0`, opened from [JOB-06](./modules/08-jobs-events-and-tracing.md#job-06)'s basic list (the trace timeline view is not needed); scope and coverage open from the timeline |
| S4.7 | Scenarios (failure inputs → failure controls) | Run instance loss, cold cache, primary failure, dependency slowdown and zone loss. Sweep eligible tiers independently. Verify reset restores the initial hash and no fault changes paid capacity, project state or ranking. Cases 48–49; use the existing worker and run route. |
| S4.8 | Collaboration (versions, presence, apply) → Editor, Results, Jobs | Shared edits make one version per idle period with both authors; the Verified badge matches in both browsers; cursors and avatars show; an Architect apply lands once while another user edits, and its Undo leaves the colleague's change |
| S4.9 | Onboarding → Identity, Editor | A new account goes welcome → template → verified result → tour → checklist without help, in under three minutes on the preview |
| S4.10 | Identity (row-level security) → every module | The T-25 isolation suite is green in CI |

### Acceptance criteria

- [ ] COST-08 fires on I1 and B.3, is suppressed on B.4/B.6 (usage plans), and the I1 rewrite produces `client → lb → app` with one ALB charged once and two public IPv4 addresses.
- [ ] §9.7.1 selector tests: blocked first move, non-improvement, verified improvement and none each produce the documented action; reordering options or changing fixture prose cannot change the action.
- [ ] Enumerator: ≤ 256 topologies declared up front; every evaluation, duplicate, invalid move and pruned branch logged in `candidate_evals` with a reason code.
- [ ] Golden B9-01–B9-25 green in CI (T-01 complete); B4 and B10 fixtures committed with independent expected outcomes.
- [ ] Exit criterion (A§14.3): three real scenarios and simulated AI flows run end to end; COST-08 guards verified; every candidate decision logged.

### Deliverables

`core/scenarios` (surge, scaling, swap, compare, no-fit and N+1 over independent engine runs); `core/optimizer` enumerator with `ContinuationRecord` resume and G10; compare view, failure controls, dialogs, report view, Architect timeline with the apply flow, findings cards, fixture-backed replay picker, basic trace list and reference page; report, Architect (four modes) and reviewer pipelines; predicates, `PolicyContext`, G4 and G5 data; trace, search and read-model endpoints, `alternatives`/`continue` jobs and the import route; golden 1–25; B4 (6 cases + 2 controls), B10; eval harness; `rc-0` with the full suite; `evidence/stages/STAGE-4.md`. **Escalation rule:** if T1 access is still unconfirmed at the Stage 4 checkpoint, escalate to the organisers for an approved alternative host straight away (RK-6).

### Definition of done

On the preview: run I1 through 1×/3×/5×; open the scale dialog for PostgreSQL at 3×; swap the gateway for an ALB and see the side-by-side; ask the NoSQL question and open its report; run the Architect on B10-01 and on the I1 two-topology space and see "coverage complete — verdict pending certificate"; interrupt and continue a search; open the trace of the Architect run. Architect Apply and undo are demonstrated at the Stage 5 checkpoint, once G9 certifies.

---

<a id="stage-5"></a>
## Stage 5 · Release candidate (`rc-1`)

**Goal.** Fixes and one repeat of the full `rc-0` suite run, not first runs. Deterministic correctness is proven on the preview: B10 matches brute force with full proof coverage, interruption returns INCOMPLETE, B4 gives its limiting evidence, property tests pass, the same 1,000 inputs hash identically in both runtimes, and fuzzing finds no crash. Exports, import and replay work; retrieval and tool-use checks pass; `rc-1` is pinned with every hard gate present; T1 is pre-staged.

### Slices

- **01 Platform and operations**
  - [ ] [PLT-12](./modules/01-platform-and-operations.md#plt-12) Crest VM Compose stack and runbook
  - [ ] [PLT-14](./modules/01-platform-and-operations.md#plt-14) `scripts/vm.sh` for the Crest VM *(Should)*
  - [ ] [PLT-09](./modules/01-platform-and-operations.md#plt-09) Release candidate, T1 pre-staging and readiness checklist
- **03 Calculation engine**
  - [ ] [ENG-14](./modules/03-calculation-engine.md#eng-14) Property tests, cross-runtime hashes and fuzzing
- **04 Canvas editor and projects**
  - [ ] [EDT-10](./modules/04-canvas-editor-and-projects.md#edt-10) Exports and import screen
- **08 Jobs, events and tracing**
  - [ ] [JOB-07](./modules/08-jobs-events-and-tracing.md#job-07) Replay recordings, judge publishing and the replay runner
  - [ ] [JOB-08](./modules/08-jobs-events-and-tracing.md#job-08) Trace timeline, prompt inspector and the live replay picker
  - [ ] [JOB-09](./modules/08-jobs-events-and-tracing.md#job-09) Strict ledger reconciliation (advanced) *(Should)*
- **09 AI gateway and providers**
  - [ ] [LLM-05](./modules/09-ai-gateway-and-providers.md#llm-05) Probe findings and route decision
  - [ ] [LLM-09](./modules/09-ai-gateway-and-providers.md#llm-09) Strict spend accounting (advanced) *(Should)*
- **12 Scenarios and optimisation**
  - [ ] [SCN-13](./modules/12-scenarios-and-optimisation.md#scn-13) G9 certificates; B4 and B10 against the oracle
- **15 Onboarding and templates**
  - [ ] [ONB-09](./modules/15-onboarding-and-templates.md#onb-09) Judge quick start
  - [ ] [ONB-10](./modules/15-onboarding-and-templates.md#onb-10) Journey test and time to first result
- **16 Real-time collaboration**
  - [ ] [COL-07](./modules/16-real-time-collaboration.md#col-07) Two-browser journey tests
- **18 Evaluation and release**
  - [ ] [EVR-04](./modules/18-evaluation-and-release.md#evr-04) Retrieval (T-22) and tool-use (T-23) checks
  - [ ] [EVR-05](./modules/18-evaluation-and-release.md#evr-05) Candidate results, fixes and the repeat run
  - [ ] [EVR-06](./modules/18-evaluation-and-release.md#evr-06) Performance and accessibility measurement on the candidate

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Must work |
|---|---|
| S5.1 | T-12 and T-13 on B10 (winner **and** proof coverage) and T-14 on the six proved-infeasible B4 cases, with C-UNPRICED and C-TIE reported separately. The forced interruption of B10-01 gives INCOMPLETE, and continuing reaches the same winner. G9 certificates are stored, and Architect Apply plus undo work on B10-01, so **S4.5 is no longer provisional** |
| S5.2 | T-02, T-03, T-07: the same 1,000 seeded inputs hash identically, twice each in Node and Chromium; ≥ 1,000 property cases; no NaN or crash on hidden inputs |
| S5.3 | PNG, SVG and PDF open; PDF price **and** metric links resolve, and a saving links to both values; the JSON `ArchitectureExport` → import reproduces `inputHash`, `resultHash` and the input origins |
| S5.4 | T-22 and T-23 pass in CI with fixtures (retrieval coverage and abstention; zero disallowed dispatches; `E_PROOF_STALE` on a drifted Architect apply, including a surge-only drift). A **published** fixture recording replays in a fresh judge sample copy with "Replayed" and zero ledger rows, and its delta links and certificate resolve in that project |
| S5.5 | The candidate commit passes `--suite all`, run on **that exact commit**, with **zero missing, empty or quarantined CI hard gates**, including the image smoke test. The image ID and bundle hashes are recorded in `evidence/release/RC-1.md`. I1 ingress totals (3,341,340,879 / 946,140,879 micro-USD) and B10-01 (216,240,000) are verified on the release build |
| S5.6 | The T-26 two-browser scripts converge, and the onboarding journey reports T-27, on the candidate commit |

### Definition of done

The release candidate is tagged `rc-1` on the candidate commit. Every CI hard threshold (T-01–T-05, T-07, T-12–T-14, T-22, T-23, T-25, T-26) is green on the preview. T-06, the scripted chart check plus the manual calculator reconciliation, follows in Stage 6 and gates the release status, not `rc-1`. The T1 readiness checklist ([PLT-09](./modules/01-platform-and-operations.md#plt-09)) has no open item except access the organisers still owe. T1 is pre-staged, or the reason it is not is recorded.

---

<a id="stage-6"></a>
## Stage 6 · Live on the Crest host (T1), rehearsal and submission (`release-1`)

**Goal.** The same image runs on the approved Crest host (T1) and engine parity is confirmed against the preview. The first uncached live AI trials (T-24) run on the release build. Prompts are fixed and frozen. Demo **recordings** are made from verified live runs on the frozen release; there is no cache warm-up.

### Slices

- **01 Platform and operations**
  - [ ] [PLT-10](./modules/01-platform-and-operations.md#plt-10) Promotion to T1
- **03 Calculation engine**
  - [ ] [ENG-15](./modules/03-calculation-engine.md#eng-15) Parity on T1
  - [ ] [ENG-16](./modules/03-calculation-engine.md#eng-16) Engine defect fixes and live-trial support
  - [ ] [ENG-17](./modules/03-calculation-engine.md#eng-17) Final parity and engine v1.0.0
  - [ ] [ENG-18](./modules/03-calculation-engine.md#eng-18) Demo numbers verified on T1
  - [ ] [ENG-19](./modules/03-calculation-engine.md#eng-19) Post-freeze defect control
- **09 AI gateway and providers**
  - [ ] [LLM-06](./modules/09-ai-gateway-and-providers.md#llm-06) Uncached live trials on T1 (T-24) and B8 live runs
  - [ ] [LLM-07](./modules/09-ai-gateway-and-providers.md#llm-07) B8 scoring, prompt freeze and demo recordings
  - [ ] [LLM-08](./modules/09-ai-gateway-and-providers.md#llm-08) Live recheck, re-recording and T-15 replay
- **18 Evaluation and release**
  - [ ] [EVR-07](./modules/18-evaluation-and-release.md#evr-07) Judge-path end-to-end tests on T1
  - [ ] [EVR-08](./modules/18-evaluation-and-release.md#evr-08) Candidate dry run, performance report and the release fix list
  - [ ] [EVR-09](./modules/18-evaluation-and-release.md#evr-09) B5 P0 slice: planted flaws, runner and adjudication
  - [ ] [EVR-10](./modules/18-evaluation-and-release.md#evr-10) T-06, spend reconciliation, live support and the draft report
  - [ ] [EVR-11](./modules/18-evaluation-and-release.md#evr-11) Final eval report
  - [ ] [EVR-12](./modules/18-evaluation-and-release.md#evr-12) One-page note and documentation
  - [ ] [EVR-13](./modules/18-evaluation-and-release.md#evr-13) Restore test, freeze promotion, recordings, backups and submission
  - [ ] [EVR-14](./modules/18-evaluation-and-release.md#evr-14) Timed rehearsals and fallback rehearsal
  - [ ] [EVR-15](./modules/18-evaluation-and-release.md#evr-15) Fixes from rehearsals
  - [ ] [EVR-16](./modules/18-evaluation-and-release.md#evr-16) AI-beat rehearsal

### Checkpoints

Each row must pass on the preview (from Stage 6: on T1) before the stage is done.

| ID | Must work |
|---|---|
| S6.1 | `/readyz` green on T1, including `ledgerOpening`; `/api/meta` shows the release digests and `aiMode: "live"`; the judge access code works through the approved route |
| S6.2 | Golden and B10 suites produce the same result hashes on T1 as on the preview |
| S6.3 | T-24: at least one uncached, non-template draft, Advisor answer, complete decision report and Architect proposal evaluated by the engine, with trace IDs recorded in `evidence/release/LIVE-TRIALS.md` |
| S6.4 | The budget ledger reconciles the opening balance (probe) and T1 spend; state is `ok` or `warn`; ≥ $1.50 remains for the demo reserve (T-16) |
| S6.5 | Prompts frozen (`prompts@<version>`). Demo recordings exist for the draft, decision report and Architect beats, made after the freeze on the same release and **published** for judges. Each one replays in a fresh judge session on a fresh sample copy with zero ledger rows, and its links resolve in that project |
| S6.6 | The draft eval report (Markdown and PDF) is generated from the `rc-1` preview, parity and live runs, with its release status provisional; it is due when this checkpoint starts |
| S6.7 | B5 P0 slice: the deterministic part catches 3 of 3 gate-targeted flaws on `rc-1`, or each miss is on the Stage 6 fix list with its module (T-17 gates `release-1`). Every live case shows a matching input hash and a review pinned to its mutated version. The report gives R1's recall on the 3 judgement-targeted flaws (both adjudicators' calls) and its false-positive share on the 5 clean references ("not assessed" when there are no findings). The T-18 rule's decision on reviewer auto-runs is recorded, and `GET /api/meta` matches it |

**If T1 access is missing at this checkpoint:** escalate, and mark live qualification **blocked** in the DoD table, never passed. Keep the preview demo labelled "Simulated AI", and continue in the next approved window. The release can then only be submitted as **unqualified** (README §1).

### Stabilise, rehearse and submit

Only fixes. The final build passes every hard threshold or reports it as failed or blocked. Affected live cases are rechecked, and recordings are re-recorded, after any change. Replay reproduces validated content (T-15). The eval report, one-page note and recordings are produced from the final build, two timed rehearsals succeed in fresh judge sessions, and the deliverables are submitted with an honest release status.

### Definition of done

**Live on T1.** On T1 with the judge code: run the AI draft live once (uncached), open I1 and its cost links, run a surge, show the trace of the live draft with real tokens and spend, and replay one recording with "Replayed" and no new charge.

**Release.**

- [ ] **Build and report.** The final build is tagged. The eval report shows live, probe, fixture and replay results separately with denominators, and states one release status, set after both rehearsals:
  - **Qualified release:** every hard threshold passes, including T-24 on the final release image;
  - **Submitted (unqualified):** each failed or blocked hard threshold is listed with its reason and owner.
- [ ] **Note.** The one-page note is regenerated from §15.4 with the release version.
- [ ] **Rehearsals and recordings.** Two rehearsals on the frozen image take ≤ 2:45 with zero new charges. The backup and final recordings are saved with checksums.
- [ ] **Submission** is complete. A fixture or early probe never qualifies the release.


---

<a id="demo-execution-plan"></a>
## Demo execution plan

**Script (≈ 2:45, A§15.1).** Four roles: a **presenter** drives the UI; an **AI watcher** follows job events and spend; a **host watcher** follows T1 health and is ready to switch to the fallback; a **numbers holder** keeps the reference numbers sheet and answers numeric questions.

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

The timed script exports only the PDF, so there are no image or JSON export clicks to cut. Never cut the positive B10-01 recommendation or the I1 verification.

**Fallbacks (in order).**

1. T1 slow or a job stuck → switch to the pre-opened replayed result tab for that beat and continue.
2. Gateway down → engine and scenarios still run, and AI beats use their published recordings through the explicit replay action, labelled "Replayed". There is never a cache hit or a live retry.
3. A replay into a fresh sample copy fails → the judge-scoped demo project, where every beat's recording has already been replayed ([Identity: access, sessions and scopes](./modules/06-accounts-workspaces-and-access.md#access-sessions-and-scopes)).
4. T1 unreachable → the approved VPN backup host with the same image and the latest dump.
5. Everything down → the recording of the verified deployment.

Never present preview fixture output as live AI.

**Pre-demo checklist (host watcher, before the demo).**

- [ ] `/readyz` green, including `ledgerOpening`; budget state `ok`/`warn` with ≥ $1.50.
- [ ] Demo projects present (I1, flash sale, B10-01).
- [ ] The replay picker in a judge session lists the **published** draft, report and Architect recordings for **this** release, and one replays in a fresh sample copy with a digest match.
- [ ] The judge-scoped demo project exists as the replay fallback.
- [ ] Browser zoom 100%, notifications off, a fresh profile logged in with the judge code.
- [ ] Tabs pre-opened in beat order; the recording file and backup host URL at hand; database dumped.

---

<a id="extended-release"></a>
<a id="platform-milestone-m1"></a>
## Extended release · platform milestone M1

**Not part of the core release. Nothing here starts before `release-1`** (D-34). The design is in [PLATFORM-ARCHITECTURE.md](../PLATFORM-ARCHITECTURE.md). Modules integrate in the order below; every slice is one pull request against `main`, and contract pull requests come first in each module.

**Entry criteria.**

- [ ] `release-1` is tagged, and every core-release slice is on `main`.
- [ ] The open decisions that block a slice are decided: OD-3 (email provider) before ACC-02; OD-6 (provider limits) before OPS-03 and the load tests.

**Slices, in integration order.** IAM-09 and the COL-08 cross-process relay are scheduled here because they are needed by Accounts and by a second API process; the other COL-08 items, ADM-08, ACC-07, OPS-08, REQ-07, APR-07, CMY-06 and KEY-05 come last and may move to a later milestone.

- **07 Settings and administration**
  - [ ] [ADM-03](./modules/07-settings-and-administration.md#adm-03) Platform administrator role and bootstrap
  - [ ] [ADM-04](./modules/07-settings-and-administration.md#adm-04) Workspace lifecycle: create for an owner, suspend, delete and purge
  - [ ] [ADM-05](./modules/07-settings-and-administration.md#adm-05) Feature availability and model routing in settings
  - [ ] [ADM-06](./modules/07-settings-and-administration.md#adm-06) Usage metering and limits
  - [ ] [ADM-07](./modules/07-settings-and-administration.md#adm-07) Admin console and workspace settings screens
  - [ ] [ADM-08](./modules/07-settings-and-administration.md#adm-08) Settings history view and time-limited support access
- **06 Accounts, workspaces and access**
  - [ ] [ACC-01](./modules/06-accounts-workspaces-and-access.md#acc-01) Contracts and the email port
  - [ ] [ACC-02](./modules/06-accounts-workspaces-and-access.md#acc-02) Password recovery
  - [ ] [ACC-03](./modules/06-accounts-workspaces-and-access.md#acc-03) Profile, password change and email change
  - [ ] [ACC-04](./modules/06-accounts-workspaces-and-access.md#acc-04) Email verification
  - [ ] [ACC-05](./modules/06-accounts-workspaces-and-access.md#acc-05) Account deletion and data export
  - [ ] [ACC-06](./modules/06-accounts-workspaces-and-access.md#acc-06) Account screens
  - [ ] [ACC-07](./modules/06-accounts-workspaces-and-access.md#acc-07) Multi-factor authentication and personal access tokens
  - [ ] [IAM-09](./modules/06-accounts-workspaces-and-access.md#iam-09) Audit view, admin reset links and session list
- **01 Platform and operations**
  - [ ] [OPS-01](./modules/01-platform-and-operations.md#ops-01) Worker role, job classes and graceful shutdown
  - [ ] [OPS-02](./modules/01-platform-and-operations.md#ops-02) Fair dispatch and admission control
  - [ ] [OPS-03](./modules/01-platform-and-operations.md#ops-03) Shared provider limiter and circuit breaker
  - [ ] [OPS-04](./modules/01-platform-and-operations.md#ops-04) Metrics, job monitor and alerts
  - [ ] [OPS-05](./modules/01-platform-and-operations.md#ops-05) Load-test suite and capacity report
  - [ ] [OPS-06](./modules/01-platform-and-operations.md#ops-06) Backups, restore drill and migration safety
  - [ ] [OPS-07](./modules/01-platform-and-operations.md#ops-07) Dependency and image scanning
  - [ ] [OPS-08](./modules/01-platform-and-operations.md#ops-08) A second API process and a connection pooler
- **14 Requirements and design review**
  - [ ] [REQ-01](./modules/14-requirements-and-design-review.md#req-01) Contracts: requirement documents, questions, reviews, threads and approvals
  - [ ] [REQ-02](./modules/14-requirements-and-design-review.md#req-02) Requirement documents and revisions
  - [ ] [REQ-03](./modules/14-requirements-and-design-review.md#req-03) Clarifying questions
  - [ ] [REQ-04](./modules/14-requirements-and-design-review.md#req-04) Review requests and discussion threads
  - [ ] [REQ-05](./modules/14-requirements-and-design-review.md#req-05) Architecture approvals
  - [ ] [REQ-06](./modules/14-requirements-and-design-review.md#req-06) Requirements, review and approval screens
  - [ ] [REQ-07](./modules/14-requirements-and-design-review.md#req-07) Email notifications and mentions
- **13 AI decisions and approaches**
  - [ ] [APR-01](./modules/13-ai-decisions-and-approaches.md#apr-01) Contracts: approach sets, approaches and the trade-off matrix
  - [ ] [APR-02](./modules/13-ai-decisions-and-approaches.md#apr-02) Pattern-set selection
  - [ ] [APR-03](./modules/13-ai-decisions-and-approaches.md#apr-03) Approach-set pipeline
  - [ ] [APR-04](./modules/13-ai-decisions-and-approaches.md#apr-04) Trade-off matrix and recommendation
  - [ ] [APR-05](./modules/13-ai-decisions-and-approaches.md#apr-05) Approach comparison and apply screens
  - [ ] [APR-06](./modules/13-ai-decisions-and-approaches.md#apr-06) Shared optimisation and lineage
  - [ ] [APR-07](./modules/13-ai-decisions-and-approaches.md#apr-07) More approaches and custom pattern sets
- **17 Community sharing**
  - [ ] [CMY-01](./modules/17-community-sharing.md#cmy-01) Contracts: posts and reports
  - [ ] [CMY-02](./modules/17-community-sharing.md#cmy-02) Publishing and post management
  - [ ] [CMY-03](./modules/17-community-sharing.md#cmy-03) Browsing, viewing and copying
  - [ ] [CMY-04](./modules/17-community-sharing.md#cmy-04) Reports and moderation
  - [ ] [CMY-05](./modules/17-community-sharing.md#cmy-05) Community screens
  - [ ] [CMY-06](./modules/17-community-sharing.md#cmy-06) Public read-only links
- **09 AI gateway and providers**
  - [ ] [KEY-01](./modules/09-ai-gateway-and-providers.md#key-01) Contracts: provider keys and AI provider routes
  - [ ] [KEY-02](./modules/09-ai-gateway-and-providers.md#key-02) Endpoint rules, encrypted key store and key check
  - [ ] [KEY-03](./modules/09-ai-gateway-and-providers.md#key-03) Per-job key selection, spend and limits
  - [ ] [KEY-04](./modules/09-ai-gateway-and-providers.md#key-04) AI provider settings and "AI is not set up" states
  - [ ] [KEY-05](./modules/09-ai-gateway-and-providers.md#key-05) Personal keys, more providers, re-sealing and spend caps
- **16 Real-time collaboration**
  - [ ] [COL-08](./modules/16-real-time-collaboration.md#col-08) Offline edits, follow mode, node comments and a cross-process relay

**Exit criteria.**

- [ ] Every slice above, except those deferred to a later milestone, is accepted.
- [ ] M-01–M-10 are met at 1.5× the assumed peak ([PLATFORM §17.4](../PLATFORM-ARCHITECTURE.md#174-m1-targets)).
- [ ] The scenarios in [TEST-SCENARIOS.md](./TEST-SCENARIOS.md) pass on a release candidate.
