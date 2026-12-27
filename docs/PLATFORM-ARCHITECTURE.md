# SystemCraft · Platform architecture

**Target architecture for a multi-user, multi-tenant SystemCraft: platform milestone M1, after the hackathon.** Status: **proposed** (2026-12-21). This is documentation and design only: nothing in it is built, and it schedules nothing before the hackathon's `release-1`. [Design authority](./ARCHITECTURE.md) · [Interactive overview](./index.html#platform) · [Contracts §12](./implementation/CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) · [Modules 16–22](./implementation/modules/README.md#2-module-map) · [M1 roadmap](./implementation/ROADMAP.md#platform-milestone-m1) · [Setup guide](./SETUP-GUIDE.md) · [User guide](./USER-GUIDE.md) · [Test scenarios](./implementation/TEST-SCENARIOS.md)

---

## 0. Document control

SystemCraft should feel like a **collaborative engineering workspace**, not an individual AI architecture generator. Several people should understand, design, discuss and improve the same system together. This document turns that goal into an architecture. It keeps the product's core principle: the engine decides, the LLM explains (D-01).

**How it relates to the other documents.**

- [ARCHITECTURE.md](./ARCHITECTURE.md) stays the design authority. Its [decision register](./ARCHITECTURE.md#13-decision-register) records D-34–D-44, the decisions taken here.
- This document details those decisions. It also summarises the features already decided in this repository, **without changing them**: multi-tenancy (D-31), real-time collaboration (D-32) and onboarding (D-33).
- Contracts, tables and routes are in [CONTRACTS §12](./implementation/CONTRACTS.md#12-proposed-contracts-platform-milestone-m1). The work is in modules 16–22 ([module map](./implementation/modules/README.md#2-module-map)) and the [M1 roadmap](./implementation/ROADMAP.md#platform-milestone-m1).

**Status labels used in every document.**

| Label | Meaning |
|---|---|
| **Existing** | Built: the documentation, the platform foundation (module 01: setup, server kernel, database, CI, Docker image, VM scripts, LLM layer) and the core editing loop (modules 02–04: catalog, pricing snapshot, engine, editor and projects), plus a first part of accounts: sign-up, sign-in and per-project sharing as owner, editor or viewer, with welcome tours (no workspaces yet). Each module guide's build status lists what is not built |
| **Planned** | Scheduled for the hackathon (D1–D6): modules 01–15, including the decided identity and tenancy, real-time collaboration and onboarding features (D-31–D-33) |
| **Proposed (M1)** | This document: the first platform milestone after the hackathon, modules 16–22 and decisions D-34–D-44 |
| **Later (M2+)** | Listed so that M1 does not block it; not designed in detail |

**What does not change.** The engine and its determinism rules, the hackathon roadmap and scope ([A§14.5](./ARCHITECTURE.md#delivery-scope)), the designs of modules 01–15, D-31–D-33, the hackathon's $10 budget rules, the judge path and the one-page note.

---

## 1. What changes

| Requirement | Before this document | What M1 adds | Decision | Modules | Section |
|---|---|---|---|---|---|
| A · Authentication and user management | Planned: accounts, sessions, workspace roles, invitations (D-31) | A platform administrator; self-service password recovery; profile and account management; an evaluation of tokens versus sessions | D-35, D-36 | [07](./implementation/modules/06-accounts-workspaces-and-access.md), [16](./implementation/modules/07-settings-and-administration.md), [17](./implementation/modules/06-accounts-workspaces-and-access.md) | [§3](#3-authentication-and-authorisation) |
| B · Multi-tenancy | Planned: workspace = tenant, row-level security (D-31) | Workspace lifecycle run by platform administrators, workspace settings and usage limits, the storage-model evaluation | D-37, D-41 | [07](./implementation/modules/06-accounts-workspaces-and-access.md), [16](./implementation/modules/07-settings-and-administration.md) | [§4](#4-multi-tenancy) |
| C · Shared requirements and approach requests | Existing and planned: per-project requirement revisions, AI clarification, the Advisor | Requirement documents with owners, questions any member can answer, review requests, discussion threads and approvals | D-38 | [19](./implementation/modules/14-requirements-and-design-review.md) | [§6](#6-requirements-and-design-review-workflow) |
| D · AI generation and optimisation | Planned: draft, Advisor, decision report, Architect, checks G0–G10 | Approach sets (up to three verified approaches), a deterministic trade-off matrix, optimisation of shared architectures, lineage | D-39 | [20](./implementation/modules/13-ai-decisions-and-approaches.md) | [§7](#7-ai-architecture-generation), [§8](#8-architecture-optimisation) |
| E · Community post | Won't in the hackathon (share by export) | Published, immutable snapshots that signed-in users can view, copy and report; moderation | D-40 | [21](./implementation/modules/17-community-sharing.md) | [§11](#11-community-posts) |
| F · Configurable application | Environment variables and committed configuration files | Platform and workspace settings, feature availability, model routing in settings, bounded limits | D-41 | [16](./implementation/modules/07-settings-and-administration.md) | [§13](#13-configuration) |
| G · Scalability and bursts | One process, a PostgreSQL queue, worker threads, per-process limits | A worker role, fair scheduling, admission control, a shared provider limiter, capacity targets and load tests | D-42 | [18](./implementation/modules/01-platform-and-operations.md) | [§12](#12-background-jobs-and-burst-handling), [§17](#17-deployment-scaling-and-capacity) |
| H · Production readiness | The hackathon baseline ([A§12](./ARCHITECTURE.md#121-security)) | An M1 baseline and an M2+ list | D-43 | [18](./implementation/modules/01-platform-and-operations.md) | [§18](#18-production-readiness) |
| I · Real-time collaborative editing | **Planned and decided** (D-32) | Nothing; summarised and linked | D-32 | [12](./implementation/modules/16-real-time-collaboration.md) | [§9](#9-real-time-collaborative-editing-decided) |
| J · Onboarding | **Planned and decided** (D-33) | Nothing; the journeys are summarised and linked | D-33 | [14](./implementation/modules/15-onboarding-and-templates.md) | [§10](#10-onboarding-decided) |
| K · AI provider keys (added 2026-12-21) | Environment only: the team key on approved Crest hosts, or a developer's own OpenAI key on `local` (Day 1 line) | Owners and admins configure their workspace's own provider in the UI: the type (Crest gateway or OpenAI), the API endpoint and the API key, with no model data. Keys are checked, encrypted, write-only, bound to their endpoint and used only for that workspace's AI jobs | D-44 | [22](./implementation/modules/09-ai-gateway-and-providers.md) | [§13.5](#135-workspace-ai-provider-keys-d-44) |

---

## 2. High-level architecture

SystemCraft stays a **modular monolith**: one codebase and one container image, run in two roles. Modules are folders with clear boundaries, not services. Nothing in M1 needs a microservice, Kubernetes, Kafka or Redis. §12.3 and §17 explain why, and what would change that.

```text
   Browsers: React SPA (preview worker, live document)        Docs site (GitHub Pages, static)
        │  HTTPS: REST · SSE · WebSocket
        ▼
   Caddy: TLS, routing, SSE and WebSocket pass-through
        │
        ▼
   API process(es) · ROLE=api ─────────────── modular monolith (backend)
     kernel: request context · validation · rate limits · errors · configuration resolver
     identity 07 · accounts 17 · administration 16 · onboarding 14 · provider keys 22
     editor 04 · engine runs 03 · scenarios 11 · knowledge 06 · jobs API 08
     requirements 19 · approaches 20 · community 21
     collaboration 12: one Hocuspocus room per open project, in process
        │ reads and writes; jobs enqueued in the same transaction        ▲ job events
        ▼                                                                │ (NOTIFY)
   PostgreSQL 16 ◀──────── Worker process(es) · ROLE=worker ─────────────┘
     tenant data under RLS      dispatcher: fair, per workspace · pg-boss transport
     jobs, events, queue        Piscina threads: engine, sizer, search, scenario batches
     settings, usage, audit     AI pipelines (ai/pipelines) ──▶ platform key, or the workspace's
                                                                endpoint and key: Crest gateway or OpenAI
     sessions, live documents   email sender (accounts 17) ──▶ SMTP provider
```

`ROLE=all` runs both roles in one process: the default for local development and small deployments.

| Component | Responsibility | Scales by | Holds state? |
|---|---|---|---|
| SPA (`frontend`) | Canvas, live document, preview worker, every screen | The user's browser | Local only; the live document syncs to the server |
| Caddy | TLS, routing, SSE and WebSocket pass-through | One per host | No |
| API role | REST and SSE, authentication and authorisation, validation, canonical runs and scenario sets in the pool, enqueuing jobs, collaboration rooms | Vertically first. A second API process needs the collaboration relay ([§17.2](#172-scaling-steps)) | Live rooms in memory, persisted to PostgreSQL every few seconds |
| Worker role | Dispatching and running jobs: AI pipelines, Architect searches, approach sets, emails, workspace purges | More worker processes, then more hosts | No; checkpoints live in PostgreSQL |
| PostgreSQL 16 | All durable state, the queue and the event fan-out | Vertically; read replicas later | Yes, the only stateful service (D-02) |
| LLM providers | Language models behind `LLMClient`: the platform's gateway, or a workspace's own Crest gateway or OpenAI endpoint and key ([§13.5](#135-workspace-ai-provider-keys-d-44)) | Each key's limits, shared through the limiter ([§12.6](#126-provider-rate-limits)) | External |
| SMTP provider | Account emails: recovery, verification, email change | The provider | External |

**Where the modules run.** Pure packages (`domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer`, `scenarios`, `collab`) run in the browser and on the server, and their layer rules are unchanged ([A§4.4](./ARCHITECTURE.md#44-layers-packages-and-dependency-rules)). M1 adds two pure functions: `selectPatternSets` in `knowledge` and `approachMatrix` in `scenarios`. The approach pipeline goes in `ai/pipelines`. Every other M1 module is a server folder plus screens.

---

## 3. Authentication and authorisation

### 3.1 Identities and roles

| Identity | What it is | Status |
|---|---|---|
| User | An account with an email and a password, and optionally memberships in several workspaces | Planned (IAM-03) |
| Session | A server-side row behind an HttpOnly cookie. It has one active workspace | Planned (IAM-03) |
| Guest session | The judges' access-code path into the Judges workspace | Planned (D-31). M1 does not change it; retiring it is OD-9 |
| Platform role | `users.platform_role`: `none` or `admin` | Proposed (M1, D-35) |
| Workspace role | `owner`, `admin`, `editor`, `viewer`, one per membership | Planned (D-31) |

**The requested roles mapped to SystemCraft's roles (D-35).** The workspace roles decided in D-31 are not renamed. The requested roles map onto them:

| Requested role | SystemCraft role | Scope | Granted by |
|---|---|---|---|
| Platform Administrator | `platform_role = 'admin'` | The whole platform: workspaces, settings, usage, moderation. **No** access to workspace content | The bootstrap command (`pnpm admin:grant`, run by an operator with database access) or another platform administrator |
| Tenant Administrator | Workspace `owner` or `admin` | One workspace: members, invitations, settings. The owner can also rename, transfer and delete it | The workspace creator becomes `owner`; an owner or admin can grant `admin`, and only an owner can grant `owner` |
| Tenant Member | Workspace `editor` (can change things) or `viewer` (read-only) | One workspace's projects | An owner or admin, by invitation or a role change |

A platform administrator who needs to see a workspace's content must be invited into it like anyone else. Support access that a tenant grants for a limited time is Later (M2+).

### 3.2 Permission matrix

✓ allowed · — denied · ⚙ depends on a workspace setting ([§13.4](#134-settings-catalogue)). The guard for each route is in [CONTRACTS §12.5](./implementation/CONTRACTS.md#125-proposed-routes).

| Action | Platform admin | Owner | Admin | Editor | Viewer |
|---|---|---|---|---|---|
| Change platform settings, model routes, feature availability | ✓ | — | — | — | — |
| List workspaces with usage metadata; suspend, reactivate or delete a workspace; set workspace quotas | ✓ | — | — | — | — |
| Moderate community posts (hide, restore) | ✓ | — | — | — | — |
| Read a workspace's projects, requirements, versions, runs, conversations | Only as a member | ✓ | ✓ | ✓ | ✓ |
| Rename the workspace; transfer ownership; delete the workspace | ✓ (delete) | ✓ | — | — | — |
| Invite members, change roles (never above their own), remove members | — | ✓ | ✓ | — | — |
| Configure the workspace's AI provider (endpoint and key), check or remove it; choose the active provider (D-44) | — | ✓ | ✓ | — | — |
| Issue a password reset link (`admin_link` recovery) | ✓ (after out-of-band verification) | — | — | — | — |
| Change workspace settings (policies, feature opt-outs) | — | ✓ | ✓ | — | — |
| Create, rename or import projects; edit the diagram; run scenarios | — | ✓ | ✓ | ✓ | — |
| Edit the requirement document; answer questions | — | ✓ | ✓ | ✓ | — |
| Comment in discussions; respond to review requests | — | ✓ | ✓ | ✓ | ⚙ (default ✓) |
| Request reviews; mark a requirement revision as agreed (requirement owner) | — | ✓ | ✓ | ✓ | — |
| Start AI jobs: draft, approaches, Advisor, report, Architect, optimisation | — | ✓ | ✓ | ✓ | — |
| Apply an AI result or restore a version | — | ✓ | ✓ | ✓ | — |
| Approve an architecture version; revoke an approval | — | ⚙ (default ✓) | ⚙ (default ✓) | ⚙ (default —) | — |
| Publish a version to the community; unpublish the workspace's posts | — | ⚙ (default ✓) | ⚙ (default ✓) | ⚙ (default —) | — |
| Browse, view, copy and report community posts | ✓ | ✓ | ✓ | ✓ (copy needs editor in the target workspace) | ✓ (view and report) |
| Manage their own account: profile, password, sessions, deletion | ✓ | ✓ | ✓ | ✓ | ✓ |

### 3.3 Authentication flows

**Registration** (planned, IAM-03; verification is proposed in ACC-04). Built early without workspaces: sign-up takes `firstName` and `lastName` and creates no workspace ([06 build status](./implementation/modules/06-accounts-workspaces-and-access.md#build-status)):

```text
 /signup ─▶ POST /api/auth/signup {email, password, name, accessCode?}
   ├─ the sign-up gate: open by default; an administrator may require an invitation or the team access code (D-31, D-46)
   ├─ scrypt hash · user row · own workspace "<name>'s workspace" (owner) · session · cookie
   ├─ if auth.requireEmailVerification: send a verification link; the banner stays until it is verified
   └─ onboarding: welcome step (D-33)
```

**Login and logout** (built early, CONTRACTS §5.1): `POST /api/auth/login` returns `200 Me` and a rotated session cookie. Every failure returns the same `401 E_INVALID_CREDENTIALS` with similar timing. After 5 failures per IP or per email in 10 minutes, it returns `429`. `POST /api/auth/logout` revokes the session row.

**Password recovery** (proposed, ACC-02):

```text
 1. /forgot-password ─▶ POST /api/auth/recovery {email}
      always 202 with the same message, whether or not the account exists (no enumeration)
 2. if the account exists and recovery is on: queue an email job holding a delivery intent
      (user, purpose); no token exists yet, so none sits in the queue
 3. the email job mints the token when it sends: 32 bytes, only its SHA-256 stored, single use,
      valid for 30 minutes from minting; earlier unused tokens are cancelled; a retry mints anew
      ─▶ SMTP: a link to PUBLIC_BASE_URL/reset-password#<token>
      the token goes in the fragment, so it is never in a server log or a Referer header
 4. /reset-password ─▶ POST /api/auth/reset {token, newPassword}
      validates the token and the password policy, sets the new hash, marks the token used,
      revokes every session of that user, writes an audit event
 5. the user signs in again
```

Where `auth.recovery = admin_link`, the fallback when no email transport is configured, a **platform administrator** issues the same single-use link without email. It is issued after verifying the person out of band, shown once for delivery through that verified channel, and audited. Workspace owners and admins cannot issue usable reset links in M1: an account spans workspaces, so a reset issued by one workspace's admin could take over the user's other workspaces. This narrows IAM-09's admin-issued links (P1, D-31) and is recorded in D-36.

**Account management** (proposed, ACC-03 and ACC-05):

- A **password change** needs the current password and revokes the user's other sessions.
- An **email change** needs the password and a link sent to the new address. The old address receives a notice.
- **Account deletion** is refused while the user is the last owner of any workspace (`409 E_LAST_OWNER`). Otherwise it removes memberships and sessions, deletes credentials, and replaces the name and email with a tombstone. Authored content stays with its workspace, shown as "Deleted user".
- **Export my data** returns the user's profile, memberships and authored comments as JSON.

### 3.4 Sessions and tokens (D-36)

| Concern | M1 rule |
|---|---|
| Mechanism | Server-side sessions (D-31): an opaque, random session ID in an encrypted HttpOnly, Secure, SameSite=Strict cookie, and a `sessions` row holding the user, the active workspace, the expiry and the revocation |
| Lifetime | Absolute expiry `auth.sessionHours` (default 12, bounds 1–24). Idle expiry is Later |
| Rotation | A new session ID at sign-in, password change and email change |
| Revocation | Immediate, because every request reads the row: sign-out, password reset or change, removal from a workspace (its sessions lose that workspace), role change, account deletion, workspace suspension |
| Live connections | WebSocket and SSE connections are authorised at connect time. Membership events close them (D-32) |
| Expiry in the app | A request on an expired or revoked session returns `401 E_UNAUTHENTICATED`. The app keeps unsaved edits in memory (EDT-01), sends the user to sign-in with the current same-origin path, and returns there afterwards, in the active workspace. Any other return target is ignored, and the app opens the start screen |
| Single-use tokens | Invitation (7 days), password reset (30 minutes), email verification and email change (24 hours): 32 random bytes, SHA-256 stored, never logged |

**Why not JWT access and refresh tokens?** The only client in M1 is the same-origin SPA. For a browser, a cookie session is simpler and safer:

| | Cookie session (chosen) | JWT access and refresh tokens |
|---|---|---|
| Revocation | Immediate (row lookup) | Only at access-token expiry, unless a deny-list is added, which is a session table again |
| Storage in the browser | HttpOnly cookie, unreadable by scripts | Script-readable storage, an XSS target, or a cookie anyway |
| Complexity | One lookup per request, already planned | Signing keys, rotation, refresh endpoint, reuse detection |
| Cross-origin clients | Not needed in M1 | Their main advantage |

Tokens are appropriate when SystemCraft gains a **programmatic API** (CLI, CI integration). That will use **personal access tokens**: opaque, hashed, scoped to one workspace, with expiry and revocation (Later, M2+). Third-party sign-in (OAuth or SSO) and multi-factor authentication are also Later.

### 3.5 Authorisation pipeline

```text
 request ─▶ access plugin: cookie ─▶ session row ─▶ req.ctx { actor, workspace, role, platformRole, config }
         ─▶ route guard (exactly one):
               public · requireUser · requireWorkspace(action) · requireProject(projectId, action)
               · requirePlatformAdmin · requireCommunity (a signed-in user, cross-workspace read)
         ─▶ handler: database access inside withTenant(ctx) (RLS); platform routes read only the admin metadata views
         ─▶ audit event for sensitive actions ─▶ response
```

- **Public routes** are few, and they are rate-limited. They are: health; the invitation preview; recovery request and reset; sign-up and sign-in.
- **Project-scoped routes** go through `requireProject`, which returns `404` for another workspace's IDs (D-31).
- **Platform routes** (`/api/admin/*`) need `requirePlatformAdmin`; anyone else gets `403 E_FORBIDDEN_ROLE`. They read through metadata views (`admin_workspace_summary`, `admin_user_summary`, `admin_job_summary`; [CONTRACTS §12.4](./implementation/CONTRACTS.md#124-proposed-tables)). These views have no content columns: no job inputs, results, prompts or raw errors. Platform routes write only through named lifecycle functions, and audit every change. Their reads appear in the request log, with the administrator's user ID, not in the audit table. `withSystem` stays reserved for the dispatcher, sweeper, boot reclaim and the purge job (A§7.9).
- The **isolation suite** (T-25) is extended to every M1 route and table ([TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md)).

### 3.6 Security considerations

- **Passwords and accounts.**
  - scrypt hashing (D-31), compared in constant time, with one hash run for unknown emails.
  - The password policy has a fixed minimum of 10 code points.
  - Recovery and verification responses never reveal whether an account exists.
- **Abuse and request forgery.**
  - Rate limits on sign-in, recovery, sign-up and invitations.
  - The Origin check on state-changing requests and on the WebSocket upgrade (D-31, D-32).
- **Platform administrators.**
  - Their actions are audited with actor, target, before and after.
  - Granting the role needs the bootstrap command or another platform administrator.
  - Every grant is audited.
- **Least privilege in the database.** The application role owns no table and has no `BYPASSRLS` (D-31). Platform routes switch to system mode only inside audited functions.
- **Secrets.** Secrets stay in environment files or the secret store ([§18](#18-production-readiness)). The one exception is workspace AI provider keys, stored encrypted in the database ([§13.5](#135-workspace-ai-provider-keys-d-44)). Logs redact passwords, tokens and email addresses (REPO §9).

---

## 4. Multi-tenancy

### 4.1 Tenant model and lifecycle

A **workspace is the tenant** (D-31). Every project, and everything inside a project, belongs to exactly one workspace. Users join workspaces through memberships.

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
          deleting (30-day grace, retention.deletedWorkspaceDays) ─▶ purge job ─▶ purged (tombstone row)
                │ restore within the grace period (platform admin)
```

| Transition | Who | Effects |
|---|---|---|
| Create | Any signed-in user (their own workspace), or a platform admin for a named owner (by invitation) | Default workspace settings; an owner membership; usage counters |
| Suspend and reactivate | Platform admin, with a reason | Sessions lose this workspace, and its live rooms and streams close. Queued jobs are cancelled, and running jobs stop at their next step: every job write checks that the workspace is `active`, so a running writer cannot commit after suspension. Posts stay published |
| Delete | Owner (name confirmation) or platform admin | Becomes `deleting`, and the suspension effects apply. Community posts are unpublished. After the grace period, the `tenant_purge` job runs:
<br>• it locks the workspace row (restore takes the same lock) and sets `purge_started_at`, after which restore returns `409`;
<br>• it deletes the tenant's rows in dependency order, clearing `jobs.proposal_id` before deleting proposals;
<br>• it keeps only the workspace row, as a **tombstone** (`purged`, name cleared), and the rows that must outlive it: `budget_ledger` (its job IDs are plain text), `usage_counters` and `audit_events`, which keep their references;
<br>• it writes an audit summary |

### 4.2 Membership, invitations and switching

These are decided and unchanged (D-31, [IAM](./implementation/modules/06-accounts-workspaces-and-access.md)):

- **Invitations.** Links that the inviter copies: single use, valid for 7 days, stored only as a hash, optionally naming a project.
- **Roles.** Owner, admin, editor and viewer. The last owner cannot leave.
- **Active workspace.** One per session, switched from the header. Opening a link to another workspace's project offers to switch, if the user is a member.

M1 adds one thing: **workspaces created by a platform administrator**. These start with an owner invitation instead of an owner. Who may invite stays as decided in D-31: owners and admins only.

### 4.3 What is tenant data

| Data | Tables | Scope column | Row-level security | Status |
|---|---|---|---|---|
| Projects | `projects` | `workspace_id` (`is_template` rows are global, read-only) | Yes | Planned |
| Requirements | `requirement_revisions`, `requirement_questions` | `project_id` | Yes, through the project | Existing; questions proposed |
| Architectures | `graph_versions`, `collab_documents`, `architecture_approvals` | `project_id` | Yes | Existing, planned, proposed |
| Approaches | `approach_sets`, `approaches`, `proposals` | `project_id` | Yes | Proposed; `proposals` planned |
| Simulations | `engine_runs`, `scenario_sets`, `search_records`, `candidate_evals` | `project_id` | Yes | Planned |
| Conversations | `advisor_threads`, `advisor_messages`, `discussion_threads`, `discussion_comments`, `review_requests`, `review_responses` | `project_id` | Yes | Planned and proposed |
| Jobs and evidence | `jobs`, `job_events`, `reports`, `findings`, `trace_spans`, `llm_cache`, `llm_prompts`, `replay_recordings` | `project_id` (`jobs.workspace_id` added) | Yes | Planned |
| Workspace records | `memberships`, `invitations`, `workspace_settings`, `usage_counters`, `onboarding_progress`, `audit_events` (workspace rows) | `workspace_id` | Yes | Planned and proposed |
| Platform records | `users`, `sessions`, `platform_settings`, `audit_events` (platform rows), `budget_ledger`, `gateway_keys` | None | No; reached only through guarded routes | Planned and proposed |
| Community | `community_posts`, `community_reports` | None: **cross-workspace by design** | No; holds only published copies | Proposed |

### 4.4 Isolation

The three layers of D-31 apply unchanged to every M1 table and route:

1. The request context comes from the server.
2. `requireProject` or `requireWorkspace` runs on every scoped route.
3. Row-level security on `workspace_id` or through `project_id`, under a role that cannot bypass it.

M1 adds five rules:

- **Data crosses a workspace boundary only as a copy.** It does so through an explicit action: using a template, copying a community post, or importing a JSON export. A post holds a snapshot, never a reference to live tenant rows.
- **Platform administrators see metadata, not content.** Admin routes return workspace names, member counts, usage and status through the metadata views (§3.5). They never return projects, requirements, conversations or job contents.
- **Aggregates stay per workspace.** Usage counters, limits and queue fairness are keyed by workspace, so one tenant's load or usage is never visible to another.
- **IDs stay inside their project.** A request scoped to one project that names a row of another project, even in the same workspace, is refused with `404 E_NOT_FOUND`, as for an ID outside the caller's scope. Composite foreign keys enforce this in the database, and the server checks polymorphic anchors in the same transaction.
- **The isolation suite (T-25) gains every M1 route, stream and table** before M1 ships (M-01, [§17.4](#174-m1-targets)).

### 4.5 Storage model: shared tables, separate schemas or separate databases (D-37)

| Criterion | Shared database, shared tables, `workspace_id` + RLS (**chosen**, D-31) | Schema per tenant | Database per tenant |
|---|---|---|---|
| Isolation strength | Logical. RLS makes a missed filter fail closed, and the isolation suite proves it | Stronger: a missing `search_path` fails loudly | Strongest: separate credentials and files |
| Cross-workspace features | Simple: templates, community, platform admin metadata, usage | Needs cross-schema queries or copies | Needs a separate shared database for global data |
| Migrations | One migration, one run | One per schema: slow, and partial failures are possible | One per database, plus orchestration |
| Operations | One database, one backup, one pool | Pool and catalog bloat grow with tenants | Many instances or databases; connection count grows with tenants |
| Noisy neighbours | Handled in the application: per-workspace limits, fair scheduling | The same | Physical isolation |
| Per-tenant restore or export | Filtered export | Per-schema dump | Per-database dump |
| Cost at M1 scale (about 50 workspaces) | Lowest | Moderate | Highest |
| Fit for this project | High: small team, one PostgreSQL (D-02), many small tenants | Low | Low |

**Recommendation:** keep shared tables with RLS.

**Revisit when** one of these happens:

- A tenant contractually needs physical isolation or data residency.
- A single tenant's load cannot be contained by limits.
- Per-tenant restore becomes a frequent request.

The path then is a **dedicated database for that tenant only**, with routing by workspace (Later, M2+). The schema stays identical, because every table already carries its scope.

---

## 5. Users, workspaces and projects

```text
 users ──< memberships >── workspaces ──< projects ──< requirement_revisions ──< requirement_questions
   │  (role per membership)   │   │          │
   │                          │   │          ├──< graph_versions ──< architecture_approvals
   ├──< sessions (one active workspace)      ├──< approach_sets ──< approaches ──> proposals ──> engine_runs
   │                          │   │          ├──< engine_runs, scenario_sets, search_records (simulations)
   ├── authored: comments,    │   │          ├──< jobs ──< job_events (generation sessions)
   │   versions (author_ids), │   │          ├──< advisor_threads ──< advisor_messages (AI conversations)
   │   approvals, posts       │   │          ├──< discussion_threads ──< discussion_comments
   │                          │   │          ├──< review_requests ──< review_responses
   │                          │   │          └──1 collab_documents (live state)
   │                          │   ├──< invitations      ├──1 workspace_settings      ├──< usage_counters
   │                          │   └──< audit_events     └──< community_posts (published copies, cross-workspace)
   └── platform_role (none | admin)          platform_settings (one row per key)
```

| Rule | Detail |
|---|---|
| Content belongs to workspaces, not users | Leaving a workspace or deleting an account leaves its projects and history in place. Authorship stays as a user ID, shown as "Deleted user" after deletion |
| Projects belong to one workspace | Moving a project between workspaces is a copy: export and import, or a community post |
| Every project-scoped row carries its `project_id` | So RLS applies through the project, and the purge job can delete in dependency order |
| Requirement ownership | Each project has a **requirement owner** (`projects.requirement_owner_id`, the creator by default, transferable by owner or admin). The owner answers for the document and marks revisions as agreed. Every editor can edit it |
| Version authorship | Versions made from the shared document record `author_ids` (D-32). AI versions record their job, and their origin: `ai_draft`, `ai_approach`, `ai_architect` and so on |

---

## 6. Requirements and design review workflow

### 6.1 Concepts (D-38)

| Concept | What it is | Stored as |
|---|---|---|
| Requirement document | The project's requirements, in sections: overview, functional needs, workload and targets, constraints, assumptions | Each save is a new immutable row in `requirement_revisions`, with `content` (sections), `spec` (the existing structured targets), author and change note |
| Confirmed revision | A revision whose targets the checks use (G4), as today. Only a person confirms: the existing checklist confirm, or `confirmed: true` when saving a revision. Otherwise a new revision keeps its base revision's state, including a revision created by answering questions. AI extraction alone never confirms | `requirement_revisions.confirmed` (existing) |
| Agreed revision | A revision the requirement owner marked as agreed after review | `agreed_at`, `agreed_by` on the revision |
| Question | A clarifying question: one the AI found, or one a member asked. It can block generation | `requirement_questions` |
| Review request | A request to named members to review a requirement revision, an approach set or a version | `review_requests`, `review_responses` |
| Discussion thread | Comments anchored to the project, a requirement revision, an approach set, an approach or a version | `discussion_threads`, `discussion_comments` |
| Approval | A recorded decision that a version is the approved architecture against a requirement revision | `architecture_approvals` |

**Visibility.** Everything in a project is visible to every member of its workspace (D-31). M1 adds no per-project access lists. **Sharing** therefore means one of three things:

- pointing members at the document;
- requesting their review;
- inviting someone to the workspace, optionally naming the project (an existing invitation feature).

Restricted projects with their own member lists are Later (M2+), if tenants need privacy inside a workspace.

### 6.2 The workflow

| Step | Who | What happens | Records written | Module |
|---|---|---|---|---|
| 1. Create a project | Editor+ | Blank, from a template, by import, or by "Describe it" | `projects`, first version | Editor (planned) |
| 2. Define requirements | Editor+ (the creator becomes requirement owner) | Write sections, or paste text that the AI extracts (G0). Workload and targets are structured fields | `requirement_revisions` (rev 1, 2, …) | Requirements 19 |
| 3. Share | Owner of the requirement, or any editor; invitations by owners and admins only (D-31) | Request a review from chosen members. To bring in someone new, an owner or admin invites them to the workspace with the project named | `review_requests`; invitations (planned) | Requirements 19, Identity 07 |
| 4. Ask or request approaches | Editor+ | Ask a question (the Advisor, or a discussion thread), or request an approach set | `advisor_threads`, `discussion_threads`, `approach_sets`, `jobs` | Requirements 19, Approaches 20 |
| 5. AI analyses the requirements | System | Extraction, cross-check (G0), domain defaults, retrieval | Job checkpoints | AI assistant 10 (planned) |
| 6. Clarify | System, then any editor | Code finds conflicts and missing core targets, and the LLM phrases them as questions. Blocking questions stop generation until answered or explicitly assumed | `requirement_questions`; a new revision per answer batch | Requirements 19 |
| 7. Generate approaches | System | Up to three verified approaches (three by default) from distinct pattern sets ([§7.3](#73-approach-sets)) | `approaches`, `proposals`, `engine_runs` | Approaches 20 |
| 8. Review and compare | All members | Trade-off matrix, side-by-side diagrams, decision report | `reports` (on demand) | Approaches 20 |
| 9. Discuss and refine | All members, edits by editors | Threads on approaches and versions, live co-editing of the applied approach, Advisor questions, optimisation | `discussion_comments`, `graph_versions` | Requirements 19, Collaboration 12, Approaches 20 |
| 10. Approve and keep the history | Approver roles (default owner and admin) | Approve a version against a requirement revision. The server records the coverage evidence (G4, G5) of that exact pair; mandatory gaps need an explicit "approve with exceptions" note. Later edits make new versions, and the approval stays on its version | `architecture_approvals` | Requirements 19 |

```text
 Editor A           Server                       Worker                    Editor B / Viewer C
   │ save requirement rev 3 ─▶ requirement_revisions
   │ request review (B, C) ─▶ review_requests ───────────────────────────▶ "Needs my review"
   │ request approaches ─────▶ 202 {jobId} ─▶ jobs (approaches, pinned rev 3)
   │                                            extract + G0 ─▶ 1 blocking question
   │◀──────────── SSE: done, Blocked (waiting_for_answers) ◀─── job ends; no worker held
   │                         requirement_questions ◀───────────────────────── B answers
   │                         rev 4 ─▶ one continue job (resumeOf), pinned to rev 4
   │                                            3 pattern sets ─▶ compose ─▶ validate ─▶ size ─▶ verify
   │◀──────────── SSE: approach 1, 2, 3 (partial results), matrix, done
   │ compare, discuss ◀──────────────────────────────────────────────────▶ comments (B, C)
   │ apply approach 2 ─▶ graph_versions (ai_approach) ─▶ live document for everyone
   │ edits together (D-32) ─▶ versions v5, v6
   │                                                               owner approves v6 against rev 4
```

### 6.3 Versioning and pinning rules

- **Revisions and versions are immutable.** Requirement revisions and graph versions are never edited, only superseded.
- **Every AI job pins its inputs.** Approach sets, drafts and optimisations pin a requirement revision and, where relevant, a base version. Results are always shown against their pins (existing rule, A§7.6).
- **A newer revision does not rewrite earlier results.** If the requirements change after an approach set was generated, the set is marked "based on rev N (current rev M)" and is not silently regenerated.
- **An approval pins a version and a revision, and records its evidence.** That is the canonical run plus the G4 coverage and G5 counts of that version against that revision. An approval despite mandatory gaps is labelled "with exceptions" and carries the approver's note; it is never shown as verified compliance. When the head moves on, the project shows "changed since approval".
- **A new approval supersedes the previous one.** Approvals form a history; revoking one needs a reason.
- **Answering a blocking question creates a new revision.** A job waiting for answers then resumes against that revision ([§7.2](#72-understanding-and-clarifying-requirements)).

### 6.4 Tenant boundaries

Everything in this workflow stays inside the workspace and under RLS. Reviewers and commenters must be members, so a review request can only name members. To bring in an outsider, invite them to the workspace first.

Public sharing is the community post: a reviewed copy, never the live project ([§11](#11-community-posts)). Notifications are in-app lists in M1: "Needs my review" and "Open questions in my projects". Email notifications and @mentions are Later.

---

## 7. AI architecture generation

### 7.1 Responsibilities (extends [A§10.1](./ARCHITECTURE.md#101-division-of-labour))

| Capability | The LLM does | Deterministic code does |
|---|---|---|
| Understand requirements | Maps text to capabilities, domain and input IDs; proposes question wording | Parses quantities and units (G0), detects conflicts and missing core targets, applies domain defaults as "Assumed", decides which questions block |
| Clarify | Phrases the questions that code identified; summarises an answer into a requirement edit for a person to confirm | Stores questions and answers, creates revisions, re-runs G0 |
| Generate approaches | Composes one topology per pattern set, qualitative settings only, and cites facts | Chooses the pattern sets, validates and repairs, sizes every number, verifies with the engine (G1–G5), runs G10 |
| Analyse trade-offs | Explains the matrix by selecting claim IDs (G6, G7) and writes cited pros and cons (G8) | Computes every matrix value, dominance and the recommendation (A§9.7); renders numbers from claims |
| Optimise | Proposes moves (Architect rounds) | Enumerates, sizes, verifies and certifies (G9); compares original and optimised |
| Trace | Nothing | Links every number to its run and every approach to its proposal, job, revision and versions |

**The LLM never states a number of its own.** Cost, capacity, utilisation, latency, headroom and every derived figure come from engine runs. The text contains claim IDs, and the renderer inserts the values (G6, G7; [A§2.6](./ARCHITECTURE.md#26-grounding-contract)). A model output that contains a number not bound to a claim is rejected, not displayed.

### 7.2 Understanding and clarifying requirements

1. **Extract and cross-check** (existing draft steps A–C, [A§10.5](./ARCHITECTURE.md#105-ai-first-draft)). Quantities come from code. Missing values take domain defaults marked "Assumed". Conflicting targets are flagged.
2. **Classify gaps** (proposed). Code turns flags into questions:
   - **blocking**: two values conflict for the same target, or the workload or core target has no default (no request rate, and no domain profile to supply one);
   - **assumption to confirm**: a default was applied;
   - **informational**: anything else.
3. **Ask.** Questions appear on the requirement document for every member. Any editor can answer: the answers form a new revision. A blocking question can also be resolved by **"Proceed with this assumption"**, which records the assumption in the revision.
4. **Continue.** A job that meets blocking questions **ends**: its status is `Blocked`, with reason `waiting_for_answers`. That status is terminal (A§7.4), and the job keeps its checkpoints and holds no worker. The approach set's status becomes `waiting_for_answers`. When an editor's answers create the new revision, the server creates **one continue job** (`input.resumeOf`) pinned to that revision. It becomes the set's current job, and the set returns to `running`. Its idempotency key is the blocked job plus the revision, so answering twice never starts two jobs. Completed steps are reused by reference, as for every continue job. There is no timer: unanswered questions simply leave the set waiting.

### 7.3 Approach sets

An **approach set** is up to three verified candidate architectures (three by default) for one requirement revision, built from **distinct pattern sets**. It promotes the existing P1 step L of the draft pipeline ("two alternative pattern sets, scored by the engine and the checklist").

| Step | Kind | Detail |
|---|---|---|
| 1. Pin | Code | Requirement revision (confirmed), optional base version, approach count (`workspace.approachesDefault`, at most `ai.approaches.max`, at most 3) |
| 2. Understand once | Code, then LLM | Draft steps A–D once for the whole set: extraction, G0, defaults, retrieval |
| 3. Choose pattern sets | Code (`selectPatternSets`) | Rank the pattern sets applicable to the requirement's traits by applicability and stable ID. Keep up to N that differ in at least one decisive dimension: caching strategy, synchronous or asynchronous write path, compute model, data store family. Fewer distinct sets means a smaller set, explained |
| 4. Compose each | LLM | Draft step E per pattern set, qualitative only |
| 5. Check each | Code | Steps F–H per approach: validate and repair (the job shares one repair limit), size, verify at 1× and the peak, G4 coverage, G5 checklist, then the five failure tests and N+1 on the sized design |
| 6. Compare | Code (`approachMatrix`) | The trade-off matrix ([§7.4](#74-trade-off-analysis)), dominance, the recommendation |
| 7. Explain | LLM | Cited pros and cons per approach and a matrix summary from claim IDs (G6–G8) |
| 8. Publish | Code | Approaches stream as each finishes: `partial_result` events, so one slow or failed approach never hides the others |

**Limits.** At most 3 approaches, with two composed in parallel. The job has one budget reservation, and one approach-set limit per workspace per day (`usage.approachSetsPerDay`). The maximum duration is 150 s per attempt (`jobs.approaches.maxDurationSec`).

**Outcomes.**

- An approach that fails validation after repairs is reported as **not produced**, with its reasons. It is never shown as a valid design.
- If the gateway stays unavailable past the deferral limit ([§12.6](#126-provider-rate-limits)) and a compatible reference template exists for the confirmed requirement, the set ends `degraded` with one **labelled template approach** (status `template`). It is the existing fallback, checked by steps F–H like any approach, with no LLM pros and cons. Without a compatible template, the job fails with `E_GATEWAY_UNAVAILABLE`.
- Applying an approach is the existing apply flow: a new version with origin `ai_approach`, pinned to the set. A template approach keeps its true origin, `reference_template`. An approach that was not produced cannot be applied.

### 7.4 Trade-off analysis

Every value comes from engine runs and checks on the sized approach, at the same workload:

| Dimension | Source |
|---|---|
| Verdict at 1× and at the peak | Engine verdict, with the binding check |
| Monthly cost, with pricing status | Cost model (priced, partly priced or unavailable) |
| Slowest synchronous path latency | Latency model at the peak regime |
| Headroom | Highest utilisation at the peak, and "Breaks at" (the surge multiplier at which a check first fails) |
| Resilience | Five failure tests passed, and the N+1 result |
| Coverage | G4 mandatory gaps against the confirmed requirement |
| Checklist | G5 findings by severity |
| Size and complexity | Component count, distinct families, managed services |
| Cheaper design | G10 status: a cheaper verified variant exists, none was found, or the search was incomplete |
| Qualitative labels | Knowledge-card labels, such as operational complexity. Labels, not scores (A§10.7) |

- **No weighted score** (D-23). The matrix marks dominated approaches: those worse or equal on every measured dimension.
- **The recommendation is deterministic.** It applies the compare-and-rank rules of [A§9.7](./ARCHITECTURE.md#97-compare-filter-and-rank-deterministic-d-08): feasibility first, then the documented ranking. Otherwise it is the no-fit action. The LLM cannot change it.

### 7.5 Traceability and revision history

- **Each number traces to its run.** Every displayed number links to its engine run and derivation (Explain this number, existing).
- **Each approach records its origin.** That is its pattern set, proposal, job, requirement revision, check runs and claims.
- **Each version records where it came from.** That is its parent, origin, job, approach set (if any), authors and approvals.
- **The lineage panel** (APR-06) shows requirement revision → approach set → applied approach → versions → optimisation → approval. Each item links to its evidence. The trace view (existing) shows every LLM call, tool run and decision for the jobs involved.

### 7.6 Failure handling

| Failure | Behaviour |
|---|---|
| Gateway down or circuit open | Jobs are **deferred**, not failed ([§12.6](#126-provider-rate-limits)): back to `Queued` with `not_before`, for at most 10 minutes in total, then `E_GATEWAY_UNAVAILABLE`. Deterministic features keep working, and an approach set falls back to the labelled template approach where one fits ([§7.3](#73-approach-sets)) |
| Budget, quota or usage limit reached | Refused before any paid call with `429` and the limit's name (`E_USAGE_LIMIT`, `E_WORKSPACE_QUOTA`) |
| One approach fails | The others are still published; the set is `Degraded`, with that approach's reasons |
| Blocking questions not answered | Nothing runs; the set stays "waiting for answers" until an editor answers or assumes |
| Worker crash | Lease expiry and resume from checkpoints; no completed paid step is repeated (A§7.4, M-06) |

---

## 8. Architecture optimisation

Any editor can optimise any version of a shared architecture: the head, an approved version or an approach. Optimisation is the existing AI Architect (D-07, [A§10.8](./ARCHITECTURE.md#108-ai-architect-d-07)), run on a version that a colleague may have made.

```text
 version vN (any member's work) ──▶ "Optimise" (editor) ──▶ architect job, pinned to vN, rev R, constraints
      baseline run ─▶ declared space S ─▶ enumerate + agent rounds ─▶ verify ─▶ certificate (G9)
                                                     │
                       original vs optimised: diff, deltas per dimension, certificate, report
                                                     │
          apply (editor) ─▶ v(N+k) with origin ai_architect into the live document ─▶ needs re-approval
          or leave it: the result stays on the project as "ready to apply", visible to every member
```

- **Comparing original and optimised.** The existing compare view and diff show the change list, before and after per dimension, the certificate status and the decision report (on request). For a shared architecture, the panel also says whose version was the baseline, and whether that version is approved.
- **Approval interplay.** Applying an optimisation makes a new version. An existing approval stays on its own version until someone approves the new one.
- **Deterministic validation of AI-proposed changes.** These guarantees are unchanged:
  - Moves are checked against the allowed move list.
  - Every candidate is validated (G1, G2), sized by code and verified by the engine.
  - Coverage (G4) and mandatory traits are enforced.
  - Savings are quoted only against a priced baseline.
  - "Lowest cost" is claimed only with a complete certificate (G9).
  - Apply runs the existing pin and head checks against the live document (D-32).
- **Revision history.** Optimisations appear in the version history with their origin, job and certificate.

---

## 9. Real-time collaborative editing (decided)

**Decided in D-32 and unchanged by this document.** The design is in the [collaboration module](./implementation/modules/16-real-time-collaboration.md#shared-document), [A§7.9](./ARCHITECTURE.md#79-identity-tenancy-and-collaboration) and [CONTRACTS §11.3](./implementation/CONTRACTS.md#113-collaboration-protocol). It is a CRDT document per project (Yjs), served by Hocuspocus inside the API process over WebSocket, with server-made versions.

The collaboration module records the alternatives that were rejected: a hosted collaboration service, operational transforms, and last-writer-wins saves. This table maps the requested workflow onto the decided design:

| Requested step | Decided behaviour |
|---|---|
| 1–2. Open a diagram; the server checks membership and role | The WebSocket upgrade passes the Origin check and the request context. A user from another workspace is closed with `4401` before any sync; viewers join read-only |
| 3–4. Join the session; see the other participants | Awareness: avatars, "N editing", coloured cursors and selections, a Live, Reconnecting or Offline chip |
| 5–7. Change something; it is checked and sent | Local change to the shared document → server merge → `repair` when needed (a dangling edge, a limit) → other clients well under a second later (T-26) |
| 8. Concurrent changes | Different fields merge; for the same field the last writer wins, deterministically, and the inspector shows who changed it; a delete wins over an edit, with a named notice |
| 9. Persistence and revisions | The shared document is stored after 2 s idle (10 s at most). The server makes versions with `author_ids`, and runs the canonical engine |
| 10. Reconnecting | The client resyncs the document state on reconnect. Undo affects only the user's own changes |
| Losing access mid-session | Membership and role changes close the user's live connections (Identity → Collaboration) |

**Limits, as decided.**

- Up to 50 people in a project.
- One API process holds the rooms. A second process needs the cross-process relay (COL-08, P1), which is an M1 prerequisite for scaling out ([§17.2](#172-scaling-steps)).
- Offline editing and node comments are COL-08 (P1).

The test scenarios are RTE-01–RTE-12 in [TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md).

---

## 10. Onboarding (decided)

**Decided in D-33 and unchanged by this document.** The design is in the [onboarding module](./implementation/modules/15-onboarding-and-templates.md#first-run-journey) and [A§6.15](./ARCHITECTURE.md#615-onboarding-and-presence). The journey is: arrive → welcome (only in a workspace the user owns) → start (templates first) → a five-step tour → an eight-item checklist. The target is a verified result in under three minutes (T-27).

```text
 first visit ─▶ sign up ──────────────┐                   invitation link ─▶ sign up or sign in
                                      ▼                                       │
                     welcome: name the workspace,                             │ (no welcome: not the owner)
                     optionally copy an invitation link                       │
                                      ▼                                       ▼
            start screen: templates · Describe it (AI draft) · Import JSON · Blank canvas
                                      │ (returning users see their projects first)
                                      ▼
            first project ─▶ verified result ─▶ optional tour (skippable, restartable from ?)
                                      ▼
            checklist (completes from real events) ─▶ dashboard / project list
```

| Path | How the decided design serves it |
|---|---|
| New user creating a first workspace | Sign-up creates their own workspace; the welcome step names it and offers an invitation link; templates come first |
| User invited to an existing workspace | The invitation page shows the workspace, inviter and role. Sign-up or sign-in through the link lands in that workspace (and the project, if one was named). There is no welcome step, because the user is not the owner |
| Tenant administrator setting up and inviting | The welcome step's invitation link, then Settings → Members for roles and more links. In M1, Settings also shows the workspace policies and usage ([§13](#13-configuration)) |
| Existing user creating another project | The start screen lists their projects first. "New project" offers the same four starts, and the tour does not repeat |

**Where M1 features appear for new users.** M1 adds no onboarding steps. New features are introduced by their own empty states, such as "No requirements yet" on the requirements panel, and by the existing restartable tour. Onboarding progress is preserved per user and workspace (D-33). The test scenarios are OBD-01–OBD-12 in [TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md).

---

## 11. Community posts

**Status: proposed (M1, D-40).** It was a hackathon Won't item ("community posts or a blog; share by export", [A§3.11](./ARCHITECTURE.md#311-product-criteria-and-acceptance)). No earlier requirement defines more behaviour, so M1 keeps the feature minimal. **There are no comments, reactions, follows, feeds, ranking or anonymous access.**

### 11.1 Model

A **community post** is an immutable snapshot of one verified architecture version, published from a workspace for every signed-in SystemCraft user to view and copy.

| Part | Content |
|---|---|
| Snapshot | The canonical architecture document of the chosen version, its hash, and the headline results of its canonical run: verdict, monthly cost with pricing status, slowest-path latency, and the engine, catalog and snapshot versions |
| Author-written | Title (at most 120 characters), summary (at most 2,000, plain text), up to 5 tags |
| Optional, author-chosen | The requirement overview section of the pinned revision. The decision report for that version, as a **text projection**: claims rendered as values, with no internal IDs, links or evidence pointers |
| Ownership | Author (a user) and source workspace. The post keeps the IDs, but never reads the source rows again |
| Status | `published` → `unpublished` (author or workspace admin) or `hidden` (platform admin, with a reason); `hidden` can be restored |

### 11.2 Workflow

```text
 version vN (verified) ─▶ "Publish to community" (allowed role, workspace policy on, feature on)
   ├─ checks: verified run for exactly vN · document passes import validation (G1, G2) · labels plain text
   │          · credential-pattern scan of labels, notes and text fields (blocks on a match)
   │          · daily post limit per user · the author confirms "no confidential names or data"
   ├─ copy: snapshot + headline + chosen extras ─▶ community_posts (published)
   └─ audit event in the source workspace
 any signed-in user ─▶ /community: newest first · filter by tag or component family · search titles
   ─▶ post page: read-only diagram, headline numbers with versions, summary, extras
   ─▶ "Copy to my workspace" (editor there; the post must still be published) ─▶ new project, origin community_copy,
      re-evaluated by the current engine (numbers may differ from the post; the page says so)
   ─▶ "Report" (spam · inappropriate · sensitive data · other) ─▶ community_reports ─▶ platform admin queue
```

| Rule | Detail |
|---|---|
| Who may publish | `workspace.communityPublishRoles` (default owner and admin). Off when `features.community` is off for the platform or the workspace |
| Editing | The author, or the source workspace's owner or admin, may change the title, summary and tags, or unpublish. The snapshot never changes; to share a newer version, publish a new post |
| Moderation | Platform admins hide or restore posts, with a reason (audited). Three distinct open reports hide a post automatically until reviewed |
| Workspace deleted or suspended | Deletion unpublishes its posts. Suspension keeps them, because they are copies |
| Author leaves or deletes the account | The post stays, attributed to the workspace, and the workspace's admins manage it |
| Copies | An independent project in the copier's workspace. Nothing links it back to the source workspace |

### 11.3 Public community versus private discussions

Discussions, review requests and Advisor conversations are **workspace data** under RLS ([§6](#6-requirements-and-design-review-workflow)). They are never published. A post carries only what its author chose at publish time. Opening a post exposes nothing about the source workspace beyond its display name.

---

## 12. Background jobs and burst handling

### 12.1 Synchronous or asynchronous

| Work | Mode | Why |
|---|---|---|
| CRUD, settings, discussions, approvals, community browse | Synchronous | Milliseconds of database work |
| Preview evaluation | In the browser (preview worker) | No server cost, instant |
| Canonical engine run of one version | Synchronous, in the pool | p95 under 300 ms (A§12.3). Rejected with `503 E_BUSY` and `Retry-After` when the pool queue is full |
| Scenario set (surge, scaling, swap, failure tests, N+1) | Synchronous, in the pool | p95 under 1 s (A§12.3); per-user concurrency 4 |
| AI draft, Advisor, decision report, review | Asynchronous job | Seconds to a minute; LLM-bound |
| Approach set | Asynchronous job | Up to 150 s; several LLM calls and scenario batches |
| Architect optimisation, cheaper-design search | Asynchronous job | CPU-bound search, up to 60 s |
| Batch evaluations | Inside approach-set jobs (per-approach scenario batches); evaluation suites run offline (`tools/eval`), never on production workers | Keeps interactive capacity free |
| Emails, workspace purge | System jobs: pg-boss queues directly, with no project stream | Not project work; retried by pg-boss |

### 12.2 Job catalogue

| Kind | Class | LLM | Max duration per attempt | Attempts | Status |
|---|---|---|---|---|---|
| `draft`, `advise`, `report`, `review`, `architect`, `alternatives` | Interactive (`review`: follow-up) | As A§7.4 | As A§7.4 | 2 (A§7.4) | Planned |
| `approaches` | Interactive | Yes | 150 s | 2, resuming from checkpoints | Proposed |
| `email` (system) | Background | No | 30 s | 5, exponential backoff over about 1 h | Proposed |
| `tenant_purge` (system) | Batch | No | 15 min per batch of tables | 3; idempotent | Proposed |

### 12.3 Queue and persistence: why PostgreSQL, not Redis

The decided design stays (GD-17): the `jobs` table is the transactional outbox and the single owner of attempts and leases. A dispatcher hands job IDs to pg-boss on PostgreSQL. `job_events` give ordered, replayable progress over SSE.

| Question | PostgreSQL (pg-boss + `jobs`), **chosen** | Redis (BullMQ) |
|---|---|---|
| Durability and status | Transactional with the data that created the job; survives restarts; status queryable in SQL | In memory, with optional persistence; a second source of truth |
| Exactly-once handoff | Enqueue in the same transaction as the domain write | Needs an outbox anyway |
| Throughput needed in M1 | Tens of jobs a minute, at most a few a second in bursts: far below pg-boss's limits | Thousands a second: not needed |
| Operations | No new service (D-02) | A new stateful service to secure, back up and monitor |

**Redis becomes justified only if** one of these holds:

- Sustained job throughput or rate-limit traffic puts measurable load on PostgreSQL. The M1 load tests report this ([§17.5](#175-load-testing-strategy)).
- Many API processes need a shared, low-latency rate-limit store.
- The collaboration relay outgrows PostgreSQL `NOTIFY`.

Each of these sits behind a port (the job transport, the rate-limit store, the relay), so an adapter can be added without changing the modules.

### 12.4 Workers

- **The `ROLE=worker` process** runs the dispatcher and job handlers. CPU-heavy steps run on its Piscina threads (max(2, cores − 1)).
- **Concurrency is per process and per class.** The defaults are 2 interactive LLM jobs, 4 search jobs and 1 batch job (`WORKER_CONCURRENCY` sets a multiplier). Provider concurrency is shared across all processes ([§12.6](#126-provider-rate-limits)), so adding workers never multiplies calls to the gateway.
- **Leases.** 60 s, renewed every 20 s; an expired lease re-queues once (A§7.4). Boot reclaim recovers a crashed host's jobs at once.
- **A heartbeat.** Each worker updates its row every 15 s, and the admin job monitor shows live workers. A heartbeat older than 45 s (three missed beats) marks the worker missing: its `/readyz` fails, the monitor shows it, and an alert fires. Lease expiry, not the heartbeat, decides when its jobs are re-queued.
- **Graceful shutdown.** On SIGTERM a worker stops claiming. It finishes or checkpoints running steps within 30 s, then releases its leases.

### 12.5 Fair scheduling and backpressure

- **Admission control** applies when the job is created, before anything is queued:

  | Limit | Default | Exceeded → |
  |---|---|---|
  | Active (queued + running) AI jobs per user | 2 | `429 E_QUEUE_FULL` with `Retry-After` |
  | Active AI jobs per workspace | 6 | `429 E_QUEUE_FULL` |
  | AI jobs per user per 10 minutes; per workspace per 10 minutes | 10; 30 (GD-16, IAM-08) | `429 E_RATE_LIMITED` |
  | Daily usage (AI jobs, approach sets, LLM spend) per workspace | [§13.4](#134-settings-catalogue) | `429 E_USAGE_LIMIT` |
  | Queued AI jobs, platform-wide | 200 | `503 E_BUSY` with `Retry-After` |

- **Fair dispatch.** A job is **in flight** from the moment it is handed to pg-boss until it finishes. The dispatcher hands work over only while each class's in-flight count is below that class's capacity. It then picks the next job from the workspace with the fewest in-flight jobs, then the oldest. Classes come first: interactive before follow-up before batch. Because unclaimed hand-offs count, one busy workspace cannot fill the transport queue and starve the others, and batch work never takes the last slot while interactive work waits.
- **Admission is transactional.** The checks above run in the same transaction as the job insert, under an advisory lock per user and per workspace. Jobs record `created_by`, so the per-user limits hold even when requests race.
- **Estimated wait.** The admission check also estimates when a new interactive job would start: the work already in flight and queued, divided by recent throughput. Above `limits.maxQueueWaitSec` (default 300 s) the request is refused with `503 E_BUSY` and `Retry-After`. An accepted job is therefore never starved; excess demand is turned away up front.
- **Visible queues.** Job events carry the queue position and an ETA from recent durations. The UI shows "3rd in line, about 1 minute".
- **Pool backpressure.** Synchronous engine routes reject with `503 E_BUSY` when the Piscina queue is longer than twice the thread count. The browser keeps its preview.

### 12.6 Provider rate limits

- **A shared limiter in PostgreSQL**, at two levels. A call first takes the **key-wide** limit (rows with model `*`), then the limit of its model:
  - a concurrency semaphore (N slot rows claimed with `SKIP LOCKED` and a lease);
  - a requests-per-minute token bucket (one row updated atomically).

  The limits are platform settings (`limits.providerConcurrency`, `limits.providerRequestsPerMin`), set from the provider's published limits. At M1 volume this is a few row updates per call.
- **`429` and `Retry-After` from the provider.** The limiter pauses that model, or the whole key, until the stated time. The job is **deferred**: it returns from `Running` to `Queued` with `not_before`, releases its lease and keeps its checkpoints. A deferral is not a failure and consumes no attempt. Its SSE stream stays open with a `queue` event (`provider_wait`). Deferrals add up in `jobs.deferred_ms` to at most 10 minutes per job, and then the job fails with `E_GATEWAY_UNAVAILABLE`. Transport retries stay at 2, with backoff, for transient errors (A§12.2). This deferral is an M1 extension of the job lifecycle (OPS-03); the attempt and lease rules of A§7.4 are unchanged.
- **Circuit breaker.** Five consecutive provider failures open the circuit for 60 s. Jobs that need the provider are deferred and show "waiting for the AI provider". One probe call closes the circuit again.
- **Workspace keys.** Each workspace AI provider key has its own buckets (`limits.workspaceKeyRequestsPerMin`, `limits.workspaceKeyConcurrency`), so a tenant's provider limits affect only that tenant's jobs ([§13.5](#135-workspace-ai-provider-keys-d-44)).
- **Spend.** The ledger reserves before every paid attempt (existing). M1 adds a platform daily cap and per-workspace quotas (`ai.dailyCostCapMicroUsd`, `usage.llmCostPerDayMicroUsd`). Calls on workspace keys are outside both, because the platform does not pay for them.

### 12.7 Retries and idempotency

- **Clients send an `Idempotency-Key`** on every request that creates a job, an approach set, a post or a copy. The server returns the existing result for the same key and inputs, and `409` for the same key with different inputs (as today for jobs).
- **Steps resume, never repeat.** Jobs checkpoint accepted steps, tool results and reservations. A resumed attempt reuses completed steps, so no paid step runs twice (A§7.4).
- **Retrying a failed job.** "Retry" creates a new job linked by `retry_of`. It never reopens the old one. Failed jobs and their events are kept for `retention.diagnosticsDays`.
- **System jobs** (emails, purges) are idempotent by design. An email carries a dedupe key, and a purge deletes only rows that still exist.

### 12.8 Failure and recovery

| Failure | Detection | Recovery |
|---|---|---|
| Worker process dies | Lease expiry; missing heartbeat | Re-queued once, resumed from checkpoints; boot reclaim on restart |
| API process restarts | Health check | Clients reconnect: SSE resumes from `Last-Event-ID`, live documents resync |
| PostgreSQL unavailable | Readiness probe | API `503`; the browser keeps editing locally; workers pause claiming |
| Provider rate limit or outage | `429`, failures | Limiter pause, circuit breaker, deferred jobs (at most 10 minutes each); deterministic features unaffected |
| Queue saturation | Admission limits | `429` and `503` with `Retry-After`; queue position shown; nothing accepted is dropped |
| Poison job (always fails) | Attempt limit | `Failed` with the error; visible in the admin job monitor; no retry loop |

---

## 13. Configuration

### 13.1 Tiers (D-41)

| Tier | Where it lives | Who changes it | Takes effect | Examples |
|---|---|---|---|---|
| **Code constants** | The repository, reviewed in pull requests | Developers | Next release | Engine maths, health bands, determinism rules, schema versions, the 100,000-token request cap, password hashing parameters, graph limits (100 nodes, 300 edges) |
| **Environment** | Host env files (mode 600) or the secret store; validated at startup | Operators | Restart | `APP_ENV`, `ROLE`, `DATABASE_URL`, `SESSION_SECRET`, LLM origin and key, SMTP, `PUBLIC_BASE_URL`, `LOG_LEVEL`, `WORKER_CONCURRENCY` |
| **Platform settings** | `platform_settings`, one row per key, schema-validated | Platform administrators (audited) | Within 30 s, or for the next job | Auth policy, feature availability, model routes, generation limits, timeouts, retries, rate and concurrency limits, usage defaults, retention |
| **Workspace settings** | `workspace_settings`, one row per workspace | Workspace owners and admins (audited); quota overrides by platform administrators | Within 30 s | Default invitation role, approver roles, viewers commenting, community publishing, feature opt-outs, default approach count |

**Not configurable, on purpose:**

- anything that would change a number the engine produces;
- the security floors: password minimum, sign-in throttling, cookie flags;
- the hard safety caps: request token cap, graph size, maximum approaches 3;
- anything whose wrong value could break isolation.

A setting is added only when a real operator or tenant decision needs it.

### 13.2 Resolution

```text
 effective value = clamp( workspace override  ?? platform value ?? code default ,
                          platform bounds for workspaces (where the platform sets them) ,
                          code bounds )
```

- **Schemas and bounds.** Each key has a Zod schema, a code default and code bounds, in `core/domain` (ADM-01). A write outside the bounds is rejected with `422 E_SETTING_INVALID`.
- **Workspaces cannot raise limits.** Workspace owners and admins set no limits. Workspace keys that affect cost are bounded by the platform's, for example `workspace.approachesDefault` at most `ai.approaches.max`. Quotas change only through a platform administrator's workspace override, up or down.
- **One resolution per request.** It runs once and goes on `req.ctx.config`. Jobs pin the effective values at creation, so a change applies to the next job and never changes a running one.
- **Caching.** An in-process cache of up to 30 s, invalidated sooner by a PostgreSQL `NOTIFY` on change.
- **History.** Every change writes an audit event with old and new values, actor and reason. Rollback means re-applying an earlier value. A version history view is Later.

### 13.3 Feature availability, AI providers and models

- **Feature flags** are plain booleans, and only for capabilities new in M1: `features.approaches`, `features.discussions`, `features.approvals`, `features.community`, `features.passwordRecovery`, `features.providerKeys`.
  - Decided features are not switchable. Live collaboration is the save path under D-32, and the AI features are D-01–D-33. To stop paid calls platform-wide, set `ai.dailyCostCapMicroUsd` to 0.
  - The platform value is a kill switch; the workspace value can only opt out.
  - A disabled feature's routes return `404 E_FEATURE_DISABLED`, and its screens are hidden.
  - There are no percentage roll-outs (Later, if needed).
- **AI provider and models.** The **platform key** stays one OpenAI-compatible gateway, configured by environment (origin, key, CA bundle). M1 adds **workspace keys** for two providers, the Crest gateway and OpenAI ([§13.5](#135-workspace-ai-provider-keys-d-44), D-44).
  - **Model selection moves to platform settings.** `ai.routes` maps each task to a primary and a fallback model, per provider type (`crest`, `openai`). It replaces the `MODEL_ROUTES` and `OPENAI_MODEL_ROUTES` variables. The `openai` defaults are the OpenAI routes of [A§2.2](./ARCHITECTURE.md#22-technique-assessment) (errata 2026-12-21): `gpt-6-luna`, `gpt-6.2-sol` and `gpt-6.3-astra` in place of the gateway's haiku, sonnet and opus routes. A route may carry a reasoning effort (`low`, `medium`, `high`), used only by OpenAI routes.
  - A route is accepted only for a model in that provider's model list with a confirmed rate in its rates card (existing rule, A§10.2).
  - Tenants never choose or see models. They can turn AI features off, and owners and admins can configure their own endpoint and key.
  - Further providers are Later ([KEY-05](./implementation/modules/09-ai-gateway-and-providers.md#key-05)).

### 13.4 Settings catalogue

| Key | Tier | Default | Bounds | Notes |
|---|---|---|---|---|
| `auth.signup` | Platform | `open` (D-46) | `open`, `invite_or_code` or `invite_only` on every deployment | Sign-up gate. OD-8 is decided by D-46 |
| `auth.sessionHours` | Platform | 12 | 1–24 | Absolute session lifetime |
| `auth.passwordMinLength` | Platform | 10 | 10–64 | Never below the code floor of 10 |
| `auth.requireEmailVerification` | Platform | false | true or false | Verified email needed before inviting others |
| `auth.recovery` | Platform | `email` when an email transport is configured (`smtp`, or `file` on `local`), otherwise `admin_link` | `email`, `admin_link`, `off` | Recovery path; `admin_link` links are issued by platform administrators only (§3.3) |
| `features.*` | Platform, workspace | true; `features.community` false until moderation is staffed | true or false | Workspace can only opt out |
| `ai.routes` | Platform | Per provider type: `crest` from today's `MODEL_ROUTES`; `openai` from the OpenAI routes of A§2.2 (errata 2026-12-21) | That type's listed and rated models only; an optional reasoning effort for `openai` | Next job |
| `ai.providers` | Platform | Every provider this deployment can reach | A subset of `crest`, `openai` | Which workspace keys are offered (§13.5) |
| `ai.platformKey.enabled` | Platform | true | true or false | false: AI needs a workspace key |
| `ai.endpointAllowlist` | Platform | Empty: any public host | Host names | Restricts the hosts of workspace endpoints (§13.5) |
| `ai.approaches.max` | Platform | 3 | 1–3 | Approaches per set |
| `ai.dailyCostCapMicroUsd` | Platform | Set by the operator | ≥ 0 | Platform-wide daily LLM spend cap |
| `jobs.<kind>.maxDurationSec` | Platform | A§7.4 values; `approaches` 150 | 10–300 | Per attempt |
| `llm.transportRetries`, `llm.requestTimeoutSec` | Platform | 2, 60 | 0–3, 10–120 | One retry owner (A§12.2) |
| `limits.apiPerUserPerMin` | Platform | 300 | 60–1,200 | GD-16 |
| `limits.aiJobsPerUserPer10Min`, `limits.aiJobsPerWorkspacePer10Min` | Platform | 10, 30 | 1–30, 1–300 | IAM-08 values |
| `limits.activeAiJobsPerUser`, `limits.activeAiJobsPerWorkspace` | Platform | 2, 6 | 1–5, 1–50 | Admission control |
| `limits.queuedAiJobsGlobal` | Platform | 200 | 10–2,000 | `503 E_BUSY` above |
| `limits.maxQueueWaitSec` | Platform | 300 | 60–1,800 | Estimated start beyond this → `503 E_BUSY` with `Retry-After` |
| `limits.providerConcurrency`, `limits.providerRequestsPerMin` | Platform | 4, 60 | 1–32, 1–10,000 | Shared across processes |
| `limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin` | Platform | 2, 60 | 1–8, 1–10,000 | Per workspace key |
| `limits.providerKeyChecksPer10Min` | Platform | 5 | 1–20 | Key checks per workspace |
| `limits.scenarioConcurrencyPerUser` | Platform | 4 | 1–16 | Synchronous scenario sets |
| `limits.collabEditorsPerProject` | Platform | 50 | 2–50 | D-32 |
| `simulation.architectSearchSec` | Platform | 60 | 10–120 | Architect search budget (A§10.8) |
| `usage.members`, `usage.projects` | Platform default, per-workspace override | 50, 200 | 1–10,000 | Hard limits |
| `usage.aiJobsPerDay`, `usage.approachSetsPerDay` | Platform default, override | 200, 50 | 0–100,000 | Warn at 80% |
| `usage.llmCostPerDayMicroUsd` | Platform default, override | 2,000,000 ($2) | 0 – platform cap | Per workspace |
| `usage.communityPostsPerUserPerDay` | Platform | 5 | 0–50 | |
| `retention.diagnosticsDays`, `retention.deletedWorkspaceDays` | Platform | 30, 30 | 7–365, 7–90 | |
| `workspace.defaultInviteRole` | Workspace | `editor` | `editor`, `viewer` | |
| `workspace.approverRoles` | Workspace | owner, admin | Any of owner, admin, editor | |
| `workspace.viewersCanComment` | Workspace | true | true or false | |
| `workspace.communityPublishRoles` | Workspace | owner, admin | Any of owner, admin, editor; empty turns publishing off | |
| `workspace.approachesDefault` | Workspace | 3 | 1 – `ai.approaches.max` | |

Environment variables, including the proposed M1 ones, are listed in [REPO §5](./implementation/REPO-AND-STANDARDS.md#5-environment-variables-and-configuration) and the [setup guide](./SETUP-GUIDE.md).

### 13.5 Workspace AI provider keys (D-44)

**Proposed (M1).** Workspace owners and admins configure their own AI provider in the UI. They choose the provider type and enter its **API endpoint** and **API key**. That workspace's AI jobs then run on their provider account instead of the platform's key. Two provider types are offered: the **Crest gateway** and **OpenAI**, and OpenAI is the one the team uses now. Users never enter or see model information: SystemCraft's internal routes choose the model for each task (§13.3).

The design extends the Day 1 provider split (`ai/llm/src/provider.ts`), which already chooses everything that differs between these two API types in one place: the model routes, the rates card and the token-limit parameter. M1 makes that choice per job, using the workspace's endpoint and key.

| Concern | M1 rule |
|---|---|
| Who | Owners and admins add, replace, check and remove a provider, and choose the active one. Members see only the active provider type and whether AI is available. Nobody sees a key after it is saved: screens and responses show its last four characters. Platform administrators never see endpoints, keys or ciphertext |
| Provider types | A code registry, not a setting. `openai`: the OpenAI API, with the internal OpenAI routes ([A§2.2](./ARCHITECTURE.md#22-technique-assessment), errata 2026-12-21), the rates card `rates.openai.json` and `max_completion_tokens`. `crest`: the organisers' LiteLLM gateway, with the gateway routes, `rates.json` and `max_tokens`. A new type is a code change with reviewed routes and a rates card |
| What the user enters | The provider type; the API endpoint, which is the base URL of an OpenAI-compatible API, for example `https://api.openai.com/v1`; and the API key. Nothing about models: no model names, routes, prices or limits |
| Endpoint rules | The server calls an address a user chose, so every endpoint is checked when it is saved and again on every connection. It must use `https` on port 443, with a host name rather than an IP address, and no user name, password, query or fragment. The host must resolve only to public unicast addresses: loopback, private, link-local (including cloud metadata at `169.254.169.254`), carrier-grade NAT, unique-local and multicast ranges are refused. Each connection is pinned to the address that passed the check, which defeats DNS rebinding. Redirects are not followed, TLS is always verified and responses are size-capped. `ai.endpointAllowlist` can restrict hosts further. A failure returns `422 E_ENDPOINT_NOT_ALLOWED`. At call time, for example when a host starts resolving to a private address, the job fails with the same code and the provider is marked `invalid` |
| A key stays with its endpoint | The endpoint is part of the key's sealed associated data, and no route changes the endpoint alone: a new endpoint needs the key again. So a stored key can never be sent to another server, not even by an owner or admin, who cannot see it |
| Where offered | `openai` wherever `LLM_TRANSPORT=direct`. `crest` only where the deployment is approved for the gateway (`APP_ENV=crest`), because the gateway accepts calls only from approved hosts. `ai.providers` can narrow the list, and `features.providerKeys` turns the feature off. Never on `preview`, which makes no live calls. Locally, the fixture transport answers key checks and calls: an endpoint is checked for its form only, and nothing is contacted |
| Active provider | One per workspace (`workspaces.ai_provider`): `platform`, the operator's key, while `ai.platformKey.enabled` is on; or `crest` or `openai`, with a valid workspace endpoint and key. Changing it is audited and applies to jobs created afterwards |
| Key check | When an endpoint and key are saved, and on request, the API asks the endpoint for its model list (`GET <endpoint>/models`: no tokens, no cost, 10 s timeout). The list must include every model that the internal routes of that type use. A failed check stores nothing: `422 E_PROVIDER_KEY_INVALID`, with `details.reason` `rejected` or `models_unavailable`, or `503 E_PROVIDER_UNREACHABLE`. Model names are never returned; the server log keeps them for operators. At most 5 checks per workspace per 10 minutes, so SystemCraft cannot be used to test stolen keys |
| Storage | `provider_credentials`, one row per workspace and provider type. The key is sealed with AES-256-GCM (Node's built-in `crypto`; no new dependency) under a 32-byte key-encryption key from the environment (`PROVIDER_KEYS_KEK`); each row records that key's label (`PROVIDER_KEYS_KEK_ID`) for rotation. Every write uses a fresh 12-byte nonce and binds the workspace ID, the credential ID and the endpoint as associated data, so a ciphertext moved to another row or paired with another endpoint does not decrypt. The row also holds the endpoint, the key's last four characters, the status and the times. The endpoint is confidential: it is shown only to owners and admins and never logged; logs carry the credential ID and the provider type. Backups hold only ciphertext, because the key-encryption key never enters the database. Replacing a provider keeps its row; removing it deletes the row, which destroys the key |
| Use | At admission, a job pins the workspace's active choice (`jobs.key_source`, `jobs.credential_id`). Resumed attempts keep it; a continue job pins again when it is created. Only the call path decrypts, in memory, for each call, and combines the workspace's endpoint and key with that type's internal routes, rates card and token-limit parameter. The key never enters job inputs, checkpoints, events, traces, prompt records, the LLM cache, logs, metrics or error details. Provider error bodies are reduced to a status and a code before anything stores them |
| No silent fallback | A job never switches between a workspace key and the platform key. If its key is removed, the job stops at its next call with `E_PROVIDER_KEY_REVOKED`. If the provider rejects the key (`401` or `403`), the key becomes `invalid`, the job fails with `E_PROVIDER_KEY_INVALID`, and owners and admins see a banner. Who pays is always an explicit choice |
| Spend | Calls on a workspace key are recorded in the ledger with key class `workspace` and the credential ID, estimated at that type's rates card (or the gateway's cost headers for Crest). They are outside the team budget, `ai.dailyCostCapMicroUsd` and `usage.llmCostPerDayMicroUsd`, because the platform does not pay for them. Every job still reserves its bounded cost before each call, so no job exceeds its ceiling. Owners and admins see the estimated spend per job and per month |
| Limits | Count-based quotas and admission control still apply: they protect the shared workers. The provider limiter keeps a separate bucket per workspace key (`limits.workspaceKeyRequestsPerMin`, `limits.workspaceKeyConcurrency`), and a `429` defers the job as usual ([§12.6](#126-provider-rate-limits)). One workspace's provider limits never slow another workspace |
| Lifecycle | Suspension leaves providers stored but unused; the purge deletes them with the workspace. Audit events record add, replace, check, activate and remove, with the provider type and the key's last four characters only |
| No usable provider | When the active choice has no valid key, or the platform key is off and no workspace provider is active, routes that start AI jobs return `409 E_PROVIDER_KEY_REQUIRED`. Screens say "AI is not set up for this workspace", with a link to the settings for owners and admins. Deterministic features keep working, and onboarding (D-33) is unchanged |

**Why the server stores the key, not the browser.** AI jobs run in workers, survive restarts and resume from checkpoints, often after the browser has closed. A key that lived only in the browser would not reach them, and browser storage would expose it to any injected script. The key is entered once, over HTTPS, into a password field that the browser does not keep, and it exists only encrypted on the server.

**Later (M2+).** Personal keys for one user, more provider types (for example Anthropic or Azure OpenAI), model choice by tenants, an egress proxy for workspace endpoints, a key-encryption-key rotation command, and spend caps set by the workspace ([KEY-05](./implementation/modules/09-ai-gateway-and-providers.md#key-05)).

---

## 14. Data model

The candidate entities and their mapping to tables are in [CONTRACTS §12.1](./implementation/CONTRACTS.md#121-entity-catalogue). Several entities are columns on existing tables, not new tables. The relationships are drawn in [§5](#5-users-workspaces-and-projects). The proposed DDL is a review copy in [CONTRACTS §12.4](./implementation/CONTRACTS.md#124-proposed-tables); like §11.4, it stays outside the §9 block that contract check 13 reads.

| Entity | Table(s) | Status |
|---|---|---|
| Users, sessions | `users` (+ `platform_role`, `email_verified_at`, `deleted_at`), `sessions`, `account_tokens` | Planned; extensions proposed |
| Tenants, memberships, invitations | `workspaces` (+ `status`), `memberships`, `invitations` | Planned |
| Roles and permissions | Roles are columns (`memberships.role`, `users.platform_role`); permissions are code (§3.2), not tables | Planned and proposed |
| Projects | `projects` (+ `requirement_owner_id`) | Existing; extension proposed |
| Requirements | `requirement_revisions` (+ `content`, `author_id`, `change_note`, `agreed_at`, `agreed_by`), `requirement_questions` | Existing; proposed |
| Architecture versions | `graph_versions` (origins + `ai_approach`, `community_copy`), `collab_documents` | Existing and planned |
| Architecture approaches | `approach_sets`, `approaches` → `proposals` | Proposed |
| AI conversations and generation sessions | `advisor_threads` (+ `created_by`, `title`), `advisor_messages`, `jobs` (+ `workspace_id`), `job_events` | Planned; extensions proposed |
| Discussions, reviews, approvals | `discussion_threads`, `discussion_comments`, `review_requests`, `review_responses`, `architecture_approvals` | Proposed |
| Simulations | `engine_runs`, `scenario_sets`, `search_records`, `candidate_evals` | Planned |
| Community | `community_posts`, `community_reports` | Proposed |
| Configuration | `platform_settings`, `workspace_settings` | Proposed |
| Usage and audit | `usage_counters`, `audit_events` (planned, with platform rows), `budget_ledger` (+ `workspace_id`, planned) | Proposed and planned |
| AI provider keys | `provider_credentials`; `workspaces` (+ `ai_provider`); `jobs` (+ `key_source`, `credential_id`); `budget_ledger` (+ `credential_id`, key class `workspace`) | Proposed |

---

## 15. API boundaries

Routes are grouped by module. All are under `/api`, JSON, with the existing error envelope (CONTRACTS §4). Each route's method, purpose, guard, tenant scope, request, response, validation, errors and execution mode are in [CONTRACTS §12.5](./implementation/CONTRACTS.md#125-proposed-routes).

| Group | Base path | Module | Guard | Tenant scope | Mode |
|---|---|---|---|---|---|
| Auth and account | `/api/auth/*`, `/api/me/*` | Identity 07, Accounts 17 | Public (rate-limited) or user | Own account | Synchronous; emails are system jobs |
| Workspaces and members | `/api/workspaces/*`, `/api/invitations/*` | Identity 07, Administration 16 | Workspace role | One workspace | Synchronous |
| Workspace settings and usage | `/api/workspaces/:id/settings`, `/usage` | Administration 16 | Owner or admin | One workspace | Synchronous |
| Platform administration | `/api/admin/*` | Administration 16, Operations 18 | Platform admin | Metadata across workspaces | Synchronous; deletion schedules a purge job |
| Projects, versions, runs, scenarios | `/api/projects/*` (existing) | Editor 04, Engine 03, Scenarios 11 | Project role | One project | Synchronous (pool) |
| Requirements and review | `/api/projects/:id/requirements/*`, `/questions`, `/reviews`, `/threads`, `/approvals` | Requirements 19 | Project role | One project | Synchronous |
| Approaches and optimisation | `/api/projects/:id/approach-sets/*`, existing job routes | Approaches 20, Jobs 08 | Editor+ to start; any member to read | One project | Asynchronous (202 + SSE) |
| Live document | `/api/collab` (WebSocket) | Collaboration 12 | Project role at upgrade | One project | Streaming |
| Community | `/api/community/*`, publish under `/api/projects/:id/versions/:vid/publish` | Community 21 | Signed-in user; publishing needs a workspace role | Cross-workspace (copies only) | Synchronous |
| AI provider keys | `/api/workspaces/:id/ai-provider/*` | Provider keys 22 | Owner or admin; members read the active provider type | One workspace | Synchronous; a key check waits up to 10 s for the endpoint |

**Main interactions.**

- Screens talk to the API only. Workers serve no API or WebSocket routes; a worker answers only `/healthz` and `/readyz`, on the internal network.
- API and workers communicate only through PostgreSQL: rows, the queue and `NOTIFY`.
- Only `ai/llm` talks to AI providers, and only workers make paid calls. The API makes one free call, the endpoint's model list, when a workspace provider is checked. Every connection to a workspace endpoint passes the endpoint rules of §13.5.
- Only the accounts module's email sender talks to SMTP.

---

## 16. Security and isolation boundaries

```text
 Internet ──▶ [B1] Caddy (TLS) ──▶ [B2] API: request context, guards, validation, rate limits
                                        │
                     [B3] PostgreSQL: application role, RLS per workspace (no BYPASSRLS)
                                        │      system mode only in audited platform functions
              Workers ── [B4] egress: LLM gateway (CA bundle, budget ledger), workspace endpoints (public hosts only), SMTP
 Browser ── [B5] live documents: authorised at upgrade, closed on membership change
 Community ── [B6] published copies only; no reference back to tenant rows
 Settings ── [B7] provider keys: write-only, encrypted at rest, decrypted only for a call
```

| Boundary | Enforced by | What it prevents |
|---|---|---|
| B1 Edge | TLS, security headers, CSP (no inline scripts), body limits | Transport attacks, script injection |
| B2 API | Server-side request context; one guard per route; Zod validation; rate limits; Origin check | Unauthenticated or cross-tenant requests, malformed input, abuse |
| B3 Data | RLS on every tenant table; least-privilege roles; parameterised queries (Drizzle) | A missed filter leaking data (fails closed) |
| B4 Egress | Only workers; one client per provider; budget reservation; prompt-injection defences (A§10.10) | Key leakage, runaway spend, instructions hidden in user text |
| B5 Live document | Authorisation at upgrade; read-only viewers; close on revocation; message size caps | Editing without rights, stale access |
| B6 Community | Copy at publish; credential scan; author confirmation; moderation | Accidental publication of live or private data |
| B7 Provider keys | Write-only routes; AES-256-GCM with the workspace ID, credential ID and endpoint as associated data; the key-encryption key only in the environment; decryption only on the call path; endpoint rules (HTTPS on 443, public addresses only, connections pinned to the checked address, no redirects); a key bound to its endpoint; redaction; audit; a limit on key checks | Key theft from the database, backups, logs or responses; server-side request forgery against internal services or cloud metadata; redirecting a stored key to another server; SystemCraft used to test stolen keys |
| Platform admin | Metadata views as the only cross-workspace read path; named lifecycle functions for writes; audit of every change, and reads in the request log; grants only by existing admins or the bootstrap command; reset links only after out-of-band verification | Silent access to tenant content; account takeover through a reset link |

**Data classification.**

- **Secrets:** the environment, plus workspace AI provider keys stored encrypted (D-44); never logged or returned.
- **Personal data:** email and name; logged only as hashes.
- **Tenant content:** projects, requirements, conversations; under RLS, sent to the LLM only for that tenant's own jobs.
- **Public content:** community posts and documentation.

---

## 17. Deployment, scaling and capacity

### 17.1 Topologies

| Stage | Hosts | Processes | Status |
|---|---|---|---|
| Local | Laptop | `pnpm dev` (`ROLE=all`), PostgreSQL in Docker | Existing on the Day 1 line |
| Hackathon preview and T1 | One host each | Caddy + one app container (`ROLE=all`) + PostgreSQL (A§4.7) | Planned |
| M1 initial | One VM (4 vCPU, 16 GB) | Caddy, one `api` container, one `worker` container, PostgreSQL 16 with nightly dumps | Proposed |
| M1 staging | One VM, like M1 initial | The M1 initial processes with `APP_ENV=preview` and their own database and secrets. The fixture transport with injected latency and synthetic `429`s, so no paid call; `EMAIL_TRANSPORT=smtp` to a capture mailbox. Seeded with 50 synthetic workspaces for load tests ([§17.5](#175-load-testing-strategy)) and restore drills | Proposed |
| M1 scaled | Two to three VMs | Caddy; one `api` (two with the COL-08 relay); 2–4 `worker` containers; PostgreSQL on its own VM or a managed instance | Proposed, when M-02 or M-04 is at risk |

Every container runs the same image; `ROLE` selects its behaviour. Migrations run once per deployment, before the new containers start ([§18](#18-production-readiness)).

### 17.2 Scaling steps

1. **Vertical first.** Give the single host more CPU, and the workers more threads.
2. **Separate workers.** Add `ROLE=worker` containers or hosts. Provider limits stay shared through the limiter. Interactive API latency is then isolated from searches.
3. **A second API process.** Enable the collaboration relay (COL-08, PostgreSQL `NOTIFY` between processes) first. Then route with Caddy's load balancer. Sessions, SSE and the queue are already shared through PostgreSQL.
4. **Database.**
   - Pool sizes: `api` 15, `worker` 10 each; pg-boss shares the worker pool; one direct connection per process for `LISTEN`.
   - Keep the total under `max_connections` (100) minus 10 for administration.
   - Add PgBouncer in transaction mode beyond about 6 processes. Row-level security already uses `SET LOCAL`, which is transaction-scoped and safe there; `LISTEN` and pg-boss keep direct connections.
   - Read replicas for community browsing and admin reports are Later.

### 17.3 Capacity assumptions

These are assumptions to be checked by load tests, not measurements.

| Assumption | M1 value |
|---|---|
| Workspaces and users | 50 active workspaces, 1,000 registered users |
| Peak concurrent active users | 150 |
| Live collaboration | 30 open rooms, up to 10 editors in one room (designed for 50) |
| API traffic at peak | 30 requests per second sustained, 150 per second for one minute |
| AI burst ("workshop" profile) | 20 users in 10 workspaces start 40 AI jobs within 5 minutes (half approach sets, half drafts or Advisor questions) |
| LLM calls per job | Draft about 4, approach set about 10, Advisor 2, Architect up to 4 |
| Provider limits | 60 requests per minute and 4 concurrent requests per key (assumed until the provider confirms them) |
| CPU per job | Approach set about 6 s of engine work; Architect search up to 60 s; canonical run under 50 ms |

**Arithmetic.**

- **The AI burst is bounded by provider concurrency.** With 4 concurrent calls and about 10 s per call, throughput is about 24 calls per minute, below the 60 per minute rate limit. The burst needs about 40 × 7 ≈ 280 calls, so it takes about 12 minutes of provider time.
  - Fair dispatch still starts each workspace's first job within a minute.
  - Admission control refuses work whose estimated start is beyond 5 minutes (`limits.maxQueueWaitSec`), with `Retry-After`, rather than accepting it and starving it.
  - Halving the work per request (`ai.approaches.max` 3 → 2) or doubling provider concurrency roughly halves the drain time.
- **The optimisation burst is bounded by CPU.** 20 Architect jobs at up to 60 s each, on 6 worker threads, take about 3–4 minutes.
- **Raising either needs a different resource.** The provider bound needs provider quota, not hardware. The CPU bound needs worker threads, which are cheap.

### 17.4 M1 targets

| ID | Target | Type |
|---|---|---|
| M-01 | Zero cross-tenant reads or writes across every M1 route, stream and table (extends T-25) | Hard |
| M-02 | Non-compute API routes: p95 under 300 ms at 150 requests per second; errors under 0.5%, excluding intended `429` and `503` | Hard |
| M-03 | Canonical runs and scenario sets keep their A§12.3 targets while M-02's load runs | Hard |
| M-04 | Job admission p95 under 200 ms. Under the workshop burst, each workspace's first job starts within 60 s, and every accepted job starts within `limits.maxQueueWaitSec` (5 minutes). Requests beyond that are refused up front with `503 E_BUSY` and `Retry-After`; none is accepted and then starved, and none is lost | Hard |
| M-05 | At saturation, no workspace's median queue wait exceeds twice the overall median | Soft |
| M-06 | Killing a worker mid-job loses no job and repeats no completed paid step | Hard |
| M-07 | A synthetic provider `429` storm fails no job whose deferrals stay within the 10-minute cap ([§12.6](#126-provider-rate-limits)); `Retry-After` is honoured, and a deferral consumes no attempt | Hard |
| M-08 | Ten editors in one project converge (T-26), with median propagation under 300 ms, while 30 rooms are open | Hard |
| M-09 | Restore drill from the nightly dump: recovery time under 1 hour, data loss at most 24 hours | Hard |
| M-10 | No high or critical vulnerability in production dependencies or the image at release; secret scanning clean | Hard |

### 17.5 Load-testing strategy

| Phase | What | How |
|---|---|---|
| 1. Components | Engine, sizer, search and scenario-set timings | The existing performance protocol (A§12.3) |
| 2. API load | Steady 30 requests per second for 30 minutes, a 150 per second spike, mixed reads and writes | k6 against a staging stack: the M1 topology, 50 synthetic workspaces |
| 3. AI burst | The workshop profile; the fixture transport with injected 5–15 s latency and synthetic `429`s | k6 creates jobs and follows SSE; no paid calls |
| 4. Saturation | Push past every admission limit | Check `429` and `503` with `Retry-After`, queue positions, and that nothing is dropped |
| 5. Failures | Kill a worker, restart the API, pause PostgreSQL for 30 s, open the provider circuit | Check M-06, SSE resume, live-document resync |
| 6. Collaboration | 30 rooms, one with 10 scripted Yjs clients editing | Convergence and propagation (M-08) |
| 7. Soak | 2 hours at the assumed peak | Memory, connection counts, queue age, error rate |

- **Tools.** k6 is an external tool, not a project dependency. The scripted Yjs clients and the fixture-latency transport mode are part of OPS-05.
- **Reports.** Results are recorded in `evidence/` (local, not committed), as for the hackathon.
- **M1 cannot ship until M-01–M-10 are met at 1.5× the assumed peak.** Until then, no load test has been run.

---

## 18. Production readiness

| Area | Hackathon baseline (existing or planned) | M1 (proposed, initial) | M2+ (later) |
|---|---|---|---|
| Security | Sessions, RLS, CSP, rate limits, redaction (A§12.1) | Platform admin audit, recovery and verification tokens, settings bounds, credential scan for posts, OWASP ASVS level 1 review | MFA, SSO, external penetration test, WAF |
| Reliability | Leases, boot reclaim, health checks, `503` on database loss (A§12.2) | Worker role, heartbeats, graceful shutdown, circuit breaker, admission control | Highly available PostgreSQL, multi-zone hosts |
| Observability | pino JSON logs with trace, job and project IDs; `trace_spans`; trace view (A§12.4) | Workspace and user IDs on log lines; Prometheus `/metrics` (planned P1, A§12.4); dashboards for API, jobs, provider and collaboration; alerts | OpenTelemetry export to an APM, browser monitoring |
| Request tracing | Trace IDs across API, jobs and LLM calls | Trace ID returned in responses and shown in error toasts for support | Distributed tracing across hosts |
| Job monitoring | Job states and events; trace view | Admin job monitor: queue depth and age by kind and workspace, stuck and failed jobs, live workers | Alert routing to on-call |
| Error handling | One error envelope and registered codes (CONTRACTS §4) | New codes (CONTRACTS §12.6); user messages and next steps in the [user guide](./USER-GUIDE.md) | |
| Health checks | `/healthz`, `/readyz` | Worker heartbeat in `/readyz` for `ROLE=worker` (stale after 45 s; internal network only); provider circuit state in admin metrics | |
| Migrations | Drizzle, forward-only, checked against CONTRACTS §9 (check 13) | **Expand, then contract**: additive migrations deploy before code that uses them; destructive steps one release later; a CI check flags destructive SQL | Online schema change tooling |
| Backup and recovery | `pg_dump` nightly and before rehearsals | Encrypted off-host copies, 14-day retention, monthly restore drill (M-09), per-workspace export for support | Point-in-time recovery (WAL archiving), recovery point at most 5 minutes |
| Secrets | Host env files (mode 600); CI secrets; no secrets in Git | Rotation runbook (session secret, SMTP, gateway key); `PROVIDER_KEYS_KEK` kept apart from database backups; secret scanning and push protection on the repository | A managed secret store (cloud secret manager or Vault); a command that re-seals workspace keys under a new key-encryption key |
| Deployment and rollback | Image per commit; tags `rc-*` and `release-*`; manual deploy | Deploy by image tag. Rollback = previous tag, which expand-then-contract migrations keep compatible. Smoke test after each deploy | Blue-green or canary |
| Performance monitoring | Performance protocol before demo | M1 targets (§17.4) tracked on dashboards; load tests before each release | Continuous load tests |
| Dependencies and vulnerabilities | `pnpm audit` in CI; lockfile; pinned base image | Automated dependency updates (Renovate or Dependabot), image scanning in CI, M-10 as a release gate | SBOM per release, signed images |

---

## 19. Implementation sequence

Modules 16–22 come after the hackathon's modules 01–15, in this order ([module map](./implementation/modules/README.md#2-module-map), [roadmap](./implementation/ROADMAP.md#platform-milestone-m1)):

```text
 16 Administration and configuration ─┬─▶ 17 Accounts and recovery
   (settings resolver, flags, limits,   │
    platform admin, usage)              ├─▶ 18 Scale and operations (worker role, fair dispatch,
                                        │      provider limiter, metrics, load tests, backups)
                                        └─▶ 19 Requirements and design review ─▶ 20 Architecture approaches
                                                                                    ─▶ 21 Community posts
 09 LLM + 16 + 18 (limiter) ───────────────────────────────────────────────────────▶ 22 AI provider keys
```

| # | Module | Builds on | First increment others need |
|---|---|---|---|
| 16 | [Administration and configuration](./implementation/modules/07-settings-and-administration.md) | 01, 07, 08 | The settings resolver and `req.ctx.config` (ADM-02) |
| 17 | [Accounts and recovery](./implementation/modules/06-accounts-workspaces-and-access.md) | 07, 16 | The email port (ACC-01) |
| 18 | [Scale and operations](./implementation/modules/01-platform-and-operations.md) | 01, 08, 16 | The worker role and fair dispatch (OPS-01, OPS-02), before approach sets open to all workspaces |
| 19 | [Requirements and design review](./implementation/modules/14-requirements-and-design-review.md) | 04, 07, 10, 16 | Requirement documents and questions (REQ-02, REQ-03) |
| 20 | [Architecture approaches and optimisation](./implementation/modules/13-ai-decisions-and-approaches.md) | 03, 06, 08, 10, 11, 13, 18, 19 | Approach sets (APR-03) |
| 21 | [Community posts](./implementation/modules/17-community-sharing.md) | 04, 16, 17, 20 | — |
| 22 | [AI provider keys](./implementation/modules/09-ai-gateway-and-providers.md) | 07, 08, 09, 16, 18 | Per-job key selection (KEY-03) |

**Entry criteria.** The hackathon's `release-1` is tagged. The Day 1 line and modules 01–15 are on `main`. The P1 slices M1 relies on are scheduled: IAM-09 (session list, admin reset links) and COL-08's relay part (before a second API process).

**Exit criteria.** Every M1 slice is accepted, M-01–M-10 are met, and the scenarios in [TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md) pass on a release candidate. Until then, none of these scenarios has been executed.

---

## 20. Assumptions, open decisions and risks

### 20.1 Assumptions

| # | Assumption | Default taken |
|---|---|---|
| AS-1 | M1 follows the hackathon; nothing here is built before `release-1` | D-34 |
| AS-2 | Workspace-wide visibility is enough; no per-project access lists | D-38; restricted projects Later |
| AS-3 | One OpenAI-compatible gateway; models chosen in platform settings | D-41 |
| AS-4 | An SMTP provider is available for account emails; without it, recovery falls back to admin links | D-36 |
| AS-5 | Community posts are visible to signed-in users only | D-40 |
| AS-6 | The capacity figures in §17.3 hold for the first months | To be checked by load tests |
| AS-7 | No billing or plans in M1; quotas are set by platform administrators | Won't (A§14.5) stays for M1 |
| AS-8 | ~~Deleting a single project is not needed in M1~~ Superseded by D-49 | A project can be deleted (soft delete, creator or owner/admin) and restored for an hour; its workspace is still the only thing that removes data for good ([§4.1](#41-tenant-model-and-lifecycle)) |
| AS-9 | Workspaces accept that SystemCraft stores their provider key, encrypted, on the server | D-44; a key kept only in the browser cannot serve background jobs (§13.5) |

### 20.2 Open decisions

| # | Question | Options | Recommended |
|---|---|---|---|
| OD-1 | Should community posts ever be public without sign-in? | Signed-in only (M1); public read-only links later | Signed-in only until moderation is proven |
| OD-2 | Do tenants need restricted projects inside a workspace? | Workspace-wide (M1); project member lists | Wait for a tenant request |
| OD-3 | Which email provider, and from which domain? | Any SMTP relay | Decide before ACC-02 |
| OD-4 | Should viewers be allowed to answer clarifying questions? | Editors only (M1); viewers too | Editors only: answers change requirements |
| OD-5 | Should the M1 checklist and tour mention requirements and approaches? | Unchanged (D-33); later ONB slice | Unchanged for M1 |
| OD-6 | Real provider limits and pricing for M1 | Unknown | Confirm before OPS-03 and the load tests |
| OD-7 | When to add a second API process | When M-02 is at risk | After COL-08's relay |
| OD-8 | Should a public deployment allow open self-service sign-up? | **Decided (D-46, 2026-12-24):** open by default on every deployment; an administrator may require an invitation or the team code | — |
| OD-9 | Should the judges' guest path outlive the hackathon? | Keep it (M1 leaves it unchanged); retire it and invite judges as members | Retire it once judging ends |
| OD-10 | Should workspace AI provider keys arrive before `release-1`? | In M1 (proposed); a hackathon slice on T1 only | In M1: the hackathon's budget rules assume the team key, and the preview makes no live calls |

### 20.3 Risks

| Risk | Mitigation |
|---|---|
| A missed workspace filter in a new table | RLS on every table, M-01 isolation suite in CI, one guard per route |
| Platform administrator misuse | Metadata-only routes, audit of every action, grants only by existing admins or the bootstrap command |
| Community abuse or a confidential diagram published | Publishing off by default, role policy, credential scan, author confirmation, reports with auto-hide, moderation |
| AI burst cost overrun | Daily platform cap, per-workspace quotas, reservations before calls, admission control |
| Provider limits lower than assumed | Shared limiter, visible queue, fewer approaches per set (`ai.approaches.max`) |
| Settings misconfiguration | Schemas with bounds, audit with old values, no setting that changes engine numbers |
| Email deliverability | Admin-link fallback (IAM-09), clear "check your spam" guidance, provider choice (OD-3) |
| A workspace AI provider key leaks | Encryption with the key-encryption key outside the database, write-only routes, redaction, audit, immediate removal (D-44) |
| A workspace endpoint is used to reach internal services | Endpoint rules checked on every connection, address pinning, no redirects, `ai.endpointAllowlist`; an egress proxy is Later |

### 20.4 Inconsistencies found in the decided documents

Reviewing the planned (hackathon) documents for this work found these mismatches. They are left unchanged here, because those designs are already decided; each should be settled in the slice named.

| # | Mismatch | Where | Settle in |
|---|---|---|---|
| IN-1 | Who renames a workspace: owner and admin, or owner only. This document follows the identity guide (owner only) | [CONTRACTS §11.2](./implementation/CONTRACTS.md#112-planned-routes) `PATCH /api/workspaces/:id` versus the [identity guide](./implementation/modules/06-accounts-workspaces-and-access.md)'s permission matrix | IAM-04 |
| IN-2 | Sign-up names the new workspace "<name>'s workspace", but the welcome step pre-fills "<first name>'s workspace" | [CONTRACTS §11.2](./implementation/CONTRACTS.md#112-planned-routes) `POST /api/auth/signup` versus the [onboarding guide](./implementation/modules/15-onboarding-and-templates.md)'s first-run journey | IAM-03 or the onboarding welcome slice |
| IN-3 | The Day 1 Vite dev proxy forwards `/api` without WebSocket support, so live editing at `/api/collab` will not pass through `pnpm dev` | `frontend/vite.config.ts` on the Day 1 line versus [COL-02](./implementation/modules/16-real-time-collaboration.md#col-02) | COL-02 |
| IN-4 | `pnpm fixtures:api` and `pnpm llm:try` exist on the Day 1 line but are missing from the script list | [REPO §2](./implementation/REPO-AND-STANDARDS.md#2-workspace-and-build-configuration) | The next REPO update |
| IN-5 | [AGENTS.md](../AGENTS.md) says local environments never hold an LLM key, while the Day 1 `.env.example` allows a developer's own OpenAI key locally (never the team key) | AGENTS.md versus `.env.example` on the Day 1 line | The owner's decision |
| IN-6 | Which close code a removed member's live connection gets. CONTRACTS §11.3 defines `4401` (not authenticated or another workspace) and `4403` (role lost) but not which one a removal uses. Recommended: `4403` | [CONTRACTS §11.3](./implementation/CONTRACTS.md#113-collaboration-protocol) | COL-02 |
| IN-7 | How a failed store of the live document is handled while the database is unavailable. Recommended: keep the room's state in memory, retry the store with backoff, and show editors "Not saved" after 30 s | [Collaboration guide](./implementation/modules/16-real-time-collaboration.md), sync and persistence | COL-02 |
