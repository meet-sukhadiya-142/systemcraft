# Repository and development standards

> Read on Day 1 before writing code. The [documentation site](../index.html) exists. The monorepo scaffold (E4-D1-01) provides `pnpm build`, `typecheck`, `lint`, `lint:layers`, `format` and `test`; every other script, and CI, is **planned** and arrives with its task. Every secret is a placeholder; nobody commits a real value.

## 1. Monorepo layout

`systemcraft/` is the root of **one public development repository**, [meet-sukhadiya-142/systemcraft](https://github.com/meet-sukhadiya-142/systemcraft), not a docs submodule. Since E4-D1-01 it holds the monorepo scaffold (§2) beside `README.md`, `AGENTS.md` and `docs/`. See [local preview, publishing and setup](../index.html#setup). The static HTML has no build, API or external runtime assets. **GitHub Pages** deploys `docs/` from `main` to <https://meet-sukhadiya-142.github.io/systemcraft/>. `docs/.nojekyll` keeps files unchanged, and `docs/source-links.js` opens Markdown links in GitHub's rendered view there. The planned Fastify `/docs` Swagger endpoint is unrelated.

Everything committed is public, including history and the Pages site. Never commit a key, the gateway origin or host mapping, the signing CA bundle, invitation details, the original SOP or staging research. Operational evidence belongs in `evidence/` on approved local storage, excluded from Git by `.gitignore`. Share records only through the approved submission channel. If a secret is pushed, revoke it before removing it; history and forks keep it. Enable GitHub secret scanning and push protection in the repository's security settings.

**Target layout: layer first, then module.** Each top-level folder is one layer with one job, and inside each layer every module has its own folder. A slice therefore writes its code directly into its module's folders and touches no other module's files ([module guides, ownership by path](./modules/README.md#ownership-by-path)). The numbers on the right are the owning modules (implementation order). Create a module's folders only with its first real implementation or test. Never place the SPA, migrations, scripts or test suites under `docs/`.

<!-- paths:keep -->
```text
systemcraft/
├─ frontend/                   @systemcraft/web · React SPA (Vite)
│  ├─ index.html, vite.config.ts, tsconfig.json, package.json
│  └─ src/
│     ├─ app/                  main.tsx, App.tsx, providers.tsx, routes.tsx (one line per feature)              04
│     ├─ shared/               api/ (client, queries), store/ (project store, undo), ui/ (design system)        04, 12
│     ├─ workers/              the engine preview worker                                                         05
│     └─ features/             one folder per module; index.ts exports its routes and public components
│        ├─ editor/            canvas, palette, inspector, workload, export                                      04
│        ├─ results/           results panels, canvas overlays, run inspector                                    05
│        ├─ identity/          sign-in, workspace switcher, members, invitations                                 07
│        ├─ jobs/              job stream and state, traces, replay picker                                       08
│        ├─ ai/                draft, Advisor, report, Architect, reviewer findings                          10, 13
│        ├─ scenarios/         scenario bar, compare                                                             11
│        ├─ collab/            presence, cursors, live editing                                                   12
│        ├─ onboarding/        start screen, samples, welcome, tour, checklist                                   14
│        └─ admin/, accounts/, requirements/, approaches/, community/, ai-provider/              M1: 16, 17, 19–22
├─ backend/                    @systemcraft/server · Fastify API and job workers (ROLE=api, worker or all)
│  ├─ package.json (subpath imports #core/*, #modules/*), tsup.config.ts, bundles.manifest.json
│  ├─ src/
│  │  ├─ main.ts               entry: configuration, bundles, the app for ROLE                                   01
│  │  ├─ core/                 config/, http/ (app, errors, health, meta, static), security/, compute/, migrate.ts 01
│  │  └─ modules/              index.ts registers one Fastify plugin per module; each folder holds index.ts,
│  │                           routes/ and its services
│  │     ├─ catalog/ 02 · engine/ 03 · editor/ 04 · knowledge/ 06 · identity/ 07 · jobs/ 08
│  │     ├─ scenarios/ 11 · collab/ 12 · onboarding/ 14
│  │     └─ M1: admin/ 16 · accounts/ 17 · ops/ 18 · requirements/ 19 · approaches/ 20 · community/ 21
│  │        · ai-provider/ 22
│  └─ test/                    integration tests against PostgreSQL (app.inject()), one folder per module;
│                              isolation/ is the T-25 suite                                                     07
├─ database/                   @systemcraft/db · the only code that talks to PostgreSQL directly
│  ├─ package.json, drizzle.config.ts
│  ├─ src/                     client.ts, migrate.ts, migrator.ts (01); tenant.ts: withTenant, withSystem (07)
│  │  └─ schema/               one file per module (editor.ts, engine.ts, jobs.ts, …), re-exported by index.ts
│  ├─ migrations/              generated SQL, committed; one migration per pull request                          01
│  ├─ seed/                    sample projects                                                                   14
│  ├─ init/                    database roles                                                                    01
│  └─ test/                    schema contract (contract check 13) and row-level security checks             01, 07
├─ ai/                         everything that talks to a language model
│  ├─ llm/                     @systemcraft/llm · LLMClient, transports, budget, limiter, credentials        09, 18, 22
│  ├─ pipelines/               @systemcraft/ai · draft, Advisor, report, Architect, review, approaches;
│  │                           prompts/<task>@vN.md                                                      10, 13, 20
│  └─ fixtures/                recorded model responses: <task>/<scenarioId>/<attempt>.json, index.json          09
├─ core/                       pure TypeScript shared by frontend and backend: no I/O, no clock, no randomness
│  ├─ domain/                  @systemcraft/domain · schemas, types, errors, IDs; fixtures/ incl. api/        01 steward
│  ├─ catalog/                 @systemcraft/catalog · loaders, PricingProvider, edge rules; data/                02
│  ├─ engine/                  @systemcraft/engine · validate, propagate, capacity, latency, cost, verdict        03
│  ├─ knowledge/               @systemcraft/knowledge · traits, rules, cards, predicates, patterns; data/    06, 20
│  ├─ quality/                 @systemcraft/quality · checks G0–G10                                      06, 10, 13
│  ├─ optimizer/               @systemcraft/optimizer · sizer, moves, enumerator, certificates                   11
│  ├─ scenarios/               @systemcraft/scenarios · comparisons, ranking, approach matrix                11, 20
│  └─ collab/                  @systemcraft/collab · shared-document model (Yjs)                                 12
├─ tools/                      CLIs, never bundled into frontend or backend: pricing-snapshot/ 02 · docs-gen/ 02 ·
│                              eval/ (golden/, suites/, report/) 15 · probe/ 09 · admin/ M1 16
├─ tests/                      suites that span layers
│  ├─ e2e/                     Playwright: each module's journeys, the judge path, cross-runtime, CSP, perf/  04, 15
│  └─ load/                    k6 load phases and the capacity report (M1)                                       18
├─ infra/                      Dockerfile, docker-compose.yml (+ .dev.yml, .preview.yml, .t1.yml), compose.env.example,
│                              Caddyfile, Caddyfile.t1, backup.sh, smoke.sh; M1: backup/ (restore-drill.sh)       01, 18
├─ docs/                       index.html (diagram source), pricing.html, site.css, explorer.js, prices.js, source-links.js,
│                              .nojekyll, ARCHITECTURE.md, hackathon2_api_sop.md (SOP summary), implementation/,
│                              systemcraft-architecture-note.pdf, systemcraft-architecture.svg (archived baseline)
├─ evidence/                   future local records: daily/, release/, eval/ (not committed or published)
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

**Moving today's code.** The scaffold already uses this layout. The Day 1 line was built on the earlier one: its landing pull request merges `main` in with rename detection off and then moves its files with [PLT-08](./modules/01-platform.md#plt-08), on D2 before any D2 branch starts ([modules §7](./modules/README.md#7-moving-from-the-day-1-line)). From then on every slice writes directly into the folders above.

<!-- paths:keep -->
| Today | Moves to |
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
| `package.json` | `"private": true`, `"type": "module"`, `"packageManager": "pnpm@12.30.1"`, `"engines": { "node": "26" }` (the Active LTS major [GD-1], pinned on D1); scripts below |
| `pnpm-workspace.yaml` | `packages: [frontend, backend, database, ai/llm, ai/pipelines, core/*, tools/*]` and `registry: https://registry.npmjs.org/` (see **Registry** below); `allowBuilds` records which dependency install scripts may run (`esbuild: false`: its binary ships as an optional dependency) |
| `vitest.config.ts` | One Vitest project per workspace package, named after the package (for example `@systemcraft/web` for `frontend/`), so `pnpm --filter @systemcraft/<package> test` runs one package. Replaces `vitest.workspace.ts`, which current Vitest no longer reads. Package scripts pass `--passWithNoTests`; the root run fails when there are no tests at all |
| `turbo.json` | Tasks `build` (dependsOn `^build`, outputs `dist/**`), `typecheck`, `lint`, `test`, `dev` (persistent, no cache); `globalDependencies: ["tsconfig.base.json"]`, so a change to the base config invalidates every cached result instead of replaying a stale pass |
| `tsconfig.base.json` | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `target ES2022`, `module`/`moduleResolution` `NodeNext` (`frontend` overrides to `Bundler`) |
| Imports inside an app | `frontend`: the `@/` alias for `frontend/src/` (`paths` in `frontend/tsconfig.json` and `resolve.alias` in Vite). `backend`: Node subpath imports `#core/*` and `#modules/*` in `backend/package.json` (`imports`), which `tsx`, `tsup` and TypeScript all resolve. A module is imported only through its `index.ts` (§3) |
| Package `exports` | Internal packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`): Vite compiles them for the web; `tsx` runs them in development; `tsup` bundles them into the server and tool outputs |
| `backend/tsup.config.ts` | Entries `src/main.ts`, `src/core/compute/worker.ts`, `src/core/migrate.ts` (runs the `@systemcraft/db` migrator), `src/modules/jobs/ledger-opening.ts`; `noExternal: [/^@systemcraft\//]`; copies `database/migrations/` and data bundles into `dist/` |
| `database/drizzle.config.ts` | Schema `src/schema/index.ts`, output `migrations/`, dialect PostgreSQL; `pnpm db:generate` and `pnpm db:migrate` run it through `pnpm --filter @systemcraft/db` |
| `frontend/vite.config.ts` | Dev server on 5173 with `server.proxy: { '/api': 'http://localhost:3000' }` (SSE passes through); `resolve.alias` `@` → `src`; worker format `es` |

**Registry: public npm only.** Every package is installed from `https://registry.npmjs.org/`, on every machine. Windows laptops, CI and Docker builds cannot reach a corporate mirror, so nothing may depend on one.

- `pnpm-workspace.yaml` commits the registry, and the Dockerfile's `deps` stage copies it with the lockfile.
- A developer machine whose npm config points at a mirror overrides it for this project only, never globally: set `npm_config_userconfig` to a file containing only `registry=https://registry.npmjs.org/`, and set `npm_config_registry` and `pnpm_config_registry` to the same URL. Check with `npm config get registry`, `pnpm config get registry` and `npm config get userconfig` before the first install and after every dependency change. Do not run `npm config set`, `pnpm config set` or `npm login`.
- `.npmrc` is git-ignored (pnpm keeps credentials there, and this repository needs none).
- `pnpm-lock.yaml` and every change are searched for the mirror's host name before a merge: there must be no match, and any URL in the lockfile must be on `registry.npmjs.org`.
- If the public registry is unreachable or reports a certificate error, stop and tell the lead. Never fall back to a mirror, disable `strict-ssl` or set `NODE_TLS_REJECT_UNAUTHORIZED=0`.

**Project-local toolchain (optional).** A machine where global installs are not allowed keeps the pinned Node and pnpm in `.toolchain/` at the repository root (git-ignored and Docker-ignored; deleting it removes everything). A `.toolchain/env.sh` that every command sources sets `PATH`, the npm, pnpm and Playwright caches and the registry variables above. ESLint, Prettier, TypeScript, Vitest, Turborepo and dependency-cruiser ignore it.

**Root scripts** (all run through Turborepo where it applies). Only `build`, `typecheck`, `lint`, `lint:layers`, `format` and `test` exist after E4-D1-01; the others arrive with their tasks:

| Script | Does |
|---|---|
| `pnpm dev` | Web (Vite, 5173) and server (`tsx watch`, 3000) together; needs `pnpm db:up` first |
| `pnpm db:up` / `pnpm db:down` | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml up -d db` / `down` |
| `pnpm db:generate` / `pnpm db:migrate` | `drizzle-kit generate` / apply migrations, both in `database/` [GD-19] |
| `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm lint:layers`, `pnpm format` | Build; `tsc --noEmit` per package; ESLint + Prettier check; dependency-cruiser; Prettier write |
| `pnpm test`, `pnpm test:golden`, `pnpm test:property`, `pnpm test:e2e` | Vitest unit; oracle goldens; fast-check properties; Playwright |
| `pnpm contracts` | CONTRACTS §10 checks: fixtures parse, OpenAPI drift, LLM schema denylist, move registry |
| `pnpm openapi:gen`, `pnpm bundles:manifest`, `pnpm samples:build`, `pnpm docs:gen` | Regenerate committed artefacts (CI fails if any is stale) |
| `pnpm pricing:snapshot`, `pnpm fixtures:new <task> <scenarioId>`, `pnpm eval <command>`, `pnpm ledger:opening` | Tools ([Catalog](./modules/02-catalog.md), [LLM](./modules/09-llm.md), [Evaluation](./modules/15-evaluation.md), [Jobs](./modules/08-jobs.md)) |
| `pnpm probe` | Isolated probe; refuses to run unless `APP_ENV=spike` |
| `pnpm dev:api`, `pnpm dev:worker` | **Proposed (M1, [OPS-01](./modules/18-operations.md#ops-01)):** the API and worker roles as separate local processes; `pnpm dev` keeps `ROLE=all` |
| `pnpm admin:grant --email <address>`, `pnpm admin:revoke --email <address>` | **Proposed (M1, [ADM-03](./modules/16-administration.md#adm-03)):** grant or remove the platform administrator role; run by an operator with database access; audited |
| `pnpm load:run <phase>` | **Proposed (M1, [OPS-05](./modules/18-operations.md#ops-05)):** a k6 load-test phase from `tests/load/` against a staging stack (k6 is an external tool, not a dependency) |

## 3. Layer rules (A§4.4, enforced in CI from Day 1)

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

- **One source.** Every cross-package or cross-process shape is a Zod schema in `core/domain`; TypeScript types are `z.infer` of the schema. JSON Schemas (OpenAPI, LLM structured output, inspector forms) are generated by the **one pinned converter chosen at the D1 freeze (GD-23)**:
  - **preferred:** Zod 4's native `z.toJSONSchema()`, because `zod-to-json-schema` is deprecated;
  - **fallback:** Zod 3 with `zod-to-json-schema`, per A§4.9.

  `fastify-type-provider-zod` is pinned to the version its compatibility matrix lists for that Zod major. Never hand-write a duplicate interface in an app.
- **Files.** `src/schemas/<area>.ts` (graph, catalog, results, scenarios, optimizer, knowledge, ai, jobs, api); `src/errors.ts` (codes and HTTP mapping); `src/ids.ts` (prefixes and the GD-11 pattern, plus the pure `edgeId()` generator; random ID generation lives in the server); `src/text.ts` (code-point length, label sanitiser); `src/pointer.ts`.
- **Fixtures.** `core/domain/fixtures/*.json` are the shared examples every team builds against on Day 1: the I1 document, the I1 result with all eight cost lines, the surge computation and set, and job outputs. Each fixture is parsed in CI.
- **Versioning.** `domain` is `1.0.0` at the `contracts-v1` tag (D1 12:00). After the freeze, a change is a PR labelled `contract-change` with approvals from every affected owner (CODEOWNERS), a fixture update in the same PR and a minor version bump; removing or renaming a field after the freeze needs all four leads ([CONTRACTS.md](./CONTRACTS.md) §1).
- **Strictness.** Object schemas are `.strict()` at API and LLM boundaries (unknown keys → `E_VALIDATION`), so a malformed document is rejected rather than silently trimmed.

## 5. Environment variables and configuration

Use the [internal gateway setup](../hackathon2_api_sop.md). Never commit the original SOP, host mappings, named contacts, dashboard details or keys. The [infrastructure chart](../pricing.html) and [model list prices](../pricing.html#tokens) are separate references. Neither is a drop-in runtime configuration.

Configuration is validated at startup by `backend/src/core/config/env.ts` ([Platform: configuration and startup rules](./modules/01-platform.md#configuration-and-startup-rules)). Secrets exist only in host-side env files (mode 600) or CI secrets created by E4; `.env.example` contains placeholders only. Values below in angle brackets are **placeholders, never real values**.

| Variable | local | preview | crest (T1) | Notes |
|---|---|---|---|---|
| `APP_ENV` | `local` | `preview` | `crest` | `spike` is accepted only by `tools/probe`; the server refuses it |
| `ROLE` | `all` | `all` | `all` | `api` / `worker` exist for a later split (A§4.3) |
| `PORT` | `3000` | `3000` | `3000` | [GD-10]; Caddy publishes 80/443 |
| `DATABASE_URL` | `postgres://systemcraft:<local-password>@localhost:5432/systemcraft` | `<preview db url>` | `<T1 db url>` | A different database and password per environment; never copied between them |
| `APP_ACCESS_CODE` | `<any 8+ chars>` | `<≥ 20 random chars>` | `<new ≥ 20 random chars>` | Team scope; rotated before the demo (A§12.1) |
| `JUDGE_ACCESS_CODE` | absent | absent | `<≥ 20 random chars>` | Judge scope, T1 only |
| `SESSION_SECRET` | `<openssl rand -base64 32>` | same command, new value | same command, new value | 32 bytes, base64 |
| `LLM_TRANSPORT` | `fixture` | `fixture` | `direct` | Startup rule (A§4.7) |
| `LLM_BASE_URL` | absent | absent | `<approved HTTPS origin>` | No path, trailing slash or `/v1`; SDK appends `/v1` once. Never sent to the browser or logged |
| `LLM_API_KEY` | absent | absent | `<delivered by organisers>` | Redacted everywhere |
| `LLM_API_KEY_DEMO` | absent | absent | `<capped demo key, only if issued>` | Optional (E4-D1-07 request 7b): `demo`-tagged calls use it under a hard cap ([LLM: client specification](./modules/09-llm.md#llm-client-specification) source 2). Absent → every call uses `LLM_API_KEY`. Redacted everywhere, and must be absent on `local` and `preview` ([Platform: configuration and startup rules](./modules/01-platform.md#configuration-and-startup-rules)) |
| `NODE_EXTRA_CA_CERTS` | absent | absent | `/run/secrets/gateway-ca.pem` (mounted signing CA bundle) | Mount `CDSYS-CA-bundle.crt`, not the old server certificate. Read by Node at process start; TLS verification is never disabled |
| `MODEL_ROUTES` | absent | absent | `{"extract":{"primary":"<model id>","fallback":"<model id>"}, "topology":{…}, …}` | Task → primary and fallback model IDs (`fallback` may be `null`); IDs from the organisers / probe (A§2.2) |
| `LLM_BUDGET_USD` | absent | absent | `10` | Hard cap; the ledger enforces 60% / 85% / 100% and refuses paid calls until the opening balance exists |
| `REVIEW_AUTORUN` | `true` | `true` | `true` | R1 runs automatically after drafts and Architect results; `false` leaves it on demand only, and `GET /api/meta` reports it as `reviewAutoRun`. Set by E4 when the T-18 slice rule triggers (A§10.9). A change needs a recreated container (`up -d --force-recreate`), because `docker compose restart` doesn't reread environment variables |
| `HOST_ID` | optional | optional | `<slug, e.g. t1>` | Lease owner prefix (`hostId:bootId`) for boot reclaim; defaults to the hostname |
| `LOG_LEVEL` | `debug` | `info` | `info` | pino level |
| `EMAIL_TRANSPORT` | `file` | `smtp` | `smtp` | **Proposed (M1, [ACC-01](./modules/17-accounts.md#acc-01)).** `file` writes each email to the git-ignored `.local/mail/` folder, never to the log, and is refused outside `local` |
| `SMTP_URL` | absent | `<smtp url with credentials>` | `<smtp url with credentials>` | **Proposed (M1).** Secret; redacted everywhere. Without it, `auth.recovery` falls back to admin links |
| `EMAIL_FROM` | `<any address>` | `<sender address>` | `<sender address>` | **Proposed (M1).** The sender of account emails |
| `PUBLIC_BASE_URL` | `http://localhost:5173` | `<https preview origin>` | `<https T1 origin>` | **Proposed (M1).** Absolute links in emails; the token stays in the URL fragment |
| `WORKER_CONCURRENCY` | `1` | `1` | `1` | **Proposed (M1, [OPS-01](./modules/18-operations.md#ops-01)).** Multiplies each job class's per-process concurrency on `ROLE=worker`. In M1, model routing moves from `MODEL_ROUTES` to platform settings ([ADM-05](./modules/16-administration.md#adm-05)) |
| `PROVIDER_KEYS_KEK` | `<base64 32 bytes>` | absent | `<base64 32 bytes>` | **Proposed (M1, [KEY-02](./modules/22-provider-keys.md#key-02)).** Secret. Seals workspace AI provider keys; never in the database or its backups. Without it, workspace keys are unavailable. Changing it without re-sealing makes the stored keys unreadable |
| `PROVIDER_KEYS_KEK_ID` | `k1` | absent | `k1` | **Proposed (M1).** The label stored with each sealed key, for rotation |

**Committed (non-secret) configuration:**

Require one confirmed rate pair per model for the accepted range. Enforce the **100,000 input-token maximum** before reservation, independently of the spending bound ([LLM: client specification](./modules/09-llm.md#llm-client-specification)).

| File | Owner | Content |
|---|---|---|
| `ai/llm/config/rates.json` | E3 | The rate and bound card (CONTRACTS `RatesCard`; errata 2026-12-19): per model a sourced `rate` and an organiser-confirmed `billingBound` (`overheadTokens`, `maxAttempts`, `servedBy`), each with source and date or `null`; top-level `hardCaps` (`per_class` or `single_key`, `failClosed: true`) or `null`; `proxyHeaders`, the organisers' confirmation that omitted attempt-count headers mean 0, or `null`; `estimateOverheadTokens` 2,048 for estimates only. Every probed or routed model needs a sourced rate, even under hard caps; paid calls are held (`E_RATES_UNCONFIRMED`) unless the model also has a bound, or `hardCaps` is set ([LLM: client specification](./modules/09-llm.md#llm-client-specification)). Built into the image: rc-1 carries the D5 12:30 commit, and later confirmations reach `release-1` ([E3-D5A-02](./modules/09-llm.md#e3-d5a-02)) |
| `ai/llm/src/routes.ts` defaults | E3 | Output-token caps per task, exactly A§10.2's table ([LLM: client specification](./modules/09-llm.md#llm-client-specification)) |
| `backend/src/core/security/rate-limit.ts` | E4 | Login, AI-job and general limits (A§12.1, [GD-16]) |
| `backend/src/modules/jobs/kinds.ts` | E4 | Queue, concurrency and attempt deadline per job kind ([Jobs: job system](./modules/08-jobs.md#job-system)) |
| `core/knowledge/data/checklist.json` thresholds | E4 | G5 thresholds shown with each finding (D-23) |
| `infra/Caddyfile`, `infra/Caddyfile.t1` | E4 | `{$SITE_ADDRESS}` placeholder; TLS per environment |
| `infra/compose.env.example` | E4 | The Compose interpolation keys with placeholders only |

**Compose-only variables** (read by `docker compose --env-file <file>`, never by the app): `POSTGRES_PASSWORD` (PostgreSQL superuser, used only by the init script), `SYSTEMCRAFT_DB_PASSWORD` (the least-privilege `systemcraft` role), `SITE_ADDRESS` (Caddy host name), `IMAGE` (image tag deployed on preview and T1).

- **Interpolation.** Compose interpolates `${…}` only from the file passed with `--env-file`. On hosts it is always `--env-file /srv/systemcraft/compose.env`, with the app's own variables in `/srv/systemcraft/app.env` (`env_file:`).
- **Caddy.** It reads `{$SITE_ADDRESS}` from **its runtime environment**, so the caddy service passes it explicitly: `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`. `docker compose … config` must show the interpolated value before any deploy.

## 6. Git workflow and commit conventions

Work is organised by module; the full rules, with examples, are in [modules/README.md §4](./modules/README.md#4-working-rules).

| Topic | Rule |
|---|---|
| Model | Trunk-based on public `main` (A§14.6), organised by module: one short branch and one pull request per slice, squash-merged as soon as CI is green and the module owner approves. Modules depend on each other only through contracts and fixtures, so no branch waits for another. A merge that changes `docs/` republishes the Pages site, so check the site locally first. Protected application preview has its own build and deployment. Update `AGENTS.md` in the same PR when setup, state, paths or validation change. |
| Branches | `<module>/<slice-id>-<slug>` from `main`, for example `engine/eng-08-queue-fluid` or `jobs/job-01-runner`; live < 1 day. Keep a branch current with `git rebase origin/main` and push a rebased branch with `git push --force-with-lease`, never `--force`. Stack pull requests only inside one module; across modules, use the contract and its fixture |
| Pull requests | One slice, one module: < 400 changed lines where possible, not counting generated artefacts, fixtures and the lockfile; one approving review from the module owner; engine and scenario slices also need E4 (oracle author). A **contract PR** carries only `core/domain`, its fixtures and CONTRACTS.md, is labelled `contract-change` and needs every affected module owner. The PR template asks for the module, slice ID, contracts and fixtures used, tests run, thresholds affected and screenshots for UI |
| Merging | **Squash and merge** when CI is green; there are no merge windows. `main` stays deployable: a red `main` is fixed first, by reverting the pull request that broke it. The Day 1 shared line lands once with **Create a merge commit**, so its commits and `contracts-v1` stay reachable ([modules/README.md §7](./modules/README.md#7-moving-from-the-day-1-line)). On D5 nothing merges between the 12:30 candidate cutoff and the 14:00 `rc-1` tag ([ROADMAP.md](./ROADMAP.md) §1) |
| Commit format | The pull request title becomes the squash commit: `type(scope): <slice ID> summary`, for example `feat(engine): ENG-08 queue and stream fluid model` · types `feat`, `fix`, `test`, `data` (catalog, pricing, knowledge, fixtures), `docs`, `refactor`, `perf`, `build`, `ci`, `chore` · scopes = module names, which are the guide file names without their numbers, in implementation order: `platform`, `catalog`, `engine`, `editor`, `results`, `knowledge`, `identity`, `jobs`, `llm`, `ai-assistant`, `scenarios`, `collaboration`, `ai-decisions`, `onboarding`, `evaluation`, and for M1 `administration`, `accounts`, `operations`, `requirements`, `approaches`, `community`, `provider-keys` · a title and an optional body, with no `Co-authored-by` or other trailers |
| Engine versions | A formula change bumps the engine semver and, in the same PR, updates recorded result hashes; golden **expected values** change only through the oracle log with E4's approval |
| Prompt and schema versions | A prompt or LLM-schema change bumps `prompts@vN` / the schema version and reruns fixture contracts; after D5 PM it also needs fresh affected live cases before promotion (A§14.6) |
| Tags | `contracts-v1` (D1, on the commit that froze `core/domain` 1.0.0; it reaches `main` with the Day 1 merge), `day-1` … `day-5` (on the `main` commit each day's 18:00 checkpoint passed on), `rc-0` (D4 18:30, overnight suite), `rc-1` (D5 14:00, on the 12:30 candidate commit, only with every CI hard gate green on that exact commit), `release-1` (D6 10:30 code freeze; both rehearsals run on it) |
| CODEOWNERS | By module: each module's paths with its owner ([ownership by path](./modules/README.md#ownership-by-path)), so a pull request inside one module needs that owner only · `core/domain/` every module owner (contract PRs) · `tools/eval/golden/` E4 only |

## 7. Local development setup (after E4-D1-01)

```bash
# Prerequisites: Git, Docker with Compose v2, nvm (or the pinned Node LTS installed directly)
git clone <repository-url> systemcraft && cd systemcraft
nvm install && nvm use                 # reads .nvmrc [GD-1]
npm install -g pnpm@<version pinned in package.json "packageManager">   # Node 25+ no longer bundles Corepack (GD-23)
pnpm install --frozen-lockfile
cp .env.example .env                   # then fill the local placeholders:
#   APP_ACCESS_CODE=<any 8+ characters>   SESSION_SECRET=$(openssl rand -base64 32)
#   POSTGRES_PASSWORD=<local>   SYSTEMCRAFT_DB_PASSWORD=<local>   DATABASE_URL uses the same password
pnpm db:up                             # PostgreSQL 16 on 127.0.0.1:5432 (dev override)
pnpm db:migrate
pnpm dev                               # web http://localhost:5173 (proxies /api to :3000); server http://localhost:3000
```

CI and the Dockerfile install the same pinned pnpm the same way (`npm install -g pnpm@<pinned>`). None of them relies on Corepack being present. The pinned versions are Node 26 (`.nvmrc`, `engines`) and `pnpm@12.30.1` (`packageManager`).

| Task | Command |
|---|---|
| One package's tests | `pnpm --filter @systemcraft/engine test` |
| Goldens, properties, layers | `pnpm test:golden`, `pnpm test:property`, `pnpm lint:layers` |
| E2E against a local production build | `pnpm build && pnpm test:e2e` (Playwright starts the built server on 3000 with `LLM_TRANSPORT=fixture`) |
| The whole stack in containers | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build` |
| Reset the local database | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml down -v && pnpm db:up && pnpm db:migrate` |
| psql shell | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml exec db psql -U systemcraft systemcraft` |
| New LLM fixture skeleton | `pnpm fixtures:new extract flash-sale` |
| Regenerate committed artefacts | `pnpm openapi:gen && pnpm bundles:manifest && pnpm samples:build && pnpm docs:gen` |

The server's `dev` script loads the root `.env` with Node's `--env-file` option and runs TypeScript through `tsx`; nobody needs gateway access to develop (fixture transport only).

## 8. CI pipeline (`.github/workflows/ci.yml`, [GD-2])

Each stage blocks merges from its **Starts** day. Before that it runs against fixtures and route contracts, as the daily gate matrix in [ROADMAP.md](./ROADMAP.md) §1.1 shows.

| # | Stage | Command | Blocks merge | Starts |
|---|---|---|---|---|
| 1 | Install | `npm install -g pnpm@<pinned>` then `pnpm install --frozen-lockfile` (cached store and Turborepo cache) | Yes | D1 |
| 2 | Lint and format | `pnpm lint` | Yes | D1 |
| 3 | Types | `pnpm typecheck` | Yes | D1 |
| 4 | Layers | `pnpm lint:layers` | Yes | D1 |
| 5 | Unit and integration | `pnpm test` (PostgreSQL 16 service container for server tests; the T-25 tenant-isolation suite from D4) | Yes | D1 |
| 6 | Golden (T-01) | `pnpm test:golden` (B9-01–10 from D2, 11–25 from D4) | Yes | D2 |
| 7 | Data checks (T-04, T-05), knowledge coverage and the selectable-variant check | `pnpm data:check`, the thin runner from E4-D2-02 (wrapped by `pnpm eval run --suite data` from D4): entries marked delivered from D2, **all** P0 and P0-lite entries from D4. The D1 palette is labelled fixture data | Yes | D2 |
| 8 | Contracts | `pnpm contracts` (each check enabled with its producer, CONTRACTS §10; check 11, the pipeline adapters, from D3; check 12, the preview bundle, from D2) | Yes | D1 |
| 9 | Generated artefacts fresh | regenerate, then `git diff --exit-code` | Yes | D1 |
| 10 | Property and fuzz (T-03, T-07, T-26) | `pnpm test:property` (generators added per archetype; the shared-document convergence properties from D2; ≥ 1,000 cases with the seed printed from D5A) | Yes | D2 (partial), full D5A |
| 11 | Cross-runtime hashes (T-02) | `pnpm eval run --suite crossruntime`: Playwright Chromium vs Node; a 200-input smoke from D3, then **the same 1,000 seeded inputs, twice in each runtime**, from D5A | Yes | D3 (smoke), D5A (full) |
| 12 | Optimiser proofs (T-12–T-14) | `pnpm eval run --suite b4,b10` (B4's 6 proved cases with the controls reported separately; B10 winner and proof coverage) | Yes | D4 (no G9), D5A (with G9) |
| 13 | AI checks (T-22, T-23) and B6 | `pnpm eval run --suite t22,t23,b6` (fixture transport) | Yes | D3 (b6), D4 (t22, t23) |
| 14 | Audit | `pnpm audit --prod --audit-level high` | Report on PRs; blocks release tags [GD-15] | D1 |
| 15 | E2E | `pnpm test:e2e` on the built image; the judge path grows daily and is full from D5A (ROADMAP §1.1) | Required before each preview deploy | D1 |
| 16 | Image smoke test | `infra/smoke.sh`: `docker save`/`load` round trip, then from the runtime image `--check-config`, `migrate`, `/healthz` and `/readyz`, static `index.html`, an engine run (worker thread), a fixture job (from D3) and every CLI entry point | Yes on `main` and tags | D1 |
| 17 | Image and deploy | build image, record image ID, deploy preview | `main` only | D1 |
| 18 | Release gate | `pnpm eval run --suite all --env preview` on the exact commit to be tagged: every hard suite present, non-empty and not quarantined. T-06 is manual (D5 PM) and gates the release status, not the `rc-1` tag | Blocks `rc-*` and `release-*` tags | D4 (`rc-0`, overnight) |

Target: stages 1–9 under 10 minutes on a pull request (ROADMAP D1 acceptance); stages 10–16 run in parallel jobs.

## 9. Logging, redaction and debugging (A§12.4)

**Log line** (pino JSON): `time`, `level`, `msg`, `reqId`, `traceId`, `workspaceId`, `userId`, `projectId`, `jobId`, `route`, `status`, `durationMs`, plus event-specific fields. The session `sid` is logged only as a short hash.

**Redaction list** (`backend/src/core/http/app.ts` pino `redact.paths`, censor `[REDACTED]`): `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `*.accessCode`, `*.apiKey`, `*.LLM_API_KEY`, `*.LLM_API_KEY_DEMO`, `*.SESSION_SECRET`, `*.DATABASE_URL`, `*.password`, `*.token`, `*.invitationToken`, `*.messages`, `*.prompt`, `*.rawResponse`, `*.requirement`, `*.question`. User text (requirements, questions, labels) is logged only as length and SHA-256 prefix, and an email address only as a SHA-256 prefix. Never logged anywhere: access codes, passwords and their hashes, invitation tokens, cookies, the gateway URL and key, prompts, raw model output, book text.

**Debugging recipes**

| Symptom | Where to look |
|---|---|
| Status bar never shows "Verified" | Compare the worker's `resultHash` with `GET /api/versions/:vid`; `trace_spans` with `attrs.site = 'browser'` for the same `inputHash`; run `pnpm test:golden` — a mismatch is a determinism defect for E1 |
| Job stuck in `running` | `GET /api/jobs/:id`; `SELECT status, attempt, lease_owner, lease_expires_at, attempt_deadline, dispatched_at, cancel_requested_at FROM jobs WHERE id = '…'`; `SELECT seq, attempt, type FROM job_events WHERE job_id = '…' ORDER BY seq`. The sweeper re-queues within about 70 s of a lost lease, and boot reclaim does it at once after a restart; a `queued` job with `dispatched_at` NULL is waiting for the dispatcher |
| No SSE events on preview or T1 | Browser devtools EventStream tab; response header `x-accel-buffering: no`; Caddy `flush_interval -1` on the events path; heartbeat every 15 s |
| Budget `blocked` / `demo_only` / `unreconciled` | `GET /api/budget`; `SELECT status, count(*), sum(coalesce(cost_micro_usd, reserved_micro_usd)) FROM budget_ledger GROUP BY status`; on T1, `SELECT * FROM budget_ledger WHERE tag = 'opening'` (exactly one row) |
| `E_RATES_UNCONFIRMED` | A routed model lacks a sourced rate or a confirmed bound ([LLM: client specification](./modules/09-llm.md#llm-client-specification)). `--check-config` prints the bound source. Nothing was sent; check `evidence/release/ACCESS.md` requests 5 and 7. |
| `E_ROUTE_UNAVAILABLE` | `GET /api/meta` → `routesVerified`; `MODEL_ROUTES` for the task's profile (`primary: null` means nothing qualified); the server log's discovery retries. Deterministic results and replays still work (A§2.2) |
| `E_BOUND_EXCEEDED` | `SELECT * FROM budget_ledger WHERE status = 'exceeded' AND cleared_reason IS NULL`: compare `cost_micro_usd` with `reserved_micro_usd` and the request size in the span. Raise that model's `overheadTokens` in `rates.json` through a reviewed PR, then E4 records `cleared_reason` ([LLM: client specification](./modules/09-llm.md#llm-client-specification)) |
| `E_REPLAY_MISMATCH` | The job's error lists every difference (release image, bundles, prompt version, base document, requirement); re-record on the current release, never fall back to live |
| `E_FIXTURE_MISSING` | The job's `fixture:<scenarioId>` tag and the task in the error; add the fixture with `pnpm fixtures:new` and an `index.json` entry |
| A number looks wrong | Run inspector derivation → capacity or price source → `pnpm test:golden` → the oracle spreadsheet; never edit an expected value to make a test pass |
| Server refuses to start | The startup message names the rule (environment/transport pair, bundle digest, secret length); values are never printed |

## 10. Docker, Compose and Caddy

**Dockerfile** (`infra/Dockerfile`, multi-stage): `deps` (install the pinned pnpm with `npm install -g pnpm@<pinned>`, copy lockfile and manifests, `pnpm fetch`) → `build` (`pnpm install --offline --frozen-lockfile`, `pnpm build`, `pnpm bundles:manifest` check) → `runtime` (Node LTS slim **pinned by digest**, non-root `node` user, `backend/dist`, `frontend/dist` as static files, data bundles, production dependencies only; `HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"`; `CMD ["node", "dist/main.js"]`).

| Compose file | Services and differences |
|---|---|
| `infra/docker-compose.yml` (base) | `db` (`postgres:16`, health check `pg_isready`, named volume, `database/init/` mounted as `/docker-entrypoint-initdb.d` creates the `systemcraft` role NOSUPERUSER NOCREATEDB NOCREATEROLE), `migrate` (one-off `node dist/core/migrate.js`), `app` (`ROLE=all`); internal network; **no published ports** |
| `infra/docker-compose.dev.yml` | Publishes `db` on `127.0.0.1:5432` and `app` on `127.0.0.1:3000`; builds the image locally; `app` and `migrate` under profile `app` |
| `infra/docker-compose.preview.yml` | `app` and `migrate` use `${IMAGE}`; adds `caddy` (`caddy:2`, ports 80/443, `infra/Caddyfile`, `caddy_data` volume, `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`) |
| `infra/docker-compose.t1.yml` | Same as preview but `infra/Caddyfile.t1`, organiser certificate files mounted read-only, the gateway CA mounted at `/run/secrets/gateway-ca.pem`; `env_file: /srv/systemcraft/app.env`; caddy gets `SITE_ADDRESS` the same way. Always run with `--env-file /srv/systemcraft/compose.env` |

```caddyfile
# infra/Caddyfile (preview: automatic HTTPS for a public DNS name)
{$SITE_ADDRESS} {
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

`infra/Caddyfile.t1` is identical except for a `tls <cert-file> <key-file>` line using the certificate the organisers approve (or another approved ingress); SSE is never compressed or buffered.

## 11. API documentation [GD-3]

- `@fastify/swagger` builds OpenAPI 3.1 from the Zod route schemas (`fastify-type-provider-zod`'s JSON Schema transform); every route has `tags`, `summary`, its success schema and the shared error envelope for each documented status.
- Swagger UI is served at `/docs` only when `APP_ENV` is `local` or `preview`.
- `pnpm openapi:gen` writes `docs/openapi.json`; CI fails when it drifts from the routes (CONTRACTS §10 check 2). Response examples come from `core/domain/fixtures/api/`.

## 12. Code conventions specific to this project

| Topic | Convention |
|---|---|
| Errors | Throw only `AppError(code, status, details)` in the server; deterministic packages never throw for invalid input — they return `Issue[]` |
| Money | Integer micro-USD with a `…MicroUsd` suffix; `bigint` inside cost arithmetic; formatting only in `frontend/src/shared/ui/MoneyLink.tsx` [GD-12] |
| Time and units | ISO 8601 UTC strings in APIs; suffixes `…Ms`, `…Sec`, `…Rps`, `…KB`, `…GB` on every quantity field |
| IDs | [GD-11] prefixes; generated only in the server with `crypto`; hashes are never used as IDs |
| Tests | Colocated `*.test.ts`; property tests in `core/*/test/property/`; goldens in `tools/eval/golden/`; E2E in `tests/e2e/`. Test names cite the case or threshold they prove (`B9-07`, `T-23`) |
| Comments | Only where needed: each formula cites its A§ section; no `TODO` without an issue number and owner |
| Feature priority | P1 and P2 items are driven by catalog/knowledge data (`priority` fields), not runtime feature flags; a P1 item that is not ready is simply not listed |
| Text from users or models | Rendered as plain text through React; never `dangerouslySetInnerHTML`; AI text only through the renderer (A§12.1) |
