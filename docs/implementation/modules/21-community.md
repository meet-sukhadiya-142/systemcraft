# 21 · Community posts (CMY)

> **Module guide** · owner **E2**; **E1** and **E4** build the server · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Lets a workspace publish a verified architecture as an immutable post that any signed-in SystemCraft user can view, copy into their own workspace and report. It is deliberately minimal: no comments, reactions, follows, feeds or anonymous access (D-40). Private discussion stays inside workspaces.

## 1. Scope

| | |
|---|---|
| **Owns** | Publishing a version as a post (snapshot, headline, chosen extras, checks); editing and unpublishing; browsing, viewing and copying; reports and the moderation queue; the community screens |
| **Paths** | `backend/src/modules/community/**`, `database/src/schema/community.ts`, `core/domain/src/schemas/community.ts` (through contract PRs), `frontend/src/features/community/**` |
| **Not here** | Discussions and reviews inside a workspace ([Requirements](./19-requirements.md)); importing a JSON export ([Editor](./04-editor.md)); the platform administrator role ([Administration](./16-administration.md)) |
| **Design authority** | D-40 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §11](../../PLATFORM-ARCHITECTURE.md#11-community-posts); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| Publish, browse, view, copy, edit, unpublish and report routes | CONTRACTS §12.5 | Community screens |
| The moderation queue, and hiding or restoring posts | CONTRACTS §12.5 | Admin console ([Administration](./16-administration.md)) |
| `community_copy` versions | CONTRACTS §12.4 | Version history ([Editor](./04-editor.md)) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Versions, canonical runs and import validation | [Editor](./04-editor.md), [Engine](./03-engine.md) | CONTRACTS §5, §9 | Existing |
| Requirement overview section and decision reports (optional extras) | [Requirements](./19-requirements.md), [AI decisions](./13-ai-decisions.md) | CONTRACTS §12 | Extras omitted |
| `communityPublishRoles`, `features.community`, post limits, `requirePlatformAdmin`, the audit helper | [Administration](./16-administration.md) | PLATFORM §13.4 | The code defaults of ADM-02 (community off) |

## 3. Working independently

- **The server slices need only versions and runs, which already exist.** Screens are built against the CMY-01 fixtures.
- **`features.community` defaults to off.** The module can be merged and tested long before moderation is staffed.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [CMY-01](#cmy-01) | Contracts: posts and reports | E2 | 0.5 h | M1 | proposed (M1) | — |
| [CMY-02](#cmy-02) | Publishing and post management | E1 | 2 h | M1 | proposed (M1) | — |
| [CMY-03](#cmy-03) | Browsing, viewing and copying | E1 | 1.5 h | M1 | proposed (M1) | — |
| [CMY-04](#cmy-04) | Reports and moderation | E4 | 1.5 h | M1 | proposed (M1) | — |
| [CMY-05](#cmy-05) | Community screens | E2 | 3 h | M1 | proposed (M1) | — |
| [CMY-06](#cmy-06) | Public read-only links | E2 | 2 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **The snapshot does not change.** It is identical before and after later edits to the source project, and it never reads source rows again.
- **No private data reaches a post** (M-01, the publishing boundary B6): nothing beyond the chosen extras appears in a post, its API response or its page.
- **Copies are re-evaluated.** A copy is a normal project, re-run by the current engine; the page says when its numbers differ from the post.
- **Scenarios.** The PUB group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="community-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Publish | Checks: the version has a canonical run for exactly that version; the document passes import validation (G1, G2); labels are plain text; a credential-pattern scan of every text field passes; the daily limit; the author's confirmation. Then it copies the snapshot, the headline (verdict, cost with pricing status, slowest-path latency, engine, catalog and snapshot versions) and the chosen extras into `community_posts`. A decision report is stored as a text projection, with claims rendered as values and no internal IDs, links or evidence pointers. It writes an audit event in the source workspace |
| Manage | The author, or the source workspace's owner or admin, edits the title, summary and tags, or unpublishes. The snapshot never changes; a newer design is a new post |
| Browse and view | Newest first; filters by tag and component family; title search; the post page shows a read-only diagram, the headline with its versions, and the extras |
| Copy | Checks, in the same transaction, that the post is still `published` (otherwise `404`). Then it creates a project in the caller's active workspace from the snapshot (origin `community_copy`), which the current engine re-evaluates through the normal save path |
| Reports and moderation | One open report per user and post. Three distinct open reports hide the post until reviewed. Platform administrators hide or restore with a reason (audited) |
| Screens | Publish dialog (preview of exactly what will be public, checks, confirmation); community list; post page; report dialog; moderation queue in the admin console |

**Data.** `community_posts` and `community_reports`, with no RLS: these are cross-workspace copies by design. Source IDs are kept as plain IDs and never joined. `graph_versions` gains the origin `community_copy`. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** The community routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes).

**Access and tenant isolation.**

- Viewing needs a signed-in user; there is no anonymous access in M1 (OD-1).
- Publishing follows `workspace.communityPublishRoles`, and copying needs editor in the target workspace.
- A post exposes only its snapshot, headline, extras and the source workspace's display name.

**Configuration.** `features.community` (off by default), `workspace.communityPublishRoles` and `usage.communityPostsPerUserPerDay`.

**Errors and failure handling.**

- `409 E_NOT_VERIFIED`, `422 E_POST_REJECTED` (with reasons), `429 E_USAGE_LIMIT`, `403 E_FORBIDDEN_ROLE` and `404` for hidden or unpublished posts.
- Deleting a workspace unpublishes its posts, and the purge removes them.

**Done when.** A verified design can be published, found, viewed, copied and reported, and nothing private leaves its workspace.

## 7. Slice specifications

<a id="cmy-01"></a>
### CMY-01 · Contracts: posts and reports (0.5 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.** A contract PR with fixtures: `CommunityPost`, `CommunityPostSummary`, `CommunityReport`, the routes and the `E_POST_REJECTED` reasons.
- **Acceptance.** The fixtures cover a published, an unpublished and a hidden post.

<a id="cmy-02"></a>
### CMY-02 · Publishing and post management (2 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - Migration: `community_posts` and the `community_copy` origin.
  - The publish route with every check in the [design](#community-design).
  - The credential-pattern scan: cloud access keys, private keys, tokens in URLs and connection strings with passwords.
  - Edit and unpublish routes; the audit event.
- **Tests.**
  - An unverified version → `409`.
  - A label containing a fake access key → `422 E_POST_REJECTED`.
  - Editing the source project after publishing leaves the post unchanged.
  - A published decision report contains no run, job, trace or finding IDs and no internal links.
  - A role outside the policy → `403`.
- **Acceptance.** Only the chosen content is stored in the post.

<a id="cmy-03"></a>
### CMY-03 · Browsing, viewing and copying (1.5 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - Browse with filters and search.
  - The view route, with visibility rules for unpublished and hidden posts.
  - Copy into the active workspace (idempotency key, `usage.projects`), only while the post is `published`.
- **Tests.**
  - A user from another workspace views and copies a post.
  - The copy is an independent project with origin `community_copy`.
  - Anonymous requests → `401`.
  - Copying a hidden or unpublished post → `404`.
- **Acceptance.** Copies behave like any other project.

<a id="cmy-04"></a>
### CMY-04 · Reports and moderation (1.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: `community_reports`.
  - The report route; auto-hide at three distinct open reports.
  - The moderation queue routes for platform administrators: hide and restore with a reason; resolve reports.
- **Tests.**
  - A duplicate open report → `409`.
  - The third report hides the post.
  - A non-administrator cannot moderate.
- **Acceptance.** Every moderation action is audited.

<a id="cmy-05"></a>
### CMY-05 · Community screens (3 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.** Screens, built against the CMY-01 fixtures:
  - the publish dialog, which previews exactly what becomes public;
  - the community list with filters;
  - the post page with "Copy to my workspace";
  - the report dialog;
  - the moderation queue in the admin console;
  - an empty state for the list.
- **Tests.** End to end: publish, view from another workspace, copy, report. Keyboard and screen-reader checks.
- **Acceptance.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="cmy-06"></a>
### CMY-06 · Public read-only links (later, about 2 h)

*Later (M2+), not scheduled · assignee E2*

- Public read-only links that need no sign-in, only if OD-1 is decided that way, with rate limits and no indexing by default.
