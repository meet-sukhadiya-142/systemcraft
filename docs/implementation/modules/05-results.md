# 05 · Results and explanations (RES)

> **Module guide** · owner **E2**; **E1** reviews every number shown · area: Workspace · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> How engine output reaches the user: the preview worker, health colours and path overlays, cost and latency panels with price links, the peak timeline, the run inspector behind "Explain this number" and the engine reference page.

## 1. Scope

| | |
|---|---|
| **Owns** | The preview worker and its client, health visuals on nodes and edges, critical-path and miss-path overlays, cost and latency panels, the evidence panel, the peak timeline, the run inspector (derivations, deep links) and the `/reference` page |
| **Paths** | `frontend/src/workers/` (the preview worker), `frontend/src/features/results/**` (panels, canvas overlays, run inspector); node and edge health rendering through hooks the canvas calls |
| **Not here** | The numbers themselves ([Engine](./03-engine.md)); the verdict banner, status bar and autosave states ([Editor](./04-editor.md), `EDT-07`); scenario deltas and compare rows ([Scenarios](./11-scenarios.md)) |
| **Design authority** | A§6.3, A§6.6, A§6.9, A§6.11 (preview worker), A§8.11; CONTRACTS §3.3, §5.6, §7 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| Preview worker API (Comlink): `evaluate`, `setPolicy`, `recheckPolicy`, sequence and stale drop | CONTRACTS §7 | Editor (edit cycle), Scenarios (preview at a basis) |
| Health and overlay hooks for nodes and edges | [web app structure](./04-editor.md#web-app-structure) | Editor (canvas) |
| Panels and the run inspector, linkable by run ID and JSON Pointer | CONTRACTS §5.6 | AI panels (metric chips open the inspector) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `evaluate` in the worker; runs and derivations | [Engine](./03-engine.md) | CONTRACTS §5.6, §8 | The I1 result fixture (all eight cost lines, path witnesses, timeline) |
| Preview bundle | [Catalog](./02-catalog.md) | CONTRACTS §7, check 12 | `core/domain/fixtures/api/preview-bundle.json` |

## 3. Working independently

- Every panel renders a stored `ValidResult`, so each slice is built and reviewed against the I1 fixture and switches to live data with no code change.
- Money is formatted only in `frontend/src/shared/ui/MoneyLink.tsx`, health always as colour, icon and text ([AGENTS.md](https://github.com/meet-sukhadiya-142/systemcraft/blob/main/AGENTS.md)).

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [RES-01](#res-01) | Preview worker | E2 | 2.5 h | D2 | planned | E2-D2-01 |
| [RES-02](#res-02) | Health visuals | E2 | 2 h | D2 | planned | E2-D2-02 |
| [RES-03](#res-03) | Cost and latency panels | E2 | 2.5 h | D3 | planned | E2-D3-01 |
| [RES-04](#res-04) | Run inspector | E2 | 2 h | D3 | planned | E2-D3-02 |
| [RES-05](#res-05) | Peak timeline | E2 | 1 h | D3 | planned | E2-D3-04 |
| [RES-06](#res-06) | Engine reference page | E2 | 0.4 h | D4 | planned | part of E2-D4-05 |

## 5. Tests and thresholds

- Committed-edit-to-paint p95 under 50 ms at 100 nodes (C2.1); no engine work on the main thread.
- Contract check 12 (preview bundle); T-02 browser side with [Engine](./03-engine.md).
- Every displayed number links to its derivation or price source (G7 on the UI side).

## 6. Reference

*No reference sections moved here.*

## 7. Slice specifications

<a id="res-01"></a>
<a id="e2-d2-01"></a>
### RES-01 · Preview worker (2.5 h)

*Was E2-D2-01 · assignee E2 · due D2*

- **What.** `engine.worker.ts` exposes `PreviewWorkerApi` ([CONTRACTS.md](../CONTRACTS.md) §7) via Comlink. `previewClient.ts` provides sequence numbers, a 50 ms typing debounce flushed on commit, at most one in-flight and one pending request, duplicate-hash skip, and stale-reply drop by `seq` and `inputHash`.
- **Init.** `init()` once with the body of `GET /api/preview-bundle`, which **is** the worker's `PreviewBundle` (`bundles` plus the knowledge subset, finding 14); no client-side reshaping. Compare its digests with `/api/meta`. On a mismatch show "Engine data out of date — reload".
- **Policy channel.** When the confirmed requirement or traits change (checklist edits, apply, undo), call `setPolicy({requirement, traits})` and then `recheckPolicy({seq, result, doc})` on the current valid result.
  - G4 coverage and G5 findings refresh, and the engine is **not** re-run: `inputHash` and `resultHash` stay the same.
  - The UI labels COST-04/06 break-evens, G10 and reviewer findings as "computed on save" (server-only).
- **Behaviour.** An invalid graph sets `preview.status = 'invalid'`, clears "Verified", labels previous results stale, and disables reports and Architect buttons (A§6.2). Findings (G5) and coverage (G4) are computed in the worker after a valid evaluation. These are `ComputedFinding`s for the current edit: the panel labels them "this edit" and offers neither Dismiss nor Fix. Once the save is acknowledged, it shows that version's persisted `Finding`s from `GET /api/findings`, which have both (errata 2026-12-19).
- **Acceptance.**
  - Commit-to-paint p95 < 50 ms on a 100-node generated graph, measured with `performance.mark` around submit and React commit.
  - Typing in RPS for 2 s never queues more than one pending evaluation.
  - A requirement-only edit changes coverage without changing `inputHash`.
  - `core/domain/fixtures/api/preview-bundle.json` passes `init()` unchanged, and a policy-only refresh changes findings but neither `inputHash` nor `resultHash` (CONTRACTS §10 check 12).

<a id="res-02"></a>
<a id="e2-d2-02"></a>
### RES-02 · Health visuals (2 h)

*Was E2-D2-02 · assignee E2 · due D2*

- **What.**
  - Node health badge, a utilisation ring filling to the binding ρ, the binding dimension label, and cost per node. Canvas legend: Healthy below 70%, Warning 70–95% inclusive, Critical above 95%, plus Idle and Elastic. Use text and symbols, not colour alone.
  - A "new" pulse when health worsens versus the previous run of the same regime (once; disabled with reduced motion).
  - Edge thickness bounded on log₁₀(1 + RPS) of the displayed regime. Compact labels use the resolved operation, class rate and hop delay, e.g. `Read · 800/s · hop 0 ms`. Distinguish an explicit zero from unknown latency and the downstream service time.
  - **Overlays from the engine's path witnesses:** critical path = the witness named by `latency.criticalPathId`; miss path = the `read:miss` witness, drawn only when it is `active`. React never derives a path itself.
- **Edge cases.** `rho: 'unbounded'` shows a full red ring with "unbounded"; `'not_applicable'` hides the ring; Elastic shows ∞ without a percentage.
- **Acceptance.** On S-I1, PostgreSQL shows "80% cpu · Warning". Dragging the cache hit ratio to 60% shows "104% cpu · Critical" and "unstable" latency within one frame of the worker reply. The critical-path overlay follows `gw → lb → app → cache → db` (the `read:miss` witness).

<a id="res-03"></a>
<a id="e2-d3-01"></a>
### RES-03 · Cost and latency panels (2.5 h)

*Was E2-D3-01 · assignee E2 · due D3*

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

<a id="res-04"></a>
<a id="e2-d3-02"></a>
### RES-04 · Run inspector (2 h)

*Was E2-D3-02 · assignee E2 · due D3*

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

<a id="res-05"></a>
<a id="e2-d3-04"></a>
### RES-05 · Peak timeline (1 h)

*Was E2-D3-04 · assignee E2 · due D3*

- **What.** `PeakTimeline` (Recharts) renders the engine's `result.timeline` intervals directly ([CONTRACTS.md](../CONTRACTS.md) §3.3). React does no closed-form recomputation.
  - **Series:** offered vs admitted entry RPS, shed rate, E2E per regime (with `unstable` marked) and backlog per queue. All are steps or linear segments from each interval's opening and closing values.
  - **Links:** each segment links to its derivation pointer.
  - **Overlap:** `recoveryOverlapsNextPeak` shows a warning band.
- **Acceptance.**
  - The A§8.6 queue example plots a backlog peaking at 6,000 and clearing 60 s after the burst.
  - A recovery-capacity drop mid-drain appears as a new segment with a changed slope.

<a id="res-06"></a>
### RES-06 · Engine reference page (0.4 h)

*Split from E2-D4-05 (the rest: [JOB-06](./08-jobs.md#job-06)) · assignee E2 · due D4*

- **Engine reference page.** `/reference` renders `GET /api/reference` (formulas with justification, capacity and latency registries with sources, the pricing snapshot summary, the assumptions register) with one generic sortable table component.
