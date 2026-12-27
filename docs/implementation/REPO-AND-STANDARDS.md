# Repository and development standards

> Read before writing code. Modules 01–04 are built (each module guide's build status says what is not), and the root scripts in [§2](#2-workspace-and-build-configuration) and the CI stages marked as built in [§8](#8-ci-pipeline-githubworkflowsciyml-gd-2) run today; every other script and stage is **planned** and arrives with its slice. Every secret is a placeholder; nobody commits a real value.

## 1. Monorepo layout

`systemcraft/` is the root of **one public development repository**, [meet-sukhadiya-142/systemcraft](https://github.com/meet-sukhadiya-142/systemcraft), not a docs submodule. It holds the tooling scaffold (§2) beside `README.md`, `AGENTS.md` and `docs/`. See [local preview, publishing and setup](../index.html#setup). The static HTML has no build, API or external runtime assets. **GitHub Pages** deploys `docs/` from `main` to <https://meet-sukhadiya-142.github.io/systemcraft/>. `docs/.nojekyll` keeps files unchanged, and `docs/source-links.js` opens Markdown links in GitHub's rendered view there. The planned Fastify `/docs` Swagger endpoint is unrelated.

Everything committed is public, including history and the Pages site. Never commit a key, the gateway origin or host mapping, the signing CA bundle, invitation details, the original SOP or staging research. Operational evidence belongs in `evidence/` on approved local storage, excluded from Git by `.gitignore`. Share records only through the approved submission channel. If a secret is pushed, revoke it before removing it; history and forks keep it. Enable GitHub secret scanning and push protection in the repository's security settings.

**Target layout: layer first, then module.** Each top-level folder is one layer with one job, and inside each layer every module has its own folder. A slice therefore writes its code directly into its module's folders and touches no other module's files ([module guides, ownership by path](./modules/README.md#ownership-by-path)). The numbers on the right are the owning modules (build order, [module map](./modules/README.md#2-module-map)). Create a module's folders only with its first real implementation or test. Never place the SPA, migrations, scripts or test suites under `docs/`.

<!-- paths:keep -->
```text
systemcraft/
├─ frontend/                   @systemcraft/web · React SPA (Vite)
│  ├─ index.html, vite.config.ts, tsconfig.json, package.json
│  └─ src/
│     ├─ app/                  main.tsx, App.tsx, providers.tsx, routes.tsx (one line per feature)              04
│     ├─ shared/               api/ (client, queries), store/ (project store, undo), ui/ (design system)        04, 16
│     ├─ workers/              the engine preview worker                                                         05
│     └─ features/             one folder per module; index.ts exports its routes and public components
│        ├─ editor/            canvas, palette, inspector, workload, export                                      04
│        ├─ results/           results panels, canvas overlays, run inspector                                    05
│        ├─ identity/          sign-in, workspace switcher, members, invitations                                 06
│        ├─ jobs/              job stream and state, traces, replay picker                                       08
│        ├─ ai/                draft, Advisor, report, Architect, reviewer findings                          11, 13
│        ├─ scenarios/         scenario bar, compare                                                             12
│        ├─ collab/            presence, cursors, live editing                                                   16
│        ├─ onboarding/        start screen, samples, welcome, tour, checklist                                   15
│        └─ admin/, accounts/, requirements/, approaches/, community/, ai-provider/  extended: 07, 06, 14, 13, 17, 09
├─ backend/                    @systemcraft/server · Fastify API and job workers (ROLE=api, worker or all)
│  ├─ package.json (subpath imports #core/*, #modules/*), tsup.config.ts, bundles.manifest.json
│  ├─ src/
│  │  ├─ main.ts               entry: configuration, bundles, the app for ROLE                                   01
│  │  ├─ core/                 config/, http/ (app, errors, health, meta, static), security/, compute/, migrate.ts 01
│  │  └─ modules/              index.ts registers one Fastify plugin per module; each folder holds index.ts,
│  │                           routes/ and its services
│  │     ├─ catalog/ 02 · engine/ 03 · editor/ 04 · knowledge/ 10 · identity/ 06 · jobs/ 08
│  │     ├─ scenarios/ 12 · collab/ 16 · onboarding/ 15
│  │     └─ Extended: admin/ 07 · accounts/ 06 · ops/ 01 · requirements/ 14 · approaches/ 13 · community/ 17
│  │        · ai-provider/ 09
│  └─ test/                    integration tests against PostgreSQL (app.inject()), one folder per module;
│                              isolation/ is the T-25 suite                                                     06
├─ database/                   @systemcraft/db · the only code that talks to PostgreSQL directly
│  ├─ package.json, drizzle.config.ts
│  ├─ src/                     client.ts, migrate.ts, migrator.ts (01); tenant.ts: withTenant, withSystem (06)
│  │  └─ schema/               one file per module (editor.ts, engine.ts, jobs.ts, …), re-exported by index.ts
│  ├─ migrations/              generated SQL, committed; one migration per pull request                          01
│  ├─ seed/                    sample projects                                                                   15
│  ├─ init/                    database roles                                                                    01
│  └─ test/                    schema contract (contract check 13) and row-level security checks             01, 06
├─ ai/                         everything that talks to a language model
│  ├─ llm/                     @systemcraft/llm · LLMClient, transports, budget, limiter, credentials            09, 01
│  ├─ pipelines/               @systemcraft/ai · draft, Advisor, report, Architect, review, approaches;
│  │                           prompts/<task>@vN.md                                                          11, 13
│  └─ fixtures/                recorded model responses: <task>/<scenarioId>/<attempt>.json, index.json          09
├─ core/                       pure TypeScript shared by frontend and backend: no I/O, no clock, no randomness
│  ├─ domain/                  @systemcraft/domain · schemas, types, errors, IDs; fixtures/ incl. api/        01 steward
│  ├─ catalog/                 @systemcraft/catalog · loaders, PricingProvider, edge rules; data/                02
│  ├─ engine/                  @systemcraft/engine · validate, propagate, capacity, latency, cost, verdict        03
│  ├─ knowledge/               @systemcraft/knowledge · traits, rules, cards, predicates, patterns; data/    10, 13
│  ├─ quality/                 @systemcraft/quality · checks G0–G10                                      10, 11, 13
│  ├─ optimizer/               @systemcraft/optimizer · sizer, moves, enumerator, certificates                   12
│  ├─ scenarios/               @systemcraft/scenarios · comparisons, ranking, approach matrix                12, 13
│  └─ collab/                  @systemcraft/collab · shared-document model (Yjs)                                 16
├─ tools/                      CLIs, never bundled into frontend or backend: pricing-snapshot/ 02 · docs-gen/ 02 ·
│                              eval/ (golden/, suites/, report/) 18 · probe/ 09 · admin/ extended 07
├─ tests/                      suites that span layers
│  ├─ e2e/                     Playwright: each module's journeys, the judge path, cross-runtime, CSP, perf/  04, 18
│  └─ load/                    k6 load phases and the capacity report (extended)                                 01
├─ infra/                      Dockerfile, docker-compose.yml (+ .dev.yml, .preview.yml, .t1.yml), compose.env.example,
│                              app.env.*.example, Caddyfile, backup.sh, smoke.sh; extended: backup/ (restore-drill.sh) 01
├─ docs/                       index.html (diagram source), pricing.html, site.css, explorer.js, prices.js, source-links.js,
│                              .nojekyll, ARCHITECTURE.md, hackathon2_api_sop.md (SOP summary), implementation/,
│                              systemcraft-architecture-note.pdf
├─ evidence/                   future local records: stages/, release/, eval/ (not committed or published)
├─ .github/                    workflows/ci.yml, CODEOWNERS, pull_request_template.md
├─ README.md, AGENTS.md        project entry; shared instructions for developers and coding agents
└─ package.json, pnpm-workspace.yaml, turbo.json, tsconfig.base.json, eslint.config.js, .prettierrc, .dependency-cruiser.cjs,
   vitest.config.ts (one project per package), playwright.config.ts, .nvmrc, .env.example, .gitignore, .gitattributes,
   .dockerignore
```
<!-- /paths:keep -->

**Folders and packages.** Package names do not follow folder names, so moving a folder never changes an import between packages.

| Folder | Package | Imported by |
|---|---|---|
| `frontend/` | `@systemcraft/web` | Nothing: it is the browser application |
| `backend/` | `@systemcraft/server` | Nothing: it is the server application |
| `database/` | `@systemcraft/db` | `backend` and `tools` only |
| `ai/llm/` | `@systemcraft/llm` | `ai/pipelines`, `backend`, `tools` |
| `ai/pipelines/` | `@systemcraft/ai` | `backend`, `tools` |
| `core/<name>/` | `@systemcraft/<name>` | Each other within the layer rules (§3), `frontend`, `backend`, `ai/pipelines`, `tools` |
| `tools/<name>/` | `@systemcraft/<name>` | Nothing: each tool is a CLI |
| `ai/fixtures/`, `tests/e2e/`, `tests/load/` | Not packages | Read by the LLM fixture transport, Playwright and k6 |

**Inside each layer.** Every module looks the same wherever it appears:

- **Backend module** (`backend/src/modules/<module>/`). `index.ts` exports the module's Fastify plugin and the service functions other modules may call; `routes/<name>.ts` holds one route group with its Zod schemas; services and helpers sit beside them as plain `.ts` files; unit tests sit beside the code as `*.test.ts`, and tests that need PostgreSQL go in `backend/test/<module>/`. Other modules import only `#modules/<module>` (the `index.ts`), never a file inside the folder. `backend/src/core/` imports no module except through `backend/src/modules/index.ts`.
- **Frontend feature** (`frontend/src/features/<module>/`). `index.ts` exports the feature's routes and public components; components are `PascalCase.tsx`, hooks `useName.ts`; the feature's API hooks and local state live inside it; tests sit beside the code. A feature imports `frontend/src/shared/`, `core/` packages and other features' `index.ts` only; `shared/` never imports a feature; `app/` composes the features. Imports inside the app use the `@/` alias for `frontend/src/`.
- **Database** (`database/`). One schema file per module in `src/schema/<module>.ts`, re-exported by `src/schema/index.ts`; `drizzle-kit` generates `migrations/` from `drizzle.config.ts`, one migration per pull request; `src/tenant.ts` is the only way to open a tenant transaction; `seed/` holds sample projects and `init/` the database roles.
- **Core and AI packages** (`core/<name>/`, `ai/<name>/`). `src/index.ts` is the public API; committed data lives in `data/` (catalog, knowledge) or `config/` (LLM rates cards); generative tests live in `test/property/` and `test/fuzz/`; contract samples live in `core/domain/fixtures/`.
- **Tests.** Unit tests sit beside the code (`*.test.ts`). Server integration tests are in `backend/test/`, database checks in `database/test/`, browser journeys in `tests/e2e/`, load phases in `tests/load/` and goldens in `tools/eval/golden/`.
- **Names.** Folders and files use `kebab-case`, React components `PascalCase.tsx`. A module keeps the same folder name in every layer (`frontend/src/features/scenarios/`, `backend/src/modules/scenarios/`, `database/src/schema/scenarios.ts`), as listed in each module guide's **Paths** row.

**Earlier layout (retired).** The scaffold already uses this layout. An earlier plan placed code in `apps/` and `packages/` on a shared branch; that plan is retired and no code exists in it ([modules §6](./modules/README.md#7-moving-from-the-day-1-line)). The table only translates old paths that still appear in older notes. Every slice writes directly into the folders above, and [PLT-08](./modules/01-platform-and-operations.md#plt-08) sets up the module seams.

<!-- paths:keep -->
| Old path | Path now |
|---|---|
| `apps/web/src/{app, api, store, ui, workers}` | `frontend/src/{app, shared/api, shared/store, shared/ui, workers}` |
| `apps/web/src/{canvas, palette, inspector, workload, export}` | `frontend/src/features/editor/` |
| `apps/web/src/{results, run-inspector}`, `apps/web/src/canvas/overlays` | `frontend/src/features/results/` |
| `apps/web/src/{sse, trace}`, `apps/web/src/ai/{ReplayPicker, JobStateChip}.tsx` | `frontend/src/features/jobs/` |
| `apps/web/src/{scenarios, compare, ai, identity, collab, onboarding, samples}` | `frontend/src/features/<module>/` |
| `apps/server/src/{main.ts, config, http, security, compute}` | `backend/src/main.ts`, `backend/src/core/` |
| `apps/server/src/{services, jobs, sse, events, tracing, tools}`, `apps/server/src/http/routes/<name>.ts` | `backend/src/modules/<module>/`, with routes in `routes/<name>.ts` |
| `apps/server/src/db`, `apps/server/seed`, `infra/initdb` | `database/src`, `database/migrations`, `database/seed`, `database/init` |
| `packages/{domain, catalog, knowledge, engine, quality, optimizer, scenarios, collab}` | `core/<name>` |
| `packages/llm`, `packages/ai`, `fixtures/llm` | `ai/llm`, `ai/pipelines`, `ai/fixtures` |
| `fixtures/api` | `core/domain/fixtures/api` |
| `e2e`, `tools/load` | `tests/e2e`, `tests/load` |
<!-- /paths:keep -->

**Line endings.** `.gitattributes` sets `* text=auto eol=lf` and forces LF for shell scripts, SQL, YAML, the Dockerfile and Caddyfiles, so Windows checkouts keep the files that run inside Linux containers intact. It is on `main` before anyone clones on Windows. Import paths must match file-name case exactly, because Linux CI is case-sensitive.

The tree is the A§4.4 layout (errata 2026-12-21, repository layout); `tools/`, `tests/` and `ai/fixtures/` add no runtime component. Book files, real prompts from live runs, database dumps, `.env` files and `tools/pricing-snapshot/cache/` are git-ignored and never committed.

## 2. Workspace and build configuration

| File | Content |
|---|---|
| `package.json` | `"private": true`, `"type": "module"`, `"packageManager": "pnpm@12.30.1"`, `"engines": { "node": "26" }` (the Active LTS major [GD-1]); scripts below |
| `pnpm-workspace.yaml` | `packages: [frontend, backend, database, ai/llm, ai/pipelines, core/*, tools/*]` and `registry: https://registry.npmjs.org/` (see **Registry** below); `allowBuilds` records which dependency install scripts may run (`esbuild: false`: its binary ships as an optional dependency; `@embedded-postgres/<platform>: true`: restores the symlinks of the PostgreSQL libraries). pnpm 12 fails the install on an unlisted install script, and refuses versions younger than its minimum release age: pin an older version rather than adding a `minimumReleaseAgeExclude` entry (this is why `vite` is pinned) |
| `vitest.config.ts` | One Vitest project per workspace package, named after the package (for example `@systemcraft/web` for `frontend/`), so `pnpm --filter @systemcraft/<package> test` runs one package. Replaces `vitest.workspace.ts`, which current Vitest no longer reads. Package scripts pass `--passWithNoTests`; the root run fails when there are no tests at all |
| `turbo.json` | Tasks `build` (dependsOn `^build`, outputs `dist/**`), `typecheck`, `lint`, `test`, `dev` (persistent, no cache, `passThroughEnv: ["DATABASE_URL"]`, because Turborepo's strict environment mode would drop the URL that `pnpm dev` sets for the embedded database); `globalDependencies: ["tsconfig.base.json"]`, so a change to the base config invalidates every cached result instead of replaying a stale pass |
| `tsconfig.base.json` | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `target ES2022`, `module`/`moduleResolution` `NodeNext` (`frontend` overrides to `Bundler`) |
| Imports inside an app | `frontend`: the `@/` alias for `frontend/src/` (`paths` in `frontend/tsconfig.json` and `resolve.alias` in Vite). dependency-cruiser cannot resolve this alias, so a file that `lint:layers` must follow (for example `src/main.tsx`) uses a relative import. `backend`: Node subpath imports `#core/*` and `#modules/*` in `backend/package.json` (`imports`), which `tsx`, `tsup` and TypeScript all resolve. A module is imported only through its `index.ts` (§3) |
| Package `exports` | Internal packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`): Vite compiles them for the web; `tsx` runs them in development; `tsup` bundles them into the server and tool outputs |
| `backend/tsup.config.ts` | Entries `src/main.ts`, `src/core/compute/worker.ts`, `src/core/migrate.ts` (runs the `@systemcraft/db` migrator), `src/modules/jobs/ledger-opening.ts`; `noExternal: [/^@systemcraft\//]`; copies `database/migrations/` and data bundles into `dist/` |
| `database/drizzle.config.ts` | Schema `src/schema/index.ts`, output `migrations/`, dialect PostgreSQL; `pnpm db:generate` and `pnpm db:migrate` run it through `pnpm --filter @systemcraft/db` |
| `frontend/vite.config.ts` | Dev server on 5173 (`strictPort`) with `server.proxy` sending `/api`, `/healthz` and `/readyz` to `http://localhost:3000` (SSE passes through); `resolve.alias` `@` → `src`; worker format `es` |

**Registry: public npm only.** Every package is installed from `https://registry.npmjs.org/`, on every machine. Windows laptops, CI and Docker builds cannot reach a corporate mirror, so nothing may depend on one.

- `pnpm-workspace.yaml` commits the registry, and the Dockerfile's `deps` stage copies it with the lockfile.
- A developer machine whose npm config points at a mirror overrides it for this project only, never globally: set `npm_config_userconfig` to a file containing only `registry=https://registry.npmjs.org/`, and set `npm_config_registry` and `pnpm_config_registry` to the same URL. Check with `npm config get registry`, `pnpm config get registry` and `npm config get userconfig` before the first install and after every dependency change. Do not run `npm config set`, `pnpm config set` or `npm login`.
- `.npmrc` is git-ignored (pnpm keeps credentials there, and this repository needs none).
- `pnpm-lock.yaml` and every change are searched for the mirror's host name before a merge: there must be no match, and any URL in the lockfile must be on `registry.npmjs.org`.
- If the public registry is unreachable or reports a certificate error, stop and tell the team. Never fall back to a mirror, disable `strict-ssl` or set `NODE_TLS_REJECT_UNAUTHORIZED=0`.

**Project-local toolchain (the default on laptops).** `scripts/setup.sh` and `scripts/setup.ps1` always install the pinned Node and pnpm into `.toolchain/` at the repository root, even when nvm or a system Node exists ([PLT-13](./modules/01-platform-and-operations.md#plt-13)). The folder is git-ignored and Docker-ignored and also holds the npm and pnpm caches, the pnpm store, the Playwright browsers, an optional corporate root (`certs/extra-ca.pem`) and the embedded database (`pgdata/`); `scripts/teardown.*` deletes it. `.toolchain/env.sh` (`env.ps1` on Windows) sets `PATH`, those caches and the registry variables above for one shell; `scripts/dev.* --run <command>` uses it for one command. ESLint, Prettier, TypeScript, Vitest, Turborepo and dependency-cruiser ignore it. CI and Docker install Node and pnpm their own way (§7, §10).

**Root scripts** (all run through Turborepo where it applies). `dev`, `start`, `doctor`, `build`, `typecheck`, `lint`, `lint:layers`, `format`, `test`, `contracts`, `openapi:gen`, `bundles:manifest`, `pricing:build`, `pricing:verify`, `data:check`, `knowledge:check`, `llm:check`, `llm:try`, `fixtures:new`, `probe`, the `db:*` and the `ci:*` scripts exist; the others arrive with their slices. Scripts that need a database run through `tools/setup/with-db.mjs`, which uses `DATABASE_URL` or starts and stops the embedded PostgreSQL around the command:

| Script | Does |
|---|---|
| `pnpm dev` | `tools/setup/dev.mjs`: starts the embedded PostgreSQL when `DATABASE_URL` is unset ([PLT-13](./modules/01-platform-and-operations.md#plt-13)), then web (Vite, 5173) and server (`tsx watch`, 3000) through `turbo run dev`; `Ctrl+C` stops all of them |
| `pnpm start` | The built server (`backend/dist/main.js`), which also serves `frontend/dist`; `pnpm start --check-config` validates the configuration and exits |
| `pnpm run doctor` | `tools/setup/doctor.mjs`: checks the toolchain, `.env`, the database, pending migrations and the ports, with a fix for each failure; exits non-zero on any failure. (`pnpm doctor` alone runs pnpm's own command) |
| `pnpm db:up` / `pnpm db:down` | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml up -d --wait db` / `down` (Docker only) |
| `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:status` / `pnpm db:reset` | `drizzle-kit generate` in `database/` [GD-19] / apply migrations under an advisory lock / report (exit 0 ok, 2 pending, 1 drifted) / drop every table and re-migrate (local databases only) |
| `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm lint:layers`, `pnpm format` | Build; `tsc --noEmit` per package; ESLint + Prettier check; dependency-cruiser; Prettier write |
| `pnpm test`, `pnpm test:golden`, `pnpm test:property`, `pnpm test:e2e` | Vitest unit; oracle goldens; fast-check properties; Playwright |
| `pnpm llm:check` / `pnpm llm:try "<prompt>"` | `backend/src/core/llm.ts` with `APP_ENV` and the `LLM_*` variables only: the free `GET /v1/models` check of every routed model (exit 0 verified, 2 a model missing, 1 cannot connect, with the reason) / one plain-text prompt through the same live transport as every job (route, input guard, bound-source gate, reservation and settlement; `--task`, `--max-tokens`, `--system`). Never prints the key or a private origin ([SETUP-GUIDE §3](../SETUP-GUIDE.md#3-ai-configuration)) |
| `pnpm contracts` | CONTRACTS §10 checks, each added with its producer: today check 1 over `ai/fixtures`, check 9 (LLM schema denylist) and check 13 (migrations against the §9 DDL); later OpenAPI drift and the move registry |
| `pnpm ci:checks`, `pnpm ci:generated`, `pnpm ci:audit` | What CI runs: lint, typecheck, layers, tests, the data check and fresh generated files; regenerate the pricing snapshot, `backend/bundles.manifest.json`, `docs/openapi.json` and the migrations and fail on a diff; `pnpm audit --prod --audit-level high` |
| `pnpm openapi:gen`, `pnpm bundles:manifest`, `pnpm samples:build`, `pnpm docs:gen` | Regenerate committed artefacts (CI fails if any is stale); `openapi:gen` and `bundles:manifest` (the bundle versions and digests the server verifies at startup) exist, the others arrive with their slices |
| `pnpm pricing:build` / `pnpm pricing:verify` | `tools/pricing-snapshot`: build `core/catalog/data/pricing/org-chart-<date>.json` from the transcribed organiser chart and the AWS reference record / check the committed snapshot against both ([CAT-02](./modules/02-component-catalog-and-pricing.md#cat-02)) |
| `pnpm data:check` | `tools/eval/suites/data.ts`: T-04 and T-05 over every price, capacity and latency entry, plus the selectable check for each delivered variant ([CAT-03](./modules/02-component-catalog-and-pricing.md#cat-03)) |
| `pnpm knowledge:check` | `core/knowledge/test/cards-check.ts`: loads the knowledge bundle, prints its version, digest and approved card count, and lists every card awaiting review and every source without a section anchor ([Knowledge build status](./modules/10-knowledge-and-policy-checks.md#build-status)) |
| `pnpm fixtures:new <task> <scenarioId> [--text "<requirement or question>"] [--status <status>]` | `ai/llm/scripts/fixtures-new.ts`: writes the next `ai/fixtures/<task>/<scenarioId>/<n>.json` as a skeleton that already validates, and with `--text` maps the text's key to the scenario in `ai/fixtures/index.json` ([LLM-03](./modules/09-ai-gateway-and-providers.md#llm-03)) |
| `pnpm probe [--dry-run] [--mapping <file>] [--out <file>]` | `tools/probe`: the isolated probe and route qualification; refuses to run unless `APP_ENV=spike`. `--dry-run` runs it against a local double with no network or key; a live run spends the shared budget and needs the team's explicit go-ahead ([LLM-04](./modules/09-ai-gateway-and-providers.md#llm-04)) |
| `pnpm eval <command>`, `pnpm ledger:opening` | Tools ([Evaluation](./modules/18-evaluation-and-release.md), [Jobs](./modules/08-jobs-events-and-tracing.md)) |
| `pnpm dev:api`, `pnpm dev:worker` | **Proposed (extended release, [OPS-01](./modules/01-platform-and-operations.md#ops-01)):** the API and worker roles as separate local processes; `pnpm dev` keeps `ROLE=all` |
| `pnpm admin:grant --email <address>`, `pnpm admin:revoke --email <address>` | **Proposed (extended release, [ADM-03](./modules/07-settings-and-administration.md#adm-03)):** grant or remove the platform administrator role; run by an operator with database access; audited |
| `pnpm load:run <phase>` | **Proposed (extended release, [OPS-05](./modules/01-platform-and-operations.md#ops-05)):** a k6 load-test phase from `tests/load/` against a staging stack (k6 is an external tool, not a dependency) |

<a id="3-layer-rules-a44-enforced-in-ci-from-day-1"></a>
## 3. Layer rules (A§4.4, enforced in CI from Stage 1)

| Folder (package) | May import | Must not import or use |
|---|---|---|
| `core/domain` | Nothing internal | Any internal package; I/O |
| `core/catalog` | `core/domain` | Runtime I/O (loaders take parsed JSON) |
| `core/knowledge` | `core/domain`, `core/catalog` | `ai/*`, I/O |
| `core/engine` | `core/domain`, `core/catalog` (`PricingProvider`, `resolveEdgeRule`) | `core/knowledge`, `ai/*`, I/O, clock, randomness, non-deterministic maths |
| `core/quality` | `core/domain`, `core/catalog`, `core/knowledge` | `core/engine`, `core/optimizer`, `core/scenarios`, `ai/*`, I/O |
| `core/optimizer` | `core/domain`, `core/catalog`, `core/engine`, `core/knowledge` (predicates) | `ai/*`, I/O |
| `core/scenarios` | `core/domain`, `core/catalog`, `core/engine`, `core/optimizer`, `core/knowledge` (predicates) | `ai/*`, I/O |
| `core/collab` | `core/domain`, `yjs` | Every other internal package, apps, I/O |
| `ai/llm` | `core/domain` | The deterministic `core/*` packages, `database`, `frontend`, `backend` |
| `ai/pipelines` | `core/*`, `ai/llm` | `database`, `frontend`, `backend` |
| `database` | `core/domain` (types only), `drizzle-orm`, `pg` | `ai/*`, `frontend`, `backend` |
| `frontend` | `core/domain`, `core/catalog`, `core/knowledge`, `core/engine`, `core/quality`, `core/optimizer`, `core/scenarios`, `core/collab` | `ai/*`, `database`, `backend` |
| `backend` | Everything except `frontend` | `frontend` (it serves the built `frontend/dist` as files, never by import) |
| `tools/*` | Everything except `frontend` | Being bundled into `frontend` or `backend` |
| `tests/*` | The packages they exercise | Being imported by anything |

**Module boundaries inside the apps.** In `backend/src/modules/` and `frontend/src/features/`, a module imports another module only through that module's `index.ts`. `backend/src/core/` imports no module except through `backend/src/modules/index.ts`, and `frontend/src/shared/` imports no feature. These keep each module's pull requests inside its own folders.

`catalog` is a pure dependency of the deterministic packages (A§4.4, errata 2026-12-18). There is one `PricingProvider` and one edge-rule resolver, and bundles still arrive as parameters, never through imports of data files.

**dependency-cruiser** (`.dependency-cruiser.cjs`) encodes each row as a `forbidden` rule with `from.path` and `to.path` (for example `{ name: 'engine-pure', from: { path: '^core/engine' }, to: { path: '^core/(knowledge|collab)|^ai/|^(frontend|backend|database)/|^node:|^(fs|path|http|https|net|child_process|worker_threads)$|^(openai|pg|pg-boss|drizzle-orm|fastify)' } }`), plus `no-circular`, `not-to-unresolvable`, `llm-only-gateway` (only `ai/llm` may import `openai`, A§4.4 rule 3), `database-only-backend` (only `backend` and `tools` may import `database`), `module-boundaries` (no import of a file inside another module's folder, only its `index.ts`), `kernel-not-modules` and `shared-not-features` (the other two limits above) and `collab-only-yjs` (only `core/collab`, `frontend/src/features/collab` and `backend/src/modules/collab` may import `yjs` or `@hocuspocus/*`; D-32). `pnpm lint:layers` fails on any violation.

**ESLint restrictions for the deterministic packages** (`core/{domain, catalog, knowledge, engine, quality, optimizer, scenarios}`), in `eslint.config.js`:

| Rule | Configuration | Why |
|---|---|---|
| `no-restricted-properties` | `Math.random`, `Math.exp`, `Math.log`, `Math.log2`, `Math.log10`, `Math.pow`, `Math.sqrt`, `Math.cbrt`, `Math.sin`/`cos`/`tan` family, `Date.now`, `performance.now`, `crypto.getRandomValues`, `crypto.randomUUID` | A§8.2: same input → same bits in every JavaScript engine; these functions are implementation-approximated or impure. Use the engine's deterministic helpers (iterative Erlang recursion, `bigint` decimal arithmetic) |
| `no-restricted-syntax` | `BinaryExpression[operator='**']`, `AssignmentExpression[operator='**=']`, `NewExpression[callee.name='Date']` | `**` has the same implementation-approximated semantics as `Math.pow`; `new Date()` reads the clock |
| `no-restricted-globals` | `fetch`, `setTimeout`, `setInterval`, `process` | No I/O or timing in pure code |
| `no-restricted-imports` | `node:*`, `openai`, `pg`, `pg-boss`, `drizzle-orm`, `fastify` | Defence in depth beside dependency-cruiser |

Other rules for every package: `@typescript-eslint/no-explicit-any` (error, except in tests), `@typescript-eslint/no-floating-promises` (server, tools), `no-console` (use pino in the server; tools may print). Money is never a JavaScript float outside presentation code: use integer micro-USD (`number` after a safe-integer check, or `bigint` inside cost code) [GD-12].

## 4. Shared schemas and type definitions

- **One source.** Every cross-package or cross-process shape is a Zod schema in `core/domain`; TypeScript types are `z.infer` of the schema. JSON Schemas (OpenAPI, LLM structured output, inspector forms) are generated by the **one pinned converter chosen at the `contracts-v1` freeze (GD-23)**:
  - **preferred:** Zod 4's native `z.toJSONSchema()`, because `zod-to-json-schema` is deprecated;
  - **fallback:** Zod 3 with `zod-to-json-schema`, per A§4.9.

  `fastify-type-provider-zod` is pinned to the version its compatibility matrix lists for that Zod major. Never hand-write a duplicate interface in an app.
- **Files.** `src/schemas/<area>.ts` (graph, catalog, results, scenarios, optimizer, knowledge, ai, jobs, api); `src/errors.ts` (codes and HTTP mapping); `src/ids.ts` (prefixes and the GD-11 pattern, plus the pure `edgeId()` generator; random ID generation lives in the server); `src/text.ts` (code-point length, label sanitiser); `src/pointer.ts`.
- **Fixtures.** `core/domain/fixtures/*.json` are the shared examples every module builds against from Stage 1: the I1 document, the I1 result with all eight cost lines, the surge computation and set, and job outputs. Each fixture is parsed in CI.
- **Versioning.** `domain` is `1.0.0` at the `contracts-v1` tag (Stage 1). After the freeze, a change is a PR labelled `contract-change` with reviews from every affected module (CODEOWNERS), a fixture update in the same PR and a minor version bump; removing or renaming a field after the freeze needs a review from every module ([CONTRACTS.md](./CONTRACTS.md) §1).
- **Strictness.** Object schemas are `.strict()` at API and LLM boundaries (unknown keys → `E_VALIDATION`), so a malformed document is rejected rather than silently trimmed.

## 5. Environment variables and configuration

Use the [internal gateway setup](../hackathon2_api_sop.md). Never commit the original SOP, host mappings, named contacts, dashboard details or keys. The [infrastructure chart](../pricing.html) and [model list prices](../pricing.html#tokens) are separate references. Neither is a drop-in runtime configuration.

Configuration is validated at startup by `backend/src/core/config/env.ts` ([Platform: configuration and startup rules](./modules/01-platform-and-operations.md#configuration-and-startup-rules)). Secrets exist only in host-side env files (mode 600) or CI secrets set up by [01 Platform and operations](./modules/01-platform-and-operations.md); `.env.example` contains placeholders only. Values below in angle brackets are **placeholders, never real values**.

| Variable | local | preview | crest (T1) | Notes |
|---|---|---|---|---|
| `APP_ENV` | `local` | `preview` | `crest` | `spike` is accepted only by `tools/probe`; the server refuses it |
| `ROLE` | `all` | `all` | `all` | `api` / `worker` are accepted names for a later split (A§4.3) but refused until [OPS-01](./modules/01-platform-and-operations.md#ops-01) |
| `PORT` | `3000` | `3000` | `3000` | [GD-10]; Caddy publishes the host port |
| `HOST` | optional | `0.0.0.0` (set by Compose) | `0.0.0.0` (set by Compose) | Listen address; default `localhost` on local, all interfaces elsewhere |
| `DATABASE_URL` | unset: the embedded PostgreSQL; or `postgres://systemcraft:<local-password>@localhost:5432/systemcraft` | set by Compose; in `/etc/systemcraft/app.env` on the native VM (D-45) | set by Compose | On Docker hosts Compose builds it from `SYSTEMCRAFT_DB_PASSWORD`, so `app.env` never holds it. A different database and password per environment; never copied between them |
| `TEST_DATABASE_URL` | optional (a server where the test role may `CREATE DATABASE`) | — | — | Tests create and drop one database per test file; CI points it at its `postgres:16` service |
| `TRUST_PROXY` | unset (`false`) | unset (`true`, behind Caddy); `false` on the native VM | unset (`true`) | `true` or `false`. Whether rate limits trust `X-Forwarded-For`. Set `false` wherever no proxy sits in front of the app (D-45) |
| `SHUTDOWN_GRACE_MS` | `10000` | `10000` | `10000` | 1,000–30,000. In-flight drain time on `SIGTERM`; Compose `stop_grace_period` stays ≥ this + 5 s |
| `COMPUTE_THREADS` | optional | optional | optional | 2–64. Piscina worker threads; default from the CPU count |
| `RATE_LIMIT_LOGIN_FAILURES`, `RATE_LIMIT_AI_JOBS`, `RATE_LIMIT_API_PER_MIN` | `5`, `10`, `300` | same | same | 1–50, 1–30, 60–1,200 (UR-3). `RATE_LIMIT_AI_JOBS` and `RATE_LIMIT_API_PER_MIN` are the environment defaults of the settings `limits.aiJobsPerUserPer10Min` and `limits.apiPerUserPerMin` ([07 Settings](./modules/07-settings-and-administration.md#build-status)) |
| `JOBS_LLM_CONCURRENCY`, `JOBS_ALT_CONCURRENCY` | `2`, `4` | same | same | 1–8, 1–16. Worker concurrency of the queues `jobs.llm` and `jobs.alt` per process ([08 Jobs §1.5](./modules/08-jobs-events-and-tracing.md#15-configuration)) |
| `JOBS_DISPATCH_INTERVAL_MS`, `JOBS_SWEEP_INTERVAL_MS`, `JOBS_REDISPATCH_AFTER_SEC` | `2000`, `10000`, `60` | same | same | 500–10,000, 2,000–60,000, 10–300. Outbox dispatcher period, sweeper period, and the age after which a dispatched but unclaimed job is re-sent |
| `JOBS_LEASE_RENEW_SEC`, `JOBS_DEADLINE_MARGIN_SEC` | `20`, `5` | same | same | 5–30, 1–15. Lease renewal period (the lease is 60 s) and how early pipelines stop before an attempt deadline |
| `TRACE_FLUSH_MS`, `TRACE_FLUSH_MAX_SPANS` | `1000`, `100` | same | same | 100–5,000, 10–1,000. Batch flush of buffered engine, gate, candidate and render spans |
| `PROMPT_RETENTION_DAYS` | `7` | `7` | `7` | 1–30. Redacted prompt records expire after this; the sweeper purges them daily |
| `APP_ACCESS_CODE` | `<any 8+ chars>` | `<≥ 20 random chars>` | `<new ≥ 20 random chars>` | The team code; sign-up asks for it only when an administrator sets `auth.signup` to `invite_or_code` (open by default everywhere, D-46); rotated before the demo (A§12.1) |
| `JUDGE_ACCESS_CODE` | absent | absent | `<≥ 20 random chars>` | T1 only: `POST /api/session` with it opens the shared Judges guest session in the `demo` workspace (06 IAM-FR-13) |
| `SESSION_SECRET` | `<openssl rand -base64 32>` | same command, new value | same command, new value | 32 bytes, base64 |
| `LLM_TRANSPORT` | `fixture`, or `direct` with a developer's **own** OpenAI-compatible key | `fixture` | `direct` | Startup rules below (A§4.7) |
| `LLM_PRESET` | `openai` with your own key | — | `crest` (the default) | `crest` or `openai`: the provider's non-secret defaults (token parameter, model routes, and the origin for `openai`); explicit `LLM_*` values override them ([AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#provider-configuration)) |
| `LLM_BASE_URL` | absent; with `direct`: optional for `LLM_PRESET=openai` (its origin is the preset's), otherwise `<own provider origin>` | absent | `<Crest gateway origin from the private invitation>` | HTTPS origin only: no path, trailing slash or `/v1`; the SDK uses `<origin>/v1`. Never sent to the browser or logged |
| `LLM_API_KEY` | absent; with `direct`: `<developer's own key>` | absent | `<team virtual key, delivered by the organisers>` | Bearer token; redacted everywhere. The team's Crest key is never used locally |
| `LLM_API_KEY_DEMO` | absent | absent | `<capped demo key, only if issued>` | Optional ([PLT-07](./modules/01-platform-and-operations.md#plt-07) request 7b): `demo`-tagged calls use it under a hard cap ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification) source 2). Absent → every call uses `LLM_API_KEY`. Redacted everywhere |
| `LLM_MODEL_ROUTES` | absent (the `openai` preset routes A§2.2's models) | absent | absent, or an override from route qualification | Optional JSON (`EffortRoutesOverride`), merged over the preset's routes: flat task-profile keys (`fast`, `design`, `explain`, `critic`) → a route overriding the **medium** effort; effort keys (`low`, `medium`, `high`, `advanced`) → a partial profile map overriding that effort's routes. A route is `{ "primary": "<model>" \| null, "fallback": "<model>" \| null, "reasoningEffort"?: "low" \| "medium" \| "high", "output"?: "json_object" \| "json_schema" \| "text", "outputCapFactor"?: 1–2 }` (`output` defaults to JSON-only mode; the probe decides per route). Every non-null model needs a sourced rate ([AI gateway: provider configuration](./modules/09-ai-gateway-and-providers.md#provider-configuration)) |
| `LLM_CA_BUNDLE` | optional, for example `<path to the corporate root>` behind Zscaler | absent | `/run/secrets/gateway-ca.pem` (the mounted `CDSYS-CA-bundle.crt`, not the old server certificate) | Comma-separated PEM files that exist and parse (relative paths from the workspace root), **added to** Node's default roots (`tls.rootCertificates`), never replacing them. TLS verification is never disabled |
| `LLM_TOKEN_PARAM` | optional; the `openai` preset uses `max_completion_tokens` | absent | optional; the `crest` preset uses `max_tokens` | `max_tokens` (Crest LiteLLM, per the SOP) or `max_completion_tokens` (current OpenAI models reject `max_tokens`) |
| `NODE_EXTRA_CA_CERTS` | absent | absent | absent (alternative only) | One PEM path, read by Node at process start: an equivalent alternative to `LLM_CA_BUNDLE`; a change needs a recreated container |
| `LLM_BUDGET_USD` | absent, or `10` | absent, or `10` | `10` (required) | Exactly `10` if set, and required on `crest`. Hard cap; the ledger enforces 60% / 85% / 100% and refuses paid calls until the opening balance exists |
| `LLM_DISCOVERY_RETRY_SEC` | `60` | — | `60` | 10–600. Period of model-discovery retries after a failure |
| `LLM_CHECK_TIMEOUT_SEC` | `10` | — | `10` | 2–30. Timeout of the connection check (`GET /v1/models`, no tokens) and discovery |
| `REVIEW_AUTORUN` | `true` | `true` | `true` | R1 runs automatically after drafts and Architect results; `false` leaves it on demand only, and `GET /api/meta` reports it as `reviewAutoRun`. Set to `false` when the T-18 slice rule triggers (A§10.9, [13 AI decisions](./modules/13-ai-decisions-and-approaches.md)). A change needs a recreated container (`up -d --force-recreate`), because `docker compose restart` doesn't reread environment variables |
| `HOST_ID` | optional | optional | `<slug, e.g. t1>` | Lease owner prefix (`hostId:bootId`) for boot reclaim; defaults to the hostname |
| `LOG_LEVEL` | `debug` | `info` | `info` | pino level |
| `EMAIL_TRANSPORT` | `file` | `smtp` | `smtp` | **Proposed (extended release, [ACC-01](./modules/06-accounts-workspaces-and-access.md#acc-01)).** `file` writes each email to the git-ignored `.local/mail/` folder, never to the log, and is refused outside `local` |
| `SMTP_URL` | absent | `<smtp url with credentials>` | `<smtp url with credentials>` | **Proposed (extended release).** Secret; redacted everywhere. Without it, `auth.recovery` falls back to admin links |
| `EMAIL_FROM` | `<any address>` | `<sender address>` | `<sender address>` | **Proposed (extended release).** The sender of account emails |
| `PUBLIC_BASE_URL` | `http://localhost:5173` | `<https preview origin>` | `<https T1 origin>` | **Proposed (extended release).** Absolute links in emails; the token stays in the URL fragment |
| `WORKER_CONCURRENCY` | `1` | `1` | `1` | **Proposed (extended release, [OPS-01](./modules/01-platform-and-operations.md#ops-01)).** Multiplies each job class's per-process concurrency on `ROLE=worker`. In the extended release, model routing moves from `LLM_MODEL_ROUTES` to platform settings ([ADM-05](./modules/07-settings-and-administration.md#adm-05)) |
| `PROVIDER_KEYS_KEK` | `<base64 32 bytes>` | absent | `<base64 32 bytes>` | **Proposed (extended release, [KEY-02](./modules/09-ai-gateway-and-providers.md#key-02)).** Secret. Seals workspace AI provider keys; never in the database or its backups. Without it, workspace keys are unavailable. Changing it without re-sealing makes the stored keys unreadable |
| `PROVIDER_KEYS_KEK_ID` | `k1` | absent | `k1` | **Proposed (extended release).** The label stored with each sealed key, for rotation |

**AI provider variables.** `LLM_PRESET` picks the defaults; `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE` and `LLM_TOKEN_PARAM` are one set. They **replace** the old split variables `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES` and `MODEL_ROUTES` (which keyed routes by task rather than by task profile), so pointing the app at the Crest LiteLLM gateway or at a developer's own OpenAI key is the same code path with different values (UR-1). The app builds one client with the `openai` npm SDK; the values for each provider are in [AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#provider-configuration).

**Startup rules per environment** ([Platform §2.5](./modules/01-platform-and-operations.md#configuration-and-startup-rules)):

| `APP_ENV` | `LLM_TRANSPORT` | AI provider variables | `JUDGE_ACCESS_CODE` | `LLM_BUDGET_USD` |
|---|---|---|---|---|
| `local` | `fixture`, or `direct` with a developer's **own** OpenAI-compatible key (`aiMode: "live"`) | With `fixture`: must be absent. With `direct`: `LLM_API_KEY` required, and `LLM_BASE_URL` unless `LLM_PRESET=openai`; `LLM_CA_BUNDLE`, `LLM_MODEL_ROUTES` and `LLM_TOKEN_PARAM` optional (for example a corporate root CA); `LLM_CA_BUNDLE` must not be the VM's mounted gateway CA path; `LLM_API_KEY_DEMO` must be absent. The team's Crest key is never used locally | Must be absent | Exactly `10` if set |
| `preview` | `fixture` only | All must be absent: the preview holds no key and no route to any provider | Must be absent | Exactly `10` if set |
| `crest` | `direct` only | `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_CA_BUNDLE` required, and every CA file must be readable; `LLM_PRESET` defaults to `crest` (`max_tokens`, as the SOP requires, and the `Hack-C-…` routes); `LLM_MODEL_ROUTES` and `LLM_TOKEN_PARAM` optional overrides; `LLM_API_KEY_DEMO` optional | Required | Required, exactly `10` |
| `spike` | — | — | — | — (the server refuses to start: the probe is a separate process, `tools/probe`) |

In every environment the server also refuses ([AI gateway §2.3](./modules/09-ai-gateway-and-providers.md#provider-configuration)): `direct` without `LLM_API_KEY`, or without `LLM_BASE_URL` when the preset has no origin; an `LLM_PRESET` other than `crest` or `openai`; an `LLM_MODEL_ROUTES` that is not route-shaped JSON; an `LLM_BASE_URL` that is not an `https` origin with a host name, or has a path, trailing slash or `/v1`; `LLM_TOKEN_PARAM` outside its two values; a CA file that is missing or does not parse; `NODE_TLS_REJECT_UNAUTHORIZED=0`; any of the replaced variables `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES` and `MODEL_ROUTES` (the message names the new variable). Errors name the variable, never its value. No AI provider variable reaches the browser, `/api/meta`, logs or traces.

**Committed (non-secret) configuration:**

Require one confirmed rate pair per model for the accepted range. Enforce the **100,000 input-token maximum** before reservation, independently of the spending bound ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)).

| File | Module | Content |
|---|---|---|
| `ai/llm/config/rates.json` | 09 AI gateway | The rate and bound card (CONTRACTS `RatesCard`; errata 2026-12-19): per model a sourced `rate` and an organiser-confirmed `billingBound` (`overheadTokens`, `maxAttempts`, `servedBy`), each with source and date or `null`; top-level `hardCaps` (`per_class` or `single_key`, `failClosed: true`) or `null`; `proxyHeaders`, the organisers' confirmation that omitted attempt-count headers mean 0, or `null`; `estimateOverheadTokens` 2,048 for estimates only. Every probed or routed model needs a sourced rate, even under hard caps; paid calls are held (`E_RATES_UNCONFIRMED`) unless the model also has a bound, or `hardCaps` is set ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)). Built into the image: `rc-1` carries the commit at the candidate cut-off, and later confirmations reach `release-1` ([LLM-05](./modules/09-ai-gateway-and-providers.md#llm-05)) |
| `ai/llm/src/routes.ts` defaults | 09 AI gateway | Output-token caps per task, exactly A§10.2's table, sent as `LLM_TOKEN_PARAM` ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) |
| `backend/src/core/security/rate-limit.ts` | 01 Platform | Login, AI-job and general limits (A§12.1, [GD-16]) |
| `backend/src/modules/jobs/kinds.ts` | 08 Jobs | Queue, concurrency and attempt deadline per job kind ([Jobs: job system](./modules/08-jobs-events-and-tracing.md#job-system)) |
| `core/knowledge/data/checklist.json` thresholds | 10 Knowledge | G5 thresholds shown with each finding (D-23) |
| `infra/Caddyfile` | 01 Platform | One file for preview and T1: `{$SITE_ADDRESS}` and `{$CADDY_TLS}` placeholders |
| `infra/compose.env.example`, `infra/app.env.preview.example`, `infra/app.env.t1.example` | 01 Platform | The VM env files with placeholders only (`<generated>`, `<set by vm.sh>`, `<from the invitation>`), including commented `GATEWAY_HOSTNAME` and `GATEWAY_IP`. `tools/eval/src/no-real-values.test.ts` fails on any real-looking value |

**Compose-only variables** (read by `docker compose --env-file <file>`, never by the app): `POSTGRES_PASSWORD` (PostgreSQL superuser, used only by the init script and backups), `SYSTEMCRAFT_DB_PASSWORD` (the least-privilege `systemcraft` role; Compose builds `DATABASE_URL` from it), both hex so they need no URL encoding; `SITE_ADDRESS` (Caddy address, `:80` until a host name is approved), `CADDY_TLS` (empty, or the `tls` line for the approved certificate), `IMAGE` and `PREVIOUS_IMAGE` (set by `vm.sh`), `ENV_DIR` and `HTTP_PORT` (set by `vm.sh init`), optional `HTTPS_PORT`, and on T1 only `GATEWAY_HOSTNAME` and `GATEWAY_IP` (the gateway host mapping from the private invitation, UR-2). On a Docker laptop the two passwords sit in `.env` (its Docker section); optional `DB_PORT` and `APP_PORT` move the published ports.

- **Interpolation.** Compose interpolates `${…}` only from the file passed with `--env-file`. On the VM it is always `--env-file /srv/systemcraft/<env>/compose.env`, with the app's own variables in `/srv/systemcraft/<env>/app.env` (`env_file:`); `scripts/vm.sh` passes both. `docker compose … config` must show the interpolated values before any deploy.
- **Caddy.** It reads `{$SITE_ADDRESS}` and `{$CADDY_TLS}` from **its runtime environment**, so the caddy service passes them explicitly in `environment:`.

**Crest VM values** ([Platform: set up the Crest VM](./modules/01-platform-and-operations.md#set-up-the-crest-vm)). Each project's env files live outside the repository in `/srv/systemcraft/<env>/` (mode 700) and are mode 600. `scripts/vm.sh <env> init` writes them from `infra/compose.env.example` and `infra/app.env.<env>.example` with generated secrets; the remaining `<…>` values are filled in an editor, never with `echo`:

- `compose.env`: `IMAGE`, `PREVIOUS_IMAGE`, `ENV_DIR`, `HTTP_PORT`, `SITE_ADDRESS`, `POSTGRES_PASSWORD`, `SYSTEMCRAFT_DB_PASSWORD`; on T1 also `GATEWAY_HOSTNAME`, `GATEWAY_IP` and, once approved, `CADDY_TLS`.
- `app.env` (T1): `APP_ENV=crest`, `LLM_TRANSPORT=direct`, the `LLM_*` set with `LLM_CA_BUNDLE=/run/secrets/gateway-ca.pem`, new T1-only `APP_ACCESS_CODE` and `JUDGE_ACCESS_CODE`, `SESSION_SECRET`, `LLM_BUDGET_USD=10`, `HOST_ID`. The preview's has `APP_ENV=preview`, `LLM_TRANSPORT=fixture`, its own access code and secret, and no `LLM_*`.
- **Gateway host mapping.** The T1 overlay renders `extra_hosts: ["${GATEWAY_HOSTNAME:?}:${GATEWAY_IP:?}"]` on `app` from `compose.env`; the `${VAR:?}` form makes Compose fail fast when a value is missing. The mapping is an env value, never a committed line. Check it inside the container with `getent hosts` (runbook step 5). The preview's `compose.env` has no host mapping.
- **CA bundle.** The organisers' `CDSYS-CA-bundle.crt` is placed at `/srv/systemcraft/t1/secrets/gateway-ca.pem` (mode 644; a public certificate, but never committed) and mounted read-only at `/run/secrets/gateway-ca.pem`, which `LLM_CA_BUNDLE` points to.

## 6. Git workflow and commit conventions

Work is organised by module; the full rules, with examples, are in [modules/README.md §4](./modules/README.md#4-working-rules).

| Topic | Rule |
|---|---|
| Model | Trunk-based on public `main` (A§14.6), organised by module: one short branch and one pull request per slice, squash-merged as soon as CI is green and the review is approved. Modules depend on each other only through contracts and fixtures, so no branch waits for another. A merge that changes `docs/` republishes the Pages site, so check the site locally first. Protected application preview has its own build and deployment. Update `AGENTS.md` in the same PR when setup, state, paths or validation change. |
| Branches | `<module>/<slice-id>-<slug>` from `main`, with the module's short name (the commit scopes below), for example `engine/eng-08-queue-fluid` or `jobs/job-01-runner`; short-lived. Keep a branch current with `git rebase origin/main` and push a rebased branch with `git push --force-with-lease`, never `--force`. Stack pull requests only inside one module; across modules, use the contract and its fixture |
| Pull requests | One slice, one module: < 400 changed lines where possible, not counting generated artefacts, fixtures and the lockfile; one approving review; engine and scenario slices are also checked against the independent oracle ([18 Evaluation](./modules/18-evaluation-and-release.md)); a change inside another module's paths also needs a review from that module. A **contract PR** carries only `core/domain`, its fixtures and CONTRACTS.md, is labelled `contract-change` and needs a review from every affected module. The PR template asks for the module, slice ID, contracts and fixtures used, tests run, thresholds affected and screenshots for UI |
| Merging | **Squash and merge** when CI is green; there are no merge windows. `main` stays deployable: a red `main` is fixed first, by reverting the pull request that broke it. In Stage 5 nothing merges between the candidate cut-off and the `rc-1` tag ([ROADMAP.md](./ROADMAP.md#stage-5)) |
| Commit format | The pull request title becomes the squash commit: `type(scope): <slice ID> summary`, for example `feat(engine): ENG-08 queue and stream fluid model` · types `feat`, `fix`, `test`, `data` (catalog, pricing, knowledge, fixtures), `docs`, `refactor`, `perf`, `build`, `ci`, `chore` · scopes = the module short names of [modules/README.md §4.1](./modules/README.md#41-slices-and-pull-requests), in module order 01–18: `platform`, `catalog`, `engine`, `editor`, `results`, `accounts`, `settings`, `jobs`, `ai-gateway`, `knowledge`, `ai-draft`, `scenarios`, `ai-decisions`, `requirements`, `onboarding`, `collab`, `community`, `evaluation` (merged modules keep one scope: operations work uses `platform`, provider keys `ai-gateway`, approaches `ai-decisions`) · a title and an optional body, with no `Co-authored-by` or other trailers |
| Engine versions | A formula change bumps the engine semver and, in the same PR, updates recorded result hashes; golden **expected values** change only through the oracle log with a review from [18 Evaluation](./modules/18-evaluation-and-release.md) |
| Prompt and schema versions | A prompt or LLM-schema change bumps `prompts@vN` / the schema version and reruns fixture contracts; from Stage 6 (live qualification) it also needs fresh affected live cases before promotion (A§14.6) |
| Tags | `contracts-v1` (Stage 1, on the `main` commit that froze `core/domain` 1.0.0), `stage-1` … `stage-6` (on the `main` commit each stage checkpoint passed on, [ROADMAP §1](./ROADMAP.md#1-how-to-use-this-roadmap)), `rc-0` (Stage 4, full overnight suite), `rc-1` (Stage 5, on the candidate commit at the cut-off, only with every CI hard gate green on that exact commit), `release-1` (Stage 6 code freeze; both rehearsals run on it) |
| CODEOWNERS | By module: each module's paths ([code paths by module](./modules/README.md#ownership-by-path)), so a pull request inside one module needs that module's review only · `core/domain/` every module (contract PRs) · `tools/eval/golden/` 18 Evaluation only |

<a id="7-local-development-setup-after-e4-d1-01"></a>
## 7. Local development setup (after the platform slices)

Laptops use the setup scripts ([SETUP-GUIDE §2](../SETUP-GUIDE.md#2-quick-start), [PLT-13](./modules/01-platform-and-operations.md#plt-13)): no Docker, no global installs, no admin rights. The `pnpm db:*` commands work against the embedded database or any `DATABASE_URL`; the sample projects arrive with their slices.

```bash
# Prerequisites: Git, and bash (macOS, Linux, WSL2) or PowerShell 5.1/7 (Windows)
git clone <repository-url> systemcraft && cd systemcraft
./scripts/setup.sh                     # Windows: powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
#   Node 26 and pnpm 12.30.1 into .toolchain/, pnpm install --frozen-lockfile, .env with generated secrets
#   and LLM_TRANSPORT=fixture, the embedded PostgreSQL 16 in .toolchain/pgdata, migrations, then pnpm run doctor.
#   Optional live AI with your own key (never the team's Crest key): edit .env per §5.
./scripts/dev.sh                       # web http://localhost:5173 (proxies /api to :3000); server http://localhost:3000
./scripts/dev.sh --run pnpm test       # any command with the project toolchain
./scripts/health-check.sh              # /healthz, /readyz and /api/meta of a running server (default :3000)
./scripts/teardown.sh                  # remove .toolchain/, node_modules and build output (keeps .env)
```

A developer who already has Node 26 and pnpm 12.30.1 may skip the scripts: `pnpm install --frozen-lockfile`, copy `.env.example` to `.env` and fill it, then `pnpm dev`. With Docker, `pnpm db:up` starts a PostgreSQL 16 container on `127.0.0.1:5432`; set `DATABASE_URL` (the commented line in `.env.example`) and the embedded database is not started.

CI and the Dockerfile install the pinned pnpm with `npm install -g pnpm@<pinned>`. None of them relies on Corepack being present. The pinned versions are Node 26 (`.nvmrc`, `engines`) and `pnpm@12.30.1` (`packageManager`).

More commands (the golden, property, E2E and fixture commands arrive with their slices):

| Task | Command |
|---|---|
| One package's tests | `pnpm --filter @systemcraft/engine test` |
| Goldens, properties, layers | `pnpm test:golden`, `pnpm test:property`, `pnpm lint:layers` |
| E2E against a local production build | `pnpm build && pnpm test:e2e` (Playwright starts the built server on 3100, so `pnpm dev` can stay up, with `LLM_TRANSPORT=fixture` and its own database `systemcraft_e2e`, recreated on every run; `E2E_BASE_URL` tests a server that is already running) |
| The whole stack in containers | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build` |
| Reset the local database | `pnpm db:reset` (embedded or container database: drops every table, then migrates) |
| psql shell | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml exec db psql -U systemcraft systemcraft` |
| New LLM fixture skeleton | `pnpm fixtures:new extract flash-sale` |
| Regenerate committed artefacts | `pnpm openapi:gen && pnpm bundles:manifest && pnpm samples:build && pnpm docs:gen` |

The server's `dev` script loads the root `.env` with Node's `--env-file` option and runs TypeScript through `tsx`; nobody needs gateway access to develop (fixture transport by default; `direct` only with a developer's own key, §5).

## 8. CI pipeline (`.github/workflows/ci.yml`, [GD-2])

Each CI stage blocks merges from its **Starts** stage (the release stage of [ROADMAP.md](./ROADMAP.md)). Before that it runs against fixtures and route contracts, as the gate matrix in [ROADMAP §2](./ROADMAP.md#2-gate-matrix-by-stage) shows.

| # | Stage | Command | Blocks merge | Starts |
|---|---|---|---|---|
| 1 | Install | `npm install -g pnpm@<pinned>` then `pnpm install --frozen-lockfile` (cached store and Turborepo cache) | Yes | Stage 1 |
| 2 | Lint and format | `pnpm lint` | Yes | Stage 1 |
| 3 | Types | `pnpm typecheck` | Yes | Stage 1 |
| 4 | Layers | `pnpm lint:layers` | Yes | Stage 1 |
| 5 | Unit and integration | `pnpm test` (PostgreSQL 16 service container for server tests; the T-25 tenant-isolation suite from Stage 4) | Yes | Stage 1 |
| 6 | Golden (T-01) | `pnpm test:golden` (B9-01–10 from Stage 2, 11–25 from Stage 4) | Yes | Stage 2 |
| 7 | Data checks (T-04, T-05), knowledge coverage and the selectable-variant check | `pnpm data:check`, the thin runner from [CAT-03](./modules/02-component-catalog-and-pricing.md#cat-03) (wrapped by `pnpm eval run --suite data` from Stage 4): entries marked delivered from Stage 2, **all** P0 and P0-lite entries from Stage 4. The Stage 1 palette is labelled fixture data | Yes | Stage 2 |
| 8 | Contracts | `pnpm contracts` (each check enabled with its producer, CONTRACTS §10; check 11, the pipeline adapters, from Stage 3; check 12, the preview bundle, from Stage 2) | Yes | Stage 1 |
| 9 | Generated artefacts fresh | regenerate, then `git diff --exit-code` | Yes | Stage 1 |
| 10 | Property and fuzz (T-03, T-07, T-26) | `pnpm test:property` (generators added per archetype; the shared-document convergence properties from Stage 2; ≥ 1,000 cases with the seed printed from Stage 5) | Yes | Stage 2 (partial), full Stage 5 |
| 11 | Cross-runtime hashes (T-02) | `pnpm eval run --suite crossruntime`: Playwright Chromium vs Node; a 200-input smoke from Stage 3, then **the same 1,000 seeded inputs, twice in each runtime**, from Stage 5 | Yes | Stage 3 (smoke), Stage 5 (full) |
| 12 | Optimiser proofs (T-12–T-14) | `pnpm eval run --suite b4,b10` (B4's 6 proved cases with the controls reported separately; B10 winner and proof coverage) | Yes | Stage 4 (no G9), Stage 5 (with G9) |
| 13 | AI checks (T-22, T-23) and B6 | `pnpm eval run --suite t22,t23,b6` (fixture transport) | Yes | Stage 3 (b6), Stage 4 (t22, t23) |
| 14 | Audit | `pnpm audit --prod --audit-level high` | Report on PRs; blocks release tags [GD-15] | Stage 1 |
| 15 | E2E | `pnpm test:e2e` on the built image; the judge path grows at each stage and is full from Stage 5 (ROADMAP §2) | Required before each preview deploy | Stage 1 |
| 16 | Image smoke test | `infra/smoke.sh`: `docker save`/`load` round trip, then from the runtime image `--check-config`, `migrate`, `/healthz` and `/readyz`, static `index.html`, an engine run (worker thread), a fixture job (from Stage 3) and every CLI entry point | Yes on `main` and tags | Stage 1 |
| 17 | Image and deploy | build image, record image ID, deploy preview | `main` only | Stage 1 |
| 18 | Release gate | `pnpm eval run --suite all --env preview` on the exact commit to be tagged: every hard suite present, non-empty and not quarantined. T-06 is manual (Stage 6) and gates the release status, not the `rc-1` tag | Blocks `rc-*` and `release-*` tags | Stage 4 (`rc-0`, overnight) |

Target: CI stages 1–9 under 10 minutes on a pull request ([ROADMAP Stage 1](./ROADMAP.md#stage-1) acceptance); CI stages 10–16 run in parallel jobs.

**As built (Stage 1).** `.github/workflows/ci.yml` is a thin wrapper over `pnpm` scripts, so a laptop runs the same checks with `pnpm ci:checks` (stages 2–5, 7, 8 and 9; check 13 of stage 8 runs inside `pnpm test`), and the workflow ports to another CI system by rewriting one small file. Job `checks` runs those stages with a `postgres:16` service and `TEST_DATABASE_URL`, then `pnpm ci:audit` (stage 14: report on pull requests, blocking on tags). Job `image` runs in parallel on every pull request: it renders the preview and T1 Compose files from placeholders (and fails when `GATEWAY_IP` is removed), builds the image and runs `infra/smoke.sh` (stage 16). Stage 17 is replaced by building on the VM: CI pushes no image, and `scripts/vm.sh <env> update <ref>` builds, smoke-tests and deploys ([Platform §3.5](./modules/01-platform-and-operations.md#build-status), D9). `.github/workflows/setup.yml` runs the setup scripts, migrations, the doctor, the tests, the health script and teardown on Ubuntu, macOS and Windows when the setup code changes. The other stages are added by their owners.

## 9. Logging, redaction and debugging (A§12.4)

**Log line** (pino JSON): `time`, `level`, `msg`, `reqId`, `traceId`, `workspaceId`, `userId`, `projectId`, `jobId`, `route`, `status`, `durationMs`, plus event-specific fields. The session `sid` is logged only as a short hash.

**Redaction list** (`backend/src/core/http/app.ts` pino `redact.paths`, censor `[REDACTED]`): `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `*.accessCode`, `*.apiKey`, `*.LLM_API_KEY`, `*.LLM_API_KEY_DEMO`, `*.LLM_BASE_URL`, `*.SESSION_SECRET`, `*.DATABASE_URL`, `*.password`, `*.token`, `*.invitationToken`, `*.messages`, `*.prompt`, `*.rawResponse`, `*.requirement`, `*.question`. User text (requirements, questions, labels) is logged only as length and SHA-256 prefix, and an email address only as a SHA-256 prefix. Never logged anywhere: access codes, passwords and their hashes, invitation tokens, cookies, the gateway URL and key, prompts, raw model output, book text.

**Debugging recipes**

| Symptom | Where to look |
|---|---|
| Status bar never shows "Verified" | Compare the worker's `resultHash` with `GET /api/versions/:vid`; `trace_spans` with `attrs.site = 'browser'` for the same `inputHash`; run `pnpm test:golden` — a mismatch is a determinism defect for [03 Calculation engine](./modules/03-calculation-engine.md) |
| Job stuck in `running` | `GET /api/jobs/:id`; `SELECT status, attempt, lease_owner, lease_expires_at, attempt_deadline, dispatched_at, cancel_requested_at FROM jobs WHERE id = '…'`; `SELECT seq, attempt, type FROM job_events WHERE job_id = '…' ORDER BY seq`. The sweeper re-queues within about 70 s of a lost lease, and boot reclaim does it at once after a restart; a `queued` job with `dispatched_at` NULL is waiting for the dispatcher |
| No SSE events on preview or T1 | Browser devtools EventStream tab; response header `x-accel-buffering: no`; Caddy `flush_interval -1` on the events path; heartbeat every 15 s |
| Budget `blocked` / `demo_only` / `unreconciled` | `GET /api/budget`; `SELECT status, count(*), sum(coalesce(cost_micro_usd, reserved_micro_usd)) FROM budget_ledger GROUP BY status`; on T1, `SELECT * FROM budget_ledger WHERE tag = 'opening'` (exactly one row) |
| `E_RATES_UNCONFIRMED` | A routed model lacks a sourced rate or a confirmed bound ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)). `--check-config` prints the bound source. Nothing was sent; check `evidence/release/ACCESS.md` requests 5 and 7. |
| `E_ROUTE_UNAVAILABLE` | `GET /api/meta` → `routesVerified`; `LLM_MODEL_ROUTES` for the task's profile (`primary: null` means nothing qualified); the server log's discovery retries. Deterministic results and replays still work (A§2.2) |
| `E_BOUND_EXCEEDED` | `SELECT * FROM budget_ledger WHERE status = 'exceeded' AND cleared_reason IS NULL`: compare `cost_micro_usd` with `reserved_micro_usd` and the request size in the span. Raise that model's `overheadTokens` in `rates.json` through a reviewed PR, then the operator records `cleared_reason` ([AI gateway: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) |
| `E_REPLAY_MISMATCH` | The job's error lists every difference (release image, bundles, prompt version, base document, requirement); re-record on the current release, never fall back to live |
| `E_FIXTURE_MISSING` | The job's `fixture:<scenarioId>` tag and the task in the error; add the fixture with `pnpm fixtures:new` and an `index.json` entry |
| A number looks wrong | Run inspector derivation → capacity or price source → `pnpm test:golden` → the oracle spreadsheet; never edit an expected value to make a test pass |
| Server refuses to start | The startup message names the rule (environment/transport pair, bundle digest, secret length); values are never printed |

## 10. Docker, Compose and Caddy

**One image everywhere.** The same image (`infra/Dockerfile`) runs locally, on the preview and on the Crest VM (T1); only the env files and the Compose overlay differ (UR-2, [Platform: environments, image and Compose files](./modules/01-platform-and-operations.md#environments-and-deployment)). The image holds no secret, URL or host mapping.

**Dockerfile** (`infra/Dockerfile`, multi-stage): `deps` (install the pinned pnpm with `npm install -g pnpm@<pinned>`, copy lockfile and manifests, `pnpm fetch`) → `build` (`pnpm install --offline --frozen-lockfile`, `pnpm build`, `pnpm bundles:manifest` check) → `runtime` (Node LTS slim **pinned by digest**, the same Node major as `.nvmrc` (26), non-root `node` user, `backend/dist`, `frontend/dist` as static files, data bundles, production dependencies only; `HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"`; `CMD ["node", "dist/main.js"]`). The `bundles:manifest` check joins the build stage with [CAT](./modules/02-component-catalog-and-pricing.md); until then the server verifies a stub manifest.

| Compose file | Services and differences |
|---|---|
| `infra/docker-compose.yml` (base) | `db` (`postgres:16`, health check `pg_isready`, named volume, `database/init/` mounted as `/docker-entrypoint-initdb.d` creates the `systemcraft` role NOSUPERUSER NOCREATEDB NOCREATEROLE), `migrate` (one-off `node dist/core/migrate.js`), `app` (`ROLE=all`); internal network; **no published ports** |
| `infra/docker-compose.dev.yml` | Publishes `db` on `127.0.0.1:5432` and `app` on `127.0.0.1:3000`; builds the image locally; `app` and `migrate` under profile `app` |
| `infra/docker-compose.preview.yml` | Compose project `systemcraft-preview` on the company VM ([D8](./modules/01-platform-and-operations.md#build-status)). `app` and `migrate` use `${IMAGE}`; `env_file: ${ENV_DIR}/app.env` (`/srv/systemcraft/preview/`); adds `caddy` (`caddy:2` pinned by digest, host port `${HTTP_PORT:-8080}`, `infra/Caddyfile`, `caddy_data` volume, `SITE_ADDRESS` in its environment); the database on an internal network only; `restart: unless-stopped` and the same health checks as T1; no gateway host mapping and no CA mount |
| `infra/docker-compose.t1.yml` | Compose project `systemcraft`. As preview, plus: host ports 80 and 443, `CADDY_TLS` and `${ENV_DIR}/certs` mounted read-only for the organiser certificate; the CA bundle mounted **read-only** at `/run/secrets/gateway-ca.pem`; `extra_hosts` rendered from `GATEWAY_HOSTNAME` and `GATEWAY_IP` in `compose.env`; `restart: unless-stopped` and health checks on every long-running service. Always run with `--env-file /srv/systemcraft/t1/compose.env`, normally through `scripts/vm.sh t1` ([runbook](./modules/01-platform-and-operations.md#set-up-the-crest-vm)) |

**The Crest VM stack** ([PLT-12](./modules/01-platform-and-operations.md#plt-12)). One command starts everything: `scripts/vm.sh t1 start`, which runs `docker compose -p systemcraft --env-file /srv/systemcraft/t1/compose.env -f infra/docker-compose.yml -f infra/docker-compose.t1.yml up -d --wait` and brings up `db`, a one-off `migrate`, `app` and `caddy`. The preview is the same with `preview`, `-p systemcraft-preview` and `/srv/systemcraft/preview/`. `vm.sh` also builds (`update`), promotes the tested image to T1 (`promote`), rolls back, backs up and reports status ([SETUP-GUIDE §6](../SETUP-GUIDE.md#6-run-on-the-crest-vm)).

- **Configuration** comes only from the host env files `/srv/systemcraft/<env>/app.env` and `/srv/systemcraft/<env>/compose.env` (both mode 600, §5). `app` and `migrate` use `${IMAGE:?}`; the `${VAR:?}` form makes Compose fail fast, naming the missing variable.
- **Order and health.** `migrate` waits for a healthy `db` and runs with `restart: "no"` (success = exit code 0). `app` waits for `migrate` to complete successfully, and its Compose health check calls `/readyz`, so `caddy`, which waits for a healthy `app`, starts only once the database, migrations, bundles and ledger opening are ready. The image's own `HEALTHCHECK` stays on `/healthz` for liveness. `caddy` has its own health check.
- **Restart policy.** `restart: unless-stopped` on `db`, `app` and `caddy`, so a reboot recovers without intervention; `stop_grace_period: 20s` on `app` (more than `SHUTDOWN_GRACE_MS` + 5 s).
- **CA bundle.** `/srv/systemcraft/t1/secrets/gateway-ca.pem` mounted read-only at `/run/secrets/gateway-ca.pem`; `LLM_CA_BUNDLE` points to it. Never committed and never built into the image.
- **Gateway host mapping.** `extra_hosts: ["${GATEWAY_HOSTNAME:?}:${GATEWAY_IP:?}"]` on `app`, from `compose.env`. The committed overlay holds only the variable names; the values are never committed.
- **Checks before any deploy.** `docker compose … config` shows the interpolated `SITE_ADDRESS`, `IMAGE` and `extra_hosts` (review it on screen; never paste it anywhere); `node dist/main.js --check-config` passes in the `app` container. In CI, the `image` job renders the preview and T1 files from placeholder values, checks the `extra_hosts` entry and fails when `GATEWAY_IP` is removed.
- **Environment changes** need a recreated container (`up -d --force-recreate`), because `docker compose restart` does not reread environment variables.
- **Backups** go to a host directory through `infra/backup.sh`; the runbook is [Platform: set up the Crest VM](./modules/01-platform-and-operations.md#set-up-the-crest-vm).

```caddyfile
# infra/Caddyfile (preview and T1)
{$SITE_ADDRESS} {
    {$CADDY_TLS}

    @events path_regexp events ^/api/jobs/[^/]+/events$
    handle @events {
        reverse_proxy app:3000 {
            flush_interval -1
        }
    }
    handle {
        encode zstd gzip
        reverse_proxy app:3000
    }
}
```

One file serves both: `SITE_ADDRESS=:80` gives plain HTTP inside the VPN until a host name is approved; on T1, `CADDY_TLS=tls /certs/cert.pem /certs/key.pem` with a host name in `SITE_ADDRESS` switches on the certificate the organisers approve, a `compose.env` change only. SSE is never compressed or buffered. Caddy reads both values from its runtime environment, passed by the caddy service (§5).

## 11. API documentation [GD-3]

- `@fastify/swagger` builds OpenAPI 3.1 from the Zod route schemas (`fastify-type-provider-zod`'s JSON Schema transform); every route has `tags`, `summary`, its success schema and the shared error envelope for each documented status.
- Swagger UI is served at `/docs` only when `APP_ENV` is `local` or `preview`.
- `pnpm openapi:gen` writes `docs/openapi.json`; CI fails when it drifts from the routes (CONTRACTS §10 check 2). Response examples come from `core/domain/fixtures/api/`.

## 12. Code conventions specific to this project

| Topic | Convention |
|---|---|
| Errors | Throw only `AppError(code, status, details)` in the server; deterministic packages never throw for invalid input — they return `Issue[]` |
| Money | Integer micro-USD with a `…MicroUsd` suffix; `bigint` inside cost arithmetic; formatting only through `frontend/src/shared/format.ts`, which the planned `MoneyLink.tsx` uses [GD-12] |
| Time and units | ISO 8601 UTC strings in APIs; suffixes `…Ms`, `…Sec`, `…Rps`, `…KB`, `…GB` on every quantity field |
| IDs | [GD-11] prefixes; generated only in the server with `crypto`; hashes are never used as IDs |
| Tests | Colocated `*.test.ts`; property tests in `core/*/test/property/`; goldens in `tools/eval/golden/`; E2E in `tests/e2e/`. Test names cite the case or threshold they prove (`B9-07`, `T-23`) |
| Comments | Only where needed: each formula cites its A§ section; no `TODO` without an issue number and an owning module |
| Feature priority | P1 and P2 items are driven by catalog/knowledge data (`priority` fields), not runtime feature flags; a P1 item that is not ready is simply not listed |
| Text from users or models | Rendered as plain text through React; never `dangerouslySetInnerHTML`; AI text only through the renderer (A§12.1) |
