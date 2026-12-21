# 14 · Onboarding (ONB)

> **Module guide** · owner **E2**; **E4** builds the progress API and the seeded templates · area: Workspace · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> A new user gets from an invitation or the sign-up page to a verified result on their own diagram in under three minutes, understands the four pillars without reading any documentation, and invites a teammate. Judges land on a ready demo, without signing up.

## 1. Scope

| | |
|---|---|
| **Owns** | The welcome and workspace set-up step, the start screen and template gallery (the seeded samples as templates), the guided tour, the getting-started checklist and its progress API, empty states and the help entry points, the judge quick start, the onboarding journey test and the time-to-first-result measurement |
| **Paths** | `frontend/src/features/onboarding/**` (start screen, samples menu, welcome, tour, checklist, judge quick start; `app/StartPage.tsx` moves here), `backend/src/modules/onboarding/**` (onboarding state, samples), `database/seed/`, `database/src/schema/onboarding.ts` |
| **Not here** | Sign-in, sign-up and invitations ([Identity](./07-identity.md)); the canvas and project menu ([Editor](./04-editor.md)); "Describe it" drafting ([AI assistant](./10-ai-assistant.md)) |
| **Design authority** | D-33 in [A§1.3](../../ARCHITECTURE.md#13-decision-register), [A§6.15](../../ARCHITECTURE.md#615-onboarding-and-presence); [CONTRACTS §11.5](../CONTRACTS.md#115-onboarding-types) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `GET /api/templates`; `GET` and `PATCH /api/me/onboarding` | CONTRACTS §11.2, §11.5 | The web app |
| The start screen (`/`), welcome step, tour, checklist and judge quick start | [design](#first-run-journey) | Every new user and judge |
| Tour anchors: `data-tour="palette"`, `canvas`, `workload-bar`, `results`, `scenario-bar`, `advisor`, `presence` | [design](#first-run-journey) | Added by each owning module in its own slice, one attribute each |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `GET /api/me`, workspace rename, invitations | [Identity](./07-identity.md) | CONTRACTS §11.2 | `core/domain/fixtures/api/me.*.json`; the welcome step is skipped for guest sessions |
| Project creation from a template | [Editor](./04-editor.md) | CONTRACTS §5.4 | Landed on the Day 1 line (`sample: "I1"`) |
| "Describe it" | [AI assistant](./10-ai-assistant.md) | CONTRACTS §5.8 | The fixture draft |
| Events: first node, first verified result, first scenario set, first AI job, first invitation, first export | Editor, Engine, Scenarios, Jobs, Identity | CONTRACTS §11.5 | Fixture events in the checklist tests |

## 3. Working independently

- Every screen is built against `core/domain/fixtures/api/onboarding.*.json`, `templates.list.json` and `me.*.json` from [ONB-01](#onb-01) and [IAM-01](./07-identity.md#iam-01).
- The tour targets stable `data-tour` anchors; a missing anchor skips its step instead of failing, so the tour never blocks another module.
- Checklist items complete from events the other modules already produce, never by polling.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [ONB-01](#onb-01) | Contracts: onboarding state and templates | E2 | 0.5 h | D2 | planned | — |
| [ONB-02](#onb-02) | Seeded samples | E4 | 0.5 h | D3 | planned | part of E4-D3-04 |
| [ONB-03](#onb-03) | Sized seeds | E4 | 0.25 h | D4 | planned | part of E4-D4-03 |
| [ONB-04](#onb-04) | Start screen and template gallery | E2 | 1.5 h | D3 | planned | — |
| [ONB-05](#onb-05) | Welcome and workspace set-up | E2 | 1 h | D4 | planned | — |
| [ONB-06](#onb-06) | Guided tour | E2 | 2 h | D4 | planned | — |
| [ONB-07](#onb-07) | Onboarding progress API | E4 | 0.75 h | D4 | planned | — |
| [ONB-08](#onb-08) | Getting-started checklist | E2 | 0.75 h | D4 | planned | — |
| [ONB-09](#onb-09) | Judge quick start | E2 | 0.5 h | D5 12:30 | planned | — |
| [ONB-10](#onb-10) | Journey test and time to first result | E2 | 0.5 h | D5 12:30 | planned | — |
| [ONB-11](#onb-11) | Contextual tips, template tours and "What's new" | E2 | 2 h | — | P1 | — |

## 5. Tests and thresholds

- **Owns:** T-27 (new, soft): time from sign-up to the first verified result, median under 3 minutes in three hallway tests and under 60 s on the scripted template path, reported from the onboarding timestamps.
- The journey test ([ONB-10](#onb-10)); tour accessibility (keyboard only, screen reader, reduced motion); a guest session never writes onboarding state.

## 6. Reference

<a id="first-run-journey"></a>
### Design: the first-run journey

| Step | What the user sees | Done when |
|---|---|---|
| 1. Arrive | An invitation link or the sign-up page ([Identity](./07-identity.md)); judges enter their code and land in the Judges workspace | Signed in |
| 2. Welcome | First sign-in only: name the workspace (prefilled "<first name>'s workspace") and, optionally, copy an invitation link for teammates. Skippable | Named, or skipped |
| 3. Start | "Create your first architecture": templates (I1 web app, flash-sale checkout, booking marketplace, data pipeline, SaaS multitenancy, B10-01 sizing), Describe it (AI draft), Import JSON, Blank canvas. Returning users see their projects first | A project opens |
| 4. Tour | Five steps on the first project: palette → connect, with sync and async edges → workload bar → results and Explain this number → scenarios and the Advisor; a sixth, on presence, once the workspace has a second member. Skippable, and restartable from Help (`?`) | Finished or dismissed |
| 5. Checklist | Add a component · connect two components · set the workload · see a verified result · run a surge · ask the Advisor · invite a teammate · export | All done, or dismissed |

**Principles.**

- **Never block.** Coach marks are non-modal popovers built on Radix (already a dependency, so no tour library is added). Esc closes them and focus returns where it was. Reduced motion is respected, and every step works with the keyboard and a screen reader.
- **One action per step**, always with "Skip tour".
- **Real data, not a demo mode.** A template is an ordinary project copied into the workspace and verified by the engine; nothing is faked for the tour.
- **Measure without third-party analytics.** Onboarding timestamps (signed up, first project, first verified result, first scenario, first AI job, first invitation) are stored with the user's progress. T-27 is read from them and from the journey test.
- **Judges.** The Judges workspace opens on a quick-start panel that follows the 2:45 demo script: open the pre-loaded demo project, run 3×, replay the decision report and replay the Architect. Guest sessions keep no onboarding state.

## 7. Slice specifications

<a id="onb-01"></a>
### ONB-01 · Contracts: onboarding state and templates (0.5 h)

*New in the module-wise plan · assignee E2 · due D2*

A contract PR: `core/domain`, fixtures and CONTRACTS.md only.

- **What.** `OnboardingState` (`tour: 'not_started' | 'in_progress' | 'completed' | 'dismissed'`, `steps: Record<StepId, string | null>` with ISO timestamps, `welcomedAt`, `checklistDismissedAt`), the `StepId` union and `TemplateSummary` (`id`, `name`, `purpose`, `tags`, `componentCount`, `workloadHeadline`), as in [CONTRACTS §11.5](../CONTRACTS.md#115-onboarding-types). Fixtures `core/domain/fixtures/api/onboarding.new.json`, `onboarding.done.json` and `templates.list.json`.
- **Acceptance.** The fixtures parse in contract check 1, and [ONB-04](#onb-04) to [ONB-09](#onb-09) can be built from them alone.

<a id="onb-02"></a>
### ONB-02 · Seeded samples (0.5 h)

*Split from E4-D3-04 (the rest: [SCN-02](./11-scenarios.md#scn-02), [KNW-04](./06-knowledge.md#knw-04)) · assignee E4 · due D3*

- **Samples.** `pnpm samples:build` ([Knowledge: knowledge artefacts](./06-knowledge.md#knowledge-artefacts), as-built documents with failed checks where sizing finds nothing) and the startup seed upsert. Enable `sample` for I1, B3, B4, B5, B6 and B10-01 in `POST /api/projects`. Today the B.3–B.6 seeds are the **declared fixtures** of §4.1 (labelled in the menu); the sized seeds replace them on D4.
- **Acceptance.**
  - C3.5: copies of I1, B.3, B.5 and B10-01 compute without validation errors (B.3 and B.5 from their declared fixtures); B.3 shows its gateway-throughput failure.
  - The clean-database sample test ([Knowledge: knowledge artefacts](./06-knowledge.md#knowledge-artefacts)) passes.

<a id="onb-03"></a>
### ONB-03 · Sized seeds (0.25 h)

*Split from E4-D4-03 (the rest: [JOB-05](./08-jobs.md#job-05), [SCN-09](./11-scenarios.md#scn-09), [EDT-09](./04-editor.md#edt-09), [KNW-09](./06-knowledge.md#knw-09)) · assignee E4 · due D4*

- **Sized seeds.** E1's `sizeAll` merged at D3 18:00: run `pnpm samples:build` and commit the as-built B.3–B.6 seeds with their synthetic sink limits ([Knowledge: knowledge artefacts](./06-knowledge.md#knowledge-artefacts)), replacing the declared fixtures. From today CI regenerates them and fails if they are stale or fail full validation.

<a id="onb-04"></a>
### ONB-04 · Start screen and template gallery (1.5 h)

*New in the module-wise plan · assignee E2 · due D3*

**Baseline, carried over from the Day 1 plan:**

- **Onboarding.** The start screen (`/`) lists your projects (Open, Rename; the D3 list) above "Describe it" (the start-screen draft sequence in [AIA-09](./10-ai-assistant.md#e2-d3-05)), "Load a sample" (the D3 menu) and "Blank canvas", plus an empty-canvas hint, the legend and the shortcut sheet (`?`).

**Now:**

- **Template gallery.** Each card shows the name, a one-line purpose, the number of components and the workload headline ("1,000 RPS · 80% reads · $1,500"). "Use template" calls `POST /api/projects { name, sample }` in the active workspace and opens the copy.
- **New workspace:** the start screen leads with the templates, then Describe it, Import JSON and Blank canvas. **Returning user:** their projects first (Open, Rename), then the same four entry points.
- Empty states throughout the project: an empty canvas points to the palette and the templates; an empty history explains versions; an empty Advisor suggests three questions.
- **Acceptance.** A new user reaches a verified I1 template result in under 60 seconds.

<a id="onb-05"></a>
### ONB-05 · Welcome and workspace set-up (1 h)

*New in the module-wise plan · assignee E2 · due D4*

- **What.** On the first sign-in to a workspace the user owns, show the welcome step: rename the workspace (`PATCH /api/workspaces/:id`), optionally copy an invitation link ([IAM-05](./07-identity.md#iam-05)), or skip. The step records `welcomedAt` and never shows again; guest sessions skip it.
- **Acceptance.** It shows once; Skip works; the invitation link copies and opens the invitation page in another browser.

<a id="onb-06"></a>
### ONB-06 · Guided tour (2 h)

*New in the module-wise plan · assignee E2 · due D4*

- **What.**
  - Five steps, plus the presence step when the workspace has a second member, as in the [design](#first-run-journey). Radix popovers anchored to the `data-tour` targets, with Next, Back and Skip.
  - Progress is stored through [ONB-07](#onb-07). "Restart tour" is added to the shortcut sheet (`?`).
- **Tests.** A missing anchor skips its step. Esc dismisses the tour and the dismissal persists. The whole tour works with the keyboard alone and with reduced motion.
- **Acceptance.** The tour finishes in under 90 seconds on the I1 template, with a clean console (inline styles are allowed by [GD-18]).

<a id="onb-07"></a>
### ONB-07 · Onboarding progress API (0.75 h)

*New in the module-wise plan · assignee E4 · due D4*

- **What.**
  - An `onboarding_progress` table, keyed by user and workspace (migration and CONTRACTS §9 DDL in this PR).
  - `GET /api/me/onboarding` and `PATCH /api/me/onboarding` ([CONTRACTS §11.2](../CONTRACTS.md#112-planned-routes)).
  - Server-side completion where the server sees the event: the first verified result (the save transaction), the first scenario set, the first AI job and the first invitation. Timestamps are set once and never move.
- **Tests.** State is per user and per workspace. A guest session reads a fixed judge state and writes nothing. Repeating an event does not change its timestamp.
- **Acceptance.** The checklist on the preview reflects real actions within one request.

<a id="onb-08"></a>
### ONB-08 · Getting-started checklist (0.75 h)

*New in the module-wise plan · assignee E2 · due D4*

- **What.** A collapsible panel in the left rail with a progress ring; each item links to its action and completes from store or API events; it can be dismissed and reopened from Help.
- **Acceptance.** Every item completes on the I1 template path without a page reload.

<a id="onb-09"></a>
### ONB-09 · Judge quick start (0.5 h)

*New in the module-wise plan · assignee E2 · due D5 12:30*

- **What.** The Judges workspace opens on a quick-start panel that follows the demo script: open the pre-loaded demo project, run the 3× surge, replay the published decision report and replay the Architect, through the live replay picker ([JOB-08](./08-jobs.md#job-08)). It sits beside the "Simulated AI" or "Live" label and never hides it.
- **Acceptance.** A judge session reaches the first demo beat in one click.

<a id="onb-10"></a>
### ONB-10 · Journey test and time to first result (0.5 h)

*New in the module-wise plan · assignee E2 · due D5 12:30*

- **What.** A Playwright journey from sign-up through the welcome step, a template, the first verified result, the tour and the checklist. It reads the onboarding timestamps and reports T-27.
- **Acceptance.** The journey passes on the preview and its time is in the eval report. Three hallway tests with people new to the product are recorded with their times.

<a id="onb-11"></a>
### ONB-11 · Contextual tips, template tours and "What's new" (P1, about 2 h)

*New in the module-wise plan · assignee E2 · P1, not scheduled*

- Contextual tips the first time a feature appears (Breaks at, Assumed chips, policy checks).
- A short tour per template that explains its design.
- A "What's new" note after a release.
