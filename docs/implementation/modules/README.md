# Modules · how the implementation is organised

> The implementation plan is split into **modules**: self-contained parts of the product, each with one owner, a clear scope, its interfaces and a backlog of small **slices**. A slice is one pull request against `main`. Modules depend on each other only through the frozen contracts and their committed fixtures, so nobody waits for another person's unfinished task, and every pull request stays small and about one thing. This replaces the four per-developer guides, the per-developer daily task lists and the shared line of day branches.
>
> Start here, then open your module's guide. The schedule and checkpoints are in the [roadmap](../ROADMAP.md); shared types and routes in [CONTRACTS.md](../CONTRACTS.md); scope in [A§14.5](../../ARCHITECTURE.md#delivery-scope).

## 1. Why modules

| Per-developer guides (before) | Modules (now) |
|---|---|
| Work was grouped by person and day (`E1-D2-01`), so one feature, such as scenarios, was spread across four guides | Work is grouped by product module: a feature's logic, routes and screens are listed together in one guide |
| A consumer waited for a producer's task, then rebased onto a shared line of everyone's commits | A consumer builds against the contract and its committed fixture, and switches to the real producer once it is on `main` |
| One pull request a day carried every developer's commits | One pull request per slice, one module per pull request, small enough to review in one sitting |

E1–E4 are still the people. Each module has one **owner**, accountable for its design and reviews. Each slice names an **assignee**, who may be someone else: for example E2 builds most screens, and E4 builds most server routes.

## 2. Module map

Modules are numbered in **implementation order**: foundation first, then each module after the modules it builds on. Each owner's modules are also numbered in the order that owner works on them in the [roadmap](../ROADMAP.md). The guides use the same numbers (`01-platform.md` … `22-provider-keys.md`). Modules 01–15 are the hackathon plan. **Modules 16–22 are proposed for platform milestone M1, after the hackathon** ([platform architecture](../../PLATFORM-ARCHITECTURE.md), D-34–D-44), and nothing in them is scheduled before `release-1`.

| # | Module | Code | Owner | Area | Builds on | What it covers |
|---|---|---|---|---|---|---|
| 01 | [Platform and delivery](./01-platform.md) | PLT | E4 | Foundation | — | Monorepo, CI, server kernel, database plumbing, compute pool, environments, promotion to T1 |
| 02 | [Catalog and pricing](./02-catalog.md) | CAT | E4 | Modelling | 01 | Components, tiers, registries, price snapshot, `PricingProvider`, edge rules, reference pages |
| 03 | [Engine](./03-engine.md) | ENG | E1 | Modelling | 02 | `evaluate`, validation, propagation, capacity, latency, cost, verdict, derivations, canonical runs |
| 04 | [Editor and projects](./04-editor.md) | EDT | E2 | Workspace | 01, 02 | Shell, canvas, palette, inspector, store and undo, workload bar, projects, versions, export and import |
| 05 | [Results and explanations](./05-results.md) | RES | E2 | Workspace | 03, 04 | Preview worker, health visuals, cost and latency panels, peak timeline, run inspector, reference page |
| 06 | [Knowledge and policy](./06-knowledge.md) | KNW | E4 | Intelligence | 02, 03 | Cards, traits, rules, predicates, `PolicyContext`, retrieval, G4 coverage, G5 checklist, reference systems |
| 07 | [Identity and tenancy](./07-identity.md) | IAM | E4 | Foundation | 01, 04 | Accounts, sessions, workspaces (tenants), roles, invitations, tenant isolation, per-tenant limits |
| 08 | [Jobs, events and traces](./08-jobs.md) | JOB | E4 | Foundation | 01 | Job runner, SSE, tracing, budget ledger storage, read models, replay recordings, trace views |
| 09 | [LLM gateway and live AI](./09-llm.md) | LLM | E3 | Intelligence | 01, 08 | `LLMClient`, budget reservations, transports, rates and routes, probe, live trials, recordings |
| 10 | [AI draft and Advisor](./10-ai-assistant.md) | AIA | E3 | Intelligence | 03, 06, 08, 09; 11's sizer through a stub | Extraction (G0), topology, repair, layout, claims and renderer (G6, G7), draft and Advisor with panels |
| 11 | [Scenarios and optimisation](./11-scenarios.md) | SCN | E1 | Modelling | 03, 06 | Surge, scaling, swaps, compare and rank, failure tests, sizer, enumerator, certificates, their screens |
| 12 | [Real-time collaboration](./12-collaboration.md) | COL | E2 | Workspace | 04, 07 | Several people editing one diagram live: shared document, sync server, presence, per-user undo |
| 13 | [AI decisions](./13-ai-decisions.md) | AID | E3 | Intelligence | 08, 10, 11 | Decision report (G8), AI Architect with the enumerator, reviewer R1, with panels |
| 14 | [Onboarding](./14-onboarding.md) | ONB | E2 | Workspace | 04, 07, 10, 11 | Welcome and workspace set-up, start screen and templates, guided tour, checklist, judge quick start |
| 15 | [Evaluation and release](./15-evaluation.md) | EVR | E4 | Quality | All of them | Oracle and goldens, B-sets, eval harness and release gates, judge path, rehearsals, report, submission |
| 16 | [Administration and configuration](./16-administration.md) | ADM | E4 | Platform (M1) | 01, 07, 08 | Settings and their resolver, feature availability, model routing, usage limits and metering, the platform administrator and workspace lifecycle |
| 17 | [Accounts and recovery](./17-accounts.md) | ACC | E4 | Platform (M1) | 07, 16 | Email port, password recovery, email verification, profile, password and email changes, account deletion and export |
| 18 | [Scale and operations](./18-operations.md) | OPS | E4 | Platform (M1) | 01, 08, 16 | Worker role, fair dispatch, admission control, provider limiter, metrics and alerts, load tests, backups and migration safety |
| 19 | [Requirements and design review](./19-requirements.md) | REQ | E2 | Platform (M1) | 04, 07, 10, 16 | Requirement documents and owners, clarifying questions, review requests, discussion threads, approvals |
| 20 | [Architecture approaches and optimisation](./20-approaches.md) | APR | E3 | Platform (M1) | 03, 06, 08, 10, 11, 13, 18, 19 | Approach sets from distinct pattern sets, the deterministic trade-off matrix, optimising shared designs, lineage |
| 21 | [Community posts](./21-community.md) | CMY | E2 | Platform (M1) | 04, 16, 17, 20 | Publishing verified designs as immutable posts, browsing, copying, reports and moderation |
| 22 | [AI provider keys](./22-provider-keys.md) | KEY | E3 | Platform (M1) | 07, 08, 09, 16, 18 | A workspace's own AI provider, entered in the UI as an endpoint and key for the Crest gateway or OpenAI: endpoint rules, the key check, encrypted storage, the active provider, per-job key selection, spend and limits |

The numbers set the reading and build order, **not a waiting order**. Every module starts on its roadmap day against contracts and fixtures ([§3](#3-how-modules-depend-on-each-other)). Branches, commit scopes and code folders use the module name without the number, for example `engine/eng-08-queue-fluid` and `feat(engine): …`.

## 3. How modules depend on each other

Only through these seams. Each has a committed fixture, so the consumer starts on day one and switches to the real producer when it lands on `main`. The full producer-to-consumer matrix, with checkpoint IDs, is in [INTEGRATION-AND-TESTING.md](../INTEGRATION-AND-TESTING.md) §1.

| Seam | Producer | Consumers | Contract | Until the producer is on `main` |
|---|---|---|---|---|
| Graph document, IDs, errors, `edgeId()` | Platform (steward of `core/domain`) | Every module | CONTRACTS §2–§4 | `core/domain/fixtures/doc.i1.json` |
| `Bundles`, `PricingProvider`, edge rules, catalog routes | Catalog | Engine, Scenarios, Knowledge, Results, Editor | §3.2, §5.3 | The labelled Day 1 stub catalog; `core/domain/fixtures/api/catalog.json` |
| `evaluate`, results, runs and derivations | Engine | Results, Scenarios, Knowledge, AI assistant, AI decisions, Jobs | §3.3, §5.6, §8 | `core/domain/fixtures/engine-result.i1.json` |
| Preview worker | Results | Editor, Scenarios | §7 | `core/domain/fixtures/api/preview-bundle.json` and the I1 result |
| Projects, versions, apply rules, import | Editor | Every module that pins a version | §5.4, §5.5, §5.11 | `core/domain/fixtures/api/*.json` |
| Scenario functions and routes | Scenarios | AI assistant, AI decisions, web screens | §3.4, §5.7 | `scenario-computation.surge.i1.json`, `scenario-set.surge.i1.json` |
| Sizer, enumerator, certificates | Scenarios | AI assistant, AI decisions, seeds | §3.5, §8 | A stub sizer returning catalog defaults as `asBuilt`; a scripted search event stream |
| Knowledge, `PolicyContext`, G4, G5 | Knowledge | Scenarios, AI assistant, AI decisions, Results | §3.6, §8 | Fixture facts for the five reference systems; a stub `evaluatePredicate` returning `pass` |
| `LLMClient` | LLM | AI assistant, AI decisions | §8 | The fixture transport |
| Jobs, SSE, `PipelineDeps`, ledger and span ports | Jobs | AI assistant, AI decisions, Scenarios, web | §5.8, §6, §8 | A scripted SSE stream; in-memory ports |
| Pipelines and rendered answers | AI assistant, AI decisions | Jobs, web panels | §3.7, §8 | `ai/fixtures/**`; static `RenderedAnswer` fixtures |
| Goldens, B4 and B10 fixtures | Evaluation | Engine, Scenarios | `tools/eval` | Unit tests on the A§8.12 and A§9.8.1 hand checks |
| Request context, workspaces and roles | Identity | Every server module; Editor, Collaboration, Onboarding | [CONTRACTS §11](../CONTRACTS.md#11-planned-contracts-identity-tenancy-collaboration-and-onboarding) | Access-code sessions mapped to the Team and Judges workspaces; `core/domain/fixtures/api/me.*.json` |
| Shared document and presence | Collaboration | Editor (store), Results (preview), Jobs (apply) | CONTRACTS §11 | The single-user document writer the store has today |
| Onboarding state and templates | Onboarding | Editor (start screen), Identity (screens) | CONTRACTS §11 | `core/domain/fixtures/api/onboarding.*.json` |
| Effective settings, feature flags, usage checks (M1) | Administration | Every server module | [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) | Code defaults: the resolver returns today's values |
| Admission control, fair dispatch, provider limiter (M1) | Operations | Jobs, LLM, Approaches | CONTRACTS §12 | Today's per-process limits |
| Requirement documents, questions, approvals (M1) | Requirements | AI assistant, Approaches, Editor (history), Community | CONTRACTS §12 | `core/domain/fixtures/api/requirements.*.json`, `questions.*.json` |
| Approach sets and the trade-off matrix (M1) | Approaches | Requirements (reviews), Community (headline), web screens | CONTRACTS §12 | `core/domain/fixtures/api/approach-set.*.json` |
| The key each AI job uses (M1) | Provider keys | Jobs (admission), LLM (call path), AI entry points | CONTRACTS §12 | Every job uses the platform key; `core/domain/fixtures/api/ai-provider.*.json` |

## 4. Working rules

### 4.1 Slices and pull requests

- **A slice is the unit of work and review:** one module, one outcome, with its tests and the documentation it changes. Slice IDs are `<CODE>-<nn>`, for example `ENG-08`. The old task IDs (`E1-D2-01`) stay valid as aliases ([§6](#6-id-index)) and as anchors in the guides.
- **One pull request per slice.** Aim for under 400 changed lines, not counting generated artefacts, fixtures and the lockfile. Split anything larger into a stack inside the module: contract, then service, then screen.
- **Title** (it becomes the squash commit): `type(<module>): <slice ID> <outcome>`, for example `feat(engine): ENG-08 queue and stream fluid model`. The scope is the module name, which is the guide's file name without its number (`engine`, `scenarios`, `editor`, …). A title and an optional body, with no `Co-authored-by` or other trailers.
- **Stay inside the module.** A pull request changes only its module's paths ([§5](#ownership-by-path)), plus generated artefacts, the module's documentation and at most one registration line in a composition root ([§4.5](#45-shared-files-and-composition-roots)). Anything else is a slice for the other module, or a contract PR.
- **Status.** The slice's row in its module guide moves from `planned` to `done` in the pull request that completes it.

### 4.2 Branches and merging

- Branch from `main` as `<module>/<slice-id>-<slug>`, for example `engine/eng-08-queue-fluid`, and keep it under a day. Bring it up to date with `git rebase origin/main`; push a rebased branch with `git push --force-with-lease`, never `--force`.
- **Squash and merge** as soon as CI is green and the review is approved. There are no merge windows and no daily mega-merge, and `main` gets one commit per slice. The only exception is the one-time landing of the Day 1 line ([§7](#7-moving-from-the-day-1-line)).
- **`main` is always deployable.** A red `main` is fixed before new work: revert the offending pull request, then fix forward in a new one.
- **Stacks stay inside one module.** Base the second pull request on the first branch; GitHub retargets it to `main` when the first merges. Never stack across modules: use the contract and its fixture instead.
- Tags: `day-<n>` on the `main` commit the 18:00 checkpoint passed on; `rc-0`, `rc-1` and `release-1` as in the [roadmap](../ROADMAP.md). Nothing merges between the D5 12:30 candidate cut-off and the 14:00 `rc-1` tag.

### 4.3 Contracts and contract PRs

- Every cross-module shape lives in `core/domain` ([CONTRACTS.md](../CONTRACTS.md) §1). A change is its own small **contract PR**: the Zod schemas, the fixtures, the CONTRACTS.md section, A§11 when an `[A§11.1]` type changes, and a minor (additive) or major (breaking) version bump. Label it `contract-change`; it needs the owner of every affected module.
- A contract PR merges before the implementations that need it, ideally within hours, and never carries the implementation. The one exception: a migration PR updates the CONTRACTS §9 DDL together with the migration, because contract check 13 compares the two; a new table also raises `TABLE_COUNT` in `database/test/schema-contract.test.ts`.
- Prefer additive changes, such as an optional field or a new route. Breaking changes are not allowed after D4 18:00 except to fix a P0 defect.

### 4.4 Fixtures first: never wait

- Every consumer starts against the producer's committed fixture ([§3](#3-how-modules-depend-on-each-other)) and switches with a small wire-up change when the real producer lands on `main`.
- If no fixture covers what you need, write it in a contract PR and ask the producer to review it; the producer's implementation must then match it. Do not build around a gap in another module's code: ask its owner for a slice.
- Fixture data is labelled as fixture data in the UI and never counts as evidence.

### 4.5 Shared files and composition roots

- **Server:** each module is one Fastify plugin, exported by `backend/src/modules/<module>/index.ts` and registered in `backend/src/modules/index.ts`, one line per module in request-pipeline order. Other modules import only that `index.ts`, never a file inside the folder.
- **Database:** one schema file per module in `database/src/schema/<module>.ts`, re-exported by `database/src/schema/index.ts`; one migration per pull request in `database/migrations/`, rebased just before merging ([PLT-08](./01-platform.md#plt-08)).
- **Web:** each feature exports its routes and public components from `frontend/src/features/<module>/index.ts`, and `frontend/src/app/routes.tsx` composes them, one line per module. Shared primitives live in `frontend/src/shared/ui/`, owned by Editor; any module may add one, with E2 reviewing. `shared/` never imports a feature.
- `core/domain/src/index.ts`, `errors.ts` and `ids.ts` change only in contract PRs.
- The folder layout itself, with the rules that enforce it, is in [REPO §1](../REPO-AND-STANDARDS.md#1-monorepo-layout).
- `AGENTS.md`, the module guide and any affected document change in the pull request whose behaviour they describe.

### 4.6 Reviews

- One approval from the module owner, or from the owner's named delegate when the owner is the author. Engine and scenario slices also need E4 as the oracle author. A change inside another module's paths needs that owner too ([CODEOWNERS](../REPO-AND-STANDARDS.md#6-git-workflow-and-commit-conventions)).
- The reviewer checks that the change stays inside the module, names the contract and fixture it used, has tests named after the case or threshold they prove, adds no secret and updates the documents it affects.

### 4.7 Definition of done for a slice

- Merged to `main` with CI green, with tests for the behaviour it adds, and with its status updated in the module guide.
- The roadmap checkpoint item it serves passes on the preview (on T1 from the D5 afternoon).
- Anything left out is a new slice in the same module guide, not a hidden follow-up.

<a id="ownership-by-path"></a>
## 5. Ownership by path

[`.github/CODEOWNERS`](https://github.com/meet-sukhadiya-142/systemcraft/blob/main/.github/CODEOWNERS) encodes this table. The last matching pattern wins, so specific paths come after general ones.

| Path | Module (owner) |
|---|---|
| Root configuration, `.github/`, `infra/`; `backend/` by default, with `backend/src/main.ts`, `backend/src/core/` and `backend/src/modules/index.ts`; `database/` by default, with `database/src/{client.ts, migrate.ts, migrator.ts}`, `database/src/schema/index.ts`, `database/migrations/`, `database/init/` and `database/test/` | Platform (E4) |
| `core/domain/` | Platform steward; every module owner approves its own schemas |
| `frontend/` by default, with `frontend/src/app/` and `frontend/src/shared/`; `frontend/src/features/editor/`, `backend/src/modules/editor/`, `database/src/schema/editor.ts`; `tests/e2e/` by default | Editor (E2) |
| `frontend/src/workers/`, `frontend/src/features/results/` | Results (E2) |
| `core/catalog/`, `tools/pricing-snapshot/`, `tools/docs-gen/`, `backend/src/modules/catalog/` | Catalog (E4; E1 reviews `core/catalog/src/`) |
| `core/engine/`, `tests/e2e/cross-runtime.spec.ts`, `backend/src/modules/engine/`, `database/src/schema/engine.ts` | Engine (E1) |
| `core/knowledge/`, `core/quality/src/{g4, g5}/`, `backend/src/modules/knowledge/`, `database/src/schema/knowledge.ts` | Knowledge (E4; card authors and the `apigw-to-alb` predicate's author also review) |
| `backend/src/modules/identity/`, `database/src/tenant.ts`, `database/src/schema/identity.ts`, `backend/test/isolation/`, `frontend/src/features/identity/` | Identity (E4) |
| `backend/src/modules/jobs/`, `database/src/schema/jobs.ts`, `frontend/src/features/jobs/` | Jobs (E4) |
| `ai/llm/`, `ai/fixtures/`, `tools/probe/` | LLM (E3) |
| `ai/pipelines/`, `core/quality/src/{g0, g6, g7, g8}/`, `frontend/src/features/ai/` | AI assistant and AI decisions (E3) |
| `core/scenarios/`, `core/optimizer/`, `backend/src/modules/scenarios/`, `database/src/schema/scenarios.ts`, `frontend/src/features/scenarios/` | Scenarios (E1) |
| `core/collab/`, `backend/src/modules/collab/`, `database/src/schema/collab.ts`, `frontend/src/features/collab/` | Collaboration (E2) |
| `frontend/src/features/onboarding/`, `backend/src/modules/onboarding/`, `database/seed/`, `database/src/schema/onboarding.ts` | Onboarding (E2) |
| `tools/eval/` (`golden/`: E4 only), `tests/e2e/judge-path*.spec.ts`, `tests/e2e/perf/` | Evaluation (E4; E2 owns the end-to-end suite's code) |
| `backend/src/modules/admin/`, `frontend/src/features/admin/`, `database/src/schema/admin.ts`, `tools/admin/` | Administration (E4), M1 |
| `backend/src/modules/accounts/`, `frontend/src/features/accounts/`, `database/src/schema/accounts.ts` | Accounts (E4), M1 |
| `backend/src/modules/ops/`, `backend/src/modules/jobs/dispatch/`, `ai/llm/src/limiter/`, `tests/load/`, `infra/backup/` | Operations (E4; Jobs and LLM owners also review their folders), M1 |
| `backend/src/modules/requirements/`, `frontend/src/features/requirements/`, `database/src/schema/requirements.ts` | Requirements (E2), M1 |
| `backend/src/modules/approaches/`, `frontend/src/features/approaches/`, `database/src/schema/approaches.ts`, `ai/pipelines/src/pipelines/approaches.ts`, `core/knowledge/src/patterns/`, `core/scenarios/src/approach-matrix.ts` | Approaches (E3; Knowledge and Scenarios owners also review their folders), M1 |
| `backend/src/modules/community/`, `frontend/src/features/community/`, `database/src/schema/community.ts` | Community (E2), M1 |
| `backend/src/modules/ai-provider/`, `frontend/src/features/ai-provider/`, `database/src/schema/ai-provider.ts`, `ai/llm/src/credentials/` | Provider keys (E3), M1 |
| `docs/` | The module whose behaviour the document describes |

## 6. ID index

Every task from the former per-developer guides is now a slice. Its old anchor still works inside the module guide (for example `engine.md#e1-d2-01`). "Part" marks a task split across modules.

| Legacy task | Slice | Module |
|---|---|---|
| E1-D1-01 | [ENG-01](./03-engine.md#eng-01) | Engine |
| E1-D1-02 | [CAT-01](./02-catalog.md#cat-01) | Catalog and pricing |
| E1-D1-03 | [ENG-03](./03-engine.md#eng-03) | Engine |
| E1-D1-04 | [ENG-04](./03-engine.md#eng-04) | Engine |
| E1-D1-05 | [ENG-05](./03-engine.md#eng-05) | Engine |
| E1-D1-06 | [ENG-06](./03-engine.md#eng-06) | Engine |
| E1-D2-01 | [ENG-08](./03-engine.md#eng-08) | Engine |
| E1-D2-02 | [ENG-09](./03-engine.md#eng-09) | Engine |
| E1-D2-03 | [ENG-10](./03-engine.md#eng-10) | Engine |
| E1-D2-04 | [ENG-07](./03-engine.md#eng-07) | Engine |
| E1-D2-05 | [KNW-02](./06-knowledge.md#knw-02) | Knowledge and policy |
| E1-D3-01 | [ENG-11](./03-engine.md#eng-11) | Engine |
| E1-D3-02 | [ENG-12](./03-engine.md#eng-12) | Engine |
| E1-D3-03 | [ENG-13](./03-engine.md#eng-13) | Engine |
| E1-D3-04 | [SCN-01](./11-scenarios.md#scn-01) | Scenarios and optimisation |
| E1-D3-05 | [KNW-05](./06-knowledge.md#knw-05) | Knowledge and policy |
| E1-D4-01 | [SCN-04](./11-scenarios.md#scn-04) | Scenarios and optimisation |
| E1-D4-02 | [SCN-05](./11-scenarios.md#scn-05) | Scenarios and optimisation |
| E1-D4-03 | [SCN-06](./11-scenarios.md#scn-06) | Scenarios and optimisation |
| E1-D4-04 | [SCN-07](./11-scenarios.md#scn-07) | Scenarios and optimisation |
| E1-D4-05 | [KNW-10](./06-knowledge.md#knw-10) | Knowledge and policy |
| E1-D4-06 | [SCN-08](./11-scenarios.md#scn-08) | Scenarios and optimisation |
| E1-D5A-01 | [SCN-13](./11-scenarios.md#scn-13) | Scenarios and optimisation |
| E1-D5A-02 | [ENG-14](./03-engine.md#eng-14) | Engine |
| E1-D5P-01 | [ENG-15](./03-engine.md#eng-15) | Engine |
| E1-D5P-02 | [ENG-16](./03-engine.md#eng-16) | Engine |
| E1-D5P-03 | [EVR-09](./15-evaluation.md#evr-09) | Evaluation and release |
| E1-D6-01 | [ENG-17](./03-engine.md#eng-17) | Engine |
| E1-D6-02 | [ENG-18](./03-engine.md#eng-18) | Engine |
| E1-D6-03 | [ENG-19](./03-engine.md#eng-19) | Engine |
| E2-D1-01 | [EDT-01](./04-editor.md#edt-01) | Editor and projects |
| E2-D1-02 | [EDT-02](./04-editor.md#edt-02) | Editor and projects |
| E2-D1-03 | [EDT-03](./04-editor.md#edt-03) | Editor and projects |
| E2-D1-04 | [EDT-04](./04-editor.md#edt-04) | Editor and projects |
| E2-D1-05 | [EDT-05](./04-editor.md#edt-05) | Editor and projects |
| E2-D2-01 | [RES-01](./05-results.md#res-01) | Results and explanations |
| E2-D2-02 | [RES-02](./05-results.md#res-02) | Results and explanations |
| E2-D2-03 | [EDT-06](./04-editor.md#edt-06) | Editor and projects |
| E2-D2-04 | [EDT-07](./04-editor.md#edt-07) | Editor and projects |
| E2-D2-05 | [JOB-04](./08-jobs.md#job-04) | Jobs, events and traces |
| E2-D3-01 | [RES-03](./05-results.md#res-03) | Results and explanations |
| E2-D3-02 | [RES-04](./05-results.md#res-04) | Results and explanations |
| E2-D3-03 | [SCN-03](./11-scenarios.md#scn-03) | Scenarios and optimisation |
| E2-D3-04 | [RES-05](./05-results.md#res-05) | Results and explanations |
| E2-D3-05 | [EDT-08](./04-editor.md#edt-08) (part) | Editor and projects |
| E2-D3-05 | [AIA-09](./10-ai-assistant.md#aia-09) (part) | AI draft and Advisor |
| E2-D4-01 | [SCN-10](./11-scenarios.md#scn-10) | Scenarios and optimisation |
| E2-D4-02 | [SCN-11](./11-scenarios.md#scn-11) | Scenarios and optimisation |
| E2-D4-03 | [AID-04](./13-ai-decisions.md#aid-04) | AI decisions: report, Architect and reviewer |
| E2-D4-04 | [AID-05](./13-ai-decisions.md#aid-05) | AI decisions: report, Architect and reviewer |
| E2-D4-05 | [JOB-06](./08-jobs.md#job-06) (part) | Jobs, events and traces |
| E2-D4-05 | [RES-06](./05-results.md#res-06) (part) | Results and explanations |
| E2-D4-06 | [SCN-12](./11-scenarios.md#scn-12) | Scenarios and optimisation |
| E2-D5A-01 | [EDT-10](./04-editor.md#edt-10) | Editor and projects |
| E2-D5A-02 | [JOB-08](./08-jobs.md#job-08) (part) | Jobs, events and traces |
| E2-D5A-03 | [EVR-06](./15-evaluation.md#evr-06) | Evaluation and release |
| E2-D5P-01 | [EVR-07](./15-evaluation.md#evr-07) | Evaluation and release |
| E2-D5P-02 | [EVR-08](./15-evaluation.md#evr-08) | Evaluation and release |
| E2-D6-01 | [EVR-14](./15-evaluation.md#evr-14) | Evaluation and release |
| E2-D6-02 | [EVR-15](./15-evaluation.md#evr-15) | Evaluation and release |
| E3-D1-01 | [LLM-01](./09-llm.md#llm-01) | LLM gateway and live AI |
| E3-D1-02 | [LLM-02](./09-llm.md#llm-02) | LLM gateway and live AI |
| E3-D1-03 | [LLM-03](./09-llm.md#llm-03) | LLM gateway and live AI |
| E3-D1-04 | [AIA-01](./10-ai-assistant.md#aia-01) | AI draft and Advisor |
| E3-D1-05 | [ENG-02](./03-engine.md#eng-02) | Engine |
| E3-D2-01 | [AIA-02](./10-ai-assistant.md#aia-02) | AI draft and Advisor |
| E3-D2-02 | [AIA-03](./10-ai-assistant.md#aia-03) | AI draft and Advisor |
| E3-D2-03 | [AIA-04](./10-ai-assistant.md#aia-04) | AI draft and Advisor |
| E3-D2-04 | [AIA-05](./10-ai-assistant.md#aia-05) | AI draft and Advisor |
| E3-D2-05 | [KNW-03](./06-knowledge.md#knw-03) | Knowledge and policy |
| E3-D3-01 | [AIA-06](./10-ai-assistant.md#aia-06) | AI draft and Advisor |
| E3-D3-02 | [AIA-07](./10-ai-assistant.md#aia-07) | AI draft and Advisor |
| E3-D3-03 | [AIA-08](./10-ai-assistant.md#aia-08) | AI draft and Advisor |
| E3-D3-04 | [KNW-06](./06-knowledge.md#knw-06) | Knowledge and policy |
| E3-D4-01 | [AID-01](./13-ai-decisions.md#aid-01) | AI decisions: report, Architect and reviewer |
| E3-D4-02 | [AID-02](./13-ai-decisions.md#aid-02) | AI decisions: report, Architect and reviewer |
| E3-D4-03 | [AID-03](./13-ai-decisions.md#aid-03) | AI decisions: report, Architect and reviewer |
| E3-D4-04 | [KNW-11](./06-knowledge.md#knw-11) | Knowledge and policy |
| E3-D5A-01 | [EVR-04](./15-evaluation.md#evr-04) | Evaluation and release |
| E3-D5A-02 | [LLM-05](./09-llm.md#llm-05) | LLM gateway and live AI |
| E3-D5P-01 | [LLM-06](./09-llm.md#llm-06) | LLM gateway and live AI |
| E3-D5P-02 | [LLM-07](./09-llm.md#llm-07) | LLM gateway and live AI |
| E3-D6-01 | [LLM-08](./09-llm.md#llm-08) | LLM gateway and live AI |
| E3-D6-02 | [EVR-16](./15-evaluation.md#evr-16) | Evaluation and release |
| E3-PROBE-01 | [LLM-04](./09-llm.md#llm-04) | LLM gateway and live AI |
| E4-D1-01 | [PLT-01](./01-platform.md#plt-01) | Platform and delivery |
| E4-D1-02 | [PLT-02](./01-platform.md#plt-02) | Platform and delivery |
| E4-D1-03 | [PLT-03](./01-platform.md#plt-03) | Platform and delivery |
| E4-D1-04 | [PLT-04](./01-platform.md#plt-04) | Platform and delivery |
| E4-D1-05 | [PLT-05](./01-platform.md#plt-05) | Platform and delivery |
| E4-D1-06 | [PLT-06](./01-platform.md#plt-06) | Platform and delivery |
| E4-D1-07 | [PLT-07](./01-platform.md#plt-07) | Platform and delivery |
| E4-D2-01 | [CAT-02](./02-catalog.md#cat-02) | Catalog and pricing |
| E4-D2-02 | [CAT-03](./02-catalog.md#cat-03) | Catalog and pricing |
| E4-D2-03 | [EVR-01](./15-evaluation.md#evr-01) | Evaluation and release |
| E4-D2-04 | [KNW-01](./06-knowledge.md#knw-01) | Knowledge and policy |
| E4-D3-01 | [JOB-01](./08-jobs.md#job-01) | Jobs, events and traces |
| E4-D3-02 | [JOB-02](./08-jobs.md#job-02) | Jobs, events and traces |
| E4-D3-03 | [JOB-03](./08-jobs.md#job-03) | Jobs, events and traces |
| E4-D3-04 | [SCN-02](./11-scenarios.md#scn-02) (part) | Scenarios and optimisation |
| E4-D3-04 | [ONB-02](./14-onboarding.md#onb-02) (part) | Onboarding |
| E4-D3-04 | [KNW-04](./06-knowledge.md#knw-04) (part) | Knowledge and policy |
| E4-D3-05 | [CAT-04](./02-catalog.md#cat-04) | Catalog and pricing |
| E4-D4-01 | [KNW-07](./06-knowledge.md#knw-07) | Knowledge and policy |
| E4-D4-02 | [KNW-08](./06-knowledge.md#knw-08) | Knowledge and policy |
| E4-D4-03 | [JOB-05](./08-jobs.md#job-05) (part) | Jobs, events and traces |
| E4-D4-03 | [SCN-09](./11-scenarios.md#scn-09) (part) | Scenarios and optimisation |
| E4-D4-03 | [EDT-09](./04-editor.md#edt-09) (part) | Editor and projects |
| E4-D4-03 | [ONB-03](./14-onboarding.md#onb-03) (part) | Onboarding |
| E4-D4-03 | [KNW-09](./06-knowledge.md#knw-09) (part) | Knowledge and policy |
| E4-D4-04 | [EVR-02](./15-evaluation.md#evr-02) | Evaluation and release |
| E4-D4-05 | [EVR-03](./15-evaluation.md#evr-03) | Evaluation and release |
| E4-D5A-01 | [EVR-05](./15-evaluation.md#evr-05) | Evaluation and release |
| E4-D5A-02 | [JOB-07](./08-jobs.md#job-07) | Jobs, events and traces |
| E4-D5A-03 | [PLT-09](./01-platform.md#plt-09) | Platform and delivery |
| E4-D5P-01 | [PLT-10](./01-platform.md#plt-10) | Platform and delivery |
| E4-D5P-02 | [EVR-10](./15-evaluation.md#evr-10) | Evaluation and release |
| E4-D6-01 | [EVR-11](./15-evaluation.md#evr-11) | Evaluation and release |
| E4-D6-02 | [EVR-12](./15-evaluation.md#evr-12) | Evaluation and release |
| E4-D6-03 | [EVR-13](./15-evaluation.md#evr-13) | Evaluation and release |

## 7. Moving from the Day 1 line

1. **Land Day 1 once.** Cut a landing branch from the top of the shared line (`e4/e4-d1-platform`), open one pull request from it into `main` and merge it with **Create a merge commit**, so its reviewed commits and the `contracts-v1` tag stay reachable. This is the last shared-line merge.
2. **Merge `main` in with rename detection off.** The scaffold on `main` already uses the layer-first layout, and its placeholder files are identical across packages, so git's rename guesses would send Day 1 files to the wrong packages (the server's source files into `database/src/`, for example). Run `git merge -X no-renames origin/main` on the landing branch, so every Day 1 file stays where it is, then resolve:
   - **Documents.** Keep the module guides and the [roadmap](../ROADMAP.md), and accept the deletion of the four developer guides and `DAILY-PLAN.md`: their Day 1 text is already carried into the module guides. In `AGENTS.md` and [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md), keep the module workflow, layout and ownership sections and take the Day 1 line's state and command updates.
   - **Package files that `main` moved** (modify/delete conflicts on each package's `package.json`, `src/index.ts`, `tsconfig.json` and `tsup.config.ts`). Put the Day 1 version at the new path ([REPO §1](../REPO-AND-STANDARDS.md#1-monorepo-layout)) and delete the old one. `frontend/` and `backend/` sit one level higher, so their `--root ../..` and `../../tsconfig.base.json` become `--root ..` and `../tsconfig.base.json`.
   - **Shared configuration.** Keep `main`'s `.dependency-cruiser.cjs`, `vitest.config.ts` and `tools/eval/src/repo-rules.test.ts`, which already carry the Day 1 rules in the new paths. The one Day 1 addition is the web tests' jsdom override in `vitest.config.ts`, now keyed by package name (`@systemcraft/web`). Regenerate `pnpm-lock.yaml` with `pnpm install`.

   If the Day 1 line reaches `main` before this plan, take the same steps on the plan's branch instead.
3. **Move to the layer-first layout in the same pull request.** [PLT-08](./01-platform.md#plt-08) moves the rest of the Day 1 code into `frontend/`, `backend/`, `database/`, `ai/`, `core/` and `tests/` and gives every module its own folders, so modules stop sharing schema and route files. The landing pull request merges only with it, so `main` never holds code outside the workspace; it lands first on D2.
4. **Start from `main`.** Delete the day branches once merged. Every new slice starts from `main` after PLT-08 ([§4.2](#42-branches-and-merging)) and writes its code directly into its module's folders ([§5](#ownership-by-path)).
5. Slices marked "landed (Day 1 line)" become `done` once that merge is on `main`.

## 8. Platform requirements by module

Each module guide documents its purpose, scope, interfaces (dependencies), data, routes, tests and acceptance criteria. Platform milestone M1 adds cross-cutting requirements for every module, listed here in one place. Modules 16–22 cover all of these again in full in their own guides (section 6, "Design"). The rules behind each column are in [PLATFORM §3](../../PLATFORM-ARCHITECTURE.md#3-authentication-and-authorisation) (access), [§4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy) (isolation), [§13](../../PLATFORM-ARCHITECTURE.md#13-configuration) (configuration) and [CONTRACTS §4, §12.6](../CONTRACTS.md#126-errors-ids-and-job-kinds) (errors).

**Access and isolation**

| # | Module | Authentication and authorisation | Tenant isolation |
|---|---|---|---|
| 01 | Platform | Runs the access plugin, the Origin check and security headers for every route; health routes are public | Database roles without `BYPASSRLS`; the `withTenant` transaction helper |
| 02 | Catalog | Catalog routes need a signed-in user | Global, read-only data; no tenant rows |
| 03 | Engine | Runs need editor+; reading runs needs any member | `engine_runs` by project, under RLS |
| 04 | Editor | `requireProject` on every project route; viewers are read-only | Projects carry `workspace_id`; versions are reached through the project |
| 05 | Results | Browser only, no routes | Shows only what the API returned |
| 06 | Knowledge | Findings routes go through `requireProject` | Findings by project; the knowledge bundle is global |
| 07 | Identity | Owns sign-in, sessions, roles and the guards | Owns RLS and the isolation suite (T-25, M-01) |
| 08 | Jobs | Creating jobs needs editor+; streams are authorised per project | Jobs by project, plus `workspace_id` in M1; events reached through the job |
| 09 | LLM | No routes; only workers make paid calls (the free key check runs in the API, KEY-02) | Prompts, cache and traces by project |
| 10 | AI assistant | Drafts and Advisor questions need editor+; reading needs any member | Context only from the authorised project |
| 11 | Scenarios | Scenario routes per project role | Sets and searches by project |
| 12 | Collaboration | Authorised at WebSocket upgrade; viewers are read-only | One room per project; closed on membership change |
| 13 | AI decisions | Report, Architect and review jobs need editor+ | Jobs and reports by project |
| 14 | Onboarding | Progress per user; guests read only | Progress by user and workspace |
| 15 | Evaluation | Offline tools; no product routes | Synthetic data only |
| 16 | Administration | Platform admin routes; workspace settings written by owner or admin | Settings and usage by workspace under RLS; admin routes return metadata only |
| 17 | Accounts | Public token routes (rate-limited); the user's own account | Platform data; each user reaches only their own |
| 18 | Operations | Admin job monitor; `/metrics` on the internal network only | Fairness and limits by workspace; metrics carry no content |
| 19 | Requirements | Per the permission matrix; viewers may comment (setting) | Every row by project, under RLS |
| 20 | Approaches | Starting and applying need editor+; reading needs any member | Every row by project, under RLS |
| 21 | Community | Signed-in users read; publishing follows a workspace policy | Cross-workspace copies only; no reference back to tenant rows |
| 22 | Provider keys | Owners and admins manage keys; members read only the active provider; keys are write-only | Keys by workspace under RLS, decrypted only in their job's own tenant context |

**Configuration, errors and M1 changes**

| # | Module | Configuration it reads in M1 | Errors it must handle | Changes in M1 (slice) |
|---|---|---|---|---|
| 01 | Platform | Environment (REPO §5), plus `ROLE` and `WORKER_CONCURRENCY` | Refuses to start on a bad environment; one error envelope | Worker role packaging ([OPS-01](./18-operations.md#ops-01)) |
| 02 | Catalog | Bundles pinned at startup | Bundle digest mismatch | None |
| 03 | Engine | Graph limits are code constants | `Issue[]`, `E_ENGINE_TIMEOUT`, `503 E_BUSY` when the pool is full | Pool backpressure ([OPS-02](./18-operations.md#ops-02)) |
| 04 | Editor | `usage.projects`, `features.*` | `E_HEAD_CHANGED`, `E_STALE_PARENT`, `422` on import, `E_USAGE_LIMIT` | Origins `ai_approach` and `community_copy`; approval badges ([REQ-06](./19-requirements.md#req-06)) |
| 05 | Results | None | Preview issues | Matrix cells open Explain this number ([APR-05](./20-approaches.md#apr-05)) |
| 06 | Knowledge | None at runtime | G4 and G5 findings | `selectPatternSets` ([APR-02](./20-approaches.md#apr-02)) |
| 07 | Identity | `auth.*` | `E_INVALID_CREDENTIALS`, `E_FORBIDDEN_ROLE`, `E_LAST_OWNER`, `E_WORKSPACE_SUSPENDED` | Platform role guard ([ADM-03](./16-administration.md#adm-03)); IAM-09 scheduled in M1 |
| 08 | Jobs | `jobs.<kind>.maxDurationSec`, `limits.*` | `E_JOB_STATE`, `E_IDEMPOTENCY_CONFLICT`, `E_QUEUE_FULL`, `E_BUSY`, `E_GATEWAY_UNAVAILABLE` after deferral, `E_PROVIDER_KEY_REQUIRED` | Fair dispatch and queue events ([OPS-02](./18-operations.md#ops-02)); provider deferral ([OPS-03](./18-operations.md#ops-03)); continue jobs after answers ([REQ-03](./19-requirements.md#req-03)); the key pin at admission ([KEY-03](./22-provider-keys.md#key-03)) |
| 09 | LLM | `ai.routes`, `llm.*`, provider limits | Refusal, truncation, transport errors; provider `429`; `E_PROVIDER_KEY_INVALID`, `E_PROVIDER_KEY_REVOKED` | Routes from settings ([ADM-05](./16-administration.md#adm-05)); shared limiter ([OPS-03](./18-operations.md#ops-03)); a per-call setup from a workspace key ([KEY-03](./22-provider-keys.md#key-03)) |
| 10 | AI assistant | None new; paid calls stop when `ai.dailyCostCapMicroUsd` is 0 | G0–G7 failures, the template fallback | Clarifying questions ([REQ-03](./19-requirements.md#req-03)); steps reused by approach sets ([APR-03](./20-approaches.md#apr-03)) |
| 11 | Scenarios | `limits.scenarioConcurrencyPerUser`, `simulation.architectSearchSec` | Incomplete searches, `E_BUSY` | `approachMatrix` ([APR-04](./20-approaches.md#apr-04)) |
| 12 | Collaboration | `limits.collabEditorsPerProject` | Close codes 4401, 4403, 4413 | The COL-08 relay before a second API process |
| 13 | AI decisions | `simulation.architectSearchSec` | G8 and G9 statuses | Optimising shared versions ([APR-06](./20-approaches.md#apr-06)) |
| 14 | Onboarding | `features.*`: steps for disabled features are skipped | Missing anchors skip steps | None (D-33 unchanged) |
| 15 | Evaluation | Offline suites never run on production workers | Blocked thresholds are reported as blocked | M-01–M-10 evidence ([OPS-05](./18-operations.md#ops-05)) |
| 16 | Administration | Defines the configuration model | `E_SETTING_INVALID`, `E_LAST_PLATFORM_ADMIN`, `E_USAGE_LIMIT` | New module |
| 17 | Accounts | `auth.*`, email environment variables | `E_TOKEN_INVALID`, `E_EMAIL_NOT_VERIFIED`, `E_WEAK_PASSWORD` | New module |
| 18 | Operations | `limits.*`, `jobs.*` | `E_QUEUE_FULL`, `E_BUSY`, provider `429` and circuit states | New module |
| 19 | Requirements | `workspace.approverRoles`, `workspace.viewersCanComment`, feature flags | `E_STALE_REQUIREMENT`, `E_QUESTIONS_OPEN`, `E_NOT_VERIFIED` | New module |
| 20 | Approaches | `ai.approaches.max`, `workspace.approachesDefault`, usage limits | Admission errors, `not_produced` approaches, degraded sets | New module |
| 21 | Community | `features.community`, `workspace.communityPublishRoles`, post limits | `E_POST_REJECTED`, `E_NOT_VERIFIED`, `E_USAGE_LIMIT` | New module |
| 22 | Provider keys | `features.providerKeys`, `ai.providers`, `ai.platformKey.enabled`, `ai.endpointAllowlist`, `limits.workspaceKey*`, `PROVIDER_KEYS_KEK` | `E_ENDPOINT_NOT_ALLOWED`, `E_PROVIDER_KEY_INVALID`, `E_PROVIDER_UNREACHABLE`, `E_PROVIDER_KEY_REQUIRED`, `E_PROVIDER_KEY_REVOKED` | New module |

**Integration sequence.** Modules integrate in their numbered order. For M1 that is 16 → 17 → 18 → 19 → 20 → 21 → 22; each module's first increment and its entry and exit criteria are in the [M1 roadmap](../ROADMAP.md#platform-milestone-m1) and [PLATFORM §19](../../PLATFORM-ARCHITECTURE.md#19-implementation-sequence). The planned test scenarios for every capability are in [TEST-SCENARIOS](../TEST-SCENARIOS.md); none has been executed.
