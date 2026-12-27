# 04 · Canvas editor and projects (EDT)

> **In one line:** the drawing app. It covers the app shell, the canvas where you drag and connect components, the palette, the side panel that configures a component (the inspector), the workload bar (RPS, read share, payload, budget, latency), saving every change as a version you can go back to, undo, the project menu, and export and import (PNG, SVG, PDF, JSON).
>
> Area: Workspace · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The brief asks for a Figma-like canvas on which a user designs a backend system, sets its workload and compares changes. This module is that canvas and everything needed to keep a design safe: an in-browser store with undo, autosave into immutable versions, conflict-safe rebasing, a project menu, and export and import. Every user and every other web module works through it. It serves the UX score (**15%**: "canvas responsiveness, clear bottleneck cues, easy comparisons") and carries the brief's five workload controls.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| App shell, routes, shared UI components (`MoneyLink`, `HealthBadge`, `MetricChip`, `OriginLabel`) and the API client | Health colours, overlays, cost and latency panels, the run inspector ([05 Results and explanations](./05-results-and-explanations.md)) |
| The store and its edit cycle: edit → preview → autosave → acknowledge → rebase; flush; apply pins; leaving a project | The preview worker itself ([05](./05-results-and-explanations.md#res-01)); the numbers ([03 Calculation engine](./03-calculation-engine.md)) |
| Canvas, palette, inspector, workload bar and "Assumed" chips | Catalog data and prices ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)) |
| Verdict banner, status bar, three save states, autosave, history and restore | Scenario and compare screens ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| Server routes for versions, head moves, diff, explicit engine runs, apply and the confirmed requirement | Job queue, event streams and traces ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Project menu (create, open, rename, switch, load a sample) and the paginated project list | The full start screen, template gallery and first-run guidance ([15 Onboarding and templates](./15-onboarding-and-templates.md)); the seeded samples ([ONB-02](./15-onboarding-and-templates.md#onb-02)) |
| `POST /api/import`, the import screen, and PNG, SVG, PDF and JSON exports | AI panels ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| The "Simulated AI" banner | Sign-in, sign-up and workspaces, including `/signin`, which replaces this module's `/login` ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md#iam-07)); a core subset is already built ([D13](#build-status)) |
| | Live co-editing and presence ([16 Real-time collaboration](./16-real-time-collaboration.md)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| EDT-FR-01 | Provide a web app shell with the routes `/`, `/login`, `/p/:projectId`, `/p/:projectId/runs/:runId?pointer=…`, `/p/:projectId/trace/:traceId` and `/reference`, composed from each feature's `index.ts` | Must | ARCHITECTURE §6.14 |
| EDT-FR-02 | Sign a user in with an access code through `POST /api/session`, read `GET /api/meta` on start, and redirect to `/login` when there is no session | Must | ARCHITECTURE §6.1; CONTRACTS §5 |
| EDT-FR-03 | Map every non-2xx response to `ApiError {status, code, message, details, nodeId, edgeId, requestId, retryAfterSec}` | Must | CONTRACTS §4 |
| EDT-FR-04 | Show a persistent "Simulated AI" banner on every page when `aiMode === 'simulated'`, and show `appEnv` and versions in the footer | Must | Brief (honest AI); ARCHITECTURE §6.1 |
| EDT-FR-05 | Hold the diagram as ID-keyed maps and record every change as Immer patches with entity-ID paths, each stamped with a `clientRev` | Must | ARCHITECTURE §6.11 |
| EDT-FR-06 | Offer undo and redo with exactly one step per user action (drag, committed value, multi-select delete) | Must | ARCHITECTURE §6.11 |
| EDT-FR-07 | Treat an applied AI result as one server step whose undo and redo move the head through `PUT /api/projects/:id/head` | Must | ARCHITECTURE §7.3 |
| EDT-FR-08 | Provide keyboard shortcuts: ⌘Z / ⇧⌘Z, Delete, ⌘D, `S` / `A`, `L`, `F`, `?` | Must | ARCHITECTURE §6.14 |
| EDT-FR-09 | Let a user place, connect (sync or async) and delete components on a React Flow canvas, with inferred edge defaults and slug edge IDs from `edgeId()` | Must | Brief (canvas); ARCHITECTURE §6.3 |
| EDT-FR-10 | Never block editing on validation: a disallowed pair or mode still connects and shows `E_EDGE_PAIR` | Must | ARCHITECTURE §6.2 |
| EDT-FR-11 | Show a catalog-driven palette grouped by family and capability level, with search, starting price and price source; only selectable variants are draggable | Must | Brief (8 basic components, pricing links); ARCHITECTURE §5.2 |
| EDT-FR-12 | Generate the inspector forms for nodes and edges from each variant's JSON Schema, with inline validation | Must | ARCHITECTURE §6.4 |
| EDT-FR-13 | Keep the five brief workload controls always visible (RPS, read share, payload KB, monthly budget, max latency) and the other workload settings in an advanced popover | Must | Brief |
| EDT-FR-14 | Mark every value the user did not enter with an "Assumed" chip naming its source, and let the user confirm it with "Use as my value" | Must | ARCHITECTURE §6.5 |
| EDT-FR-15 | Show a verdict banner with one chip per check (RPS, budget, latency) for the selected regime | Must | Brief (FEASIBLE / INFEASIBLE) |
| EDT-FR-16 | Show a status bar with counts, monthly cost and three save states: Invalid, Unverified and Verified | Must | ARCHITECTURE §7.3 |
| EDT-FR-17 | Autosave after an idle delay, acknowledge by prefix (`clientRev`), and rebase pending edits by entity ID on `409 E_STALE_PARENT`, reporting conflicts with *Keep mine* and *Discard mine* | Must | ARCHITECTURE §6.11, §7.3 |
| EDT-FR-18 | Attach buffered preview evaluations (`previewSpans`) to each save and clear them only after the `201` | Must | CONTRACTS §5.5 (see [P-1](#proposals-for-review)) |
| EDT-FR-19 | Flush pending edits before any server-side work and disable those actions while a flush cannot complete | Must | ARCHITECTURE §7.6 |
| EDT-FR-20 | Pin every editor-started job and check drift (head, requirement revision, basis) again before Apply | Must | ARCHITECTURE §7.6; CONTRACTS §5.8 |
| EDT-FR-21 | Provide a history drawer that lists versions and restores one by moving the head | Must | ARCHITECTURE §7.3 |
| EDT-FR-22 | Run one leave sequence (freeze, drain, leave or stay) before any navigation away from a project, warn on `beforeunload`, and ignore late responses | Must | ARCHITECTURE §6.11 |
| EDT-FR-23 | Provide a project menu to create, open, rename and switch projects and to load a seeded sample, plus a paginated project list at `/` | Must | ARCHITECTURE §6.10; CONTRACTS §5.4 |
| EDT-FR-24 | Store versions through one save transaction that returns `invalid`, `pending` or `verified` and associates a version with its run by `(project_id, input_hash)` | Must | ARCHITECTURE §7.3; CONTRACTS §5.5 |
| EDT-FR-25 | Serve explicit engine runs, version diffs and derivations through the same lookup-or-evaluate path | Must (diff: Should) | ARCHITECTURE §7.3; CONTRACTS §5.6 |
| EDT-FR-26 | Apply a checked AI or scenario proposal as exactly one new version, after the unsaved-edits, proposal-state and drift checks | Must | ARCHITECTURE §7.6; CONTRACTS §5.8 |
| EDT-FR-27 | Store the confirmed requirement as monotonically numbered revisions through `PUT /api/projects/:id/requirement` | Must | ARCHITECTURE §7.3 |
| EDT-FR-28 | Import an `ArchitectureExport` file into a new, independent project through `POST /api/import`, preserving origins and the requirement | Must | CONTRACTS §3.1, §5.11 |
| EDT-FR-29 | Export PNG, SVG, PDF and JSON; every PDF price links to its official page and every PDF metric to the run inspector | Must | Brief (pricing links, traceability) |
| EDT-FR-30 | Duplicate a project through the JSON exporter and the import route | Should | Old guide ("only if every earlier item is green") |
| EDT-FR-31 | Give every node an accessible name and pair drag with keyboard placement and named connection actions | Must | ARCHITECTURE §6.14 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| EDT-NFR-01 | Canvas performance | 60 fps with 100 nodes (ARCHITECTURE §12.3); position-only changes never trigger the engine |
| EDT-NFR-02 | No lost work | Every edit is either acknowledged by the server or still pending and visible as "Unsaved changes"; leaving a project saves first; `beforeunload` warns |
| EDT-NFR-03 | Concurrency safety | Stale saves return `409` and rebase by entity ID; a remote reorder or delete never redirects an edit to another node |
| EDT-NFR-04 | Audit trail | Versions are immutable; undo across saves moves the head; history and diff are available |
| EDT-NFR-05 | Input safety | Labels pass through `sanitiseLabel()`; every form is Zod-validated; an invalid value makes the graph invalid and never crashes the UI |
| EDT-NFR-06 | XSS (cross-site scripting) | User and model text is rendered as plain text; `dangerouslySetInnerHTML` is never used |
| EDT-NFR-07 | Accessibility | Health is always colour, icon **and** text; nodes have accessible names; placement and connection work with the keyboard; narrow screens show one drawer at a time and return focus on close |
| EDT-NFR-08 | Honest labelling | "Simulated AI" banner on the preview environment; "Assumed" chips on every default |
| EDT-NFR-09 | Portability | Export → import reproduces the same `inputHash` and `resultHash` |
| EDT-NFR-10 | Contract discipline | A server route changes together with its CONTRACTS §5 section and `docs/openapi.json`, in one pull request |
| EDT-NFR-11 | Save latency bound | The save transaction waits at most the engine timeout for a canonical run, then stores the version as `pending` |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `editor.autosaveIdleMs` | Platform setting ([07 Settings and administration](./07-settings-and-administration.md)), sent to the browser in `GET /api/meta` ([P-6](#proposals-for-review), adopted) | 2,000 ms | 500–10,000 ms | Idle time after the last edit before autosave |
| `editor.recentProjects` | Platform setting (as above) | 8 | 3–20 | Recent projects shown in the project menu |
| `engine.saveEvaluateTimeoutMs` | Platform setting (as above) | 2,000 ms | 1,000–5,000 ms | How long the save route waits for a canonical run before storing `pending` (`E_ENGINE_TIMEOUT`) |
| Preview spans per save | Code constant (contract, CONTRACTS §5.5) | 200 | — | Oldest spans beyond it are dropped and counted in `dropped` |
| Projects page size | Code constant (contract, CONTRACTS §5.4) | 50 | — | Rows per page on `/`; "Load more" follows `next` |
| Project name limit | Code constant (contract) | 60 code points | — | A longer name returns `E_TEXT_LIMIT`; a duplicate name is truncated to 53 code points plus " (copy)" |
| Workload ranges | Code constant (contract, CONTRACTS §3.1) | RPS up to 10,000,000 | — | Out-of-range values show `E_WORKLOAD_RANGE` |
| Graph limits | Code constant (contract) | CONTRACTS §3.1 | — | Over the limits the save returns `413 E_GRAPH_TOO_LARGE` |
| `aiMode` | Read from `GET /api/meta` (set by `LLM_TRANSPORT`, [01 Platform and operations](./01-platform-and-operations.md)) | `simulated` locally and on preview | `simulated`, `live` | Shows the "Simulated AI" banner |

No secret, URL or host mapping is read by this module.

### 1.6 Acceptance criteria

1. Signing up or in with email and password reaches the start screen (no team code, D-46), and the "Simulated AI" banner is visible on the preview environment (EDT-FR-02, EDT-FR-04).
2. Dragging four components, connecting them and deleting one gives the right node count, edges and slug edge IDs (for example `client__gw`, then `client__gw_2`); undo restores the exact previous document (EDT-FR-05, EDT-FR-06, EDT-FR-09).
3. Undo restores the exact previous `doc` (deep equal after `toDoc()`) for add, connect, configure, delete and AI apply; a new edit clears redo (EDT-FR-06, EDT-FR-07).
4. From requirement revision 3, apply a draft (revision 4), undo (pointer back to 3), then edit the requirement: the new revision is **5**, and revision 4 stays readable (EDT-FR-07, EDT-FR-27).
5. The edit-cycle race in [EDT-02](#edt-02) keeps the `db` change, reports a conflict for the `cache` edit and changes no other node (EDT-FR-17).
6. All 8 required basic component types plus the other P0 items are draggable from the palette (EDT-FR-11).
7. Changing each of the five workload controls changes at least one displayed engine output; confirming an assumed 2 KB keeps the result identical and flips the chip to "Your value" (EDT-FR-13, EDT-FR-14).
8. After an edit and 2 s idle, the badge turns "Verified" when the server and worker hashes match; an edit made while a save is in flight keeps "Unsaved changes" (EDT-FR-16, EDT-FR-17, EDT-FR-24).
9. Edit project A, then open project B within 2 s: A's edit is saved first, and reopening A shows it at the head with an empty undo history (EDT-FR-22, EDT-FR-23).
10. Renaming A moves it to the top of the list; a 61-code-point name is refused inline (EDT-FR-23).
11. Export → import gives an identical `inputHash` and `resultHash`; an assumed value and a user-confirmed equal value keep their origins (contract check 7) (EDT-FR-28, EDT-FR-29).
12. Every PDF price link opens the official page, and every PDF metric link opens the run inspector with the same value (EDT-FR-29).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | Session, meta, projects and versions routes ([PLT-05](./01-platform-and-operations.md#plt-05)) | CONTRACTS §5 | The API client's fixture mode over `core/domain/fixtures/api/*.json` |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | Catalog, palette prices, `resolveEdgeRule`, preview bundle | CONTRACTS §5.3, §3.1 | `core/domain/fixtures/api/catalog.json` (13 P0 stubs, `fixture: true`), `core/domain/fixtures/api/preview-bundle.json` |
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `validate`, `canonicalise`, `evaluate`, `explain`; verification hashes | CONTRACTS §5.6, §8 | The I1 result fixture |
| Uses | [05 Results and explanations](./05-results-and-explanations.md) | Preview results through the worker client | CONTRACTS §7 | The I1 result fixture |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Job state and the proposal to apply | CONTRACTS §5.8 | The scripted event-stream fixture |
| Uses | [15 Onboarding and templates](./15-onboarding-and-templates.md) | Seeded samples for "Load a sample" | CONTRACTS §5.4 | I1 only |
| Used by | Every web module | App shell, routes, shared UI components, store actions | [Web app structure](#web-app-structure) | — |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | Canvas hooks, the edit cycle, node panel sections | [State and data flow](#state-and-data-flow) | — |
| Used by | [12 Scenarios](./12-scenarios-and-optimisation.md), [11](./11-ai-draft-and-advisor.md) and [13](./13-ai-decisions-and-approaches.md) AI modules | Flush, `view.basis`, apply pins and Apply | [State and data flow](#state-and-data-flow) | — |
| Used by | [16 Real-time collaboration](./16-real-time-collaboration.md) | Binds the document slice behind the same store actions | [State and data flow](#state-and-data-flow) | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | Export and import round trip (check 7) | CONTRACTS §3.1, §10 | — |

## 2. Design

The design authority is [ARCHITECTURE](../../ARCHITECTURE.md) §6.1–§6.5, §6.10–§6.11, §6.14, §7.3 and §7.6, and CONTRACTS §3.1, §5.4, §5.5 and §5.11.

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Store | The in-browser state (Zustand): the document, selection, view, preview, policy, sync and job pins |
| ID-keyed maps | Nodes and edges stored by ID, not in arrays, so every change names the entity it touches |
| Patch / `clientRev` | One recorded change (Immer) / a counter stamped on every change, so the server can acknowledge "everything up to revision R" |
| Version | An immutable saved copy of the diagram. Saving creates a new version; undo across saves moves the **head** pointer |
| Three save states | **Invalid** (has errors), **Unverified** (saved, engine run pending) and **Verified** (server and browser results match) |
| Rebase | When someone else saved first (`409`), re-apply your pending changes on top of the newer version, by entity ID |
| Apply | Accepting an AI or scenario result, which creates one new version |
| Flush | Saving pending edits before anything server-side that depends on the saved head |
| Leave sequence | Freeze, drain, then leave or stay: the steps that run before any navigation away from a project |
| Job pins | What an editor-started job was pinned to (revision, basis, head, requirement revision), checked again at Apply |
| "Assumed" chip | A marker on any value the user did not enter (a default, a profile value, a sample or a draft) |
| `ArchitectureExport` | The JSON file format for export and import |
| Regime | Which load the results describe (for example sustained or peak); chosen in the view |

<a id="web-app-structure"></a>
### 2.2 Web app structure

**Workspace (ARCHITECTURE §6.14).** Reuse the same project shell, typography, spacing, input labels and status components across editing, simulation and comparison. Keep toolbar actions task-specific. Narrow screens use one drawer at a time and a stacked comparison, with focus returned on close. Pair drag with keyboard placement and named source and target connection actions. Keep formulas, limits and prices out of view code.

```text
frontend/src/
  app/                    main.tsx, App.tsx, providers.tsx, routes.tsx (/ = projects start screen, /login, /p/:projectId,
                          /p/:projectId/runs/:runId?pointer=…, /p/:projectId/trace/:traceId, /reference), composed from each
                          feature's index.ts, one line per module
  shared/                 used by every feature; never imports a feature
    api/                  client.ts (fetch wrapper, error envelope → ApiError), queries.ts (TanStack Query hooks per CONTRACTS §5), session.ts
    store/                projectStore.ts (slices: doc as ID-keyed maps, selection, view, preview, policy, sync), undo.ts (zundo grouping),
                          pendingEdits.ts (ID-path Immer patches stamped with clientRev; prefix acknowledgement; rebase on 409), toDoc.ts
    ui/                   shadcn components, HealthBadge.tsx, MoneyLink.tsx, MetricChip.tsx, OriginLabel.tsx
  workers/                engine.worker.ts (Comlink, CONTRACTS §7), previewClient.ts (seq, debounce, dedupe, stale drop, setPolicy)
  features/               one folder per module; index.ts exports its routes and public components
    editor/               canvas/ (Canvas.tsx, nodes/ComponentNode.tsx, edges/FlowEdge.tsx, connect.ts (edgeId() + resolveEdgeRule),
                          tidy.ts (elkjs)); palette/ (Palette.tsx, PaletteItem.tsx, groups.ts (family order), search.tsx (⌘K));
                          inspector/ (Inspector.tsx, OverviewPanel.tsx, NodePanel.tsx, EdgePanel.tsx, SchemaForm.tsx (JSON Schema
                          → fields), TierSelect.tsx); workload/ (WorkloadBar.tsx, AdvancedPopover.tsx, AssumedChip.tsx (reads
                          inputOrigins)); export/ (exportImage.ts, exportPdf.ts, exportJson.ts (ArchitectureExport), ImportDialog.tsx)
    results/              VerdictBanner.tsx, BottleneckBanner.tsx, StatusBar.tsx (Invalid / Unverified / Verified), CostPanel.tsx,
                          LatencyPanel.tsx (path witnesses), PeakTimeline.tsx (engine intervals), EvidencePanel.tsx, Findings.tsx;
                          overlays/ (CriticalPath.tsx, MissPath.tsx, drawn on the canvas through its hooks);
                          run-inspector/ (RunInspector.tsx (derivation sheet, deep-linkable), EngineReference.tsx)
    jobs/                 sse/ (jobStream.ts (EventSource with Last-Event-ID resume + backoff), jobStore.ts (events → job state));
                          trace/ (TraceList.tsx, TraceTimeline.tsx, PromptInspector.tsx); ReplayPicker.tsx, JobStateChip.tsx
    scenarios/            ScenarioBar.tsx, basis.ts (view basis → toBasisRequest()), ScaleDialog.tsx, SwapDialog.tsx, SurgeSummary.tsx;
                          compare/ (CompareView.tsx, rows.ts (row definitions and "best value" rules))
    ai/                   DraftDialog.tsx, ClarificationForm.tsx, RequirementsChecklist.tsx, AdvisorChat.tsx, ReportView.tsx,
                          ArchitectTimeline.tsx, ApplyFlow.ts (flush → apply → drift dialogs), ReviewerFindings.tsx, Rendered.tsx
    onboarding/           samples/SampleMenu.tsx ("Load a sample"); the start screen and first-run journey (15 Onboarding and templates)
    identity/, collab/    sign-in and workspaces (06 Accounts, workspaces and access); presence and live editing (16 Real-time collaboration)
```

The verdict banner and status bar are built in this module ([EDT-07](#edt-07)) but live in `features/results/`, next to the other result views. Server code lives in `backend/src/modules/editor/` (`versions.ts`, `apply.ts`).

<a id="state-and-data-flow"></a>
### 2.3 State and data flow

| Slice | Shape | Notes |
|---|---|---|
| `doc` | `{ nodesById: Record<string, NodeSpec>; edgesById: Record<string, EdgeSpec>; nodeOrder: string[]; edgeOrder: string[]; workload; constraints; settings; layout; meta }` | **ID-keyed maps**, so every Immer patch path names an entity ID (`['nodesById', 'db', 'config', 'replicas']`), never an array index. `toDoc()` converts to the `ArchitectureDoc` arrays for the worker and the API (order is excluded from `inputHash`) |
| `selection` | `{ nodeIds: string[]; edgeIds: string[] }` | Drives the inspector mode (overview, node, edge) |
| `view` | `{ regime: Regime; overlays: { criticalPath: boolean; missPath: boolean }; basis: { versionId: string; multiplier: number; mode: 'sustained' \| 'burst'; durationSec?: number }; scenario: { setId?: string; optionId?: string } }` | `basis` is what the user is looking at (version + surge chip). Scale, swap, compare, advise and Architect use `toBasisRequest(view.basis)` (CONTRACTS §3.4): `surge` omitted at 1×, no `kind`, `durationSec` only for burst, never `null`. Failure diagnostics use the resolved `EngineInput` (§5.6) |
| `preview` | `{ seq: number; inputHash?: string; result?: EngineResult; findings: ComputedFinding[]; coverage: CoverageReport \| null; status: 'idle' \| 'running' \| 'invalid' \| 'stale' }` | From the worker; `stale` while invalid or while a newer edit is pending. Worker findings have no ID or target |
| `policy` | `{ requirementRev: number \| null; policyRev: number }` | The confirmed requirement the worker checks against (`setPolicy`) |
| `sync` | `{ projectId; headVersionId; clientRev: number; ackedRev: number; pending: { rev: number; patches: Patch[] }[]; inputOrigins: InputOrigins; editorSessionId: string; previewSeq: number; saving: boolean; lastSaved?: SavedVersion; badge: 'unsaved' \| 'saving' \| 'invalid' \| 'unverified' \| 'verified'; conflict?: Conflict }` | Autosave, the status badge and conflicts. `editorSessionId` is random per page load and `previewSeq` counts within it |
| `jobPins` | `Record<jobId, { clientRev: number; basis: BasisRequest \| null; headVersionId: string; requirementRev: number \| null }>` | What each editor-started job was pinned to, for the apply checks in step 7 |

**Edit cycle.**

1. **Edit.** A user action runs an Immer reducer over the ID-keyed maps. It records patches stamped with `rev = ++clientRev` (grouped for undo) and sets `badge = 'unsaved'`: **a newer edit always clears "Verified"**.
2. **Preview.** `previewClient.submit(input)` runs, skipped when only `layout` changed. The worker's `evaluate` fills `preview.result` and the canvas recolours.
3. **Autosave.** After `editor.autosaveIdleMs` (2 s) idle, take a snapshot at `R = clientRev` and call `POST /api/projects/:id/versions` with `{parentId: headVersionId, clientRev: R, doc: toDoc(), inputOrigins, previewSpans}`.
4. **`201` (prefix acknowledgement).** The response echoes `clientRev: R`.
   - Set `headVersionId`, set `ackedRev = R` and drop only the pending entries with `rev ≤ R`. Edits made while the save was in flight stay pending and go into the next autosave, with the new head as parent.
   - **Badge:** `'unsaved'` if `clientRev > R`. Otherwise it follows `state`:
     - `invalid` → **Invalid**;
     - `pending` → **Unverified**; retry `POST /api/engine/runs {projectId, versionId}` once, then offer "Verify";
     - `verified` → **Verified**, but only when `resultHash` equals the worker's result for the same `inputHash`. Otherwise show "Unverified · preview differs"; the server counts the mismatch.
   - **`422 E_BUNDLE_MISSING`** on `/doc/settings/pricingSnapshotId` instead of a `201` (the image no longer has the document's pricing snapshot, so nothing was stored; CONTRACTS §5.5): stop autosave, keep the edits pending and offer "Switch to `meta.versions.pricingSnapshot`", a settings edit that is then saved like any other.
5. **`409 E_STALE_PARENT` (rebase by ID).** Fetch the head document named by `details[].expected` where `field === '/parentId'`, convert it to maps, then apply each pending entry with `rev > ackedRev` in order.
   - A patch whose path names a node or edge **absent from the head** (deleted remotely) is **not applied**. It becomes a reported conflict: "Your change to `cache` conflicts: it was deleted in a newer version", with *Keep mine* (re-add it from your copy) and *Discard mine*.
   - Because paths are IDs, a remote reorder or delete can never redirect an edit to a different node.
   - After resolution, save again with the head as parent.
6. **Flush before server-side work.** Before Apply, surge, scale, swap, compare or Architect: if `clientRev > ackedRev`, save and wait for the `201`. If the flush cannot complete (an unresolved conflict), those buttons are disabled with "Resolve your unsaved edits first". The server independently rejects `dirty: true` with `E_UNSAVED_EDITS`.
7. **Apply.** Starting a job records its pins in `jobPins`: `clientRev` after the flush, the effective basis, the head and the requirement revision. Apply then works in four steps:
   1. Flush.
   2. **Check again.** If the head, requirement revision or basis now differs from the pins, show the diff and the "re-run or save as my edit" choices instead of calling. A surge-chip change alone counts: a 1× proof is never applied while you look at 3×.
   3. **Call** `POST /api/jobs/:id/apply` with `clientRev` and the current `basis`. The server compares that basis with the proof.
   4. **On the `201`,** adopt the new head, then rebase every pending entry with `rev >` the sent `clientRev` onto the applied version by entity ID, exactly as in step 5. Edits typed during the call are kept and saved next; they are never overwritten. A scale option is applied only while `view.basis` and the head equal its scenario set's basis.
8. **Leaving a project.** Opening another project, "All projects", "New project" and logout run one leave sequence:
   1. **Freeze.** The canvas, inspector and workload bar become read-only under "Saving before switching…", and editing shortcuts are ignored, so no new edit can start.
   2. **Drain.** Await any save already in flight, then save again while `clientRev > ackedRev`, until the latest revision is acknowledged. A `409` rebases as in step 5 and saves again.
   3. **Leave or stay.** When everything is acknowledged, leave. If a save fails, or a conflict needs a decision, unfreeze, stay in the project and show "Your last edits are not saved". *Retry* runs the drain again. *Discard and leave* drops the pending entries, then leaves.
   - A `beforeunload` guard warns while `clientRev > ackedRev` or a save is in flight.
   - **Late responses are ignored.** Every request is tagged in memory with the `editorSessionId` that made it. A response that arrives after the store moved to another project or session never touches the new store.
   - **Opening a project** replaces the store from `GET /api/projects/:id` and its head version: a new `editorSessionId`, `clientRev = ackedRev = 0`, an empty undo history, an empty `jobPins`, and `view.basis` at the head and 1×. The worker policy comes from the project's current requirement in that response: `setPolicy({ requirement, traits: requirement?.traits ?? [] })`, with `policy.requirementRev = requirement?.rev ?? null`. Older states come from the History drawer, not undo.
   - **Background jobs.** The previous project's event streams close; its jobs keep running on the server, and the trace list shows them on return. A job started before leaving is re-read with `GET /api/jobs/:id`: its stored pins (`versionId`, `destinationHeadVersionId`, `requirementRev` and `basis`, the surge included) replace the lost `jobPins` for the step 7 checks.
     - **Surge basis.** A reopened editor starts at 1×. If the job's `basis` differs from `toBasisRequest(view.basis)` (for example a 3× Architect result), Apply stays disabled with "Computed at 3× on v12". A "View at 3×" action sets the surge chip to the job's basis while its version is still the head, after which the normal checks run. Otherwise the user re-runs at the current view.
     - Any other drift shows the usual dialog.

<a id="ui-rules"></a>
### 2.4 UI rules (apply everywhere)

- **Health:** Healthy (green ✓), Warning (amber ⚠), Critical (red ✖), Idle (grey), Elastic (blue ∞); always with text.
- **Money:** `MoneyLink` renders micro-USD as dollars to cents with a link, or a popover listing every contributing price with its official URL and retrieval date. An unavailable cost renders "cost unavailable · <missing price ID>", never `$0`. A **cost exclusion** (for example DNS queries without `queriesPerMonth`) is listed as "not costed: <reason>".
- **AI text:** only `RenderedAnswer` segments from the API. Metric segments render as `MetricChip` (click → run inspector; a delta chip opens both runs), prices as `MoneyLink`, citations as card popovers. Never `dangerouslySetInnerHTML`.
- **Origin:** every AI panel and export shows `OriginLabel` (Simulated, Live or Replayed) and the job's actual AI charge (`unknown` when null).
- **Accessible names on nodes,** for example "Orders DB, RDS PostgreSQL, 1 instance, 80% utilised on CPU, Warning".

<a id="versions-runs-and-apply"></a>
### 2.5 Versions, canonical runs and apply (ARCHITECTURE §7.3, §7.6)

**Save** (`backend/src/modules/editor/versions.ts`, CONTRACTS §5.5):

```text
1. Zod-parse the body (labels and text limits enforced by the domain schema); graph limits → 413 E_GRAPH_TOO_LARGE
2. issues = engine.validate(doc, bundles)            -- pure, fast
3. if no error issues: {json, inputHash} = canonicalise(...); run = runs.lookup(projectId, inputHash)
                       ?? pool.run('evaluate', input, 2 s timeout)   -- on timeout: run = null, runError = E_ENGINE_TIMEOUT
4. BEGIN
     SELECT head_version_id, requirement_rev FROM projects WHERE id=$p AND access_scope=$scope FOR UPDATE   -- none → 404
     head ≠ parentId → ROLLBACK, 409 E_STALE_PARENT (details: current head)
     INSERT engine_runs … ON CONFLICT (project_id, input_hash) DO NOTHING   -- if run computed
     INSERT graph_versions (origin='user', doc, doc_hash, input_hash, run_id = run?.id, input_origins, requirement_rev, issues)
     UPDATE projects SET head_version_id = new, updated_at = now()
     INSERT trace_spans (previewSpans: ≤ 200, keyed by editorSessionId + seq) ON CONFLICT DO NOTHING; a gap span when
       dropped > 0 or fromSeq skips the last stored seq of that editor session   -- durable before the 201
   COMMIT
5. respond with state = invalid (error issues) | verified (a run exists for (project, input_hash)) | pending (runError), echo clientRev;
   count preview–canonical hash mismatches
```

The 2 s timeout in step 3 is `engine.saveEvaluateTimeoutMs`.

- **Version → run association.** A version is tied to its run by `(project_id, input_hash)`; `graph_versions.run_id` is only a derived cache. `GET /api/versions/:vid` resolves `state`, `runId` and `resultHash` through the input hash at read time and fills the cache. A `pending` version therefore becomes `verified` as soon as `POST /api/engine/runs {versionId}` stores the run, without a second version.
- **Undo and restore.** `PUT /api/projects/:id/head` uses the same row lock and checks `expectedHeadVersionId`, otherwise `409 E_HEAD_CHANGED`.
  - It also moves `projects.requirement_rev` back to the target version's `requirement_rev`, unless a `source: 'user'` requirement revision was created after the version being undone. In that case the requirement is kept and the response carries a notice.
  - This is how undoing a draft also undoes its proposed requirement. The web app sends every undo and redo of an applied AI result through this route.
- **Diff.** `GET /api/versions/:a/diff/:b` compares canonical documents, excluding layout, by node and edge ID.
- **Explicit runs.** `POST /api/engine/runs` uses the same lookup-or-evaluate path, keyed by the hash of the **resolved** input (`canonicalise({doc, scenario})`). `versionId` together with `scenario` is rejected with `422 E_VALIDATION`, so a 3× evaluation can never be stored under, or verify, a pending 1× version. An invalid graph returns `422 E_GRAPH_INVALID` with `Issue[]` and creates no `engine_runs` row.
- **Derivations** are served by `engine.explain(result, pointer)` on the stored result; an unknown pointer returns `404`.

**Apply** (`backend/src/modules/editor/apply.ts`, `POST /api/jobs/:id/apply`, CONTRACTS §5.8 apply rules). One transaction locks the job row, then the project row:

1. **Unsaved edits.** `dirty: true` → `409 E_UNSAVED_EDITS`.
2. **Proposal state.** The job's proposal must be `checked`; the job itself may still be running its explanation or review. A missing proposal, or an `applied` or `superseded` one, → `409 E_JOB_STATE`.
3. **Drift** is computed against the proposal's pins: its `destination_head_id` (the head pinned at submission) vs the current head vs `expectedHeadVersionId`; the job's `requirement_rev` vs the project's; and, for an Architect `improve` result, the proof's `basis_id` vs the basis resolved from the request's `basis`. A surge-only change of view is therefore drift even though the head is unchanged.
   - **Architect with drift** → `409 E_PROOF_STALE` with the diff. The proof is never reused: the client either submits a new Architect job or saves the proposed document as a user edit through the versions route.
   - **Draft with drift** without `confirmChangedHead` → `409 E_HEAD_CHANGED` with the diff and the requirement change. With confirmation, re-run G1–G3 (validate and canonical run) and G4 against the current head and requirement before inserting.
4. **Architect results** additionally need `search.status = OPTIMAL`, a stored certificate, a strict improvement over the pinned baseline run, eligibility and a priced baseline.
5. **Insert.** Insert the single version with the proposal's `version_origin` and `input_origins`, `job_id`, `input_hash` and `requirement_rev`, and the proposal's `diff_summary` as its `change_summary`, as a child of the destination head. Move the head, set the proposal to `applied` with `applied_version_id`, and echo `clientRev`.
   - A draft's (or a `from_proposal` result's) `proposedRequirement` becomes a new revision numbered from `requirement_rev_seq` (`source: 'draft'`, `confirmed: false`) in the same transaction, and the version records that new revision. A `from_proposal` apply also marks the draft's proposal `superseded`.
   - A repeated apply → `409 E_JOB_STATE`.

**Confirmed requirement** (`PUT /api/projects/:id/requirement`):

1. Lock the project row and compare `expectedRev` with the current pointer; a mismatch returns `409 E_STALE_REQUIREMENT`.
2. Validate the capability and trait IDs against the knowledge bundle.
3. Allocate `rev = requirement_rev_seq + 1` with `UPDATE projects SET requirement_rev_seq = requirement_rev_seq + 1 … RETURNING`, insert `requirement_revisions (rev, source 'user')` and move `projects.requirement_rev`. The counter never goes back, so revision 3 → apply 4 → undo to 3 → edit gives 5, and 4 stays readable through `GET /api/projects/:id/requirements/4`.
4. Return the revision, the G4 coverage of the head's run and the G5 findings recomputed with a policy built from the new revision.

Engine runs are untouched, because the requirement is not part of the engine input.

### 2.6 Routes this module serves or calls

| Route | Served by (routes are wired in [PLT-05](./01-platform-and-operations.md#plt-05); "this module" means the logic lives in `backend/src/modules/editor/`) | Used for |
|---|---|---|
| `POST /api/auth/*`, `GET /api/me`, `GET /api/meta` | [06](./06-accounts-workspaces-and-access.md#build-status) (core subset built here), [01](./01-platform-and-operations.md#plt-05) | Sign-in and start-up ([EDT-01](#edt-01), [D13](#build-status)) |
| `GET /api/catalog` | [02](./02-component-catalog-and-pricing.md#cat-01) | Palette and inspector |
| `GET`, `POST /api/projects`; `GET`, `PATCH /api/projects/:id` | Wired in [PLT-05](./01-platform-and-operations.md#plt-05) | Project menu and list |
| `POST /api/projects/:id/versions`; `GET /api/projects/:id/versions`; `GET /api/versions/:vid`; `GET /api/versions/:a/diff/:b` | This module | Autosave, history, verification, diff |
| `PUT /api/projects/:id/head` | This module | Restore, AI undo and redo |
| `PUT /api/projects/:id/requirement`; `GET /api/projects/:id/requirements/:rev` | This module | Confirmed requirement |
| `POST /api/engine/runs`; `GET /api/engine/runs/:runId/derivations?pointer=` | This module (route) using [03](./03-calculation-engine.md) | Verify, explicit runs, derivations |
| `POST /api/jobs/:id/apply`; `GET /api/jobs/:id` | This module (apply) and [08](./08-jobs-events-and-tracing.md) | Apply and pins on return |
| `POST /api/import` | This module | Import and duplicate |

## 3. Implementation plan

### 3.1 How to work in this module

- **No slice waits for a server route.** Every UI slice runs against `core/domain/fixtures/api/*.json` through the API client's fixture mode.
- **Other modules call store actions; they never change store slices directly.** That is the seam: [16 Real-time collaboration](./16-real-time-collaboration.md) can swap the document writer behind the same actions.
- **A server route changes together with its CONTRACTS §5 section and `docs/openapi.json`,** in one pull request.
- **Never build an edge ID by string concatenation;** always use `edgeId()`. Never derive engine values in React.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Draw a system** | A signed-in user can drag the 8 basic components, connect them and configure them | [EDT-01](#edt-01), [EDT-02](#edt-02), [EDT-03](#edt-03), [EDT-04](#edt-04), [EDT-05](#edt-05) | Drag, connect, configure, delete and undo work in the browser |
| **2 · Workload and safe saving** | The workload drives results, and every edit is saved and verified without losing work | [EDT-06](#edt-06), [EDT-07](#edt-07) | Each workload control changes a result; after an edit and 2 s idle the badge turns "Verified" |
| **3 · Several projects** | A user can create, rename and switch between projects without losing edits | [EDT-08](#edt-08) | Switching from A to B and back shows A's last edit |
| **4 · Share and reuse** | A design can be exported (image, PDF, JSON) and imported again unchanged | [EDT-09](#edt-09), [EDT-10](#edt-10) | Export → import gives identical `inputHash` and `resultHash` |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [EDT-01](#edt-01) | App shell, session and "Simulated AI" banner | 1 | EDT-FR-01, EDT-FR-02, EDT-FR-03, EDT-FR-04 |
| [EDT-02](#edt-02) | Project store with grouped undo | 1 | EDT-FR-05, EDT-FR-06, EDT-FR-07, EDT-FR-08, EDT-FR-17 (rebase) |
| [EDT-03](#edt-03) | Canvas: nodes, edges, connect and delete | 1 | EDT-FR-09, EDT-FR-10, EDT-FR-31 |
| [EDT-04](#edt-04) | Catalog-driven palette with drag and drop | 1 | EDT-FR-11 |
| [EDT-05](#edt-05) | Inspector with schema-generated forms | 1 | EDT-FR-12 |
| [EDT-06](#edt-06) | Workload bar with peaks and "Assumed" chips | 2 | EDT-FR-13, EDT-FR-14 |
| [EDT-07](#edt-07) | Verdict banner, status bar, autosave, verification states and history | 2 | EDT-FR-15, EDT-FR-16, EDT-FR-17, EDT-FR-18, EDT-FR-19, EDT-FR-20, EDT-FR-21, EDT-FR-22, EDT-FR-24, EDT-FR-25, EDT-FR-26, EDT-FR-27 |
| [EDT-08](#edt-08) | Project menu | 3 | EDT-FR-23 |
| [EDT-09](#edt-09) | Import route | 4 | EDT-FR-28 |
| [EDT-10](#edt-10) | Exports and import screen | 4 | EDT-FR-29, EDT-FR-30 |

The server side of the save, head, explicit-run, apply and requirement routes ([Versions, canonical runs and apply](#versions-runs-and-apply)) is reached through the routes wired in [PLT-05](./01-platform-and-operations.md#plt-05) and is proved by the [EDT-07](#edt-07) and [EDT-02](#edt-02) tests and the server integration tests in [section 4](#4-testing).

### 3.4 Slices

<a id="edt-01"></a>
#### EDT-01 · App shell, session and "Simulated AI" banner

*Increment 1 · implements EDT-FR-01, EDT-FR-02, EDT-FR-03, EDT-FR-04*

> **Status: built, with accounts instead of the access code.** `/signin` and `/signup` replaced `/login` (which now redirects), backed by the email-and-password routes in CONTRACTS §5.1 ([D13](#build-status)). The banner shows on every page while `aiMode` is `simulated`; `appEnv`, AI mode and versions are in the header badge's tooltip rather than a footer. A session that expires mid-work keeps the unsaved draft and saves it after sign-in ([D9](#build-status)).

- **Goal.** A user can sign in and always sees whether AI responses are real or simulated.
- **Needs.** [PLT-05](./01-platform-and-operations.md#plt-05) (session and meta routes).
- **Build.**
  - Vite + React 19 + TypeScript app; Tailwind and shadcn/ui; routes ([Web app structure](#web-app-structure)).
  - `frontend/src/shared/api/client.ts`: maps non-2xx responses to `ApiError {status, code, message, details, nodeId, edgeId, requestId, retryAfterSec}` (CONTRACTS §4: the envelope, plus the `x-request-id` header and, on `429`, the `Retry-After` wait).
  - Login screen calling `POST /api/session`; `GET /api/meta` on start. [IAM-07](./06-accounts-workspaces-and-access.md#iam-07) later replaces `/login` with `/signin` and keeps a "Judge access" link.
- **Rules.**
  - No session → `/login`. A wrong code shows the server's message.
  - `aiMode === 'simulated'` shows a persistent banner on every page: "Simulated AI — responses are synthetic and are not evidence of model quality".
  - `appEnv` and versions are shown in the footer.
- **Edge cases.** A `429` on login shows the retry delay. A session that expires mid-work redirects to login and keeps the unsaved document in memory.
- **Tests.** Playwright: sign-up and sign-in with email and password reach the start screen; the banner is visible on the preview.
- **Done when.** Both tests pass.

<a id="edt-02"></a>
#### EDT-02 · Project store with grouped undo

*Increment 1 · implements EDT-FR-05, EDT-FR-06, EDT-FR-07, EDT-FR-08, EDT-FR-17 (rebase)*

> **Status: built except the AI-apply undo** (no AI module yet). The store holds the `ArchitectureDoc` itself rather than ID-keyed maps; the rebase replays changes by entity ID ([D3](#build-status)).

- **Goal.** Every edit is recorded so it can be undone, saved and safely rebased, with one undo step per user action.
- **Needs.** [EDT-01](#edt-01).
- **Build.** A Zustand store with the slices in [state and data flow](#state-and-data-flow):
  - `doc` held as **ID-keyed maps**, with `toDoc()` and `fromDoc()` converters;
  - Immer producers emitting patches whose paths are entity IDs, each stamped with `clientRev`;
  - zundo history limited to the `doc` slice, with grouping helpers `beginGroup(label)` and `endGroup()`.
- **Rules.**
  - **Grouping.** A drag is one step (committed on drag end). Typing in a field is one step per committed value. A multi-select delete is one step. Undo and redo also stamp a new `clientRev`, so they are saved like any edit.
  - **An applied AI result is a server step.** It is exactly one history entry, labelled with the job kind ("Architect applied 4 changes"). Its undo and redo call `PUT /api/projects/:id/head` (back to the parent version, or forward to the applied one), never a local patch plus autosave, because only that route moves the requirement pointer. Local edits made after the apply are undone first, as usual. After the response the store reloads the head document, fetches the returned requirement revision (`GET /api/projects/:id/requirements/:rev`, or none when `requirementRev` is `null`), calls `setPolicy({ requirement, traits: requirement?.traits ?? [] })` and then `recheckPolicy`. The worker never receives a bare revision number.
  - **Shortcuts.** ⌘Z / ⇧⌘Z undo and redo, Delete, ⌘D duplicate, `S` / `A` toggle sync or async on the selected edge, `L` tidy, `F` fit, `?` help.
- **Tests** (Vitest).
  - **Undo** restores the exact previous `doc` (deep equal after `toDoc()`) for add, connect, configure, delete and AI apply; a new edit clears redo.
  - **AI undo and requirement revisions** (fake API): from revision 3, apply a draft (revision 4), undo (a `PUT head` call, pointer back to 3), then edit the requirement. The new revision is **5**, and revision 4 is still readable.
  - **Edit-cycle race** (fake API):
    1. Edit `db` replicas (rev 5) and start save S1, delayed.
    2. Edit the cache hit ratio (rev 6).
    3. S1 returns `201 {clientRev: 5}`. Rev 6 is still pending and the badge is `unsaved`.
    4. A second tab deletes `cache` and reorders the nodes, so the next save gets `409`.
    5. The rebase keeps the `db` change, reports a conflict for the `cache` edit and changes no other node.
- **Done when.** All tests pass.

<a id="edt-03"></a>
#### EDT-03 · Canvas: nodes, edges, connect and delete

*Increment 1 · implements EDT-FR-09, EDT-FR-10, EDT-FR-31*

> **Status: built.**

- **Goal.** A Figma-like canvas where components can be placed, connected sync or async, and deleted.
- **Needs.** [EDT-02](#edt-02); `resolveEdgeRule` and `edgeId()` ([CAT-01](./02-component-catalog-and-pricing.md#cat-01), CONTRACTS §3.1).
- **Build.**
  - `Canvas.tsx` with React Flow, controlled by `doc`.
  - `ComponentNode`: icon, label, configuration summary (variant, tier × replicas or a key setting), health placeholder, findings badge, inline −/+ replicas, and an accessible name ([UI rules](#ui-rules)).
  - `FlowEdge`: sync solid, async dashed, with arrowheads.
  - Reuse React Flow's minimap, fit, tidy auto-layout (elkjs) and keyboard controls; pair drag with keyboard placement and named source and target connection actions.
- **Rules.**
  - **Connecting** creates an edge with inferred defaults:
    - `mode` = the first mode of the rule `resolveEdgeRule(catalog.edgeRules, source, target)` returns. In practice that is async into and out of queues and fan-outs and from schedulers, and sync otherwise ([COMPONENT-TAXONOMY](../COMPONENT-TAXONOMY.md) §3). With no rule, the mode is `sync`;
    - `carries: 'auto'`;
    - ID = `edgeId(source, target, takenEdgeIds)`, for example `client__gw`, then `client__gw_2`. Never build IDs by string concatenation.
  - A pair with no matching rule, or a mode the matching rule does not list (for example a sync edge out of a scheduler), still connects but immediately shows `E_EDGE_PAIR` on the edge. **Validation never blocks editing** (ARCHITECTURE §6.2).
- **Edge cases.** Self-connections are rejected by the UI. Deleting a node deletes its edges in the same undo step. Position-only changes never trigger the engine.
- **Tests.** Playwright: drag four components, connect them, delete one; node count, edges and slug edge IDs are correct; undo restores.
- **Done when.** The test passes.

<a id="edt-04"></a>
#### EDT-04 · Catalog-driven palette with drag and drop

*Increment 1 · implements EDT-FR-11*

> **Status: built.** Search opens with `/`; ⌘K (Ctrl+K) opens the command palette for actions and components. All 43 delivered variants are selectable and the catalog holds no other; a variant that cannot be modelled would stay in its family, disabled, with the reason ([D4](#build-status)).

- **Goal.** The palette shows every component from the catalog, with its starting price and source, and only lets users drag complete ones.
- **Needs.** [EDT-03](#edt-03); `GET /api/catalog` ([CAT-01](./02-component-catalog-and-pricing.md#cat-01), wired by [PLT-05](./01-platform-and-operations.md#plt-05)). Component tests use `core/domain/fixtures/api/catalog.json`, generated from the same data (the 13 P0 stubs, labelled `fixture: true`).
- **Build.**
  - Groups by family in ARCHITECTURE §5.2 order; each family expands into its capability levels (for example Load balancer ▸ DNS · L4 NLB · L7 ALB · Global).
  - A filter box and ⌘K search over label, family and variant ID.
  - Dragging onto the canvas creates a node with the variant's `defaults` and `defaultTier`.
- **Rules.**
  - Only **selectable** P0 and P0-lite variants are draggable (the catalog route's `selectable` flag), plus, until entries are delivered, `fixture: true` stubs labelled as fixture data.
  - P1 and P2 entries and incomplete variants appear under "More (catalog only)" with their priority tag, and cannot be dragged.
  - Each item shows the default tier's capacity, base latency and starting monthly price from `palettePrices`, with its source in a tooltip: "Organiser chart · `sql.small`" plus the official AWS link, or "AWS reference" plus the offer link.
  - `monthlyMicroUsd: null` with `missingPriceIds` shows "price unavailable". A usage-priced row (`tier: null`, no `missingPriceIds`) shows "usage-priced" with its unit-price sources, not "price unavailable" (CONTRACTS §5.3).
- **Done when.** All 8 required types plus the other P0 items are draggable; the P0-lite items appear once [CAT-04](./02-component-catalog-and-pricing.md#cat-04) delivers them.

<a id="edt-05"></a>
#### EDT-05 · Inspector with schema-generated forms

*Increment 1 · implements EDT-FR-12*

> **Status: built.** The Node panel already shows the engine's load, latency and cost through the module 05 stand-ins.

- **Goal.** Every component and edge setting (tier, replicas, hit ratio, routing…) can be edited in a form generated from the catalog, so no form is hand-coded per component.
- **Needs.** [EDT-02](#edt-02), [EDT-04](#edt-04).
- **Build.**
  - `Inspector` switches between Overview, Node and Edge by selection.
  - `SchemaForm` turns the variant's JSON Schema into fields: number with min, max, step and unit; enum → select; boolean → switch; nested objects → sections.
  - `TierSelect` lists tiers with vCPU, memory, per-instance capacity and a price link.
  - `EdgePanel`: mode, carries, routing (split weight or fan-out share), calls per request, retry policy (advanced), hop latency, payload override, Reverse and Delete.
- **Rules.**
  - **Reverse** replaces the edge with a new one whose ID is `edgeId(target, source, taken)`, in one undo step. An edge ID is never edited in place.
  - **Validation** uses client-side Zod from the same schema and shows the error under the field (`E_CONFIG_RANGE`). The value is still stored so the user can fix it: the graph becomes invalid, not the form.
  - Label and name inputs pass through `sanitiseLabel()` (`core/domain`) before entering `doc`, because the schema rejects control characters.
- **Done when.** Editing replicas, tier and hit ratio updates `doc`; invalid values show inline errors; the Node panel's "Load", "Latency" and "Cost" sections show placeholders until [05 Results and explanations](./05-results-and-explanations.md) fills them.

<a id="edt-06"></a>
#### EDT-06 · Workload bar with peaks and "Assumed" chips

*Increment 2 · implements EDT-FR-13, EDT-FR-14*

> **Status: built.** Origin chips explain the value and offer "Use as my value"; an "N assumptions" chip lists `result.assumptionsApplied`. The advanced popover holds peaks, the async target, shedding and the nightly batch (records per run, window, runs per month, records per file) ([D5](#build-status)).

- **Goal.** The five workload controls the brief requires are always visible, and every value the user did not enter is clearly marked as assumed.
- **Needs.** [EDT-02](#edt-02); [RES-01](./05-results-and-explanations.md#res-01) so changes reach the engine.
- **Build.**
  - `WorkloadBar` keeps the five brief controls always visible: RPS, read share (writes shown as 1 − reads), payload KB, monthly budget and max latency.
  - `AdvancedPopover` holds the rest:
    - peak multiplier, duration and peaks per month;
    - async target and the shedding what-if;
    - batch volume, records per file and window, when a batch source exists;
    - feasibility mode, availability zones and free tier (off);
    - snapshot ID and date, read-only.
- **Rules.**
  - **Assumed chips.** A chip appears for every pointer whose `inputOrigins` value is `assumed`, `profile_default`, `draft` or `sample`, and for every entry in `result.assumptionsApplied`. It names the source.
  - Clicking a chip explains the value and offers "Use as my value", which sets that pointer's origin to `user`. The number does not change, so the engine hash does not change either.
  - Origins are saved with every version and exported.
  - **Validation:** the CONTRACTS §3.1 ranges (RPS up to 10,000,000). Out-of-range values show `E_WORKLOAD_RANGE` inline.
- **Tests.**
  - Playwright: changing each of the five controls changes at least one displayed engine output.
  - Confirming an assumed 2 KB keeps the result identical and flips the chip to "Your value".
- **Done when.** Both tests pass.

<a id="edt-07"></a>
#### EDT-07 · Verdict banner, status bar, autosave, verification states and history

*Increment 2 · implements EDT-FR-15 to EDT-FR-22, EDT-FR-24 to EDT-FR-27*

> **Status: built except flush-and-apply** ([D2, D11](#build-status)). `previewSpans` and the hash-match check are built ([D1, D6](#build-status)).

- **Goal.** Users always see the verdict and the save state, edits are never lost, and any earlier version can be restored.
- **Needs.** [EDT-02](#edt-02), [EDT-06](#edt-06); the versions routes ([PLT-05](./01-platform-and-operations.md#plt-05)); [RES-01](./05-results-and-explanations.md#res-01).
- **Build.**
  1. **`VerdictBanner`:** one chip per check for the selected regime (RPS, budget, latency) with its margin. Clicking a failing chip selects the limiting node. A budget that is `UNAVAILABLE` shows the missing price, not red; with another failing check it shows "INFEASIBLE (cost unavailable)".
  2. **`StatusBar`:** counts, monthly cost, and the **three save states** from the save response:
     - **Invalid:** the issue count; clicking lists the issues;
     - **Unverified** (`pending`): one automatic retry of `POST /api/engine/runs {projectId, versionId}`, then a "Verify" button;
     - **Verified.**

     "Saving…" and "Unsaved changes" show while `clientRev > ackedRev`.
  3. **Autosave** per [state and data flow](#state-and-data-flow), with the server save transaction in [Versions, canonical runs and apply](#versions-runs-and-apply). It attaches the buffered preview evaluations as `previewSpans {editorSessionId, fromSeq, spans, dropped}` (≤ 200 per request, oldest dropped first and counted in `dropped`; `seq` counts per editor session) and clears a batch only after the `201`. The server stores the batch in the save's own transaction, so a `201` means it is durable, and a resent batch is de-duplicated (CONTRACTS §5.5). See [proposal P-1](#proposals-for-review).
  4. **Flush and apply** per [state and data flow](#state-and-data-flow) steps 6 and 7, with the server apply and requirement routes.
  5. **History drawer** (`GET /api/projects/:id/versions`) with restore (`PUT /api/projects/:id/head`). A restore that keeps the requirement shows the server's notice.
  6. **Leave guard** ([state and data flow](#state-and-data-flow) step 8): a router blocker saves pending edits before any navigation away from `/p/:projectId`, and a `beforeunload` handler warns while edits are unsaved. The project menu ([EDT-08](#edt-08)) reuses both.
- **Tests.**
  - After an edit and 2 s idle, the badge turns "Verified" when the server and worker hashes match.
  - An edit made while a save is in flight keeps the badge at "Unsaved changes".
  - A forced stale parent (two tabs) triggers the rebase without losing edits.
  - A save answered with `state: "pending"` adopts the returned version as the new parent, shows "Unverified", and turns "Verified" after the retried run, without a second version.
  - An invalid save shows "Invalid".
  - Restoring an older version moves the head and the canvas.
  - Edit project A, then open project B within 2 s: A's edit is saved first, and reopening A shows it at the head with an empty undo history.
  - Navigating while a save is in flight freezes editing, saves every pending revision (including one typed just before the freeze), and only then opens B.
  - Closing the tab with unsaved edits shows the browser's leave warning.
- **Done when.** All tests pass.

<a id="edt-08"></a>
#### EDT-08 · Project menu

*Increment 3 · implements EDT-FR-23*

> **Status: built.** The I1 sample and the Appendix B samples B.3–B.6 can be loaded, and the `/` page loads 24 projects per page ([D7](#build-status)).

- **Goal.** A user can create, open, rename and switch projects, and load a sample, from one menu.
- **Needs.** [EDT-07](#edt-07) (the leave sequence); the projects routes ([PLT-05](./01-platform-and-operations.md#plt-05)); the seeded samples ([ONB-02](./15-onboarding-and-templates.md#onb-02)).
- **Build.**
  - The header "Project ▾" shows the current name, the 8 most recent projects (`editor.recentProjects`), "All projects", "New project" and "Rename". The recent projects are the first 8 rows of the `['projects', 'list']` infinite query's first page, with no separate request or cache.
  - "New project" calls `POST /api/projects {name: "Untitled architecture", sample: null}`.
  - "Rename" calls `PATCH /api/projects/:id`: optimistic, rolled back on error, with `E_TEXT_LIMIT` shown inline.
  - "Load a sample ▸" lists the seeded samples (I1, B3, B4, B5, B6, B10-01; CONTRACTS §5.4) and calls `POST /api/projects {name, sample}`; samples appear as they are seeded.
  - The `/` route shows every project, 50 per page, with "Load more" following `next` until it is `null`, de-duplicated by `projectId`, plus Open and Rename.
- **Rules.** Every switch goes through the leave sequence ([state and data flow](#state-and-data-flow) step 8). The full start screen comes in [ONB-04](./15-onboarding-and-templates.md#onb-04).
- **Tests.** Create projects A and B from the menu, edit A, switch to B and back: A shows its last edit. Renaming A moves it to the top of the list; a 61-code-point name is refused inline.
- **Done when.** The test passes, and the project menu lists, opens and renames projects and saves pending edits before switching.

<a id="edt-09"></a>
#### EDT-09 · Import route

*Increment 4 · implements EDT-FR-28*

> **Status: built.** `POST /api/import` checks the envelope, the bundle versions and digests, suggests the nearest variant ID and keeps the origins; with a `projectId` it appends a new head instead ([D16](#build-status)).

- **Goal.** A server route that turns an exported JSON file back into a new, independent project, exactly as it was.
- **Needs.** The `ArchitectureExport` contract (CONTRACTS §3.1, §5.11); [ENG-03](./03-calculation-engine.md#eng-03).
- **Build.** `POST /api/import` per CONTRACTS §5.11:
  - check the `ArchitectureExport` envelope (`mediaType`, `formatVersion`);
  - preserve `inputOrigins` and the requirement;
  - for an unknown variant, suggest the catalog ID with the smallest edit distance.
- **Rules.** Graph errors → `422 E_GRAPH_INVALID` with issues. A file never grants access to its source project.
- **Tests.**
  - **Export → import** gives an identical `inputHash` and `resultHash`, and an assumed value and a user-confirmed equal value keep their origins (CONTRACTS §10 check 7).
  - An unknown variant → `422` with a suggestion; a missing bundle → `422 E_BUNDLE_MISSING`; an invalid graph → `422 E_GRAPH_INVALID`.
- **Done when.** All tests pass.

<a id="edt-10"></a>
#### EDT-10 · Exports and import screen

*Increment 4 · implements EDT-FR-29, EDT-FR-30*

> **Status: built except the AI parts.** PNG, SVG, PDF and JSON export, the import dialog with a preview of the file and the server's reasons, and **Duplicate project** are built. "Optimise this design" after an import and the decision report in the PDF wait for module 13 ([D17](#build-status)).

- **Goal.** A design can be shared as an image or PDF to read, or as JSON to edit, and every price and number in the PDF links to its source.
- **Needs.** [EDT-09](#edt-09); [RES-03](./05-results-and-explanations.md#res-03) and [RES-04](./05-results-and-explanations.md#res-04) (the panels and inspector links the PDF reuses).
- **Build.**
  1. **Import flow.** Start screen → "Import design" → preview the SystemCraft JSON → import with `projectId: null`. Incompatible inputs are reported, not redrawn. After a verified import, offer "Optimise this design", never an automatic draft.
  2. **PNG and SVG.** Render an off-screen export viewport that fits the full graph, including off-screen nodes, with directional edges, health text, icons and the legend, using `html-to-image`. Omit prices on images rather than lose their citations.
  3. **PDF** (jsPDF + autotable):
     - the diagram image; the workload, constraints and peaks, with each value's origin (user, assumed…);
     - the verdict per regime and the node metrics;
     - cost lines with **clickable** official links (`doc.link`) and the snapshot date;
     - assumptions and capacity sources;
     - the decision report for this version only.

     **Every metric** links to the run inspector deep link (`/p/:projectId/runs/:runId?pointer=…`). A saving shows its `from` and `to` values, each with its own link.
  4. **JSON.** Download an `ArchitectureExport` envelope (CONTRACTS §3.1): `mediaType`, `formatVersion`, `doc`, `inputOrigins`, `versions`, `digests`, `requirement` and `verification`. The document itself stays strict, with no extra keys.
  5. **Import dialog** → `POST /api/import {projectId, name, file}`. It shows `E_GRAPH_INVALID` issues, `E_BUNDLE_MISSING` (naming the missing version) and `E_UNKNOWN_VARIANT` (with the suggestion).
  6. **Duplicate project (Should; only once every earlier item passes).** "Duplicate" in the project menu:
     - saves pending edits first (the leave sequence's drain);
     - is disabled, with "Fix the graph issues before duplicating", while the preview reports the diagram invalid or the saved head is `invalid`;
     - re-reads the saved head's state: `invalid` stops; `pending` exports with `verification: null`; `verified` exports its hashes;
     - builds the `ArchitectureExport` with the JSON exporter and calls `POST /api/import {projectId: null, name, file}`, where `name` is the original truncated to 53 code points plus " (copy)", then opens the new project;
     - on `503 E_ENGINE_TIMEOUT` from the import, creates nothing and offers Retry.
- **Rules.**
  - **Sharing.** Remind the user to review sensitive content before sharing. A file never grants access. Include only a current checked report; omit stale narrative and keep the evidence origin.
- **Tests** (using Playwright PDF link inspection).
  - Exported JSON re-imported gives the same `inputHash` and `resultHash`.
  - An assumed 2 KB and a user-confirmed 2 KB keep their origins through the round trip.
  - Every PDF price link opens the official page, and every PDF metric link opens the run inspector with the same value.
  - A saving in the report links to both original values, in the UI and in the PDF.
- **Done when.** All tests pass.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [EDT-01](#edt-01) to [EDT-10](#edt-10), except the parts that need the AI modules (D11, D17): apply and flush-and-apply, "Optimise this design" after an import and the decision report in the PDF. The palette, inspector and results dock are resizable (D19).

The web app is in `frontend/src`: `app/` (router, providers, session guard), `features/{auth,projects,editor,results}` and `shared/{api,ui}`. The editor routes are in `backend/src/modules/editor`. The results dock, verdict row and node health visuals are minimal module 05 stand-ins in `features/results`, and the preview worker (`workers/engine.worker.ts`) runs the same `evaluate()` as the server. The UI was checked by hand in a browser with the Playwright MCP at every step; there is no committed Playwright suite, so the "Playwright" tests above are manual checks for now.

These choices differ from the slice text above. They were approved with the modules 02–04 plan; the slice text is kept as the original intent.

| # | Deviation | Why |
|---|---|---|
| D1 | **`previewSpans` built** (2026-12-24, first [P-1](#proposals-for-review)). Every preview reply is recorded in the browser (`workers/previewSpans.ts`: one random editor session per page load, at most 200 spans, the rest counted as dropped) and sent with the next save, which stores them as `trace_spans` in its own transaction (`backend/src/modules/editor/previewSpans.ts`). A resent batch is skipped by `(project, editor session, seq)`; a gap or a dropped count becomes one "preview evaluations not recorded" span; a mismatch with the canonical run is marked and logged. The request schema is now strict (`PreviewSpans`, CONTRACTS §5.5). | Module 08 (traces) exists |
| D2 | [P-2](#proposals-for-review) **adopted in effect:** leaving saves now, stays with a message if the save fails or needs a decision, and otherwise leaves. The `beforeunload` warning stays. | Simpler, and nothing is lost |
| D3 | **Store shape.** The store keeps the `ArchitectureDoc` with `clientRev`/`ackedRev` counters, and zundo tracks `doc` and `inputOrigins`. A stale parent rebases by diffing the draft against its base, entity by entity, and asks "Keep mine / Discard mine" only for an entity the other side deleted. | Same guarantees with less code |
| D4 | **Palette.** Unavailable variants stay in their family, disabled, with the reason ("Capacity is not modelled yet") and no price. Search is `/`; ⌘K opens the command palette (`chrome/CommandPalette.tsx`, cmdk), which lists actions, project items and every selectable component. | One list is easier to scan than a second "More" group |
| D5 | **Workload controls.** "Feasible when" sits in the bar; availability zones are in the inspector's Overview. The advanced popover also holds shedding and the batch workload; the free tier and the snapshot readout are not in it, and tenants are not offered because the engine does not model them (module 03 E8). The Inspector shows a Queue section (peak backlog, drain, oldest age, retention) for queues and streams. | Only controls the engine uses are shown |
| D6 | **Verified** means the canonical server run for the head exists **and** the browser's preview gave the same `resultHash` for the same `inputHash` (2026-12-24). The editor keeps the server's hashes from every save, verify and load. While the preview of the saved input is still computing the badge says "Verifying…"; a difference shows "Unverified · preview differs" and is counted by the server through `previewSpans`. A `pending` save retries the run once, then offers "Verify". | EDT-07 and EDT-FR-24 |
| D7 | **Projects.** Pages of 24 on `/` with "Load more" (the route allows up to 100); versions load 30 at a time. I1 and B.3–B.6 can be loaded ("More samples" on `/`); their parameters not stated in Appendix B are assumptions, and their budgets fail as Appendix B's workloads intend. A blank project starts with the I1 brief as profile defaults. | 24 fills the three-column grid evenly |
| D8 | **History.** A restore shows an Undo toast that restores the previous head. A restore answered `E_HEAD_CHANGED` adopts the server head and says so. | Makes a mis-click cheap and a race visible |
| D9 | **Session expiry.** Any `401 E_UNAUTHENTICATED` clears the cached account and opens `/signin` with "Your session ended", then returns to the same page after sign-in. A dirty draft for the same project survives in memory and is saved then. A sign-in `429` shows the wait ("Try again in 30 s" or "in 10 min"). | EDT-01's edge cases |
| D10 | [P-6](#proposals-for-review) **adopted** (2026-12-24): `editor.autosaveIdleMs`, `editor.recentProjects` and `preview.typingDebounceMs` are platform settings in the module 07 registry, sent to the browser in `GET /api/meta` (`editor` block, CONTRACTS §5.1). The code defaults (2 s, 8, 50 ms) apply until `/api/meta` loads. | Module 07 exists |
| D11 | No AI apply, flush-and-apply or applied-step undo. | Modules 09, 11 and 13 are not built |
| D13 | **Accounts and sharing delivered early** (part of [06](./06-accounts-workspaces-and-access.md#build-status) and [15](./15-onboarding-and-templates.md#build-status)). Sign-up asks for first name, last name, email and password; projects belong to their creator. `/` shows **My projects** and **Shared with me**. The owner shares from the editor's **Share** dialog by email as editor or viewer, changes roles and removes people; members can leave. A viewer sees a read-only editor (no palette drag, node moves, deletes, inspector edits or saves) with a "View only" badge. Project routes check `project_members` instead of `access_scope`: a non-member gets `404`, a viewer's write `403 E_FORBIDDEN_ROLE`. Welcome tours run once on `/` and in the editor and replay from the account menu. | The team asked for personal sign-in and per-person workspaces instead of one shared code |
| D12 | **No shared `MoneyLink`, `HealthBadge`, `MetricChip` or `OriginLabel` yet.** Money is formatted only by `frontend/src/shared/format.ts` (`usd`, `usdShort`, `usdCompact`, `usdBrief`); price links, health and origin chips are drawn where they are used (`features/results`, the canvas node, the workload bar). | One formatter keeps the money rule; the components come with the panels that share them (module 05) |
| D14 | **Placement and view.** A click or Enter in the palette places the component to the right of a single selected one, otherwise in the middle of the view, always on a free grid slot (`canvas/placement.ts`); ⌘D offsets the copy beside the selection. `canvas/viewport.ts` remembers whether the view still shows the whole design: while it does, the canvas refits when its size changes (dock, window) and after an off-screen placement; a pan, zoom or focus hands the view to the user until `F`. Below 640 × 400 px the minimap hides and the fit leaves room only for the toolbar. Edge accessible names use component labels ("Sync connection from Web clients to API Gateway"). | A new design reads left to right without manual dragging, and the design stays in view on 13- to 16-inch screens |
| D15 | **One dropdown.** Every choice list (tier, enum fields, edge "Carries", the share role) uses `Select` from `shared/ui` (Radix) instead of a native `<select>`, with the option's detail (for example "2 vCPU · 4 GB") on the right and a check on the current value. | Native menus ignore the dark theme and differ per browser |
| D16 | **Import into a project** (`projectId` set) needs write access and appends the file as the new head with origin `import`; its parent is the current head, with no stale-parent check. The `requirement` is always `null` until module 11. | A file is a whole design, so it replaces the head like a restore |
| D17 | **Exports** (2026-12-24). "Project ▾" and ⌘K offer PNG, SVG, PDF report and JSON. Images capture `.react-flow__viewport` (nodes, edges and edge labels) framed to the bounds of every node, with a static legend under the graph, and leave out anything marked `data-export-omit` (node prices) and the handles (`export/diagram.ts`). The PDF (`export/report.ts`, `export/pdf.ts`, jsPDF + autotable) is built only from the verified head's stored canonical run: every metric links to the run inspector (`/p/:projectId?run=…&pointer=…`, the route the inspector already uses), every price to its official source. Export saves pending edits first and refuses an unverified head. The libraries load only on first export. The import dialog shows the file's contents, warns before sending when a bundle version differs from this server, and lists the server's reasons (`E_GRAPH_INVALID` issues, `E_BUNDLE_MISSING`, `E_UNKNOWN_VARIANT` with the suggestion) instead of a toast. | The PDF reuses the module 05 run inspector; the decision report and "Optimise this design" need module 13 |
| D18 | **Review fixes (PR #10).** A rebase that finds both sides added a *different* node under the same ID gives mine a fresh ID and moves its edges, layout and group membership with it, placing it in the nearest free slot when the two overlap, so neither component is lost or hidden (`model/rebase.ts`). Identical additions still merge into one, which keeps a retried save idempotent; and when a save landed but its answer was lost, the next conflict adopts that head as our own instead of rebasing onto it (`sync/autosave.ts`). Editor shortcuts stay off while focus is in a dropdown, menu, option list or any form control, or while a dialog or list is open (`ownsKeys` in `EditorKeys.tsx`). Arrow-key moves commit to the document like a drag, so they save and undo (`canvas/moves.ts`). Once the editor or the session check has data, a failed background refresh keeps the page mounted, with its autosave and leave guards, and shows a warning toast (`shared/api/refresh.ts`). The welcome tour waits while another dialog or menu is open, so it never covers the import dialog (`shared/tour/Tour.tsx`). | Reproduced by the team review; each has a regression test |
| D19 | **Resizable panels** (2026-12-24). On a wide screen the palette, canvas, inspector and results dock sit in shadcn `Resizable` groups (`shared/ui/resizable.tsx` over `react-resizable-panels`, `EditorPanels.tsx`): drag a border, or focus it and use the arrow keys. Limits: palette 200–480 px, inspector 260–560 px, canvas at least 320 px, dock 140 px to 75%. Sizes are saved per browser in `localStorage`, separately for each combination of open panels; without storage they last for the visit. Narrow screens keep the overlay drawers. | A team request; shadcn primitive first (AGENTS.md) |
| D20 | **Traffic shares on connections** (2026-12-25, [AIA-10](./11-ai-draft-and-advisor.md#aia-10)). The inspector lists the design's traffic assumptions, and a connection from a service has a share field. The origin of a value (stored by position) now stays with its component or connection when others are deleted, replaced or merged; before, it could move to a neighbour. | A draft's assumed shares must be visible and changeable, and labelled correctly |
| D21 | **Stands for** (2026-12-25). The inspector sets what an ECS (Fargate) service, a Client or a Lambda represents. A component that stands for something offers no Swap, and a provider no Scale. | The palette has no component of its own for it since D-47 |
| D22 | **Versions checked by an older engine are run again** (2026-12-26). An engine or catalog update changes the input hash of the same design, so the save status waited for a match that could not come and showed "Verifying…" for good. When the hashes still differ 1.5 s after a save or on opening, the editor asks for one new run of that version (`recheckOutdated`); if it fails, the version can be verified by hand. The version itself is not changed. | Found on a design last run by engine 0.6.0 |

## 4. Testing

- **Web unit tests (Vitest):** the ID-keyed store and undo grouping, the edit-cycle race (delayed `201`, `409` after a remote delete or reorder), schema forms.
- **Server integration tests:** three-state saves, head moves, requirement revisions (3 → 4 → undo → 5, revision 4 readable), apply checks (`E_UNSAVED_EDITS`, `E_JOB_STATE`, `E_PROOF_STALE`, `E_HEAD_CHANGED`), `versionId` with `scenario` → `422 E_VALIDATION`, import.
- **Contract checks** 5 (save round trip) and 7 (export and import round trip, with [18 Evaluation and release](./18-evaluation-and-release.md)).
- **End-to-end (Playwright):** the judge path's editing steps: drag all eight basic components, connect, save, reload, undo. The projects journeys in INTEGRATION-AND-TESTING cases 38 (switch within 2 s, rename, leave warning; a sample cannot be renamed, `404`) and 39 (switching with saves in flight: *Retry*, *Discard and leave*, an edit typed before the freeze, a late response from A's session leaves B's store unchanged), part of integration checkpoint S3.5.
- **Performance:** 60 fps with 100 nodes (ARCHITECTURE §12.3).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| No lost work | Autosave with prefix acknowledgement, rebase on conflict, save before leaving, `beforeunload` warning | [EDT-07](#edt-07), [State and data flow](#state-and-data-flow) |
| Concurrency safety | Stale saves return `409` and rebase by entity ID; apply checks drift against its pins | [Versions, canonical runs and apply](#versions-runs-and-apply) |
| Audit trail | Versions are immutable; undo across saves moves the head; history and diff available | [EDT-07](#edt-07), [Versions, canonical runs and apply](#versions-runs-and-apply) |
| Input safety | Labels sanitised; Zod validation on every form; invalid values make the graph invalid, never crash the UI | [EDT-05](#edt-05) |
| Limits | Graph limits → `413 E_GRAPH_TOO_LARGE`; text limits → `E_TEXT_LIMIT`; workload ranges → `E_WORKLOAD_RANGE` | [Versions, canonical runs and apply](#versions-runs-and-apply), [EDT-06](#edt-06) |
| Errors | Every non-2xx response becomes an `ApiError` with `requestId`; `429` shows the retry delay | [EDT-01](#edt-01) |
| XSS | User and model text rendered as plain text; never `dangerouslySetInnerHTML` | [UI rules](#ui-rules) |
| Accessibility | Health always as colour, icon **and** text; accessible names on nodes; keyboard placement and connection | [UI rules](#ui-rules), [Web app structure](#web-app-structure) |
| Performance | Position-only changes never trigger the engine; 60 fps with 100 nodes (ARCHITECTURE §12.3) | [EDT-03](#edt-03) |
| Honest labelling | "Simulated AI" banner on preview; "Assumed" chips on every default | [EDT-01](#edt-01), [EDT-06](#edt-06) |
| Portability | Export → import reproduces the same hashes | [EDT-09](#edt-09), [EDT-10](#edt-10) |
| Data safety | A file never grants access to its source project; the user is reminded to review sensitive content before sharing | [EDT-09](#edt-09), [EDT-10](#edt-10) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, an update to the slice above (and to CONTRACTS where noted).

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Remove `previewSpans` from autosave.** Record browser preview timings locally (in memory, shown in the trace view for this session) instead of uploading them with every save. | Every save currently carries up to 200 timing records with de-duplication and gap markers. It adds complexity to the most important write path, and nobody sees the data in the product. | Saves work; a contract change (CONTRACTS §5.5 and the save transaction) |
| **P-2** | **Simpler leave sequence.** Replace freeze → drain → leave-or-stay with: save now; if the save fails or a conflict needs a decision, stay and show the message; otherwise leave. Keep the `beforeunload` warning and the late-response guard. | The current sequence has several states that are hard to test and rarely matter in practice. The simpler rule keeps the guarantee that edits are never silently lost. | Saves work; simplifies three EDT-07 tests |
| **P-3** | **Canvas lenses:** one toggle to colour the canvas by Health, Cost or Latency, using values the engine already returns. | One switch makes bottlenecks, expensive components and slow hops obvious; directly serves the UX score ("clear bottleneck cues"). | Small: a `view.lens` field and node styling; overlays in module 05 |
| **P-4** | **Copy, paste and group boxes:** copy and paste selected nodes (with fresh IDs), and draw labelled boxes (VPC, availability zone) behind nodes. Boxes live in `layout` / `groups`, which are already excluded from the engine hash. | Makes diagrams look professional and faster to build; no engine change. | Medium: canvas work only |
| **P-5** | **Visual version diff:** compare any two versions on the canvas (added green, removed red, changed amber) with cost and latency deltas, using `GET /api/versions/:a/diff/:b`. | Makes AI Architect changes and scenario results easy to read ("easy comparisons" in the UX criteria). | Medium: a diff overlay |
| **P-6** | **Adopted 2026-12-24 ([D10](#build-status)).** Deliver browser-side settings through `GET /api/meta`: `editor.autosaveIdleMs`, `editor.recentProjects` and the preview debounce in [05](./05-results-and-explanations.md#15-configuration) are platform settings, and `/api/meta` carries an `editor` block resolved from the settings registry. | Meets the "configurable by default" rule without a second configuration path. | A contract change (CONTRACTS §5.1 meta) |
