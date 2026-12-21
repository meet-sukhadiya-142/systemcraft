# 19 · Requirements and design review (REQ)

> **Module guide** · owner **E2**; **E4** builds the server, **E3** the clarifying questions and approvals · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Lets a team agree what they are building before and while they design it. It covers shared requirement documents with an owner and a full revision history; clarifying questions that any editor can answer; review requests; discussion threads; and approvals that record which architecture version the team accepted against which requirements.

## 1. Scope

| | |
|---|---|
| **Owns** | Requirement documents (sections on top of `requirement_revisions`), requirement ownership, clarifying questions, review requests and responses, discussion threads and comments, architecture approvals, the "Needs my review" list and their screens |
| **Paths** | `backend/src/modules/requirements/**`, `database/src/schema/requirements.ts`, `core/domain/src/schemas/requirements.ts` (through contract PRs), `frontend/src/features/requirements/**` |
| **Not here** | Extraction and the G0 cross-check of requirement text ([AI assistant](./10-ai-assistant.md)); generating approaches ([Approaches](./20-approaches.md)); editing the diagram together ([Collaboration](./12-collaboration.md)); node comments (COL-08, P1) |
| **Design authority** | D-38 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §6](../../PLATFORM-ARCHITECTURE.md#6-requirements-and-design-review-workflow); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| Requirement revisions with sections, author, change note and the agreed marker | CONTRACTS §12.3 | [Approaches](./20-approaches.md) (pins a revision), [AI assistant](./10-ai-assistant.md) (reads the text), [Community](./21-community.md) (the optional overview) |
| `questions.raise(projectId, rev, items)`, and the answered revision that starts one continue job for each job blocked on it | CONTRACTS §12.3 | [AI assistant](./10-ai-assistant.md) and [Approaches](./20-approaches.md) jobs |
| Threads anchored to requirements, approach sets, approaches, versions and reviews | CONTRACTS §12.3 | [Approaches](./20-approaches.md) screens; version history ([Editor](./04-editor.md)) |
| Approvals and the "changed since approval" state | CONTRACTS §12.3 | [Editor](./04-editor.md) (version history badges), lineage ([APR-06](./20-approaches.md#apr-06)) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `requireProject`, members, roles | [Identity](./07-identity.md) | CONTRACTS §11 | M1 entry criteria |
| `requirement_revisions`, versions and their canonical runs | [Editor](./04-editor.md), [Engine](./03-engine.md) | CONTRACTS §9 | Existing |
| G0 gaps and conflicts | [AI assistant](./10-ai-assistant.md) | A§10.5 | Fixture gaps in `core/domain/fixtures/api/questions.*.json` |
| Workspace policies (`approverRoles`, `viewersCanComment`) and feature flags | [Administration](./16-administration.md) | PLATFORM §13.4 | The code defaults of ADM-02 |

## 3. Working independently

- **The server slices and the screens are separate PRs.** Screens are built against the REQ-01 fixtures.
- **Clarifying questions reuse G0's existing output.** [REQ-03](#req-03) adds classification and storage, not a new model call.
- **Requirement revisions are append-only, as today.** The existing draft flow keeps working unchanged while documents arrive.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [REQ-01](#req-01) | Contracts: requirement documents, questions, reviews, threads and approvals | E2 | 1 h | M1 | proposed (M1) | — |
| [REQ-02](#req-02) | Requirement documents and revisions | E4 | 2.5 h | M1 | proposed (M1) | — |
| [REQ-03](#req-03) | Clarifying questions | E3 | 2 h | M1 | proposed (M1) | — |
| [REQ-04](#req-04) | Review requests and discussion threads | E4 | 2.5 h | M1 | proposed (M1) | — |
| [REQ-05](#req-05) | Architecture approvals | E3 | 1.5 h | M1 | proposed (M1) | — |
| [REQ-06](#req-06) | Requirements, review and approval screens | E2 | 3.5 h | M1 | proposed (M1) | — |
| [REQ-07](#req-07) | Email notifications and mentions | E2 | 3 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **Permissions follow the matrix** in [PLATFORM §3.2](../../PLATFORM-ARCHITECTURE.md#32-permission-matrix) for every route, including the workspace settings that change it.
- **Concurrency.**
  - Two editors saving from the same base revision: one succeeds, the other gets `409 E_STALE_REQUIREMENT` and a diff.
  - Answers create exactly one revision.
- **Isolation (M-01).** Every new table is under RLS and in the isolation suite.
- **Scenarios.** The SHR group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="requirements-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Requirement documents | Five plain-text sections (overview, functional, workload, constraints, assumptions; at most 8,000 characters each), stored with the structured `spec` in each new revision. Saving needs the current head as `baseRev`. Only a person confirms a revision (`confirmed: true`); otherwise it keeps its base revision's state, and AI extraction never confirms. There is a section diff between any two revisions |
| Ownership | `projects.requirement_owner_id`, the project's creator by default. Owners and admins can transfer it. The requirement owner, an owner or an admin marks a revision as agreed, and only once its blocking questions are resolved |
| Questions | Code classifies G0 gaps as blocking, assumption or informational ([PLATFORM §7.2](../../PLATFORM-ARCHITECTURE.md#72-understanding-and-clarifying-requirements)). Editors answer, assume or dismiss; dismissal is not allowed for blocking questions. A batch of answers makes one new revision. For each job that ended `Blocked` (`waiting_for_answers`) on the old revision, it starts one idempotent continue job (`resumeOf`) pinned to the new one |
| Review requests | Subject (a requirement revision, an approach set or a version), 1–10 reviewers (members), a note. Responses: `reviewed` or `changes_requested`, with an optional comment. The requester, an owner or an admin closes or cancels it |
| Discussions | Threads anchored to the project, a requirement revision, an approach set, an approach, a version or a review. Plain-text comments of 1–4,000 characters. Authors edit their own; authors, owners and admins delete. Editors resolve or reopen |
| Approvals | Approve a version against a confirmed revision, optionally naming the approach. The version must have a canonical run. The server records the evidence: the run, and the G4 coverage and G5 counts of that exact version against that revision. Mandatory gaps need `withExceptions` and a note, and such an approval is labelled "with exceptions". At most one approval per project is current; a new one supersedes it, and revoking one needs a reason |
| Lists | "Needs my review" (`GET /api/me/reviews`) and "Open questions in my projects" (`GET /api/me/questions`), for the active workspace, in-app only |
| Screens | A requirements panel (sections, history, diff, owner, agreed marker), a questions panel, a discussion side panel on every anchor, a review dialog, approval controls and badges in the version history |

**Data.** `requirement_revisions` gains `content`, `author_id`, `change_note`, `agreed_at` and `agreed_by`; `projects` gains `requirement_owner_id`. New tables: `requirement_questions`, `review_requests`, `review_responses`, `discussion_threads`, `discussion_comments` and `architecture_approvals`. Every row carries its `project_id`. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** The requirements and design review routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes).

**Access and tenant isolation.**

- Everything is project data under RLS.
- Reviewers and commenters must be members of the workspace.
- Viewers read everything. They can comment and respond to reviews when `workspace.viewersCanComment` is on (the default); they cannot edit, answer or approve.

**Configuration.** `workspace.approverRoles`, `workspace.viewersCanComment`, `features.discussions` and `features.approvals`.

**Errors and failure handling.**

- `409 E_STALE_REQUIREMENT`, `409 E_QUESTIONS_OPEN`, `409 E_NOT_VERIFIED`, `409 E_APPROVAL_EXCEPTIONS`, `403 E_FORBIDDEN_ROLE` and `422 E_TEXT_LIMIT`.
- Polymorphic anchors (thread anchors, review subjects) are checked against the same project in the same transaction; composite keys make every other cross-project reference impossible.
- Comments are rendered as plain text, never HTML, as A§12.1 requires for all user text.

**Done when.** Steps 1–10 of the workflow in [PLATFORM §6.2](../../PLATFORM-ARCHITECTURE.md#62-the-workflow) work for a team of three in one workspace, and the history shows who changed, answered, reviewed and approved what.

## 7. Slice specifications

<a id="req-01"></a>
### REQ-01 · Contracts: requirement documents, questions, reviews, threads and approvals (1 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.** A contract PR with fixtures: requirement content and revision extensions, questions, review requests and responses, threads and comments, approvals, and their route schemas ([CONTRACTS §12.3](../CONTRACTS.md#123-types)).
- **Acceptance.** The fixtures cover every route in this module, including each error case.

<a id="req-02"></a>
### REQ-02 · Requirement documents and revisions (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: the revision and project columns.
  - Saving a revision with `baseRev` and the optional `confirmed` flag (omitted: the base revision's state).
  - History and section diff.
  - Ownership transfer.
  - The agreed marker (`409 E_QUESTIONS_OPEN` while blocking questions are open).
  - The existing draft flow writes revisions with sections filled from its text.
- **Tests.**
  - Concurrent saves from one base → one `201`, one `409`.
  - The diff is per section.
  - Viewers cannot save.
  - The Day 1 requirement routes still pass.
- **Acceptance.** A team keeps a full, attributed history of its requirements.

<a id="req-03"></a>
### REQ-03 · Clarifying questions (2 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Migration: `requirement_questions`.
  - Classification of G0 output into blocking, assumption and informational questions.
  - Phrasing by the extraction step's existing call. There is no new LLM call; questions without wording use a fixed template.
  - Answer, assume and dismiss routes; one revision per answer batch, keeping the base revision's confirmed state.
  - The "Open questions in my projects" list (`GET /api/me/questions`).
  - The job hook: a job that meets blocking questions ends `Blocked` (reason `waiting_for_answers`, terminal as in A§7.4), keeping its checkpoints. The answer batch starts one continue job (`resumeOf`) per blocked job, pinned to the new revision, with the blocked job plus the revision as its idempotency key. There is no timer.
- **Tests.**
  - The two-budget requirement creates one blocking question.
  - Assuming it records the assumption in the revision.
  - Answering starts exactly one continue job, pinned to the new revision, which reuses the completed steps.
  - A blocking question cannot be dismissed.
- **Acceptance.** No approach set or draft runs past an unresolved conflict without a person's decision.

<a id="req-04"></a>
### REQ-04 · Review requests and discussion threads (2.5 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: review requests and responses, threads and comments.
  - Their routes, and the "Needs my review" list.
  - Membership checks for reviewers.
  - Comment edit and delete rules.
  - Resolve and reopen.
- **Tests.**
  - A non-member reviewer → `422`.
  - A viewer comments only while `viewersCanComment` is on.
  - Deleted comments show as deleted.
  - Everything is invisible from another workspace (404).
- **Acceptance.** Reviews and discussions work on every anchor kind.

<a id="req-05"></a>
### REQ-05 · Architecture approvals (1.5 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Migration: `architecture_approvals`.
  - Approve (a verified version and a confirmed revision; checks `approverRoles`), recording the evidence: the run, and G4 coverage and G5 counts for that exact pair. Mandatory gaps → `409 E_APPROVAL_EXCEPTIONS`, unless `withExceptions` is set with a note.
  - Supersede; revoke with a reason.
  - "Changed since approval" on the project when the head moves past the approved version.
- **Tests.**
  - Approving an unverified version → `409 E_NOT_VERIFIED`.
  - A version with a mandatory gap is approved only with exceptions, and is labelled so.
  - Two approvals in a row leave exactly one current.
  - Editors approve only when the setting allows it.
- **Acceptance.** The version history shows the approved version with approver, revision and note.

<a id="req-06"></a>
### REQ-06 · Requirements, review and approval screens (3.5 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.** Screens, built against the REQ-01 fixtures:
  - the requirements panel (sections, history, diff, owner, the agreed marker);
  - the questions panel (answer, assume, dismiss);
  - the discussion side panel;
  - the review dialog and "Needs my review";
  - approval controls and version-history badges;
  - empty states that explain each feature in one sentence ("No requirements yet. Write them here or describe the system and let the AI draft them").
- **Tests.** End to end with three users, following [PLATFORM §6.2](../../PLATFORM-ARCHITECTURE.md#62-the-workflow). Keyboard and screen-reader checks.
- **Acceptance.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="req-07"></a>
### REQ-07 · Email notifications and mentions (later, about 3 h)

*Later (M2+), not scheduled · assignee E2*

- Email notifications for review requests and answered questions, through the [Accounts](./17-accounts.md) email port, with per-user preferences.
- @mentions in comments.
