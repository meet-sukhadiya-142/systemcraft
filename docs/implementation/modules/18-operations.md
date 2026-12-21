# 18 · Scale and operations (OPS)

> **Module guide** · owner **E4**; **E3** builds the provider limiter and scanning, **E1** the load tests · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Keeps SystemCraft responsive when many people use it at once, and keeps it recoverable when something fails. It adds a separate worker role, fair dispatch between workspaces, admission control, a provider limiter shared across processes, metrics, load tests, backups and safe migrations. The modular monolith and the PostgreSQL queue stay; no new infrastructure is added (D-42).

## 1. Scope

| | |
|---|---|
| **Owns** | The `ROLE=worker` deployment, job classes and graceful shutdown; fair dispatch and admission control; the provider limiter and circuit breaker; Prometheus metrics, the admin job monitor and alerts; the load-test suite and capacity report; backups, the restore drill and migration checks; dependency and image scanning |
| **Paths** | `apps/server/src/ops/**` (metrics, heartbeats, job monitor routes), the dispatcher in `apps/server/src/jobs/dispatch/` (with [Jobs](./08-jobs.md)), the limiter in `packages/llm/src/limiter/` (with [LLM](./09-llm.md)), `tools/load/**`, `infra/backup/**`, CI scanning jobs |
| **Not here** | Job semantics, leases and events ([Jobs](./08-jobs.md)); the LLM client itself ([LLM](./09-llm.md)); the settings that hold every limit ([Administration](./16-administration.md)) |
| **Design authority** | D-42 and D-43 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §12](../../PLATFORM-ARCHITECTURE.md#12-background-jobs-and-burst-handling), [§17](../../PLATFORM-ARCHITECTURE.md#17-deployment-scaling-and-capacity) and [§18](../../PLATFORM-ARCHITECTURE.md#18-production-readiness) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `admit(ctx, kind)`: admission control before a job is created (`429 E_QUEUE_FULL`, `503 E_BUSY`) | CONTRACTS §12.6 | [Jobs](./08-jobs.md), [Approaches](./20-approaches.md) and every AI job route |
| Fair dispatch: the next job by class, then by the workspace with the fewest running jobs, then by age. Queue events carry position and ETA | CONTRACTS §12.3 | [Jobs](./08-jobs.md); the job progress screens |
| `limiter.acquire(provider, model)`: shared concurrency and requests per minute, pausing on `Retry-After`; the circuit breaker state | PLATFORM §12.6 | [LLM](./09-llm.md) transports |
| `/metrics` (internal), `GET /api/admin/jobs`, `GET /api/admin/workers` | CONTRACTS §12.5 | Operators, the admin console |
| The load-test suite and capacity report against M-01–M-10 | [PLATFORM §17.4](../../PLATFORM-ARCHITECTURE.md#174-m1-targets) | The M1 release decision |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| The `jobs` outbox, leases and events | [Jobs](./08-jobs.md) | A§7.4, GD-17 | M1 entry criteria |
| `limits.*` and `jobs.*` settings | [Administration](./16-administration.md) | PLATFORM §13.4 | The code defaults of ADM-02 |
| `jobs.workspace_id` | [Identity](./07-identity.md) and [Jobs](./08-jobs.md) | CONTRACTS §12.4 | Joined through the project until the column lands |

## 3. Working independently

- **Each mechanism ships behind its limit setting.** Admission, fair dispatch and the limiter each start with values that reproduce today's behaviour, so they can merge before the load tests tune them.
- **The load tests use the fixture transport, with injected latency and synthetic `429`s.** They spend nothing and need no gateway.
- **Scanning and backups are CI and infrastructure work.** They change no product behaviour.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [OPS-01](#ops-01) | Worker role, job classes and graceful shutdown | E4 | 2 h | M1 | proposed (M1) | — |
| [OPS-02](#ops-02) | Fair dispatch and admission control | E4 | 2.5 h | M1 | proposed (M1) | — |
| [OPS-03](#ops-03) | Shared provider limiter and circuit breaker | E3 | 2 h | M1 | proposed (M1) | — |
| [OPS-04](#ops-04) | Metrics, job monitor and alerts | E4 | 2.5 h | M1 | proposed (M1) | — |
| [OPS-05](#ops-05) | Load-test suite and capacity report | E1 | 3 h | M1 | proposed (M1) | — |
| [OPS-06](#ops-06) | Backups, restore drill and migration safety | E4 | 2 h | M1 | proposed (M1) | — |
| [OPS-07](#ops-07) | Dependency and image scanning | E3 | 1 h | M1 | proposed (M1) | — |
| [OPS-08](#ops-08) | A second API process and a connection pooler | E4 | 3 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **Owns M-02–M-07 and M-09–M-10** ([PLATFORM §17.4](../../PLATFORM-ARCHITECTURE.md#174-m1-targets)). M-01 is shared with [Identity](./07-identity.md). M-08 is shared with [Collaboration](./12-collaboration.md).
- **Dispatcher property tests.** No workspace starves; batch never takes the last slot while interactive jobs wait; and a job is handed out once, even when workers race.
- **Scenarios.** The LOAD and PRD groups in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="operations-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Worker role | `ROLE=worker` runs the dispatcher, the job handlers and the system queues; `ROLE=api` serves HTTP and WebSocket; `ROLE=all` runs both. A heartbeat row every 15 s; a heartbeat older than 45 s marks the worker missing. A worker serves only `/healthz` and `/readyz`, on the internal network. On SIGTERM: stop claiming, finish or checkpoint within 30 s, release leases |
| Job classes | `interactive` (draft, advise, report, architect, alternatives, approaches), `follow-up` (review), `batch` (purges and maintenance). Each class has its own per-process concurrency |
| Admission control | In the same transaction as the job insert, under advisory locks per user and per workspace: active jobs per user (`jobs.created_by`) and per workspace, rate limits, usage, the platform-wide queue cap, and the estimated start against `limits.maxQueueWaitSec` ([PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)) |
| Fair dispatcher | Hands work to pg-boss only while each class's **in-flight** count (handed off but unclaimed, plus running) is below that class's capacity. It selects by class, then the workspace with the fewest in-flight jobs, then the oldest; jobs with a future `not_before` are skipped (index `jobs_dispatch`). Emits `queue` events with position and ETA |
| Provider limiter | Key-wide rows (model `*`) first, then the model's own rows: slot rows claimed with `SKIP LOCKED` and a lease for concurrency, and a token-bucket row for requests per minute. A provider `429` pauses the model, or the key, until `Retry-After`. The job is deferred: `Running → Queued` with `not_before`, lease released, checkpoints kept, no attempt consumed, at most 10 minutes in total (`deferred_ms`), then `E_GATEWAY_UNAVAILABLE`. The circuit opens after 5 consecutive failures, for 60 s |
| Metrics and monitor | `/metrics` on the internal network only. Request rates and latency by route; job queue depth, age and duration by kind and class; limiter waits; circuit state; live-room counts; database pool use. The admin job monitor lists stuck, failed and long-queued jobs and live workers |
| Load tests | k6 scripts (an external tool, not a dependency), scripted Yjs clients, the fixture-latency transport mode; staging seeded with 50 synthetic workspaces |
| Backups and migrations | Nightly encrypted `pg_dump`, copied off the host and kept 14 days; a monthly restore drill script that reports its timings; a CI check that flags destructive SQL (`DROP`, `ALTER … TYPE`, `SET NOT NULL` without a default) unless it is labelled as a contract step |
| Scanning | Automated dependency update PRs, image scanning in CI, high and critical findings block release tags (M-10) |

**Data.** `jobs.workspace_id` and `jobs.retry_of`, the `jobs_dispatch` index, `worker_heartbeats`, `provider_slots` and `provider_buckets`. The last three are operational state outside RLS; they hold no tenant content. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** `GET /api/admin/jobs` and `GET /api/admin/workers` ([CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes)); `/metrics` is internal only.

**Access and tenant isolation.**

- Queue fairness and limits are keyed by workspace.
- Queue positions shown to a user count jobs ahead of theirs without revealing other workspaces' jobs.
- Metrics carry no workspace names or content: workspace IDs appear only in admin views.

**Configuration.**

- Settings: `limits.*` and `jobs.<kind>.maxDurationSec`.
- Environment: `ROLE` and `WORKER_CONCURRENCY` (proposed).

**Errors and failure handling.**

- Shedding: `429 E_QUEUE_FULL` and `503 E_BUSY`, each with `Retry-After`.
- Lost workers recover through lease expiry and boot reclaim.
- During a provider outage, jobs show as deferred ("waiting for the AI provider") and fail with `E_GATEWAY_UNAVAILABLE` after 10 minutes in total.
- A poison job stops at its attempt limit and appears in the monitor.

**Done when.** M-02–M-07, M-09 and M-10 are met at 1.5× the assumed peak on the staging stack. The capacity report is recorded in `evidence/`.

## 7. Slice specifications

<a id="ops-01"></a>
### OPS-01 · Worker role, job classes and graceful shutdown (2 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - `ROLE=worker` and `ROLE=api` in the image and in Compose.
  - Job classes, with per-class concurrency (`WORKER_CONCURRENCY` multiplier).
  - Worker heartbeats, and the readiness check for `ROLE=worker`.
  - Graceful shutdown: stop claiming, checkpoint within 30 s, release leases.
- **Tests.**
  - API and worker processes share one database and the job completes.
  - SIGTERM during a job leaves it resumable, not failed.
  - `/readyz` fails when the heartbeat is older than 45 s.
- **Acceptance.** Searches on the worker no longer affect API latency (measured in OPS-05).

<a id="ops-02"></a>
### OPS-02 · Fair dispatch and admission control (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - `admit(ctx, kind)` with the limits of [PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure), in the insert's transaction under per-user and per-workspace advisory locks, including the estimated-wait refusal (`limits.maxQueueWaitSec`).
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
- **Acceptance.** M-04 and M-05 pass in OPS-05.

<a id="ops-03"></a>
### OPS-03 · Shared provider limiter and circuit breaker (2 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - The limiter tables and `limiter.acquire` / `release` around every gateway attempt, inside `packages/llm`: key-wide limits first, then per-model limits.
  - Provider `429` and `Retry-After` handling: defer the job (`Running → Queued` with `not_before`, lease released, checkpoints kept, no attempt consumed), counting `deferred_ms` up to 10 minutes, then `E_GATEWAY_UNAVAILABLE`.
  - The circuit breaker, with its state in metrics and the admin monitor.
- **Tests.**
  - Two processes never exceed the shared concurrency, even when they call different models on the same key.
  - A deferred job resumes from its checkpoint and keeps its attempt count.
  - A synthetic `429` storm fails no job whose deferrals stay within the 10-minute cap, and a deferral consumes no attempt (M-07).
  - The circuit opens and closes as specified.
- **Acceptance.** Gateway calls stay within the configured limits whatever the number of workers.

<a id="ops-04"></a>
### OPS-04 · Metrics, job monitor and alerts (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - The Prometheus `/metrics` endpoint, planned as P1 in A§12.4, on the internal network only.
  - Dashboards for API, jobs, provider and collaboration.
  - Alerts: error rate above 5% for 5 minutes; oldest interactive job queued over 5 minutes; circuit open over 10 minutes; a worker heartbeat missing; backup failed.
  - `GET /api/admin/jobs` and `/workers` with the admin monitor view.
- **Tests.** The metric names and labels carry no workspace content. Each alert fires in a staged failure.
- **Acceptance.** An operator can see queue health without database access.

<a id="ops-05"></a>
### OPS-05 · Load-test suite and capacity report (3 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - k6 scripts for the phases in [PLATFORM §17.5](../../PLATFORM-ARCHITECTURE.md#175-load-testing-strategy).
  - A fixture transport mode with injected latency and synthetic `429`s.
  - Scripted Yjs clients for the collaboration phase.
  - A staging seed of 50 synthetic workspaces.
  - A capacity report template recording M-01–M-10 results.
- **Tests.** The suite runs end to end against a local `ROLE=api` plus `ROLE=worker` stack.
- **Acceptance.** The report states, for each target, whether it was met at 1.5× the assumed peak. Unrun targets are marked as not run.

<a id="ops-06"></a>
### OPS-06 · Backups, restore drill and migration safety (2 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - The nightly encrypted dump, copied off the host and kept 14 days.
  - `infra/backup/restore-drill.sh` restores into a scratch database and reports its timings (M-09).
  - The expand-then-contract rule in REPO standards, and a CI check that flags destructive SQL in migrations.
  - A rollback runbook: redeploy the previous image tag.
- **Tests.** A drill restores the staging database within the target. The CI check flags a sample destructive migration.
- **Acceptance.** A deploy can be rolled back by tag without a database restore.

<a id="ops-07"></a>
### OPS-07 · Dependency and image scanning (1 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Automated dependency update PRs (Renovate or Dependabot, one tool), grouped weekly.
  - Image scanning in CI.
  - Release tags blocked on high or critical findings in production dependencies or the image (M-10).
  - Secret scanning and push protection confirmed on the repository.
- **Tests.** A known-vulnerable test package fails the scan in a scratch branch.
- **Acceptance.** M-10 is a required check on release tags.

<a id="ops-08"></a>
### OPS-08 · A second API process and a connection pooler (later, about 3 h)

*Later (M2+), not scheduled · assignee E4*

- A second API process: enable the collaboration relay (COL-08), then Caddy load balancing across API processes.
- PgBouncer in transaction mode once there are more than about six processes. `LISTEN` and pg-boss keep direct connections.
