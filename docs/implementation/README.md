# SystemCraft · Implementation Guide

> Build plan for four engineers over six days, organised by **module**: each module has one owner and a backlog of small slices, one pull request each, and modules depend on each other only through contracts and fixtures ([modules](./modules/README.md)). **The documentation works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/); the application is not implemented.** Start with the [interactive HTML architecture](../index.html#architecture) and [delivery scope](../ARCHITECTURE.md#delivery-scope). The repository is public: never commit keys, connection details or evidence. If a guide disagrees with the blueprint, reconcile it in the same change.

Quick references: [failure tests](../index.html#failures) · [base price chart](../pricing.html) · [gateway setup](../hackathon2_api_sop.md) · [one-page note](../systemcraft-architecture-note.pdf).

**Notation.** `A§8.6` means section 8.6 of ARCHITECTURE.md. Slice IDs are `<module code>-<nn>` (for example `ENG-08`, the queue model in the [engine module](./modules/03-engine.md)); the earlier task IDs `E<developer>-D<day>-<nn>` (for example `E1-D2-03`) stay valid as aliases, listed in the [ID index](./modules/README.md#6-id-index). Day 5 is split into `D5A` (morning) and `D5P` (afternoon). `[A]` marks an engineering assumption, `[GD-n]` a guide-level default decided here because ARCHITECTURE.md leaves it open (§6 below). Requirement IDs (R0.1–R6.3), decisions (D-nn), gates (G0–G10), thresholds (T-nn), datasets (B1–B10) and flows (F1–F10) are the ones defined in ARCHITECTURE.md.

## File map

| File | What it contains | Primary readers |
|---|---|---|
| [README.md](./README.md) (this file) | Executive summary, architecture overview, MVP scope, module ownership, technology stack, guide-level defaults | Everyone, first |
| [modules/README.md](./modules/README.md) | **How the work is organised**: the module map, how modules depend on each other through contracts and fixtures, the rules for slices, pull requests, contract PRs and reviews, ownership by path, the ID index | Everyone, first |
| [modules/](./modules/README.md#2-module-map) | **One guide per module**: scope, interfaces, how to work independently, the slice backlog with assignees and due days, tests and thresholds, reference material and every slice's specification and acceptance criteria | The module's owner and assignees |
| [ROADMAP.md](./ROADMAP.md) | **Per-day expectations in one place**: objective, the module slices due, integration checkpoints between modules, acceptance criteria, deliverables, definition of done, capacity, Day 6 demo execution | Everyone, every morning |
| [CONTRACTS.md](./CONTRACTS.md) | Shared TypeScript models, error model, every REST endpoint with request and response JSON, SSE events, worker contract, package interfaces, PostgreSQL DDL | Everyone; frozen on Day 1 |
| [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) | Monorepo layout, layer rules, environment variables, configuration, Git workflow, commit conventions, local setup, Docker Compose, API docs, logging | Everyone on Day 1; E4 owns |
| [COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) | Every component category with capability levels, configuration, behaviour, connectivity, capacity, cost, latency and MVP status | E1, E2, E4 (catalog data) |
| [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) | Integration and dependency matrix, test strategy, threshold ownership (T-01–T-27), AI evaluation | Everyone |
| [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) | Risk register, fallbacks, scope-cut order, final deliverables checklist | Everyone; E4 tracks |
| [TEST-SCENARIOS.md](./TEST-SCENARIOS.md) | **Planned** validation scenarios (none executed) for authentication, tenancy, collaboration, AI workflows, scalability, live editing, onboarding, configuration, community, production readiness and regression | Everyone; module owners |
| [../PLATFORM-ARCHITECTURE.md](../PLATFORM-ARCHITECTURE.md) | **Proposed** target architecture after the hackathon (platform milestone M1, D-34–D-44): roles, tenancy, requirements workflow, approaches, community, configuration, AI provider keys, scaling, production readiness | Everyone planning beyond `release-1` |
| [../SETUP-GUIDE.md](../SETUP-GUIDE.md), [../USER-GUIDE.md](../USER-GUIDE.md) | Developer setup, with the status of every item; the planned user workflows | Developers; testers |

**Reading order.** First time: this README → [modules/README.md](./modules/README.md) → [CONTRACTS.md](./CONTRACTS.md) §1–§3 → [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) → the guides of the modules you own or have slices in. Every morning: today's section of [ROADMAP.md](./ROADMAP.md), then the slices assigned to you in your modules' guides.

---

## 1. Executive summary

**What we are building.** SystemCraft is an Architecture Decision Intelligence Platform: a visual canvas for backend system design, a deterministic throughput, cost and latency engine, one-click scenarios and an AI Advisor and Architect that recommend and verify changes using only engine numbers (A§1.1). It answers the brief's four pillars:

| Pillar | What the judges must be able to do | Built by |
|---|---|---|
| 1 · Canvas | Drag at least the 8 required component types (API gateway, load balancer, compute, serverless, relational DB, NoSQL DB, in-memory cache, message queue/event broker) from an extensible palette, wire directed sync/async edges, set tiers, edit the five workload controls, get an AI first draft, export image, PDF and JSON | E2 (UI), E1 (catalog semantics), E3 (draft), E4 (persistence) |
| 2 · Engine | See RPS at every hop, utilisation and health (Healthy < 70%, Warning 70–95%, Critical > 95%), monthly cost per component with official pricing links, end-to-end latency on the slowest sync path, all deterministic and documented | E1 (engine), E4 (oracle, pricing data), E2 (visuals) |
| 3 · Scenarios | Run 1×/3×/5× surge, vertical vs horizontal scaling and component swap with one click, side by side, with cost, throughput and latency deltas | E1 (scenarios, sizer), E2 (compare view) |
| 4 · AI decision intelligence | Ask the Advisor, get a decision report with FEASIBLE/INFEASIBLE per option and one deterministic recommendation, run the AI Architect to the lowest-cost design within a declared space or a proven infeasibility, and inspect traces | E3 (pipelines), E1 (enumerator, certificates), E4 (jobs, traces), E2 (panels) |

**Core principle (D-01).** *The engine decides; the LLM explains.* Every number, verdict, ranking, recommendation and "lowest cost" claim comes from deterministic code over versioned data. The LLM interprets requirements, proposes structure from a fixed vocabulary, proposes moves and explains trade-offs, and its output is validated by code before anyone sees it.

**How the six days work.**

1. **Day 1 (first three hours): contracts first.** E4 scaffolds the monorepo and CI; all four freeze `core/domain` v1 and the package interfaces ([CONTRACTS.md](./CONTRACTS.md)). Mock engine results and fixture LLM responses let the UI and AI streams start immediately without waiting for the engine.
2. **Days 1–4: build in parallel on a protected public preview.** The engine and scenarios are real; AI responses come from a labelled fixture transport ("Simulated AI"). Integration happens daily at 18:00 on the preview.
3. **First approved VPN access (any day): isolated gateway probe.** Once a qualifying upper bound exists (confirmed rates with a confirmed billing bound, or an organiser-enforced hard cap no larger than the $1.00 probe bucket), E3 runs twenty uncached prompts (five per task profile, A§2.2) to learn the gateway's real capabilities (O-2, O-8) and qualify routes without exposing it to the preview. The same run lists the LiteLLM proxy's models and qualifies the best route per task profile (A§2.2). The probe has its own slot (ROADMAP §2).
4. **Day 5 morning (09:00–14:00):** fixes and one repeat of the overnight `rc-0` suite; deterministic proofs (B4, B10 with G9, property tests, the same 1,000 inputs hashed in Node and Chromium), exports, replay recordings with judge publishing; the `rc-1` candidate commit at 12:30, tagged at 14:00 only if `--suite all` on that exact commit has every CI hard gate present. **Day 5 afternoon:** promote `rc-1` to the pre-staged Crest host (T1) by 15:00; first uncached live AI trials (T-24); T-06; prompt fixes and freeze; **demo recordings** of verified live runs, published for judges and replayed only through an explicit "Replay recorded run" action.
5. **Day 6:** fixes only, then the code freeze at 10:30; re-recording and a T-24 rerun if the image changed; exact replay (T-15); two timed rehearsals on the frozen image; eval report with the release status set after both; one-page note; backup and final recordings; submission.

**What "done" means: two honest release statuses.**

- **Qualified release.** Every P0 row in §3 passes its acceptance test in [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) on the T1 release build. **Every** hard threshold (T-01–T-10, T-12–T-17, T-22–T-26) actually passes, including T-24 live on the final release image. The 2:45 demo in [ROADMAP.md](./ROADMAP.md) runs twice without intervention on that same frozen image, and the status is set only after both rehearsals.
- **Submitted (unqualified).** We still submit on time. Each hard threshold that failed or is blocked (for example live AI qualification blocked by missing organiser access) is listed in the eval report with its reason and owner. Blocked evidence is never counted as a pass, and the release is never called qualified.

The eval report states exactly one of the two ([E4-D6-01](./modules/15-evaluation.md#e4-d6-01)).

**Top three risks** (full register in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md)):

1. Engine maths errors discovered late, mitigated by an independent oracle from Day 2.
2. Late VPN/T1 access squeezing live AI validation into one afternoon, mitigated by the isolated probe, T1 pre-staging and Day 4 escalation.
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

### 2.2 Packages and layering (A§4.4)

| Package | Layer | Owner | One-line responsibility |
|---|---|---|---|
| `core/domain` | Foundation | E4 steward, all leads approve | Zod schemas, TypeScript types, error codes, JSON Pointer helpers |
| `core/catalog` | Foundation (data) | E1 (code), E4 (data verification) | Component types, variants (meters, deployments), tiers, capacity and latency registries, swap matrix, move definitions, assumptions, pricing snapshots, the single `PricingProvider` and edge-rule resolver |
| `core/knowledge` | Deterministic | E4 (rules, capabilities, predicates, `PolicyContext`, reference systems); E1 and E3 author cards | Family cards, facts, patterns, traits, trait rules, capabilities and their predicates, dimension sets, domain profiles, reference systems, deterministic retrieval |
| `core/engine` | Deterministic | E1 | `evaluate()`: canonicalise → validate → resolve → order → propagate → capacity → latency (path witnesses) → cost → verdict → assemble (with the queue timeline) |
| `core/quality` | Deterministic | E1 (G5 evaluator), E3 (G0, G6, G7, G8), E4 (G4); G1/G2 live in `engine`, G9/G10 in `optimizer` (A§4.4 layer rules) | Quality gates |
| `core/optimizer` | Deterministic | E1 | Sizer (always with an as-built result), move application, policy-aware resumable enumerator, bounds, certificates |
| `core/scenarios` | Deterministic | E1 | Surge, scaling, swap, compare, ranking and no-fit action on a pinned basis; generate independent failure inputs for the same engine |
| `ai/llm` | AI | E3 | `LLMClient` port, decorators, fixture and direct transports, budget ledger hooks |
| `ai/pipelines` | AI | E3 | Pipelines (draft, advise, report, architect, review), prompts, context builder, renderer helpers, layout |
| `core/collab` | Shared (pure) | E2 (E1 builds the model) | Shared-document schema, projection to and from `ArchitectureDoc`, repair; imports only `domain` and `yjs` (D-32) |
| `frontend` | UI | E2 | SPA, canvas, panels, preview worker, exports |
| `backend` | Application | E4 | API role, job runner, SSE, tracing, budget endpoints; a kernel (`src/core/`) and one folder per module (`src/modules/`) |
| `database` | Data access | E4 (each module owns its schema file) | Drizzle schema per module, client, tenancy helpers, migrations, seed, roles; imported only by the server and tools |
| `tools/*` | Tools | E1 (`pricing-snapshot` accountable), E4 (`eval`, `docs-gen`, oracle fixtures), E3 (`probe`, `fixtures`) | Offline tools, never shipped in the production bundle |

**Non-negotiable layer rules** (enforced by dependency-cruiser and ESLint in CI from Day 1, see [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §3):

- Deterministic packages never import `llm`, `ai`, an app or any I/O module, and never use `Date.now`, `Math.random`, `Math.exp`, `Math.log`, `Math.pow` or `Math.sqrt`. They may import `catalog` (pure, A§4.4 errata 2026-12-18).
- `frontend` never imports `ai` or `llm`.
- Only `ai/llm` talks to the gateway.
- Bundles are passed into pure functions as parameters.

### 2.3 Environments (A§4.7, D-05)

| Environment | Purpose | AI | Data | Owner | Available |
|---|---|---|---|---|---|
| Local | Development on laptops | `LLM_TRANSPORT=fixture` (synthetic, labelled) | Local PostgreSQL in Docker | Everyone | Day 1 |
| Protected public preview | Daily integration, UI and contract tests, team only | Fixture only; persistent "Simulated AI" label | Separate database, synthetic data only | E4 | Day 1 evening |
| Isolated probe (`APP_ENV=spike`) | O-2/O-8 gateway compatibility check and route qualification | Direct, the profile's 5 uncached prompts per route tested (20 on the defaults), cap $1.00 | Synthetic prompts, no app, no public listener | E3 | First approved VPN machine |
| Final T1 on Crest | Release, live AI qualification, judging | Direct gateway over trusted TLS | Private PostgreSQL; never copied from or to preview | E4 | Start by Day 5 afternoon |

The preview never receives gateway settings, keys, CA bundles or a network route to Crest. Fixture responses, probe outputs and replays never count as live AI evidence (T-24).

### 2.4 Flows and their owners (A§4.6)

| Flow | What happens | Modules (in order of the call chain) | First working |
|---|---|---|---|
| F1 Edit and preview | Edit → store → preview worker → `evaluate()` → recolour | Editor → Results → Engine | D2 (D1 with mocks) |
| F2 Save and verify | Autosave → `POST /versions` → canonical run → hash compare → "Verified" | Editor → Engine (canonical run) → Results | D2 |
| F3 Scenario | Surge/scale/swap → preview → `POST /scenarios/*` → ranked set. Failure inputs and N+1 use ordinary engine runs, not ranking | Scenarios (screens → routes → functions) → Engine | D4 (surge D3 preview) |
| F4 AI draft | Requirement → `draft` job → G0 → retrieval → topology → G1/G2 → size → G3 → G4/G5 → apply → explain | AI assistant (dialog) → Jobs → AI assistant (pipeline) → Scenarios (sizer), Knowledge | D3 (fixture) |
| F5 Advisor and report | Question → `advise` job → plan → tools → claims → G6–G8 → render | AI assistant, AI decisions (panels) → Jobs → their pipelines → Scenarios, Engine | D3 Advisor v1, D4 report |
| F6 AI Architect | `architect` job → baseline → declare S → enumerator ∥ agent → merge → G9 → explain → apply | AI decisions (timeline) → Jobs → AI decisions (agent) + Scenarios (enumerator) | D4 (fixture) |
| F7 Reviewer | `review` job → R1 findings → G1/G6/G7 → cards → user-requested fix | AI decisions (R1) → Jobs → AI decisions (findings panel) | D4 |
| F8 Trace | Spans written for every step → trace view | Jobs (spans, endpoints, trace view) | D4 endpoints, D5A view |
| F9 Export and import | Browser exports; `POST /import` | Editor (exporters, import route) | D5A |
| F10 Build and evaluate | Snapshot, docs-gen, eval runs, report | Catalog, Evaluation → LLM | D2 snapshot, D4 harness, D6 report |

**Use these flows together.** Improve a shared JSON design with F9 → F2 → F6 → F8, never a replacement F4 draft. F3 runs the five analytic failures and N+1. F8 links the highlighted critical path to Explain this number. F5 documents decisions; F9 shares them by export. See [allocated work](./ROADMAP.md#product-integration) and [cases 46–50](./INTEGRATION-AND-TESTING.md#product-cases).

---

## 3. Scope and MVP boundaries

### 3.1 Feature scope

Use only the [Must / Should / Could / Won't table](../ARCHITECTURE.md#delivery-scope) for delivery decisions. Component fidelity labels and optional evaluation suites do not allocate capacity. D4 has **1.5 h engine + 1 h UI** for failure checks. The [roadmap](./ROADMAP.md#product-integration) names the displaced work. No new Day 1 subsystem, storage or AI mode is required.

### 3.2 Brief requirements → P0 owners

| Req | Brief requirement (short) | P0 implementation | Owner | Proven by |
|---|---|---|---|---|
| R0.1 | Deterministic cost and capacity; LLM never calculates | Pure engine; claim IDs and tokens only | E1, E3 | T-01, T-02, T-08 |
| R0.2 | All four pillars (canvas, engine, scenarios, AI) | Every pillar in the timed demo script, each with its owner (§1 pillar table) | All; E2 presents | The demo script in [ROADMAP.md](./ROADMAP.md) covers each pillar; two rehearsals on the frozen image |
| R0.3, R1.1 | Palette with ≥ 8 basic components, extendable | Catalog-driven palette; data-only component addition | E1 (catalog), E2 (palette), E4 (data CI) | T-04, T-05, E2E "drag all eight" |
| R1.2 | Directed sync/async edges | Edge `mode`, `carries`, routing | E2, E1 | E2E, golden |
| R1.3 | Node tiers and settings | Config forms from schemas; tier selector with price links | E2, E1 | p95 < 50 ms recolour |
| R1.4 | Workload controls | Workload bar + advanced peaks | E2 | Each control changes output (E2E) |
| R1.5 | AI first draft | `draft` job, progressive delivery | E3, E4, E2 | T-10, T-11 |
| R1.6 | Export image, PDF, JSON | Browser exporters, import | E2, E4 | E2E export + re-import hash |
| R2.1–R2.8 | Engine requirements; prices, tier capacities and unloaded latencies from the organisers' base price chart, AWS reference prices only for gaps | A§8, A§5.15, GD-27 | E1 (E4 for the snapshot) | T-01–T-07 (T-06: chart lines exact, reference lines against the calculator) |
| R3.1–R3.3 | Surge, scaling, swap | A§9 | E1, E2 | Release cases in [INTEGRATION-AND-TESTING.md](./INTEGRATION-AND-TESTING.md) §4 |
| R4.1–R4.3 | Advisor, decision report, Architect | A§10.6–§10.8 | E3, E1, E2 | T-08, T-09, T-12–T-14, T-21, T-24 |
| R5.1 | Traces of every engine and AI run | `trace_spans`, trace view | E4, E2 | E2E trace reconstruction |
| R6.1–R6.3 | Platform, eval report, demo and one-page note | Deployed T1, `tools/eval` report, demo script, note PDF | E4 (lead), all | [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §5 |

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

## 4. Team roles and module ownership

Work is organised by module ([modules/README.md](./modules/README.md)). Each module has one owner, accountable for its design and reviews, and each slice names the person who builds it. The four roles and their specialist reviews are unchanged:

| Person | Role | Owns modules | Also builds slices in | Secondary responsibilities |
|---|---|---|---|---|
| **E1** | Engine lead | [03 Engine](./modules/03-engine.md), [11 Scenarios and optimisation](./modules/11-scenarios.md) | [Collaboration](./modules/12-collaboration.md) (the shared document model), [Catalog](./modules/02-catalog.md) (loaders, `PricingProvider`, edge rules, price-ID map), [Knowledge](./modules/06-knowledge.md) (the 13 P0 family cards [GD-13], the G5 evaluator), [Platform](./modules/01-platform.md) (module seams), [Evaluation](./modules/15-evaluation.md) (B5 P0 slice) | Reviews E4's catalog data PRs and E3's I1 mock fixtures; second reviewer for E4's rules, reference designs, checklist and 7 of the 11 P0-lite cards ([GD-30]); pairs with E2 on worker integration (D2) |
| **E2** | Frontend lead | [04 Editor and projects](./modules/04-editor.md), [05 Results and explanations](./modules/05-results.md), [12 Real-time collaboration](./modules/12-collaboration.md), [14 Onboarding](./modules/14-onboarding.md) | The identity screens; the screens of [Scenarios](./modules/11-scenarios.md), [AI draft and Advisor](./modules/10-ai-assistant.md), [AI decisions](./modules/13-ai-decisions.md) and [Jobs](./modules/08-jobs.md); [Evaluation](./modules/15-evaluation.md) (judge path, performance, rehearsals) | Second reviewer for all of E3's pattern cards and 4 of E4's P0-lite cards, because E2 authors no knowledge ([GD-30]); B3 holdout author (P1, because E2 writes no prompts or rules); accessibility and performance checks |
| **E3** | AI lead | [09 LLM gateway and live AI](./modules/09-llm.md), [10 AI draft and Advisor](./modules/10-ai-assistant.md), [13 AI decisions](./modules/13-ai-decisions.md) | [Engine](./modules/03-engine.md) (the I1 mock fixtures), [Knowledge](./modules/06-knowledge.md) (pattern cards, dimension sets, B6 adversarial set), [Evaluation](./modules/15-evaluation.md) (T-22/T-23 checks, AI-beat rehearsal) | Second reviewer for E1's component cards; demo recordings |
| **E4** | Platform and knowledge lead | [01 Platform and delivery](./modules/01-platform.md), [02 Catalog and pricing](./modules/02-catalog.md), [06 Knowledge and policy](./modules/06-knowledge.md), [07 Identity and tenancy](./modules/07-identity.md), [08 Jobs, events and traces](./modules/08-jobs.md), [15 Evaluation and release](./modules/15-evaluation.md) | Server routes in [Editor](./modules/04-editor.md) and [Scenarios](./modules/11-scenarios.md); the sync server in [Collaboration](./modules/12-collaboration.md); templates and progress in [Onboarding](./modules/14-onboarding.md) | **Independent engine oracle** (B9); access requests to organisers (VPN machine, T1, judge route, rates); budget reconciliation; release management |

**Independence rules.** The oracle author (E4) computes golden cases from A§8 without looking at engine output; E1 never edits golden expected values (a disagreement is resolved by re-reading the formula together, then fixing the code or the spec). B3 holdout is written by E2, who does not write prompts or rules. The B5 P0 slice is written by E1, who writes neither R1 nor the G4 predicates or G5 rule data, and its judgement cases stay hidden from E3 until the live run. Every knowledge card has a second reviewer who is not its author.

**Decision rights.** Contract changes ([CONTRACTS.md](./CONTRACTS.md)) are their own pull requests and need approval from the owners of every affected module (GitHub CODEOWNERS, [module rules](./modules/README.md#43-contracts-and-contract-prs)). Engine formula changes need E1 and E4 (oracle) approval and bump the engine version. Prompt or schema changes need E3 approval and rerun fixture contracts. Scope cuts are decided by the four leads together at the 18:00 integration, using the order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3.

---

## 5. Technology stack

All choices come from A§4.9, except where GD-23 below records a pending recommendation. Versions are pinned on Day 1 by E4 in the lockfile and must not be upgraded during the six days unless a blocking bug requires it.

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
| Schemas | Zod, with JSON Schema generation per GD-23 (Zod 4 native `z.toJSONSchema()` preferred; Zod 3 + zod-to-json-schema as in A§4.9 if the preference is not approved at the D1 freeze) | One schema for runtime validation, types, OpenAPI and LLM structured output; `fastify-type-provider-zod` pinned to the version matching the Zod major |
| Hashing | `@noble/hashes` SHA-256 | Same implementation in browser and Node |
| API | Fastify + `@fastify/static`, SSE | Plugins in [Platform: request pipeline](./modules/01-platform.md#request-pipeline) |
| Database | PostgreSQL 16 + Drizzle ORM (drizzle-kit migrations) | DDL in [CONTRACTS.md](./CONTRACTS.md) §9 |
| Job queue | pg-boss | `SKIP LOCKED`; no Redis |
| CPU offload | Piscina worker threads | Enumerator, sizing, large scenario sets |
| LLM client | `openai` npm SDK behind `LLMClient` | Gateway is OpenAI-compatible; base URL and key only on T1/probe |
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
| GD-1 | Exact Node.js version | The Active LTS major available for the T1 host's base image, pinned on Day 1 in `.nvmrc`, `package.json` `engines` and the Dockerfile | One runtime everywhere; avoids surprises on promotion |
| GD-2 | CI system | GitHub Actions if the repository is on GitHub; otherwise any CI that runs the same `pnpm` scripts | The pipeline is defined by scripts, not by the CI vendor |
| GD-3 | API documentation | OpenAPI 3.1 generated from the Zod route schemas (`@fastify/swagger`); Swagger UI only in local and preview | Contracts stay generated from the code that validates them |
| GD-4 | Session mechanism | **Superseded by D-31 (2026-12-21):** the cookie mechanism stays but carries a session ID, and accounts, workspaces and server-side sessions decide access ([Identity](./modules/07-identity.md#tenancy-model)). Before: Encrypted HttpOnly cookie (`@fastify/secure-session`), 12 h expiry checked server-side, payload `{sid, scope: 'team' \| 'judge', issuedAt}` where `sid` is 128 random bits used for rate limits and traces; no session table | A§12.1 requires HttpOnly, Secure, SameSite=Strict cookies and two codes; no extra infrastructure |
| GD-5 | Project visibility per access scope | **Superseded by D-31 (2026-12-21):** projects belong to a workspace, and the seeded samples are global templates copied into the active workspace. Before: Projects belong to the scope that created them; seeded sample projects (`access_scope='sample'`) are read-only for both scopes and "Load a sample" copies one into the caller's scope | Satisfies "knowing an ID is not permission" with one column |
| GD-6 | Preview hosting provider | Any team-controlled container host with HTTPS, Docker and PostgreSQL 16; E4 chooses on Day 1. No organiser service is assumed | The plan must not depend on unconfirmed services |
| GD-7 | Allowed edge pairs (V3) | Catalog data `catalog/edge-rules.json` by node role ([COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) §3); CI checks that every edge in the Appendix B fixtures is accepted | Keeps V3 data-driven and consistent with the reference systems |
| GD-8 | Fixture file format | `ai/fixtures/<task>/<scenarioId>/<attempt>.json` with `{match, response, usage, status}` ([LLM: client specification](./modules/09-llm.md#llm-client-specification)) | Deterministic, reviewable synthetic responses |
| GD-9 | Component card depth at P0 | One card per palette family, with facts scoped by `variants` and `conditions`. A full 1–5 operational rubric, **scored per variant**, for the variants in P0 swap pairs: RDS PostgreSQL, Aurora, DynamoDB, Fargate, EC2, Lambda, SQS, ALB, NLB, API Gateway HTTP/REST. A profile and ≥ 3 sourced facts for every other family | Fits E1's capacity while giving G8 the facts it needs. Rubric scores belong to a variant, not to a family, so a fact or score can never leak to the wrong option |
| GD-10 | Ports | Server 3000, Vite dev 5173, PostgreSQL 5432, Caddy 80/443 | Conventional; documented in `.env.example` |
| GD-11 | ID format | Prefixed random IDs: `prj_`, `ver_`, `run_`, `job_`, `scn_`, `rpt_`, `fnd_`, `thr_`, `msg_`, `spn_`, `trc_`, `cnd_` + 16 base32 chars (crypto-random on the server) | Unguessable, readable in logs; never derived from content (hashes are separate) |
| GD-12 | Time and money in APIs | ISO 8601 UTC strings; money as integer micro-USD (`…MicroUsd`), never floats | Matches D-24 and avoids rounding drift |
| GD-13 | Component-card authoring load | E1 authors the 13 P0 family cards. E4 authors the 11 P0-lite family cards together with their catalog entries on D3. Second reviewers: E3 for E1's cards; E1 (7) and E2 (4) for the P0-lite cards ([GD-30], errata 2026-12-19). The I1 mock fixtures move from E1 to E3, with E1 reviewing (D1 capacity) | E1 carries the engine critical path; the P0-lite research (quotas, prices, sources) is already E4's D3 data work |
| GD-14 | Working-day assumption | D1–D4: maximum 10 owner-hours including coordination, integration and reviews. Day 5 runs 09:00–14:00 (the `rc-1` candidate commit at 12:30, the tag at 14:00) and 14:00–19:00. See [ROADMAP.md](./ROADMAP.md) §2 for timeboxes and review slots | Overruns follow the cut order in [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3 |
| GD-15 | Dependency audit policy (A§12.1 "`pnpm audit` in CI") | `pnpm audit --prod --audit-level high` runs on every PR as a report and **blocks release tags**; a finding is fixed by upgrade or recorded as a dated exception in `evidence/release/AUDIT.md` | Keeps the audit meaningful without blocking six days of merges on transitive advisories |
| GD-16 | General API rate limit (A§12.1 only fixes the AI-job limit) | 300 requests per minute per session (per user and per workspace from [IAM-08](./modules/07-identity.md#iam-08)) across `/api`, excluding SSE streams and health checks; AI jobs keep 10 per 10 minutes per session and per IP (per user, plus 30 per workspace, from IAM-08) | Caps scripted abuse of CPU-heavy engine routes on the public preview; far above interactive use |
| GD-17 | Job retries, leases and time limits | The `jobs` table is the transactional outbox and the only owner of attempts, leases and the single re-queue. A dispatcher hands `{jobId}` to pg-boss (`singletonKey = jobId`) on two queues (`jobs.llm` concurrency 2, `jobs.alt` concurrency 4), with pg-boss retries disabled. A's lease (60 s, renewed every 20 s, never past the attempt deadline) is kept. A§7.4's and A§10.8's 60 s limit applies **per attempt**, with at most 2 attempts, so a job's window is at most 180 s (ARCHITECTURE errata 2026-12-18, recheck). Every write, renewal and new unit of work runs inside an ownership check (running, attempt, owner, unexpired lease and deadline); requeue and finalisation revoke ownership in the same update; one `finalise()` writes the terminal status with `result` and `done`; the work allowance is charged at dispatch; restarts are reclaimed at once ([Jobs: job system](./modules/08-jobs.md#job-system)) | One retry owner, as A§10.2 requires for model calls; no lost dispatch, no double execution, no write from an expired worker, and a recovered job never does more total work than an uninterrupted one |
| GD-18 | Content Security Policy detail (A§12.1: `default-src 'self'`, no inline scripts) | `script-src 'self'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `object-src 'none'`; `frame-ancestors 'none'` ([Platform: request pipeline](./modules/01-platform.md#request-pipeline)) | Radix scroll locking and React Flow need inline styles; image export needs `data:`/`blob:`; scripts stay strict |
| GD-19 | When migrations run | Only as an explicit step (`node dist/core/migrate.js` / `pnpm db:migrate`), never on server start; `/readyz` reports pending migrations | T1 cutover must back up before migrating (A§4.7) |
| GD-20 | Release image identity | The image ID (`docker image inspect --format '{{.Id}}'`) is the release digest because it survives `docker save`/`load` onto a VPN host; the registry digest is recorded too when a registry is used | T1 may not reach a public registry |
| GD-21 | Which jobs are `demo`-tagged | Every job created by a `judge` session; team sessions cannot set the tag. The presenter logs in with the judge code | Gives judges' "try it" moments the protected demo reserve (A§15.2) without a client-settable flag |
| GD-22 | Where the confirmed requirement lives (A§7.6, §10.8 pin it but A§11.4 has no table) | Immutable `requirement_revisions` per project with `projects.requirement_rev`; `PUT /api/projects/:id/requirement`; jobs pin the revision; apply treats a changed revision like a changed head ([CONTRACTS.md](./CONTRACTS.md) §3.7, §5.4, §5.8) | Not part of the engine input hash (it changes gates, never numbers); gives G4, G5, the Architect lock and the reviewer cache key one source of truth |
| GD-23 | Toolchain bootstrap and JSON Schema generation (**recommendation, decided at the D1 freeze**) | Install the pinned pnpm explicitly (`npm install -g pnpm@<pinned>`) in local, CI and Docker; never assume Corepack. Prefer Zod 4 with native `z.toJSONSchema()`; if the leads do not approve it at the freeze, keep A§4.9's Zod 3 + `zod-to-json-schema` and verify it. Either way, pin `fastify-type-provider-zod` to the version its compatibility matrix lists, and prove the choice with the CI image smoke test | Node 25 and later no longer bundle Corepack, and `zod-to-json-schema` is deprecated. This is a deviation from A§4.9 only if approved; until then A§4.9 stands |
| GD-24 | Small numeric and retention defaults | Write-behind `coalesceFactor` 1.0. Zero-valued oracle comparisons use an absolute 1e-9. UTF-8 bytes + 16 per message + 64 estimates context for selection only. Enforce the 100,000-token input ceiling separately from the spending bound ([GD-32], [LLM: client specification](./modules/09-llm.md#llm-client-specification)). Redacted prompt records are kept 7 days. DNS queries are a listed cost exclusion unless `queriesPerMonth` is set | Make the assumptions visible to the user or reviewer |
| GD-25 | Where the seeds' sink rates come from | Appendix B's DSL lines omit the required sink rates that its "Fixture assumptions [A]" paragraph pins (payment 6,000/s in B.3 and 200/s in B.4 and B.6, hotel 20/s, webhook targets 100/s, SES 6,000/s in B.3 and 500/s in B.4). The seeds write exactly those values onto each sink with input origin `assumed` ([Knowledge: knowledge artefacts](./modules/06-knowledge.md#knowledge-artefacts)). Pattern presets supply only typed constants or required inputs ([CONTRACTS.md](./CONTRACTS.md) §3.6) | Every seed passes full validation, every such number is visible as "Assumed" and replaceable, and none is presented as a provider contract or invented by the guide |
| GD-26 | How a judge replays a team recording | The team **publishes** a recording for judges; a judge session replays it into its own project (for example a fresh sample copy), where the server re-verifies the recorded evidence and stores local copies under new IDs ([CONTRACTS.md](./CONTRACTS.md) §5.13). A judge-scoped demo project is the operational fallback | Project isolation is never relaxed and content matching never grants access, while delta links and certificates still resolve locally |
| GD-27 | Operating the organisers' price chart (A§5.15 fixes the design: chart first, AWS reference for gaps, chart IDs as tiers) | E4 transcribes the chart once into `catalog/data/pricing/organiser-chart-2026-12-18.tsv` and E1 checks every row against the original. A revised chart from the organisers becomes a new snapshot ID with regenerated goldens, never an edit. `tools/docs-gen` generates the reference price chart from the snapshot, and it is attached to the submission (RISKS-AND-DELIVERY §5). If the organisers answer O-13 differently from A§5.15's defaults (capacity per instance; latency as unloaded time including the hop), the change lands as an ARCHITECTURE erratum before any code changes | The organisers asked teams to use their chart and to attach a reference chart for anything else. A pinned, reviewed transcription keeps runs reproducible (R2.6) |
| GD-28 | B5 P0 slice (A§2.9) | E1 writes the six planted flaws, five clean references, runner and adjudication on D5 afternoon (E1-D5P-03, 1.5 h from E1-D5P-02's support allowance). The eight live review jobs plan **$0.40** on Opus 5.5 ([budget](./INTEGRATION-AND-TESTING.md#live-budget)). The deterministic part joins the release gate from `release-1` | Protect the probe slot and keep E1 independent of R1, G4 predicates and G5 data |
| GD-29 | How knowledge cards are written (A§10.4.3, D-27) | Every author follows the five-step process and the worked example. An AI assistant may draft candidate facts from allow-listed official pages only; the author rewrites each fact and the second reviewer reopens every URL. `load.ts` rejects other domains, `bookRefs` outside pattern cards and cards without `lastChecked` | Speeds up authoring (RK-3) without weakening provenance. Runtime retrieval stays structured, over reviewed cards: explicit links by trait, capability, pattern and variant, plus catalog-based card selection for Advisor concept questions (A§10.4.2) |
| GD-30 | Who second-reviews the cards, and when (A§10.4.3, errata 2026-12-19) | E2 reviews all of E3's pattern cards (D2–D4) and 4 of E4's P0-lite cards (D4). E1 reviews the other 7 P0-lite cards (D3), the rules, reference designs and checklist, and the traits, capabilities and profiles (D4). E3 reviews E1's component cards. Sources link to the section that states each fact. Pattern cards beyond the P0 minimum are P1, written only with E3-D4-04's leftover time. A card not approved by the D5 12:30 candidate commit is excluded and reported as a gap | E1 was down to about 95 seconds a card on D3, too little to open every source. E2 authors no knowledge and had an unused review slot. The review standard is unchanged (ROADMAP §2) |
| GD-31 | Route candidates from the gateway's 14-model list (A§2.2, errata 2026-12-19) | Defaults stay `Hack-C-haiku-5-5`, `Hack-C-sonnet-5-5` and `Hack-C-opus-5-5`, the highest-numbered listed aliases of their lines (the metadata can't establish age). Qualification tries, in order: fast `haiku-4-5-20251001`; design `opus-5-5`, `fable-5-2`; explain `haiku-5-5`, `sonnet-5`; critic `fable-5-2`, `opus-5`. Family comes from `/v1/model/info`, and a candidate without a sourced rate is "not qualified (rates)". Older versions serve only as extra fallbacks after passing the same bar | The list's `owned_by` and `created` are the same on every entry, and nothing suggests an older version fits a task better. Each alternative tests one concrete benefit: cost, quality, independence or a separate deployment |
| GD-32 | What authorises a paid call (A§10.2, O-14; errata 2026-12-19) | A confirmed bound is required: either confirmed rates with an organiser-confirmed billing bound (most billable input relative to request size, and the proxy's maximum attempts), reserved as attempts × ((request bytes + allowance) × input rate + output cap × output rate); or organiser-enforced hard caps per spending class (probe $1.00, non-demo $7.50, demo $1.50) with LiteLLM's reservation and fail-closed enforcement on. Otherwise the bytes formula is only an estimate and the call is held. The bound (allowance, maximum attempts, the models the proxy may answer with) or the hard caps are stored in `rates.json` (CONTRACTS `RatesCard`), and T1 readiness needs them, not just rates. Every billable proxy attempt counts: a retried or rerouted call settles unknown at its full reservation, and an omitted attempt-count header is never read as 0 unless the organisers confirm it (`proxyHeaders`). Without a call ID, the key enters a serialised mode shared by every process (`gateway_keys`): each paid call holds the key's advisory lock and records its starting and ending spend. A change settles a call only while every earlier call on that key is resolved, because a delayed charge lands in a later window; otherwise it stays unknown until authoritative reconciliation. Every probed or routed model needs a sourced rate, even under hard caps. A settled cost above its reservation, or more attempts than confirmed, holds paid calls (`E_BOUND_EXCEEDED`) | Confirmed prices alone don't bound billable tokens, and LiteLLM's default budget hold is not a hard ceiling. The final response's cost covers only the attempt that answered. With the listed 1,000,000-token windows, the documented-window bound would exceed the probe cap on its own |
| GD-33 | What a proposal-bound job pins (A§10.5, §10.9; errata 2026-12-19) | A checked proposal is stored with its check run and effective policy before G10 or R1 is scheduled: pipelines pass a `ProposalRecord`, and the store checks the run and computes the digest with the single `policyDigest()`. A proposal-bound job's claim checks that digest and never rebuilds the policy; replay stores the recorded policy with the project's own revision. A `continue` job inherits every pin of the search it resumes, including the proposal, and runs under the policy stored with the search scope. Every job naming a `proposalId` (review, alternatives, Architect `from_proposal`) pins that stored policy and requirement revision. Findings carry their target and are listed by `versionId` or `proposalId`; a proposal's finding is fixable only after Apply | The project's requirement can change while a draft is open, and a review must judge the proposal against the policy its checks used. A Fix needs a saved version to improve |
| GD-34 | Computed versus persisted findings (CONTRACTS §3.7; errata 2026-12-19) | `checklist()`, the preview worker and R1 produce `ComputedFinding`s: no ID, status or target. The server attaches the target (the job's proposal or version, or the saved version for G5) when it stores them, and only persisted `Finding`s are listed, dismissed or fixed. Replay evidence carries computed findings and stores them with the replay job's target | Findings exist before any version or proposal does (unsaved edits, drafts in progress), and a pipeline must not be able to file a finding against the wrong subject |
| GD-35 | Identity defaults (D-31) | Passwords 10–128 code points, hashed with scrypt (N = 2¹⁷, r = 8, p = 1); sessions 12 h, revoked at sign-out, removal or a role change; sign-up open on `local`, and on `preview` and `crest` only with an invitation or the team code; invitations single-use for 7 days; limits per user and workspace (GD-16 per user; AI jobs 10 per 10 minutes per user and 30 per workspace) | No new dependency or environment variable, and the public preview stays closed to strangers |
| GD-36 | Collaboration and onboarding defaults (D-32, D-33) | Shared-document store debounced 2 s (10 s at most), one version per store that changed the document; cursor updates at most every 50 ms; presence ≤ 2 KB; messages ≤ 1 MB; up to 50 people per project; a five-step tour (six with presence) and an eight-item checklist; time to a first verified result under 3 minutes (T-27) | Visible numbers the tests can assert |
