# 08 · Jobs, events and tracing (JOB)

> **In one line:** everything that runs in the background. This module accepts AI and search jobs, runs them safely across crashes and restarts, streams their progress to the browser, records every step and every AI charge in a trace and a spend ledger, and replays verified recordings without calling a model.
>
> Area: Foundation · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** JOB-01 to JOB-08 are built; JOB-09 (strict reconciliation) is not. No AI pipeline is registered yet (modules 11 and 13). See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

AI drafts, Advisor answers, decision reports, reviews, the AI Architect and the alternatives search all take seconds to a minute, so they cannot run inside a web request. This module gives every such pipeline one safe runner: a job is stored once, runs at most twice, never does more paid work after a crash than without one, and always ends in exactly one final state. The browser watches progress through server-sent events (SSE). Every engine run and model call leaves a trace span and, for paid calls, a ledger row, so spend and decisions stay explainable. This serves the brief's traceability good-to-have (log engine and AI runs, tokens, cost, kept and rejected changes), the AI decision intelligence score (30%) through reliable pipelines, and engineering and demo (10%) through replayable recordings.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The job runner: submission, outbox, dispatch, claim with attempt fencing, leases, boot reclaim, sweeper, deadlines, work allowance, checkpoints, cancel, finalisation, idempotency | What each pipeline does ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| The event bus, `job_events` and the SSE stream with `Last-Event-ID` replay | How a proposal becomes a version, and apply rules ([04 Canvas editor: versions, canonical runs and apply](./04-canvas-editor-and-projects.md#versions-runs-and-apply)) |
| Trace spans, prompt records, the budget ledger adapter, the LLM cache store, `GET /api/budget`, the T1 opening-balance tool | The `LLMClient`, its reservation amounts, routes and rates ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)) |
| The `PipelineDeps` adapter built per job | Search proofs and certificates ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| Trace, report and advisor-thread read models; replay recordings, judge publishing and the replay runner | Fair dispatch and admission control in milestone M1 ([01 Platform and operations, OPS-02](./01-platform-and-operations.md#ops-02)) |
| In the web app: the SSE client, the job store, the job-state chip, the trace list and timeline, the prompt inspector and the replay picker | Workspace key selection at admission ([09 AI gateway and providers, KEY-03](./09-ai-gateway-and-providers.md#key-03)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| JOB-FR-01 | accept a job through `POST /api/jobs` with one database insert that validates the input, pins the base version, basis, requirement revision, destination head and (for Architect jobs) the baseline run, and is idempotent per `(project_id, kind, idempotency_key)` | Must | ARCHITECTURE §7.4; CONTRACTS §5.8 |
| JOB-FR-02 | dispatch queued jobs through a transactional outbox so that a crash between commit and send never loses or duplicates a job | Must | ARCHITECTURE §7.4; GD-17 |
| JOB-FR-03 | claim each attempt idempotently and fence every write, lease renewal and new unit of work to the current attempt and owner, so a stale runner can write and publish nothing | Must | GD-17; finding 22 |
| JOB-FR-04 | renew leases, re-queue or finalise jobs whose lease expired, and re-send jobs dispatched but never claimed | Must | ARCHITECTURE §7.4 |
| JOB-FR-05 | on start, take over the running jobs of this host's previous boot without waiting for lease expiry | Should | ARCHITECTURE §7.4 |
| JOB-FR-06 | apply a per-attempt deadline, a job deadline and a work allowance that is kept across attempts | Must | ARCHITECTURE §7.4, §10.8; GD-17 |
| JOB-FR-07 | finalise every job exactly once, never discarding verified work on a forced end | Must | ARCHITECTURE §7.4 |
| JOB-FR-08 | cancel queued jobs at once and running jobs at the next step boundary | Must | CONTRACTS §5.8 |
| JOB-FR-09 | save checkpoints so a new attempt skips completed steps and never repeats a completed paid call | Must | ARCHITECTURE §7.4 |
| JOB-FR-10 | tag each job with its fixture scenario when the fixture transport is in use | Must | GD-8 |
| JOB-FR-11 | build the `PipelineDeps` ports per job (LLM, engine, optimiser, scenarios, knowledge, stores, spans, checkpoints) | Must | CONTRACTS §8; findings N3, 13 |
| JOB-FR-12 | serve `PUT /api/projects/:id/requirement`, the `requirement` field of `GET /api/projects/:id`, `GET /api/projects/:id/requirements/:rev` and `GET /api/advisor/threads/:id` | Must | CONTRACTS §5.5 |
| JOB-FR-13 | append validated job events with gap-free sequence numbers and stream them over SSE with resume from `Last-Event-ID`, never losing an event | Must | ARCHITECTURE §7.4; CONTRACTS §6 |
| JOB-FR-14 | record a trace span for every LLM call, job stage and engine invocation, with open spans visible after a crash | Must | ARCHITECTURE §7.8; Brief (traceability) |
| JOB-FR-15 | store redacted prompt records for 7 days, readable by project members only | Must | ARCHITECTURE §12.4 |
| JOB-FR-16 | keep the budget ledger as the source of truth for spend: reserve before every paid attempt, settle by reservation ID, release unsent reservations, enforce the cap and the demo reserve, and report `GET /api/budget` | Must | ARCHITECTURE §10.2; T-16 |
| JOB-FR-17 | provide a one-time, idempotent opening-balance entry for T1 | Must | ARCHITECTURE §4.7, §10.2 |
| JOB-FR-18 | provide a project-scoped LLM cache store that holds only validated content | Must | CONTRACTS §8 |
| JOB-FR-19 | apply the strict ledger rules for proxy attempts, exceeded bounds and serialised keys when the AI gateway uses organiser bound sources 1 or 2 | Should | ARCHITECTURE §10.2; errata 2026-12-19 |
| JOB-FR-20 | give the web app an SSE client and job store that resume, ignore duplicates and stop after `done`, and a job-state chip with Cancel | Must | CONTRACTS §6 |
| JOB-FR-21 | serve trace and report read models, with cost from the ledger | Must | CONTRACTS §5.9, §5.10 |
| JOB-FR-22 | record verified live jobs, publish them for judges and replay them into any project with full re-verification and no model call | Must | CONTRACTS §3.8, §5.13; GD-26 |
| JOB-FR-23 | show a trace list, a trace timeline, a prompt inspector and a replay picker in the web app | Must | Brief (traceability); CONTRACTS §5.9 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| JOB-NFR-01 | Reliability: no lost or duplicated job | A crash at any point between insert and send still completes exactly one job |
| JOB-NFR-02 | Reliability: bounded work | A recovered job never makes more LLM calls, repairs or search evaluations than an uninterrupted one |
| JOB-NFR-03 | Reliability: bounded time | A job's wall-clock window is at most 2 × attempt deadline + 60 s lease (300 s for a draft, 180 s for the Architect) |
| JOB-NFR-04 | Reliability: SSE delivery | Every committed event is delivered exactly once per stream, at the latest by the next 15 s heartbeat |
| JOB-NFR-05 | Observability: crash evidence | A crash loses at most the last unflushed second of buffered spans; LLM and job-stage spans, events and ledger rows are never lost |
| JOB-NFR-06 | Security: isolation | A prompt record or cache entry of project A is never readable by project B (`404`) |
| JOB-NFR-07 | Security: no raw model text on the stream | Every event is validated against the `JobEvent` schema; an invalid event is dropped and logged |
| JOB-NFR-08 | Data safety: spend | Committed spend never exceeds `L` = 10,000,000 micro-USD; two concurrent reservations can never jointly exceed it |
| JOB-NFR-09 | Performance | Draft median time to graph under 20 s with realistic fixture latency stubs |
| JOB-NFR-10 | Concurrency | Three concurrent draft submissions → at most two running per process |
| JOB-NFR-11 | Data safety: retention | Prompt records expire after 7 days and are purged daily |
| JOB-NFR-12 | Cost: replay | A replay writes zero ledger rows and makes no transport call |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `HOST_ID` | env var | the host name | slug | Lease-owner prefix (`hostId:bootId`) used by boot reclaim |
| `ROLE` | env var (owned by [01](./01-platform-and-operations.md)) | `all` | `all`, `api`, `worker` | `worker` or `all` starts the runner; `all` uses the in-memory bus, split roles use PostgreSQL `LISTEN/NOTIFY` |
| `JOBS_LLM_CONCURRENCY` | env var | 2 | 1–8 | Worker concurrency of queue `jobs.llm` per process |
| `JOBS_ALT_CONCURRENCY` | env var | 4 | 1–16 | Worker concurrency of queue `jobs.alt` per process |
| `JOBS_DISPATCH_INTERVAL_MS` | env var | 2,000 | 500–10,000 | Dispatcher loop period (it also runs on every wake-up) |
| `JOBS_SWEEP_INTERVAL_MS` | env var | 10,000 | 2,000–60,000 | Sweeper period |
| `JOBS_REDISPATCH_AFTER_SEC` | env var | 60 | 10–300 | A queued job dispatched this long ago without a claim is re-sent |
| `JOBS_LEASE_RENEW_SEC` | env var | 20 | 5–30 | Lease renewal period; must stay below half the lease |
| `JOBS_DEADLINE_MARGIN_SEC` | env var | 5 | 1–15 | Pipelines stop this long before the attempt deadline |
| `TRACE_FLUSH_MS`, `TRACE_FLUSH_MAX_SPANS` | env var | 1,000; 100 | 100–5,000; 10–1,000 | Batch flush of buffered (engine, gate, candidate, render) spans |
| `PROMPT_RETENTION_DAYS` | env var | 7 | 1–30 | `llm_prompts.expires_at`; the daily purge deletes expired rows |
| `LLM_BUDGET_USD` | env var (shared with [09](./09-ai-gateway-and-providers.md)) | absent (required with `LLM_TRANSPORT=direct`) | exactly 10 today (see [P-3](#proposals-for-review)) | `L = LLM_BUDGET_USD × 10⁶` micro-USD |
| `LLM_TRANSPORT` | env var (owned by [09](./09-ai-gateway-and-providers.md)) | `fixture` | `fixture`, `direct` | `fixture` turns on fixture tags |
| Lease length | code constant (ARCHITECTURE §7.4) | 60 s | — | Never extends past the attempt deadline |
| Attempts per job | code constant (GD-17) | 2 | — | — |
| Attempt deadlines per kind | code constant (ARCHITECTURE §7.4, §10.8) | draft 120 s; architect 60 s; review 45 s; advise, report 30 s; alternatives 10 s | — | Platform setting `jobs.<kind>.maxDurationSec` in M1 ([07](./07-settings-and-administration.md)) |
| SSE heartbeat | code constant (CONTRACTS §6) | 15 s | — | `: ping` and a re-query |
| Budget thresholds | code constant (CONTRACTS `BudgetSummary`) | warn 60%; non-demo block 85%; demo reserve 1,500,000 micro-USD | — | Ledger states |
| Job input text limit | code constant (CONTRACTS §5.8) | 2,000 code points | — | Zod check at submission |
| SSE client back-off | code constant | 1 → 2 → 4 s, at most 10 s | — | Web reconnect |

No secret, URL or host mapping is configured here.

### 1.6 Acceptance criteria

1. **Idempotency** (JOB-FR-01): resubmitting with the same input and requirement revision returns the same job (`200`); a different input, or the same input after a requirement change, with the same key returns `409 E_IDEMPOTENCY_CONFLICT`.
2. **Outbox** (JOB-FR-02): a crash injected after the insert commits but before `boss.send` is recovered by the next dispatcher loop, and exactly one job completes; a duplicate send is absorbed.
3. **Restart after a paid checkpoint** (JOB-FR-05, JOB-FR-09): killing the process right after a completed fixture "paid" step is checkpointed re-queues the job at once; attempt 2 skips the step (one ledger row, not two) and `remaining` carries over.
4. **Fencing and revocation** (JOB-FR-03): a stale attempt-1 runner gets `E_STALE_ATTEMPT` on its next write; a runner resumed after a sweeper requeue but before attempt 2 is claimed cannot append, reserve, checkpoint or publish; after finalisation, `done` exists exactly once.
5. **Allowance at dispatch** (JOB-FR-06): after a crash between a paid send and its checkpoint, attempt 2 starts with `remaining.llmCalls` already reduced, the reservation is `unknown` and counted, and a later `settle(id, cost)` resolves it.
6. **Deadlines** (JOB-FR-06, JOB-FR-07): an Architect fixture past its attempt deadline ends `degraded` with `search.status = INCOMPLETE`, a stored continuation record and no certificate, and "Continue" resumes it; a second lease expiry ends `failed` with `E_LEASE_EXPIRED`.
7. **Cancel** (JOB-FR-08): queued → `200`; running → `202`, then `done cancelled`.
8. **Budget** (JOB-FR-16): submission is never budget-gated; a job whose first paid reservation is blocked ends `blocked` with `E_BUDGET_BLOCKED` after streaming any deterministic results; an `alternatives` job runs with the ledger at 100%; two concurrent reservations that together exceed the cap → exactly one succeeds; states are `warn` at 60% and `demo_only` at 85%.
9. **SSE** (JOB-FR-13, contract check 6): reconnecting with `Last-Event-ID: 4` yields events 5–10 exactly once; a terminal commit between catch-up and subscription is still delivered by the next heartbeat; reconnecting after the final ID closes at once; heartbeats arrive every 15 s through Caddy with no buffering delay.
10. **Opening balance** (JOB-FR-17): on `crest` without an opening row, every reservation is `blocked` with `E_LEDGER_UNRECONCILED`; running `ledger-opening` twice leaves exactly one opening row.
11. **Crash before flush** (JOB-FR-14): a job killed after its LLM reservation but before any buffered span flush still shows its `open` (then `abandoned`) LLM span, its ledger row with job and attempt, and its events.
12. **Traces** (JOB-FR-14, JOB-FR-21, S4.6): every span of a fixture draft job (stages, gates, LLM calls with `origin: 'fixture'` and cost 0, engine runs) is in `trace_spans`; the Architect job's trace lists candidate, gate and fixture LLM spans; the budget shows zero spend in preview.
13. **Isolation** (JOB-FR-15, JOB-FR-18): a cache entry from project A is invisible to project B; a foreign project's prompt returns `404`.
14. **Replay** (JOB-FR-22): a published fixture recording replays in a fresh judge sample copy with `origin: 'replay'`, zero ledger rows and no transport call; its delta links and certificate resolve in the judge project; an edited requirement or changed compare options end `E_REPLAY_MISMATCH` naming the field; an unpublished recording is `404` to a judge session.
15. **Strict ledger** (JOB-FR-19): the delayed-charge case gives committed spend $0.10, then $0.09 after A settles at $0.01, then $0.08 after B settles at $0.07.
16. **End to end** (JOB-FR-01–JOB-FR-23): checkpoint S3.3 passes end to end with fixture AI.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | `runDraft`, `runAdvise`, `runReport`, `runArchitect`, `runReview` | CONTRACTS §8 | A scripted test job; `fixture:unknown` fails visibly |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | `LLMClient` with the fixture transport; the ledger, span, prompt-store and cache port definitions | CONTRACTS §8 | In-memory ports from [LLM-02](./09-ai-gateway-and-providers.md#llm-02) |
| Uses | [03 Calculation engine](./03-calculation-engine.md), [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | Engine, sizer, scenarios and enumerator as compute-pool tasks | CONTRACTS §8 | Pool tasks returning the committed fixtures |
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | Server kernel, database, compute pool, Caddy, cutover step 5 | CONTRACTS §9 | — |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Apply rules, versions and canonical runs | CONTRACTS §5.5 | — |
| Used by | [11](./11-ai-draft-and-advisor.md), [13](./13-ai-decisions-and-approaches.md), [12](./12-scenarios-and-optimisation.md) | Jobs, SSE, `PipelineDeps` | CONTRACTS §5.8, §6, §8 | — |
| Used by | [05 Results and explanations](./05-results-and-explanations.md), [18 Evaluation and release](./18-evaluation-and-release.md) | Traces, reports, budget, recordings | CONTRACTS §5.9, §5.10, §5.13 | — |
| Used by | Every web module that starts a job | `jobStream`, `jobStore`, `JobStateChip` | CONTRACTS §6 | The scripted stream in `core/domain/fixtures/api` |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Job | One stored unit of background work (`jobs` row): kind, input, pins, status, attempts |
| Attempt | One run of a job by one runner; at most 2 per job |
| Outbox | The `jobs` row doubles as the "to be sent" record; the dispatcher sends it to the queue after commit |
| pg-boss | The PostgreSQL queue library; it carries only `{ jobId }` |
| Claim | The idempotent `UPDATE` that starts an attempt |
| Lease | The runner's time-limited right to an attempt (`lease_owner`, `lease_expires_at`) |
| Fencing (`withOwnership`) | The rule that every runner write first re-checks status, attempt, owner, lease and deadline in the same transaction |
| Revocation | Clearing `lease_owner` in the same `UPDATE` that requeues or finalises, so the old runner's next write fails at once |
| Boot reclaim | On start, taking over this host's jobs from a previous boot |
| Sweeper | A periodic, idempotent clean-up of expired leases and unclaimed jobs |
| Work allowance (`remaining`) | The LLM calls, repairs and search evaluations a job may still use, charged at dispatch |
| Checkpoint | Saved step results in `jobs.checkpoint`, so a new attempt skips completed steps |
| Finalisation (`finalise()`) | The single terminal write: status, `result`, `done`, result reference, error |
| SSE | Server-sent events: a one-way HTTP event stream; `Last-Event-ID` resumes it |
| Span | One trace record (LLM call, job stage, engine run, gate, candidate, render) |
| Ledger | `budget_ledger`, the source of truth for spend; a job's cost is the sum of its rows |
| Reservation | A ledger row written before a paid attempt with its upper-bound cost |
| micro-USD (µUSD) | One millionth of a US dollar; all money is integer micro-USD |
| Opening row | The one `tag='opening'` ledger row holding spend before T1 (the probe's) |
| Recording | A verified live job stored with its evidence for replay |
| Replay | Re-storing a recording into a project after re-verifying it, with no model call |
| T1 | The Crest VM that runs the release |

<a id="code-layout"></a>
### 2.2 Code layout

Job runner, streaming, tracing and the ledger adapter in the server, with the module's tables and screens.

```text
backend/src/modules/jobs/
  index.ts               the module's Fastify plugin: registers routes/ and, when ROLE is worker or all, starts the runner
  *.ts                   submit.ts (single insert), dispatcher.ts (outbox → pg-boss), runner.ts (claim, attempt),
                         ownership.ts (withOwnership, finalise), lease.ts,
                         sweeper.ts (expired leases, undispatched jobs), boot.ts (reclaim jobs of this host's previous boot),
                         kinds.ts (kind → pipeline, queue, attempt deadline), deps.ts (PipelineDeps adapter, fenced writes),
                         checkpoint.ts, events.ts (append with jobs.last_seq), fixture-tags.ts, replay.ts, proposals.ts,
                         recordings.ts, ledger-opening.ts (the one idempotent T1 opening entry)
  routes/                jobs.ts, sse.ts, readmodels.ts, traces.ts (incl. prompt), budget.ts, recordings.ts
  sse/stream.ts          subscribe first, catch up from the durable cursor, re-query on wake-up and heartbeat
  events/bus.ts          in-memory (ROLE=all) or PostgreSQL LISTEN/NOTIFY (split roles)
  tracing/               span.ts (open spans inserted synchronously; others batched), ledger.ts (reservations with job and attempt),
                         prompts.ts (llm_prompts, redacted, 7-day retention), llm-cache.ts (llm_cache port)
  dispatch/              M1: fair dispatch and admission control (01 Platform and operations, OPS-02)
database/src/schema/jobs.ts   jobs, job_events, proposals, advisor threads and messages, reports, trace spans, recordings,
                              LLM cache and prompts, budget ledger, gateway keys
frontend/src/features/jobs/   sse/ (jobStream.ts, jobStore.ts), trace/ (TraceList.tsx, TraceTimeline.tsx, PromptInspector.tsx),
                              ReplayPicker.tsx, JobStateChip.tsx
```

<a id="job-system"></a>
### 2.3 Job system (ARCHITECTURE §7.4, GD-17)

**Queues.** The `jobs` table is the domain record, the transactional outbox, and the only owner of attempts, leases and retries. pg-boss carries only `{ jobId }`. There are two queues:

- `jobs.llm` (draft, advise, report, architect, review), worker concurrency `JOBS_LLM_CONCURRENCY` (2) per process;
- `jobs.alt` (alternatives and Architect `continue`), worker concurrency `JOBS_ALT_CONCURRENCY` (4) per process.

Send options:

- priority is higher for `demo`-tagged jobs;
- `singletonKey = jobId`, so a re-send can never create a second message;
- pg-boss's own retry limit is 0, and its expiry is set above the longest attempt deadline.

Check the option names against the pinned pg-boss version.

**Time and work limits** (GD-17).

- The 60 s limit of ARCHITECTURE §7.4 and §10.8 applies **per attempt** (ARCHITECTURE errata 2026-12-18, recheck).
- A job has at most **2 attempts**, so an Architect job's wall-clock window is at most 180 s (a draft's 300 s): one 60 s attempt, up to 60 s until its lease expires, and one 60 s recovery attempt. NFR-3's "Architect under 60 s" is the normal, unrecovered case.
- The work allowance (`remaining`: LLM calls, repairs, search evaluations) is charged when work is dispatched and kept across attempts, so a recovered job never does more total work than an uninterrupted one.
- The lease is 60 s, renewed every 20 s, and never extends past the attempt deadline.

| Kind | Attempt deadline (from claim) | Job deadline (set at first claim) |
|---|---|---|
| draft | 120 s | first claim + 2 × 120 s + 60 s lease |
| architect (every mode, including `continue`) | 60 s | first claim + 2 × 60 s + 60 s lease |
| review | 45 s | first claim + 2 × 45 s + 60 s |
| advise, report | 30 s | first claim + 2 × 30 s + 60 s |
| alternatives | 10 s | first claim + 2 × 10 s + 60 s |

**Steps.**

| Step | Rule |
|---|---|
| Submit (`POST /api/jobs`, `submit.ts`) | 1. Zod: mode-specific `JobInput`, text ≤ 2,000 code points; draft `answers` checked against the stored clarification ([CONTRACTS](../CONTRACTS.md) §5.8).<br>2. Scope, version and mode checks (§5.8).<br>3. LLM rate limit for LLM-using kinds (not `alternatives`, `continue` or replays).<br>4. Resolve the pins:<br>• the base version;<br>• the `ScenarioBasis` for `basis` inputs (`backend/src/modules/scenarios/basis.ts`, content-addressed `bas_…`);<br>• `requirement_rev` = the project's current revision (GD-22), except for an input naming a `proposalId` (`review`, `alternatives`, Architect `from_proposal`), which pins the proposal's stored `requirement_rev`, `policy` and run, loaded into `JobContext.proposal` (errata 2026-12-19);<br>• a `continue` job copies every pin of the job it resumes (`requirement_rev`, `proposal_id`, `basis_id`, baseline, `destination_head_id` and the scope) and resolves none from the project;<br>• the **destination head** (the current head);<br>• `client_rev` when the editor sent one;<br>• for Architect jobs, the **baseline run** (finding 15): `improve` → the basis run; `from_proposal` → the draft proposal's run; `from_numbers` → the generic B.1 document with the given numbers, evaluated in the pool and stored as a canonical run (never a version).<br>5. **One insert**, in one transaction: `INSERT … (status 'queued', dispatched_at NULL, attempt 0, remaining = kind limits, pins, input_hash = digest of input + base doc hash + basis ID + baseline input hash + requirement rev) ON CONFLICT (project_id, kind, idempotency_key) DO NOTHING RETURNING id`. On a conflict, the same `input_hash` returns `200` with the existing job; anything else returns `409 E_IDEMPOTENCY_CONFLICT`.<br>6. After commit, wake the dispatcher (in-process event, or `NOTIFY jobs_outbox`) and return `202`.<br>**No budget check here:** budget is enforced when a paid attempt is reserved ([tracing and the budget ledger](#tracing-and-budget-ledger)) |
| Dispatcher (`dispatcher.ts`, every 2 s and on wake-up) | `SELECT id, kind, priority FROM jobs WHERE status='queued' AND dispatched_at IS NULL ORDER BY priority DESC, created_at LIMIT 50 FOR UPDATE SKIP LOCKED` → `boss.send(queue, {jobId}, {singletonKey: jobId, priority})` → `UPDATE jobs SET dispatched_at = now()`.<br>**Crash between commit and send:** the row is still undispatched and the next loop sends it.<br>**Crash after send but before the update:** the re-send is deduplicated by the singleton key, and the claim is idempotent anyway |
| Fixture tags | When `LLM_TRANSPORT=fixture`, look up the scenario in `ai/fixtures/index.json` (maintained by [09](./09-ai-gateway-and-providers.md)): first `text:<SHA-256 of the NFC-normalised, trimmed, whitespace-collapsed, lower-cased input text>`, then `<kind>:<inputHash of the pinned version>`, then `<kind>:default`. Tag `fixture:<scenarioId>` or `fixture:unknown` |
| Claim (idempotent) | `UPDATE jobs SET status='running', attempt=attempt+1, lease_owner=$owner, lease_expires_at=least(now()+'60 s', now()+$kindMax, coalesce(job_deadline, 'infinity')), attempt_deadline=least(now()+$kindMax, coalesce(job_deadline, 'infinity')), job_deadline=coalesce(job_deadline, now()+2*$kindMax+'60 s'), started_at=coalesce(started_at, now()) WHERE id=$1 AND status='queued' AND attempt < 2 RETURNING *`.<br>Zero rows (already running, finished, cancelled, or out of attempts) → acknowledge the message and skip.<br>`$owner = hostId:bootId`, where `hostId` is `HOST_ID` (default: the host name) and `bootId` is random per process start |
| Ownership, the fencing rule (`ownership.ts`, finding 22) | Every runner write, lease renewal and **new unit of work** (an LLM dispatch, a pool task, a search slice) runs inside `withOwnership(jobId, attempt, owner, fn)`. That is one transaction that first runs `SELECT … FROM jobs WHERE id=$1 AND status='running' AND attempt=$a AND lease_owner=$owner AND lease_expires_at > now() AND attempt_deadline > now() FOR UPDATE`.<br>Zero rows → `E_STALE_ATTEMPT`: the transaction rolls back, `JobContext.signal` aborts and the runner writes nothing more.<br>Inside it: event appends (`last_seq`), checkpoints, `remaining`, proposals, search records, candidates, span updates and ledger reservations.<br>The event bus is published **only after** the owning transaction commits, so a stale runner can never publish |
| Revocation | Requeue (sweeper, boot reclaim) and finalisation change `status` and set `lease_owner = NULL` in the **same** `UPDATE`. The old owner's next `withOwnership` therefore matches zero rows at once, not at the next claim, and a paused runner that wakes after a requeue or after completion cannot append, reserve or publish |
| Lease | Renew every 20 s inside `withOwnership`: `UPDATE jobs SET lease_expires_at = least(now() + '60 s', attempt_deadline)`, so a renewal never outlives the attempt deadline. Zero rows means ownership was lost: abort the signal and stop |
| Boot reclaim (`boot.ts`) | On start, before the runner subscribes, take over every `running` job whose `lease_owner` is `hostId:*` but not the current boot: that process is dead, so do not wait for lease expiry.<br>• `attempt < 2` → `status='queued', lease_owner=NULL, dispatched_at=NULL`.<br>• Otherwise `finalise()` (below) with `E_LEASE_EXPIRED`.<br>Either way, that attempt's `reserved` ledger rows become `unknown`: they keep counting at the reserved amount until settled by reservation ID |
| Sweeper (every 10 s, idempotent SQL, any worker) | 1. Expired leases (a lease never outlives its attempt deadline, so this also covers overrun attempts): `attempt < 2` → re-queue as above, revoking ownership in the same `UPDATE`; otherwise `finalise()` with `E_LEASE_EXPIRED`, or `E_DEADLINE` when the attempt deadline was reached.<br>2. On this host, abort the signal of any attempt past its deadline; its writes are already refused.<br>3. `queued` jobs dispatched more than 60 s ago without a claim → `dispatched_at = NULL`, so the dispatcher re-sends.<br>4. Wake the dispatcher |
| Deadlines in the pipeline | `JobContext` carries `attemptDeadline`, `jobDeadline` and `remaining`. Pipelines check them at step boundaries and stop 5 s before the attempt deadline: the Architect's search port persists its continuation record and returns `INCOMPLETE` |
| Finalisation (`finalise()`, exactly once) | The only terminal writer, used by both the runner and the sweeper. One transaction locks the job row (the runner through its ownership predicate; the sweeper with `status IN ('queued','running')` and an expired lease), appends `result` (when there is one) and `done` with the next `seq`, and sets the terminal status, `result_ref`, `error`, `finished_at` and `lease_owner = NULL`. A second call matches zero rows.<br>**A forced end** (`E_LEASE_EXPIRED`, `E_DEADLINE`) never discards verified work:<br>• an Architect or alternatives search stores a `CoverageRecord` from the last persisted continuation and ends `degraded` with `search.status = INCOMPLETE` and no certificate, so "Continue search" works;<br>• a stored `checked` proposal stays applicable, so the job ends `degraded`;<br>• other jobs end `failed` |
| Cancel | Queued → `cancelled` immediately (`200`). Running → set `cancel_requested_at` and return `202 {status: 'running', cancelRequested: true}`; the runner aborts `JobContext.signal` at the next step boundary and emits `done {status: 'cancelled'}`. An in-flight LLM call finishes and is charged; its result is discarded |
| Checkpoints and allowance | `CheckpointStore.save(stepId, data)` merges into `jobs.checkpoint` inside `withOwnership`.<br>The allowance is charged **at dispatch**, not at the checkpoint: `remaining.llmCalls` or `remaining.repairs` is decremented in the same transaction as the ledger reservation and restored only if that reservation is released unsent; `remaining.searchEvaluations` is decremented with each persisted search checkpoint.<br>On a new attempt the pipeline receives the checkpoint and skips completed steps, so a completed paid call is never repeated (the pipeline modules implement the skipping).<br>A call that was sent but never checkpointed is settled by its **reservation ID** once its usage is known and stays `unknown` until then. Re-issuing it costs a new unit of allowance and a new reservation |
| Replay (`replay.ts`, GD-26) | A job input with `replay: {recordingId}` never reaches a pipeline. The runner:<br>1. checks that the recording is visible to the session (published, for judges) and matches the running release;<br>2. recomputes `ReplayDigestInput` from this project and input;<br>3. re-evaluates every evidence run in the pool and compares its `resultHash`;<br>4. in one transaction, stores the runs, scenario sets, search records, proposal (pinned to this project's head and requirement), report, message and findings under new IDs, rewriting every ID through one map;<br>5. appends the rewritten events with new `seq` numbers and `origin: 'replay'`, then finalises with the recorded outcome.<br>It writes no ledger row and makes no transport call. **Any mismatch:** `failed` with `E_REPLAY_MISMATCH` listing every difference, with nothing kept |
| Outcome | The pipeline's `JobOutcome` is written by `finalise()`: `status` (`succeeded`, `degraded`, `failed`, `blocked`), `result_ref`, `error` and `finished_at`. The job's LLM cost is always the sum of its **ledger** rows (`null` if any is unknown). A child `review` job is inserted, like any job, when the pipeline asks for it, with the same tags |
| `PipelineDeps` adapter (`deps.ts`, findings N3 and 13) | `buildDeps(job)` builds the ports **per job** ([CONTRACTS](../CONTRACTS.md) §8):<br>• `llm` = the `LLMClient` of [09](./09-ai-gateway-and-providers.md) with this module's ledger, span, prompt-store and cache ports, which carry `{jobId, attempt, owner, task}` and append `llm_call`;<br>• `engine`, `optimizer` and `scenarios` are asynchronous pool-backed ports that persist the run, candidate, checkpoint, coverage or scenario set and append its event inside `withOwnership` before they resolve; `scenarios` is the same service as the §5.7 routes;<br>• `knowledge` binds `evaluatePredicate` to the job's `PolicyContext`. At claim time `policyFor()` builds it from the pinned revision and locks, **except for a job naming a `proposalId`** (review, alternatives, Architect `from_proposal`): it loads the proposal's stored `policy`, checks `policyDigest(policy)` against `policy_digest` and never rebuilds it (errata 2026-12-19). A `continue` job loads its scope's stored `policy` the same way, checked against the scope's `policyDigest`, so a search started from an unapplied draft keeps the draft's policy. `declareScope` stores each new scope with the job's effective policy, its proposal reference and the running `build.sha`;<br>• `store.*` writes to `proposals` (never `graph_versions`), `reports`, `advisor_messages`, `findings` and agent `candidate_evals`. `saveProposal(ProposalRecord)` checks that `checkRunId` is a stored run of this project with the proposal's input hash, then writes `run_id`, `diff_summary` (the record's `diffSummary`, errata 2026-12-21), `policy` and `policy_digest = policyDigest(policy)`. `saveFindings(ComputedFinding[])`, used by review jobs only, attaches the reviewed subject as the target (`JobContext.proposal`, otherwise the job's version), the IDs and status `open`, and returns the persisted `Finding`s; any other job kind calling it is a programming error;<br>• `span` is the tracing factory and `checkpoint` is as above.<br>Only `bundles` and the knowledge bundle are startup singletons, and both are immutable |

<a id="sse-and-event-bus"></a>
### 2.4 SSE and the event bus (ARCHITECTURE §7.4, CONTRACTS §6)

- **Append.** `events.append(jobId, attempt, type, data)` validates the event against the `JobEvent` schema; an invalid event is dropped and logged, so raw model text can never be streamed.
  - Inside `withOwnership` ([job system](#job-system)) it runs `UPDATE jobs SET last_seq = last_seq + 1 WHERE id=$1 RETURNING last_seq` and inserts the `job_events` row with that `seq`. Lost ownership → `E_STALE_ATTEMPT`.
  - Writers never collide or leave gaps, and a rolled-back append also rolls back its number.
  - Only `finalise()` writes `result` and `done`, together with the terminal status.
- **Publish.** `bus.publish(jobId)` only after the owning transaction commits. It uses an `EventEmitter` when `ROLE=all` and `NOTIFY job_events, '<jobId>'` when roles are split. The bus only wakes readers; PostgreSQL stays the source of truth.
- **Stream route** (`sse/stream.ts`):
  1. Authorise the project, then `reply.hijack()` and write the headers from CONTRACTS §6.
  2. **Subscribe first** to the bus for this job.
  3. **Then catch up** from the durable cursor: send every row with `seq > Last-Event-ID` (header or `?lastEventId=`) and set `lastSent`.
  4. On each wake-up **and each 15 s heartbeat** (`: ping`), re-query `seq > lastSent` and skip any `seq ≤ lastSent`. An event committed between the catch-up query and the subscription is therefore delivered on the next wake-up or heartbeat; it is never lost.
  5. After sending `done`, or immediately when the cursor already includes `done`, end the stream. Unsubscribe on client close.
- **Caddy.** `reverse_proxy` uses `flush_interval -1` so events are not buffered.

<a id="tracing-and-budget-ledger"></a>
### 2.5 Tracing and the budget ledger (ARCHITECTURE §7.8, §10.2, §12.4)

**Spans** (`tracing/span.ts`).

- `span.start(kind, name, attrs?, parentId?)` resolves to `{ spanId, end(status, attrs) }` (CONTRACTS §8 `SpanFactory`, errata 2026-12-21).
- **LLM and job-stage spans** are inserted with `status 'open'` **before** the work starts: `start` resolves only after the insert. They are updated when the work ends. A crash therefore always leaves a visible open span.
- **Engine, gate, candidate and render spans** are buffered and flushed every 1 s or 100 spans with one multi-row insert, and on shutdown. A crash can lose at most the last unflushed second of these. The job's events and ledger rows, both durable, still explain its decisions and spend.
- **Abandoned spans.** The trace route shows an `open` span whose attempt is no longer current, or whose job has finished, as `abandoned`.
- **Coverage.** Every engine invocation gets a span, including cache hits, failed validations, scenario options and rejected candidates. Preview evaluations arrive with saves, and their gaps are recorded ([04 Canvas editor: versions, canonical runs and apply](./04-canvas-editor-and-projects.md#versions-runs-and-apply)).
- **LLM span fields:** origin, model, prompt version and hash, `prompt_ref`, `ledger_id`, tokens, cost (`null` = unknown, never 0 for a live call), cache hit, the attempt within the call (`llm_attempt`; the span's `attempt` is the job's), the served model and deployment (`served_model`, `served_deployment_id`), the proxy's attempted retries and fallbacks (`null` when the header is absent) and the cost source (CONTRACTS §3.8 `TraceSpan.llm`, errata 2026-12-21).

**Prompt records** (`tracing/prompts.ts`, ARCHITECTURE §12.4).

- **What is stored.** Before each model call, store the redacted messages and the retrieval manifest (`null` when the task retrieves nothing, such as extraction; CONTRACTS §8 `LLMRequest`) in `llm_prompts`, project-scoped, with `expires_at = now() + 7 days` (GD). Redaction removes access codes, keys and anything matching the pino redaction list. The messages hold only this project's data by construction.
- **Access.** `GET /api/traces/:t/spans/:s/prompt` serves a record to members of that project only.
- **Retention.** A daily purge deletes expired rows. Retained reports keep their evidence links (run IDs, fact IDs), which do not depend on prompt text.

**Ledger: the core path** (`tracing/ledger.ts`, implementing the `BudgetLedgerPort` of [09](./09-ai-gateway-and-providers.md#llm-02)). `L = LLM_BUDGET_USD × 10⁶` = 10,000,000 micro-USD; `LLM_BUDGET_USD` must be exactly 10, because `BudgetSummary.limitMicroUsd` pins it. The ledger is the source of truth for spend: a job's cost is the sum of its rows. This is the app-side hard cap that every paid call passes through, whichever provider is configured.

| Operation | Behaviour |
|---|---|
| `reserve({jobId, attempt, task, model, microUsd, tag, keyClass, keySpendBeforeMicroUsd})` (CONTRACTS §8 `LedgerReservation`; the per-job adapter binds the attempt's owner) | Inside `withOwnership` ([job system](#job-system)):<br>1. `SELECT pg_advisory_xact_lock(42001)`, so concurrent reservations are serialised.<br>2. On `crest` without the opening row → `blocked` (`E_LEDGER_UNRECONCILED`).<br>3. With an uncleared `exceeded` row → `blocked` (`E_BOUND_EXCEEDED`; errata 2026-12-19; strict path, [2.6](#strict-ledger-reconciliation)).<br>4. `committed = Σ cost_micro_usd of settled rows + Σ GREATEST(COALESCE(cost_micro_usd, 0), reserved_micro_usd) of exceeded rows + Σ reserved_micro_usd of reserved and unknown rows`. The opening row is one of those rows, so it is counted **once** (finding 25): an unknown $0.50 opening plus $8.00 settled is $8.50, not $9.00.<br>5. If committed + µUSD > L → `blocked`. If `tag ≠ 'demo'` and committed + µUSD > 0.85 L → `blocked` (demo reserve).<br>6. Otherwise decrement the job's allowance ([job system](#job-system)), insert `reserved` with `job_id`, `attempt`, `task`, `key_class` (and, in serialised mode only, `key_spend_before_micro_usd`, [2.6](#strict-ledger-reconciliation)), return the ID and commit.<br>The amount is the AI gateway's upper bound, already rounded up to the micro-USD ([09: client specification](./09-ai-gateway-and-providers.md#llm-client-specification)) |
| `settle(id, cost, meta)` | Always by reservation ID, including the late settlement of a dead attempt's call. Known cost → `settled` with `cost_micro_usd` and its `cost_source`: `proxy` when the proxy's `x-litellm-response-cost` was present, `usage_rates` when it was computed from reported usage × the configured rate. `null` → `unknown`, which keeps counting at the reserved amount. Under the strict bound sources, the extra settlement rules of [2.6](#strict-ledger-reconciliation) apply first |
| `release(id)` | `released`: the attempt was never sent (budget, context or cache decision); its allowance unit is restored |
| State | `unreconciled` (`crest` only, until the opening row exists); `ok` below 60% of L; `warn` from 60%; `demo_only` from 85%; `blocked` when even the smallest reservation cannot fit. Replays and deterministic jobs write no rows and work in every state. `GET /api/budget` returns `BudgetSummary` by model and job kind, with `openingMicroUsd` (informational, never added to the sums a second time), `ratesConfirmed`, `unknownUsageCalls`, `boundExceeded` and `gatewayKeySpendMicroUsd` |
| T1 opening balance (`ledger-opening.ts`) | `node dist/modules/jobs/ledger-opening.js --micro-usd <n> --status settled\|unknown --source <probe report reference>` inserts the **one** `tag='opening'` row. The unique partial index makes a second run a no-op that prints the existing row.<br>• The amount is the probe's settled charges plus its outstanding reservations; if probe usage is unresolved, use the full $1.00 probe and qualification cap as `unknown` (ARCHITECTURE §4.7).<br>• It is an ordinary settled or unknown row, so the sums count it once.<br>• Its columns (CONTRACTS §9, errata 2026-12-21): `key_class = 'probe'`, because the probe spent on its own key and no per-key serialised-mode rule on `main` or `demo` may wait for this row (see [P-1](#proposals-for-review)); `job_id`, `attempt`, `task` and `span_id` NULL; `model = 'probe'`; `reserved_micro_usd = <n>`; `cost_micro_usd = <n>` when settled and NULL when unknown; `evidence_ref = <probe report reference>`.<br>• It runs as step 5 of the cutover, before the app serves traffic ([PLT-10](./01-platform-and-operations.md#plt-10)); no paid call of any kind, including tuning, happens before it exists |

**LLM cache port** (`tracing/llm-cache.ts`):

- `get(projectId, keyHash)` and `put({ projectId, keyHash, model, promptVersion, contextHash, response, usage })` on `llm_cache` (CONTRACTS §8 `LlmCachePort`).
- Only admitted (validated) content is ever written.
- A read is always scoped by `project_id`, so another project can never hit the entry.
- The cache is never the demo mechanism; replays use explicit recordings ([job system](#job-system)).

<a id="strict-ledger-reconciliation"></a>
### 2.6 Strict ledger reconciliation (advanced; only under organiser bound sources 1 or 2)

These rules exist because a LiteLLM proxy may retry or fall back on its own, may omit the headers that say so, and may update a key's spend late. They apply when the AI gateway authorises calls through an organiser-confirmed billing bound or organiser hard caps ([09: strict spend accounting](./09-ai-gateway-and-providers.md#strict-spend-accounting)). They are built in [JOB-09](#job-09). If [proposal P-1 of module 09](./09-ai-gateway-and-providers.md#proposals-for-review) is accepted and the app-side cap is the bound, they are not needed for the release.

| Rule | Behaviour |
|---|---|
| Every billable proxy attempt counts (errata 2026-12-19) | Unless `meta.attemptedRetries` and `meta.attemptedFallbacks` are both 0 (an omitted header is `null`, never 0, unless the rates card's `proxyHeaders` confirmation exists), the row becomes `unknown` at its reservation, with `proxy_call_id`, `proxy_retries`, `proxy_fallbacks` and the final attempt's cost stored for comparison |
| Exceeded bound | A known cost **above** `reserved_micro_usd`, or more proxy attempts than `meta.maxAttempts` when it is set (source 1), → `exceeded` instead. It counts at the larger of its cost and its reservation, `GET /api/budget` shows `boundExceeded: true`, and every paid reservation is held (`E_BOUND_EXCEEDED`) until `cleared_reason` is set after a reviewed `rates.json` change (ARCHITECTURE §10.2, O-14) |
| Key spend | The proxy's key spend is stored with the row; `GET /api/budget` shows the latest as `gatewayKeySpendMicroUsd` next to the ledger total, for reconciliation only |
| Serialised mode | Without a call ID, the key enters serialised mode (`gateway_keys`, shared by every process): each call holds the key's advisory lock, and its row's starting and ending spend give its change. In this mode `reserve` stores `key_spend_before_micro_usd` (the caller already holds the key's lock, [09: strict spend accounting](./09-ai-gateway-and-providers.md#strict-spend-accounting)) |
| Settling from a spend change | A positive change within the reservation settles the row only while every earlier row on that key is resolved. A zero, negative or larger change stays `unknown` until the organisers' per-key log resolves it, and so does every later row on that key, whatever its own change, because a delayed charge lands in a later window |

## 3. Implementation plan

### 3.1 How to work in this module

- **Build the runner against a scripted job** that emits the ten SSE events of contract check 6. AI pipelines plug in later through `PipelineDeps` with no runner change.
- **Build the web SSE client against the same scripted stream** (`core/domain/fixtures/api`), so the AI panels never wait for a real pipeline.
- **Port fakes first.** The ledger and span ports have in-memory fakes in `ai/llm` tests; the PostgreSQL adapters here replace them without changing the port.
- **Never** write from a runner outside `withOwnership`, publish before commit, write `result` or `done` outside `finalise()`, or budget-gate a submission.
- **Never cut** the outbox, fencing, the attempt deadlines or finalisation. If scope must shrink, boot reclaim goes first: recovery then waits for lease expiry (at most about 70 s), and the new attempt still gets its full attempt deadline.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Runner and stream** | A scripted job runs safely through crashes, and the browser follows it live | [JOB-01](#job-01), [JOB-02](#job-02), [JOB-04](#job-04) | S3.3 passes end to end with fixture AI; reconnecting after event 4 shows events 5–10 exactly once |
| **2 · Traces and spend** | Every step and charge is recorded, and the app-side cap holds | [JOB-03](#job-03) | Every span of a fixture draft job is in `trace_spans`, and two concurrent over-cap reservations give exactly one success |
| **3 · Read models and replay** | Traces and reports are visible, and verified recordings replay for judges | [JOB-05](#job-05), [JOB-06](#job-06), [JOB-07](#job-07), [JOB-08](#job-08) | S4.6 passes, and a published recording replays in a fresh judge sample copy with no ledger rows |
| **4 · Strict ledger reconciliation (advanced)** | The ledger handles proxy retries, exceeded bounds and delayed charges | [JOB-09](#job-09) | The delayed-charge case gives $0.10, $0.09, $0.08; needed only under organiser bound sources 1 or 2 |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [JOB-01](#job-01) | Job runner and requirement routes | 1 | JOB-FR-01–JOB-FR-12 |
| [JOB-02](#job-02) | SSE and the event bus | 1 | JOB-FR-13 |
| [JOB-04](#job-04) | SSE client and job state | 1 | JOB-FR-20 |
| [JOB-03](#job-03) | Tracing, budget ledger, prompt records and `GET /api/budget` | 2 | JOB-FR-14–JOB-FR-18 |
| [JOB-05](#job-05) | Trace and report read models | 3 | JOB-FR-21 |
| [JOB-06](#job-06) | Fixture-backed replay picker and basic trace list | 3 | JOB-FR-23 |
| [JOB-07](#job-07) | Replay recordings, judge publishing and the replay runner | 3 | JOB-FR-22 |
| [JOB-08](#job-08) | Trace timeline, prompt inspector and the live replay picker | 3 | JOB-FR-23 |
| [JOB-09](#job-09) | Strict ledger reconciliation (advanced) | 4 | JOB-FR-19 |

### 3.4 Slices

<a id="job-01"></a>
#### JOB-01 · Job runner and requirement routes

*Increment 1 · implements JOB-FR-01 to JOB-FR-12*

- **Goal.** Jobs are accepted once, run at most twice, survive crashes and end in exactly one final state.
- **Needs.** The server kernel and database ([01 Platform and operations](./01-platform-and-operations.md)); the `LLMClient` with the fixture transport ([LLM-02](./09-ai-gateway-and-providers.md#llm-02)).
- **Build.** Everything in the [job system](#job-system):
  - routes: `POST /api/jobs` (single insert), `GET /api/jobs/:id` (with `proposal`), cancel and apply ([04: versions, canonical runs and apply](./04-canvas-editor-and-projects.md#versions-runs-and-apply) rules);
  - the dispatcher (outbox), claim with attempt fencing, lease renewal, boot reclaim, sweeper, attempt and job deadlines, explicit finalisation, checkpoints with `remaining`, outcomes;
  - fixture tags;
  - the `PipelineDeps` adapter wired to `runDraft` and `runAdvise` ([11](./11-ai-draft-and-advisor.md)), with `saveProposal` writing `proposals`;
  - `GET /api/advisor/threads/:id`, since advise jobs append to threads;
  - `PUT /api/projects/:id/requirement` and the `requirement` field of `GET /api/projects/:id` (`coverage` stays `null` until the G4 coverage check exists in [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md));
  - `GET /api/projects/:id/requirements/:rev` → `ConfirmedRequirement` for any revision of a project in a readable scope; an unknown revision → `404 E_NOT_FOUND`. Undo and redo of an applied AI result read it ([CONTRACTS](../CONTRACTS.md) §5.5; errata 2026-12-21).
- **Rules.** The fencing, revocation, allowance and finalisation rules of the [job system](#job-system). Submission is never budget-gated.
- **Tests** (written with the code):
  - **Idempotency:** a resubmission with the same input and requirement revision returns the same job; a different input, or the same input after a requirement change, with the same key → `409`.
  - **Outbox:** inject a crash after the insert commits but before `boss.send`. The dispatcher sends it on the next loop and exactly one job completes. A duplicate send is absorbed by the singleton key and the idempotent claim.
  - **Restart after a paid checkpoint:** kill the process right after a completed fixture "paid" step is checkpointed. Boot reclaim re-queues the job at once, without waiting for lease expiry. Attempt 2 skips the completed step: one ledger row for it, not two. `remaining` carries over.
  - **Fencing:** a stale attempt-1 runner that wakes after attempt 2 started gets `E_STALE_ATTEMPT` on its next write and changes nothing.
  - **Revocation** (finding 22): pause the attempt-1 runner, let the sweeper requeue the job, and resume the runner **before** attempt 2 is claimed. It cannot append an event, reserve, checkpoint or publish. Repeat after the job is finalised: same result, and `done` exists exactly once.
  - **Allowance at dispatch:** crash right after a paid call is sent but before its checkpoint. Attempt 2 starts with `remaining.llmCalls` already reduced by that call, its reservation is `unknown` and still counted, and a later `settle(id, cost)` by reservation ID resolves it.
  - **Deadline:** an Architect fixture that exceeds its attempt deadline ends `degraded` with `search.status = INCOMPLETE`, a stored continuation record and no certificate. "Continue" then resumes it.
  - **Second expiry:** → `failed`, `E_LEASE_EXPIRED`.
  - **Cancel:** when queued → `200`; when running → `202`, then `done cancelled`.
  - **Budget:** submission is never budget-gated. A job whose first paid reservation is blocked ends `blocked` with `E_BUDGET_BLOCKED` after streaming any deterministic results. An `alternatives` job runs with the ledger at 100%.
  - **Apply:** dirty → `E_UNSAVED_EDITS`; apply while the explanation still runs → one version; Architect drift → `E_PROOF_STALE`; a changed surge chip with an unchanged head → `E_PROOF_STALE`; a second apply → `E_JOB_STATE`; the applied version carries the proposal's input origins; undoing a draft restores the requirement pointer, and the next requirement edit gets a new revision number.
  - **Concurrency:** three concurrent draft submissions → at most two running.
- **Done when.** S3.3 passes end to end with fixture AI, and draft median time to graph is under 20 s with realistic fixture latency stubs.

<a id="job-02"></a>
#### JOB-02 · SSE and the event bus

*Increment 1 · implements JOB-FR-13*

- **Goal.** The browser receives every job event exactly once, even across reconnects.
- **Needs.** [JOB-01](#job-01).
- **Build.** Everything in [SSE and the event bus](#sse-and-event-bus): the `last_seq` allocator, subscribe first then catch up, heartbeat re-query, terminal status and `done` in one transaction. Also a scripted test job (`kind: 'review'` against a fixture project) that emits 10 events, for the web client and the contract test. Configure Caddy flushing on the preview.
- **Rules.** Publish only after commit; validate every event against `JobEvent`.
- **Tests** (CONTRACTS §10 check 6):
  - reconnecting with `Last-Event-ID: 4` yields events 5–10 exactly once;
  - a terminal commit injected between the catch-up query and the subscription is still delivered, at the latest by the next heartbeat;
  - reconnecting after the final ID closes at once;
  - heartbeats arrive every 15 s through Caddy, and no event arrives late because of buffering.
- **Done when.** Contract check 6 passes on the preview.

<a id="job-04"></a>
#### JOB-04 · SSE client and job state

*Increment 1 · implements JOB-FR-20*

- **Goal.** Every web module can start a job and show its live state with one client.
- **Needs.** The scripted stream in `core/domain/fixtures/api`, then [JOB-02](#job-02)'s scripted job.
- **Build.**
  - `jobStream.ts`: an `EventSource` that resumes from the last `id`, backs off 1 → 2 → 4 s (max 10 s), **ignores duplicate `seq`** and stops after `done`.
  - `jobStore.ts`: reduces `JobEvent`s into `{status, stage, progress, origin, llmCostMicroUsd, candidates[], gates[], proposal, result}`.
  - `JobStateChip`: shows queue position or stage, Degraded, Blocked by budget, "Paid AI unavailable (rates unconfirmed)", origin and charge. It has a **Cancel** action (`POST /api/jobs/:id/cancel`): `200` → Cancelled; `202 cancelRequested` → "Cancelling…" until `done {status: "cancelled"}` arrives; `409` → refresh the job.
- **Tests.** Against the scripted test job:
  - disconnecting after event 4 and reconnecting shows events 5–10 exactly once;
  - reconnecting after the final ID closes at once;
  - the chip ends in the job's final status.
- **Done when.** All three tests pass against the real stream.

<a id="job-03"></a>
#### JOB-03 · Tracing, budget ledger, prompt records and `GET /api/budget`

*Increment 2 · implements JOB-FR-14 to JOB-FR-18*

- **Goal.** Every step and every charge is recorded durably, and the app-side spend cap can never be exceeded.
- **Needs.** [JOB-01](#job-01); the port definitions of [LLM-02](./09-ai-gateway-and-providers.md#llm-02).
- **Build.** The span writer (open spans inserted synchronously), the core ledger (job, attempt, task), the prompt store and the LLM cache port from [tracing and the budget ledger](#tracing-and-budget-ledger). Wire them into the `LLMClient` ports and every engine invocation (saves, explicit runs, scenarios, candidates). Add `GET /api/budget` and the `ledger-opening` tool.
- **Rules.** The ledger is the only source of spend; unknown never means zero.
- **Tests.**
  - Two concurrent reservations that together exceed the cap: exactly one succeeds (advisory lock).
  - An unknown settlement keeps counting.
  - A settlement with no proxy cost header and reported usage settles at usage × rate with `cost_source = 'usage_rates'`.
  - Thresholds give `warn` at 60% and `demo_only` at 85%.
  - On `crest` without an opening row, every reservation is `blocked` with `E_LEDGER_UNRECONCILED`, and running `ledger-opening` twice leaves exactly one opening row.
  - **Crash before flush:** a job killed after its LLM reservation but before any buffered span is flushed still shows the `open` (then `abandoned`) LLM span, its ledger row with job and attempt, and its events. Spend, origin and the final decision remain explainable.
  - A cache entry from project A is invisible to project B.
- **Done when.** Every span of a fixture draft job (stages, gates, LLM calls with `origin: 'fixture'` and cost 0, engine runs) is in `trace_spans`, and the budget shows zero spend in preview.

<a id="job-05"></a>
#### JOB-05 · Trace and report read models

*Increment 3 · implements JOB-FR-21*

- **Goal.** Traces and reports can be read through the API with spend taken from the ledger.
- **Needs.** [JOB-03](#job-03). (The rest of the same work package lives in [SCN-09](./12-scenarios-and-optimisation.md#scn-09), [EDT-09](./04-canvas-editor-and-projects.md#edt-09), [ONB-03](./15-onboarding-and-templates.md#onb-03) and [KNW-09](./10-knowledge-and-policy-checks.md#knw-09).)
- **Build.**
  - **Traces.** `GET /api/traces/:traceId`, with abandoned spans and preview gaps marked, and `GET /api/projects/:id/traces`, aggregated per job: LLM calls, tokens, cost from the **ledger** (`null` if any row is unknown), engine runs, and origin derived from the spans (`mixed` when more than one origin). Also `GET /api/traces/:t/spans/:s/prompt` (project-restricted).
  - **Reports.** `GET /api/reports/:id`.
- **Tests.**
  - S4.6: the Architect job's trace lists candidate, gate and fixture LLM spans with `origin: 'fixture'` and cost 0.
  - A foreign project's prompt → `404`.
- **Done when.** S4.6 passes, and the report and trace views render real data.

<a id="job-06"></a>
#### JOB-06 · Fixture-backed replay picker and basic trace list

*Increment 3 · implements JOB-FR-23. (The rest of the same work package is [RES-06](./05-results-and-explanations.md#res-06).)*

- **Goal.** A presenter can replay a recorded run and open a job's spans from a list.
- **Needs.** [JOB-04](#job-04); [JOB-05](#job-05) for live data.
- **Build.**
  - **Replay picker (presenter).** "Replay recorded run" lists recordings from `core/domain/fixtures/api/recordings.json` first and from `GET /api/recordings` once [JOB-07](#job-07) exists (label, kind, release, visibility). Choosing one submits the job with `replay: {recordingId}` in the current project, and its panels show **Replayed**.
  - **Basic trace list.** `GET /api/projects/:id/traces` (kind, status, duration, LLM calls, tokens, LLM cost from the ledger, engine runs, origin), with a span list per job from `GET /api/traces/:id`. That is enough for S4.6.
- **Rules.** `E_REPLAY_MISMATCH` shows every difference and offers no live fallback. Replay is a separate, explicit action, never triggered by a cache hit.
- **Tests.** S4.6 opens the Architect job's spans from the list. A fixture replay in preview shows "Replayed" and adds no ledger rows.
- **Done when.** Both tests pass.

<a id="job-07"></a>
#### JOB-07 · Replay recordings, judge publishing and the replay runner

*Increment 3 · implements JOB-FR-22*

- **Goal.** Verified live runs can be recorded, published for judges and replayed with full re-verification and no model call.
- **Needs.** [JOB-01](#job-01), [JOB-03](#job-03).
- **Build** ([CONTRACTS](../CONTRACTS.md) §3.8, §5.13; GD-26).
  - **Routes.** `POST /api/recordings`, `POST /api/recordings/:id/publish` and `GET /api/recordings`, which is scope-filtered: a judge session sees published recordings only.
  - **Recording.** Accepted only from a succeeded **live** job on the release build with all gates passed. `replay.ts` computes the digest of the job's `ReplayDigestInput`: kind and mode, normalised text, base doc hash, surge, ordered options with docs, patches and blocks, the compare target, the pinned move, the space request with its digest and locks, the resolved requirement content, answers, prompt and schema versions, and bundle digests. Run, comparison and project IDs never enter it. It also captures the **evidence pack**: a deep walk of the events and artefacts collects every referenced run (input and hashes), scenario set, search record, proposal, report, message and finding.
  - **Publish** sets `visibility: 'judge'` and `published_at`, and only for a recording of the running image.
  - **Replay runner.** As in the [job system](#job-system). The ID rewrite is one generic deep walk over every string with a known prefix (`run_`, `scn_`, `scp_`, `cov_`, `crt_`, `prp_`, `rpt_`, `msg_`, `fnd_`), through a map filled while the evidence is stored.
- **Edge cases.** Recording a **fixture** job is allowed only when `APP_ENV` is `local` or `preview`, for testing.
- **Tests** (finding 26).
  - **Fresh judge copy.** In preview, record a fixture job in a team project, publish it, and replay it in a **fresh judge sample copy**. Expect `origin: 'replay'`, zero ledger rows and no transport call.
  - **Local links.** Every delta link resolves to both runs **in the judge project**. For an Architect recording, the certificate resolves through `GET /api/search/certificates/:id` there too.
  - **Mismatches.** An edited requirement and changed compare options (another order or another document) each end `E_REPLAY_MISMATCH` naming the field, with no live call and nothing stored.
  - **Visibility and release.** An unpublished recording is invisible to a judge session (`404`). A recording from another release image fails with `E_REPLAY_MISMATCH` and cannot be published.
- **Done when.** The replay picker works against the real routes, and the routes are in the `rc-1` candidate commit.

<a id="job-08"></a>
#### JOB-08 · Trace timeline, prompt inspector and the live replay picker

*Increment 3 · implements JOB-FR-23*

- **Goal.** Users can see why the AI decided what it did and what it cost, and judges can replay published runs.
- **Needs.** [JOB-06](#job-06), [JOB-07](#job-07), [RES-06](./05-results-and-explanations.md#res-06).
- **Build.**
  - **Trace timeline (basic, P0).** `GET /api/traces/:id` as simple time bars, with abandoned spans marked and gaps shown ("12 preview evaluations not recorded"). LLM calls show model, tokens, charge and origin, alongside the Architect decisions and the prompt version and hash. Polish ("Why this recommendation" chain, cost by model) is P1.
  - **Prompt inspector** (project members only): `GET /api/traces/:t/spans/:s/prompt`, showing the redacted messages, retrieval manifest and expiry.
  - **Live replay picker.** Switch the picker from fixtures to `GET /api/recordings`: a judge session sees only **published** recordings and replays them into its own project, such as a fresh sample copy (finding 26). The team view shows each recording's visibility and a "Publish for judges" action with a confirmation.
- **Tests.**
  - The trace of an Architect run shows every candidate decision and the summed actual LLM spend (fixture: zero, labelled Simulated).
  - A published fixture recording replays in a fresh judge sample copy with "Replayed", and its links open that project's own runs.
- **Done when.** Both tests pass, and the work is in the `rc-1` candidate commit.

<a id="job-09"></a>
#### JOB-09 · Strict ledger reconciliation (advanced)

*Increment 4 · implements JOB-FR-19. Split out of the old JOB-03 so the core ledger stays simple; needed only when the AI gateway uses organiser bound sources 1 or 2.*

- **Goal.** The ledger stays a true upper bound even when a proxy retries, falls back, omits headers or charges late.
- **Needs.** [JOB-03](#job-03); [LLM-09](./09-ai-gateway-and-providers.md#llm-09).
- **Build.** The rules of [strict ledger reconciliation](#strict-ledger-reconciliation): proxy-attempt settlement, `exceeded` rows with `cleared_reason`, `boundExceeded` and `gatewayKeySpendMicroUsd` in `GET /api/budget`, `gateway_keys.serialised_since`, and `key_spend_before_micro_usd` on reservations in serialised mode.
- **Tests.**
  - **Omitted attempt headers** (errata 2026-12-19): a settlement with `attemptedRetries: null` stays `unknown` at its reservation unless the card records `proxyHeaders`.
  - **Serialised key** (errata 2026-12-19): with `gateway_keys.serialised_since` set, a row stores its `key_class` and starting spend; a positive change within the reservation settles it, and a zero change leaves it `unknown`.
  - **Delayed charge:** row A ($0.02 reserved, $0.00 change) stays `unknown`, and row B ($0.08 reserved, $0.01 change) stays `unknown` too because A precedes it unresolved. Committed spend is $0.10, not $0.03. Settling A from authoritative evidence at $0.01 gives $0.09, because B keeps its full reservation; settling B at $0.07 gives $0.08.
  - **Proxy attempts** (errata 2026-12-19): a settlement with `attemptedRetries: 1` stays `unknown` at its reservation with `proxy_call_id` stored; one with more attempts than `maxAttempts` is `exceeded`, counted at its reservation when its cost is unknown, and the next reservation is `blocked` (`E_BOUND_EXCEEDED`).
- **Done when.** All four tests pass.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [JOB-01](#job-01) to [JOB-08](#job-08). **Not built:** [JOB-09](#job-09) (Should; needed only under organiser bound sources 1 or 2, see [P-4](#proposals-for-review)). Modules 11 and 13 plug their pipelines into `ModuleContext.jobs.pipelines`; this module's own tests run a scripted one.

- **Server** (`backend/src/modules/jobs`): `submit.ts` (one insert, pins, idempotency, fixture tags, AI-job limits), `dispatcher.ts` (outbox → pg-boss), `queue.ts`, `runner.ts` (claim, lease renewal, deadlines, cancel at step boundaries, finalisation), `ownership.ts` (`withOwnership`, `finaliseLocked`, forced ends), `sweeper.ts` (expired leases, unclaimed jobs, the daily prompt purge, and boot reclaim), `worker.ts`, `events.ts` and `events/bus.ts`, `sse/stream.ts`, `deps.ts` (the per-job `PipelineDeps`), `llm-port.ts` (since module 09's call chain: the PostgreSQL recorder behind `createCaller`), `policy.ts` (module 10's policy digest and knowledge port), `checkpoint.ts` (checkpoints and the work allowance), `tracing/` (`span.ts`, `ledger.ts` with `openLedger`, `prompts.ts`, `llm-cache.ts`), `requirements.ts`, `proposals.ts` (apply and cancel), `readmodels.ts`, `recordings.ts`, `replay.ts`, `routes/` and the `ledger-opening.ts` command (built as `dist/modules/jobs/ledger-opening.js`). `/readyz` gains `jobRunner`, and on `crest` `ledgerOpening`.
- **Web** (`frontend/src/features/jobs`): `sse/jobStream.ts` (`openJobStream`: frames checked against `JobEvent`, duplicate or older `seq` ignored, closed for good after `done`, reconnecting after 1, 2, 4, 8 then 10 s with `?lastEventId=`), `sse/jobStore.ts` (`reduceJobEvent`, `useJobState` with Cancel: 200, 202 and 409 handled; on `done` the job is refetched so the charge comes from the ledger), `JobStateChip.tsx`, `trace/TraceList.tsx`, `trace/TraceTimeline.tsx` (time bars, abandoned spans and gaps marked), `trace/PromptInspector.tsx`, `ReplayPicker.tsx` (team view with visibility and **Publish for judges** behind a confirmation; judges see published recordings only), `BudgetIndicator.tsx` and `JobsPanel.tsx`: the editor header's **AI runs** button opens a side panel with Runs (list → timeline → prompt) and Replays, and the budget at the top. Tests run against the committed scripted stream with a fake `EventSource`.
- **Tests:** `backend/src/modules/jobs/jobs.test.ts` against PostgreSQL and pg-boss. They cover the scripted ten-event job end to end, contract check 6 (resume after event 4, close after the final ID, `?lastEventId=`) and every span in `trace_spans` with a fixture call at zero. They also cover prompt redaction and project-only access, cache isolation, idempotency (including a requirement change), the requirement routes, cancel (queued and running), the outbox with a duplicate send absorbed by pg-boss, fencing and revocation (`E_STALE_ATTEMPT`, gap-free `seq`, `done` once), and boot reclaim with an unknown reservation settled by ID. Then the ledger: two concurrent over-cap reservations giving exactly one success, thresholds, the demo reserve, the workspace soft quota and the opening row (once, counted once). Last, record, publish and replay with zero ledger rows, replay mismatch naming the field, the Judges-workspace visibility policy, and apply (dirty, second apply, head changed and confirmed). Contract check 11: `@typescript-eslint/consistent-type-assertions: never` on `backend/src/modules/jobs/**`.

| # | Deviation | Why |
|---|---|---|
| D1 | **pg-boss singleton key per attempt.** Messages use the policy `exclusive` with `singletonKey = <jobId>:<attempt + 1>` instead of the job ID, and pg-boss runs on the application's pool through its `IDatabase` adapter. | A dead attempt's message stays `active` until pg-boss expires it (900 s); with one key per job a requeued attempt could not be sent until then. Per-attempt keys still absorb every duplicate send of one dispatch |
| D2 | **In-process event bus only.** `ROLE=all` is the only role of the core release, so the bus is an `EventEmitter`; the LISTEN/NOTIFY variant arrives with OPS-01. | Every heartbeat re-queries, so a missed wake-up costs at most 15 s |
| D3 | **Kinds without a pipeline are refused at submission** with `503 E_UNAVAILABLE`; replays are always accepted. `alternatives` and `continue` are always registered, because they make no model call. The optimiser port is module 12's search service bound to the job; the scenario port is module 12's service, so a job stores the same sets as the §5.7 routes; the knowledge port is module 10's (the approved bundle, predicates bound to the job's `policyFor` policy). The `from_numbers` baseline (module 13's generic B.1 document) is not pinned yet. `PUT /api/projects/:id/requirement` returns module 10's G4 and stored G5 for the head. | No job can run half-built pipelines |
| D4 | **Fixtures through module 09.** The fixture tags come from `ai/fixtures/index.json`; the answers are module 09's `LlmFixture` records read by its fixture transport, and a missing scenario is `fixture:unknown`, failing at the first call with `E_FIXTURE_MISSING`. Fixture calls write a settled ledger row at zero (model `fixture`). | The budget lists simulated calls at $0 (CONTRACTS §5.10), and the restart test counts rows |
| D5 | **Live calls** go through module 09's call chain (`createCaller` with the live transport); this module is its recorder, so each attempt's reservation, computed by module 09's rules (route, input bound, output cap, rate and bound source), is written to the shared ledger in the attempt's owning transaction before the call. Transport retries (module 09 D4) are separate attempts with their own rows and spans. | One cap check, one ledger, no second budget |
| D6 | **New error code and request flag.** `E_ALLOWANCE_EXHAUSTED` (non-HTTP) refuses a model call beyond the job's work allowance; `LLMRequest.repair` charges `remaining.repairs` instead of `remaining.llmCalls`. Both are in CONTRACTS §4 and §8. | The allowance needs a code of its own, distinct from spend (`E_BUDGET_BLOCKED`) |
| D7 | **`budget_ledger.evidence_ref`** holds the opening row's probe reference. The guide named it but CONTRACTS §9 lacked it; both now match (migration `0002_tenancy`). | A documentation conflict, fixed in both places |
| D8 | **Forced ends.** A job forced to end with a `checked` proposal ends `degraded` with `result: null`; the proposal stays applicable on the job read model. A search that stored progress ends `degraded` with its frontier as an `INCOMPLETE` result, which can be continued. | The forced-end rule without inventing a result type for proposals |
| D9 | **Replay digest.** It covers kind, mode, normalised text, the base doc hash, surge, pinned move, space, the requirement content, answers, the prompt version, the engine version and the bundle digests; scenario options, the compare target and search records join with module 12. The recorded question is kept in `evidence.question`, so a mismatch names each differing field. The doc hash includes the project name, so a replay copy keeps the sample's name, as a fresh sample copy does. | A materially different question can never match |
| D10 | **Judge visibility in the database.** The `replay_recordings` policy also admits published recordings to the `demo` workspace, and `GET /api/recordings` filters a judge session to published ones. | Publishing is the only way a judge session sees a recording (finding 26) |
| D11 | **Buffered spans** (engine, gate, candidate, render) flush per workspace under that workspace's tenant context, never in system mode; a stale attempt's buffered spans are dropped. Open LLM and job spans and their ends run inside `withOwnership`. | `withSystem` stays limited to the dispatcher, sweeper, boot reclaim and claim |
| D12 | **Layout.** Boot reclaim lives in `sweeper.ts` (it shares the requeue and finalise step), and lease renewal in `runner.ts`, instead of `boot.ts` and `lease.ts`; there are no `kinds.ts` pipelines (they come from `ModuleContext`). | Less code for the same rules |
| D13 | **Advise threads.** An advise job without `threadId` starts a thread at submission, and the pipeline receives it in `JobContext.input.threadId`. | Every answer has a thread to land in |
| D14 | **Apply after a confirmed draft drift** re-validates and re-evaluates the document against the current head (G1–G3). G4 is soft for drafts (module 10 KNW-07): the applied version's coverage shows on the project view and its findings are stored after the commit. An Architect result is applied only with `search.status = OPTIMAL`; its eligibility check arrives with the Architect (module 13). | Drafts are never blocked by a gap |
| D15 | **`ratesConfirmed`** in `GET /api/budget` is true when the transport is live, discovery has routes and every routed model has a rate and an accepted bound source (module 09's gate, its D1). Settling under the strict bound sources is LLM-09 and JOB-09. | The same rule that authorises a paid call |
| D16 | **Replay from the picker works for review recordings only.** A replay input must carry the original question (the draft's requirement, the Advisor's question, the report's scenario set), which `RecordingSummary` does not include, so the picker greys out Replay for the other kinds and says why ([P-5](#proposals-for-review)). There is no screen to create a recording yet (`POST /api/recordings` exists); recordings come from verified live jobs, which need modules 11 and 13. | Replaying a different question can never match the digest |
| D17 | **The job-state chip** says "Queued" without a queue position (the `Job` contract has none); a job that has already ended is not streamed, so its chip shows the saved status and charge without per-gate detail; viewers get no Cancel (the server requires run permission). Budget and recordings queries are keyed by the active workspace. | The contracts as they stand |
| D18 | **Reviews** (2026-12-25, module 13 AID-03, needs this module's review). The runner queues the automatic review when a draft or Architect job ends (`follow-ups.ts`). A review of a saved version pins its stored run like an Advisor question. A review of a proposal takes the simulated scenario of the job that stored it, and a repeated attempt returns the findings it already stored. | R1 needs the run it cites, once per result, and simulated mode has no other key for a proposal |

## 4. Testing

- **Contract checks:** 6 (SSE replay) and 11 (pipeline adapters, no casts).
- **Server integration:** outbox crash between commit and send, attempt fencing, revocation, boot reclaim, deadlines with a kept frontier, idempotency with the requirement revision, cancel and apply ([JOB-01](#job-01)).
- **Ledger:** concurrency, thresholds, opening row and crash-before-flush ([JOB-03](#job-03)); strict cases ([JOB-09](#job-09)).
- **Web:** the SSE client against the scripted job; trace and replay views ([JOB-04](#job-04), [JOB-06](#job-06), [JOB-08](#job-08)).
- **Checkpoints:** S3.3 (end to end with fixture AI) and S4.6 (Architect trace).
- **Shared thresholds:** T-15 replay and T-16 budget (spend ≤ $10 with ≥ $1.50 kept for the demo), both with [09 AI gateway and providers](./09-ai-gateway-and-providers.md).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Reliability | Outbox, fencing, revocation, leases, sweeper and exactly-once finalisation | [Job system](#job-system) |
| Reliability | Boot reclaim on start | [JOB-01](#job-01) |
| Limits | Per-attempt and per-job deadlines; work allowance charged at dispatch | [Job system](#job-system) |
| Spend | App-side hard cap with an advisory lock; demo reserve; opening row before any paid call on T1 | [Tracing and the budget ledger](#tracing-and-budget-ledger) |
| Security | Prompt records redacted, project-scoped and expiring after 7 days; cache reads scoped by project | [Tracing and the budget ledger](#tracing-and-budget-ledger) |
| Security | Events validated against `JobEvent`; raw model text never streamed | [SSE and the event bus](#sse-and-event-bus) |
| Security | Judge sessions see published recordings only | [JOB-07](#job-07) |
| Observability | Open spans inserted before work; abandoned spans marked; buffered spans flushed on shutdown | [Tracing and the budget ledger](#tracing-and-budget-ledger) |
| Errors | `E_STALE_ATTEMPT`, `E_LEASE_EXPIRED`, `E_DEADLINE`, `E_IDEMPOTENCY_CONFLICT`, `E_BUDGET_BLOCKED`, `E_LEDGER_UNRECONCILED`, `E_BOUND_EXCEEDED`, `E_REPLAY_MISMATCH`, `E_JOB_STATE`, `E_PROOF_STALE`, `E_UNSAVED_EDITS`, `E_NOT_FOUND` registered in CONTRACTS §4 | CONTRACTS §4 |
| Performance | SSE unbuffered through Caddy (`flush_interval -1`); heartbeat 15 s | [SSE and the event bus](#sse-and-event-bus) |
| Accessibility | Job-state chip states as text, not colour alone; Cancel reachable by keyboard | [JOB-04](#job-04) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not decisions**. Each changes behaviour or a contract and needs approval before it is built.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| P-1 | Add `'probe'` to the `key_class` check of `budget_ledger` in CONTRACTS §9 (it allows only `main` and `demo`, and the M1 change adds `workspace`). | The opening row is specified with `key_class = 'probe'`, which the current table would reject. | One contract line and its migration |
| P-2 | Define the opening row when no probe ran: insert `--micro-usd 0 --status settled --source "no probe"`. | The opening row is required before any paid call on T1, but its amount is defined only from a probe. If the probe is skipped (for example under proposal P-1 of module 09), the release would stay `unreconciled`. | Documentation of one command |
| P-3 | Make `LLM_BUDGET_USD` a configurable value (bounds 1–1,000) and `BudgetSummary.limitMicroUsd` a number instead of the literal 10,000,000. | UR-3 asks for configurable limits, and a developer's own OpenAI key or a later workspace has a different budget. The hackathon T1 value stays 10. | A contract change in CONTRACTS `BudgetSummary` and one startup check |
| P-4 | If proposal P-1 of [module 09](./09-ai-gateway-and-providers.md#proposals-for-review) is accepted, drop [JOB-09](#job-09) from the core release and keep it for a deployment that has organiser bounds. | The strict rules exist only for bound sources 1 and 2; the app-side cap needs only the core ledger. | None; it removes work |
| P-5 | Add the recorded question to `RecordingSummary` (the source job's `JobInput` without its replay reference), or a `GET /api/recordings/:id` returning it, so the picker can replay draft, Advisor, report and Architect recordings. | A replay must repeat the recorded question to match its digest, and only the server knows it ([D16](#build-status)). | One contract field and its fixture |
