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

- **Scaffold landed (E4-D1-01), no product code yet.** The documentation site works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/). The monorepo has every package as an empty `src/index.ts` exporting `VERSION`, plus lint, layer, typecheck, build and test tooling. Contracts, the server, the database and CI come with their own tasks.
- **Work is organised by module.** Each module has one owner and a backlog of slices, one pull request each, against `main` ([modules](docs/implementation/modules/README.md)). The Day 1 work is on the shared line (`e4/e4-d1-platform`) until it lands once ([modules §7](docs/implementation/modules/README.md#7-moving-from-the-day-1-line)). The repository uses the layer-first layout ([REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)); the Day 1 code keeps the old `apps` and `packages` folders until PLT-08 moves it in the Day 1 landing pull request.
- **Platform milestone M1 is proposed, not scheduled.** [PLATFORM-ARCHITECTURE.md](docs/PLATFORM-ARCHITECTURE.md) and modules 16–22 describe the multi-user, multi-tenant target after the hackathon. Build none of it before `release-1` (D-34). Open decisions are listed in [PLATFORM §20.2](docs/PLATFORM-ARCHITECTURE.md#202-open-decisions); the hackathon capacity decision is in the [roadmap](docs/implementation/ROADMAP.md#new-scope).
- Only the scripts listed under Commands exist. Confirm a script is in `package.json` before running any other `pnpm` command mentioned in the docs.
- Code blocks and expected values in the docs are specifications, not results. Never report a check as passing unless it ran.

## Project Architecture

- **Understand before changing.** Start from a slice ID (for example `ENG-08`): read the slice in its module guide, then the contracts it touches. Old task IDs such as `E1-D2-01` are aliases ([ID index](docs/implementation/modules/README.md#6-id-index)).
- **Follow the existing design.** Use the patterns and boundaries below rather than inventing new ones.

### Sources of Truth

On a conflict, the earlier item wins. Flag the conflict and fix both documents in the same change.

1. [ARCHITECTURE.md](docs/ARCHITECTURE.md): the design authority. Decisions live in the [decision register (§1.3)](docs/ARCHITECTURE.md#13-decision-register) and errata in §0; [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope table. [PLATFORM-ARCHITECTURE.md](docs/PLATFORM-ARCHITECTURE.md) details the proposed M1 decisions D-34–D-44 without changing earlier ones.
2. [CONTRACTS.md](docs/implementation/CONTRACTS.md): shared types, API, database schema and error codes. They are frozen as `contracts-v1` on Day 1; later changes need a `contract-change` PR. §11 (identity, tenancy, collaboration and onboarding) is planned and lands the same way.
3. Module guides with slice IDs and acceptance criteria: the [module map and working rules](docs/implementation/modules/README.md), then one guide per module in [docs/implementation/modules/](docs/implementation/modules/README.md#2-module-map), numbered in implementation order (`01-platform.md` … `22-provider-keys.md`; 16–22 are proposed for M1).
4. [ROADMAP.md](docs/implementation/ROADMAP.md) (schedule and checkpoints), [INTEGRATION-AND-TESTING.md](docs/implementation/INTEGRATION-AND-TESTING.md) (thresholds and cases), [REPO-AND-STANDARDS.md](docs/implementation/REPO-AND-STANDARDS.md) (layout, CI, environment, conventions), [RISKS-AND-DELIVERY.md](docs/implementation/RISKS-AND-DELIVERY.md), [COMPONENT-TAXONOMY.md](docs/implementation/COMPONENT-TAXONOMY.md), [TEST-SCENARIOS.md](docs/implementation/TEST-SCENARIOS.md) (planned scenarios), [SETUP-GUIDE.md](docs/SETUP-GUIDE.md) and [USER-GUIDE.md](docs/USER-GUIDE.md).

### Layout and Owners

Target layout from [REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout). Create a directory only with its first real file. Packages use the npm scope `@systemcraft/*`.

Each path belongs to one module and its owner; the full table is [ownership by path](docs/implementation/modules/README.md#ownership-by-path).

| Path | Module (owner) | Contents |
|---|---|---|
| `frontend` | Editor and Results (E2); each feature's screens belong to its module | React SPA: canvas, inspector, results, scenarios, compare, AI panels, exports, preview worker |
| `backend` | Platform kernel (E4); each module owns its routes, services and tables | Fastify API, SSE, job runner, tracing; `src/core/` kernel and `src/modules/<module>/` |
| `database` | Platform (E4); each module owns its schema file | Drizzle schema per module, client, tenancy helpers, migrations, seed, roles |
| `core/domain` | Platform steward (E4); every module owner approves its own schemas | Zod schemas and types, error codes, `edgeId()`, LLM task schemas |
| `core/catalog` | Catalog (E4; E1 reviews the code) | Component data and pricing, `PricingProvider`, edge rules |
| `core/engine` | Engine (E1) | The pure engine |
| `core/optimizer`, `core/scenarios` | Scenarios (E1) | Sizing and search, scenarios |
| `core/knowledge` | Knowledge (E4, with E1 and E3 as card authors) | Traits, rules, predicates and reviewed knowledge cards |
| `core/quality` | Knowledge (G4, G5), AI assistant (G0, G6, G7), AI decisions (G8) | Checks G0 and G4–G8 |
| `ai/llm`, `ai/pipelines` | LLM; AI assistant and AI decisions (E3) | `LLMClient`, budget guard and transports; AI pipelines and versioned prompts |
| `core/collab` | Collaboration (E2) | The shared Yjs document, its projection to `ArchitectureDoc` and invariant repair |
| `tools/`, `infra/`, `core/domain/fixtures/api/` | Platform, Catalog and Evaluation (E4); `tools/probe` and `ai/fixtures/`: LLM (E3) | Price snapshot, docs generation, evaluation; Docker, Compose and Caddy |
| `tests/e2e/` | Each module's journeys; the judge path: Evaluation | Playwright suites |
| `docs/` | The module whose behaviour it describes | Documentation only, published to GitHub Pages |

### Stack

TypeScript (strict) everywhere, with no Python services, in pnpm workspaces with Turborepo.

- **Web:** React 19, React Flow (`@xyflow/react`), elkjs, Zustand + Immer + zundo, TanStack Query, Tailwind + shadcn/ui, Recharts, Comlink.
- **Server:** Node.js Active LTS (pinned in `.nvmrc` on Day 1), Fastify with SSE, PostgreSQL 16 with Drizzle, pg-boss, Piscina, pino.
- **Shared:** Zod (major version fixed at the Day 1 freeze, GD-23), `@noble/hashes`, and the `openai` npm SDK behind `LLMClient`.
- **Collaboration:** Yjs with Hocuspocus (the server inside the API process on `@fastify/websocket`, the provider in the web app); passwords use Node's built-in `crypto.scrypt` (D-31, D-32).
- **Tests:** Vitest, fast-check and Playwright.
- **Ports:** server 3000, Vite 5173, PostgreSQL 5432.

### Architecture Rules

**Deterministic engine**

- One pure engine (`core/engine`) runs in the browser worker for preview and on the server as the canonical result. The two are hash-compared, so the same input must give the same bits.
- The deterministic packages are `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer` and `scenarios`. In them, use no I/O, clock, randomness, timers, `fetch`, `process`, `Date`, `Math.random`, `Math.pow`, `Math.exp`, `Math.log*`, `Math.sqrt`, trigonometry or `**`. Lint enforces this.
- Follow the [layer rules](docs/implementation/REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1), enforced by `pnpm lint:layers`. For example, `engine` imports only `domain` and `catalog`, and `frontend` never imports `llm` or `ai`.
- A formula change bumps the engine version and regenerates the goldens in the same PR. E4, the oracle author, reviews engine and scenario PRs.

**AI explains, code decides**

- Models never calculate. Every number in AI text binds to stored engine output. Code runs checks G0–G10, ranks and recommends. Nothing changes the user's design until they click Apply.
- Only `ai/llm` (`LLMClient`) talks to the model gateway. Use `LLM_TRANSPORT=fixture` locally, in CI and on the preview; live calls happen only on approved Crest hosts.
- The team shares one $10 budget. Reserve before every paid attempt and reject prompts above 100,000 input tokens. Never send manual or ad hoc prompts to the gateway.
- Prompts are versioned files (`ai/pipelines/prompts/<task>@vN.md`). A prompt, schema, model or knowledge change reruns the fixture contracts and needs fresh live cases before promotion.
- Knowledge cards are written in the team's own words from official documentation, and a second person reviews each one. Never copy, commit or paste text from the system design books into any AI tool (D-25).

**Workspaces and live editing**

- Every project belongs to a workspace (the tenant). Resolve each ID through `requireProject`, which returns 404 for another workspace, and query inside `withTenant`; only the dispatcher, sweeper and boot reclaim use `withSystem`. Keep the T-25 isolation suite green (D-31).
- The shared Yjs document is a project's live state: the editor store writes through it, and only the server creates versions and applies AI results. Only `core/collab` and the `collab` folders of the apps import `yjs` or `@hocuspocus/*` (D-32).
- **Proposed for M1 (D-35–D-44).** Platform administrators see workspace metadata, never content. Workspace AI providers are an endpoint and a key entered by owners or admins, with no model data: the endpoint must be a public HTTPS host, and the key is bound to it, write-only, sealed at rest and used only by that workspace's jobs, with no fallback between keys. OpenAI routes: A§2.2 (errata 2026-12-21). Settings come from `req.ctx.config` (code default → platform → workspace, clamped to code bounds). Community posts are copies. Every number in an approach comes from an engine run. Queue limits and fairness are per workspace.

**Scope**

- [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope list. Do not build its Won't items, including:
  - a second simulation engine, live fault injection or SLO and error-budget tooling;
  - grading, community posts, a public gallery or public share links;
  - comments, offline editing, SSO or OAuth sign-in, email delivery or billing;
  - multi-cloud, live pricing or infrastructure provisioning.
- These stay out of the hackathon. Milestone M1 proposes some of them (email delivery, discussions, community posts) for after `release-1`; do not start them early.

## Commands

The documentation site works today with no install:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs   # http://127.0.0.1:8080/
```

Setup ([REPO §7](docs/implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01)). Node is pinned to 26 in `.nvmrc` and pnpm to 12.30.1 in `packageManager`:

```sh
nvm install && nvm use                     # reads .nvmrc
npm install -g pnpm@12.30.1                # Corepack is not assumed
pnpm install --frozen-lockfile
cp .env.example .env                       # fill local placeholders only (REPO §5)
```

- **Registry: public npm only.** Install from `https://registry.npmjs.org/` on every machine; Windows, CI and Docker cannot reach a corporate mirror. `pnpm-workspace.yaml` commits the registry and `.npmrc` is git-ignored. If this machine's npm config points at a mirror, override it for the project only (`npm_config_userconfig` to a file with just the registry line, plus `npm_config_registry` and `pnpm_config_registry`), never with `npm config set`. Before installing, `npm config get registry` and `pnpm config get registry` must print the public URL, and nothing in the lockfile may name a mirror. On a public-registry error, stop and ask; never disable TLS checks. Details in [REPO §2](docs/implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration).
- **No global installs?** Keep Node and pnpm in a git-ignored `.toolchain/` and source its `env.sh` before every command (REPO §2).
- **Available scripts** (checked against `package.json` on `main`): `pnpm build`, `typecheck`, `lint` (ESLint and Prettier check), `lint:layers`, `format` and `test`. The Day 1 line adds more; M1 proposes `dev:api`, `dev:worker`, `admin:grant` and `load:run` ([REPO §2](docs/implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)). Not yet available, and planned with their tasks: `db:*`, `dev`, `contracts`, `test:property`, `test:golden`, `test:e2e`, the generators and the tools.
- **Before every PR,** run what CI runs. Today that is `pnpm lint`, `pnpm typecheck`, `pnpm lint:layers`, `pnpm test` and `pnpm build`; add `pnpm contracts`, `pnpm test:property`, `pnpm test:golden` and `pnpm test:e2e` as they land.
- **One package:** `pnpm --filter @systemcraft/<package> test`.
- **Generated files:** after changing routes, schemas, bundles, samples or reference data, run `pnpm openapi:gen`, `pnpm bundles:manifest`, `pnpm samples:build` or `pnpm docs:gen`. CI fails on stale artefacts.
- **Never without an explicit request from the owner:** `pnpm probe`, live evaluation runs, `pnpm ledger:opening` or deploys. These spend the shared budget or change shared environments.

## Coding Standards

- **Existing patterns:** deterministic packages return `Issue[]` for invalid input instead of throwing. The server throws only `AppError` with a code registered in CONTRACTS §4. Shared types come from the Zod schemas in `core/domain`.
- **Meaningful names:** quantities end in a unit suffix (`…Ms`, `…Rps`, `…GB`) and money in `…MicroUsd`. IDs use the GD-11 prefixes and are generated on the server; a hash is never an ID.
- **Money and time:** integer micro-USD, with `bigint` in cost arithmetic. Format money only in `frontend/src/shared/ui/MoneyLink.tsx`. APIs use ISO 8601 UTC.
- **Prices:** use the organiser chart first and AWS reference prices for gaps, each shown with its source link. A missing price makes the cost `UNAVAILABLE`; never estimate one.
- **Health bands:** Healthy below 70%, Warning 70–95% inclusive, Critical above 95%.
- **Text:** render user and model text as plain text and never use `dangerouslySetInnerHTML`. The CSP allows no inline scripts.
- **Policy checks:** a G4 mandatory gap blocks a recommendation. G5 findings are advisory and counted by severity. There is no synthetic weighted score.
- **Reuse before adding:** use existing components and shadcn/ui primitives before writing new ones.
- **Dependencies:** use the libraries in [ARCHITECTURE §4.9](docs/ARCHITECTURE.md#49-technology-stack), and justify any new dependency in the PR. Add no feature flag or abstraction that the task doesn't need.
- **Comments:** only where needed. Each formula cites its ARCHITECTURE section, and every `TODO` has an issue number and owner.

The full list is in [REPO §12](docs/implementation/REPO-AND-STANDARDS.md#12-code-conventions-specific-to-this-project).

## Testing

- **New behaviour:** add or update tests for the behaviour you change.
- **Before finishing:** run the relevant checks from Commands and report which ones ran.
- **Existing failures:** never weaken, skip or delete a test to get a green build. If a test fails for a reason unrelated to your change, report it to its owner rather than changing it. A broken `main` is fixed before new work starts.
- **Planned scenarios:** [TEST-SCENARIOS.md](docs/implementation/TEST-SCENARIOS.md) catalogues planned validation scenarios. None has run, so never cite one as evidence.
- **Locations:** write code only in your module's folders: `frontend/src/features/<module>/`, `backend/src/modules/<module>/` and `database/src/schema/<module>.ts` ([REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)). Colocate `*.test.ts`. Property tests go in `core/*/test/property/`, goldens in `tools/eval/golden/` and end-to-end tests in `tests/e2e/`.
- **Names:** name each test after the case or threshold it proves, such as `B9-07` or `T-23`.
- **Reference values:** I1 at 1,000 RPS costs $3,341.34 a month with a 40.45 ms slowest path. With ALB-only ingress it costs $946.14 and 35.45 ms; PostgreSQL stays at 80%. If these change, explain why in the PR.
- **AI fixtures:** test AI behaviour with labelled fixtures in `ai/fixtures/<task>/<scenarioId>/<attempt>.json`. The "Simulated AI" label stays visible on the preview.

## Security and Secrets

- **Public:** the repository and its Pages site are public, and Git history is permanent.
- **Never commit:**
  - API keys, the gateway origin or host mapping, the CA bundle or invitation details;
  - the original organiser SOP;
  - `.env` files (only `.env.example` with placeholders);
  - `evidence/`, logs, recordings or database dumps.
- **Where real secrets live:** the team password manager, host env files (mode 600) and CI secrets managed by E4 ([REPO §5](docs/implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)). Local and preview environments never hold an LLM key. Workspace provider keys (M1, D-44) live only sealed in the database; never put a real one in a local or preview instance.
- **Printing:** never print, log or echo a secret value. The server validates its environment at startup, and pino redacts keys, cookies, passwords, tokens, prompts and raw responses.
- **Leaks:** if a secret is committed or pushed, stop and tell the owner. Revoke or rotate it first, then remove it.

## Git Guidelines

- **Permission:** do not commit, push, merge, tag or deploy without explicit permission. Never `--force`; after rebasing your own slice branch, push with `--force-with-lease`.
- **One slice, one branch, one pull request,** inside one module ([module rules](docs/implementation/modules/README.md#4-working-rules)). Name branches `<module>/<slice-id>-<slug>` with the module name and no number, for example `engine/eng-08-queue-fluid`, start them from `main` and keep each under a day.
- **Never wait on another module:** build against the contract and its committed fixture. If no fixture covers it, add one in a contract PR (`core/domain`, fixtures and CONTRACTS.md only), approved by every affected module owner and merged before the implementations.
- **PR size and reviews:**
  - keep PRs under 400 changed lines where possible, not counting generated files, fixtures and the lockfile;
  - one approval from the module owner; engine and scenario slices also need E4;
  - a change inside another module's paths needs that module's owner.
- **Merging:** squash-merge as soon as CI is green; there are no merge windows. A red `main` is fixed first, by reverting the pull request that broke it.
- **Commits:** the PR title becomes the squash commit: `type(<module>): <slice ID> summary`, such as `feat(engine): ENG-08 queue and stream fluid model`. A title and an optional body, with no `Co-authored-by` or other trailers.
- **PR template:** it asks for the module, slice ID, contracts and fixtures used, tests run, thresholds affected and UI screenshots.

## Problem Solving

- **Root causes first:** reproduce a bug with a failing test, fix the cause rather than the symptom, and keep the test.
- **No unrelated changes:** don't reformat, rename or refactor code outside the task.
- **Explain decisions:** explain non-obvious choices in the PR description. Record design decisions in the [decision register](docs/ARCHITECTURE.md#13-decision-register) in the same change.
- **Ask, don't guess:** if the docs conflict or a decision isn't recorded, ask.
- **Report honestly:** say what you verified and what you didn't. Label fixture, simulated and estimated figures as such.

## Documentation

- `docs/` holds documentation only. Pushing it to `main` republishes the Pages site, so check the site locally first.
- Keep `docs/.nojekyll`. Without it, Pages runs Jekyll, which mangles the `{{eng:…}}` placeholders and breaks the `.md` links. On Pages, `docs/source-links.js` points Markdown links to GitHub's rendered view.
- `docs/index.html` is the only diagram source. When the note content changes, regenerate the one-page PDF from `index.html#note` ([§15.4](docs/ARCHITECTURE.md#154-one-page-architecture-note)). `docs/systemcraft-architecture.svg` is an archived baseline; don't update it.
- The setup and user guides mark each item as supported, planned or proposed; update the status when something lands.
- When behaviour, commands, paths or scope change, update the affected guide and this file in the same change. Match the docs' British spelling: organiser, utilisation, optimise.

## Maintaining This File

- **Single file:** this is the only instruction file for agents. Don't add `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md` or `.github/copilot-instructions.md`, and don't run generators that create one, such as Claude Code's `/init`. Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md` or `CLAUDE.local.md`, and parallel files drift apart.
- **Size:** keep it under about 200 lines, and link to the docs rather than copying them.
- **After the scaffold:** keep the Commands section limited to scripts that exist, and add each new script, with its task, in the change that creates it.
