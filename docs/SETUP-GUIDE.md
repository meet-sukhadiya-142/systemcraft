# SystemCraft · Developer setup guide

Everything a new developer needs: the tech stack, how to set up a laptop (macOS or Windows) with **one command and no Docker**, how to run and test the app every day, how to switch the AI between simulated, your own OpenAI key and the Crest gateway, and how to run it on the Crest VM.

> **Status: skeleton.** The laptop setup works: `scripts/setup.*`, `scripts/dev.*`, `scripts/teardown.*`, `pnpm doctor`, the embedded PostgreSQL and a minimal server and web app with health checks ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)). Product features, migrations, sample projects and the VM scripts are still **specified only**. See [What works today](#7-what-works-today). Never report a command as working unless you ran it.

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

| You need | macOS or Linux | Windows |
|---|---|---|
| Git | Preinstalled, or `xcode-select --install` | [Git for Windows](https://git-scm.com/download/win) |
| A terminal | Terminal, iTerm or the VS Code terminal (bash or zsh; the scripts run with the system bash 3.2 or later) | Windows PowerShell 5.1 or PowerShell 7 on Windows 10 or later (on arm64, see [2.4](#24-use-your-own-postgresql-or-docker-instead)) |
| Internet access to `registry.npmjs.org` and `nodejs.org` | Yes | Yes |

You do **not** need Node, pnpm, Docker, PostgreSQL, admin rights or `sudo`. Already have Node, nvm or Homebrew? Nothing changes for them: everything goes into the project's own `.toolchain/` folder and is used only by these scripts.

### 2.2 Set up (once)

**macOS or Linux:**

```sh
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
./scripts/setup.sh
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

`-ExecutionPolicy Bypass` applies to this one run only; if your policy already allows local scripts, `.\scripts\setup.ps1` is enough. Both scripts accept `--skip-db` / `-SkipDb` (no embedded PostgreSQL) and `--help` / `-Help`.

The command takes a few minutes the first time and about two seconds after that: every step is skipped when it is already done ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)).

| Step | What happens |
|---|---|
| 1. Check this machine | Platform, and the pinned versions: Node from `.nvmrc`, pnpm from `packageManager` in `package.json` |
| 2. Check the registry | `https://registry.npmjs.org/` must answer over verified TLS |
| 3. Node | Downloads the latest Node 26 for your platform from `nodejs.org`, **verifies its SHA-256 checksum** and unpacks it into `.toolchain/node` |
| 4. pnpm | Installs pnpm 12.30.1 into `.toolchain/pnpm` and writes `.toolchain/env.sh` (`env.ps1` on Windows): the paths, the npm and pnpm caches, the store and the registry, all inside `.toolchain/` |
| 5. Dependencies | `pnpm install --frozen-lockfile` |
| 6. `.env` | Created from `.env.example` with a generated `APP_ACCESS_CODE` and `SESSION_SECRET` and **simulated AI**; readable by you only. An existing `.env` is kept |
| 7. Local database | Initialises the embedded PostgreSQL 16 in `.toolchain/pgdata` (skipped when `DATABASE_URL` is set) |
| 8. Health check | Runs `pnpm doctor`, then prints the next commands |

What it never does: install anything globally, ask for admin rights, edit your shell profile, `PATH`, `~/.npmrc`, nvm or Homebrew, or disable certificate checks. The whole setup is one folder, which `scripts/teardown.*` removes.

**Behind a proxy that re-signs HTTPS** (for example Zscaler): step 2 fails with a certificate error. Export your company root certificate as a PEM file and run the setup with it once; it is copied to `.toolchain/certs/extra-ca.pem` and **added** to Node's trusted roots:

```sh
SYSTEMCRAFT_EXTRA_CA=/path/to/company-root.pem ./scripts/setup.sh
```

```powershell
$env:SYSTEMCRAFT_EXTRA_CA = 'C:\path\to\company-root.pem'; .\scripts\setup.ps1
```

### 2.3 Run (every day)

```sh
./scripts/dev.sh              # Windows: .\scripts\dev.ps1
```

- Starts the embedded PostgreSQL, the API on **http://localhost:3000** and the web app on **http://localhost:5173**. `Ctrl+C` stops all three cleanly; press it twice to force.
- Open http://localhost:5173: the status page shows **Server: OK** and **Database: OK**. If you see that, your setup works. The API answers `GET /healthz` (process alive) and `GET /readyz` (database reachable).
- To run any other command with the project's Node and pnpm, use `--run` (`-Run` on Windows):

  ```sh
  ./scripts/dev.sh --run pnpm test
  ./scripts/dev.sh --run pnpm doctor
  ```

- Or load the toolchain into your current terminal once, then use `pnpm` directly. This changes only that terminal:

  ```sh
  source .toolchain/env.sh      # Windows: . .\.toolchain\env.ps1
  pnpm dev
  ```

**Start again from nothing.** `./scripts/teardown.sh` (Windows: `.\scripts\teardown.ps1`) lists what it will delete and asks first. It stops the embedded PostgreSQL and removes `.toolchain/` (Node, pnpm, caches, the local database), every `node_modules`, `dist` and `.turbo` folder, and nothing outside the repository. It keeps `.env` unless you add `--all` (`-All`); `--yes` (`-Yes`) skips the question.

### 2.4 Use your own PostgreSQL or Docker instead

Set `DATABASE_URL` in `.env` and the embedded database is not started:

| Option | How |
|---|---|
| Embedded (default) | Leave `DATABASE_URL` unset. Data lives in `.toolchain/pgdata`. To use another port, set `EMBEDDED_PG_PORT` in `.env` |
| Your own PostgreSQL 16 | Homebrew `postgresql@16`, Postgres.app or the Windows installer; set `DATABASE_URL=postgres://systemcraft:<password>@localhost:5432/systemcraft` |
| Docker (personal laptop) | Start any PostgreSQL 16 container on `127.0.0.1:5432` and set `DATABASE_URL` as above. A Compose `db` service and `pnpm db:up` arrive with [PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04) |

The embedded PostgreSQL has builds for macOS (Apple silicon and Intel), Linux and Windows x64, but **not Windows arm64**: there, run `.\scripts\setup.ps1 -SkipDb` and use your own PostgreSQL.

### 2.5 Manual setup (if the script cannot run)

The scripts are the supported path. If one cannot run, do the same by hand (this uses your own Node install):

```sh
node --version                               # must print v26.x (see .nvmrc)
npm install --global pnpm@12.30.1            # Node 25+ no longer bundles Corepack
npm config get registry                      # must print https://registry.npmjs.org/
pnpm install --frozen-lockfile
cp .env.example .env                         # then fill APP_ACCESS_CODE and SESSION_SECRET (openssl rand -base64 32)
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

**Your own OpenAI key** (your money, never the team's key). Edit `.env` by hand (the setup script does not ask for keys):

```sh
LLM_TRANSPORT=direct
LLM_BASE_URL=https://api.openai.com
LLM_API_KEY=<your OpenAI key>
LLM_MODEL_ROUTES=<copy the OpenAI example from .env.example>
LLM_TOKEN_PARAM=max_completion_tokens
LLM_BUDGET_USD=10
# company laptop behind Zscaler: the root you passed as SYSTEMCRAFT_EXTRA_CA
LLM_CA_BUNDLE=.toolchain/certs/extra-ca.pem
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

Planned: `pnpm doctor` will check the connection with the free `GET /v1/models` call, which costs no tokens. Today it checks the toolchain, `.env`, the database and the ports.

## 4. Everyday commands

Run these inside `./scripts/dev.sh --run …` (Windows: `.\scripts\dev.ps1 -Run …`) or after `source .toolchain/env.sh`. Commands marked *planned* arrive with the slices in [What works today](#7-what-works-today).

| Task | Command |
|---|---|
| Start everything | `./scripts/dev.sh` (or `pnpm dev`) |
| Check your machine | `pnpm doctor` |
| Format all files | `pnpm format` |
| Apply new migrations after `git pull` | `pnpm db:migrate` *(planned)* |
| Start the local database from empty | `pnpm db:reset` *(planned)*; today: stop `dev`, delete `.toolchain/pgdata` and re-run setup |
| Create a migration after a schema change | `pnpm db:generate` *(planned; one migration per pull request)* |
| Regenerate committed files | `pnpm openapi:gen && pnpm bundles:manifest && pnpm samples:build && pnpm docs:gen` *(planned)* |
| New AI fixture skeleton | `pnpm fixtures:new <task> <scenarioId>` *(planned)* |
| Preview the documentation site | `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs`, then open http://127.0.0.1:8080/ |
| The whole stack in containers | `docker compose … up --build` *(planned with [PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04))* |

## 5. Running tests

Before every pull request, run what CI runs:

```sh
pnpm lint && pnpm typecheck && pnpm lint:layers && pnpm test && pnpm build
```

| Command | What it runs |
|---|---|
| `pnpm test` | Unit and integration tests. One package: `pnpm --filter @systemcraft/<package> test` |
| `pnpm test:golden` *(planned)* | The engine's golden cases (T-01) |
| `pnpm test:property` *(planned)* | Property tests (T-03, T-07, T-26) |
| `pnpm test:e2e` *(planned)* | Playwright journeys against a built server with simulated AI. First time: `pnpm exec playwright install chromium` (browsers go to `.toolchain/ms-playwright`); run `pnpm build` first and stop `pnpm dev` |
| `pnpm contracts` *(planned)* | The contract checks of [CONTRACTS §10](./implementation/CONTRACTS.md) |

Database tests will use the same embedded database (or `DATABASE_URL`). The full CI stage list is in [REPO §8](./implementation/REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2).

## 6. Run on the Crest VM

On the VM, always use **Docker Compose**, never the laptop scripts: the same image as CI and the preview, with health checks, restarts and backups. The full step-by-step runbook (prerequisites, env files, CA bundle, host mapping, first start, update, roll back) is [Set up the Crest VM](./implementation/modules/01-platform-and-operations.md#set-up-the-crest-vm). With [PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14) it becomes one command per operation:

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
| The documentation site (section 4) | — |
| `scripts/setup.*`, `scripts/dev.*`, `scripts/teardown.*`, `pnpm doctor`, the embedded PostgreSQL, `pnpm dev` (server with `/healthz` and `/readyz`, web status page) | [PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13) (this skeleton) |
| `pnpm build`, `typecheck`, `lint`, `lint:layers`, `format` and `test` | — |
| `db:migrate`, `db:generate`, `db:reset`, `db:up`, `samples:load`, Docker Compose files | [PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04), [PLT-05](./implementation/modules/01-platform-and-operations.md#plt-05) |
| AI settings in `.env`, the doctor's gateway check | [09 AI gateway](./implementation/modules/09-ai-gateway-and-providers.md) |
| The other tests and generators in sections 4 and 5 | The slices that add them ([roadmap](./implementation/ROADMAP.md)) |
| `scripts/vm.sh` | [PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14) |

The macOS scripts are verified end to end. The Windows scripts are parse-checked and analysed for PowerShell 5.1 compatibility but have **not yet run on Windows**: report the first Windows run in the pull request. If a command in this guide is missing from `package.json`, it has not been built yet: report the check as not run, never as passing.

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
| Setup stops at "Checking the public npm registry", or an install fails with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | Your company proxy (for example Zscaler) re-signs HTTPS. Re-run setup with `SYSTEMCRAFT_EXTRA_CA` ([2.2](#22-set-up-once)). Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` |
| Packages come from a company mirror, or the lockfile names one | The scripts force `https://registry.npmjs.org/` for this project only; run pnpm through `scripts/dev.* --run` or after sourcing `.toolchain/env.*` |
| `pnpm: command not found` | The toolchain is local to the project: use `./scripts/dev.sh --run pnpm …` or `source .toolchain/env.sh` first |
| Windows: "running scripts is disabled on this system" | Run it as `powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1` (this run only; no policy change) |
| Windows arm64: no embedded PostgreSQL | Expected; use `-SkipDb` and your own PostgreSQL ([2.4](#24-use-your-own-postgresql-or-docker-instead)) |
| `/readyz` says the database is unreachable | Is `dev` running the embedded database (see its first lines)? If you set `DATABASE_URL`, check that server is up |
| Port 3000, 5173 or 5432 is in use | The doctor names it. Stop the other process; for the embedded database you may set `EMBEDDED_PG_PORT` in `.env` |
| A process keeps running after `Ctrl+C` | Press `Ctrl+C` again to force; `./scripts/teardown.sh` also stops a leftover embedded PostgreSQL |
| `/readyz` says `migrations pending` *(once migrations exist)* | `pnpm db:migrate` |
| You want a clean database | Stop `dev`, delete `.toolchain/pgdata` and re-run setup (later: `pnpm db:reset`); this deletes local data |
| AI calls fail with a certificate error | Set `LLM_CA_BUNDLE` to your company root (laptop) or the Crest CA bundle (VM) |
| OpenAI returns `Unsupported parameter: 'max_tokens'` | Set `LLM_TOKEN_PARAM=max_completion_tokens` |
| Crest gateway: `key not allowed to access model` | Use the `Hack-C-` model names in `LLM_MODEL_ROUTES` |
| Crest gateway: cannot connect | Connect the VPN and check the gateway host mapping on the VM ([SOP](./hackathon2_api_sop.md)) |
| The server refuses to start | It names the broken rule (never the value); fix `.env` per [configuration and startup rules](./implementation/modules/01-platform-and-operations.md#configuration-and-startup-rules) |
| The docs preview looks old | GitHub Pages publishes only `main`; locally, reload without cache after switching branches. Keep `docs/.nojekyll` |
| A command in this guide does not exist | See [What works today](#7-what-works-today) |
