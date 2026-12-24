# SystemCraft · Implementation Guide

> The index of the implementation documents. The product is built as **18 modules**: each has one owner and a backlog of small slices, one pull request each, and modules depend on each other only through contracts and fixtures ([modules](./modules/README.md)). The work is ordered in **six stages** for the core (hackathon) release and an **extended release** afterwards ([ROADMAP.md](./ROADMAP.md)). **The documentation works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/); the application is not implemented.** Start with the [interactive HTML architecture](../index.html#architecture) and [delivery scope](../ARCHITECTURE.md#delivery-scope). The repository is public: never commit keys, connection details or evidence. If a guide disagrees with the blueprint, reconcile it in the same change.

Quick references: [failure tests](../index.html#failures) · [base price chart](../pricing.html) · [gateway setup](../hackathon2_api_sop.md) · [one-page note](../systemcraft-architecture-note.pdf).

**Notation.** `A§8.6` means section 8.6 of ARCHITECTURE.md. Slice IDs are `<module code>-<nn>` (for example `ENG-08`, the queue model in the [engine module](./modules/03-calculation-engine.md)). Stage checkpoints are `S<stage>.<n>` (for example `S4.7`). `[A]` marks an engineering assumption, `[GD-n]` a guide-level default decided here because ARCHITECTURE.md leaves it open (§6 below). Requirement IDs (R0.1–R6.3), decisions (D-nn), gates (G0–G10), thresholds (T-nn), datasets (B1–B10) and flows (F1–F10) are the ones defined in ARCHITECTURE.md.

<a id="file-map"></a>
## Implementation documents

| Document | What it is for |
|---|---|
| [README.md](./README.md) (this file) | The index: documents, modules and reading order, then the architecture overview, scope, ownership rules, technology stack and guide-level defaults (§1–§6) |
| [modules/README.md](./modules/README.md) | **How the work is organised**: the module map, how modules depend on each other through contracts and fixtures, the rules for slices, branches, contract PRs and reviews, and the code paths each module owns |
| [CONTRACTS.md](./CONTRACTS.md) | **What modules share.** The Zod models and TypeScript types, the error model and codes, every REST route with request and response JSON, SSE events, the worker contract, package interfaces and the PostgreSQL DDL. Frozen as `contracts-v1` in Stage 1; any later change is its own contract PR |
| [COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) | **What the catalog contains.** Every component category with capability levels, configuration and ranges, engine archetype, connectivity and edge rules, capacity, cost basis, latency and MVP priority, plus the data-only steps for adding a component. Read it when touching catalog data, the engine or the palette |
| [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) | **How the modules meet and how we prove it.** The producer-to-consumer matrix, the test strategy by layer, the thresholds T-01–T-27 with their owning modules, release gates and the AI evaluation and live budget |
| [TEST-SCENARIOS.md](./TEST-SCENARIOS.md) | **Planned** validation scenarios (none executed) for authentication, tenancy, collaboration, AI workflows, scalability, live editing, onboarding, configuration, community, production readiness and regression. Use it to write tests; never cite it as evidence |
| [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) | **How code is written and shipped.** Monorepo layout, layer rules, workspace and build configuration, environment variables, Git workflow and commit format, local setup, Docker Compose, API docs, logging and code conventions |
| [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) | **What can go wrong and what we do then.** The risk register with owning modules, LLM API failure handling, the scope-cut order, feature and environment fallbacks and the final deliverables checklist. Reviewed at each stage checkpoint |
| [ROADMAP.md](./ROADMAP.md) | **In which order it comes together.** The stage checklist: for each stage the module slices to finish, the integration checkpoints, acceptance criteria, deliverables and definition of done; the demo execution plan; the extended release |
| [../PLATFORM-ARCHITECTURE.md](../PLATFORM-ARCHITECTURE.md) | **Proposed** target architecture after the hackathon (platform milestone M1, D-34–D-44): roles, tenancy, requirements workflow, approaches, community, configuration, AI provider keys, scaling, production readiness |
| [../SETUP-GUIDE.md](../SETUP-GUIDE.md), [../USER-GUIDE.md](../USER-GUIDE.md) | Developer setup, with the status of every item; the planned user workflows |

<a id="module-guides"></a>
## Module guides

Each guide follows the same order: requirements, design, implementation plan (increments and slices), testing, production readiness and proposals ([how a guide is written](./modules/README.md#1-how-every-module-guide-is-written)). Modules are numbered in build order; every module can start against contracts and fixtures.

| # | Module | Codes | What it covers |
|---|---|---|---|
| 01 | [Platform and operations](./modules/01-platform-and-operations.md) | PLT, OPS | Monorepo, CI, server kernel, database, compute pool, configuration, Docker on the Crest VM, release promotion |
| 02 | [Component catalog and pricing](./modules/02-component-catalog-and-pricing.md) | CAT | Components, tiers, capacity and latency registries, the price snapshot, `PricingProvider`, edge rules, reference pages |
| 03 | [Calculation engine](./modules/03-calculation-engine.md) | ENG | `evaluate`: validation, load propagation, capacity, latency, queues, cost, "Breaks at", verdict, derivations |
| 04 | [Canvas editor and projects](./modules/04-canvas-editor-and-projects.md) | EDT | App shell, canvas, palette, inspector, workload bar, store and undo, projects, versions, export and import |
| 05 | [Results and explanations](./modules/05-results-and-explanations.md) | RES | Preview worker, health visuals, cost and latency panels, peak timeline, "Explain this number" |
| 06 | [Accounts, workspaces and access](./modules/06-accounts-workspaces-and-access.md) | IAM, ACC | Sign-in, sessions, workspaces (tenants), roles, invitations, tenant isolation, limits |
| 07 | [Settings and administration](./modules/07-settings-and-administration.md) | ADM | Platform and workspace settings with bounds, feature availability, model routing, usage limits |
| 08 | [Jobs, events and tracing](./modules/08-jobs-events-and-tracing.md) | JOB | Job runner, server-sent events, traces, budget ledger, replay recordings, trace views |
| 09 | [AI gateway and providers](./modules/09-ai-gateway-and-providers.md) | LLM, KEY | `LLMClient` over any OpenAI-compatible endpoint by configuration only, spend control, fixtures, the probe, live trials |
| 10 | [Knowledge and policy checks](./modules/10-knowledge-and-policy-checks.md) | KNW | Reviewed cards, traits, rules, predicates, retrieval, G4 coverage, G5 checklist, reference systems |
| 11 | [AI draft and Advisor](./modules/11-ai-draft-and-advisor.md) | AIA | Requirement extraction, topology drafts with repair, layout, issued claims and the renderer, the Advisor |
| 12 | [Scenarios and optimisation](./modules/12-scenarios-and-optimisation.md) | SCN | Surge, scaling, swaps, compare and rank, failure tests and N+1, sizer, enumerator, certificates |
| 13 | [AI decisions and approaches](./modules/13-ai-decisions-and-approaches.md) | AID, APR | Decision report, AI Architect, reviewer R1; later approach sets and the trade-off matrix |
| 14 | [Requirements and design review](./modules/14-requirements-and-design-review.md) | REQ | Requirement documents, clarifying questions, review requests, threads, approvals (extended release) |
| 15 | [Onboarding and templates](./modules/15-onboarding-and-templates.md) | ONB | Start screen, samples and templates, welcome, guided tour, judge quick start |
| 16 | [Real-time collaboration](./modules/16-real-time-collaboration.md) | COL | Several people editing one diagram live: shared document, presence, per-user undo |
| 17 | [Community sharing](./modules/17-community-sharing.md) | CMY | Publishing verified designs as posts, browsing, copying, moderation (extended release) |
| 18 | [Evaluation and release](./modules/18-evaluation-and-release.md) | EVR | Oracle and golden cases, eval harness and release gates, judge path, rehearsals, eval report, submission |

<a id="reading-order"></a>
## Reading order

**A new developer or AI agent, the first time:**

1. [AGENTS.md](../../AGENTS.md) at the repository root: the working rules every developer and coding agent follows.
2. This README: the documents, the modules, then §1–§3 for what is being built and its scope.
3. [modules/README.md](./modules/README.md): the module map, the seams between modules and the working rules.
4. [CONTRACTS.md](./CONTRACTS.md) §1–§4: the freeze process, shared types and error codes.
5. [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md): layout, layer rules, configuration and conventions.
6. The guide of the module you are building, from requirements to slices.

**Before each slice:** read the slice in its module guide (Goal · Needs · Build · Rules · Edge cases · Tests · Done when), then the contracts it touches and the current stage in [ROADMAP.md](./ROADMAP.md). Check the thresholds it affects in [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) and any matching scenario in [TEST-SCENARIOS.md](./TEST-SCENARIOS.md). Read [COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) when the slice touches catalog data, engine archetypes or the palette, and [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) when a stage overruns or a dependency fails.

---

## 1. Executive summary

**What we are building.** SystemCraft is an Architecture Decision Intelligence Platform: a visual canvas for backend system design, a deterministic throughput, cost and latency engine, one-click scenarios and an AI Advisor and Architect that recommend and verify changes using only engine numbers (A§1.1). It answers the brief's four pillars:

| Pillar | What the judges must be able to do | Modules |
|---|---|---|
| 1 · Canvas | Drag at least the 8 required component types (API gateway, load balancer, compute, serverless, relational DB, NoSQL DB, in-memory cache, message queue/event broker) from an extensible palette, wire directed sync/async edges, set tiers, edit the five workload controls, get an AI first draft, export image, PDF and JSON | 04 Editor (UI, persistence, exports), 02 Catalog (catalog semantics), 11 AI draft (draft) |
| 2 · Engine | See RPS at every hop, utilisation and health (Healthy < 70%, Warning 70–95%, Critical > 95%), monthly cost per component with official pricing links, end-to-end latency on the slowest sync path, all deterministic and documented | 03 Engine, 02 Catalog (pricing data), 18 Evaluation (oracle), 05 Results (visuals) |
| 3 · Scenarios | Run 1×/3×/5× surge, vertical vs horizontal scaling and component swap with one click, side by side, with cost, throughput and latency deltas | 12 Scenarios (scenarios, sizer, compare view) |
| 4 · AI decision intelligence | Ask the Advisor, get a decision report with FEASIBLE/INFEASIBLE per option and one deterministic recommendation, run the AI Architect to the lowest-cost design within a declared space or a proven infeasibility, and inspect traces | 11 AI draft, 13 AI decisions (pipelines, panels), 12 Scenarios (enumerator, certificates), 08 Jobs (jobs, traces) |

**Core principle (D-01).** *The engine decides; the LLM explains.* Every number, verdict, ranking, recommendation and "lowest cost" claim comes from deterministic code over versioned data. The LLM interprets requirements, proposes structure from a fixed vocabulary, proposes moves and explains trade-offs, and its output is validated by code before anyone sees it.

**How the stages work** ([ROADMAP.md](./ROADMAP.md)).

1. **Stage 1: contracts first.** Module 01 scaffolds the monorepo and CI; `core/domain` v1 and the package interfaces are frozen as `contracts-v1` ([CONTRACTS.md](./CONTRACTS.md)). Mock engine results and fixture LLM responses let the UI and AI modules start immediately without waiting for the engine.
2. **Stages 1–4: build in parallel on a protected public preview.** The engine and scenarios are real; AI responses come from a labelled fixture transport ("Simulated AI"). Integration happens at each stage checkpoint on the preview.
3. **First approved VPN access (any stage): isolated gateway probe.** Once a qualifying upper bound exists (confirmed rates with a confirmed billing bound, or an organiser-enforced hard cap no larger than the $1.00 probe bucket), module 09 runs twenty uncached prompts (five per task profile, A§2.2) to learn the gateway's real capabilities (O-2, O-8) and qualify routes without exposing it to the preview. The same run lists the LiteLLM proxy's models and qualifies the best route per task profile (A§2.2) ([LLM-04](./modules/09-ai-gateway-and-providers.md#llm-04)).
4. **Stage 5: release candidate.** Fixes and one repeat of the `rc-0` suite; deterministic proofs (B4, B10 with G9, property tests, the same 1,000 inputs hashed in Node and Chromium), exports, replay recordings with judge publishing; the `rc-1` candidate commit at the candidate cut-off, tagged only if `--suite all` on that exact commit has every CI hard gate present.
5. **Stage 6: live on T1, rehearsal and submission.** Promote `rc-1` to the pre-staged Crest host (T1); first uncached live AI trials (T-24); T-06; prompt fixes and freeze; **demo recordings** of verified live runs, published for judges and replayed only through an explicit "Replay recorded run" action. Then fixes only and the code freeze; re-recording and a T-24 rerun if the image changed; exact replay (T-15); two timed rehearsals on the frozen image; eval report with the release status set after both; one-page note; backup and final recordings; submission (`release-1`).
6. **Extended release.** Platform milestone M1 after the hackathon ([ROADMAP](./ROADMAP.md#extended-release)); none of it is built before `release-1`.

**What "done" means: two honest release statuses.**

- **Qualified release.** Every P0 row in §3 passes its acceptance test in [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) on the T1 release build. **Every** hard threshold (T-01–T-10, T-12–T-17, T-22–T-26) actually passes, including T-24 live on the final release image. The 2:45 demo in [ROADMAP.md](./ROADMAP.md#demo-execution-plan) runs twice without intervention on that same frozen image, and the status is set only after both rehearsals.
- **Submitted (unqualified).** We still submit on time. Each hard threshold that failed or is blocked (for example live AI qualification blocked by missing organiser access) is listed in the eval report with its reason and owning module. Blocked evidence is never counted as a pass, and the release is never called qualified.

The eval report states exactly one of the two ([EVR-11](./modules/18-evaluation-and-release.md#evr-11)).

**Top three risks** (full register in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md)):

1. Engine maths errors discovered late, mitigated by an independent oracle from Stage 2.
2. Late VPN/T1 access squeezing live AI validation into Stage 6, mitigated by the isolated probe, T1 pre-staging and escalation in Stage 4.
3. The $10 LLM budget, mitigated by true upper-bound reservations (paid calls are held while rates are unconfirmed), caching and recorded demo replays.

---

## 2. Final architecture overview

### 2.1 Runtime topology (final T1)

```text
Browser (judge or engineer)
 ├─ React SPA (frontend)  ── REST + SSE + WebSocket (HTTPS via Caddy) ──▶  Fastify server (backend)
 │   └─ Preview Web Worker: engine + quality (pure)               ├─ ROLE=api: routes, validation, accounts and workspaces, live collaboration, canonical runs, scenarios
 │                                                                ├─ ROLE=worker: pg-boss job runner, AI pipelines, Piscina compute pool
 │                                                                ├─ LLMClient ──HTTPS + custom CA──▶ Hackathon LLM gateway (T1 and probe only)
 │                                                                └─ PostgreSQL 16 (workspaces, users, projects, versions, shared documents, runs, jobs, events, traces, cache, ledger)
 └─ Exports generated in the browser (PNG, SVG, PDF, JSON)        Data bundles baked into the image: catalog, pricing snapshot, knowledge, prompts
```

`ROLE=all` (default) runs API and worker in one Node.js process; `ROLE=api` and `ROLE=worker` split them without code changes (A§4.3). PostgreSQL is the only stateful service (D-02, ADR-7). There are no microservices, no Redis and no Kafka in the platform itself; those appear only as *components inside simulated designs*.

`LLMClient` talks to any OpenAI-compatible endpoint through the `openai` npm SDK. Switching between the Crest LiteLLM gateway and a personal OpenAI key is configuration only (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`; [AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#23-provider-configuration-ur-1)). The preview stays fixture-only with no key.

### 2.2 Packages and layering (A§4.4)

| Package | Layer | Module | One-line responsibility |
|---|---|---|---|
| `core/domain` | Foundation | 01 Platform (steward); every module reviews its own schemas | Zod schemas, TypeScript types, error codes, JSON Pointer helpers |
| `core/catalog` | Foundation (data) | 02 Catalog | Component types, variants (meters, deployments), tiers, capacity and latency registries, swap matrix, move definitions, assumptions, pricing snapshots, the single `PricingProvider` and edge-rule resolver |
| `core/knowledge` | Deterministic | 10 Knowledge | Family cards, facts, patterns, traits, trait rules, capabilities and their predicates, dimension sets, domain profiles, reference systems, deterministic retrieval |
| `core/engine` | Deterministic | 03 Engine | `evaluate()`: canonicalise → validate → resolve → order → propagate → capacity → latency (path witnesses) → cost → verdict → assemble (with the queue timeline) |
| `core/quality` | Deterministic | 10 Knowledge (G4, G5), 11 AI draft (G0, G6, G7), 13 AI decisions (G8); G1/G2 live in `engine`, G9/G10 in `optimizer` (A§4.4 layer rules) | Quality gates |
| `core/optimizer` | Deterministic | 12 Scenarios | Sizer (always with an as-built result), move application, policy-aware resumable enumerator, bounds, certificates |
| `core/scenarios` | Deterministic | 12 Scenarios | Surge, scaling, swap, compare, ranking and no-fit action on a pinned basis; generate independent failure inputs for the same engine |
| `ai/llm` | AI | 09 AI gateway | `LLMClient` port, decorators, fixture and direct transports, budget ledger hooks |
| `ai/pipelines` | AI | 11 AI draft; 13 AI decisions for its own pipelines | Pipelines (draft, advise, report, architect, review), prompts, context builder, renderer helpers, layout |
| `core/collab` | Shared (pure) | 16 Collaboration | Shared-document schema, projection to and from `ArchitectureDoc`, repair; imports only `domain` and `yjs` (D-32) |
| `frontend` | UI | 04 Editor by default; each feature's screens belong to its module | SPA, canvas, panels, preview worker, exports |
| `backend` | Application | 01 Platform (kernel); each module owns its folder | API role, job runner, SSE, tracing, budget endpoints; a kernel (`src/core/`) and one folder per module (`src/modules/`) |
| `database` | Data access | 01 Platform; each module owns its schema file | Drizzle schema per module, client, tenancy helpers, migrations, seed, roles; imported only by the server and tools |
| `tools/*` | Tools | 02 Catalog (`pricing-snapshot`, `docs-gen`), 18 Evaluation (`eval`, oracle fixtures), 09 AI gateway (`probe`, `ai/fixtures`) | Offline tools, never shipped in the production bundle |

The full path-to-module table is in [modules/README.md §5](./modules/README.md#5-code-paths-by-module).

**Non-negotiable layer rules** (enforced by dependency-cruiser and ESLint in CI from Stage 1, see [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §3):

- Deterministic packages never import `llm`, `ai`, an app or any I/O module, and never use `Date.now`, `Math.random`, `Math.exp`, `Math.log`, `Math.pow` or `Math.sqrt`. They may import `catalog` (pure, A§4.4 errata 2026-12-18).
- `frontend` never imports `ai` or `llm`.
- Only `ai/llm` talks to the gateway.
- Bundles are passed into pure functions as parameters.

### 2.3 Environments (A§4.7, D-05)

| Environment | Purpose | AI | Data | Module | Available |
|---|---|---|---|---|---|
| Local | Development on laptops | `LLM_TRANSPORT=fixture` (synthetic, labelled) by default; `direct` only with a developer's own key, never the team's gateway key ([AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#23-provider-configuration-ur-1)) | Local PostgreSQL in Docker | Every module | Stage 1 |
| Protected public preview | Stage integration, UI and contract tests, team only | Fixture only, no key; persistent "Simulated AI" label | Separate database, synthetic data only | 01 Platform | End of Stage 1 |
| Isolated probe (`APP_ENV=spike`) | O-2/O-8 gateway compatibility check and route qualification | Direct, the profile's 5 uncached prompts per route tested (20 on the defaults), cap $1.00 | Synthetic prompts, no app, no public listener | 09 AI gateway | First approved VPN machine |
| Final T1 on Crest | Release, live AI qualification, judging | Direct gateway over trusted TLS | Private PostgreSQL; never copied from or to preview | 01 Platform | Stage 6 |

The preview never receives gateway settings, keys, CA bundles or a network route to Crest. Fixture responses, probe outputs and replays never count as live AI evidence (T-24).

<a id="24-flows-and-their-owners-a46"></a>
### 2.4 Flows and their modules (A§4.6)

| Flow | What happens | Modules (in order of the call chain) | First working |
|---|---|---|---|
| F1 Edit and preview | Edit → store → preview worker → `evaluate()` → recolour | Editor → Results → Engine | Stage 2 (Stage 1 with mocks) |
| F2 Save and verify | Autosave → `POST /versions` → canonical run → hash compare → "Verified" | Editor → Engine (canonical run) → Results | Stage 2 |
| F3 Scenario | Surge/scale/swap → preview → `POST /scenarios/*` → ranked set. Failure inputs and N+1 use ordinary engine runs, not ranking | Scenarios (screens → routes → functions) → Engine | Stage 4 (surge preview in Stage 3) |
| F4 AI draft | Requirement → `draft` job → G0 → retrieval → topology → G1/G2 → size → G3 → G4/G5 → apply → explain | AI draft (dialog) → Jobs → AI draft (pipeline) → Scenarios (sizer), Knowledge | Stage 3 (fixture) |
| F5 Advisor and report | Question → `advise` job → plan → tools → claims → G6–G8 → render | AI draft, AI decisions (panels) → Jobs → their pipelines → Scenarios, Engine | Stage 3 Advisor v1, Stage 4 report |
| F6 AI Architect | `architect` job → baseline → declare S → enumerator ∥ agent → merge → G9 → explain → apply | AI decisions (timeline) → Jobs → AI decisions (agent) + Scenarios (enumerator) | Stage 4 (fixture) |
| F7 Reviewer | `review` job → R1 findings → G1/G6/G7 → cards → user-requested fix | AI decisions (R1) → Jobs → AI decisions (findings panel) | Stage 4 |
| F8 Trace | Spans written for every step → trace view | Jobs (spans, endpoints, trace view) | Stage 4 endpoints, Stage 5 view |
| F9 Export and import | Browser exports; `POST /import` | Editor (exporters, import route) | Stage 5 |
| F10 Build and evaluate | Snapshot, docs-gen, eval runs, report | Catalog, Evaluation → AI gateway | Stage 2 snapshot, Stage 4 harness, Stage 6 report |

**Use these flows together.** Improve a shared JSON design with F9 → F2 → F6 → F8, never a replacement F4 draft. F3 runs the five analytic failures and N+1. F8 links the highlighted critical path to Explain this number. F5 documents decisions; F9 shares them by export. See [shared scenarios](./ROADMAP.md#product-integration) and [cases 46–50](./INTEGRATION-AND-TESTING.md#product-cases).

---

## 3. Scope and MVP boundaries

### 3.1 Feature scope

Use only the [Must / Should / Could / Won't table](../ARCHITECTURE.md#delivery-scope) for delivery decisions. Component fidelity labels and optional evaluation suites do not allocate capacity. The failure checks are scheduled in Stage 4 (checkpoint S4.7, [ROADMAP](./ROADMAP.md#stage-4)). No new Stage 1 subsystem, storage or AI mode is required.

<a id="32-brief-requirements--p0-owners"></a>
### 3.2 Brief requirements → P0 modules

| Req | Brief requirement (short) | P0 implementation | Modules | Proven by |
|---|---|---|---|---|
| R0.1 | Deterministic cost and capacity; LLM never calculates | Pure engine; claim IDs and tokens only | 03 Engine, 11 AI draft | T-01, T-02, T-08 |
| R0.2 | All four pillars (canvas, engine, scenarios, AI) | Every pillar in the timed demo script, each with its modules (§1 pillar table) | All; rehearsals through 18 Evaluation | The demo script in [ROADMAP.md](./ROADMAP.md#demo-execution-plan) covers each pillar; two rehearsals on the frozen image |
| R0.3, R1.1 | Palette with ≥ 8 basic components, extendable | Catalog-driven palette; data-only component addition | 02 Catalog (catalog, data CI), 04 Editor (palette) | T-04, T-05, E2E "drag all eight" |
| R1.2 | Directed sync/async edges | Edge `mode`, `carries`, routing | 04 Editor, 02 Catalog | E2E, golden |
| R1.3 | Node tiers and settings | Config forms from schemas; tier selector with price links | 04 Editor, 02 Catalog | p95 < 50 ms recolour |
| R1.4 | Workload controls | Workload bar + advanced peaks | 04 Editor | Each control changes output (E2E) |
| R1.5 | AI first draft | `draft` job, progressive delivery | 11 AI draft, 08 Jobs, 04 Editor | T-10, T-11 |
| R1.6 | Export image, PDF, JSON | Browser exporters, import | 04 Editor | E2E export + re-import hash |
| R2.1–R2.8 | Engine requirements; prices, tier capacities and unloaded latencies from the organisers' base price chart, AWS reference prices only for gaps | A§8, A§5.15, GD-27 | 03 Engine, 02 Catalog (snapshot) | T-01–T-07 (T-06: chart lines exact, reference lines against the calculator) |
| R3.1–R3.3 | Surge, scaling, swap | A§9 | 12 Scenarios | Release cases in [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) §4 |
| R4.1–R4.3 | Advisor, decision report, Architect | A§10.6–§10.8 | 11 AI draft, 13 AI decisions, 12 Scenarios | T-08, T-09, T-12–T-14, T-21, T-24 |
| R5.1 | Traces of every engine and AI run | `trace_spans`, trace view | 08 Jobs | E2E trace reconstruction |
| R6.1–R6.3 | Platform, eval report, demo and one-page note | Deployed T1, `tools/eval` report, demo script, note PDF | 18 Evaluation, 01 Platform | [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §5 |

### 3.3 Allowed simplifications (do not violate the brief)

| Simplification | Why it is safe | Where it stops |
|---|---|---|
| Fixed task-level knowledge facts instead of embeddings (D-19) | Same input always retrieves the same context; testable | BM25 only if labelled misses justify it (P1) |
| Steady-state fluid queue model for canonical runs | Exact, explainable curves; matches the brief's level of fidelity | Apply five independent failure assumptions with the same engine (§§9.4–9.5) |
| P0-lite components with 2–4 config fields | They only need to load and compute the sample systems | No advanced feature flags beyond the catalog fields |
| Mean M/M/c latency with a confidence label, no P99 at P0 | The brief asks for a documented formula that rises with utilisation | P99 is P1 |
| Fixture AI in preview | Lets UI and pipelines be built without the VPN | Never counted as live evidence |
| Component cards: one card per palette family (24); a full 1–5 rubric only for the swap-relevant variants [GD-9], scored per variant; a profile and ≥ 3 sourced facts per family, each scoped to the variants and conditions it applies to | G8 needs rubric-backed facts only where options are compared, and a fact can never be applied to the wrong variant or mode | All 24 family cards pass the data CI check, and every selectable variant is covered by its family card |

---

<a id="4-team-roles-and-module-ownership"></a>
## 4. Module ownership and decision rights

Work is organised by module ([modules/README.md](./modules/README.md)). Each module has one owner, accountable for its design and reviews; the paths each module owns are in [modules/README.md §5](./modules/README.md#5-code-paths-by-module), and the review rules in [§4.6](./modules/README.md#46-reviews). Specialist reviews cross module lines: the oracle author (module 18) reviews engine and scenario changes, and every knowledge card has a second reviewer ([GD-30]).

**Independence rules.** The oracle author computes golden cases from A§8 without looking at engine output; the engine author never edits golden expected values (a disagreement is resolved by re-reading the formula together, then fixing the code or the spec). The B3 holdout is written by someone who writes no prompts or rules. The B5 P0 slice is written by someone who writes neither R1 nor the G4 predicates or G5 rule data, and its judgement cases stay hidden from the prompt authors until the live run. Every knowledge card has a second reviewer who is not its author.

**Decision rights.** Contract changes ([CONTRACTS.md](./CONTRACTS.md)) are their own pull requests and need approval from the owners of every affected module (GitHub CODEOWNERS, [module rules](./modules/README.md#43-contracts-and-contract-prs)). Engine formula changes need approval from module 03 and the oracle author (module 18) and bump the engine version. Prompt or schema changes need approval from the owning AI module (09, 11 or 13) and rerun the fixture contracts. Scope cuts are decided by the team together at the stage checkpoint, using the order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3.

---

## 5. Technology stack

All choices come from A§4.9, except where GD-23 below records a pending recommendation. Versions are pinned in Stage 1 in the lockfile and must not be upgraded before `release-1` unless a blocking bug requires it.

| Concern | Choice | Notes for implementers |
|---|---|---|
| Language | TypeScript, `strict: true`, everywhere | No Python services; the oracle is a spreadsheet plus JSON fixtures |
| Runtime | Node.js Active LTS, one major pinned in `.nvmrc`, `engines` and the Docker base image [GD-1] | Confirm the same major runs on the T1 host image |
| Monorepo | pnpm workspaces + Turborepo | `packageManager` pins the pnpm version; it is installed explicitly with `npm install -g pnpm@<pinned>` in local, CI and Docker, because Node 25+ no longer bundles Corepack [GD-23] |
| Layer rules | dependency-cruiser + ESLint restricted globals | CI blocks merges on violations |
| Canvas | React 19 + React Flow (`@xyflow/react`) | Custom node/edge components, memoised |
| Layout | elkjs (layered) | Deterministic: fixed options and sorted inputs; runs in browser (tidy) and server (AI drafts) |
| State | Zustand + Immer + zundo | Grouped undo for AI changes |
| Server state | TanStack Query | Query keys in [CONTRACTS.md](./CONTRACTS.md) §5 |
| UI kit | Tailwind CSS + shadcn/ui (Radix) | Health always colour + icon + text |
| Charts | Recharts | Cost, compare, peak timeline |
| Worker RPC | Comlink | Contract in [CONTRACTS.md](./CONTRACTS.md) §7 |
| Schemas | Zod, with JSON Schema generation per GD-23 (Zod 4 native `z.toJSONSchema()` preferred; Zod 3 + zod-to-json-schema as in A§4.9 if the preference is not approved at the Stage 1 contract freeze) | One schema for runtime validation, types, OpenAPI and LLM structured output; `fastify-type-provider-zod` pinned to the version matching the Zod major |
| Hashing | `@noble/hashes` SHA-256 | Same implementation in browser and Node |
| API | Fastify + `@fastify/static`, SSE | Plugins in [Platform: request pipeline](./modules/01-platform-and-operations.md#request-pipeline) |
| Database | PostgreSQL 16 + Drizzle ORM (drizzle-kit migrations) | DDL in [CONTRACTS.md](./CONTRACTS.md) §9 |
| Job queue | pg-boss | `SKIP LOCKED`; no Redis |
| CPU offload | Piscina worker threads | Enumerator, sizing, large scenario sets |
| LLM client | `openai` npm SDK behind `LLMClient` | Any OpenAI-compatible endpoint (the Crest LiteLLM gateway or OpenAI), switched by configuration only: `LLM_BASE_URL` (origin; the SDK uses `<origin>/v1`), `LLM_API_KEY`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM` ([AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#23-provider-configuration-ur-1)); the preview is fixture-only with no key |
| Export | html-to-image (PNG, SVG); jsPDF + jspdf-autotable (PDF) | Browser only |
| Tests | Vitest, fast-check, Playwright | Cross-runtime hash test uses Playwright Chromium |
| Logs | pino JSON | Redaction list in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §9 |
| Proxy | Caddy | TLS termination on preview and T1; WebSockets pass through `reverse_proxy` unchanged |
| Live collaboration | Yjs + Hocuspocus 4 (server and provider) + `@fastify/websocket` | Pinned when adopted (COL-01, COL-02); one room per project inside the API process (D-32) |
| Accounts | `node:crypto` scrypt; server-side sessions behind `@fastify/secure-session` | No new dependency (D-31) |

---

## 6. Guide-level defaults (decisions ARCHITECTURE.md leaves open)

These defaults let work start without another meeting. Each can be changed by a PR to this file with a one-line reason; none overrides a decision in ARCHITECTURE.md.

| ID | Open point | Default | Why |
|---|---|---|---|
| GD-1 | Exact Node.js version | The Active LTS major available for the T1 host's base image, pinned in Stage 1 in `.nvmrc`, `package.json` `engines` and the Dockerfile | One runtime everywhere; avoids surprises on promotion |
| GD-2 | CI system | GitHub Actions if the repository is on GitHub; otherwise any CI that runs the same `pnpm` scripts | The pipeline is defined by scripts, not by the CI vendor |
| GD-3 | API documentation | OpenAPI 3.1 generated from the Zod route schemas (`@fastify/swagger`); Swagger UI only in local and preview | Contracts stay generated from the code that validates them |
| GD-4 | Session mechanism | **Superseded by D-31 (2026-12-21):** the cookie mechanism stays but carries a session ID, and accounts, workspaces and server-side sessions decide access ([Identity](./modules/06-accounts-workspaces-and-access.md#tenancy-model)). Before: Encrypted HttpOnly cookie (`@fastify/secure-session`), 12 h expiry checked server-side, payload `{sid, scope: 'team' \| 'judge', issuedAt}` where `sid` is 128 random bits used for rate limits and traces; no session table | A§12.1 requires HttpOnly, Secure, SameSite=Strict cookies and two codes; no extra infrastructure |
| GD-5 | Project visibility per access scope | **Superseded by D-31 (2026-12-21):** projects belong to a workspace, and the seeded samples are global templates copied into the active workspace. Before: Projects belong to the scope that created them; seeded sample projects (`access_scope='sample'`) are read-only for both scopes and "Load a sample" copies one into the caller's scope | Satisfies "knowing an ID is not permission" with one column |
| GD-6 | Preview hosting provider | Any team-controlled container host with HTTPS, Docker and PostgreSQL 16, chosen in Stage 1 by module 01. No organiser service is assumed | The plan must not depend on unconfirmed services |
| GD-7 | Allowed edge pairs (V3) | Catalog data `catalog/edge-rules.json` by node role ([COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) §3); CI checks that every edge in the Appendix B fixtures is accepted | Keeps V3 data-driven and consistent with the reference systems |
| GD-8 | Fixture file format | `ai/fixtures/<task>/<scenarioId>/<attempt>.json` with `{match, response, usage, status}` ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | Deterministic, reviewable synthetic responses |
| GD-9 | Component card depth at P0 | One card per palette family, with facts scoped by `variants` and `conditions`. A full 1–5 operational rubric, **scored per variant**, for the variants in P0 swap pairs: RDS PostgreSQL, Aurora, DynamoDB, Fargate, EC2, Lambda, SQS, ALB, NLB, API Gateway HTTP/REST. A profile and ≥ 3 sourced facts for every other family | Keeps card authoring bounded while giving G8 the facts it needs. Rubric scores belong to a variant, not to a family, so a fact or score can never leak to the wrong option |
| GD-10 | Ports | Server 3000, Vite dev 5173, PostgreSQL 5432, Caddy 80/443 | Conventional; documented in `.env.example` |
| GD-11 | ID format | Prefixed random IDs: `prj_`, `ver_`, `run_`, `job_`, `scn_`, `rpt_`, `fnd_`, `thr_`, `msg_`, `spn_`, `trc_`, `cnd_` + 16 base32 chars (crypto-random on the server) | Unguessable, readable in logs; never derived from content (hashes are separate) |
| GD-12 | Time and money in APIs | ISO 8601 UTC strings; money as integer micro-USD (`…MicroUsd`), never floats | Matches D-24 and avoids rounding drift |
| GD-13 | Component-card authoring load | The 13 P0 family cards are written alongside the P0 catalog data (Stages 2–4). The 11 P0-lite family cards are written together with their catalog entries in Stage 3. Every card has a second reviewer who is not its author ([GD-30], errata 2026-12-19). The I1 mock fixtures are written in module 03's fixture slice and reviewed by a second person for engine correctness | The engine is the critical path; the P0-lite research (quotas, prices, sources) is already part of the Stage 3 catalog data work |
| GD-14 | Stage assumption | Work follows the stage order of [ROADMAP.md](./ROADMAP.md). Stage 5 ends with the `rc-1` candidate commit at the candidate cut-off and the tag only when `--suite all` on that commit has every CI hard gate; Stage 6 promotes, qualifies, freezes, rehearses and submits | Overruns follow the cut order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3 |
| GD-15 | Dependency audit policy (A§12.1 "`pnpm audit` in CI") | `pnpm audit --prod --audit-level high` runs on every PR as a report and **blocks release tags**; a finding is fixed by upgrade or recorded as a dated exception in `evidence/release/AUDIT.md` | Keeps the audit meaningful without blocking every merge of the build on transitive advisories |
| GD-16 | General API rate limit (A§12.1 only fixes the AI-job limit) | 300 requests per minute per session (per user and per workspace from [IAM-08](./modules/06-accounts-workspaces-and-access.md#iam-08)) across `/api`, excluding SSE streams and health checks; AI jobs keep 10 per 10 minutes per session and per IP (per user, plus 30 per workspace, from IAM-08) | Caps scripted abuse of CPU-heavy engine routes on the public preview; far above interactive use |
| GD-17 | Job retries, leases and time limits | The `jobs` table is the transactional outbox and the only owner of attempts, leases and the single re-queue. A dispatcher hands `{jobId}` to pg-boss (`singletonKey = jobId`) on two queues (`jobs.llm` concurrency 2, `jobs.alt` concurrency 4), with pg-boss retries disabled. A's lease (60 s, renewed every 20 s, never past the attempt deadline) is kept. A§7.4's and A§10.8's 60 s limit applies **per attempt**, with at most 2 attempts, so a job's window is at most 180 s (ARCHITECTURE errata 2026-12-18, recheck). Every write, renewal and new unit of work runs inside an ownership check (running, attempt, owner, unexpired lease and deadline); requeue and finalisation revoke ownership in the same update; one `finalise()` writes the terminal status with `result` and `done`; the work allowance is charged at dispatch; restarts are reclaimed at once ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) | One retry owner, as A§10.2 requires for model calls; no lost dispatch, no double execution, no write from an expired worker, and a recovered job never does more total work than an uninterrupted one |
| GD-18 | Content Security Policy detail (A§12.1: `default-src 'self'`, no inline scripts) | `script-src 'self'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `object-src 'none'`; `frame-ancestors 'none'` ([Platform: request pipeline](./modules/01-platform-and-operations.md#request-pipeline)) | Radix scroll locking and React Flow need inline styles; image export needs `data:`/`blob:`; scripts stay strict |
| GD-19 | When migrations run | Only as an explicit step (`node dist/core/migrate.js` / `pnpm db:migrate`), never on server start; `/readyz` reports pending migrations | T1 cutover must back up before migrating (A§4.7) |
| GD-20 | Release image identity | The image ID (`docker image inspect --format '{{.Id}}'`) is the release digest because it survives `docker save`/`load` onto a VPN host; the registry digest is recorded too when a registry is used | T1 may not reach a public registry |
| GD-21 | Which jobs are `demo`-tagged | Every job created by a `judge` session; team sessions cannot set the tag. The presenter logs in with the judge code | Gives judges' "try it" moments the protected demo reserve (A§15.2) without a client-settable flag |
| GD-22 | Where the confirmed requirement lives (A§7.6, §10.8 pin it but A§11.4 has no table) | Immutable `requirement_revisions` per project with `projects.requirement_rev`; `PUT /api/projects/:id/requirement`; jobs pin the revision; apply treats a changed revision like a changed head ([CONTRACTS.md](./CONTRACTS.md) §3.7, §5.4, §5.8) | Not part of the engine input hash (it changes gates, never numbers); gives G4, G5, the Architect lock and the reviewer cache key one source of truth |
| GD-23 | Toolchain bootstrap and JSON Schema generation (**recommendation, decided at the Stage 1 contract freeze**) | Install the pinned pnpm explicitly (`npm install -g pnpm@<pinned>`) in local, CI and Docker; never assume Corepack. Prefer Zod 4 with native `z.toJSONSchema()`; if it is not approved at the freeze, keep A§4.9's Zod 3 + `zod-to-json-schema` and verify it. Either way, pin `fastify-type-provider-zod` to the version its compatibility matrix lists, and prove the choice with the CI image smoke test | Node 25 and later no longer bundle Corepack, and `zod-to-json-schema` is deprecated. This is a deviation from A§4.9 only if approved; until then A§4.9 stands |
| GD-24 | Small numeric and retention defaults | Write-behind `coalesceFactor` 1.0. Zero-valued oracle comparisons use an absolute 1e-9. UTF-8 bytes + 16 per message + 64 estimates context for selection only. Enforce the 100,000-token input ceiling separately from the spending bound ([GD-32], [LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)). Redacted prompt records are kept 7 days. DNS queries are a listed cost exclusion unless `queriesPerMonth` is set | Make the assumptions visible to the user or reviewer |
| GD-25 | Where the seeds' sink rates come from | Appendix B's DSL lines omit the required sink rates that its "Fixture assumptions [A]" paragraph pins (payment 6,000/s in B.3 and 200/s in B.4 and B.6, hotel 20/s, webhook targets 100/s, SES 6,000/s in B.3 and 500/s in B.4). The seeds write exactly those values onto each sink with input origin `assumed` ([Knowledge: knowledge artefacts](./modules/10-knowledge-and-policy-checks.md#knowledge-artefacts)). Pattern presets supply only typed constants or required inputs ([CONTRACTS.md](./CONTRACTS.md) §3.6) | Every seed passes full validation, every such number is visible as "Assumed" and replaceable, and none is presented as a provider contract or invented by the guide |
| GD-26 | How a judge replays a team recording | The team **publishes** a recording for judges; a judge session replays it into its own project (for example a fresh sample copy), where the server re-verifies the recorded evidence and stores local copies under new IDs ([CONTRACTS.md](./CONTRACTS.md) §5.13). A judge-scoped demo project is the operational fallback | Project isolation is never relaxed and content matching never grants access, while delta links and certificates still resolve locally |
| GD-27 | Operating the organisers' price chart (A§5.15 fixes the design: chart first, AWS reference for gaps, chart IDs as tiers) | Module 02 transcribes the chart once into `catalog/data/pricing/organiser-chart-2026-12-18.tsv`, and a second person checks every row against the original. A revised chart from the organisers becomes a new snapshot ID with regenerated goldens, never an edit. `tools/docs-gen` generates the reference price chart from the snapshot, and it is attached to the submission (RISKS-AND-DELIVERY §5). If the organisers answer O-13 differently from A§5.15's defaults (capacity per instance; latency as unloaded time including the hop), the change lands as an ARCHITECTURE erratum before any code changes | The organisers asked teams to use their chart and to attach a reference chart for anything else. A pinned, reviewed transcription keeps runs reproducible (R2.6) |
| GD-28 | B5 P0 slice (A§2.9) | Module 18 writes the six planted flaws, five clean references, runner and adjudication in Stage 6 ([EVR-09](./modules/18-evaluation-and-release.md#evr-09)). The eight live review jobs plan **$0.40** on Opus 5.5 ([budget](./INTEGRATION-AND-TESTING.md#live-budget)). The deterministic part joins the release gate from `release-1` | Protect the probe slot and keep the B5 author independent of R1, the G4 predicates and the G5 data |
| GD-29 | How knowledge cards are written (A§10.4.3, D-27) | Every author follows the five-step process and the worked example. An AI assistant may draft candidate facts from allow-listed pages only (official, plus AlgoMaster for pattern cards; errata 2026-12-24); the author rewrites each fact and the second reviewer reopens every URL. `load.ts` rejects other domains, secondary sources on component cards, `bookRefs` outside pattern cards and cards without `lastChecked` | Speeds up authoring (RK-3) without weakening provenance. Runtime retrieval stays structured, over reviewed cards: explicit links by trait, capability, pattern and variant, plus catalog-based card selection for Advisor concept questions (A§10.4.2) |
| GD-30 | Who second-reviews the cards, and when (A§10.4.3, errata 2026-12-19) | Every card, rule, reference design, checklist entry, trait, capability and profile has a second reviewer who is not its author; a reviewer who authors no knowledge takes the pattern cards. Reviews run in the stage the card is written (Stages 2–4). Sources link to the section that states each fact. Pattern cards beyond the P0 minimum are P1, written only if time is left after the P0 cards. A card not approved by the `rc-1` candidate cut-off is excluded and reported as a gap | A reviewer needs enough time to open every source. The review standard is unchanged ([ROADMAP.md](./ROADMAP.md)) |
| GD-31 | Route candidates from the gateway's 14-model list (A§2.2, errata 2026-12-19) | Defaults stay `Hack-C-haiku-5-5`, `Hack-C-sonnet-5-5` and `Hack-C-opus-5-5`, the highest-numbered listed aliases of their lines (the metadata can't establish age). Qualification tries, in order: fast `haiku-4-5-20251001`; design `opus-5-5`, `fable-5-2`; explain `haiku-5-5`, `sonnet-5`; critic `fable-5-2`, `opus-5`. Family comes from `/v1/model/info`, and a candidate without a sourced rate is "not qualified (rates)". Older versions serve only as extra fallbacks after passing the same bar | The list's `owned_by` and `created` are the same on every entry, and nothing suggests an older version fits a task better. Each alternative tests one concrete benefit: cost, quality, independence or a separate deployment |
| GD-32 | What authorises a paid call (A§10.2, O-14; errata 2026-12-19) | A confirmed bound is required: either confirmed rates with an organiser-confirmed billing bound (most billable input relative to request size, and the proxy's maximum attempts), reserved as attempts × ((request bytes + allowance) × input rate + output cap × output rate); or organiser-enforced hard caps per spending class (probe $1.00, non-demo $7.50, demo $1.50) with LiteLLM's reservation and fail-closed enforcement on. Otherwise the bytes formula is only an estimate and the call is held. The bound (allowance, maximum attempts, the models the proxy may answer with) or the hard caps are stored in `rates.json` (CONTRACTS `RatesCard`), and T1 readiness needs them, not just rates. Every billable proxy attempt counts: a retried or rerouted call settles unknown at its full reservation, and an omitted attempt-count header is never read as 0 unless the organisers confirm it (`proxyHeaders`). Without a call ID, the key enters a serialised mode shared by every process (`gateway_keys`): each paid call holds the key's advisory lock and records its starting and ending spend. A change settles a call only while every earlier call on that key is resolved, because a delayed charge lands in a later window; otherwise it stays unknown until authoritative reconciliation. Every probed or routed model needs a sourced rate, even under hard caps. A settled cost above its reservation, or more attempts than confirmed, holds paid calls (`E_BOUND_EXCEEDED`) | Confirmed prices alone don't bound billable tokens, and LiteLLM's default budget hold is not a hard ceiling. The final response's cost covers only the attempt that answered. With the listed 1,000,000-token windows, the documented-window bound would exceed the probe cap on its own |
| GD-33 | What a proposal-bound job pins (A§10.5, §10.9; errata 2026-12-19) | A checked proposal is stored with its check run and effective policy before G10 or R1 is scheduled: pipelines pass a `ProposalRecord`, and the store checks the run and computes the digest with the single `policyDigest()`. A proposal-bound job's claim checks that digest and never rebuilds the policy; replay stores the recorded policy with the project's own revision. A `continue` job inherits every pin of the search it resumes, including the proposal, and runs under the policy stored with the search scope. Every job naming a `proposalId` (review, alternatives, Architect `from_proposal`) pins that stored policy and requirement revision. Findings carry their target and are listed by `versionId` or `proposalId`; a proposal's finding is fixable only after Apply | The project's requirement can change while a draft is open, and a review must judge the proposal against the policy its checks used. A Fix needs a saved version to improve |
| GD-34 | Computed versus persisted findings (CONTRACTS §3.7; errata 2026-12-19) | `checklist()`, the preview worker and R1 produce `ComputedFinding`s: no ID, status or target. The server attaches the target (the job's proposal or version, or the saved version for G5) when it stores them, and only persisted `Finding`s are listed, dismissed or fixed. Replay evidence carries computed findings and stores them with the replay job's target | Findings exist before any version or proposal does (unsaved edits, drafts in progress), and a pipeline must not be able to file a finding against the wrong subject |
| GD-35 | Identity defaults (D-31) | Passwords 10–128 code points, hashed with scrypt (N = 2¹⁷, r = 8, p = 1); sessions 12 h, revoked at sign-out, removal or a role change; sign-up open by default on every deployment (D-46), with an invitation or the team code as an administrator's option; invitations single-use for 7 days; limits per user and workspace (GD-16 per user; AI jobs 10 per 10 minutes per user and 30 per workspace) | No new dependency or environment variable, and the public preview stays closed to strangers |
| GD-36 | Collaboration and onboarding defaults (D-32, D-33) | Shared-document store debounced 2 s (10 s at most), one version per store that changed the document; cursor updates at most every 50 ms; presence ≤ 2 KB; messages ≤ 1 MB; up to 50 people per project; a five-step tour (six with presence) and an eight-item checklist; time to a first verified result under 3 minutes (T-27) | Visible numbers the tests can assert |
