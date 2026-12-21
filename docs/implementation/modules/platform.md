# Platform and delivery (PLT)

> **Module guide** · owner **E4** · area: Foundation · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The ground every other module stands on: the monorepo and CI, the server kernel, the database plumbing, the compute pool, the environments and the release promotion. Feature modules plug into it; it never contains feature logic.

## 1. Scope

| | |
|---|---|
| **Owns** | Workspace and build configuration, CI and the layer rules; stewardship of `packages/domain` (the contract-PR process, not the content of each module's schemas); the server kernel: entry point, environment validation, bundle verification, plugin order, error mapper, security headers, compute pool, database client and migrator; the access-code session; Docker, Compose and Caddy; the protected preview, T1 pre-staging and promotion |
| **Paths** | Root configuration files, `.github/`, `infra/`, `apps/server/src/{main.ts, build-info.ts, logger.ts, config/, http/app.ts, http/errors.ts, http/paths.ts, http/static.ts, http/routes/health.ts, security/headers.ts, security/rate-limit.ts, security/text.ts, compute/pool.ts, compute/worker.ts, db/client.ts, db/migrate.ts, db/migrator.ts, security/access.ts, http/routes/session.ts}`, `apps/server/bundles.manifest.json`, `docs/openapi.json` (generated) |
| **Not here** | Routes and tables of a feature (each module owns its own), jobs and SSE ([Jobs](./jobs.md)), release evidence and the eval report ([Evaluation](./evaluation.md)) |
| **Design authority** | [ARCHITECTURE.md](../../ARCHITECTURE.md) A§4.3–§4.7, A§7.1–§7.2, A§7.5, A§7.7, A§12; [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| CI gates (lint, types, layers, tests, contracts, generated artefacts, image smoke test) | [REPO §8](../REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2) | Every module, on every PR |
| The Fastify app factory with the plugin order, the error envelope and request IDs | CONTRACTS §2, §4; [request pipeline](#request-pipeline) | Every module with routes |
| Database client, migrator and one schema file per module (after [PLT-08](#plt-08)) | CONTRACTS §9 | Every module with tables |
| Compute pool (`pool.run(task)`) and verified bundles at startup, `/api/meta` | [compute pool and bundles](#compute-pool-and-bundles) | Engine, Scenarios, Jobs |
| Environments: local Compose, protected preview, T1 | A§4.7, [configuration and startup rules](#configuration-and-startup-rules) | Everyone; Evaluation for release |

**Consumes:** nothing but the frozen contracts. Feature modules register their own routes, tables and pool tasks.

## 3. Working independently

- **Seams, not shared edits.** After [PLT-08](#plt-08), a module adds a route file, a schema file and a migration without touching another module's files. The only shared lines are one registration line per module in the app factory and in `db/schema/index.ts`.
- **Migrations in order.** Two modules can add migrations on the same day: rebase on `main` just before merging and regenerate the journal (`pnpm db:generate`) if it conflicts. A migration PR updates the CONTRACTS §9 DDL in the same PR, because contract check 13 compares the two.
- **Generated files.** A route change regenerates `docs/openapi.json` (`pnpm openapi:gen`) in the PR that changes the route; CI fails on drift.
- **Environments stay boring.** No feature flag is added to switch a module on. A feature becomes reachable only in the slice that adds its entry point, so `main` is always deployable.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [PLT-01](#plt-01) | Monorepo scaffold | E4 | 1.5 h | D1 | landed (Day 1 line) | E4-D1-01 |
| [PLT-02](#plt-02) | `packages/domain` PR and freeze | E4 | 1.5 h | D1 | landed (Day 1 line) | E4-D1-02 |
| [PLT-03](#plt-03) | CI pipeline | E4 | 1 h | D1 | landed (Day 1 line) | E4-D1-03 |
| [PLT-04](#plt-04) | Database, Drizzle, migrations and local Compose | E4 | 1.5 h | D1 | landed (Day 1 line) | E4-D1-04 |
| [PLT-05](#plt-05) | Fastify skeleton and core routes | E4 | 2.5 h | D1 | landed (Day 1 line) | E4-D1-05 |
| [PLT-06](#plt-06) | Protected preview deployment | E4 | 1.5 h | D1 | landed (Day 1 line) | E4-D1-06 |
| [PLT-07](#plt-07) | Access requests and bundle manifest | E4 | 0.5 h | D1 | landed (Day 1 line) | E4-D1-07 |
| [PLT-08](#plt-08) | Module seams: schema files, route registration and migration order | E1 | 0.5 h | D2 | planned | — |
| [PLT-09](#plt-09) | `rc-1`, T1 pre-staging and the readiness checklist | E4 | 1.5 h | D5 12:30 | planned | E4-D5A-03 |
| [PLT-10](#plt-10) | Promotion to T1 | E4 | 1.5 h | D5 19:00 | planned | E4-D5P-01 |

## 5. Tests and thresholds

- CI stages 1–9 under 10 minutes on a pull request; the image smoke test on `main` and on tags ([REPO §8](../REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2)).
- Server integration tests for the kernel: plugin order, error envelope, 1 MB body limit, readiness and migration drift.
- Release: `rc-1` and `release-1` carry every CI hard gate on the exact tagged commit ([Evaluation](./evaluation.md)).

## 6. Reference

<a id="code-layout"></a>
### Code layout

The server tree as a whole: Platform owns the kernel (entry point, configuration, plugin order, error mapper, security headers, compute pool, database client and migrator), the infrastructure and the deployment; each feature module owns its own routes, services and tables inside it ([ownership by path](./README.md#ownership-by-path)).

```text
apps/server/src/
  main.ts                read config → verify bundles → build the app for ROLE → listen and/or start the runner; --check-config
  config/env.ts          Zod schema for every variable (REPO-AND-STANDARDS §5) and the startup rules (configuration and startup rules, below)
  config/bundles.ts      read apps/server/bundles.manifest.json, verify each bundle's SHA-256, expose versions (A§7.7)
  http/app.ts            Fastify instance and plugin order (request pipeline, below)
  http/errors.ts         error mapper → envelope and HTTP status (CONTRACTS §4)
  http/routes/           session, meta, catalog, preview-bundle, projects, versions, engine, scenarios, jobs, sse, readmodels,
                         traces (incl. prompt), budget, import, search, recordings
  security/              access.ts (cookie, scope), rate-limit.ts, headers.ts (CSP), text.ts (code-point limits, label sanitising)
  services/              versions.ts (save transaction, three states), runs.ts (canonical run cache by input hash), basis.ts
                         (BasisRequest → ScenarioBasis), scenarios.ts (persist ScenarioComputation), samples.ts, diff.ts,
                         apply.ts (proposal → the single version), proposals.ts, search.ts (scope, coverage, certificate), recordings.ts
  jobs/                  submit.ts (single insert), dispatcher.ts (outbox → pg-boss), runner.ts (claim, attempt),
                         ownership.ts (withOwnership, finalise), lease.ts,
                         sweeper.ts (expired leases, undispatched jobs), boot.ts (reclaim jobs of this host's previous boot),
                         kinds.ts (kind → pipeline, queue, attempt deadline), deps.ts (PipelineDeps adapter, fenced writes),
                         checkpoint.ts, events.ts (append with jobs.last_seq), fixture-tags.ts, replay.ts
  sse/stream.ts          subscribe first, catch up from the durable cursor, re-query on wake-up and heartbeat
  events/bus.ts          in-memory (ROLE=all) or PostgreSQL LISTEN/NOTIFY (split roles)
  tracing/               span.ts (open spans inserted synchronously; others batched), ledger.ts (reservations with job and attempt),
                         prompts.ts (llm_prompts, redacted, 7-day retention), llm-cache.ts (llm_cache port)
  compute/               pool.ts (Piscina, max(2, cores − 1) threads), worker.ts (loads bundles once per thread), tasks/
  db/                    schema.ts (Drizzle, CONTRACTS §9), client.ts, migrate.ts, migrations/ (generated SQL, committed)
  tools/ledger-opening.ts   the one idempotent T1 opening entry (jobs.md: tracing and budget ledger)
apps/server/seed/        i1.json, b3.json, b4.json, b5.json, b6.json, b10-01.json (sample projects; B.3–B.6 sized offline, knowledge.md: knowledge artefacts)
apps/server/bundles.manifest.json   generated by `pnpm bundles:manifest`, committed, checked in CI
infra/                   Dockerfile, docker-compose.yml, docker-compose.dev.yml, docker-compose.preview.yml, docker-compose.t1.yml,
                         compose.env.example (interpolation keys only, placeholders), Caddyfile, Caddyfile.t1, initdb/, backup.sh,
                         smoke.sh (image smoke test)
docs/                    private local site, architecture and implementation guides; reviewed openapi.json and reference/ later
evidence/                private, excluded from Git: daily/, release/ (access, cutover, trials and submission records), eval/
```

<a id="request-pipeline"></a>
### Request pipeline (A§7.2)

Fastify plugins and hooks run in this order:

1. Request ID `req_…` returned as `x-request-id`, plus the trace ID.
2. Access check ([access, sessions and scopes](#access-sessions-and-scopes)). Routes marked `config.public` are exempt: session, `/api/meta` and the health checks.
3. Rate limit.
4. Body limit: `bodyLimit: 1_048_576`, otherwise `413 E_PAYLOAD_TOO_LARGE`.
5. Zod validation through `fastify-type-provider-zod` ([CONTRACTS.md](../CONTRACTS.md) §4, errata 2026-12-21): a body that fails → `422 E_VALIDATION` with JSON-Pointer `details` (`413 E_GRAPH_TOO_LARGE`, `422 E_TEXT_LIMIT` for limits); a query string that fails → `400 E_BAD_REQUEST` with the same field `details`; a path parameter that fails → `404 E_NOT_FOUND`, because a malformed ID is an unknown one. A body that is not `application/json` → `400 E_BAD_REQUEST` (the `text/plain` parser is removed).
6. Handler.
7. Error mapper: typed `AppError(code, status, details)` → envelope; anything else → `500 E_INTERNAL` with no internals in the body.
8. pino log line with `reqId`, `traceId`, `projectId`, `jobId`, status and duration.

Set `trustProxy: true` only when `APP_ENV` is `preview` or `crest`, where Caddy is the only ingress, so rate limits see the client IP.

| Limit | Rule | Implementation |
|---|---|---|
| Login | 5 failed `POST /api/session` per IP per 10 minutes → `429 E_RATE_LIMITED` with `Retry-After` | Custom failure counter in `security/rate-limit.ts` (successes do not count) |
| LLM job creation | 10 per 10 minutes per session **and** per IP (A§12.1) | Custom sliding window keyed `s:<sid>` and `ip:<addr>`; both must pass |
| General API | 300 requests per minute per session, excluding SSE streams and health checks [GD-16] | `@fastify/rate-limit` keyed by `sid` |
| Concurrency | At most 2 LLM-using jobs and 4 `alternatives` jobs running per process (A§7.4) | Worker concurrency of the two queues ([Jobs: job system](./jobs.md#job-system)) |

In-memory counters are acceptable because one process serves the API (`ROLE=all`). If the API role is ever replicated, the limits become per instance; that is a documented limitation, not a P0 concern.

**Security headers** [GD-18], set in an `onSend` hook for every SPA response:

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
```

Also send `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Strict-Transport-Security: max-age=31536000` except when `APP_ENV=local`.

- **Why `'unsafe-inline'` is allowed for styles only.** Radix scroll-locking injects a style element and React Flow positions nodes with inline styles. html-to-image needs `data:` and `blob:` images.
- **Scripts.** Scripts stay `'self'` only, as A§12.1 requires ("no inline scripts").
- **Verification.** The E2E suite fails on any CSP violation in the console.
- **Swagger UI.** `/docs` exists in local and preview only, is excluded from this hook, and uses the plugin's own static CSP.

<a id="access-sessions-and-scopes"></a>
### Access, sessions and scopes ([GD-4], [GD-5])

- **Login.** `POST /api/session {accessCode}` compares SHA-256 digests of the submitted code and of `APP_ACCESS_CODE` with `crypto.timingSafeEqual` (scope `team`). On T1 it does the same against `JUDGE_ACCESS_CODE` (scope `judge`, accepted only when `APP_ENV=crest`).
- **Cookie.** On success, set the `@fastify/secure-session` cookie `sc_session`: HttpOnly, SameSite=Strict, Path=/, Max-Age 43,200, and Secure unless `APP_ENV=local`. The payload is `{sid, scope, issuedAt}`, where `sid` is 128 random bits used as the rate-limit and trace key. The key is the 32 bytes decoded from `SESSION_SECRET` (base64).
- **Expiry.** The server rejects payloads older than 12 h, whatever the browser does with the cookie.
- **Scope checks.** Every project-scoped read, write, job, event stream, trace, cache lookup and export check looks the project up with `WHERE id = $1 AND access_scope IN ($scope, 'sample')`.
  - **Writes:** require `access_scope = $scope`. A sample or a foreign project returns `404 E_NOT_FOUND`, so existence is never revealed.
  - **Samples:** "Load a sample" (`POST /api/projects {sample}`) copies the seeded document into a new project in the caller's scope.
- **Judge tag** [GD-21]. Every job created by a `judge` session is tagged `demo`, which gives it queue priority and access to the demo reserve. Team sessions cannot set the tag. During the demo the presenter is logged in with the judge code (ROADMAP pre-demo checklist).
- **Recordings** [GD-26]. A judge session lists and replays only recordings the team has **published** (`visibility = 'judge'`, [CONTRACTS.md](../CONTRACTS.md) §5.13). A replay always writes into a project of the session's own scope, such as a fresh judge sample copy, so project isolation is never relaxed. The fallback is a judge-scoped demo project that the presenter creates from the samples before the demo and that later judge sessions reuse.

<a id="compute-pool-and-bundles"></a>
### Compute pool and bundles (A§7.5, A§7.7)

- **Pool size.** Piscina with `maxThreads = max(2, os.availableParallelism() − 1)`.
- **Loading.** Each thread loads the bundles once, from the committed data built into the server bundle (`@systemcraft/catalog/data` is imported statically, so the image carries it with the code), and verifies them against the manifest passed in `workerData`. Tasks receive only inputs, never bundles.
- **Tasks.** `evaluate` (2 s), `sizeAll` (5 s), `scenarioSet` (5 s), `enumerate` (bounded by the job deadline; candidate events stream over a transferred `MessagePort`).
- **Timeouts.** Enforced with an `AbortSignal` passed to `pool.run`; an aborted task's thread is replaced.
- **Development.** Workers load through the same `tsx` loader (`execArgv: ['--import', <tsx resolved from apps/server>]`, so any working directory works); the image uses compiled `dist/compute/worker.js`.
- **Startup.** `config/bundles.ts` reads `bundles.manifest.json`, recomputes each bundle digest with E1's `loadBundles`, and exits with code 1 on any mismatch or missing bundle (`E_BUNDLE_MISSING`). It takes `palettePrices` from `loadBundles` (tiered rows at the default tier × 730 h via `PricingProvider`, usage-priced rows labelled; CONTRACTS §3.2 and §5.3 `PalettePrice`) and exposes versions and digests at `/api/meta`.

<a id="configuration-and-startup-rules"></a>
### Configuration and startup rules (A§4.7)

`config/env.ts` parses the variables in [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) §5 with Zod and enforces these rules before anything listens. A violation prints the rule and exits with code 1. Values are never printed.

| `APP_ENV` | `LLM_TRANSPORT` | Gateway variables (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `MODEL_ROUTES`, `NODE_EXTRA_CA_CERTS`) | `JUDGE_ACCESS_CODE` | `LLM_BUDGET_USD` |
|---|---|---|---|---|
| `local` | `fixture`, or `direct` with `LLM_PROVIDER=openai`, `OPENAI_API_KEY` and `OPENAI_MODEL_ROUTES` (a developer's own key, `aiMode: "live"`); `LLM_PROVIDER=crest` is refused | Must be absent | Must be absent | Exactly `10` if set |
| `preview` | `fixture` only; `LLM_PROVIDER` and the OpenAI variables must be absent | Must be absent | Must be absent | Exactly `10` if set |
| `crest` | `direct` only; `LLM_PROVIDER` absent or `crest`; the OpenAI variables must be absent | All required except `LLM_API_KEY_DEMO`, which is optional; the CA file must be readable | Required | Required, exactly `10` |
| `spike` | — | — | — | — (the server refuses to start: the probe is a separate process, `tools/probe`) |

- **Other checks.** `ROLE ∈ {all, api, worker}`. `SESSION_SECRET` must decode to 32 bytes. `APP_ACCESS_CODE` must be 8–128 characters; use ≥ 20 random characters on preview and T1. `DATABASE_URL` must be reachable. `HOST_ID`, if set, must be a slug; it defaults to the hostname and forms the lease owner with a per-boot random ID ([Jobs: job system](./jobs.md#job-system)).
- **CA bundle.** `NODE_EXTRA_CA_CERTS` is read by Node at process start, so it must be in the container environment, not set at runtime. TLS verification is never disabled.
- **Migrations** run only as an explicit step, `node dist/db/migrate.js` (`pnpm db:migrate` locally) [GD-19]. The server never migrates on start; `/readyz` reports `migrations pending` with a 503, or `migrations drifted` when an applied migration's committed file has changed or gone, which the migrator also refuses to run past (errata 2026-12-21).
- **Readiness on `crest`.** `/readyz` also reports `ledgerOpening` and stays `503` until the opening row exists. It never depends on the gateway: if model discovery fails, the server stays ready with `routesVerified: false` (`null` only in simulated mode), and only AI jobs are blocked ([LLM: client specification](./llm.md#llm-client-specification), errata 2026-12-19). Caddy is started only after `/readyz` is green ([PLT-10](#plt-10)), so no request can arrive while the balance is understated.
- **`--check-config`.** `node dist/main.js --check-config` validates the environment, the bundles and `rates.json` (printing each routed model's bound source: `billing_bound`, `hard_caps` or `none`) and exits without listening. It is cutover step 3 and part of the image smoke test.

## 7. Slice specifications

<a id="plt-01"></a>
<a id="e4-d1-01"></a>
### PLT-01 · Monorepo scaffold (1.5 h, pushed by 10:00)

*Was E4-D1-01 · assignee E4 · landed on the Day 1 line*

- **What.** Create the tree in [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) §1:
  - every package with `src/index.ts` exporting `VERSION`;
  - root `package.json` with the `packageManager` pin (`pnpm@<exact version>`) and `engines`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (strict);
  - ESLint flat config with the restricted-globals rule for deterministic packages, Prettier, a Vitest workspace, `.dependency-cruiser.cjs` encoding the A§4.4 layer table;
  - `.nvmrc` [GD-1], `.env.example` (placeholders only), `CODEOWNERS`, PR template. Preserve the existing root `README.md`, `AGENTS.md`, `.gitignore` and `docs/`; exclude `.env`, `evidence/`, dumps and local credentials from Git and the Docker context. Replace the planned commands in `AGENTS.md` with the real scripts and pinned Node and pnpm versions.

  Push before 10:00 so everyone branches from it.
- **Acceptance.**
  - On a clean clone, `npm install -g pnpm@<pinned version> && pnpm install --frozen-lockfile && pnpm build && pnpm test && pnpm lint` passes in under 3 minutes. Corepack is not assumed: Node 25 and later no longer bundle it (GD-23), so local, CI and Docker all install the pinned pnpm explicitly.
  - A scratch commit importing `openai` in `packages/engine` fails `pnpm lint:layers`.
  - `Math.random()` in `packages/engine` fails `pnpm lint`.

<a id="plt-02"></a>
<a id="e4-d1-02"></a>
### PLT-02 · `packages/domain` PR and freeze (1.5 h, 09:30–12:00)

*Was E4-D1-02 · assignee E4 · landed on the Day 1 line*

- **What.** Transcribe [CONTRACTS.md](../CONTRACTS.md) §3 into Zod schemas with inferred types (`src/schemas/*.ts`):
  - the error-code registry (§4) and typed `AppError` codes;
  - JSON Pointer helpers;
  - text helpers: code-point length via `[...s].length`, so non-BMP characters count once; label sanitiser with NFC, control characters removed and whitespace collapsed;
  - the GD-11 ID prefixes and pattern (generation lives in `apps/server`, because it needs `crypto`);
  - the LLM task schemas authored by E3 (A§4.4).

  Add fixtures in `packages/domain/fixtures/`: the I1 document, E3's I1 result and scenario fixtures (reviewed by E1), and E3's sample job outputs. Request reviews per section: E1 §3.1–§3.5, E3 §3.6–§3.8 and the LLM schemas, E2 the §5 response shapes. Merge and tag `contracts-v1` at 12:00, version `1.0.0`.
- **Toolchain decision (GD-23, at the freeze).**
  - **Preferred:** Zod 4 with its native `z.toJSONSchema()`; the `zod-to-json-schema` package is deprecated.
  - **Otherwise:** if the leads do not approve Zod 4 at the freeze, pin Zod 3 and `zod-to-json-schema` per A§4.9 and verify both.
  - **Either way,** pin the `fastify-type-provider-zod` version that its compatibility matrix lists for the chosen Zod major.
- **Acceptance.**
  - Every fixture parses.
  - `tsc --noEmit` passes with no `any` in exported types.
  - The pinned converter compiles every task schema, including a non-trivial nested union (`AdvisorPlan`). The property-name denylist check passes (CONTRACTS §10 check 9).
  - A 61-code-point label containing an emoji is rejected with `E_TEXT_LIMIT`; exactly 60 is accepted.

<a id="plt-03"></a>
<a id="e4-d1-03"></a>
### PLT-03 · CI pipeline (1 h)

*Was E4-D1-03 · assignee E4 · landed on the Day 1 line*

- **What.** `.github/workflows/ci.yml` [GD-2] on pull requests and `main`, with stages as in [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) §8:
  1. Install the pinned pnpm (`npm install -g pnpm@<pinned>`), then install with the frozen lockfile (cached pnpm store and Turborepo cache).
  2. Lint and Prettier check.
  3. Typecheck.
  4. Layer rules.
  5. Unit tests, with a `postgres:16` service container for server tests.
  6. The eval suites in the CI table (REPO §8). Each suite is enabled on the day its producer delivers; before that it runs against committed fixtures and route contracts and reports which.
  7. The contracts job (CONTRACTS §10).
  8. `pnpm audit --prod --audit-level high`: reported on pull requests, blocking on release tags [GD-15].
  9. **Image smoke test** (`infra/smoke.sh`, on `main` and release tags). Build the image, then `docker save` and `docker load` it on the runner, so the packaging round trip is tested. Then, from the **runtime image**:
     - `node dist/main.js --check-config` with a preview-shaped env;
     - `node dist/db/migrate.js` against a fresh PostgreSQL;
     - start the app and check `/healthz` and `/readyz`;
     - fetch the static `index.html`;
     - an engine run through the API, which exercises a worker thread;
     - a fixture job through to `done`, which exercises the fixture lookup (enabled on D3, when the job runner lands);
     - each CLI entry point (`ledger-opening --help`, `migrate`, `--check-config`).

  On `main`, also deploy the preview ([PLT-06](#plt-06)). Branch protection: required checks, one approving review, and CODEOWNERS for `packages/domain`, `packages/engine` and `tools/eval/golden`.
- **Acceptance.** A clean run finishes in under 10 minutes; the image job runs in parallel. A pull request with a layer violation, a failing test or a stale `docs/openapi.json` cannot merge.

<a id="plt-04"></a>
<a id="e4-d1-04"></a>
### PLT-04 · Database, Drizzle, migrations and local Compose (1.5 h)

*Was E4-D1-04 · assignee E4 · landed on the Day 1 line*

- **What.**
  - `db/schema.ts`: all 20 tables in [CONTRACTS.md](../CONTRACTS.md) §9, including the jobs outbox and fencing fields, `proposals`, `search_records`, `replay_recordings`, `llm_prompts`, `gateway_keys` and the unique opening index on `budget_ledger`. Add the back-reference from jobs only after both tables exist.
  - `drizzle-kit generate` → `migrations/0000_init.sql`, committed. **Until a persistent database applies it**, a schema change regenerates `0000_init.sql` and its `meta/` in place (delete `src/db/migrations/`, then run `pnpm db:generate --name init`); the contract review of 2026-12-21 did so, because only throwaway CI and test schemas had applied it. After that, every change is a new migration (`0001_…`).
  - `db/migrate.ts`: applies pending migrations under an advisory lock, so two migrators never race. It compares each applied migration's stored hash with the committed file and refuses to run (`migrations drifted`) when one has changed or disappeared, because an edited migration is never re-applied (errata 2026-12-21).
  - `infra/docker-compose.yml` (base, no published ports):
    - `db`: `postgres:16` with a `pg_isready` health check and a named volume;
    - `migrate`: a one-off service;
    - `app`.
  - `infra/docker-compose.dev.yml`: publishes `db` on `127.0.0.1:5432` (and `app` on `127.0.0.1:3000` under profile `app`) for laptops ([REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) §10).
  - An `infra/initdb/` script that creates role `systemcraft` (NOSUPERUSER, NOCREATEDB, NOCREATEROLE) owning database `systemcraft`.
  - A test helper `withTestDb()` that creates a fresh schema per test file and drops it afterwards.
- **Acceptance.**
  - `pnpm db:up && pnpm db:migrate` creates every table, and a second run is a no-op.
  - The server's `/readyz` returns `503` with `migrations pending` on an unmigrated database, and `migrations drifted` after an applied migration was edited.

<a id="plt-05"></a>
<a id="e4-d1-05"></a>
### PLT-05 · Fastify skeleton and core routes (2.5 h)

*Was E4-D1-05 · assignee E4 · landed on the Day 1 line*

- **What.**
  - **Foundations.** `http/app.ts` with the §3.1 order; config and startup rules ([configuration and startup rules](#configuration-and-startup-rules)); bundle verification ([compute pool and bundles](#compute-pool-and-bundles), using E1's stub bundles until D2); the Piscina pool with the `evaluate` task.
  - **Routes.**
    - [CONTRACTS.md](../CONTRACTS.md) §5.1 session and §5.2 health and meta.
    - §5.3 catalog (ETag = SHA-256 of its canonical body, CONTRACTS §2, errata 2026-12-21; with the derived `selectable` flag), capacity, latency, pricing, reference (assumptions and registries now, E1's formula list when it lands), cards and `GET /api/preview-bundle`.
    - §5.4 projects: blank, and `sample: "I1"` from `packages/domain/fixtures/doc.i1.json`. The other samples return `422 E_VALIDATION` until [EDT-11](./editor.md#edt-11). The list returns only the caller's scope, ordered by `(updatedAt DESC, projectId DESC)` with keyset paging (`cursor`, `limit`, `next`), and `PATCH /api/projects/:id` renames (errata 2026-12-19). Every save, head move and rename sets `projects.updated_at`.
    - §5.5 versions: the save transaction from §3.3 (three states, `clientRev` echo, `inputOrigins`, preview spans with gap markers), list, get (state resolved through the input hash), diff and head (with the requirement pointer).
    - §5.6 engine runs and derivations.
  - **Tooling.**
    - pino with the redaction list in [REPO-AND-STANDARDS.md](../REPO-AND-STANDARDS.md) §9;
    - `@fastify/swagger`, and `pnpm openapi:gen` writing `docs/openapi.json`;
    - static SPA serving, where a non-`/api` GET falls back to `index.html`, with the §3.1 headers;
    - `fixtures/api/*.json`, one sample per response shape for E2's mocks, parsed in the contracts job.
- **Tests** (`app.inject()` against a real database):
  - right and wrong access codes; a sixth failure → 429; a foreign project → 404;
  - **projects:** a rename → 200 with no new version and unchanged hashes; a 61-code-point name → 422 `E_TEXT_LIMIT`; renaming a sample or a foreign project → 404; after a save in project A, A is first in the list; 120 projects page as 50, 50 and 20 in `(updatedAt, projectId)` order with no gaps, and a malformed cursor → 400;
  - **saves:**
    - a valid save → 201 `state: "verified"`, with `clientRev` echoed;
    - a forced evaluation timeout → 201 `state: "pending"`; then `POST /api/engine/runs {versionId}` makes `GET /api/versions/:vid` report `verified`, with no second version;
    - a stale parent → 409 with the head;
    - an invalid graph → 201 `state: "invalid"` with issues and no run;
    - an explicit run on an invalid graph → 422;
  - a 1 MB + 1 byte body → 413 `E_PAYLOAD_TOO_LARGE`; 101 nodes → 413 `E_GRAPH_TOO_LARGE`; a 61-code-point label → 422 `E_TEXT_LIMIT`;
  - `previewSpans` with `fromSeq` skipping a batch → a gap span;
  - `/api/meta` never contains a gateway field.
- **Acceptance.** Checkpoints C1.2, C1.4 and C1.5 pass. Save p95 on I1 is under 300 ms locally (50 sequential saves).

<a id="plt-06"></a>
<a id="e4-d1-06"></a>
### PLT-06 · Protected preview deployment (1.5 h)

*Was E4-D1-06 · assignee E4 · landed on the Day 1 line*

- **What.**
  - **Host.** Choose it [GD-6].
  - **Image.** `infra/Dockerfile`, multi-stage:
    - `deps`: frozen lockfile;
    - `build`: `turbo run build` for web, server and tools, plus the bundle-manifest check;
    - `runtime`: Node LTS slim pinned by digest, non-root user, only `dist`, production dependencies and data bundles, `HEALTHCHECK` on `/healthz`.
  - **Compose and proxy.**
    - `infra/docker-compose.preview.yml`: db, migrate, app, caddy; the database on an internal network only.
    - **Environment handoff.** Compose interpolation reads only the file given with `--env-file`. Every host command therefore runs as `docker compose --env-file /srv/systemcraft/compose.env -f … -f …`; `infra/compose.env.example` lists the keys with placeholders only.
      - The app receives its variables through `env_file: /srv/systemcraft/app.env`.
      - The caddy service declares `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`, so the interpolated value reaches Caddy's runtime environment.
      - `infra/Caddyfile`: `{$SITE_ADDRESS}` with automatic HTTPS and `reverse_proxy app:3000 { flush_interval -1 }`.
  - **Configuration.** Host-only env files created by you and never committed: `app.env` (`APP_ENV=preview`, `LLM_TRANSPORT=fixture`, a fresh `APP_ACCESS_CODE` and `SESSION_SECRET`, the preview `DATABASE_URL`) and `compose.env` (`SITE_ADDRESS`, image tag).
  - **Deploy and backup.** A CI deploy job on `main` using deploy credentials you create and store as CI secrets. `infra/backup.sh` run nightly from host cron: `pg_dump -Fc`, 7-day retention, files `chmod 600`.
- **Acceptance.**
  - C1.2: the preview asks for the access code; after login `/api/meta` shows `aiMode: "simulated"` and the versions.
  - `/readyz` is ready.
  - A merge to `main` is live in under 10 minutes.
  - Adding `LLM_API_KEY` to the preview env file makes the server refuse to start.

<a id="plt-07"></a>
<a id="e4-d1-07"></a>
### PLT-07 · Access requests and bundle manifest (0.5 h)

*Was E4-D1-07 · assignee E4 · landed on the Day 1 line*

- **What.**
  - **Requests.** Send these to the organisers as separate requests (A§14.2):
    1. an approved Crest VPN machine for the isolated probe (O-3);
    2. the T1 host with Docker, approved TLS ingress and a judge route (O-11);
    3. the gateway base URL, key delivery method and CA bundle; confirmation that our key may call every model the LiteLLM proxy lists (`GET /v1/models`), and whether it may read `GET /v1/model/info` and `GET /key/info`; whether every response carries `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id` and `x-litellm-call-id`, and, if the proxy omits the attempt counts when they are 0, a written confirmation of exactly that (E3 records it as `proxyHeaders` in `rates.json`; errata 2026-12-19);
    4. confirmation of the $10 budget and how spend is reported;
    5. the **per-model input and output rates** for prompts up to 100,000 input tokens, and how to verify the complete prompt length for each candidate. A dated `GET /v1/model/info` response qualifies only for the fields it confirms. Also request the underlying models and, without authorised model-info access, a **deployment-to-model mapping** covering every returned deployment ID. Missing attribution blocks qualification; without a sourced rate a model is neither probed nor routed. A spending cap does not replace these requirements ([LLM: client specification](./llm.md#llm-client-specification));
    6. the price-chart questions of A§16.3 O-13: whether chart capacity is per instance, whether chart latency is the unloaded time including the hop, which region the NAT rows apply to, and whether a revised chart is planned. Until they answer, A§5.15's defaults apply.
    7. **a confirmed bound for paid calls** (errata 2026-12-19, A O-14). No paid call is sent until one of these exists, the probe included:
       - (a) **a billing bound:** the most input tokens a request can be billed relative to its size, the proxy's maximum billable attempts per call (its own retries and fallbacks, ideally off for our key), and every model the proxy may answer with for each route. E3 records them per model as `billingBound` in `rates.json` (CONTRACTS `RatesCard`);
       - (b) **keys with hard caps per spending class:** probe ≤ $1.00, non-demo ≤ $7.50 and demo ≤ $1.50, matching the 85% line, with LiteLLM's budget reservation on and `fail_closed_budget_enforcement` enabled, because the default hold is not a hard ceiling. E3 records them as `hardCaps` in `rates.json`.

       If (b) is granted, add `LLM_API_KEY_DEMO` to T1's `app.env` (REPO §5).
  - **Tracking.** Track each request in `evidence/release/ACCESS.md`: request, date, owner, status and next follow-up.
  - **Manifest.** `pnpm bundles:manifest` writes `apps/server/bundles.manifest.json` (`BundleManifest`), and a CI step fails if it is stale.
- **Acceptance.** Requests sent by 10:30 with a follow-up time; the server verifies the manifest at start.

<a id="plt-08"></a>
### PLT-08 · Module seams: schema files, route registration and migration order (0.5 h)

*New in the module-wise plan · assignee E1 · due D2*

- **Why.** Module PRs must not collide on shared files. Today one `db/schema.ts` holds all 20 tables and one app factory registers every route, so two modules adding a table or a route on the same day conflict in the same lines.
- **What.**
  - **Schema files per module.** Split `apps/server/src/db/schema.ts` into `db/schema/<module>.ts`, re-exported by `db/schema/index.ts`. Tables do not change:

    | File | Tables |
    |---|---|
    | `editor.ts` | `projects`, `requirement_revisions`, `graph_versions` |
    | `engine.ts` | `engine_runs` |
    | `scenarios.ts` | `scenario_sets`, `search_records`, `candidate_evals` |
    | `jobs.ts` | `jobs`, `job_events`, `proposals`, `advisor_threads`, `advisor_messages`, `reports`, `trace_spans`, `replay_recordings`, `llm_cache`, `llm_prompts`, `budget_ledger`, `gateway_keys` |
    | `knowledge.ts` | `findings` |

  - **Route registration.** `http/routes/index.ts` exports one Fastify plugin per module, and the app factory registers them in the order of the [request pipeline](#request-pipeline). Adding a route touches the module's own route file only; a new module adds one line.
  - **Web routes.** `apps/web/src/app/routes.tsx` composes the route arrays that each module's folder exports, one line per module.
  - **Migration order.** One migration per PR. Rebase on `main` just before merging; if `db/migrations/meta/_journal.json` conflicts, drop the local migration, regenerate it with `pnpm db:generate`, update the CONTRACTS §9 DDL in the same PR and rerun contract check 13.
  - **Code owners.** Check that `.github/CODEOWNERS`, already organised by module ([REPO §6](../REPO-AND-STANDARDS.md#6-git-workflow-and-commit-conventions)), matches the new schema and route files. E4 replaces the username placeholders before enabling branch protection.
- **Who.** E1 takes this slice in the D2 hours freed when [ENG-07](./engine.md#eng-07) (latency) was pulled into Day 1; E4 reviews it as the module owner.
- **Acceptance.**
  - `pnpm db:generate` produces no migration after the split, and contract check 13 passes unchanged.
  - `pnpm openapi:gen --check` reports no drift, and every existing route and web test passes unchanged.
  - A scratch route added for the review touches only its own file and one registration line.

<a id="plt-09"></a>
<a id="e4-d5a-03"></a>
### PLT-09 · `rc-1`, T1 pre-staging and the readiness checklist (1.5 h, 12:30–14:00)

*Was E4-D5A-03 · assignee E4 · due D5 12:30*

- **What.**
  - **Pre-staging.** Use up to 1 h of this task after the `rc-0` dry run. Confirm access earlier; do not pre-empt another task. Copy the compose files to `/srv/systemcraft/`, create `compose.env` and `app.env` from the organisers' values (mode 600) and load the `rc-0` image. Run `--check-config` with the T1 env, start PostgreSQL, run the migrations on the empty database and confirm `/readyz` names only `ledgerOpening`.
    - **Effect:** promotion is then about 1 h, not 3 h.
  - **Release pin** (findings 30 and 31). The 12:30 candidate commit is fixed: the final `--suite all` and the image job run on **that exact commit**, and nothing lands on the line until 14:00. Tag `rc-1` on it at 14:00 only if that run is green with **every** CI hard gate present and non-empty. T-06, the manual calculator reconciliation, is not part of this gate: it runs on D5 PM and is required for the release status. Record in `evidence/release/RC-1.md`:
    - the image ID (`docker image inspect --format '{{.Id}}'`, which survives `docker save`/`load`) and the registry digest if one is used [GD-20];
    - the bundle digests;
    - the engine, catalog, snapshot, knowledge and prompt versions.
  - **Verify on the release build** with E1: I1 totals (3,341,340,879 and 946,140,879 micro-USD) and B10-01 (216,240,000).
  - **Restore test.** It moves to D6 08:30 with the second cutover rehearsal ([EVR-13](./evaluation.md#evr-13)), which keeps this task at 1.5 h.
- **T1 readiness checklist** (`evidence/release/T1-CUTOVER.md`; an item the organisers still owe is marked "owed", never "done"):

  | # | Item | Verified by |
  |---|---|---|
  | 1 | T1 host access over the approved VPN works for E4 (and E3 for live trials) | Interactive login recorded |
  | 2 | Docker and Compose present on T1; versions recorded | `docker version`, `docker compose version` |
  | 3 | Image transfer path: registry reachable from T1, or a `docker save` tarball through an approved channel | Image ID after load equals RC-1 [GD-20] |
  | 4 | TLS ingress approved: organiser hostname and certificate, or an approved alternative; `infra/Caddyfile.t1` prepared | `curl -v` from a team machine over the VPN |
  | 5 | Judge route reachable through the approved path | Test from the route the judges will use, if the organisers allow it |
  | 6 | Gateway details: base URL, key delivered through the approved channel, CA bundle, and `MODEL_ROUTES` from route qualification ([LLM-04](./llm.md#llm-04)), every routed model present in `GET /v1/models`. `packages/llm/config/rates.json` in rc-1 (CONTRACTS `RatesCard`; errata 2026-12-19): for every routed primary and fallback: **sourced `rate` AND (organiser-confirmed `billingBound` OR confirmed `hardCaps`)**. The billing bound needs `overheadTokens`, `maxAttempts` and `servedBy`, with a rate for every served model; hard caps need `failClosed: true` and a cap that fits the call's class. Confirmed rates alone don't pass; without a bound, paid calls stay held (`E_RATES_UNCONFIRMED`). `--check-config` prints each routed model's bound source (`billing_bound`, `hard_caps` or `none`) | Probe report (E3) and organiser confirmation |
  | 7 | T1 env files complete, mode 600, outside the repository: `app.env` (`APP_ENV=crest`, `LLM_TRANSPORT=direct`, gateway variables, new T1-only `APP_ACCESS_CODE`, `JUDGE_ACCESS_CODE`, `SESSION_SECRET`, `DATABASE_URL`, `LLM_BUDGET_USD=10`, `HOST_ID`) and `compose.env` (`SITE_ADDRESS`, image tag) | `--check-config` passes on T1; `docker compose --env-file /srv/systemcraft/compose.env … config` shows the interpolated `SITE_ADDRESS` |
  | 8 | Opening balance prepared: the probe's settled charges plus outstanding reservations, or the full $1.00 as `unknown` | The `ledger-opening` command line written in `T1-CUTOVER.md` |
  | 9 | Private PostgreSQL on T1 with a volume and a restricted backup directory | `pg_isready` inside the Compose network only |
  | 10 | Rollback ready: previous approved image kept, restore steps written | Dry run of `backup.sh` and restore on T1 |
  | 11 | Access codes for T1 are new and distinct from preview; kept in the team's password manager, never in chat logs or the repository | Two people confirm |

- **Acceptance.** C5A.5: `RC-1.md` complete; the checklist has no open item except those the organisers owe.

<a id="plt-10"></a>
<a id="e4-d5p-01"></a>
### PLT-10 · Promotion to T1 (1.5 h, 14:00–15:30, target 15:00)

*Was E4-D5P-01 · assignee E4 · due D5 19:00*

Follow the A§4.7 cutover **in this order** and record each step with its time in `T1-CUTOVER.md`. Paid calls cannot happen before step 5, and no request can arrive before step 7.

```bash
# on T1 (placeholders, never real values in the repository)
cd /srv/systemcraft
DC="docker compose --env-file /srv/systemcraft/compose.env -f infra/docker-compose.yml -f infra/docker-compose.t1.yml"
# 1. load the image and verify its ID
docker load -i systemcraft-rc-1.tar && docker image inspect --format '{{.Id}}' systemcraft:rc-1   # must equal RC-1.md
# 2. back up before any migration (skip only on an empty first deploy)
./infra/backup.sh
# 3. validate the environment and bundles without listening
$DC run --rm app node dist/main.js --check-config
# 4. migrate
$DC run --rm migrate
# 5. the one idempotent opening balance; a second run prints the existing row and inserts nothing
$DC run --rm app node dist/tools/ledger-opening.js --micro-usd <n> --status settled|unknown --source <probe report ref>
# 6. start the app only, then wait for readiness on the internal network (ledgerOpening must be "ok")
$DC up -d app
$DC exec app node -e "fetch('http://localhost:3000/readyz').then(r=>r.json()).then(j=>{console.log(j);process.exit(j.status==='ready'?0:1)})"
# 7. enable traffic
$DC up -d caddy
curl -fsS https://<t1-host>/readyz && curl -fsS https://<t1-host>/api/meta   # versions = RC-1, aiMode "live"
```

Then:

1. **Engine parity.** E1 runs `pnpm eval run --suite golden,b10 --env t1`; result hashes must equal the preview's (C5P.2).
2. **Live smoke.** One uncached live call through a draft job, confirming usage, spend (`GET /api/budget` shows the opening balance, counted once, plus this call), the trace and SSE through the T1 ingress. This needs a confirmed bound ([LLM: client specification](./llm.md#llm-client-specification): confirmed rates with a confirmed billing bound, or organiser-enforced hard caps); otherwise the call is held, and live qualification is marked blocked.
3. **Judge path.** Exports and the judge access code on the judge URL (C5P.1).

**Rehearse a second cutover** (on T1, D5 evening or D6 08:30, with the same `rc-1`). Repeat steps 1–7: the image ID must match, the opening balance must still be a single row with the same amount, and a probe-usage figure that is still unknown stays reserved at $1.00.

**If any step fails:** hold the release, restore the previous approved build if one was running, and escalate. Live qualification is then **blocked** in the DoD table, never passed.
