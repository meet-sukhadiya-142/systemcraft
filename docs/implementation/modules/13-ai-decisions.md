# 13 · AI decisions: report, Architect and reviewer (AID)

> **Module guide** · owner **E3**; **E2** builds the panels, **E1** owns the enumerator it merges with · area: Intelligence · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The decision features: a decision report with a FEASIBLE or INFEASIBLE verdict per option and one deterministic recommendation (G8), the AI Architect that proposes moves while the enumerator proves the lowest cost in a declared space, and the advisory reviewer R1, with their panels and the apply flow for Architect results.

## 1. Scope

| | |
|---|---|
| **Owns** | The report, Architect and review pipelines and their prompts, G8 trade-off coverage, the Architect's four modes and the merge with the enumerator, the reviewer R1; the report view, Architect timeline, Architect apply and reviewer findings panels |
| **Paths** | `ai/pipelines/src/pipelines/{report, architect, review}.ts`, their prompts in `ai/pipelines/prompts/`, `core/quality/src/g8/`, `frontend/src/features/ai/{ReportView, ArchitectTimeline, ReviewerFindings}.tsx` |
| **Not here** | The enumerator, bounds and G9 certificates ([Scenarios](./11-scenarios.md)); claims and the renderer ([AI assistant](./10-ai-assistant.md)); search records and jobs ([Scenarios](./11-scenarios.md), [Jobs](./08-jobs.md)) |
| **Design authority** | A§10.7, A§10.8, A§10.9, D-07, D-08, D-10, D-29; CONTRACTS §3.4, §3.5, §3.7, §5.8, §5.12, §8 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `runReport`, `runArchitect` (improve, from_proposal, from_numbers), `runReview` | CONTRACTS §8 | Jobs |
| Decision reports, Architect results with certificates, findings with targets | CONTRACTS §3.7, §5.9, §5.12 | Editor (apply), Knowledge (findings storage), Evaluation (B5, T-18) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `compare`, ranking and no-fit action; `enumerate` with resume; G9 | [Scenarios](./11-scenarios.md) | CONTRACTS §3.4, §3.5, §8 | The I1 surge set fixture; a scripted search event stream |
| Claims, bindings, renderer, context builder | [AI assistant](./10-ai-assistant.md) | CONTRACTS §3.7 | The renderer from AIA-06; static `RenderedAnswer` fixtures for the panels |
| Jobs, SSE, search records, recordings | [Jobs](./08-jobs.md), [Scenarios](./11-scenarios.md) | CONTRACTS §5.8, §5.12, §6 | In-memory ports; the scripted SSE stream |

## 3. Working independently

- Pipelines run on fixture LLM responses (`ai/fixtures/report/…`, `architect_moves/…`, `review/…`) and the committed search fixtures; the panels run on static fixtures. Real search replaces the scripted stream without a pipeline change.
- Nothing changes a design until the user clicks Apply; an Architect result applies only with current G3, G4 and G9 evidence and a matching base (T-23).

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [AID-01](#aid-01) | Decision report pipeline with G8 | E3 | 2.5 h | D4 | planned | E3-D4-01 |
| [AID-02](#aid-02) | Architect agent rounds, modes, merge and explanation | E3 | 4 h | D4 | planned | E3-D4-02 |
| [AID-03](#aid-03) | Reviewer R1 | E3 | 2 h | D4 | planned | E3-D4-03 |
| [AID-04](#aid-04) | Decision report view | E2 | 1.5 h | D4 | planned | E2-D4-03 |
| [AID-05](#aid-05) | Architect timeline, apply flow and reviewer findings | E2 | 2.5 h | D4 | planned | E2-D4-04 |

## 5. Tests and thresholds

- **Shares:** T-12 to T-14 (with [Scenarios](./11-scenarios.md)), T-18 (R1 on the B5 P0 slice, live), T-21 (P1), T-23 (zero disallowed dispatches; apply evidence).
- Fixture contracts for every pipeline; G8 minimum on every report.

## 6. Reference

*No reference sections moved here.*

## 7. Slice specifications

<a id="aid-01"></a>
<a id="e3-d4-01"></a>
### AID-01 · Decision report pipeline with G8 (2.5 h)

*Was E3-D4-01 · assignee E3 · due D4*

`pipelines/report.ts` per A§10.7:

1. **Load** the stored comparison with `await deps.scenarios.get(scenarioSetId)`. A direct report request never re-plans or recomputes, and the report shows the comparison's basis (version and surge).
2. **Retrieve** option-specific facts, including disqualifying conditions, and build `FactBinding`s per option from the options' actual variants and modes ([AIA-06](./10-ai-assistant.md#aia-06)).
3. **Model call.** The `report` task returns pros/cons per option, plus notes.
4. **G8** per option requires ≥ 1 cited advantage and ≥ 1 cited disadvantage **with a binding for that option**, plus evidence for the applicable dimensions. Unassessed dimensions are recorded explicitly.
5. **Render.** The renderer inserts the deterministic decision (the recommendation, the stored no-fit action, `withheld` or `all_blocked`) and every metric; savings render as delta claims with links to both runs.
6. **Degraded.** On G8 failure after repairs → `status: 'degraded'` with "AI explanation unavailable", and the deterministic comparison is still shown.

<a id="aid-02"></a>
<a id="e3-d4-02"></a>
### AID-02 · Architect agent rounds, modes, merge and explanation (4 h)

*Was E3-D4-02 · assignee E3 · due D4*

`pipelines/architect.ts` per A§10.8: `runArchitect(job: JobContext, deps)`.

**Modes** (`JobInput`, [CONTRACTS.md](../CONTRACTS.md) §3.8):

| Mode | Behaviour |
|---|---|
| `improve` | The pinned `basis` and an optional `SpaceRequest` (presets `i1_ingress`, `b10_01`) |
| `from_proposal` | A§10.8 "design from a requirement (draft first)". The UI first runs a normal draft job, with its own calls, clarifications and answers, then submits this mode on the draft's checked proposal. The baseline is that proposal's canonical run, and the destination head is the project head at submission. This job keeps the A§10.8 limits of ≤ 4 LLM calls + 2 repairs; the draft's extraction and topology calls were budgeted by the draft job (finding 15). It pins the draft proposal's stored policy and requirement revision (`JobContext.proposal`), not the project's current requirement (errata 2026-12-19) |
| `from_numbers` | Starts from the disclosed generic B.1 topology with the given workload and constraints (A§10.8). The server stores it as the baseline **run**, never as a version |
| `continue` | **No pipeline** (CONTRACTS §8): the runner loads the `SearchScope` and `CoverageRecord.continuation` of `resumeOf` and searches the next slice through the search port, `search(scope, continuation)`. **No model calls**, same S, same versions; the result is compared with the uninterrupted run in tests |

**Steps:**

1. **Baseline and policy.** Use the canonical `job.baseline` and effective `job.policy` supplied by the adapter. A proposal or continuation inherits its stored policy; never rebuild it from the current project. Imported/shared designs use `improve`, not a substituted topology, `from_numbers` or `draft`. Preserve constraints, locks and required behaviours; uncertain equivalence blocks a move. The model can never change the baseline or policy.
2. **Declare S:** `await deps.optimizer.declareScope(baselineRun, space)` stores the `SearchScope`.
3. **Run the enumerator:** `const stream = deps.optimizer.search(scope)`. Iterate `stream.candidates` for progress and agent feedback; the port has already stored and streamed each one. The pinned policy excludes disqualified candidates while searching.
4. **Agent rounds, in parallel with the enumerator.**
   - `architect_moves` receives the diagnosis, the allowed moves and the applicable facts.
   - Unknown moves, unbound parameters and any attempt to change locked requirements are rejected before execution.
   - Each legal proposal goes through the same sizing and engine path (`await deps.optimizer.sizeAll`, `await deps.engine.run`, then `deps.store.saveCandidate`), and verified failures, savings and rejection reason IDs are fed back.
   - **Checkpoint** after every completed step through `deps.checkpoint`: base hash, completed round, evaluated candidates, remaining limits.
   - **Stop** after 3 rounds, a non-improving round, a completed proof, cancellation (`job.signal`) or an exhausted budget. A model failure does not stop the deterministic search.
5. **Merge.** Any final scale-down or removal is a new candidate. Outside-S proposals are kept separate and never extend the proof.
6. **Certify, store, explain.**
   - `await stream.done` returns the `SearchResult` after the port has written the coverage record and, from D5A, the G9 certificate.
   - `architect_explain` runs under G6/G7.
   - For an existing design, explain the verified diff using cited before/after evidence. Name the bottleneck or cost driver, why the move helps, and what is lost. Include no-change, blocked and incomplete outcomes. An unsupported simplification remains an advisory finding, not a proposed edit. See [cases 46–47](../INTEGRATION-AND-TESTING.md#product-cases).
   - A checked **proposal** is stored only for a certified result that is strictly better than the baseline run, eligible and priced. An `INCOMPLETE` search keeps its continuation record (cursor, frontier, covered ranges, incumbent, unresolved prices, remaining limits) and **no** certificate or proposal; the user may "Continue search".

**Attempts and recovery** ([Jobs: job system](./08-jobs.md#job-system)):

- `job.attempt`, `attemptDeadline` and `remaining` come from the runner; the allowance is charged when a call is dispatched.
- On a second attempt, the checkpoint lists completed model steps, which are **not** repeated (a completed paid call is never re-sent), and the search resumes from its last persisted checkpoint in the **same** slice.
- Every write goes through `deps`, inside the attempt's ownership check; a stale attempt gets `E_STALE_ATTEMPT`.

**Budget:** ≤ 3 proposal calls + 1 explanation + ≤ 2 repairs, which is A§10.8's at most 4 LLM calls plus 2 repairs.

**Day 4 note.** G9 lands on D5A. Until then the result shows the best verified candidate with "coverage complete — verdict pending certificate", never an `OPTIMAL` or `INFEASIBLE` label, and no proposal is stored (C4.5 provisional).

**Tests:**

- **Interrupted B10-01** (finding 15). Stop the first slice after two sizings (`maxEvaluations: 2`) and load the stored continuation in a fresh process (a `continue` job on another worker). The continuation finishes the remaining two positions with zero `llm_call` events. Compare: the winner equals the uninterrupted run's, and the two slices' covered ranges are disjoint and together tile positions 0–3;
- a killed attempt resumes on attempt 2 without repeating a completed `architect_moves` call;
- `from_numbers` and `from_proposal` run, resume after a killed attempt and apply without any placeholder version: their candidate rows carry `baseline_run_id` and a null base version.
- **Continuing a search on an unapplied draft** (errata 2026-12-19). Interrupt a `from_proposal` search whose draft added a trait, then submit `continue`.
  - **D4:** it inherits the proposal reference and runs under the scope's stored policy (the draft's, with the added trait), so it is accepted with no `E_PROOF_STALE`, and the two slices' covered ranges tile the positions. The same `continue` after a change to the project's requirement is still accepted.
  - **D5A, once G9 lands:** the certificate covers both slices, and Apply after the requirement change shows the drift dialog.

<a id="aid-03"></a>
<a id="e3-d4-03"></a>
### AID-03 · Reviewer R1 (2 h)

*Was E3-D4-03 · assignee E3 · due D4*

`pipelines/review.ts` per A§10.9:

- **When it runs:** as a dependent step after drafts and Architect results (it never delays Apply), and on demand. Automatic runs follow the server setting `REVIEW_AUTORUN` (default `true`), so the T-18 slice rule (A§10.9) can switch them to on demand without a code change.
- **Blind context:** no generator rationale, no model identity.
- **Validation:** `ReviewFindings` are checked with G1 (real node IDs, applicable moves) and G6/G7, and stored with `source: 'reviewer'`.
- **Cache key:** includes confirmed requirements, gate evidence, retrieved facts and the rubric; never reuse by graph hash alone.
- **"Fix"** is a user action that starts an Architect job (`improve`) with the move pinned. A finding on a proposal can be fixed only after that proposal is applied (`target.appliedVersionId`); the job then improves the applied version. Fixes on an unapplied proposal aren't supported (errata 2026-12-19).
- **Measured on planted flaws** (errata 2026-12-19). E1 writes the B5 P0 slice on D5 afternoon ([EVR-09](./15-evaluation.md#e1-d5p-03)), and its judgement-targeted cases aren't shown to you before the live run. Don't tune the reviewer prompt on them. The reviewer prompt is frozen from the 15:00 `b5` run. If it must change afterwards, the 18:00 recordings are made with reviewer auto-runs off, and the `b5` live part is rerun and re-adjudicated on D6 morning, before `release-1`.
- **What a review binds to** (errata 2026-12-19). After a draft or Architect result, submit the dependent review with `input.proposalId`: it reviews that stored proposal's document, check run, gate evidence and stored effective policy (`JobContext.proposal`, resolved by E4 at submission), before or after Apply. A user's "Run review" on a saved version sends `versionId`. Pass the validated findings to `deps.store.saveFindings()` as `ComputedFinding[]`; the adapter attaches the job's own target (`proposal_id` or `version_id`, CONTRACTS §9 `findings`), so the pipeline never names one. G10's `alternatives` job binds the same way.

<a id="aid-04"></a>
<a id="e2-d4-03"></a>
### AID-04 · Decision report view (1.5 h)

*Was E2-D4-03 · assignee E2 · due D4*

- **What.** `ReportView` from `GET /api/reports/:id` is the AI-generated architecture documentation for a comparison. Reuse Compare's outcome and metric components instead of designing a separate sensitivity display, freeing 0.5 h for [SCN-12](./11-scenarios.md#scn-12). Show the basis and:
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

<a id="aid-05"></a>
<a id="e2-d4-04"></a>
### AID-05 · Architect timeline, apply flow and reviewer findings (2.5 h)

*Was E2-D4-04 · assignee E2 · due D4*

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
  - Flush, re-check the job's pins ([Editor: state and data flow](./04-editor.md#state-and-data-flow) step 7), then `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`.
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
- **Acceptance.** C4.5 in [ROADMAP.md](../ROADMAP.md):
  - the forced interruption shows INCOMPLETE without Apply, and "Continue search" reaches the uninterrupted result;
  - a canvas edit made while the Architect runs leads to `E_PROOF_STALE` and both choices, never a silent apply.
