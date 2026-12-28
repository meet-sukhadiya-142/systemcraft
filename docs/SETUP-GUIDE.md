# SystemCraft · Developer setup guide

Everything a new developer needs: the tech stack, how to set up a laptop (macOS or Windows) with **one command and no Docker**, how to run and test the app every day, how to switch the AI between simulated, your own OpenAI key and the Crest gateway, and how to run it on the Crest VM.

> **Status: platform foundation.** The laptop setup, the embedded PostgreSQL, migrations, the server kernel (configuration rules, error envelope, health and meta, graceful shutdown), CI workflows, the Docker image and Compose files, `scripts/health-check.*`, `scripts/vm.sh` and the native VM scripts (`scripts/setup-installation.sh`, `scripts/systemcraft-vm.sh`) are built ([module 01 build status](./implementation/modules/01-platform-and-operations.md#build-status)). The native VM preview ([6](#6-run-on-the-crest-vm), D-45) runs on the company VM since 2026-12-24. The Docker and Windows paths are written and statically checked but **not yet run** on a Docker host or Windows. The editing loop (catalog, engine, canvas, samples I1 and B.3–B.6, PNG, SVG, PDF and JSON export, import) is built; AI features and scenarios are still **specified only**. See [What works today](#7-what-works-today). Never report a command as working unless you ran it.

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
| 7. Local database | Initialises the embedded PostgreSQL 16 in `.toolchain/pgdata` (unless `DATABASE_URL` is set), then applies the migrations |
| 8. Health check | Runs `pnpm run doctor`, then prints the next commands |

What it never does: install anything globally, ask for admin rights, edit your shell profile, `PATH`, `~/.npmrc`, nvm or Homebrew, or disable certificate checks. The whole setup is one folder, which `scripts/teardown.*` removes.

**Behind a proxy that re-signs HTTPS** (for example Zscaler): step 2 fails with a certificate error. Export your company root certificate as a PEM file and run the setup with it once; it is copied to `.toolchain/certs/extra-ca.pem` and **added** to Node's trusted roots:

```sh
# macOS with Zscaler: export the root from the System keychain
security find-certificate -c "Zscaler Root CA" -p /Library/Keychains/System.keychain > ~/zscaler-root.pem
SYSTEMCRAFT_EXTRA_CA=~/zscaler-root.pem ./scripts/setup.sh
```

```powershell
$env:SYSTEMCRAFT_EXTRA_CA = 'C:\path\to\company-root.pem'; .\scripts\setup.ps1
```

### 2.3 Run (every day)

```sh
./scripts/dev.sh              # Windows: .\scripts\dev.ps1
```

- Starts the embedded PostgreSQL, the API on **http://localhost:3000** and the web app on **http://localhost:5173**. `Ctrl+C` stops all three cleanly; press it twice to force.
- Open http://localhost:5173 and **create an account** (first name, last name, email, password; no code is needed locally). A short tour shows the home page; **Load the checkout sample** (the I1 reference design) gives a ready-made architecture to edit. If that works, your setup works. The API answers `GET /healthz` (process alive), `GET /readyz` (database reachable, migrations applied, data bundles loaded) and `GET /api/meta` (versions and AI mode). `./scripts/health-check.sh` (Windows: `.\scripts\health-check.ps1`) checks all three from a second terminal.
- To run any other command with the project's Node and pnpm, use `--run` (`-Run` on Windows):

  ```sh
  ./scripts/dev.sh --run pnpm test
  ./scripts/dev.sh --run pnpm run doctor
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
| Docker (personal laptop) | `pnpm db:up` starts the Compose `db` service on `127.0.0.1:5432` (stop it with `pnpm db:down`); then set `DATABASE_URL` and `TEST_DATABASE_URL` as the Docker section of `.env.example` shows, and run `pnpm db:migrate` |

The embedded PostgreSQL has builds for macOS (Apple silicon and Intel), Linux and Windows x64, but **not Windows arm64**: there, run `.\scripts\setup.ps1 -SkipDb` and use your own PostgreSQL.

### 2.5 Manual setup (if the script cannot run)

The scripts are the supported path. If one cannot run, do the same by hand (this uses your own Node install):

```sh
node --version                               # must print v26.x (see .nvmrc)
npm install --global pnpm@12.30.1            # Node 25+ no longer bundles Corepack
npm config get registry                      # must print https://registry.npmjs.org/
pnpm install --frozen-lockfile
cp .env.example .env                         # then fill APP_ACCESS_CODE and SESSION_SECRET (openssl rand -base64 32)
pnpm run doctor
pnpm dev
```

## 3. AI configuration

The app talks to **any OpenAI-compatible endpoint** through the `openai` SDK ([`ai/llm`](../ai/llm/src/index.ts)). Switching provider is **only a change in `.env`**, never a code change ([09 AI gateway, provider configuration](./implementation/modules/09-ai-gateway-and-providers.md#provider-configuration)). `LLM_PRESET` picks a provider's non-secret defaults; any explicit `LLM_*` value overrides them.

| Variable | Meaning |
|---|---|
| `LLM_TRANSPORT` | `fixture` = simulated AI (default, free, no key); `direct` = real model calls |
| `LLM_PRESET` | `crest` (default): the Crest LiteLLM gateway, `max_tokens`, `Hack-C-…` routes. `openai`: `https://api.openai.com`, `max_completion_tokens`, GPT routes |
| `LLM_API_KEY` | The bearer token. Required with `direct` |
| `LLM_BASE_URL` | The origin, without `/v1` (the SDK adds it). Required for `crest` (private, from the invitation); optional for `openai` |
| `LLM_CA_BUNDLE` | Comma-separated PEM files, **added** to the normal trusted roots: the Crest `CDSYS-CA-bundle.crt`, or your company root behind Zscaler. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` (refused) |
| `LLM_BUDGET_USD` | Hard spending cap, exactly `10`. Required on `crest`; the `llm:try` command defaults to 10 |
| `LLM_MODEL_ROUTES` | Optional JSON override per task profile **and effort**, merged over the preset. Flat profile keys (`fast`, `design`, `explain`, `critic`) override the **medium** effort, for example `{"fast":{"primary":"gpt-4.1-mini","fallback":null}}`; effort keys (`low`, `medium`, `high`, `advanced`) hold a partial profile map for that effort, for example `{"high":{"critic":{"primary":"gpt-6.3-astra","reasoningEffort":"high"}}}`. A route may also set `"output"` (`json_object` default, `json_schema` strict, `text`) and `"outputCapFactor"` (1–2, longer answers) |
| `CREST_GATEWAY_URL`, `PROVIDER_CA_BUNDLE`, `PROVIDER_KEYS_KEK` | Optional, for **workspace AI keys** (D-50; owners add them in Workspace settings → AI provider, never in `.env`). `CREST_GATEWAY_URL`: the gateway origin, which offers Crest to workspaces (defaults to `LLM_BASE_URL` when `LLM_PRESET=crest`). `PROVIDER_CA_BUNDLE`: extra PEM files for those connections (defaults to `LLM_CA_BUNDLE`; add your Zscaler root here). The Crest gateway's own CA is committed as `infra/certs/crest-gateway-ca.pem` and trusted for Crest automatically, so the VM needs no copy. `PROVIDER_KEYS_KEK`: 32 bytes, base64, that encrypt the stored keys (`PROVIDER_KEYS_KEK_ID` labels it); without it a key derived from `SESSION_SECRET` is used, so changing `SESSION_SECRET` means owners enter their keys again |
| `LLM_TOKEN_PARAM` | Optional override of the preset's `max_tokens` / `max_completion_tokens` |
| `LLM_CHECK_TIMEOUT_SEC`, `LLM_DISCOVERY_RETRY_SEC` | Connection-check timeout (default 10) and model-discovery retry period (default 60) |

**Simulated AI (default).** `LLM_TRANSPORT=fixture`. AI answers come from the synthetic fixture library in `ai/fixtures` (`<task>/<scenario>/<attempt>.json`, chosen by the text keys in `ai/fixtures/index.json`), nothing is charged, and the "Simulated AI" banner stays visible. A request no fixture answers fails with `E_FIXTURE_MISSING`; it never goes live. Add one with `pnpm fixtures:new <task> <scenarioId> --text "<requirement or question>"`. This is all you need for most work.

**When a paid call may be sent.** Every routed model needs a sourced rate in `ai/llm/config/rates.json` **and** an accepted bound source: an organiser-confirmed billing bound, organiser hard caps, or the app-side cap. The app-side cap is accepted on `local` (your own key) and wherever `rates.json` records the team's decision on [proposal P-1](./implementation/modules/09-ai-gateway-and-providers.md#proposals-for-review) (`appCap`, empty today). Until then the Crest deployment holds every paid call with `E_RATES_UNCONFIRMED`, and `GET /api/budget` shows `ratesConfirmed: false` ([09 build status, D1](./implementation/modules/09-ai-gateway-and-providers.md#build-status)).

**Your own OpenAI key for development** (your money, never the team's key). Edit `.env` by hand (the setup script does not ask for keys):

```sh
LLM_TRANSPORT=direct
LLM_PRESET=openai
LLM_API_KEY=<your OpenAI key>
# company laptop behind Zscaler: the root you passed as SYSTEMCRAFT_EXTRA_CA
LLM_CA_BUNDLE=.toolchain/certs/extra-ca.pem
```

**The Crest gateway** (Claude models behind LiteLLM, the team's $10 budget). Used on the Crest VM (T1); it needs the Crest VPN, the gateway host mapping and the CA bundle from [hackathon2_api_sop.md](./hackathon2_api_sop.md). Real values live in the team password manager, never in Git. Switching from OpenAI is the same three lines:

```sh
LLM_TRANSPORT=direct
LLM_PRESET=crest                             # the default; may be omitted
LLM_BASE_URL=<crest-gateway-origin>
LLM_API_KEY=<team key>
LLM_CA_BUNDLE=/run/secrets/gateway-ca.pem    # on the VM: the mounted CDSYS-CA-bundle.crt
LLM_BUDGET_USD=10
```

**Check before you spend.** Both commands read `.env`; variables set inline win, so you can try another provider without editing it: `LLM_TRANSPORT=direct LLM_PRESET=openai LLM_API_KEY=… pnpm llm:check`, adding `LLM_CA_BUNDLE=.toolchain/certs/extra-ca.pem` behind Zscaler (without it the check fails with reason `tls`). While `.env` keeps `LLM_TRANSPORT=fixture`, leave `LLM_API_KEY` and `LLM_CA_BUNDLE` out of it: the server refuses to start with them (`fixture-no-provider`). Neither command prints the key, and the private gateway origin is never shown.

| Command | Cost | What it does |
|---|---|---|
| `pnpm llm:check` | free | `GET /v1/models`, then lists each routed model as present or missing. Exit 0 = routes verified, 2 = a model is missing, 1 = cannot connect (reason `tls`, `connect`, `timeout`, `auth`, `rate_limited`, `http` or `config`, with the next step) |
| `pnpm llm:try "Reply with exactly: pong"` | about $0.00001 | One plain-text completion through the same live transport as every job (route, input guard, bound-source gate, budget reservation, settlement). Options: `--task <task>`, `--max-tokens <n>`, `--system "<text>"`. Prints model, tokens, cost and latency. On `crest` it is held with `E_RATES_UNCONFIRMED` until a bound source exists |
| `APP_ENV=spike pnpm probe --dry-run` | free | The route-qualification probe against a local double: no network, no key. A live run (`APP_ENV=spike pnpm probe`) spends up to $1.00 of the shared budget and needs the team's explicit go-ahead ([LLM-04](./implementation/modules/09-ai-gateway-and-providers.md#llm-04)) |

With `direct`, the server runs the same free check in the background after it starts (retrying every `LLM_DISCOVERY_RETRY_SEC`) and `GET /api/meta` reports `routesVerified` (true only when every routed model of every effort is listed) and `aiEfforts`, the effort levels that verified. The server refuses `direct` on `local` when `LLM_CA_BUNDLE` is the VM's mounted gateway CA path.

**AI effort levels** (D-48). Users pick `low`, `medium`, `high` or `advanced` in the Assistant; the preset maps effort × task profile to a route, `medium` being identical to the single route set. `ai.effort` (workspace setting) is the default and `ai.maxEffort` (platform setting, `high` on `APP_ENV=crest`, `advanced` elsewhere) the ceiling requests are clamped to. No environment variable is needed; `LLM_MODEL_ROUTES` can override any effort's routes as above.

### 3.1 Run the AI evaluation

The module-18 harness drives whole AI cases through the real API and reports per effort ([module 18 build status](./implementation/modules/18-evaluation-and-release.md#build-status)). Start the eval server on its own database, then run the cases:

```sh
# fixture mode (free; simulated AI answers from the fixture library)
./scripts/dev.sh --run node tools/setup/with-db.mjs node tools/eval/scripts/eval-server.mjs \
    --fixture --tsx --port 3101 --database systemcraft_eval_fixture
# live mode (paid; uses the LLM_* values of .env; LLM_CA_BUNDLE comes from your environment)
./scripts/dev.sh --run node tools/setup/with-db.mjs node tools/eval/scripts/eval-server.mjs \
    --live --tsx --port 3101 --database systemcraft_eval

pnpm eval ai --base-url http://localhost:3101 --db-url <the url the script prints> \
    --efforts low,medium --cases all --repeat 1 --cap-usd 1 --workspace-quota-usd 1
pnpm eval report --run evidence/eval/runs/<timestamp>-ai        # regenerate the report, no network
pnpm eval report --run <dirA>,<dirB>                            # merge runs; the later record wins
```

- The script drops and recreates `--database` (default `systemcraft_eval`), migrates it and keeps `APP_ENV=local` with `REVIEW_AUTORUN=false`; it refuses a non-local `DATABASE_URL`. Use a different `--port`/`--database` when a dev server is already running.
- **Spend guards:** `--workspace-quota-usd` writes the workspace's ledger quota before the run (the hard stop), and `--cap-usd` declines a case whose worst-case estimate would exceed it. **Cost warning:** a live full sweep of every case × effort × repeat is the most expensive thing you can run locally — start with a low cap and `--cases`, and use only your own key, never the Crest key. The eval also refuses a server whose `appEnv` is not `local` unless `--allow-env` is given.
- Results land under `evidence/eval/runs/` (git-ignored): `run.json`, `results.jsonl`, `report.md`, `summary.json`.

## 4. Everyday commands

Run these inside `./scripts/dev.sh --run …` (Windows: `.\scripts\dev.ps1 -Run …`) or after `source .toolchain/env.sh`. Commands marked *planned* arrive with the slices in [What works today](#7-what-works-today). The Docker commands need Docker Compose v2 and are not yet verified on a Docker host.

| Task | Command |
|---|---|
| Start everything | `./scripts/dev.sh` (or `pnpm dev`) |
| Check your machine | `pnpm run doctor` |
| Format all files | `pnpm format` |
| Apply new migrations after `git pull` | `pnpm db:migrate` |
| See which migrations are applied or pending | `pnpm db:status` (exit 0 up to date, 2 pending, 1 drifted) |
| Start the local database from empty | `pnpm db:reset` (local databases only; deletes local data) |
| Create a migration after a schema change | `pnpm db:generate` (one migration per pull request) |
| Check a running server | `./scripts/health-check.sh [base-url]` (Windows: `.\scripts\health-check.ps1 [base-url]`), default `http://localhost:3000` |
| Check the configuration without starting | `pnpm build`, then `pnpm start --check-config` |
| Regenerate `docs/openapi.json` | `pnpm openapi:gen` (CI fails when it is stale) |
| Regenerate the bundle manifest after a catalog data change | `pnpm bundles:manifest` (the server refuses to start, and CI fails, when it is stale) |
| Rebuild or check the pricing snapshot | `pnpm pricing:build` / `pnpm pricing:verify` |
| Check the catalog data (prices, capacity, latency, delivered variants) | `pnpm data:check` |
| Regenerate other committed files | `pnpm samples:build && pnpm docs:gen` *(planned)* |
| New AI fixture skeleton | `pnpm fixtures:new <task> <scenarioId> [--text "<requirement or question>"]` (writes the next attempt file, already valid, and maps the text in `ai/fixtures/index.json`) |
| Check the knowledge cards (approved, awaiting review, source anchors) | `pnpm knowledge:check` |
| Approve a knowledge card | A person checks every fact against its page and sets `author`; a second person sets `reviewer`; then `pnpm knowledge:check` and `pnpm bundles:manifest`, committed together ([10 build status](./implementation/modules/10-knowledge-and-policy-checks.md#build-status)) |
| Preview the documentation site | `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs`, then open http://127.0.0.1:8080/ |
| Production build without Docker | `pnpm build && pnpm start`: the built server on http://localhost:3000 serves the web app too; the embedded database is started and stopped with it |
| PostgreSQL only, in Docker | `pnpm db:up` / `pnpm db:down` ([2.4](#24-use-your-own-postgresql-or-docker-instead)) |
| The whole stack in containers (personal laptop) | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build -d`, then `./scripts/health-check.sh`; stop with the same command and `down`. Needs the Docker section of `.env` filled |
| Smoke-test the image like CI | `docker build -f infra/Dockerfile -t systemcraft:local . && bash infra/smoke.sh systemcraft:local` |

## 5. Running tests

Before every pull request, run what CI runs:

```sh
pnpm ci:checks && pnpm build     # lint, typecheck, lint:layers, test, data:check, generated files; then the build
```

| Command | What it runs |
|---|---|
| `pnpm test` | Unit and integration tests. One package: `pnpm --filter @systemcraft/<package> test` |
| `pnpm test:golden` *(planned)* | The engine's golden cases (T-01) |
| `pnpm test:property` *(planned)* | Property tests (T-03, T-07, T-26) |
| `pnpm test:e2e` | Playwright journeys against a built server with simulated AI. First time: `pnpm exec playwright install chromium` (browsers go to `.toolchain/ms-playwright`); run `pnpm build` first. It uses port 3100 and its own database, so `pnpm dev` can stay up |
| `pnpm contracts` | The contract checks of [CONTRACTS §10](./implementation/CONTRACTS.md) built so far: check 1 over `ai/fixtures`, check 9 (LLM schemas carry no number, verdict, ranking or URL) and check 13 (the migrations against the §9 DDL). The others arrive with their sections |
| `pnpm data:check` | T-04 and T-05 over the catalog data, plus the selectable check for each delivered variant |
| `pnpm ci:generated` | Fails when the pricing snapshot, `backend/bundles.manifest.json`, `docs/openapi.json` or the migrations are stale |
| `pnpm ci:audit` | `pnpm audit --prod --audit-level high` |

Database tests start the embedded database for the run (or use `TEST_DATABASE_URL`) and create a throwaway database per test file. The full CI stage list is in [REPO §8](./implementation/REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2).

## 6. Run on the Crest VM

The team preview runs on the company VM **natively, without Docker** ([D-45](./ARCHITECTURE.md#13-decision-register)): PostgreSQL 16 from the PostgreSQL apt repository, Node from nodejs.org and two systemd services. Code reaches the VM only as a zip of committed files made on a laptop, so deploys do not depend on where the repository is hosted or on the VM reaching it.

| What | Where |
|---|---|
| Releases (one folder per commit), `current` and `previous` | `/srv/systemcraft/native/releases/`, `/srv/systemcraft/native/current` |
| Node and pnpm (`.nvmrc`, `packageManager`) | `/srv/systemcraft/native/toolchain/` |
| Database backups (`pg_dump`, kept 7 days) | `/srv/systemcraft/native/backups/` (mode 700) |
| Secrets: session secret, database password, team code (used only if an administrator gates sign-up) | `/etc/systemcraft/app.env` (root only, mode 600; never print or copy it) |
| Services | `systemcraft-app` (the server and web app, port 8080, user `systemcraft`), `postgresql@16-main` (127.0.0.1 only), `systemcraft-backup.timer` (02:30) |

> **Run on the VM (2026-12-24).** Setup, deploy, migrations (including `0002_tenancy` on existing data), the automatic rollback and sign-up ran on the company VM (Ubuntu 22.04). The first runs found and fixed three problems: PostgreSQL's cluster tools need a generated locale (setup now uses `C.UTF-8`), release folders were readable only by the deploy user, and `pg_dump` as the table owner fails under forced row-level security (backups now run as the superuser). `systemcraft rollback` has not been run on the VM yet. `systemcraft restore` failed until 2026-12-28 (it could not replace the job queue's partitioned tables) and now restores into a new database; the fix has not been run on the company VM yet.

Plain HTTP inside the VPN, with no proxy in front (`TRUST_PROXY=false`), until the organisers approve a host name and certificate. Accounts work over plain HTTP, because the session cookie is marked `Secure` only on HTTPS. T1, the judges' deployment with live AI, still uses the Compose path ([6.4](#64-t1-the-crest-deployment)).

### 6.1 Check the VM (once)

You need Ubuntu (22.04 or later) on `x86_64` or `aarch64` (arm64), passwordless `sudo`, systemd, 5 GB free disk and outbound HTTPS to `nodejs.org`, `registry.npmjs.org` and `apt.postgresql.org`. No Docker and no access to GitHub or GitLab. The setup script checks all of this before it changes anything; for a full read-only report of what the network allows, run `dist/vm-diagnose.sh` if you have it.

From your laptop, check that the VM's port 8080 can be reached over the VPN once the app runs ([6.3](#63-sign-up-and-check)); the setup opens it in `ufw` and leaves the other rules alone.

### 6.2 Start the preview (first time)

**On your laptop**, commit your changes on the branch you want to deploy, then:

```sh
./scripts/make-zip.sh            # the committed HEAD of this branch; or: ./scripts/make-zip.sh main
```

It writes `dist/systemcraft-<commit>.zip` with only committed files, so no `.env`, secrets or `node_modules`, plus a `SOURCE_VERSION` file that names the commit; `/api/meta` shows it as `build.sha`. Copy the zip to your home folder on the VM by any route, for example through a Windows laptop with `scp systemcraft-<commit>.zip devuser@<vm-address>:~/` in PowerShell, or WinSCP.

**On the VM:**

```sh
unzip -o ~/systemcraft-<commit>.zip 'scripts/*' -d ~/systemcraft-setup
bash ~/systemcraft-setup/scripts/setup-installation.sh       # deploys the newest ~/systemcraft-*.zip at the end
```

`setup-installation.sh` runs nine steps and names the next command if one fails:

1. **Checks** Ubuntu, the processor (`x86_64` or `aarch64`), `sudo`, disk, the clock and the three download sources.
2. **Installs PostgreSQL 16** from `apt.postgresql.org`, after checking the signing key's fingerprint, and keeps it on `127.0.0.1`.
3. **Creates the service user** `systemcraft` (no login, no home).
4. **Creates the folders** in `/srv/systemcraft/native/`.
5. **Generates `/etc/systemcraft/app.env`** including `PROVIDER_KEYS_KEK`, which encrypts the AI keys workspaces save, and the least-privilege database role and UTF-8 database `systemcraft`. It never overwrites an existing `app.env`.
6. **Opens 8080/tcp in `ufw`** if the firewall is active.
7. **Installs the `systemcraft` command** in `/usr/local/bin`.
8. **Installs the nightly backup timer.**
9. **Runs `systemcraft deploy`** ([6.5](#65-every-day)). The first build downloads Node and the packages and takes a few minutes.

Running it again is safe: it keeps the secrets, data and releases.

### 6.3 Sign up and check

1. **Open `http://<vm-address>:8080` from a laptop on the VPN.** Choose **Create an account** and enter your first name, last name, email and a password (at least 10 characters); sign-up is open, as it is locally (D-46). You get your own workspace. Everyone signs up once; after that, sign in with email and password only.
   - **To work together,** one person opens **Workspace settings** from the workspace menu at the top left, creates an invitation link under **Invitations** and sends it to a teammate. The teammate opens the link, signs up (or signs in), and joins that workspace. Everyone in a workspace sees all its projects.
2. **Check the app works:** on the home page, choose **Load the checkout sample**, then **Create**. The project opens and the status bar shows **Verified**.
3. **If the page does not open** but `systemcraft status` is green on the VM, check that the VPN is connected and that `sudo ufw status` lists `8080/tcp ALLOW`.

### 6.4 T1, the Crest deployment

T1 still runs on Docker Compose through `scripts/vm.sh`, and moving it to the native path is a follow-up. It needs Docker Engine with the Compose and Buildx plugins from Docker's own repository ([docs.docker.com/engine/install](https://docs.docker.com/engine/install/)), the deploy user in the `docker` group, and Docker Hub. Put the unpacked zip in `/srv/systemcraft/src`. There is no preview image to promote, so build one first with `bash scripts/vm.sh build .`. Do this once the organisers' details are in the team password manager:

```sh
bash scripts/vm.sh t1 init        # creates /srv/systemcraft/t1 with generated secrets, including JUDGE_ACCESS_CODE
```

Then, with an editor (never `echo`, so nothing reaches shell history):

1. **`/srv/systemcraft/t1/app.env`:** replace the two `<from the invitation>` values, `LLM_BASE_URL` and `LLM_API_KEY`.
2. **`/srv/systemcraft/t1/compose.env`:** uncomment `GATEWAY_HOSTNAME` and `GATEWAY_IP`, and fill both in.
3. **The CA bundle:** copy the organiser's CA bundle to `/srv/systemcraft/t1/secrets/gateway-ca.pem`, then run `chmod 644` on it.

```sh
bash scripts/vm.sh t1 promote systemcraft:src-<hash12>    # the image vm.sh build printed
```

`promote` checks the Compose files and the server rules (`--check-config`) before anything starts, and names the broken rule (never its value). `bash scripts/vm.sh t1 config` runs the same checks on their own.

- **Accounts.** Sign-up is open on T1 too (D-46); T1 has its own database, so accounts are separate from the preview's. Its `APP_ACCESS_CODE` (in `t1/app.env`) is used only if an administrator gates sign-up.
- **The gateway check.** `http://<vm-address>/api/meta` shows `aiMode: "live"`. `routesVerified: true` means the server reached the gateway's free model list (verified for every effort's routes; `aiEfforts` names the levels that passed). If it stays `false`, check the VPN, `GATEWAY_*` and the CA bundle (`bash scripts/vm.sh t1 logs app`). A failed check never stops the app.
- **AI effort levels need no new variable.** The existing `app.env` keeps working: `ai.maxEffort` defaults to `high` on `APP_ENV=crest`, so users may pick up to High unless a platform administrator changes it; `LLM_MODEL_ROUTES` may override any effort's routes (§3).
- **AI budget and the ledger opening.** The budget ledger (module 08) is the app-side cap for every paid AI call. On T1 the app stays not ready (`/readyz` reports `ledgerOpening: "missing"`) and refuses paid calls with `E_LEDGER_UNRECONCILED` until the one opening entry records the probe's spend. Record it once, after the migrations and before traffic ([PLT-10](./implementation/modules/01-platform-and-operations.md#plt-10) step 5), from `/srv/systemcraft/src`:

  ```sh
  docker compose -p systemcraft --env-file /srv/systemcraft/t1/compose.env \
    -f /srv/systemcraft/t1/infra/docker-compose.yml -f /srv/systemcraft/t1/infra/docker-compose.t1.yml \
    run --rm --no-deps app node dist/modules/jobs/ledger-opening.js \
    --micro-usd <probe spend in micro-USD> --status settled --source "<probe report reference>"
  ```

  Use `--status unknown` with the full $1.00 probe cap (`--micro-usd 1000000`) when the probe's usage is unresolved, and `--micro-usd 0 --status settled --source "no probe"` when no probe ran (module 08 proposal P-2, pending review). A second run changes nothing and prints the existing row. No AI pipeline is registered in this build yet (modules 11–13), so only replays and the ledger itself run (`scripts/vm.sh` names the T1 Compose project `systemcraft`).
- **Backups and restore** for T1 are `bash scripts/vm.sh t1 backup` and the runbook in [Set up the Crest VM](./implementation/modules/01-platform-and-operations.md#set-up-the-crest-vm).

### 6.5 Every day

On the laptop, commit, run `./scripts/make-zip.sh` and copy the new zip to the VM's home folder. Then on the VM:

```sh
systemcraft deploy               # the newest ~/systemcraft-*.zip; or: systemcraft deploy ~/systemcraft-<commit>.zip
```

From a Windows laptop with SSH access, the copy and the deploy are two commands: `scp systemcraft-<commit>.zip devuser@<vm-address>:~/`, then `ssh -t devuser@<vm-address> systemcraft deploy`.

`deploy` always runs the deploy steps from the zip it deploys, so a fix to them takes effect at once, even when the installed command is older. It runs these steps and stops at the first failure with the next command to run:

1. **Tests the zip** (a damaged copy is refused) and unpacks it into `releases/<commit>`.
2. **Installs Node and pnpm** if `.nvmrc` or `packageManager` changed. Node comes from nodejs.org and is SHA-256 checked.
3. **Builds:** `pnpm install --frozen-lockfile` and `pnpm build`. A commit that is already built is reused.
4. **Completes the AI settings, then checks the configuration** with `--check-config`. A missing `PROVIDER_KEYS_KEK` is generated (keys saved before it existed stay readable). If the Crest gateway is not set, the deploy asks once for its origin from the invitation (`https://host`, no path); Enter skips it and it is not asked again. Over `ssh` without `-t`, or from a script, nothing is asked.
5. **Backs up** with `pg_dump`, then reads the file back.
6. **Migrates.** If a migration fails, the running release is untouched.
7. **Switches `current`** and restarts `systemcraft-app`, then waits for `/readyz`. If the new release is not ready within 60 seconds, it switches back to the previous one and says so.
8. **Runs the health check.**
9. **Refreshes the `systemcraft` command** from the zip and keeps the current, previous and one older release.

| Task | Command |
|---|---|
| Deploy a new zip | `systemcraft deploy [zip]` |
| Services, running release, latest backup and the health check | `systemcraft status` |
| Logs | `systemcraft logs [app\|db] [-f]` |
| The team access code (asked for only if an administrator gates sign-up) | `systemcraft code` |
| Who may create an account: anyone, an invitation or the team access code, or an invitation only | `systemcraft signup open`, `systemcraft signup code` or `systemcraft signup invite` (at once, no restart) |
| Back up now | `systemcraft backup` |
| Go back to the previous release | `systemcraft rollback` (migrations are not undone; see [6.6](#66-backups-and-restore)) |
| Releases on disk | `systemcraft releases` |
| Restart, stop or start the app | `systemcraft restart`, `systemcraft stop` (PostgreSQL and data kept), `systemcraft start` |
| Offer (or stop offering) the Crest LLM gateway to workspaces | `systemcraft crest https://<origin>` or `systemcraft crest off` (restarts the app) |
| Can this VM reach OpenAI and the Crest gateway? Free, no key sent | `systemcraft ai-check` (names the fix: VPN, `/etc/hosts` mapping, firewall or proxy CA) |
| Change the setup (for example after a `setup-installation.sh` change) | `bash /srv/systemcraft/native/bin/setup-installation.sh` |

### 6.6 Backups and restore

Every deploy backs up before it migrates, and `systemcraft-backup.timer` backs up nightly at 02:30. Both write `pg_dump` custom-format files to `/srv/systemcraft/native/backups/` and keep them for 7 days. Backups and restores run as the PostgreSQL superuser over the local socket, because the tables force row-level security, which even their owner cannot read past; a restore keeps `systemcraft` as the owner. Copy important ones off the VM; a backup on the same disk does not survive losing the VM.

**Restore a backup.** This replaces all SystemCraft data with the dump. It asks you to type `yes`, backs up the current state, restores into a new database and switches to that only when it is complete. If a step fails, the app keeps running on the data from before:

```sh
ls -lt /srv/systemcraft/native/backups/
systemcraft restore /srv/systemcraft/native/backups/systemcraft-<time>.dump
```

To undo a deploy whose migration changed the schema, run `systemcraft rollback`, then restore the backup that deploy took (the newest one from before it).

### 6.7 Run on a VM open to the internet

> **Status: written, not yet run on a cloud VM.** The `VM install` job of `.github/workflows/setup.yml` installs it on GitHub's Ubuntu machines (arm64 with HTTPS, x86_64 without); a real certificate and a cloud provider's network rules are not covered there.

The same scripts also run SystemCraft for a small team outside the VPN, on any Ubuntu VM with a public address. The steps below use Oracle Cloud's Always Free ARM VM. With a host name in `SC_SITE`, the setup differs from [6.2](#62-start-the-preview-first-time) in four ways ([D-52](./ARCHITECTURE.md#13-decision-register)):

- **HTTPS.** Caddy, from its own apt repository (signing key fingerprint checked), gets and renews the certificate.
- **The app is private to the VM.** It listens on `127.0.0.1` only; Caddy is the one way in.
- **The host firewall** opens 80 and 443, in `ufw` or in the `iptables` rules that Oracle's Ubuntu images use.
- **Sign-up needs an invitation link or the team access code,** from before the first start. Change it with `systemcraft signup`.

It runs as `APP_ENV=preview`, so AI is simulated until a workspace owner saves a provider key. The team's Crest key never goes on this VM.

**1. Create the VM** in the Oracle Cloud console (limits and terms change: check Oracle's Always Free page first).

- Choose the home region nearest your users; it cannot be changed, and free VMs run only there.
- Upgrade the account to Pay As You Go, so that an idle VM is not reclaimed, and set a budget alert. The alert warns; it does not stop charges. Create only this one VM.
- Create an instance: image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** with 2 OCPUs and 12 GB, a public IPv4 address and your SSH public key.
- In the subnet's security list, add two ingress rules: source `0.0.0.0/0`, TCP, destination ports `80` and `443`. Leave port 22 as it is, and do not open 8080 or 5432.

**2. Point a host name at the VM's public IP address:** an `A` record on a domain you own, or a free name from a dynamic DNS service such as DuckDNS. Check it with `nslookup <host name>`.

**3. Copy the code and install,** from the laptop. Commit first; the zip holds committed files only.

```sh
./scripts/make-zip.sh
scp dist/systemcraft-<commit>.zip ubuntu@<vm-address>:~/
ssh ubuntu@<vm-address>
```

On the VM (`sudo apt-get install -y unzip` first if `unzip` is missing):

```sh
unzip -o ~/systemcraft-<commit>.zip 'scripts/*' -d ~/systemcraft-setup
SC_SITE=<host name> bash ~/systemcraft-setup/scripts/setup-installation.sh
```

The host name is kept in `/etc/systemcraft/vm.conf`, so later runs and deploys do not need `SC_SITE`. Updates work as in [6.5](#65-every-day).

**4. Sign up.** Open `https://<host name>` and create the first account with the code from `systemcraft code`. Invite the others from **Workspace settings → Invitations**; an invitation link needs no code. After that, `systemcraft signup invite` retires the code.

**5. Keep a copy of the data somewhere else.** On a laptop with SSH access, this takes a fresh backup on the VM, copies it to `~/SystemCraft-backups` and compares the checksum:

```sh
./scripts/fetch-backup.sh ubuntu@<vm-address>
```

To run it every day, add it to `crontab -e` with the full path, for example `0 13 * * * "/path/to/systemcraft/scripts/fetch-backup.sh" ubuntu@<vm-address>`; it runs only while the laptop is awake. The files hold every account and project, so keep the folder private.

**To move to another VM,** install there as above, copy a backup over and run `systemcraft restore <file>` ([6.6](#66-backups-and-restore)). AI provider keys are sealed with a secret in the old VM's `app.env`, so owners enter them again.

If the site does not open, `systemcraft status` checks the app and then the public address. When only the public address fails, check the security list, the host name and `sudo journalctl -u caddy -n 50`.

## 7. What works today

| Works now | Where |
|---|---|
| The documentation site (section 4) | — |
| `scripts/setup.*`, `scripts/dev.*`, `scripts/teardown.*`, `pnpm run doctor`, the embedded PostgreSQL, `pnpm dev` and `pnpm start` | [PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13) |
| Migrations (`db:migrate`, `db:status`, `db:reset`, `db:generate`), all 28 tables (20 from `0000_init`, `users` and `sessions` from `0001_accounts`, and `workspaces`, `memberships`, `invitations`, `audit_events`, `platform_settings` and `workspace_settings` from `0002_tenancy`, which also adds row-level security), `withTestDb()` | [PLT-04](./implementation/modules/01-platform-and-operations.md#plt-04), [06 Accounts](./implementation/modules/06-accounts-workspaces-and-access.md#build-status) |
| The server kernel: configuration rules and `--check-config`, error envelope, security headers, rate limits, `/healthz`, `/readyz`, `/api/meta`, static web app, `pnpm openapi:gen`, graceful shutdown | [PLT-05](./implementation/modules/01-platform-and-operations.md#plt-05), [PLT-11](./implementation/modules/01-platform-and-operations.md#plt-11) |
| `pnpm build`, `typecheck`, `lint`, `lint:layers`, `format`, `test`, `contracts`, `ci:checks`, `ci:generated`, `ci:audit` | [PLT-03](./implementation/modules/01-platform-and-operations.md#plt-03) |
| `scripts/health-check.sh` / `.ps1` | [PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14) |
| The catalog and pricing data, `pnpm pricing:build` / `pricing:verify`, `pnpm bundles:manifest`, `pnpm data:check` and the catalog routes | [02 Catalog](./implementation/modules/02-component-catalog-and-pricing.md#build-status) |
| The calculation engine 0.13.0 (health, latency, cost, ceilings, verdict, queues and streams, batch, functions, stores and the five failure tests) for all 35 delivered components, in the browser preview and `POST /api/engine/runs` | [03 Engine](./implementation/modules/03-calculation-engine.md#build-status) |
| The native VM preview: `scripts/setup-installation.sh` and `systemcraft deploy` (build, superuser backup, migrations, release switch with automatic rollback, health check), on the company VM | [6](#6-run-on-the-crest-vm), D-45 |
| The editor: projects, the canvas, palette and ⌘K command palette, inspector, workload bar, autosave with verification, history and restore, the samples (I1 and B.3–B.6), resizable panels, PNG, SVG, PDF and JSON export, import with a preview of the file (`POST /api/import`) and Duplicate project | [04 Editor](./implementation/modules/04-canvas-editor-and-projects.md#build-status) |
| Accounts and workspaces: sign-up, sign-in and sign-out; your own workspace, creating and switching workspaces; members with roles (owner, admin, editor, viewer); invitation links; the activity list and your sessions on **Workspace settings**; row-level security with the T-25 isolation suite; the welcome tours | [06 Accounts](./implementation/modules/06-accounts-workspaces-and-access.md#build-status), [15 Onboarding](./implementation/modules/15-onboarding-and-templates.md#build-status) |
| Settings: the registry and resolver (limits, session hours, sign-up gate, job deadlines, model routes) and the workspace's default invitation role | [07 Settings](./implementation/modules/07-settings-and-administration.md#build-status) |
| Results: the preview worker, health rings and path overlays, the results dock (cost, latency, messages), "Explain this number" (the run inspector), the peak timeline and `/reference` | [05 Results](./implementation/modules/05-results-and-explanations.md#build-status) |
| Jobs: the job runner (outbox, leases, sweeper, boot reclaim, cancel, apply), live progress over server-sent events, traces, prompt records, the budget ledger with `GET /api/budget` and `ledger-opening`, replay recordings; in the editor, **AI runs** (trace list and timeline, prompt inspector, replays and the budget) | [08 Jobs](./implementation/modules/08-jobs-events-and-tracing.md#build-status) |
| The AI client: `LLM_PRESET` switch (Crest gateway or your own OpenAI key), `pnpm llm:check`, `pnpm llm:try`, model discovery and `routesVerified` in `/api/meta`; the call chain with retries, fallback, cache key and the bound-source gate; the fixture library and `pnpm fixtures:new`; the probe's dry run (`pnpm probe --dry-run`) | [09 AI gateway](./implementation/modules/09-ai-gateway-and-providers.md#build-status) |
| Knowledge and policy checks: the knowledge bundle (`pnpm knowledge:check`), requirement coverage (G4) on the project and in the results dock, the design checklist (G5) on every edit and stored per saved version (`GET /api/findings`), sample copies with their confirmed requirement. All 39 cards are approved (an author and a second reviewer each) | [10 Knowledge](./implementation/modules/10-knowledge-and-policy-checks.md#build-status) |

| Written, not yet run | Status |
|---|---|
| GitHub Actions `ci.yml` and `setup.yml` (macOS, Ubuntu, Windows) | Runs on the first push |
| `infra/Dockerfile`, `infra/smoke.sh`, the Compose files, `pnpm db:up` / `db:down`, `infra/Caddyfile`, `infra/backup.sh`, `scripts/vm.sh`, `scripts/make-zip.sh` | Compose files validated statically (Compose loader, `caddy adapt`, `bash -n`). `vm.sh` was run against a stub Docker without Git, from a zip unpacked with `python3 -m zipfile` under umask 027 (`init`, `update .`, image tag, `build.sha`, file modes). The image's build steps and runtime layout were run natively: migrations, `--check-config` for `preview` and `crest`, the server, sign-up and sign-in, graceful shutdown ([6](#6-run-on-the-crest-vm)). Docker itself still needs a Docker host and the VM |
| The Windows scripts | Parse-checked and analysed for PowerShell 5.1; the CI setup matrix runs them |

| Arrives with | |
|---|---|
| `samples:load`, scenarios | Their modules ([roadmap](./implementation/ROADMAP.md)) |
| AI pipelines (drafts, Advisor, reports, reviews, the Architect), their prompts and further fixtures, the doctor's gateway check; the probe's live run and route decision | [11](./implementation/modules/11-ai-draft-and-advisor.md), [13](./implementation/modules/13-ai-decisions-and-approaches.md), [09 LLM-04 to LLM-08](./implementation/modules/09-ai-gateway-and-providers.md#build-status) |
| The other tests and generators in sections 4 and 5 | The slices that add them |

The macOS laptop path is verified end to end. Report the first Windows, Docker and VM runs in the pull request. If a command in this guide is missing from `package.json`, it has not been built yet: report the check as not run, never as passing.

## 8. Rules for developers

- **Where to start.** Read the [module map](./implementation/modules/README.md), pick a slice from the [roadmap](./implementation/ROADMAP.md), then read its module's **Requirements** section and the slice.
- **One slice, one branch, one pull request.** Branch from `main` as `<module>/<slice-id>-<slug>` (for example `engine/eng-08-queue-fluid`), keep it short-lived, rebase with `git rebase origin/main`, push with `--force-with-lease` (never `--force`), and keep it under about 400 changed lines ([module rules](./implementation/modules/README.md#4-working-rules)).
- **Secrets.** The repository and its site are public, and Git history is permanent. `.env` is git-ignored; commit only `.env.example` with placeholders. Never commit a key, the gateway origin or host mapping, or the CA bundle. Never print a secret. If one is pushed, rotate it first, then remove it ([AGENTS.md](../AGENTS.md#security-and-secrets)).
- **Registry.** Install only from `https://registry.npmjs.org/`; never run `npm config set`, `pnpm config set` or `npm login`, and never disable TLS checks.
- **No ad hoc AI calls** to the Crest gateway. Live evaluation runs, `pnpm probe` and deploys need an explicit request ([AGENTS.md](../AGENTS.md#commands)).
- **Keep docs current.** A change to setup, commands or paths updates this guide and `AGENTS.md` in the same pull request.
- Code lives outside `docs/`; `docs/` is documentation only and is published from `main`.

## 9. Troubleshooting

Run `pnpm run doctor` first: it names the problem and its fix.

| Problem | Fix |
|---|---|
| Setup stops at "Checking the public npm registry", or an install fails with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | Your company proxy (for example Zscaler) re-signs HTTPS. Re-run setup with `SYSTEMCRAFT_EXTRA_CA` ([2.2](#22-set-up-once)). Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` |
| Packages come from a company mirror, or the lockfile names one | The scripts force `https://registry.npmjs.org/` for this project only; run pnpm through `scripts/dev.* --run` or after sourcing `.toolchain/env.*` |
| `pnpm: command not found` | The toolchain is local to the project: use `./scripts/dev.sh --run pnpm …` or `source .toolchain/env.sh` first |
| Windows: "running scripts is disabled on this system" | Run it as `powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1` (this run only; no policy change) |
| Windows arm64: no embedded PostgreSQL | Expected; use `-SkipDb` and your own PostgreSQL ([2.4](#24-use-your-own-postgresql-or-docker-instead)) |
| The embedded PostgreSQL does not start | Setup prints the last log lines. Full logs: `.toolchain/pgdata/server.log` (the server) and `.toolchain/pgdata.log` (`pg_ctl`) |
| `/readyz` says the database is unreachable | Is `dev` running the embedded database (see its first lines)? If you set `DATABASE_URL`, check that server is up |
| Port 3000, 5173 or 5432 is in use | The doctor names it. Stop the other process; for the embedded database you may set `EMBEDDED_PG_PORT` in `.env` |
| A process keeps running after `Ctrl+C` | Press `Ctrl+C` again to force; `./scripts/teardown.sh` also stops a leftover embedded PostgreSQL |
| `/readyz` says `migrations pending` | `pnpm db:migrate` (on the VM, `systemcraft deploy` migrates) |
| Projects made before accounts existed are missing | They have no owner, so no account sees them. On a dev database run `pnpm db:reset`, then sign up again |
| `/readyz` says `migrations drifted` | A committed migration changed after it was applied. Restore the file from `main`; on a local database only, `pnpm db:reset` |
| You want a clean database | `pnpm db:reset` (deletes local data), or stop `dev`, delete `.toolchain/pgdata` and re-run setup |
| AI calls fail with a certificate error | Set `LLM_CA_BUNDLE` to your company root (laptop) or the Crest CA bundle (VM) |
| OpenAI returns `Unsupported parameter: 'max_tokens'` | Set `LLM_PRESET=openai` (or `LLM_TOKEN_PARAM=max_completion_tokens`) |
| Crest gateway: `key not allowed to access model` | Use `LLM_PRESET=crest` and only `Hack-C-` names in any `LLM_MODEL_ROUTES` override; `pnpm llm:check` lists what the key may use |
| Crest gateway: cannot connect | Connect the VPN and check the gateway host mapping on the VM ([SOP](./hackathon2_api_sop.md)) |
| `health-check` fails | It names the failing check and the next command. On the VM: `systemcraft logs app` |
| VM: `systemcraft: command not found` | Setup has not run, or this shell started before it: run [6.2](#62-start-the-preview-first-time), or open a new shell |
| VM: deploy says `The server rejected its configuration` | It names the broken rule (never the value). Fix `/etc/systemcraft/app.env` with `sudo` and an editor, then deploy again |
| VM: deploy says it rolled back | The new release did not answer `/readyz` within 60 s; the previous one runs again. Read `systemcraft logs app`; if its migration changed the schema, see [6.6](#66-backups-and-restore) |
| VM (T1, Docker): `git is required on the VM` | The folder given to `update` has no `infra/Dockerfile`. Run it from the unpacked zip's root (`bash scripts/vm.sh preview update .`); a zip from GitHub's **Download ZIP** adds one more folder level |
| VM: `Permission denied` running `scripts/vm.sh` | The unzip tool dropped the executable bit: run `bash scripts/vm.sh …` |
| VM: `unzip: command not found` | `python3 -m zipfile -e <zip> <folder>`, or `sudo apt-get install unzip` |
| VM: `Docker Buildx is required`, or the build says `--mount` needs BuildKit | Install `docker-buildx-plugin` from Docker's own repository ([6.4](#64-t1-the-crest-deployment)) |
| VM: `permission denied` on `/var/run/docker.sock` | `sudo usermod -aG docker "$USER"`, then log out and back in |
| VM: the image build fails at `npm install` or `pnpm fetch` with a certificate error | A proxy re-signs HTTPS: `export SYSTEMCRAFT_EXTRA_CA=/path/to/proxy-root.pem` and run the same `vm.sh` command again ([6.4](#64-t1-the-crest-deployment)) |
| VM: Docker Hub answers `toomanyrequests` | Sign in once with any Docker Hub account (`docker login`), then run the same command again |
| VM: `port is already allocated` | Another service uses 8080 (preview) or 80/443 (T1). Stop it, or set `HTTP_PORT` (and on T1 `HTTPS_PORT`) in that project's `compose.env` and run `scripts/vm.sh <env> start` |
| VM: the page does not open from your laptop | Is the VPN connected? Is `systemcraft status` green? Does `sudo ufw status` list `8080/tcp`? ([6.3](#63-sign-up-and-check)) |
| VM: sign-up asks for an access code, or says it is not valid | An administrator set the `auth.signup` gate. Copy the whole code from `systemcraft code` (T1: `APP_ACCESS_CODE` in `t1/app.env`); preview and T1 have different codes. After five failures in 10 minutes, sign-up and sign-in from that address wait until the window passes |
| `vm.sh` says placeholders are left | Fill every `<…>` value in `/srv/systemcraft/<env>/compose.env` and `app.env` with an editor |
| `docker compose` names a missing variable | The `${VAR:?}` guard names it; add it to `compose.env` |
| The server refuses to start | It names the broken rule (never the value); fix `.env` per [configuration and startup rules](./implementation/modules/01-platform-and-operations.md#configuration-and-startup-rules) |
| The docs preview looks old | GitHub Pages publishes only `main`; locally, reload without cache after switching branches. Keep `docs/.nojekyll` |
| A command in this guide does not exist | See [What works today](#7-what-works-today) |
