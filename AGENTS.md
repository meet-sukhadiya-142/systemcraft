# AGENTS.md · SystemCraft

Shared instructions for every developer and coding agent on this repository. Agents load this file automatically at the start of a session, so keep it accurate and short. Details live in the linked documents.

## Project Overview

SystemCraft is an Architecture Decision Intelligence Platform for Crest Data Hackathon 2.0 (problem statement 2). Users draw or import a backend design, set traffic, latency and budget targets, and compare changes. It has four pillars:

- an interactive architecture canvas;
- a deterministic throughput, latency, utilisation and cost engine;
- one-click scenarios: traffic surge, scaling, component swaps, five failure tests and an N+1 sweep;
- AI decision intelligence: draft, Advisor, decision report, reviewer and Architect.

Judging weights: engine accuracy 30%, AI decision intelligence 30%, UX 15%, architecture 15%, engineering and demo 10% ([scoring map](docs/ARCHITECTURE.md#36-scoring-map)).

## Current State

- **Platform foundation and the core editing loop.** The documentation site works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/). Module 01 has built ([build status](docs/implementation/modules/01-platform-and-operations.md#build-status)): the tooling scaffold and layer rules, the one-command laptop setup (`scripts/`, `tools/setup/`), the `core/domain` skeleton (error registry, IDs, text helpers), the database (the 20 CONTRACTS §9 tables as `0000_init`, migrator with lock and drift check), the server kernel (config rules, error envelope, `/healthz`, `/readyz`, `/api/meta`, OpenAPI, rate limits, compute pool, graceful shutdown), CI (`.github/workflows/`), the image and Compose files (`infra/`), `scripts/vm.sh` and the health script. Module 09 has built the AI client (`ai/llm`: presets, TLS, discovery, the `LLMClient.call<T>` chain with retries, cache key and the bound-source gate; fixture library v1 in `ai/fixtures`; `tools/probe` with its dry run; [09](docs/implementation/modules/09-ai-gateway-and-providers.md#build-status)), and its live slices wait for Crest access and a bound source. Module 10 has built the knowledge bundle, predicates, `PolicyContext`, G4 coverage and G5 findings (`core/knowledge`, `core/quality`, `modules/knowledge`; [10](docs/implementation/modules/10-knowledge-and-policy-checks.md#build-status)); its 91 cards (15 component, 76 pattern) are approved (an author and a second reviewer each). Module 12 has built the sizer, the traffic surge, scaling, swaps, compare, the failure tests with N+1, and the certified search as `alternatives` and `continue` jobs, without a screen until module 13 ([12](docs/implementation/modules/12-scenarios-and-optimisation.md#build-status)). The native VM preview (D-45) runs on the company VM; the Docker and Windows paths are written but not yet run. Modules 02–04 have built the catalog and pricing data with its routes ([02](docs/implementation/modules/02-component-catalog-and-pricing.md#build-status)), the pure calculation engine 0.13.0 for the AWS palette of D-47 with the warehouse and batch files (35 components, all selectable; five run on labelled benchmark assumptions), shared by the browser preview and `POST /api/engine/runs` ([03](docs/implementation/modules/03-calculation-engine.md#build-status)), and the editor: projects, canvas, palette, ⌘K, inspector, workload bar, autosave with verification, history, the I1 and B.3–B.6 samples, resizable panels, PNG, SVG, PDF and JSON export, `POST /api/import` with a file preview and Duplicate ([04](docs/implementation/modules/04-canvas-editor-and-projects.md#build-status)). Modules 05–08 have built the results and explanations: preview worker, health visuals, dock, run inspector, peak timeline and `/reference` ([05](docs/implementation/modules/05-results-and-explanations.md#build-status)). They have also built workspaces with roles, invitation links, audit, sessions, row-level security and the T-25 suite (`0002_tenancy`, `modules/identity`, `backend/test/isolation`; [06](docs/implementation/modules/06-accounts-workspaces-and-access.md#build-status)), and the settings registry and resolver (`req.ctx.config`, `modules/admin`; [07](docs/implementation/modules/07-settings-and-administration.md#build-status)). Last, the job runner: outbox, leases, SSE, traces, the budget ledger, recordings and replay, and the **AI runs** panel (`modules/jobs`, `features/jobs`; [08](docs/implementation/modules/08-jobs-events-and-tracing.md#build-status)). Module 11 has built AI drafts and the Advisor with their screens (`draft` and `advise` jobs, `features/ai`): the requirement check G0, the graph DSL, proposal mapping, the repair loop with the reference-template fallback, layout and the checked proposal, assumed traffic shares for a draft's side paths (`core/knowledge/src/traffic-shares.ts`, proposed values), savings on a draft over its budget that may lose nothing (`core/optimizer/src/savings.ts`), and issued claims with the renderer, G6 and G7 (`core/quality`, `ai/pipelines`; [11](docs/implementation/modules/11-ai-draft-and-advisor.md#build-status)). Module 13 has built the decision report with G8, the Architect (`architect` jobs) and the reviewer (`review` jobs, automatic after drafts and Architect results), with their screens (`features/ai`; [13](docs/implementation/modules/13-ai-decisions-and-approaches.md#build-status)). The AI effort levels are built too (D-48): users pick `low`/`medium`/`high`/`advanced`, code maps effort × task profile to a model route (medium identical to before), clamped by `ai.effort`/`ai.maxEffort` and frozen into the job's snapshot. Owners can delete a workspace other than their default one (D-51, ADM-04 without the purge job). Workspace AI provider keys are built early (D-50): owners and admins store a Crest or OpenAI key in Workspace settings → AI provider (`modules/providers`, sealed in `provider_credentials`); each AI job pins it and its spend stays outside the team budget. Module 18's AI eval harness is built (`pnpm eval ai` / `pnpm eval report`, `tools/eval`; [18](docs/implementation/modules/18-evaluation-and-release.md#build-status)). The welcome tours are built ([15](docs/implementation/modules/15-onboarding-and-templates.md#build-status)). Each guide's §3.5 lists what is not built and the recorded deviations. Every other module comes with its slices.
- **Work is organised by module.** The implementation is split into 18 modules; each has a guide with its requirements and a backlog of slices, one pull request each, against `main` ([modules](docs/implementation/modules/README.md)). All work starts from `main` in the layer-first layout ([REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)). The release order is a stage checklist in the [roadmap](docs/implementation/ROADMAP.md).
- **The extended release (platform milestone M1) is proposed, not scheduled.** [PLATFORM-ARCHITECTURE.md](docs/PLATFORM-ARCHITECTURE.md) and the priority-Later requirements in the module guides (all of modules 14 and 17) describe it. Build none of it before `release-1` (D-34). Open decisions are in [PLATFORM §20.2](docs/PLATFORM-ARCHITECTURE.md#202-open-decisions); the capacity decision is in the [roadmap](docs/implementation/ROADMAP.md#new-scope).
- Only the scripts listed under Commands exist. Confirm a script is in `package.json` before running any other `pnpm` command mentioned in the docs.
- Code blocks and expected values in the docs are specifications, not results. Never report a check as passing unless it ran.

## Project Architecture

- **Understand before changing.** Start from a slice ID (for example `ENG-08`): read the module guide's Requirements section (section 1), then the slice, then the contracts it touches. The old per-developer task IDs (`E1-D2-01` style) are retired ([modules §6](docs/implementation/modules/README.md#6-id-index)).
- **Follow the existing design.** Use the patterns and boundaries below rather than inventing new ones.

### Sources of Truth

On a conflict, the earlier item wins. Flag the conflict and fix both documents in the same change.

1. [ARCHITECTURE.md](docs/ARCHITECTURE.md): the design authority. Decisions live in the [decision register (§1.3)](docs/ARCHITECTURE.md#13-decision-register) and errata in §0; [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope table. [PLATFORM-ARCHITECTURE.md](docs/PLATFORM-ARCHITECTURE.md) details the proposed extended-release decisions D-34–D-44 without changing earlier ones.
2. [CONTRACTS.md](docs/implementation/CONTRACTS.md): shared types, API, database schema and error codes. They are frozen as `contracts-v1` in Stage 1; later changes need a `contract-change` PR. §11 (identity, tenancy, collaboration and onboarding) lands the same way.
3. The 18 module guides: the [module map and working rules](docs/implementation/modules/README.md), then one guide per module in [docs/implementation/modules/](docs/implementation/modules/README.md#2-module-map) (`01-platform-and-operations.md` … `18-evaluation-and-release.md`), numbered in build order. Each starts with **1. Requirements** (`<CODE>-FR-nn` with Must, Should or Later priority, non-functional requirements, configuration, acceptance criteria), then design, slices, testing and production readiness.
4. [ROADMAP.md](docs/implementation/ROADMAP.md) (stages and checkpoints), [INTEGRATION-AND-TESTING.md](docs/implementation/INTEGRATION-AND-TESTING.md) (thresholds and cases), [REPO-AND-STANDARDS.md](docs/implementation/REPO-AND-STANDARDS.md) (layout, CI, environment, conventions), [RISKS-AND-DELIVERY.md](docs/implementation/RISKS-AND-DELIVERY.md), [COMPONENT-TAXONOMY.md](docs/implementation/COMPONENT-TAXONOMY.md), [TEST-SCENARIOS.md](docs/implementation/TEST-SCENARIOS.md) (planned scenarios), [SETUP-GUIDE.md](docs/SETUP-GUIDE.md) and [USER-GUIDE.md](docs/USER-GUIDE.md).

### Layout and Modules

Target layout from [REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout). Create a directory only with its first real file. Packages use the npm scope `@systemcraft/*`. Each path belongs to one module; the full table is [code paths by module](docs/implementation/modules/README.md#ownership-by-path).

| Path | Module | Contents |
|---|---|---|
| `frontend` | 04 Canvas editor by default (shell, `app/`, `shared/`); each `features/<module>/` belongs to its module | React SPA: canvas, inspector, results, scenarios, compare, AI panels, exports, preview worker (05 Results) |
| `backend` | 01 Platform (kernel `src/core/`, `src/modules/index.ts`); each module owns `src/modules/<module>/` | Fastify API, SSE, job runner, tracing |
| `database` | 01 Platform; each module owns `src/schema/<module>.ts`; `src/tenant.ts`: 06 Accounts | Drizzle schema per module, client, tenancy helpers, migrations, seed (15 Onboarding), roles |
| `core/domain` | 01 Platform (stewardship); every module reviews its own schemas | Zod schemas and types, error codes, `edgeId()`, LLM task schemas |
| `core/catalog` | 02 Component catalog and pricing | Component data and pricing, `PricingProvider`, edge rules |
| `core/engine` | 03 Calculation engine | The pure engine |
| `core/optimizer`, `core/scenarios` | 12 Scenarios and optimisation | Sizing and search, scenarios |
| `core/knowledge` | 10 Knowledge and policy checks | Traits, rules, predicates and reviewed knowledge cards |
| `core/quality` | 10 Knowledge (G4, G5), 11 AI draft (G0, G6, G7), 13 AI decisions (G8) | Checks G0 and G4–G8 |
| `ai/llm`, `ai/fixtures`, `tools/probe` | 09 AI gateway and providers | `LLMClient`, budget guard, transports, recorded fixtures, the isolated probe |
| `ai/pipelines` | 11 AI draft and Advisor; the approaches pipeline: 13 | AI pipelines and versioned prompts |
| `core/collab` | 16 Real-time collaboration | The shared Yjs document, its projection to `ArchitectureDoc` and invariant repair |
| `tools/`, `infra/` | `pricing-snapshot`, `docs-gen`: 02; `eval`: 18; `admin`: 07; `infra/`: 01 | Price snapshot, docs generation, evaluation; Docker, Compose and Caddy |
| `tests/e2e/` | 04 by default; cross-runtime: 03; the judge path and `perf/`: 18 Evaluation | Playwright suites |
| `docs/` | The module whose behaviour it describes | Documentation only, published to GitHub Pages |

### Stack

TypeScript (strict) everywhere, with no Python services, in pnpm workspaces with Turborepo.

- **Web:** React 19, React Flow (`@xyflow/react`), elkjs, Zustand + Immer + zundo, TanStack Query, Tailwind + shadcn/ui, Recharts, Comlink.
- **Server:** Node.js 26 (Active LTS, pinned in `.nvmrc`), Fastify with SSE, PostgreSQL 16 with Drizzle, pg-boss, Piscina, pino.
- **Shared:** Zod (major version fixed at the `contracts-v1` freeze, GD-23), `@noble/hashes`, and the `openai` npm SDK behind `LLMClient`.
- **Collaboration:** Yjs with Hocuspocus (the server inside the API process on `@fastify/websocket`, the provider in the web app); passwords use Node's built-in `crypto.scrypt` (D-31, D-32).
- **Tests:** Vitest, fast-check and Playwright.
- **Ports:** server 3000, Vite 5173, PostgreSQL 5432.

### Architecture Rules

**Deterministic engine**

- One pure engine (`core/engine`) runs in the browser worker for preview and on the server as the canonical result. The two are hash-compared, so the same input must give the same bits.
- The deterministic packages are `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer` and `scenarios`. In them, use no I/O, clock, randomness, timers, `fetch`, `process`, `Date`, `Math.random`, `Math.pow`, `Math.exp`, `Math.log*`, `Math.sqrt`, trigonometry or `**`. Lint enforces this.
- Follow the [layer rules](docs/implementation/REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1), enforced by `pnpm lint:layers`. For example, `engine` imports only `domain` and `catalog`, and `frontend` never imports `llm` or `ai`.
- A formula change bumps the engine version and regenerates the goldens in the same PR. Engine and scenario slices are also checked against the independent oracle (module 18 Evaluation).

**AI explains, code decides**

- Models never calculate. Every number in AI text binds to stored engine output. Code runs checks G0–G10, ranks and recommends. Nothing changes the user's design until they click Apply.
- Only `ai/llm` (`LLMClient`) talks to a model endpoint, through one variable set: `LLM_PRESET` (`crest` default, or `openai`), `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_CA_BUNDLE`, optional `LLM_MODEL_ROUTES` (per task profile or per effort and profile) and `LLM_TOKEN_PARAM` ([REPO §5](docs/implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)). CI and the preview use `LLM_TRANSPORT=fixture` with no key. Locally, use `fixture`, or `direct` with your own OpenAI-compatible key, never the team's Crest key. The Crest key lives only on the Crest VM.
- The team shares one $10 Crest budget. Reserve before every paid attempt and reject prompts above 100,000 input tokens. Never send manual or ad hoc prompts to the gateway.
- Prompts are versioned files (`ai/pipelines/prompts/<task>@vN.md`). A prompt, schema, model or knowledge change reruns the fixture contracts and needs fresh live cases before promotion.
- Knowledge cards are written in the team's own words from official documentation (pattern cards may also cite AlgoMaster for behaviour and trade-offs, never capacities, quotas, prices or engine inputs; errata 2026-12-24), and a second person reviews each one. Never copy, commit or paste text from the system design books into any AI tool (D-25).

**Workspaces and live editing**

- Every project belongs to a workspace (the tenant). Resolve each ID through `requireProject`, which returns 404 for another workspace, and query inside `withTenant`; only the dispatcher, sweeper and boot reclaim use `withSystem`. Keep the T-25 isolation suite green (D-31).
- The shared Yjs document is a project's live state: the editor store writes through it, and only the server creates versions and applies AI results. Only `core/collab` and the `collab` folders of the apps import `yjs` or `@hocuspocus/*` (D-32).
- **Extended release, proposed (D-35–D-44).** Platform administrators see workspace metadata, never content. Workspace AI providers (built early under D-50) are a provider type (Crest or OpenAI) and a key entered by owners or admins, with no model data and no user-entered endpoint: the key is bound to its endpoint, write-only, sealed at rest and used only by that workspace's jobs, with no fallback between keys. OpenAI routes: A§2.2 (errata 2026-12-21). Settings come from `req.ctx.config` (code default → platform → workspace, clamped to code bounds). Community posts are copies. Every number in an approach comes from an engine run. Queue limits and fairness are per workspace.

**Scope**

- [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope list. The scope decision of 2026-12-21 (ARCHITECTURE §0) makes multi-tenancy (D-31), real-time collaboration (D-32) and guided onboarding (D-33) **Must** items (modules 06, 16 and 15).
- Do not build its Won't items, including:
  - a second simulation engine, live fault injection or SLO and error-budget tooling;
  - grading, community publishing, a public gallery or public links;
  - comments and offline editing (P1 of D-32), SSO or OAuth sign-in, email delivery or billing;
  - multi-cloud, live pricing or infrastructure provisioning.
- The extended release proposes some of them (email delivery, discussions, community posts) for after `release-1` ([roadmap](docs/implementation/ROADMAP.md#extended-release)); do not start them early.

## Commands

The documentation site works today with no install:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs   # http://127.0.0.1:8080/
```

Setup ([SETUP-GUIDE §2](docs/SETUP-GUIDE.md#2-quick-start)). Node is pinned to 26 in `.nvmrc` and pnpm to 12.30.1 in `packageManager`; the scripts install both into the git-ignored `.toolchain/`, never globally. Windows uses the `.ps1` twins (`-Run`, `-Yes`, `-All`):

```sh
./scripts/setup.sh                         # toolchain, pnpm install, .env, embedded PostgreSQL, migrations, doctor
./scripts/dev.sh                           # embedded PostgreSQL + server :3000 + web :5173; Ctrl+C stops all
./scripts/dev.sh --run pnpm <script>       # any command with the project toolchain
./scripts/teardown.sh                      # delete .toolchain/, node_modules, dist, .turbo (asks; keeps .env)
./scripts/health-check.sh [url]            # /healthz, /readyz, /api/meta
./scripts/make-zip.sh [ref]                # laptop: zip of committed files for the VM (default HEAD)
```

A VM open to the internet uses the same scripts with `SC_SITE=<host name>` (Caddy, HTTPS, gated sign-up; D-52, [SETUP-GUIDE §6.7](docs/SETUP-GUIDE.md#67-run-on-a-vm-open-to-the-internet)); `scripts/fetch-backup.sh <user@host>` copies a backup to the laptop. The company VM runs the preview natively, without Docker (D-45, [SETUP-GUIDE §6](docs/SETUP-GUIDE.md#6-run-on-the-crest-vm)): `scripts/setup-installation.sh` once on the VM, then `systemcraft deploy [zip]` for every update (also `status`, `logs`, `code`, `signup`, `backup`, `restore`, `rollback`, `crest <origin|off>` and `ai-check`; deploy generates `PROVIDER_KEYS_KEK` and asks once for the Crest gateway origin). T1 still uses `scripts/vm.sh` (Docker Compose).

- **Run pnpm through the toolchain:** `./scripts/dev.sh --run pnpm …` or `source .toolchain/env.sh` first. A global `pnpm` or nvm Node may be a different version.

- **Registry: public npm only.** Install from `https://registry.npmjs.org/` on every machine; Windows, CI and Docker cannot reach a corporate mirror. `pnpm-workspace.yaml` commits the registry and `.npmrc` is git-ignored. If this machine's npm config points at a mirror, override it for the project only (`npm_config_userconfig` to a file with just the registry line, plus `npm_config_registry` and `pnpm_config_registry`), never with `npm config set`. Before installing, `npm config get registry` and `pnpm config get registry` must print the public URL, and nothing in the lockfile may name a mirror. On a public-registry error, stop and ask; never disable TLS checks. Details in [REPO §2](docs/implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration).
- **Available scripts** (checked against `package.json`): `pnpm dev`, `start` (built server; `--check-config`), `run doctor`, `build`, `typecheck`, `lint` (ESLint and Prettier check), `lint:layers`, `format`, `test`, `contracts`, `test:e2e` (after `build`; first time `pnpm exec playwright install chromium`), `openapi:gen`, `bundles:manifest`, `pricing:build`, `pricing:verify`, `data:check`, `knowledge:check` (cards awaiting review), `llm:check` (free model-list check) and `llm:try "<prompt>"` (one paid call; `direct` only), `eval` (`pnpm eval ai …` drives AI cases through the API; `pnpm eval report --run <dir[,dir2]>` regenerates the report; `node tools/eval/scripts/eval-server.mjs --fixture|--live [--port] [--database] [--tsx]` starts the eval server on its own database), `fixtures:new <task> <scenarioId>`, `probe` (`APP_ENV=spike`; `--dry-run` is free), `db:generate`, `db:migrate`, `db:status`, `db:reset` (local only), `db:up`/`db:down` (Docker), `ci:checks`, `ci:generated` and `ci:audit`. Everything else in [REPO §2](docs/implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration) (`test:property`, `test:golden`, the other generators and the tools) arrives with its slice; the extended release proposes `dev:api`, `dev:worker`, `admin:grant` and `load:run`.
- **Before every PR,** run what CI runs: `pnpm ci:checks && pnpm build` (lint, types, layers, tests, data check, fresh generated files). A schema change needs `pnpm db:generate`, a route change `pnpm openapi:gen` and a catalog data or prompt change `pnpm bundles:manifest`, all committed.
- **One package:** `pnpm --filter @systemcraft/<package> test`.
- **Generated files:** CI fails on stale artefacts (the pricing snapshot, `backend/bundles.manifest.json`, `docs/openapi.json` and `database/migrations/` today); regenerate them after changing routes, schemas, bundles, samples or reference data (REPO §2).
- **T1 ledger opening** (module 08, once per deployment, before any paid call): `node dist/modules/jobs/ledger-opening.js --micro-usd <n> --status settled|unknown --source "<probe report>"` inside the T1 app container ([SETUP-GUIDE §6.4](docs/SETUP-GUIDE.md#64-t1-the-crest-deployment)).
- **Never without an explicit request from the user,** once they exist: the probe (its `--dry-run` is free), live evaluation runs, the ledger opening or deploys. These spend the shared budget or change shared environments.

## Coding Standards

- **Existing patterns:** deterministic packages return `Issue[]` for invalid input instead of throwing. The server throws only `AppError` with a code registered in CONTRACTS §4. Shared types come from the Zod schemas in `core/domain`.
- **Meaningful names:** quantities end in a unit suffix (`…Ms`, `…Rps`, `…GB`) and money in `…MicroUsd`. IDs use the GD-11 prefixes and are generated on the server; a hash is never an ID.
- **Money and time:** integer micro-USD, with `bigint` in cost arithmetic. Format money only with `frontend/src/shared/format.ts` (`MoneyLink` will use it). APIs use ISO 8601 UTC.
- **Prices:** use the organiser chart first and AWS reference prices for gaps, each shown with its source link. A missing price makes the cost `UNAVAILABLE`; never estimate one.
- **Health bands:** Healthy below 70%, Warning 70–95% inclusive, Critical above 95%.
- **Text:** render user and model text as plain text and never use `dangerouslySetInnerHTML`. The CSP allows no inline scripts.
- **Policy checks:** a G4 mandatory gap blocks a recommendation. G5 findings are advisory and counted by severity. There is no synthetic weighted score.
- **Reuse before adding:** use existing components and shadcn/ui primitives before writing new ones. For UI work, agents use the shadcn skill in `.agents/skills/shadcn/` (MIT, pinned in `skills-lock.json`, owned by 04); `npx skills install --frozen-lockfile -a claude-code --copy` restores it from the lock, plus the git-ignored `.claude/skills/` copy for Claude Code. Never edit it by hand; refresh it with `npx skills update shadcn` in its own change. Two review skills sit beside it under the same rules: `web-design-guidelines` (from `vercel-labs/agent-skills`) to review UI code against the web interface guidelines, and `frontend-ui-engineering` (from `addyosmani/agent-skills`) for accessible, responsive components.
- **Dependencies:** use the libraries in [ARCHITECTURE §4.9](docs/ARCHITECTURE.md#49-technology-stack), and justify any new dependency in the PR. Add no feature flag or abstraction that the slice doesn't need.
- **Comments:** only where needed. Each formula cites its ARCHITECTURE section, and every `TODO` has an issue number and an owning module. The full list is in [REPO §12](docs/implementation/REPO-AND-STANDARDS.md#12-code-conventions-specific-to-this-project).

## Testing

- **New behaviour:** add or update tests for the behaviour you change. **Before finishing,** run the relevant checks from Commands and report which ones ran.
- **Existing failures:** never weaken, skip or delete a test to get a green build. If a test fails for a reason unrelated to your change, report it to the module that owns it rather than changing it. A broken `main` is fixed before new work starts.
- **Planned scenarios:** [TEST-SCENARIOS.md](docs/implementation/TEST-SCENARIOS.md) catalogues planned validation scenarios. None has run, so never cite one as evidence.
- **Locations:** write code only in your module's folders: `frontend/src/features/<module>/`, `backend/src/modules/<module>/` and `database/src/schema/<module>.ts` ([REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)). Colocate `*.test.ts`. Property tests go in `core/*/test/property/`, goldens in `tools/eval/golden/` and end-to-end tests in `tests/e2e/`.
- **Names:** name each test after the case or threshold it proves, such as `B9-07` or `T-23`.
- **Reference values:** I1 at 1,000 RPS costs $3,341.34 a month with a 40.45 ms slowest path. With ALB-only ingress it costs $946.14 and 35.45 ms; PostgreSQL stays at 80%. If these change, explain why in the PR.
- **AI fixtures:** test AI behaviour with labelled fixtures in `ai/fixtures/<task>/<scenarioId>/<attempt>.json`. The "Simulated AI" label stays visible on the preview.

## Security and Secrets

- **Public:** the repository and its Pages site are public, and Git history is permanent.
- **Never commit:**
  - API keys, the gateway origin or host mapping, any other CA bundle or invitation details (the Crest gateway's public CA certificates are the one exception, committed as `infra/certs/crest-gateway-ca.pem` by team decision, D-50; never a private key);
  - the original organiser SOP;
  - `.env` files (only `.env.example` with placeholders);
  - `evidence/`, logs, recordings or database dumps.
- **Where real secrets live:** the team password manager, host env files (`app.env` and `compose.env`, mode 600) and CI secrets ([REPO §5](docs/implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)). The preview never holds an LLM key; a local `.env` holds at most your own provider key. Workspace provider keys (extended release, D-44) live only sealed in the database; never put a real one in a local or preview instance.
- **Printing:** never print, log or echo a secret value. The server validates its environment at startup, and pino redacts keys, cookies, passwords, tokens, prompts and raw responses.
- **Leaks:** if a secret is committed or pushed, stop and tell the team. Revoke or rotate it first, then remove it.

## Git Guidelines

- **Permission:** do not commit, push, merge, tag or deploy without explicit permission. Never `--force`; after rebasing your own slice branch, push with `--force-with-lease`.
- **One slice, one branch, one pull request,** inside one module ([module rules](docs/implementation/modules/README.md#4-working-rules)). Name branches `<module>/<slice-id>-<slug>` with the module's short name, for example `engine/eng-08-queue-fluid`, start them from `main` and keep them short-lived.
- **Never wait on another module:** build against the contract and its committed fixture. If no fixture covers it, add one in a contract PR (`core/domain`, fixtures and CONTRACTS.md only), reviewed by every affected module and merged before the implementations.
- **PR size and reviews:**
  - keep PRs under 400 changed lines where possible, not counting generated files, fixtures and the lockfile;
  - one approval; engine and scenario slices are also checked against the independent oracle (module 18);
  - a change inside another module's paths also needs a review from that module.
- **Merging:** squash-merge as soon as CI is green; there are no merge windows. A red `main` is fixed first, by reverting the pull request that broke it.
- **Commits:** the PR title becomes the squash commit: `type(<module>): <slice ID> summary`, such as `feat(engine): ENG-08 queue and stream fluid model`. The scope is the module's short name ([modules §4.1](docs/implementation/modules/README.md#41-slices-and-pull-requests)). A title and an optional body, with no `Co-authored-by` or other trailers.
- **PR template:** it asks for the module, slice ID, contracts and fixtures used, tests run, thresholds affected and UI screenshots.

## Problem Solving

- **Root causes first:** reproduce a bug with a failing test, fix the cause rather than the symptom, and keep the test.
- **No unrelated changes:** don't reformat, rename or refactor code outside the slice.
- **Explain decisions:** explain non-obvious choices in the PR description. Record design decisions in the [decision register](docs/ARCHITECTURE.md#13-decision-register) in the same change.
- **Ask, don't guess:** if the docs conflict or a decision isn't recorded, ask.
- **Report honestly:** say what you verified and what you didn't. Label fixture, simulated and estimated figures as such.

## Documentation

- `docs/` holds documentation only. Pushing it to `main` republishes the Pages site, so check the site locally first.
- Keep `docs/.nojekyll`. Without it, Pages runs Jekyll, which mangles the `{{eng:…}}` placeholders and breaks the `.md` links. On Pages, `docs/source-links.js` points Markdown links to GitHub's rendered view.
- `docs/index.html` is the only diagram source. When the note content changes, regenerate the one-page PDF from `index.html#note` ([§15.4](docs/ARCHITECTURE.md#154-one-page-architecture-note)).
- The setup and user guides mark each item as supported, planned or proposed; update the status when something lands.
- When behaviour, commands, paths or scope change, update the affected guide and this file in the same change. Match the docs' British spelling: organiser, utilisation, optimise.

## Maintaining This File

- **Single file:** this is the only instruction file for agents. Don't add `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md` or `.github/copilot-instructions.md`, and don't run generators that create one, such as Claude Code's `/init`. Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md` or `CLAUDE.local.md`, and parallel files drift apart.
- **Size:** keep it under about 200 lines, and link to the docs rather than copying them.
- **Commands:** keep the Commands section limited to scripts that exist, and add each new script, with its slice, in the change that creates it.
