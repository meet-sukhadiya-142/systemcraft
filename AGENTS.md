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

- **Day 1 landed.** `packages/domain` 1.1.0 (`contracts-v1` froze 1.0.0; later changes are marked contract-change); `packages/catalog` with the 13 P0 variant stubs labelled fixture data, an empty Day 1 pricing snapshot, the price map, `PricingProvider` and the edge rules; `packages/engine` (validate, propagate, core capacity and latency; cost stays `UNAVAILABLE` until prices and E1-D3-01); `packages/llm` (fixture transport only), G0 in `packages/quality` and the extraction task in `packages/ai`; `apps/server` (session, meta, catalog, projects, versions, engine runs; it needs PostgreSQL) with its Day 1 stand-ins in `apps/server/src/config/bundles.ts`; `apps/web` (canvas, palette, store, inspector); CI, migrations and the image. Knowledge, prices, scenarios, the optimizer, jobs and the browser worker arrive with their tasks. The documentation site works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/).
- Only the scripts listed under Commands exist. Confirm a script is in `package.json` before running any other `pnpm` command mentioned in the docs.
- Code blocks and expected values in the docs are specifications, not results. Never report a check as passing unless it ran.

## Project Architecture

- **Understand before changing.** Start from a task ID: read the task in your DEV guide, then the contracts it touches.
- **Follow the existing design.** Use the patterns and boundaries below rather than inventing new ones.

### Sources of Truth

On a conflict, the earlier item wins. Flag the conflict and fix both documents in the same change.

1. [ARCHITECTURE.md](docs/ARCHITECTURE.md): the design authority. Decisions live in the [decision register (§1.3)](docs/ARCHITECTURE.md#13-decision-register) and errata in §0; [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope table.
2. [CONTRACTS.md](docs/implementation/CONTRACTS.md): shared types, API, database schema and error codes. They are frozen as `contracts-v1` on Day 1; later changes are `contract-change` commits on the E4 day branch.
3. Owner guides with task IDs and acceptance criteria: [DEV-1 engine](docs/implementation/DEV-1-ENGINE.md), [DEV-2 frontend](docs/implementation/DEV-2-FRONTEND.md), [DEV-3 AI](docs/implementation/DEV-3-AI.md), [DEV-4 platform](docs/implementation/DEV-4-PLATFORM.md).
4. [DAILY-PLAN.md](docs/implementation/DAILY-PLAN.md) (schedule and checkpoints), [INTEGRATION-AND-TESTING.md](docs/implementation/INTEGRATION-AND-TESTING.md) (thresholds and cases), [REPO-AND-STANDARDS.md](docs/implementation/REPO-AND-STANDARDS.md) (layout, CI, environment, conventions), [RISKS-AND-DELIVERY.md](docs/implementation/RISKS-AND-DELIVERY.md) and [COMPONENT-TAXONOMY.md](docs/implementation/COMPONENT-TAXONOMY.md).

### Layout and Owners

Target layout from [REPO §1](docs/implementation/REPO-AND-STANDARDS.md#1-monorepo-layout). Create a directory only with its first real file. Packages use the npm scope `@systemcraft/*`.

| Path | Owner | Contents |
|---|---|---|
| `apps/web` | E2 | React SPA: canvas, inspector, results, scenarios, compare, AI panels, exports, preview worker |
| `apps/server` | E4 | Fastify API, SSE, job runner, database access, tracing |
| `packages/domain` | All four (E4 steward) | Zod schemas and types, error codes, `edgeId()`, LLM task schemas |
| `packages/catalog`, `engine`, `optimizer`, `scenarios` | E1 | Component data and pricing, the pure engine, sizing and search, scenarios |
| `packages/knowledge` | E4, with E1 and E3 | Traits, rules, predicates and reviewed knowledge cards |
| `packages/quality` | E1, E3, E4 | Checks G0 and G4–G8 |
| `packages/llm`, `packages/ai` | E3 | `LLMClient`, budget guard and transports; AI pipelines and versioned prompts |
| `tools/`, `infra/`, `fixtures/api/` | E4 (`tools/probe` and `fixtures/llm/`: E3) | Price snapshot, docs generation, evaluation; Docker, Compose and Caddy |
| `e2e/` | E2 | Playwright suites |
| `docs/` | Everyone | Documentation only, published to GitHub Pages |

### Stack

TypeScript (strict) everywhere, with no Python services, in pnpm workspaces with Turborepo.

- **Web:** React 19, React Flow (`@xyflow/react`), elkjs, Zustand + Immer + zundo, TanStack Query, Tailwind + shadcn/ui, Recharts, Comlink.
- **Server:** Node.js Active LTS (pinned in `.nvmrc` on Day 1), Fastify with SSE, PostgreSQL 16 with Drizzle, pg-boss, Piscina, pino.
- **Shared:** Zod 4 (`zod` 4.6.7; JSON Schema only from its native `z.toJSONSchema()`, GD-23, fixed at the Day 1 freeze, so `fastify-type-provider-zod` is pinned to the version its matrix lists for Zod 4), `@noble/hashes`, and the `openai` npm SDK behind `LLMClient`.
- **Tests:** Vitest, fast-check and Playwright.
- **Ports:** server 3000, Vite 5173, PostgreSQL 5432.

### Architecture Rules

**Deterministic engine**

- One pure engine (`packages/engine`) runs in the browser worker for preview and on the server as the canonical result. The two are hash-compared, so the same input must give the same bits.
- The deterministic packages are `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer` and `scenarios`. In them, use no I/O, clock, randomness, timers, `fetch`, `process`, `Date`, `Math.random`, `Math.pow`, `Math.exp`, `Math.log*`, `Math.sqrt`, trigonometry or `**`. Lint enforces this.
- Follow the [layer rules](docs/implementation/REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1), enforced by `pnpm lint:layers`. For example, `engine` imports only `domain` and `catalog`, and `apps/web` never imports `llm` or `ai`.
- A formula change bumps the engine version and regenerates the goldens in the same commit. E4, the oracle author, reviews engine and scenario commits.

**AI explains, code decides**

- Models never calculate. Every number in AI text binds to stored engine output. Code runs checks G0–G10, ranks and recommends. Nothing changes the user's design until they click Apply.
- Only `packages/llm` (`LLMClient`) talks to a model. Use `LLM_TRANSPORT=fixture` in CI and on the preview, and by default locally. The team's gateway key and live gateway calls stay on approved Crest hosts (`LLM_PROVIDER=crest`). To test the AI code locally before gateway access, set `LLM_TRANSPORT=direct` with `LLM_PROVIDER=openai` and your own `OPENAI_API_KEY`; `LLM_PROVIDER` is the one switch between the two.
- The team shares one $10 budget. Reserve before every paid attempt and reject prompts above 100,000 input tokens. Never send manual or ad hoc prompts to the gateway.
- Prompts are versioned files (`packages/ai/prompts/<task>@vN.md`). A prompt, schema, model or knowledge change reruns the fixture contracts and needs fresh live cases before promotion.
- Knowledge cards are written in the team's own words from official documentation, and a second person reviews each one. Never copy, commit or paste text from the system design books into any AI tool (D-25).

**Scope**

- [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope list. Do not build its Won't items, including:
  - a second simulation engine, live fault injection or SLO and error-budget tooling;
  - grading, community posts or collaboration;
  - multi-cloud, live pricing or infrastructure provisioning.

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
- **Available scripts:**
  - `pnpm build`, `dev`, `typecheck` (also type-checks `e2e/`), `lint` (ESLint and Prettier check), `lint:layers`, `format`, `test` and `contracts`;
  - `test:e2e` (Playwright, E2-D1): run `pnpm build` first; it starts the built server itself (`node apps/server/dist/main.js` with `APP_ENV=local`, `LLM_TRANSPORT=fixture`) and needs `APP_ACCESS_CODE`, `SESSION_SECRET` and a migrated `DATABASE_URL` from the environment or `.env`. Install Chromium once with `pnpm exec playwright install chromium` (REPO §7);
  - `db:up`, `db:down` and `db:migrate` (PostgreSQL 16 in Docker), and `db:generate`;
  - the generators `openapi:gen`, `fixtures:api` and `bundles:manifest`, each with `--check`;
  - `fixtures:new <task> <scenarioId>` (E3-D1-03): writes a validated `fixtures/llm/<task>/<scenarioId>/1.json` skeleton and never overwrites a file;
  - `llm:try "<requirement>"`: one extraction through `LLMClient` with the transport and provider in `.env`: fixtures, or the OpenAI API with your own key (`LLM_TRANSPORT=direct`, `LLM_PROVIDER=openai`). It refuses the gateway, whose calls must reserve in the shared ledger.
- **Not yet available,** planned with their tasks: `test:property`, `test:golden`, `data:check`, `samples:build`, `docs:gen` and the other tools.
- **Before every commit,** run what CI's Checks job runs: `pnpm lint`, `pnpm typecheck`, `pnpm lint:layers`, `pnpm test`, `pnpm contracts`, the generators with `--check`, and `pnpm build`.
  - Database tests need `DATABASE_URL` (`pnpm db:up && pnpm db:migrate`). Without it they skip locally, visibly, and fail in CI.
  - CI runs `pnpm test:e2e` in its own job on `main` and tags; run it locally before a UI change lands. Add `pnpm test:property` and `pnpm test:golden` as they land.
- **Image smoke test** (needs Docker): `docker build -f infra/Dockerfile -t systemcraft:local . && bash infra/smoke.sh systemcraft:local`. On Windows, run it in Git Bash. A check whose producer hasn't landed prints `PENDING`; see REPO §8.
- **One package:** `pnpm --filter @systemcraft/<package> test`.
- **Generated files:** after changing routes, schemas, bundles, samples or reference data, run `pnpm openapi:gen`, `pnpm fixtures:api`, `pnpm bundles:manifest`, `pnpm samples:build` or `pnpm docs:gen`. CI fails on stale artefacts.
- **Never without an explicit request from the owner:** `pnpm probe`, live evaluation runs, `pnpm ledger:opening` or deploys. These spend the shared budget or change shared environments.

## Coding Standards

- **Existing patterns:** deterministic packages return `Issue[]` for invalid input instead of throwing. The server throws only `AppError` with a code registered in CONTRACTS §4. Shared types come from the Zod schemas in `packages/domain`.
- **Meaningful names:** quantities end in a unit suffix (`…Ms`, `…Rps`, `…GB`) and money in `…MicroUsd`. IDs use the GD-11 prefixes and are generated on the server; a hash is never an ID, except the content-addressed `bas_` basis ID.
- **Money and time:** integer micro-USD, with `bigint` in cost arithmetic. Format money only in `apps/web/src/ui/MoneyLink.tsx`. APIs use ISO 8601 UTC.
- **Prices:** use the organiser chart first and AWS reference prices for gaps, each shown with its source link. A missing price makes the cost `UNAVAILABLE`; never estimate one.
- **Health bands:** Healthy below 70%, Warning 70–95% inclusive, Critical above 95%.
- **Text:** render user and model text as plain text and never use `dangerouslySetInnerHTML`. The CSP allows no inline scripts.
- **Policy checks:** a G4 mandatory gap blocks a recommendation. G5 findings are advisory and counted by severity. There is no synthetic weighted score.
- **Reuse before adding:** use existing components and shadcn/ui primitives before writing new ones.
- **Dependencies:** use the libraries in [ARCHITECTURE §4.9](docs/ARCHITECTURE.md#49-technology-stack), and justify any new dependency in the commit body. Add no feature flag or abstraction that the task doesn't need.
- **Comments:** only where needed. Each formula cites its ARCHITECTURE section, and every `TODO` has an issue number and owner.

The full list is in [REPO §12](docs/implementation/REPO-AND-STANDARDS.md#12-code-conventions-specific-to-this-project).

## Testing

- **New behaviour:** add or update tests for the behaviour you change.
- **Before finishing:** run the relevant checks from Commands and report which ones ran.
- **Existing failures:**
  - never weaken, skip or delete a test to get a green build;
  - if a test fails for a reason unrelated to your change, report it to its owner rather than changing it in your change;
  - a broken `main` is fixed before new work starts.
- **Locations:** colocate `*.test.ts`. Property tests go in `packages/*/test/property/`, goldens in `tools/eval/golden/` and end-to-end tests in `e2e/`.
- **Names:** name each test after the case or threshold it proves, such as `B9-07` or `T-23`.
- **Reference values:** I1 at 1,000 RPS costs $3,341.34 a month with a 40.45 ms slowest path. With ALB-only ingress it costs $946.14 and 35.45 ms; PostgreSQL stays at 80%. If these change, explain why in the PR.
- **AI fixtures:** test AI behaviour with labelled fixtures in `fixtures/llm/<task>/<scenarioId>/<attempt>.json`. The "Simulated AI" label stays visible on the preview.

## Security and Secrets

- **Public:** the repository and its Pages site are public, and Git history is permanent.
- **Never commit:**
  - API keys, the gateway origin or host mapping, the CA bundle or invitation details;
  - the original organiser SOP;
  - `.env` files (only `.env.example` with placeholders);
  - `evidence/`, logs, recordings or database dumps.
- **Where real secrets live:** the team password manager, host env files (mode 600) and CI secrets managed by E4 ([REPO §5](docs/implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)). Local and preview environments never hold an LLM key.
- **Printing:** never print, log or echo a secret value. The server validates its environment at startup, and pino redacts keys, cookies, prompts and raw responses.
- **Leaks:** if a secret is committed or pushed, stop and tell the owner. Revoke or rotate it first, then remove it.

## Git Guidelines

- **Permission:** do not commit, push, merge, tag or deploy without explicit permission.
- **One branch per developer per day:** `e1/e1-d<n>-engine`, `e2/e2-d<n>-frontend`, `e3/e3-d<n>-ai` and `e4/e4-d<n>-platform`. The four share one line of commits, and new commits go only at its top.
- **Moving to the top:** `git rebase <top branch> <your branch>`. Every branch tip is already in the line, so this only fast-forwards and takes everyone's changes. Start a new day branch at the top with `git switch -c <branch> <top branch>`.
- **Depending on another developer:** commit your work if it passes the checks (`wip(<scope>): <task ID> <state>` when unfinished), or stash it if it fails. The producer moves to the top and commits the slice you need, with its tests; then you move back to the top and rework against the real code. Fix a gap in a producer's code on the producer's branch, never around it.
- **History:** never amend, squash, reorder or drop commits, and never merge developer branches into each other; a fix is a new commit at the top. Push a rebased branch with `git push --force-with-lease`, never `--force`.
- **Commits:** one task per commit, with a Conventional Commit title that names the task ID, such as `feat(engine): E1-D1-03 canonicalise and hashing`. A message is a title and an optional body, with no `Co-authored-by` or other trailers.
- **`main` changes once a day:** the top branch merges through one pull request with **Create a merge commit**, never squash or rebase-merge (both copy the commits and leave tags such as `contracts-v1` and the day branches off `main`). Tag `day-<n>` on the merge commit.
- **Reviews:** one approval; engine and scenario commits need E4; `contract-change` commits need every affected CODEOWNER. The PR template asks for the task IDs, tests run, thresholds affected and UI screenshots.

## Problem Solving

- **Root causes first:** reproduce a bug with a failing test, fix the cause rather than the symptom, and keep the test.
- **No unrelated changes:** don't reformat, rename or refactor code outside the task.
- **Explain decisions:** explain non-obvious choices in the commit body. Record design decisions in the [decision register](docs/ARCHITECTURE.md#13-decision-register) in the same change.
- **Ask, don't guess:** if the docs conflict or a decision isn't recorded, ask.
- **Report honestly:** say what you verified and what you didn't. Label fixture, simulated and estimated figures as such.

## Documentation

- `docs/` holds documentation only. Pushing it to `main` republishes the Pages site, so check the site locally first.
- Keep `docs/.nojekyll`. Without it, Pages runs Jekyll, which mangles the `{{eng:…}}` placeholders and breaks the `.md` links. On Pages, `docs/source-links.js` points Markdown links to GitHub's rendered view.
- `docs/index.html` is the only diagram source. When the note content changes, regenerate the one-page PDF from `index.html#note` ([§15.4](docs/ARCHITECTURE.md#154-one-page-architecture-note)). `docs/systemcraft-architecture.svg` is an archived baseline; don't update it.
- When behaviour, commands, paths or scope change, update the affected guide and this file in the same change. Match the docs' British spelling: organiser, utilisation, optimise.

## Maintaining This File

- **Single file:** this is the only instruction file for agents. Don't add `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md` or `.github/copilot-instructions.md`, and don't run generators that create one, such as Claude Code's `/init`. Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md` or `CLAUDE.local.md`, and parallel files drift apart.
- **Size:** keep it under about 200 lines, and link to the docs rather than copying them.
- **After the scaffold:** keep the Commands section limited to scripts that exist, and add each new script, with its task, in the change that creates it.
