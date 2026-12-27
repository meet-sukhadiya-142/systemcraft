# 07 · Settings and administration (ADM)

> **In one line:** lets SystemCraft be run and tuned without code changes. One settings resolver turns code defaults, environment defaults, platform settings and workspace settings into one bounded, audited set of values per request. On top of it sit feature availability, model routing, usage limits and metering, and the platform administrator, who manages workspaces without seeing their content.
>
> Area: Platform · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** the settings registry and resolver (ADM-01, ADM-02) are built; the administration slices (ADM-03 to ADM-08) are not, except the owner's delete of [ADM-04](#adm-04), built early under D-51 (status `deleting`, the default workspace protected; no purge job, restore or suspension yet). See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

Every module has tunable values: limits, timeouts, budgets, model routes, feature switches, team policies. If each module reads them its own way, operators need code changes and tenants get no say. This module is where runtime configurability lives (UR-3): one registry of typed keys with defaults and bounds, one resolver every module reads, and screens for platform administrators and workspace owners. It also defines how deployment configuration (environment variables) and runtime settings relate, so there is never doubt about where a value lives. It serves the architecture score (15%: a configurable, operable platform) and keeps the brief's rule intact: no setting can change a number the engine produces.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The configuration model: code constants, environment, platform settings, workspace settings, and how they combine | Validating environment variables at start-up and the env file layout ([01 Platform and operations](./01-platform-and-operations.md)) |
| The settings registry, store and resolver (`req.ctx.config`, `resolveConfig`) | Sign-in, sessions, memberships and invitations ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md)) |
| Feature availability (`features.*`) and its guard | Recovery and profiles ([06](./06-accounts-workspaces-and-access.md), ACC slices) |
| Model routing in settings (`ai.routes`), bounded by the provider's model list and the rates card | The LLM client, `LLM_*` variables, the rates card and workspace provider keys ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)) |
| Usage counters and limit checks (`usage.*`) | Queue fairness and provider limits, which read these settings ([01 Platform and operations](./01-platform-and-operations.md), OPS slices) |
| The platform administrator role, its bootstrap command and guard | Moderation itself ([17 Community sharing](./17-community-sharing.md)); the job monitor ([OPS-04](./01-platform-and-operations.md#ops-04)) |
| The workspace lifecycle: create for an owner, suspend, reactivate, delete, restore, purge | |
| The admin console and the workspace policies and usage panels | |
| *Later:* settings history view and time-limited support access | |

**Code this module owns.** `backend/src/modules/admin/**` (settings resolver, admin routes, lifecycle, purge, usage), `database/src/schema/admin.ts`, `core/domain/src/schemas/settings.ts` (through contract pull requests), `tools/admin/` (`pnpm admin:grant`), `frontend/src/features/admin/**`.

**Design authority.** D-35, D-37 and D-41 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §3](../../PLATFORM-ARCHITECTURE.md#3-authentication-and-authorisation), [§4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy) and [§13](../../PLATFORM-ARCHITECTURE.md#13-configuration); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1); user-approved requirements UR-1 and UR-3.

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| ADM-FR-01 | Keep one registry of every tunable key: a Zod schema, a code default, code bounds, a tier (platform or workspace), whether a workspace may override it, and an optional environment default | Should | UR-3, PLATFORM §13.2 |
| ADM-FR-02 | Resolve effective values once per request onto `req.ctx.config` as `clamp(workspace ?? platform ?? environment default ?? code default, bounds)`, and pin them into each job at creation | Should | PLATFORM §13.2, UR-1 |
| ADM-FR-03 | Behave exactly as the code and environment defaults when the settings tables are empty | Should | PLATFORM §13.2, CFG-01 |
| ADM-FR-04 | Reject an unknown key, a wrong type, a value out of bounds or a key of the wrong tier with `422 E_SETTING_INVALID`, naming the key and its bounds | Should | PLATFORM §13.2 |
| ADM-FR-05 | Never let a workspace raise a limit: workspace keys that affect cost are bounded by the platform's, and quotas change only through a platform administrator's override | Should | PLATFORM §13.2 |
| ADM-FR-06 | Apply a changed value within 30 s, sooner after `NOTIFY`, without a restart; never change a running job's pinned values | Should | PLATFORM §13.2 |
| ADM-FR-07 | Audit every change with old and new values, actor and reason; rollback is re-applying an earlier value | Should | PLATFORM §13.2 |
| ADM-FR-08 | Keep secrets, URLs and host mappings out of settings; they are environment variables only | Must | UR-3, PLATFORM §13.1 |
| ADM-FR-09 | Offer feature flags only for capabilities new in the extended release (approaches, discussions, approvals, community, password recovery, provider keys): a platform kill switch and a workspace opt-out; disabled routes return `404 E_FEATURE_DISABLED` and `/api/me` lists the enabled features | Later | PLATFORM §13.3 |
| ADM-FR-10 | Route each AI task profile to a primary and fallback model: `LLM_MODEL_ROUTES` is the default; the platform setting `ai.routes` may override it, only to models in the provider's model list with a confirmed rate in the rates card; a change applies to the next job | Later | UR-1, PLATFORM §13.3 |
| ADM-FR-11 | Count usage per workspace, metric and day in the same transaction as the counted event; warn at 80% and refuse at 100% with `429 E_USAGE_LIMIT` before work starts | Later | PLATFORM §13.4 |
| ADM-FR-12 | Provide a platform administrator role, granted first by an operator command and then only by another administrator, never removable from the last holder | Later | D-35 |
| ADM-FR-13 | Give platform administrators workspace metadata only, through views with no content columns; a non-member administrator gets `404` on project routes | Later | D-35, PLATFORM §3.5 |
| ADM-FR-14 | Manage the workspace lifecycle: create for a named owner (owner invitation), suspend and reactivate with a reason, delete, restore within the grace period, and purge after it | Later | PLATFORM §4.1 |
| ADM-FR-15 | Provide an admin console and a workspace settings page (policies, feature opt-outs, usage) so no administration task needs database access | Later | PLATFORM §4, §13 |
| ADM-FR-16 | Show each setting's history with one-click re-apply, and let an owner grant a platform administrator time-limited, audited support access | Later | PLATFORM §3.1 (M2+) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| ADM-NFR-01 | Resolver safety | An effective value always lies within the code bounds; a workspace value never exceeds a platform cap (property tests) |
| ADM-NFR-02 | Propagation | A change is visible within 30 s, sooner after `NOTIFY settings_changed` |
| ADM-NFR-03 | Availability | If the settings table is unreachable, serve the last cached values for up to 5 minutes and log a warning; with no cache, use the code and environment defaults |
| ADM-NFR-04 | Isolation (hard) | M-01: admin routes return metadata only; `workspace_settings` and `usage_counters` are under RLS (row-level security) and in the isolation suite |
| ADM-NFR-05 | Purge correctness | The purge removes every row of that workspace except the tombstone, `budget_ledger`, `usage_counters` and `audit_events`, and nothing of any other workspace (row counts per table before and after) |
| ADM-NFR-06 | Metering accuracy | Counters equal the number of events, even when requests race; limits are enforced at exactly 100% |
| ADM-NFR-07 | Engine integrity | No setting changes a number the engine produces |
| ADM-NFR-08 | Audit | Every change, grant, revocation and lifecycle action is audited with actor, target, before and after |
| ADM-NFR-09 | Accessibility | Every admin and settings control works with the keyboard alone; out-of-bounds values show inline errors |

### 1.5 Configuration

The full catalogue of every key, its owner and its bounds is [§2.4](#24-settings-catalogue). This table lists the keys this module itself reads or defines, and its own constants.

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `LLM_MODEL_ROUTES` | Env var (owned by [09](./09-ai-gateway-and-providers.md)) | none (absent on `local` and `preview`, which use fixtures) | JSON override (`EffortRoutesOverride`): flat profile keys (`fast`, `design`, `explain`, `critic`) → a route, overriding `medium`; effort keys (`low`, `medium`, `high`, `advanced`) → a partial profile map for that effort | The environment default of `ai.routes` |
| `ai.routes` | Platform setting | The value of `LLM_MODEL_ROUTES` | Models in the provider's `GET /v1/models` list with a confirmed rate in the rates card; `fallback` may be null | Model per effort and task profile, for the next job |
| `ai.effort` | Workspace setting | `medium` | `low`, `medium`, `high`, `advanced` | Workspace default AI effort; the Assistant's selector and the workspace settings page use it (D-48) |
| `ai.maxEffort` | Platform setting | `high` on `APP_ENV=crest`, `advanced` elsewhere | `low`, `medium`, `high`, `advanced` | Ceiling; options above it are disabled for users and requests are clamped (D-48) |
| `ai.approaches.max` | Platform setting | 3 | 1–3 | Approaches per set (a hard safety cap of 3) |
| `ai.dailyCostCapMicroUsd` | Platform setting | Set by the operator | ≥ 0 | Platform-wide daily LLM spend cap; 0 stops paid calls |
| `features.approaches`, `features.discussions`, `features.approvals`, `features.community`, `features.passwordRecovery`, `features.providerKeys` | Platform and workspace setting | true; `features.community` false until moderation is staffed | true or false | Platform kill switch; workspace can only opt out |
| `usage.members`, `usage.projects` | Platform default, per-workspace override | 50, 200 | 1–10,000 | Hard limits |
| `usage.aiJobsPerDay`, `usage.approachSetsPerDay` | Platform default, override | 200, 50 | 0–100,000 | Warn at 80% |
| `usage.llmCostPerDayMicroUsd` | Platform default, override | 2,000,000 ($2) | 0 – platform cap | Per workspace |
| `usage.communityPostsPerUserPerDay` | Platform setting | 5 | 0–50 | |
| `retention.diagnosticsDays`, `retention.deletedWorkspaceDays` | Platform setting | 30, 30 | 7–365, 7–90 | Deletion grace period before purge |
| `workspace.defaultInviteRole` | Workspace setting | `editor` | `editor`, `viewer` | |
| `workspace.approverRoles` | Workspace setting | owner, admin | Any of owner, admin, editor | Read by [14](./14-requirements-and-design-review.md) |
| `workspace.viewersCanComment` | Workspace setting | true | true or false | Read by [14](./14-requirements-and-design-review.md) |
| `workspace.communityPublishRoles` | Workspace setting | owner, admin | Any of owner, admin, editor; empty turns publishing off | Read by [17](./17-community-sharing.md) |
| `workspace.approachesDefault` | Workspace setting | 3 | 1 – `ai.approaches.max` | Read by [13](./13-ai-decisions-and-approaches.md) |
| Resolver cache | Code constant | 30 s | — | In-process cache lifetime |
| Stale-cache tolerance | Code constant | 5 minutes | — | Serve cached values while the table is unreachable |
| Usage thresholds | Code constant | Warn at 80%, refuse at 100% | — | |
| Workspace name | Code constant | 1–80 characters | — | Admin-created workspaces |

### 1.6 Acceptance criteria

1. With empty `platform_settings` and `workspace_settings`, every module behaves exactly as with the code and environment defaults (ADM-FR-03; CFG-01).
2. A platform change to `limits.aiJobsPerUserPer10Min` from 10 to 3 applies within 30 s, sooner after `NOTIFY`, without a restart (ADM-FR-06; CFG-02).
3. A running job keeps its pinned `jobs.approaches.maxDurationSec` of 150 after it is set to 60; the next job uses 60 (ADM-FR-02, ADM-FR-06; CFG-03).
4. `auth.sessionHours = 48` and the unknown key `foo.bar` are refused with `422 E_SETTING_INVALID`, naming the key and its bounds (ADM-FR-04; CFG-04).
5. With `ai.approaches.max = 3`, a workspace can lower `workspace.approachesDefault` but cannot exceed 3 (ADM-FR-05; CFG-05).
6. A platform administrator sets one workspace's `usage.approachSetsPerDay` override to 100 and only that workspace's effective value changes (ADM-FR-05; CFG-06).
7. A disabled feature's routes return `404 E_FEATURE_DISABLED` and its screens are hidden; a workspace can only opt out; decided features have no flag (ADM-FR-09; CFG-07).
8. With `LLM_MODEL_ROUTES` set and `ai.routes` empty, jobs use the environment routes; a platform override to an unlisted or unrated model is refused with `422 E_SETTING_INVALID`; a valid override applies to the next job; clearing it returns to the environment routes (ADM-FR-10; CFG-08).
9. Every change is audited with old and new values, actor and reason (ADM-FR-07; CFG-09).
10. Starting with `EMAIL_TRANSPORT=file` on the preview refuses to start (ADM-FR-08; CFG-10, shared with [01](./01-platform-and-operations.md)).
11. One workspace at its usage limit never affects another (ADM-FR-11; MTN-13).
12. Suspending a workspace stops it at once without losing data; deletion can be undone in the grace period; the purge removes only that workspace's content and leaves a tombstone (ADM-FR-14; MTN-11, MTN-12).
13. A non-admin gets `403` on every `/api/admin/*` route; a non-member administrator gets `404` on a project route; the last administrator cannot be removed (ADM-FR-12, ADM-FR-13; AUTH-16).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | Request context, workspaces, memberships, `audit_events`, session revocation | CONTRACTS §11 | Needed first: the extended release starts once 06 is in place |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | The system queue for `tenant_purge`; job cancellation | CONTRACTS §12.6 | A synchronous purge function in tests |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | `LLM_MODEL_ROUTES`, the provider's model list, the rates card | CONTRACTS `RatesCard`; UR-1 | The committed `rates.json` and a fixture model list |
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | Environment validation at start-up; the job monitor | REPO §5 | — |
| Used by | Every server module | `req.ctx.config`; `resolveConfig(workspaceId)` for jobs | CONTRACTS §12.3 | The registry's code defaults |
| Used by | [14 Requirements and design review](./14-requirements-and-design-review.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md), [17 Community sharing](./17-community-sharing.md), [06](./06-accounts-workspaces-and-access.md) (ACC) | `features.enabled(ctx, name)` and the `E_FEATURE_DISABLED` guard; workspace policies | CONTRACTS §12.6 | Code defaults (all on, community off) |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) (projects), [06](./06-accounts-workspaces-and-access.md) (members), [08](./08-jobs-events-and-tracing.md) (jobs), [13](./13-ai-decisions-and-approaches.md), [17](./17-community-sharing.md), ledger settlement | `usage.check(ctx, metric, n)` and `usage.add(tx, workspaceId, metric, n)` | CONTRACTS §12.3 | No-op checks |
| Used by | [01 Platform and operations](./01-platform-and-operations.md) (job monitor), [17 Community sharing](./17-community-sharing.md) (moderation), [06](./06-accounts-workspaces-and-access.md) (admin reset links) | `requirePlatformAdmin` guard and the audit helper | CONTRACTS §12.5 | — |
| Used by | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | Effective `ai.routes`, `ai.providers`, `ai.platformKey.enabled`, `ai.endpointAllowlist`, `llm.*` | PLATFORM §13.3 | `LLM_MODEL_ROUTES` directly |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Deployment configuration | Environment variables: what the process needs to start and whom it talks to. Set by operators; read at start-up |
| Setting | A typed, bounded runtime value in the registry, stored per platform or per workspace |
| Registry | The list of setting keys in `core/domain`, each with schema, code default, code bounds and tier |
| Tier | Where a value comes from: code constant, environment, platform setting or workspace setting |
| Code default | The registry's default for a key, used when nothing else is set |
| Environment default | For a few keys, an environment variable whose value replaces the code default (for example `LLM_MODEL_ROUTES` for `ai.routes`) |
| Effective value | The resolved, clamped value a request or job uses |
| Override | A per-workspace quota value that only a platform administrator sets |
| Pinning | Copying effective values into a job's input at creation so later changes never affect it |
| Feature flag | A boolean that switches off a capability new in the extended release |
| Task profile | The kind of AI call a route serves: `fast`, `design`, `explain`, `critic` (UR-1) |
| Platform administrator | A user with `platform_role = 'admin'`: manages workspaces and settings, never sees content |
| Metadata view | `admin_workspace_summary`, `admin_user_summary`, `admin_job_summary`: views with no content columns |
| Tombstone | The `purged` workspace row left after a purge, name cleared |

### 2.2 Configuration model: environment and settings

SystemCraft has four tiers ([PLATFORM §13.1](../../PLATFORM-ARCHITECTURE.md#131-tiers-d-41)). Each value lives in exactly one of them.

| Tier | Where it lives | Who changes it | Takes effect | Examples |
|---|---|---|---|---|
| **Code constants** | The repository, reviewed in pull requests | Developers | Next release | Engine maths, health bands (70% / 95%), determinism rules, schema versions, the 100,000-token request cap, password hashing parameters, graph limits (100 nodes, 300 edges) |
| **Environment** | Host env files (mode 600) or the secret store; validated at start-up | Operators | Restart | `APP_ENV`, `ROLE`, `DATABASE_URL`, `SESSION_SECRET`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`, SMTP, `PUBLIC_BASE_URL`, `LOG_LEVEL`, `WORKER_CONCURRENCY` |
| **Platform settings** | `platform_settings`, one row per key, schema-validated | Platform administrators (audited) | Within 30 s, or for the next job | Auth policy, feature availability, model routes, generation limits, timeouts, retries, rate and concurrency limits, usage defaults, retention |
| **Workspace settings** | `workspace_settings`, one row per workspace | Workspace owners and admins (audited); quota overrides by platform administrators | Within 30 s | Default invitation role, approver roles, viewers commenting, community publishing, feature opt-outs, default approach count |

**How environment and settings relate.**

- **Environment is deployment configuration.** It says how this process starts and what it connects to: secrets, URLs, origins, host mappings, CA bundles, the process role, the transports. It changes only with a restart (or a recreated container), is validated at start-up, and a bad value refuses to start (CFG-10). It is never stored in the database and never shown in the admin console.
- **Settings are runtime behaviour within bounds.** They say how the running platform behaves: limits, timeouts, routes, switches, policies. They change while it runs, are bounded and audited, and never hold a secret, a URL or a host mapping (ADM-FR-08). The one list of host names, `ai.endpointAllowlist`, only narrows where workspace endpoints may point; it never supplies an address to call.
- **The environment can set a setting's default.** A few keys declare an environment default. Today there is one: `ai.routes`, whose default is `LLM_MODEL_ROUTES` (UR-1). A platform value overrides it within bounds; clearing the platform value returns to the environment value. Nothing seeds the setting from the environment at start-up.
- **The environment can narrow a setting's bounds or default, never widen them.** `APP_ENV` limits `auth.signup = open` to `local`; whether an email transport is configured sets the default of `auth.recovery`; `APP_ENV` and `LLM_TRANSPORT` decide which providers `ai.providers` may list (09).
- **The preview holds no AI key** and uses simulated (fixture) AI only, so `LLM_MODEL_ROUTES` is absent there and `ai.routes` has no effect.

**Not configurable, on purpose:**

- anything that would change a number the engine produces;
- the security floors: password minimum, sign-in throttling, cookie flags;
- the hard safety caps: request token cap, graph size, maximum approaches 3;
- anything whose wrong value could break isolation.

A setting is added only when a real operator or tenant decision needs it. The environment variables themselves are listed in [REPO §5](../REPO-AND-STANDARDS.md#5-environment-variables-and-configuration) and the [setup guide](../../SETUP-GUIDE.md).

### 2.3 Resolution

```text
 effective value = clamp( workspace override  ?? platform value ?? environment default ?? code default ,
                          platform bounds for workspaces (where the platform sets them) ,
                          code bounds )
```

- **Schemas and bounds.** Each key has a Zod schema, a code default and code bounds, in `core/domain` ([ADM-01](#adm-01)). A write outside the bounds is rejected with `422 E_SETTING_INVALID`.
- **Workspaces cannot raise limits.** Workspace owners and admins set no limits. Workspace keys that affect cost are bounded by the platform's, for example `workspace.approachesDefault` at most `ai.approaches.max`. Quotas change only through a platform administrator's workspace override, up or down.
- **One resolution per request.** It runs once and goes on `req.ctx.config`. Jobs pin the effective values at creation (`resolveConfig(workspaceId)`), so a change applies to the next job and never changes a running one.
- **Caching.** An in-process cache of up to 30 s, invalidated sooner by a PostgreSQL `NOTIFY settings_changed`.
- **History.** Every change writes an audit event with old and new values, actor and reason. Rollback means re-applying an earlier value. A history view is later ([ADM-08](#adm-08)).
- **Source.** `EffectiveSettings.source` tells where each value came from: `code`, `env`, `platform`, `workspace` or `override` (`env` is new; [P-07-02](#proposals-for-review)).

**Model routing (UR-1).** One OpenAI-compatible provider is configured by environment (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`; 09). `LLM_MODEL_ROUTES` overrides routes per task profile (`fast`, `design`, `explain`, `critic`) and, since the effort levels (D-48), per effort (`low`–`advanced`): flat profile keys override the `medium` effort, effort keys override that effort's profiles, for example the Crest gateway's `Hack-C-sonnet-5-5` or an OpenAI model. `ai.routes` has the same `EffortRoutesOverride` shape. A platform write is accepted only when every named model is in the provider's model list (`GET /v1/models`, the free connection check) and has a confirmed rate in the rates card (A§10.2). Switching providers is configuration only: change the `LLM_*` environment values and restart; a stale platform override that names models the new provider does not list is reported by the connection check and should be cleared. Tenants never choose or see models; they can turn AI features off, and (extended, 09) owners and admins can configure their own endpoint and key.

### 2.4 Settings catalogue

The registry's first keys ([PLATFORM §13.4](../../PLATFORM-ARCHITECTURE.md#134-settings-catalogue)). Each consumer adds its own keys in its own contract pull request, with the schema, the default and the bounds, reviewed by a second person against the rules in §2.2.

| Key | Tier | Default | Bounds | Read by · notes |
|---|---|---|---|---|
| `auth.signup` | Platform | `open` (D-46) | `open`, `invite_or_code` or `invite_only` on every deployment | 06 · sign-up gate (OD-8 decided by D-46) |
| `auth.sessionHours` | Platform | 12 | 1–24 | 06 · absolute session lifetime |
| `auth.passwordMinLength` | Platform | 10 | 10–64 | 06 · never below the code floor of 10 |
| `auth.requireEmailVerification` | Platform | false | true or false | 06 · verified email needed before inviting |
| `auth.recovery` | Platform | `email` when an email transport is configured (`smtp`, or `file` on `local`), otherwise `admin_link` | `email`, `admin_link`, `off` | 06 · `admin_link` links are issued by platform administrators only |
| `features.*` | Platform, workspace | true; `features.community` false until moderation is staffed | true or false | 06, 09, 13, 14, 17 · workspace can only opt out |
| `ai.routes` | Platform | `LLM_MODEL_ROUTES` (environment default) | Listed and rated models only; per-effort shape (`EffortRoutesOverride`) | 09 · next job |
| `ai.effort` | Workspace | `medium` | `low`, `medium`, `high`, `advanced` | 09 · default effort of the workspace's AI jobs (D-48) |
| `ai.maxEffort` | Platform | `high` on `APP_ENV=crest`, `advanced` elsewhere | `low`, `medium`, `high`, `advanced` | 09 · ceiling every job's effort is clamped to (D-48) |
| `ai.providers` | Platform | Every provider this deployment can reach | A subset of `crest`, `openai` | 09 · which workspace keys are offered |
| `ai.platformKey.enabled` | Platform | true | true or false | 09 · false: AI needs a workspace key |
| `ai.endpointAllowlist` | Platform | Empty: any public host | Host names | 09 · restricts the hosts of workspace endpoints |
| `ai.approaches.max` | Platform | 3 | 1–3 | 13 · approaches per set |
| `ai.dailyCostCapMicroUsd` | Platform | Set by the operator | ≥ 0 | 09 · platform-wide daily LLM spend cap |
| `jobs.<kind>.maxDurationSec` | Platform | A§7.4 values; `approaches` 150 | 10–300 | 08 · per attempt |
| `llm.transportRetries`, `llm.requestTimeoutSec` | Platform | 2, 60 | 0–3, 10–120 | 09 · one retry owner (A§12.2) |
| `limits.apiPerUserPerMin` | Platform | 300 | 60–1,200 | 06 · GD-16 |
| `limits.aiJobsPerUserPer10Min`, `limits.aiJobsPerWorkspacePer10Min` | Platform | 10, 30 | 1–30, 1–300 | 06 · IAM-08 values |
| `limits.activeAiJobsPerUser`, `limits.activeAiJobsPerWorkspace` | Platform | 2, 6 | 1–5, 1–50 | 01 (OPS) · admission control |
| `limits.queuedAiJobsGlobal` | Platform | 200 | 10–2,000 | 01 (OPS) · `503 E_BUSY` above |
| `limits.maxQueueWaitSec` | Platform | 300 | 60–1,800 | 01 (OPS) · estimated start beyond this → `503 E_BUSY` with `Retry-After` |
| `limits.providerConcurrency`, `limits.providerRequestsPerMin` | Platform | 4, 60 | 1–32, 1–10,000 | 01 (OPS) · shared across processes |
| `limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin` | Platform | 2, 60 | 1–8, 1–10,000 | 09 · per workspace key |
| `limits.providerKeyChecksPer10Min` | Platform | 5 | 1–20 | 09 · key checks per workspace |
| `limits.scenarioConcurrencyPerUser` | Platform | 4 | 1–16 | 12 · synchronous scenario sets |
| `limits.collabEditorsPerProject` | Platform | 50 | 2–50 | 16 · D-32 |
| `simulation.architectSearchSec` | Platform | 60 | 10–120 | 13 · Architect search budget (A§10.8) |
| `usage.members`, `usage.projects` | Platform default, per-workspace override | 50, 200 | 1–10,000 | This module · hard limits |
| `usage.aiJobsPerDay`, `usage.approachSetsPerDay` | Platform default, override | 200, 50 | 0–100,000 | This module · warn at 80% |
| `usage.llmCostPerDayMicroUsd` | Platform default, override | 2,000,000 ($2) | 0 – platform cap | This module · per workspace |
| `usage.communityPostsPerUserPerDay` | Platform | 5 | 0–50 | 17 |
| `retention.diagnosticsDays`, `retention.deletedWorkspaceDays` | Platform | 30, 30 | 7–365, 7–90 | 01, this module |
| `workspace.defaultInviteRole` | Workspace | `editor` | `editor`, `viewer` | 06 |
| `workspace.approverRoles` | Workspace | owner, admin | Any of owner, admin, editor | 14 |
| `workspace.viewersCanComment` | Workspace | true | true or false | 14 |
| `workspace.communityPublishRoles` | Workspace | owner, admin | Any of owner, admin, editor; empty turns publishing off | 17 |
| `workspace.approachesDefault` | Workspace | 3 | 1 – `ai.approaches.max` | 13 |

<a id="administration-design"></a>
### 2.5 Design: components

| Component | Responsibility |
|---|---|
| Settings registry | One Zod schema per key in `core/domain` with its code default, code bounds, tier (platform or workspace), whether a workspace may override it, and its environment default if any |
| Resolver | `effective = clamp(workspace ?? platform ?? environment default ?? code default, bounds)`, once per request onto `req.ctx.config`. Cached in process for up to 30 s; invalidated by `NOTIFY settings_changed` |
| Admin routes | `/api/admin/*`, behind `requirePlatformAdmin`. They read only the metadata views (`admin_workspace_summary`, `admin_user_summary`, `admin_job_summary`), which have no content columns, and write only through named lifecycle functions |
| Lifecycle service | Create for an owner (owner invitation), suspend, reactivate, schedule deletion, restore within the grace period. Suspension cancels queued and running jobs; every job write checks that the workspace is `active`. The `tenant_purge` system job locks the workspace row (restore takes the same lock), sets `purge_started_at`, deletes in dependency order (clearing `jobs.proposal_id` first) and leaves a `purged` tombstone row for the ledger, usage and audit |
| Usage service | `usage_counters` rows, updated in the same transaction as the counted event. Checks run before work starts (warn at 80%, refuse at 100%) |
| Bootstrap command | `pnpm admin:grant --email <address>`: an operator with database access grants the first platform administrator. Audited |
| Screens | Admin console (`/admin`): workspaces, users, settings, audit, jobs, moderation. Workspace settings: policies, feature opt-outs, usage |

### 2.6 Feature availability

- **Feature flags** are plain booleans, and only for capabilities new in the extended release: `features.approaches`, `features.discussions`, `features.approvals`, `features.community`, `features.passwordRecovery`, `features.providerKeys`.
- **Decided features are not switchable.** Live collaboration is the save path under D-32, and the AI features are D-01–D-33. To stop paid calls platform-wide, set `ai.dailyCostCapMicroUsd` to 0.
- **Platform value is a kill switch; the workspace value can only opt out.**
- **A disabled feature's routes return `404 E_FEATURE_DISABLED`**, and its screens are hidden; `/api/me` lists the enabled features.
- **No percentage roll-outs** (later, if needed).

### 2.7 Workspace lifecycle

```text
            create (self-serve sign-up, POST /api/workspaces, or a platform admin)
                │
                ▼
 ┌────────── active ◀────── reactivate ──────┐
 │              │ suspend (platform admin)   │
 │              ▼                            │
 │          suspended ───────────────────────┘   data kept; members keep their other workspaces;
 │              │                                 this workspace's routes return 403 E_WORKSPACE_SUSPENDED
 │ delete (owner or platform admin; type the name to confirm)
 └──────────────┼────────────────┐
                ▼                ▼
          deleting (grace period, retention.deletedWorkspaceDays) ─▶ purge job ─▶ purged (tombstone row)
                │ restore within the grace period (platform admin)
```

| Transition | Who | Effects |
|---|---|---|
| Create | Any signed-in user (their own workspace), or a platform admin for a named owner (by invitation) | Default workspace settings; an owner membership (or an owner invitation); usage counters |
| Suspend and reactivate | Platform admin, with a reason | Sessions lose this workspace; its live rooms and streams close. Queued jobs are cancelled; running jobs stop at their next step, because every job write checks that the workspace is `active`. Posts stay published |
| Delete | Owner (name confirmation, `DELETE /api/workspaces/:id`) or platform admin | Status `deleting`; the suspension effects apply; community posts are unpublished; `purge_after = now + retention.deletedWorkspaceDays` |
| Purge (`tenant_purge` system job) | System, after the grace period | Takes the workspace row lock that restore also takes and sets `purge_started_at` (restore then returns `409`); deletes rows table by table in dependency order, clearing `jobs.proposal_id` before deleting proposals, idempotently; keeps only the workspace row as a `purged` tombstone (name cleared) and `budget_ledger` (its job IDs are plain text), `usage_counters` and `audit_events`, which keep their references; writes an audit summary |

### 2.8 Data owned

DDL in [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

| Table or change | Contents | RLS |
|---|---|---|
| `platform_settings` | One row per key: `key`, `value` (jsonb), `version`, `updated_by`, `updated_at` | No (platform data) |
| `workspace_settings` | One row per workspace: `settings` (jsonb), `overrides` (jsonb, quota overrides, platform admins only), `version`, `updated_by`, `updated_at` | Yes |
| `usage_counters` | Keyed by `workspace_id`, `metric`, `period_start` (day); `value ≥ 0` | Yes |
| `workspaces` (columns) | `status` (`active`, `suspended`, `deleting`, `purged`), `status_reason`, `status_changed_at`, `purge_after`, `purge_started_at` | Existing |
| `users` (column) | `platform_role` (`none`, `admin`) | — |
| Views | `admin_workspace_summary` (id, name, kind, status, dates, `ai_provider`, member and project counts), `admin_user_summary` (id, email, name, platform role, verification and deletion dates, membership count), `admin_job_summary` (id, workspace, kind, status, attempt, timing, deferral, `retry_of`, error **code** only) | Owned by the migration role, so they see every workspace; no content columns |

**Types** ([CONTRACTS §12.3](../CONTRACTS.md#123-types)): `PlatformRole`, `WorkspaceStatus`, `SettingValue`, `EffectiveSettings` (`values`, `source`, `bounds`), `UsageMetric` (`members`, `projects`, `ai_jobs`, `approach_sets`, `llm_cost_micro_usd`, `community_posts`), `UsageLine` (`metric`, `used`, `limit`, `period` `day` or `total`, `resetsAt`).

### 2.9 Routes

Workspace settings and usage:

| Route | Purpose | Access | Request → response | Errors |
|---|---|---|---|---|
| `GET /api/workspaces/:id/settings` | Effective settings | Member (read) | → `200 EffectiveSettings` | `404 E_NOT_FOUND` for another workspace |
| `PATCH /api/workspaces/:id/settings` | Change workspace settings | Owner or admin | `{ patch, reason? }` → `200 EffectiveSettings`; cache invalidated | Workspace-tier keys only, within bounds · `403 E_FORBIDDEN_ROLE`, `422 E_SETTING_INVALID` |
| `GET /api/workspaces/:id/usage` | Usage against limits | Member | → `200 { lines: UsageLine[] }` | — |
| `DELETE /api/workspaces/:id` | Delete the workspace | Owner | `{ confirmName }` → `202 { status: 'deleting', purgeAfter }` | The name must match · `403`, `422 E_VALIDATION` |

Platform administration (all need `platform_role = 'admin'`, anyone else `403 E_FORBIDDEN_ROLE`; metadata only; every change audited):

| Route | Purpose | Request → response | Errors |
|---|---|---|---|
| `GET /api/admin/workspaces` | List and search workspaces | `?query&status&cursor` → `200 { items: [{ id, name, status, members, projects, createdAt, usageToday }] }` | — |
| `POST /api/admin/workspaces` | Create a workspace for a named owner | `{ name, ownerEmail }` → `201 { workspace, invitationUrl }` | Name 1–80 · `422 E_VALIDATION` |
| `POST /api/admin/workspaces/:id/suspend`, `/reactivate` | Suspend or reactivate | `{ reason }` → `200` | `409 E_JOB_STATE` from the wrong status |
| `DELETE /api/admin/workspaces/:id`, `POST …/restore` | Schedule deletion, or restore within the grace period | `{ reason }` → `202` or `200` | Restore after `purge_started_at` → `409 E_JOB_STATE` |
| `PUT /api/admin/workspaces/:id/overrides` | Quota overrides | `{ overrides }` → `200` | Within platform bounds · `422 E_SETTING_INVALID` |
| `GET`, `PATCH /api/admin/settings` | Read or change platform settings | `{ patch, reason }` → `200 EffectiveSettings` | Schema and bounds; `ai.routes` only to listed, rated models · `422 E_SETTING_INVALID` |
| `GET /api/admin/users`, `PUT /api/admin/users/:id/platform-role` | Find users; grant or remove the platform role | `{ role, reason }` → `200` | `409 E_LAST_PLATFORM_ADMIN` |
| `GET /api/admin/audit` | Audit trail | `?workspaceId&actor&action&cursor` → `200` | — |

The admin reset link ([06](./06-accounts-workspaces-and-access.md#acc-02)), the job and worker monitor ([OPS-04](./01-platform-and-operations.md#ops-04)) and moderation ([CMY-04](./17-community-sharing.md#cmy-04)) use the same guard.

### 2.10 Access and tenant isolation

- **Workspace settings.** Owners and admins write them; every member can read them.
- **Admin routes.** They need `platform_role = 'admin'` and never return project content. A platform administrator gets content only as an invited member.
- **No system mode for admin reads.** Admin routes use the metadata views; `withSystem` stays reserved for the dispatcher, sweeper, boot reclaim and the purge job (A§7.9). Admin reads appear in the request log with the administrator's user ID, not in the audit table.
- **Aggregates stay per workspace.** Usage counters and limits are keyed by workspace, so one tenant's usage is never visible to another.

### 2.11 Errors and failure handling

| Code | HTTP | When |
|---|---|---|
| `E_SETTING_INVALID` | 422 | Unknown key, wrong type, outside bounds or tier; the response names the key and the bounds |
| `E_LAST_PLATFORM_ADMIN` | 409 | Removing the last platform administrator |
| `E_WORKSPACE_SUSPENDED` | 403 | Any workspace-scoped route of a suspended workspace |
| `E_FEATURE_DISABLED` | 404 | The feature is off for the platform or the workspace |
| `E_USAGE_LIMIT` | 429 | A daily or total usage limit; `details` names the metric and the reset time |

- If the settings table is unreachable, the resolver serves its last cached values for up to 5 minutes and logs a warning. With no cache it uses the code and environment defaults.

**Done when.** Every module reads its limits through the resolver; a platform administrator can manage workspaces and settings without database access; every change is audited with old and new values.

## 3. Implementation plan

### 3.1 How to work in this module

- **ADM-01 and ADM-02 land first, with defaults only.** Every module can then read `req.ctx.config` and gets the code and environment defaults, so nothing waits for the admin screens.
- **Each consumer adds its own keys** to the registry in its own contract pull request: schema, default and bounds, reviewed against §2.2 (no secrets, URLs or hosts; no engine-changing values).
- **Screens are built against the fixtures from [ADM-01](#adm-01):** `core/domain/fixtures/api/settings.*.json`, `usage.*.json` and `admin-workspaces.*.json`.
- **Never** read a setting directly from the table, bypass `clamp`, let a workspace key raise a platform cap, return a content column from an admin route, or use `withSystem` for an admin read.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| 1 · Settings registry and resolver (core if time allows) | Every tunable value is a documented key with a default and bounds, read through one resolver | [ADM-01](#adm-01), [ADM-02](#adm-02) | With empty tables every module behaves exactly as with its defaults (CFG-01) |
| 2 · Platform administrator (extended) | Someone can run the platform without database access | [ADM-03](#adm-03) | The first administrator is granted by the bootstrap command |
| 3 · Features and model routing (extended) | Capabilities can be switched off; model routes can be overridden safely | [ADM-05](#adm-05) | CFG-07 and CFG-08 pass |
| 4 · Usage and lifecycle (extended) | Workspaces are metered and can be suspended, deleted and purged | [ADM-06](#adm-06), [ADM-04](#adm-04) | MTN-11–MTN-13 pass |
| 5 · Screens (extended) | Every admin and workspace task has a screen | [ADM-07](#adm-07) | No admin task in PLATFORM §4 or §13 needs the database |
| 6 · History and support access (extended, later) | Safer rollbacks; consented support | [ADM-08](#adm-08) | A setting's history re-applies an earlier value |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [ADM-01](#adm-01) | Contracts: settings, platform role, usage and admin routes | 1 | ADM-FR-01, ADM-FR-08 |
| [ADM-02](#adm-02) | Settings store and resolver | 1 | ADM-FR-02, ADM-FR-03, ADM-FR-04, ADM-FR-05, ADM-FR-06, ADM-FR-07 |
| [ADM-03](#adm-03) | Platform administrator role and bootstrap | 2 | ADM-FR-12, ADM-FR-13 |
| [ADM-05](#adm-05) | Feature availability and model routing in settings | 3 | ADM-FR-09, ADM-FR-10 |
| [ADM-06](#adm-06) | Usage metering and limits | 4 | ADM-FR-11 |
| [ADM-04](#adm-04) | Workspace lifecycle: create for an owner, suspend, delete and purge | 4 | ADM-FR-14 |
| [ADM-07](#adm-07) | Admin console and workspace settings screens | 5 | ADM-FR-15 |
| [ADM-08](#adm-08) | Settings history view and time-limited support access | 6 | ADM-FR-16 |

### 3.4 Slices

<a id="adm-01"></a>
#### ADM-01 · Contracts: settings, platform role, usage and admin routes

*Increment 1 · implements ADM-FR-01, ADM-FR-08*

- **Goal.** The registry and every type and route schema this module needs are agreed, with fixtures.
- **Needs.** [IAM-01](./06-accounts-workspaces-and-access.md#iam-01).
- **Build.** One contract pull request in `core/domain` with fixtures:
  - the settings registry types and the first keys (the catalogue in [§2.4](#24-settings-catalogue)), each with an optional `envDefault` naming its environment variable (`ai.routes` → `LLM_MODEL_ROUTES`);
  - `PlatformRole`, `WorkspaceStatus`, `UsageMetric` and `UsageLine`; `EffectiveSettings.source` including `env`;
  - the admin and workspace-settings route schemas.
- **Rules.** No key holds a secret, a URL or a host mapping. Values the brief fixes stay code constants.
- **Tests.** Every key's default lies within its bounds. The fixtures parse. A registry lint fails on a key whose name or schema suggests a secret or URL.
- **Done when.** Merged with fixtures that cover every route in CONTRACTS §12.5 owned by this module.

<a id="adm-02"></a>
#### ADM-02 · Settings store and resolver

*Increment 1 · implements ADM-FR-02–ADM-FR-07*

- **Goal.** Every module reads effective, bounded values through one resolver.
- **Needs.** [ADM-01](#adm-01); [IAM-02](./06-accounts-workspaces-and-access.md#iam-02) (`req.ctx`).
- **Build.**
  - Migration: `platform_settings` and `workspace_settings`, with RLS on the second.
  - The resolver: precedence (workspace, platform, environment default, code default), clamping, 30 s cache and `NOTIFY` invalidation; last-good cache for up to 5 minutes if the table is unreachable.
  - `req.ctx.config` in the request pipeline, and `resolveConfig(workspaceId)` for job creation (values pinned in the job input).
  - Writes validate schema, tier and bounds, and write an audit event with old and new values, actor and reason.
- **Tests.**
  - Resolution properties: never outside the code bounds; a workspace cannot raise a platform cap.
  - With `LLM_MODEL_ROUTES` set and no platform value, `ai.routes` resolves to the environment value with source `env`.
  - A changed value is visible within 30 s, and sooner after `NOTIFY`.
  - A running job keeps its pinned values.
- **Done when.** With empty tables every module behaves exactly as before (CFG-01).

<a id="adm-03"></a>
#### ADM-03 · Platform administrator role and bootstrap

*Increment 2 (extended) · implements ADM-FR-12, ADM-FR-13*

- **Goal.** The platform has administrators who manage it through metadata, never content.
- **Needs.** [ADM-02](#adm-02); [06](./06-accounts-workspaces-and-access.md) audit events.
- **Build.**
  - Migration: `users.platform_role`.
  - The `requirePlatformAdmin` guard.
  - `pnpm admin:grant --email` and `admin:revoke`, run by an operator.
  - `PUT /api/admin/users/:id/platform-role`, refusing to remove the last administrator.
  - An audit event for every grant and revocation. Admin reads go through the metadata views, never system mode, and appear in the request log.
- **Tests.**
  - A non-admin gets `403` on every `/api/admin/*` route.
  - An administrator who is not a member gets `404` on a project route.
  - The last administrator cannot be removed (`409 E_LAST_PLATFORM_ADMIN`).
- **Done when.** The first administrator is created without editing the database by hand.

<a id="adm-05"></a>
#### ADM-05 · Feature availability and model routing in settings

*Increment 3 (extended) · implements ADM-FR-09, ADM-FR-10*

- **Goal.** Operators switch off new capabilities and override model routes without a deploy.
- **Needs.** [ADM-02](#adm-02), [ADM-03](#adm-03); the model list and rates card ([09](./09-ai-gateway-and-providers.md)).
- **Build.**
  - Feature flags for the extended capabilities only (approaches, discussions, approvals, community, password recovery, provider keys): a platform kill switch and a workspace opt-out. The guard `features.enabled(ctx, name)` returns `404 E_FEATURE_DISABLED`, and `/api/me` lists the enabled features so the screens hide the others. Decided features (live collaboration, the AI features) are not switchable.
  - Model routing: `ai.routes` per task profile, defaulting to `LLM_MODEL_ROUTES`. Writes are validated against the provider's model list and the rates card. Clearing the platform value returns to the environment default. Nothing is seeded at start-up.
- **Tests.**
  - A disabled feature's routes and screens disappear.
  - A route to an unlisted or unrated model is refused with `422 E_SETTING_INVALID`.
  - A route change applies to the next job, never to a running one.
  - With no platform value, jobs use `LLM_MODEL_ROUTES`.
- **Done when.** Fixture-mode behaviour is unchanged, and CFG-07 and CFG-08 pass.

<a id="adm-06"></a>
#### ADM-06 · Usage metering and limits

*Increment 4 (extended) · implements ADM-FR-11*

- **Goal.** Each workspace's usage is counted exactly and limited fairly.
- **Needs.** [ADM-02](#adm-02).
- **Build.**
  - Migration: `usage_counters`, with RLS.
  - `usage.add` inside the transactions that create projects, memberships, AI jobs, approach sets and posts, and inside ledger settlement (`llm_cost_micro_usd`).
  - `usage.check` before work starts: warn at 80% in the response metadata; refuse at 100% with `429 E_USAGE_LIMIT`.
  - `GET /api/workspaces/:id/usage`.
- **Tests.**
  - Counters equal the number of events, even when requests race.
  - The limit is enforced at exactly 100%.
  - A day boundary resets daily metrics; totals do not reset.
- **Done when.** One workspace hitting a limit never affects another workspace (MTN-13).

<a id="adm-04"></a>
#### ADM-04 · Workspace lifecycle: create for an owner, suspend, delete and purge

*Increment 4 (extended) · implements ADM-FR-14*

- **Goal.** Workspaces can be created for others, paused, deleted with a grace period, and purged cleanly.
- **Needs.** [ADM-03](#adm-03); the system queue ([08](./08-jobs-events-and-tracing.md)).
- **Build.**
  - Workspace lifecycle routes: create for a named owner, which returns an owner invitation; suspend and reactivate with a reason; delete; restore within the grace period.
  - Effects of suspension: its sessions lose the workspace; its live rooms and streams close; queued jobs are cancelled; running jobs stop at their next step, because every job write checks that the workspace is `active`.
  - Effects of deletion: status `deleting`, the suspension effects, posts unpublished, `purge_after = now + retention.deletedWorkspaceDays`.
  - The `tenant_purge` system job, as in [§2.7](#27-workspace-lifecycle).
- **Tests.**
  - Purge row counts: the deleted workspace's rows go to zero in every table except the tombstone, `budget_ledger`, `usage_counters` and `audit_events`, which keep theirs; every other workspace's rows are unchanged.
  - Restore racing the purge: exactly one wins; restoring after `purge_started_at` → `409`.
  - A running job of a suspended workspace cannot commit its next write.
  - A suspended workspace's routes → `403 E_WORKSPACE_SUSPENDED`.
- **Done when.** The MTN lifecycle scenarios (MTN-11, MTN-12) pass on the staging stack.

<a id="adm-07"></a>
#### ADM-07 · Admin console and workspace settings screens

*Increment 5 (extended) · implements ADM-FR-15*

- **Goal.** Platform administrators and workspace owners configure everything from screens.
- **Needs.** [ADM-01](#adm-01) fixtures; [ADM-02](#adm-02)–[ADM-06](#adm-06) to go live.
- **Build.** Screens, built against the ADM-01 fixtures.
  - The admin console (`/admin`): workspaces with search, status and usage; create, suspend, delete and restore; quota overrides; users and platform role; settings with their bounds, source (code, environment, platform) and a reason field; audit log; links to the job monitor ([OPS-04](./01-platform-and-operations.md#ops-04)) and to moderation ([CMY-04](./17-community-sharing.md#cmy-04)).
  - The workspace settings page (beside members and invitations from [IAM-07](./06-accounts-workspaces-and-access.md#iam-07)): policies (approvers, viewers commenting, community publishing, default invitation role), opt-outs for extended features, and usage against limits. Who may invite stays as decided in D-31.
- **Tests.**
  - End to end: an administrator suspends a workspace, and its member sees the suspended message.
  - An owner changes the approver roles.
  - Every control works with the keyboard alone; values outside the bounds show inline errors.
- **Done when.** No admin task in [PLATFORM §4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy) or [§13](../../PLATFORM-ARCHITECTURE.md#13-configuration) needs the database.

<a id="adm-08"></a>
#### ADM-08 · Settings history view and time-limited support access

*Increment 6 (extended, later) · implements ADM-FR-16*

- **Goal.** Safer rollbacks and consented support.
- **Needs.** [ADM-07](#adm-07).
- **Build.**
  - A history view for each setting, with one-click re-apply of an earlier value.
  - Support access: a time-limited membership that a workspace owner grants to a platform administrator, audited and visible to every member.
- **Done when.** An earlier value can be re-applied from the history, and a support membership expires on its own.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built (core release, as [P-07-01](#proposals-for-review) proposes):** [ADM-01](#adm-01) for the settings registry and [ADM-02](#adm-02). **Not built:** [ADM-03](#adm-03) to [ADM-08](#adm-08) (extended release, D-34), and the ADM-01 types that only they use (`PlatformRole`, `WorkspaceStatus`, `UsageMetric`, `UsageLine`, the admin routes).

- **Registry** (`core/domain/src/schemas/settings.ts`): `auth.signup`, `auth.sessionHours`, `auth.passwordMinLength`, `limits.apiPerUserPerMin` (env default `RATE_LIMIT_API_PER_MIN`), `limits.aiJobsPerUserPer10Min` (`RATE_LIMIT_AI_JOBS`), `limits.aiJobsPerWorkspacePer10Min`, `editor.autosaveIdleMs`, `editor.recentProjects` and `preview.typingDebounceMs` (sent to the browser through `/api/meta`, module 04 P-6), `jobs.<kind>.maxDurationSec` for the six job kinds, `ai.routes` (`LLM_MODEL_ROUTES`, never shown to workspaces) and the workspace key `workspace.defaultInviteRole`. Each has a schema, a code default, bounds, its tier and the module that reads it. The pure `resolveSettings` applies the precedence workspace → platform → environment → code and clamps every value to its code bounds; the environment may narrow a bound but never widen it. Sign-up is open by default on every deployment (D-46). Property tests: `settings.test.ts`.
- **Store and resolver** (`backend/src/modules/admin/settings.ts`): `platform_settings` and `workspace_settings` (under row-level security) from migration `0002_tenancy`; a 30 s cache per workspace, invalidated at once by `NOTIFY settings_changed` from any process, with the last good value kept for up to 5 minutes if the tables are unreachable (then the code and environment defaults). Writes validate the schema, tier and bounds (`422 E_SETTING_INVALID`), record an `audit_events` row with the old and new values, the actor and the reason, and notify. `req.ctx.config` carries the effective values of the request's workspace; each job pins its workspace's values in `jobs.config` at creation, so a later change never reaches a running job (module 08 reads the attempt deadlines from it). Tests: `backend/src/modules/admin/settings.test.ts`.

| # | Deviation | Why |
|---|---|---|
| D1 | **One workspace route and one screen section ship early.** `GET /api/workspaces/:id/settings` (any member; only the keys a workspace may see, with their source and bounds) and `PATCH /api/workspaces/:id/settings` `{ patch, reason? }` (owners and admins) serve `workspace.defaultInviteRole`, shown as **Settings** on `/settings/workspace` ([06 IAM-07](./06-accounts-workspaces-and-access.md#iam-07)). Platform values have a service-level writer only; there is no platform route or admin console. | Without a route the one workspace key could not be used; every platform write stays with ADM-03 and ADM-07 |
| D2 | **Settings come first in the request pipeline.** The kernel builds the settings service and hands it to the identity module, which resolves `req.ctx.config` in its sign-in hook; public routes (sign-up) read the platform values. | Keeps modules 06 and 07 free of an import cycle |

## 4. Testing

- **Resolver properties:** an effective value always lies within the code bounds; a workspace value can never exceed a platform cap; an unknown key is rejected; the environment default sits between the platform value and the code default.
- **Isolation (M-01):** admin routes return metadata only; a platform administrator who is not a member gets `404` on project routes; `workspace_settings` and `usage_counters` are under RLS and in the isolation suite.
- **Lifecycle:** suspending removes the workspace from sessions and closes its live rooms; deleting unpublishes its posts; the purge removes every row of that workspace and nothing else (row counts per table before and after).
- **Scenarios:** CFG-01–CFG-10, MTN-11–MTN-13 and AUTH-16 in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Secrets | No secret, URL or host mapping in any setting; environment only | [§2.2](#22-configuration-model-environment-and-settings), [ADM-01](#adm-01) |
| Bounds | Every key has a schema, a default and bounds; writes outside are `422` | [ADM-02](#adm-02) |
| Engine integrity | No key changes an engine number | §2.2 |
| Audit | Every change, grant and lifecycle action audited with before and after | [ADM-02](#adm-02), [ADM-03](#adm-03) |
| Least privilege | Admin reads only through metadata views; no `withSystem` for admin reads | [§2.10](#210-access-and-tenant-isolation) |
| Data safety | Deletion grace period; purge locks against restore; tombstone keeps ledger, usage and audit | [ADM-04](#adm-04) |
| Availability | Last-good cache for 5 minutes; code and environment defaults otherwise | [ADM-02](#adm-02) |
| Fairness | Usage keyed by workspace; one workspace's limit never affects another | [ADM-06](#adm-06) |
| Bootstrap | First administrator by `pnpm admin:grant`, audited | [ADM-03](#adm-03) |
| Accessibility | Keyboard-only use; inline bound errors | [ADM-07](#adm-07) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| P-07-01 | Ship ADM-01 and ADM-02 (registry and resolver with defaults, empty tables) in the core release, as the mechanism for UR-3; keep every write route and screen extended | UR-3 asks that every tunable value be a documented key with a default and bounds from the start; later modules then need no rename | Small; no screens |
| P-07-02 | Add the environment-default layer to the resolver and `'env'` to `EffectiveSettings.source` (CONTRACTS §12.3, PLATFORM §13.2) | Required by UR-1 (`LLM_MODEL_ROUTES` is the default; a setting may override it). The old design seeded `ai.routes` from `MODEL_ROUTES` at first start, which made the env value silently stale after the first boot | Contract change |
| P-07-03 | Replace the per-provider-type `ai.routes` defaults (`crest` from `MODEL_ROUTES`; `openai` from the A§2.2 routes `gpt-6-luna`, `gpt-6.2-sol`, `gpt-6.3-astra`) with one map per task profile (`fast`, `design`, `explain`, `critic`) for the configured provider. Routes for workspace provider types (extended, 09) stay in 09's provider-type registry | UR-1 makes one configurable provider the norm; PLATFORM §13.3–§13.4, REPO §5 (`MODEL_ROUTES`, `OPENAI_MODEL_ROUTES`) and the decision register need the matching update | Document updates; 09 maps its tasks to profiles |
| P-07-04 | Drop the optional reasoning effort on OpenAI routes (PLATFORM §13.3) | UR-1: same request path for every provider, chat completions only, no provider-specific features | None |
| P-07-05 | Add a read-only "Deployment" panel in the admin console listing each environment variable as set or not set (never its value), plus the result of the free `GET /v1/models` check | Operators on the Crest VM can see misconfiguration without shell access; no secret is exposed | Small |
| P-07-06 | Give `ai.dailyCostCapMicroUsd` an explicit code default (for example the hackathon's $10 hard cap in micro-USD) instead of "set by the operator" | UR-3 asks for a default for every tunable value | Trivial |
| P-07-07 | Unify the core workspace soft quota (`workspaces.llm_quota_micro_usd`, IAM-08) with `usage.llmCostPerDayMicroUsd`; the column becomes the override | Two mechanisms for one limit ([P-06-04](./06-accounts-workspaces-and-access.md#proposals-for-review)) | Migration in ADM-06 |
| P-07-08 | Allow exporting and importing platform settings as one JSON document (validated, audited) | Reproducible deployments across local, preview and the Crest VM | Small |
