# 17 · Community sharing (CMY)

> **In one line:** a workspace publishes a verified architecture as an immutable post that any signed-in SystemCraft user can view, copy into their own workspace and report. It is deliberately minimal: no comments, reactions, follows, feeds, ranking or anonymous access (D-40). Private discussion stays inside workspaces.
>
> Area: Platform · Release: Extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)

## 1. Requirements

### 1.1 Purpose

After the hackathon, teams want to share a good, verified design beyond their own workspace, and others want to start from it. This module lets a workspace publish one verified version as a read-only copy, lets anyone signed in browse and copy it, and gives platform administrators a moderation queue. Its main rule is the publishing boundary: nothing private leaves a workspace except what the author chose. It is part of platform milestone M1 (D-34, D-40) and serves no hackathon score area.

**Scope status.** [ARCHITECTURE §14.5](../../ARCHITECTURE.md#delivery-scope) lists **community publishing**, a **public design gallery** and **public links** as **Won't** for the hackathon. Every requirement here is therefore **Later**, and nothing in this module is built before `release-1`.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| Publishing a version as a post: snapshot, headline, chosen extras, checks | Discussions, review requests and Advisor conversations inside a workspace ([14 Requirements and design review](./14-requirements-and-design-review.md)) |
| Editing and unpublishing a post | Importing a JSON export ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)) |
| Browsing, viewing and copying posts | The platform administrator role, settings store and audit helper ([07 Settings and administration](./07-settings-and-administration.md)) |
| Reports and the moderation queue | Decision reports themselves ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| The community screens | Public links without sign-in (only if OD-1 decides so; [CMY-06](#cmy-06)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| CMY-FR-01 | Publish a version only when it has a canonical run for exactly that version, passes import validation (G1, G2), has plain-text labels, passes a credential-pattern scan of every text field, is within the daily limit, and the author confirms "no confidential names or data" | Later | D-40, [PLATFORM §11.2](../../PLATFORM-ARCHITECTURE.md#112-workflow) |
| CMY-FR-02 | Store a post as a copy: the canonical document and its hash; the headline (verdict, monthly cost with pricing status, slowest-path latency, engine, catalog and snapshot versions); title (≤ 120 characters), plain-text summary (≤ 2,000) and up to 5 tags | Later | [PLATFORM §11.1](../../PLATFORM-ARCHITECTURE.md#111-model) |
| CMY-FR-03 | Include only the extras the author chose: the requirement overview section of the pinned revision, and a decision report as a text projection with claims rendered as values and no internal IDs, links or evidence pointers | Later | PLATFORM §11.1 |
| CMY-FR-04 | Write an audit event in the source workspace for each publish | Later | PLATFORM §11.2 |
| CMY-FR-05 | Let the author, or the source workspace's owner or admin, edit the title, summary and tags or unpublish; the snapshot never changes, and a newer design is a new post | Later | PLATFORM §11.2 |
| CMY-FR-06 | Let any signed-in user browse posts newest first, filter by tag and component family, and search titles | Later | PLATFORM §11.2 |
| CMY-FR-07 | Show a post page with a read-only diagram, the headline with its versions, the summary and the extras; unpublished or hidden posts return `404` except to the author, the source workspace's owner and admins, and platform administrators | Later | CONTRACTS §12.5 |
| CMY-FR-08 | Copy a post into the caller's active workspace (editor there) only while it is `published`, checked in the same transaction, as a new project with origin `community_copy`, re-evaluated by the current engine; the page says when the copy's numbers differ from the post | Later | PLATFORM §11.2 |
| CMY-FR-09 | Let any signed-in user report a post (spam, inappropriate, sensitive data, other), with one open report per user and post; three distinct open reports hide the post until reviewed | Later | PLATFORM §11.2 |
| CMY-FR-10 | Let platform administrators hide or restore a post with a reason and resolve reports, each action audited | Later | PLATFORM §11.2 |
| CMY-FR-11 | Allow publishing only to the roles in `workspace.communityPublishRoles`, and only when `features.community` is on for the platform and the workspace | Later | PLATFORM §11.2, §13.4 |
| CMY-FR-12 | Unpublish a workspace's posts when the workspace is deleted, and remove them at purge; keep them on suspension; keep a post attributed to the workspace when its author leaves | Later | PLATFORM §11.2 |
| CMY-FR-13 | Offer no comments, reactions, follows, feeds, ranking or anonymous access | Later | D-40 |
| CMY-FR-14 | Offer public read-only links with no sign-in, rate limits and no indexing by default, only if OD-1 is decided that way | Later (M2+) | Old CMY-06, OD-1 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| CMY-NFR-01 | Publishing boundary (M-01, B6) | Nothing beyond the snapshot, headline, chosen extras and the source workspace's display name appears in a post, its API response or its page |
| CMY-NFR-02 | Immutability | The snapshot is identical before and after later edits to the source project, and the post never reads source rows again |
| CMY-NFR-03 | Re-evaluation | A copy is a normal project, re-run by the current engine |
| CMY-NFR-04 | Access | Every community route needs a signed-in user; anonymous requests → `401` |
| CMY-NFR-05 | Auditability | Every publish and moderation action writes an audit event |
| CMY-NFR-06 | Accessibility | Keyboard and screen-reader checks pass on every community screen |
| CMY-NFR-07 | Idempotency | Publish, copy and report accept an `Idempotency-Key` header |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `features.community` | Platform and workspace setting | `false` (until moderation is staffed) | `true`, `false`; a workspace can only opt out | Off returns `404 E_FEATURE_DISABLED` |
| `workspace.communityPublishRoles` | Workspace setting | owner, admin | Any of owner, admin, editor; empty turns publishing off | Who may publish |
| `usage.communityPostsPerUserPerDay` | Platform setting | 5 | 0–50 | Above it, `429 E_USAGE_LIMIT` |
| `usage.projects` | Platform default, per-workspace override (owned by [07](./07-settings-and-administration.md)) | 200 | 1–10,000 | A copy counts as a project |
| Auto-hide threshold | Code constant (PLATFORM §11.2) | 3 distinct open reports | — | Hides a post until reviewed |
| Text limits | Code constant (PLATFORM §11.1, CONTRACTS §12.5) | Title 120, summary 2,000, 5 tags, search `q` 100 characters | — | Validation |

### 1.6 Acceptance criteria

1. Publishing an unverified version → `409 E_NOT_VERIFIED` (CMY-FR-01).
2. A label containing a fake access key → `422 E_POST_REJECTED` with reasons (CMY-FR-01).
3. Editing the source project after publishing leaves the post unchanged (CMY-FR-05, CMY-NFR-02).
4. A published decision report contains no run, job, trace or finding IDs and no internal links (CMY-FR-03, CMY-NFR-01).
5. A role outside `workspace.communityPublishRoles` → `403 E_FORBIDDEN_ROLE` (CMY-FR-11).
6. A user from another workspace views and copies a post; the copy is an independent project with origin `community_copy` (CMY-FR-06–08).
7. Anonymous requests → `401`; copying a hidden or unpublished post → `404` (CMY-FR-07, CMY-FR-08, CMY-NFR-04).
8. A duplicate open report → `409`; the third distinct report hides the post; a non-administrator cannot moderate; every moderation action is audited (CMY-FR-09, CMY-FR-10).
9. End to end: publish, view from another workspace, copy, report, following the workflow in the [user guide](../../USER-GUIDE.md) (CMY-FR-01–10).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md), [03 Calculation engine](./03-calculation-engine.md) | Versions, canonical runs, import validation, the normal save path for copies | CONTRACTS §5, §9 | The core versions and runs |
| Uses | [14 Requirements and design review](./14-requirements-and-design-review.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Requirement overview section and decision reports (optional extras) | CONTRACTS §12 | Extras omitted |
| Uses | [07 Settings and administration](./07-settings-and-administration.md) | `communityPublishRoles`, `features.community`, post limits, `requirePlatformAdmin`, the audit helper | PLATFORM §13.4 | The code defaults of [ADM-02](./07-settings-and-administration.md#adm-02) (community off) |
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | Signed-in user, active workspace and roles; workspace deletion and suspension | CONTRACTS §11.1 | — |
| Used by | [07 Settings and administration](./07-settings-and-administration.md) | The moderation queue; hiding and restoring posts | CONTRACTS §12.5 | — |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | `community_copy` versions in the version history | CONTRACTS §12.4 | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Community post | An immutable snapshot of one verified version, published from a workspace for every signed-in user to view and copy |
| Snapshot | The canonical architecture document of the chosen version and its hash |
| Headline | The canonical run's verdict, monthly cost with pricing status, slowest-path latency, and the engine, catalog and snapshot versions |
| Extras | Optional author-chosen content: the requirement overview, and a decision report as a text projection |
| Text projection | A decision report rendered as plain text: claims as values, no internal IDs, links or evidence pointers |
| Credential-pattern scan | A check of every text field for cloud access keys, private keys, tokens in URLs and connection strings with passwords |
| Copy | An independent project in the copier's workspace, origin `community_copy`, re-evaluated by the current engine |
| Report | A user's flag on a post: spam, inappropriate, sensitive data or other |
| Moderation queue | The platform administrators' list of open reports and hidden posts |

<a id="community-design"></a>
### 2.2 Design

**Components.**

| Component | Responsibility |
|---|---|
| Publish | Checks: the version has a canonical run for exactly that version; the document passes import validation (G1, G2); labels are plain text; a credential-pattern scan of every text field passes; the daily limit; the author's confirmation. Then it copies the snapshot, the headline and the chosen extras into `community_posts`. A decision report is stored as a text projection. It writes an audit event in the source workspace |
| Manage | The author, or the source workspace's owner or admin, edits the title, summary and tags, or unpublishes. The snapshot never changes; a newer design is a new post |
| Browse and view | Newest first; filters by tag and component family; title search; the post page shows a read-only diagram, the headline with its versions, and the extras |
| Copy | Checks, in the same transaction, that the post is still `published` (otherwise `404`). Then it creates a project in the caller's active workspace from the snapshot (origin `community_copy`), which the current engine re-evaluates through the normal save path |
| Reports and moderation | One open report per user and post. Three distinct open reports hide the post until reviewed. Platform administrators hide or restore with a reason (audited) and resolve reports |
| Screens | Publish dialog (preview of exactly what will be public, checks, confirmation); community list; post page; report dialog; moderation queue in the admin console |

**Workflow ([PLATFORM §11.2](../../PLATFORM-ARCHITECTURE.md#112-workflow)).**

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

**Post status.** `published` → `unpublished` (author or source workspace admin) or `hidden` (platform administrator, with a reason, or automatically at three open reports). `hidden` can be restored.

**Lifecycle rules.**

| Event | Effect |
|---|---|
| Workspace deleted | Its posts are unpublished, and the purge removes them |
| Workspace suspended | Posts stay, because they are copies |
| Author leaves or deletes the account | The post stays, attributed to the workspace, and its admins manage it |

### 2.3 Data

- `community_posts` and `community_reports`, with **no RLS** (row-level security): these are cross-workspace copies by design, reached only through guarded routes. Source IDs are kept as plain IDs and never joined.
- Indexes: `community_posts_published` on `published_at DESC` where `status = 'published'`; `community_posts_tags` (GIN on `tags`); `community_reports_open`, unique on `(post_id, reporter_id)` where `status = 'open'`.
- `graph_versions` gains the origin `community_copy`.
- Types: `CommunityPostSummary`, `CommunityPost` (summary plus `snapshot`, `snapshotHash`, headline and extras), `CommunityReport` (`reason: 'spam' | 'inappropriate' | 'sensitive' | 'other'`, `note`).
- ID prefixes: `pst_` post, `flg_` report. Usage metric: `community_posts`.
- Full DDL in [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

### 2.4 Routes

From [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes). All are synchronous.

| Route | Access | Request → response | Rules and errors |
|---|---|---|---|
| `POST /api/projects/:id/versions/:vid/publish` | Roles in `workspace.communityPublishRoles` | `{ title, summary, tags, include: { requirementOverview, decisionReportId? }, confirmNoConfidentialData: true }` → `201 { postId }` | Canonical run for exactly this version · `409 E_NOT_VERIFIED`; import validation and credential scan · `422 E_POST_REJECTED { reasons }`; daily limit · `429 E_USAGE_LIMIT`; role · `403 E_FORBIDDEN_ROLE` |
| `GET /api/community/posts` | Any signed-in user | `?tag&family&q&cursor` → `200 { items: CommunityPostSummary[] }`, newest first | `q` at most 100 characters |
| `GET /api/community/posts/:pid` | Any signed-in user | → `200 CommunityPost` | Unpublished or hidden → `404`, except for the author, the source workspace's owner and admins, and platform administrators |
| `PATCH /api/community/posts/:pid`, `POST …/unpublish` | The author or the source workspace's owner or admin | `{ title?, summary?, tags? }` → `200` | `403 E_FORBIDDEN_ROLE` |
| `POST /api/community/posts/:pid/copy` | Editor+ in the active workspace | `{ name? }` → `201 { projectId }` | Must be `published` in the same transaction · `404 E_NOT_FOUND`; `429 E_USAGE_LIMIT` (projects); the canonical run follows the normal save path |
| `POST /api/community/posts/:pid/reports` | Any signed-in user | `{ reason, note? }` → `201` | Duplicate open report · `409 E_IDEMPOTENCY_CONFLICT` |
| `GET /api/admin/community/reports`, `POST /api/admin/community/posts/:id/hide`, `/restore` | Platform administrators | `{ reason }` → `200` | Audited |

Every route also returns `404 E_FEATURE_DISABLED` when the feature is off, `403 E_WORKSPACE_SUSPENDED` for a suspended workspace (for workspace-scoped actions) and `401` without a session.

### 2.5 Access and tenant isolation

- Viewing needs a signed-in user; there is no anonymous access (OD-1).
- Publishing follows `workspace.communityPublishRoles`; copying needs editor in the target workspace.
- A post exposes only its snapshot, headline, extras and the source workspace's display name.
- Discussions, review requests and Advisor conversations are workspace data under RLS and are never published ([PLATFORM §11.3](../../PLATFORM-ARCHITECTURE.md#113-public-community-versus-private-discussions)).

### 2.6 Code layout

| Path | Contents |
|---|---|
| `backend/src/modules/community/**` | Routes, publish checks, credential scan, moderation |
| `database/src/schema/community.ts` | `community_posts`, `community_reports` |
| `core/domain/src/schemas/community.ts` | Types, changed only through contract PRs |
| `frontend/src/features/community/**` | Community screens; the moderation queue is mounted in the admin console |

## 3. Implementation plan

### 3.1 How to work in this module

- **Nothing here is built before `release-1`** (A§14.5 Won't; D-34).
- **The server slices need only versions and runs from the core release.** Screens are built against the CMY-01 fixtures.
- **`features.community` defaults to off,** so the module can be merged and tested long before moderation is staffed.
- **Never read source rows after publishing,** never include anything the author did not choose, and never weaken the credential scan to let a post through.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Contracts (extended)** | Types, routes and fixtures are frozen | [CMY-01](#cmy-01) | The fixtures cover a published, an unpublished and a hidden post |
| **2 · Publish and copy (extended)** | A verified design can be published, found, viewed and copied | [CMY-02](#cmy-02), [CMY-03](#cmy-03) | Acceptance criteria 1–7 pass |
| **3 · Moderation (extended)** | Reports and moderation keep the community safe | [CMY-04](#cmy-04) | Acceptance criterion 8 passes |
| **4 · Screens (extended)** | The whole workflow works in the browser | [CMY-05](#cmy-05) | Acceptance criterion 9 passes |
| **5 · Public links (extended, M2+)** | Read-only links without sign-in, if OD-1 allows | [CMY-06](#cmy-06) | Not scheduled |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [CMY-01](#cmy-01) | Contracts: posts and reports | 1 | CMY-FR-02, CMY-FR-09 |
| [CMY-02](#cmy-02) | Publishing and post management | 2 | CMY-FR-01–05, CMY-FR-11 |
| [CMY-03](#cmy-03) | Browsing, viewing and copying | 2 | CMY-FR-06–08, CMY-FR-12 |
| [CMY-04](#cmy-04) | Reports and moderation | 3 | CMY-FR-09, CMY-FR-10 |
| [CMY-05](#cmy-05) | Community screens | 4 | CMY-FR-01–10, CMY-FR-13 |
| [CMY-06](#cmy-06) | Public read-only links | 5 | CMY-FR-14 |

### 3.4 Slices

<a id="cmy-01"></a>
#### CMY-01 · Contracts: posts and reports

*Increment 1 (extended) · implements CMY-FR-02, CMY-FR-09*

- **Goal.** The community types, routes and error reasons are frozen with fixtures.
- **Needs.** CONTRACTS §12.
- **Build.** A contract PR with fixtures: `CommunityPost`, `CommunityPostSummary`, `CommunityReport`, the routes and the `E_POST_REJECTED` reasons.
- **Tests.** Every fixture parses against its schema.
- **Done when.** The fixtures cover a published, an unpublished and a hidden post.

<a id="cmy-02"></a>
#### CMY-02 · Publishing and post management

*Increment 2 (extended) · implements CMY-FR-01–05, CMY-FR-11*

- **Goal.** A verified version is published as an immutable copy containing only the chosen content.
- **Needs.** [CMY-01](#cmy-01); versions and canonical runs ([04](./04-canvas-editor-and-projects.md)); settings and the audit helper ([07](./07-settings-and-administration.md#adm-02)).
- **Build.**
  - Migration: `community_posts` and the `community_copy` origin.
  - The publish route with every check in [§2.2](#community-design).
  - The credential-pattern scan: cloud access keys, private keys, tokens in URLs and connection strings with passwords.
  - The text projection of a chosen decision report.
  - Edit and unpublish routes; the audit event.
- **Rules.** The snapshot never changes after publishing. Only the chosen extras are stored.
- **Tests.**
  - An unverified version → `409 E_NOT_VERIFIED`.
  - A label containing a fake access key → `422 E_POST_REJECTED`.
  - Editing the source project after publishing leaves the post unchanged.
  - A published decision report contains no run, job, trace or finding IDs and no internal links.
  - A role outside the policy → `403 E_FORBIDDEN_ROLE`.
- **Done when.** Only the chosen content is stored in the post.

<a id="cmy-03"></a>
#### CMY-03 · Browsing, viewing and copying

*Increment 2 (extended) · implements CMY-FR-06–08, CMY-FR-12*

- **Goal.** Any signed-in user finds, views and copies a published post.
- **Needs.** [CMY-02](#cmy-02); the normal save path and canonical run ([04](./04-canvas-editor-and-projects.md), [03](./03-calculation-engine.md)).
- **Build.**
  - Browse with filters and search.
  - The view route, with the visibility rules for unpublished and hidden posts.
  - Copy into the active workspace (idempotency key, `usage.projects`), only while the post is `published`.
  - Workspace deletion unpublishes its posts; the purge removes them.
- **Tests.**
  - A user from another workspace views and copies a post.
  - The copy is an independent project with origin `community_copy`.
  - Anonymous requests → `401`.
  - Copying a hidden or unpublished post → `404`.
- **Done when.** Copies behave like any other project.

<a id="cmy-04"></a>
#### CMY-04 · Reports and moderation

*Increment 3 (extended) · implements CMY-FR-09, CMY-FR-10*

- **Goal.** Users report posts, bad posts hide automatically, and platform administrators moderate.
- **Needs.** [CMY-02](#cmy-02); `requirePlatformAdmin` ([07](./07-settings-and-administration.md)).
- **Build.**
  - Migration: `community_reports`.
  - The report route; auto-hide at three distinct open reports.
  - The moderation queue routes for platform administrators: hide and restore with a reason; resolve reports.
- **Tests.**
  - A duplicate open report → `409 E_IDEMPOTENCY_CONFLICT`.
  - The third report hides the post.
  - A non-administrator cannot moderate.
- **Done when.** Every moderation action is audited.

<a id="cmy-05"></a>
#### CMY-05 · Community screens

*Increment 4 (extended) · implements CMY-FR-01–10, CMY-FR-13*

- **Goal.** The publish-to-copy workflow works in the browser, and authors see exactly what becomes public.
- **Needs.** [CMY-01](#cmy-01) fixtures; [CMY-02](#cmy-02) to [CMY-04](#cmy-04) for live data.
- **Build.** Screens in `frontend/src/features/community/`, built against the CMY-01 fixtures:
  - the publish dialog, which previews exactly what becomes public;
  - the community list with filters, and an empty state;
  - the post page with "Copy to my workspace" and the note when the copy's numbers differ;
  - the report dialog;
  - the moderation queue in the admin console.
- **Rules.** No comments, reactions, follows, feeds or ranking. All text renders as plain text.
- **Tests.** End to end: publish, view from another workspace, copy, report. Keyboard and screen-reader checks.
- **Done when.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="cmy-06"></a>
#### CMY-06 · Public read-only links

*Increment 5 (extended, M2+, not scheduled) · implements CMY-FR-14*

- **Goal.** Read-only links that need no sign-in.
- **Needs.** OD-1 decided in favour of public access.
- **Build.** Public read-only links with rate limits and no indexing by default.
- **Done when.** Specified in a later revision of this guide.

## 4. Testing

- **The snapshot does not change.** It is identical before and after later edits to the source project, and it never reads source rows again.
- **No private data reaches a post** (M-01, the publishing boundary B6): nothing beyond the chosen extras appears in a post, its API response or its page.
- **Copies are re-evaluated.** A copy is a normal project, re-run by the current engine; the page says when its numbers differ from the post.
- **Access.** Anonymous `401`; hidden and unpublished `404` for others; publish role policy `403`.
- **Scenarios.** The PUB group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Data safety | Credential-pattern scan blocks on a match; decision reports published as text projections only; no internal IDs or links | CMY-02 |
| Privacy | A post exposes only its snapshot, headline, extras and the workspace display name | CMY-02, CMY-03 |
| Access | Signed-in users only; role policy for publishing; editor for copying; platform administrators for moderation | CMY-02 – CMY-04 |
| Limits | Daily post limit; project quota on copies; search length 100 | CMY-02, CMY-03 |
| Moderation | Auto-hide at three open reports; every action audited with a reason | CMY-04 |
| Feature gating | `features.community` off by default | CMY-02 |
| Lifecycle | Workspace deletion unpublishes and purges posts | CMY-03 |
| Text safety | Plain-text rendering everywhere; no `dangerouslySetInnerHTML` | CMY-05 |
| Accessibility | Keyboard and screen-reader checks on every screen | CMY-05 |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| CMY-P-01 | Keep this module out of the hackathon build entirely, including its contract PR | A§14.5 lists community publishing, a public gallery and public links as Won't; a contract PR adds review load without value before `release-1` | None |
| CMY-P-02 | On a copy, show the post's headline next to the copy's re-evaluated values with the engine and snapshot versions of each, instead of only saying that they differ | Makes an engine or price change visible and explainable, in line with "every number links to its engine output" | Small UI change |
| CMY-P-03 | Run the credential-pattern scan again at view time on posts published before a scan-rule update, hiding matches for review | A rule added later should also protect older posts | Small |
