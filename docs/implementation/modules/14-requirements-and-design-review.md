# 14 · Requirements and design review (REQ)

> **In one line:** lets a team agree what they are building before and while they design it. Shared requirement documents with an owner and a full revision history; clarifying questions that any editor can answer; review requests; discussion threads; and approvals that record which architecture version the team accepted against which requirements, with the evidence.
>
> Area: Platform · Release: Extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The core release lets one person write requirements and get a design. Teams need more: a shared, attributed requirements document; a way to resolve ambiguities before the AI generates anything; reviews and discussions in context; and a recorded decision that "version 6 is the architecture we approved against requirements revision 4", with the engine's coverage evidence attached. This module adds that workflow after the hackathon (extended release). It builds on the AI decision intelligence pillar (30%) by making sure no generated design runs past an unresolved requirement conflict without a person's decision, and every approval is traceable to deterministic evidence.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| Requirement documents (five sections on top of `requirement_revisions`), history and section diff | Extraction and the G0 cross-check of requirement text ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md)) |
| Requirement ownership and the agreed marker | Generating approaches and lineage ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| Clarifying questions: classification, answer, assume, dismiss; resuming blocked jobs | Editing the diagram together; node comments, COL-08 ([16 Real-time collaboration](./16-real-time-collaboration.md)) |
| Review requests and responses; "Needs my review" | Workspace policies and feature flags themselves ([07 Settings and administration](./07-settings-and-administration.md)) |
| Discussion threads and comments on every anchor kind | The email port ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md), ACC-01) |
| Architecture approvals with recorded evidence; "changed since approval" | Coverage (G4) and findings (G5) computation ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md), [03 Calculation engine](./03-calculation-engine.md)) |
| The requirements, questions, discussion, review and approval screens | Restricted projects with their own member lists (later, OD-2) |
| *Later:* email notifications and @mentions | |

**Code this module owns.** `backend/src/modules/requirements/**`, `database/src/schema/requirements.ts`, `core/domain/src/schemas/requirements.ts` (through contract pull requests), `frontend/src/features/requirements/**`.

**Design authority.** D-38 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §6](../../PLATFORM-ARCHITECTURE.md#6-requirements-and-design-review-workflow) and [§7.2](../../PLATFORM-ARCHITECTURE.md#72-understanding-and-clarifying-requirements); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1).

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| REQ-FR-01 | Store requirements as five plain-text sections (overview, functional, workload, constraints, assumptions; at most 8,000 characters each) with the structured `spec`, in immutable, attributed revisions with a change note | Later | D-38, PLATFORM §6.1 |
| REQ-FR-02 | Refuse a save whose `baseRev` is not the head with `409 E_STALE_REQUIREMENT` and a diff, so concurrent saves never overwrite each other | Later | PLATFORM §6.3 |
| REQ-FR-03 | Confirm a revision only on a person's explicit action (`confirmed: true` or the checklist confirm); otherwise keep the base revision's confirmed state; AI extraction never confirms | Later | PLATFORM §6.1 |
| REQ-FR-04 | Show the history and a per-section diff between any two revisions | Later | D-38 |
| REQ-FR-05 | Give each project a requirement owner (the creator by default, transferable by owners and admins to a member) who, with owners and admins, marks a revision as agreed, only once its blocking questions are resolved | Later | PLATFORM §5, §6.1 |
| REQ-FR-06 | Classify G0 gaps and conflicts as blocking, assumption or informational questions, phrased by the extraction step's own call (no new LLM call) or a fixed template | Later | PLATFORM §7.2 |
| REQ-FR-07 | Let editors answer, assume or dismiss questions (never dismiss a blocking one); one revision per answer batch | Later | PLATFORM §6.2 |
| REQ-FR-08 | End a job that meets blocking questions as `Blocked` (`waiting_for_answers`), keeping its checkpoints; the answer batch starts exactly one idempotent continue job per blocked job, pinned to the new revision | Later | PLATFORM §6.3, A§7.4 |
| REQ-FR-09 | Let editors request reviews of a requirement revision, an approach set or a version from 1–10 members, with responses `reviewed` or `changes_requested` | Later | D-38 |
| REQ-FR-10 | Provide discussion threads anchored to the project, a requirement revision, an approach set, an approach, a version or a review, with plain-text comments, edit, delete, resolve and reopen rules | Later | D-38 |
| REQ-FR-11 | Approve a verified version against a confirmed revision, recording the evidence (canonical run, G4 coverage, G5 counts of that exact pair); mandatory gaps need `withExceptions` and a note; at most one current approval per project; supersede and revoke with a reason | Later | D-38, PLATFORM §6.3 |
| REQ-FR-12 | Mark a project "changed since approval" when the head moves past the approved version | Later | PLATFORM §6.3 |
| REQ-FR-13 | List "Needs my review" and "Open questions in my projects" for the active workspace, in-app | Later | PLATFORM §6.4 |
| REQ-FR-14 | Follow the permission matrix, including `workspace.approverRoles` and `workspace.viewersCanComment` | Later | PLATFORM §3.2 |
| REQ-FR-15 | Explain each feature in one sentence in its empty state | Later | PLATFORM §10 |
| REQ-FR-16 | Send email notifications for review requests and answered questions with per-user preferences, and support @mentions | Later | D-38 (M2+) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| REQ-NFR-01 | Isolation (hard) | M-01: every new table is under RLS (row-level security) and in the isolation suite; another workspace's resource → `404` |
| REQ-NFR-02 | Same-project references | Composite foreign keys make cross-project references impossible; polymorphic anchors (thread anchors, review subjects) are checked against the same project in the same transaction |
| REQ-NFR-03 | Concurrency | Two saves from the same base: exactly one `201`, one `409`; answers create exactly one revision |
| REQ-NFR-04 | Rendering | Comments and requirement text render as plain text, never HTML (A§12.1) |
| REQ-NFR-05 | Immutability | Revisions and versions are never edited, only superseded; approvals form a history |
| REQ-NFR-06 | Accessibility | Every panel and dialog works with the keyboard alone and with a screen reader |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `workspace.approverRoles` | Workspace setting | owner, admin | Any of owner, admin, editor | Who may approve and revoke |
| `workspace.viewersCanComment` | Workspace setting | true | true or false | Whether viewers comment and respond to reviews |
| `features.discussions` | Platform and workspace setting | true | true or false | Threads and comments on or off (workspace can only opt out) |
| `features.approvals` | Platform and workspace setting | true | true or false | Approvals on or off (workspace can only opt out) |
| Section length | Code constant | 8,000 characters | — | Per section; `422 E_TEXT_LIMIT` above (a contract value) |
| Comment length | Code constant | 1–4,000 characters | — | Contract value |
| Question length | Code constant | 1–1,000 characters | — | Contract value |
| Reviewers per request | Code constant | 1–10 | — | Contract value |
| Current approvals per project | Code constant | at most 1 | — | Enforced by a unique index |

All settings are resolved by [07 Settings and administration](./07-settings-and-administration.md); until its store exists they resolve to the defaults shown.

### 1.6 Acceptance criteria

1. Each save of a requirement document is an immutable, attributed revision with history and a per-section diff (REQ-FR-01, REQ-FR-04; SHR-01).
2. Two editors saving from the same base revision: one gets `201`, the other `409 E_STALE_REQUIREMENT` with a diff (REQ-FR-02; SHR-02).
3. Viewers see requirements but cannot save (REQ-FR-14; SHR-03).
4. The two-budget requirement creates one blocking question; assuming it records the assumption in the revision; answering starts exactly one continue job pinned to the new revision, which reuses the completed steps; a blocking question cannot be dismissed (REQ-FR-06–REQ-FR-08).
5. A review request reaches its reviewers in "Needs my review"; a non-member reviewer → `422` (REQ-FR-09, REQ-FR-13; SHR-04).
6. A viewer comments and responds only while `viewersCanComment` is on (REQ-FR-10, REQ-FR-14; SHR-05, SHR-06).
7. Only the requirement owner, an owner or an admin marks a revision agreed, and never while blocking questions are open (`409 E_QUESTIONS_OPEN`) (REQ-FR-05; SHR-07, SHR-08).
8. Approving an unverified version → `409 E_NOT_VERIFIED`; a version with a mandatory gap is approved only with exceptions and is labelled so; two approvals in a row leave exactly one current; editors approve only when the setting allows it (REQ-FR-11, REQ-FR-14; SHR-09, SHR-10).
9. "Changed since approval" appears when the head moves past the approved version, and the approval stays on its version (REQ-FR-12; SHR-11).
10. Everything is invisible from another workspace (`404`) (REQ-NFR-01).
11. Steps 1–10 of the workflow in [PLATFORM §6.2](../../PLATFORM-ARCHITECTURE.md#62-the-workflow) work for a team of three in one workspace, and the history shows who changed, answered, reviewed and approved what.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | `requireProject`, members, roles | CONTRACTS §11 | Needed first |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md), [03 Calculation engine](./03-calculation-engine.md) | `requirement_revisions`, versions and their canonical runs | CONTRACTS §9 | The I1 fixture project |
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | G0 gaps and conflicts; the draft flow | A§10.5 | Fixture gaps in `core/domain/fixtures/api/questions.*.json` |
| Uses | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | G4 coverage and G5 counts for a version and revision | CONTRACTS §3.6 | Fixture evidence |
| Uses | [07 Settings and administration](./07-settings-and-administration.md) | `workspace.approverRoles`, `workspace.viewersCanComment`, feature flags | PLATFORM §13.4 | The code defaults |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | `Blocked` jobs, continue jobs (`resumeOf`) | CONTRACTS §12.3 | — |
| Used by | [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Pins a requirement revision; threads on approach sets and approaches; lineage ([APR-06](./13-ai-decisions-and-approaches.md#apr-06)) | CONTRACTS §12.3 | — |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | Reads the requirement text; `questions.raise(projectId, rev, items)` | CONTRACTS §12.3 | — |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Approval badges and "changed since approval" in version history | CONTRACTS §12.3 | — |
| Used by | [17 Community sharing](./17-community-sharing.md) | The optional requirement overview in a post | CONTRACTS §12.3 | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Requirement document | The project's requirements in five sections, stored as revisions |
| Revision | One immutable save, numbered `rev` 1, 2, …; carries `content`, `spec`, author and change note |
| Head | The latest revision; a save must name it as `baseRev` |
| Confirmed revision | A revision whose targets the checks use (G4); only a person confirms |
| Agreed revision | A revision the requirement owner (or an owner or admin) marked as agreed after review |
| Requirement owner | The member who answers for the document (`projects.requirement_owner_id`) |
| Question | A clarifying question, from the AI (G0) or a member: blocking, assumption or informational |
| Blocked job | A job that ended `Blocked` with reason `waiting_for_answers` (terminal, A§7.4) |
| Continue job | The job started by an answer batch (`resumeOf`), pinned to the new revision, reusing completed steps |
| Review request | A request to named members to review a subject (revision, approach set or version) |
| Thread anchor | What a discussion is attached to: project, requirement revision, approach set, approach, version or review |
| Approval | A recorded decision that a version is the approved architecture against a revision, with evidence |
| Evidence | The canonical run plus the G4 coverage and G5 counts of that exact version against that revision |
| With exceptions | An approval despite mandatory coverage gaps, with the approver's note; never shown as verified compliance |

<a id="requirements-design"></a>
### 2.2 Design: components

| Component | Responsibility |
|---|---|
| Requirement documents | Five plain-text sections (overview, functional, workload, constraints, assumptions; at most 8,000 characters each), stored with the structured `spec` in each new revision. Saving needs the current head as `baseRev`. Only a person confirms a revision (`confirmed: true`); otherwise it keeps its base revision's state, and AI extraction never confirms. There is a section diff between any two revisions |
| Ownership | `projects.requirement_owner_id`, the project's creator by default. Owners and admins can transfer it. The requirement owner, an owner or an admin marks a revision as agreed, and only once its blocking questions are resolved |
| Questions | Code classifies G0 gaps as blocking, assumption or informational ([PLATFORM §7.2](../../PLATFORM-ARCHITECTURE.md#72-understanding-and-clarifying-requirements)). Editors answer, assume or dismiss; dismissal is not allowed for blocking questions. A batch of answers makes one new revision. For each job that ended `Blocked` (`waiting_for_answers`) on the old revision, it starts one idempotent continue job (`resumeOf`) pinned to the new one |
| Review requests | Subject (a requirement revision, an approach set or a version), 1–10 reviewers (members), a note. Responses: `reviewed` or `changes_requested`, with an optional comment. The requester, an owner or an admin closes or cancels it |
| Discussions | Threads anchored to the project, a requirement revision, an approach set, an approach, a version or a review. Plain-text comments of 1–4,000 characters. Authors edit their own; authors, owners and admins delete. Editors resolve or reopen |
| Approvals | Approve a version against a confirmed revision, optionally naming the approach. The version must have a canonical run. The server records the evidence: the run, and the G4 coverage and G5 counts of that exact version against that revision. Mandatory gaps need `withExceptions` and a note, and such an approval is labelled "with exceptions". At most one approval per project is current; a new one supersedes it, and revoking one needs a reason |
| Lists | "Needs my review" (`GET /api/me/reviews`) and "Open questions in my projects" (`GET /api/me/questions`, blocking first), for the active workspace, in-app only |
| Screens | A requirements panel (sections, history, diff, owner, agreed marker), a questions panel, a discussion side panel on every anchor, a review dialog, approval controls and badges in the version history |

### 2.3 The workflow

| Step | Who | What happens | Records written | Module |
|---|---|---|---|---|
| 1. Create a project | Editor+ | Blank, from a template, by import, or by "Describe it" | `projects`, first version | 04 |
| 2. Define requirements | Editor+ (the creator becomes requirement owner) | Write sections, or paste text that the AI extracts (G0). Workload and targets are structured fields | `requirement_revisions` (rev 1, 2, …) | This module |
| 3. Share | Requirement owner or any editor; invitations by owners and admins only (D-31) | Request a review from chosen members. To bring in someone new, an owner or admin invites them to the workspace with the project named | `review_requests`; invitations | This module, 06 |
| 4. Ask or request approaches | Editor+ | Ask a question (the Advisor, or a discussion thread), or request an approach set | `advisor_threads`, `discussion_threads`, `approach_sets`, `jobs` | This module, 13 |
| 5. AI analyses the requirements | System | Extraction, cross-check (G0), domain defaults, retrieval | Job checkpoints | 11 |
| 6. Clarify | System, then any editor | Code finds conflicts and missing core targets, and the LLM phrases them as questions. Blocking questions stop generation until answered or explicitly assumed | `requirement_questions`; a new revision per answer batch | This module |
| 7. Generate approaches | System | Up to three verified approaches from distinct pattern sets | `approaches`, `proposals`, `engine_runs` | 13 |
| 8. Review and compare | All members | Trade-off matrix, side-by-side diagrams, decision report | `reports` (on demand) | 13 |
| 9. Discuss and refine | All members, edits by editors | Threads on approaches and versions, live co-editing of the applied approach, Advisor questions, optimisation | `discussion_comments`, `graph_versions` | This module, 16, 13 |
| 10. Approve and keep the history | Approver roles (default owner and admin) | Approve a version against a revision; the server records the evidence; mandatory gaps need "approve with exceptions". Later edits make new versions, and the approval stays on its version | `architecture_approvals` | This module |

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

### 2.4 Versioning and pinning rules

- **Revisions and versions are immutable.** They are never edited, only superseded.
- **Every AI job pins its inputs.** Approach sets, drafts and optimisations pin a requirement revision and, where relevant, a base version. Results are always shown against their pins (A§7.6).
- **A newer revision does not rewrite earlier results.** An approach set generated before a change is marked "based on rev N (current rev M)" and is not silently regenerated.
- **An approval pins a version and a revision, and records its evidence.** An approval despite mandatory gaps is labelled "with exceptions" and carries the approver's note. When the head moves on, the project shows "changed since approval".
- **A new approval supersedes the previous one.** Approvals form a history; revoking one needs a reason.
- **Answering a blocking question creates a new revision.** A job waiting for answers then resumes against that revision through one continue job. There is no timer.

### 2.5 Data owned

DDL in [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables). Every row carries its `project_id`.

| Table or change | Contents |
|---|---|
| `requirement_revisions` (columns) | `content` (jsonb sections), `author_id`, `change_note`, `agreed_at`, `agreed_by` |
| `projects` (column) | `requirement_owner_id` |
| `requirement_questions` | `requirement_rev`, `source` (`ai`, `user`), `kind` (`blocking`, `assumption`, `informational`), `pointer`, `question` (1–1,000), `options`, `status` (`open`, `answered`, `assumed`, `dismissed`), `answer`, `answered_rev`, `job_id`, `resolved_by`, `resolved_at`; index on open questions per project |
| `review_requests` | `subject_kind` (`requirement`, `approach_set`, `version`), `subject_id`, `requested_by`, `reviewer_ids` (1–10), `note`, `status` (`open`, `completed`, `cancelled`), `closed_at`; GIN index on open reviewers |
| `review_responses` | `review_id`, `reviewer_id` (one response per reviewer), `verdict` (`reviewed`, `changes_requested`), `comment_id` |
| `discussion_threads` | `anchor_kind` (`project`, `requirement`, `approach_set`, `approach`, `version`, `review`), `anchor_id` (null only for `project`), `title`, `status` (`open`, `resolved`), `created_by`, `resolved_at` |
| `discussion_comments` | `thread_id`, `author_id`, `body` (1–4,000), `edited_at`, `deleted_at` |
| `architecture_approvals` | `version_id`, `requirement_rev`, `approach_id`, `approved_by`, `note` (required when `with_exceptions`), `with_exceptions`, `evidence` (`ApprovalEvidence`), `status` (`current`, `superseded`, `revoked`), `revoked_by`, `revoke_reason`, `ended_at`; unique index on the current approval per project |

**Types** ([CONTRACTS §12.3](../CONTRACTS.md#123-types)): `RequirementSection`, `RequirementContent`, `RequirementRevisionV2`, `RequirementQuestion`, `ReviewSubject`, `ReviewRequest`, `ThreadAnchor`, `DiscussionThread`, `DiscussionComment`, `ApprovalEvidence` (`runId`, `coverage` `met`/`gaps`/`not_assessed`, `mandatoryGaps`, `checklist` counts by high, medium, low), `ArchitectureApproval`. ID prefixes: `que_`, `rvw_`, `rsp_`, `dsc_`, `cmt_`, `apv_`.

### 2.6 Routes

All under `/api/projects/:id`, so the project's workspace is the tenant scope ([CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes)).

| Route | Purpose | Access | Request → response | Validation and errors |
|---|---|---|---|---|
| `GET …/requirements` | Head revision, owner, agreed revision, open questions | Member | → `200` | — |
| `GET …/requirements/revisions`, `…/revisions/:rev`, `…/revisions/:rev/diff?against=` | History, one revision, section diff | Member | → `200` | — |
| `POST …/requirements/revisions` | Save a new revision | Editor+ | `{ baseRev, content, spec?, confirmed?, changeNote? }` → `201 { rev }` | `baseRev` must be the head · `409 E_STALE_REQUIREMENT`; sections at most 8,000 characters · `422 E_TEXT_LIMIT` |
| `POST …/requirements/revisions/:rev/agree` | Mark agreed | Requirement owner, owner or admin | → `200` | `409 E_QUESTIONS_OPEN` |
| `PUT …/requirements/owner` | Transfer requirement ownership | Owner or admin | `{ userId }` → `200` | Must be a member · `422 E_VALIDATION` |
| `GET …/questions`, `POST …/questions` | List; ask a question | Member; editor+ to ask | `{ text, kind? }` → `201 RequirementQuestion` | 1–1,000 characters |
| `POST …/questions/answers` | Answer or assume, creating one revision with the base revision's confirmed state | Editor+ | `{ baseRev, answers: [{ questionId, answer } \| { questionId, assume: true }] }` → `201 { rev }` | Open questions only · `409 E_STALE_REQUIREMENT`; resumes waiting jobs |
| `POST …/questions/:qid/dismiss` | Dismiss | Editor+ | `{ reason }` → `200` | Not for `blocking` · `422 E_VALIDATION` |
| `POST …/reviews`, `GET …/reviews` | Request a review; list | Editor+ to request | `{ subject, reviewerIds, note? }` → `201 ReviewRequest` | 1–10 reviewers, all members · `422 E_VALIDATION` |
| `POST …/reviews/:rid/responses` | Respond | A named reviewer (viewers per `workspace.viewersCanComment`) | `{ verdict, comment? }` → `201` | `403 E_FORBIDDEN_ROLE` |
| `POST …/reviews/:rid/close`, `/cancel` | Close or cancel | Requester, owner or admin | → `200` | — |
| `GET /api/me/reviews` | "Needs my review" in the active workspace | User | → `200 { projectId, projectName, review }[]` | — |
| `GET /api/me/questions` | "Open questions in my projects", blocking first | User | → `200 { projectId, projectName, question }[]` | — |
| `GET …/threads`, `POST …/threads` | List by anchor; start a thread | Member; commenters to start | `{ anchor, title?, body }` → `201` | Body 1–4,000 characters, plain text |
| `POST …/threads/:tid/comments`; `PATCH`, `DELETE …/comments/:cid` | Comment; edit own; delete own (owner or admin: any) | Commenters | `{ body }` → `201` or `200` | `403 E_FORBIDDEN_ROLE` |
| `POST …/threads/:tid/resolve`, `/reopen` | Resolve or reopen | Editor+ | → `200` | — |
| `GET …/approvals`, `POST …/approvals` | History; approve a version | Member; approver roles to approve | `{ versionId, requirementRev, approachId?, note?, withExceptions? }` → `201 ArchitectureApproval` | No canonical run · `409 E_NOT_VERIFIED`; unconfirmed revision · `422 E_VALIDATION`; mandatory gaps without `withExceptions` and a note · `409 E_APPROVAL_EXCEPTIONS`; supersedes the current approval |
| `POST …/approvals/:aid/revoke` | Revoke | Approver roles | `{ reason }` → `200` | — |

Shared rules for every route: a disabled feature → `404 E_FEATURE_DISABLED`; a suspended workspace → `403 E_WORKSPACE_SUSPENDED`; an ID from another project, even in the same workspace → `404 E_NOT_FOUND`; any other invalid input → `422 E_VALIDATION`.

### 2.7 Access and tenant isolation

- Everything is project data under RLS. Everything in a project is visible to every member of its workspace (D-31); there are no per-project access lists (restricted projects are later, OD-2).
- Reviewers and commenters must be members of the workspace. To bring in an outsider, invite them to the workspace first. Sharing means pointing members at the document, requesting their review, or inviting someone with the project named.
- Viewers read everything. They can comment and respond to reviews when `workspace.viewersCanComment` is on (the default); they cannot edit, answer or approve.
- Public sharing is only the community post: a reviewed copy, never the live project ([17](./17-community-sharing.md)).

### 2.8 Errors and failure handling

| Code | HTTP | When |
|---|---|---|
| `E_STALE_REQUIREMENT` | 409 | `baseRev` is not the head |
| `E_QUESTIONS_OPEN` | 409 | Blocking questions are open on the revision |
| `E_NOT_VERIFIED` | 409 | The version has no canonical run |
| `E_APPROVAL_EXCEPTIONS` | 409 | Mandatory coverage gaps; approve only with `withExceptions` and a note |
| `E_FORBIDDEN_ROLE` | 403 | The role (or a workspace setting) does not allow the action |
| `E_TEXT_LIMIT` | 422 | A text field over its limit |

- Polymorphic anchors (thread anchors, review subjects) are checked against the same project in the same transaction; composite keys make every other cross-project reference impossible.
- Comments are rendered as plain text, never HTML, as A§12.1 requires for all user text.

**Done when.** Steps 1–10 of the workflow work for a team of three in one workspace, and the history shows who changed, answered, reviewed and approved what.

## 3. Implementation plan

### 3.1 How to work in this module

- **Server slices and screens are separate pull requests.** Screens are built against the [REQ-01](#req-01) fixtures.
- **Clarifying questions reuse G0's output.** [REQ-03](#req-03) adds classification and storage, not a new model call.
- **Requirement revisions stay append-only.** The single-user draft flow keeps working unchanged while documents arrive.
- **Every new table** carries `project_id`, is under RLS and joins the isolation suite in the pull request that adds it.
- **Never** confirm a revision on the AI's behalf, render user text as HTML, or let a job run past an open blocking question.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| 1 · Shared requirements (extended) | A team keeps one attributed requirements history | [REQ-01](#req-01), [REQ-02](#req-02) | SHR-01–SHR-03 pass |
| 2 · Clarifying questions (extended) | No generation runs past an unresolved conflict | [REQ-03](#req-03) | A blocked job resumes once after answers |
| 3 · Reviews and discussions (extended) | Members review and discuss in context | [REQ-04](#req-04) | SHR-04–SHR-06 pass |
| 4 · Approvals (extended) | A version is approved against a revision with evidence | [REQ-05](#req-05) | SHR-09–SHR-11 pass |
| 5 · Screens (extended) | The full workflow works in the browser | [REQ-06](#req-06) | The PLATFORM §6.2 workflow runs end to end with three users |
| 6 · Notifications (extended, later) | People hear about reviews and answers by email | [REQ-07](#req-07) | A review request emails its reviewers per their preferences |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [REQ-01](#req-01) | Contracts: requirement documents, questions, reviews, threads and approvals | 1 | REQ-FR-01–REQ-FR-13 (contracts) |
| [REQ-02](#req-02) | Requirement documents and revisions | 1 | REQ-FR-01–REQ-FR-05 |
| [REQ-03](#req-03) | Clarifying questions | 2 | REQ-FR-06, REQ-FR-07, REQ-FR-08, REQ-FR-13 |
| [REQ-04](#req-04) | Review requests and discussion threads | 3 | REQ-FR-09, REQ-FR-10, REQ-FR-13, REQ-FR-14 |
| [REQ-05](#req-05) | Architecture approvals | 4 | REQ-FR-11, REQ-FR-12, REQ-FR-14 |
| [REQ-06](#req-06) | Requirements, review and approval screens | 5 | REQ-FR-15 and the screens of all the above |
| [REQ-07](#req-07) | Email notifications and mentions | 6 | REQ-FR-16 |

### 3.4 Slices

<a id="req-01"></a>
#### REQ-01 · Contracts: requirement documents, questions, reviews, threads and approvals

*Increment 1 (extended) · implements REQ-FR-01–REQ-FR-13 (contracts)*

- **Goal.** Every type, route schema and error case is agreed, with fixtures the screens can use.
- **Needs.** [IAM-01](./06-accounts-workspaces-and-access.md#iam-01).
- **Build.** A contract pull request with fixtures: requirement content and revision extensions, questions, review requests and responses, threads and comments, approvals, and their route schemas ([CONTRACTS §12.3](../CONTRACTS.md#123-types)).
- **Tests.** The fixtures parse and cover every route in this module, including each error case.
- **Done when.** Screens can be built from the fixtures alone.

<a id="req-02"></a>
#### REQ-02 · Requirement documents and revisions

*Increment 1 (extended) · implements REQ-FR-01–REQ-FR-05*

- **Goal.** A team keeps a full, attributed history of its requirements.
- **Needs.** [REQ-01](#req-01); `requirement_revisions` ([04](./04-canvas-editor-and-projects.md)).
- **Build.**
  - Migration: the revision and project columns.
  - Saving a revision with `baseRev` and the optional `confirmed` flag (omitted: the base revision's state).
  - History and section diff.
  - Ownership transfer.
  - The agreed marker (`409 E_QUESTIONS_OPEN` while blocking questions are open).
  - The single-user draft flow writes revisions with sections filled from its text.
- **Tests.**
  - Concurrent saves from one base → one `201`, one `409`.
  - The diff is per section.
  - Viewers cannot save.
  - The core requirement routes still pass.
- **Done when.** SHR-01–SHR-03 and SHR-07–SHR-08 pass.

<a id="req-03"></a>
#### REQ-03 · Clarifying questions

*Increment 2 (extended) · implements REQ-FR-06, REQ-FR-07, REQ-FR-08, REQ-FR-13*

- **Goal.** No approach set or draft runs past an unresolved conflict without a person's decision.
- **Needs.** [REQ-02](#req-02); G0 output ([11](./11-ai-draft-and-advisor.md)); `Blocked` jobs and `resumeOf` ([08](./08-jobs-events-and-tracing.md)).
- **Build.**
  - Migration: `requirement_questions`.
  - Classification of G0 output into blocking, assumption and informational questions.
  - Phrasing by the extraction step's own call. There is no new LLM call; questions without wording use a fixed template.
  - Answer, assume and dismiss routes; one revision per answer batch, keeping the base revision's confirmed state.
  - The "Open questions in my projects" list (`GET /api/me/questions`).
  - The job hook: a job that meets blocking questions ends `Blocked` (reason `waiting_for_answers`, terminal as in A§7.4), keeping its checkpoints. The answer batch starts one continue job (`resumeOf`) per blocked job, pinned to the new revision, with the blocked job plus the revision as its idempotency key. There is no timer.
- **Tests.**
  - The two-budget requirement creates one blocking question.
  - Assuming it records the assumption in the revision.
  - Answering starts exactly one continue job, pinned to the new revision, which reuses the completed steps.
  - A blocking question cannot be dismissed.
- **Done when.** No approach set or draft runs past an unresolved conflict without a person's decision.

<a id="req-04"></a>
#### REQ-04 · Review requests and discussion threads

*Increment 3 (extended) · implements REQ-FR-09, REQ-FR-10, REQ-FR-13, REQ-FR-14*

- **Goal.** Members review and discuss every anchor kind in context.
- **Needs.** [REQ-02](#req-02).
- **Build.**
  - Migration: review requests and responses, threads and comments.
  - Their routes, and the "Needs my review" list.
  - Membership checks for reviewers.
  - Comment edit and delete rules.
  - Resolve and reopen.
- **Tests.**
  - A non-member reviewer → `422`.
  - A viewer comments only while `viewersCanComment` is on.
  - Deleted comments show as deleted.
  - Everything is invisible from another workspace (`404`).
- **Done when.** Reviews and discussions work on every anchor kind.

<a id="req-05"></a>
#### REQ-05 · Architecture approvals

*Increment 4 (extended) · implements REQ-FR-11, REQ-FR-12, REQ-FR-14*

- **Goal.** The team's accepted architecture is recorded with its evidence.
- **Needs.** [REQ-02](#req-02); canonical runs ([03](./03-calculation-engine.md)); G4 and G5 ([10](./10-knowledge-and-policy-checks.md)).
- **Build.**
  - Migration: `architecture_approvals`.
  - Approve (a verified version and a confirmed revision; checks `approverRoles`), recording the evidence: the run, and G4 coverage and G5 counts for that exact pair. Mandatory gaps → `409 E_APPROVAL_EXCEPTIONS`, unless `withExceptions` is set with a note.
  - Supersede; revoke with a reason.
  - "Changed since approval" on the project when the head moves past the approved version.
- **Tests.**
  - Approving an unverified version → `409 E_NOT_VERIFIED`.
  - A version with a mandatory gap is approved only with exceptions, and is labelled so.
  - Two approvals in a row leave exactly one current.
  - Editors approve only when the setting allows it.
- **Done when.** The version history shows the approved version with approver, revision and note.

<a id="req-06"></a>
#### REQ-06 · Requirements, review and approval screens

*Increment 5 (extended) · implements REQ-FR-15 and the screens of REQ-FR-01–REQ-FR-14*

- **Goal.** The whole workflow is usable in the browser.
- **Needs.** [REQ-01](#req-01) fixtures; [REQ-02](#req-02)–[REQ-05](#req-05) to go live.
- **Build.** Screens, built against the REQ-01 fixtures:
  - the requirements panel (sections, history, diff, owner, the agreed marker);
  - the questions panel (answer, assume, dismiss);
  - the discussion side panel;
  - the review dialog and "Needs my review";
  - approval controls and version-history badges;
  - empty states that explain each feature in one sentence ("No requirements yet. Write them here or describe the system and let the AI draft them").
- **Tests.** End to end with three users, following [PLATFORM §6.2](../../PLATFORM-ARCHITECTURE.md#62-the-workflow). Keyboard and screen-reader checks.
- **Done when.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="req-07"></a>
#### REQ-07 · Email notifications and mentions

*Increment 6 (extended, later) · implements REQ-FR-16*

- **Goal.** People hear about reviews and answers without opening the app.
- **Needs.** The email port ([ACC-01](./06-accounts-workspaces-and-access.md#acc-01)); [REQ-04](#req-04).
- **Build.**
  - Email notifications for review requests and answered questions, through the email port, with per-user preferences.
  - @mentions in comments.
- **Done when.** A review request emails each reviewer who has notifications on, and a mention notifies the named member.

## 4. Testing

- **Permissions follow the matrix** in [PLATFORM §3.2](../../PLATFORM-ARCHITECTURE.md#32-permission-matrix) for every route, including the workspace settings that change it.
- **Concurrency:** two editors saving from the same base revision → one succeeds, the other gets `409 E_STALE_REQUIREMENT` and a diff; answers create exactly one revision.
- **Isolation (M-01):** every new table is under RLS and in the isolation suite.
- **Scenarios:** the SHR group (SHR-01–SHR-11) in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Isolation | Every table under RLS with `project_id`; composite keys; anchors checked in the same transaction | [§2.7](#27-access-and-tenant-isolation), [§2.8](#28-errors-and-failure-handling) |
| Input safety | Text limits enforced; plain-text rendering only | [§2.6](#26-routes) |
| Data integrity | Append-only revisions; one current approval (unique index); idempotent continue jobs | [REQ-02](#req-02), [REQ-03](#req-03), [REQ-05](#req-05) |
| Traceability | Every revision, answer, review and approval attributed and kept | [§2.4](#24-versioning-and-pinning-rules) |
| Feature switches | `features.discussions` and `features.approvals` return `404 E_FEATURE_DISABLED` when off | [07](./07-settings-and-administration.md#adm-05) |
| Accessibility | Keyboard and screen-reader checks on every panel | [REQ-06](#req-06) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| P-14-01 | Keep answering clarifying questions to editors only (OD-4), and let viewers suggest an answer as a comment on the question | Answers change requirements; viewers still contribute | Small |
| P-14-02 | Show the approval evidence (verdict, coverage, mandatory gaps, checklist counts) as a compact card next to each approval in the version history, linking to the run inspector | Makes the deterministic evidence behind a decision visible to judges and reviewers | Screen-only |
| P-14-03 | Make the text limits (8,000 per section, 4,000 per comment, 1,000 per question, 10 reviewers) registry constants documented in [07](./07-settings-and-administration.md#24-settings-catalogue), even though they stay code constants | UR-3 asks every value to be documented where operators look | Documentation only |
