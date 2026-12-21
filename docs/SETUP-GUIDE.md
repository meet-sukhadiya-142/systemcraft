# SystemCraft · Developer setup guide

Everything a new developer needs: the tech stack, how to set up a laptop (macOS or Windows) with **one command and no Docker**, how to check and test what is built, how to switch the AI between simulated, your own OpenAI key and the Crest gateway, and how to run it on the Crest VM.

> **Status: module 01 (platform and operations) is built.** The one-command setup, the embedded database, `pnpm dev`, the server with its core routes (access-code session, projects, versions, engine runs), health checks, limits, graceful shutdown, CI, the image and the Compose stacks work. The product modules are not built yet: the web page is a **platform status page** until the editor arrives ([04](./implementation/modules/04-canvas-editor-and-projects.md)), and the engine is a **labelled stand-in** that returns the recorded I1 result for the I1 sample only, until the real engine arrives ([03](./implementation/modules/03-calculation-engine.md)). See [What works today](#7-what-works-today). Never report a command as working unless you ran it.

**Contents.** [1 Tech stack](#1-tech-stack) · [2 Quick setup and testing guide](#2-quick-setup-and-testing-guide) · [3 AI configuration](#3-ai-configuration) · [4 Everyday commands](#4-everyday-commands) · [5 Running tests](#5-running-tests) · [6 Run on the Crest VM](#6-run-on-the-crest-vm) · [7 What works today](#7-what-works-today) · [8 Rules for developers](#8-rules-for-developers) · [9 Troubleshooting](#9-troubleshooting)

## 1. Tech stack

One language (TypeScript) end to end, in one monorepo. Versions marked "pinned" are enforced; the rest are fixed in the lockfile. The design reasons are in [ARCHITECTURE §4.9](./ARCHITECTURE.md#49-technology-stack).

| Layer | Technology | Used for |
|---|---|---|
| Runtime and tooling | **Node.js 26** (pinned in `.nvmrc`), **pnpm 12.30.1** (pinned in `packageManager`), Turborepo, TypeScript (strict), tsx | Running everything, installing, building and caching |
| Frontend | React 19, Vite, React Flow (`@xyflow/react`), elkjs, Zustand + Immer + zundo, TanStack Query, Tailwind CSS + shadcn/ui, Recharts, Comlink, html-to-image, jsPDF | Canvas, palette, panels, undo, the in-browser engine worker, charts, exports |
| Backend | Fastify, server-sent events, `@fastify/websocket`, Piscina (worker threads), pino (logging), Zod | API, live job progress, heavy calculations off the main thread, validation |
| Database and jobs | **PostgreSQL 16**, Drizzle ORM, pg-boss (jobs in PostgreSQL, no Redis) | Projects, versions, runs, jobs, traces, budget ledger |
| Local database | `embedded-postgres` (real PostgreSQL 16 binaries in `node_modules`, started by `pnpm dev`) | Local development **without Docker** ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)) |
| Real-time collaboration | Yjs with Hocuspocus | Several people editing one diagram live |
| AI | The official `openai` npm SDK behind one `LLMClient` | Any OpenAI-compatible endpoint: the Crest LiteLLM gateway (Claude models) or OpenAI ([09 AI gateway](./implementation/modules/09-ai-gateway-and-providers.md)) |
| Shared | Zod schemas in `core/domain`, `@noble/hashes` (SHA-256) | One data contract for browser and server; identical result hashes |
| Tests | Vitest, fast-check (property tests), Playwright (end to end) | Unit, property, golden, cross-runtime and journey tests |
| Code quality | ESLint, Prettier, dependency-cruiser (layer rules) | Enforced in CI on every pull request |
| Deployment | Docker, Docker Compose, Caddy (HTTPS) | The protected preview and the Crest VM; optional locally |

**Repository layout** ([REPO §1](./implementation/REPO-AND-STANDARDS.md#1-monorepo-layout)): `frontend/`, `backend/`, `database/`, `ai/`, `core/` (the pure engine and its data), `tests/`, `tools/` (`setup`, `doctor`, `eval`), `infra/` (Docker, Compose, Caddy), `scripts/` (setup and VM scripts) and `docs/` (documentation only). Each module from the [module map](./implementation/modules/README.md#2-module-map) has its own folder inside each layer.

## 2. Quick setup and testing guide

From a fresh laptop to a running, tested app in five steps. The steps are the same on both systems; the commands differ, so macOS and Windows have their own sections. **Verified in this change** on macOS 26 (Apple silicon, zsh): a fresh setup in a clean environment (no Node or pnpm on `PATH`, an empty home folder, port 5432 taken by another PostgreSQL), `pnpm run doctor`, `pnpm run check:api`, every curl command in [2.6](#26-test-scenarios), Ctrl+C shutdown and a second setup run. **Windows** was not available here: the PowerShell setup script and the PowerShell commands below were reviewed but not run. CI runs the Windows setup, `pnpm run doctor` and `pnpm run check:api` on `windows-latest` for every pull request ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)), and `pnpm run check:api` is the same command on both systems.

### 2.1 Prerequisites

| | macOS | Windows |
|---|---|---|
| System | macOS 12 or later, Apple silicon or Intel | Windows 10 (1809 or later) or 11, **x64** |
| Git | Run `git --version`. If it is missing, run `xcode-select --install` | Install [Git for Windows](https://git-scm.com/download/win) with the default options |
| Terminal | Terminal or iTerm (zsh or bash) | Windows PowerShell 5.1 (built in) or PowerShell 7 |
| Network | HTTPS to `nodejs.org` and `registry.npmjs.org`. A company proxy that re-signs TLS (for example Zscaler) is handled by the setup | The same |
| Disk | About 2 GB free | About 2 GB free; clone into a short path such as `C:\dev\systemcraft` |
| Free ports | 3000 (API) and 5173 (web app). The database uses 5432, or the next free port when 5432 is taken | The same |

**You do not need** Node, pnpm, Docker, PostgreSQL, Homebrew or administrator rights. If Node 26 and pnpm 12.30.1 are already on your `PATH`, the setup uses them.

**What the setup changes on your machine: nothing outside the clone.** Node, pnpm, the npm and pnpm caches, the package store and the local database live in the git-ignored `.toolchain/` folder of the clone; dependencies in `node_modules/` folders; your settings in `.env`. Your global npm and pnpm configuration, shell profile, `PATH` and system settings are not changed, no service is installed, and the database listens on `127.0.0.1` only, and only while a command needs it. Deleting the clone removes everything ([2.8](#28-stop-reset-and-remove)).

> **Two pnpm names to avoid.** `pnpm setup` is pnpm's own command and **edits your shell profile**: never run it; the project's setup is the script below. `pnpm doctor` runs pnpm's own check: the project's check is `pnpm run doctor`.

### 2.2 macOS: set up and run

**1. Open Terminal and check Git:**

```sh
git --version
```

**2. Clone the repository** (any folder; spaces in the path are fine):

```sh
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
```

**3. Run the setup.** The first run downloads Node and the dependencies (a few hundred MB; about a minute on a fast connection) and ends with `✓ Setup complete`:

```sh
./scripts/setup.sh
```

To use your own OpenAI key instead of simulated AI, run `./scripts/setup.sh --with-openai` instead ([3](#3-ai-configuration)).

**4. Activate the project's Node and pnpm.** Do this in every new terminal window, from the clone folder:

```sh
. ./.toolchain/env.sh
```

**5. Start the app:**

```sh
pnpm dev
```

Open **http://127.0.0.1:5173**. You see the SystemCraft platform page with the "Simulated AI" banner, the server's versions and every readiness check `ok`. The API is on http://127.0.0.1:3000 and its reference on http://127.0.0.1:5173/docs. Press **Ctrl+C** to stop the web app, the server and the database. Then test it ([2.5](#25-check-that-it-works)).

### 2.3 Windows: set up and run

**1. Open Windows PowerShell** (Start menu → "Windows PowerShell") **and check Git:**

```powershell
git --version
```

**2. Clone the repository into a short path:**

```powershell
New-Item -ItemType Directory -Force C:\dev | Out-Null
Set-Location C:\dev
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
Set-Location systemcraft
```

**3. Run the setup.** `-ExecutionPolicy Bypass` applies to this one command only; it does not change your machine's policy. The first run downloads Node and the dependencies (a few hundred MB) and ends with `✓ Setup complete`:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

To use your own OpenAI key, add `-WithOpenAI` ([3](#3-ai-configuration)). If your organisation's policy blocks PowerShell scripts even with `Bypass`, use the [manual setup](#210-manual-setup-if-the-scripts-cannot-run).

**4. Activate the project's Node and pnpm.** Do this in every new PowerShell window, from the clone folder. The first line allows the activation script **in this window only**:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
. .\.toolchain\env.ps1
```

In Command Prompt instead: `call .toolchain\env.cmd`.

**5. Start the app:**

```powershell
pnpm dev
```

Open **http://127.0.0.1:5173**: the SystemCraft platform page with the "Simulated AI" banner, the server's versions and every readiness check `ok`. The API is on http://127.0.0.1:3000 and its reference on http://127.0.0.1:5173/docs. Press **Ctrl+C** to stop everything (in Command Prompt, answer `Y` to "Terminate batch job"). Then test it ([2.5](#25-check-that-it-works)).

### 2.4 What the setup does

Each step is skipped when it is already done, so the command is safe to run again; a second run changes nothing (no new secrets, no new migrations) ([PLT-13](./implementation/modules/01-platform-and-operations.md#plt-13)).

| Step (as printed) | What happens |
|---|---|
| Bootstrap (before the steps) | Finds Node 26 and pnpm 12.30.1, or installs them into `.toolchain/` (Node from `nodejs.org` with its SHA-256 checked; pnpm from the public npm registry), and writes the activation file: `.toolchain/env.sh` on macOS, `.toolchain/env.ps1` and `env.cmd` on Windows |
| 1/7 Runtime | Checks the Node and pnpm versions |
| 2/7 Public npm registry | Makes this project install from `https://registry.npmjs.org/`, even if your laptop points npm at a company mirror (a project-only `.toolchain/npmrc`; your global config is never changed) |
| 3/7 TLS to the public registry | If a company proxy re-signs HTTPS, exports its root certificate from the macOS keychain or the Windows certificate store to `.toolchain/certs/corporate-root.pem` and adds it to Node's trusted roots. TLS checks are never disabled |
| 4/7 Dependencies | `pnpm install --frozen-lockfile` |
| 5/7 Local configuration | Creates `.env` from `.env.example` with a new `APP_ACCESS_CODE`, `SESSION_SECRET` and database passwords (never printed), **simulated AI**, and a free port for the database |
| 6/7 Database | Creates the embedded PostgreSQL 16 in `.toolchain/pgdata` with the least-privilege `systemcraft` role, applies the migrations and loads the **I1** sample project, then stops the database |
| 7/7 pnpm run doctor | Checks everything ([2.5](#25-check-that-it-works)) and prints the next commands |

The end of a successful run:

```text
▶ 7/7 pnpm run doctor
✓ Node: Node 26.15.1
✓ pnpm: pnpm 12.30.1
✓ npm registry: npm and pnpm use https://registry.npmjs.org/
✓ TLS to the registry: trusted with Node's default roots
✓ Ports: 3000 free, 5173 free
✓ .env: APP_ENV=local, LLM_TRANSPORT=fixture
✓ Database and migrations: embedded PostgreSQL 16 reachable, 1 migration(s) applied
✓ Environment (--check-config): valid (simulated AI)
✓ AI provider (GET /v1/models): not configured (simulated AI): nothing to check

All checks passed.

✓ Setup complete. Next, in each new terminal activate the project's Node and pnpm:
```

**Your access code** is `APP_ACCESS_CODE` in `.env`. Show it with `grep APP_ACCESS_CODE .env` (macOS) or `Select-String APP_ACCESS_CODE .env` (Windows). Never share `.env`; it is git-ignored.

### 2.5 Check that it works

Two commands, the same on macOS and Windows, run from an activated terminal in the clone folder.

**`pnpm run doctor`** checks the machine and the configuration: the nine checks above, each with its fix when it fails. While `pnpm dev` runs, the ports line says `3000 in use by SystemCraft (pnpm dev is running)`.

**`pnpm run check:api`** runs the API test scenarios of [2.6](#26-test-scenarios) and prints each one as passed or failed. It uses the server of a running `pnpm dev`, or starts a server and the database itself and stops them afterwards. The output when everything works:

```text
Health and configuration
  ✓ S1 Liveness: GET /healthz → 200 {"status":"ok"}
  ✓ S2 Readiness: GET /readyz → 200 ready, checks {"db":"ok","migrations":"ok","bundles":"ok","jobRunner":"ok","ledgerOpening":"ok"}
  ✓ S3 Build and versions (simulated AI): aiMode simulated, engine 0.0.0-fixture, catalog cat-2026-12-21
  ✓ S4 Security headers: Content-Security-Policy, X-Content-Type-Options and X-Request-Id are set

Access code session
  ✓ S5 A protected route without a session: GET /api/projects → 401 E_UNAUTHENTICATED
  ✓ S6 A wrong access code: POST /api/session → 401 E_ACCESS_DENIED (1 of 5 failures allowed in 10 minutes)
  ✓ S7 Log in with APP_ACCESS_CODE from .env: 204 with an HttpOnly sc_session cookie; GET /api/session → 200

Sample I1 and the engine (stand-in until module 03)
  ✓ S8 Copy the I1 sample: 201, project prj_…, version ver_… verified, run run_…
  ✓ S9 The I1 result (AGENTS.md reference values): PostgreSQL 80% Warning, $3,341.34 a month (3341340879 micro-USD), slowest path 40.45 ms
  ✓ S10 Run it again (served from the stored run): POST /api/engine/runs → cached: true, same runId
  ✓ S11 How a number was derived: GET …/derivations?pointer=/regimes/baseline/nodes/db/rho → 200
  ✓ S12 A changed design (no stand-in result): saved 201 pending E_UNAVAILABLE; an explicit run → 503 E_UNAVAILABLE
  ✓ S13 A save from a stale parent: 409 E_STALE_PARENT (the head moved)
  ✓ S14 A blank project: 201, state invalid with issue E_NO_ENTRY (nothing to evaluate yet)

Limits
  ✓ S15 Text limit (60 code points): 61 emoji → 422 E_TEXT_LIMIT; 60 → 201
  ✓ S16 Graph limit (100 nodes): 101 nodes → 413 E_GRAPH_TOO_LARGE
  ✓ S17 Body limit (1 MB): 1 MB + 1 byte → 413 E_PAYLOAD_TOO_LARGE

Log out
  ✓ S18 Log out (CONTRACTS §5.1: 204 and clears the cookie): DELETE /api/session → 204 and clears sc_session; then GET /api/projects → 401

✓ All API checks passed
```

- Each run adds three projects named `check:api …` and a 60-emoji one to your local database; `pnpm db:reset` removes them.
- S6 uses one of the five failed logins allowed per 10 minutes. Running `pnpm run check:api` more than five times within 10 minutes against the same `pnpm dev` hits the login limit (S6 and S7 then fail with `E_RATE_LIMITED`); restart `pnpm dev` to reset it.

### 2.6 Test scenarios

The scenarios behind `pnpm run check:api`, to explore by hand. Start `pnpm dev` in one terminal and run the commands in a **second, activated terminal** in the clone folder.

| ID | Scenario | Expected result |
|---|---|---|
| S1 | Liveness | `GET /healthz` → `200 {"status":"ok"}` |
| S2 | Readiness | `GET /readyz` → `200`, `status: "ready"`, every check `ok` |
| S3 | Build and versions | `GET /api/meta` → `aiMode: "simulated"`, engine `0.0.0-fixture` (the stand-in) |
| S4 | Security headers | `Content-Security-Policy`, `X-Content-Type-Options: nosniff` and `X-Request-Id` on every response |
| S5 | No session | `GET /api/projects` → `401 E_UNAUTHENTICATED` |
| S6 | Wrong access code | `POST /api/session` → `401 E_ACCESS_DENIED` |
| S7 | Log in | `POST /api/session` with `APP_ACCESS_CODE` → `204` and an `HttpOnly` `sc_session` cookie; `GET /api/session` → `scope` and `expiresAt` (12 hours) |
| S8 | Copy the I1 sample | `POST /api/projects {"sample":"I1"}` → `201`, version `verified` with a `runId` |
| S9 | The I1 result | PostgreSQL utilisation `0.8`, health `warning`; monthly cost `3341340879` micro-USD ($3,341.34); slowest path `40.45` ms |
| S10 | Run again | `POST /api/engine/runs` → `cached: true` with the same `runId` |
| S11 | Derivation | `GET /api/engine/runs/:runId/derivations?pointer=/regimes/baseline/nodes/db/rho` → `200` with the formula `util.primaryReplica` |
| S12 | Change the design | Save the I1 copy at 1,500 RPS → `201`, `state: "pending"`, `runError: "E_UNAVAILABLE"`: the stand-in has no result for it (the real engine arrives with module 03) |
| S13 | Stale parent | Save again from the old version → `409 E_STALE_PARENT` |
| S14 | Blank project | `POST /api/projects {"sample":null}` → `201`, version `invalid` with issue `E_NO_ENTRY` |
| S15 | Text limit | A 61-character project name → `422 E_TEXT_LIMIT` (60 is accepted) |
| S16 | Graph limit | A design with 101 nodes → `413 E_GRAPH_TOO_LARGE` |
| S17 | Body limit | A body over 1 MB → `413 E_PAYLOAD_TOO_LARGE` |
| S18 | Log out | `DELETE /api/session` → `204` and the cookie is cleared; the next request → `401` |
| S19 | Login rate limit | After 5 wrong codes in 10 minutes → `429 E_RATE_LIMITED` with `Retry-After`, even for the right code. Run it last: it blocks logins from your machine until you restart `pnpm dev` |
| S20 | Graceful shutdown | Ctrl+C in the `pnpm dev` terminal → the server logs `shutting down` and `shutdown complete`, then `[dev] stopped`; nothing keeps running |
| S21 | Web app | http://127.0.0.1:5173 shows the platform page, the "Simulated AI" banner and readiness `ok` (through the Vite proxy to the API) |

#### macOS (curl)

Set up the variables and a small JSON helper once per terminal:

```sh
BASE=http://127.0.0.1:3000
CODE="$(sed -n 's/^APP_ACCESS_CODE=//p' .env)"
JAR="$(mktemp)"
json() { node -p "const d = JSON.parse(require('fs').readFileSync(0, 'utf8')); $1"; }
```

S1–S4, health, versions and headers:

```sh
curl -s "$BASE/healthz"; echo
curl -s "$BASE/readyz"; echo
curl -s "$BASE/api/meta" | json 'd.aiMode + " " + d.versions.engine'
curl -s -D - -o /dev/null "$BASE/api/meta" | grep -iE 'content-security-policy|x-content-type-options|x-request-id'
```

S5–S7, the session (`HTTP 401`, `HTTP 401`, then `HTTP 204` and the session):

```sh
curl -s -w ' HTTP %{http_code}\n' "$BASE/api/projects"
curl -s -w ' HTTP %{http_code}\n' -H 'content-type: application/json' -d '{"accessCode":"wrong-code"}' "$BASE/api/session"
curl -s -c "$JAR" -o /dev/null -w 'HTTP %{http_code}\n' -H 'content-type: application/json' -d "{\"accessCode\":\"$CODE\"}" "$BASE/api/session"
curl -s -b "$JAR" "$BASE/api/session"; echo
```

S8–S11, the I1 sample and its result (prints `verified run_…`, then `0.8 warning 3341340879 40.45`, then `true` and the same run ID):

```sh
I1="$(curl -s -b "$JAR" -H 'content-type: application/json' -d '{"name":"My I1 copy","sample":"I1"}' "$BASE/api/projects")"
PID="$(echo "$I1" | json d.project.projectId)"
VID="$(echo "$I1" | json d.version.versionId)"
RID="$(echo "$I1" | json d.version.runId)"
echo "$I1" | json 'd.version.state + " " + d.version.runId'
curl -s -b "$JAR" "$BASE/api/engine/runs/$RID" | json '[d.result.regimes.baseline.nodes.db.rho, d.result.regimes.baseline.nodes.db.health, d.result.cost.totalMicroUsd, d.result.regimes.baseline.latency.e2eMs.toFixed(2)].join(" ")'
curl -s -b "$JAR" -H 'content-type: application/json' -d "{\"projectId\":\"$PID\",\"versionId\":\"$VID\"}" "$BASE/api/engine/runs" | json 'd.cached + " " + d.runId'
curl -s -b "$JAR" "$BASE/api/engine/runs/$RID/derivations?pointer=/regimes/baseline/nodes/db/rho"; echo
```

S12–S14, saves (prints `pending E_UNAVAILABLE`, then a `409 E_STALE_PARENT` body, then `invalid E_NO_ENTRY`):

```sh
DOC="$(curl -s -b "$JAR" "$BASE/api/versions/$VID" | json 'd.doc.workload.rps = 1500, JSON.stringify(d.doc)')"
curl -s -b "$JAR" -H 'content-type: application/json' -d "{\"parentId\":\"$VID\",\"clientRev\":2,\"doc\":$DOC,\"inputOrigins\":{}}" "$BASE/api/projects/$PID/versions" | json 'd.state + " " + d.runError'
curl -s -b "$JAR" -w ' HTTP %{http_code}\n' -H 'content-type: application/json' -d "{\"parentId\":\"$VID\",\"clientRev\":3,\"doc\":$DOC,\"inputOrigins\":{}}" "$BASE/api/projects/$PID/versions"
curl -s -b "$JAR" -H 'content-type: application/json' -d '{"name":"Blank","sample":null}' "$BASE/api/projects" | json 'd.version.state + " " + d.version.issues.map((i) => i.code).join(",")'
```

S15–S17, limits (`HTTP 422`, `HTTP 413`, `HTTP 413`):

```sh
LONG="$(node -p "'x'.repeat(61)")"
curl -s -b "$JAR" -w ' HTTP %{http_code}\n' -H 'content-type: application/json' -d "{\"name\":\"$LONG\",\"sample\":null}" "$BASE/api/projects"
HEAD_VID="$(curl -s -b "$JAR" "$BASE/api/projects/$PID" | json d.head.versionId)"
BIG_DOC="$(echo "$DOC" | json 'while (d.nodes.length < 101) d.nodes.push({ ...d.nodes[0], id: "extra" + d.nodes.length }); JSON.stringify(d)')"
curl -s -b "$JAR" -w ' HTTP %{http_code}\n' -H 'content-type: application/json' -d "{\"parentId\":\"$HEAD_VID\",\"clientRev\":4,\"doc\":$BIG_DOC,\"inputOrigins\":{}}" "$BASE/api/projects/$PID/versions"
BODY="$(mktemp)"
node -e 'process.stdout.write(JSON.stringify({ name: "x".repeat(1048576), sample: null }))' > "$BODY"
curl -s -b "$JAR" -w ' HTTP %{http_code}\n' -H 'content-type: application/json' --data-binary "@$BODY" "$BASE/api/projects"
```

S18, log out (`HTTP 204`, then `HTTP 401`):

```sh
curl -s -b "$JAR" -c "$JAR" -X DELETE -o /dev/null -w 'HTTP %{http_code}\n' "$BASE/api/session"
curl -s -b "$JAR" -w ' HTTP %{http_code}\n' "$BASE/api/projects"
rm -f "$JAR" "$BODY"
```

S19, the login rate limit, last (prints `401` until five failures, then `429`, the `Retry-After` header and the `E_RATE_LIMITED` body); restart `pnpm dev` afterwards to log in again:

```sh
for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w '%{http_code} ' -H 'content-type: application/json' -d '{"accessCode":"wrong-code"}' "$BASE/api/session"; done; echo
curl -s -D - -H 'content-type: application/json' -d '{"accessCode":"wrong-code"}' "$BASE/api/session" | grep -iE 'retry-after|E_RATE_LIMITED'
```

#### Windows (PowerShell)

PowerShell reports a `4xx` answer as an error; the `try`/`catch` lines print its status and body instead. These commands were reviewed but not run in this change; `pnpm run check:api` runs the same scenarios on Windows. Set up the variables once per window:

```powershell
$Base = 'http://127.0.0.1:3000'
$Code = (Select-String -Path .env -Pattern '^APP_ACCESS_CODE=(.+)$').Matches[0].Groups[1].Value
function Show-Error { param($Err) "HTTP $($Err.Exception.Response.StatusCode.value__) $($Err.ErrorDetails.Message)" }
```

S1–S4, health, versions and headers:

```powershell
Invoke-RestMethod "$Base/healthz"
Invoke-RestMethod "$Base/readyz" | ConvertTo-Json
(Invoke-RestMethod "$Base/api/meta").aiMode
(Invoke-RestMethod "$Base/api/meta").versions.engine
(Invoke-WebRequest "$Base/api/meta" -UseBasicParsing).Headers['Content-Security-Policy']
```

S5–S7, the session (`HTTP 401` twice, then the session's `scope` and `expiresAt`):

```powershell
try { Invoke-RestMethod "$Base/api/projects" } catch { Show-Error $_ }
try { Invoke-RestMethod -Method Post "$Base/api/session" -ContentType 'application/json' -Body (@{ accessCode = 'wrong-code' } | ConvertTo-Json) } catch { Show-Error $_ }
Invoke-RestMethod -Method Post "$Base/api/session" -ContentType 'application/json' -Body (@{ accessCode = $Code } | ConvertTo-Json) -SessionVariable sc
Invoke-RestMethod "$Base/api/session" -WebSession $sc
```

S8–S10, the I1 sample and its result (`verified`, then `0.8`, `warning`, `3341340879`, `40.45`, then `True`):

```powershell
$i1 = Invoke-RestMethod -Method Post "$Base/api/projects" -ContentType 'application/json' -Body (@{ name = 'My I1 copy'; sample = 'I1' } | ConvertTo-Json) -WebSession $sc
$i1.version.state
$run = Invoke-RestMethod "$Base/api/engine/runs/$($i1.version.runId)" -WebSession $sc
$run.result.regimes.baseline.nodes.db.rho
$run.result.regimes.baseline.nodes.db.health
$run.result.cost.totalMicroUsd
[math]::Round($run.result.regimes.baseline.latency.e2eMs, 2)
(Invoke-RestMethod -Method Post "$Base/api/engine/runs" -ContentType 'application/json' -Body (@{ projectId = $i1.project.projectId; versionId = $i1.version.versionId } | ConvertTo-Json) -WebSession $sc).cached
```

S14 and S18, a blank project and log out (`invalid E_NO_ENTRY`, then `HTTP 401` after logging out):

```powershell
$blank = Invoke-RestMethod -Method Post "$Base/api/projects" -ContentType 'application/json' -Body (@{ name = 'Blank'; sample = $null } | ConvertTo-Json) -WebSession $sc
"$($blank.version.state) $($blank.version.issues.code)"
Invoke-RestMethod -Method Delete "$Base/api/session" -WebSession $sc
try { Invoke-RestMethod "$Base/api/projects" -WebSession $sc } catch { Show-Error $_ }
```

The save, limit and rate-limit scenarios (S11–S13, S15–S17, S19) need large JSON bodies; on Windows, check them with `pnpm run check:api`, or use the curl commands above in Git Bash (installed with Git for Windows) after `export PATH="$PWD/.toolchain/node:$PWD/.toolchain/pnpm:$PATH"`.

#### Browser (both systems)

- **http://127.0.0.1:5173**: the platform page (S21). Stop `pnpm dev` and reload: the page reports that it cannot reach the API.
- **http://127.0.0.1:5173/docs**: the API reference (Swagger UI), generated from the same schemas as `docs/openapi.json`. It exists only in local and preview environments.

### 2.7 Sample data

| What | Where | Contents |
|---|---|---|
| The **I1** sample project | Loaded by the setup and `pnpm samples:load` (read-only; "copy" it, as in S8). Source: `core/domain/fixtures/doc.i1.json` | Client → API gateway → ALB (`lb.medium`) → app (Fargate, `compute.medium` × 4) → Redis cache (75% hit ratio, reads) → PostgreSQL (`sql.small`, single AZ, 100 GB); writes go from the app to PostgreSQL. Workload 1,000 RPS, 80% reads, 2 KB payloads. Targets: $1,500 a month, 200 ms |
| The I1 result | `core/domain/fixtures/engine-result.i1.json` (the [ENG-02](./implementation/modules/03-calculation-engine.md#eng-02) fixture) | PostgreSQL 80% Warning (app 50%, load balancer 20%, gateway 10%, cache 4%, all Healthy); slowest path 40.45 ms; $3,341.34 a month in eight line items; verdict **INFEASIBLE** because the cost is over the $1,500 budget |
| API examples | `core/domain/fixtures/api/*.json` | A request and response for every route of [CONTRACTS §5](./implementation/CONTRACTS.md), checked against the schemas by `pnpm contracts` |
| Test scenarios | [2.6](#26-test-scenarios) and `tools/setup/src/api-check.ts` | S1–S21 |

**Until module 03 ships, the engine is a labelled stand-in** (`backend/src/core/compute/fixture-engine.ts`, version `0.0.0-fixture`): the I1 design gets the recorded result above; any other valid design is saved `pending` with `E_UNAVAILABLE` (S12), and an empty design is `invalid` with `E_NO_ENTRY` (S14). Catalog and knowledge data are labelled fixtures in the same way until modules 02 and 10. None of these figures is evidence of the real engine.

### 2.8 Stop, reset and remove

| Task | macOS | Windows |
|---|---|---|
| Stop the app | Ctrl+C in the `pnpm dev` terminal: the server finishes in-flight requests, then the database stops | The same |
| Start the local database from empty (deletes local projects; stop `pnpm dev` first) | `pnpm db:reset` | `pnpm db:reset` |
| Remove the toolchain and dependencies, keep the clone | `rm -rf .toolchain` then `find . -name node_modules -type d -prune -exec rm -rf {} +` | Close every terminal that uses the clone, then delete the clone folder (below) and clone again |
| Remove everything | Delete the clone folder: `cd ..` then `rm -rf systemcraft` | Delete the clone folder in Explorer, or from its parent folder: `cmd /c "rmdir /s /q systemcraft"` |

On Windows, use Explorer or `rmdir /s /q`, not `Remove-Item -Recurse`: `node_modules` contains links into the clone's own folders, which Windows PowerShell 5.1 may follow.

### 2.9 Your own PostgreSQL or Docker (optional)

Set `DATABASE_URL` in `.env` and the embedded database is not started (the tools then use your database for `pnpm dev`, `pnpm test`, `pnpm db:migrate` and `pnpm samples:load`):

| Option | How |
|---|---|
| Embedded (default) | Leave `DATABASE_URL` unset. Data lives in `.toolchain/pgdata`; `pnpm db:reset` starts again from empty |
| Your own PostgreSQL 16 | Create the role and database as `database/init/01-systemcraft.sh` does (`systemcraft`, NOSUPERUSER NOCREATEDB NOCREATEROLE, owning database `systemcraft`), then set `DATABASE_URL=postgres://systemcraft:<password>@localhost:5432/systemcraft` and run `pnpm db:migrate` and `pnpm samples:load` |
| Docker | `pnpm db:up` starts the Compose `db` service on `127.0.0.1:5432` (set `DB_HOST_PORT` in `.env` for another port) and creates the role from `SYSTEMCRAFT_DB_PASSWORD`; then set `DATABASE_URL` as above and run `pnpm db:migrate`. `pnpm db:down` stops it. Not run in this change (no Docker on the test machine) |

### 2.10 Manual setup (if the scripts cannot run)

**macOS**, when the Node download fails (for example when `nodejs.org` is blocked): install Node 26 your usual way (nvm, fnm or the installer from nodejs.org), open a new terminal in the clone folder, check that `node --version` prints `v26.…`, and run the setup again. It uses your Node and installs only pnpm into `.toolchain/`:

```sh
node --version
./scripts/setup.sh
```

**Windows, Command Prompt** (for example when a group policy blocks PowerShell scripts):

1. Download the Windows x64 zip of the latest Node 26 from https://nodejs.org/dist/latest-v26.x/ (`node-v26.….-win-x64.zip`) and extract it so that `.toolchain\node\node.exe` exists in the clone.
2. In Command Prompt, in the clone folder:

```bat
set "PATH=%CD%\.toolchain\node;%CD%\.toolchain\pnpm;%PATH%"
set "npm_config_registry=https://registry.npmjs.org/"
set "pnpm_config_registry=https://registry.npmjs.org/"
set "npm_config_cache=%CD%\.toolchain\npm-cache"
set "pnpm_config_store_dir=%CD%\.toolchain\pnpm-store"
set "pnpm_config_cache_dir=%CD%\.toolchain\pnpm-cache"
set "pnpm_config_state_dir=%CD%\.toolchain\pnpm-state"
npm install --global --prefix .toolchain\pnpm pnpm@12.30.1
node tools\setup\index.mjs
```

In later Command Prompt windows, run the `set` lines again before `pnpm dev`.

## 3. AI configuration

The app talks to **any OpenAI-compatible endpoint** through the `openai` SDK. Switching provider is **only a change in `.env`**, never a code change ([09 AI gateway, provider configuration](./implementation/modules/09-ai-gateway-and-providers.md)). The AI features themselves arrive with modules 09, 11 and 13; with module 01, the server checks these variables at startup and `pnpm run doctor` checks the connection.

| Variable | Meaning |
|---|---|
| `LLM_TRANSPORT` | `fixture` = simulated AI (default, free, no key); `direct` = real model calls |
| `LLM_BASE_URL` | The provider's origin, without `/v1` (the SDK adds it) |
| `LLM_API_KEY` | The bearer token |
| `LLM_MODEL_ROUTES` | JSON: task profile (`fast`, `design`, `explain`, `critic`) → primary and fallback model |
| `LLM_TOKEN_PARAM` | `max_tokens` for the Crest gateway, `max_completion_tokens` for OpenAI |
| `LLM_CA_BUNDLE` | Extra CA certificates, **added** to the normal trusted roots: the Crest `CDSYS-CA-bundle.crt`, or your company root on a company laptop |
| `LLM_BUDGET_USD` | Hard spending cap; required with `direct` (`10`) |

**Simulated AI (default).** `LLM_TRANSPORT=fixture` and **no other `LLM_*` variable**: the server refuses to start if one is set with `fixture`. AI answers come from labelled fixtures, nothing is charged, and the "Simulated AI" banner stays visible. This is all you need for most work.

**Your own OpenAI key** (your money, never the team's key). Run the setup with `--with-openai` (macOS) or `-WithOpenAI` (Windows): it asks for the key without echoing it and writes these lines into `.env`, adding `LLM_CA_BUNDLE=<clone>/.toolchain/certs/corporate-root.pem` when step 3 found a company root. Or set them yourself:

```sh
LLM_TRANSPORT=direct
LLM_BASE_URL=https://api.openai.com
LLM_API_KEY=<your OpenAI key>
LLM_MODEL_ROUTES=<copy the OpenAI example from .env.example>
LLM_TOKEN_PARAM=max_completion_tokens
LLM_BUDGET_USD=10
```

**The Crest gateway** (Claude models, the team's $10 budget). Only on the Crest VM (T1) and the approved probe machine, never on a laptop or the preview. It needs the Crest VPN, the gateway host mapping and the CA bundle from [hackathon2_api_sop.md](./hackathon2_api_sop.md). The values below are placeholders; the real ones live in the team password manager, never in Git:

```sh
LLM_TRANSPORT=direct
LLM_BASE_URL=<crest-gateway-origin>
LLM_API_KEY=<team key>
LLM_MODEL_ROUTES=<the Hack-C-… routes from .env.example>
LLM_TOKEN_PARAM=max_tokens
LLM_CA_BUNDLE=/run/secrets/gateway-ca.pem
LLM_BUDGET_USD=10
```

`pnpm run doctor` checks the connection with the free `GET /v1/models` call. It costs no tokens.

## 4. Everyday commands

Run them from an activated terminal ([2.2](#22-macos-set-up-and-run) step 4, [2.3](#23-windows-set-up-and-run) step 4) in the clone folder.

| Task | Command |
|---|---|
| Start everything (web app, API, embedded database) | `pnpm dev` |
| Check your machine | `pnpm run doctor` (not `pnpm doctor`) |
| Run the API test scenarios | `pnpm run check:api` |
| Apply new migrations after `git pull` | `pnpm db:migrate` |
| Start the local database from empty | `pnpm db:reset` |
| Load the sample projects again | `pnpm samples:load` (an existing sample is kept) |
| Create a migration after a schema change | `pnpm db:generate` (one migration per pull request) |
| Regenerate committed files | `pnpm openapi:gen` (`docs/openapi.json`) and `pnpm bundles:manifest` (`backend/bundles.manifest.json`) |
| Preview the documentation site | `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs`, then open http://127.0.0.1:8080/ |
| The database in Docker (optional) | `pnpm db:up`, `pnpm db:down` ([2.9](#29-your-own-postgresql-or-docker-optional)) |
| The whole stack in containers (optional) | `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile app up --build` |

Planned commands arrive with their slices: `pnpm samples:build`, `pnpm docs:gen` and `pnpm fixtures:new` ([REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration)).

## 5. Running tests

Before every pull request, run what CI runs:

```sh
pnpm lint && pnpm typecheck && pnpm lint:layers && pnpm test && pnpm contracts && pnpm build
```

| Command | What it runs |
|---|---|
| `pnpm test` | Unit and integration tests. Database tests use `DATABASE_URL`, or the embedded database once the setup has created it (started and stopped around the run); without either they are skipped locally and **fail in CI**. One package: `pnpm --filter @systemcraft/<package> test` |
| `pnpm contracts` | The contract checks of [CONTRACTS §10](./implementation/CONTRACTS.md) that have producers today, plus `pnpm openapi:gen --check` and `pnpm bundles:manifest --check` |
| `pnpm run check:api` | The API scenarios S1–S18 against a running or temporary server ([2.5](#25-check-that-it-works)) |
| `pnpm test:golden`, `pnpm test:property`, `pnpm test:e2e` | Planned: the engine's golden cases (T-01), property tests (T-03, T-07, T-26) and Playwright journeys arrive with modules 03, 18 and 04 |

The full CI stage list is in [REPO §8](./implementation/REPO-AND-STANDARDS.md#8-ci-pipeline-githubworkflowsciyml-gd-2); `.github/workflows/ci.yml` also runs the setup on macOS, Linux and Windows and renders the Compose files.

## 6. Run on the Crest VM

On the VM, always use **Docker Compose**: the same image as CI and the preview, with health checks, restarts and backups. The full step-by-step runbook (prerequisites, env files, CA bundle, host mapping, first start, update, roll back) is [Set up the Crest VM](./implementation/modules/01-platform-and-operations.md#set-up-the-crest-vm). `scripts/vm.sh` ([PLT-14](./implementation/modules/01-platform-and-operations.md#plt-14)) runs each operation as one command; copy `infra/`, `database/init/` and `scripts/vm.sh` to `/srv/systemcraft/` first. It has been syntax-checked and its preflight tested, but not yet run on a VM.

| Task | Command |
|---|---|
| First start (after the env files and CA bundle are in place) | `./scripts/vm.sh up` |
| Deploy a new image | `./scripts/vm.sh update <image or tarball> [--expect-id sha256:…]` |
| Go back to the previous image | `./scripts/vm.sh rollback` |
| Health and versions | `./scripts/vm.sh status` |
| Logs | `./scripts/vm.sh logs [service]` |

The first promotion of a release to T1 follows [PLT-10](./implementation/modules/01-platform-and-operations.md#plt-10) step by step, because the budget ledger must be opened between migrating and starting the app.

## 7. What works today

| Works now (module 01) | Arrives with |
|---|---|
| `scripts/setup.sh`, `scripts/setup.ps1`, the embedded database, `pnpm dev`, `pnpm run doctor`, `pnpm run check:api`, `pnpm db:migrate`, `db:reset`, `db:generate`, `samples:load`, `openapi:gen`, `bundles:manifest`, `contracts` | — |
| The server: health checks, `/api/meta`, the access-code session, projects, versions (three save states), engine runs and derivations, rate and size limits, security headers, graceful shutdown | — |
| The platform page at http://127.0.0.1:5173 and the API reference at `/docs` | The app shell, canvas and panels: [04 Canvas editor](./implementation/modules/04-canvas-editor-and-projects.md) |
| Engine results for the **I1 sample only** (labelled stand-in, version `0.0.0-fixture`) | The real engine: [03 Calculation engine](./implementation/modules/03-calculation-engine.md) |
| Labelled catalog, pricing and knowledge fixtures | [02 Component catalog](./implementation/modules/02-component-catalog-and-pricing.md), [10 Knowledge](./implementation/modules/10-knowledge-and-policy-checks.md) |
| CI (`.github/workflows/ci.yml`), the image (`infra/Dockerfile`), the Compose stacks, `infra/smoke.sh`, `infra/backup.sh`, `scripts/vm.sh` (statically checked; Docker was not available on the test machine) | The preview host and T1: [PLT-06](./implementation/modules/01-platform-and-operations.md#plt-06), [PLT-09](./implementation/modules/01-platform-and-operations.md#plt-09), [PLT-10](./implementation/modules/01-platform-and-operations.md#plt-10) |
| — | Accounts and workspaces ([06](./implementation/modules/06-accounts-workspaces-and-access.md)), AI ([09](./implementation/modules/09-ai-gateway-and-providers.md), [11](./implementation/modules/11-ai-draft-and-advisor.md), [13](./implementation/modules/13-ai-decisions-and-approaches.md)), jobs ([08](./implementation/modules/08-jobs-events-and-tracing.md)), scenarios ([12](./implementation/modules/12-scenarios-and-optimisation.md)) and the other modules ([roadmap](./implementation/ROADMAP.md)) |

If a command in this guide is missing from `package.json`, it has not been built yet: report the check as not run, never as passing.

## 8. Rules for developers

- **Where to start.** Read the [module map](./implementation/modules/README.md), pick a slice from the [roadmap](./implementation/ROADMAP.md), then read its module's **Requirements** section and the slice.
- **One slice, one branch, one pull request.** Branch from `main` as `<module>/<slice-id>-<slug>` (for example `engine/eng-08-queue-fluid`), keep it short-lived, rebase with `git rebase origin/main`, push with `--force-with-lease` (never `--force`), and keep it under about 400 changed lines ([module rules](./implementation/modules/README.md#4-working-rules)).
- **Secrets.** The repository and its site are public, and Git history is permanent. `.env` is git-ignored; commit only `.env.example` with placeholders. Never commit a key, the gateway origin or host mapping, or the CA bundle. Never print a secret. If one is pushed, rotate it first, then remove it ([AGENTS.md](../AGENTS.md#security-and-secrets)).
- **Registry.** Install only from `https://registry.npmjs.org/`; never run `npm config set`, `pnpm config set`, `pnpm setup` or `npm login`, and never disable TLS checks.
- **No ad hoc AI calls** to the Crest gateway. Live evaluation runs, `pnpm probe` and deploys need an explicit request ([AGENTS.md](../AGENTS.md#commands)).
- **Keep docs current.** A change to setup, commands or paths updates this guide and `AGENTS.md` in the same pull request.
- Code lives outside `docs/`; `docs/` is documentation only and is published from `main`.

## 9. Troubleshooting

Run `pnpm run doctor` first: it names the problem and its fix.

| Problem | Fix |
|---|---|
| `pnpm doctor` prints pnpm's own checks, or `pnpm setup` changed your shell profile | These are pnpm's built-in commands. Use `pnpm run doctor` and the setup script. If `pnpm setup` ran, remove the `PNPM_HOME` lines it added to your shell profile |
| `command not found: pnpm` or the wrong Node version | Activate the toolchain in this terminal: `. ./.toolchain/env.sh` (macOS) or `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass; . .\.toolchain\env.ps1` (Windows) |
| Windows: "running scripts is disabled on this system" | Run the setup with `powershell -ExecutionPolicy Bypass -File …` and activate with the `Set-ExecutionPolicy -Scope Process` line first. If a group policy still blocks it, use the [Command Prompt setup](#210-manual-setup-if-the-scripts-cannot-run) |
| Installs fail with a certificate or `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` error | Your company proxy re-signs HTTPS. Re-run the setup, which exports the company root to `.toolchain/certs/`. If it finds none, ask IT for the root certificate (PEM) and save it as `.toolchain/certs/corporate-root.pem`. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` |
| Packages come from a company mirror, or the lockfile names one | Re-run the setup and activate the toolchain; `pnpm config get registry` must print `https://registry.npmjs.org/` |
| Port 5432 is in use (another PostgreSQL) | A new `.env` already uses the next free port. With an existing `.env`, set `EMBEDDED_PG_PORT=5433` (any free port) |
| Port 3000 or 5173 is in use | Stop the other program (`pnpm run doctor` names the port); another `pnpm dev` counts |
| `/readyz` says `migrations pending` | `pnpm db:migrate` |
| `migrations drifted`, or you want a clean database | `pnpm db:reset` (embedded) or reset your own database; this deletes local data |
| The embedded database did not start | Read `.toolchain/pgdata.log`; `pnpm db:reset` recreates the database (deletes local data) |
| "The embedded database … was created with other passwords than .env holds" | `.env` was deleted or regenerated after the database was created. Restore the previous `.env`, or run `pnpm db:reset` (deletes local data) |
| `E_RATE_LIMITED` when logging in | Five wrong access codes in 10 minutes. Wait for `Retry-After`, or restart `pnpm dev` (the counters are in memory) |
| A save stays `pending` with `E_UNAVAILABLE` | Expected for every design except I1 until the real engine arrives ([2.7](#27-sample-data)) |
| The server refuses to start | It names the broken rule (never the value); fix `.env` per [configuration and startup rules](./implementation/modules/01-platform-and-operations.md#configuration-and-startup-rules). An `LLM_*` variable next to `LLM_TRANSPORT=fixture` is the most common cause |
| AI calls fail with a certificate error | Set `LLM_CA_BUNDLE` to your company root (laptop) or the Crest CA bundle (VM) |
| OpenAI returns `Unsupported parameter: 'max_tokens'` | Set `LLM_TOKEN_PARAM=max_completion_tokens` |
| Crest gateway: `key not allowed to access model` | Use the `Hack-C-` model names in `LLM_MODEL_ROUTES` |
| Crest gateway: cannot connect | Connect the VPN and check the gateway host mapping on the VM ([SOP](./hackathon2_api_sop.md)) |
| The docs preview looks old | GitHub Pages publishes only `main`; locally, reload without cache after switching branches. Keep `docs/.nojekyll` |
| A command in this guide does not exist | See [What works today](#7-what-works-today) |
