# SystemCraft · Developer setup guide

Everything a new developer needs: the tech stack, how to set up a laptop (macOS or Windows) with **one command and no Docker**, how to run and test the app every day, how to switch the AI between simulated, your own OpenAI key and the Crest gateway, and how to run it on the Crest VM.

> **Status: design phase.** No product code exists yet. Today the repository holds the documentation and an empty tooling scaffold. The setup scripts, `pnpm dev` and the rest of this guide are **specified** and arrive with the platform slices ([PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04), [PLT-05](./implementation/modules/01-platform-and-operations.md#plt-05), [PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)). See [What works today](#7-what-works-today). Never report a command as working unless you ran it.

**Contents.** [1 Tech stack](#1-tech-stack) · [2 Quick start](#2-quick-start) · [3 AI configuration](#3-ai-configuration) · [4 Everyday commands](#4-everyday-commands) · [5 Running tests](#5-running-tests) · [6 Run on the Crest VM](#6-run-on-the-crest-vm) · [7 What works today](#7-what-works-today) · [8 Rules for developers](#8-rules-for-developers) · [9 Troubleshooting](#9-troubleshooting)

## 1. Tech stack

One language (TypeScript) end to end, in one monorepo. Versions marked "pinned" are enforced; the rest are fixed in the lockfile. The design reasons are in [ARCHITECTURE §4.9](./ARCHITECTURE.md#49-technology-stack).

| Layer | Technology | Used for |
|---|---|---|
| Runtime and tooling | **Node.js 26** (pinned in `.nvmrc`), **pnpm 12.30.1** (pinned in `packageManager`), Turborepo, TypeScript (strict) | Running everything, installing, building and caching |
| Frontend | React 19, Vite, React Flow (`@xyflow/react`), elkjs, Zustand + Immer + zundo, TanStack Query, Tailwind CSS + shadcn/ui, Recharts, Comlink, html-to-image, jsPDF | Canvas, palette, panels, undo, the in-browser engine worker, charts, exports |
| Backend | Fastify, server-sent events, `@fastify/websocket`, Piscina (worker threads), pino (logging), Zod | API, live job progress, heavy calculations off the main thread, validation |
| Database and jobs | **PostgreSQL 16**, Drizzle ORM, pg-boss (jobs in PostgreSQL, no Redis) | Projects, versions, runs, jobs, traces, budget ledger |
| Local database | `embedded-postgres` (real PostgreSQL 16 binaries, started by `pnpm dev`) | Local development **without Docker** ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)) |
| Real-time collaboration | Yjs with Hocuspocus | Several people editing one diagram live |
| AI | The official `openai` npm SDK behind one `LLMClient` | Any OpenAI-compatible endpoint: the Crest LiteLLM gateway (Claude models) or OpenAI ([09 AI gateway](./implementation/modules/09-ai-gateway-and-providers.md)) |
| Shared | Zod schemas in `core/domain`, `@noble/hashes` (SHA-256) | One data contract for browser and server; identical result hashes |
| Tests | Vitest, fast-check (property tests), Playwright (end to end) | Unit, property, golden, cross-runtime and journey tests |
| Code quality | ESLint, Prettier, dependency-cruiser (layer rules) | Enforced in CI on every pull request |
| Deployment | Docker, Docker Compose, Caddy (HTTPS) | The protected preview and the Crest VM; optional locally |

**Repository layout** ([REPO §1](./implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)): `frontend/`, `backend/`, `database/`, `ai/`, `core/` (the pure engine and its data), `tests/`, `tools/`, `infra/` (Docker, Compose, Caddy), `scripts/` (setup and VM scripts) and `docs/` (documentation only). Each module from the [module map](./implementation/modules/README.md#2-module-map) has its own folder inside each layer.

## 2. Quick start

### 2.1 Before you start

| You need | macOS | Windows |
|---|---|---|
| Git | Preinstalled, or `xcode-select --install` | [Git for Windows](https://git-scm.com/download/win) |
| A terminal | Terminal or iTerm | PowerShell 5.1 or 7 (or WSL2, which then follows the macOS steps) |
| Internet access to `registry.npmjs.org` | Yes | Yes |

You do **not** need Node, pnpm, Docker or PostgreSQL: the setup command installs Node and pnpm into the project if they are missing, and the app runs its own embedded PostgreSQL.

### 2.2 Set up (once)

**macOS or Linux:**

```sh
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
./scripts/setup.sh                 # add --with-openai to enter your own OpenAI key
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1    # add -WithOpenAI to enter your own OpenAI key
```

The command is safe to run again; each step is skipped when it is already done ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)):

1. Installs Node 26 and pnpm 12.30.1 if missing (with `fnm`, or into the project's `.toolchain/` folder; no admin rights needed).
2. Makes this project install from the public npm registry, even if your laptop points npm at a company mirror. Your global npm settings are never changed.
3. Finds your company's TLS root certificate (for example Zscaler) and saves it in `.toolchain/certs/`, so installs and AI calls work behind the company proxy.
4. Installs the dependencies.
5. Creates `.env` with generated secrets and **simulated AI**.
6. Creates the local database, applies the migrations and loads the sample projects.
7. Runs `pnpm doctor` and prints the next step.

### 2.3 Run (every day)

```sh
pnpm dev
```

- Opens the web app on **http://localhost:5173** and the API on port 3000, and starts the embedded database. `Ctrl+C` stops all three.
- Sign in with the `APP_ACCESS_CODE` printed by the setup command (it is in your `.env`). Once accounts exist ([06 Accounts](./implementation/modules/06-accounts-workspaces-and-access.md)), sign up at `/signup` instead.
- Open the **I1** sample: PostgreSQL shows 80% Warning. Drag the cache hit ratio to 60% and it turns red. If you see that, your setup works.

### 2.4 Prefer your own PostgreSQL or Docker?

Set `DATABASE_URL` in `.env` and the embedded database is not started:

| Option | How |
|---|---|
| Embedded (default) | Leave `DATABASE_URL` unset. Data lives in `.toolchain/pgdata`; `pnpm db:reset` starts again from empty |
| Your own PostgreSQL 16 | Homebrew `postgresql@16`, Postgres.app, or the Windows installer; set `DATABASE_URL=postgres://systemcraft:<password>@localhost:5432/systemcraft` |
| Docker | `pnpm db:up` starts the Compose `db` service on `127.0.0.1:5432`; set `DATABASE_URL` as above ([REPO §7](./implementation/REPO-AND-STANDARDS.md#7-local-development-setup-after-the-platform-slices)) |

### 2.5 Manual setup (if the script cannot run)

```sh
nvm install && nvm use                       # or install Node 26 directly
npm install -g pnpm@12.30.1                  # Node 25+ no longer bundles Corepack
npm config get registry                      # must print https://registry.npmjs.org/
pnpm install --frozen-lockfile
cp .env.example .env                         # then fill APP_ACCESS_CODE and SESSION_SECRET (openssl rand -base64 32)
pnpm db:migrate && pnpm samples:load         # uses the embedded database, or DATABASE_URL if set
pnpm doctor
pnpm dev
```

## 3. AI configuration

The app talks to **any OpenAI-compatible endpoint** through the `openai` SDK. Switching provider is **only a change in `.env`**, never a code change ([09 AI gateway, provider configuration](./implementation/modules/09-ai-gateway-and-providers.md)).

| Variable | Meaning |
|---|---|
| `LLM_TRANSPORT` | `fixture` = simulated AI (default, free, no key); `direct` = real model calls |
| `LLM_BASE_URL` | The provider's origin, without `/v1` (the SDK adds it) |
| `LLM_API_KEY` | The bearer token |
| `LLM_MODEL_ROUTES` | JSON: task profile (`fast`, `design`, `explain`, `critic`) → primary and fallback model |
| `LLM_TOKEN_PARAM` | `max_tokens` for the Crest gateway, `max_completion_tokens` for OpenAI |
| `LLM_CA_BUNDLE` | Extra CA certificates, **added** to the normal trusted roots: the Crest `CDSYS-CA-bundle.crt`, or your company root on a company laptop |
| `LLM_BUDGET_USD` | Hard spending cap; required with `direct` |

**Simulated AI (default).** `LLM_TRANSPORT=fixture`. AI answers come from labelled fixtures, nothing is charged, and the "Simulated AI" banner stays visible. This is all you need for most work.

**Your own OpenAI key** (your money, never the team's key). Run the setup with `--with-openai`, or set:

```sh
LLM_TRANSPORT=direct
LLM_BASE_URL=https://api.openai.com
LLM_API_KEY=<your OpenAI key>
LLM_MODEL_ROUTES=<copy the OpenAI example from .env.example>
LLM_TOKEN_PARAM=max_completion_tokens
LLM_BUDGET_USD=10
# company laptop behind Zscaler: the setup command already set this
LLM_CA_BUNDLE=.toolchain/certs/corporate-root.pem
```

**The Crest gateway** (Claude models, the team's $10 budget). Only on the Crest VM (T1) and the approved probe machine, never on a laptop or the preview. It needs the Crest VPN, the gateway host mapping and the CA bundle from [hackathon2_api_sop.md](./hackathon2_api_sop.md). The values below are placeholders; the real ones live in the team password manager, never in Git:

```sh
LLM_TRANSPORT=direct
LLM_BASE_URL=<crest-gateway-origin>
LLM_API_KEY=<team key>
LLM_MODEL_ROUTES=<the Hack-C-… routes from .env.example>
LLM_TOKEN_PARAM=max_tokens
LLM_CA_BUNDLE=/run/secrets/CDSYS-CA-bundle.crt
LLM_BUDGET_USD=10
```

`pnpm doctor` checks the connection with the free `GET /v1/models` call. It costs no tokens.

## 4. Everyday commands

| Task | Command |
|---|---|
| Start everything | `pnpm dev` |
| Check your machine | `pnpm doctor` |
| Apply new migrations after `git pull` | `pnpm db:migrate` |
| Start the local database from empty | `pnpm db:reset` |
| Create a migration after a schema change | `pnpm db:generate` (one migration per pull request) |
| Regenerate committed files | `pnpm openapi:gen && pnpm bundles:manifest && pnpm samples:build && pnpm docs:gen` |
| New AI fixture skeleton | `pnpm fixtures:new <task> <scenarioId>` |
| Preview the documentation site | `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs`, then open http://127.0.0.1:8080/ |
| The whole stack in containers | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build` |

## 5. Running tests

Before every pull request, run what CI runs:

```sh
pnpm lint && pnpm typecheck && pnpm lint:layers && pnpm test && pnpm build
```

| Command | What it runs |
|---|---|
| `pnpm test` | Unit and integration tests. One package: `pnpm --filter @systemcraft/<package> test` |
| `pnpm test:golden` | The engine's golden cases (T-01) |
| `pnpm test:property` | Property tests (T-03, T-07, T-26) |
| `pnpm test:e2e` | Playwright journeys against a built server with simulated AI. First time: `pnpm exec playwright install chromium`; run `pnpm build` first and stop `pnpm dev` |
| `pnpm contracts` | The contract checks of [CONTRACTS §10](./implementation/CONTRACTS.md) |

Database tests use the same embedded database (or `DATABASE_URL`). The full CI stage list is in [REPO §8](./implementation/REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2).

## 6. Run on the Crest VM

On the VM, always use **Docker Compose**: the same image as CI and the preview, with health checks, restarts and backups. The full step-by-step runbook (prerequisites, env files, CA bundle, host mapping, first start, update, roll back) is [Set up the Crest VM](./implementation/modules/01-platform-and-operations.md#set-up-the-crest-vm). With [PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14) it becomes one command per operation:

| Task | Command |
|---|---|
| First start (after the env files and CA bundle are in place) | `./scripts/vm.sh up` |
| Deploy a new image | `./scripts/vm.sh update <image>` |
| Go back to the previous image | `./scripts/vm.sh rollback` |
| Health and versions | `./scripts/vm.sh status` |
| Logs | `./scripts/vm.sh logs [service]` |

The first promotion of a release to T1 follows [PLT-10](./implementation/modules/01-platform-and-operations.md#plt-10) step by step, because the budget ledger must be opened between migrating and starting the app.

## 7. What works today

| Works now | Arrives with |
|---|---|
| The documentation site (section 4, last rows) | — |
| `pnpm install`, `build`, `typecheck`, `lint`, `lint:layers`, `format` and `test` on the empty scaffold (after installing Node 26 and pnpm 12.30.1 yourself, as in 2.5) | — |
| `scripts/setup.*`, `pnpm doctor`, the embedded database, `pnpm db:reset`, `pnpm samples:load` | [PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13) |
| `pnpm dev`, `db:migrate`, `db:generate`, `db:up` | [PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04), [PLT-05](./implementation/modules/01-platform-and-operations.md#plt-05) |
| The tests and generators in sections 4 and 5 | The slices that add them ([roadmap](./implementation/ROADMAP.md)) |
| `scripts/vm.sh` | [PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14) |

If a command in this guide is missing from `package.json`, it has not been built yet: report the check as not run, never as passing.

## 8. Rules for developers

- **Where to start.** Read the [module map](./implementation/modules/README.md), pick a slice from the [roadmap](./implementation/ROADMAP.md), then read its module's **Requirements** section and the slice.
- **One slice, one branch, one pull request.** Branch from `main` as `<module>/<slice-id>-<slug>` (for example `engine/eng-08-queue-fluid`), keep it short-lived, rebase with `git rebase origin/main`, push with `--force-with-lease` (never `--force`), and keep it under about 400 changed lines ([module rules](./implementation/modules/README.md#4-working-rules)).
- **Secrets.** The repository and its site are public, and Git history is permanent. `.env` is git-ignored; commit only `.env.example` with placeholders. Never commit a key, the gateway origin or host mapping, or the CA bundle. Never print a secret. If one is pushed, rotate it first, then remove it ([AGENTS.md](../AGENTS.md#security-and-secrets)).
- **Registry.** Install only from `https://registry.npmjs.org/`; never run `npm config set`, `pnpm config set` or `npm login`, and never disable TLS checks.
- **No ad hoc AI calls** to the Crest gateway. Live evaluation runs, `pnpm probe` and deploys need an explicit request ([AGENTS.md](../AGENTS.md#commands)).
- **Keep docs current.** A change to setup, commands or paths updates this guide and `AGENTS.md` in the same pull request.
- Code lives outside `docs/`; `docs/` is documentation only and is published from `main`.

## 9. Troubleshooting

Run `pnpm doctor` first: it names the problem and its fix.

| Problem | Fix |
|---|---|
| `npm install` fails with a certificate or `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` error | Your company proxy (for example Zscaler) re-signs HTTPS. Re-run the setup command, which exports the company root to `.toolchain/certs/`. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` |
| Packages come from a company mirror, or the lockfile names one | Re-run setup; check `npm config get registry` prints `https://registry.npmjs.org/` |
| Port 3000, 5173 or 5432 is in use | Stop the other process. For the embedded database only, you may set `EMBEDDED_PG_PORT` in `.env` |
| `/readyz` says `migrations pending` | `pnpm db:migrate` |
| `migrations drifted`, or you want a clean database | `pnpm db:reset` (embedded) or reset your own database; this deletes local data |
| AI calls fail with a certificate error | Set `LLM_CA_BUNDLE` to your company root (laptop) or the Crest CA bundle (VM) |
| OpenAI returns `Unsupported parameter: 'max_tokens'` | Set `LLM_TOKEN_PARAM=max_completion_tokens` |
| Crest gateway: `key not allowed to access model` | Use the `Hack-C-` model names in `LLM_MODEL_ROUTES` |
| Crest gateway: cannot connect | Connect the VPN and check the gateway host mapping on the VM ([SOP](./hackathon2_api_sop.md)) |
| The server refuses to start | It names the broken rule (never the value); fix `.env` per [configuration and startup rules](./implementation/modules/01-platform-and-operations.md#configuration-and-startup-rules) |
| The docs preview looks old | GitHub Pages publishes only `main`; locally, reload without cache after switching branches. Keep `docs/.nojekyll` |
| A command in this guide does not exist | See [What works today](#7-what-works-today) |
