# 01 · Platform and operations (PLT, OPS)

> **In one line:** the foundation every other module plugs into: the code repository, the automatic checks on every pull request, the server's skeleton, the database, a pool of background threads for heavy calculations, and the Docker setup that runs the same image locally, on the preview and on the Crest VM. The extended release adds the operations layer that keeps the platform responsive and recoverable under many users: a separate worker role, fair dispatch, admission control, a shared AI provider limiter, metrics, load tests, backups and scanning. It contains **no product features**.
>
> Area: Foundation · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

Every module needs a place to put code, a pipeline that keeps `main` deployable, a server that starts only when it is safe, a database with explicit migrations, a thread pool so heavy calculations never block requests, and somewhere to run. This module provides all of that, so feature modules can work in parallel without editing each other's files. In the core release it delivers the protected preview and the final Crest host (T1) the judges use; in the extended release it adds the scale and recovery mechanisms of [PLATFORM §12](../../PLATFORM-ARCHITECTURE.md#12-background-jobs-and-burst-handling), [§17](../../PLATFORM-ARCHITECTURE.md#17-deployment-scaling-and-capacity) and [§18](../../PLATFORM-ARCHITECTURE.md#18-production-readiness). It serves the "architecture" (15%) and "engineering and demo" (10%) score areas, and protects engine accuracy by proving the release runs on exactly the tested data.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| Monorepo, layer rules, composition roots, one schema file per module | Feature routes, feature tables and business rules (each feature module) |
| `core/domain` contracts and their freeze (`contracts-v1`) | The content of each contract section (the module that consumes it reviews it) |
| CI pipeline and image smoke test | The eval suites themselves ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| Server kernel: configuration and startup rules, request pipeline, error envelope, security headers, rate limits, health checks, graceful shutdown | Sign-in, sessions, accounts and workspaces ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md)) |
| Database client, migrator, local and host Compose stacks, backups | Jobs, leases, live progress events and tracing ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Compute pool (Piscina) and bundle verification at startup | The engine's formulas ([03 Calculation engine](./03-calculation-engine.md)); the catalog data ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)) |
| Environment validation of the AI provider settings (`LLM_*`) | The `LLMClient`, model routing, rates and the budget ledger ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)) |
| Preview deployment, Crest VM setup, release candidate, promotion to T1 | Release evidence, the eval report and cutover rehearsals as evidence ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| (Extended) worker role, job classes, fair dispatch, admission control, provider limiter, circuit breaker, metrics, alerts, load tests, encrypted backups, restore drill, migration safety, scanning | Job semantics ([08](./08-jobs-events-and-tracing.md)); the settings that hold every limit ([07 Settings and administration](./07-settings-and-administration.md)) |

### 1.3 Functional requirements

**Core (PLT)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| PLT-FR-01 | Provide one monorepo with pinned Node and pnpm, strict TypeScript, and the layer rules of ARCHITECTURE §4.4 enforced in CI | Must | REPO §1–§3, ARCHITECTURE §4.4 |
| PLT-FR-02 | Give every module its own folders and exactly one registration line per composition root (server, web, database), with one schema file per module | Must | REPO §1 |
| PLT-FR-03 | Hold every cross-module data shape as a Zod schema in `core/domain`, with the error-code registry, text helpers, ID patterns and fixtures, frozen and tagged `contracts-v1` | Must | CONTRACTS §3–§4 |
| PLT-FR-04 | Run a CI pipeline that blocks a pull request on lint, types, layer rules, tests, contracts, stale generated files or a failed image smoke test | Must | REPO §8 |
| PLT-FR-05 | Create all CONTRACTS §9 tables through committed migrations, applied only as an explicit step, under an advisory lock, with drift detection | Must | CONTRACTS §9, ARCHITECTURE §4.7 |
| PLT-FR-06 | Refuse to start on any invalid or unsafe environment, printing the broken rule but never a value | Must | ARCHITECTURE §4.7 |
| PLT-FR-07 | Process every request through the fixed [request pipeline](#request-pipeline): request ID, access check, rate limit, body limit, validation, handler, error mapper, log line | Must | ARCHITECTURE §7.2, CONTRACTS §4 |
| PLT-FR-08 | Send strict security headers and enforce the login, AI-job, general API and concurrency limits | Must | ARCHITECTURE §12.1 |
| PLT-FR-09 | Run heavy calculations on a worker-thread pool with per-task time limits, verify every data bundle at startup and expose versions and digests at `/api/meta` | Must | ARCHITECTURE §7.5, §7.7 |
| PLT-FR-10 | Serve the first end-to-end routes: session, health and meta, catalog, projects, versions and engine runs (CONTRACTS §5.1–§5.6) | Must | CONTRACTS §5 |
| PLT-FR-11 | Expose `/healthz` (alive) and `/readyz` (database, migrations, bundles and, on `crest`, the ledger opening) | Must | ARCHITECTURE §12.4 |
| PLT-FR-12 | Build one image that runs unchanged locally, on the protected preview and on the Crest VM, with the preview deployed on every merge to `main` and using simulated AI only | Must | ARCHITECTURE §4.7, UR-2 |
| PLT-FR-13 | Track every access request to the organisers and generate a committed bundle manifest that CI checks | Must | ARCHITECTURE §14.2, §7.7 |
| PLT-FR-14 | Pin a release candidate, record its image ID and digests, and prepare T1 against a readiness checklist | Must | ARCHITECTURE §4.7 |
| PLT-FR-15 | Promote the exact tested image to T1 through an ordered cutover in which no paid call happens before the ledger opening and no request arrives before readiness | Must | ARCHITECTURE §4.7 |
| PLT-FR-16 | Run on the Crest VM in Docker: one `docker compose --env-file … up -d` starts `db`, a one-off `migrate`, `app` and `caddy`; configuration comes only from host env files; the CA bundle is mounted read-only; the gateway host mapping comes from `compose.env` as `extra_hosts`; restart policy `unless-stopped`; a health check on every long-running service; backups to a host directory; a written step-by-step setup | Must | UR-2 |
| PLT-FR-17 | Shut down gracefully on `SIGTERM` or `SIGINT`: report not ready, stop accepting new connections, let in-flight requests finish within a grace period, close event streams, stop claiming jobs, drain the compute pool and close the database pool | Should | Former proposal P-2, User request |
| PLT-FR-18 | Configure the AI provider through one variable set (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`), so switching between the Crest gateway and a developer's own OpenAI-compatible key is configuration only; the preview holds no key | Must | UR-1 |
| PLT-FR-19 | Document every tunable value this module uses as an env var, platform setting or code constant with a default and bounds (section [1.5](#15-configuration)) | Must | UR-3 |
| PLT-FR-20 | Set up a new developer machine (macOS, Linux or Windows) with **one command** after cloning: `./scripts/setup.sh` or `.\scripts\setup.ps1`. The command is safe to re-run; it installs the pinned Node and pnpm into the project-local `.toolchain/` (never globally), forces the public npm registry for this project, adds a corporate root certificate when given one, installs dependencies, writes `.env` with generated secrets, prepares and migrates the database, loads the samples and ends by running `pnpm doctor` | Must | User request |
| PLT-FR-21 | Run locally **without Docker**: when `DATABASE_URL` is not set on `APP_ENV=local`, `pnpm dev` starts an embedded PostgreSQL 16 (real PostgreSQL binaries from the pinned `embedded-postgres` package) with its data in `.toolchain/pgdata`, and stops it on exit. A developer who sets `DATABASE_URL` (their own PostgreSQL 16 or the Compose `db`) uses that instead | Must | User request |
| PLT-FR-22 | Provide `pnpm run doctor`, which checks the machine and prints a fix for every failure: Node and pnpm versions, the npm registry, the corporate certificate, free ports, database reachability and pending migrations, the environment (`--check-config`) and, when AI is configured, the free `GET /v1/models` connection check | Must | User request |
| PLT-FR-23 | Wrap the Crest VM operations in `scripts/vm.sh` with the subcommands `up`, `update <image>`, `rollback`, `status` and `logs`, each following the steps of [Set up the Crest VM](#set-up-the-crest-vm) | Should | User request |
| PLT-FR-24 | Remove everything the setup created with **one command**: `./scripts/teardown.sh` or `.\scripts\teardown.ps1` stops the embedded PostgreSQL and deletes `.toolchain/`, `node_modules`, `dist` and `.turbo` inside the repository only, after confirmation; `.env` is kept unless asked | Should | User request |

**Extended (OPS)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| OPS-FR-01 | Run the same image as `ROLE=api` (HTTP and WebSocket), `ROLE=worker` (dispatcher, job handlers, system queues) or `ROLE=all` (both) | Later | D-42, PLATFORM §12.4 |
| OPS-FR-02 | Group jobs into classes (`interactive`, `follow-up`, `batch`), each with its own per-process concurrency, scaled by `WORKER_CONCURRENCY` | Later | PLATFORM §12.4 |
| OPS-FR-03 | Record a worker heartbeat every 15 s and mark a worker missing (and its `/readyz` failing) when its heartbeat is older than 45 s | Later | PLATFORM §12.4 |
| OPS-FR-04 | On `SIGTERM`, make a worker stop claiming, finish or checkpoint running steps within 30 s and release its leases, so the job is resumable, not failed | Later | PLATFORM §12.4 |
| OPS-FR-05 | Admit or refuse each job before it is queued, in the insert's transaction, against per-user, per-workspace, rate, usage, platform-wide and estimated-wait limits | Later | PLATFORM §12.5 |
| OPS-FR-06 | Dispatch fairly: by class, then the workspace with the fewest in-flight jobs, then the oldest, never handing a class more than its capacity | Later | PLATFORM §12.5 |
| OPS-FR-07 | Send `queue` events with the queue position and an ETA from recent durations, without revealing other workspaces' jobs | Later | PLATFORM §12.5 |
| OPS-FR-08 | Refuse synchronous engine routes with `503 E_BUSY` when the compute queue is longer than twice the thread count | Later | PLATFORM §12.5 |
| OPS-FR-09 | Share AI provider concurrency and requests-per-minute limits across all processes, key-wide first, then per model | Later | PLATFORM §12.6 |
| OPS-FR-10 | Defer a job on a provider `429` until `Retry-After`, without consuming an attempt, for at most 10 minutes in total, then fail it with `E_GATEWAY_UNAVAILABLE` | Later | PLATFORM §12.6 |
| OPS-FR-11 | Open a provider circuit after 5 consecutive failures for 60 s, and close it again with one probe call | Later | PLATFORM §12.6 |
| OPS-FR-12 | Expose Prometheus `/metrics` on the internal network only, with dashboards for API, jobs, provider and collaboration | Later | ARCHITECTURE §12.4, PLATFORM §18 |
| OPS-FR-13 | Raise the five operational alerts (error rate, oldest interactive job, circuit open, worker heartbeat missing, backup failed) | Later | PLATFORM §18 |
| OPS-FR-14 | Provide `GET /api/admin/jobs` and `GET /api/admin/workers` with an admin job monitor view | Later | CONTRACTS §12.5 |
| OPS-FR-15 | Provide a load-test suite and a capacity report against M-01–M-10 | Later | PLATFORM §17.4–§17.5 |
| OPS-FR-16 | Take nightly encrypted dumps copied off the host and kept 14 days, and provide a restore drill that reports its timings | Later | PLATFORM §18, M-09 |
| OPS-FR-17 | Enforce expand-then-contract migrations with a CI check for destructive SQL, so a deploy rolls back by image tag without a database restore | Later | PLATFORM §18 |
| OPS-FR-18 | Run automated dependency updates, image scanning and secret scanning, and block release tags on high or critical findings | Later | PLATFORM §18, M-10 |
| OPS-FR-19 | Support a second API process (with the collaboration relay) and a connection pooler once there are more than about six processes | Later (beyond the extended release) | PLATFORM §17.2 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| PLT-NFR-01 | Fresh clone | `npm install -g pnpm@<pinned> && pnpm install --frozen-lockfile && pnpm build && pnpm test && pnpm lint` passes in under 3 minutes |
| PLT-NFR-02 | CI duration | A clean run finishes in under 10 minutes, with the image job in parallel |
| PLT-NFR-03 | Preview freshness | A merge to `main` is live on the preview in under 10 minutes |
| PLT-NFR-04 | Save latency | Save p95 on I1 under 300 ms locally (50 sequential saves); canonical run through the API p95 under 300 ms (ARCHITECTURE §12.3) |
| PLT-NFR-05 | Secrets | No key, gateway origin, host mapping, CA bundle or access code in Git, logs, images or `/api/meta`; env files mode 600 |
| PLT-NFR-06 | TLS | Certificate verification is never disabled; extra CAs are added to Node's default roots, never replace them |
| PLT-NFR-07 | Errors | One error envelope; internals never leak (`500 E_INTERNAL`) |
| PLT-NFR-08 | Data safety | Migrations explicit, locked and drift-checked; nightly backups kept 7 days, files mode 600; restore tested |
| PLT-NFR-09 | Supply chain | Frozen lockfile; `pnpm audit --prod --audit-level high` blocking on release tags; base image pinned by digest; container runs as a non-root user |
| PLT-NFR-10 | Shutdown | In-flight requests finish within `SHUTDOWN_GRACE_MS` (default 10 s); a save is never cut mid-transaction |
| PLT-NFR-11 | Reliability on the Crest VM | Every long-running service restarts `unless-stopped` and has a health check; Caddy starts only after `/readyz` is green |
| OPS-NFR-01 | Non-compute API latency (M-02) | p95 under 300 ms at 150 requests per second; errors under 0.5%, excluding intended `429` and `503` |
| OPS-NFR-02 | Compute under load (M-03) | Canonical runs and scenario sets keep their ARCHITECTURE §12.3 targets while M-02's load runs |
| OPS-NFR-03 | Admission (M-04) | Admission p95 under 200 ms; under the workshop burst each workspace's first job starts within 60 s and every accepted job within `limits.maxQueueWaitSec`; none accepted then starved, none lost |
| OPS-NFR-04 | Fairness (M-05, soft) | At saturation, no workspace's median queue wait exceeds twice the overall median |
| OPS-NFR-05 | Worker loss (M-06) | Killing a worker mid-job loses no job and repeats no completed paid step |
| OPS-NFR-06 | Provider storms (M-07) | A synthetic `429` storm fails no job whose deferrals stay within 10 minutes; `Retry-After` honoured; a deferral consumes no attempt |
| OPS-NFR-07 | Recovery (M-09) | Restore from the nightly dump: recovery time under 1 hour, data loss at most 24 hours |
| OPS-NFR-08 | Vulnerabilities (M-10) | No high or critical vulnerability in production dependencies or the image at release; secret scanning clean |
| OPS-NFR-09 | Tenant privacy in operations | Metrics carry no workspace names or content; workspace IDs appear only in admin views |

### 1.5 Configuration

The full environment matrix is [REPO-AND-STANDARDS §5](../REPO-AND-STANDARDS.md#5-environment-variables-and-configuration). Values in angle brackets are placeholders, never real values. Variables owned by other modules (for example `REVIEW_AUTORUN`, `EMAIL_TRANSPORT`, `PROVIDER_KEYS_KEK`) are listed in their own guides. Names marked **(UR-3)** are introduced by the configurable-by-default requirement and still need adding to REPO §5 ([proposal P-5](#proposals-for-review)).

**Server environment (`app.env`, validated by `backend/src/core/config/env.ts`)**

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `APP_ENV` | env var | none (required) | `local`, `preview`, `crest`; `spike` refused by the server (probe only) | Selects the [startup rules](#configuration-and-startup-rules) |
| `ROLE` | env var | `all` | `all`, `api`, `worker` | Core runs `all`; `api` and `worker` are the extended split (OPS-01) |
| `PORT` | env var | `3000` | 1–65535 | Listening port; Caddy publishes 80/443 |
| `DATABASE_URL` | env var (secret) | none (required) | reachable PostgreSQL URL | A different database and password per environment, never copied between them |
| `EMBEDDED_PG_PORT` | env var (local only) | `5432` | 1024–65535 | Port of the embedded PostgreSQL when `DATABASE_URL` is unset ([PLT-13](#plt-13)) |
| `EMBEDDED_PG_DIR` | env var (local only) | `.toolchain/pgdata` | a path inside the repository, git-ignored | Data folder of the embedded PostgreSQL; deleting it resets the local database |
| `APP_ACCESS_CODE` | env var (secret) | none (required) | 8–128 characters; ≥ 20 random characters on preview and T1 | Team access code |
| `JUDGE_ACCESS_CODE` | env var (secret) | absent | ≥ 20 random characters; required on `crest`, absent elsewhere | Judge access code |
| `SESSION_SECRET` | env var (secret) | none (required) | must decode to exactly 32 bytes (base64) | Signs session cookies |
| `HOST_ID` | env var | the hostname | a slug | Lease owner prefix (`hostId:bootId`) for boot reclaim |
| `LOG_LEVEL` | env var | `info` (`debug` locally) | pino levels | Log verbosity |
| `LLM_TRANSPORT` | env var | `fixture` | `fixture`, `direct` (per `APP_ENV`) | Simulated or live AI |
| `LLM_BASE_URL` | env var | absent | HTTPS origin only: no path, no trailing slash, no `/v1` | Gateway origin, for example the Crest proxy or `https://api.openai.com`; the SDK uses `<origin>/v1`. Never sent to the browser or logged |
| `LLM_API_KEY` | env var (secret) | absent | non-empty | Bearer token; redacted everywhere |
| `LLM_API_KEY_DEMO` | env var (secret) | absent | only on `crest`, only if a capped demo key is issued | `demo`-tagged calls use it under a hard cap ([09](./09-ai-gateway-and-providers.md#llm-client-specification)) |
| `LLM_MODEL_ROUTES` | env var | absent | JSON: task profile (`fast`, `design`, `explain`, `critic`) → `{ "primary": "<model>" \| null, "fallback": "<model>" \| null }` | Which model serves each profile; parsing and qualification are owned by [09](./09-ai-gateway-and-providers.md) |
| `LLM_CA_BUNDLE` | env var | absent | one or more readable PEM files (comma-separated paths) | Extra CA certificates **added to** Node's default roots, for example the mounted Crest `CDSYS-CA-bundle.crt` at `/run/secrets/gateway-ca.pem`, or a corporate root on a company laptop |
| `LLM_TOKEN_PARAM` | env var | `max_tokens` | `max_tokens`, `max_completion_tokens` | Name of the output-token parameter: `max_tokens` for Crest LiteLLM (per the SOP); `max_completion_tokens` for current OpenAI models, which reject `max_tokens` |
| `LLM_BUDGET_USD` | env var | absent | exactly `10` if set; required whenever `LLM_TRANSPORT=direct` (always on `crest`) | Hard cap enforced by the ledger ([08](./08-jobs-events-and-tracing.md)) |
| `SHUTDOWN_GRACE_MS` **(UR-3)** | env var | `10000` | 1,000–30,000 | Time in-flight requests get to finish after `SIGTERM` (PLT-11). Compose `stop_grace_period` must exceed it by at least 5 s |
| `COMPUTE_THREADS` **(UR-3)** | env var | `max(2, os.availableParallelism() − 1)` | 2–64 | Piscina pool size |
| `RATE_LIMIT_LOGIN_FAILURES` **(UR-3)** | env var | `5` per IP per 10 minutes | 1–50 | Failed sign-ins per IP or per email, and wrong sign-up access codes per IP (originally `POST /api/session`), before `429 E_RATE_LIMITED` |
| `RATE_LIMIT_AI_JOBS` **(UR-3)** | env var | `10` per 10 minutes per session and per IP | 1–30 | AI job creation limit (ARCHITECTURE §12.1) |
| `RATE_LIMIT_API_PER_MIN` **(UR-3)** | env var | `300` per session | 60–1,200 | General API limit |

**Compose interpolation (`compose.env`, read only by `docker compose --env-file`, never by the app)**

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `IMAGE` | env var (Compose) | none (required on preview and T1) | an image tag, for example `systemcraft:rc-1` | Image for `app` and `migrate` |
| `SITE_ADDRESS` | env var (Compose) | none (required) | host name Caddy serves | Passed to Caddy's runtime environment |
| `POSTGRES_PASSWORD` | env var (Compose, secret) | none (required) | ≥ 20 random characters | PostgreSQL superuser, used only by the init script |
| `SYSTEMCRAFT_DB_PASSWORD` | env var (Compose, secret) | none (required) | ≥ 20 random characters; must match the password in `DATABASE_URL` | The least-privilege `systemcraft` role |
| `GATEWAY_HOSTNAME` **(UR-2)** | env var (Compose) | absent; required by the T1 overlay | the approved gateway host name from the private invitation | Left side of the `extra_hosts` entry |
| `GATEWAY_IP` **(UR-2)** | env var (Compose) | absent; required by the T1 overlay | an IP address from the private invitation | Right side of the `extra_hosts` entry |
| `BACKUP_DIR`, `BACKUP_RETENTION_DAYS` **(UR-3)** | env var (`infra/backup.sh`) | `/srv/systemcraft/<env>/backups`, `7` | an existing host directory, mode 700; 1–30 days | Where nightly dumps go and how long they are kept |

**Code constants (reviewed in pull requests)**

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Body limit | code constant | 1,048,576 bytes | fixed (ARCHITECTURE §12.1) | `413 E_PAYLOAD_TOO_LARGE` above |
| Compute task time limits | code constant | `evaluate` 2 s, `sizeAll` 5 s, `scenarioSet` 5 s, `enumerate` the job deadline | fixed by the engine and scenario contracts | Aborts the task and replaces its thread |
| `TRUST_PROXY` | env var | `true` when `APP_ENV` is `preview` or `crest`, `false` on `local` | `true` or `false` | Rate limits see the client IP behind Caddy; the native VM preview, with no proxy in front, sets `false` (D-45, [3.5](#build-status) D18) |
| Security headers | code constant | the CSP in [request pipeline](#request-pipeline) | — | Every SPA response |
| `backend/bundles.manifest.json` | data file | generated by `pnpm bundles:manifest` | must match the bundles | Startup verification |

**Extended (OPS)**

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `WORKER_CONCURRENCY` | env var | `1` | ≥ 1 (bound set with [07](./07-settings-and-administration.md)) | Multiplies each class's per-process concurrency on `ROLE=worker` |
| Class concurrency | code constant | 2 interactive LLM jobs, 4 search jobs, 1 batch job per process | — | Per-class capacity before the multiplier |
| `limits.activeAiJobsPerUser`, `limits.activeAiJobsPerWorkspace` | platform setting | 2, 6 | 1–5, 1–50 | `429 E_QUEUE_FULL` above |
| `limits.aiJobsPerUserPer10Min`, `limits.aiJobsPerWorkspacePer10Min` | platform setting | 10, 30 | 1–30, 1–300 | `429 E_RATE_LIMITED` above |
| `limits.queuedAiJobsGlobal` | platform setting | 200 | 10–2,000 | `503 E_BUSY` above |
| `limits.maxQueueWaitSec` | platform setting | 300 | 60–1,800 | Estimated start beyond this → `503 E_BUSY` with `Retry-After` |
| `limits.providerConcurrency`, `limits.providerRequestsPerMin` | platform setting | 4, 60 (assumed until the provider confirms) | 1–32, 1–10,000 | Shared limiter, across all processes |
| `limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin` | platform setting | 2, 60 | 1–8, 1–10,000 | Per workspace key buckets |
| `jobs.<kind>.maxDurationSec` | platform setting | per job kind ([08](./08-jobs-events-and-tracing.md)) | [07](./07-settings-and-administration.md) catalogue | Job deadline |
| Heartbeat interval and staleness | code constant | 15 s; missing after 45 s | — | Worker liveness |
| Worker shutdown window | code constant | 30 s | — | Finish or checkpoint before releasing leases |
| Deferral cap | code constant | 10 minutes total (`jobs.deferred_ms`) | — | Then `E_GATEWAY_UNAVAILABLE` |
| Circuit breaker | code constant | opens after 5 consecutive failures, for 60 s | — | Jobs needing the provider are deferred |
| Backup retention (extended) | env var (backup job) | 14 days, encrypted, off host | — | Replaces the core 7-day local retention |
| Alert thresholds | code constant | see [OPS-04](#ops-04) | — | Alert rules |

### 1.6 Acceptance criteria

1. A scratch commit importing `openai` in `core/engine` fails `pnpm lint:layers`, and `Math.random()` in `core/engine` fails `pnpm lint` (PLT-FR-01).
2. A scratch route and a scratch screen each touch only their module's folder and one registration line (PLT-FR-02).
3. `contracts-v1` is tagged; every fixture parses; a 61-code-point label containing an emoji is rejected with `E_TEXT_LIMIT` and exactly 60 is accepted (PLT-FR-03).
4. A pull request with a layer violation, a failing test or a stale `docs/openapi.json` cannot merge (PLT-FR-04).
5. `pnpm db:up && pnpm db:migrate` creates every table and a second run is a no-op; `/readyz` returns `503` with `migrations pending` on an unmigrated database and `migrations drifted` after an applied migration was edited (PLT-FR-05, PLT-FR-11).
6. Adding `LLM_API_KEY` to the preview env file makes the server refuse to start; on `crest` a missing `JUDGE_ACCESS_CODE` or an unreadable `LLM_CA_BUNDLE` makes it refuse to start; no value is printed (PLT-FR-06, PLT-FR-18).
7. On `local`, changing only `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES` and `LLM_TOKEN_PARAM` switches between two OpenAI-compatible providers with no code change, and `/api/meta` shows `aiMode: "live"` (PLT-FR-18).
8. A 1 MB + 1 byte body returns `413 E_PAYLOAD_TOO_LARGE`; 101 nodes return `413 E_GRAPH_TOO_LARGE`; the sixth failed login returns `429` (PLT-FR-07, PLT-FR-08).
9. `POST /api/engine/runs` on I1 returns a stored run with PostgreSQL at `rho` 0.8, `health: "warning"`; save p95 on I1 is under 300 ms (PLT-FR-09, PLT-FR-10).
10. On the preview, sign-up asks only for email and password (D-46); after login `/api/meta` shows `aiMode: "simulated"` and the versions, and never a gateway field (PLT-FR-12).
11. The release build gives I1 totals of 3,341,340,879 and 946,140,879 micro-USD and B10-01 216,240,000 micro-USD (PLT-FR-14).
12. On T1, `/readyz` is green (including `ledgerOpening`), `/api/meta` shows the release digests and `aiMode: "live"`, the judge code works on the judge route, and the golden and B10 hashes equal the preview's (PLT-FR-15).
13. On a fresh Crest VM, following [Set up the Crest VM](#set-up-the-crest-vm) brings all four services up; `docker compose ps` shows `db`, `app` and `caddy` healthy and `migrate` exited 0; a host reboot brings them back without intervention (PLT-FR-16).
14. A slow request in flight when `SIGTERM` arrives completes with its normal response; a new connection after `SIGTERM` is refused; the process exits 0 within `SHUTDOWN_GRACE_MS` (PLT-FR-17).
15. (Extended) API and worker processes share one database and a job completes; `SIGTERM` during a job leaves it resumable; `/readyz` fails when the heartbeat is older than 45 s (OPS-FR-01–04).
16. (Extended) With random arrivals from 10 workspaces, no workspace's wait exceeds twice the median; concurrent dispatchers never hand out a job twice (OPS-FR-05–06).
17. (Extended) Two processes never exceed the shared concurrency; a synthetic `429` storm fails no job within the 10-minute cap (OPS-FR-09–11).
18. (Extended) M-02–M-07, M-09 and M-10 are met at 1.5× the assumed peak on the staging stack, recorded in the capacity report (OPS-FR-15–18).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | `loadBundles`, bundle data and `palettePrices` | CONTRACTS §3.2, §5.3 | stub bundles |
| Uses | [03 Calculation engine](./03-calculation-engine.md) | The `evaluate` pool task | CONTRACTS §8 | the I1 fixture result |
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | Access check and scopes in the pipeline | CONTRACTS §5.1 | access-code check only |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Job runner start and stop, ledger opening command, `kinds.ts` concurrency | ARCHITECTURE §7.4 | no runner (fixture job switched on later in the smoke test) |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | `LLM_*` parsing rules, `rates.json`, model discovery (`routesVerified`) | CONTRACTS §3.8 `RatesCard` | `LLM_TRANSPORT=fixture` |
| Uses (extended) | [07 Settings and administration](./07-settings-and-administration.md) | `limits.*` and `jobs.*` settings, `req.ctx.config` | PLATFORM §13.4 | the code defaults of ADM-02 |
| Uses (extended) | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md), [06](./06-accounts-workspaces-and-access.md) | The `jobs` outbox, leases, events; `jobs.workspace_id` | ARCHITECTURE §7.4, CONTRACTS §12.4 | joined through the project until the column exists |
| Used by | Every module | Composition roots, schema files, CI gates, the error envelope, request IDs | CONTRACTS §2, §4, §9 | — |
| Used by | 03 engine, 12 scenarios, 08 jobs | `pool.run(task)` | [Compute pool and bundles](#compute-pool-and-bundles) | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | Environments, release candidate, cutover | ARCHITECTURE §4.7 | — |
| Used by (extended) | 08 jobs, 09 AI gateway, 13 approaches, every AI job route | `admit(ctx, kind)`, fair dispatch, `limiter.acquire` | CONTRACTS §12.3, §12.6; PLATFORM §12.6 | today's behaviour (limits set to reproduce it) |
| Used by (extended) | Operators, the admin console ([07](./07-settings-and-administration.md)) | `/metrics`, `GET /api/admin/jobs`, `GET /api/admin/workers` | CONTRACTS §12.5 | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Monorepo | One Git repository holding the frontend, backend, database and shared packages |
| CI | Continuous integration: the GitHub Actions pipeline that lints, type-checks, tests and builds every pull request |
| Server kernel | The server's skeleton: startup, configuration check, plugin order, error handling, security headers, shutdown |
| Composition root | The one file per layer where modules are registered, one line each (`backend/src/modules/index.ts`, `frontend/src/app/routes.tsx`, `database/src/schema/index.ts`) |
| Compute pool | Background worker threads (Piscina), so heavy calculations never block request handling |
| Bundle | A frozen data file (catalog, prices, knowledge) with a SHA-256 fingerprint that the server checks at startup |
| `core/domain` | The shared package holding every cross-module data shape (Zod schemas), error codes and IDs |
| Preview | The protected team test site. It uses simulated AI only |
| T1 / Crest VM | The final, approved Crest host the judges use. It calls the real AI gateway |
| Promotion | Moving the exact tested image from preview to T1 |
| Env file | A host-only file of `KEY=value` lines, mode 600, never committed: `app.env` (read by the app) and `compose.env` (read by Compose) |
| CA bundle | Extra certificate authority certificates (PEM) the server trusts in addition to Node's defaults, such as the Crest `CDSYS-CA-bundle.crt` |
| Host mapping | The gateway host name → IP entry the organisers' SOP asks for; here an `extra_hosts` line rendered from `compose.env` |
| SSE | Server-sent events: the one-way stream that carries job progress |
| Graceful shutdown | Stopping without cutting work in progress: stop accepting, drain, then close |
| Worker role (extended) | A process started with `ROLE=worker` that runs job handlers but serves no user HTTP |
| Job class (extended) | `interactive`, `follow-up` or `batch`; each class has its own concurrency |
| In flight (extended) | A job handed to pg-boss but not yet finished, including handed-off jobs not yet claimed |
| Admission control (extended) | Checks run when a job is created that refuse work the platform cannot start soon |
| Circuit breaker (extended) | A switch that stops calling a failing provider for a short period |
| RLS | Row-level security in PostgreSQL |
| Expand then contract (extended) | Additive migrations first, destructive steps one release later, so the previous image still works |

<a id="code-layout"></a>
### 2.2 Code layout

This module owns the kernel, the infrastructure and the deployment. Each feature module owns its folder under `backend/src/modules/`, its schema file in `database/src/schema/` and its tests ([code paths by module](./README.md#ownership-by-path), [REPO §1](../REPO-AND-STANDARDS.md#1-monorepo-layout)).

```text
backend/src/
  main.ts                read config → verify bundles → build the app for ROLE → listen and/or start the runner;
                         --check-config; SIGTERM/SIGINT → graceful shutdown (PLT-11)
  core/                  the kernel, owned by this module
    config/env.ts        Zod schema for every variable (REPO-AND-STANDARDS §5) and the startup rules (below)
    config/bundles.ts    read backend/bundles.manifest.json, verify each bundle's SHA-256, expose versions (ARCHITECTURE §7.7)
    http/app.ts          Fastify instance and plugin order (request pipeline, below); registers modules/index.ts
    http/errors.ts       error mapper → envelope and HTTP status (CONTRACTS §4)
    http/health.ts       /healthz and /readyz; http/meta.ts serves /api/meta
    security/            rate-limit.ts, headers.ts (CSP), text.ts (code-point limits, label sanitising)
    compute/             pool.ts (Piscina, COMPUTE_THREADS threads), worker.ts (loads bundles once per thread), tasks/
    lifecycle/shutdown.ts  ordered shutdown hooks (PLT-11)
    migrate.ts           the migrate command, which runs the database package's migrator
  modules/               one folder per module: index.ts (the module's Fastify plugin), routes/, services; tests beside the code
    index.ts             registers every module plugin in request-pipeline order, one line per module
    identity/            access.ts (cookie, scope), routes/session.ts, then accounts and workspaces (06)
    catalog/             routes/catalog.ts, routes/preview-bundle.ts (02)
    editor/              routes/projects.ts, routes/versions.ts, routes/import.ts; versions.ts (save transaction, three states),
                         diff.ts, apply.ts (proposal → the single version) (04)
    engine/              routes/engine.ts; runs.ts (canonical run cache by input hash), compute.ts (the pool task) (03)
    scenarios/           routes/scenarios.ts, routes/search.ts; basis.ts (BasisRequest → ScenarioBasis), scenarios.ts
                         (persist ScenarioComputation), search.ts (scope, coverage, certificate) (12)
    jobs/                runner, queue, SSE, event bus, tracing and ledger (08); proposals.ts, recordings.ts,
                         routes/ for jobs, sse, readmodels, traces (incl. prompt), budget and recordings (08)
    knowledge/           routes/findings.ts (10)
    onboarding/          samples.ts, then the onboarding state (15)
    collab/              the sync server and its persistence (16)
    (extended)           admin/ (07), accounts/ (06), ops/ (this module: metrics, heartbeats, job-monitor routes),
                         requirements/ (14), approaches/ (13), community/ (17), ai-provider/ (09), each with the same shape
backend/src/modules/jobs/dispatch/   (extended) the fair dispatcher, built with 08
ai/llm/src/limiter/                  (extended) the shared provider limiter, built with 09
backend/bundles.manifest.json   generated by `pnpm bundles:manifest`, committed, checked in CI
database/src/            client.ts, migrate.ts and migrator.ts (this module), tenant.ts (withTenant, withSystem; module 06),
                         schema/<module>.ts re-exported by schema/index.ts (Drizzle, CONTRACTS §9)
database/migrations/     generated SQL, committed; one migration per pull request
database/seed/           i1.json, b3.json, b4.json, b5.json, b6.json, b10-01.json (sample projects; B.3–B.6 sized offline)
database/init/           database roles for the application and for migrations
infra/                   Dockerfile, docker-compose.yml, docker-compose.dev.yml, docker-compose.preview.yml, docker-compose.t1.yml,
                         compose.env.example (interpolation keys only, placeholders), Caddyfile, Caddyfile.t1, backup.sh,
                         smoke.sh (image smoke test); (extended) backup/ (encrypted dumps, restore-drill.sh)
tests/load/              (extended) k6 scripts, scripted Yjs clients
docs/                    documentation site, architecture and implementation guides; generated openapi.json
evidence/                private, excluded from Git: daily/, release/ (access, cutover, trials and submission records), eval/
```

<a id="request-pipeline"></a>
### 2.3 Request pipeline (ARCHITECTURE §7.2)

Fastify plugins and hooks run in this order:

1. **Request ID** `req_…`, returned as `x-request-id`, plus the trace ID.
2. **Access check** ([06: access, sessions and scopes](./06-accounts-workspaces-and-access.md#access-sessions-and-scopes)). Routes marked `config.public` are exempt: session, `/api/meta` and the health checks.
3. **Rate limit.**
4. **Body limit:** `bodyLimit: 1_048_576`, otherwise `413 E_PAYLOAD_TOO_LARGE`.
5. **Zod validation** through `fastify-type-provider-zod` (CONTRACTS §4):
   - a body that fails → `422 E_VALIDATION` with JSON-Pointer `details` (`413 E_GRAPH_TOO_LARGE` and `422 E_TEXT_LIMIT` for limits);
   - a query string that fails → `400 E_BAD_REQUEST` with the same `details`;
   - a path parameter that fails → `404 E_NOT_FOUND`, because a malformed ID is an unknown one;
   - a body that is not `application/json` → `400 E_BAD_REQUEST` (the `text/plain` parser is removed).
6. **Handler.**
7. **Error mapper:** a typed `AppError(code, status, details)` → the envelope; anything else → `500 E_INTERNAL` with no internals in the body.
8. **Log line** (pino) with `reqId`, `traceId`, `projectId`, `jobId`, status and duration.

Set `trustProxy: true` only when `APP_ENV` is `preview` or `crest`, where Caddy is the only ingress, so rate limits see the client IP. A host with no proxy in front sets `TRUST_PROXY=false`, so a forged `X-Forwarded-For` cannot change the rate-limit key (D-45).

| Limit | Rule | Implementation |
|---|---|---|
| Login | 5 failed sign-ins per IP or per email (originally `POST /api/session`, per IP) per 10 minutes → `429 E_RATE_LIMITED` with `Retry-After` | Custom failure counter in `backend/src/core/security/rate-limit.ts` (successes don't count); `RATE_LIMIT_LOGIN_FAILURES` |
| AI job creation | 10 per 10 minutes per session **and** per IP (ARCHITECTURE §12.1) | Custom sliding window keyed `s:<sid>` and `ip:<addr>`; both must pass; `RATE_LIMIT_AI_JOBS` |
| General API | 300 requests per minute per session, excluding event streams and health checks | `@fastify/rate-limit` keyed by `sid`; `RATE_LIMIT_API_PER_MIN` |
| Concurrency | At most 2 AI jobs and 4 `alternatives` jobs running per process (ARCHITECTURE §7.4) | Worker concurrency of the two queues ([08: job system](./08-jobs-events-and-tracing.md#job-system)) |

In-memory counters are fine because one process serves the API (`ROLE=all`). If the API role is ever replicated, the limits become per instance; that is a documented limitation (the extended release moves them into PostgreSQL-backed admission, [OPS-02](#ops-02)).

**Security headers**, set in an `onSend` hook for every SPA response:

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
```

Also send `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Strict-Transport-Security: max-age=31536000` except when `APP_ENV=local`.

- **Styles allow `'unsafe-inline'`** because Radix scroll-locking injects a style element and React Flow positions nodes with inline styles. html-to-image needs `data:` and `blob:` images.
- **Scripts stay `'self'` only**, as ARCHITECTURE §12.1 requires.
- **Verification:** the end-to-end suite fails on any CSP violation in the console.
- **Swagger UI** at `/docs` exists in local and preview only, is excluded from this hook, and uses the plugin's own static CSP.

<a id="compute-pool-and-bundles"></a>
### 2.4 Compute pool and bundles (ARCHITECTURE §7.5, §7.7)

- **Pool size.** Piscina with `maxThreads = COMPUTE_THREADS`, default `max(2, os.availableParallelism() − 1)`.
- **Loading.** Each thread loads the bundles once from the committed data built into the server (`@systemcraft/catalog/data` is imported statically), and verifies them against the manifest passed in `workerData`. Tasks receive only inputs, never bundles.
- **Tasks and time limits.** Each limit starts when the task begins on its thread, with the bundles loaded; waiting for a thread is limited to 15 s on its own, and one thread stays ready (errata 2026-12-27). `evaluate` 2 s, `sizeAll` 5 s, `scenarioSet` 5 s, `enumerate` bounded by the job deadline (candidate events stream over a transferred `MessagePort`).
- **Timeouts** use an `AbortSignal` passed to `pool.run`; an aborted task's thread is replaced.
- **Development.** Workers load through the same `tsx` loader (`execArgv: ['--import', <tsx resolved from backend>]`, so any working directory works); the image uses compiled `dist/core/compute/worker.js`.
- **Startup.** `backend/src/core/config/bundles.ts` reads `bundles.manifest.json`, recomputes each digest with the catalog's `loadBundles`, and exits with code 1 on any mismatch or missing bundle (`E_BUNDLE_MISSING`). It takes `palettePrices` from `loadBundles` (CONTRACTS §3.2, §5.3 `PalettePrice`) and exposes versions and digests at `/api/meta`.
- **Shutdown.** The pool is drained (running tasks finish or hit their time limit) and destroyed during graceful shutdown ([PLT-11](#plt-11)).

<a id="configuration-and-startup-rules"></a>
### 2.5 Configuration and startup rules (ARCHITECTURE §4.7)

`backend/src/core/config/env.ts` parses the variables in [REPO-AND-STANDARDS](../REPO-AND-STANDARDS.md) §5 with Zod and enforces these rules before anything listens. A violation prints the rule and exits with code 1. Values are never printed.

"AI provider variables" means `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE` and `LLM_TOKEN_PARAM`. They replace the old split variables (`LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES`, `MODEL_ROUTES`), so pointing the app at the Crest gateway or at a developer's own OpenAI key is the same code path with different values (UR-1).

| `APP_ENV` | `LLM_TRANSPORT` | AI provider variables | `JUDGE_ACCESS_CODE` | `LLM_BUDGET_USD` |
|---|---|---|---|---|
| `local` | `fixture`, or `direct` with a developer's **own** OpenAI-compatible key (`aiMode: "live"`) | With `fixture`: must be absent. With `direct`: `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL_ROUTES` required; `LLM_CA_BUNDLE` and `LLM_TOKEN_PARAM` optional (for example a corporate root CA and `max_completion_tokens` for OpenAI); `LLM_API_KEY_DEMO` must be absent. The team's Crest key is never used locally (see [proposal P-6](#proposals-for-review)) | Must be absent | Exactly `10` if set |
| `preview` | `fixture` only | All must be absent: the preview holds no key and no route to any provider | Must be absent | Exactly `10` if set |
| `crest` | `direct` only | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES` and `LLM_CA_BUNDLE` required, and every CA file must be readable; `LLM_TOKEN_PARAM` optional (default `max_tokens`, as the SOP requires); `LLM_API_KEY_DEMO` optional | Required | Required, exactly `10` |
| `spike` | — | — | — | — (the server refuses to start: the probe is a separate process, `tools/probe`) |

- **Provider-neutral requests.** Every provider gets the same request path: chat completions only (`POST <origin>/v1/chat/completions`), with no provider-specific features. `GET <origin>/v1/models` is the free connection check (no tokens). When the LiteLLM cost header (`x-litellm-response-cost`) is absent, for example on OpenAI direct, cost is settled from reported usage × the configured rate. The client itself is specified in [09](./09-ai-gateway-and-providers.md#llm-client-specification).
- **Other checks.** `ROLE ∈ {all, api, worker}`. `SESSION_SECRET` must decode to 32 bytes. `APP_ACCESS_CODE` must be 8–128 characters; use ≥ 20 random characters on preview and T1. `DATABASE_URL` must be reachable. `HOST_ID`, if set, must be a slug; it defaults to the hostname and forms the lease owner with a per-boot random ID ([08: job system](./08-jobs-events-and-tracing.md#job-system)). `LLM_BASE_URL` must be an HTTPS origin with no path, trailing slash or `/v1`; the SDK appends `/v1` once.
- **CA bundle.** The direct transport builds its TLS trust as Node's default roots (`tls.rootCertificates`) **plus** every file in `LLM_CA_BUNDLE`. Passing `ca` alone would replace the trust store and break public hosts, so the two are always combined. Setting `NODE_EXTRA_CA_CERTS` at process start is an equivalent alternative (Node reads it only at start, so a change needs a recreated container). TLS verification is never disabled.
- **Keys never leave the server.** No AI provider variable reaches the browser, `/api/meta`, logs or traces; pino redacts them.
- **Migrations** run only as an explicit step, `node dist/core/migrate.js` (`pnpm db:migrate` locally). The server never migrates on start. `/readyz` reports `migrations pending` with a `503`, or `migrations drifted` when an applied migration's committed file has changed or gone.
- **Readiness on `crest`.** `/readyz` also reports `ledgerOpening` and stays `503` until the opening row exists. It never depends on the gateway: if model discovery fails, the server stays ready with `routesVerified: false` (`null` only in simulated mode), and only AI jobs are blocked ([09: client specification](./09-ai-gateway-and-providers.md#llm-client-specification)). Caddy starts only after `/readyz` is green ([PLT-10](#plt-10)).
- **Readiness while stopping.** After `SIGTERM`, `/readyz` returns `503` with `shutting down` ([PLT-11](#plt-11)).
- **`--check-config`.** `node dist/main.js --check-config` validates the environment, the bundles and `rates.json` (printing each routed model's bound source: `billing_bound`, `hard_caps` or `none`) and exits without listening. It is cutover step 3 and part of the image smoke test.

<a id="environments-and-deployment"></a>
### 2.6 Environments, image and Compose files

One image (`infra/Dockerfile`) runs everywhere; only the env files and the Compose overlay differ (UR-2).

> **As built** ([3.5](#build-status)): the preview runs on the company VM beside T1 (D8), both use one `infra/Caddyfile` (D6) over plain HTTP inside the VPN for now (D7), and `scripts/vm.sh` runs every host command below (D12).

| Environment | `APP_ENV` / AI | Compose files | Ingress | Data |
|---|---|---|---|---|
| Local | `local`, `fixture` (or `direct` with the developer's own key) | `docker-compose.yml` + `docker-compose.dev.yml` | none; `127.0.0.1:3000` (profile `app`) and Vite on 5173 | local PostgreSQL, synthetic projects |
| Preview | `preview`, `fixture` only, "Simulated AI" label | `docker-compose.yml` + `docker-compose.preview.yml`, project `systemcraft-preview` | Caddy on port 8080 (`HTTP_PORT`), plain HTTP inside the VPN | its own database, synthetic data only |
| Crest VM (T1) | `crest`, `direct` | `docker-compose.yml` + `docker-compose.t1.yml`, project `systemcraft` | Caddy on port 80; the organiser-approved certificate through `CADDY_TLS` once approved | private PostgreSQL with a named volume |

**Image** (`infra/Dockerfile`, multi-stage, [REPO §10](../REPO-AND-STANDARDS.md#10-docker-compose-and-caddy)):

- `deps`: install the pinned pnpm (`npm install -g pnpm@<pinned>`), copy the lockfile and manifests, `pnpm fetch`;
- `build`: `pnpm install --offline --frozen-lockfile`, `turbo run build` for web, server and tools, plus the bundle-manifest check;
- `runtime`: Node LTS slim **pinned by digest**, non-root `node` user, only `backend/dist`, `frontend/dist` as static files, data bundles and production dependencies; `HEALTHCHECK` on `/healthz` (`node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"`); `CMD ["node", "dist/main.js"]`.
- The Node major in the image matches `.nvmrc` (Node 26). The `openai` SDK major is chosen with it in mind: `openai@7` needs Node ≥ 22, `openai@6` also runs on Node 20 (proven by the team's proof of concept).

**Compose files:**

| File | Services and differences |
|---|---|
| `infra/docker-compose.yml` (base) | `db` (`postgres:16`, `pg_isready` health check, named volume, `database/init/` mounted as `/docker-entrypoint-initdb.d` to create role `systemcraft` NOSUPERUSER NOCREATEDB NOCREATEROLE owning database `systemcraft`), `migrate` (one-off `node dist/core/migrate.js`), `app` (`ROLE=all`); internal network; **no published ports** |
| `infra/docker-compose.dev.yml` | Publishes `db` on `127.0.0.1:5432` and `app` on `127.0.0.1:3000`; builds the image locally; `app` and `migrate` under profile `app` |
| `infra/docker-compose.preview.yml` | `app` and `migrate` use `${IMAGE:?}`; `env_file: ${ENV_DIR}/app.env`; adds `caddy` (`caddy:2` pinned by digest, `${HTTP_PORT}:80`, `infra/Caddyfile`, `caddy_data` volume, `SITE_ADDRESS` passed in `environment`); the database on an internal network only; `restart: unless-stopped` |
| `infra/docker-compose.t1.yml` | As preview, plus: ports 80 and 443, `CADDY_TLS` and `${ENV_DIR}/certs` mounted read-only; the CA bundle mounted read-only at `/run/secrets/gateway-ca.pem`; `extra_hosts` rendered from `GATEWAY_HOSTNAME` and `GATEWAY_IP`; `restart: unless-stopped` and health checks on every long-running service ([sketch below](#set-up-the-crest-vm)) |

- **Interpolation.** Compose interpolates `${…}` only from the file passed with `--env-file`, so every host command runs as `docker compose --env-file /srv/systemcraft/<env>/compose.env -f … -f …` (`vm.sh` does this). `infra/compose.env.example` lists the keys with placeholders only. `docker compose … config` must show the interpolated values before any deploy.
- **Caddy** reads `{$SITE_ADDRESS}` from its **runtime environment**, so the caddy service passes it explicitly.
- **Environment changes** need a recreated container (`up -d --force-recreate`), because `docker compose restart` does not reread environment variables.

```caddyfile
# infra/Caddyfile (preview and T1; CADDY_TLS is empty for plain HTTP)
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

On T1, once the organisers approve a host name and certificate, `compose.env` sets `SITE_ADDRESS=<host>` and `CADDY_TLS=tls /certs/<cert-file> /certs/<key-file>`; until then `SITE_ADDRESS=:80` and `CADDY_TLS` stays empty (Caddy rejects `tls` on a bare port). Server-sent events are never compressed or buffered.

<a id="set-up-the-crest-vm"></a>
### 2.7 Set up the Crest VM

This is the runbook for the Crest VM (T1). It uses placeholders only: the real gateway host name, IP, key and CA file come from the organisers' private invitation and live only on the host and in the team password manager. The ordered first promotion is [PLT-10](#plt-10); this section is the reusable setup and day-two procedure behind it.

**Host layout** (owned by the deploy user; created by `scripts/vm.sh <env> init`, [3.5](#build-status) D10):

```text
/srv/systemcraft/                 mode 700
  src/                            the source: an unpacked zip (scripts/make-zip.sh) or a git checkout; replaced
                                  on every zip deploy, so nothing else lives in it
  images.log                      every image built and smoke-tested: tag, image ID, ref, time
  preview/                        mode 700  the preview project (systemcraft-preview, port 8080)
    compose.env                   mode 600  IMAGE, PREVIOUS_IMAGE, ENV_DIR, HTTP_PORT, SITE_ADDRESS,
                                            POSTGRES_PASSWORD, SYSTEMCRAFT_DB_PASSWORD
    app.env                       mode 600  APP_ENV=preview, LLM_TRANSPORT=fixture, APP_ACCESS_CODE,
                                            SESSION_SECRET, HOST_ID (no LLM_* and no DATABASE_URL, D11)
    infra/, database/init/                  copies of the committed files, refreshed on every deploy
    backups/                      mode 700  dumps, mode 600
  t1/                             mode 700  the T1 project (systemcraft, port 80)
    compose.env                   mode 600  as preview, plus GATEWAY_HOSTNAME, GATEWAY_IP, optional
                                            HTTPS_PORT and CADDY_TLS
    app.env                       mode 600  APP_ENV=crest, LLM_TRANSPORT=direct, the LLM_* set, access codes,
                                            SESSION_SECRET, LLM_BUDGET_USD=10, HOST_ID
    infra/, database/init/, backups/
    secrets/gateway-ca.pem        mode 644  the organiser's CDSYS-CA-bundle.crt (a public certificate, but never committed)
    certs/                        mode 700  the approved TLS certificate and key (key mode 600)
```

**T1 overlay sketch** (the original design; the committed `infra/docker-compose.t1.yml` uses `${ENV_DIR}` instead of `/srv/systemcraft` and the shared `./Caddyfile`; placeholders, committed without any real value):

```yaml
services:
  db:
    restart: unless-stopped                      # health check pg_isready comes from the base file
  migrate:
    image: ${IMAGE:?}
    env_file: /srv/systemcraft/app.env
    restart: "no"                                # one-off; success = exit code 0
    depends_on: { db: { condition: service_healthy } }
  app:
    image: ${IMAGE:?}
    env_file: /srv/systemcraft/app.env
    restart: unless-stopped
    stop_grace_period: 20s                       # > SHUTDOWN_GRACE_MS + 5 s
    depends_on:
      db: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
    extra_hosts:
      - "${GATEWAY_HOSTNAME:?}:${GATEWAY_IP:?}"  # from compose.env, never committed
    volumes:
      - /srv/systemcraft/secrets/gateway-ca.pem:/run/secrets/gateway-ca.pem:ro
    healthcheck:                                 # readiness, so caddy waits for /readyz
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 10s
      timeout: 3s
      retries: 6
      start_period: 20s
  caddy:
    image: caddy:2@sha256:<pinned digest>
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    environment: { SITE_ADDRESS: "${SITE_ADDRESS:?}" }
    volumes:
      - ./Caddyfile.t1:/etc/caddy/Caddyfile:ro
      - /srv/systemcraft/certs:/certs:ro
      - caddy_data:/data
    depends_on: { app: { condition: service_healthy } }
    healthcheck:
      test: ["CMD", "wget", "-q", "--spider", "http://127.0.0.1:2019/config/"]
      interval: 30s
      timeout: 3s
      retries: 3
```

`app.env` sets `LLM_CA_BUNDLE=/run/secrets/gateway-ca.pem`. The `${VAR:?}` form makes Compose fail fast when a value is missing. Because `app`'s Compose health check uses `/readyz`, Caddy (and so all traffic) starts only once the database, migrations, bundles and ledger opening are ready; the image's own `HEALTHCHECK` stays on `/healthz` for liveness.

**Steps.** `scripts/vm.sh` runs them: `t1 init` (steps 2–3, secrets generated), `t1 promote` (steps 4–6 and 8 with the image tested on the preview), `t1 status` (step 7's checks), `t1 backup` and `t1 rollback`. The manual form, for the first promotion ([PLT-10](#plt-10)) and for troubleshooting, uses `DC`:

```bash
E=/srv/systemcraft/t1
DC="docker compose -p systemcraft --env-file $E/compose.env -f $E/infra/docker-compose.yml -f $E/infra/docker-compose.t1.yml"
```

1. **Prerequisites.**
   - Crest VPN access for every team member who deploys, and an interactive login to the VM recorded.
   - Docker Engine with the Compose v2 and Buildx plugins on the VM, and the deploy user in the `docker` group ([setup guide §6.4](../../SETUP-GUIDE.md#64-t1-the-crest-deployment)); record `docker version` and `docker compose version` in `T1-CUTOVER.md`.
   - The source on the VM: an unpacked `scripts/make-zip.sh` zip (the VM cannot reach GitHub, D17) or a git checkout, and outbound access to `registry.npmjs.org` and Docker Hub for the build.
   - The organisers' approved TLS ingress (host name and certificate, or an approved alternative) and judge route.
   - From the private invitation: the gateway origin, the host mapping, the team key, the model prefix and the CA bundle `CDSYS-CA-bundle.crt` (not the old server certificate).
2. **Create the host layout** above (`mkdir -p`, `chmod 700`), copy the committed `infra/` files, and place the CA bundle at `secrets/gateway-ca.pem` and the TLS files in `certs/`.
3. **Write the env files** from `infra/compose.env.example` and the REPO §5 matrix, in an editor (never with `echo`, so nothing reaches shell history), then `chmod 600 compose.env app.env`. Use fresh values: new T1-only `APP_ACCESS_CODE` and `JUDGE_ACCESS_CODE` (≥ 20 random characters each), `SESSION_SECRET` from `openssl rand -base64 32`, new database passwords; `DATABASE_URL=postgres://systemcraft:<SYSTEMCRAFT_DB_PASSWORD>@db:5432/systemcraft`.
4. **Load the image.** From a registry (`docker pull`) or a `docker save` tarball through an approved channel (`docker load -i images/systemcraft-<tag>.tar`). Check `docker image inspect --format '{{.Id}}' <IMAGE>` equals the ID recorded in `RC-1.md`.
5. **Validate before starting.**
   - `$DC config` shows the interpolated `SITE_ADDRESS`, `IMAGE` and `extra_hosts` (review it on screen; never paste it anywhere).
   - `$DC run --rm app node dist/main.js --check-config` passes and prints each routed model's bound source.
   - `$DC run --rm app getent hosts "$GATEWAY_HOSTNAME"` (with the value read from `compose.env`) resolves to the mapped IP inside the container.
6. **First start.**
   - `$DC up -d db`, then `$DC run --rm migrate` on the empty database.
   - The one idempotent ledger opening ([PLT-10](#plt-10) step 5).
   - `$DC up -d`: Compose re-runs `migrate` (a no-op), starts `app`, waits for it to be healthy, then starts `caddy`.
7. **Verify.**
   - `$DC ps`: `db`, `app` and `caddy` are `healthy`; `migrate` exited 0.
   - From a team machine over the VPN: `curl -fsS https://<t1-host>/readyz` is ready, and `curl -fsS https://<t1-host>/api/meta` shows the release versions, `aiMode: "live"` and `routesVerified: true` (the server checked every routed model against `GET /v1/models`, which costs nothing).
   - Install the nightly backup in the deploy user's crontab (`30 2 * * * /srv/systemcraft/src/scripts/vm.sh t1 backup`): `infra/backup.sh` (`pg_dump -Fc` from the `db` container, checked with `pg_restore --list`, into `BACKUP_DIR`, files `chmod 600`, kept `BACKUP_RETENTION_DAYS`); run it once by hand and check the file.
   - `sudo reboot` (if allowed) and confirm every service comes back on its own (`unless-stopped`).
8. **Update to a new image.**
   - Load and verify the new image as in step 4; keep the previous image (do not prune it).
   - `./infra/backup.sh` before any migration.
   - Set `IMAGE=<new tag>` in `compose.env`, run `--check-config` with it, then `$DC up -d`. Compose runs the migrations and replaces `app`; Caddy keeps serving and reconnects when the new `app` is healthy. The old `app` gets `SIGTERM` and drains in-flight requests ([PLT-11](#plt-11)).
   - Re-run step 7's checks.
9. **Roll back.**
   - If the new release applied no migration: set `IMAGE=<previous tag>` and `$DC up -d app`.
   - If it applied a migration the previous image cannot read (core migrations are forward-only): `$DC stop app caddy`, restore the pre-update dump (`pg_restore --clean` through `$DC exec -T db`), set the previous `IMAGE`, `$DC up -d`. The extended release removes this case with expand-then-contract migrations ([OPS-06](#ops-06)).
   - Record what happened in `T1-CUTOVER.md`. If live AI is affected, live qualification is **blocked**, never passed.

| Symptom | Next check |
|---|---|
| `app` never becomes healthy | `$DC logs app` for the failed startup rule; `/readyz` reason (`migrations pending`, `ledgerOpening`) |
| DNS, connection or TLS error to the gateway | VPN on the VM, `GATEWAY_HOSTNAME` / `GATEWAY_IP`, resolution inside the container, the CA mount, then `up -d --force-recreate app` |
| `401`/`403` or a missing model | `routesVerified: false`; confirm the key's access and the exact model names privately; the route stays blocked, never silently rerouted |
| Compose complains about a missing variable | The `${VAR:?}` guard named it; fix `compose.env` |

<a id="operations-design"></a>
### 2.8 Operations design (extended release)

The modular monolith and the PostgreSQL queue stay; no new infrastructure is added (D-42, D-43).

| Component | Responsibility |
|---|---|
| Worker role | `ROLE=worker` runs the dispatcher, the job handlers and the system queues; `ROLE=api` serves HTTP and WebSocket; `ROLE=all` runs both. CPU-heavy steps run on the worker's Piscina threads. A heartbeat row every 15 s; a heartbeat older than 45 s (three missed beats) marks the worker missing: its `/readyz` fails, the monitor shows it and an alert fires. Lease expiry, not the heartbeat, decides when its jobs are re-queued (leases 60 s, renewed every 20 s; boot reclaim at once). A worker serves only `/healthz` and `/readyz`, on the internal network. On `SIGTERM`: stop claiming, finish or checkpoint within 30 s, release leases |
| Job classes | `interactive` (draft, advise, report, architect, alternatives, approaches), `follow-up` (review), `batch` (purges and maintenance). Defaults per process: 2 interactive LLM jobs, 4 search jobs, 1 batch job, multiplied by `WORKER_CONCURRENCY` |
| Admission control | In the same transaction as the job insert, under advisory locks per user and per workspace: active jobs per user (`jobs.created_by`) and per workspace, rate limits, usage, the platform-wide queue cap, and the estimated start against `limits.maxQueueWaitSec` ([PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)) |
| Fair dispatcher | Hands work to pg-boss only while each class's **in-flight** count (handed off but unclaimed, plus running) is below that class's capacity. Selects by class (interactive, then follow-up, then batch), then the workspace with the fewest in-flight jobs, then the oldest; jobs with a future `not_before` are skipped (index `jobs_dispatch`). Emits `queue` events with position and ETA |
| Provider limiter | Key-wide rows (model `*`) first, then the model's own rows: slot rows claimed with `SKIP LOCKED` and a lease for concurrency, and a token-bucket row for requests per minute. A provider `429` pauses the model, or the key, until `Retry-After`. The job is deferred: `Running → Queued` with `not_before`, lease released, checkpoints kept, no attempt consumed, its SSE stream kept open with a `queue` event (`provider_wait`), at most 10 minutes in total (`deferred_ms`), then `E_GATEWAY_UNAVAILABLE`. Transport retries stay at 2 with backoff for transient errors (ARCHITECTURE §12.2). The circuit opens after 5 consecutive failures, for 60 s; one probe call closes it. Workspace keys have their own buckets |
| Metrics and monitor | `/metrics` on the internal network only: request rates and latency by route; job queue depth, age and duration by kind and class; limiter waits; circuit state; live-room counts; database pool use. The admin job monitor lists stuck, failed and long-queued jobs and live workers |
| Load tests | k6 scripts (an external tool, not a dependency), scripted Yjs clients, the fixture-latency transport mode; staging seeded with 50 synthetic workspaces |
| Backups and migrations | Nightly encrypted `pg_dump`, copied off the host and kept 14 days; a monthly restore drill script that reports its timings; a CI check that flags destructive SQL (`DROP`, `ALTER … TYPE`, `SET NOT NULL` without a default) unless it is labelled as a contract step |
| Scanning | Automated dependency update pull requests, image scanning in CI, high and critical findings block release tags (M-10) |

**Admission limits** ([PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)):

| Limit | Default | Exceeded → |
|---|---|---|
| Active (queued + running) AI jobs per user | 2 | `429 E_QUEUE_FULL` with `Retry-After` |
| Active AI jobs per workspace | 6 | `429 E_QUEUE_FULL` |
| AI jobs per user per 10 minutes; per workspace per 10 minutes | 10; 30 | `429 E_RATE_LIMITED` |
| Daily usage (AI jobs, approach sets, LLM spend) per workspace | PLATFORM §13.4 | `429 E_USAGE_LIMIT` |
| Queued AI jobs, platform-wide | 200 | `503 E_BUSY` with `Retry-After` |
| Estimated start of a new interactive job | `limits.maxQueueWaitSec` (300 s) | `503 E_BUSY` with `Retry-After` |

**Data.** `jobs.workspace_id`, `jobs.created_by` and `jobs.retry_of`, the `jobs_dispatch` index, `worker_heartbeats`, `provider_slots` and `provider_buckets`. The last three are operational state outside RLS; they hold no tenant content. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** `GET /api/admin/jobs` and `GET /api/admin/workers` ([CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes)); `/metrics` is internal only.

**Access and tenant isolation.**

- Queue fairness and limits are keyed by workspace.
- Queue positions shown to a user count jobs ahead of theirs without revealing other workspaces' jobs.
- Metrics carry no workspace names or content: workspace IDs appear only in admin views.

**Errors and failure handling.**

- Shedding: `429 E_QUEUE_FULL` and `503 E_BUSY`, each with `Retry-After`.
- Lost workers recover through lease expiry and boot reclaim.
- During a provider outage, jobs show as deferred ("waiting for the AI provider") and fail with `E_GATEWAY_UNAVAILABLE` after 10 minutes in total; deterministic features are unaffected.
- A poison job stops at its attempt limit and appears in the monitor; no retry loop.
- PostgreSQL unavailable: the API returns `503`, the browser keeps editing locally, workers pause claiming.

**Topologies** ([PLATFORM §17.1–§17.2](../../PLATFORM-ARCHITECTURE.md#17-deployment-scaling-and-capacity)). Core: Caddy + one app (`ROLE=all`) + PostgreSQL per host. Extended initial: one VM (4 vCPU, 16 GB) with Caddy, one `api`, one `worker`, PostgreSQL 16. Staging: the same with `APP_ENV=preview`, its own database and secrets, the fixture transport with injected latency and synthetic `429`s, 50 synthetic workspaces. Scaled (when M-02 or M-04 is at risk): one `api` (two with the COL-08 relay), 2–4 `worker` containers, PostgreSQL on its own VM or managed. Scale vertically first, then separate workers, then a second API process. Database pools: `api` 15, `worker` 10 each (pg-boss shares the worker pool), one direct connection per process for `LISTEN`; keep the total under `max_connections` (100) minus 10; PgBouncer in transaction mode beyond about 6 processes (RLS uses `SET LOCAL`, which is safe there). Migrations run once per deployment, before the new containers start.

## 3. Implementation plan

### 3.1 How to work in this module

- **Add, don't edit others' files.** A module adds its own route folder, schema file and migration. The only shared lines are one registration line per module in each composition root.
- **One migration per pull request.** Rebase on `main` just before merging. If the migration journal conflicts, regenerate it (`pnpm db:generate`). A migration pull request also updates the CONTRACTS §9 DDL, because contract check 13 compares the two. A new table also raises `TABLE_COUNT` in `database/test/schema-contract.test.ts`.
- **Regenerate generated files in the same pull request.** A route change regenerates `docs/openapi.json` (`pnpm openapi:gen`); CI fails on drift.
- **No feature flags to switch modules on.** A feature becomes reachable only in the slice that adds its entry point, so `main` is always deployable.
- **Never commit a real value.** Compose files, `compose.env.example` and `.env.example` hold placeholders only; the gateway host mapping is an env value, never a committed line.
- **Extended mechanisms ship behind their limit settings.** Admission, fair dispatch and the limiter each start with values that reproduce today's behaviour, so they can merge before the load tests tune them.
- **Load tests use the fixture transport** with injected latency and synthetic `429`s. They spend nothing and need no gateway.
- **Scanning and backups are CI and infrastructure work.** They change no product behaviour.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Repository, module seams and CI** | A clean clone builds, tests and lints; every module has its own folders; contracts are frozen | [PLT-01](#plt-01), [PLT-08](#plt-08), [PLT-02](#plt-02), [PLT-03](#plt-03) | A pull request with a layer violation, a failing test or stale generated files cannot merge |
| **2 · Server and database kernel** | The server starts safely, migrates, serves the core routes and stops safely | [PLT-04](#plt-04), [PLT-05](#plt-05), [PLT-11](#plt-11), [PLT-13](#plt-13) | Login, projects, saves and engine runs work against a real database; `SIGTERM` drains in-flight requests |
| **3 · Preview and external access** | The team has a protected preview, and access to Crest is requested | [PLT-06](#plt-06), [PLT-07](#plt-07) | A merge to `main` is live on the preview within 10 minutes |
| **4 · Crest VM and release** | The tested image runs on the Crest VM (T1) for the judges | [PLT-12](#plt-12), [PLT-14](#plt-14), [PLT-09](#plt-09), [PLT-10](#plt-10) | T1 is ready, engine results match the preview, and the judge route works |
| **5 · Worker role and fair dispatch (extended)** | Searches no longer affect API latency, and no workspace starves | [OPS-01](#ops-01), [OPS-02](#ops-02) | API and worker processes share one database; dispatcher property tests pass |
| **6 · Shared provider limiter (extended)** | Gateway calls stay within limits whatever the number of workers | [OPS-03](#ops-03) | Two processes never exceed the shared concurrency |
| **7 · Observability and capacity (extended)** | Operators see queue health; capacity is measured | [OPS-04](#ops-04), [OPS-05](#ops-05) | The capacity report states each M-target at 1.5× the assumed peak |
| **8 · Data safety and supply chain (extended)** | Recoverable and scanned releases | [OPS-06](#ops-06), [OPS-07](#ops-07) | M-09 and M-10 are required checks |
| **9 · Horizontal API (later, beyond the extended release)** | More than one API process | [OPS-08](#ops-08) | Caddy balances across API processes with the collaboration relay on |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [PLT-01](#plt-01) | Monorepo scaffold | 1 | PLT-FR-01 |
| [PLT-08](#plt-08) | Module seams: folders, composition roots, schema files and migration order | 1 | PLT-FR-02 |
| [PLT-02](#plt-02) | `core/domain` contracts and freeze | 1 | PLT-FR-03 |
| [PLT-03](#plt-03) | CI pipeline | 1 | PLT-FR-04 |
| [PLT-04](#plt-04) | Database, Drizzle, migrations and local Compose | 2 | PLT-FR-05, PLT-FR-12 |
| [PLT-05](#plt-05) | Fastify skeleton and core routes | 2 | PLT-FR-06–PLT-FR-11, PLT-FR-18, PLT-FR-19 |
| [PLT-11](#plt-11) | Graceful shutdown | 2 | PLT-FR-17 |
| [PLT-13](#plt-13) | One-command local setup, embedded database and `pnpm doctor` | 2 | PLT-FR-20, PLT-FR-21, PLT-FR-22, PLT-FR-24 |
| [PLT-06](#plt-06) | Protected preview deployment | 3 | PLT-FR-12 |
| [PLT-07](#plt-07) | Access requests and bundle manifest | 3 | PLT-FR-13 |
| [PLT-12](#plt-12) | Crest VM Compose stack and runbook | 4 | PLT-FR-16 |
| [PLT-14](#plt-14) | `scripts/vm.sh` for the Crest VM | 4 | PLT-FR-23 |
| [PLT-09](#plt-09) | Release candidate, T1 pre-staging and readiness checklist | 4 | PLT-FR-14 |
| [PLT-10](#plt-10) | Promotion to T1 | 4 | PLT-FR-15 |
| [OPS-01](#ops-01) | Worker role, job classes and graceful shutdown | 5 | OPS-FR-01–OPS-FR-04 |
| [OPS-02](#ops-02) | Fair dispatch and admission control | 5 | OPS-FR-05–OPS-FR-08 |
| [OPS-03](#ops-03) | Shared provider limiter and circuit breaker | 6 | OPS-FR-09–OPS-FR-11 |
| [OPS-04](#ops-04) | Metrics, job monitor and alerts | 7 | OPS-FR-12–OPS-FR-14 |
| [OPS-05](#ops-05) | Load-test suite and capacity report | 7 | OPS-FR-15 |
| [OPS-06](#ops-06) | Backups, restore drill and migration safety | 8 | OPS-FR-16, OPS-FR-17 |
| [OPS-07](#ops-07) | Dependency and image scanning | 8 | OPS-FR-18 |
| [OPS-08](#ops-08) | A second API process and a connection pooler | 9 | OPS-FR-19 |

### 3.4 Slices

<a id="plt-01"></a>
#### PLT-01 · Monorepo scaffold

*Increment 1 · implements PLT-FR-01*

> **Status: built.** CODEOWNERS still has placeholders.

- **Goal.** Everyone can clone, install, build and test the same tree, and the layer rules are enforced from the first commit.
- **Needs.** Nothing.
- **Build.** The tree in [REPO-AND-STANDARDS](../REPO-AND-STANDARDS.md) §1:
  - every package with `src/index.ts` exporting `VERSION`;
  - root `package.json` with the exact pnpm pin in `packageManager` and `engines`; `pnpm-workspace.yaml`, `turbo.json`, strict `tsconfig.base.json`;
  - ESLint flat config with the restricted-globals rule for deterministic packages, Prettier, Vitest workspace, and `.dependency-cruiser.cjs` encoding the ARCHITECTURE §4.4 layer table;
  - `.nvmrc`, `.env.example` (placeholders only, including the `LLM_*` set), `CODEOWNERS` and the pull request template.
- **Rules.**
  - Keep the root `README.md`, `AGENTS.md`, `.gitignore` and `docs/`.
  - Exclude `.env`, `evidence/`, dumps and local credentials from Git and from the Docker build context.
  - Replace the planned commands in `AGENTS.md` with the real scripts and pinned Node and pnpm versions.
  - Corepack is not assumed (Node 25 and later no longer bundle it): local, CI and Docker all install the pinned pnpm explicitly.
- **Tests.**
  - A scratch commit importing `openai` in `core/engine` fails `pnpm lint:layers`.
  - `Math.random()` in `core/engine` fails `pnpm lint`.
- **Done when.** On a clean clone, `npm install -g pnpm@<pinned> && pnpm install --frozen-lockfile && pnpm build && pnpm test && pnpm lint` passes in under 3 minutes.

<a id="plt-08"></a>
#### PLT-08 · Module seams: folders, composition roots, schema files and migration order

*Increment 1 · implements PLT-FR-02*

> **Status: built.** Composition roots, `#core/*` and `#modules/*` subpath imports, and the layer tests in `tools/eval/src/repo-rules.test.ts`.

- **Goal.** Every module has its own folders and one registration line per layer, so feature pull requests from different modules never edit the same file.
- **Needs.** [PLT-01](#plt-01) (the layer-first tree).
- **Build.**
  1. **Per-module folders,** created only with their first real file ([REPO §1](../REPO-AND-STANDARDS.md#1-monorepo-layout)):
     - server: `backend/src/modules/<module>/` with `index.ts` (the module's Fastify plugin), `routes/` and services;
     - web: `frontend/src/features/<module>/` with `index.ts` exporting its routes and public components;
     - database: `database/src/schema/<module>.ts`.
  2. **Composition roots,** one line per module:
     - `backend/src/modules/index.ts` registers each module's plugin in [request pipeline](#request-pipeline) order;
     - `frontend/src/app/routes.tsx` composes the route arrays each feature's `index.ts` exports;
     - `database/src/schema/index.ts` re-exports every module's schema file.
  3. **Import aliases.** The `@/` alias (Vite and `tsconfig`) for `frontend/src/`, and the subpath imports `#core/*` and `#modules/*` in `backend/package.json`. Other modules import only a module's `index.ts`, never a file inside its folder.
  4. **Schema files per module.** The CONTRACTS §9 tables live in these files:

     | File | Tables |
     |---|---|
     | `editor.ts` | `projects`, `requirement_revisions`, `graph_versions` |
     | `engine.ts` | `engine_runs` |
     | `scenarios.ts` | `scenario_sets`, `search_records`, `candidate_evals` |
     | `jobs.ts` | `jobs`, `job_events`, `proposals`, `advisor_threads`, `advisor_messages`, `reports`, `trace_spans`, `replay_recordings`, `llm_cache`, `llm_prompts`, `budget_ledger`, `gateway_keys` |
     | `knowledge.ts` | `findings` |

  5. **Configuration.** The workspace list, Vitest projects, layer and boundary rules ([REPO §3](../REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)), ESLint globs, `tsup`, `drizzle-kit`, `vite.config.ts` and `playwright.config.ts` all follow this layout.
  6. **Code owners.** `.github/CODEOWNERS` maps each module's paths ([code paths by module](./README.md#ownership-by-path), [REPO §6](../REPO-AND-STANDARDS.md#6-git-workflow-and-commit-conventions)); its placeholders are replaced before branch protection is enabled.
- **Rules.**
  - Other modules import only a module's `index.ts`; the layer rules enforce it (kernel never imports modules; `shared/` never imports a feature).
  - One migration per pull request in `database/migrations/`. If `database/migrations/meta/_journal.json` conflicts after a rebase, drop the local migration, regenerate it with `pnpm db:generate`, update the CONTRACTS §9 DDL and rerun contract check 13.
- **Tests.**
  - `pnpm build`, `typecheck`, `lint`, `lint:layers` and `test` pass.
  - A layer-rule test proves that `backend/src/core/` cannot import `backend/src/modules/`, a module cannot import another module's internal file, and `frontend/src/shared/` cannot import a feature.
- **Done when.** A scratch route and a scratch screen, added to prove the seams, each touch only their module's folder and one registration line.

<a id="plt-02"></a>
#### PLT-02 · `core/domain` contracts and freeze

*Increment 1 · implements PLT-FR-03*

> **Status: skeleton built** ([3.5](#build-status) D2). Each module adds its CONTRACTS §3 section; `contracts-v1` is not tagged yet.

- **Goal.** Every cross-module data shape exists as a Zod schema with types, so modules can build against each other before either is finished.
- **Needs.** [CONTRACTS](../CONTRACTS.md) §3–§4.
- **Build.** Transcribe CONTRACTS §3 into `src/schemas/*.ts` with inferred types, plus:
  - the error-code registry (§4) and the typed `AppError` codes;
  - JSON Pointer helpers;
  - text helpers: length in code points (`[...s].length`, so an emoji counts once) and a label sanitiser (NFC, control characters removed, whitespace collapsed);
  - the ID prefixes and pattern (generation lives in `backend`, because it needs `crypto`);
  - the LLM task schemas ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)).
- **Fixtures** in `core/domain/fixtures/`: the I1 document, the I1 engine result and scenario fixtures (built by hand from ARCHITECTURE §8.12, see [ENG-02](./03-calculation-engine.md#eng-02)), and sample job outputs.
- **Review.** Check each section against the module that consumes it: §3.1–§3.5 against the engine, scenarios and optimizer; §3.6–§3.8 and the LLM schemas against the AI modules; the §5 response shapes against the frontend. Merge and tag `contracts-v1`, version `1.0.0`.
- **Toolchain decision (at the freeze).**
  - Preferred: Zod 4 with its native `z.toJSONSchema()` (the `zod-to-json-schema` package is deprecated).
  - Fallback: if Zod 4 is not chosen at the freeze, pin Zod 3 with `zod-to-json-schema` (ARCHITECTURE §4.9) and verify both.
  - Either way, pin the `fastify-type-provider-zod` version its compatibility matrix lists for the chosen Zod major.
- **Tests.**
  - Every fixture parses.
  - `tsc --noEmit` passes with no `any` in exported types.
  - The converter compiles every task schema, including the nested union `AdvisorPlan`, and the property-name denylist check passes (CONTRACTS §10 check 9).
  - A 61-code-point label containing an emoji is rejected with `E_TEXT_LIMIT`; exactly 60 is accepted.
- **Done when.** `contracts-v1` is tagged and every section has been reviewed.

<a id="plt-03"></a>
#### PLT-03 · CI pipeline

*Increment 1 · implements PLT-FR-04*

> **Status: built, not yet run on GitHub.** `.github/workflows/ci.yml` wraps `pnpm ci:checks`, `pnpm ci:audit` and `infra/smoke.sh`; `.github/workflows/setup.yml` runs setup, doctor, the dev server and the health check on macOS, Ubuntu and Windows. The eval-suite jobs and the preview deploy are not built ([3.5](#build-status) D8).

- **Goal.** No broken code can reach `main`.
- **Needs.** [PLT-01](#plt-01).
- **Build.** `.github/workflows/ci.yml` on pull requests and `main`, stages as in [REPO-AND-STANDARDS](../REPO-AND-STANDARDS.md) §8:
  1. Install the pinned pnpm, then install with the frozen lockfile (cached pnpm store and Turborepo cache).
  2. Lint and Prettier check.
  3. Type-check.
  4. Layer rules.
  5. Unit tests, with a `postgres:16` service container for server tests.
  6. The eval suites in the CI table (REPO §8). Each suite is switched on when its producer delivers; until then it runs against committed fixtures and route contracts and reports which.
  7. The contracts job (CONTRACTS §10).
  8. `pnpm audit --prod --audit-level high`: reported on pull requests, blocking on release tags.
  9. **Image smoke test** (`infra/smoke.sh`, on `main` and release tags). Build the image, `docker save` and `docker load` it (to test the packaging round trip), then from the runtime image:
     - `node dist/main.js --check-config` with a preview-shaped environment;
     - `node dist/core/migrate.js` against a fresh PostgreSQL;
     - start the app and check `/healthz` and `/readyz`;
     - fetch the static `index.html`;
     - one engine run through the API (this exercises a worker thread);
     - one fixture job through to `done` (switched on when the job runner exists);
     - each command-line entry point (`ledger-opening --help`, `migrate`, `--check-config`);
     - send `SIGTERM` and check the container exits 0 within `SHUTDOWN_GRACE_MS` (switched on with [PLT-11](#plt-11)).
- **Also.** On `main`, deploy the preview ([PLT-06](#plt-06)). Branch protection: required checks, one approving review, and code-owner review for `core/domain`, `core/engine` and `tools/eval/golden`.
- **Done when.** A clean run finishes in under 10 minutes, with the image job in parallel. A pull request with a layer violation, a failing test or a stale `docs/openapi.json` cannot merge.

<a id="plt-04"></a>
#### PLT-04 · Database, Drizzle, migrations and local Compose

*Increment 2 · implements PLT-FR-05, PLT-FR-12*

> **Status: built.** All 20 tables in `0000_init.sql`, the migrator (advisory lock, drift check, exit codes 0 / 2 pending / 1 drifted), `database/init/`, `withTestDb()` ([3.5](#build-status) D3) and the `db:*` scripts. The Compose part is checked statically only.

- **Goal.** Every developer runs the same PostgreSQL locally, and migrations are safe to run twice.
- **Needs.** [PLT-02](#plt-02), [PLT-08](#plt-08) (the table definitions are in CONTRACTS §9).
- **Build.**
  - All 20 tables in CONTRACTS §9, each in its module's schema file ([PLT-08](#plt-08)), including the jobs outbox and fencing fields, `proposals`, `search_records`, `replay_recordings`, `llm_prompts`, `gateway_keys` and the unique opening index on `budget_ledger`. Add the reference from `jobs` to `proposals` only after both tables exist.
  - `drizzle-kit generate` → `database/migrations/0000_init.sql`, committed.
  - `database/src/migrate.ts`: applies pending migrations under an advisory lock, so two migrators never race.
  - `infra/docker-compose.yml` (no published ports): `db` (`postgres:16` with a `pg_isready` health check and a named volume), a one-off `migrate` service, and `app` ([2.6](#environments-and-deployment)).
  - `infra/docker-compose.dev.yml`: publishes `db` on `127.0.0.1:5432`, and `app` on `127.0.0.1:3000` under profile `app` ([REPO-AND-STANDARDS](../REPO-AND-STANDARDS.md) §10).
  - A `database/init/` script that creates role `systemcraft` (NOSUPERUSER, NOCREATEDB, NOCREATEROLE) owning database `systemcraft`.
  - A test helper `withTestDb()` that creates a fresh schema per test file and drops it afterwards.
- **Rules.**
  - **Before any persistent database has applied `0000_init.sql`,** a schema change regenerates it in place: delete `database/migrations/`, then run `pnpm db:generate --name init`. After that, every change is a new migration (`0001_…`).
  - The migrator stores each applied migration's hash. If a committed file has changed or disappeared, it refuses to run (`migrations drifted`), because an edited migration is never re-applied.
- **Tests.**
  - `pnpm db:up && pnpm db:migrate` creates every table; a second run is a no-op.
  - `/readyz` returns `503` with `migrations pending` on an unmigrated database, and `migrations drifted` after an applied migration was edited.
- **Done when.** Both tests pass locally and in CI.

<a id="plt-05"></a>
#### PLT-05 · Fastify skeleton and core routes

*Increment 2 · implements PLT-FR-06–PLT-FR-11, PLT-FR-18, PLT-FR-19*

> **Status: kernel built** ([3.5](#build-status) D1, D4, D5): configuration and `--check-config`, the request pipeline, error envelope, security headers, rate limits, `/healthz`, `/readyz`, `/api/meta`, the session stand-in, static SPA, OpenAPI (`pnpm openapi:gen`), the Piscina pool with a `ping` task and the bundle-manifest stub. The routes of §5.3–§5.6 belong to their modules.

- **Goal.** The server starts only with a valid configuration and serves the first end-to-end routes: login, catalog, projects, versions and engine runs.
- **Needs.** [PLT-02](#plt-02), [PLT-04](#plt-04); the engine's `evaluate` task (stub bundles until the catalog exists).
- **Build.**
  - **Kernel.** `backend/src/core/http/app.ts` with the [request pipeline](#request-pipeline) order; the [configuration and startup rules](#configuration-and-startup-rules), including the single `LLM_*` provider set and the UR-3 variables of [1.5](#15-configuration); [bundle verification](#compute-pool-and-bundles); the Piscina pool with the `evaluate` task.
  - **Routes** (CONTRACTS §5):
    - §5.1 session and §5.2 health and meta.
    - §5.3 catalog (ETag = SHA-256 of the canonical body, with the derived `selectable` flag), capacity, latency, pricing, reference (assumptions and registries now, the formula list when the engine adds it), cards and `GET /api/preview-bundle`.
    - §5.4 projects: blank, and `sample: "I1"` from `core/domain/fixtures/doc.i1.json`. Other samples return `422 E_VALIDATION` until [ONB-02](./15-onboarding-and-templates.md#onb-02). The list returns only the caller's scope, ordered by `(updatedAt DESC, projectId DESC)` with keyset paging (`cursor`, `limit`, `next`). `PATCH /api/projects/:id` renames. Every save, head move and rename sets `projects.updated_at`.
    - §5.5 versions: the save transaction (three states, `clientRev` echo, `inputOrigins`, preview spans with gap markers), list, get (state resolved through the input hash), diff and head (with the requirement pointer).
    - §5.6 engine runs and derivations.
  - **Tooling.**
    - pino logging with the redaction list in [REPO-AND-STANDARDS](../REPO-AND-STANDARDS.md) §9 (including `LLM_API_KEY`, `LLM_API_KEY_DEMO` and `LLM_BASE_URL`);
    - `@fastify/swagger`, and `pnpm openapi:gen` writing `docs/openapi.json`;
    - static SPA serving: a non-`/api` GET falls back to `index.html`, with the security headers;
    - `core/domain/fixtures/api/*.json`: one sample per response shape for frontend mocks, parsed in the contracts job.
- **Rules.**
  - Each startup rule is a named check; its failure message names the rule and the variable, never the value.
  - The configuration module exposes parsed values; no other code reads `process.env`.
- **Tests** (`app.inject()` against a real database).
  - **Startup:** one test per row of the startup table: preview with any `LLM_*` variable → refuses; `crest` without `JUDGE_ACCESS_CODE`, without `LLM_CA_BUNDLE` or with an unreadable CA file → refuses; `local` with `direct` and the three required `LLM_*` variables → starts with `aiMode: "live"`; `LLM_BASE_URL` ending in `/v1` or `/` → refuses; `LLM_TOKEN_PARAM=foo` → refuses; `LLM_BUDGET_USD=11` → refuses. No test output contains a variable's value.
  - **CA bundle:** the trust list built from `LLM_CA_BUNDLE` contains every entry of `tls.rootCertificates` plus the extra certificates.
  - **Access:** right and wrong access codes; the sixth failed login → `429`; a foreign project → `404`.
  - **Projects:**
    - a rename → `200` with no new version and unchanged hashes;
    - a 61-code-point name → `422 E_TEXT_LIMIT`;
    - renaming a sample or a foreign project → `404`;
    - after a save in project A, A is first in the list;
    - 120 projects page as 50, 50 and 20 in `(updatedAt, projectId)` order with no gaps; a malformed cursor → `400`.
  - **Saves:**
    - a valid save → `201 state: "verified"`, with `clientRev` echoed;
    - a forced evaluation timeout → `201 state: "pending"`; then `POST /api/engine/runs {versionId}` makes `GET /api/versions/:vid` report `verified`, with no second version;
    - a stale parent → `409` with the head;
    - an invalid graph → `201 state: "invalid"` with issues and no run;
    - an explicit run on an invalid graph → `422`.
  - **Limits:** a 1 MB + 1 byte body → `413 E_PAYLOAD_TOO_LARGE`; 101 nodes → `413 E_GRAPH_TOO_LARGE`; a 61-code-point label → `422 E_TEXT_LIMIT`.
  - `previewSpans` with `fromSeq` skipping a batch → a gap span.
  - `/api/meta` never contains a gateway field.
- **Done when.**
  - On the preview, sign-up asks only for email and password (D-46), and after login `/api/meta` shows `aiMode: "simulated"`.
  - Edit → save returns `201` with `versionId`, `state` and `clientRev`; reload restores the graph; a stale parent returns `409 E_STALE_PARENT`.
  - `POST /api/engine/runs` on I1 returns a stored run with PostgreSQL at `rho` 0.8, `health: "warning"`.
  - Save p95 on I1 is under 300 ms locally (50 sequential saves).

<a id="plt-11"></a>
#### PLT-11 · Graceful shutdown

*Increment 2 · implements PLT-FR-17 (Should)*

> **Status: built.** Hooks run in order once; a second signal is ignored; exit `1` names the stuck step. Steps 4 and 5 are hooks that modules 08 and 07 register.

- **Goal.** A redeploy or restart never cuts a save mid-transaction or drops an in-flight request.
- **Needs.** [PLT-05](#plt-05); the job runner's stop hook from [08](./08-jobs-events-and-tracing.md) when it exists.
- **Build.** `backend/src/core/lifecycle/shutdown.ts`, wired in `main.ts` for `SIGTERM` and `SIGINT`, running these steps once, in order:
  1. Mark the process as stopping: `/readyz` returns `503` with `shutting down`, so Caddy and Compose stop routing new work to it.
  2. Stop accepting new connections (`fastify.close()` begins).
  3. Let in-flight requests finish, up to `SHUTDOWN_GRACE_MS` (default 10 s).
  4. Close event streams (SSE); clients reconnect and resume from `Last-Event-ID`.
  5. Stop the job runner from claiming new jobs. Running jobs are **not** checkpointed in the core release: they recover through lease expiry and boot reclaim ([08](./08-jobs-events-and-tracing.md)). Worker checkpointing is [OPS-01](#ops-01).
  6. Drain and destroy the compute pool.
  7. Close the database pool, log one line with the duration, exit `0`.
  - If the grace period runs out, log which step was still running and exit `1`.
  - Compose sets `stop_grace_period` at least 5 s above `SHUTDOWN_GRACE_MS` (20 s by default) so Docker does not `SIGKILL` first.
- **Rules.**
  - A second signal during shutdown does not restart the sequence.
  - Database transactions are never interrupted by the shutdown code; they finish or the grace timer ends the process, in which case PostgreSQL rolls them back whole.
- **Tests** (integration, real database).
  - A request held open by a slow handler when `SIGTERM` arrives completes with `200`; a new connection afterwards is refused; exit code `0`.
  - A save in progress at `SIGTERM` either commits fully or not at all; the next read shows a consistent head.
  - `/readyz` returns `503 shutting down` between the signal and exit.
  - A handler that never finishes leads to exit `1` after `SHUTDOWN_GRACE_MS`.
- **Done when.** The tests pass, and the image smoke test's `SIGTERM` check is switched on.

<a id="plt-13"></a>
#### PLT-13 · One-command local setup, embedded database and `pnpm doctor`

*Increment 2 · implements PLT-FR-20, PLT-FR-21, PLT-FR-22, PLT-FR-24*

> **Status: built except samples and the AI check.** The scripts below, `tools/setup` (now also running the migrations), the embedded database in `pnpm dev`, `pnpm db:reset`, and `pnpm run doctor` with the migration check. `pnpm samples:load` waits for the sample loader, and the AI connection check for module 09. Verified end to end on macOS; the Windows scripts are parse-checked here and run by the CI setup matrix after the first push.

- **Goal.** A new developer goes from `git clone` to a running app with one command on macOS, Linux or Windows, without installing Docker or PostgreSQL.
- **Needs.** [PLT-01](#plt-01), [PLT-04](#plt-04), [PLT-05](#plt-05) (the migrate command and `--check-config`).
- **Build.**
  1. **Bootstrap scripts** (only to get the runtime): `scripts/setup.sh` (macOS and Linux, also WSL2; bash 3.2 or later) and `scripts/setup.ps1` (Windows PowerShell 5.1 or 7). Each reads Node's major version from `.nvmrc` and pnpm's version from `packageManager`, and **always** installs them into the project-local `.toolchain/` folder ([REPO §2](../REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)), even when nvm, fnm or a system Node exists: one path for everyone and a clean teardown. Node comes from `nodejs.org/dist/latest-v<major>.x` and is installed only if its SHA-256 matches `SHASUMS256.txt`; pnpm is installed with that Node's npm into `.toolchain/pnpm`. They write `.toolchain/env.sh` / `env.ps1` (PATH, npm and pnpm caches, store, state and registry, all inside `.toolchain/`), then run `node tools/setup/index.mjs`. No admin rights, no profile or global config change. The terminal UI (steps, colours, spinner, summary) lives in `scripts/lib/ui.sh` / `ui.ps1` and `tools/setup/lib.mjs`, and honours `NO_COLOR`.
     - `scripts/dev.sh` / `dev.ps1` start `tools/setup/dev.mjs` with the toolchain; `--run <command>` / `-Run <command>` runs any command with it.
     - `scripts/teardown.sh` / `teardown.ps1` implement PLT-FR-24. They stop the embedded PostgreSQL only if the PID in `postmaster.pid` is a `postgres` process, never follow links (pnpm uses symlinks and Windows junctions), and refuse to run outside a SystemCraft clone.
  2. **The setup tool** (`tools/setup`, plain Node, the same on every OS). Each step is skipped when already done:
     1. **Registry.** The bootstrap already points this project at `registry=https://registry.npmjs.org/` through a project-only user config (`.toolchain/npmrc`) and environment variables, whatever the global npm config says. Never change the global npm config.
     2. **Corporate certificate.** `SYSTEMCRAFT_EXTRA_CA=<pem>` on the first run copies the root to `.toolchain/certs/extra-ca.pem` and sets it as `NODE_EXTRA_CA_CERTS`, which **adds** it to Node's trusted roots. Automatic discovery in the macOS keychain or the Windows certificate store is not built. Never disable TLS checks.
     3. **Install** with `pnpm install --frozen-lockfile`.
     4. **`.env`.** Copy `.env.example`, generate `SESSION_SECRET` (32 random bytes) and `APP_ACCESS_CODE`, keep `LLM_TRANSPORT=fixture`, and make the file readable by its owner only. An existing `.env` is kept. (A `--with-openai` prompt was considered and not built: developers edit `.env` by hand.) Never write the team's Crest key.
     5. **Database.** If `DATABASE_URL` is unset, initialise the embedded PostgreSQL in `EMBEDDED_PG_DIR`; otherwise use the given database. Then the migrations. *Planned:* `pnpm samples:load` (idempotent: an existing sample is left as it is).
     6. **Doctor.** Run `pnpm run doctor` and print the next command: `pnpm dev`, then open `http://localhost:5173`.
  3. **Embedded database in `pnpm dev`** (`tools/setup/dev.mjs`). On `APP_ENV=local` with no `DATABASE_URL`, `pnpm dev` starts the embedded PostgreSQL on `EMBEDDED_PG_PORT`, sets `DATABASE_URL` for the server process only (Turborepo passes it through with `passThroughEnv`), runs `turbo run dev`, and on `Ctrl+C`, `SIGTERM` or `SIGHUP` stops turbo's whole process group, then the database. A second `Ctrl+C` forces. `embedded-postgres` imports `exit-hook`, whose signal handlers would exit before the children stop; the runner removes them. `pnpm db:reset` drops every table and re-applies the migrations; it refuses anything but `APP_ENV=local` with a database on this machine.
  4. **`pnpm run doctor`** (`tools/setup/doctor.mjs`): the checks of PLT-FR-22, each printed as pass or fail with its fix. It exits non-zero on any failure, so CI and the setup tool can use it.
- **Rules.**
  - The embedded database runs only on `APP_ENV=local`; preview and T1 always use the Compose `db` service.
  - The embedded PostgreSQL major version is 16, the same as Compose and CI.
  - Every script after the bootstrap is Node, never bash-only; paths use `node:path`; `.gitattributes` keeps LF line endings.
  - The tool prints no secret value, including generated ones (it says where they were written).
- **Edge cases.** Port 5432 in use → suggest `EMBEDDED_PG_PORT` and stop. No network to the public registry → stop with the registry fix; never fall back to a mirror. Re-running after a partial failure resumes from the failed step.
- **Tests.**
  - CI runs the setup tool on `macos-15`, `ubuntu-latest` and `windows-latest` from a clean checkout, then `pnpm run doctor` and one engine run through the API; all three pass. The macOS job is non-blocking (`continue-on-error`), because GitHub's macOS arm64 runners can stay queued until the job is cancelled; check its result when it runs.
  - A second run changes nothing (no new secrets, no new migrations).
  - With `DATABASE_URL` set, no embedded database starts.
- **Done when.** On a clean macOS and a clean Windows laptop, `git clone` plus one setup command plus `pnpm dev` opens the app at `http://localhost:5173`, and the I1 sample shows PostgreSQL at 80% Warning.

<a id="plt-06"></a>
#### PLT-06 · Protected preview deployment

*Increment 3 · implements PLT-FR-12*

> **Status: image and Compose files built, not yet run on Docker.** The host is the company VM ([3.5](#build-status) D8, D9); updates are `vm.sh preview update <ref>`, not a CI deploy job.

- **Goal.** Every merge to `main` is live on a protected team preview, with simulated AI only.
- **Needs.** [PLT-03](#plt-03), [PLT-05](#plt-05).
- **Build.**
  - **Host.** Choose it (GD-6).
  - **Image** (`infra/Dockerfile`, multi-stage, [2.6](#environments-and-deployment)):
    - `deps`: frozen lockfile;
    - `build`: `turbo run build` for web, server and tools, plus the bundle-manifest check;
    - `runtime`: Node LTS slim pinned by digest, non-root user, only `dist`, production dependencies and data bundles, `HEALTHCHECK` on `/healthz`.
  - **Compose and proxy** (`infra/docker-compose.preview.yml`): db, migrate, app and caddy; the database on an internal network only; `restart: unless-stopped` and the same health checks as T1.
    - Every host command runs as `docker compose --env-file /srv/systemcraft/compose.env -f … -f …`, because Compose interpolation reads only the file given with `--env-file`. `infra/compose.env.example` lists the keys with placeholders only.
    - The app receives its variables through `env_file: /srv/systemcraft/app.env`.
    - The caddy service declares `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`, so the value reaches Caddy at runtime.
    - `infra/Caddyfile`: `{$SITE_ADDRESS}` with automatic HTTPS and `reverse_proxy app:3000 { flush_interval -1 }` (so server-sent events are not buffered).
  - **Configuration.** Host-only env files, never committed:
    - `app.env`: `APP_ENV=preview`, `LLM_TRANSPORT=fixture`, a fresh `APP_ACCESS_CODE` and `SESSION_SECRET`, the preview `DATABASE_URL`, and **no** `LLM_*` provider variable;
    - `compose.env`: `SITE_ADDRESS`, the image tag and the database passwords; no gateway host mapping.
  - **Deploy and backup.** A CI deploy job on `main` with deploy credentials stored as CI secrets. `infra/backup.sh` runs nightly from host cron: `pg_dump -Fc`, 7-day retention, files `chmod 600`.
- **Tests.**
  - Adding `LLM_API_KEY` to the preview env file makes the server refuse to start.
- **Done when.**
  - On the preview, sign-up asks only for email and password (D-46); after login `/api/meta` shows `aiMode: "simulated"` and the versions.
  - `/readyz` is ready.
  - A merge to `main` is live in under 10 minutes.

<a id="plt-07"></a>
#### PLT-07 · Access requests and bundle manifest

*Increment 3 · implements PLT-FR-13*

- **Goal.** The organisers receive every request the release depends on as early as possible, and the server can prove which data it runs on.
- **Needs.** Nothing.
- **Build.**
  - **Requests to the organisers** (ARCHITECTURE §14.2), sent separately:
    1. An approved Crest VPN machine for the isolated probe (O-3).
    2. The T1 host with Docker, approved TLS ingress and a judge route (O-11).
    3. The gateway base URL, key delivery method, host mapping and CA bundle. Also confirm:
       - that our key may call every model the LiteLLM proxy lists (`GET /v1/models`), and whether it may read `GET /v1/model/info` and `GET /key/info`;
       - whether every response carries `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id` and `x-litellm-call-id`, and whether the proxy omits the attempt counts when they are 0 (recorded as `proxyHeaders` in `rates.json`).
    4. Confirmation of the $10 budget and how spend is reported.
    5. The per-model input and output rates for prompts up to 100,000 input tokens, and how to verify the full prompt length per candidate. Also ask for the underlying models and, without model-info access, a deployment-to-model mapping for every deployment ID. A model without a sourced rate is neither probed nor routed ([09: client specification](./09-ai-gateway-and-providers.md#llm-client-specification)).
    6. The price-chart questions of ARCHITECTURE §16.3 O-13: is chart capacity per instance, is chart latency the unloaded time including the hop, which region do the NAT rows apply to, and is a revised chart planned. Until answered, the ARCHITECTURE §5.15 defaults apply.
    7. **A confirmed bound for paid calls** (O-14). No paid call is sent, the probe included, until one of these exists:
       - (a) **a billing bound:** the most input tokens a request can be billed relative to its size, the proxy's maximum billable attempts per call, and every model the proxy may answer with for each route. Record them as `billingBound` in `rates.json`;
       - (b) **keys with hard caps per spending class:** probe ≤ $1.00, non-demo ≤ $7.50, demo ≤ $1.50, with LiteLLM's budget reservation on and `fail_closed_budget_enforcement` enabled. Record them as `hardCaps`. If granted, add `LLM_API_KEY_DEMO` to T1's `app.env` (REPO §5).

       See [proposal P-1](#proposals-for-review): what happens if the organisers never confirm either. [Proposal P-4](#proposals-for-review) suggests a shorter item 3.
  - **Tracking.** Track each request in `evidence/release/ACCESS.md`: request, date, status and next follow-up.
  - **Manifest.** `pnpm bundles:manifest` writes `backend/bundles.manifest.json` (`BundleManifest`); a CI step fails if it is stale.
- **Done when.** Every request is sent with a follow-up date, and the server verifies the manifest at startup.

<a id="plt-12"></a>
#### PLT-12 · Crest VM Compose stack and runbook

*Increment 4 · implements PLT-FR-16*

> **Status: files built, not yet run on Docker** ([3.5](#build-status) D6, D7, D10, D11). The no-real-values scan is `tools/eval/src/no-real-values.test.ts`. The CI `image` job renders the preview and T1 files from placeholder values written at run time and checks that removing `GATEWAY_IP` fails.

- **Goal.** The same image the preview runs starts on the Crest VM with one Compose command, survives reboots, and can be updated and rolled back by following a written procedure.
- **Needs.** [PLT-04](#plt-04), [PLT-06](#plt-06), [PLT-11](#plt-11); T1 access and the gateway details from [PLT-07](#plt-07) requests 2 and 3.
- **Build.**
  - `infra/docker-compose.t1.yml` as in the [sketch](#set-up-the-crest-vm): `${IMAGE:?}` for `app` and `migrate`; `migrate` gated on a healthy `db`, `app` gated on `migrate` completing successfully; the CA bundle mounted read-only at `/run/secrets/gateway-ca.pem`; `extra_hosts` from `GATEWAY_HOSTNAME` and `GATEWAY_IP`; `app` health check on `/readyz`; `caddy` gated on a healthy `app`, with its own health check; `restart: unless-stopped` on `db`, `app` and `caddy`; `stop_grace_period: 20s` on `app`.
  - `infra/Caddyfile.t1` with the approved certificate.
  - `infra/compose.env.example` gains `GATEWAY_HOSTNAME=<gateway host from the private invitation>` and `GATEWAY_IP=<gateway ip from the private invitation>`, placeholders only.
  - `infra/backup.sh` reads `BACKUP_DIR` and `BACKUP_RETENTION_DAYS`, writes through `docker compose exec -T db pg_dump -Fc`, sets each file to mode 600 and deletes files older than the retention.
  - The runbook in [Set up the Crest VM](#set-up-the-crest-vm), kept in this guide and linked from the setup guide.
- **Rules.**
  - No real host name, IP, key or certificate is committed; `${VAR:?}` guards make a missing value fail at `docker compose config`.
  - All configuration comes from `/srv/systemcraft/app.env` and `/srv/systemcraft/compose.env`, both mode 600.
  - The gateway is reached only by host name over HTTPS, never a raw address.
- **Tests.**
  - In CI, `docker compose --env-file infra/compose.env.example -f infra/docker-compose.yml -f infra/docker-compose.t1.yml config` succeeds and renders the `extra_hosts` entry from the placeholders; with `GATEWAY_IP` removed it fails naming the variable.
  - A scan of the committed `infra/` files finds no IP address and no host name other than placeholders and `localhost`/`127.0.0.1`.
  - On a scratch Docker host with a preview-shaped T1 stack (fixture AI, a self-signed CA file mounted): `up -d` brings `db`, `app`, `caddy` to healthy and `migrate` to exit 0; `docker restart` of the daemon brings them back; `caddy` does not start while `/readyz` is `503`.
  - `backup.sh` produces a mode-600 dump and deletes one older than the retention.
- **Done when.** The runbook has been followed end to end on the Crest VM (or, before access, on a scratch host), and `T1-CUTOVER.md` records the Docker and Compose versions and the first healthy `docker compose ps`.

<a id="plt-14"></a>
#### PLT-14 · `scripts/vm.sh` for the Crest VM

*Increment 4 · implements PLT-FR-23 (Should)*

> **Status: built, not yet run on a VM** ([3.5](#build-status) D12, D16, D17). The image's build steps and runtime layout were run natively ([setup guide §6](../../SETUP-GUIDE.md#6-run-on-the-crest-vm)). See `scripts/vm.sh --help`.

- **Goal.** Every Crest VM operation is one command that runs the documented steps in the right order.
- **Needs.** [PLT-12](#plt-12).
- **Build.** `scripts/vm.sh` with subcommands:
  - `up`: preflight (Docker and Compose present, `compose.env` and `app.env` present with mode 600, the CA bundle readable, the gateway host mapping set), then the first-start steps of [Set up the Crest VM](#set-up-the-crest-vm);
  - `update <image>`: load and verify the image ID, back up, `--check-config`, migrate, restart `app`, wait for `/readyz`;
  - `rollback`: restore the previous approved image (and the backup if the release migrated);
  - `status`: `docker compose ps`, the image ID, `/readyz` and `/api/meta` versions;
  - `logs [service]`: follow the logs.
- **Rules.** The first promotion to T1 still follows [PLT-10](#plt-10) step by step, because the ledger opening must happen between migrate and start. The script never prints env file contents.
- **Tests.** `vm.sh up` on a clean VM image brings all four services up healthy; `vm.sh status` reports the image ID recorded in `RC-1.md`.
- **Done when.** The second cutover rehearsal ([PLT-10](#plt-10)) is run with `vm.sh update` and `vm.sh rollback` only.

<a id="plt-09"></a>
#### PLT-09 · Release candidate, T1 pre-staging and readiness checklist

*Increment 4 · implements PLT-FR-14*

- **Goal.** A pinned release candidate (`rc-1`) exists, and T1 is prepared so that promotion is short and predictable.
- **Needs.** Every module's release-candidate slices merged; the `rc-0` dry run done; T1 access from the organisers; [PLT-12](#plt-12).
- **Build.**
  1. **Pre-staging** (after the `rc-0` dry run; confirm access earlier), following [Set up the Crest VM](#set-up-the-crest-vm) steps 1–5:
     - copy the Compose files to `/srv/systemcraft/`;
     - create `compose.env` and `app.env` from the organisers' values (mode 600);
     - load the `rc-0` image and run `--check-config` with the T1 environment;
     - start PostgreSQL, run the migrations on the empty database and confirm `/readyz` names only `ledgerOpening` as not ready.
  2. **Release pin.** The candidate commit is fixed: the final `--suite all` and the image job run on **that exact commit**, and nothing merges until `rc-1` is tagged. Tag `rc-1` only if that run is green with **every** CI hard gate present and non-empty. (T-06, the manual calculator reconciliation, runs afterwards and is required for the release status, not for `rc-1`.)
  3. **Record** in `evidence/release/RC-1.md`:
     - the image ID (`docker image inspect --format '{{.Id}}'`, which survives `docker save` / `load`) and the registry digest if one is used;
     - the bundle digests;
     - the engine, catalog, snapshot, knowledge and prompt versions.
  4. **Verify on the release build:** I1 totals 3,341,340,879 and 946,140,879 micro-USD; B10-01 216,240,000.
  5. **Restore test:** done with the second cutover rehearsal ([EVR-13](./18-evaluation-and-release.md#evr-13)).
- **T1 readiness checklist** (`evidence/release/T1-CUTOVER.md`). An item the organisers still owe is marked "owed", never "done".

  | # | Item | Verified by |
  |---|---|---|
  | 1 | T1 access over the approved VPN works for the release and for the live AI trials | Interactive login recorded |
  | 2 | Docker and Compose on T1; versions recorded | `docker version`, `docker compose version` |
  | 3 | Image transfer: registry reachable from T1, or a `docker save` tarball through an approved channel | Image ID after load equals `RC-1.md` |
  | 4 | TLS ingress approved (organiser hostname and certificate, or an approved alternative); `infra/Caddyfile.t1` prepared | `curl -v` from a team machine over the VPN |
  | 5 | Judge route reachable | Tested from the route the judges will use, if allowed |
  | 6 | Gateway details: base URL, key delivered through the approved channel, CA bundle, host mapping in `compose.env`, and `LLM_MODEL_ROUTES` from route qualification ([LLM-04](./09-ai-gateway-and-providers.md#llm-04)), every routed model present in `GET /v1/models`. `ai/llm/config/rates.json` (CONTRACTS `RatesCard`) has, for every routed primary and fallback, a **sourced rate AND (an organiser-confirmed `billingBound` OR confirmed `hardCaps`)**. A billing bound needs `overheadTokens`, `maxAttempts` and `servedBy`, with a rate for every served model; hard caps need `failClosed: true` and a cap that fits the call's class. Rates alone don't pass: without a bound, paid calls stay held (`E_RATES_UNCONFIRMED`). See [proposal P-1](#proposals-for-review) | Probe report and organiser confirmation; `--check-config` prints each routed model's bound source (`billing_bound`, `hard_caps` or `none`); `/readyz` shows `routesVerified: true` |
  | 7 | T1 env files complete, mode 600, outside the repository: `app.env` (`APP_ENV=crest`, `LLM_TRANSPORT=direct`, `LLM_BASE_URL`, `LLM_API_KEY`, optional `LLM_API_KEY_DEMO`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE=/run/secrets/gateway-ca.pem`, `LLM_TOKEN_PARAM` (default `max_tokens`), new T1-only `APP_ACCESS_CODE`, `JUDGE_ACCESS_CODE`, `SESSION_SECRET`, `DATABASE_URL`, `LLM_BUDGET_USD=10`, `HOST_ID`) and `compose.env` (`SITE_ADDRESS`, `IMAGE`, database passwords, `GATEWAY_HOSTNAME`, `GATEWAY_IP`) | `--check-config` passes on T1; `docker compose --env-file /srv/systemcraft/compose.env … config` shows the interpolated `SITE_ADDRESS` and `extra_hosts` |
  | 8 | Opening balance prepared: the probe's settled charges plus outstanding reservations, or the full $1.00 as `unknown` | The `ledger-opening` command written in `T1-CUTOVER.md` |
  | 9 | Private PostgreSQL on T1 with a volume and a restricted backup directory | `pg_isready` inside the Compose network only |
  | 10 | Rollback ready: previous approved image kept, restore steps written | Dry run of `backup.sh` and restore on T1 |
  | 11 | T1 access codes are new, distinct from preview, and kept in the team's password manager, never in chat or the repository | Two people confirm |

- **Done when.** `RC-1.md` is complete, and the checklist has no open item except those the organisers owe.

<a id="plt-10"></a>
#### PLT-10 · Promotion to T1

*Increment 4 · implements PLT-FR-15*

- **Goal.** The exact `rc-1` image runs on T1, with the budget ledger opened correctly, before any request can arrive.
- **Needs.** [PLT-09](#plt-09) complete.
- **Build.** Follow the ARCHITECTURE §4.7 cutover **in this order**, recording each step and its time in `T1-CUTOVER.md`. Paid calls cannot happen before step 5, and no request can arrive before step 7.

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
  $DC run --rm app node dist/modules/jobs/ledger-opening.js --micro-usd <n> --status settled|unknown --source <probe report ref>
  # 6. start the app only, then wait for readiness on the internal network (ledgerOpening must be "ok")
  $DC up -d app
  $DC exec app node -e "fetch('http://localhost:3000/readyz').then(r=>r.json()).then(j=>{console.log(j);process.exit(j.status==='ready'?0:1)})"
  # 7. enable traffic
  $DC up -d caddy
  curl -fsS https://<t1-host>/readyz && curl -fsS https://<t1-host>/api/meta   # versions = RC-1, aiMode "live"
  ```

  After this first promotion, the plain `$DC up -d` of [Set up the Crest VM](#set-up-the-crest-vm) step 8 is safe, because the ledger opening exists and Caddy waits for a healthy (`/readyz`) `app`.
- **Then check:**
  1. **Engine parity.** Run `pnpm eval run --suite golden,b10 --env t1`; result hashes must equal the preview's.
  2. **Live smoke test.** One uncached live call through a draft job. Confirm usage, spend (`GET /api/budget` shows the opening balance once, plus this call), the trace and server-sent events through the T1 ingress. This needs a confirmed bound; otherwise the call is held and live qualification is marked blocked.
  3. **Judge path.** Exports and the judge access code work on the judge URL.
- **Rehearse a second cutover** on T1 with the same `rc-1`: repeat steps 1–7. The image ID must match, the opening balance must still be a single row with the same amount, and an unknown probe figure stays reserved at $1.00.
- **If any step fails:** hold the release, restore the previous approved build if one was running ([Set up the Crest VM](#set-up-the-crest-vm) step 9), and escalate. Live qualification is then **blocked**, never passed.
- **Done when.** `/readyz` is green on T1 (including `ledgerOpening`), `/api/meta` shows the release digests and `aiMode: "live"`, the judge code works through the approved route, and the golden and B10 hashes equal the preview's.

<a id="ops-01"></a>
#### OPS-01 · Worker role, job classes and graceful shutdown

*Increment 5 (extended) · implements OPS-FR-01–OPS-FR-04*

- **Goal.** Heavy jobs run in their own processes, and stopping a worker never fails a job.
- **Needs.** [PLT-11](#plt-11); the jobs outbox and leases ([08](./08-jobs-events-and-tracing.md)); `jobs.*` settings ([07](./07-settings-and-administration.md)).
- **Build.**
  - `ROLE=worker` and `ROLE=api` in the image and in Compose.
  - Job classes, with per-class concurrency (`WORKER_CONCURRENCY` multiplier).
  - Worker heartbeats (`worker_heartbeats`, every 15 s), and the readiness check for `ROLE=worker`.
  - Worker graceful shutdown, extending [PLT-11](#plt-11): stop claiming, finish or checkpoint within 30 s, release leases.
- **Tests.**
  - API and worker processes share one database and the job completes.
  - `SIGTERM` during a job leaves it resumable, not failed.
  - `/readyz` fails when the heartbeat is older than 45 s.
- **Done when.** Searches on the worker no longer affect API latency (measured in [OPS-05](#ops-05)).

<a id="ops-02"></a>
#### OPS-02 · Fair dispatch and admission control

*Increment 5 (extended) · implements OPS-FR-05–OPS-FR-08*

- **Goal.** Excess demand is refused up front, and accepted work is shared fairly between workspaces.
- **Needs.** [OPS-01](#ops-01); `limits.*` settings ([07](./07-settings-and-administration.md)); `jobs.workspace_id` ([06](./06-accounts-workspaces-and-access.md), [08](./08-jobs-events-and-tracing.md)).
- **Build.**
  - `admit(ctx, kind)` with the [admission limits](#operations-design), in the insert's transaction under per-user and per-workspace advisory locks, including the estimated-wait refusal (`limits.maxQueueWaitSec`).
  - Migration: `jobs.workspace_id`, `jobs.created_by`, `jobs.retry_of`, index `jobs_dispatch`.
  - The fair dispatcher: classes first; in-flight counts include jobs handed to pg-boss but not yet claimed.
  - `queue` events: position and ETA from recent durations.
  - Pool backpressure on the synchronous engine routes (`503 E_BUSY` beyond twice the thread count).
- **Tests.**
  - Property test: with random arrivals from 10 workspaces, no workspace's wait exceeds twice the median.
  - Concurrent dispatchers never hand out a job twice.
  - One workspace's burst never fills the transport queue: in-flight counts stay within class capacity.
  - Racing requests from one user never exceed the per-user limit.
  - Limits produce the right codes and `Retry-After`.
- **Done when.** M-04 and M-05 pass in [OPS-05](#ops-05).

<a id="ops-03"></a>
#### OPS-03 · Shared provider limiter and circuit breaker

*Increment 6 (extended) · implements OPS-FR-09–OPS-FR-11*

- **Goal.** Adding workers never multiplies calls to the AI provider, and a provider outage defers jobs instead of failing them.
- **Needs.** [OPS-01](#ops-01); the LLM transports ([09](./09-ai-gateway-and-providers.md)).
- **Build.**
  - The limiter tables (`provider_slots`, `provider_buckets`) and `limiter.acquire` / `release` around every gateway attempt, inside `ai/llm`: key-wide limits first, then per-model limits.
  - Provider `429` and `Retry-After` handling: defer the job (`Running → Queued` with `not_before`, lease released, checkpoints kept, no attempt consumed), counting `deferred_ms` up to 10 minutes, then `E_GATEWAY_UNAVAILABLE`.
  - The circuit breaker, with its state in metrics and the admin monitor.
- **Tests.**
  - Two processes never exceed the shared concurrency, even when they call different models on the same key.
  - A deferred job resumes from its checkpoint and keeps its attempt count.
  - A synthetic `429` storm fails no job whose deferrals stay within the 10-minute cap, and a deferral consumes no attempt (M-07).
  - The circuit opens and closes as specified.
- **Done when.** Gateway calls stay within the configured limits whatever the number of workers.

<a id="ops-04"></a>
#### OPS-04 · Metrics, job monitor and alerts

*Increment 7 (extended) · implements OPS-FR-12–OPS-FR-14*

- **Goal.** An operator can see queue health without database access.
- **Needs.** [OPS-01](#ops-01)–[OPS-03](#ops-03); the admin console ([07](./07-settings-and-administration.md)).
- **Build.**
  - The Prometheus `/metrics` endpoint (planned as P1 in ARCHITECTURE §12.4), on the internal network only.
  - Dashboards for API, jobs, provider and collaboration.
  - Alerts: error rate above 5% for 5 minutes; oldest interactive job queued over 5 minutes; circuit open over 10 minutes; a worker heartbeat missing; backup failed.
  - `GET /api/admin/jobs` and `GET /api/admin/workers` with the admin monitor view.
- **Tests.** The metric names and labels carry no workspace content. Each alert fires in a staged failure.
- **Done when.** An operator can see queue health without database access.

<a id="ops-05"></a>
#### OPS-05 · Load-test suite and capacity report

*Increment 7 (extended) · implements OPS-FR-15*

- **Goal.** Every M-target is measured, not assumed, before the extended release ships.
- **Needs.** [OPS-01](#ops-01)–[OPS-04](#ops-04).
- **Build.**
  - k6 scripts for the phases in [PLATFORM §17.5](../../PLATFORM-ARCHITECTURE.md#175-load-testing-strategy): components; API load (30 requests per second for 30 minutes, a 150 per second spike); AI burst (the workshop profile, 5–15 s injected latency, synthetic `429`s); saturation; failures (kill a worker, restart the API, pause PostgreSQL for 30 s, open the circuit); collaboration (30 rooms, one with 10 scripted Yjs clients); soak (2 hours at the assumed peak).
  - A fixture transport mode with injected latency and synthetic `429`s.
  - Scripted Yjs clients for the collaboration phase.
  - A staging seed of 50 synthetic workspaces.
  - A capacity report template recording M-01–M-10 results, kept in `evidence/` (not committed).
- **Tests.** The suite runs end to end against a local `ROLE=api` plus `ROLE=worker` stack.
- **Done when.** The report states, for each target, whether it was met at 1.5× the assumed peak. Unrun targets are marked as not run.

<a id="ops-06"></a>
#### OPS-06 · Backups, restore drill and migration safety

*Increment 8 (extended) · implements OPS-FR-16, OPS-FR-17*

- **Goal.** Data can be recovered within the M-09 target, and a deploy can be rolled back by tag without a database restore.
- **Needs.** [PLT-12](#plt-12) (the core backup script).
- **Build.**
  - The nightly encrypted dump, copied off the host and kept 14 days (`infra/backup/`).
  - `infra/backup/restore-drill.sh` restores into a scratch database and reports its timings (M-09).
  - The expand-then-contract rule in REPO standards, and a CI check that flags destructive SQL in migrations.
  - A rollback runbook: redeploy the previous image tag.
- **Tests.** A drill restores the staging database within the target. The CI check flags a sample destructive migration.
- **Done when.** A deploy can be rolled back by tag without a database restore.

<a id="ops-07"></a>
#### OPS-07 · Dependency and image scanning

*Increment 8 (extended) · implements OPS-FR-18*

- **Goal.** No known high or critical vulnerability ships.
- **Needs.** [PLT-03](#plt-03).
- **Build.**
  - Automated dependency update pull requests (Renovate or Dependabot, one tool), grouped weekly.
  - Image scanning in CI.
  - Release tags blocked on high or critical findings in production dependencies or the image (M-10).
  - Secret scanning and push protection confirmed on the repository.
- **Tests.** A known-vulnerable test package fails the scan in a scratch branch.
- **Done when.** M-10 is a required check on release tags.

<a id="ops-08"></a>
#### OPS-08 · A second API process and a connection pooler

*Increment 9 (later, beyond the extended release) · implements OPS-FR-19*

- **Goal.** The API can scale past one process.
- **Needs.** [OPS-01](#ops-01); the collaboration relay ([COL-08](./16-real-time-collaboration.md#col-08)).
- **Build.**
  - A second API process: enable the collaboration relay (COL-08) first, then Caddy load balancing across API processes.
  - PgBouncer in transaction mode once there are more than about six processes. `LISTEN` and pg-boss keep direct connections.
- **Done when.** Two API processes serve traffic behind Caddy with live collaboration converging across them.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built (Stage 1 foundation):** [PLT-01](#plt-01), [PLT-08](#plt-08), [PLT-02](#plt-02) (skeleton), [PLT-03](#plt-03), [PLT-04](#plt-04), [PLT-05](#plt-05) (kernel), [PLT-11](#plt-11), [PLT-13](#plt-13), plus the Docker and VM files of [PLT-06](#plt-06), [PLT-12](#plt-12) and [PLT-14](#plt-14). Verified on macOS against the embedded PostgreSQL 16 and a native production build (`pnpm build`, the image's build steps, `node dist/main.js` serving `frontend/dist`). The Compose files and the Caddyfile were validated with compose-go and `caddy adapt`; **no Docker host, Windows machine or VM has run them yet**, and CI runs after the first push. **Not built:** PLT-07, PLT-09, PLT-10 and every OPS slice. Feature routes and services belong to their owning modules: the catalog, engine-run and editor routes, the `evaluate` pool task and the real bundle manifest are built by modules [02](./02-component-catalog-and-pricing.md#build-status)–[04](./04-canvas-editor-and-projects.md#build-status).

These choices differ from the slice text above. Each was approved with the module 01 plan; the slice text is kept as the original intent.

| # | Deviation | Why |
|---|---|---|
| D1 | **Kernel only.** 01 builds the pipeline, health and meta, the access-code session stand-in (`modules/identity`, since replaced by accounts, D15) and the composition root. Catalog, projects, versions and engine-run routes (PLT-05 §5.3–§5.6) are built by their owning modules and registered with one line in `backend/src/modules/index.ts`. | Matches CONTRACTS §5 ownership and CODEOWNERS; keeps 01 off the critical path |
| D2 | **`core/domain` skeleton.** 01 ships Zod 4, the §4 error registry and `AppError`, ID prefixes, JSON Pointer and code-point text helpers, the platform schemas and the fixture parse test. Each module transcribes its own CONTRACTS §3 section; `contracts-v1` is tagged when all are in. | Each section needs its consumer's review anyway |
| D3 | **Test databases, not schemas.** `withTestDb()` creates and drops a database per test file, so the test role needs `CREATEDB`. | Drizzle's generated foreign keys name the `public` schema |
| D4 | **Readiness, not startup.** An unreachable database makes `/readyz` fail (`db`); the server still starts. Modules add checks through `registerReadinessCheck()`. | The server recovers by itself when PostgreSQL comes back |
| D5 | `ROLE` accepts `all`, `api` and `worker`, but anything other than `all` is refused until [OPS-01](#ops-01). `HOST` overrides the listen address (default `localhost` on local, `0.0.0.0` elsewhere). While stopping, responses carry `Connection: close`. | Small, explicit seams |
| D6 | **One `infra/Caddyfile`** for preview and T1: `{$CADDY_TLS}` is empty for plain HTTP or `tls /certs/<cert> /certs/<key>` on T1. No `Caddyfile.t1`. | One file to keep correct |
| D7 | **Plain HTTP inside the VPN** (`SITE_ADDRESS=:80`) until the organisers approve a host name and certificate; HSTS is sent only over HTTPS. | No approved certificate yet |
| D8 | **Preview on the company VM**, as a second Compose project (`systemcraft-preview`, port 8080, fixture AI, its own database). No CI deploy job; the preview is updated with `vm.sh preview update <ref>`. | No preview host exists (GD-6) |
| D9 | **Images are built on the VM** from a git ref (`vm.sh … update <ref>`) or an unpacked zip (D17), smoke-tested, then deployed. T1 only runs an image already tested on the preview (`vm.sh t1 promote`), so the exact-image rule holds without a registry. CI still builds and smoke-tests the image. | No registry needed; the VM reaches npm and Docker Hub |
| D10 | **Per-environment host directories** `/srv/systemcraft/{preview,t1}/` (each with `compose.env`, `app.env`, `backups/`, a copy of `infra/` and `database/init/`; T1 also `secrets/` and `certs/`), instead of one `app.env`. `BACKUP_DIR` defaults to `/srv/systemcraft/<env>/backups`. | Two projects share one VM |
| D11 | **`DATABASE_URL` is composed by Compose** from `SYSTEMCRAFT_DB_PASSWORD`, so `app.env` never holds it; database passwords are hex so they need no URL encoding. | One password, one place |
| D12 | **`vm.sh` commands** are `init`, `update <ref>`, `promote`, `status`, `logs`, `backup`, `rollback`, `config`, `down`, `start` and `build`, instead of `up` and `update <image>`. | Follows D8 and D9 |
| D13 | `pnpm doctor` is run as **`pnpm run doctor`**, because pnpm 12 has a built-in `doctor` command. | pnpm 12 behaviour |
| D14 | P-6 and P-7 **adopted**: retired variables and the gateway CA path on `local` are refused; `scripts/health-check.sh` / `.ps1` replace the proposed `infra/status.sh`. | Small and useful |
| D15 | **Access-code session superseded.** The modules 02–04 branch replaced the sealed access-code session and `/api/session` with accounts: sign-up, sign-in and database sessions ([06 build status](./06-accounts-workspaces-and-access.md#build-status), CONTRACTS §5.1). `APP_ACCESS_CODE` now gates sign-up on `preview` and `crest`; the login rate limit and cookie rules are unchanged. | The team wanted personal accounts and per-person projects |
| D16 | **`vm.sh` hardening for the first VM run:** it sets `umask 022`, so the build context and the copied `infra/` and `database/init/` stay readable for the `node` and `postgres` users on VMs with a strict default umask (env files, secrets and backups keep 600/700). It refuses to build without Docker Buildx (`RUN --mount` needs BuildKit), and it passes `SYSTEMCRAFT_EXTRA_CA` to `docker build` as the `extra_ca` secret for TLS-inspecting proxies. | With umask 027, the image could not read its migrations, and Postgres could not read its init script |
| D17 | **Zip deploys without Git on the VM:** the company VM reaches only the enterprise GitLab, not GitHub. `scripts/make-zip.sh [ref]` packs one commit with `git archive` (committed files only) plus a `SOURCE_VERSION` file naming the commit. `vm.sh <env> update <folder>` and `vm.sh build <folder>` build an unpacked zip without Git: the image is `systemcraft:src-<hash12>` (SHA-256 over every path and content, so any change makes a new image), `BUILD_SHA` is the commit from `SOURCE_VERSION` (else `src-<hash12>`), and the copy is made readable with `*.sh` executable again, because some unzip tools drop modes. `vm.sh` calls its helper scripts with `bash`. | The VM still needs npm and Docker Hub for the build; only GitHub access is replaced |
| D18 | **Native preview on the company VM, no Docker** ([D-45](../../ARCHITECTURE.md#13-decision-register)). The VM has no Docker Compose or Buildx and the deploy user is not in the `docker` group, so the preview runs on the host: `scripts/setup-installation.sh` (once) installs PostgreSQL 16 from the PostgreSQL apt repository (signing key fingerprint checked), a no-login `systemcraft` service user, `/srv/systemcraft/native/`, `/etc/systemcraft/app.env` (root, 600, generated secrets), the ufw rule for 8080 and a nightly `pg_dump` timer. `systemcraft deploy [zip]` (`scripts/systemcraft-vm.sh`) builds a `make-zip.sh` zip on the VM with Node from nodejs.org (SHA-256 checked) and pnpm, runs `--check-config`, backs up, migrates, switches the `current` symlink, restarts `systemcraft-app` and rolls back to the previous release if `/readyz` fails. `TRUST_PROXY=false` because nothing sits in front of the app. **First VM run 2026-12-24:** setup now runs under `C.UTF-8` (no generated login locale), each release folder is made `755` for the service user, backups and restores run as the `postgres` superuser because `0002_tenancy` forces row-level security, and `deploy` re-runs itself from the zip's own scripts so fixes to the deploy steps apply on that deploy. T1 still uses `vm.sh` (D8, D9) until it moves to the same path. | The zip travels laptop → Windows laptop → VM; the VM reaches nodejs.org, npm and PGDG but not Docker Compose |
| D19 | **A public host on the native path** ([D-52](../../ARCHITECTURE.md#13-decision-register)). `SC_SITE` adds Caddy with automatic HTTPS, binds the app to `127.0.0.1`, opens 80 and 443 (`ufw` or Oracle's `iptables` rules) and gates sign-up; arm64 is accepted. `systemcraft signup` sets the gate and `scripts/fetch-backup.sh` copies a verified backup to a laptop. Not yet run on a cloud VM | A small team needs the app outside the VPN, on a free ARM VM |

## 4. Testing

- **CI gates owned here** ([PLT-03](#plt-03)): lint and Prettier, type-check, layer rules, unit tests with PostgreSQL, the contracts job (CONTRACTS §10, including check 9 for task schemas and check 13 comparing migrations with the §9 DDL), stale generated files (`docs/openapi.json`, `database/migrations/`, the pricing snapshot in `core/catalog/data/pricing/` and `backend/bundles.manifest.json`), `pnpm audit` (blocking on release tags) and the image smoke test.
- **Startup rules:** one test per row of the [startup table](#configuration-and-startup-rules) plus the CA trust-list test ([PLT-05](#plt-05)). A test fails if any output contains a variable's value.
- **Kernel and routes:** the `app.inject()` suite of [PLT-05](#plt-05) against a real database, with the exact expected codes (`413 E_PAYLOAD_TOO_LARGE`, `413 E_GRAPH_TOO_LARGE`, `422 E_TEXT_LIMIT`, `409 E_STALE_PARENT`, `429 E_RATE_LIMITED`).
- **Shutdown:** the integration tests of [PLT-11](#plt-11) and the smoke test's `SIGTERM` check.
- **Infrastructure:** `docker compose … config` on the T1 overlay with the example env file, and the no-real-values scan of `infra/` ([PLT-12](#plt-12)).
- **Performance:** save p95 on I1 under 300 ms (50 sequential saves); the ARCHITECTURE §12.3 protocol is shared with [18 Evaluation and release](./18-evaluation-and-release.md).
- **Release checks:** I1 3,341,340,879 and 946,140,879 micro-USD and B10-01 216,240,000 on the release build; golden and B10 hash parity between preview and T1; T-06 (manual calculator reconciliation) for the release status; the live smoke test feeds T-24 ([18](./18-evaluation-and-release.md), [09](./09-ai-gateway-and-providers.md)).
- **End-to-end:** the suite fails on any CSP violation in the console.
- **Extended thresholds:** this module owns M-02–M-07 and M-09–M-10 ([PLATFORM §17.4](../../PLATFORM-ARCHITECTURE.md#174-m1-targets)); M-01 is shared with [06](./06-accounts-workspaces-and-access.md) (extends T-25) and M-08 with [16](./16-real-time-collaboration.md) (extends T-26). The extended release cannot ship until M-01–M-10 are met at 1.5× the assumed peak.
- **Dispatcher property tests:** no workspace starves; batch never takes the last slot while interactive jobs wait; a job is handed out once, even when workers race.
- **Scenarios:** the LOAD and PRD groups in [TEST-SCENARIOS](../TEST-SCENARIOS.md) (planned, none run).

## 5. Production readiness checklist

The core module is production-ready when every core line is true on T1; extended lines apply to the extended release.

| Area | Requirement | Where |
|---|---|---|
| Configuration | The server refuses to start on any invalid or unsafe environment; values are never printed; every tunable has a default and bounds | [Configuration and startup rules](#configuration-and-startup-rules), [1.5](#15-configuration) |
| Secrets | No key, gateway origin, host mapping, CA bundle or access code in Git, logs, images or `/api/meta`; env files mode 600 on the host | [PLT-05](#plt-05), [PLT-06](#plt-06), [PLT-12](#plt-12), AGENTS.md |
| AI provider | One `LLM_*` set; preview holds no key; extra CAs added to, never replacing, Node's roots; TLS verification never disabled | [Configuration and startup rules](#configuration-and-startup-rules) |
| Security headers | Strict CSP (no inline scripts), `nosniff`, `no-referrer`, HSTS outside local | [Request pipeline](#request-pipeline) |
| Abuse limits | Login, AI-job, general API and concurrency limits enforced | [Request pipeline](#request-pipeline) |
| Errors | One error envelope; internals never leak (`500 E_INTERNAL`) | [Request pipeline](#request-pipeline) |
| Health | `/healthz` (alive) and `/readyz` (database, migrations, bundles, ledger, shutting down); Compose health checks on every long-running service; Caddy waits for readiness | [PLT-04](#plt-04), [PLT-12](#plt-12), [Configuration and startup rules](#configuration-and-startup-rules) |
| Restarts | `restart: unless-stopped` on `db`, `app`, `caddy`; a reboot recovers without intervention | [PLT-12](#plt-12) |
| Shutdown | `SIGTERM` drains in-flight requests within `SHUTDOWN_GRACE_MS`, then closes streams, the pool and the database; worker checkpointing in the extended release | [PLT-11](#plt-11), [OPS-01](#ops-01) |
| Data safety | Migrations explicit, locked and drift-checked; nightly backups to a host directory; restore tested; (extended) encrypted off-host copies, 14 days, monthly drill | [PLT-04](#plt-04), [PLT-06](#plt-06), [PLT-09](#plt-09), [OPS-06](#ops-06) |
| Supply chain | Frozen lockfile, `pnpm audit` blocking on release tags, base images pinned by digest, non-root container; (extended) image and secret scanning | [PLT-03](#plt-03), [PLT-06](#plt-06), [OPS-07](#ops-07) |
| Release | Exact image pinned, ordered cutover, rollback ready and written | [PLT-09](#plt-09), [PLT-10](#plt-10), [Set up the Crest VM](#set-up-the-crest-vm) |
| Capacity (extended) | Admission control, fair dispatch, shared provider limiter; M-targets measured | [OPS-02](#ops-02), [OPS-03](#ops-03), [OPS-05](#ops-05) |
| Observability (extended) | `/metrics` internal only, dashboards, five alerts, admin job monitor; no workspace content in metrics | [OPS-04](#ops-04) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each changes behaviour, so it needs approval and, if accepted, an entry in the [decision register](../../ARCHITECTURE.md#13-decision-register).

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Fallback when the organisers never confirm a billing bound or hard caps.** Allow paid calls under an app-enforced hard cap (for example $8.00 total, with the 15% demo reserve kept) using the SOP list rates, labelled `bound: app_cap` in `rates.json` and `/api/meta`. | Today item 6 of the readiness checklist blocks every paid call without organiser confirmation. The organisers published a simple SOP, so that confirmation may never come, and **the AI would be switched off on demo day**. | Small: one more bound source in the LLM client (module 09) and `--check-config` |
| **P-2** | *Promoted to a requirement.* Graceful shutdown in the core release is now PLT-FR-17 (Should), built in [PLT-11](#plt-11); worker checkpointing stays in [OPS-01](#ops-01) (Later). Kept here so existing links still resolve. | — | — |
| **P-3** | **One-command local start:** `pnpm dev` starts PostgreSQL, migrates, and runs the server and Vite together. | Every developer should be running in minutes, the same way. | Small: one root script |
| **P-4** | **Shorter organiser request (PLT-07 item 3).** Ask only for the URL, key, host mapping, CA bundle, budget confirmation and rates; drop the per-header questions. | The header details only matter for the advanced spend accounting, and P-1 makes the release independent of them. | None |
| **P-5** | **Align the source documents with the single `LLM_*` set and the UR-2/UR-3 variables.** Update ARCHITECTURE §10.2 and §4.7, REPO-AND-STANDARDS §5 (replace `MODEL_ROUTES` and `NODE_EXTRA_CA_CERTS` rows, add `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`, `SHUTDOWN_GRACE_MS`, `COMPUTE_THREADS`, the three `RATE_LIMIT_*` variables, `GATEWAY_HOSTNAME`, `GATEWAY_IP`, `BACKUP_DIR`, `BACKUP_RETENTION_DAYS`), the SOP summary's placeholder block, and the decision register. Also settle one conflict: REPO §5 and the old LLM guide key model routes **by task** (`extract`, `topology`, …), while UR-1 keys `LLM_MODEL_ROUTES` **by task profile** (`fast`, `design`, `explain`, `critic`); this guide follows UR-1. | This guide follows the user-approved requirements, but higher-ranked sources still describe the old variables, and the sources-of-truth order would let them win. | Small: documentation only |
| **P-6** | **Guard against the team key on `local`.** With one `LLM_*` set, the server can no longer tell "Crest" from "OpenAI" by a provider name, so the old rule "`LLM_PROVIDER=crest` is refused on local" has no direct equivalent. Option: on `local`, refuse `direct` when `LLM_BASE_URL` resolves to a private address or when `LLM_CA_BUNDLE` is the mounted gateway CA path; also refuse the retired variables (`LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES`, `MODEL_ROUTES`) everywhere with a message naming their replacement, so a stale env file fails fast. | Keeps the ARCHITECTURE §4.7 rule that local never routes to Crest (one shared $10 budget) without committing the gateway host name. **Adopted** without the DNS lookup ([3.5](#build-status) D14). | Small: two startup checks and their tests |
| **P-7** | **Adopted** as `scripts/health-check.sh` / `.ps1` and `vm.sh <env> status` ([3.5](#build-status) D14). **Show the T1 stack's health in `T1-CUTOVER.md` automatically.** A tiny `infra/status.sh` that prints `docker compose ps`, the image ID, `/readyz` and `/api/meta` (no secrets) for the record and for demo-day checks. | Turns the verify steps of [Set up the Crest VM](#set-up-the-crest-vm) into one repeatable command; fewer mistakes under time pressure in front of judges. | Small: one script |
