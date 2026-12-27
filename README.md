# AI Alchemist

## Team
- Team lead: Meet Sukhadiya
- Members: Parth Darji, Meet Sukhadiya, Jeet Savsani, Shivang Dave, Dhruvrajsinh Rathavi, Smit Padaliya

## Problem statement
SystemCraft

An architecture decision platform. Draw or import a backend design, set traffic, latency and budget targets, and compare changes. A deterministic engine calculates every number; AI proposes designs and explains the results.

## Links
- Platform URL: [http://10.50.9.152:8080/](http://10.50.9.152:8080/)
- Demo video and submission documents: [Google Drive folder](https://drive.google.com/drive/folders/156a60mrOsS0u8xgi8iiCXARA2YowTV1M?usp=sharing)

## Architecture
Full version: [one-page architecture note](./docs/systemcraft-architecture-note.pdf). Detailed design: [ARCHITECTURE.md](./docs/ARCHITECTURE.md).

| Component | What it does |
|---|---|
| **Web app** (`frontend/`) | Canvas, inspector, results, scenarios and AI panels. A Web Worker runs the engine to preview each edit |
| **Server** (`backend/`) | One Fastify process: API, live job progress, background job runner and a worker-thread pool for heavy calculations |
| **Core packages** (`core/`) | Pure TypeScript: component catalog and prices, calculation engine, scenarios, optimiser, knowledge cards and quality checks |
| **AI layer** (`ai/`) | Five pipelines (draft, Advisor, decision report, Architect, reviewer) and the only client that calls a model |
| **PostgreSQL** (`database/`) | Projects, versions, engine runs, jobs, traces and AI spend. Row-level security separates workspaces |

How they connect:

1. **Edit.** The browser worker recalculates the design at once. Autosave sends it to the API, which stores a version and runs the same engine. The design shows as Verified only when both result hashes match.
2. **Ask AI.** The API saves a job in PostgreSQL. The job runner calls the model through the AI client, then code checks the answer and runs the engine. Progress streams to the browser with server-sent events.
3. **Apply.** An AI proposal changes the design only when the user clicks Apply.

## Tech stack
| Area | Used |
|---|---|
| Language | TypeScript (strict) everywhere, on Node.js 26 |
| Frontend | React 19, Vite, React Flow, Zustand, TanStack Query, Tailwind CSS, shadcn/ui, Recharts |
| Backend | Fastify, Zod, Piscina, pino |
| Storage and jobs | PostgreSQL 16, Drizzle ORM, pg-boss (the job queue is also in PostgreSQL) |
| Models | Claude models through the Crest gateway, or OpenAI models, using the `openai` SDK |
| Tests and tooling | Vitest, fast-check, Playwright, pnpm workspaces, Turborepo |

## AI usage
A workspace owner or admin chooses the provider, OpenAI or the Crest gateway, in Workspace settings. These are the default models at Medium effort; users can also pick Low, High or Advanced, which change some of them.

| Task | Crest gateway | OpenAI |
|---|---|---|
| Read the requirement; plan an Advisor answer | `Hack-C-haiku-5-5` | `gpt-6-luna` |
| Propose a design; suggest Architect changes | `Hack-C-sonnet-5-5` | `gpt-6.2-sol` |
| Write explanations, Advisor answers and decision reports | `Hack-C-sonnet-5-5` | `gpt-6.2-sol` |
| Review a design for judgement flaws | `Hack-C-opus-5-5` | `gpt-6.3-astra` |

**Rule-based, not AI:**

- Throughput, latency, utilisation, queue and cost calculations, and the feasibility verdict.
- Traffic surge, scaling, component swaps, the five failure tests and the N+1 sweep.
- Sizing, the lowest-cost search and its proof.
- Ranking options and choosing the recommendation.
- Checks on requirements, on design policy and on AI text. A number in AI text must match a stored engine result, or it is not shown.

## Setup and run
**Prerequisites:** Git, and internet access to `registry.npmjs.org` and `nodejs.org`. Node, pnpm and PostgreSQL are installed inside the project folder, so Docker and admin rights are not needed.

**macOS or Linux:**

```sh
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
./scripts/setup.sh
./scripts/dev.sh
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/meet-sukhadiya-142/systemcraft.git
cd systemcraft
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
```

Open `http://localhost:5173`, create an account and load the checkout sample. Press Ctrl+C to stop.

**Turn on real AI.** The app starts with simulated AI and needs no key. To use a real model, add a key in the app as a workspace owner or admin:

1. On the home page, choose **Set up your AI key** on the **AI** card, or open **Workspace settings → AI provider**.
2. Under **Provider**, pick **OpenAI** or **Crest LLM gateway**.
3. Paste the key into **API key** and choose **Save & test**. A green banner confirms that AI is ready.

The key is stored encrypted, and only its last four characters are shown again. All AI requests in that workspace then use it.

**Environment variables.** Setup creates `.env` from [`.env.example`](./.env.example) and generates the secrets, so a local run needs no edits.

| Variable | Purpose |
|---|---|
| `SESSION_SECRET`, `APP_ACCESS_CODE` | Generated by setup |
| `DATABASE_URL` | Optional. Leave unset to use the built-in local PostgreSQL |
| `CREST_GATEWAY_URL` | Optional. The Crest gateway address. Without it, the Crest option is greyed out. The gateway answers only on approved machines |

**Run the checks:** `./scripts/dev.sh --run pnpm ci:checks`. More detail is in the [setup guide](./docs/SETUP-GUIDE.md).

## Eval
Full results, with every system, answer key and AI answer: [evaluation report (PDF)](./docs/evaluation-report.pdf).

We tested the engine, the AI and the optimiser separately on 24 systems, answer keys and extreme inputs.

| Area | Result | What it is based on |
|---|---|---|
| Engine accuracy | **100%** | 20 of 20 checks with a known answer: 7 of 7 design risks named with part and figure, 5 hand-calculated figures, 5 cache hit rates and 3 queue figures |
| AI grounding | **139 of 139** | Core numbers that reached the engine unchanged: 67 in the ten core briefs and 72 in 14 further systems. All 23 planted violations in AI text were also blocked |
| Optimiser | **28 of 28** | Same status, lowest cost and winning design as a brute-force search |
| AI accuracy | **89%** | Average of three pass rates: drafts 21 of 24, questions 9.5 of 10, Optimise 2.5 of 3 |
| AI reliability | **96%** | 48 of 50 AI jobs finished normally across the ten core systems |
| Repeatability | **1,000 of 1,000** | Same input, same output, on random workloads |
| Prices | **110 of 110** | Price lines linked to an official AWS page |

**The brief's sample workload** (1,000 RPS, 80% reads, 75% cache hits, $1,500 a month), worked out by hand and by the engine: both give a database load of 80%, a slowest path of 40.45 ms, a first limit at 1,187.5 RPS and $3,341.34 a month. Letting traffic enter at the load balancer instead of API Gateway brings the bill to $946.14, with a slowest path of 35.45 ms, and every target is then met.

**How we measured**

- **Engine:** version 0.13.0, compared with hand calculations, 1,000 random workloads and 135 extreme inputs. Prices come from the organisers' chart and AWS reference prices stored with the project.
- **Optimiser:** compared with a separate brute-force search that prices every possible design.
- **AI:** live runs on OpenAI and Claude models, at the lowest effort setting for the ten core systems, where a finished draft cost 3 to 8 cents. The 14 further drafts are live AI answers at medium effort, calculated again with the final version.
- **Scoring:** the team marked the AI results, with help from an AI assistant. A draft passes when it uses every number in the text. A partly right result counts as half. Each question was asked once, and the 24 systems were also used during development, so the AI percentages are indicative.
- **Automated tests:** 2,010 engine, AI and web tests pass.

## Limitations
**Mocked**

- AI is simulated until a provider key is added. Simulated AI returns prepared answers, labelled "Simulated AI", and a request with no prepared answer fails.

**Known gaps**

- Results are estimates from published prices and stated capacity assumptions, not load-test measurements. Five of the 35 components rely on benchmark assumptions.
- Only AWS components are covered, with fixed reference prices rather than live ones.
- The lowest-cost claim covers only the options searched. A search that stops early is marked `INCOMPLETE`.
- Large designs can exceed the search limit: a 12-component draft stopped after 256 of 11,664 options.
