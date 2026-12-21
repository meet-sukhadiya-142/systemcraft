# 07 · Identity and tenancy (IAM)

> **Module guide** · owner **E4**; **E2** builds the screens · area: Foundation · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> Who a user is, which workspace (tenant) they are working in, what their role lets them do, and the guarantee that one workspace can never read or change another's data. Accounts replace the shared team code; the judges' access path keeps working.

## 1. Scope

| | |
|---|---|
| **Owns** | Users and password sign-in, server-side sessions, workspaces (tenants), memberships and roles, invitations, the request context every route uses, tenant scoping and PostgreSQL row-level security, per-user and per-workspace limits, the audit trail; the sign-in, sign-up, invitation, workspace-switcher and members screens. The Day 1 access-code session moves here: the judge code becomes a guest session, the team code a sign-up gate |
| **Paths** | `backend/src/modules/identity/**` (routes, services, password hashing, session store, the access plugin, `requireProject`), `database/src/tenant.ts` (`withTenant`, `withSystem`), `database/src/schema/identity.ts`, `backend/test/isolation/` (the T-25 suite), `frontend/src/features/identity/**`, `core/domain/src/schemas/identity.ts` (through contract PRs) |
| **Not here** | The first-run journey ([Onboarding](./14-onboarding.md)); live co-editing ([Collaboration](./12-collaboration.md)); LLM spend accounting itself ([Jobs](./08-jobs.md), [LLM](./09-llm.md)), to which this module only adds the workspace |
| **Design authority** | D-31 in [A§1.3](../../ARCHITECTURE.md#13-decision-register), [A§7.9](../../ARCHITECTURE.md#79-identity-tenancy-and-collaboration), A§12.1; [CONTRACTS §11](../CONTRACTS.md#11-planned-contracts-identity-tenancy-collaboration-and-onboarding) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `req.ctx`: `{ actor: { kind: 'user' \| 'guest', userId, sessionId }, workspace: { id, kind, role } }`, set before validation on every request | CONTRACTS §11.1 | Every server module |
| `requireProject(ctx, projectId, action)` and `requireWorkspace(ctx, action)`; `withTenant(ctx, fn)` for row-level security | CONTRACTS §11.1 | Every module with project-scoped routes or tables |
| Auth, `me`, workspace, member and invitation routes | CONTRACTS §11.2 | Identity screens, [Onboarding](./14-onboarding.md) |
| Membership events (removed, role changed) | CONTRACTS §11.1 | [Collaboration](./12-collaboration.md) closes live connections |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `projects` and every project-scoped table | [Editor](./04-editor.md) and the other modules | CONTRACTS §9 | IAM-02 adds `projects.workspace_id` itself, backfilled from `access_scope` |
| Ledger reservations | [Jobs](./08-jobs.md) | CONTRACTS §8 | IAM-08 adds the workspace column; the global $10 guard is unchanged |

## 3. Working independently

- **The seam lands first.** [IAM-02](#iam-02) maps the Day 1 access-code sessions to two system workspaces (Team, Judges) and gives every request a `req.ctx`. From then on, every module reads `req.ctx.workspace` instead of the access scope, and nothing waits for accounts.
- Screens are built against the fixtures from [IAM-01](#iam-01) (`core/domain/fixtures/api/me.*.json`, `workspaces.*.json`, `invitations.*.json`).
- A route in another module touches identity code in one place only: its `requireProject` call. The isolation suite ([IAM-06](#iam-06)) covers every such route, so a missing check fails CI.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [IAM-01](#iam-01) | Contracts: identity, workspaces and invitations | E4 | 1 h | D2 | planned | — |
| [IAM-02](#iam-02) | Request context and workspace scoping | E4 | 1.5 h | D2 | planned | — |
| [IAM-03](#iam-03) | Accounts and sessions | E4 | 2 h | D3 | planned | — |
| [IAM-04](#iam-04) | Workspaces, memberships and roles | E4 | 1.5 h | D3 | planned | — |
| [IAM-05](#iam-05) | Invitations | E4 | 1 h | D3 | planned | — |
| [IAM-06](#iam-06) | Row-level security and the isolation suite | E4 | 1.5 h | D4 | planned | — |
| [IAM-07](#iam-07) | Identity screens | E2 | 2.5 h | D4 | planned | — |
| [IAM-08](#iam-08) | Per-user and per-workspace limits | E4 | 1 h | D4 | planned | — |
| [IAM-09](#iam-09) | Audit view, admin reset links and session list | E4 | 2 h | — | P1 | — |

## 5. Tests and thresholds

- **Owns:** T-25 (new, hard): zero cross-tenant reads or writes in the isolation suite, covering every route with an ID, every SSE stream, the live document, job results, findings, traces, the LLM cache and recording replay.
- Auth tests: hashing parameters, constant-time comparison, generic errors, rate limits, session revocation on removal, the Origin check on state-changing requests.
- Migration test: the Day 1 team, judge and sample projects map to Team, Judges and templates with nothing lost; the Day 1 end-to-end suite passes unchanged after [IAM-02](#iam-02).

## 6. Reference

<a id="tenancy-model"></a>
### Design: tenancy, roles and isolation

**Tenancy model.**

- A **workspace** is the tenant. Every project belongs to exactly one workspace. Users join workspaces through memberships, with one role each. A session has one active workspace, switched in the header.
- **Templates** are the seeded samples (I1, B3, B4, B5, B6, B10-01): global, read-only, and copied into a workspace by "Use template" ([Onboarding](./14-onboarding.md)).
- **Day 1 data.** Projects with `access_scope='team'` move to a system workspace "Team" (`standard`), `'judge'` to "Judges" (`demo`), and `'sample'` rows become templates. Access-code sessions stay valid as guest sessions in those two workspaces.

**Roles.** A workspace always keeps at least one owner (`409 E_LAST_OWNER`).

| Action | Owner | Admin | Editor | Viewer | Judge guest |
|---|---|---|---|---|---|
| View projects, versions, runs, reports, findings and traces; preview locally in the browser | ✓ | ✓ | ✓ | ✓ | ✓ (Judges only) |
| Edit, save, rename, import; run scenarios; start AI jobs; apply; restore a version | ✓ | ✓ | ✓ | — | ✓ (jobs tagged `demo`) |
| Invite, change roles (never above their own), remove members | ✓ | ✓ (not owners) | — | — | — |
| Rename the workspace; transfer ownership | ✓ | — | — | — | — |
| Publish a recording for judges | ✓ | ✓ | — | — | — |

**Isolation, in three layers.**

1. **Request context.** The access plugin resolves the session cookie to `req.ctx` before validation. No route reads a workspace ID from the client.
2. **Scoped access.** Every project-scoped route calls `requireProject(ctx, projectId, action)`. It loads the project only where `workspace_id = ctx.workspace.id` and checks the role. A project in another workspace answers `404 E_NOT_FOUND`, never 403, so an ID reveals nothing (A§12.1).
3. **Row-level security, as defence in depth.** `projects` and the tenant tables have RLS policies on `workspace_id = current_setting('app.workspace_id', true)`; project-scoped child tables check through their project ([CONTRACTS §11.4](../CONTRACTS.md#114-planned-tables)). `withTenant(ctx, fn)` opens the transaction and sets `app.workspace_id` with `set_config(…, true)`. The application's database role does not own the tables and has no `BYPASSRLS`. Only the job dispatcher, sweeper and boot reclaim use `withSystem(fn)`, which sets `app.system = 'on'` for those claim queries; each job then runs under its own workspace.

`budget_ledger` (with a new `workspace_id` for attribution), `gateway_keys` and the templates hold no tenant data and stay outside RLS.

**Sessions, sign-up and judges.**

- Accounts use email and password. Passwords are hashed with Node's built-in `crypto.scrypt` (N = 2¹⁷, r = 8, p = 1, 16-byte salt, 64-byte key, `maxmem` 256 MiB), so no new dependency is added. Hashes are compared in constant time, and an unknown email still runs one hash, so timing does not reveal accounts. Passwords are 10–128 code points.
- The session cookie keeps its Day 1 form (`@fastify/secure-session`, HttpOnly, Secure, SameSite=Strict, 12 h), but now carries only `{ sid, issuedAt }`. The `sessions` row holds the user, the active workspace, the expiry and the revocation, so sign-out, removal and role changes take effect at once.
- **Sign-up is gated.** It is open on `local`. On the preview and T1 it needs an invitation or the team access code (`APP_ACCESS_CODE`), so strangers cannot use the public preview. No new environment variable.
- **Judges need no account.** The judge code (`JUDGE_ACCESS_CODE`, T1 only) opens a guest session in Judges, as on Day 1. Its jobs keep the `demo` tag ([GD-21]), and replays follow [GD-26].
- **No email at P0.** Invitations are links the inviter copies. A password reset is an admin-issued one-time link (P1, [IAM-09](#iam-09)). OAuth and SSO are Won't ([A§14.5](../../ARCHITECTURE.md#delivery-scope)).

**Limits and audit.**

- Rate limits move from the session to the user and the workspace: 300 requests per minute per user, AI jobs 10 per 10 minutes per user and 30 per workspace, and sign-in 5 failures per 10 minutes per IP and per email.
- **LLM spend.** The global $10 ledger stays the hard cap (T-16). Reservations carry the workspace, and each workspace has a soft quota (`llm_quota_micro_usd`; the Judges workspace holds the demo reserve), refused with `429 E_WORKSPACE_QUOTA` before any paid call.
- `audit_events` records failed sign-ins, membership and role changes, invitations, published recordings, AI applies and restores.

<a id="access-sessions-and-scopes"></a>
### Access, sessions and scopes ([GD-4], [GD-5])

*This is the access model as built on Day 1. [IAM-02](#iam-02) maps these sessions to the Team and Judges workspaces, and [IAM-03](#iam-03) replaces the team code with accounts; the judge path stays as described.*

- **Login.** `POST /api/session {accessCode}` compares SHA-256 digests of the submitted code and of `APP_ACCESS_CODE` with `crypto.timingSafeEqual` (scope `team`). On T1 it does the same against `JUDGE_ACCESS_CODE` (scope `judge`, accepted only when `APP_ENV=crest`).
- **Cookie.** On success, set the `@fastify/secure-session` cookie `sc_session`: HttpOnly, SameSite=Strict, Path=/, Max-Age 43,200, and Secure unless `APP_ENV=local`. The payload is `{sid, scope, issuedAt}`, where `sid` is 128 random bits used as the rate-limit and trace key. The key is the 32 bytes decoded from `SESSION_SECRET` (base64).
- **Expiry.** The server rejects payloads older than 12 h, whatever the browser does with the cookie.
- **Scope checks.** Every project-scoped read, write, job, event stream, trace, cache lookup and export check looks the project up with `WHERE id = $1 AND access_scope IN ($scope, 'sample')`.
  - **Writes:** require `access_scope = $scope`. A sample or a foreign project returns `404 E_NOT_FOUND`, so existence is never revealed.
  - **Samples:** "Load a sample" (`POST /api/projects {sample}`) copies the seeded document into a new project in the caller's scope.
- **Judge tag** [GD-21]. Every job created by a `judge` session is tagged `demo`, which gives it queue priority and access to the demo reserve. Team sessions cannot set the tag. During the demo the presenter is logged in with the judge code (ROADMAP pre-demo checklist).
- **Recordings** [GD-26]. A judge session lists and replays only recordings the team has **published** (`visibility = 'judge'`, [CONTRACTS.md](../CONTRACTS.md) §5.13). A replay always writes into a project of the session's own scope, such as a fresh judge sample copy, so project isolation is never relaxed. The fallback is a judge-scoped demo project that the presenter creates from the samples before the demo and that later judge sessions reuse.

## 7. Slice specifications

<a id="iam-01"></a>
### IAM-01 · Contracts: identity, workspaces and invitations (1 h)

*New in the module-wise plan · assignee E4 · due D2*

A contract PR: `core/domain`, fixtures and CONTRACTS.md only.

- **What.**
  - `core/domain/src/schemas/identity.ts`: `User`, `Workspace` (`kind: 'standard' | 'demo'`), `Role` (`owner | admin | editor | viewer`), `Membership`, `Invitation` (never the token), `SessionInfo` (`kind: 'user' | 'guest'`), `Me`, `AuditEvent`, and the request and response schemas of [CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes).
  - Error codes `E_INVALID_CREDENTIALS` (401), `E_EMAIL_TAKEN` (409), `E_WEAK_PASSWORD` (422), `E_INVITE_INVALID` (404), `E_FORBIDDEN_ROLE` (403), `E_LAST_OWNER` (409) and `E_WORKSPACE_QUOTA` (429); ID prefixes `usr_`, `wsp_`, `mbr_`, `inv_`, `ses_` and `aud_` added to GD-11.
  - Fixtures: `core/domain/fixtures/api/me.user.json`, `me.guest.json`, `workspaces.list.json`, `workspace.members.json`, `invitation.preview.json` and one sample per new error code.
  - Move the identity types from CONTRACTS §11 into §2–§4 as they become real; routes and DDL move with IAM-02 to IAM-05.
- **Acceptance.** Contract checks 1–3 pass with the new fixtures, and [IAM-07](#iam-07) and [ONB-05](./14-onboarding.md#onb-05) can be built from these fixtures alone.

<a id="iam-02"></a>
### IAM-02 · Request context and workspace scoping (1.5 h)

*New in the module-wise plan · assignee E4 · due D2*

- **What.**
  - **Migration.** A `workspaces` table with two system workspaces, Team (`standard`) and Judges (`demo`); `projects.workspace_id` (not null, foreign key), backfilled from `access_scope`; the seeded samples become templates (`workspace_id` null, `is_template` true). Update the CONTRACTS §9 DDL and `TABLE_COUNT` in `database/test/schema-contract.test.ts` in the same PR (contract check 13), as every later table in this scope does.
  - **Context.** The access plugin sets `req.ctx` on every request. Day 1 access-code sessions map to Team or Judges with the `editor` role.
  - **Helpers.** `requireProject(ctx, projectId, action)` and `withTenant(ctx, fn)`. Switch every existing route and job from `access_scope` to `ctx.workspace`: the project list, open and rename, versions, runs, scenarios, jobs, SSE, traces, recordings and import. A template copy goes into the caller's workspace.
- **Tests.** A Team session cannot list, open or stream a Judges project (404). The list is scoped. Templates are listed for both and copied into the caller's workspace. The Day 1 end-to-end suite passes unchanged.
- **Acceptance.** Every Day 1 checkpoint still passes on the preview, and no route reads `access_scope`.

<a id="iam-03"></a>
### IAM-03 · Accounts and sessions (2 h)

*New in the module-wise plan · assignee E4 · due D3*

- **What.**
  - `users`, `sessions` and `audit_events` tables (migration and CONTRACTS §9 DDL in this PR); failed sign-ins are the first audit events.
  - `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/me` ([CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes)). Sign-up without an invitation creates a workspace "<name>'s workspace" with the user as owner; [ONB-05](./14-onboarding.md#onb-05) lets them rename it.
  - Hashing, comparison, the sign-up gate and the cookie as in the [design](#tenancy-model); the session ID rotates on sign-in.
  - An Origin check on every state-changing request; pino redacts `*.password`, `*.token` and `*.invitationToken`, and logs an email only as a hash prefix.
- **Tests.**
  - A wrong password and an unknown email give the same `401 E_INVALID_CREDENTIALS` with similar timing.
  - Five failures per IP or per email in 10 minutes → `429 E_RATE_LIMITED`.
  - Sign-out revokes the session; an expired or revoked session → 401.
  - A password under 10 or over 128 code points → `422 E_WEAK_PASSWORD`; a duplicate email → `409 E_EMAIL_TAKEN`.
  - Without the team code or an invitation, sign-up on `preview` → `401 E_ACCESS_DENIED`.
- **Acceptance.** Sign up, sign out and sign in again on the preview. The judge code still opens a guest session.

<a id="iam-04"></a>
### IAM-04 · Workspaces, memberships and roles (1.5 h)

*New in the module-wise plan · assignee E4 · due D3*

- **What.**
  - A `memberships` table (migration and CONTRACTS §9 DDL in this PR).
  - `GET /api/workspaces`, `POST /api/workspaces`, `PATCH /api/workspaces/:id`, `PUT /api/me/active-workspace`, `GET /api/workspaces/:id/members`, `PATCH /api/workspaces/:id/members/:userId` and `DELETE /api/workspaces/:id/members/:userId`.
  - The role table in the [design](#tenancy-model), enforced by `requireProject` and `requireWorkspace`.
  - Removing a member or changing a role revokes that member's sessions in the workspace and emits a membership event, which [Collaboration](./12-collaboration.md) uses to close live connections.
- **Tests.** A viewer gets 200 on read routes and `403 E_FORBIDDEN_ROLE` on every write and job. An admin cannot change an owner. Removing or demoting the last owner → `409 E_LAST_OWNER`. A removed member's next request → 401, or 404 on the workspace's projects.
- **Acceptance.** Switching workspace in the header lists only that workspace's projects.

<a id="iam-05"></a>
### IAM-05 · Invitations (1 h)

*New in the module-wise plan · assignee E4 · due D3*

- **What.**
  - An `invitations` table (migration and CONTRACTS §9 DDL in this PR).
  - `POST /api/workspaces/:id/invitations` (`role`, optional `email` and `projectId`; 7-day expiry; single use) returns the link once; list and revoke.
  - `GET /api/invitations/:token` without a session (workspace name, inviter, role, expiry; rate-limited) and `POST /api/invitations/:token/accept` with one.
  - The token is 32 random bytes in the link and only its SHA-256 is stored. Audit events for create, accept and revoke.
- **Tests.** An expired, used, revoked or unknown token → `404 E_INVITE_INVALID`. Accepting twice as the same user is idempotent. An editor cannot invite (403).
- **Acceptance.** An owner copies an invitation link; the teammate signs up through it and lands in the workspace, and in the project if the invitation named one.

<a id="iam-06"></a>
### IAM-06 · Row-level security and the isolation suite (1.5 h)

*New in the module-wise plan · assignee E4 · due D4*

- **What.**
  - Enable row-level security on `projects` and on every project-scoped table, with the policies in [CONTRACTS §11.4](../CONTRACTS.md#114-planned-tables).
  - `withSystem(fn)` for the job dispatcher, sweeper and boot reclaim only. The job runner sets the job's own workspace before it runs the pipeline.
  - The application's database role stops owning the tables (migration and grants; `database/init` updated).
- **Tests (T-25).** An isolation suite creates two workspaces with one project each. For every route with an ID, every SSE stream, the live document, job results, findings, traces, the LLM cache and recording replay, a member of A gets 404 for B's resource. A raw query under A's context returns no row of B, and a job of B runs under B's context.
- **Acceptance.** T-25 is green in CI and listed as a hard gate.

<a id="iam-07"></a>
### IAM-07 · Identity screens (2.5 h)

*New in the module-wise plan · assignee E2 · due D4*

- **What.**
  - `/signin` (it replaces the Day 1 `/login` page and keeps a "Judge access" link for the judge code on T1), `/signup` (the access-code field only when the server asks for it), `/invite/:token`, the header workspace switcher and account menu (sign out), and `/settings/workspace` (members with roles, an invitation link with Copy, revoke).
  - Built first against the [IAM-01](#iam-01) fixtures. Names render as plain text; every control is keyboard and screen-reader accessible; errors appear inline.
- **Tests.** End to end: sign up, create an invitation, sign up through the link in a second browser, and both see the shared project; a viewer sees read-only controls.
- **Acceptance.** The flow runs on the preview with a clean console (CSP).

<a id="iam-08"></a>
### IAM-08 · Per-user and per-workspace limits (1 h)

*New in the module-wise plan · assignee E4 · due D4*

- **What.**
  - Rate-limit keys move to the user and the workspace: [GD-16]'s limits per user, AI jobs 10 per 10 minutes per user and 30 per workspace.
  - `budget_ledger.workspace_id`; a per-workspace soft quota checked at reservation (`429 E_WORKSPACE_QUOTA`), with the demo reserve held by the Judges workspace.
  - `GET /api/budget` adds the active workspace's spend beside the global figures.
- **Tests.** One user's traffic does not throttle another's. A workspace over its quota is refused before any paid call. T-16 still holds globally.
- **Acceptance.** `/api/budget` shows global and workspace spend; fixture mode is unchanged.

<a id="iam-09"></a>
### IAM-09 · Audit view, admin reset links and session list (P1, about 2 h)

*New in the module-wise plan · assignee E4 · P1, not scheduled*

- `GET /api/workspaces/:id/audit` with a simple list for owners and admins.
- An admin-issued one-time password-reset link (no email).
- "Your sessions" with revoke.
- Drop the `projects.access_scope` column once nothing reads it.
