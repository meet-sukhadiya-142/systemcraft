# SystemCraft · Developer setup guide

How to prepare a machine for SystemCraft development, and what works at each stage of the plan. The guide links to the standards rather than repeating them: [REPO-AND-STANDARDS.md](./implementation/REPO-AND-STANDARDS.md) remains the source for the layout, environment variables, commands and CI.

- **Code lives outside `docs/`.** Application code, tests and configuration belong outside `docs/`. `docs/` holds documentation only, and GitHub Pages publishes it from `main`.
- **`AGENTS.md` is the agent instruction file.** [AGENTS.md](../AGENTS.md) is the only instruction file for coding agents. It lists the scripts that exist: confirm that a script is in `package.json` before you run it.
- **Specifications, not results.** The commands here describe the intended setup; they are not records of a run. Never report a check as passing unless it ran.

## Status labels

Every item carries one of these labels, in a Status column or in italics after its lead-in. A label after a lead-in covers the list under it. The first two labels split the **Existing** label of [PLATFORM §0](./PLATFORM-ARCHITECTURE.md#0-document-control).

| Label | Meaning |
|---|---|
| **Supported on `main`** | On `main` today: the monorepo scaffold and the documentation only |
| **Supported on the Day 1 line** | On the branch `e4/e4-d1-platform`, not yet merged to `main`. It lands with the Day 1 merge ([modules §7](./implementation/modules/README.md#7-moving-from-the-day-1-line)) |
| **Planned (hackathon)** | Scheduled in modules 01–15, including the decided accounts and workspaces (D-31), live collaboration (D-32) and onboarding (D-33) |
| **Proposed (M1)** | Platform milestone M1, after the hackathon: modules 16–22 ([PLATFORM-ARCHITECTURE.md](./PLATFORM-ARCHITECTURE.md)). Nothing in it is scheduled before `release-1` |

## 1. Prerequisites

| Tool | Version | Why | Status |
|---|---|---|---|
| Git | Not pinned | Clone the repository and switch between `main` and the Day 1 line | Supported on `main` |
| Node.js | 26, pinned in `.nvmrc` and `engines` | Runs pnpm, the tooling and, from the Day 1 line, the server. `nvm install && nvm use` reads `.nvmrc`; a direct install of Node 26 also works | Supported on `main` |
| pnpm | 12.30.1, pinned in `packageManager` | Installs the workspaces and runs every script. Install it with `npm install -g pnpm@12.30.1`: Node 25 and later no longer bundle Corepack | Supported on `main` |
| Docker with Compose v2 | Compose v2 | PostgreSQL 16 for development (`pnpm db:up`) and, optionally, the whole stack in containers | Supported on the Day 1 line |
| Python 3 | Not pinned | Only for previewing the documentation site locally | Supported on `main` |
| k6 | Not pinned | Optional, for the load tests. An external tool, not a project dependency | Proposed (M1) |
| psql | Not pinned | Optional database shell on your machine. [REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01) also runs `psql` inside the database container | Proposed (M1) |

- **Public npm registry only** (*Supported on `main`*). Every machine installs from `https://registry.npmjs.org/`. See **Registry** in [REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration) and the checks in [section 3](#3-environment-configuration).
- **No global installs allowed** (*Supported on `main`*). Keep Node and pnpm in a git-ignored `.toolchain/` folder at the repository root, and source its `env.sh` before every command ([REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)).

## 2. Get the code and preview the docs

**Clone and install** (*Supported on `main`*). The repository is public: [meet-sukhadiya-142/systemcraft](https://github.com/meet-sukhadiya-142/systemcraft). Check the registry before each install step:

```sh
git clone <repository-url> systemcraft && cd systemcraft
nvm install && nvm use          # reads .nvmrc: Node 26
npm config get registry         # must print https://registry.npmjs.org/
npm install -g pnpm@12.30.1     # the version pinned in "packageManager"
pnpm config get registry        # must print the same URL
pnpm install --frozen-lockfile
```

**Preview the docs** (*Supported on `main`*). The documentation site needs no install, database or API key. From the repository root:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs   # then open http://127.0.0.1:8080/
```

The published copy on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/) is built from `main` only.

**Folder layout** (*Planned (hackathon)*). This guide uses the layer-first layout of [REPO §1](./implementation/REPO-AND-STANDARDS.md#1-monorepo-layout): `frontend/`, `backend/`, `database/`, `ai/`, `core/`, `tests/`, `tools/` and `infra/`, with one folder per module inside each. The scaffold on `main` and the Day 1 line still use the old `apps` and `packages` folders until [PLT-08](./implementation/modules/01-platform.md#plt-08) moves them on D2. Until then, read a path in this guide through the map in REPO §1.

**Get the Day 1 line** (*Supported on the Day 1 line*). The server, database, web app and end-to-end tests stay on `e4/e4-d1-platform` until the Day 1 merge. To run them before then:

```sh
git fetch
git switch e4/e4-d1-platform
pnpm install --frozen-lockfile  # its lockfile differs from main's
```

- Install again each time you switch between `main` and the Day 1 line.
- The Day 1 line lands on `main` once, with a merge commit ([modules §7](./implementation/modules/README.md#7-moving-from-the-day-1-line)).

**Module documents** (*Planned (hackathon)* for modules 01–15; *Proposed (M1)* for modules 16–22). Until they are merged, the module guides and the platform architecture are on the branch `docs/module-wise-plan`. Read them in a local preview of that branch.

**Root scripts by line.** Run only the scripts that exist on your branch; see [A documented script is missing](#a-documented-script-is-missing).

| Scripts | Status |
|---|---|
| `build`, `typecheck`, `lint`, `lint:layers`, `format` and `test`, in `package.json` on `main` | Supported on `main` |
| The six above, plus `dev`, `test:e2e`, `contracts`, `db:up`, `db:down`, `db:generate`, `db:migrate`, `openapi:gen`, `bundles:manifest`, `fixtures:api`, `fixtures:new` and `llm:try` | Supported on the Day 1 line |
| `test:golden`, `test:property` and the other hackathon scripts in [REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration), such as `samples:build` and `docs:gen` | Planned (hackathon), each with its task |
| `dev:api`, `dev:worker`, `admin:grant`, `admin:revoke` and `load:run` | Proposed (M1) |

## 3. Environment configuration

**Create `.env`** (*Supported on `main`*; the server that reads it is on the Day 1 line). `.env.example` holds placeholders only. Copy it, then fill in the local values ([REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01)):

```sh
cp .env.example .env
```

- `APP_ACCESS_CODE`: any 8 or more characters.
- `SESSION_SECRET`: 32 random bytes in base64, for example from `openssl rand -base64 32`. `.env.example` also shows a Node one-liner.
- `POSTGRES_PASSWORD` and `SYSTEMCRAFT_DB_PASSWORD`: local passwords of your choice. `DATABASE_URL` uses the same password as `SYSTEMCRAFT_DB_PASSWORD`.

**Secrets** (*Supported on `main`*). The repository and its Pages site are public, and Git history is permanent ([AGENTS.md](../AGENTS.md#security-and-secrets)).

- `.env` is git-ignored. Commit only `.env.example`, with placeholders.
- Never print, log or echo a secret value. At startup the server names a broken environment rule without printing any value ([REPO §9](./implementation/REPO-AND-STANDARDS.md#9-logging-redaction-and-debugging-a124)).
- Real secrets live in the team password manager, host env files (mode 600) and CI secrets managed by E4. Local and preview environments never hold an LLM key.
- If a secret is committed or pushed, stop and tell the owner. Revoke or rotate it first, then remove it.

**Registry** (*Supported on `main`*). Install only from `https://registry.npmjs.org/` (**Registry** in [REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)):

- `pnpm-workspace.yaml` commits the registry, and `.npmrc` is git-ignored.
- If your npm configuration points at a mirror, override it for this project only. Set `npm_config_userconfig` to a file that contains only `registry=https://registry.npmjs.org/`, and set `npm_config_registry` and `pnpm_config_registry` to the same URL.
- Never run `npm config set`, `pnpm config set` or `npm login`.
- Before the first install and after every dependency change, `npm config get registry` and `pnpm config get registry` must print the public URL. `pnpm-lock.yaml` must never name a mirror.

**Local variables.** The values a laptop needs. [REPO §5](./implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration) has the full list, with the preview and T1 values. `.env.example` is on `main`, but nothing reads `.env` before the Day 1 line lands.

| Variable | Local value | Notes | Status |
|---|---|---|---|
| `APP_ENV` | `local` | The server refuses `spike`, which only `tools/probe` accepts | Supported on the Day 1 line |
| `ROLE` | `all` | The server also accepts `api` and `worker`, reserved for the M1 split ([section 6](#6-queue-and-workers)) | Supported on the Day 1 line |
| `PORT`, `LOG_LEVEL` | `3000`, `debug` | | Supported on the Day 1 line |
| `DATABASE_URL` | `postgres://systemcraft:<local-password>@localhost:5432/systemcraft` | The least-privilege `systemcraft` role ([section 4](#4-database)) | Supported on the Day 1 line |
| `APP_ACCESS_CODE`, `SESSION_SECRET` | As above | Day 1 sign-in and the session cookie ([section 5](#5-authentication-setup)) | Supported on the Day 1 line |
| `LLM_TRANSPORT` | `fixture` | Labelled synthetic responses; no model call | Supported on the Day 1 line |
| `POSTGRES_PASSWORD`, `SYSTEMCRAFT_DB_PASSWORD` | Local passwords | Read only by Docker Compose (`--env-file .env`), never by the app | Supported on the Day 1 line |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `MODEL_ROUTES`, `NODE_EXTRA_CA_CERTS`, `JUDGE_ACCESS_CODE` | Absent | T1 only. The server refuses to start locally when any of them is set | Supported on the Day 1 line |

**Proposed M1 variables.** None of these exists yet ([REPO §5](./implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)).

| Variable | Local value | Notes | Status |
|---|---|---|---|
| `EMAIL_TRANSPORT` | `file` | On `APP_ENV=local` only, writes each email to `.local/mail/`, which is git-ignored and Docker-ignored. It never writes links to the server log. The server refuses to start with `file` anywhere else, where the value is `smtp` ([ACC-01](./implementation/modules/17-accounts.md#acc-01)) | Proposed (M1) |
| `SMTP_URL` | Absent | Used by the `smtp` transport. A secret, redacted everywhere. Without it, recovery falls back to reset links issued by a platform administrator ([section 5](#5-authentication-setup)) | Proposed (M1) |
| `EMAIL_FROM` | Any address | The sender of account emails | Proposed (M1) |
| `PUBLIC_BASE_URL` | `http://localhost:5173` | Absolute links in emails; the token stays in the URL fragment | Proposed (M1) |
| `WORKER_CONCURRENCY` | `1` | Multiplies each job class's per-process concurrency on `ROLE=worker` ([OPS-01](./implementation/modules/18-operations.md#ops-01)) | Proposed (M1) |
| `PROVIDER_KEYS_KEK` | 32 random bytes, base64, generated like `SESSION_SECRET` | Seals workspace AI provider keys ([KEY-02](./implementation/modules/22-provider-keys.md#key-02)). A secret. Without it, workspace keys are unavailable; a malformed value stops the server. Changing it makes the keys already stored unreadable | Proposed (M1) |
| `PROVIDER_KEYS_KEK_ID` | `k1` | The label stored with each sealed key, for rotation | Proposed (M1) |

**Settings, not variables** (*Proposed (M1)*). M1 moves some configuration into platform settings, which platform administrators change in the admin console ([PLATFORM §13](./PLATFORM-ARCHITECTURE.md#13-configuration)):

- model routing moves from the `MODEL_ROUTES` and `OPENAI_MODEL_ROUTES` variables to the setting `ai.routes`, per provider type, seeded on first start: `crest` from `MODEL_ROUTES`, and `openai` from the OpenAI routes of [A§2.2](./ARCHITECTURE.md#22-technique-assessment) (`gpt-6-luna`, `gpt-6.2-sol`, `gpt-6.3-astra`; errata 2026-12-21) ([ADM-05](./implementation/modules/16-administration.md#adm-05));
- feature flags cover only the new M1 features: `features.approaches`, `features.discussions`, `features.approvals`, `features.community`, `features.passwordRecovery` and `features.providerKeys`. Live collaboration and the AI assistant cannot be switched off;
- `ai.providers` and `ai.platformKey.enabled` decide which workspace AI provider keys are offered and whether the platform key serves workspaces without one ([PLATFORM §13.5](./PLATFORM-ARCHITECTURE.md#135-workspace-ai-provider-keys-d-44)).

## 4. Database

**Start and migrate** (*Supported on the Day 1 line*). PostgreSQL 16 runs in Docker Compose, from `infra/docker-compose.yml` with the development override `infra/docker-compose.dev.yml`:

```sh
pnpm db:up        # PostgreSQL 16, published on 127.0.0.1:5432 only
pnpm db:migrate   # applies the Drizzle migrations in database/migrations
```

- `pnpm db:down` stops the database; the data volume stays.
- On an empty data volume, `database/init` creates the least-privilege `systemcraft` role (`NOSUPERUSER NOCREATEDB NOCREATEROLE`) and its database. `POSTGRES_PASSWORD` belongs to the PostgreSQL superuser and is used only by that script ([REPO §5](./implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration), [§10](./implementation/REPO-AND-STANDARDS.md#10-docker-compose-and-caddy)).
- The server never migrates on start. Run `pnpm db:migrate` after `pnpm db:up` and after pulling a new migration; until then `/readyz` reports `migrations pending` ([Platform: configuration and startup rules](./implementation/modules/01-platform.md#configuration-and-startup-rules)).
- After a schema change, `pnpm db:generate` writes the migration. A pull request carries at most one migration ([modules §4.5](./implementation/modules/README.md#45-shared-files-and-composition-roots)).

**Expand, then contract** (*Proposed (M1)*). The hackathon's Drizzle migrations are forward-only. M1 adds this rule so that a deploy can roll back to the previous image tag without a database restore ([OPS-06](./implementation/modules/18-operations.md#ops-06), [PLATFORM §18](./PLATFORM-ARCHITECTURE.md#18-production-readiness)):

- additive migrations (expand) deploy before the code that uses them;
- destructive steps (contract) follow one release later;
- a CI check flags destructive SQL, such as `DROP`, `ALTER … TYPE` or `SET NOT NULL` without a default, unless it is labelled as a contract step.

**Row-level security** (*Planned (hackathon)*). Row-level security is the last of three isolation layers, and it holds only under a role that cannot bypass it ([IAM-06](./implementation/modules/07-identity.md#iam-06), [PLATFORM §4.4](./PLATFORM-ARCHITECTURE.md#44-isolation)):

- the application's database role owns no table and has no `BYPASSRLS`;
- only the job dispatcher, the sweeper and boot reclaim use `withSystem`;
- keep `DATABASE_URL` on the `systemcraft` role, and never point the app at the superuser.

**Reset** (*Supported on the Day 1 line*). To start again from an empty database, run **Reset the local database** from [REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01). It deletes the data volume and every local row. [Section 9](#the-database-needs-a-reset) lists when you need it.

## 5. Authentication setup

**Day 1: access codes** (*Supported on the Day 1 line*). There are no accounts yet ([Identity: access, sessions and scopes](./implementation/modules/07-identity.md#access-sessions-and-scopes)).

- Open `http://localhost:5173`. Without a session, the app sends you to `/login`.
- Enter the `APP_ACCESS_CODE` value from your `.env`. A match opens a team session.
- The session cookie is keyed by `SESSION_SECRET` and expires after 12 hours.
- `JUDGE_ACCESS_CODE` exists only on T1, so there is no judge sign-in locally.

**Accounts** (*Planned (hackathon)*). Accounts and workspaces are decided (D-31) and arrive with [IAM-03](./implementation/modules/07-identity.md#iam-03) and [IAM-07](./implementation/modules/07-identity.md#iam-07):

- you sign up with an email and a password at `/signup`; `/signin` replaces the Day 1 `/login` page;
- sign-up is open on `local`. On the preview and T1 it needs an invitation or the team access code (`APP_ACCESS_CODE`), so no new variable is added;
- sign-up without an invitation creates "<name>'s workspace", with the new user as its owner;
- judges keep the access-code path, as a guest session in the Judges workspace.

**The sign-up setting** (*Proposed (M1)*). The gate becomes the platform setting `auth.signup`. `auth.signup = open` is allowed only on `APP_ENV=local`. The preview and T1 keep the D-31 gate: an invitation or the team code.

**First platform administrator** (*Proposed (M1)*). An operator with database access grants the role with a bootstrap command ([ADM-03](./implementation/modules/16-administration.md#adm-03)). Locally you are that operator: sign up, then grant the role to your own account.

```sh
pnpm admin:grant --email <address>    # pnpm admin:revoke --email <address> removes the role
```

- Every grant and revocation is audited, and the last platform administrator cannot be removed.
- A platform administrator manages workspaces and settings in the admin console (`/admin`), and sees workspace content only when invited as a member.

**Email and password recovery** (*Proposed (M1)*). The local transport is `EMAIL_TRANSPORT=file`: on `APP_ENV=local` only, the server writes each email to the git-ignored folder `.local/mail/` and never writes links to its log ([ACC-01](./implementation/modules/17-accounts.md#acc-01)). Never use `file` outside `local`; the server refuses to start with it there. To test password recovery ([ACC-02](./implementation/modules/17-accounts.md#acc-02), [PLATFORM §3.3](./PLATFORM-ARCHITECTURE.md#33-authentication-flows)):

1. In `.env`, set `EMAIL_TRANSPORT=file`, `EMAIL_FROM` to any address and `PUBLIC_BASE_URL=http://localhost:5173`, then restart the server. Recovery by email also needs `features.passwordRecovery` (on by default) and `auth.recovery = email`.
2. Open `/forgot-password` and submit your account's email. The reply is the same whether or not the account exists.
3. Open the newest file in `.local/mail/` and follow its link, `PUBLIC_BASE_URL/reset-password#<token>`. The token is minted when the email job runs, and only its hash is stored. The link works once, for 30 minutes.
4. Choose a new password of at least 10 characters. The reset ends every session of the account, so sign in again.

**Reset links without email** (*Proposed (M1)*). When `auth.recovery = admin_link`, only a platform administrator issues a single-use reset link, after verifying the person outside the system. Workspace owners and admins cannot.

## 6. Queue and workers

**No Redis** (*Planned (hackathon)*; unchanged in *Proposed (M1)*). There is no Redis to install. Background jobs use pg-boss inside PostgreSQL, and the `jobs` table is the transactional outbox and the only owner of attempts and leases (GD-17). The job runner arrives with [JOB-01](./implementation/modules/08-jobs.md#job-01); the Day 1 line has none yet. Redis was evaluated for M1 and not selected ([PLATFORM §12.3](./PLATFORM-ARCHITECTURE.md#123-queue-and-persistence-why-postgresql-not-redis)).

**One process locally** (*Supported on the Day 1 line*). `ROLE=all` is the local default, and `pnpm dev` keeps it: one process serves the API and, once the runner lands, also runs the jobs. The server accepts `all`, `api` and `worker`; `api` and `worker` are reserved for M1.

**Separate API and worker processes** (*Proposed (M1)*). Workers are the same image with `ROLE=worker`: they run the dispatcher, the job handlers and the system queues for emails and workspace purges. `ROLE=api` serves HTTP and WebSocket ([OPS-01](./implementation/modules/18-operations.md#ops-01), [PLATFORM §12.4](./PLATFORM-ARCHITECTURE.md#124-workers)). To run the two roles as separate local processes, use two terminals:

```sh
pnpm dev:api       # the API role
pnpm dev:worker    # the worker role
```

- **Concurrency.** It is per process and per job class: by default 2 interactive LLM jobs, 4 search jobs and 1 batch job, each multiplied by `WORKER_CONCURRENCY`. Provider limits are shared across processes, so more workers never mean more gateway calls.
- **Graceful shutdown.** On SIGTERM a worker stops claiming jobs, finishes or checkpoints its running steps within 30 seconds, then releases its leases. The interrupted job stays resumable; it does not fail.
- **Heartbeats.** Each worker updates its heartbeat row every 15 seconds. `/readyz` fails for `ROLE=worker` when the heartbeat is stale, and the admin job monitor lists live workers ([OPS-04](./implementation/modules/18-operations.md#ops-04)).
- **Admission control.** Limits apply before a job is queued; a full queue returns `429 E_QUEUE_FULL` or `503 E_BUSY`, each with `Retry-After` ([PLATFORM §12.5](./PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)). The setting `limits.maxQueueWaitSec` (default 300) refuses a request whose estimated wait exceeds it, with `503 E_BUSY` and `Retry-After`.

## 7. Local development workflow

**Run the app** (*Supported on the Day 1 line*). With `.env` filled in and the database migrated:

```sh
pnpm dev    # web http://localhost:5173 (proxies /api to :3000); server http://localhost:3000
```

- `pnpm dev` starts the web app (Vite, port 5173) and the server (`tsx watch`, port 3000) together. Vite proxies `/api` to the server, and SSE passes through ([REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)).
- The server loads the root `.env`; restart `pnpm dev` after you change it.
- Sign in at `http://localhost:5173` ([section 5](#5-authentication-setup)).
- To run the built image instead, use **The whole stack in containers** from [REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01).

**AI without a model** (*Supported on the Day 1 line*). With `LLM_TRANSPORT=fixture`, AI requests are answered from labelled fixtures in `ai/fixtures/<task>/<scenarioId>/<attempt>.json`. Nothing calls a model, the "Simulated AI" label stays visible, and nobody needs gateway access to develop.

- `pnpm fixtures:new <task> <scenarioId>` writes a validated fixture skeleton and never overwrites a file.
- `pnpm llm:try "<requirement>"` runs one extraction through `LLMClient`, with the transport set in `.env`.
- Never send manual or ad hoc prompts to the gateway. `pnpm probe`, live evaluation runs, `pnpm ledger:opening` and deploys need an explicit request from the owner ([AGENTS.md](../AGENTS.md#commands)).

**OpenAI with your own key** (*Supported on the Day 1 line; routes changed by errata 2026-12-21*). The team uses OpenAI for now. To test the AI code on real models locally, set `LLM_TRANSPORT=direct`, `LLM_PROVIDER=openai`, your own `OPENAI_API_KEY` (your spend, never the team's key) and `OPENAI_MODEL_ROUTES`, as the comments in `.env.example` describe. The routes to use are the OpenAI routes of [A§2.2](./ARCHITECTURE.md#22-technique-assessment): `gpt-6-luna` for `extract` and `advisor_plan`; `gpt-6.2-sol` for `topology`, `architect_moves`, `advisor_answer`, `report`, `draft_explain` and `architect_explain`; `gpt-6.3-astra` for `review`. A route is accepted only for a model with a rate in `ai/llm/config/rates.openai.json`. Until the LLM module's next slice adds these models to that file and to the `.env.example` example, the Day 1 line keeps its current example routes.

**Workspace AI provider keys** (*Proposed (M1)*). Owners and admins enter a provider type (Crest gateway or OpenAI), an API endpoint and an API key in Settings → AI provider; there are no model fields ([KEY-04](./implementation/modules/22-provider-keys.md#key-04)). To develop and test the feature locally:

- keep `LLM_TRANSPORT=fixture`. The fixture transport answers the key check (`GET <endpoint>/models`) and every call, and checks only the form of the endpoint, so dummy values work: any `https` URL with a host name, such as `https://fixture.example/v1`, and any key-shaped value, such as `sk-fixture-0000000000000000`;
- the endpoint rules (public hosts only, no redirects) are tested with the KEY-02 fixtures, not by pointing the app at internal addresses;
- set `PROVIDER_KEYS_KEK` in `.env` (proposed variables above);
- never paste a real provider key into a local or preview instance. The preview offers no workspace keys at all, because it makes no live calls, and the Crest option appears only on approved Crest hosts.

**Live editing** (*Planned (hackathon)*). Live collaboration (D-32) runs over a WebSocket at `/api/collab`, inside the API process ([COL-02](./implementation/modules/12-collaboration.md#col-02)). On the preview, Caddy passes WebSockets through. To test it, open the same project in two browsers and check that each shows the other's edits. **Known gap:** the Day 1 Vite proxy forwards HTTP and SSE, not WebSockets. Local live editing through `pnpm dev` will also need WebSocket forwarding for `/api/collab` (`ws: true` in `server.proxy`). The collaboration slices do not specify it yet; add it with COL-02.

**One slice, one branch, one pull request** (*Planned (hackathon)*). The full rules are in [modules §4](./implementation/modules/README.md#4-working-rules):

- a slice is one module and one outcome, with its tests and the documents it changes;
- branch from `main` as `<module>/<slice-id>-<slug>`, for example `engine/eng-08-queue-fluid`, and keep the branch under a day;
- rebase with `git rebase origin/main`, and push a rebased branch with `git push --force-with-lease`, never `--force`;
- keep the pull request under 400 changed lines where possible, with the title `type(<module>): <slice ID> summary`;
- it is squash-merged once CI is green and the module owner approves.

**When commands change** (*Supported on `main`*). When a change alters setup, commands, paths or validation, update [AGENTS.md](../AGENTS.md) and this guide in the same pull request. `AGENTS.md` lists only scripts that exist; each new script is added in the change that creates it.

## 8. Running tests

Before every pull request, run what CI runs ([AGENTS.md](../AGENTS.md#commands)). [REPO §8](./implementation/REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2) lists every CI stage and the day it starts blocking merges.

| Command | What it runs | Status |
|---|---|---|
| `pnpm lint` | ESLint and the Prettier check. `pnpm format` rewrites files with Prettier | Supported on `main` |
| `pnpm typecheck` | `tsc --noEmit` for each package; the Day 1 line also checks `tests/e2e/` | Supported on `main` |
| `pnpm lint:layers` | The layer rules, through dependency-cruiser ([REPO §3](./implementation/REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)) | Supported on `main` |
| `pnpm test` | Vitest unit and integration tests. One package: `pnpm --filter @systemcraft/<package> test` | Supported on `main` |
| `pnpm build` | Builds every package, as CI does | Supported on `main` |
| `pnpm contracts` | The CONTRACTS §10 checks that exist so far, including OpenAPI drift | Supported on the Day 1 line |
| `pnpm openapi:gen`, `pnpm fixtures:api` and `pnpm bundles:manifest`, each with `--check` | Fail when a generated artefact is stale | Supported on the Day 1 line |
| `pnpm test:e2e` | Playwright journeys against the built server on port 3000, with the fixture transport. Run `pnpm build` first | Supported on the Day 1 line |
| The T-25 isolation suite, inside `pnpm test` | Two workspaces: every route with an ID, every stream and the live document return 404 across them ([IAM-06](./implementation/modules/07-identity.md#iam-06)) | Planned (hackathon) |
| `pnpm test:golden` | The oracle goldens (T-01) | Planned (hackathon) |
| `pnpm test:property` | fast-check properties (T-03, T-07, T-26) | Planned (hackathon) |
| `pnpm load:run <phase>` | One k6 load-test phase from `tests/load/` against a staging stack, with the fixture transport, injected latency and synthetic `429`s ([OPS-05](./implementation/modules/18-operations.md#ops-05)) | Proposed (M1) |
| `infra/backup/restore-drill.sh` | The monthly restore drill: restores the nightly dump into a scratch database and reports its timings ([OPS-06](./implementation/modules/18-operations.md#ops-06)) | Proposed (M1) |

- **Database tests** (*Supported on the Day 1 line*). They need a migrated database at `DATABASE_URL` (`pnpm db:up && pnpm db:migrate`). Without one they skip locally, visibly, and fail in CI.
- **End-to-end tests** (*Supported on the Day 1 line*). Install Chromium once with `pnpm exec playwright install chromium`. `pnpm test:e2e` reads `APP_ACCESS_CODE`, `SESSION_SECRET` and the migrated `DATABASE_URL` from the environment or `.env`.
- **Load tests and restore drills** (*Proposed (M1)*). k6 is an external tool, not a project dependency. The load tests spend nothing and need no gateway, and their results go to `evidence/`, which is never committed. No load test or restore drill has been run.
- **Validation scenarios** (*Planned (hackathon)* and *Proposed (M1)*). The planned scenarios are in [TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md). None has been executed.

## 9. Troubleshooting

### Registry or certificate errors

*Supported on `main`.*

- Check `npm config get registry`, `pnpm config get registry` and `npm config get userconfig`. Both registries must be `https://registry.npmjs.org/`.
- If the public registry is unreachable or reports a certificate error, stop and tell the lead.
- Never fall back to a mirror, disable `strict-ssl` or set `NODE_TLS_REJECT_UNAUTHORIZED=0`. TLS checks always stay on.

### Port clashes

*Supported on the Day 1 line.* The project's ports are server 3000, Vite 5173 and PostgreSQL 5432.

- Stop the other process that holds the port rather than changing SystemCraft's ports. The Vite proxy expects the server on 3000.
- `pnpm db:up` publishes PostgreSQL on `127.0.0.1:5432`, so another PostgreSQL on that port blocks it.
- Stop `pnpm dev` before `pnpm test:e2e`. Outside CI, the Day 1 line's `playwright.config.ts` reuses a server that already answers on port 3000, so the tests would run against the development server instead of the build.

### The database needs a reset

*Supported on the Day 1 line.* Run **Reset the local database** from [REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-e4-d1-01); it deletes every local row. Reset when:

- you changed `POSTGRES_PASSWORD` or `SYSTEMCRAFT_DB_PASSWORD` after the first `pnpm db:up`, because `database/init` runs only on an empty data volume;
- `pnpm db:migrate` refuses to run because an applied migration's file has changed or gone (drift), for example after switching between branches whose migrations differ;
- you want to start again from an empty database.

### The docs preview looks out of date

*Supported on `main`.*

- GitHub Pages publishes `docs/` from `main` only. Changes on any other branch show only in a local preview of that checkout.
- The local server shows the branch you have checked out. After `git switch`, reload the page, bypassing the browser cache if it still looks old.
- Keep `docs/.nojekyll`. Without it, Pages runs Jekyll, which mangles the `{{eng:…}}` placeholders and breaks the `.md` links.

### A documented script is missing

*Supported on `main`.* A script named in the docs may not have landed on your branch yet.

- Check `package.json` on your branch and the script's label in [section 2](#2-get-the-code-and-preview-the-docs).
- Scripts labelled **Supported on the Day 1 line** need that branch until the Day 1 merge.
- **Planned (hackathon)** and **Proposed (M1)** scripts do not exist yet. Each arrives with its task, which also adds it to `AGENTS.md`. Until then, report the check as not run, never as passing.
