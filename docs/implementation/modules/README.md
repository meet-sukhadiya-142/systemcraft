# Modules · how the implementation is organised

> The implementation is split into **18 modules**. Each module is a self-contained part of the product with its own requirements, design, implementation plan, tests and production-readiness checklist. Work inside a module is broken into small **slices**; one slice is one pull request. Modules depend on each other only through the frozen contracts and their committed fixtures, so a module can be built before the modules it depends on are finished.
>
> Start here, then open the module you are building. Shared types, routes, tables and error codes are in [CONTRACTS.md](../CONTRACTS.md); scope is in [ARCHITECTURE §14.5](../../ARCHITECTURE.md#delivery-scope).

## 1. How every module guide is written

Every guide follows the same order, matching the software development life cycle: requirements first, then design, then implementation, testing and release.

| Section | What it answers |
|---|---|
| **1. Requirements** | What the module is for, what is in and out of scope, the functional requirements (`<CODE>-FR-nn`, each with a priority and a source), non-functional requirements (`<CODE>-NFR-nn`), the configuration it reads, the acceptance criteria and its dependencies |
| **2. Design** | Key terms, data, routes, algorithms, flows and code layout |
| **3. Implementation plan** | Working rules, the **increments** (ordered steps that each end with something working), and the **slices** (Goal · Needs · Build · Rules · Edge cases · Tests · Done when) |
| **4. Testing** | The test layers and thresholds the module owns or shares |
| **5. Production readiness** | What must be true before the module ships |
| **6. Proposals for review** | Improvement ideas that would change behaviour; not decisions until accepted |

**Priorities.** **Must** = required for the core hackathon release. **Should** = core release if time allows. **Later** = the extended release after the hackathon ([platform architecture](../../PLATFORM-ARCHITECTURE.md)).

**Configuration.** Every tunable value is an environment variable, a platform setting or a workspace setting with a default and bounds, listed in each module's section 1.5. Values the brief fixes (health bands 70% / 95%, the eight basic components) are code constants. No secret, URL or host mapping is ever hard-coded or committed.

## 2. Module map

Modules are numbered in **build order**: each module comes after the modules it builds on. The numbers set the reading and build order, not a waiting order: every module can start against contracts and fixtures ([§3](#3-how-modules-depend-on-each-other)).

| # | Module | Code | Area | Release | Builds on | What it covers |
|---|---|---|---|---|---|---|
| 01 | [Platform and operations](./01-platform-and-operations.md) | PLT, OPS | Foundation | Core and extended | — | Monorepo, CI, server kernel, database, compute pool, configuration, Docker on the Crest VM, release promotion; later worker role, fair dispatch, metrics, backups |
| 02 | [Component catalog and pricing](./02-component-catalog-and-pricing.md) | CAT | Modelling | Core | 01 | Components, tiers, capacity and latency registries, the price snapshot, `PricingProvider`, edge rules, reference pages |
| 03 | [Calculation engine](./03-calculation-engine.md) | ENG | Modelling | Core | 02 | `evaluate`: validation, load propagation, capacity, latency, queues, cost, "Breaks at", verdict, derivations |
| 04 | [Canvas editor and projects](./04-canvas-editor-and-projects.md) | EDT | Workspace | Core | 01, 02 | App shell, canvas, palette, inspector, workload bar, store and undo, projects, versions, export and import |
| 05 | [Results and explanations](./05-results-and-explanations.md) | RES | Workspace | Core | 03, 04 | Preview worker, health visuals, cost and latency panels, peak timeline, "Explain this number", reference page |
| 06 | [Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | IAM, ACC | Foundation | Core and extended | 01, 04 | Sign-in, sessions, workspaces (tenants), roles, invitations, tenant isolation, limits; later password recovery, email verification, account deletion |
| 07 | [Settings and administration](./07-settings-and-administration.md) | ADM | Platform | Core and extended | 01, 06, 08 | Platform and workspace settings with bounds, feature availability, model routing, usage limits, the platform administrator |
| 08 | [Jobs, events and tracing](./08-jobs-events-and-tracing.md) | JOB | Foundation | Core | 01 | Job runner, server-sent events, traces, budget ledger, replay recordings, trace views |
| 09 | [AI gateway and providers](./09-ai-gateway-and-providers.md) | LLM, KEY | Intelligence | Core and extended | 01, 08 | `LLMClient` over any OpenAI-compatible endpoint (Crest gateway or OpenAI) by configuration only, spend control, fixtures, live trials; later workspace provider keys |
| 10 | [Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | KNW | Intelligence | Core | 02, 03 | Reviewed cards, traits, rules, predicates, retrieval, G4 coverage, G5 checklist, reference systems |
| 11 | [AI draft and Advisor](./11-ai-draft-and-advisor.md) | AIA | Intelligence | Core | 03, 08, 09, 10 | Requirement extraction, topology drafts with repair, layout, issued claims and the renderer, the Advisor, their panels |
| 12 | [Scenarios and optimisation](./12-scenarios-and-optimisation.md) | SCN | Modelling | Core | 03, 10 | Surge, scaling, swaps, compare and rank, failure tests and N+1, sizer, enumerator, certificates, their screens |
| 13 | [AI decisions and approaches](./13-ai-decisions-and-approaches.md) | AID, APR | Intelligence | Core and extended | 08, 11, 12 | Decision report, AI Architect, reviewer R1; later approach sets and the trade-off matrix |
| 14 | [Requirements and design review](./14-requirements-and-design-review.md) | REQ | Platform | Extended | 04, 06, 11 | Requirement documents, clarifying questions, review requests, threads, approvals |
| 15 | [Onboarding and templates](./15-onboarding-and-templates.md) | ONB | Workspace | Core and extended | 04, 06, 11, 12 | Start screen, samples and templates, welcome, guided tour, judge quick start |
| 16 | [Real-time collaboration](./16-real-time-collaboration.md) | COL | Workspace | Core and extended | 04, 06 | Several people editing one diagram live: shared document, presence, per-user undo; later offline edits, follow mode and comments |
| 17 | [Community sharing](./17-community-sharing.md) | CMY | Platform | Extended | 04, 06, 07 | Publishing verified designs as immutable posts, browsing, copying, moderation |
| 18 | [Evaluation and release](./18-evaluation-and-release.md) | EVR | Quality | Core | All | Oracle and golden cases, eval harness and release gates, judge path, rehearsals, eval report, submission |

**Merged modules.** Platform absorbed the former *Scale and operations* guide; Accounts absorbed *Identity* and *Accounts and recovery*; the AI gateway absorbed *LLM gateway* and *AI provider keys*; AI decisions absorbed *Architecture approaches*. Slice IDs keep their original prefixes (for example `IAM-03` and `ACC-02` both live in module 06), so existing slice links keep working.

**Hackathon scope.** The 2026-12-21 scope decision in [ARCHITECTURE §0](../../ARCHITECTURE.md) and [§14.5](../../ARCHITECTURE.md#delivery-scope) makes multi-tenancy (D-31), real-time collaboration (D-32) and guided onboarding (D-33) **Must** items, so modules 06, 15 and 16 are part of the core release. Comments and offline editing (module 16) and community publishing, public links and the public gallery (module 17) are **Won't** for the hackathon, so they are priority Later.

## 3. How modules depend on each other

Only through these seams. Each has a committed fixture, so a consumer starts immediately and switches to the real producer when it lands on `main`. The full producer-to-consumer matrix is in [INTEGRATION-AND-TESTING.md](../INTEGRATION-AND-TESTING.md) §1.

| Seam | Producer | Consumers | Contract | Stand-in until the producer exists |
|---|---|---|---|---|
| Graph document, IDs, errors, `edgeId()` | 01 Platform (`core/domain`) | Every module | CONTRACTS §2–§4 | `core/domain/fixtures/doc.i1.json` |
| `Bundles`, `PricingProvider`, edge rules, catalog routes | 02 Catalog | Engine, Scenarios, Knowledge, Results, Editor | §3.2, §5.3 | The labelled stub catalog; `core/domain/fixtures/api/catalog.json` |
| `evaluate`, results, runs and derivations | 03 Engine | Results, Scenarios, Knowledge, AI modules, Jobs | §3.3, §5.6, §8 | `core/domain/fixtures/engine-result.i1.json` |
| Preview worker | 05 Results | Editor, Scenarios | §7 | `core/domain/fixtures/api/preview-bundle.json` and the I1 result |
| Projects, versions, apply rules, import | 04 Editor | Every module that pins a version | §5.4, §5.5, §5.11 | `core/domain/fixtures/api/*.json` |
| Request context, workspaces and roles | 06 Accounts | Every server module; Editor, Collaboration, Onboarding | CONTRACTS §11 | Access-code sessions mapped to the Team and Judges workspaces; `core/domain/fixtures/api/me.*.json` |
| Effective settings, feature availability, usage checks | 07 Settings | Every server module | CONTRACTS §12 | Code defaults: the resolver returns today's values |
| Jobs, server-sent events, `PipelineDeps`, ledger and span ports | 08 Jobs | AI modules, Scenarios, web | §5.8, §6, §8 | A scripted event stream; in-memory ports |
| `LLMClient` | 09 AI gateway | AI draft and Advisor, AI decisions | §8 | The fixture transport |
| Knowledge, `PolicyContext`, G4, G5 | 10 Knowledge | Scenarios, AI modules, Results | §3.6, §8 | Fixture facts for the five reference systems; a stub `evaluatePredicate` returning `pass` |
| Pipelines and rendered answers | 11 AI draft, 13 AI decisions | Jobs, web panels | §3.7, §8 | `ai/fixtures/**`; static `RenderedAnswer` fixtures |
| Scenario functions and routes | 12 Scenarios | AI modules, web screens | §3.4, §5.7 | `scenario-computation.surge.i1.json`, `scenario-set.surge.i1.json` |
| Sizer, enumerator, certificates | 12 Scenarios | AI modules, seeds | §3.5, §8 | A stub sizer returning catalog defaults as `asBuilt`; a scripted search event stream |
| Requirement documents, questions, approvals | 14 Requirements | AI draft, AI decisions, Editor, Community | CONTRACTS §12 | `core/domain/fixtures/api/requirements.*.json`, `questions.*.json` |
| Onboarding state and templates | 15 Onboarding | Editor (start screen), Accounts (screens) | CONTRACTS §11 | `core/domain/fixtures/api/onboarding.*.json` |
| Shared document and presence | 16 Collaboration | Editor (store), Results (preview), Jobs (apply) | CONTRACTS §11 | The single-user document writer |
| Goldens, B4 and B10 fixtures | 18 Evaluation | Engine, Scenarios | `tools/eval` | Unit tests on the ARCHITECTURE §8.12 and §9.8.1 hand checks |

## 4. Working rules

### 4.1 Slices and pull requests

- **A slice is the unit of work and review:** one module, one outcome, with its tests and the documentation it changes. Slice IDs are `<CODE>-<nn>`, for example `ENG-08`.
- **One pull request per slice.** Aim for under 400 changed lines, not counting generated files, fixtures and the lockfile. Split anything larger into a stack inside the module: contract, then service, then screen.
- **Title** (it becomes the squash commit): `type(<module>): <slice ID> <outcome>`, for example `feat(engine): ENG-08 queue and stream fluid model`. The scope is the module's short name (`platform`, `catalog`, `engine`, `editor`, `results`, `accounts`, `settings`, `jobs`, `ai-gateway`, `knowledge`, `ai-draft`, `scenarios`, `ai-decisions`, `requirements`, `onboarding`, `collab`, `community`, `evaluation`).
- **Stay inside the module.** A pull request changes only its module's paths ([§5](#ownership-by-path)), plus generated files, the module's documentation and at most one registration line in a composition root ([§4.5](#45-shared-files-and-composition-roots)). Anything else is a slice for the other module, or a contract pull request.

### 4.2 Branches and merging

- Branch from `main` as `<module>/<slice-id>-<slug>`, for example `engine/eng-08-queue-fluid`, and keep it short-lived. Update it with `git rebase origin/main`; push a rebased branch with `git push --force-with-lease`, never `--force`.
- **Squash and merge** as soon as CI is green and the review is approved; `main` gets one commit per slice.
- **`main` is always deployable.** A red `main` is fixed before new work: revert the offending pull request, then fix forward.
- **Stacks stay inside one module.** Never stack across modules: use the contract and its fixture instead.
- Release tags: `rc-0`, `rc-1` and `release-1`.

### 4.3 Contracts and contract PRs

- Every cross-module shape lives in `core/domain` ([CONTRACTS.md](../CONTRACTS.md) §1). A change is its own small **contract pull request**: the Zod schemas, the fixtures, the CONTRACTS.md section, ARCHITECTURE §11 when an `[A§11.1]` type changes, and a minor (additive) or major (breaking) version bump. Label it `contract-change`; it needs a review from every affected module.
- A contract pull request merges before the implementations that need it and never carries the implementation. One exception: a migration pull request updates the CONTRACTS §9 DDL together with the migration, because contract check 13 compares the two; a new table also raises `TABLE_COUNT` in `database/test/schema-contract.test.ts`.
- Prefer additive changes, such as an optional field or a new route. After the contract freeze for a release, breaking changes are allowed only to fix a release-blocking defect.

### 4.4 Fixtures first: never wait

- Every consumer starts against the producer's committed fixture ([§3](#3-how-modules-depend-on-each-other)) and switches with a small wire-up change when the real producer lands on `main`.
- If no fixture covers what you need, write it in a contract pull request; the producer's implementation must then match it. Never build around a gap in another module's code.
- Fixture data is labelled as fixture data in the UI and never counts as evidence.

### 4.5 Shared files and composition roots

- **Server:** each module is one Fastify plugin, exported by `backend/src/modules/<module>/index.ts` and registered in `backend/src/modules/index.ts`, one line per module in request-pipeline order. Other modules import only that `index.ts`.
- **Database:** one schema file per module in `database/src/schema/<module>.ts`, re-exported by `database/src/schema/index.ts`; one migration per pull request in `database/migrations/`, rebased just before merging ([PLT-08](./01-platform-and-operations.md#plt-08)).
- **Web:** each feature exports its routes and public components from `frontend/src/features/<module>/index.ts`; `frontend/src/app/routes.tsx` composes them, one line per module. Shared primitives live in `frontend/src/shared/ui/`; `shared/` never imports a feature.
- `core/domain/src/index.ts`, `errors.ts` and `ids.ts` change only in contract pull requests.
- The folder layout and the rules that enforce it are in [REPO §1](../REPO-AND-STANDARDS.md#1-monorepo-layout).
- `AGENTS.md`, the module guide and any affected document change in the pull request whose behaviour they describe.

### 4.6 Reviews

- One approval per pull request. Engine and scenario slices are also checked against the independent oracle ([18 Evaluation](./18-evaluation-and-release.md)). A change inside another module's paths also needs a review from that module.
- The reviewer checks that the change stays inside the module, names the contract and fixture it used, has tests named after the case or threshold they prove, adds no secret and updates the documents it affects.

### 4.7 Definition of done for a slice

- Merged to `main` with CI green, with tests for the behaviour it adds.
- Its "Done when" condition passes on the preview (on the Crest host once the release is promoted there).
- Anything left out is a new slice in the same module guide, not a hidden follow-up.

<a id="ownership-by-path"></a>
## 5. Code paths by module

`.github/CODEOWNERS` encodes this table. The last matching pattern wins, so specific paths come after general ones.

| Path | Module |
|---|---|
| Root configuration, `.github/`, `infra/`; `backend/` by default, with `backend/src/main.ts`, `backend/src/core/` and `backend/src/modules/index.ts`; `database/` by default, with `database/src/{client.ts, migrate.ts, migrator.ts}`, `database/src/schema/index.ts`, `database/migrations/`, `database/init/` and `database/test/`; `backend/src/modules/ops/`, `backend/src/modules/jobs/dispatch/`, `tests/load/`, `infra/backup/` | 01 Platform and operations |
| `core/domain/` | 01 Platform (stewardship); every module reviews its own schemas |
| `core/catalog/`, `tools/pricing-snapshot/`, `tools/docs-gen/`, `backend/src/modules/catalog/` | 02 Catalog |
| `core/engine/`, `tests/e2e/cross-runtime.spec.ts`, `backend/src/modules/engine/`, `database/src/schema/engine.ts` | 03 Engine |
| `frontend/` by default, with `frontend/src/app/` and `frontend/src/shared/`; `frontend/src/features/editor/`, `backend/src/modules/editor/`, `database/src/schema/editor.ts`; `tests/e2e/` by default | 04 Editor |
| `frontend/src/workers/`, `frontend/src/features/results/` | 05 Results |
| `backend/src/modules/identity/`, `backend/src/modules/accounts/`, `database/src/tenant.ts`, `database/src/schema/identity.ts`, `database/src/schema/tenancy.ts` (the `workspaces` table, split out so `editor.ts` and `identity.ts` can both reference it), `database/src/schema/accounts.ts`, `backend/test/isolation/`, `frontend/src/features/identity/`, `frontend/src/features/accounts/`, `frontend/src/features/auth/` | 06 Accounts |
| `backend/src/modules/admin/`, `frontend/src/features/admin/`, `database/src/schema/admin.ts`, `tools/admin/` | 07 Settings |
| `backend/src/modules/jobs/`, `database/src/schema/jobs.ts`, `frontend/src/features/jobs/` | 08 Jobs |
| `ai/llm/` (including `ai/llm/src/limiter/` and `ai/llm/src/credentials/`), `ai/fixtures/`, `tools/probe/`, `backend/src/modules/ai-provider/`, `frontend/src/features/ai-provider/`, `database/src/schema/ai-provider.ts` | 09 AI gateway |
| `core/knowledge/`, `core/quality/src/{g4, g5}/`, `backend/src/modules/knowledge/`, `database/src/schema/knowledge.ts` | 10 Knowledge |
| `ai/pipelines/`, `core/quality/src/{g0, g6, g7}/`, `frontend/src/features/ai/` | 11 AI draft |
| `core/scenarios/`, `core/optimizer/`, `backend/src/modules/scenarios/`, `database/src/schema/scenarios.ts`, `frontend/src/features/scenarios/` | 12 Scenarios |
| `core/quality/src/g8/`, `backend/src/modules/approaches/`, `frontend/src/features/approaches/`, `database/src/schema/approaches.ts`, `ai/pipelines/src/pipelines/approaches.ts`, `core/scenarios/src/approach-matrix.ts` | 13 AI decisions |
| `backend/src/modules/requirements/`, `frontend/src/features/requirements/`, `database/src/schema/requirements.ts` | 14 Requirements |
| `frontend/src/features/onboarding/`, `backend/src/modules/onboarding/`, `database/seed/`, `database/src/schema/onboarding.ts` | 15 Onboarding |
| `core/collab/`, `backend/src/modules/collab/`, `database/src/schema/collab.ts`, `frontend/src/features/collab/` | 16 Collaboration |
| `backend/src/modules/community/`, `frontend/src/features/community/`, `database/src/schema/community.ts` | 17 Community |
| `tools/eval/`, `tests/e2e/judge-path*.spec.ts`, `tests/e2e/perf/` | 18 Evaluation |
| `docs/` | The module whose behaviour the document describes |

<a id="6-id-index"></a>
<a id="7-moving-from-the-day-1-line"></a>
## 6. Retired plans

The per-developer task IDs (for example `E1-D2-01`) and the plan to merge the earlier Day 1 branches are retired. No code has been written yet: all work starts from `main` and follows the module guides.
