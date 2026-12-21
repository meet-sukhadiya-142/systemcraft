# Editor and projects (EDT)

> **Module guide** · owner **E2**; **E4** builds the server routes listed here · area: Workspace · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The workspace a user edits in: the app shell, the canvas, palette and inspector, the ID-keyed store with undo, the workload bar, projects and their immutable versions, autosave and history, the project menu, and exports and import.

## 1. Scope

| | |
|---|---|
| **Owns** | The SPA shell and routes, the shared UI kit (`ui/`), the API client, the store (document, selection, view, sync and job pins), canvas, palette, inspector and workload bar; projects, versions, history, diff and head; requirement revisions through the project routes; exports and import; seeded samples and the start-screen hints |
| **Paths** | `apps/web/src/{app/, api/, store/, canvas/, palette/, inspector/, workload/, export/, ui/}`, `apps/web/src/samples/`; `apps/server/src/{services/versions.ts, services/projects.ts, services/project-rows.ts, services/diff.ts, services/apply.ts, http/routes/projects.ts, http/routes/versions.ts, http/routes/import.ts}`, `apps/server/src/services/samples.ts`, `apps/server/seed/` |
| **Not here** | Health colours, panels and the run inspector ([Results](./results.md)); scenario and compare screens ([Scenarios](./scenarios.md)); AI panels ([AI assistant](./ai-assistant.md), [AI decisions](./ai-decisions.md)) |
| **Design authority** | A§6.1–§6.5, A§6.10–§6.11, A§6.14, A§7.3, A§7.6; CONTRACTS §3.1, §5.4, §5.5, §5.11 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| The app shell, routes and shared UI components (`MoneyLink`, `HealthBadge`, `MetricChip`, `OriginLabel`) | [web app structure](#web-app-structure) | Every web module |
| The store and its edit cycle: edit → preview → autosave → acknowledge → rebase; flush; apply pins; leave sequence | [state and data flow](#state-and-data-flow) | Results (preview), Scenarios, AI panels |
| Projects, versions (three save states), history, diff, head; import | CONTRACTS §5.4, §5.5, §5.11 | Every module that pins a version, Jobs (apply), Evaluation (round trip) |
| `ArchitectureExport` (PNG, SVG, PDF, JSON) | CONTRACTS §3.1 | Users; Evaluation (check 7) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Catalog, preview bundle | [Catalog](./catalog.md) | CONTRACTS §5.3 | `fixtures/api/catalog.json`, `fixtures/api/preview-bundle.json` |
| Preview results and verification hashes | [Results](./results.md), [Engine](./engine.md) | CONTRACTS §5.6, §7 | The I1 result fixture |
| Job state and apply | [Jobs](./jobs.md) | CONTRACTS §5.8 | The scripted SSE fixture stream |

## 3. Working independently

- Every UI slice runs against `fixtures/api/*.json` through the API client's fixture mode, so no slice waits for a server route.
- The store's public actions are the seam: other modules call actions, never mutate slices directly.
- Server routes here change together with their CONTRACTS §5 section and `docs/openapi.json` in one PR.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [EDT-01](#edt-01) | App scaffold, session and "Simulated AI" banner | E2 | 2 h | D1 | landed (Day 1 line) | E2-D1-01 |
| [EDT-02](#edt-02) | Project store with grouped undo | E2 | 2 h | D1 | landed (Day 1 line) | E2-D1-02 |
| [EDT-03](#edt-03) | Canvas: nodes, edges, connect and delete | E2 | 3 h | D1 | landed (Day 1 line) | E2-D1-03 |
| [EDT-04](#edt-04) | Catalog-driven palette with drag and drop | E2 | 1.5 h | D1 | landed (Day 1 line) | E2-D1-04 |
| [EDT-05](#edt-05) | Inspector shell with schema-generated forms | E2 | 1.5 h | D1 | landed (Day 1 line) | E2-D1-05 |
| [EDT-06](#edt-06) | Workload bar with peaks and "Assumed" chips | E2 | 2 h | D2 | planned | E2-D2-03 |
| [EDT-07](#edt-07) | Verdict banner, status bar, autosave, verification states and history | E2 | 2 h | D2 | planned | E2-D2-04 |
| [EDT-08](#edt-08) | Project menu | E2 | 0.5 h | D3 | planned | part of E2-D3-05 |
| [EDT-09](#edt-09) | Import route | E4 | 0.25 h | D4 | planned | part of E4-D4-03 |
| [EDT-10](#edt-10) | Exports and import | E2 | 2.5 h | D5 12:30 | planned | E2-D5A-01 |
| [EDT-11](#edt-11) | Seeded samples | E4 | 0.5 h | D3 | planned | part of E4-D3-04 |
| [EDT-12](#edt-12) | Sized seeds | E4 | 0.25 h | D4 | planned | part of E4-D4-03 |
| [EDT-13](#edt-13) | Start screen onboarding | E2 | 0.25 h | D5 12:30 | planned | part of E2-D5A-02 |

## 5. Tests and thresholds

- Web units: ID-keyed store and undo grouping, the edit-cycle race (delayed 201, 409 after a remote delete or reorder), schema forms.
- Server integration: three-state saves, head moves, requirement revisions, import.
- Contract checks 5 (save round trip) and 7 (export and import round trip, with [Evaluation](./evaluation.md)).
- End-to-end: the judge path's editing steps (drag all eight basic components, connect, save, reload, undo).

## 6. Reference

<a id="web-app-structure"></a>
### Web app structure

**Workspace (A§6.14).** Reuse the same project shell, typography, spacing, input labels and status components across editing, simulation and comparison. Keep toolbar actions task-specific. Narrow screens use one drawer at a time and a stacked comparison, with focus returned on close. Pair drag with keyboard placement and named source/target connection actions. Keep formulas, limits and prices out of view code.

```text
apps/web/src/
  app/            main.tsx, App.tsx, routes.tsx (/ = projects start screen, /login, /p/:projectId, /p/:projectId/runs/:runId?pointer=…,
                  /p/:projectId/trace/:traceId, /reference), providers.tsx
  api/            client.ts (fetch wrapper, error envelope → ApiError), queries.ts (TanStack Query hooks per CONTRACTS §5), session.ts
  sse/            jobStream.ts (EventSource with Last-Event-ID resume + backoff), jobStore.ts (events → job state)
  store/          projectStore.ts (slices: doc as ID-keyed maps, selection, view, preview, policy, sync), undo.ts (zundo grouping),
                  pendingEdits.ts (ID-path Immer patches stamped with clientRev; prefix acknowledgement; rebase on 409), toDoc.ts
  workers/        engine.worker.ts (Comlink, CONTRACTS §7), previewClient.ts (seq, debounce, dedupe, stale drop, setPolicy)
  canvas/         Canvas.tsx, nodes/ComponentNode.tsx, edges/FlowEdge.tsx, overlays/{CriticalPath,MissPath}.tsx,
                  connect.ts (edgeId() + resolveEdgeRule), tidy.ts (elkjs)
  palette/        Palette.tsx, PaletteItem.tsx, groups.ts (family order), search.tsx (⌘K)
  inspector/      Inspector.tsx, OverviewPanel.tsx, NodePanel.tsx, EdgePanel.tsx, SchemaForm.tsx (JSON Schema → fields), TierSelect.tsx
  workload/       WorkloadBar.tsx, AdvancedPopover.tsx, AssumedChip.tsx (reads inputOrigins)
  results/        VerdictBanner.tsx, BottleneckBanner.tsx, StatusBar.tsx (Invalid / Unverified / Verified), CostPanel.tsx,
                  LatencyPanel.tsx (path witnesses), PeakTimeline.tsx (engine intervals), EvidencePanel.tsx, Findings.tsx
  scenarios/      ScenarioBar.tsx, basis.ts (view basis → toBasisRequest()), ScaleDialog.tsx, SwapDialog.tsx, SurgeSummary.tsx
  compare/        CompareView.tsx, rows.ts (row definitions and "best value" rules)
  ai/             DraftDialog.tsx, ClarificationForm.tsx, RequirementsChecklist.tsx, AdvisorChat.tsx, ReportView.tsx,
                  ArchitectTimeline.tsx, ApplyFlow.ts (flush → apply → drift dialogs), ReplayPicker.tsx, ReviewerFindings.tsx,
                  JobStateChip.tsx, Rendered.tsx
  run-inspector/  RunInspector.tsx (derivation sheet, deep-linkable), EngineReference.tsx
  trace/          TraceList.tsx, TraceTimeline.tsx, PromptInspector.tsx
  export/         exportImage.ts, exportPdf.ts, exportJson.ts (ArchitectureExport), ImportDialog.tsx
  samples/        SampleMenu.tsx ("Load a sample", D3)
  ui/             shadcn components, HealthBadge.tsx, MoneyLink.tsx, MetricChip.tsx, OriginLabel.tsx
```

<a id="state-and-data-flow"></a>
### State and data flow

| Slice | Shape | Notes |
|---|---|---|
| `doc` | `{ nodesById: Record<string, NodeSpec>; edgesById: Record<string, EdgeSpec>; nodeOrder: string[]; edgeOrder: string[]; workload; constraints; settings; layout; meta }` | **ID-keyed maps**, so every Immer patch path names an entity ID (`['nodesById', 'db', 'config', 'replicas']`), never an array index. `toDoc()` converts to the `ArchitectureDoc` arrays for the worker and the API (order is excluded from `inputHash`) |
| `selection` | `{ nodeIds: string[]; edgeIds: string[] }` | Drives inspector mode (overview / node / edge) |
| `view` | `{ regime: Regime; overlays: { criticalPath: boolean; missPath: boolean }; basis: { versionId: string; multiplier: number; mode: 'sustained' \| 'burst'; durationSec?: number }; scenario: { setId?: string; optionId?: string } }` | `basis` is what the user is looking at (version + surge chip). Scale, swap, compare, advise and Architect use `toBasisRequest(view.basis)` ([CONTRACTS.md](../CONTRACTS.md) §3.4): `surge` omitted at 1×, no `kind`, `durationSec` only for burst, never `null`. Failure diagnostics use the resolved `EngineInput` (§5.6). |
| `preview` | `{ seq: number; inputHash?: string; result?: EngineResult; findings: ComputedFinding[]; coverage: CoverageReport \| null; status: 'idle' \| 'running' \| 'invalid' \| 'stale' }` | From the worker; `stale` while invalid or while a newer edit is pending. Worker findings have no ID or target (errata 2026-12-19) |
| `policy` | `{ requirementRev: number \| null; policyRev: number }` | The confirmed requirement the worker checks against (`setPolicy`) |
| `sync` | `{ projectId; headVersionId; clientRev: number; ackedRev: number; pending: { rev: number; patches: Patch[] }[]; inputOrigins: InputOrigins; editorSessionId: string; previewSeq: number; saving: boolean; lastSaved?: SavedVersion; badge: 'unsaved' \| 'saving' \| 'invalid' \| 'unverified' \| 'verified'; conflict?: Conflict }` | Autosave, the status badge and conflicts. `editorSessionId` is random per page load and `previewSeq` counts within it (finding 24) |
| `jobPins` | `Record<jobId, { clientRev: number; basis: BasisRequest \| null; headVersionId: string; requirementRev: number \| null }>` | What each editor-started job was pinned to, for the apply checks in step 7 (finding 16) |

**Edit cycle (F1/F2).**

1. **Edit.** A user action runs an Immer reducer over the ID-keyed maps. It records patches stamped with `rev = ++clientRev` (grouped for undo) and sets `badge = 'unsaved'`: **a newer edit always clears "Verified"**.
2. **Preview.** `previewClient.submit(input)` runs, skipped when only `layout` changed. The worker `evaluate` fills `preview.result` and the canvas recolours.
3. **Autosave.** After 2 s idle, take a snapshot at `R = clientRev` and call `POST /api/projects/:id/versions` with `{parentId: headVersionId, clientRev: R, doc: toDoc(), inputOrigins, previewSpans}`.
4. **`201` (prefix acknowledgement).** The response echoes `clientRev: R`.
   - Set `headVersionId`, set `ackedRev = R` and drop only the pending entries with `rev ≤ R`. Edits made while the save was in flight stay pending and go into the next autosave, with the new head as parent.
   - **Badge:** `'unsaved'` if `clientRev > R`. Otherwise it follows `state`:
     - `invalid` → **Invalid**;
     - `pending` → **Unverified**; retry `POST /api/engine/runs {projectId, versionId}` once, then offer "Verify";
     - `verified` → **Verified**, but only when `resultHash` equals the worker's result for the same `inputHash`. Otherwise show "Unverified · preview differs"; the server counts the mismatch.
   - **`422 E_BUNDLE_MISSING`** on `/doc/settings/pricingSnapshotId` instead of a `201` (the image no longer has the document's pricing snapshot, so nothing was stored; [CONTRACTS.md](../CONTRACTS.md) §5.5): stop autosave, keep the edits pending and offer "Switch to `meta.versions.pricingSnapshot`", a settings edit that is then saved like any other.
5. **`409 E_STALE_PARENT` (rebase by ID).** Fetch the head document named by `details[].expected` where `field === '/parentId'`, convert it to maps, then apply each pending entry with `rev > ackedRev` in order.
   - A patch whose path names a node or edge **absent from the head** (deleted remotely) is **not applied**. It becomes a reported conflict: "Your change to `cache` conflicts: it was deleted in a newer version", with *Keep mine* (re-add it from your copy) and *Discard mine*.
   - Because paths are IDs, a remote reorder or delete can never redirect an edit to a different node.
   - After resolution, save again with the head as parent.
6. **Before anything server-side that depends on the saved head** — Apply, surge, scale, swap, compare, Architect — flush: if `clientRev > ackedRev`, save and wait for the `201`. If the flush cannot complete (an unresolved conflict), those buttons are disabled with "Resolve your unsaved edits first". The server independently rejects `dirty: true` with `E_UNSAVED_EDITS`.
7. **Apply** (finding 16). Starting a job records its pins in `jobPins`: `clientRev` after the flush, the effective basis, the head and the requirement revision. Apply then works in four steps:
   1. Flush.
   2. **Check again.** If the head, requirement revision or basis now differs from the pins, show the diff and the "re-run or save as my edit" choices instead of calling. A surge-chip change alone counts: a 1× proof is never applied while you look at 3×.
   3. **Call** `POST /api/jobs/:id/apply` with `clientRev` and the current `basis`. The server compares that basis with the proof.
   4. **On the `201`,** adopt the new head, then rebase every pending entry with `rev >` the sent `clientRev` onto the applied version by entity ID, exactly as in step 5. Edits typed during the call are kept and saved next; they are never overwritten. A scale option is applied only while `view.basis` and the head equal its scenario set's basis.
8. **Leaving a project** (errata 2026-12-19). Opening another project, "All projects", "New project" and logout run one leave sequence:
   1. **Freeze.** The canvas, inspector and workload bar become read-only under "Saving before switching…", and editing shortcuts are ignored, so no new edit can start.
   2. **Drain.** Await any save already in flight, then save again while `clientRev > ackedRev`, until the latest revision is acknowledged. A `409` rebases as in step 5 and saves again.
   3. **Leave or stay.** When everything is acknowledged, leave. If a save fails, or a conflict needs a decision, unfreeze, stay in the project and show "Your last edits are not saved". *Retry* runs the drain again. *Discard and leave* drops the pending entries, then leaves.
   - A `beforeunload` guard warns while `clientRev > ackedRev` or a save is in flight.
   - **Late responses are ignored.** Every request is tagged in memory with the `editorSessionId` that made it. A response that arrives after the store moved to another project or session never touches the new store.
   - **Opening a project** replaces the store from `GET /api/projects/:id` and its head version: a new `editorSessionId`, `clientRev = ackedRev = 0`, an empty undo history, an empty `jobPins`, and `view.basis` at the head and 1×. The worker policy comes from the project's current requirement in that response: `setPolicy({ requirement, traits: requirement?.traits ?? [] })`, with `policy.requirementRev = requirement?.rev ?? null`. Older states come from the History drawer, not undo.
   - **Background jobs.** The previous project's SSE streams close; its jobs keep running on the server, and the trace list shows them on return. A job started before leaving is re-read with `GET /api/jobs/:id`: its stored pins (`versionId`, `destinationHeadVersionId`, `requirementRev` and `basis`, the surge included) replace the lost `jobPins` for the step 7 checks.
     - **Surge basis.** A reopened editor starts at 1×. If the job's `basis` differs from `toBasisRequest(view.basis)` (for example a 3× Architect result), Apply stays disabled with "Computed at 3× on v12". A "View at 3×" action sets the surge chip to the job's basis while its version is still the head, after which the normal checks run. Otherwise the user re-runs at the current view.
     - Any other drift shows the usual dialog.

**UI rules (apply everywhere).**

- Health: Healthy (green ✓), Warning (amber ⚠), Critical (red ✖), Idle (grey), Elastic (blue ∞); always with text.
- Money: `MoneyLink` renders micro-USD as dollars to cents with a link, or a popover listing every contributing price with its official URL and retrieval date (G7). An unavailable cost renders "cost unavailable · <missing price ID>", never `$0`. A **cost exclusion** (for example DNS queries without `queriesPerMonth`) is listed as "not costed: <reason>".
- AI text: only `RenderedAnswer` segments from the API. Metric segments render as `MetricChip` (click → run inspector; a delta chip opens both runs), prices as `MoneyLink`, citations as card popovers. Never `dangerouslySetInnerHTML`.
- Origin: every AI panel and export shows `OriginLabel` (Simulated / Live / Replayed) and the job's actual LLM charge (`unknown` when null).
- Accessible names on nodes: "Orders DB, RDS PostgreSQL, 1 instance, 80% utilised on CPU, Warning".

<a id="versions-runs-and-apply"></a>
### Versions, canonical runs and apply (A§7.3, A§7.6)

**Save** (`services/versions.ts`, [CONTRACTS.md](../CONTRACTS.md) §5.5):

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
       dropped > 0 or fromSeq skips the last stored seq of that editor session   -- durable before the 201 (finding 24)
   COMMIT
5. respond with state = invalid (error issues) | verified (a run exists for (project, input_hash)) | pending (runError), echo clientRev;
   count preview–canonical hash mismatches
```

- **Version → run association.** A version is tied to its run by `(project_id, input_hash)`; `graph_versions.run_id` is only a derived cache. `GET /api/versions/:vid` resolves `state`, `runId` and `resultHash` through the input hash at read time and fills the cache. A `pending` version therefore becomes `verified` as soon as `POST /api/engine/runs {versionId}` stores the run, without a second version.
- **Undo and restore.** `PUT /api/projects/:id/head` uses the same row lock and checks `expectedHeadVersionId`, otherwise `409 E_HEAD_CHANGED`.
  - It also moves `projects.requirement_rev` back to the target version's `requirement_rev`, unless a `source: 'user'` requirement revision was created after the version being undone. In that case the requirement is kept and the response carries a notice.
  - This is how undoing a draft also undoes its proposed requirement. The web app sends every undo and redo of an applied AI result through this route (finding N2).
- **Diff.** `GET /api/versions/:a/diff/:b` compares canonical documents, excluding layout, by node and edge ID.
- **Explicit runs** (finding N1). `POST /api/engine/runs` uses the same lookup-or-evaluate path, keyed by the hash of the **resolved** input (`canonicalise({doc, scenario})`). `versionId` together with `scenario` is rejected with `422 E_VALIDATION`, so a 3× evaluation can never be stored under, or verify, a pending 1× version. An invalid graph returns `422 E_GRAPH_INVALID` with `Issue[]` and creates no `engine_runs` row.
- **Derivations.** Served by `engine.explain(result, pointer)` on the stored result; an unknown pointer returns 404.

**Apply** (`services/apply.ts`, `POST /api/jobs/:id/apply`, [CONTRACTS.md](../CONTRACTS.md) §5.8 apply rules). One transaction locks the job row, then the project row:

1. **Unsaved edits.** `dirty: true` → `409 E_UNSAVED_EDITS`.
2. **Proposal state.** The job's proposal must be `checked`; the job itself may still be running its explanation or review. A missing proposal, or an `applied` or `superseded` one, → `409 E_JOB_STATE`.
3. **Drift** is computed against the proposal's pins: its `destination_head_id` (the head pinned at submission) vs the current head vs `expectedHeadVersionId`; the job's `requirement_rev` vs the project's; and, for an Architect `improve` result, the proof's `basis_id` vs the basis resolved from the request's `basis`. A surge-only change of view is therefore drift even though the head is unchanged (finding 16).
   - **Architect with drift** → `409 E_PROOF_STALE` with the diff. The proof is never reused: the client either submits a new Architect job or saves the proposed doc as a user edit through the versions route.
   - **Draft with drift** without `confirmChangedHead` → `409 E_HEAD_CHANGED` with the diff and the requirement change. With confirmation, re-run G1–G3 (validate and canonical run) and G4 against the current head and requirement before inserting.
4. **Architect results** additionally need `search.status = OPTIMAL`, a stored certificate, a strict improvement over the pinned baseline run, eligibility and a priced baseline.
5. **Insert.** Insert the single version with the proposal's `version_origin` and `input_origins` (finding 04), `job_id`, `input_hash` and `requirement_rev`, and the proposal's `diff_summary` as its `change_summary` (errata 2026-12-21), as a child of the destination head. Move the head, set the proposal to `applied` with `applied_version_id`, and echo `clientRev`.
   - A draft's (or a `from_proposal` result's) `proposedRequirement` becomes a new revision numbered from `requirement_rev_seq` (`source: 'draft'`, `confirmed: false`) in the same transaction, and the version records that new revision. A `from_proposal` apply also marks the draft's proposal `superseded`.
   - A repeated apply → `409 E_JOB_STATE`.

**Confirmed requirement** (`PUT /api/projects/:id/requirement`, [GD-22]):

1. Lock the project row and compare `expectedRev` with the current pointer; a mismatch returns `409 E_STALE_REQUIREMENT`.
2. Validate the capability and trait IDs against the knowledge bundle.
3. Allocate `rev = requirement_rev_seq + 1` with `UPDATE projects SET requirement_rev_seq = requirement_rev_seq + 1 … RETURNING`, insert `requirement_revisions (rev, source 'user')` and move `projects.requirement_rev` (finding N2). The counter never goes back, so revision 3 → apply 4 → undo to 3 → edit gives 5, and 4 stays readable through `GET /api/projects/:id/requirements/4`.
4. Return the revision, the G4 coverage of the head's run and the G5 findings recomputed with a policy built from the new revision.

Engine runs are untouched, because the requirement is not part of the engine input.

## 7. Slice specifications

<a id="edt-01"></a>
<a id="e2-d1-01"></a>
### EDT-01 · App scaffold, session and "Simulated AI" banner (2 h)

*Was E2-D1-01 · assignee E2 · landed on the Day 1 line*

- **What.** Vite + React 19 + TS app; Tailwind + shadcn setup; routes; `api/client.ts` that maps non-2xx responses to `ApiError {status, code, message, details, nodeId, edgeId, requestId, retryAfterSec}` ([CONTRACTS.md](../CONTRACTS.md) §4: the envelope plus the `x-request-id` header and, on `429`, the `Retry-After` wait); login screen calling `POST /api/session`; `GET /api/meta` on start.
- **Behaviour.** No session → `/login`; wrong code shows the server message; `aiMode === 'simulated'` shows a persistent banner "Simulated AI — responses are synthetic and are not evidence of model quality" on every page; `appEnv` and versions shown in the footer.
- **Edge cases.** `429` on login shows the retry delay; expired session mid-work redirects to login and preserves the unsaved document in memory.
- **Acceptance.** Playwright: login with the team code reaches the start screen; banner visible on preview.

<a id="edt-02"></a>
<a id="e2-d1-02"></a>
### EDT-02 · Project store with grouped undo (2 h)

*Was E2-D1-02 · assignee E2 · landed on the Day 1 line*

- **What.** A Zustand store with the slices in §3.
  - `doc` is held as **ID-keyed maps**, with `toDoc()` / `fromDoc()` converters.
  - Immer producers emit patches whose paths are entity IDs, each stamped with `clientRev`.
  - zundo history is limited to the `doc` slice, with grouping helpers `beginGroup(label)` / `endGroup()`.
- **Grouping rules.** A drag is one step (committed on drag end). Typing in a field is one step per committed value. A multi-select delete is one step. Undo and redo also stamp a new `clientRev`, so they are saved like any edit.
- **AI apply is a server step** (finding N2). It is exactly one history entry labelled with the job kind ("Architect applied 4 changes"). Its undo and redo call `PUT /api/projects/:id/head` (back to the parent version, or forward to the applied one), never a local patch plus autosave, because only that route moves the requirement pointer. Local edits made after the apply are undone first, as usual. After the response the store reloads the head document. It fetches the returned revision (`GET /api/projects/:id/requirements/:rev`, or none when `requirementRev` is `null`) and calls `setPolicy({ requirement, traits: requirement?.traits ?? [] })`, then `recheckPolicy`; the worker never receives a bare revision number.
- **Shortcuts.** ⌘Z / ⇧⌘Z, Delete, ⌘D duplicate, `S`/`A` toggle sync/async on the selected edge, `L` tidy, `F` fit, `?` help.
- **Tests** (Vitest):
  - **Undo:** undo restores the exact previous `doc` (deep equal after `toDoc()`) for add, connect, configure, delete and AI apply; redo after a new edit is cleared.
  - **AI undo and requirement revisions** (fake API): from revision 3, apply a draft (revision 4), undo (a `PUT head` call, pointer back to 3), then edit the requirement. The new revision is **5**, and revision 4 is still readable.
  - **Edit-cycle race** ([state and data flow](#state-and-data-flow), with a fake API):
    1. Edit `db` replicas (rev 5) and start save S1 with S1 delayed.
    2. Edit the cache hit ratio (rev 6).
    3. S1 returns `201 {clientRev: 5}`. Rev 6 is still pending and the badge is `unsaved`.
    4. A second tab deletes `cache` and reorders the nodes, so the next save gets `409`.
    5. The rebase keeps the `db` change, reports a conflict for the `cache` edit and modifies no other node.

<a id="edt-03"></a>
<a id="e2-d1-03"></a>
### EDT-03 · Canvas: nodes, edges, connect and delete (3 h)

*Was E2-D1-03 · assignee E2 · landed on the Day 1 line*

- **What.** `Canvas.tsx` with React Flow controlled by `doc`; `ComponentNode` (icon, label, configuration summary: variant, tier × replicas or key setting, health placeholder, findings badge, inline −/+ replicas); `FlowEdge` (sync solid, async dashed, arrowheads). Reuse the minimap, fit, tidy auto-layout and keyboard controls.
- **Connect behaviour.** Dragging from a handle creates an edge with inferred defaults:
  - `mode` = the first mode of the rule `resolveEdgeRule(catalog.edgeRules, source, target)` returns. In practice that is async into and out of buffers and fan-outs and from schedulers, and sync otherwise ([COMPONENT-TAXONOMY.md](../COMPONENT-TAXONOMY.md) §3). With no rule the mode is `sync`;
  - `carries: 'auto'`;
  - ID = `edgeId(source, target, takenEdgeIds)` ([CONTRACTS.md](../CONTRACTS.md) §3.1), e.g. `client__gw`, then `client__gw_2`. Never build IDs by string concatenation.

  A pair with no matching rule, or a mode the matching rule does not list (for example a sync edge out of a scheduler), still connects but immediately shows the `E_EDGE_PAIR` issue on the edge. Validation never blocks editing (A§6.2).
- **Edge cases.** Self-connections are rejected by the UI; deleting a node deletes its edges in the same undo step; position-only changes never trigger the worker.
- **Acceptance.** Playwright: drag four components, connect them, delete one; node count, edges and slug edge IDs are correct; undo restores.

<a id="edt-04"></a>
<a id="e2-d1-04"></a>
### EDT-04 · Catalog-driven palette with drag and drop (1.5 h)

*Was E2-D1-04 · assignee E2 · landed on the Day 1 line*

- **What.** `Palette` from `GET /api/catalog`, which serves E1's catalog through `loadBundles` ([CAT-01](./catalog.md#cat-01), wired by [PLT-05](./platform.md#plt-05)); component tests use `fixtures/api/catalog.json`, generated from the same data: the 13 P0 stub variants labelled `fixture: true`.
  - Groups by family in A§5.2 order; each family expands into its capability levels (e.g. Load balancer ▸ DNS · L4 NLB · L7 ALB · Global).
  - A filter box and ⌘K search over label, family and variant ID.
  - Dragging to the canvas creates a node with `defaults` and `defaultTier`.
- **Rules.**
  - Only **selectable** `P0` and `P0-lite` variants are draggable (the catalog route's derived `selectable` flag, CONTRACTS §3.2 and §5.3), plus, until entries are delivered, `fixture: true` stub entries labelled as fixture data (CONTRACTS §3.2 "Fixture entries").
  - `P1`/`P2` entries and incomplete variants appear under "More (catalog only)" with their priority tag and are not draggable.
  - Each item shows the default tier's capacity, base latency and starting monthly price from `palettePrices`, with its source in a tooltip: "Organiser chart · `sql.small`" plus the official AWS link, or "AWS reference" plus the offer link (A§5.15). `monthlyMicroUsd: null` with `missingPriceIds` shows "price unavailable"; a usage-priced row (`tier: null`, no `missingPriceIds`) shows "usage-priced" with its unit-price sources, not "price unavailable" ([CONTRACTS.md](../CONTRACTS.md) §5.3).
- **Acceptance.** All 8 required types plus the other P0 items are draggable on D1; P0-lite appear when E4's D3 data lands.

<a id="edt-05"></a>
<a id="e2-d1-05"></a>
### EDT-05 · Inspector shell with schema-generated forms (1.5 h)

*Was E2-D1-05 · assignee E2 · landed on the Day 1 line*

- **What.**
  - `Inspector` switches between Overview, Node and Edge by selection.
  - `SchemaForm` turns the variant's JSON Schema into fields: number with min/max/step and unit, enum → select, boolean → switch, nested objects → sections.
  - `TierSelect` lists tiers with vCPU, memory, per-instance capacity and a price link.
  - `EdgePanel` offers mode, carries, routing (split weight / fan-out share), calls per request, retry policy (advanced), hop latency, payload override, Reverse and Delete. **Reverse** replaces the edge with a new one whose ID is `edgeId(target, source, taken)`, in one undo step; an edge ID is never edited in place.
- **Validation.** Client-side Zod (from the same schema) shows the error under the field (`E_CONFIG_RANGE`); the value is still stored so the user can fix it (the graph becomes invalid, not the form). Label and name inputs pass through `sanitiseLabel()` (`packages/domain`) before entering `doc`, because the schema rejects control characters ([CONTRACTS.md](../CONTRACTS.md) §3.1).
- **Acceptance.** Editing replicas, tier and hit ratio updates `doc`; invalid values show inline errors; the Node panel's "Load", "Latency" and "Cost" sections render placeholders until D2–D3.

<a id="edt-06"></a>
<a id="e2-d2-03"></a>
### EDT-06 · Workload bar with peaks and "Assumed" chips (2 h)

*Was E2-D2-03 · assignee E2 · due D2*

- **What.**
  - `WorkloadBar` keeps the five brief controls always visible: RPS, read share (writes shown as 1 − reads), payload KB, monthly budget and max latency.
  - `AdvancedPopover` holds the rest:
    - peak multiplier, duration and peaks per month;
    - async target and the shedding what-if;
    - batch volume, records per file and window, when a batch source exists;
    - feasibility mode, availability zones and free tier (off);
    - snapshot ID and date, read-only.
- **Assumed chips.** A chip appears for every pointer whose `inputOrigins` value is `assumed`, `profile_default`, `draft` or `sample`, and for every entry in `result.assumptionsApplied`. It names the source.
  - Clicking it explains the value and offers "Use as my value", which sets that pointer's origin to `user`. The number does not change, so the engine hash does not change either.
  - Origins are saved with every version and exported.
- **Validation.** Same ranges as [CONTRACTS.md](../CONTRACTS.md) §3.1 (RPS up to 10,000,000). Out-of-range values show `E_WORKLOAD_RANGE` inline.
- **Acceptance.** Playwright: changing each of the five controls changes at least one displayed engine output (R1.4). Confirming an assumed 2 KB keeps the result identical and flips the chip to "Your value".

<a id="edt-07"></a>
<a id="e2-d2-04"></a>
### EDT-07 · Verdict banner, status bar, autosave, verification states and history (2 h)

*Was E2-D2-04 · assignee E2 · due D2*

- **What.**
  - **`VerdictBanner`:** one chip per check for the selected regime (RPS, budget, latency) with its margin. Clicking a failing chip selects the limiting node. Budget `UNAVAILABLE` shows the missing price, not red; with another failing check it shows "INFEASIBLE (cost unavailable)".
  - **`StatusBar`:** counts, monthly cost, and the **three verification states** from the save response: **Invalid** (issues count; click lists them), **Unverified** (`pending`: one automatic retry of `POST /api/engine/runs {projectId, versionId}`, then a "Verify" button) and **Verified**. "Saving…" and "Unsaved changes" show while `clientRev > ackedRev`.
  - **Autosave** per §3. It attaches the buffered preview evaluations as `previewSpans {editorSessionId, fromSeq, spans, dropped}` (≤ 200 per request, oldest dropped first and counted in `dropped`; `seq` counts per editor session) and clears a batch only after the `201`. The server stores the batch in the save's own transaction, so a `201` means it is durable, and a resent batch is deduplicated ([CONTRACTS.md](../CONTRACTS.md) §5.5, finding 24).
  - **History drawer** (`GET /api/projects/:id/versions`) with restore (`PUT /api/projects/:id/head`). A restore that keeps the requirement shows the server's notice.
  - **Leave guard** ([state and data flow](#state-and-data-flow) step 8): a router blocker flushes before any navigation away from `/p/:projectId`, and a `beforeunload` handler warns while edits are unsaved. The D3 project menu reuses both.
- **Acceptance.**
  - After an edit and 2 s idle, the badge turns "Verified" when the server and worker hashes match.
  - An edit made while the save is in flight keeps the badge at "Unsaved changes".
  - A forced stale parent (two tabs) triggers the rebase path without losing edits.
  - A save answered with `state: "pending"` adopts the returned version as the new parent, shows "Unverified", and turns "Verified" after the retried run without creating a second version.
  - An invalid save shows "Invalid".
  - Restoring an older version moves the head and the canvas.
  - Edit project A, then navigate to project B within 2 s: A's edit is saved first, and reopening A shows it at the head with an empty undo history.
  - Navigating while a save is in flight freezes editing, drains every pending revision, including one typed just before the freeze, and only then opens B.
  - Closing the tab with unsaved edits shows the browser's leave warning.

<a id="edt-08"></a>
### EDT-08 · Project menu (0.5 h)

*Split from E2-D3-05 (the rest: [AIA-09](./ai-assistant.md#aia-09)) · assignee E2 · due D3*

- **Project menu (minimal)** (errata 2026-12-19). It replaces the planned sample-only menu and reuses its project-creation call.
  - The header "Project ▾" shows the current name, the 8 most recent projects, "All projects", "New project" and "Rename". The recent projects are the first 8 rows of the `['projects', 'list']` infinite query's first page, with no separate request or cache (CONTRACTS §5).
  - "New project" calls `POST /api/projects {name: "Untitled architecture", sample: null}`. "Rename" calls `PATCH /api/projects/:id`: optimistic, rolled back on error, with `E_TEXT_LIMIT` shown inline.
  - "Load a sample ▸" lists the seeded samples (I1, B3, B4, B5, B6, B10-01; CONTRACTS §5.4) and calls `POST /api/projects {name, sample}`; samples appear as E4 seeds them.
  - The `/` route shows every project, 50 per page, with "Load more" following `next` until it is `null`, de-duplicated by `projectId`, plus Open and Rename (CONTRACTS §5.4).
  - Every switch goes through [state and data flow](#state-and-data-flow) step 8. It needs C3.5; the full onboarding screen comes in [EDT-13](#edt-13).
- **Acceptance.**
  - C3.5 in [ROADMAP.md](../ROADMAP.md).
  - Create projects A and B from the menu, edit A, switch to B and back: A shows its last edit. Renaming A moves it to the top of the list, and a 61-code-point name is refused inline.

<a id="edt-09"></a>
### EDT-09 · Import route (0.25 h)

*Split from E4-D4-03 (the rest: [JOB-05](./jobs.md#job-05), [SCN-09](./scenarios.md#scn-09), [EDT-12](#edt-12), [KNW-09](./knowledge.md#knw-09)) · assignee E4 · due D4*

- **What.**
  - **Import.** `POST /api/import` per [CONTRACTS.md](../CONTRACTS.md) §5.11:
    - the `ArchitectureExport` envelope (`mediaType`, `formatVersion`);
    - graph errors → `422 E_GRAPH_INVALID` with issues;
    - `inputOrigins` and the requirement are preserved;
    - the nearest-variant suggestion is the smallest edit distance among catalog IDs.
- **Tests.**
  - **Export → import** gives an identical `inputHash` and `resultHash`, and an assumed and a user-confirmed equal value keep their origins (CONTRACTS §10 check 7).
  - An unknown variant → 422 with a suggestion; a missing bundle → `422 E_BUNDLE_MISSING`; an invalid graph → `422 E_GRAPH_INVALID`.

<a id="edt-10"></a>
<a id="e2-d5a-01"></a>
### EDT-10 · Exports and import (2.5 h)

*Was E2-D5A-01 · assignee E2 · due D5 12:30*

- **Shared input.** Start screen → Import design → preview the supported SystemCraft JSON → import with `projectId: null`. Report incompatible inputs without redrawing them. After a verified import offer "Optimise this design", never an automatic draft.
- **Sharing.** Export JSON for editing or an image/PDF for reading. Review sensitive content first. Never grant access through a file. Only include a current checked report; omit stale narrative and preserve the evidence origin.
- **PNG/SVG.** Render an off-screen export viewport that fits the full graph, including off-screen nodes, with directional edges, health text, icons and the legend, using `html-to-image`. Omit prices on images rather than lose their citations.
- **PDF** (jsPDF + autotable). Contents:
  - the diagram image; the workload, constraints and peaks, with each value's origin (user / assumed / …);
  - the verdict per regime and the node metrics;
  - cost lines with **clickable** official links (`doc.link`) and the snapshot date;
  - assumptions and capacity sources;
  - the decision report for this version only.

  **Every metric** in the PDF links to the run inspector deep link (`/p/:projectId/runs/:runId?pointer=…`). A saving shows its `from` and `to` values, each with its own link.
- **JSON.** Download an `ArchitectureExport` envelope ([CONTRACTS.md](../CONTRACTS.md) §3.1): `mediaType`, `formatVersion`, `doc`, `inputOrigins`, `versions`, `digests`, `requirement` and `verification`. The doc itself stays strict, with no extra keys.
- **Import dialog** → `POST /api/import {projectId, name, file}`. It shows `E_GRAPH_INVALID` issues, `E_BUNDLE_MISSING` (naming the missing version) and `E_UNKNOWN_VARIANT` (with the suggestion).
- **Duplicate project (P1: only if every P0 item is green; not in these hours).** "Duplicate" in the project menu runs the drain of §3 step 8 to save pending edits ([CONTRACTS.md](../CONTRACTS.md) §5.4).
  - It is disabled, with the tooltip "Fix the graph issues before duplicating", while the preview reports the diagram invalid (`preview.status === 'invalid'`) or the last saved head is `invalid`.
  - It then re-reads the saved head's state, because the last edits may have changed it. `invalid` stops with "Fix the graph issues before duplicating". `pending` exports with `verification: null`. `verified` exports its hashes.
  - It builds the `ArchitectureExport` with the JSON exporter above and calls `POST /api/import {projectId: null, name, file}`, where `name` is the original truncated to 53 code points plus " (copy)". It then opens the new project.
  - A `503 E_ENGINE_TIMEOUT` from the import creates nothing and offers Retry.
- **Acceptance.** With E4, using Playwright PDF link inspection:
  - exported JSON re-imported gives the same `inputHash` and `resultHash`;
  - an assumed 2 KB and a user-confirmed 2 KB keep their origins through the round trip;
  - every PDF price link opens the official page, and every PDF metric link opens the run inspector with the same value;
  - a saving in the report links to both original values in the UI and in the PDF.

<a id="edt-11"></a>
### EDT-11 · Seeded samples (0.5 h)

*Split from E4-D3-04 (the rest: [SCN-02](./scenarios.md#scn-02), [KNW-04](./knowledge.md#knw-04)) · assignee E4 · due D3*

- **Samples.** `pnpm samples:build` ([Knowledge: knowledge artefacts](./knowledge.md#knowledge-artefacts), as-built documents with failed checks where sizing finds nothing) and the startup seed upsert. Enable `sample` for I1, B3, B4, B5, B6 and B10-01 in `POST /api/projects`. Today the B.3–B.6 seeds are the **declared fixtures** of §4.1 (labelled in the menu); the sized seeds replace them on D4.
- **Acceptance.**
  - C3.5: copies of I1, B.3, B.5 and B10-01 compute without validation errors (B.3 and B.5 from their declared fixtures); B.3 shows its gateway-throughput failure.
  - The clean-database sample test ([Knowledge: knowledge artefacts](./knowledge.md#knowledge-artefacts)) passes.

<a id="edt-12"></a>
### EDT-12 · Sized seeds (0.25 h)

*Split from E4-D4-03 (the rest: [JOB-05](./jobs.md#job-05), [SCN-09](./scenarios.md#scn-09), [EDT-09](#edt-09), [KNW-09](./knowledge.md#knw-09)) · assignee E4 · due D4*

- **Sized seeds.** E1's `sizeAll` merged at D3 18:00: run `pnpm samples:build` and commit the as-built B.3–B.6 seeds with their synthetic sink limits ([Knowledge: knowledge artefacts](./knowledge.md#knowledge-artefacts)), replacing the declared fixtures. From today CI regenerates them and fails if they are stale or fail full validation.

<a id="edt-13"></a>
### EDT-13 · Start screen onboarding (0.25 h)

*Split from E2-D5A-02 (the rest: [JOB-08](./jobs.md#job-08)) · assignee E2 · due D5 12:30*

- **Onboarding.** The start screen (`/`) lists your projects (Open, Rename; the D3 list) above "Describe it" (the start-screen draft sequence in [AIA-09](./ai-assistant.md#e2-d3-05)), "Load a sample" (the D3 menu) and "Blank canvas", plus an empty-canvas hint, the legend and the shortcut sheet (`?`).
