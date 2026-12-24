# 05 · Results and explanations (RES)

> **In one line:** how the engine's numbers reach the user. A background browser thread (the preview worker) recalculates instantly as you edit. The results appear as health rings on components, the highlighted slowest path, a cost table with price links, a latency breakdown per hop, a peak-traffic and backlog chart, an "Explain this number" side panel, and a reference page of every formula and source. **This module never calculates anything itself**: it only shows what the engine returned.
>
> Area: Workspace · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** RES-01 to RES-06 are built; G4/G5 findings wait for module 10. See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

The brief requires that bottlenecks are obvious, that every cost links to its official price, and that every number can be traced back to the engine output that produced it. This module turns stored engine results into those views, and runs the engine in a browser worker so results follow every edit within a frame. Every user sees it on every edit, and judges use "Explain this number" and the reference page to check accuracy. It serves the UX score (**15%**: "clear bottleneck cues") and the brief's rule that every number links to its engine output.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The preview worker and its client (sequence numbers, debounce, stale drop, policy channel) | The numbers themselves ([03 Calculation engine](./03-calculation-engine.md)) |
| Health badges, utilisation rings, legend, edge styling and labels, critical-path and miss-path overlays | The canvas, its hooks and the node panel shell ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)) |
| Results dock, cost panel, latency panel | The verdict banner, status bar and autosave states ([EDT-07](./04-canvas-editor-and-projects.md#edt-07)) |
| The run inspector ("Explain this number"), deep-linkable by run ID and JSON Pointer | Scenario deltas and compare rows ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| The peak timeline | Policy rules and findings logic ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) |
| The engine reference page (`/reference`) | The preview bundle and reference data ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md), [PLT-05](./01-platform-and-operations.md#plt-05)) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| RES-FR-01 | Run the engine in a browser Web Worker (`PreviewWorkerApi` over Comlink) on every committed edit, never on the main thread | Must | ARCHITECTURE §6.11; CONTRACTS §7 |
| RES-FR-02 | Stamp each request with a sequence number, debounce typing by 50 ms (flushed on commit), keep at most one request in flight and one pending, skip duplicate hashes, and drop stale replies by `seq` and `inputHash` | Must | ARCHITECTURE §6.11 |
| RES-FR-03 | Initialise the worker once with the unchanged body of `GET /api/preview-bundle`, compare its digests with `/api/meta`, and on a mismatch show "Engine data out of date — reload" | Must | CONTRACTS §7, check 12 |
| RES-FR-04 | Refresh G4 coverage and G5 findings through `setPolicy` and `recheckPolicy` when the confirmed requirement or traits change, without re-running the engine | Must | CONTRACTS §7 |
| RES-FR-05 | On an invalid graph, set `preview.status = 'invalid'`, clear "Verified", label previous results stale, and disable reports and Architect buttons | Must | ARCHITECTURE §6.2 |
| RES-FR-06 | Label worker findings "this edit" with no Dismiss or Fix, and show the persisted findings from `GET /api/findings` (with Dismiss and Fix) once the save is acknowledged | Must | ARCHITECTURE §6.6 |
| RES-FR-07 | Label COST-04/06 break-evens, G10 and reviewer findings as "computed on save" (server-only) | Must | ARCHITECTURE §6.11 |
| RES-FR-08 | Show on every node a health badge, a utilisation ring filling to the binding ρ, the binding dimension and the cost per node, with a legend (Healthy, Warning, Critical, Idle, Elastic) | Must | Brief (bottleneck cues); ARCHITECTURE §6.3 |
| RES-FR-09 | Pulse a node once when its health worsens compared with the previous run of the same regime (off with reduced motion) | Must | ARCHITECTURE §6.3 |
| RES-FR-10 | Scale edge thickness on log₁₀(1 + RPS) of the displayed regime and label edges with the resolved operation, class rate and hop delay | Must | ARCHITECTURE §6.3 |
| RES-FR-11 | Draw the critical-path and miss-path overlays from the engine's path witnesses | Must | Brief (critical-path highlight) |
| RES-FR-12 | Show a results dock with offered and admitted throughput, latency, failed and dropped requests, and a local message filter that never hides the verdict | Must | ARCHITECTURE §6.9 |
| RES-FR-13 | Show a cost panel with one row per cost line, its source label, official link, retrieval date and derivation, rows adding up exactly to the total, and explicit exclusions and unavailable costs | Must | Brief (pricing links) |
| RES-FR-14 | Show a latency panel with one row per path witness, hop contributions, the critical witness marked, the hit-weighted mean, confidence and async completion | Must | Brief (latency) |
| RES-FR-15 | Open a run inspector from any metric chip or panel number, deep-linkable at `/p/:projectId/runs/:runId?pointer=…`, showing formula, inputs, sources, regime, run ID and `resultHash`; a delta chip opens both runs side by side | Must | Brief (traceability); CONTRACTS §5.6 |
| RES-FR-16 | Show a peak timeline of offered and admitted RPS, shed rate, latency per regime and backlog per queue from `result.timeline` | Must | ARCHITECTURE §8.6; CONTRACTS §3.3 |
| RES-FR-17 | Publish every formula, capacity and latency registry entry, the pricing snapshot summary and the assumptions register at `/reference` | Must | Brief (accuracy evidence) |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| RES-NFR-01 | Responsiveness | Committed-edit-to-paint p95 < 50 ms on a 100-node generated graph; no engine work on the main thread |
| RES-NFR-02 | Correctness | Stale worker replies are dropped; React never recomputes engine values (paths, timelines, totals, health); preview and canonical hashes are compared |
| RES-NFR-03 | Traceability | Every displayed number links to its derivation or price source (G7 on the UI side) |
| RES-NFR-04 | Data freshness | Worker bundle digests are checked against `/api/meta`; a mismatch asks for a reload |
| RES-NFR-05 | Accessibility | Health as colour, icon **and** text; reduced motion respected |
| RES-NFR-06 | Honesty | "Not modelled", "unbounded" and "cost unavailable" are shown explicitly, never hidden or zeroed |
| RES-NFR-07 | One money formatter | Money is formatted only in `frontend/src/shared/ui/MoneyLink.tsx` |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `preview.typingDebounceMs` | Platform setting ([07 Settings and administration](./07-settings-and-administration.md)), delivered through `GET /api/meta` as [04 proposal P-6](./04-canvas-editor-and-projects.md#proposals-for-review) (adopted) | 50 ms | 0–250 ms | Delay before a typed value is sent to the worker; a commit flushes it |
| Requests in flight / pending | Code constant | 1 / 1 | — | Back-pressure of the preview client |
| Health bands | Code constant (fixed by the brief) | Healthy < 70%, Warning 70–95% inclusive, Critical > 95% | — | Badge, ring colour and legend |
| Edge thickness scale | Code constant | log₁₀(1 + RPS), clamped to bounds | See [P-5](#proposals-for-review) | Edge width |

This module reads no secret, URL or host mapping.

### 1.6 Acceptance criteria

1. Changing RPS from 1,000 to 3,000 on I1 recolours App and PostgreSQL to Critical (RES-FR-01, RES-FR-08).
2. Commit-to-paint p95 < 50 ms on a 100-node generated graph; typing in RPS for 2 s never queues more than one pending evaluation (RES-FR-01, RES-FR-02).
3. `core/domain/fixtures/api/preview-bundle.json` passes `init()` unchanged, and a policy-only refresh changes findings but neither `inputHash` nor `resultHash` (CONTRACTS §10 check 12) (RES-FR-03, RES-FR-04).
4. On S-I1, PostgreSQL shows "80% cpu · Warning"; dragging the cache hit ratio to 60% shows "104% cpu · Critical" and "unstable" latency within one frame of the worker reply (RES-FR-08).
5. The critical-path overlay follows `gw → lb → app → cache → db` (the `read:miss` witness) (RES-FR-11).
6. On S-I1 the HTTP API line shows $2,395.20, labelled "Organiser chart · `apigw.tier1`, `apigw.tier2`" and linking to the official API Gateway pricing page; the IPv4 and egress lines are labelled "AWS reference" (RES-FR-13).
7. The latency panel lists `read:miss` 40.45 ms via `cache` (critical), `write` 39.44 ms and `read:hit` 28.33 ms, with hit-weighted 31.36 ms and confidence Medium (RES-FR-14).
8. Clicking PostgreSQL utilisation shows `λr/μr + λw/μw = 200/500 + 200/500 = 0.80`, with clickable inputs and the organiser-chart source for `sql.small`; the deep link opens the same sheet after login (RES-FR-15).
9. The ARCHITECTURE §8.6 queue example plots a backlog peaking at 6,000 and clearing 60 s after the burst; a recovery-capacity drop mid-drain appears as a new segment with a changed slope (RES-FR-16).
10. Every formula in the [engine formula reference](./03-calculation-engine.md#engine-formula-reference) and every registry entry appears on `/reference` with its source (RES-FR-17).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `evaluate` and `explain` in the worker; runs and derivations | CONTRACTS §5.6, §8 | The I1 result fixture (all eight cost lines, path witnesses, timeline) |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | Preview bundle | CONTRACTS §7, check 12 | `core/domain/fixtures/api/preview-bundle.json` |
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | `GET /api/preview-bundle`, `GET /api/meta`, `GET /api/reference` ([PLT-05](./01-platform-and-operations.md#plt-05)) | CONTRACTS §5 | Fixture files |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | The store ([EDT-02](./04-canvas-editor-and-projects.md#edt-02)), canvas hooks ([EDT-03](./04-canvas-editor-and-projects.md#edt-03)) | [Web app structure](./04-canvas-editor-and-projects.md#web-app-structure) | — |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Edit cycle (preview), canvas overlays, Verified comparison | CONTRACTS §7 | — |
| Used by | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | Preview at a basis | CONTRACTS §7 | — |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Metric chips open the inspector | CONTRACTS §5.6 | — |
| Used by | PDF export ([EDT-10](./04-canvas-editor-and-projects.md#edt-10)) | Inspector deep links | CONTRACTS §5.6 | — |

## 2. Design

The design authority is [ARCHITECTURE](../../ARCHITECTURE.md) §6.3, §6.6, §6.9, §6.11 (preview worker) and §8.11, and CONTRACTS §3.3, §5.6 and §7.

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Preview worker | The engine running in a browser Web Worker, so results update within a frame without blocking the UI |
| Canonical run | The official result computed and stored by the server; the preview must match it |
| Stale reply | A worker answer for an older edit; it is dropped by sequence number and input hash |
| Policy channel | Re-checking requirements (coverage G4, findings G5) without re-running the engine |
| Path witness | One traced request path (for example `read:miss`) with each hop's latency, from the engine |
| Utilisation ring | The ring on a node that fills to its binding utilisation (ρ) |
| Binding dimension | The resource (for example CPU) whose utilisation is highest on a node |
| Run inspector | The side sheet behind "Explain this number": formula, inputs, sources and run ID |
| Derivation pointer | A JSON Pointer into a stored run that identifies one number |
| `ComputedFinding` / `Finding` | A finding computed in the worker for the current edit (no ID or target) / a persisted finding of a saved version |

### 2.2 Code layout

```text
frontend/src/workers/            engine.worker.ts (Comlink, CONTRACTS §7), previewClient.ts (seq, debounce, dedupe, stale drop, setPolicy)
frontend/src/features/results/   CostPanel.tsx, LatencyPanel.tsx (path witnesses), PeakTimeline.tsx (engine intervals),
                                 EvidencePanel.tsx, Findings.tsx, BottleneckBanner.tsx;
                                 overlays/ (CriticalPath.tsx, MissPath.tsx, drawn on the canvas through its hooks);
                                 run-inspector/ (RunInspector.tsx (derivation sheet, deep-linkable), EngineReference.tsx)
```

`VerdictBanner.tsx` and `StatusBar.tsx` also live in `features/results/` but are built by [EDT-07](./04-canvas-editor-and-projects.md#edt-07). `BottleneckBanner.tsx` and `EvidencePanel.tsx` have no slice yet ([P-1](#proposals-for-review)).

### 2.3 What this module provides

| What | Contract | Used by |
|---|---|---|
| Preview worker API (Comlink): `evaluate`, `setPolicy`, `recheckPolicy`, sequence numbers and stale drop | CONTRACTS §7 | Editor (edit cycle), Scenarios (preview at a basis) |
| Health and overlay hooks for nodes and edges | [Web app structure](./04-canvas-editor-and-projects.md#web-app-structure) | Editor (canvas) |
| Panels and the run inspector, linkable by run ID and JSON Pointer | CONTRACTS §5.6 | AI panels (metric chips open the inspector), the PDF export |

### 2.4 Preview worker flow

1. **Init.** `init()` once with the body of `GET /api/preview-bundle`, which **is** the worker's `PreviewBundle` (`bundles` plus the knowledge subset); no client-side reshaping. Compare digests with `/api/meta`.
2. **Submit.** On each committed edit (typing debounced by 50 ms), the client stamps `seq`, skips a duplicate `inputHash`, and keeps one request in flight and one pending.
3. **Reply.** A reply whose `seq` or `inputHash` is older than the current edit is dropped. A valid evaluation fills `preview.result`, then the worker computes G5 findings and G4 coverage for "this edit".
4. **Policy refresh.** A requirement or trait change (checklist edits, apply, undo) calls `setPolicy({requirement, traits})`, then `recheckPolicy({seq, result, doc})` on the current valid result. `inputHash` and `resultHash` stay the same.
5. **Save acknowledged.** The panel switches from worker findings to the persisted findings of that version (`GET /api/findings`).

### 2.5 Display rules

- **Health legend:** Healthy below 70%, Warning 70–95% inclusive, Critical above 95%, plus Idle and Elastic. Use text and symbols, not colour alone ([UI rules](./04-canvas-editor-and-projects.md#ui-rules)).
- **Ring values:** `rho: 'unbounded'` shows a full red ring with "unbounded"; `'not_applicable'` hides the ring; Elastic shows ∞ without a percentage.
- **Edge labels:** compact, for example `Read · 800/s · hop 0 ms`. Distinguish an explicit zero from unknown latency and from the downstream service time.
- **Overlays:** the critical path is the witness named by `latency.criticalPathId`; the miss path is the `read:miss` witness, drawn only when it is `active`. React never derives a path itself.
- **Failures and drops:** a failed check is not a request count, so unobserved failures show "Not modelled". Use only `entryRps.shed` as the explicit drop rate, never queued or waiting work.
- **Cost source labels:** "Organiser chart · `compute.medium`" or "AWS reference", from `priceRefs[].origin` and `chartId`.
- **Inspector sources:** preview numbers come from the worker's `explain()`. Canonical runs and AI-linked numbers come from `GET /api/engine/runs/:runId/derivations?pointer=`, always the **pinned** run, never the live canvas.

## 3. Implementation plan

### 3.1 How to work in this module

- **Build every slice against the I1 fixture.** Every panel renders a stored `ValidResult`, so each slice is built and reviewed against the fixture and switches to live data with no code change.
- **Never recompute.** Paths, timelines, totals and health come from the result. React never derives them.
- **One place for money:** `frontend/src/shared/ui/MoneyLink.tsx`. Health is always colour, icon **and** text.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Live feedback** | Every edit recolours the canvas within a frame, and bottlenecks are obvious | [RES-01](#res-01), [RES-02](#res-02) | Dragging the I1 cache hit ratio to 60% turns PostgreSQL to "104% cpu · Critical" |
| **2 · Detail and evidence** | Cost and latency are broken down line by line, and any number can be explained | [RES-03](#res-03), [RES-04](#res-04) | The I1 cost and latency panels show the reference values, and clicking PostgreSQL utilisation shows its formula |
| **3 · Time and reference** | Peaks and queue backlogs are visible over time, and every formula and source is published | [RES-05](#res-05), [RES-06](#res-06) | The queue example plots a backlog peaking at 6,000; `/reference` lists every formula |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [RES-01](#res-01) | Preview worker | 1 | RES-FR-01 to RES-FR-07 |
| [RES-02](#res-02) | Health visuals and path overlays | 1 | RES-FR-08, RES-FR-09, RES-FR-10, RES-FR-11 |
| [RES-03](#res-03) | Results dock, cost and latency panels | 2 | RES-FR-12, RES-FR-13, RES-FR-14 |
| [RES-04](#res-04) | Run inspector ("Explain this number") | 2 | RES-FR-15 |
| [RES-05](#res-05) | Peak timeline | 3 | RES-FR-16 |
| [RES-06](#res-06) | Engine reference page | 3 | RES-FR-17 |

### 3.4 Slices

<a id="res-01"></a>
#### RES-01 · Preview worker

*Increment 1 · implements RES-FR-01 to RES-FR-07*

- **Goal.** The engine runs in the browser on every committed edit, without blocking the UI, and never shows a result for an older edit.
- **Needs.** The engine package ([ENG-03](./03-calculation-engine.md#eng-03) onward); `GET /api/preview-bundle` ([PLT-05](./01-platform-and-operations.md#plt-05)); the store ([EDT-02](./04-canvas-editor-and-projects.md#edt-02)).
- **Build.**
  - `engine.worker.ts` exposes `PreviewWorkerApi` (CONTRACTS §7) via Comlink.
  - `previewClient.ts` provides sequence numbers, a 50 ms typing debounce flushed on commit, at most one request in flight and one pending, a duplicate-hash skip, and stale-reply drop by `seq` and `inputHash`.
  - **Init.** Call `init()` once with the body of `GET /api/preview-bundle`, which **is** the worker's `PreviewBundle` (`bundles` plus the knowledge subset); no client-side reshaping. Compare its digests with `/api/meta`; on a mismatch show "Engine data out of date — reload".
  - **Policy channel.** When the confirmed requirement or traits change (checklist edits, apply, undo), call `setPolicy({requirement, traits})` and then `recheckPolicy({seq, result, doc})` on the current valid result.
- **Rules.**
  - A policy refresh updates G4 coverage and G5 findings **without** re-running the engine: `inputHash` and `resultHash` stay the same.
  - The UI labels COST-04/06 break-evens, G10 and reviewer findings as "computed on save" (server-only).
  - An invalid graph sets `preview.status = 'invalid'`, clears "Verified", labels previous results stale, and disables reports and Architect buttons (ARCHITECTURE §6.2).
  - Findings (G5) and coverage (G4) are computed in the worker after a valid evaluation. These are `ComputedFinding`s for the current edit: the panel labels them "this edit" and offers neither Dismiss nor Fix. Once the save is acknowledged, it shows that version's persisted `Finding`s from `GET /api/findings`, which offer both.
  - No engine work ever runs on the main thread.
- **Tests.**
  - Commit-to-paint p95 < 50 ms on a 100-node generated graph, measured with `performance.mark` around submit and React commit.
  - Typing in RPS for 2 s never queues more than one pending evaluation.
  - A requirement-only edit changes coverage without changing `inputHash`.
  - `core/domain/fixtures/api/preview-bundle.json` passes `init()` unchanged, and a policy-only refresh changes findings but neither `inputHash` nor `resultHash` (CONTRACTS §10 check 12).
- **Done when.** All tests pass, and changing RPS from 1,000 to 3,000 on I1 recolours App and PostgreSQL to Critical.

<a id="res-02"></a>
#### RES-02 · Health visuals and path overlays

*Increment 1 · implements RES-FR-08, RES-FR-09, RES-FR-10, RES-FR-11*

- **Goal.** A user can see at a glance which component is the bottleneck, why, and which path is the slowest.
- **Needs.** [RES-01](#res-01); the canvas hooks ([EDT-03](./04-canvas-editor-and-projects.md#edt-03)).
- **Build.**
  - **Node:** a health badge, a utilisation ring filling to the binding ρ, the binding dimension label, and cost per node.
  - **Legend:** Healthy below 70%, Warning 70–95% inclusive, Critical above 95%, plus Idle and Elastic. Use text and symbols, not colour alone.
  - **"New" pulse** when health worsens compared with the previous run of the same regime (once; off with reduced motion).
  - **Edges:** thickness on log₁₀(1 + RPS) of the displayed regime, within bounds. Compact labels use the resolved operation, class rate and hop delay, for example `Read · 800/s · hop 0 ms`. Distinguish an explicit zero from unknown latency and from the downstream service time.
  - **Overlays from the engine's path witnesses:** the critical path is the witness named by `latency.criticalPathId`; the miss path is the `read:miss` witness, drawn only when it is `active`.
- **Rules.** React never derives a path itself.
- **Edge cases.** `rho: 'unbounded'` shows a full red ring with "unbounded"; `'not_applicable'` hides the ring; Elastic shows ∞ without a percentage.
- **Tests.**
  - On S-I1, PostgreSQL shows "80% cpu · Warning".
  - Dragging the cache hit ratio to 60% shows "104% cpu · Critical" and "unstable" latency within one frame of the worker reply.
  - The critical-path overlay follows `gw → lb → app → cache → db` (the `read:miss` witness).
- **Done when.** All tests pass.

<a id="res-03"></a>
#### RES-03 · Results dock, cost and latency panels

*Increment 2 · implements RES-FR-12, RES-FR-13, RES-FR-14*

- **Goal.** Cost and latency are broken down so that every line can be traced to its price source or formula, and the lines add up exactly to the totals.
- **Needs.** [RES-01](#res-01); the engine's cost and latency output ([ENG-07](./03-calculation-engine.md#eng-07), [ENG-11](./03-calculation-engine.md#eng-11)).
- **Build.**
  1. **Results dock.** Metric cards on the right, below the canvas on narrow screens. Show offered and admitted throughput, latency, failed requests and dropped requests. Filter messages locally by Info, Bottleneck, Error or Success without hiding the verdict.
  2. **Cost panel.**
     - **Contents:** the total (elasticity-weighted), the peak-provisioned figure, cost by component (Recharts bar), and the snapshot ID and date.
     - **Line items:** item, quantity with unit, elasticity, unit price, source label ("Organiser chart · `compute.medium`" or "AWS reference", from `priceRefs[].origin` and `chartId`), official link, retrieval date and derivation text.
     - **One row per cost line,** including lines that belong to no single component (public IPv4, internet data transfer). Never fold a line into another component's row. The rows add up exactly to the displayed total.
     - **Note under the table:** "Lines that are not in the organisers' price chart use AWS's official published price." No grouping or subtotal by source is needed.
     - **Exclusions:** scope exclusions (taxes, support plans, free tier, savings plans) and per-meter cost exclusions (for example "DNS queries not costed: set queries per month").
     - **Unavailable cost:** `UNAVAILABLE` shows the `PriceIssue` (item and node) and hides the totals.
  3. **Latency panel.** One row per **path witness** (`latency.paths`), with the critical one (`criticalPathId`) marked:
     - each hop's contribution (L_f, S, W_q, hop);
     - inactive witnesses greyed, for example "read:miss inactive at 100% hits";
     - the hit-weighted mean and the confidence label;
     - async completion per queue against its target (`'unbounded'` shown as such).
- **Rules.**
  - A failed check is not a request count: show "Not modelled" for unobserved failures.
  - Use only `entryRps.shed` as the explicit drop rate, never queued or waiting work.
  - All values are read from the result; none are recomputed.
- **Tests** on S-I1.
  - The HTTP API line shows $2,395.20, labelled "Organiser chart · `apigw.tier1`, `apigw.tier2`" and linking to the official API Gateway pricing page; the IPv4 and egress lines are labelled "AWS reference".
  - The latency panel lists `read:miss` 40.45 ms via `cache` (critical), `write` 39.44 ms and `read:hit` 28.33 ms, with hit-weighted 31.36 ms and confidence Medium.
- **Done when.** Both tests pass, and every displayed cost and latency number links to its derivation or price source.

<a id="res-04"></a>
#### RES-04 · Run inspector ("Explain this number")

*Increment 2 · implements RES-FR-15*

- **Goal.** Any number in the app, an AI answer or the PDF opens a panel showing exactly how it was calculated, from which inputs and sources.
- **Needs.** [RES-03](#res-03); the derivations route ([ENG-13](./03-calculation-engine.md#eng-13), CONTRACTS §5.6).
- **Build.** A side sheet opened by any `MetricChip` or panel number, deep-linkable at `/p/:projectId/runs/:runId?pointer=…` (the PDF links there). It shows:
  - the JSON Pointer, formula ID and expression;
  - the inputs, each clickable to its own derivation;
  - catalog entries with capacity source and URL;
  - price entries with official URL and snapshot date;
  - the regime, run ID and `resultHash`, and the assumptions used.

  A delta chip opens both runs side by side.
- **Rules.**
  - Selecting a metric on the highlighted critical path opens its existing evidence pointer. Never start a new run or recompute the path in React.
  - Preview numbers come from the worker's `explain()`. Canonical runs and AI-linked numbers come from `GET /api/engine/runs/:runId/derivations?pointer=`, always the **pinned** run, never the live canvas.
- **Tests.**
  - Clicking PostgreSQL utilisation shows `λr/μr + λw/μw = 200/500 + 200/500 = 0.80`, with clickable inputs and the organiser-chart source for `sql.small`.
  - The deep link opens the same sheet after login.
- **Done when.** Both tests pass.

<a id="res-05"></a>
#### RES-05 · Peak timeline

*Increment 3 · implements RES-FR-16*

- **Goal.** A chart shows how traffic, latency and queue backlog change through a peak and its recovery.
- **Needs.** The engine's `result.timeline` ([ENG-08](./03-calculation-engine.md#eng-08), CONTRACTS §3.3).
- **Build.** `PeakTimeline` (Recharts) renders the engine's `result.timeline` intervals directly.
  - **Series:** offered vs admitted entry RPS, shed rate, end-to-end latency per regime (with `unstable` marked) and backlog per queue. All are steps or linear segments from each interval's opening and closing values.
  - **Links:** each segment links to its derivation pointer.
  - **Overlap:** `recoveryOverlapsNextPeak` shows a warning band.
- **Rules.** React does no closed-form recomputation.
- **Tests.**
  - The ARCHITECTURE §8.6 queue example plots a backlog peaking at 6,000 and clearing 60 s after the burst.
  - A recovery-capacity drop mid-drain appears as a new segment with a changed slope.
- **Done when.** Both tests pass.

<a id="res-06"></a>
#### RES-06 · Engine reference page

*Increment 3 · implements RES-FR-17*

- **Goal.** Judges can read every formula, capacity, latency and price source the engine uses, in one place.
- **Needs.** `GET /api/reference` ([PLT-05](./01-platform-and-operations.md#plt-05)); the formula list ([ENG-13](./03-calculation-engine.md#eng-13)).
- **Build.** `/reference` renders `GET /api/reference`: the formulas with their justification, the capacity and latency registries with sources, the pricing snapshot summary and the assumptions register, using one generic sortable table component.
- **Done when.** Every formula in the [engine formula reference](./03-calculation-engine.md#engine-formula-reference) and every registry entry appears with its source.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [RES-01](#res-01) to [RES-06](#res-06), in `frontend/src/workers` (`engine.worker.ts`, `previewApi.ts`, `previewClient.ts`), `frontend/src/features/results` and `frontend/src/shared/ui/MoneyLink.tsx`, with the editor's canvas and page wired to them. **Not built:** G4/G5 in the worker and the saved findings with Dismiss and Fix (module 10 and `GET /api/findings` do not exist yet: findings are empty, coverage is `null`, and the Messages tab says so), and proposals P-1 to P-5.

- **RES-01:** the worker implements every CONTRACTS §7 call. `init` validates the preview bundle and returns its digests under the names `/api/meta` uses; a repeated input hash (a label-only edit) never re-runs the engine. The client numbers requests, debounces typing by 50 ms (flushed on commit), keeps one request in flight and one pending, drops stale replies, initialises once per digest and compares digests with `/api/meta` ("Engine data out of date — reload"). The policy channel refreshes G4/G5 without the engine; an invalid graph keeps the last results greyed and labelled "Stale", and `usePreviewBlocked` disables report and Architect buttons. Performance marks cover submit, reply and paint.
- **RES-02:** a legend in colour, icon and text; health rings; "80% cpu · Warning" text that opens the inspector; a one-time "New" pulse (none with reduced motion); edge labels such as `Read · 800/s · hop 0 ms (assumed)`; the critical-path and miss-path overlays from the engine's path witnesses.
- **RES-03:** metric cards, a message filter that never hides the verdict, a cost panel (one row per line, rows summing exactly to the total) and a latency panel. `MoneyLink.tsx` is the only place money is formatted.
- **RES-04:** the run inspector shows formula, inputs (each with its own derivation where it has one), catalog entries, prices, assumptions and hashes; preview numbers come from the worker's `explain()`, stored runs from the server. A delta chip compares two runs; `/p/:projectId/runs/:runId` works after sign-in.
- **RES-05:** the peak timeline charts traffic, latency (unstable marked), queue backlog and the overlap warning band, with a table linking each segment to its pointer.
- **RES-06:** `/reference` is one sortable table with a `?q=` filter the inspector links to.
- **Tests (24 web test files at the time of writing):** check 12 (the fixture initialises unchanged; a policy-only refresh keeps both hashes), 2 s of typing, stale replies dropped, duplicates skipped, digest mismatch, invalid and stale states, S-I1 "80% cpu · Warning", a 0.6 hit ratio giving "104% cpu · Critical" with unstable latency, 3,000 RPS recolouring App and PostgreSQL, the critical path gw→lb→app→cache→db, the $2,395.20 line with its source, rows summing to the total, latency 40.45 / 39.44 / 28.33 / 31.36 ms with confidence Medium, PostgreSQL utilisation → `util.primaryReplica`, the deep link after sign-in, the §8.6 timeline and reference sorting.
- **Gap for modules 02 and 03:** several engine formula IDs (for example `cap.pool`, `latency.node`, `ceiling.beta`) are missing from `GET /api/reference`, so acceptance criterion 10 is not met until they are added there.

| # | Deviation | Why |
|---|---|---|
| D1 | **Deep link by redirect.** `/p/:projectId/runs/:runId` redirects to `/p/:projectId?run=…&pointer=…&vs=…`; the parameters are removed when the inspector closes. | Importing the editor from this feature would create an import cycle |
| D2 | **Lazy loading.** The dock, the inspector and the reference page load on demand. | Exporting the routes from the feature index otherwise added Recharts to the main bundle (+152 KB gzipped; now +9.5 KB) |
| D3 | **Inspector sheet.** A non-modal Radix sheet rather than the shared `Sheet`, which is modal and fixed at 400 px. | Compare mode needs two columns beside the canvas |
| D4 | **Names.** The overlays are node and edge flags rather than `CriticalPath.tsx` and `MissPath.tsx`; `Findings.tsx` is `Messages.tsx` (the tab ID stays `issues`). | One overlay mechanism; the tab lists engine messages until module 10's findings exist |
| D5 | **Surge preview.** Plain inputs always carry the surge scenario, even at 1×; a what-if nests the surge only above 1× (§5.6). | Keeps the preview hash equal to the server's for the same input |
| D6 | **Duplicate skip in two layers.** A cheap document key on the client and the input hash in the worker. | No hashing on the main thread |
| D7 | **Node height** is 110 px (was 96) because nodes gained a health row; placement and tidy-layout spacing follow. | Room for the health text |
| D8 | **"Breaks at" precision** shows one decimal (1,187.5 RPS), also in module 04's node inspector, which shares the helper. | The engine's ceiling is not a whole number |
| D9 | **Performance test.** It checks the median of the 100-node engine time with two retries, not the browser p95 paint (RES-NFR-01 is not yet measured in a browser). | The shared build machine's load made a p95 gate flaky |
| D10 | **Typing debounce** is built and tested, but no editor input sends typing edits yet (inputs commit on blur or Enter). | Module 04's inputs commit on blur today |

## 4. Testing

- **Performance:** committed-edit-to-paint p95 under 50 ms at 100 nodes, measured with `performance.mark`; no engine work on the main thread.
- **Contract checks:** check 12 (preview bundle passes `init()` unchanged; policy-only refresh keeps `inputHash` and `resultHash`); the browser side of T-02 with [03 Calculation engine](./03-calculation-engine.md).
- **Traceability:** every displayed number links to its derivation or price source (G7 on the UI side).
- **Component tests** against the I1 fixture: the S-I1 values in [acceptance criteria](#16-acceptance-criteria) 4–8.
- **End-to-end:** the run inspector deep link opens after login; the queue-example timeline.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Responsiveness | Committed-edit-to-paint p95 < 50 ms at 100 nodes; no engine work on the main thread | [RES-01](#res-01) |
| Correctness | Stale worker replies are dropped; the UI never recomputes engine values; preview and canonical hashes are compared | [RES-01](#res-01), [04 Canvas editor](./04-canvas-editor-and-projects.md#state-and-data-flow) |
| Traceability | Every displayed number links to its derivation or price source (G7 on the UI side) | [RES-03](#res-03), [RES-04](#res-04) |
| Data freshness | Worker bundle digests are checked against `/api/meta`; a mismatch asks for a reload | [RES-01](#res-01) |
| Accessibility | Health as colour, icon and text; reduced motion respected | [RES-02](#res-02) |
| Honesty | "Not modelled", "unbounded" and "cost unavailable" are shown explicitly, never hidden or zeroed | [RES-02](#res-02), [RES-03](#res-03) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, a slice in this guide.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Assign the bottleneck banner and evidence panel to a slice.** `BottleneckBanner.tsx` and `EvidencePanel.tsx` are in the code layout, and the scope mentions the evidence panel, but no slice builds them. Add `RES-07 · Bottleneck banner`: "First to break: PostgreSQL at 1,187.5 RPS (CPU)", from the engine's ceilings ([ENG-12](./03-calculation-engine.md#eng-12)), with a click to select the node. Fold the evidence panel into [RES-04](#res-04). | A gap in the current plan; the banner is the clearest bottleneck cue for judges. | Small |
| **P-2** | **"Fix this bottleneck" chips** on a Critical node, for example "+1 replica → 68%, +$72/mo" or "Next tier → 45%, +$110/mo". The options and numbers come from the scenario sizer ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)), never from the AI. One click applies the change as a normal edit. | The brief scores "low-cost fixes" under AI decision intelligence (30%); this shows them directly on the canvas. | Medium: needs a small sizer call from module 12 |
| **P-3** | **Animated traffic on edges:** dots moving along each edge, speed scaled to its RPS, red when the target is Critical. Off with reduced motion. | A strong first impression in the demo; uses values already in the result. | Small to medium: canvas edge rendering only |
| **P-4** | **"Prices as of" label** on the cost panel: snapshot ID and date, linking to `/reference` (pairs with Catalog proposal P-3). | Makes repeatable, stored prices visible at a glance. | Small |
| **P-5** | **Fix the edge-thickness bounds.** The guide says "within bounds" but gives none. Set them as a code constant (for example 1–8 px) so canvases look the same everywhere and tests can assert them. | Closes a gap in the specification. | Trivial |
