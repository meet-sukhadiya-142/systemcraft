# Developer 2 (E2) · Frontend lead

> Your files: everything in `apps/web`:
>
> - shell, store (ID-keyed, with `clientRev` acknowledgement and rebase), canvas, palette and inspector;
> - workload bar, results and bottleneck cues, peak timeline (rendering the engine's intervals);
> - scenarios at an explicit basis, and compare;
> - AI panels: clarification form, apply flow, replay picker;
> - run inspector, trace view, exports (`ArchitectureExport`), and the preview worker with its policy channel.
>
> You also own the Playwright end-to-end suite and the demo path, and you author the B3 holdout requirements (P1, because you write no prompts or rules). Design authority: A§6 in [ARCHITECTURE.md](../ARCHITECTURE.md), including the 2026-12-18 errata. Contracts: [CONTRACTS.md](./CONTRACTS.md). Day expectations: [DAILY-PLAN.md](./DAILY-PLAN.md). Nothing here is implemented yet.

## 1. Role summary

| Aspect | Detail |
|---|---|
| Primary ownership | The whole user experience: editing, instant preview, results, scenarios, AI panels, provenance, exports |
| Secondary responsibilities | Playwright E2E suite and judge-path tests; performance and accessibility measurements; demo driver (presenter); B3 holdout author (P1); second reviewer of all of E3's pattern cards and 4 of E4's P0-lite cards in the 18:30 review slot, following the A§10.4.3 review step (DAILY-PLAN §2, errata 2026-12-19) |
| Technologies | React 19, Vite, TypeScript strict, `@xyflow/react`, Zustand + Immer + zundo, TanStack Query, Comlink, elkjs (tidy), Tailwind + shadcn/ui (Radix), Recharts, html-to-image, jsPDF + jspdf-autotable, Vitest + Testing Library, Playwright |
| Hard constraints | **Imports:** `apps/web` may import `domain`, `catalog`, `knowledge`, `engine`, `quality`, `optimizer` and `scenarios`; **never** `ai` or `llm` (A§4.4). **Numbers:** every number shown comes from an engine result, a scenario set or a rendered AI segment that links to its source. Never format a number from model text, and never recompute an engine quantity in React (paths, timeline and deltas are engine outputs). **Health** is always colour + icon + text |
| Depends on | **E3:** I1 result and scenario fixtures (D1 13:00); fixture job outputs (D3–D4). **E1:** real engine with path witnesses and timeline (D1–D3); scenarios (D4). **E4:** catalog, projects, versions and preview-bundle routes (D1); jobs + SSE (D3); traces, import, search records (D4); recordings with judge publishing (D5A; the picker runs on fixtures from D4) |
| Consumed by | Judges and the demo; E4's E2E gate before each deploy |
| Integration duties | Use only the endpoints and query keys in [CONTRACTS.md](./CONTRACTS.md) §5 and the worker contract in §7. Create every edge ID with `edgeId()` and check pairs with `resolveEdgeRule`. Report any contract gap the same day |
| Testing duties | **Component tests:** store (including the edit-cycle race below), forms, renderers. **Playwright E2E**, growing daily (DAILY-PLAN §1): drag all eight basics, five controls, draft → clarify → apply → edit → scenarios at a basis → report → Architect → undo, exports with origins and PDF metric links, re-import hash, trace, replay. **Performance script:** commit-to-paint p95 < 50 ms at 100 nodes, 60 fps |

## 2. App structure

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

## 3. State and data flow

| Slice | Shape | Notes |
|---|---|---|
| `doc` | `{ nodesById: Record<string, NodeSpec>; edgesById: Record<string, EdgeSpec>; nodeOrder: string[]; edgeOrder: string[]; workload; constraints; settings; layout; meta }` | **ID-keyed maps**, so every Immer patch path names an entity ID (`['nodesById', 'db', 'config', 'replicas']`), never an array index. `toDoc()` converts to the `ArchitectureDoc` arrays for the worker and the API (order is excluded from `inputHash`) |
| `selection` | `{ nodeIds: string[]; edgeIds: string[] }` | Drives inspector mode (overview / node / edge) |
| `view` | `{ regime: Regime; overlays: { criticalPath: boolean; missPath: boolean }; basis: { versionId: string; multiplier: number; mode: 'sustained' \| 'burst'; durationSec?: number }; scenario: { setId?: string; optionId?: string } }` | `basis` is what the user is looking at (version + surge chip). Scale, swap, compare, advise and Architect use `toBasisRequest(view.basis)` ([CONTRACTS.md](./CONTRACTS.md) §3.4): `surge` omitted at 1×, no `kind`, `durationSec` only for burst, never `null`. Failure diagnostics use the resolved `EngineInput` (§5.6). |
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
   - **`422 E_BUNDLE_MISSING`** on `/doc/settings/pricingSnapshotId` instead of a `201` (the image no longer has the document's pricing snapshot, so nothing was stored; [CONTRACTS.md](./CONTRACTS.md) §5.5): stop autosave, keep the edits pending and offer "Switch to `meta.versions.pricingSnapshot`", a settings edit that is then saved like any other.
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

---

## 4. Day 1 · shell, store, canvas, palette, inspector

<a id="e2-d1-01"></a>
### E2-D1-01 · App scaffold, session and "Simulated AI" banner (2 h)

- **What.** Vite + React 19 + TS app; Tailwind + shadcn setup; routes; `api/client.ts` that maps non-2xx responses to `ApiError {status, code, message, details, nodeId, edgeId, requestId, retryAfterSec}` ([CONTRACTS.md](./CONTRACTS.md) §4: the envelope plus the `x-request-id` header and, on `429`, the `Retry-After` wait); login screen calling `POST /api/session`; `GET /api/meta` on start.
- **Behaviour.** No session → `/login`; wrong code shows the server message; `aiMode === 'simulated'` shows a persistent banner "Simulated AI — responses are synthetic and are not evidence of model quality" on every page; `appEnv` and versions shown in the footer.
- **Edge cases.** `429` on login shows the retry delay; expired session mid-work redirects to login and preserves the unsaved document in memory.
- **Acceptance.** Playwright: login with the team code reaches the start screen; banner visible on preview.

<a id="e2-d1-02"></a>
### E2-D1-02 · Project store with grouped undo (2 h)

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
  - **Edit-cycle race** (§3, with a fake API):
    1. Edit `db` replicas (rev 5) and start save S1 with S1 delayed.
    2. Edit the cache hit ratio (rev 6).
    3. S1 returns `201 {clientRev: 5}`. Rev 6 is still pending and the badge is `unsaved`.
    4. A second tab deletes `cache` and reorders the nodes, so the next save gets `409`.
    5. The rebase keeps the `db` change, reports a conflict for the `cache` edit and modifies no other node.

<a id="e2-d1-03"></a>
### E2-D1-03 · Canvas: nodes, edges, connect and delete (3 h)

- **What.** `Canvas.tsx` with React Flow controlled by `doc`; `ComponentNode` (icon, label, configuration summary: variant, tier × replicas or key setting, health placeholder, findings badge, inline −/+ replicas); `FlowEdge` (sync solid, async dashed, arrowheads). Reuse the minimap, fit, tidy auto-layout and keyboard controls.
- **Connect behaviour.** Dragging from a handle creates an edge with inferred defaults:
  - `mode` = the first mode of the rule `resolveEdgeRule(catalog.edgeRules, source, target)` returns. In practice that is async into and out of buffers and fan-outs and from schedulers, and sync otherwise ([COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md) §3). With no rule the mode is `sync`;
  - `carries: 'auto'`;
  - ID = `edgeId(source, target, takenEdgeIds)` ([CONTRACTS.md](./CONTRACTS.md) §3.1), e.g. `client__gw`, then `client__gw_2`. Never build IDs by string concatenation.

  A pair with no matching rule, or a mode the matching rule does not list (for example a sync edge out of a scheduler), still connects but immediately shows the `E_EDGE_PAIR` issue on the edge. Validation never blocks editing (A§6.2).
- **Edge cases.** Self-connections are rejected by the UI; deleting a node deletes its edges in the same undo step; position-only changes never trigger the worker.
- **Acceptance.** Playwright: drag four components, connect them, delete one; node count, edges and slug edge IDs are correct; undo restores.

<a id="e2-d1-04"></a>
### E2-D1-04 · Catalog-driven palette with drag and drop (1.5 h)

- **What.** `Palette` from `GET /api/catalog`, which serves E1's catalog through `loadBundles` (E1-D1-02, wired by E4-D1-05); component tests use `fixtures/api/catalog.json`, generated from the same data: the 13 P0 stub variants labelled `fixture: true`.
  - Groups by family in A§5.2 order; each family expands into its capability levels (e.g. Load balancer ▸ DNS · L4 NLB · L7 ALB · Global).
  - A filter box and ⌘K search over label, family and variant ID.
  - Dragging to the canvas creates a node with `defaults` and `defaultTier`.
- **Rules.**
  - Only **selectable** `P0` and `P0-lite` variants are draggable (the catalog route's derived `selectable` flag, CONTRACTS §3.2 and §5.3), plus, until entries are delivered, `fixture: true` stub entries labelled as fixture data (CONTRACTS §3.2 "Fixture entries").
  - `P1`/`P2` entries and incomplete variants appear under "More (catalog only)" with their priority tag and are not draggable.
  - Each item shows the default tier's capacity, base latency and starting monthly price from `palettePrices`, with its source in a tooltip: "Organiser chart · `sql.small`" plus the official AWS link, or "AWS reference" plus the offer link (A§5.15). `monthlyMicroUsd: null` with `missingPriceIds` shows "price unavailable"; a usage-priced row (`tier: null`, no `missingPriceIds`) shows "usage-priced" with its unit-price sources, not "price unavailable" ([CONTRACTS.md](./CONTRACTS.md) §5.3).
- **Acceptance.** All 8 required types plus the other P0 items are draggable on D1; P0-lite appear when E4's D3 data lands.

<a id="e2-d1-05"></a>
### E2-D1-05 · Inspector shell with schema-generated forms (1.5 h)

- **What.**
  - `Inspector` switches between Overview, Node and Edge by selection.
  - `SchemaForm` turns the variant's JSON Schema into fields: number with min/max/step and unit, enum → select, boolean → switch, nested objects → sections.
  - `TierSelect` lists tiers with vCPU, memory, per-instance capacity and a price link.
  - `EdgePanel` offers mode, carries, routing (split weight / fan-out share), calls per request, retry policy (advanced), hop latency, payload override, Reverse and Delete. **Reverse** replaces the edge with a new one whose ID is `edgeId(target, source, taken)`, in one undo step; an edge ID is never edited in place.
- **Validation.** Client-side Zod (from the same schema) shows the error under the field (`E_CONFIG_RANGE`); the value is still stored so the user can fix it (the graph becomes invalid, not the form). Label and name inputs pass through `sanitiseLabel()` (`packages/domain`) before entering `doc`, because the schema rejects control characters ([CONTRACTS.md](./CONTRACTS.md) §3.1).
- **Acceptance.** Editing replicas, tier and hit ratio updates `doc`; invalid values show inline errors; the Node panel's "Load", "Latency" and "Cost" sections render placeholders until D2–D3.

## 5. Day 2 · live preview, health, workload and verification

<a id="e2-d2-01"></a>
### E2-D2-01 · Preview worker (2.5 h)

- **What.** `engine.worker.ts` exposes `PreviewWorkerApi` ([CONTRACTS.md](./CONTRACTS.md) §7) via Comlink. `previewClient.ts` provides sequence numbers, a 50 ms typing debounce flushed on commit, at most one in-flight and one pending request, duplicate-hash skip, and stale-reply drop by `seq` and `inputHash`.
- **Init.** `init()` once with the body of `GET /api/preview-bundle`, which **is** the worker's `PreviewBundle` (`bundles` plus the knowledge subset, finding 14); no client-side reshaping. Compare its digests with `/api/meta`. On a mismatch show "Engine data out of date — reload".
- **Policy channel.** When the confirmed requirement or traits change (checklist edits, apply, undo), call `setPolicy({requirement, traits})` and then `recheckPolicy({seq, result, doc})` on the current valid result.
  - G4 coverage and G5 findings refresh, and the engine is **not** re-run: `inputHash` and `resultHash` stay the same.
  - The UI labels COST-04/06 break-evens, G10 and reviewer findings as "computed on save" (server-only).
- **Behaviour.** An invalid graph sets `preview.status = 'invalid'`, clears "Verified", labels previous results stale, and disables reports and Architect buttons (A§6.2). Findings (G5) and coverage (G4) are computed in the worker after a valid evaluation. These are `ComputedFinding`s for the current edit: the panel labels them "this edit" and offers neither Dismiss nor Fix. Once the save is acknowledged, it shows that version's persisted `Finding`s from `GET /api/findings`, which have both (errata 2026-12-19).
- **Acceptance.**
  - Commit-to-paint p95 < 50 ms on a 100-node generated graph, measured with `performance.mark` around submit and React commit.
  - Typing in RPS for 2 s never queues more than one pending evaluation.
  - A requirement-only edit changes coverage without changing `inputHash`.
  - `fixtures/api/preview-bundle.json` passes `init()` unchanged, and a policy-only refresh changes findings but neither `inputHash` nor `resultHash` (CONTRACTS §10 check 12).

<a id="e2-d2-02"></a>
### E2-D2-02 · Health visuals (2 h)

- **What.**
  - Node health badge, a utilisation ring filling to the binding ρ, the binding dimension label, and cost per node. Canvas legend: Healthy below 70%, Warning 70–95% inclusive, Critical above 95%, plus Idle and Elastic. Use text and symbols, not colour alone.
  - A "new" pulse when health worsens versus the previous run of the same regime (once; disabled with reduced motion).
  - Edge thickness bounded on log₁₀(1 + RPS) of the displayed regime. Compact labels use the resolved operation, class rate and hop delay, e.g. `Read · 800/s · hop 0 ms`. Distinguish an explicit zero from unknown latency and the downstream service time.
  - **Overlays from the engine's path witnesses:** critical path = the witness named by `latency.criticalPathId`; miss path = the `read:miss` witness, drawn only when it is `active`. React never derives a path itself.
- **Edge cases.** `rho: 'unbounded'` shows a full red ring with "unbounded"; `'not_applicable'` hides the ring; Elastic shows ∞ without a percentage.
- **Acceptance.** On S-I1, PostgreSQL shows "80% cpu · Warning". Dragging the cache hit ratio to 60% shows "104% cpu · Critical" and "unstable" latency within one frame of the worker reply. The critical-path overlay follows `gw → lb → app → cache → db` (the `read:miss` witness).

<a id="e2-d2-03"></a>
### E2-D2-03 · Workload bar with peaks and "Assumed" chips (2 h)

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
- **Validation.** Same ranges as [CONTRACTS.md](./CONTRACTS.md) §3.1 (RPS up to 10,000,000). Out-of-range values show `E_WORKLOAD_RANGE` inline.
- **Acceptance.** Playwright: changing each of the five controls changes at least one displayed engine output (R1.4). Confirming an assumed 2 KB keeps the result identical and flips the chip to "Your value".

<a id="e2-d2-04"></a>
### E2-D2-04 · Verdict banner, status bar, autosave, verification states and history (2 h)

- **What.**
  - **`VerdictBanner`:** one chip per check for the selected regime (RPS, budget, latency) with its margin. Clicking a failing chip selects the limiting node. Budget `UNAVAILABLE` shows the missing price, not red; with another failing check it shows "INFEASIBLE (cost unavailable)".
  - **`StatusBar`:** counts, monthly cost, and the **three verification states** from the save response: **Invalid** (issues count; click lists them), **Unverified** (`pending`: one automatic retry of `POST /api/engine/runs {projectId, versionId}`, then a "Verify" button) and **Verified**. "Saving…" and "Unsaved changes" show while `clientRev > ackedRev`.
  - **Autosave** per §3. It attaches the buffered preview evaluations as `previewSpans {editorSessionId, fromSeq, spans, dropped}` (≤ 200 per request, oldest dropped first and counted in `dropped`; `seq` counts per editor session) and clears a batch only after the `201`. The server stores the batch in the save's own transaction, so a `201` means it is durable, and a resent batch is deduplicated ([CONTRACTS.md](./CONTRACTS.md) §5.5, finding 24).
  - **History drawer** (`GET /api/projects/:id/versions`) with restore (`PUT /api/projects/:id/head`). A restore that keeps the requirement shows the server's notice.
  - **Leave guard** (§3 step 8): a router blocker flushes before any navigation away from `/p/:projectId`, and a `beforeunload` handler warns while edits are unsaved. The D3 project menu reuses both.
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

<a id="e2-d2-05"></a>
### E2-D2-05 · SSE client and job state (1.5 h)

- **What.**
  - `jobStream.ts`: EventSource that resumes from the last `id`, backs off 1 → 2 → 4 s (max 10 s), **ignores duplicate `seq`** and stops after `done`.
  - `jobStore.ts`: reduces `JobEvent`s into `{status, stage, progress, origin, llmCostMicroUsd, candidates[], gates[], proposal, result}`.
  - `JobStateChip`: shows queue position or stage, Degraded, Blocked by budget, "Paid AI unavailable (rates unconfirmed)", origin and charge. It has a **Cancel** action (`POST /api/jobs/:id/cancel`): `200` → Cancelled; `202 cancelRequested` → "Cancelling…" until `done {status: "cancelled"}` arrives; `409` → refresh the job.
- **Acceptance.** Against E4's scripted test job:
  - disconnecting after event 4 and reconnecting shows events 5–10 exactly once;
  - reconnecting after the final ID closes at once;
  - the chip ends in the job's final status.

## 6. Day 3 · cost, latency, provenance, scenarios and the first AI panels

<a id="e2-d3-01"></a>
### E2-D3-01 · Cost and latency panels (2.5 h)

- **Results dock.** Put existing metric cards on the right, below the canvas on narrow screens. Show offered/admitted throughput, latency, failed requests and dropped requests. A failed check is not a request count: show “Not modelled” for unobserved failures. Use only `entryRps.shed` as the explicit drop rate, never queued or waiting work. Filter existing messages locally by Info, Bottleneck, Error or Success without hiding the verdict.
- **Cost panel.**
  - **Contents:** total (elasticity-weighted), the peak-provisioned figure, cost by component (Recharts bar), and the snapshot ID and date.
  - **Line items:** item, quantity with unit, elasticity, unit price, source label ("Organiser chart · `compute.medium`" or "AWS reference", from `priceRefs[].origin` and `chartId`), official link, retrieval date and derivation text.
  - **One row per cost line.** Show every priced line as its own row, including lines that belong to no single component (public IPv4, internet data transfer). Never fold a line into another component's row. The rows add up exactly to the displayed total, and the total is the sum of the visible rows.
  - **Note under the table:** "Lines that are not in the organisers' price chart use AWS's official published price." No grouping or subtotal by source is required.
  - **Exclusions:** scope exclusions (taxes, support plans, free tier, savings plans) and per-meter **cost exclusions** (e.g. "DNS queries not costed: set queries per month").
  - **Unavailable cost:** `UNAVAILABLE` shows the `PriceIssue` (item and node) and hides the totals.
- **Latency panel.** One row per **path witness** (`latency.paths`), with the critical one (`criticalPathId`) marked:
  - each hop's contribution (L_f, S, W_q, hop);
  - inactive witnesses greyed, e.g. "read:miss inactive at 100% hits";
  - the hit-weighted mean and confidence label;
  - async completion per queue against its target (`'unbounded'` shown as such).

  All values are read from the result, none recomputed.
- **Acceptance.** On S-I1:
  - the HTTP API line shows $2,395.20, labelled "Organiser chart · `apigw.tier1`, `apigw.tier2`" and linking to the official API Gateway pricing page; the IPv4 and egress lines are labelled "AWS reference";
  - the latency panel lists `read:miss` 40.45 ms via `cache` (critical, the E2E), `write` 39.44 ms and `read:hit` 28.33 ms, with hit-weighted 31.36 ms and confidence Medium.

<a id="e2-d3-02"></a>
### E2-D3-02 · Run inspector (2 h)

- **Explain this number.** Selecting a metric on the highlighted critical path opens its existing evidence pointer. Do not start a new run or recompute the path in React.
- **What.** A side sheet opened by any `MetricChip` or panel number, and deep-linkable at `/p/:projectId/runs/:runId?pointer=…` (the PDF links there). It shows:
  - the JSON Pointer, formula ID and expression;
  - the inputs, each clickable to its own derivation;
  - catalog entries with capacity source and URL;
  - price entries with official URL and snapshot date;
  - the regime, run ID and `resultHash`, and the assumptions used.

  A delta chip opens both runs side by side.
- **Data.** Worker `explain()` serves preview numbers. `GET /api/engine/runs/:runId/derivations?pointer=` serves canonical runs and AI-linked numbers, always the **pinned** run, never the live canvas.
- **Acceptance.** Clicking PostgreSQL utilisation shows `λr/μr + λw/μw = 200/500 + 200/500 = 0.80`, with clickable inputs and the organiser-chart source for `sql.small`. The deep link opens the same sheet after login.

<a id="e2-d3-03"></a>
### E2-D3-03 · Scenario bar, bottleneck banner and "Breaks at" (2 h)

- **Policy checks.** Show existing G4 coverage and G5 checklist findings together. Distinguish mandatory gaps from advisory findings, including “No confirmed requirements” when coverage is absent. Do not calculate a grade.
- **What.**
  - **`ScenarioBar`:** 1×, 3×, 5× and custom chips plus a sustained/burst toggle.
    - A click runs `surgePreview` in the worker immediately, with the chip's `mode` and, for burst, its `durationSec`, exactly as the surge request sends them.
    - It then flushes autosave (§3 step 6) and calls `POST /api/scenarios/surge` with `basis: {versionId: head}` (1×) for the canonical set.
    - It sets `view.basis.{multiplier, mode, durationSec}` to the chosen chip, so every later scale, swap and compare request runs at that load. The bar always shows the current basis, e.g. "Basis: v12 · 3× sustained".
  - **New bottlenecks** pulse.
  - **`SurgeSummary`** card: cost to survive (monthly and window, with the coverage label `found` / `best found` / `not found` / `unavailable`), structural limits and "Breaks at".
  - **`BottleneckBanner`:** the top 3 nodes by utilisation with binding dimension and a "Fix…" menu (Scale, Swap, Ask the Architect), and "Breaks at N RPS, limited by <node> (<dimension>)" with the system ceiling.
- **Acceptance.** S-I1 1× → 3× → 5× → 1× shows App and PostgreSQL as new bottlenecks at 3× and restores the baseline and its `inputHash` at 1×.

<a id="e2-d3-04"></a>
### E2-D3-04 · Peak timeline (1 h)

- **What.** `PeakTimeline` (Recharts) renders the engine's `result.timeline` intervals directly ([CONTRACTS.md](./CONTRACTS.md) §3.3). React does no closed-form recomputation.
  - **Series:** offered vs admitted entry RPS, shed rate, E2E per regime (with `unstable` marked) and backlog per queue. All are steps or linear segments from each interval's opening and closing values.
  - **Links:** each segment links to its derivation pointer.
  - **Overlap:** `recoveryOverlapsNextPeak` shows a warning band.
- **Acceptance.**
  - The A§8.6 queue example plots a backlog peaking at 6,000 and clearing 60 s after the burst.
  - A recovery-capacity drop mid-drain appears as a new segment with a changed slope.

<a id="e2-d3-05"></a>
### E2-D3-05 · Draft dialog, clarification form, Advisor chat v1 and the project menu (2.5 h)

- **Draft dialog.**
  - **Two entry points** (errata 2026-12-19).
    - **Inside a project:** the dialog drafts against the current head. It flushes first (§3 step 6), then submits with `projectId` and `versionId` = head. Applying replaces the graph as one new version, undoable as one step.
    - **From the start screen ("Describe it"):**
      1. `POST /api/projects {name, sample: null}`, where `name` is the requirement's first line trimmed to 60 code points, else "Untitled architecture". The `201` returns the project and its first version, a blank graph that is usually `invalid`; a draft does not need a valid base (CONTRACTS §5.8).
      2. Navigate to `/p/:projectId`, which opens that version as the head.
      3. Submit the draft job with that `projectId` and `versionId`, the typed text prefilled.
      4. Clarification, proposal and apply follow the normal flow below. The applied draft becomes the project's second version, and undo returns to the blank first version.
      5. If the job fails or is cancelled, the blank project stays and can be renamed, reused or ignored; there is no delete at P0.
  - **Input:** a requirement box with a 2,000-code-point counter (`E_TEXT_LIMIT` before submit) and example chips (flash sale and the three sample systems). Submit sends `POST /api/jobs {kind: 'draft', idempotencyKey: uuid}`; progress is staged from SSE.
  - **Clarification:** when the job ends with `result.type === 'clarification'` (its `id` is the clarification ID), `ClarificationForm` renders each item from its typed options (CONTRACTS §3.7):
    - conflicts show both highlighted spans as `use_span` choices;
    - `unsupported_target` (P99) offers "use 300 ms as the mean-latency target" or "enter a mean-latency target". There is no "leave unconstrained" option, because the engine needs a numeric target (finding 17);
    - `unbound_quantity` and `missing_required` offer the listed options or a typed value within the item's range.

    Submitting starts a new draft job with `answers: { clarificationId, sourceJobId, textHash, items: [{ itemId, optionIndex, value? }] }` covering every item. No graph is shown before then.
  - **Proposal:** when `partial_result {kind: 'proposal'}` arrives, fetch `GET /api/jobs/:id` and show the proposal with its checks. An infeasible as-built proposal shows its failed checks and the label "As built — does not meet the target", never "feasible". A proposal that meets its targets is labelled "Valid and engine-verified", never "best" or "optimal" (A§10.5, §2.10, errata 2026-12-19). Next to it, offer "Find the lowest cost (Architect)" and "Run review" (E2-D4-04), and once G10 finishes on this proposal, show its result ("computed on save"). **Apply** is enabled now, while the explanation still runs (`ApplyFlow`, §3 step 7: flush → re-check the pins → `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`).
    - `409 E_HEAD_CHANGED` shows the diff and the requirement change, with "Apply anyway" (`confirmChangedHead: true`; the server re-runs G1–G4).
    - `409 E_UNSAVED_EDITS` asks the user to save first.
  - **After apply:** the new version lands as **one** undo step with a toast "AI draft applied · Undo · View diff". Undo goes through `PUT /api/projects/:id/head` and restores the requirement pointer unless the user edited it later; the server's notice is shown. The applied version keeps the proposal's input origins, so an assumed value still shows its "Assumed" chip.
  - **Requirements checklist:**
    - it is editable, and every edit calls `setPolicy` + `recheckPolicy` in the worker;
    - "Confirm" and every edit call `PUT /api/projects/:id/requirement {expectedRev, spec, traits, confirmed}`, and a `409 E_STALE_REQUIREMENT` reloads the current revision [GD-22];
    - trait chips are editable, alongside the "Assumed" chips and the evidence panel.

    The explanation and reviewer findings arrive later and never block Apply.
- **Advisor chat.**
  - Thread view and a question box (2,000 limit). `POST /api/jobs {kind: 'advise', input: {kind: 'advise', question, basis}}` sends the current basis.
  - Render `RenderedAnswer` segments: metric chips → run inspector (a delta opens both runs); citations → card popover. Show "n claims withheld".
  - Suggested scenario buttons run in one click; "Open as report".
- **Project menu (minimal)** (errata 2026-12-19). It replaces the planned sample-only menu and reuses its project-creation call.
  - The header "Project ▾" shows the current name, the 8 most recent projects, "All projects", "New project" and "Rename". The recent projects are the first 8 rows of the `['projects', 'list']` infinite query's first page, with no separate request or cache (CONTRACTS §5).
  - "New project" calls `POST /api/projects {name: "Untitled architecture", sample: null}`. "Rename" calls `PATCH /api/projects/:id`: optimistic, rolled back on error, with `E_TEXT_LIMIT` shown inline.
  - "Load a sample ▸" lists the seeded samples (I1, B3, B4, B5, B6, B10-01; CONTRACTS §5.4) and calls `POST /api/projects {name, sample}`; samples appear as E4 seeds them.
  - The `/` route shows every project, 50 per page, with "Load more" following `next` until it is `null`, de-duplicated by `projectId`, plus Open and Rename (CONTRACTS §5.4).
  - Every switch goes through §3 step 8. It needs C3.5; the full onboarding screen comes on D5 ([E2-D5A-02](#e2-d5a-02)).
- **Acceptance.**
  - C3.3, C3.4 and C3.5 in [DAILY-PLAN.md](./DAILY-PLAN.md).
  - A fixture with a slow, refused or invalid explanation still applies exactly one version.
  - The two-budget fixture shows the clarification form.
  - Create projects A and B from the menu, edit A, switch to B and back: A shows its last edit. Renaming A moves it to the top of the list, and a 61-code-point name is refused inline.
  - **Apply guards** (finding 16): changing only the surge chip after starting an Architect job, or only the requirement, shows the drift dialog instead of applying; typing during the apply call keeps the typed edits pending on top of the applied version.
  - Apply a draft, reload, export and re-import: an assumed 2 KB and a confirmed 2 KB keep different origins (finding 04).

## 7. Day 4 · compare, dialogs, report and Architect

<a id="e2-d4-01"></a>
### E2-D4-01 · Compare view (2 h)

- **What.** Up to 4 columns from a scenario set or saved versions: `POST /api/scenarios/compare {projectId, target: toBasisRequest(view.basis), options}`. The target is always explicit, and the view header shows it ("Compared at v12 · 3× sustained").
- **Rows:**
  - verdict per check and regime;
  - monthly cost and Δ; node and system ceilings and Δ; binding bottleneck;
  - slowest sync latency and hit-weighted mean; maximum utilisation.
- **Time trade:** show qualitative differences in the cited report, not twice. Move 0.5 h to E2-D4-06.
- **Traded for Day 5 capacity** (finding 31): the per-column mini canvas and the "best value" stars move to P1; the outcome card and Δ links stay P0.
- **Outcome rendering** by `comparison.outcome`:
  - `recommended` → badge **only** `comparison.recommendation`;
  - `no_fit` → the no-fit card with "Try …" as a comparison link;
  - `withheld` → the reason and missing prices;
  - `all_blocked` → "Every option is blocked by your confirmed requirements", with each option's failed predicates and no closest option.
- **Blocked options** stay in the table, greyed, with their failed predicates and the attempted target. A blocked option is never ranked, recommended or shown as closest; when it is `stale` (blocked under an older requirement revision) the cell offers "Re-run this swap under the current requirements".
- **Report.** One-click "Generate decision report" (`POST /api/jobs {kind: 'report', input: {kind: 'report', scenarioSetId}}`).
- **Rules.** Δ values come from `comparison.deltas`, never computed in the UI. Each Δ links to both operand runs. `value: null` shows "n/a" with the reason.
- **Acceptance.** S-NOSQL shows four options, all INFEASIBLE on budget, no recommendation badge, and the no-fit action "Try: replace API Gateway with ALB" linking to its effect.

<a id="e2-d4-02"></a>
### E2-D4-02 · Scale and swap dialogs (2 h)

- **Scale dialog.**
  - **Request:** `POST /api/scenarios/scaling {projectId, basis: toBasisRequest(view.basis), nodeId}`.
  - **Options:** baseline ("As built") / vertical / horizontal / hybrid at the basis load, each with Δ monthly cost and Δ sustainable entry RPS against the baseline option, step size, limiting dimension, next bottleneck and notes ("cannot fix: writes are bound to the primary").
  - **"Apply this option"** is enabled only while the head and `view.basis` still equal the scenario set's basis (finding 16); otherwise it says "Computed at 1× on v12: recompute at your current view". When enabled, it flushes autosave, builds the option's document from the basis version's doc + `patch` (`applyMove` and the sizing choices from `optimizer`, the same pure functions the server used) and saves it as a new user version (one undo step). The workload stays the saved one: a dialog note says "Applied at your saved workload; the 3× surge is a scenario and is not saved".
- **Swap dialog.**
  - **Targets:** use the four scheduled manual targets from `catalog.swapMatrix` (E1-D4-02). `queueWorker` is for a selected sync **edge**, sent as `{edgeId: <that edge's ID>, target: 'queueWorker'}`. Blocked targets stay visible, greyed, with the blocking rule and a card link.
  - **Running it:** choosing a target runs `POST /api/scenarios/swap {projectId, basis, target}` and opens the side-by-side compare.
- **Acceptance.**
  - C4.2 and C4.3 in [DAILY-PLAN.md](./DAILY-PLAN.md).
  - **Basis tests** (finding 09):
    - two tabs at different loads (1× and 3×) each get scaling results at their own load, and the requests carry `surge` only at 3×, with no `kind` and no `null` field;
    - at 3× every option shows the same demand of 600 writes/s on the primary, while the ratio follows each option's tier (1.20, 0.40 or 0.20 write-only on `sql.small`, `.medium` and `.large`), never 9×;
    - 1× → 3× → scale → swap → 1× returns to the original `inputHash` and basis ID.

<a id="e2-d4-03"></a>
### E2-D4-03 · Decision report view (1.5 h)

- **What.** `ReportView` from `GET /api/reports/:id` is the AI-generated architecture documentation for a comparison. Reuse Compare's outcome and metric components instead of designing a separate sensitivity display, freeing 0.5 h for E2-D4-06. Show the basis and:
  - verdict badges per option and the options table;
  - pros and cons by dimension with citations;
  - the outcome card: recommendation, no-fit, withheld or all-blocked;
  - cited "consider" notes and verified limiting margins;
  - sources (price links, cards), with missing dimensions listed explicitly;
  - a `status: degraded` banner when applicable ("AI explanation unavailable — deterministic comparison shown");
  - the origin label and charge. **Copy report** copies rendered text, citations and origin, not prompts, credentials or raw model output. Report clipboard failure and allow manual selection.
- **Acceptance.**
  - Every number in the report is a link that opens the pinned run, and a saving opens both runs.
  - A degraded fixture report still shows the deterministic decision.

<a id="e2-d4-04"></a>
### E2-D4-04 · Architect timeline, apply flow and reviewer findings (2.5 h)

- **Optimise existing (A§10.8.1).** From a saved or imported graph, show its current basis, required behaviours and locks before starting `improve`. Reuse Compare and the graph renderer for Original / Proposed, highlighting only changed nodes and edges. Include a text diff, signed deltas with links to both runs, reasons and trade-offs. Keep the original until Apply; a result that cannot be applied must explain why.
- **Start dialog.** Modes:
  - **improve:** the current basis, plus a scope choice: default, "I1 ingress (tiers locked)" = preset `i1_ingress`, or "B10-01" = preset `b10_01`;
  - **from requirement:** runs a normal draft job first (with its clarification form); when that draft's proposal is checked, the client submits `{mode: 'from_proposal', proposalId}` automatically (A§10.8 "draft first", finding 15);
  - **from numbers:** a workload and constraints form, with no base needed;
  - an optional pinned move from a finding.
- **Live view.**
  - The candidate list comes from SSE `candidate` events: kept ✓, rejected ✗ with the reason code in words, duplicate, pruned, unresolved.
  - A best-verified-cost chart and a before/after summary.
  - Search status `OPTIMAL` / `INFEASIBLE` / `INCOMPLETE`, with the scope from `GET /api/search/scopes/:id` (switches, locks, omitted sites) and coverage from `/coverage/:id` (counts or the unexplored frontier).
  - The certificate comes from `/certificates/:id` and exists only for `OPTIMAL`/`INFEASIBLE`.
- **INCOMPLETE.** Offer "Continue search", which submits `{kind: 'architect', input: {kind: 'architect', mode: 'continue', resumeOf: jobId}}`; it makes no model calls. There is never an Apply button.
- **Apply flow.** Apply appears only when `proposal.state === 'checked'` and a certificate exists.
  - Flush, re-check the job's pins (§3 step 7), then `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`.
  - `409 E_PROOF_STALE` shows the diff with two choices: "Re-run the Architect on the current design" (a new job) or "Save the proposed design as my edit". The second saves through `POST /api/projects/:id/versions` and is labelled "Your edit — not certified, no savings claim".
  - "Applied · Undo · View diff" appears **only** after the apply succeeds.
- **Day 4 (C4.5 provisional).** G9 lands on D5A. Until then the view shows progress and the best verified candidate with "coverage complete — verdict pending certificate", never an `OPTIMAL` or `INFEASIBLE` label (finding 30), and no Apply.
- **Reviewer findings.** Advisory cards: severity, nodes (click to focus) and the rendered rationale. "Fix" starts an Architect `improve` job with `pinnedMove`; "Dismiss". Each card says what was reviewed, from `Finding.target`: "proposal" or "version vN". The proposal panel loads its findings by `proposalId`, and the findings panel loads the current version's by `versionId` (errata 2026-12-19).
  - On a proposal finding, "Fix" stays disabled with "Apply the proposal first" until `target.appliedVersionId` is set. It then improves that version (`basis.versionId = appliedVersionId`). Fixes on an unapplied proposal aren't supported.
- **Run review** (errata 2026-12-19, A§10.9). An explicit action in the proposal panel and in the findings panel.
  - On a checked proposal, before or after Apply, it sends `POST /api/jobs {kind: 'review', input: {kind: 'review', proposalId}}`.
  - On the current saved version, it sends `{kind: 'review', versionId}` after flushing autosave.
  - When `GET /api/meta` shows `reviewAutoRun: false`, the panel says "Reviewer: on demand", and this action is the only way to get a review.
  - It is disabled while a review of the same target is running. In live mode (`aiMode: 'live'`) it is also disabled until `routesVerified` is `true`; in simulated mode `routesVerified` is `null` and the review runs on fixtures (errata 2026-12-19).
- **Acceptance.** C4.5 in [DAILY-PLAN.md](./DAILY-PLAN.md):
  - the forced interruption shows INCOMPLETE without Apply, and "Continue search" reaches the uninterrupted result;
  - a canvas edit made while the Architect runs leads to `E_PROOF_STALE` and both choices, never a silent apply.

<a id="e2-d4-05"></a>
### E2-D4-05 · Fixture-backed replay picker, basic trace list and the reference page (1 h)

Moved from Day 5 so that the Day 5 morning fits before the 12:30 candidate cutoff (finding 31).

- **Replay picker (presenter).** "Replay recorded run" lists recordings from `fixtures/api/recordings.json` today and from `GET /api/recordings` on D5A (label, kind, release, visibility).
  - Choosing one submits the job with `replay: {recordingId}` in the current project, and its panels show **Replayed**.
  - `E_REPLAY_MISMATCH` shows every difference and offers no live fallback. It is a separate, explicit action, never triggered by a cache hit.
- **Basic trace list.** `GET /api/projects/:id/traces` (kind, status, duration, LLM calls, tokens, LLM cost from the ledger, engine runs, origin), with a span list per job from `GET /api/traces/:id`. That is enough for C4.6.
- **Engine reference page.** `/reference` renders `GET /api/reference` (formulas with justification, capacity and latency registries with sources, the pricing snapshot summary, the assumptions register) with one generic sortable table component.
- **Acceptance.** C4.6 opens the Architect job's spans from the list. A fixture replay in preview shows "Replayed" and adds no ledger rows.

<a id="e2-d4-06"></a>
### E2-D4-06 · Failure controls and N+1 (1 h)

- **30 min:** reuse the scenario selector, dock and metric rows. Offer the five [failure tests](../ARCHITECTURE.md#failure-tests) with target compatibility and a Reset action. Show the active load and before/after evidence. Disable Apply on diagnostics.
- **15 min:** use E1's independent N+1 inputs with the existing worker `evaluate`, serially. Label preview rows. Verify a selected row using `POST /api/engine/runs` with `doc` and `scenario`, never `versionId` plus `scenario`. Keep budget separate from survival and show missing or errored rows explicitly.
- **15 min:** exercise C4.7 with E1. Switching version or workload invalidates the sweep; Reset restores the original hash without a save. See [cases 48–49](./INTEGRATION-AND-TESTING.md#product-cases).

## 8. Day 5 · exports, trace view, judge path

<a id="e2-d5a-01"></a>
### E2-D5A-01 · Exports and import (2.5 h)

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
- **JSON.** Download an `ArchitectureExport` envelope ([CONTRACTS.md](./CONTRACTS.md) §3.1): `mediaType`, `formatVersion`, `doc`, `inputOrigins`, `versions`, `digests`, `requirement` and `verification`. The doc itself stays strict, with no extra keys.
- **Import dialog** → `POST /api/import {projectId, name, file}`. It shows `E_GRAPH_INVALID` issues, `E_BUNDLE_MISSING` (naming the missing version) and `E_UNKNOWN_VARIANT` (with the suggestion).
- **Duplicate project (P1: only if every P0 item is green; not in these hours).** "Duplicate" in the project menu runs the drain of §3 step 8 to save pending edits ([CONTRACTS.md](./CONTRACTS.md) §5.4).
  - It is disabled, with the tooltip "Fix the graph issues before duplicating", while the preview reports the diagram invalid (`preview.status === 'invalid'`) or the last saved head is `invalid`.
  - It then re-reads the saved head's state, because the last edits may have changed it. `invalid` stops with "Fix the graph issues before duplicating". `pending` exports with `verification: null`. `verified` exports its hashes.
  - It builds the `ArchitectureExport` with the JSON exporter above and calls `POST /api/import {projectId: null, name, file}`, where `name` is the original truncated to 53 code points plus " (copy)". It then opens the new project.
  - A `503 E_ENGINE_TIMEOUT` from the import creates nothing and offers Retry.
- **Acceptance.** With E4, using Playwright PDF link inspection:
  - exported JSON re-imported gives the same `inputHash` and `resultHash`;
  - an assumed 2 KB and a user-confirmed 2 KB keep their origins through the round trip;
  - every PDF price link opens the official page, and every PDF metric link opens the run inspector with the same value;
  - a saving in the report links to both original values in the UI and in the PDF.

<a id="e2-d5a-02"></a>
### E2-D5A-02 · Trace timeline, prompt inspector, onboarding and the live replay picker (1 h, 11:30–12:30)

The basic trace list, the fixture-backed replay picker and the reference page landed on D4 ([E2-D4-05](#e2-d4-05)); this task finishes them before the 12:30 candidate cutoff.

- **Trace timeline (basic, P0).** `GET /api/traces/:id` as simple time bars, with abandoned spans marked and gaps shown ("12 preview evaluations not recorded"). LLM calls show model, tokens, charge and origin, alongside the Architect decisions and the prompt version and hash. Polish ("Why this recommendation" chain, cost by model) is P1.
- **Prompt inspector** (project members only): `GET /api/traces/:t/spans/:s/prompt`, showing the redacted messages, retrieval manifest and expiry.
- **Onboarding.** The start screen (`/`) lists your projects (Open, Rename; the D3 list) above "Describe it" (the start-screen draft sequence in [E2-D3-05](#e2-d3-05)), "Load a sample" (the D3 menu) and "Blank canvas", plus an empty-canvas hint, the legend and the shortcut sheet (`?`).
- **Live replay picker.** Switch the D4 picker from fixtures to `GET /api/recordings`: a judge session sees only **published** recordings and replays them into its own project, such as a fresh sample copy (finding 26). The team view shows each recording's visibility and a "Publish for judges" action with a confirmation.
- **Acceptance.**
  - The trace of an Architect run shows every candidate decision and the summed actual LLM spend (fixture: zero, labelled Simulated).
  - A published fixture recording replays in a fresh judge sample copy with "Replayed", and its links open that project's own runs.

<a id="e2-d5a-03"></a>
### E2-D5A-03 · Performance and accessibility measurement on the candidate (1.5 h, 12:30–14:00)

Nothing lands on the line after the 12:30 cutoff, so this measures the exact `rc-1` candidate commit in preview (finding 31).

- **Measure:**
  - commit-to-paint p95 at 100 nodes / 300 edges (target < 50 ms);
  - frame times while panning (60 fps target);
  - initial load (< 3 s, with code-split AI, compare, trace and export bundles).
- **Check:** keyboard navigation of palette, canvas and inspector; reduced-motion behaviour; contrast of the health colours.
- **Acceptance.** The numbers are recorded with the candidate's build SHA for the eval report's performance section (A§12.3 protocol). A regression goes to the D6 fix list; nothing merges before `rc-1`.

<a id="e2-d5p-01"></a>
### E2-D5P-01 · Judge-path end-to-end tests on T1 (3 h, 15:00–18:00, after promotion)

A Playwright suite run against T1 with the judge code; it is the full judge path that has grown daily since D1 (DAILY-PLAN §1):

1. Drag and wire all eight basic types; edit all five controls.
2. AI draft → clarification → apply → edit.
3. Scenarios at a basis: 1×/3×/5×, then scale and swap at 3×.
4. Report → Architect → apply → undo.
5. Open the image and the PDF and resolve their price **and** metric links.
6. Re-import the JSON and compare hashes and origins.
7. Open the trace; load samples I1, B3–B6 and B10-01 and check they compute.

Record failures in `evidence/daily/DAY-5.md` with owners.

<a id="e2-d5p-02"></a>
### E2-D5P-02 · Candidate dry run, performance report and the Day 6 fix list (2 h: 14:00–15:00 and 18:00–19:00)

- **14:00–15:00:** while E4 promotes, run the judge path once on the tagged `rc-1` in preview, so the T1 run starts from a known-good script.
- **18:00–19:00:** put the D5A measurements (E2-D5A-03) into the eval report's performance section, then turn the day's E2E failures and rehearsal notes into the D6 fix list with owners.

## 9. Day 6 · rehearsal and fixes

<a id="e2-d6-01"></a>
### E2-D6-01 · Timed rehearsals and fallback rehearsal (4 h)

Drive the 2:45 script in [DAILY-PLAN.md](./DAILY-PLAN.md) in **rehearsal 1 (11:45) and rehearsal 2 (13:30)**, both on the frozen `release-1` image on T1, each time in a **fresh browser profile with a fresh judge session** and fresh sample copies (finding 32).

- **AI beats** use "Replay recorded run" with the published recordings. After each rehearsal, confirm with E4 that the ledger has no new rows.
- **Fallbacks:** rehearse each one (replayed tab, the judge-scoped demo project, backup host, recording).
- **Pre-opened tabs:** prepare them in beat order.
- **Recordings:** record the backup screen capture right after rehearsal 1 (12:30–13:00) and the final recording at 15:15–15:45; E4 checks and uploads them.
- **Fixes:** log every hesitation. Between the rehearsals fix only copy, focus, loading states and tab setup; a code change means a rebuild and two fresh rehearsals (DEV-4 E4-D6-03).

<a id="e2-d6-02"></a>
### E2-D6-02 · Fixes from rehearsals (≤ 3 h)

UI fixes only; after the 12:00 freeze, demo-blocking fixes need approval from all four leads.

## 10. Handoffs and test ownership

| You need | From | By | Fallback until it lands |
|---|---|---|---|
| Catalog, projects, versions, session, preview-bundle routes | E4 | D1 18:00 | `fixtures/api/*.json` with MSW-style fetch mocks |
| I1 result and scenario fixtures (paths, timeline, eight cost lines) | E3 (E1 reviews) | D1 13:00 | — |
| Real engine (paths, timeline); scenarios at a basis | E1 | D2–D3; D4 | The I1 fixture result |
| Jobs + SSE; traces, import, search records; recordings with judge publishing | E4 | D3; D4; D5A | Scripted SSE fixture stream; `fixtures/api/recordings.json` |
| Fixture job outputs for draft (incl. clarification), advisor, report, Architect | E3 | D3–D4 | Static rendered-answer fixtures |

| You deliver | To | By |
|---|---|---|
| Editing canvas and ID-keyed store with the edit-cycle tests | Everyone (integration) | D1 18:00 |
| Worker preview with three verification states and the policy channel | E1 (perf feedback), E4 (save flow) | D2 18:00 |
| AI panels consuming jobs; apply flow; sample menu | E3, E4 | D3–D4 |
| Exports, the live replay picker and the full E2E suite | E4 (release gate) | D5 12:30 (candidate cutoff) |

**You own:** the end-to-end layer of A§13.1, performance measurements (A§12.3), the demo path. **You contribute to:** T-08/T-09 (the UI renders only validated segments), R1.6 export acceptance, B3 holdout (P1).
