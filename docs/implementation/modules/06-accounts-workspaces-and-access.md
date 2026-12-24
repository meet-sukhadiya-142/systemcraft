# 06 · Accounts, workspaces and access (IAM, ACC)

> **In one line:** who a user is, which workspace (tenant) they are working in, what their role lets them do, and the guarantee that one workspace can never read or change another's data. A new user signs up in one short form and lands in their own workspace; a teammate joins through a copied link; judges keep their one-code access path. In the extended release, people also look after their own accounts: recover a password, verify and change an email, change a password or name, export their data and delete the account.
>
> Area: Foundation · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** the core release is built (IAM-01 to IAM-08, IAM-09 without reset links); the ACC slices are not. See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

SystemCraft is used by teams, so every diagram must belong to a team and stay private to it. This module replaces the shared team access code with real accounts and makes the **workspace** the tenant: every project belongs to one workspace, people join it through memberships with one role, and three independent layers (request context, scoped access, PostgreSQL row-level security) stop any cross-tenant read or write. It is built so that onboarding is nearly effortless (sign up, and you are in your own workspace; open an invitation link, and you are in your team's), and so that a workspace owner can set up their team without help. Judges never need an account. It serves the architecture score (15%: multi-tenancy and isolation, hard threshold T-25) and the UX score (15%: an easy first run).

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| Users, email and password sign-up and sign-in, server-side sessions and their revocation | The first-run journey: welcome step, start screen, tour, checklist ([15 Onboarding and templates](./15-onboarding-and-templates.md)) |
| Workspaces (tenants), memberships, roles and the workspace switcher | Live co-editing and closing live connections ([16 Real-time collaboration](./16-real-time-collaboration.md)) |
| Invitations as single-use copied links | LLM spend accounting itself ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md), [09 AI gateway and providers](./09-ai-gateway-and-providers.md)); this module only adds the workspace to it |
| The request context (`req.ctx`) every route uses; `requireProject`, `requireWorkspace`, `withTenant`, `withSystem` | The settings resolver, feature availability, platform administrator role and workspace lifecycle (suspend, delete, purge) ([07 Settings and administration](./07-settings-and-administration.md)) |
| Tenant scoping, row-level security and the isolation suite (T-25) | Workspace AI provider keys ([09 AI gateway and providers](./09-ai-gateway-and-providers.md), KEY slices) |
| Per-user and per-workspace rate limits and the workspace LLM soft quota | Queue fairness and provider limits ([01 Platform and operations](./01-platform-and-operations.md), OPS slices) |
| The audit trail (`audit_events`) and its workspace view | The access-code login route and cookie plumbing as first built ([01 Platform and operations](./01-platform-and-operations.md), [PLT-05](./01-platform-and-operations.md#plt-05)); this module takes them over |
| The judges' guest path (judge access code → Judges workspace) | Publishing and replaying recordings themselves ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Sign-in, sign-up, invitation, workspace switcher and members screens | |
| *Extended:* the email port, account tokens, password recovery, email verification, profile, password and email change, account deletion and data export, account screens | |
| *Later:* multi-factor authentication and personal access tokens | OAuth and single sign-on (Won't, [A§14.5](../../ARCHITECTURE.md#delivery-scope)) |

**Code this module owns.** `backend/src/modules/identity/**` (routes, services, password hashing, session store, the access plugin, `requireProject`), `database/src/tenant.ts` (`withTenant`, `withSystem`), `database/src/schema/identity.ts`, `backend/test/isolation/` (the T-25 suite), `frontend/src/features/identity/**`, `core/domain/src/schemas/identity.ts` (through contract pull requests). Extended: `backend/src/modules/accounts/**`, `database/src/schema/accounts.ts`, `core/domain/src/schemas/accounts.ts`, `frontend/src/features/accounts/**`.

**Design authority.** D-31 and D-36 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [A§7.9](../../ARCHITECTURE.md#79-identity-tenancy-and-collaboration), A§12.1; [PLATFORM §3](../../PLATFORM-ARCHITECTURE.md#3-authentication-and-authorisation) and [§4](../../PLATFORM-ARCHITECTURE.md#4-multi-tenancy); [CONTRACTS §11](../CONTRACTS.md#11-planned-contracts-identity-tenancy-collaboration-and-onboarding) and [§12.4–§12.6](../CONTRACTS.md#124-proposed-tables).

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| IAM-FR-01 | Give every request a server-side request context (`req.ctx`: actor and active workspace with role), set before validation; no route reads a workspace ID from the client | Must | D-31, CONTRACTS §11.1 |
| IAM-FR-02 | Make the workspace the tenant: every project belongs to exactly one workspace; seeded samples become global, read-only templates copied into a workspace by "Use template" | Must | D-31, PLATFORM §4.1 |
| IAM-FR-03 | Let a person sign up with only an email, a name and a password (plus the team access code only if an administrator turned that gate on and no invitation is present), and create their own workspace "<name>'s workspace" with them as owner, so they reach the start screen with no further set-up | Must | D-31, CONTRACTS §11.2, User request |
| IAM-FR-04 | Gate sign-up with the `auth.signup` setting: open by default on every deployment; an administrator may require an invitation or the team access code (`APP_ACCESS_CODE`) | Must | D-31, D-46 |
| IAM-FR-05 | Sign in and sign out with email and password, using revocable server-side sessions that rotate their ID at sign-in | Must | D-31, PLATFORM §3.4 |
| IAM-FR-06 | Give the same response and similar timing for a wrong password and an unknown email, and throttle failed sign-ins (5 per 10 minutes per IP and per email) | Must | D-31, PLATFORM §3.6 |
| IAM-FR-07 | Let a user belong to several workspaces with one role each (owner, admin, editor, viewer), create another workspace with just a name, and switch the active workspace from the header | Must | D-31, PLATFORM §4.2, User request |
| IAM-FR-08 | Enforce the role table on every route; never let a role be granted above the granter's own; always keep at least one owner | Must | D-31 |
| IAM-FR-09 | Let owners and admins create single-use invitation links (optional email and project, at most 7 days), list and revoke them; a person who opens the link signs up or signs in and lands in the workspace, and in the project if one was named | Must | D-31, User request |
| IAM-FR-10 | Apply removal and role changes at once: revoke the member's sessions in that workspace and emit a membership event so live connections close | Must | D-31, D-32 |
| IAM-FR-11 | Resolve a project only inside the active workspace; another workspace's ID answers `404 E_NOT_FOUND`, never `403` | Must | D-31, A§12.1 |
| IAM-FR-12 | Enforce row-level security on `projects` and every project-scoped table under a database role that owns no table and cannot bypass it | Must | D-31 |
| IAM-FR-13 | Keep the judges' path: the judge access code (T1 only) opens a guest session in the Judges workspace, its jobs are tagged `demo`, and it replays only published recordings | Must | D-31, GD-21, GD-26 |
| IAM-FR-14 | Key rate limits by user and workspace (300 requests per minute per user; AI jobs 10 per 10 minutes per user and 30 per workspace) | Must | D-31, GD-16 |
| IAM-FR-15 | Attribute LLM spend to the workspace and refuse a reservation over the workspace's soft quota with `429 E_WORKSPACE_QUOTA`, while the global $10 cap stays the hard limit | Must | D-31, T-16 |
| IAM-FR-16 | Record audit events for failed sign-ins, membership and role changes, invitations, published recordings, AI applies and restores | Must | D-31 |
| IAM-FR-17 | Offer to switch workspace when a user opens a link to a project in another workspace they belong to | Must | PLATFORM §4.2 |
| IAM-FR-18 | Show owners and admins the workspace audit list; let a user list and revoke their own sessions; drop `projects.access_scope` once nothing reads it | Should | D-31 (IAM-09) |
| IAM-FR-19 | Issue one-time password-reset links without email | Should | D-31 (IAM-09), narrowed by D-36 (see [P-06-03](#proposals-for-review)) |
| ACC-FR-01 | Send account emails through one email port with a `file` transport (local only) and an `smtp` transport, as deduplicated, retried system jobs whose payload never holds a token | Later | D-36, PLATFORM §3.3 |
| ACC-FR-02 | Let a user recover a forgotten password through a single-use emailed link, without revealing whether an email is registered; a reset revokes every session | Later | D-36 |
| ACC-FR-03 | Fall back to platform-administrator-issued reset links (`auth.recovery = admin_link`) when no email transport is configured | Later | D-36 |
| ACC-FR-04 | Let a user change their name, their password (needs the current one; ends other sessions) and their email (needs the password; confirmed by a link to the new address; notice to the old) | Later | D-36 |
| ACC-FR-05 | Optionally require a verified email before inviting others (`auth.requireEmailVerification`, off by default) | Later | D-36 |
| ACC-FR-06 | Let a user export their data as JSON and delete their account without losing any workspace content | Later | D-36 |
| ACC-FR-07 | Provide forgot-password, reset-password, verify-email and Account (Profile, Security, Data) screens | Later | D-36 |
| ACC-FR-08 | Offer multi-factor authentication (TOTP) and personal access tokens scoped to one workspace | Later | D-36 (M2+) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| IAM-NFR-01 | Isolation (hard) | T-25: zero cross-tenant reads or writes in the isolation suite, covering every route with an ID, every SSE (server-sent events) stream, the live document, job results, findings, traces, the LLM cache and recording replay. Extended release: M-01 extends it to every new route, stream and table |
| IAM-NFR-02 | Password storage | Node's built-in `crypto.scrypt`, N = 2¹⁷, r = 8, p = 1, 16-byte salt, 64-byte key, `maxmem` 256 MiB; constant-time comparison; no new dependency |
| IAM-NFR-03 | No account enumeration | Sign-in, recovery and verification responses and timings are the same for known and unknown emails (an unknown email still runs one hash) |
| IAM-NFR-04 | Request forgery | An Origin check on every state-changing request and on the WebSocket upgrade |
| IAM-NFR-05 | Session revocation | Immediate: every request reads the `sessions` row, so sign-out, removal, role change, reset and deletion take effect on the next request |
| IAM-NFR-06 | Logging | pino redacts `*.password`, `*.token` and `*.invitationToken`; an email is logged only as a SHA-256 prefix; passwords, tokens and email addresses never appear in clear text (REPO §9) |
| IAM-NFR-07 | Tokens | Invitation, reset, verification and email-change tokens are 32 random bytes (base64url); only their SHA-256 is stored; single use; never logged |
| IAM-NFR-08 | Onboarding speed | Sign-up form to start screen in one submit; contributes to T-27 (median under 3 minutes from sign-up to the first verified result) |
| IAM-NFR-09 | Accessibility | Every identity and account control works with the keyboard alone and announces errors to screen readers; errors appear inline; names render as plain text |
| IAM-NFR-10 | Content security | Identity screens run with a clean console under the CSP (content security policy) |

### 1.5 Configuration

Environment variables are deployment configuration (set by operators, read at start-up). Settings are runtime values resolved by [07 Settings and administration](./07-settings-and-administration.md); until its store exists they resolve to the code default shown. Security floors are code constants on purpose ([PLATFORM §13.1](../../PLATFORM-ARCHITECTURE.md#131-tiers-d-41)).

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `APP_ENV` | Env var | `local` | `local`, `preview`, `crest` | Opens sign-up on `local`; `Secure` cookie flag off only on `local`; the judge code is accepted only on `crest` |
| `APP_ACCESS_CODE` | Env var (secret) | none (required) | 8+ characters on `local`; 20+ random characters elsewhere | The team code: used at sign-up only when `auth.signup` is `invite_or_code` (D-46), and a guest session in Team |
| `JUDGE_ACCESS_CODE` | Env var (secret) | absent | 20+ random characters; T1 only | Opens a guest session in Judges |
| `SESSION_SECRET` | Env var (secret) | none (required) | 32 bytes, base64 | Encrypts the session cookie |
| `EMAIL_TRANSPORT` | Env var | none | `file` (only on `local`), `smtp` | *Extended.* Which email adapter is used; `file` elsewhere refuses start-up |
| `SMTP_URL` | Env var (secret) | none | An SMTP URL | *Extended.* Without it, `auth.recovery` defaults to `admin_link` |
| `EMAIL_FROM` | Env var | none | An address | *Extended.* Sender of account emails |
| `PUBLIC_BASE_URL` | Env var | none | An origin | *Extended.* Base of every link in an email |
| `auth.signup` | Platform setting | `open` (D-46) | `open`, `invite_or_code` or `invite_only` on every deployment | The sign-up gate |
| `auth.sessionHours` | Platform setting | 12 | 1–24 | Absolute session lifetime |
| `auth.passwordMinLength` | Platform setting | 10 | 10–64 | Never below the code floor of 10 |
| `auth.requireEmailVerification` | Platform setting | false | true or false | *Extended.* A verified email is needed before inviting others |
| `auth.recovery` | Platform setting | `email` when an email transport is configured (`smtp`, or `file` on `local`); otherwise `admin_link` | `email`, `admin_link`, `off` | *Extended.* Recovery path |
| `features.passwordRecovery` | Platform setting | true | true or false | *Extended.* Kill switch for recovery |
| `limits.apiPerUserPerMin` | Platform setting | 300 | 60–1,200 | General API rate limit per user (GD-16) |
| `limits.aiJobsPerUserPer10Min`, `limits.aiJobsPerWorkspacePer10Min` | Platform setting | 10, 30 | 1–30, 1–300 | AI job rate limits |
| `workspace.defaultInviteRole` | Workspace setting | `editor` | `editor`, `viewer` | The role pre-selected when creating an invitation |
| `workspaces.llm_quota_micro_usd` | Data (per workspace row) | null (no soft quota); the Judges workspace holds the demo reserve | ≥ 0 | Workspace soft LLM quota checked at reservation |
| Password length | Code constant | — | 10–128 code points | Security floor; also refused when equal to the email |
| Sign-in throttle | Code constant | 5 failures per 10 minutes per IP and per email | — | Security floor |
| Cookie flags | Code constant | HttpOnly, Secure (not on `local`), SameSite=Strict, Path=/ | — | Security floor |
| Token lifetimes | Code constant | Invitation 7 days (at most); reset 30 minutes; verification and email change 24 hours | — | From minting |
| Recovery and resend limits | Code constant | Recovery 5 per hour per IP and per email; verification resend 3 per hour | — | *Extended* |
| Email job retries | Code constant | 5 attempts with backoff (about an hour) | — | *Extended* |

### 1.6 Acceptance criteria

1. A person on the preview signs up with an email and a password only and lands on the start screen in their own workspace, as owner, with no further step (IAM-FR-03, IAM-FR-04; AUTH-01).
2. An owner copies an invitation link; a teammate signs up through it in a second browser, lands in the workspace (and in the named project) with the invited role and no welcome step, and both see the shared project (IAM-FR-09; AUTH-02).
3. A wrong password and an unknown email both give `401 E_INVALID_CREDENTIALS` with similar timing; five failures per IP or per email in 10 minutes give `429 E_RATE_LIMITED` (IAM-FR-06; AUTH-04, AUTH-05).
4. Sign-out revokes the session; an expired or revoked session gives `401` (IAM-FR-05; AUTH-03, AUTH-06).
5. A viewer gets `200` on read routes and `403 E_FORBIDDEN_ROLE` on every write and job; removing or demoting the last owner gives `409 E_LAST_OWNER` (IAM-FR-08; AUTH-15).
6. A removed member's next request gives `401`, or `404` on the workspace's projects, and their live connection closes (IAM-FR-10; MTN-08).
7. The isolation suite is green in CI with zero cross-tenant reads or writes (IAM-FR-11, IAM-FR-12; T-25, MTN-01–MTN-08, MTN-14).
8. The judge code on T1 opens a guest session in Judges; its jobs are tagged `demo`; it lists only published recordings (IAM-FR-13).
9. One user's traffic does not throttle another's; a workspace over its quota is refused before any paid call; T-16 still holds globally (IAM-FR-14, IAM-FR-15).
10. *Extended.* A user recovers a forgotten password through the emailed link, and every old cookie then gets `401`; known and unknown emails look the same (ACC-FR-02; AUTH-07–AUTH-09).
11. *Extended.* A user changes name, password and email without an administrator; a password change ends the other sessions (ACC-FR-04; AUTH-11, AUTH-12).
12. *Extended.* Deleting an account keeps every authored version, comment and approval, shown as "Deleted user"; the last owner of a workspace cannot delete their account (ACC-FR-06; AUTH-14).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | The Fastify skeleton, the access-code session route and cookie ([PLT-05](./01-platform-and-operations.md#plt-05)), migrations | CONTRACTS §5.1, §9 | — (needed first) |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | `projects` and every project-scoped table | CONTRACTS §9 | [IAM-02](#iam-02) adds `projects.workspace_id` itself |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Ledger reservations; the system job queue (extended `email` jobs) | CONTRACTS §8, §12.6 | [IAM-08](#iam-08) adds the workspace column; `EMAIL_TRANSPORT=file` sends synchronously in tests |
| Uses | [07 Settings and administration](./07-settings-and-administration.md) | `auth.*`, `limits.*`, `features.passwordRecovery`; `requirePlatformAdmin` for admin reset links | PLATFORM §13.4, CONTRACTS §12.5 | The code defaults in §1.5 |
| Used by | Every server module | `req.ctx`, `requireProject`, `requireWorkspace`, `withTenant` | CONTRACTS §11.1 | — |
| Used by | [15 Onboarding and templates](./15-onboarding-and-templates.md) | `GET /api/me`, workspace rename, invitations | CONTRACTS §11.2 | `core/domain/fixtures/api/me.*.json` |
| Used by | [16 Real-time collaboration](./16-real-time-collaboration.md) | Membership events (removed, role changed) to close live connections | CONTRACTS §11.1 | — |
| Used by | [07 Settings and administration](./07-settings-and-administration.md) | Workspaces, memberships, `audit_events`, session revocation | CONTRACTS §11 | — |
| Used by | [14 Requirements and design review](./14-requirements-and-design-review.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md), [17 Community sharing](./17-community-sharing.md) | Members, roles, `requireProject`; *extended:* the email port for notifications ([REQ-07](./14-requirements-and-design-review.md#req-07)) | CONTRACTS §11, §12.6 | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Workspace | The tenant. Owns projects; people join through memberships. Kind `standard` or `demo` (the Judges workspace) |
| Membership | A user's place in a workspace, with exactly one role |
| Role | `owner`, `admin`, `editor` or `viewer` within one workspace |
| Active workspace | The one workspace a session works in; switched from the header |
| Guest session | A session without a user: the access-code path into Team or Judges |
| Request context (`req.ctx`) | `{ actor: { kind: 'user' \| 'guest', userId, sessionId }, workspace: { id, kind, role } }`, built by the server from the session row |
| RLS | Row-level security: PostgreSQL policies that filter rows by `app.workspace_id` |
| `withTenant` / `withSystem` | Transaction helpers that set the workspace context, or system mode for a few claim queries |
| Template | A seeded sample project (I1, B3, B4, B5, B6, B10-01): global, read-only, copied into a workspace |
| Sign-up gate | The `auth.signup` setting: open by default (D-46), or an invitation or the team code when an administrator chooses |
| Membership event | `member_removed` or `role_changed`, used to close live connections |
| Account token | *Extended.* A single-use token for password reset, email verification or email change |
| Email port | *Extended.* `EmailTransport` with `file` and `smtp` adapters |
| Tombstone | *Extended.* A deleted user's row kept with name "Deleted user" and email and hash cleared |

<a id="tenancy-model"></a>
### 2.2 Design: tenancy, roles and isolation

**Tenancy model.**

- A **workspace** is the tenant. Every project belongs to exactly one workspace. Users join workspaces through memberships, with one role each. A session has one active workspace, switched in the header.
- **Templates** are the seeded samples (I1, B3, B4, B5, B6, B10-01): global, read-only, and copied into a workspace by "Use template" ([15 Onboarding and templates](./15-onboarding-and-templates.md)).
- **Access-code data.** If projects were created under the access-code model before [IAM-02](#iam-02) lands, projects with `access_scope='team'` move to a system workspace "Team" (`standard`), `'judge'` to "Judges" (`demo`), and `'sample'` rows become templates. Access-code sessions stay valid as guest sessions in those two workspaces.

**Roles.** A workspace always keeps at least one owner (`409 E_LAST_OWNER`).

| Action | Owner | Admin | Editor | Viewer | Judge guest |
|---|---|---|---|---|---|
| View projects, versions, runs, reports, findings and traces; preview locally in the browser | ✓ | ✓ | ✓ | ✓ | ✓ (Judges only) |
| Edit, save, rename, import; run scenarios; start AI jobs; apply; restore a version | ✓ | ✓ | ✓ | — | ✓ (jobs tagged `demo`) |
| Invite, change roles (never above their own), remove members | ✓ | ✓ (not owners) | — | — | — |
| Rename the workspace; transfer ownership | ✓ | — | — | — | — |
| Publish a recording for judges | ✓ | ✓ | — | — | — |

The full permission matrix for the extended release, including platform administrators and workspace settings, is [PLATFORM §3.2](../../PLATFORM-ARCHITECTURE.md#32-permission-matrix). Who renames a workspace differs between this table and CONTRACTS §11.2 (IN-1, [P-06-01](#proposals-for-review)).

**Isolation, in three layers.**

1. **Request context.** The access plugin resolves the session cookie to `req.ctx` before validation. No route reads a workspace ID from the client.
2. **Scoped access.** Every project-scoped route calls `requireProject(ctx, projectId, action)`. It loads the project only where `workspace_id = ctx.workspace.id` and checks the role. A project in another workspace answers `404 E_NOT_FOUND`, never `403`, so an ID reveals nothing (A§12.1).
3. **Row-level security, as defence in depth.** `projects` and the tenant tables have RLS policies on `workspace_id = current_setting('app.workspace_id', true)`; project-scoped child tables check through their project ([CONTRACTS §11.4](../CONTRACTS.md#114-planned-tables)). `withTenant(ctx, fn)` opens the transaction and sets `app.workspace_id` with `set_config(…, true)`. The application's database role does not own the tables and has no `BYPASSRLS`. Only the job dispatcher, sweeper and boot reclaim use `withSystem(fn)`, which sets `app.system = 'on'` for those claim queries; each job then runs under its own workspace. (The extended release adds the purge job, [07](./07-settings-and-administration.md#adm-04).)

`budget_ledger` (with a new `workspace_id` for attribution), `gateway_keys` and the templates hold no tenant data and stay outside RLS. In the extended release the same rules cover every new table: data crosses a workspace boundary only as an explicit copy (template, community post, JSON import), and an ID from another project, even in the same workspace, answers `404` ([PLATFORM §4.4](../../PLATFORM-ARCHITECTURE.md#44-isolation)).

### 2.3 Sessions, sign-up and judges

- **Accounts** use email and password. Passwords are hashed with Node's built-in `crypto.scrypt` (N = 2¹⁷, r = 8, p = 1, 16-byte salt, 64-byte key, `maxmem` 256 MiB), so no new dependency is added. Hashes are compared in constant time, and an unknown email still runs one hash, so timing does not reveal accounts. Passwords are 10–128 code points and may not equal the email.
- **The session cookie** keeps the access-code form (`@fastify/secure-session`, HttpOnly, Secure, SameSite=Strict, 12 h), but carries only `{ sid, issuedAt }`. The `sessions` row holds the user, the active workspace, the expiry and the revocation, so sign-out, removal and role changes take effect at once.
- **Rotation.** A new session ID at sign-in (and, extended, at password change and email change).
- **Expiry in the app.** A request on an expired or revoked session returns `401 E_UNAUTHENTICATED`. The app keeps unsaved edits in memory (EDT-01), sends the user to sign-in with the current same-origin path, and returns there afterwards, in the active workspace. Any other return target is ignored, and the app opens the start screen.
- **Sign-up is open by default** (D-46): email and password only on every deployment, so local and the VM behave the same. An administrator can require an invitation or the team access code (`APP_ACCESS_CODE`) through `auth.signup`. No new environment variable.
- **Judges need no account.** The judge code (`JUDGE_ACCESS_CODE`, T1 only) opens a guest session in Judges. Its jobs keep the `demo` tag (GD-21), and replays follow GD-26 (see [§2.4](#access-sessions-and-scopes)).
- **No email in the core release.** Invitations are links the inviter copies. A password reset is a one-time link issued without email ([IAM-09](#iam-09), Should). OAuth and SSO are Won't ([A§14.5](../../ARCHITECTURE.md#delivery-scope)).
- **Why cookies, not JWT (JSON Web Tokens).** The only client is the same-origin single-page app. A cookie session revokes immediately (row lookup), is unreadable by scripts, and needs no signing keys or refresh endpoint. Tokens become appropriate only for a programmatic API, which will use personal access tokens ([ACC-07](#acc-07)) ([PLATFORM §3.4](../../PLATFORM-ARCHITECTURE.md#34-sessions-and-tokens-d-36)).

**Easy onboarding, end to end.**

```text
 first visit ─▶ /signup {email, name, password, accessCode? (only if the server asks)}
                 └─▶ own workspace "<name>'s workspace" (owner) ─▶ welcome step (ONB-05) ─▶ start screen
 invitation link ─▶ /invite/:token (workspace, inviter, role, expiry) ─▶ sign up or sign in ─▶ accept
                 └─▶ that workspace becomes active, and the named project opens; no welcome step, no access code
 judge (T1) ─▶ /signin → "Judge access" ─▶ judge code ─▶ guest session in Judges (ONB-09 quick start)
```

A tenant administrator configures their workspace from one page, `/settings/workspace`: members with roles, invitation links with Copy, and revoke ([IAM-07](#iam-07)); in the extended release the same page adds the workspace policies and usage ([ADM-07](./07-settings-and-administration.md#adm-07)).

<a id="access-sessions-and-scopes"></a>
### 2.4 Access, sessions and scopes (GD-4, GD-5)

*This is the access-code model, built first by [PLT-05](./01-platform-and-operations.md#plt-05). [IAM-02](#iam-02) maps these sessions to the Team and Judges workspaces, and [IAM-03](#iam-03) replaces the team code with accounts; the judge path stays as described.*

- **Login.** `POST /api/session {accessCode}` compares SHA-256 digests of the submitted code and of `APP_ACCESS_CODE` with `crypto.timingSafeEqual` (scope `team`). On T1 it does the same against `JUDGE_ACCESS_CODE` (scope `judge`, accepted only when `APP_ENV=crest`). `accessCode` is 8–128 characters; a wrong code → `401 E_ACCESS_DENIED`; after 5 failures per IP in 10 minutes → `429 E_RATE_LIMITED` with `Retry-After`.
- **Cookie.** On success, set the `@fastify/secure-session` cookie `sc_session`: HttpOnly, SameSite=Strict, Path=/, Max-Age 43,200, and Secure unless `APP_ENV=local`. The payload is `{sid, scope, issuedAt}`, where `sid` is 128 random bits used as the rate-limit and trace key. The key is the 32 bytes decoded from `SESSION_SECRET` (base64).
- **Expiry.** The server rejects payloads older than 12 h, whatever the browser does with the cookie.
- **Scope checks.** Every project-scoped read, write, job, event stream, trace, cache lookup and export check looks the project up with `WHERE id = $1 AND access_scope IN ($scope, 'sample')`.
  - **Writes:** require `access_scope = $scope`. A sample or a foreign project returns `404 E_NOT_FOUND`, so existence is never revealed.
  - **Samples:** "Load a sample" (`POST /api/projects {sample}`) copies the seeded document into a new project in the caller's scope.
- **Judge tag** (GD-21). Every job created by a `judge` session is tagged `demo`, which gives it queue priority and access to the demo reserve. Team sessions cannot set the tag. During the demo the presenter is logged in with the judge code (ROADMAP pre-demo checklist).
- **Recordings** (GD-26). A judge session lists and replays only recordings the team has **published** (`visibility = 'judge'`, [CONTRACTS §5.13](../CONTRACTS.md#513-replay-recordings-demo-and-t-15)). A replay always writes into a project of the session's own scope, such as a fresh judge sample copy, so project isolation is never relaxed. The fallback is a judge-scoped demo project that the presenter creates from the samples before the demo and that later judge sessions reuse.
- **After IAM-02.** `POST /api/session` keeps its request: the team code opens a guest session in Team, the judge code (T1 only) one in Judges, both with the `editor` role. Project responses keep `accessScope`, derived from the workspace kind (`team` or `judge`), until [IAM-09](#iam-09) drops it.

### 2.5 Limits and audit

- **Rate limits** move from the session to the user and the workspace: 300 requests per minute per user, AI jobs 10 per 10 minutes per user and 30 per workspace, and sign-in 5 failures per 10 minutes per IP and per email.
- **LLM spend.** The global $10 ledger stays the hard cap (T-16). Reservations carry the workspace, and each workspace has a soft quota (`llm_quota_micro_usd`; the Judges workspace holds the demo reserve), refused with `429 E_WORKSPACE_QUOTA` before any paid call. `GET /api/budget` adds the active workspace's spend beside the global figures.
- **Audit.** `audit_events` records failed sign-ins, membership and role changes, invitations (create, accept, revoke), published recordings, AI applies and restores. Extended: password resets, platform administrator actions ([07](./07-settings-and-administration.md)).

### 2.6 Data owned

The DDL is in [CONTRACTS §11.4](../CONTRACTS.md#114-planned-tables) (core) and [§12.4](../CONTRACTS.md#124-proposed-tables) (extended). Each table joins the CONTRACTS §9 DDL in the pull request that adds its migration, and raises `TABLE_COUNT` in `database/test/schema-contract.test.ts` (contract check 13).

| Table | Key columns | Notes |
|---|---|---|
| `workspaces` | `id` (`wsp_`), `name`, `kind` (`standard`, `demo`), `llm_quota_micro_usd`, `created_by` | Extended adds `status`, `status_reason`, `status_changed_at`, `purge_after`, `purge_started_at` ([07](./07-settings-and-administration.md)) and `ai_provider` ([09](./09-ai-gateway-and-providers.md)) |
| `users` | `id` (`usr_`), `email` (unique, case-insensitive), `name`, `password_hash`, `last_login_at`, `disabled_at` | Extended adds `email_verified_at`, `deleted_at`, `platform_role`; email and hash become nullable for tombstones only (the `users_live` check) |
| `memberships` | `id` (`mbr_`), `workspace_id`, `user_id`, `role`; unique `(workspace_id, user_id)` | |
| `sessions` | `id` (`ses_`), `kind` (`user`, `guest`), `user_id` (null for guests), `workspace_id`, `expires_at`, `revoked_at` | |
| `invitations` | `id` (`inv_`), `workspace_id`, `role`, `token_hash` (unique), `email`, `project_id`, `created_by`, `expires_at`, `accepted_by`, `accepted_at`, `revoked_at` | The token is never stored |
| `audit_events` | `id` (`aud_`), `workspace_id` (null for platform rows), `actor_user_id`, `action`, `target_type`, `target_id`, `details` | |
| `projects` (changes) | `workspace_id`, `is_template`; check `is_template OR workspace_id IS NOT NULL` | Backfilled from `access_scope` |
| `budget_ledger` (change) | `workspace_id` | Attribution only; outside RLS |
| `account_tokens` | *Extended.* `id` (`tok_`), `user_id`, `purpose` (`password_reset`, `email_verify`, `email_change`), `token_hash` (unique), `new_email` (only for `email_change`), `expires_at`, `used_at` | |

**Types** ([CONTRACTS §11.1](../CONTRACTS.md#111-identity-and-tenancy-types)): `User`, `Workspace`, `Role`, `Membership`, `Invitation` (never the token), `SessionInfo` (`kind: 'user' | 'guest'`), `Me`, `AuditEvent`; server-only `RequestContext`, `ProjectAction` (`read`, `write`, `run_job`, `apply`, `manage`), `MembershipEvent`. Extended: `MeV2 = Me & { platformRole, emailVerified }`.

### 2.7 Routes

Core ([CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes)):

| Method and path | Request → response | Session | Slice |
|---|---|---|---|
| `POST /api/auth/signup` | `{ email, name, password, accessCode?, invitationToken? }` → `201 Me` and the cookie. Without an invitation, creates "<name>'s workspace" with the caller as owner. On `preview` and `crest` it needs an invitation or the team code (`401 E_ACCESS_DENIED`) | none | IAM-03 |
| `POST /api/auth/login` | `{ email, password }` → `204` and the cookie; `401 E_INVALID_CREDENTIALS`; `429 E_RATE_LIMITED` after 5 failures per IP or per email in 10 minutes | none | IAM-03 |
| `POST /api/auth/logout` | → `204`; the session is revoked | any | IAM-03 |
| `POST /api/session` | Unchanged request. The team code opens a guest session in Team, the judge code (T1 only) one in Judges | none | IAM-02 |
| `GET /api/me` | → `Me` | any | IAM-03 |
| `PUT /api/me/active-workspace` | `{ workspaceId }` → `Me`; not a member → `404 E_NOT_FOUND` | user | IAM-04 |
| `GET /api/workspaces`; `POST /api/workspaces` | The caller's workspaces; `{ name }` → `201 Workspace` with the caller as owner | user | IAM-04 |
| `PATCH /api/workspaces/:id` | `{ name }` → `Workspace` | user | IAM-04 |
| `GET /api/workspaces/:id/members`; `PATCH …/members/:userId` `{ role }`; `DELETE …/members/:userId` | Members and roles; `409 E_LAST_OWNER`; `403 E_FORBIDDEN_ROLE` | user | IAM-04 |
| `POST /api/workspaces/:id/invitations` | `{ role, email?, projectId?, expiresInDays? }` (at most 7) → `201 { invitation, url }`; the URL carries the token and is returned only here | owner, admin | IAM-05 |
| `GET /api/workspaces/:id/invitations`; `DELETE …/invitations/:invitationId` | List; revoke → `204` | owner, admin | IAM-05 |
| `GET /api/invitations/:token` | → `{ workspaceName, inviterName, role, expiresAt, projectName }`; unknown, expired, used or revoked → `404 E_INVITE_INVALID`; rate-limited | none | IAM-05 |
| `POST /api/invitations/:token/accept` | → `{ workspaceId, projectId }`, and that workspace becomes active | user | IAM-05 |
| `GET /api/workspaces/:id/audit` | Audit list | owner, admin | IAM-09 |

Existing routes keep their shapes. They resolve projects through `requireProject`, and lists and template copies use the active workspace.

Extended ([CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes), Accounts):

| Route | Purpose | Access | Request → response | Errors |
|---|---|---|---|---|
| `POST /api/auth/recovery` | Start password recovery | Public; 5 per hour per IP and per email | `{ email }` → `202 { message }`, the same whether or not the account exists | `429 E_RATE_LIMITED` |
| `POST /api/auth/reset` | Set a new password from a recovery link | Public (token) | `{ token, newPassword }` → `204`; every session revoked | `400 E_TOKEN_INVALID`, `422 E_WEAK_PASSWORD` |
| `POST /api/auth/verify-email` | Confirm an email address | Public (token) | `{ token }` → `204` | `400 E_TOKEN_INVALID` |
| `POST /api/me/email-verification` | Resend the verification link | User; 3 per hour | → `202` | `429 E_RATE_LIMITED` |
| `PATCH /api/me` | Change display name | User | `{ name }` → `200 MeV2` | 1–80 characters, plain text · `422 E_VALIDATION` |
| `POST /api/me/password` | Change password | User | `{ currentPassword, newPassword }` → `204`; other sessions revoked | `401 E_INVALID_CREDENTIALS`, `422 E_WEAK_PASSWORD` |
| `POST /api/me/email` | Start an email change | User | `{ password, newEmail }` → `202` | `401 E_INVALID_CREDENTIALS`, `409 E_EMAIL_TAKEN` |
| `POST /api/me/email/confirm` | Finish an email change | Public (token) | `{ token }` → `204` | `400 E_TOKEN_INVALID`, `409 E_EMAIL_TAKEN` |
| `GET /api/me/export` | Export my data | User | → `200` JSON: profile, memberships, authored comments | — |
| `DELETE /api/me` | Delete my account | User | `{ password }` → `204` | `401 E_INVALID_CREDENTIALS`, `409 E_LAST_OWNER` |
| `POST /api/admin/users/:id/reset-link` | Admin-issued reset link (`admin_link`) | Platform administrator | `{ reason }` → `201 { url }`, shown once | Audited; workspace owners and admins cannot call it |

### 2.8 Errors and IDs

| Code | HTTP | When |
|---|---|---|
| `E_INVALID_CREDENTIALS` | 401 | A wrong email or password, with one message for both |
| `E_ACCESS_DENIED` | 401 | A wrong access code; sign-up without the team code or an invitation where the gate applies |
| `E_UNAUTHENTICATED` | 401 | No, expired or revoked session |
| `E_EMAIL_TAKEN` | 409 | Sign-up or email change to an email that already has an account |
| `E_WEAK_PASSWORD` | 422 | A password outside 10–128 code points, or equal to the email |
| `E_INVITE_INVALID` | 404 | An unknown, expired, used or revoked invitation |
| `E_FORBIDDEN_ROLE` | 403 | The caller's role does not allow the action |
| `E_LAST_OWNER` | 409 | Removing or demoting a workspace's last owner; deleting the account of a sole owner |
| `E_WORKSPACE_QUOTA` | 429 | A reservation would exceed the workspace's LLM quota |
| `E_RATE_LIMITED` | 429 | A rate limit, with `Retry-After` |
| `E_TOKEN_INVALID` | 400 | *Extended.* A recovery, verification or email-change token is unknown, expired or used |
| `E_EMAIL_NOT_VERIFIED` | 403 | *Extended.* Inviting while unverified and `auth.requireEmailVerification` is on |

ID prefixes for GD-11: `usr_`, `wsp_`, `mbr_`, `inv_`, `ses_`, `aud_`; extended `tok_`. A token is never an ID.

<a id="accounts-design"></a>
### 2.9 Design: account self-service (extended)

**Components.**

| Component | Responsibility |
|---|---|
| Email port | `EmailTransport` with two adapters. `file` writes each email to the git-ignored `.local/mail/` folder, is accepted only on `APP_ENV=local`, and makes the server refuse to start anywhere else. `smtp` uses `SMTP_URL` and `EMAIL_FROM`. Messages are sent by `email` system jobs (5 attempts with backoff), deduplicated by key. A job's payload is a delivery intent (user, purpose, new address), never a token |
| Templates | Plain text with fixed wording. Links use `PUBLIC_BASE_URL`, with the token in the URL fragment so it never reaches a server log or a `Referer` header |
| Token service | Called by the `email` job at send time. Creates a 32-byte token (base64url) and stores its SHA-256 in `account_tokens` with purpose and expiry, measured from minting. A new token, including one minted by a retry, cancels unused tokens of the same purpose. Verifying a token marks it used in the same transaction as its effect |
| Recovery | Request (always `202`) → reset (password policy, new hash, every session revoked, audit event) |
| Profile and security | Name change; password change (needs the current password, revokes other sessions, rotates the current one); email change (needs the password, a link to the new address and a notice to the old one) |
| Deletion and export | Deletion needs the password; it is refused while the user is the last owner of a workspace. It removes memberships, sessions and credentials and keeps a tombstone; authored content stays, shown as "Deleted user". Export returns the profile, memberships and authored comments as JSON |
| Screens | `/forgot-password`, `/reset-password`, `/verify-email`, Account → Profile, Security, Data |

**Password recovery flow** ([PLATFORM §3.3](../../PLATFORM-ARCHITECTURE.md#33-authentication-flows)):

```text
 1. /forgot-password ─▶ POST /api/auth/recovery {email}
      always 202 with the same message, whether or not the account exists (no enumeration)
 2. if the account exists, is live, and recovery is `email`: queue an email job holding a delivery intent
      (user, purpose); no token exists yet, so none sits in the queue
 3. the email job mints the token when it sends: 32 bytes, only its SHA-256 stored, single use,
      valid for 30 minutes from minting; earlier unused tokens are cancelled; a retry mints anew
      ─▶ SMTP: a link to PUBLIC_BASE_URL/reset-password#<token>
 4. /reset-password ─▶ POST /api/auth/reset {token, newPassword}
      validates the token and the password policy, sets the new hash, marks the token used,
      revokes every session of that user, writes an audit event
 5. the user signs in again
```

**Admin-issued links.** Where `auth.recovery = admin_link` (the default when no email transport is configured), a **platform administrator** issues the same single-use link without email, after verifying the person out of band. It is shown once, for delivery through that verified channel, and audited. Workspace owners and admins cannot issue usable reset links: an account spans workspaces, so a reset issued by one workspace's admin could take over the user's other workspaces (D-36).

**Access and tenant isolation.** Account data is platform data, not tenant data, and each user reaches only their own. Token routes are public, rate-limited and reveal nothing. Deletion never removes a workspace's content.

**Failure handling.**

- If SMTP is down, emails retry for about an hour and the request already returned `202`, so the user sees "check your email" either way. The admin job monitor ([OPS-04](./01-platform-and-operations.md#ops-04)) shows failed emails.
- With no email transport configured (neither `smtp`, nor `file` on `local`), `auth.recovery` defaults to `admin_link`.

**Done when.** A user can recover, verify, change and delete their account without help, and no flow reveals whether an email is registered.

## 3. Implementation plan

### 3.1 How to work in this module

- **The seam lands first.** [IAM-02](#iam-02) maps access-code sessions to two system workspaces (Team, Judges) and gives every request a `req.ctx`. From then on, every module reads `req.ctx.workspace` instead of the access scope, and nothing waits for accounts.
- **Screens are built against fixtures** from [IAM-01](#iam-01) (`core/domain/fixtures/api/me.*.json`, `workspaces.*.json`, `invitations.*.json`) and, extended, [ACC-01](#acc-01) (`account.*.json` and the token error cases).
- **One touch point per route.** A route in another module touches identity code in one place only: its `requireProject` call. The isolation suite ([IAM-06](#iam-06)) covers every such route, so a missing check fails CI.
- **Schema with migration.** Each migration updates the CONTRACTS §9 DDL and `TABLE_COUNT` in the same pull request (contract check 13).
- **Account self-service never changes sign-in.** The ACC slices call the session revocation and last-owner check through the interfaces this module already provides.
- **Email before SMTP.** The `file` transport lets every account flow be built and tested before an SMTP provider is chosen (open decision OD-3).
- **Never** read a workspace ID from the client, return `403` for another workspace's resource, log a token or password, or use `withSystem` outside the dispatcher, sweeper, boot reclaim (and, extended, the purge job).

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| 1 · Workspace seam | Every request has a workspace; every module reads it | [IAM-01](#iam-01), [IAM-02](#iam-02) | No route reads `access_scope`; a Team session gets `404` for a Judges project |
| 2 · Accounts and teams | People sign up, sign in, form teams and invite | [IAM-03](#iam-03), [IAM-04](#iam-04), [IAM-05](#iam-05) | Sign up, invite, accept and switch work through the API |
| 3 · Screens | The easy first run works in the browser | [IAM-07](#iam-07) | Sign up → invite → teammate signs up through the link → both see the shared project, on the preview |
| 4 · Isolation and limits | Tenancy is proven and fair | [IAM-06](#iam-06), [IAM-08](#iam-08) | T-25 is a green hard gate; `/api/budget` shows workspace spend |
| 5 · Audit and sessions | Owners see activity; users manage sessions | [IAM-09](#iam-09) | The audit list and "Your sessions" work; `access_scope` is dropped |
| 6 · Email and recovery (extended) | Users recover and verify on their own | [ACC-01](#acc-01), [ACC-02](#acc-02), [ACC-04](#acc-04) | AUTH-07–AUTH-09 and AUTH-13 pass with the `file` transport |
| 7 · Self-service account (extended) | Users manage profile, data and deletion | [ACC-03](#acc-03), [ACC-05](#acc-05), [ACC-06](#acc-06) | AUTH-10–AUTH-12 and AUTH-14 pass; the user guide flows work |
| 8 · Stronger authentication (extended, later) | MFA and programmatic access | [ACC-07](#acc-07) | TOTP sign-in and a scoped personal access token work |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [IAM-01](#iam-01) | Contracts: identity, workspaces and invitations | 1 | IAM-FR-01, IAM-FR-02 (contracts) |
| [IAM-02](#iam-02) | Request context and workspace scoping | 1 | IAM-FR-01, IAM-FR-02, IAM-FR-11, IAM-FR-13 |
| [IAM-03](#iam-03) | Accounts and sessions | 2 | IAM-FR-03, IAM-FR-04, IAM-FR-05, IAM-FR-06, IAM-FR-16 |
| [IAM-04](#iam-04) | Workspaces, memberships and roles | 2 | IAM-FR-07, IAM-FR-08, IAM-FR-10, IAM-FR-17 |
| [IAM-05](#iam-05) | Invitations | 2 | IAM-FR-09, IAM-FR-16 |
| [IAM-07](#iam-07) | Identity screens | 3 | IAM-FR-03, IAM-FR-07, IAM-FR-09, IAM-FR-13, IAM-FR-17 |
| [IAM-06](#iam-06) | Row-level security and the isolation suite | 4 | IAM-FR-11, IAM-FR-12 |
| [IAM-08](#iam-08) | Per-user and per-workspace limits | 4 | IAM-FR-14, IAM-FR-15 |
| [IAM-09](#iam-09) | Audit view, admin reset links and session list | 5 | IAM-FR-18, IAM-FR-19 |
| [ACC-01](#acc-01) | Contracts and the email port | 6 | ACC-FR-01 |
| [ACC-02](#acc-02) | Password recovery | 6 | ACC-FR-02, ACC-FR-03 |
| [ACC-04](#acc-04) | Email verification | 6 | ACC-FR-05 |
| [ACC-03](#acc-03) | Profile, password change and email change | 7 | ACC-FR-04 |
| [ACC-05](#acc-05) | Account deletion and data export | 7 | ACC-FR-06 |
| [ACC-06](#acc-06) | Account screens | 7 | ACC-FR-07 |
| [ACC-07](#acc-07) | Multi-factor authentication and personal access tokens | 8 | ACC-FR-08 |

### 3.4 Slices

<a id="iam-01"></a>
#### IAM-01 · Contracts: identity, workspaces and invitations

*Increment 1 · implements IAM-FR-01, IAM-FR-02 (contracts)*

- **Goal.** Every identity type, route schema, error and fixture is agreed, so screens and other modules can be built against fixtures alone.
- **Needs.** The contracts package ([PLT-02](./01-platform-and-operations.md#plt-02)).
- **Build.** A contract pull request: `core/domain`, fixtures and CONTRACTS.md only.
  - `core/domain/src/schemas/identity.ts`: `User`, `Workspace` (`kind: 'standard' | 'demo'`), `Role` (`owner | admin | editor | viewer`), `Membership`, `Invitation` (never the token), `SessionInfo` (`kind: 'user' | 'guest'`), `Me`, `AuditEvent`, and the request and response schemas of [CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes).
  - Error codes `E_INVALID_CREDENTIALS` (401), `E_EMAIL_TAKEN` (409), `E_WEAK_PASSWORD` (422), `E_INVITE_INVALID` (404), `E_FORBIDDEN_ROLE` (403), `E_LAST_OWNER` (409) and `E_WORKSPACE_QUOTA` (429); ID prefixes `usr_`, `wsp_`, `mbr_`, `inv_`, `ses_` and `aud_` added to GD-11.
  - Fixtures: `core/domain/fixtures/api/me.user.json`, `me.guest.json`, `workspaces.list.json`, `workspace.members.json`, `invitation.preview.json` and one sample per new error code.
  - Move the identity types from CONTRACTS §11 into §2–§4 as they become real; routes and DDL move with IAM-02 to IAM-05.
- **Tests.** Contract checks 1–3 pass with the new fixtures.
- **Done when.** [IAM-07](#iam-07) and [ONB-05](./15-onboarding-and-templates.md#onb-05) can be built from these fixtures alone.

<a id="iam-02"></a>
#### IAM-02 · Request context and workspace scoping

*Increment 1 · implements IAM-FR-01, IAM-FR-02, IAM-FR-11, IAM-FR-13*

- **Goal.** Every request carries a server-built workspace context, and every route and job is scoped by it.
- **Needs.** [IAM-01](#iam-01); the access-code session ([PLT-05](./01-platform-and-operations.md#plt-05)).
- **Build.**
  - **Migration.** A `workspaces` table with two system workspaces, Team (`standard`) and Judges (`demo`); `projects.workspace_id` (not null, foreign key), backfilled from `access_scope`; the seeded samples become templates (`workspace_id` null, `is_template` true). Update the CONTRACTS §9 DDL and `TABLE_COUNT` in `database/test/schema-contract.test.ts` in the same pull request (contract check 13), as every later table in this module does.
  - **Context.** The access plugin sets `req.ctx` on every request. Access-code sessions map to Team or Judges with the `editor` role.
  - **Helpers.** `requireProject(ctx, projectId, action)` and `withTenant(ctx, fn)`. Switch every route and job from `access_scope` to `ctx.workspace`: the project list, open and rename, versions, runs, scenarios, jobs, SSE, traces, recordings and import. A template copy goes into the caller's workspace.
- **Rules.** Another workspace's project → `404 E_NOT_FOUND`; a role without the action → `403 E_FORBIDDEN_ROLE`. Project responses gain `workspaceId` and keep `accessScope`, derived from the workspace kind.
- **Tests.** A Team session cannot list, open or stream a Judges project (`404`). The list is scoped. Templates are listed for both and copied into the caller's workspace. The access-code end-to-end suite passes unchanged.
- **Done when.** Every earlier checkpoint still passes on the preview, and no route reads `access_scope`.

<a id="iam-03"></a>
#### IAM-03 · Accounts and sessions

*Increment 2 · implements IAM-FR-03, IAM-FR-04, IAM-FR-05, IAM-FR-06, IAM-FR-16*

- **Goal.** A person signs up in one form and lands in their own workspace; sign-in and sign-out work with revocable sessions.
- **Needs.** [IAM-02](#iam-02).
- **Build.**
  - `users`, `sessions` and `audit_events` tables (migration and CONTRACTS §9 DDL in this pull request); failed sign-ins are the first audit events.
  - `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/me` ([CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes)). Sign-up without an invitation creates a workspace "<name>'s workspace" with the user as owner; [ONB-05](./15-onboarding-and-templates.md#onb-05) lets them rename it.
  - Hashing, comparison, the sign-up gate and the cookie as in [§2.3](#23-sessions-sign-up-and-judges); the session ID rotates on sign-in.
  - An Origin check on every state-changing request; pino redacts `*.password`, `*.token` and `*.invitationToken`, and logs an email only as a hash prefix.
- **Rules.** Sign-up with an `invitationToken` needs no access code. The server tells the sign-up screen whether the access-code field is needed.
- **Tests.**
  - A wrong password and an unknown email give the same `401 E_INVALID_CREDENTIALS` with similar timing.
  - Five failures per IP or per email in 10 minutes → `429 E_RATE_LIMITED`.
  - Sign-out revokes the session; an expired or revoked session → `401`.
  - A password under 10 or over 128 code points → `422 E_WEAK_PASSWORD`; a duplicate email → `409 E_EMAIL_TAKEN`.
  - With the default gate (`open`), sign-up on `preview` and `crest` needs no code (D-46). With `auth.signup` set to `invite_or_code`, sign-up without the team code or an invitation → `401 E_ACCESS_DENIED`.
- **Done when.** Sign up, sign out and sign in again work on the preview, and the judge code still opens a guest session.

<a id="iam-04"></a>
#### IAM-04 · Workspaces, memberships and roles

*Increment 2 · implements IAM-FR-07, IAM-FR-08, IAM-FR-10, IAM-FR-17*

- **Goal.** Users belong to several workspaces with one role each, and roles are enforced everywhere.
- **Needs.** [IAM-03](#iam-03).
- **Build.**
  - A `memberships` table (migration and CONTRACTS §9 DDL in this pull request).
  - `GET /api/workspaces`, `POST /api/workspaces`, `PATCH /api/workspaces/:id`, `PUT /api/me/active-workspace`, `GET /api/workspaces/:id/members`, `PATCH /api/workspaces/:id/members/:userId` and `DELETE /api/workspaces/:id/members/:userId`.
  - The role table in [§2.2](#tenancy-model), enforced by `requireProject` and `requireWorkspace`.
  - Removing a member or changing a role revokes that member's sessions in the workspace and emits a membership event, which [16 Real-time collaboration](./16-real-time-collaboration.md) uses to close live connections.
- **Rules.** Never grant a role above the granter's own; admins cannot change owners; at least one owner always remains. Settle who renames a workspace (IN-1) here.
- **Tests.** A viewer gets `200` on read routes and `403 E_FORBIDDEN_ROLE` on every write and job. An admin cannot change an owner. Removing or demoting the last owner → `409 E_LAST_OWNER`. A removed member's next request → `401`, or `404` on the workspace's projects.
- **Done when.** Switching workspace in the header lists only that workspace's projects.

<a id="iam-05"></a>
#### IAM-05 · Invitations

*Increment 2 · implements IAM-FR-09, IAM-FR-16*

- **Goal.** An owner or admin brings a teammate in with one copied link.
- **Needs.** [IAM-04](#iam-04).
- **Build.**
  - An `invitations` table (migration and CONTRACTS §9 DDL in this pull request).
  - `POST /api/workspaces/:id/invitations` (`role`, optional `email` and `projectId`; at most 7-day expiry; single use) returns the link once; list and revoke.
  - `GET /api/invitations/:token` without a session (workspace name, inviter, role, expiry, project name; rate-limited) and `POST /api/invitations/:token/accept` with one; the accepted workspace becomes active.
  - The token is 32 random bytes in the link and only its SHA-256 is stored. Audit events for create, accept and revoke.
- **Tests.** An expired, used, revoked or unknown token → `404 E_INVITE_INVALID`. Accepting twice as the same user is idempotent. An editor cannot invite (`403`).
- **Done when.** An owner copies an invitation link; the teammate signs up through it and lands in the workspace, and in the project if the invitation named one.

<a id="iam-07"></a>
#### IAM-07 · Identity screens

*Increment 3 · implements IAM-FR-03, IAM-FR-07, IAM-FR-09, IAM-FR-13, IAM-FR-17*

- **Goal.** The whole sign-up, invite and switch journey works in the browser with as few fields and clicks as possible.
- **Needs.** [IAM-01](#iam-01) fixtures (to start); [IAM-03](#iam-03)–[IAM-05](#iam-05) (to go live).
- **Build.**
  - `/signin` (it replaces the access-code `/login` page and keeps a "Judge access" link for the judge code on T1).
  - `/signup` (the access-code field only when the server asks for it).
  - `/invite/:token` (workspace, inviter, role; sign up or sign in, then accept).
  - The header workspace switcher and account menu (sign out); "Create workspace" asks only for a name.
  - `/settings/workspace`: members with roles, an invitation link with Copy, revoke.
  - Opening a link to another workspace's project offers to switch, if the user is a member.
- **Rules.** Built first against the IAM-01 fixtures. Names render as plain text; every control is keyboard and screen-reader accessible; errors appear inline.
- **Tests.** End to end: sign up, create an invitation, sign up through the link in a second browser, and both see the shared project; a viewer sees read-only controls.
- **Done when.** The flow runs on the preview with a clean console (CSP).

<a id="iam-06"></a>
#### IAM-06 · Row-level security and the isolation suite

*Increment 4 · implements IAM-FR-11, IAM-FR-12*

- **Goal.** A missed filter fails closed in the database, and CI proves zero cross-tenant access.
- **Needs.** [IAM-02](#iam-02)–[IAM-05](#iam-05).
- **Build.**
  - Enable row-level security on `projects` and on every project-scoped table, with the policies in [CONTRACTS §11.4](../CONTRACTS.md#114-planned-tables).
  - `withSystem(fn)` for the job dispatcher, sweeper and boot reclaim only. The job runner sets the job's own workspace before it runs the pipeline.
  - The application's database role stops owning the tables (migration and grants; `database/init` updated).
- **Tests (T-25).** An isolation suite creates two workspaces with one project each. For every route with an ID, every SSE stream, the live document, job results, findings, traces, the LLM cache and recording replay, a member of A gets `404` for B's resource. A raw query under A's context returns no row of B, and a job of B runs under B's context. With no context at all, RLS returns nothing (MTN-06).
- **Done when.** T-25 is green in CI and listed as a hard gate.

<a id="iam-08"></a>
#### IAM-08 · Per-user and per-workspace limits

*Increment 4 · implements IAM-FR-14, IAM-FR-15*

- **Goal.** One user or workspace cannot exhaust another's rate limits or the shared LLM budget.
- **Needs.** [IAM-04](#iam-04); the ledger ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)).
- **Build.**
  - Rate-limit keys move to the user and the workspace: GD-16's limits per user, AI jobs 10 per 10 minutes per user and 30 per workspace (read through `limits.*`, §1.5).
  - `budget_ledger.workspace_id`; a per-workspace soft quota checked at reservation (`429 E_WORKSPACE_QUOTA`), with the demo reserve held by the Judges workspace.
  - `GET /api/budget` adds the active workspace's spend beside the global figures.
- **Tests.** One user's traffic does not throttle another's. A workspace over its quota is refused before any paid call. T-16 still holds globally.
- **Done when.** `/api/budget` shows global and workspace spend; fixture mode is unchanged.

<a id="iam-09"></a>
#### IAM-09 · Audit view, admin reset links and session list

*Increment 5 (Should) · implements IAM-FR-18, IAM-FR-19*

- **Goal.** Owners and admins see what happened in their workspace, users control their sessions, and a locked-out user can be helped without email.
- **Needs.** [IAM-03](#iam-03)–[IAM-05](#iam-05).
- **Build.**
  - `GET /api/workspaces/:id/audit` with a simple list for owners and admins.
  - A one-time password-reset link issued without email (see the rule below and [P-06-03](#proposals-for-review)).
  - "Your sessions" with revoke.
  - Drop the `projects.access_scope` column once nothing reads it (and `accessScope` from project responses).
- **Rules.** D-36 narrows who may issue reset links: in the extended release only a platform administrator, after out-of-band verification ([ACC-02](#acc-02)); workspace owners and admins cannot issue usable links.
- **Tests.** A non-admin member gets `403` on the audit route; a revoked session gets `401` on its next request; a reset link works once.
- **Done when.** The audit list and session list work, and no code reads `access_scope`.

<a id="acc-01"></a>
#### ACC-01 · Contracts and the email port

*Increment 6 (extended) · implements ACC-FR-01*

- **Goal.** Account flows can send email safely, and can be built before an SMTP provider is chosen.
- **Needs.** [IAM-03](#iam-03); the system job queue ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)).
- **Build.**
  - A contract pull request: account route schemas, token purposes, email template IDs and fixtures.
  - The `EmailTransport` port with the `file` and `smtp` adapters; `.local/` added to `.gitignore` and `.dockerignore`.
  - The `email` system queue: 5 attempts, backoff, dedupe key. The payload is a delivery intent; tokens are minted when the job sends.
  - A start-up rule: `file` is accepted only on `APP_ENV=local`.
- **Tests.**
  - Start-up refuses `file` on `preview` (CFG-10).
  - A failed SMTP send retries, then fails visibly.
  - The same dedupe key sends once.
  - Neither the queue table nor the log ever contains a raw token.
- **Done when.** Templates render from fixtures with every link built from `PUBLIC_BASE_URL`.

<a id="acc-02"></a>
#### ACC-02 · Password recovery

*Increment 6 (extended) · implements ACC-FR-02, ACC-FR-03*

- **Goal.** A user who forgot their password regains access without revealing whether an account exists.
- **Needs.** [ACC-01](#acc-01); `requirePlatformAdmin` ([ADM-03](./07-settings-and-administration.md#adm-03)) for admin links.
- **Build.**
  - Migration: `account_tokens`.
  - `POST /api/auth/recovery`: always `202`; rate limits per IP and per email. For an existing, live account with recovery `email`, it queues an email intent, and the job mints the token when it sends.
  - `POST /api/admin/users/:id/reset-link` for platform administrators (`admin_link` recovery): issued after out-of-band verification, shown once, audited. Workspace owners and admins cannot issue usable links.
  - `POST /api/auth/reset`: validate the token; apply the password policy; set the hash; mark the token used; revoke every session; write an audit event.
- **Tests.**
  - Known and unknown emails give the same response and similar timing.
  - Expired, used and unknown tokens → `400 E_TOKEN_INVALID`.
  - After a reset, old cookies get `401`.
  - The token never appears in logs.
- **Done when.** The AUTH recovery scenarios (AUTH-07–AUTH-09) pass with the `file` transport.

<a id="acc-04"></a>
#### ACC-04 · Email verification

*Increment 6 (extended) · implements ACC-FR-05*

- **Goal.** A deployment can require verified emails before people invite others, without slowing anyone else down.
- **Needs.** [ACC-01](#acc-01).
- **Build.**
  - The verification token at sign-up when `auth.requireEmailVerification` is on, and `POST /api/me/email-verification` to resend it.
  - `POST /api/auth/verify-email`.
  - While unverified: a banner; inviting others → `403 E_EMAIL_NOT_VERIFIED`. Everything else works.
- **Tests.** With the setting off, nothing changes. With it on, the banner shows until verification and invitations are refused (AUTH-13).
- **Done when.** Verification is optional and off by default.

<a id="acc-03"></a>
#### ACC-03 · Profile, password change and email change

*Increment 7 (extended) · implements ACC-FR-04*

- **Goal.** Users change their name, password and email without an administrator.
- **Needs.** [ACC-01](#acc-01).
- **Build.**
  - `PATCH /api/me` (name).
  - `POST /api/me/password`: needs the current password; revokes the other sessions; rotates the current one.
  - `POST /api/me/email` and `/confirm`: needs the password; a link to the new address and a notice to the old; the change is applied when the link is used.
- **Tests.** A wrong current password → `401`. An email already taken → `409` at request and at confirmation. The other sessions end after a password change (AUTH-11, AUTH-12).
- **Done when.** Users change name, password and email without an administrator.

<a id="acc-05"></a>
#### ACC-05 · Account deletion and data export

*Increment 7 (extended) · implements ACC-FR-06*

- **Goal.** A user leaves cleanly, and no workspace loses content.
- **Needs.** [IAM-04](#iam-04).
- **Build.**
  - `DELETE /api/me`: needs the password; `409 E_LAST_OWNER` while the user is the sole owner of any workspace; removes memberships, sessions and credentials; tombstones the user (`deleted_at`, name "Deleted user", email and hash cleared).
  - `GET /api/me/export`: profile, memberships, authored comments.
- **Tests.**
  - Authored versions, comments and approvals still render, as "Deleted user".
  - The deleted email can register again.
  - The export contains only the caller's data.
- **Done when.** No workspace content is lost when a member deletes their account (AUTH-14).

<a id="acc-06"></a>
#### ACC-06 · Account screens

*Increment 7 (extended) · implements ACC-FR-07*

- **Goal.** Every account flow has a plain, accessible screen.
- **Needs.** [ACC-01](#acc-01) fixtures; [ACC-02](#acc-02)–[ACC-05](#acc-05) to go live.
- **Build.**
  - Screens: forgot password, reset password, verify email, and Account (Profile, Security, Data and deletion).
  - Inline validation and plain messages; a link to the session list from [IAM-09](#iam-09).
- **Tests.** End-to-end recovery with the `file` transport. Every form works with the keyboard alone and announces errors to screen readers.
- **Done when.** The flows in the [user guide](../../USER-GUIDE.md) work as written.

<a id="acc-07"></a>
#### ACC-07 · Multi-factor authentication and personal access tokens

*Increment 8 (extended, later) · implements ACC-FR-08*

- **Goal.** Stronger sign-in and programmatic access.
- **Needs.** [ACC-03](#acc-03).
- **Build.**
  - Multi-factor authentication with TOTP (time-based one-time passwords) and recovery codes.
  - Personal access tokens for a programmatic API: opaque, hashed, scoped to one workspace, with expiry and revocation (D-36).
- **Done when.** A user with TOTP on must pass it at sign-in, and a personal access token reaches only its workspace until it expires or is revoked.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built (core release):** [IAM-01](#iam-01) to [IAM-08](#iam-08), and [IAM-09](#iam-09) except the reset links. A core subset (sign-up, sign-in, database sessions, per-project sharing and the judges' code) was delivered early on the modules 02–04 branch; this module replaced its per-project sharing with workspaces.

- **Server:** `backend/src/modules/identity` — `access.ts` (`requireProject`, `requireWorkspace`, the role tables, `tenantDb`), `sessions.ts` (sealed cookie, the request context `req.ctx`, session list and revoke), `workspaces.ts` (create, list, switch, members, last-owner rule), `invitations.ts`, `audit.ts`, `accounts.ts`, `routes/auth.ts`, `routes/workspaces.ts`. `database/src/tenant.ts` (`withTenant`, `withSystem`); `database/src/schema/{tenancy,identity}.ts`; migration `database/migrations/0002_tenancy.sql` (tables, data migration, row-level security).
- **Web:** `frontend/src/features/identity` — the header workspace switcher with "Create workspace", `/invite/:token`, `/settings/workspace` (members and roles, invitation links with Copy and revoke, the default invitation role, the activity list, your sessions) and the switch offer on another workspace's project; sign-up through an invitation in `features/auth`; the editor's Share dialog now invites to the workspace.
- **Tests:** `backend/src/modules/identity/routes.test.ts`, the T-25 suite `backend/test/isolation/t25.test.ts` (every route with an ID from the app's own OpenAPI document, IDs in request bodies, raw queries under another context, and no context at all), `database/test/tenancy.test.ts` (migration mapping and policies), `frontend/src/features/identity/identity.test.tsx`.
- **Not built:** the IAM-09 one-time reset link (IAM-FR-19), which waits for [P-06-03](#proposals-for-review) and D-36; every ACC slice (extended release).

| # | Deviation | Why |
|---|---|---|
| D1 | **Migration of the early per-project sharing (IAM-02).** `0002_tenancy` gives every account "<first name>'s workspace" as owner and moves each project into its owner's workspace; the people it was shared with become members of that workspace with their highest project role. Projects without an owner (the access-code era) go to a "Team" or "Judges" workspace by their old scope, and samples become read-only templates. `project_members` and `projects.access_scope` are dropped, and `ProjectSummary` carries `workspaceId`, `role` and `createdBy` instead of `owner` and `accessScope`. | One migration keeps every project and every person's access, and finishes IAM-09's clean-up in the same step |
| D2 | **Judges keep a shared guest account.** `POST /api/session` with the judge code (on `crest` only) opens a `guest` session of one shared Judges account, an editor of the single `demo` workspace "Judges" (a unique partial index keeps it single). Its jobs are tagged `demo`; it cannot create workspaces, accept invitations, change members or publish recordings, and it sees only published recordings. There is no team-code guest session: on `preview` and `crest` the team code is the sign-up gate. | Every judge sees the same projects, as D-31 describes, without a separate guest identity model |
| D3 | **Form fields.** Sign-up takes first name, last name, email and password; login answers `200 Me` (not `204`). | The team's onboarding design, kept from the early delivery |
| D4 | **Sessions.** A `sessions` row (with `kind` and `workspace_id`) named by an AES-256-GCM sealed cookie; its lifetime is the platform setting `auth.sessionHours` (12, at most 24) from sign-in. The cookie is `Secure` only over HTTPS. scrypt is N=2^15, r=8, p=3. | Server-side sessions revoke at once; no token refresh is needed for a same-origin web app |
| D5 | **Account existence.** Sign-up answers `409 E_EMAIL_TAKEN`. Invitations are links, so inviting no longer reveals whether an address has an account. | Clear feedback for a small team; rate limits bound enumeration |
| D6 | **Workspace names and renaming.** A new account's workspace is "<first name>'s workspace" ([P-06-02](#proposals-for-review)); owners **and admins** rename it, as CONTRACTS §11.2 says (the guide's role table says owner only; [P-06-01](#proposals-for-review)). The switcher lists workspaces in the order the user joined them. | The contract wins over the guide on a conflict (AGENTS.md); flagged in both proposals |
| D7 | **Invitations are links only.** There is no email delivery in the core release: creating an invitation returns its URL once, and the screens show it with Copy. An invitation with an email can only be accepted by that address; one with a `projectId` lands the invitee in that project. Accepting switches the accepting session to the workspace. | Email delivery is extended (ACC-01) |
| D8 | **Request context and settings.** `req.ctx` replaces `request.auth`; it carries the actor, the active workspace and role, the session expiry, and the workspace's effective settings (`req.ctx.config`, module 07), resolved once per request. | One place for every route to read who, where and with which limits |
| D9 | **Row-level security is `FORCE`d.** The application role still owns the tables on Docker and the VM, so every policy is `ENABLE` + `FORCE` (the owner is subject too); only a superuser bypasses them (the laptop's embedded database user and CI's `postgres`). The server tests run the app as a non-superuser role (`systemcraft_test_app`, through the `-c role=` connection option), so a query outside `withTenant` fails in CI. Templates are readable without a context. | Transferring table ownership would change every deployment's grants; `FORCE` gives the same guarantee, and the tests prove it |
| D10 | **Limits.** The general API limit is per user (per IP before sign-in) and AI jobs are limited per user and per workspace, all read from `limits.*` settings; the shared Judges account is limited per session. The workspace soft quota (`workspaces.llm_quota_micro_usd`) is checked at the ledger reservation and refuses with `E_WORKSPACE_QUOTA` as a job error (the job ends `blocked`), because no paid call happens in a request. | IAM-FR-15's refusal happens where the spend is reserved, before any paid call |
| D11 | **Removal closes live connections.** Removing a member or changing a role publishes an in-process membership event; the job event streams (SSE) of a removed member close at once. The collaboration socket joins with module 16. | IAM-FR-10 within the delivered transports |
| D12 | **Proposals followed provisionally (need review).** [P-06-01](#proposals-for-review) and [P-06-02](#proposals-for-review) as in D6; [P-06-05](#proposals-for-review): `/signup?invite=` pre-fills and locks the invitation's email and says which workspace is being joined; [P-06-06](#proposals-for-review): no access-code field through an invitation; [P-06-08](#proposals-for-review): the rate limits and session hours are settings keys with code defaults (module 07). Reverting any one is local: `features/auth/SignUpPage.tsx` or the registry in `core/domain/src/schemas/settings.ts`. | Each was needed to finish the journey end to end; the decision stays with the reviewers |
| D13 | **Open sign-up by default** ([D-46](../../ARCHITECTURE.md#13-decision-register), 2026-12-24). `auth.signup` defaults to `open` on every deployment and may be set to `invite_or_code` or `invite_only` on any of them, so local and the VM behave the same. `APP_ACCESS_CODE` stays required and is checked only under `invite_or_code`. Tests: `D-46 open sign-up on preview and crest` and the gate test set by an administrator (`routes.test.ts`). | The team asked for email and password only; T1's AI budget is still capped by the ledger |

## 4. Testing

- **Owns T-25 (hard, CI):** zero cross-tenant reads or writes in the isolation suite ([IAM-06](#iam-06)); extended by M-01 in the extended release to every new route, stream and table ([PLATFORM §17.4](../../PLATFORM-ARCHITECTURE.md#174-m1-targets)).
- **Shares T-16** (LLM spend ≤ $10) with [08](./08-jobs-events-and-tracing.md) and [09](./09-ai-gateway-and-providers.md): workspace attribution must not weaken the global cap.
- **Shares T-27** (sign-up to first verified result, median under 3 minutes) with [15 Onboarding and templates](./15-onboarding-and-templates.md).
- **Auth tests:** hashing parameters, constant-time comparison, generic errors, rate limits, session revocation on removal, the Origin check on state-changing requests.
- **Migration test:** access-code team, judge and sample projects map to Team, Judges and templates with nothing lost; the access-code end-to-end suite passes unchanged after [IAM-02](#iam-02).
- **Accounts (extended):** no account enumeration (responses and timings the same for known and unknown emails); tokens single use, expiring, stored only as SHA-256; a reset revokes every session; passwords, tokens and email addresses never logged in clear text.
- **Scenarios:** AUTH-01–AUTH-16 and MTN-01–MTN-10, MTN-14 in [TEST-SCENARIOS](../TEST-SCENARIOS.md).
- **Contract checks:** 1–3 (fixtures) and 13 (DDL and `TABLE_COUNT`).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Secrets | `APP_ACCESS_CODE`, `JUDGE_ACCESS_CODE`, `SESSION_SECRET`, `SMTP_URL` only in host env files (mode 600); T1 codes new and distinct from the preview's | §1.5, [01](./01-platform-and-operations.md) |
| Passwords | scrypt parameters as specified; constant-time compare; one hash for unknown emails | [IAM-03](#iam-03) |
| Sessions | Server-side rows; immediate revocation; rotation at sign-in | [IAM-03](#iam-03) |
| Isolation | Three layers; application role owns no table and has no `BYPASSRLS`; T-25 a hard CI gate | [IAM-06](#iam-06) |
| Abuse | Sign-in, sign-up, invitation preview and (extended) recovery rate-limited; Origin check | [IAM-03](#iam-03), [ACC-02](#acc-02) |
| Errors | Another workspace's ID → `404`; one message for all credential failures | [IAM-02](#iam-02), [IAM-03](#iam-03) |
| Logging | Redaction of passwords, tokens and invitation tokens; email as hash prefix only | [IAM-03](#iam-03) |
| Audit | Every sensitive action in `audit_events` | [§2.5](#25-limits-and-audit) |
| Email | `file` refused outside `local`; tokens in the URL fragment; retries visible in the job monitor | [ACC-01](#acc-01) |
| Accessibility | Keyboard-only and screen-reader checks on every form | [IAM-07](#iam-07), [ACC-06](#acc-06) |
| Judges | The judge code works on the judge URL; the presenter signs in with it before the demo | [§2.4](#access-sessions-and-scopes) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| P-06-01 | Settle who renames a workspace (IN-1): this guide says owner only; CONTRACTS §11.2 says owner and admin. Recommend owner and admin, since renaming is low-risk and it simplifies team set-up | The two documents disagree | One line in IAM-04 and the matrix |
| P-06-02 | Settle the default workspace name (IN-2): sign-up creates "<name>'s workspace"; the welcome step pre-fills "<first name>'s workspace". Recommend one rule: "<first name>'s workspace" in both | Users see two different names | Trivial |
| P-06-03 | IAM-09's reset links conflict with D-36, which allows only platform administrators to issue them. In the core release there is no platform administrator yet. Recommend an operator command (`pnpm admin:reset-link --email`, audited, run with database access) for the core release, and the ACC-02 admin route later | A workspace admin's reset link could take over the user's other workspaces | Small |
| P-06-04 | Unify the core soft quota `workspaces.llm_quota_micro_usd` (IAM-08) with the extended setting `usage.llmCostPerDayMicroUsd` ([07](./07-settings-and-administration.md)): the column becomes the per-workspace override of that setting | Two mechanisms for one limit | Migration in ADM-06 |
| P-06-05 | Easier onboarding: when an invitation names an email, pre-fill and lock it on `/signup`, and show "Join <workspace>" as the primary button instead of a generic sign-up | Removes one field and one decision for invited users | Screen-only change in IAM-07 |
| P-06-06 | Easier onboarding: after sign-up, skip the access-code question entirely when the user arrived through `/invite/:token` (already true server-side) and remember the invitation across a sign-in detour | Invited users never see the team code | Small |
| P-06-07 | Retire the judges' guest path once judging ends (OD-9), and invite judges as members thereafter | One fewer shared secret on a long-lived deployment | Small |
| P-06-08 | Move the core rate limits and session hours into the settings registry from the first release (code defaults only), so they are already documented keys when [07](./07-settings-and-administration.md) adds the store (UR-3) | Configurable by default; no later rename | Small; depends on ADM-01 |
