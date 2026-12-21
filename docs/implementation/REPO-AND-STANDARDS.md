# Repository and development standards

> Read on Day 1 before writing code. The [documentation site](../index.html) exists. The monorepo scaffold (E4-D1-01) provides `pnpm build`, `typecheck`, `lint`, `lint:layers`, `format` and `test`; every other script, and CI, is **planned** and arrives with its task. Every secret is a placeholder; nobody commits a real value.

## 1. Monorepo layout

`systemcraft/` is the root of **one public development repository**, [meet-sukhadiya-142/systemcraft](https://github.com/meet-sukhadiya-142/systemcraft), not a docs submodule. Since E4-D1-01 it holds the monorepo scaffold (§2) beside `README.md`, `AGENTS.md` and `docs/`. See [local preview, publishing and setup](../index.html#setup). The static HTML has no build, API or external runtime assets. **GitHub Pages** deploys `docs/` from `main` to <https://meet-sukhadiya-142.github.io/systemcraft/>. `docs/.nojekyll` keeps files unchanged, and `docs/source-links.js` opens Markdown links in GitHub's rendered view there. The planned Fastify `/docs` Swagger endpoint is unrelated.

Everything committed is public, including history and the Pages site. Never commit a key, the gateway origin or host mapping, the signing CA bundle, invitation details, the original SOP or staging research. Operational evidence belongs in `evidence/` on approved local storage, excluded from Git by `.gitignore`. Share records only through the approved submission channel. If a secret is pushed, revoke it before removing it; history and forks keep it. Enable GitHub secret scanning and push protection in the repository's security settings.

**Target layout.** Create development directories only with their first real implementation or test. Never place the SPA, migrations, scripts or test suites under `docs/`.

```text
systemcraft/
├─ apps/
│  ├─ web/                     React SPA (E2): src/{app, api, sse, store, workers, canvas, palette, inspector, workload, results,
│  │                           scenarios, compare, ai, run-inspector, trace, export, ui}; vite.config.ts; index.html
│  └─ server/                  Fastify API + job runner (E4): src/{config, http, security, services, jobs, sse, events, tracing,
│                              compute, db, tools}; seed/; bundles.manifest.json; tsup.config.ts
├─ packages/                   (npm scope @systemcraft/*)
│  ├─ domain/                  Zod schemas and types, error codes, edgeId(), canonicalJson(), LLM task schemas, JSON Pointer and text helpers; fixtures/ (E4 steward)
│  ├─ catalog/                 catalog-internal file shapes (the §3.2 schemas come from domain), loaders (selectable check),
│  │                           PricingProvider, resolveEdgeRule (E1); data/ variants (meters, deployments), tiers, capacity,
│  │                           latency, swap-matrix, moves, edge-rules, assumptions, price-map, pricing/<snapshotId>.json and
│  │                           organiser-chart-<date>.tsv (E1 + E4)
│  ├─ knowledge/               load, digest, deriveTraits, retrieve, policy (PolicyContext), predicates/ + evaluatePredicate (E4;
│  │                           apigw-to-alb predicate by E1); data/ traits, rules, capabilities, profiles, checklist, judgement,
│  │                           dimension-sets, reference/, cards/ (one component card per family)
│  ├─ engine/                  evaluate, canonicalise, validate, explain (E1)
│  ├─ quality/                 g0 (E3), g4 (E4, a report over the predicates), g5 (E1), g6, g7, g8 (E3)
│  ├─ optimizer/               sizer (asBuilt), moves, enumerator (policy-aware, resumable), bounds, certificates G9/G10 (E1)
│  ├─ scenarios/               analytic comparisons, eligibility, ranking and independent failure inputs (E1)
│  ├─ llm/                     LLMClient, decorators, upper-bound reservations, fixture and direct transports, config/rates.json (E3)
│  └─ ai/                      pipelines, prompts/<task>@vN.md, context, claims (catalog, bindings), proposal, layout, templates (E3)
├─ tools/
│  ├─ pricing-snapshot/        offline price snapshot: organiser chart first, AWS reference gaps (E4 runs; E1 accountable)
│  ├─ docs-gen/                reference pages from bundles, including the reference price chart (E4)
│  ├─ eval/                    golden/, b4/, b8/, b10/, suites/, stats/, report/ (E4)
│  └─ probe/                   isolated O-2/O-8 runner, APP_ENV=spike only (E3)
├─ fixtures/
│  ├─ api/                     one JSON sample per API response shape, for UI mocks (E4)
│  └─ llm/                     synthetic LLM responses and index.json (E3)
├─ e2e/                        Playwright suites, CSP and performance scripts (E2)
├─ infra/                      Dockerfile, docker-compose.yml (+ .dev.yml, .preview.yml, .t1.yml), compose.env.example, Caddyfile,
│                              Caddyfile.t1, initdb/, backup.sh, smoke.sh (E4)
├─ docs/                       index.html (diagram source), pricing.html, site.css, explorer.js, prices.js, source-links.js,
│                              .nojekyll, ARCHITECTURE.md, hackathon2_api_sop.md (SOP summary), implementation/,
│                              systemcraft-architecture-note.pdf, systemcraft-architecture.svg (archived baseline)
├─ README.md                   project entry, local preview and links into the blueprint
├─ AGENTS.md                   shared instructions for developers and coding agents (state, commands, rules, checks)
├─ evidence/                   future local records: daily/, release/, eval/ (not committed or published)
├─ .github/                    workflows/ci.yml, CODEOWNERS, pull_request_template.md
└─ package.json, pnpm-workspace.yaml, turbo.json, tsconfig.base.json, eslint.config.js, .prettierrc, .dependency-cruiser.cjs,
   vitest.config.ts (one project per package), playwright.config.ts, .nvmrc, .env.example, .gitignore, .gitattributes,
   .dockerignore, README.md
```

**Line endings.** `.gitattributes` sets `* text=auto eol=lf` and forces LF for shell scripts, SQL, YAML, the Dockerfile and Caddyfiles, so Windows checkouts keep the files that run inside Linux containers intact. It is on `main` before anyone clones on Windows. Import paths must match file-name case exactly, because Linux CI is case-sensitive.

`tools/probe`, `fixtures/` and `e2e/` extend the A§4.4 tree; they add no runtime component. Book files, real prompts from live runs, database dumps, `.env` files and `tools/pricing-snapshot/cache/` are git-ignored and never committed.

## 2. Workspace and build configuration

| File | Content |
|---|---|
| `package.json` | `"private": true`, `"type": "module"`, `"packageManager": "pnpm@12.30.1"`, `"engines": { "node": "26" }` (the Active LTS major [GD-1], pinned on D1); scripts below |
| `pnpm-workspace.yaml` | `packages: [apps/*, packages/*, tools/*]` and `registry: https://registry.npmjs.org/` (see **Registry** below); `allowBuilds` records which dependency install scripts may run (`esbuild: false`: its binary ships as an optional dependency) |
| `vitest.config.ts` | One Vitest project per workspace package (named `@systemcraft/<dir>`), so `pnpm --filter @systemcraft/<package> test` runs one package. Replaces `vitest.workspace.ts`, which current Vitest no longer reads. Package scripts pass `--passWithNoTests`; the root run fails when there are no tests at all |
| `turbo.json` | Tasks `build` (dependsOn `^build`, outputs `dist/**`), `typecheck`, `lint`, `test`, `dev` (persistent, no cache); `globalDependencies: ["tsconfig.base.json"]`, so a change to the base config invalidates every cached result instead of replaying a stale pass |
| `tsconfig.base.json` | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `target ES2022`, `module`/`moduleResolution` `NodeNext` (web overrides to `Bundler`) |
| Package `exports` | Internal packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`): Vite compiles them for the web; `tsx` runs them in development; `tsup` bundles them into the server and tool outputs |
| `apps/server/tsup.config.ts` | Entries `src/main.ts`, `src/compute/worker.ts`, `src/db/migrate.ts`, `src/tools/ledger-opening.ts`; `noExternal: [/^@systemcraft\//]`; copies `db/migrations/` and data bundles into `dist/` |
| `apps/web/vite.config.ts` | Dev server on 5173 with `server.proxy: { '/api': 'http://localhost:3000' }` (SSE passes through); worker format `es` |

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
| `pnpm db:generate` / `pnpm db:migrate` | `drizzle-kit generate` / apply migrations [GD-19] |
| `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm lint:layers`, `pnpm format` | Build; `tsc --noEmit` per package, then `tsc -p e2e` for the Playwright suite; ESLint + Prettier check; dependency-cruiser; Prettier write |
| `pnpm test`, `pnpm test:golden`, `pnpm test:property`, `pnpm test:e2e` | Vitest unit; oracle goldens; fast-check properties; Playwright |
| `pnpm contracts` | CONTRACTS §10 checks: fixtures parse, OpenAPI drift, LLM schema denylist, move registry |
| `pnpm openapi:gen`, `pnpm bundles:manifest`, `pnpm samples:build`, `pnpm docs:gen` | Regenerate committed artefacts (CI fails if any is stale) |
| `pnpm pricing:snapshot`, `pnpm fixtures:new <task> <scenarioId>`, `pnpm eval <command>`, `pnpm ledger:opening` | Tools ([DEV-4-PLATFORM.md](./DEV-4-PLATFORM.md), [DEV-3-AI.md](./DEV-3-AI.md)) |
| `pnpm probe` | Isolated probe; refuses to run unless `APP_ENV=spike` |

## 3. Layer rules (A§4.4, enforced in CI from Day 1)

| Package | May import | Must not import or use |
|---|---|---|
| `domain` | Nothing internal | Any internal package; I/O |
| `catalog` | `domain` | Runtime I/O (loaders take parsed JSON) |
| `knowledge` | `domain`, `catalog` | `llm`, `ai`, I/O |
| `engine` | `domain`, `catalog` (`PricingProvider`, `resolveEdgeRule`) | `knowledge`, `llm`, `ai`, I/O, clock, randomness, non-deterministic maths |
| `quality` | `domain`, `catalog`, `knowledge` | `engine`, `optimizer`, `scenarios`, `llm`, `ai`, I/O |
| `optimizer` | `domain`, `catalog`, `engine`, `knowledge` (predicates) | `llm`, `ai`, I/O |
| `scenarios` | `domain`, `catalog`, `engine`, `optimizer`, `knowledge` (predicates) | `llm`, `ai`, I/O |
| `llm` | `domain` | Deterministic packages, apps |
| `ai` | All packages above | Apps |
| `apps/web` | `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer`, `scenarios` | `ai`, `llm` |
| `apps/server` | Everything | — |
| `tools/*` | Everything | Being bundled into `apps/*` |

`catalog` is a pure dependency of the deterministic packages (A§4.4, errata 2026-12-18). There is one `PricingProvider` and one edge-rule resolver, and bundles still arrive as parameters, never through imports of data files.

**dependency-cruiser** (`.dependency-cruiser.cjs`) encodes each row as a `forbidden` rule with `from.path` and `to.path` (for example `{ name: 'engine-pure', from: { path: '^packages/engine' }, to: { path: '^packages/(knowledge|llm|ai)|^apps/|^node:|^(fs|path|http|https|net|child_process|worker_threads)$|^(openai|pg|pg-boss|drizzle-orm|fastify)' } }`), plus `no-circular`, `not-to-unresolvable` and `llm-only-gateway` (only `packages/llm` may import `openai`, A§4.4 rule 3). `pnpm lint:layers` fails on any violation.

**ESLint restrictions for the deterministic packages** (`domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer`, `scenarios`), in `eslint.config.js`:

| Rule | Configuration | Why |
|---|---|---|
| `no-restricted-properties` | `Math.random`, `Math.exp`, `Math.log`, `Math.log2`, `Math.log10`, `Math.pow`, `Math.sqrt`, `Math.cbrt`, `Math.sin`/`cos`/`tan` family, `Date.now`, `performance.now`, `crypto.getRandomValues`, `crypto.randomUUID` | A§8.2: same input → same bits in every JavaScript engine; these functions are implementation-approximated or impure. Use the engine's deterministic helpers (iterative Erlang recursion, `bigint` decimal arithmetic) |
| `no-restricted-syntax` | `BinaryExpression[operator='**']`, `AssignmentExpression[operator='**=']`, `NewExpression[callee.name='Date']` | `**` has the same implementation-approximated semantics as `Math.pow`; `new Date()` reads the clock |
| `no-restricted-globals` | `fetch`, `setTimeout`, `setInterval`, `process` | No I/O or timing in pure code |
| `no-restricted-imports` | `node:*`, `openai`, `pg`, `pg-boss`, `drizzle-orm`, `fastify` | Defence in depth beside dependency-cruiser |

Other rules for every package: `@typescript-eslint/no-explicit-any` (error, except in tests), `@typescript-eslint/no-floating-promises` (server, tools), `no-console` (use pino in the server; tools may print). Money is never a JavaScript float outside presentation code: use integer micro-USD (`number` after a safe-integer check, or `bigint` inside cost code) [GD-12].

## 4. Shared schemas and type definitions

- **One source.** Every cross-package or cross-process shape is a Zod schema in `packages/domain`; TypeScript types are `z.infer` of the schema. JSON Schemas (OpenAPI, LLM structured output, inspector forms) are generated by the **one pinned converter chosen at the D1 freeze (GD-23)**:
  - **preferred:** Zod 4's native `z.toJSONSchema()`, because `zod-to-json-schema` is deprecated;
  - **fallback:** Zod 3 with `zod-to-json-schema`, per A§4.9.

  `fastify-type-provider-zod` is pinned to the version its compatibility matrix lists for that Zod major. Never hand-write a duplicate interface in an app.
- **Files.** `src/schemas/<area>.ts` (graph, catalog, results, scenarios, optimizer, knowledge, ai, jobs, api); `src/errors.ts` (codes and HTTP mapping); `src/ids.ts` (prefixes and the GD-11 pattern, plus the pure `edgeId()` generator; random ID generation lives in the server); `src/canonical.ts` (`canonicalJson()` and `sha256Hex()`, CONTRACTS §2); `src/text.ts` (code-point length, label sanitiser); `src/pointer.ts`; `src/interfaces.ts` (types only: the §7 worker API and the §8 package signatures and ports); `src/llm-schema-check.ts` (CONTRACTS §10 check 9 over the converter's output). `src` compiles without Node types; `test/` has its own `tsconfig.json` with them.
- **Fixtures.** `packages/domain/fixtures/*.json` are the shared examples every team builds against on Day 1: the I1 document, the I1 result with all eight cost lines, the surge computation and set, and job outputs. Each fixture is parsed in CI. A file is named `<kind>.<case>.json` (for example `doc.i1.json`, `engine-result.i1.json`), and `test/fixtures.test.ts` maps each kind to its schema, so a new kind fails until it is registered there.
- **Versioning.** `domain` is `1.0.0` at the `contracts-v1` tag (D1 12:00). After the freeze, a change is a `contract-change` commit on the E4 day branch (moved to the top first) with approvals from every affected owner (CODEOWNERS), a fixture update in the same PR and a minor version bump; removing or renaming a field after the freeze needs all four leads ([CONTRACTS.md](./CONTRACTS.md) §1).
- **Strictness.** Object schemas are `.strict()` at API and LLM boundaries (unknown keys in a body → `E_VALIDATION`; in a query string → `E_BAD_REQUEST`, [CONTRACTS.md](./CONTRACTS.md) §4), so a malformed document is rejected rather than silently trimmed.

## 5. Environment variables and configuration

Use the [internal gateway setup](../hackathon2_api_sop.md). Never commit the original SOP, host mappings, named contacts, dashboard details or keys. The [infrastructure chart](../pricing.html) and [model list prices](../pricing.html#tokens) are separate references. Neither is a drop-in runtime configuration.

Configuration is validated at startup by `apps/server/src/config/env.ts` ([DEV-4-PLATFORM.md](./DEV-4-PLATFORM.md) §3.8). Secrets exist only in host-side env files (mode 600) or CI secrets created by E4; `.env.example` contains placeholders only. Values below in angle brackets are **placeholders, never real values**.

| Variable | local | preview | crest (T1) | Notes |
|---|---|---|---|---|
| `APP_ENV` | `local` | `preview` | `crest` | `spike` is accepted only by `tools/probe`; the server refuses it |
| `ROLE` | `all` | `all` | `all` | `api` / `worker` exist for a later split (A§4.3) |
| `PORT` | `3000` | `3000` | `3000` | [GD-10]; Caddy publishes 80/443 |
| `DATABASE_URL` | `postgres://systemcraft:<local-password>@localhost:5432/systemcraft` | `<preview db url>` | `<T1 db url>` | A different database and password per environment; never copied between them |
| `APP_ACCESS_CODE` | `<any 8+ chars>` | `<≥ 20 random chars>` | `<new ≥ 20 random chars>` | Team scope; rotated before the demo (A§12.1) |
| `JUDGE_ACCESS_CODE` | absent | absent | `<≥ 20 random chars>` | Judge scope, T1 only |
| `SESSION_SECRET` | `<openssl rand -base64 32>` | same command, new value | same command, new value | 32 bytes, base64 |
| `LLM_TRANSPORT` | `fixture`, or `direct` to test with your own OpenAI key | `fixture` | `direct` | Startup rule (A§4.7); `fixture` never calls a model |
| `LLM_PROVIDER` | absent, or `openai` | absent | absent or `crest` (the default) | The one switch between the live targets: `crest`, the organisers' gateway with the team key (approved Crest hosts only: T1, and the probe on `spike`), or `openai`, the OpenAI API with a developer's own key (local only) |
| `OPENAI_API_KEY` | your own key, only with `LLM_PROVIDER=openai` | absent | absent | A developer's own OpenAI key, never the team's; its spend is outside the team's $10. Redacted everywhere |
| `OPENAI_MODEL_ROUTES` | `{"extract":{"primary":"gpt-4.1-mini","fallback":null}, …}` | absent | absent | Task → OpenAI model IDs (`.env.example` lists all nine), priced in `packages/llm/config/rates.openai.json` |
| `LLM_BASE_URL` | absent | absent | `<approved HTTPS origin>` | No path, trailing slash or `/v1`; SDK appends `/v1` once. Never sent to the browser or logged |
| `LLM_API_KEY` | absent | absent | `<delivered by organisers>` | Redacted everywhere |
| `LLM_API_KEY_DEMO` | absent | absent | `<capped demo key, only if issued>` | Optional (E4-D1-07 request 7b): `demo`-tagged calls use it under a hard cap (DEV-3 §4 source 2). Absent → every call uses `LLM_API_KEY`. Redacted everywhere, and must be absent on `local` and `preview` (DEV-4 §3.8) |
| `NODE_EXTRA_CA_CERTS` | absent | absent | `/run/secrets/gateway-ca.pem` (mounted signing CA bundle) | Mount `CDSYS-CA-bundle.crt`, not the old server certificate. Read by Node at process start; TLS verification is never disabled |
| `MODEL_ROUTES` | absent | absent | `{"extract":{"primary":"<model id>","fallback":"<model id>"}, "topology":{…}, …}` | Task → primary and fallback model IDs (`fallback` may be `null`); IDs from the organisers / probe (A§2.2) |
| `LLM_BUDGET_USD` | absent | absent | `10` | Hard cap; the ledger enforces 60% / 85% / 100% and refuses paid calls until the opening balance exists |
| `REVIEW_AUTORUN` | `true` | `true` | `true` | R1 runs automatically after drafts and Architect results; `false` leaves it on demand only, and `GET /api/meta` reports it as `reviewAutoRun`. Set by E4 when the T-18 slice rule triggers (A§10.9). A change needs a recreated container (`up -d --force-recreate`), because `docker compose restart` doesn't reread environment variables |
| `HOST_ID` | optional | optional | `<slug, e.g. t1>` | Lease owner prefix (`hostId:bootId`) for boot reclaim; defaults to the hostname |
| `LOG_LEVEL` | `debug` | `info` | `info` | pino level |

**Committed (non-secret) configuration:**

Require one confirmed rate pair per model for the accepted range. Enforce the **100,000 input-token maximum** before reservation, independently of the spending bound ([DEV-3](./DEV-3-AI.md) §4).

| File | Owner | Content |
|---|---|---|
| `packages/llm/config/rates.openai.json` | E3 | The same card for `LLM_PROVIDER=openai`: OpenAI's published Standard prices with source and date, a one-attempt bound per model, and `proxyHeaders` set because no proxy sits in front of the OpenAI API. Update it when OpenAI's prices change or before routing a model it lacks |
| `packages/llm/config/rates.json` | E3 | The rate and bound card (CONTRACTS `RatesCard`; errata 2026-12-19): per model a sourced `rate` and an organiser-confirmed `billingBound` (`overheadTokens`, `maxAttempts`, `servedBy`), each with source and date or `null`; top-level `hardCaps` (`per_class` or `single_key`, `failClosed: true`) or `null`; `proxyHeaders`, the organisers' confirmation that omitted attempt-count headers mean 0, or `null`; `estimateOverheadTokens` 2,048 for estimates only. Every probed or routed model needs a sourced rate, even under hard caps; paid calls are held (`E_RATES_UNCONFIRMED`) unless the model also has a bound, or `hardCaps` is set (DEV-3 §4). Built into the image: rc-1 carries the D5 12:30 commit, and later confirmations reach `release-1` (DEV-3 E3-D5A-02) |
| `packages/llm/src/routes.ts` defaults | E3 | Output-token caps per task, exactly A§10.2's table (DEV-3 §4) |
| `apps/server/src/security/rate-limit.ts` | E4 | Login, AI-job and general limits (A§12.1, [GD-16]) |
| `apps/server/src/jobs/kinds.ts` | E4 | Queue, concurrency and attempt deadline per job kind (DEV-4 §3.5) |
| `packages/knowledge/data/checklist.json` thresholds | E4 | G5 thresholds shown with each finding (D-23) |
| `infra/Caddyfile`, `infra/Caddyfile.t1` | E4 | `{$SITE_ADDRESS}` placeholder; TLS per environment |
| `infra/compose.env.example` | E4 | The Compose interpolation keys with placeholders only |

**Compose-only variables** (read by `docker compose --env-file <file>`, never by the app): `POSTGRES_PASSWORD` (PostgreSQL superuser, used only by the init script), `SYSTEMCRAFT_DB_PASSWORD` (the least-privilege `systemcraft` role), `SITE_ADDRESS` (Caddy host name), `IMAGE` (image tag deployed on preview and T1).

- **Interpolation.** Compose interpolates `${…}` only from the file passed with `--env-file`. On hosts it is always `--env-file /srv/systemcraft/compose.env`, with the app's own variables in `/srv/systemcraft/app.env` (`env_file:`).
- **Caddy.** It reads `{$SITE_ADDRESS}` from **its runtime environment**, so the caddy service passes it explicitly: `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`. `docker compose … config` must show the interpolated value before any deploy.

## 6. Git workflow and commit conventions

| Topic | Rule |
|---|---|
| Model | Trunk-based on public `main`, integrated once a day (A§14.6). Each developer works on one branch per day; the four day branches form one shared line of commits, and `main` changes only when the top branch merges at the end of the day. A merge that changes `docs/` republishes the Pages site, so check the site locally first. Protected application preview has its own build and deployment. Update `AGENTS.md` in the same commit when setup, state, paths or validation change. |
| Branches | One per developer per day: `e1/e1-d<n>-engine`, `e2/e2-d<n>-frontend`, `e3/e3-d<n>-ai`, `e4/e4-d<n>-platform`. New commits go only at the top of the shared line: move a branch there with `git rebase <top branch> <branch>` (a fast-forward, because every tip is already in the line), and start a new day branch with `git switch -c <branch> <top branch>`. A dependency on another developer: commit passing work (`wip(<scope>): <task ID> <state>` when unfinished) or stash failing work; the producer moves to the top and commits the slice with its tests; then the consumer moves back to the top and reworks against the real code. Never amend, squash, reorder or drop commits, and never merge day branches into each other. Push a rebased branch with `git push --force-with-lease`, never `--force` |
| Pull requests | One a day, from the top branch into `main`; one approving review; engine and scenario commits reviewed by E4 (oracle author); `contract-change` commits need every affected CODEOWNER; the PR template asks for the task IDs, tests run, thresholds affected and screenshots for UI |
| Merging | Once a day: the top branch's pull request merges into `main` with **Create a merge commit** once CI is green, never squash or rebase-merge (both copy the commits and leave `contracts-v1` and the day branches off `main`). A red top of the line is fixed with a new commit at the top before new work ([DAILY-PLAN.md](./DAILY-PLAN.md) §1). On D5 nothing lands on the line between the 12:30 candidate cutoff and the 14:00 `rc-1` tag |
| Commit format | `type(scope): <task ID> summary`, one task per commit · types `feat`, `fix`, `test`, `data` (catalog, pricing, knowledge, fixtures), `docs`, `refactor`, `perf`, `build`, `ci`, `chore` (`wip` for an unfinished task committed before a dependency) · scopes = package or app: `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer`, `scenarios`, `llm`, `ai`, `web`, `server`, `eval`, `pricing`, `docs-gen`, `probe`, `infra` · a title and an optional body, with no `Co-authored-by` or other trailers |
| Engine versions | A formula change bumps the engine semver and, in the same commit, updates recorded result hashes; golden **expected values** change only through the oracle log with E4's approval |
| Prompt and schema versions | A prompt or LLM-schema change bumps `prompts@vN` / the schema version and reruns fixture contracts; after D5 PM it also needs fresh affected live cases before promotion (A§14.6) |
| Tags | `contracts-v1` (D1, on the commit that freezes `packages/domain` 1.0.0; it reaches `main` with the day's merge), `day-1` … `day-5` (on each day's merge commit), `rc-0` (D4 18:30, overnight suite), `rc-1` (D5 14:00, on the 12:30 candidate commit at the top of the line, only with every CI hard gate green on that exact commit), `release-1` (D6 10:30 code freeze; both rehearsals run on it) |
| CODEOWNERS | `packages/domain/` all four leads · `packages/engine/`, `scenarios/`, `optimizer/`, `catalog/src/` E1 · `catalog/data/` E1 + E4 · `knowledge/` E4 (+ E1 for `src/predicates/`, + E3 for `data/cards/pattern/` and `dimension-sets.json`) · `quality/src/g0,g6,g7,g8` E3, `g4` E4, `g5` E1 · `llm/`, `ai/`, `fixtures/llm/`, `tools/probe/` E3 · `apps/web/`, `e2e/` E2 · `apps/server/`, `infra/`, `tools/eval/`, `tools/docs-gen/`, `tools/pricing-snapshot/`, `.github/` E4 · `tools/eval/golden/` E4 only |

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
| Try the AI code on a model | `pnpm llm:try "<requirement>"`: one extraction through `LLMClient`, on fixtures by default; with `LLM_TRANSPORT=direct`, `LLM_PROVIDER=openai` and your own `OPENAI_API_KEY` and `OPENAI_MODEL_ROUTES` in `.env`, on the OpenAI API (your spend, never the team's). It refuses `LLM_PROVIDER=crest`: gateway calls reserve in the shared ledger (E4-D3-03) |
| Goldens, properties, layers | `pnpm test:golden`, `pnpm test:property`, `pnpm lint:layers` |
| E2E against a local production build | `pnpm build && pnpm test:e2e` (Playwright starts the built server on 3000 with `APP_ENV=local` and `LLM_TRANSPORT=fixture`; it reads `APP_ACCESS_CODE`, `SESSION_SECRET` and the migrated `DATABASE_URL` from the environment or `.env`; install Chromium once with `pnpm exec playwright install chromium`) |
| The whole stack in containers | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build` |
| Reset the local database | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml down -v && pnpm db:up && pnpm db:migrate` |
| psql shell | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml exec db psql -U systemcraft systemcraft` |
| New LLM fixture skeleton | `pnpm fixtures:new extract flash-sale` |
| Regenerate committed artefacts | `pnpm openapi:gen && pnpm bundles:manifest && pnpm samples:build && pnpm docs:gen` |

The server's `dev` script loads the root `.env` with Node's `--env-file` option and runs TypeScript through `tsx`; nobody needs gateway access to develop (fixture transport only).

## 8. CI pipeline (`.github/workflows/ci.yml`, [GD-2])

Each stage blocks merges from its **Starts** day. Before that it runs against fixtures and route contracts, as the daily gate matrix in [DAILY-PLAN.md](./DAILY-PLAN.md) §1.1 shows.

| # | Stage | Command | Blocks merge | Starts |
|---|---|---|---|---|
| 1 | Install | `npm install -g pnpm@<pinned>` then `pnpm install --frozen-lockfile` (cached store and Turborepo cache) | Yes | D1 |
| 2 | Lint and format | `pnpm lint` | Yes | D1 |
| 3 | Types | `pnpm typecheck` | Yes | D1 |
| 4 | Layers | `pnpm lint:layers` | Yes | D1 |
| 5 | Unit and integration | `pnpm test` (PostgreSQL 16 service container for server tests) | Yes | D1 |
| 6 | Golden (T-01) | `pnpm test:golden` (B9-01–10 from D2, 11–25 from D4) | Yes | D2 |
| 7 | Data checks (T-04, T-05), knowledge coverage and the selectable-variant check | `pnpm data:check`, the thin runner from E4-D2-02 (wrapped by `pnpm eval run --suite data` from D4): entries marked delivered from D2, **all** P0 and P0-lite entries from D4. The D1 palette is labelled fixture data | Yes | D2 |
| 8 | Contracts | `pnpm contracts` (each check enabled with its producer, CONTRACTS §10; check 11, the pipeline adapters, from D3; check 12, the preview bundle, from D2) | Yes | D1 |
| 9 | Generated artefacts fresh | regenerate, then `git diff --exit-code` | Yes | D1 |
| 10 | Property and fuzz (T-03, T-07) | `pnpm test:property` (generators added per archetype; ≥ 1,000 cases with the seed printed from D5A) | Yes | D2 (partial), full D5A |
| 11 | Cross-runtime hashes (T-02) | `pnpm eval run --suite crossruntime`: Playwright Chromium vs Node; a 200-input smoke from D3, then **the same 1,000 seeded inputs, twice in each runtime**, from D5A | Yes | D3 (smoke), D5A (full) |
| 12 | Optimiser proofs (T-12–T-14) | `pnpm eval run --suite b4,b10` (B4's 6 proved cases with the controls reported separately; B10 winner and proof coverage) | Yes | D4 (no G9), D5A (with G9) |
| 13 | AI checks (T-22, T-23) and B6 | `pnpm eval run --suite t22,t23,b6` (fixture transport) | Yes | D3 (b6), D4 (t22, t23) |
| 14 | Audit | `pnpm audit --prod --audit-level high` | Report on PRs; blocks release tags [GD-15] | D1 |
| 15 | E2E | `pnpm test:e2e` after `pnpm build`: Playwright starts the built server (`node apps/server/dist/main.js`, which serves `apps/web/dist`) against a migrated PostgreSQL; the judge path grows daily and is full from D5A (DAILY-PLAN §1.1) | Required before each preview deploy | D1 |
| 16 | Image smoke test | `infra/smoke.sh`: `docker save`/`load` round trip, then from the runtime image `--check-config`, `migrate`, `/healthz` and `/readyz`, static `index.html`, an engine run (worker thread), a fixture job (from D3) and every CLI entry point | Yes on `main` and tags | D1 |
| 17 | Image and deploy | build image, record image ID, deploy preview | `main` only | D1 |
| 18 | Release gate | `pnpm eval run --suite all --env preview` on the exact commit to be tagged: every hard suite present, non-empty and not quarantined. T-06 is manual (D5 PM) and gates the release status, not the `rc-1` tag | Blocks `rc-*` and `release-*` tags | D4 (`rc-0`, overnight) |

Target: stages 1–9 under 10 minutes on a pull request (DAILY-PLAN D1 acceptance); stages 10–16 run in parallel jobs.

**Jobs.** `checks` runs stages 1–10 and 14 on every pull request and push. Its status check, **Checks**, is the one branch protection requires. On pushes to `main` and on `rc-*` and `release-*` tags, `image` (build plus stage 16) and `e2e` (stage 15) run in parallel. On `main`, `deploy-preview` (stage 17) follows once all three pass. Actions are pinned by commit SHA. `.github/actions/setup` installs the pinned Node and pnpm, checks that pnpm resolves `https://registry.npmjs.org/` and installs with `--frozen-lockfile`. A stage whose script doesn't exist yet appears as **pending** in the run summary, never as passed. It starts blocking as soon as its producer adds the script.

**Image smoke test.** `bash infra/smoke.sh <image>` runs stage 16 in throwaway containers on a private network and removes them afterwards. It runs in CI, or on Windows in Git Bash with Docker Desktop.
- A check whose producer hasn't landed prints `PENDING` and names the task that delivers it. Any other problem fails the test.
- `SMOKE_STRICT=1`, set on release tags, also fails on pending checks.
- `SMOKE_BUILD_SHA=<sha>` also checks the build that `/api/meta` reports.
- `bash infra/smoke.sh --http-only <base-url>`, with `SMOKE_ACCESS_CODE` set, repeats the HTTP checks against a running local stack.

**Preview deploy settings** (E4, repository settings). Environment `preview` holds four secrets:
- `PREVIEW_SSH_HOST`;
- `PREVIEW_SSH_USER`;
- `PREVIEW_SSH_KEY`, a deploy-only key;
- `PREVIEW_SSH_KNOWN_HOSTS`, the `ssh-keyscan` output.

Two repository variables control the deploy:
- `PREVIEW_SITE_ADDRESS`, the public DNS name;
- `PREVIEW_ENABLED`. Set it to `true` only once the image smoke test reports the app start as passed rather than pending.

The job copies the compose files, `Caddyfile`, `backup.sh` and `initdb/` to `/srv/systemcraft/infra/`, then loads the image over SSH. It tags the image `systemcraft:preview` and keeps the previous one as `systemcraft:preview-previous`, then runs `up -d`. Finally it waits for `/readyz` and checks that `/api/meta` reports this commit and `aiMode: "simulated"`.

## 9. Logging, redaction and debugging (A§12.4)

**Log line** (pino JSON): `time`, `level`, `msg`, `reqId`, `traceId`, `projectId`, `jobId`, `route`, `status`, `durationMs`, plus event-specific fields. The session `sid` is logged only as a short hash.

**Redaction list** (`apps/server/src/http/app.ts` pino `redact.paths`, censor `[REDACTED]`): `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `*.accessCode`, `*.apiKey`, `*.LLM_API_KEY`, `*.LLM_API_KEY_DEMO`, `*.SESSION_SECRET`, `*.DATABASE_URL`, `*.password`, `*.messages`, `*.prompt`, `*.rawResponse`, `*.requirement`, `*.question`. User text (requirements, questions, labels) is logged only as length and SHA-256 prefix. Never logged anywhere: access codes, cookies, the gateway URL and key, prompts, raw model output, book text.

**Debugging recipes**

| Symptom | Where to look |
|---|---|
| Status bar never shows "Verified" | Compare the worker's `resultHash` with `GET /api/versions/:vid`; `trace_spans` with `attrs.site = 'browser'` for the same `inputHash`; run `pnpm test:golden` — a mismatch is a determinism defect for E1 |
| Job stuck in `running` | `GET /api/jobs/:id`; `SELECT status, attempt, lease_owner, lease_expires_at, attempt_deadline, dispatched_at, cancel_requested_at FROM jobs WHERE id = '…'`; `SELECT seq, attempt, type FROM job_events WHERE job_id = '…' ORDER BY seq`. The sweeper re-queues within about 70 s of a lost lease, and boot reclaim does it at once after a restart; a `queued` job with `dispatched_at` NULL is waiting for the dispatcher |
| No SSE events on preview or T1 | Browser devtools EventStream tab; response header `x-accel-buffering: no`; Caddy `flush_interval -1` on the events path; heartbeat every 15 s |
| Budget `blocked` / `demo_only` / `unreconciled` | `GET /api/budget`; `SELECT status, count(*), sum(coalesce(cost_micro_usd, reserved_micro_usd)) FROM budget_ledger GROUP BY status`; on T1, `SELECT * FROM budget_ledger WHERE tag = 'opening'` (exactly one row) |
| `E_RATES_UNCONFIRMED` | A routed model lacks a sourced rate or a confirmed bound (DEV-3 §4). `--check-config` prints the bound source. Nothing was sent; check `evidence/release/ACCESS.md` requests 5 and 7. |
| `E_ROUTE_UNAVAILABLE` | `GET /api/meta` → `routesVerified`; `MODEL_ROUTES` for the task's profile (`primary: null` means nothing qualified); the server log's discovery retries. Deterministic results and replays still work (A§2.2) |
| `E_BOUND_EXCEEDED` | `SELECT * FROM budget_ledger WHERE status = 'exceeded' AND cleared_reason IS NULL`: compare `cost_micro_usd` with `reserved_micro_usd` and the request size in the span. Raise that model's `overheadTokens` in `rates.json` through a reviewed PR, then E4 records `cleared_reason` (DEV-3 §4) |
| `E_REPLAY_MISMATCH` | The job's error lists every difference (release image, bundles, prompt version, base document, requirement); re-record on the current release, never fall back to live |
| `E_FIXTURE_MISSING` | The job's `fixture:<scenarioId>` tag and the task in the error; add the fixture with `pnpm fixtures:new` and an `index.json` entry |
| A number looks wrong | Run inspector derivation → capacity or price source → `pnpm test:golden` → the oracle spreadsheet; never edit an expected value to make a test pass |
| Server refuses to start | The startup message names the rule (environment/transport pair, bundle digest, secret length); values are never printed |

## 10. Docker, Compose and Caddy

**Dockerfile** (`infra/Dockerfile`, multi-stage): `deps` (install the pinned pnpm with `npm install -g pnpm@<pinned>`, copy lockfile and manifests, `pnpm fetch`) → `build` (`pnpm install --offline --frozen-lockfile`, `pnpm build`, `pnpm bundles:manifest` check) → `runtime` (Node LTS slim **pinned by digest**, non-root `node` user, `apps/server/dist`, `apps/web/dist` as static files, data bundles, production dependencies only; `HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"`; `CMD ["node", "dist/main.js"]`).

| Compose file | Services and differences |
|---|---|
| `infra/docker-compose.yml` (base) | `db` (`postgres:16`, health check `pg_isready`, named volume, `initdb/` creates the `systemcraft` role NOSUPERUSER NOCREATEDB NOCREATEROLE), `migrate` (one-off `node dist/db/migrate.js`), `app` (`ROLE=all`); internal network; **no published ports** |
| `infra/docker-compose.dev.yml` | Publishes `db` on `127.0.0.1:5432` and `app` on `127.0.0.1:3000`; builds the image locally; `app` and `migrate` under profile `app` |
| `infra/docker-compose.preview.yml` | `app` and `migrate` use `${IMAGE}` and `env_file: /srv/systemcraft/app.env`; adds `caddy` (`caddy:2`, ports 80/443, `infra/Caddyfile`, `caddy_data` volume, `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`) on an `edge` network that `app` joins; `db` stays on `internal` only |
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

**Host files** (preview and T1, `/srv/systemcraft/`, mode 600, never committed):
- `compose.env` holds interpolation only. Its keys are listed in `infra/compose.env.example`: `SITE_ADDRESS`, `IMAGE`, and the base file's `POSTGRES_PASSWORD` and `SYSTEMCRAFT_DB_PASSWORD`.
- `app.env` holds the app's variables (§5). Its `DATABASE_URL` uses `SYSTEMCRAFT_DB_PASSWORD` and host `db`.

**Backups.** `infra/backup.sh` runs nightly from the deploy user's cron (the line is in its header). It writes a `pg_dump -Fc` that `pg_restore --list` has validated, as a mode 600 file in a mode 700 `backups/` folder, and deletes dumps older than 7 days. The restore command is in the same header.

**Rollback** (manual). Migrations are forward-only, so roll back only when the newer image's migrations are additive, meaning the previous app still works with the newer schema:

```sh
cd /srv/systemcraft
docker tag systemcraft:preview-previous systemcraft:preview
docker compose --env-file /srv/systemcraft/compose.env -f infra/docker-compose.yml -f infra/docker-compose.preview.yml up -d
```

## 11. API documentation [GD-3]

- `@fastify/swagger` builds OpenAPI 3.1 from the Zod route schemas (`fastify-type-provider-zod`'s JSON Schema transform); every route has `tags`, `summary`, its success schema and the shared error envelope for each documented status.
- Swagger UI is served at `/docs` only when `APP_ENV` is `local` or `preview`.
- `pnpm openapi:gen` writes `docs/openapi.json`; CI fails when it drifts from the routes (CONTRACTS §10 check 2). Response examples come from `fixtures/api/`.

## 12. Code conventions specific to this project

| Topic | Convention |
|---|---|
| Errors | Throw only `AppError(code, status, details)` in the server; deterministic packages never throw for invalid input — they return `Issue[]` |
| Money | Integer micro-USD with a `…MicroUsd` suffix; `bigint` inside cost arithmetic; formatting only in `apps/web/src/ui/MoneyLink.tsx` [GD-12] |
| Time and units | ISO 8601 UTC strings in APIs; suffixes `…Ms`, `…Sec`, `…Rps`, `…KB`, `…GB` on every quantity field |
| IDs | [GD-11] prefixes; generated only in the server with `crypto`; hashes are never used as IDs |
| Tests | Colocated `*.test.ts`; property tests in `packages/*/test/property/`; goldens in `tools/eval/golden/`; E2E in `e2e/`. Test names cite the case or threshold they prove (`B9-07`, `T-23`) |
| Comments | Only where needed: each formula cites its A§ section; no `TODO` without an issue number and owner |
| Feature priority | P1 and P2 items are driven by catalog/knowledge data (`priority` fields), not runtime feature flags; a P1 item that is not ready is simply not listed |
| Text from users or models | Rendered as plain text through React; never `dangerouslySetInnerHTML`; AI text only through the renderer (A§12.1) |
