# 15 · Onboarding and templates (ONB)

> **In one line:** gets a new user from an invitation or the sign-up page to a verified result on their own diagram in under three minutes. It covers the welcome step, a template-first start screen, a skippable guided tour, a getting-started checklist completed from real events, and a quick start for judges, who land on a ready demo without signing up.
>
> Area: Workspace · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

A first-time user, or a judge with a few minutes, must understand the four pillars (canvas, engine, scenarios, AI decision intelligence) without reading any documentation. This module gives them real, engine-verified templates to start from, a short non-blocking tour, a checklist that ticks itself from what they actually do, and a judge quick start that follows the demo script. It also measures how long the first verified result takes (T-27). It serves the UX score (**15%**) and the engineering and demo score (**10%**), and implements decision D-33.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The welcome and workspace set-up step | Sign-in, sign-up, workspaces, memberships and invitations ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md)) |
| The start screen (`/`) and the template gallery | The canvas, the project menu and project creation ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)) |
| The seeded samples, served as templates (`GET /api/templates`) | The knowledge artefacts and `pnpm samples:build` generator ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md#knowledge-artefacts)); the sizer `sizeAll` ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md#scn-01)) |
| The guided tour and its `data-tour` anchor list | Each anchor attribute itself, added by its owning module in its own slice |
| The getting-started checklist and the onboarding progress API | The events that complete checklist items (produced by 03, 04, 06, 08 and 12) |
| Empty states and the help entry points | "Describe it" drafting ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md)) |
| The judge quick start | The replay picker ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md#job-08)); the judge access code ([06](./06-accounts-workspaces-and-access.md)) |
| The onboarding journey test and the time-to-first-result measurement (T-27) | The evaluation report that publishes it ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| | Presence data for the tour's presence step ([16 Real-time collaboration](./16-real-time-collaboration.md)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| ONB-FR-01 | Define `OnboardingState`, `StepId` and `TemplateSummary` with fixtures, so every screen can be built from fixtures alone | Must | D-33; CONTRACTS §11.5 |
| ONB-FR-02 | Seed the samples I1, B3, B4, B5, B6 and B10-01 at start-up and let `POST /api/projects {name, sample}` copy any of them | Must | ARCHITECTURE §6.15; CONTRACTS §5.4 |
| ONB-FR-03 | Serve the seeded samples as templates through `GET /api/templates` (`TemplateSummary[]`) | Must | CONTRACTS §11.2 |
| ONB-FR-04 | Use labelled declared fixtures for B3–B6 until the sizer exists, then replace them with sized, as-built seeds that CI regenerates and checks | Must | [10 Knowledge](./10-knowledge-and-policy-checks.md#knowledge-artefacts) |
| ONB-FR-05 | Show a start screen that leads a new workspace with templates, then Describe it, Import JSON and Blank canvas, and shows a returning user their projects first | Must | D-33; ARCHITECTURE §6.15 |
| ONB-FR-06 | Show template cards with name, one-line purpose, component count and workload headline, and copy a template into the active workspace with "Use template" | Must | D-33 |
| ONB-FR-07 | Show helpful empty states: empty canvas, empty history, empty Advisor | Must | ARCHITECTURE §6.14 |
| ONB-FR-08 | Show a welcome step once, on the first sign-in to a workspace the user owns: rename the workspace, optionally copy an invitation link, or skip | Must | D-33 |
| ONB-FR-09 | Run a skippable five-step guided tour on the first project, built on non-modal Radix popovers anchored to `data-tour` targets, restartable from Help (`?`) | Must | D-33 |
| ONB-FR-10 | Add a sixth tour step on presence once the workspace has a second member | Must | D-33; depends on [16](./16-real-time-collaboration.md) (core, D-32) |
| ONB-FR-11 | Store onboarding progress per user and workspace, with timestamps that are set once and never move, and complete server-visible steps on the server | Must | D-33; CONTRACTS §11.2 |
| ONB-FR-12 | Show a getting-started checklist that completes from real events without a page reload, can be dismissed and reopened from Help | Must | D-33 |
| ONB-FR-13 | Open the Judges workspace on a quick-start panel that follows the demo script, beside the "Simulated AI" or "Live" label | Must | ARCHITECTURE §6.15, §15.1 |
| ONB-FR-14 | Measure time to first verified result from the stored onboarding timestamps, with no third-party analytics | Must | D-33; T-27 |
| ONB-FR-15 | Provide a journey test from sign-up to the checklist that reports T-27 | Must | T-27 |
| ONB-FR-16 | Show contextual tips the first time a feature appears, a short tour per template, and a "What's new" note after a release | Should | Old guide (P1) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| ONB-NFR-01 | Time to first verified result (T-27, soft) | Median under 3 minutes in three hallway tests; under 60 s on the scripted template path |
| ONB-NFR-02 | Never block | Coach marks are non-modal; every step can be skipped; a missing anchor skips its step instead of failing |
| ONB-NFR-03 | Accessibility | The tour works with the keyboard alone and with a screen reader; Esc closes it and focus returns where it was; reduced motion is respected |
| ONB-NFR-04 | Real data | A template is an ordinary project copied into the workspace and verified by the engine; nothing is faked for the tour; there is no demo mode |
| ONB-NFR-05 | Privacy | No third-party analytics; progress is stored only with the user's own onboarding state |
| ONB-NFR-06 | Guest safety | A guest session reads a fixed state and never writes onboarding state (a write → `403 E_FORBIDDEN_ROLE`) |
| ONB-NFR-07 | Idempotence | Repeating an event never changes its timestamp |
| ONB-NFR-08 | Freshness | The checklist reflects a real action within one request |
| ONB-NFR-09 | Tour length and hygiene | The tour finishes in under 90 seconds on the I1 template, with a clean console (inline styles are allowed by GD-18) |
| ONB-NFR-10 | No new dependency | No tour library: Radix is already a dependency through shadcn/ui (ARCHITECTURE §4.9 rejects driver.js) |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Template set | Data file (`database/seed/`, generated by `pnpm samples:build`) and contract (`TemplateSummary.id`) | I1, B3, B4, B5, B6, B10-01 | The `TemplateSummary.id` union | Which templates the gallery and "Load a sample" offer |
| Tour steps and anchors | Code constant | Five steps: `palette` → `canvas` (connect) → `workload-bar` → `results` → `scenario-bar` and `advisor`; plus `presence` | — | Tour order; a missing anchor skips its step |
| Checklist steps | Code constant (contract `StepId`, CONTRACTS §11.5) | The eight `StepId` values | — | Checklist items |
| Prefilled workspace name | Code constant (set at sign-up by [06](./06-accounts-workspaces-and-access.md#iam-03)) | "<first name>'s workspace" | — | Prefill in the welcome step |
| Judge quick start | Follows the session's workspace (the Judges workspace, entered with the judge access code configured in [06](./06-accounts-workspaces-and-access.md)) | Shown only in the Judges workspace | — | Which start screen a judge sees |

This module reads no secret, URL or host mapping, and no environment variable of its own.

### 1.6 Acceptance criteria

1. The fixtures `onboarding.new.json`, `onboarding.done.json` and `templates.list.json` parse in contract check 1, and [ONB-04](#onb-04) to [ONB-09](#onb-09) can be built from them alone (ONB-FR-01).
2. Integration checkpoint S3.5: copies of I1, B3, B5 and B10-01 compute without validation errors (B3 and B5 from their declared fixtures while those are in use); B3 shows its gateway-throughput failure; the clean-database sample test passes (ONB-FR-02, ONB-FR-04).
3. Once the sizer exists, CI regenerates the B3–B6 seeds and fails if they are stale or fail full validation (ONB-FR-04).
4. A new user reaches a verified I1 template result in under 60 seconds (ONB-FR-05, ONB-FR-06).
5. The welcome step shows once; Skip works; the invitation link copies and opens the invitation page in another browser (ONB-FR-08).
6. The tour finishes in under 90 seconds on the I1 template with a clean console; a missing anchor skips its step; Esc dismisses the tour and the dismissal persists; the whole tour works with the keyboard alone and with reduced motion (ONB-FR-09).
7. State is per user and per workspace; a guest session reads a fixed judge state and writes nothing; repeating an event does not change its timestamp; the checklist on the preview environment reflects real actions within one request (ONB-FR-11).
8. Every checklist item completes on the I1 template path without a page reload (ONB-FR-12).
9. A judge session reaches the first demo beat in one click (ONB-FR-13).
10. The journey test passes on the preview environment and its time is in the evaluation report; three hallway tests with people new to the product are recorded with their times (ONB-FR-14, ONB-FR-15).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | `GET /api/me`, workspace rename (`PATCH /api/workspaces/:id`), invitations ([IAM-05](./06-accounts-workspaces-and-access.md#iam-05)) | CONTRACTS §11.2 | `core/domain/fixtures/api/me.*.json` from [IAM-01](./06-accounts-workspaces-and-access.md#iam-01); the welcome step is skipped for guest sessions |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Project creation from a template (`POST /api/projects {name, sample}`, [EDT-08](./04-canvas-editor-and-projects.md#edt-08)); the project list | CONTRACTS §5.4 | `sample: "I1"` only |
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | "Describe it" ([AIA-09](./11-ai-draft-and-advisor.md#aia-09)) | CONTRACTS §5.8 | The fixture draft |
| Uses | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | `pnpm samples:build` and the as-built documents ([knowledge artefacts](./10-knowledge-and-policy-checks.md#knowledge-artefacts)) | — | Hand-written seed JSON |
| Uses | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `sizeAll` ([SCN-01](./12-scenarios-and-optimisation.md#scn-01)) for the sized seeds | CONTRACTS §3.5, §8 | Declared seed fixtures (`seed/*.fixture.json`) |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | The replay picker ([JOB-08](./08-jobs-events-and-tracing.md#job-08)) | — | — |
| Uses | Editor, engine, scenarios, jobs, identity | Events: first node, first verified result, first scenario set, first AI job, first invitation, first export | CONTRACTS §11.5 | Fixture events in the checklist tests |
| Used by | Every new user and judge | Start screen, welcome step, tour, checklist, judge quick start | [First-run journey](#first-run-journey) | — |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | The seeded samples for "Load a sample" ([EDT-08](./04-canvas-editor-and-projects.md#edt-08)) | CONTRACTS §5.4 | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | The T-27 measurement | INTEGRATION-AND-TESTING T-27 | — |
| Used by | The web app | `GET /api/templates`; `GET` and `PATCH /api/me/onboarding` | CONTRACTS §11.2, §11.5 | — |

## 2. Design

The design authority is D-33 in [ARCHITECTURE §1.3](../../ARCHITECTURE.md#13-decision-register), [ARCHITECTURE §6.15](../../ARCHITECTURE.md#615-onboarding-and-presence) and [CONTRACTS §11.5](../CONTRACTS.md#115-onboarding-types).

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Template | A seeded sample project (`is_template = true`, no workspace) that a user copies into their own workspace; it is never edited in place |
| Declared fixture | A seed built from the reference description with catalog-default sizes, used and labelled until the sizer can produce the as-built seed |
| Sized seed | An as-built seed produced by `pnpm samples:build` with `sizeAll`, including synthetic sink limits |
| Welcome step | The first-sign-in screen that names the workspace and offers an invitation link |
| Coach mark | A non-modal popover in the tour, anchored to one `data-tour` element |
| Tour anchor | A `data-tour="…"` attribute that marks where a tour step points |
| Checklist | The getting-started panel whose items complete from real events |
| Guest session | An access-code session (for example a judge); it reads a fixed onboarding state and writes nothing |
| Judge quick start | The panel that opens the Judges workspace and walks the demo script |
| T-27 | The soft threshold for time from sign-up to the first verified result |

<a id="first-run-journey"></a>
### 2.2 Design: the first-run journey

| Step | What the user sees | Done when |
|---|---|---|
| 1. Arrive | An invitation link or the sign-up page ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md)); judges enter their code and land in the Judges workspace | Signed in |
| 2. Welcome | First sign-in only: name the workspace (prefilled "<first name>'s workspace") and, optionally, copy an invitation link for teammates. Skippable | Named, or skipped |
| 3. Start | "Create your first architecture": templates (I1 web app, flash-sale checkout, booking marketplace, data pipeline, SaaS multitenancy, B10-01 sizing), Describe it (AI draft), Import JSON, Blank canvas. Returning users see their projects first | A project opens |
| 4. Tour | Five steps on the first project: palette → connect, with sync and async edges → workload bar → results and Explain this number → scenarios and the Advisor; a sixth, on presence, once the workspace has a second member. Skippable, and restartable from Help (`?`) | Finished or dismissed |
| 5. Checklist | Add a component · connect two components · set the workload · see a verified result · run a surge · ask the Advisor · invite a teammate · export | All done, or dismissed |

**Principles.**

- **Never block.** Coach marks are non-modal popovers built on Radix (already a dependency, so no tour library is added). Esc closes them and focus returns where it was. Reduced motion is respected, and every step works with the keyboard and a screen reader.
- **One action per step**, always with "Skip tour".
- **Real data, not a demo mode.** A template is an ordinary project copied into the workspace and verified by the engine; nothing is faked for the tour.
- **Measure without third-party analytics.** Onboarding timestamps (signed up, first project, first verified result, first scenario, first AI job, first invitation) are stored with the user's progress. T-27 is read from them and from the journey test.
- **Judges.** The Judges workspace opens on a quick-start panel that follows the demo script (about 2 minutes 45 seconds, [ARCHITECTURE §15.1](../../ARCHITECTURE.md#151-demo-script-about-2-minutes-45-seconds-cached-replay)): open the pre-loaded demo project, run 3×, replay the decision report and replay the Architect. Guest sessions keep no onboarding state.

### 2.3 Tour anchors

| Anchor | Tour step | Added by |
|---|---|---|
| `data-tour="palette"` | 1 · Palette | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md#edt-04) |
| `data-tour="canvas"` | 2 · Connect, with sync and async edges | [04](./04-canvas-editor-and-projects.md#edt-03) |
| `data-tour="workload-bar"` | 3 · Workload bar | [04](./04-canvas-editor-and-projects.md#edt-06) |
| `data-tour="results"` | 4 · Results and Explain this number | [05 Results and explanations](./05-results-and-explanations.md#res-03) |
| `data-tour="scenario-bar"`, `data-tour="advisor"` | 5 · Scenarios and the Advisor | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md), [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) |
| `data-tour="presence"` | 6 · Presence (only with a second member) | [16 Real-time collaboration](./16-real-time-collaboration.md) |

Each owning module adds its one attribute in its own slice. A missing anchor skips its step, so the tour never blocks another module.

### 2.4 Data owned

**Types** (CONTRACTS §11.5):

```ts
type StepId = 'add_component' | 'connect' | 'set_workload' | 'verified_result' | 'run_surge' | 'ask_advisor' | 'invite' | 'export';
type OnboardingState = {
  tour: 'not_started' | 'in_progress' | 'completed' | 'dismissed'; tourStep: number;
  steps: Record<StepId, string | null>;          // ISO time of completion, set once
  welcomedAt: string | null; checklistDismissedAt: string | null };
type TemplateSummary = { id: 'I1' | 'B3' | 'B4' | 'B5' | 'B6' | 'B10-01'; name: string; purpose: string; tags: string[];
                         componentCount: number; workloadHeadline: string };
```

**Table** (`database/src/schema/onboarding.ts`; moves into the CONTRACTS §9 DDL with its migration):

```sql
CREATE TABLE onboarding_progress (
  user_id text NOT NULL REFERENCES users(id), workspace_id text NOT NULL REFERENCES workspaces(id), state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, workspace_id));
```

**Templates** are seeded rows in `projects` with `is_template = true` and `workspace_id` null (CONTRACTS §11.4). Row-level security lets every workspace read them and keeps them read-only; "Use template" creates an ordinary project in the active workspace.

**Fixtures:** `core/domain/fixtures/api/onboarding.new.json`, `onboarding.done.json` and `templates.list.json`.

### 2.5 Routes

| Route | Body → response | Who | Slice |
|---|---|---|---|
| `GET /api/templates` | → `{ templates: TemplateSummary[] }` | Any session | [ONB-02](#onb-02) |
| `GET /api/me/onboarding` | → `OnboardingState` for the active workspace | Any session; a guest reads a fixed state | [ONB-07](#onb-07) |
| `PATCH /api/me/onboarding` | `{ tour?, tourStep?, completeStep?, welcomed?, dismissChecklist? }` → `OnboardingState` | Signed-in users; a guest write → `403 E_FORBIDDEN_ROLE` | [ONB-07](#onb-07) |
| `POST /api/projects {name, sample}` | Copies a template into the active workspace | Served by [04](./04-canvas-editor-and-projects.md#edt-08) | [ONB-02](#onb-02) enables the samples |

**Server-side completion.** Where the server sees the event, it completes the step itself: the first verified result (in the save transaction), the first scenario set, the first AI job and the first invitation. Timestamps are set once and never move.

### 2.6 Seeds

- `pnpm samples:build` ([knowledge artefacts](./10-knowledge-and-policy-checks.md#knowledge-artefacts)) produces as-built documents, with failed checks where sizing finds nothing. A start-up seed step upserts them.
- **Until the sizer exists,** the B3–B6 seeds are **declared fixtures**: the reference description with catalog-default sizes, committed as `seed/*.fixture.json` and labelled as fixtures in the sample menu.
- **Once `sizeAll` exists** ([SCN-01](./12-scenarios-and-optimisation.md#scn-01)), the as-built B3–B6 seeds, with their synthetic sink limits, replace the declared fixtures. From then on CI regenerates them and fails if they are stale or fail full validation.

### 2.7 Code layout

```text
frontend/src/features/onboarding/   start screen (moves from app/StartPage.tsx), samples/SampleMenu.tsx ("Load a sample"),
                                    template gallery, welcome step, tour, checklist, judge quick start, empty states
backend/src/modules/onboarding/     onboarding state, server-side completion, templates and samples
database/seed/                      seeded sample documents
database/src/schema/onboarding.ts   onboarding_progress
```

## 3. Implementation plan

### 3.1 How to work in this module

- **Build every screen against fixtures:** `core/domain/fixtures/api/onboarding.*.json`, `templates.list.json` (from [ONB-01](#onb-01)) and `me.*.json` (from [IAM-01](./06-accounts-workspaces-and-access.md#iam-01)).
- **Target stable `data-tour` anchors.** A missing anchor skips its step instead of failing, so the tour never blocks another module.
- **Complete checklist items from events the other modules already produce, never by polling.**
- **Never fake data for the tour.** Templates are real projects verified by the engine.
- **Contract changes** (types, fixtures, CONTRACTS) go in a contract pull request: `core/domain`, fixtures and CONTRACTS.md only.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Start from a template** | A new user can pick a real template and reach a verified result | [ONB-01](#onb-01), [ONB-02](#onb-02), [ONB-04](#onb-04) | A new user reaches a verified I1 template result in under 60 seconds |
| **2 · Guided first run** | The welcome step, tour and checklist guide the user through the four pillars | [ONB-05](#onb-05), [ONB-06](#onb-06), [ONB-07](#onb-07), [ONB-08](#onb-08) | Every checklist item completes on the I1 template path without a reload; the tour finishes in under 90 s |
| **3 · Ready for judges and measured** | Seeds are sized, judges have a one-click start, and T-27 is measured | [ONB-03](#onb-03), [ONB-09](#onb-09), [ONB-10](#onb-10) | A judge reaches the first demo beat in one click; the journey time is in the evaluation report |
| **4 · Polish (if time allows)** | Extra guidance after the first run | [ONB-11](#onb-11) | Tips, template tours and "What's new" appear as specified |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [ONB-01](#onb-01) | Contracts: onboarding state and templates | 1 | ONB-FR-01 |
| [ONB-02](#onb-02) | Seeded samples | 1 | ONB-FR-02, ONB-FR-03, ONB-FR-04 (declared fixtures) |
| [ONB-03](#onb-03) | Sized seeds | 3 | ONB-FR-04 |
| [ONB-04](#onb-04) | Start screen and template gallery | 1 | ONB-FR-05, ONB-FR-06, ONB-FR-07 |
| [ONB-05](#onb-05) | Welcome and workspace set-up | 2 | ONB-FR-08 |
| [ONB-06](#onb-06) | Guided tour | 2 | ONB-FR-09, ONB-FR-10 |
| [ONB-07](#onb-07) | Onboarding progress API | 2 | ONB-FR-11, ONB-FR-14 |
| [ONB-08](#onb-08) | Getting-started checklist | 2 | ONB-FR-12 |
| [ONB-09](#onb-09) | Judge quick start | 3 | ONB-FR-13 |
| [ONB-10](#onb-10) | Journey test and time to first result | 3 | ONB-FR-14, ONB-FR-15 |
| [ONB-11](#onb-11) | Contextual tips, template tours and "What's new" | 4 | ONB-FR-16 |

### 3.4 Slices

<a id="onb-01"></a>
#### ONB-01 · Contracts: onboarding state and templates

*Increment 1 · implements ONB-FR-01*

- **Goal.** Every onboarding screen can be built from committed types and fixtures alone.
- **Needs.** Nothing.
- **Build.** A contract pull request (`core/domain`, fixtures and CONTRACTS.md only):
  - `OnboardingState` (`tour: 'not_started' | 'in_progress' | 'completed' | 'dismissed'`, `tourStep`, `steps: Record<StepId, string | null>` with ISO timestamps, `welcomedAt`, `checklistDismissedAt`);
  - the `StepId` union;
  - `TemplateSummary` (`id`, `name`, `purpose`, `tags`, `componentCount`, `workloadHeadline`), as in [CONTRACTS §11.5](../CONTRACTS.md#115-onboarding-types);
  - fixtures `core/domain/fixtures/api/onboarding.new.json`, `onboarding.done.json` and `templates.list.json`.
- **Tests.** The fixtures parse in contract check 1.
- **Done when.** The fixtures parse, and [ONB-04](#onb-04) to [ONB-09](#onb-09) can be built from them alone.

<a id="onb-02"></a>
#### ONB-02 · Seeded samples

*Increment 1 · implements ONB-FR-02, ONB-FR-03, ONB-FR-04 (declared fixtures)*

- **Goal.** The six samples exist in every database and can be copied into a workspace.
- **Needs.** [ONB-01](#onb-01); `pnpm samples:build` ([knowledge artefacts](./10-knowledge-and-policy-checks.md#knowledge-artefacts)); `POST /api/projects` ([EDT-08](./04-canvas-editor-and-projects.md#edt-08)). The rest of the same work is in [SCN-02](./12-scenarios-and-optimisation.md#scn-02) and [KNW-04](./10-knowledge-and-policy-checks.md#knw-04).
- **Build.**
  - Run `pnpm samples:build` (as-built documents, with failed checks where sizing finds nothing) and add the start-up seed upsert into `database/seed/`.
  - Enable `sample` for I1, B3, B4, B5, B6 and B10-01 in `POST /api/projects`.
  - Serve `GET /api/templates` from the seeded rows (CONTRACTS §11.2).
  - Until the sizer exists, the B3–B6 seeds are the **declared fixtures** ([Seeds](#26-seeds)), labelled as such in the menu; [ONB-03](#onb-03) replaces them.
- **Tests.**
  - Integration checkpoint S3.5: copies of I1, B3, B5 and B10-01 compute without validation errors (B3 and B5 from their declared fixtures); B3 shows its gateway-throughput failure.
  - The clean-database sample test ([knowledge artefacts](./10-knowledge-and-policy-checks.md#knowledge-artefacts)) passes.
- **Done when.** Both tests pass.

<a id="onb-03"></a>
#### ONB-03 · Sized seeds

*Increment 3 · implements ONB-FR-04*

- **Goal.** The B3–B6 templates are real as-built designs, kept current by CI.
- **Needs.** [ONB-02](#onb-02); `sizeAll` ([SCN-01](./12-scenarios-and-optimisation.md#scn-01)). The rest of the same work is in [JOB-05](./08-jobs-events-and-tracing.md#job-05), [SCN-09](./12-scenarios-and-optimisation.md#scn-09), [EDT-09](./04-canvas-editor-and-projects.md#edt-09) and [KNW-09](./10-knowledge-and-policy-checks.md#knw-09).
- **Build.** Run `pnpm samples:build` with the sizer and commit the as-built B3–B6 seeds with their synthetic sink limits ([knowledge artefacts](./10-knowledge-and-policy-checks.md#knowledge-artefacts)), replacing the declared fixtures. Remove the fixture label from the menu.
- **Rules.** From this slice on, CI regenerates the seeds and fails if they are stale or fail full validation.
- **Tests.** The S3.5 copies still compute without validation errors; B3 still shows its gateway-throughput failure; the CI staleness check fails on a hand-edited seed.
- **Done when.** The sized seeds are committed and the CI check is active.

<a id="onb-04"></a>
#### ONB-04 · Start screen and template gallery

*Increment 1 · implements ONB-FR-05, ONB-FR-06, ONB-FR-07*

- **Goal.** A new user starts from a template in one click; a returning user finds their projects first.
- **Needs.** [ONB-01](#onb-01) fixtures; [ONB-02](#onb-02) for live templates; the project list ([EDT-08](./04-canvas-editor-and-projects.md#edt-08)); Describe it ([AIA-09](./11-ai-draft-and-advisor.md#aia-09)); the import screen ([EDT-10](./04-canvas-editor-and-projects.md#edt-10)).
- **Build.**
  - **Baseline.** The start screen (`/`, moved from `app/StartPage.tsx`) lists your projects (Open, Rename) above "Describe it" (the start-screen draft sequence in [AIA-09](./11-ai-draft-and-advisor.md#aia-09)), "Load a sample" and "Blank canvas", plus an empty-canvas hint, the legend and the shortcut sheet (`?`).
  - **Template gallery.** Each card shows the name, a one-line purpose, the number of components and the workload headline ("1,000 RPS · 80% reads · $1,500"). "Use template" calls `POST /api/projects { name, sample }` in the active workspace and opens the copy.
  - **New workspace:** the start screen leads with the templates, then Describe it, Import JSON and Blank canvas. **Returning user:** their projects first (Open, Rename), then the same four entry points.
  - **Empty states** throughout the project: an empty canvas points to the palette and the templates; an empty history explains versions; an empty Advisor suggests three questions.
- **Tests.** Playwright: a new workspace sees templates first; a workspace with projects sees them first; "Use template" opens a copy in the active workspace.
- **Done when.** A new user reaches a verified I1 template result in under 60 seconds.

<a id="onb-05"></a>
#### ONB-05 · Welcome and workspace set-up

*Increment 2 · implements ONB-FR-08*

- **Goal.** A new owner names their workspace and can invite a teammate before starting.
- **Needs.** `GET /api/me` and workspace rename ([06](./06-accounts-workspaces-and-access.md#iam-04)); invitations ([IAM-05](./06-accounts-workspaces-and-access.md#iam-05)); [ONB-07](#onb-07) (or its fixtures).
- **Build.** On the first sign-in to a workspace the user owns, show the welcome step: rename the workspace (`PATCH /api/workspaces/:id`), optionally copy an invitation link ([IAM-05](./06-accounts-workspaces-and-access.md#iam-05)), or skip.
- **Rules.** The step records `welcomedAt` and never shows again. Guest sessions skip it.
- **Tests.** It shows once; Skip works; the invitation link copies and opens the invitation page in another browser.
- **Done when.** All three tests pass.

<a id="onb-06"></a>
#### ONB-06 · Guided tour

*Increment 2 · implements ONB-FR-09, ONB-FR-10*

- **Goal.** A short, skippable tour shows the four pillars on the user's first project.
- **Needs.** [ONB-07](#onb-07) (or its fixtures); the anchors in [Tour anchors](#23-tour-anchors).
- **Build.**
  - Five steps, plus the presence step when the workspace has a second member, as in the [design](#first-run-journey). Radix popovers anchored to the `data-tour` targets, with Next, Back and Skip.
  - Progress is stored through [ONB-07](#onb-07). "Restart tour" is added to the shortcut sheet (`?`).
- **Rules.** Non-modal; one action per step; Esc closes and returns focus; reduced motion respected.
- **Edge cases.** A missing anchor skips its step. The presence step appears only when its anchor exists ([16](./16-real-time-collaboration.md), core release).
- **Tests.** A missing anchor skips its step. Esc dismisses the tour and the dismissal persists. The whole tour works with the keyboard alone and with reduced motion.
- **Done when.** The tour finishes in under 90 seconds on the I1 template, with a clean console (inline styles are allowed by GD-18).

<a id="onb-07"></a>
#### ONB-07 · Onboarding progress API

*Increment 2 · implements ONB-FR-11, ONB-FR-14*

- **Goal.** Onboarding progress is stored per user and workspace, and steps the server can see complete themselves.
- **Needs.** [ONB-01](#onb-01); workspaces and memberships ([06](./06-accounts-workspaces-and-access.md#iam-04)).
- **Build.**
  - An `onboarding_progress` table, keyed by user and workspace ([Data owned](#24-data-owned)); the migration and the CONTRACTS §9 DDL change go in the same pull request.
  - `GET /api/me/onboarding` and `PATCH /api/me/onboarding` ([CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes)).
  - Server-side completion where the server sees the event: the first verified result (the save transaction), the first scenario set, the first AI job and the first invitation.
- **Rules.** Timestamps are set once and never move. A guest session reads a fixed judge state and a write returns `403 E_FORBIDDEN_ROLE`.
- **Tests.** State is per user and per workspace. A guest session reads a fixed judge state and writes nothing. Repeating an event does not change its timestamp.
- **Done when.** The checklist on the preview environment reflects real actions within one request.

<a id="onb-08"></a>
#### ONB-08 · Getting-started checklist

*Increment 2 · implements ONB-FR-12*

- **Goal.** A visible checklist that ticks itself as the user tries each pillar.
- **Needs.** [ONB-07](#onb-07) (or its fixtures); events from the editor, engine, scenarios, jobs and identity (CONTRACTS §11.5).
- **Build.** A collapsible panel in the left rail with a progress ring. Each item links to its action and completes from store or API events. It can be dismissed and reopened from Help.
- **Rules.** Items complete from events, never by polling.
- **Tests.** With fixture events, each of the eight items completes; dismissing persists `checklistDismissedAt`; reopening from Help shows the panel again.
- **Done when.** Every item completes on the I1 template path without a page reload.

<a id="onb-09"></a>
#### ONB-09 · Judge quick start

*Increment 3 · implements ONB-FR-13*

- **Goal.** A judge reaches the first demo beat in one click.
- **Needs.** The Judges workspace ([06](./06-accounts-workspaces-and-access.md)); the replay picker ([JOB-08](./08-jobs-events-and-tracing.md#job-08)); the pre-loaded demo project.
- **Build.** The Judges workspace opens on a quick-start panel that follows the demo script: open the pre-loaded demo project, run the 3× surge, replay the published decision report and replay the Architect, through the live replay picker.
- **Rules.** It sits beside the "Simulated AI" or "Live" label and never hides it. A guest session keeps no onboarding state.
- **Tests.** Playwright: a judge session opens on the quick-start panel; each beat opens its screen.
- **Done when.** A judge session reaches the first demo beat in one click.

<a id="onb-10"></a>
#### ONB-10 · Journey test and time to first result

*Increment 3 · implements ONB-FR-14, ONB-FR-15*

- **Goal.** The first-run journey is tested end to end and T-27 is measured.
- **Needs.** [ONB-04](#onb-04) to [ONB-08](#onb-08); sign-up ([06](./06-accounts-workspaces-and-access.md#iam-03)).
- **Build.** A Playwright journey in `tests/e2e/onboarding/` from sign-up through the welcome step, a template, the first verified result, the tour and the checklist. It reads the onboarding timestamps and reports T-27.
- **Tests.** The journey itself; three hallway tests with people new to the product, recorded with their times.
- **Done when.** The journey passes on the preview environment and its time is in the evaluation report.

<a id="onb-11"></a>
#### ONB-11 · Contextual tips, template tours and "What's new"

*Increment 4 · implements ONB-FR-16 · Should*

- **Goal.** Users keep learning after the first run.
- **Needs.** [ONB-06](#onb-06), [ONB-07](#onb-07).
- **Build.**
  - Contextual tips the first time a feature appears ("Breaks at", "Assumed" chips, policy checks).
  - A short tour per template that explains its design.
  - A "What's new" note after a release.
- **Rules.** Same principles as the tour: non-modal, skippable, accessible.
- **Done when.** Each tip shows once, each template has its tour, and the "What's new" note shows once per release.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built early: the welcome tours.** Templates, the welcome step, the checklist and the judge quick start are **not built**. The tour engine is `frontend/src/shared/tour` (no library, no Radix popover); steps are in `features/projects/tour.ts` and `features/editor/tour.ts`, and state is stored per account through `PATCH /api/me/onboarding` (CONTRACTS §5.1).

| # | Deviation | Why |
|---|---|---|
| D1 | **Two tours instead of one five-step tour.** A home tour on `/` (6 steps: welcome, new project, sample, My projects, Shared with me, account menu) and an editor tour on the first project opened (9 steps for owners and editors, 5 for viewers). Each runs once per account; **Take the tour** in the account menu replays it. | Covers the start screen and the editor without a template |
| D2 | **Coach marks.** A spotlight with a small card anchored to `data-tour` targets; a step whose target is hidden (a closed drawer on a narrow screen) is skipped. Esc skips the tour, → moves on, and reduced motion is respected. The page scrolls each target into view and back to where it was when the tour ends; the card stays inside the viewport from 390 px wide to 1920 px. | Fewer moving parts than a popover per step |

## 4. Testing

- **Owns T-27 (soft):** time from sign-up to the first verified result, median under 3 minutes in three hallway tests and under 60 s on the scripted template path, reported from the onboarding timestamps ([ONB-10](#onb-10)).
- **Journey test** (`tests/e2e/onboarding/`, Playwright): sign-up → welcome → template → verified result → tour → checklist.
- **Tour accessibility:** keyboard only, screen reader, reduced motion.
- **Progress API** (`backend/test/onboarding/`, Vitest): per user and workspace; idempotent timestamps; a guest session never writes onboarding state.
- **Contract check 1** on the onboarding and template fixtures.
- **Seeds:** integration checkpoint S3.5 and the clean-database sample test; the CI staleness check after [ONB-03](#onb-03).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Security | A guest write returns `403 E_FORBIDDEN_ROLE`; progress rows are keyed by user and workspace; templates are read-only to every workspace | [ONB-07](#onb-07), [Data owned](#24-data-owned) |
| Privacy | No third-party analytics; timestamps stay with the user's own progress | [First-run journey](#first-run-journey) |
| Reliability | A missing tour anchor skips its step; the tour never blocks another module | [ONB-06](#onb-06) |
| Data safety | Timestamps are set once and never move; templates are copies, never edited in place | [ONB-07](#onb-07), [ONB-04](#onb-04) |
| Accessibility | Non-modal coach marks; keyboard, screen reader and reduced motion; Esc returns focus | [ONB-06](#onb-06) |
| Honesty | Templates are real, engine-verified projects; declared fixtures are labelled; the judge panel never hides the AI origin label | [ONB-02](#onb-02), [ONB-09](#onb-09) |
| Freshness | CI fails on stale or invalid seeds | [ONB-03](#onb-03) |
| Observability | T-27 is measured from stored timestamps and reported in the evaluation report | [ONB-10](#onb-10) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, an update to the slice above (and to CONTRACTS where noted).

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Resolved: presence step is Must.** ARCHITECTURE D-32 and the 2026-12-21 scope decision keep real-time collaboration in the core release, so ONB-FR-10 is Must. Kept here only so existing links resolve. | — | — |
| **P-2** | **Record "first project" and "signed up" timestamps explicitly.** The principles list six measured moments (signed up, first project, first verified result, first scenario, first AI job, first invitation), but `OnboardingState` stores only the eight checklist `StepId`s plus `welcomedAt`. Add `signedUpAt` and `firstProjectAt` so T-27 is computed from the state alone. | T-27 needs the sign-up time; today it must be joined from the user record. | Small; a contract change (CONTRACTS §11.5) |
| **P-3** | **"Start from your requirement" entry.** Add a fifth start-screen entry that opens the requirements checklist ([14 Requirements and design review](./14-requirements-and-design-review.md)) before drafting. | Shows judges the decision-intelligence pillar from the first screen. | Small, extended release |
| **P-4** | **Template badges with verified numbers.** Show each template's verified monthly cost, slowest-path latency and verdict on its card, read from the template's stored canonical run (for example I1: $3,341.34 and 40.45 ms), instead of the hand-written workload headline's budget. | Every number on screen then comes from the engine, matching the brief's mandate. | Small: a `TemplateSummary` field (contract change) |
