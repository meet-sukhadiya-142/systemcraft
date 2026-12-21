# 16 · Administration and configuration (ADM)

> **Module guide** · owner **E4**; **E2** builds the screens, **E3** the model routing and **E1** the usage metering · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Lets SystemCraft be run and tuned without code changes. It covers platform and workspace settings with safe bounds, feature availability, model routing, usage limits and metering. It also adds the platform administrator, who manages workspaces without seeing their content.

## 1. Scope

| | |
|---|---|
| **Owns** | The settings store and resolver (`req.ctx.config`); the platform administrator role and its bootstrap command; the workspace lifecycle (create for an owner, suspend, reactivate, delete, purge); feature flags; model routing in settings; usage counters and limit checks; the admin console; the workspace policies and usage panels |
| **Paths** | `backend/src/modules/admin/**` (settings resolver, admin routes, lifecycle, purge, usage), `database/src/schema/admin.ts`, `core/domain/src/schemas/settings.ts` (through contract PRs), `tools/admin/` (`pnpm admin:grant`), `frontend/src/features/admin/**` |
| **Not here** | Sign-in, sessions, memberships and invitations ([Identity](./07-identity.md)); recovery and profiles ([Accounts](./17-accounts.md)); queue fairness and provider limits, which read these settings ([Operations](./18-operations.md)) |
| **Design authority** | D-35, D-37 and D-41 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §3](../../PLATFORM-ARCHITECTURE.md#3-authentication-and-authorisation), [§4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy) and [§13](../../PLATFORM-ARCHITECTURE.md#13-configuration); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `req.ctx.config`: effective settings, resolved once per request. `resolveConfig(workspaceId)` for jobs, whose values are pinned when the job is created | CONTRACTS §12.3 | Every server module |
| `features.enabled(ctx, name)` and the `E_FEATURE_DISABLED` guard, for M1 capabilities only | CONTRACTS §12.6 | Requirements, Approaches, Community, Accounts |
| `usage.check(ctx, metric, n)` and `usage.add(tx, workspaceId, metric, n)` | CONTRACTS §12.3 | Editor (projects), Identity (members), Jobs, Approaches, Community, ledger settlement |
| The `requirePlatformAdmin` guard and the audit helper | CONTRACTS §12.5 | [Operations](./18-operations.md) (job monitor), [Community](./21-community.md) (moderation) |
| Admin and workspace settings routes | CONTRACTS §12.5 | The admin console and the workspace settings screen |
| `ai.routes` in settings | [PLATFORM §13.3](../../PLATFORM-ARCHITECTURE.md#133-feature-availability-ai-providers-and-models) | [LLM](./09-llm.md): replaces `MODEL_ROUTES` |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Request context, workspaces, memberships, `audit_events` | [Identity](./07-identity.md) | CONTRACTS §11 | M1 starts once Identity is on `main` (entry criteria) |
| The system queue for `tenant_purge` | [Jobs](./08-jobs.md) | CONTRACTS §12.6 | A synchronous purge function in tests |
| The rates card and the gateway's model list | [LLM](./09-llm.md) | CONTRACTS `RatesCard` | The committed `rates.json` |

## 3. Working independently

- **ADM-02 lands first, with code defaults only.** Every module can then read `req.ctx.config` and gets today's values, so nothing waits for the admin screens.
- **Each consumer adds its own keys to the settings schema in its own contract PR.** The PR carries the schema, the default and the bounds, and this module's owner reviews it.
- **Screens are built against the fixtures from [ADM-01](#adm-01).** These are `core/domain/fixtures/api/settings.*.json`, `usage.*.json` and `admin-workspaces.*.json`.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [ADM-01](#adm-01) | Contracts: settings, platform role, usage and admin routes | E4 | 1 h | M1 | proposed (M1) | — |
| [ADM-02](#adm-02) | Settings store and resolver | E4 | 2.5 h | M1 | proposed (M1) | — |
| [ADM-03](#adm-03) | Platform administrator role and bootstrap | E4 | 1.5 h | M1 | proposed (M1) | — |
| [ADM-04](#adm-04) | Workspace lifecycle: create for an owner, suspend, delete and purge | E4 | 2.5 h | M1 | proposed (M1) | — |
| [ADM-05](#adm-05) | Feature availability and model routing in settings | E3 | 2 h | M1 | proposed (M1) | — |
| [ADM-06](#adm-06) | Usage metering and limits | E1 | 2.5 h | M1 | proposed (M1) | — |
| [ADM-07](#adm-07) | Admin console and workspace settings screens | E2 | 3 h | M1 | proposed (M1) | — |
| [ADM-08](#adm-08) | Settings history view and time-limited support access | E4 | 3 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **Resolver properties.** An effective value always lies within the code bounds. A workspace value can never exceed a platform cap. An unknown key is rejected.
- **Isolation (M-01).** Admin routes return metadata only. A platform administrator who is not a member gets `404` on project routes. Workspace settings and usage rows are under RLS.
- **Lifecycle.** Suspending removes the workspace from sessions and closes its live rooms. Deleting unpublishes its posts. The purge removes every row of that workspace and nothing else (row counts per table before and after).
- **Scenarios.** The CFG and MTN groups in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="administration-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Settings registry | One Zod schema per key in `core/domain` with its code default, code bounds, tier (platform or workspace) and whether a workspace may override it |
| Resolver | `effective = clamp(workspace ?? platform ?? default, bounds)`, once per request onto `req.ctx.config`. Cached in process for up to 30 s; invalidated by `NOTIFY settings_changed` |
| Admin routes | `/api/admin/*`, behind `requirePlatformAdmin`. They read only the metadata views (`admin_workspace_summary`, `admin_user_summary`, `admin_job_summary`), which have no content columns, and write only through named lifecycle functions |
| Lifecycle service | Create for an owner (owner invitation), suspend, reactivate, schedule deletion, restore within the grace period. Suspension cancels queued and running jobs; every job write checks that the workspace is `active`. The `tenant_purge` system job locks the workspace row (restore takes the same lock), sets `purge_started_at`, deletes in dependency order (clearing `jobs.proposal_id` first) and leaves a `purged` tombstone row for the ledger, usage and audit |
| Usage service | `usage_counters` rows, updated in the same transaction as the counted event. Checks run before work starts (warn at 80%, refuse at 100%) |
| Bootstrap command | `pnpm admin:grant --email <address>`: an operator with database access grants the first platform administrator. Audited |
| Screens | Admin console (`/admin`): workspaces, users, settings, audit, jobs, moderation. Workspace settings: policies, feature opt-outs, usage |

**Data.**

- `platform_settings` holds one row per key.
- `workspace_settings` holds the settings and the quota overrides. Only platform administrators write the overrides.
- `usage_counters` is keyed by workspace, metric and day.
- `workspaces` gains `status`, `status_reason`, `status_changed_at`, `purge_after` and `purge_started_at`, and `users` gains `platform_role`.
- The DDL is in [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** Workspace settings and usage, and every platform administration route: [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes).

**Access and tenant isolation.**

- **Workspace settings.** Owners and admins write them; every member can read them.
- **Admin routes.** They need `platform_role = 'admin'` and never return project content. A platform administrator gets content only as an invited member.
- **No system mode for admin reads.** Admin routes use the metadata views; `withSystem` stays reserved for the dispatcher, sweeper, boot reclaim and the purge job (A§7.9).

**Configuration.** This module defines the configuration model itself ([PLATFORM §13](../../PLATFORM-ARCHITECTURE.md#13-configuration)). Its own keys are `features.*`, `ai.*`, `usage.*`, `retention.*` and the workspace policies.

**Errors and failure handling.**

- `422 E_SETTING_INVALID` for an unknown key, a wrong type or a value out of bounds. The response names the key and the bounds.
- `409 E_LAST_PLATFORM_ADMIN`.
- `403 E_WORKSPACE_SUSPENDED` on a suspended workspace's routes.
- `429 E_USAGE_LIMIT` with the metric and its reset time.
- If the settings table is unreachable, the resolver serves its last cached values for up to 5 minutes and logs a warning. With no cache it uses the code defaults.

**Done when.**

- Every module reads its limits through the resolver.
- A platform administrator can manage workspaces and settings without database access.
- Every change is audited with old and new values.

## 7. Slice specifications

<a id="adm-01"></a>
### ADM-01 · Contracts: settings, platform role, usage and admin routes (1 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.** One contract PR in `core/domain` with fixtures:
  - the settings registry types and the first keys (the catalogue in [PLATFORM §13.4](../../PLATFORM-ARCHITECTURE.md#134-settings-catalogue));
  - `PlatformRole`, `WorkspaceStatus`, `UsageMetric` and `UsageLine`;
  - the admin and workspace-settings route schemas.
- **Tests.** Every key's default lies within its bounds. The fixtures parse.
- **Acceptance.** Merged with fixtures that cover every route in CONTRACTS §12.5 owned by this module.

<a id="adm-02"></a>
### ADM-02 · Settings store and resolver (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: `platform_settings` and `workspace_settings`, with RLS on the second.
  - The resolver: precedence, clamping, 30 s cache and `NOTIFY` invalidation.
  - `req.ctx.config` in the request pipeline, and `resolveConfig(workspaceId)` for job creation (values pinned in the job input).
- **Tests.**
  - Resolution properties: never outside the code bounds; a workspace cannot raise a platform cap.
  - A changed value is visible within 30 s, and sooner after `NOTIFY`.
  - A running job keeps its pinned values.
- **Acceptance.** With empty tables every module behaves exactly as before M1.

<a id="adm-03"></a>
### ADM-03 · Platform administrator role and bootstrap (1.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: `users.platform_role`.
  - The `requirePlatformAdmin` guard.
  - `pnpm admin:grant --email` and `admin:revoke`, run by an operator.
  - `PUT /api/admin/users/:id/platform-role`, refusing to remove the last administrator.
  - An audit event for every grant and revocation. Admin reads go through the metadata views, never system mode, and appear in the request log.
- **Tests.**
  - A non-admin gets `403` on every `/api/admin/*` route.
  - An administrator who is not a member gets `404` on a project route.
  - The last administrator cannot be removed.
- **Acceptance.** The first administrator is created without editing the database by hand.

<a id="adm-04"></a>
### ADM-04 · Workspace lifecycle: create for an owner, suspend, delete and purge (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Workspace lifecycle routes: create for a named owner, which returns an owner invitation; suspend and reactivate with a reason; delete; restore within the grace period.
  - Effects of suspension: its sessions lose the workspace; its live rooms and streams close; queued jobs are cancelled; running jobs stop at their next step, because every job write checks that the workspace is `active`.
  - Effects of deletion: status `deleting`, the suspension effects, posts unpublished, `purge_after = now + retention.deletedWorkspaceDays`.
  - The `tenant_purge` system job:
    - takes the workspace row lock that restore also takes, and sets `purge_started_at`;
    - deletes rows table by table in dependency order, clearing `jobs.proposal_id` before deleting proposals, idempotently;
    - keeps only the row, as a `purged` tombstone (name cleared), and `budget_ledger`, `usage_counters` and `audit_events`, which keep their references;
    - writes an audit summary.
- **Tests.**
  - Purge row counts: the deleted workspace's rows go to zero in every table except the tombstone, `budget_ledger`, `usage_counters` and `audit_events`, which keep theirs; every other workspace's rows are unchanged.
  - Restore racing the purge: exactly one wins; restoring after `purge_started_at` → `409`.
  - A running job of a suspended workspace cannot commit its next write.
  - A suspended workspace's routes → `403 E_WORKSPACE_SUSPENDED`.
- **Acceptance.** The MTN lifecycle scenarios pass on the staging stack.

<a id="adm-05"></a>
### ADM-05 · Feature availability and model routing in settings (2 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Feature flags for M1 capabilities only (approaches, discussions, approvals, community, password recovery): a platform kill switch and a workspace opt-out. The guard returns `404 E_FEATURE_DISABLED`, and `/api/me` lists the enabled features so the screens hide the others. Decided features (live collaboration, the AI features) are not switchable.
  - Model routing: `ai.routes` replaces `MODEL_ROUTES`. Writes are validated against the gateway's model list and the rates card.
  - On first start, the current `MODEL_ROUTES` value seeds the setting.
- **Tests.**
  - A disabled feature's routes and screens disappear.
  - A route to an unlisted or unrated model is refused with `422 E_SETTING_INVALID`.
  - A route change applies to the next job, never to a running one.
- **Acceptance.** Fixture-mode behaviour is unchanged.

<a id="adm-06"></a>
### ADM-06 · Usage metering and limits (2.5 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - Migration: `usage_counters`, with RLS.
  - `usage.add` inside the transactions that create projects, memberships, AI jobs, approach sets and posts, and inside ledger settlement (`llm_cost_micro_usd`).
  - `usage.check` before work starts: warn at 80% in the response metadata; refuse at 100% with `429 E_USAGE_LIMIT`.
  - `GET /api/workspaces/:id/usage`.
- **Tests.**
  - Counters equal the number of events, even when requests race.
  - The limit is enforced at exactly 100%.
  - A day boundary resets daily metrics; totals do not reset.
- **Acceptance.** One workspace hitting a limit never affects another workspace.

<a id="adm-07"></a>
### ADM-07 · Admin console and workspace settings screens (3 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.** Screens, built against the ADM-01 fixtures.
  - The admin console (`/admin`): workspaces with search, status and usage; create, suspend, delete and restore; quota overrides; users and platform role; settings with bounds and a reason field; audit log; links to the job monitor ([OPS-04](./18-operations.md#ops-04)) and to moderation ([CMY-04](./21-community.md#cmy-04)).
  - The workspace settings page: policies (approvers, viewers commenting, community publishing), opt-outs for M1 features, and usage against limits. Who may invite stays as decided in D-31.
- **Tests.**
  - End to end: an administrator suspends a workspace, and its member sees the suspended message.
  - An owner changes the approver roles.
  - Every control works with the keyboard alone; values outside the bounds show inline errors.
- **Acceptance.** No admin task in [PLATFORM §4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy) or [§13](../../PLATFORM-ARCHITECTURE.md#13-configuration) needs the database.

<a id="adm-08"></a>
### ADM-08 · Settings history view and time-limited support access (later, about 3 h)

*Later (M2+), not scheduled · assignee E4*

- A history view for each setting, with one-click re-apply of an earlier value.
- Support access: a time-limited membership that a workspace owner grants to a platform administrator, audited and visible to every member.
