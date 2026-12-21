# 08 · Jobs, events and traces (JOB)

> **Module guide** · owner **E4** · area: Foundation · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> Everything asynchronous: submitting and running jobs, streaming their progress, recording every span and LLM charge, and replaying verified recordings. AI modules plug their pipelines into it; the web app watches it through SSE.

## 1. Scope

| | |
|---|---|
| **Owns** | The job runner (outbox, attempt fencing, leases, deadlines, finalisation, idempotency), the event bus and SSE, tracing spans, the budget-ledger adapter and the prompt and LLM-cache stores, the trace, read-model, budget and recording routes, replay; in the web app, the SSE client and job state, the trace views and the replay picker |
| **Paths** | `backend/src/modules/jobs/**` (runner and queue, SSE, event bus, tracing, ledger, recordings, read models, budget, `ledger-opening.ts`), `database/src/schema/jobs.ts`; `frontend/src/features/jobs/**` (SSE client, job state, traces, replay picker, job-state chip) |
| **Not here** | What a pipeline does ([AI assistant](./10-ai-assistant.md), [AI decisions](./13-ai-decisions.md)); how a proposal becomes a version ([Editor: versions, canonical runs and apply](./04-editor.md#versions-runs-and-apply)); the `LLMClient` itself ([LLM](./09-llm.md)); search proofs ([Scenarios](./11-scenarios.md)) |
| **Design authority** | A§7.4, A§7.8, A§10.2 (ledger), A§12.4; CONTRACTS §3.8, §5.8–§5.10, §5.13, §6, §8 (`PipelineDeps`, ledger and span ports) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `POST /api/jobs`, status, cancel, apply; SSE with `Last-Event-ID` replay | CONTRACTS §5.8, §6 | AI assistant and AI decisions UI, Scenarios (`alternatives`) |
| `PipelineDeps` adapter per job (engine, optimizer, knowledge, LLM, proposal store) | CONTRACTS §8 | AI assistant, AI decisions |
| Ledger, span, prompt-store and LLM-cache ports | CONTRACTS §8 | LLM |
| Traces, read models (reports, advisor threads), budget, recordings | CONTRACTS §5.9, §5.10, §5.13 | Results, AI UIs, Evaluation |
| Web SSE client (`jobStream`, `jobStore`), trace list and timeline, replay picker | CONTRACTS §6 | Every web module that starts a job |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `runDraft`, `runAdvise`, `runReport`, `runArchitect`, `runReview` | [AI assistant](./10-ai-assistant.md), [AI decisions](./13-ai-decisions.md) | CONTRACTS §8 | A scripted test job; `fixture:unknown` fails visibly |
| `LLMClient` with the fixture transport | [LLM](./09-llm.md) | CONTRACTS §8 | Landed on the Day 1 line |
| Engine, sizer, scenarios and enumerator as pool tasks | [Engine](./03-engine.md), [Scenarios](./11-scenarios.md) | CONTRACTS §8 | Pool tasks returning the committed fixtures |

## 3. Working independently

- Build the runner against a **scripted job** that emits the ten SSE events of contract check 6; AI pipelines plug in later through `PipelineDeps` with no runner change.
- The web SSE client is built against the same scripted stream (`core/domain/fixtures/api`), so the AI panels never wait for a real pipeline.
- The ledger and span ports have in-memory fakes in `ai/llm` tests; the PostgreSQL adapters replace them here without changing the port.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [JOB-01](#job-01) | Job runner and requirement route | E4 | 3 h | D3 | planned | E4-D3-01 |
| [JOB-02](#job-02) | SSE and the event bus | E4 | 1.5 h | D3 | planned | E4-D3-02 |
| [JOB-03](#job-03) | Tracing, budget ledger, prompt records and `GET /api/budget` | E4 | 1.5 h | D3 | planned | E4-D3-03 |
| [JOB-04](#job-04) | SSE client and job state | E2 | 1.5 h | D2 | planned | E2-D2-05 |
| [JOB-05](#job-05) | Trace and report read models | E4 | 0.5 h | D4 | planned | part of E4-D4-03 |
| [JOB-06](#job-06) | Fixture-backed replay picker and basic trace list | E2 | 0.6 h | D4 | planned | part of E2-D4-05 |
| [JOB-07](#job-07) | Replay recordings, judge publishing and the replay runner | E4 | 1.5 h | D5 12:30 | planned | E4-D5A-02 |
| [JOB-08](#job-08) | Trace timeline, prompt inspector and the live replay picker | E2 | 0.75 h | D5 12:30 | planned | part of E2-D5A-02 |

## 5. Tests and thresholds

- Contract checks 6 (SSE replay) and 11 (pipeline adapters, no casts).
- Server integration: outbox crash between commit and send, attempt fencing, boot reclaim, deadlines with a kept frontier, idempotency with the requirement revision, cancel and apply.
- Shared thresholds: T-15 replay (with [LLM](./09-llm.md)), T-16 budget (with [LLM](./09-llm.md)).

## 6. Reference

<a id="code-layout"></a>
### Code layout

Job runner, streaming, tracing and the ledger adapter in the server, with the module's tables and screens.

```text
backend/src/modules/jobs/
  index.ts               the module's Fastify plugin: registers routes/ and, when ROLE is worker or all, starts the runner
  *.ts                   submit.ts (single insert), dispatcher.ts (outbox → pg-boss), runner.ts (claim, attempt),
                         ownership.ts (withOwnership, finalise), lease.ts,
                         sweeper.ts (expired leases, undispatched jobs), boot.ts (reclaim jobs of this host's previous boot),
                         kinds.ts (kind → pipeline, queue, attempt deadline), deps.ts (PipelineDeps adapter, fenced writes),
                         checkpoint.ts, events.ts (append with jobs.last_seq), fixture-tags.ts, replay.ts, proposals.ts,
                         recordings.ts, ledger-opening.ts (the one idempotent T1 opening entry; tracing and budget ledger, below)
  routes/                jobs.ts, sse.ts, readmodels.ts, traces.ts (incl. prompt), budget.ts, recordings.ts
  sse/stream.ts          subscribe first, catch up from the durable cursor, re-query on wake-up and heartbeat
  events/bus.ts          in-memory (ROLE=all) or PostgreSQL LISTEN/NOTIFY (split roles)
  tracing/               span.ts (open spans inserted synchronously; others batched), ledger.ts (reservations with job and attempt),
                         prompts.ts (llm_prompts, redacted, 7-day retention), llm-cache.ts (llm_cache port)
  dispatch/              M1: fair dispatch and admission control (Operations, OPS-02)
database/src/schema/jobs.ts   jobs, job_events, proposals, advisor threads and messages, reports, trace spans, recordings,
                              LLM cache and prompts, budget ledger, gateway keys
frontend/src/features/jobs/   sse/ (jobStream.ts, jobStore.ts), trace/ (TraceList.tsx, TraceTimeline.tsx, PromptInspector.tsx),
                              ReplayPicker.tsx, JobStateChip.tsx
```

<a id="job-system"></a>
### Job system (A§7.4) [GD-17]

**Queues.** The `jobs` table is the domain record, the transactional outbox, and the only owner of attempts, leases and retries. pg-boss only carries `{ jobId }`. There are two queues:

- `jobs.llm` (draft, advise, report, architect, review), worker concurrency 2 per process;
- `jobs.alt` (alternatives and Architect `continue`), worker concurrency 4 per process.

Send options:

- priority is higher for `demo`-tagged jobs;
- `singletonKey = jobId`, so a re-send can never create a second message;
- pg-boss's own retry limit is 0, and its expiry is set above the longest attempt deadline.

Check the option names against the pinned pg-boss version.

**Time and work limits** [GD-17]. A§7.4's and A§10.8's 60 s limit applies **per attempt** (ARCHITECTURE errata 2026-12-18, recheck). A job has at most **2 attempts**, so a draft or Architect job's wall-clock window is at most 180 s: one 60 s attempt, up to 60 s until its lease expires, and one 60 s recovery attempt. NFR-3's "Architect under 60 s" is the normal, unrecovered case. The work allowance (`remaining`: LLM calls, repairs, search evaluations) is charged when work is dispatched and kept across attempts, so a recovered job never does more total work than an uninterrupted one. The lease is A's 60 s, renewed every 20 s, and never extends past the attempt deadline.

| Kind | Attempt deadline (from claim) | Job deadline (set at first claim) |
|---|---|---|
| draft, architect (every mode, including `continue`) | 60 s | first claim + 2 × 60 s + 60 s lease |
| review | 45 s | first claim + 2 × 45 s + 60 s |
| advise, report | 30 s | first claim + 2 × 30 s + 60 s |
| alternatives | 10 s | first claim + 2 × 10 s + 60 s |

| Step | Rule |
|---|---|
| Submit (`POST /api/jobs`, `backend/src/modules/jobs/submit.ts`) | 1. Zod: mode-specific `JobInput`, text ≤ 2,000 code points; draft `answers` checked against the stored clarification ([CONTRACTS.md](../CONTRACTS.md) §5.8). 2. Scope, version and mode checks (§5.8). 3. LLM rate limit for LLM-using kinds (not `alternatives`, `continue` or replays). 4. Resolve the pins: the base version; the `ScenarioBasis` for `basis` inputs (`backend/src/modules/scenarios/basis.ts`, content-addressed `bas_…`); `requirement_rev` = the project's current revision [GD-22], except for an input naming a `proposalId` (`review`, `alternatives`, Architect `from_proposal`), which pins the proposal's stored `requirement_rev`, `policy` and run, loaded into `JobContext.proposal` (errata 2026-12-19). A `continue` job copies every pin of the job it resumes (`requirement_rev`, `proposal_id`, `basis_id`, baseline, `destination_head_id` and the scope) and resolves none from the project; the **destination head** (the current head); `client_rev` when the editor sent one; and, for Architect jobs, the **baseline run** (finding 15): `improve` → the basis run, `from_proposal` → the draft proposal's run, `from_numbers` → the generic B.1 doc with the given numbers, evaluated in the pool and stored as a canonical run (never a version). 5. **One insert**, in one transaction: `INSERT … (status 'queued', dispatched_at NULL, attempt 0, remaining = kind limits, pins, input_hash = digest of input + base doc hash + basis ID + baseline input hash + requirement rev) ON CONFLICT (project_id, kind, idempotency_key) DO NOTHING RETURNING id`. On a conflict, the same `input_hash` returns `200` with the existing job, and anything else returns `409 E_IDEMPOTENCY_CONFLICT`. 6. After commit, wake the dispatcher (in-process event, or `NOTIFY jobs_outbox`) and return `202`. **No budget check here:** budget is enforced when a paid attempt is reserved ([tracing and budget ledger](#tracing-and-budget-ledger)) |
| Dispatcher (`backend/src/modules/jobs/dispatcher.ts`, every 2 s and on wake-up) | `SELECT id, kind, priority FROM jobs WHERE status='queued' AND dispatched_at IS NULL ORDER BY priority DESC, created_at LIMIT 50 FOR UPDATE SKIP LOCKED` → `boss.send(queue, {jobId}, {singletonKey: jobId, priority})` → `UPDATE jobs SET dispatched_at = now()`. **Crash between commit and send:** the row is still undispatched and the next loop sends it. **Crash after send but before the update:** the re-send is deduplicated by the singleton key, and the claim is idempotent anyway |
| Fixture tags | When `LLM_TRANSPORT=fixture`, look up the scenario in E3's `ai/fixtures/index.json`: first `text:<SHA-256 of the NFC-normalised, trimmed, whitespace-collapsed, lower-cased input text>`, then `<kind>:<inputHash of the pinned version>`, then `<kind>:default`. Tag `fixture:<scenarioId>` or `fixture:unknown` |
| Claim (idempotent) | `UPDATE jobs SET status='running', attempt=attempt+1, lease_owner=$owner, lease_expires_at=least(now()+'60 s', now()+$kindMax, coalesce(job_deadline, 'infinity')), attempt_deadline=least(now()+$kindMax, coalesce(job_deadline, 'infinity')), job_deadline=coalesce(job_deadline, now()+2*$kindMax+'60 s'), started_at=coalesce(started_at, now()) WHERE id=$1 AND status='queued' AND attempt < 2 RETURNING *`. Zero rows (already running, finished, cancelled, or out of attempts) → acknowledge the message and skip. `$owner = hostId:bootId`, where `hostId` is `HOST_ID` (default: the hostname) and `bootId` is random per process start |
| Ownership, the fencing rule (`backend/src/modules/jobs/ownership.ts`, finding 22) | Every runner write, lease renewal and **new unit of work** (an LLM dispatch, a pool task, a search slice) runs inside `withOwnership(jobId, attempt, owner, fn)`. That is one transaction that first runs `SELECT … FROM jobs WHERE id=$1 AND status='running' AND attempt=$a AND lease_owner=$owner AND lease_expires_at > now() AND attempt_deadline > now() FOR UPDATE`. Zero rows → `E_STALE_ATTEMPT`: the transaction rolls back, `JobContext.signal` aborts and the runner writes nothing more. Inside it: event appends (`last_seq`), checkpoints, `remaining`, proposals, search records, candidates, span updates and ledger reservations. The event bus is published **only after** the owning transaction commits, so a stale runner can never publish |
| Revocation | Requeue (sweeper, boot reclaim) and finalisation change `status` and set `lease_owner = NULL` in the **same** `UPDATE`. The old owner's next `withOwnership` therefore matches zero rows at once, not at the next claim, and a paused runner that wakes after a requeue or after completion cannot append, reserve or publish |
| Lease | Renew every 20 s inside `withOwnership`: `UPDATE jobs SET lease_expires_at = least(now() + '60 s', attempt_deadline)`, so a renewal never outlives the attempt deadline. Zero rows means ownership was lost: abort the signal and stop |
| Boot reclaim (`backend/src/modules/jobs/boot.ts`) | On start, before the runner subscribes, take over every `running` job whose `lease_owner` is `hostId:*` but not the current boot: that process is dead, so do not wait for lease expiry. `attempt < 2` → `status='queued', lease_owner=NULL, dispatched_at=NULL`. Otherwise `finalise()` (below) with `E_LEASE_EXPIRED`. Either way, that attempt's `reserved` ledger rows become `unknown`: they keep counting at the reserved amount until settled by reservation ID |
| Sweeper (every 10 s, idempotent SQL, any worker) | 1. Expired leases (a lease never outlives its attempt deadline, so this also covers overrun attempts): `attempt < 2` → re-queue as above, revoking ownership in the same `UPDATE`; otherwise `finalise()` with `E_LEASE_EXPIRED`, or `E_DEADLINE` when the attempt deadline was reached. 2. On this host, abort the signal of any attempt past its deadline; its writes are already refused. 3. `queued` jobs dispatched more than 60 s ago without a claim → `dispatched_at = NULL`, so the dispatcher re-sends. 4. Wake the dispatcher |
| Deadlines in the pipeline | `JobContext` carries `attemptDeadline`, `jobDeadline` and `remaining`. Pipelines check them at step boundaries and stop 5 s before the attempt deadline: the Architect's search port persists its continuation record and returns `INCOMPLETE` |
| Finalisation (`finalise()`, exactly once) | The only terminal writer, used by both the runner and the sweeper. One transaction locks the job row (the runner through its ownership predicate; the sweeper with `status IN ('queued','running')` and an expired lease), appends `result` (when there is one) and `done` with the next `seq`, and sets the terminal status, `result_ref`, `error`, `finished_at` and `lease_owner = NULL`. A second call matches zero rows. A forced end (`E_LEASE_EXPIRED`, `E_DEADLINE`) never discards verified work: an Architect or alternatives search stores a `CoverageRecord` from the last persisted continuation and ends `degraded` with `search.status = INCOMPLETE` and no certificate, so "Continue search" works. A stored `checked` proposal stays applicable, so the job ends `degraded`. Other jobs end `failed` |
| Cancel | Queued → `cancelled` immediately (`200`). Running → set `cancel_requested_at` and return `202 {status: 'running', cancelRequested: true}`; the runner aborts `JobContext.signal` at the next step boundary and emits `done {status: 'cancelled'}`. An in-flight LLM call finishes and is charged; its result is discarded |
| Checkpoints and allowance | `CheckpointStore.save(stepId, data)` merges into `jobs.checkpoint` inside `withOwnership`. The allowance is charged **at dispatch**, not at the checkpoint: `remaining.llmCalls` or `remaining.repairs` is decremented in the same transaction as the ledger reservation and restored only if that reservation is released unsent; `remaining.searchEvaluations` is decremented with each persisted search checkpoint. On a new attempt the pipeline receives the checkpoint and skips completed steps, so a completed paid call is never repeated (E3 implements the skipping). A call that was sent but never checkpointed is settled by its **reservation ID** once its usage is known and stays `unknown` until then. Re-issuing it costs a new unit of allowance and a new reservation |
| Replay (`backend/src/modules/jobs/replay.ts`, [GD-26]) | A job input with `replay: {recordingId}` never reaches a pipeline. The runner:<br>1. checks that the recording is visible to the session (published, for judges) and matches the running release;<br>2. recomputes `ReplayDigestInput` from this project and input;<br>3. re-evaluates every evidence run in the pool and compares its `resultHash`;<br>4. in one transaction, stores the runs, scenario sets, search records, proposal (pinned to this project's head and requirement), report, message and findings under new IDs, rewriting every ID through one map;<br>5. appends the rewritten events with new `seq` numbers and `origin: 'replay'`, then finalises with the recorded outcome.<br>It writes no ledger row and makes no transport call. **Any mismatch:** `failed` with `E_REPLAY_MISMATCH` listing every difference, with nothing kept |
| Outcome | The pipeline's `JobOutcome` is written by `finalise()`: `status` (`succeeded`, `degraded`, `failed`, `blocked`), `result_ref`, `error` and `finished_at`. The job's LLM cost is always the sum of its **ledger** rows (`null` if any is unknown). A child `review` job is inserted, like any job, when the pipeline asks for it, with the same tags |
| `PipelineDeps` adapter (`backend/src/modules/jobs/deps.ts`, findings N3 and 13) | `buildDeps(job)` builds the ports **per job** ([CONTRACTS.md](../CONTRACTS.md) §8):<br>• `llm` = E3's `LLMClient` with your ledger, span, prompt-store and cache ports, which carry `{jobId, attempt, owner, task}` and append `llm_call`;<br>• `engine`, `optimizer` and `scenarios` are asynchronous pool-backed ports that persist the run, candidate, checkpoint, coverage or scenario set and append its event inside `withOwnership` before they resolve; `scenarios` is the same service as the §5.7 routes;<br>• `knowledge` binds `evaluatePredicate` to the job's `PolicyContext`. At claim time `policyFor()` builds it from the pinned revision and locks, **except for a job naming a `proposalId`** (review, alternatives, Architect `from_proposal`): it loads the proposal's stored `policy`, checks `policyDigest(policy)` against `policy_digest` and never rebuilds it (errata 2026-12-19). A `continue` job loads its scope's stored `policy` the same way, checked against the scope's `policyDigest`, so a search started from an unapplied draft keeps the draft's policy. `declareScope` stores each new scope with the job's effective policy, its proposal reference and the running `build.sha`;<br>• `store.*` writes to `proposals` (never `graph_versions`), `reports`, `advisor_messages`, `findings` and agent `candidate_evals`. `saveProposal(ProposalRecord)` checks that `checkRunId` is a stored run of this project with the proposal's input hash, then writes `run_id`, `diff_summary` (the record's `diffSummary`, errata 2026-12-21), `policy` and `policy_digest = policyDigest(policy)`. `saveFindings(ComputedFinding[])`, used by review jobs only, attaches the reviewed subject as the target (`JobContext.proposal`, otherwise the job's version), the IDs and status `open`, and returns the persisted `Finding`s; any other job kind calling it is a programming error;<br>• `span` is the tracing factory and `checkpoint` is as above.<br>Only `bundles` and the knowledge bundle are startup singletons, and both are immutable |

<a id="sse-and-event-bus"></a>
### SSE and the event bus (A§7.4, CONTRACTS §6)

- **Append.** `events.append(jobId, attempt, type, data)` validates the event against the `JobEvent` schema; an invalid event is dropped and logged, so raw model text can never be streamed.
  - Inside `withOwnership` ([job system](#job-system)) it runs `UPDATE jobs SET last_seq = last_seq + 1 WHERE id=$1 RETURNING last_seq` and inserts the `job_events` row with that `seq`. Lost ownership → `E_STALE_ATTEMPT`.
  - Writers never collide or leave gaps, and a rolled-back append also rolls back its number.
  - Only `finalise()` writes `result` and `done`, together with the terminal status.
- **Publish.** `bus.publish(jobId)` only after the owning transaction commits. It uses an `EventEmitter` when `ROLE=all` and `NOTIFY job_events, '<jobId>'` when roles are split. The bus only wakes readers; PostgreSQL stays the source of truth.
- **Stream route** (`backend/src/modules/jobs/sse/stream.ts`):
  1. Authorise the project, then `reply.hijack()` and write the headers from CONTRACTS §6.
  2. **Subscribe first** to the bus for this job.
  3. **Then catch up** from the durable cursor: send every row with `seq > Last-Event-ID` (header or `?lastEventId=`) and set `lastSent`.
  4. On each wake-up **and each 15 s heartbeat** (`: ping`), re-query `seq > lastSent` and skip any `seq ≤ lastSent`.

     An event committed between the catch-up query and the subscription is therefore delivered on the next wake-up or heartbeat; it is never lost.
  5. After sending `done`, or immediately when the cursor already includes `done`, end the stream. Unsubscribe on client close.
- **Caddy.** `reverse_proxy` uses `flush_interval -1` so events are not buffered.

<a id="tracing-and-budget-ledger"></a>
### Tracing and the budget ledger (A§7.8, A§10.2, A§12.4)

**Spans** (`backend/src/modules/jobs/tracing/span.ts`).

- `span.start(kind, name, attrs?, parentId?)` resolves to `{ spanId, end(status, attrs) }` (CONTRACTS §8 `SpanFactory`, errata 2026-12-21).
- **LLM and job-stage spans** are inserted with `status 'open'` **before** the work starts: `start` resolves only after the insert. They are updated when the work ends. A crash therefore always leaves a visible open span.
- **Engine, gate, candidate and render spans** are buffered and flushed every 1 s or 100 spans with one multi-row insert, and on shutdown. A crash can lose at most the last unflushed second of these. The job's events and ledger rows, both durable, still explain its decisions and spend.
- **Abandoned spans.** The trace route shows an `open` span whose attempt is no longer current, or whose job has finished, as `abandoned`.
- **Coverage.** Every engine invocation gets a span, including cache hits, failed validations, scenario options and rejected candidates. Preview evaluations arrive with saves, and their gaps are recorded ([Editor: versions, canonical runs and apply](./04-editor.md#versions-runs-and-apply)).
- **LLM span fields:** origin, model, prompt version and hash, `prompt_ref`, `ledger_id`, tokens, cost (`null` = unknown, never 0 for a live call), cache hit, the attempt within the call (`llm_attempt`; the span's `attempt` is the job's), the served model and deployment (`served_model`, `served_deployment_id`), the proxy's attempted retries and fallbacks (`null` when the header is absent) and the cost source (CONTRACTS §3.8 `TraceSpan.llm`, errata 2026-12-21).

**Prompt records** (`backend/src/modules/jobs/tracing/prompts.ts`, A§12.4).

- **What is stored.** Before each model call, store the redacted messages and the retrieval manifest (`null` when the task retrieves nothing, such as extraction; CONTRACTS §8 `LLMRequest`) in `llm_prompts`, project-scoped, with `expires_at = now() + 7 days` [GD]. Redaction removes access codes, keys and anything matching the pino redaction list. The messages hold only this project's data by construction.
- **Access.** `GET /api/traces/:t/spans/:s/prompt` serves a record to members of that project only.
- **Retention.** A daily purge deletes expired rows. Retained reports keep their evidence links (run IDs, fact IDs), which do not depend on prompt text.

**Ledger** (`backend/src/modules/jobs/tracing/ledger.ts`, implementing E3's `BudgetLedgerPort`; `L = LLM_BUDGET_USD × 10⁶` = 10,000,000 micro-USD: `LLM_BUDGET_USD` must be exactly 10, as `BudgetSummary.limitMicroUsd` pins it). The ledger is the source of truth for spend: a job's cost is the sum of its rows.

| Operation | SQL behaviour |
|---|---|
| `reserve({jobId, attempt, task, model, microUsd, tag, keyClass, keySpendBeforeMicroUsd})` (CONTRACTS §8 `LedgerReservation`; the per-job adapter binds the attempt's owner) | Inside `withOwnership` ([job system](#job-system)): `SELECT pg_advisory_xact_lock(42001)`. On `crest` without the opening row → `blocked` (`E_LEDGER_UNRECONCILED`). With an uncleared `exceeded` row → `blocked` (`E_BOUND_EXCEEDED`; errata 2026-12-19). Otherwise `committed = Σ cost_micro_usd of settled rows + Σ GREATEST(COALESCE(cost_micro_usd, 0), reserved_micro_usd) of exceeded rows + Σ reserved_micro_usd of reserved and unknown rows`. The opening row is one of those rows, so it is counted **once** (finding 25): an unknown $0.50 opening plus $8.00 settled is $8.50, not $9.00. If committed + μUSD > L → `blocked`. If `tag ≠ 'demo'` and committed + μUSD > 0.85 L → `blocked` (demo reserve). Otherwise decrement the job's allowance ([job system](#job-system)), insert `reserved` with `job_id`, `attempt`, `task`, `key_class` and, in serialised mode, `key_spend_before_micro_usd` (the caller already holds the key's lock, [LLM: client specification](./09-llm.md#llm-client-specification)), return the ID and commit. The amount is E3's true upper bound, already rounded up to the micro-USD ([LLM: client specification](./09-llm.md#llm-client-specification)) |
| `settle(id, cost, meta)` | Always by reservation ID, including the late settlement of a dead attempt's call. Known cost → `settled` with `cost_micro_usd` and its `cost_source` (`proxy` when the proxy's `x-litellm-response-cost` was present). **Every billable proxy attempt counts** ([LLM: client specification](./09-llm.md#llm-client-specification), errata 2026-12-19): unless `meta.attemptedRetries` and `meta.attemptedFallbacks` are both 0 (an omitted header is `null`, never 0, unless the card's `proxyHeaders` confirmation exists), the row becomes `unknown` at its reservation, with `proxy_call_id`, `proxy_retries`, `proxy_fallbacks` and the final attempt's cost stored for comparison. A known cost **above** `reserved_micro_usd`, or more proxy attempts than `meta.maxAttempts` when it is set (source 1), → `exceeded` instead: it counts at the larger of its cost and its reservation, `GET /api/budget` shows `boundExceeded: true`, and every paid reservation is held until you set `cleared_reason` after E3's reviewed `rates.json` change (A§10.2, O-14). `null` → `unknown`, which keeps counting at the reserved amount. The proxy's key spend is stored with the row; `GET /api/budget` shows the latest as `gatewayKeySpendMicroUsd` next to the ledger total, for reconciliation only. Without a call ID, the key enters serialised mode (`gateway_keys`, shared by every process): each call holds the key's advisory lock, and its row's starting and ending spend give its change. A positive change within the reservation settles the row only while every earlier row on that key is resolved. A zero, negative or larger change stays `unknown` until the organisers' per-key log resolves it, and so does every later row on that key, whatever its own change, because a delayed charge lands in a later window ([LLM: client specification](./09-llm.md#llm-client-specification)) |
| `release(id)` | `released`: the attempt was never sent (budget, context or cache decision); its allowance unit is restored |
| State | `unreconciled` (`crest` only, until the opening row exists); `ok` below 60% of L; `warn` from 60%; `demo_only` from 85%; `blocked` when even the smallest reservation cannot fit. Replays and deterministic jobs write no rows and work in every state. `GET /api/budget` returns `BudgetSummary` by model and job kind, with `openingMicroUsd` (informational, never added to the sums a second time), `ratesConfirmed` and `unknownUsageCalls` |
| T1 opening balance (`backend/src/modules/jobs/ledger-opening.ts`) | `node dist/modules/jobs/ledger-opening.js --micro-usd <n> --status settled\|unknown --source <probe report reference>` inserts the **one** `tag='opening'` row. The unique partial index makes a second run a no-op that prints the existing row. The amount is the probe's settled charges plus its outstanding reservations; if probe usage is unresolved, use the full $1.00 probe and qualification cap as `unknown` (A§4.7). It is an ordinary settled or unknown row, so the sums count it once. Its columns (CONTRACTS §9, errata 2026-12-21): `key_class = 'probe'`, because the probe spent on its own key and no per-key serialised-mode rule on `main` or `demo` may wait for this row; `job_id`, `attempt`, `task` and `span_id` NULL; `model = 'probe'`; `reserved_micro_usd = <n>`; `cost_micro_usd = <n>` when settled and NULL when unknown; `evidence_ref = <probe report reference>`. It runs as step 5 of the cutover, before the app serves traffic ([PLT-10](./01-platform.md#plt-10)); no paid call of any kind, including tuning, happens before it exists |

**LLM cache port** (`backend/src/modules/jobs/tracing/llm-cache.ts`):

- `get(projectId, keyHash)` and `put({ projectId, keyHash, model, promptVersion, contextHash, response, usage })` on `llm_cache` (CONTRACTS §8 `LlmCachePort`).
- Only admitted (validated) content is ever written.
- A read is always scoped by `project_id`, so another project can never hit the entry.
- The cache is never the demo mechanism; replays use explicit recordings ([job system](#job-system)).

## 7. Slice specifications

<a id="job-01"></a>
<a id="e4-d3-01"></a>
### JOB-01 · Job runner and requirement route (3 h)

*Was E4-D3-01 · assignee E4 · due D3*

- **What.** Everything in §3.5:
  - routes: `POST /api/jobs` (single insert), `GET /api/jobs/:id` (with `proposal`), cancel and apply ([Editor: versions, canonical runs and apply](./04-editor.md#versions-runs-and-apply) rules);
  - the dispatcher (outbox), claim with attempt fencing, lease renewal, boot reclaim, sweeper, attempt and job deadlines, explicit finalisation, checkpoints with `remaining`, outcomes;
  - fixture tags;
  - the `PipelineDeps` adapter wired to E3's `runDraft` and `runAdvise`, with `saveProposal` writing `proposals`;
  - `GET /api/advisor/threads/:id`, since advise jobs append to threads;
  - `PUT /api/projects/:id/requirement` and the `requirement` field of `GET /api/projects/:id` ([Editor: versions, canonical runs and apply](./04-editor.md#versions-runs-and-apply); `coverage` stays `null` until G4 lands on D4);
  - `GET /api/projects/:id/requirements/:rev` → `ConfirmedRequirement` for any revision of a project in a readable scope; an unknown revision → `404 E_NOT_FOUND`. Undo and redo of an applied AI result read it ([CONTRACTS.md](../CONTRACTS.md) §5.5; errata 2026-12-21).
- **Tests** (written with the code):
  - **Idempotency:** a resubmission with the same input and requirement revision returns the same job; a different input, or the same input after a requirement change, with the same key → 409.
  - **Outbox:** inject a crash after the insert commits but before `boss.send`. The dispatcher sends it on the next loop and exactly one job completes. A duplicate send is absorbed by the singleton key and the idempotent claim.
  - **Restart after a paid checkpoint:** kill the process right after a completed fixture "paid" step is checkpointed. Boot reclaim re-queues the job at once, without waiting for lease expiry. Attempt 2 skips the completed step: one ledger row for it, not two. `remaining` carries over.
  - **Fencing:** a stale attempt-1 runner that wakes after attempt 2 started gets `E_STALE_ATTEMPT` on its next write and changes nothing.
  - **Revocation** (finding 22): pause the attempt-1 runner, let the sweeper requeue the job, and resume the runner **before** attempt 2 is claimed. It cannot append an event, reserve, checkpoint or publish. Repeat after the job is finalised: same result, and `done` exists exactly once.
  - **Allowance at dispatch:** crash right after a paid call is sent but before its checkpoint. Attempt 2 starts with `remaining.llmCalls` already reduced by that call, its reservation is `unknown` and still counted, and a later `settle(id, cost)` by reservation ID resolves it.
  - **Deadline:** an Architect fixture that exceeds its attempt deadline ends `degraded` with `search.status = INCOMPLETE`, a stored continuation record and no certificate. "Continue" then resumes it.
  - **Second expiry:** → `failed`, `E_LEASE_EXPIRED`.
  - **Cancel:** when queued → 200; when running → 202, then `done cancelled`.
  - **Budget:** submission is never budget-gated. A job whose first paid reservation is blocked ends `blocked` with `E_BUDGET_BLOCKED` after streaming any deterministic results. An `alternatives` job runs with the ledger at 100%.
  - **Apply:** dirty → `E_UNSAVED_EDITS`; apply while the explanation still runs → one version; Architect drift → `E_PROOF_STALE`; a changed surge chip with an unchanged head → `E_PROOF_STALE`; a second apply → `E_JOB_STATE`; the applied version carries the proposal's input origins; undoing a draft restores the requirement pointer, and the next requirement edit gets a new revision number.
  - **Concurrency:** three concurrent draft submissions → at most two running.
- **Acceptance.** C3.3 end to end with fixture AI. Draft median time to graph is under 20 s with realistic fixture latency stubs.
- **If this task overruns,** cut boot reclaim first: recovery then waits for lease expiry, at most about 70 s, and the new attempt still gets its full attempt deadline. Never cut the outbox, fencing, the attempt deadlines or finalisation.

<a id="job-02"></a>
<a id="e4-d3-02"></a>
### JOB-02 · SSE and the event bus (1.5 h)

*Was E4-D3-02 · assignee E4 · due D3*

- **What.** Everything in §3.6 (`last_seq` allocator, subscribe first, then catch-up, heartbeat re-query, terminal status and `done` in one transaction). Also a scripted test job (`kind: 'review'` against a fixture project) that emits 10 events for E2 and for the contract test. Configure Caddy flushing on the preview.
- **Acceptance** (CONTRACTS §10 check 6):
  - reconnecting with `Last-Event-ID: 4` yields events 5–10 exactly once;
  - a terminal commit injected between the catch-up query and the subscription is still delivered, at the latest by the next heartbeat;
  - reconnecting after the final ID closes at once;
  - heartbeats arrive every 15 s through Caddy, and no event arrives late because of buffering.

<a id="job-03"></a>
<a id="e4-d3-03"></a>
### JOB-03 · Tracing, budget ledger, prompt records and `GET /api/budget` (1.5 h)

*Was E4-D3-03 · assignee E4 · due D3*

- **What.** The span writer (open spans inserted synchronously), ledger (job, attempt, task), prompt store and LLM cache port from §3.7. Wire them into E3's `LLMClient` ports and every engine invocation (saves, explicit runs, scenarios, candidates). Add `GET /api/budget` and the `ledger-opening` tool.
- **Tests.**
  - Two concurrent reservations that together exceed the cap: exactly one succeeds (advisory lock).
  - An unknown settlement keeps counting.
  - **Omitted attempt headers** (errata 2026-12-19): a settlement with `attemptedRetries: null` stays `unknown` at its reservation unless the card records `proxyHeaders`.
  - **Serialised key** (errata 2026-12-19): with `gateway_keys.serialised_since` set, a row stores its `key_class` and starting spend; a positive change within the reservation settles it, and a zero change leaves it `unknown`.
  - **Delayed charge:** row A ($0.02 reserved, $0.00 change) stays `unknown`, and row B ($0.08 reserved, $0.01 change) stays `unknown` too because A precedes it unresolved. Committed spend is $0.10, not $0.03. Settling A from authoritative evidence at $0.01 gives $0.09, because B keeps its full reservation; settling B at $0.07 gives $0.08.
  - **Proxy attempts** (errata 2026-12-19): a settlement with `attemptedRetries: 1` stays `unknown` at its reservation with `proxy_call_id` stored; one with more attempts than `maxAttempts` is `exceeded`, counted at its reservation when its cost is unknown, and the next reservation is `blocked` (`E_BOUND_EXCEEDED`).
  - Thresholds give `warn` at 60% and `demo_only` at 85%.
  - On `crest` without an opening row, every reservation is `blocked` with `E_LEDGER_UNRECONCILED`, and running `ledger-opening` twice leaves exactly one opening row.
  - **Crash before flush:** a job killed after its LLM reservation but before any buffered span is flushed still shows the `open` (then `abandoned`) LLM span, its ledger row with job and attempt, and its events. Spend, origin and the final decision remain explainable.
  - A cache entry from project A is invisible to project B.
- **Acceptance.** Every span of a fixture draft job (stages, gates, LLM calls with `origin: 'fixture'` and cost 0, engine runs) is in `trace_spans`. The budget shows zero spend in preview.

<a id="job-04"></a>
<a id="e2-d2-05"></a>
### JOB-04 · SSE client and job state (1.5 h)

*Was E2-D2-05 · assignee E2 · due D2*

- **What.**
  - `jobStream.ts`: EventSource that resumes from the last `id`, backs off 1 → 2 → 4 s (max 10 s), **ignores duplicate `seq`** and stops after `done`.
  - `jobStore.ts`: reduces `JobEvent`s into `{status, stage, progress, origin, llmCostMicroUsd, candidates[], gates[], proposal, result}`.
  - `JobStateChip`: shows queue position or stage, Degraded, Blocked by budget, "Paid AI unavailable (rates unconfirmed)", origin and charge. It has a **Cancel** action (`POST /api/jobs/:id/cancel`): `200` → Cancelled; `202 cancelRequested` → "Cancelling…" until `done {status: "cancelled"}` arrives; `409` → refresh the job.
- **Acceptance.** Against E4's scripted test job:
  - disconnecting after event 4 and reconnecting shows events 5–10 exactly once;
  - reconnecting after the final ID closes at once;
  - the chip ends in the job's final status.

<a id="job-05"></a>
<a id="e4-d4-03"></a>
### JOB-05 · Trace and report read models (0.5 h)

*Split from E4-D4-03 (the rest: [SCN-09](./11-scenarios.md#scn-09), [EDT-09](./04-editor.md#edt-09), [ONB-03](./14-onboarding.md#onb-03), [KNW-09](./06-knowledge.md#knw-09)) · assignee E4 · due D4*

- **What.**
  - **Traces.** `GET /api/traces/:traceId`, with abandoned spans and preview gaps marked, and `GET /api/projects/:id/traces`, aggregated per job: LLM calls, tokens, cost from the **ledger** (`null` if any row is unknown), engine runs, and origin derived from the spans (`mixed` when more than one origin). Also `GET /api/traces/:t/spans/:s/prompt` ([tracing and budget ledger](#tracing-and-budget-ledger), project-restricted).
  - **Reports.** `GET /api/reports/:id`.
- **Tests.**
  - C4.6: the Architect job's trace lists candidate, gate and fixture LLM spans with `origin: 'fixture'` and cost 0.
  - A foreign project's prompt → 404.
- **Acceptance.** C4.6 passes. E2's report and trace views render real data.

<a id="job-06"></a>
<a id="e2-d4-05"></a>
### JOB-06 · Fixture-backed replay picker and basic trace list (0.6 h)

*Split from E2-D4-05 (the rest: [RES-06](./05-results.md#res-06)) · assignee E2 · due D4*

Moved from Day 5 so that the Day 5 morning fits before the 12:30 candidate cutoff (finding 31).

- **Replay picker (presenter).** "Replay recorded run" lists recordings from `core/domain/fixtures/api/recordings.json` today and from `GET /api/recordings` on D5A (label, kind, release, visibility).
  - Choosing one submits the job with `replay: {recordingId}` in the current project, and its panels show **Replayed**.
  - `E_REPLAY_MISMATCH` shows every difference and offers no live fallback. It is a separate, explicit action, never triggered by a cache hit.
- **Basic trace list.** `GET /api/projects/:id/traces` (kind, status, duration, LLM calls, tokens, LLM cost from the ledger, engine runs, origin), with a span list per job from `GET /api/traces/:id`. That is enough for C4.6.
- **Acceptance.** C4.6 opens the Architect job's spans from the list. A fixture replay in preview shows "Replayed" and adds no ledger rows.

<a id="job-07"></a>
<a id="e4-d5a-02"></a>
### JOB-07 · Replay recordings, judge publishing and the replay runner (1.5 h, 11:00–12:30)

*Was E4-D5A-02 · assignee E4 · due D5 12:30*

- **What** ([CONTRACTS.md](../CONTRACTS.md) §3.8, §5.13; [GD-26]).
  - **Routes.** `POST /api/recordings`, `POST /api/recordings/:id/publish` and `GET /api/recordings`, which is scope-filtered: a judge session sees published recordings only.
  - **Recording.** A recording is accepted only from a succeeded **live** job on the release build with all gates passed. `backend/src/modules/jobs/replay.ts` computes the digest of the job's `ReplayDigestInput`: kind and mode, normalised text, base doc hash, surge, ordered options with docs, patches and blocks, the compare target, the pinned move, the space request with its digest and locks, the resolved requirement content, answers, prompt and schema versions, and bundle digests. Run, comparison and project IDs never enter it. It also captures the **evidence pack**: a deep walk of the events and artefacts collects every referenced run (input and hashes), scenario set, search record, proposal, report, message and finding.
  - **Publish** sets `visibility: 'judge'` and `published_at`, and only for a recording of the running image.
  - **Replay runner.** As in §3.5. The ID rewrite is one generic deep walk over every string with a known prefix (`run_`, `scn_`, `scp_`, `cov_`, `crt_`, `prp_`, `rpt_`, `msg_`, `fnd_`), through a map filled while the evidence is stored.
- **Tests** (finding 26).
  - **Fresh judge copy.** In preview, record a **fixture** job in a team project (allowed only when `APP_ENV` is `local` or `preview`, for testing), publish it, and replay it in a **fresh judge sample copy**. Expect `origin: 'replay'`, zero ledger rows and no transport call.
  - **Local links.** Every delta link resolves to both runs **in the judge project**. For an Architect recording, the certificate resolves through `GET /api/search/certificates/:id` there too.
  - **Mismatches.** An edited requirement and changed compare options (another order or another document) each end `E_REPLAY_MISMATCH` naming the field, with no live call and nothing stored.
  - **Visibility and release.** An unpublished recording is invisible to a judge session (`404`). A recording from another release image fails with `E_REPLAY_MISMATCH` and cannot be published.
- **Acceptance.** E2's replay picker works against the real routes by 12:30, and the routes are in the `rc-1` candidate commit.

<a id="job-08"></a>
<a id="e2-d5a-02"></a>
### JOB-08 · Trace timeline, prompt inspector and the live replay picker (0.75 h)

*Split from E2-D5A-02 · assignee E2 · due D5 12:30*

The basic trace list, the fixture-backed replay picker and the reference page landed on D4 ([JOB-06](#job-06) and [RES-06](./05-results.md#res-06)); this task finishes them before the 12:30 candidate cutoff.

- **Trace timeline (basic, P0).** `GET /api/traces/:id` as simple time bars, with abandoned spans marked and gaps shown ("12 preview evaluations not recorded"). LLM calls show model, tokens, charge and origin, alongside the Architect decisions and the prompt version and hash. Polish ("Why this recommendation" chain, cost by model) is P1.
- **Prompt inspector** (project members only): `GET /api/traces/:t/spans/:s/prompt`, showing the redacted messages, retrieval manifest and expiry.
- **Live replay picker.** Switch the D4 picker from fixtures to `GET /api/recordings`: a judge session sees only **published** recordings and replays them into its own project, such as a fresh sample copy (finding 26). The team view shows each recording's visibility and a "Publish for judges" action with a confirmation.
- **Acceptance.**
  - The trace of an Architect run shows every candidate decision and the summed actual LLM spend (fixture: zero, labelled Simulated).
  - A published fixture recording replays in a fresh judge sample copy with "Replayed", and its links open that project's own runs.
