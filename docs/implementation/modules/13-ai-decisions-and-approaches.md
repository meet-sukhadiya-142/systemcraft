# 13 · AI decisions and approaches (AID, APR)

> **In one line:** the features that turn engine numbers into decisions. The core release gives a decision report with a FEASIBLE or INFEASIBLE verdict per option and one deterministic recommendation, the AI Architect (the model proposes changes, the enumerator proves the lowest cost or INFEASIBLE in a declared space), and the advisory reviewer R1. The extended release adds approach sets (up to three verified architectures for one requirement, compared in a trade-off matrix), optimisation of shared versions and a lineage view. **The model composes and explains; code decides every number and every recommendation.**
>
> Area: Intelligence · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The brief's fourth pillar asks for AI decision intelligence: a decision report with a verdict per option, and an AI Architect that finds the lowest-cost design meeting the constraints or proves that none exists. This module owns those features, plus the reviewer R1 that looks for judgement defects the rule checks cannot see. It serves the **AI decision intelligence** score area (30%) and supports engine accuracy (30%) by never letting a model change a number. Users are designers comparing options and teams improving an existing design. The extended release (APR) answers "what are our options?" with several verified architectures for the same confirmed requirement.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The `report`, `architect` and `review` pipelines and their versioned prompts | The enumerator, sizer, bounds, G9 certificates, G10 and the `continue` job runner ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| G8 trade-off coverage (`core/quality/src/g8/`) | Issued claims, bindings, the renderer, G6 and G7 ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md)) |
| The Architect's four modes, agent rounds and the merge with the enumerator | Search records, jobs, SSE (server-sent events) and checkpoints ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md), [12](./12-scenarios-and-optimisation.md)) |
| The reviewer R1 and its findings | Storage of findings and the G5 checklist ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) |
| The report view, Architect timeline, Architect apply flow and reviewer findings panels | The apply rules, version history and pin checks ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)); the live-document write ([16 Real-time collaboration](./16-real-time-collaboration.md)) |
| (Extended) approach sets and the `approaches` job, `selectPatternSets`, `approachMatrix`, comparison and apply screens, shared optimisation and lineage | The draft pipeline's steps A–J ([11](./11-ai-draft-and-advisor.md)); requirement documents and questions ([14 Requirements and design review](./14-requirements-and-design-review.md)); queue fairness and provider limits ([01 Platform and operations](./01-platform-and-operations.md)) |

### 1.3 Functional requirements

**Decision report (AID)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| AID-FR-01 | Build a report from the stored comparison only: never re-plan or recompute, and show the comparison's basis (version and surge) | Must | [A§10.7](../../ARCHITECTURE.md#107-decision-report-d-08), D-08 |
| AID-FR-02 | Insert the deterministic decision (recommendation, stored no-fit action, `withheld` or `all_blocked`) and every metric through the renderer; the model can never change the recommendation | Must | A§10.7, D-08 |
| AID-FR-03 | Enforce G8 per option: at least one cited advantage and one cited disadvantage, each with a binding for that option, plus evidence for the applicable dimensions; record unassessed dimensions explicitly | Must | A§10.7, D-06 (G8 hard minimum) |
| AID-FR-04 | On G8 failure after repairs, mark the report `degraded` with "AI explanation unavailable" and still show the deterministic comparison | Must | A§10.7, G8 |
| AID-FR-05 | Render the A§10.7 sections: question and scenario, options table, verdict per option, pros and cons by dimension, recommendation with grounded rationale, risks and mitigations, what would change this decision, sources, footer with versions and "engine-verified within model assumptions" | Must | A§10.7 |
| AID-FR-06 | Make every number in the report a link to its pinned run, and every saving a delta claim linking both runs | Must | Brief, A§10.7 |
| AID-FR-07 | Offer **Copy report**: rendered text, citations and origin only, never prompts, credentials or raw model output; report a clipboard failure and allow manual selection | Should | A§14.5 (Should: Copy report) |

**AI Architect (AID)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| AID-FR-08 | Run the Architect in four modes: `improve`, `from_proposal`, `from_numbers` and `continue` (no model calls) | Must | [A§10.8](../../ARCHITECTURE.md#108-ai-architect-d-07), D-07, CONTRACTS §3.8, §8 |
| AID-FR-09 | Use the canonical baseline and effective policy supplied by the job adapter; never let the model change the baseline, policy, constraints, locks or required behaviours; block any move whose equivalence is uncertain | Must | A§10.8, A§10.8.1 |
| AID-FR-10 | Declare the search space S, run the enumerator, and run agent rounds in parallel; reject unknown moves, unbound parameters and changes to locked requirements before execution; send every legal proposal through the same sizing and engine path | Must | A§10.8 steps 2–4 |
| AID-FR-11 | Stop model calls after 3 rounds, a non-improving round, a completed proof, cancellation or an exhausted budget; a model failure never stops the deterministic search | Must | A§10.8 step 4 |
| AID-FR-12 | Keep the model budget at ≤ 3 proposal calls + 1 explanation + ≤ 2 repairs (A§10.8's at most 4 LLM calls plus 2 repairs) | Must | A§10.8 limits |
| AID-FR-13 | Checkpoint after every completed step and resume a second attempt without repeating a completed paid call; reject a stale attempt's writes with `E_STALE_ATTEMPT` | Must | A§10.8 errata 2026-12-18, A§7.4 |
| AID-FR-14 | Evaluate any final scale-down or removal as a new candidate; keep outside-S proposals separate so they never extend the proof | Must | A§10.8 step 5 |
| AID-FR-15 | Store a checked proposal only for a certified result that is strictly better than the baseline run, eligible and priced; an `INCOMPLETE` search keeps its continuation record and no certificate or proposal | Must | A§10.8 step 6, G9 |
| AID-FR-16 | Explain an existing design's verified diff with cited before/after evidence: the bottleneck or cost driver, why the move helps, what is lost; cover no-change, blocked and incomplete outcomes; keep an unsupported simplification as an advisory finding, not an edit | Must | [A§10.8.1](../../ARCHITECTURE.md#1081-optimise-an-existing-or-shared-design) |
| AID-FR-17 | Until G9 certificates exist, show the best verified candidate with "coverage complete — verdict pending certificate", never an `OPTIMAL` or `INFEASIBLE` label, store no proposal and offer no Apply | Must | Finding 30, ROADMAP S4.5 |
| AID-FR-18 | Provide the Architect start dialog (improve with scope presets, from requirement, from numbers, optional pinned move), the live timeline, Original / Proposed comparison and "Continue search" for `INCOMPLETE` | Must | A§10.8, A§10.8.1 |
| AID-FR-19 | Offer Apply only for a checked proposal with a certificate; re-check the pins; on `409 E_PROOF_STALE` offer "Re-run the Architect on the current design" or "Save the proposed design as my edit"; show "Applied · Undo · View diff" only after success | Must | A§7.6, T-23 |

**Reviewer R1 (AID)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| AID-FR-20 | Run R1 on demand ("Run review") on a checked proposal or a saved version | Must | [A§10.9](../../ARCHITECTURE.md#109-reviewer-r1-d-10), A§14.5 (review on demand) |
| AID-FR-21 | Run R1 automatically as a dependent step after drafts and Architect results, never delaying Apply, when `REVIEW_AUTORUN` is `true` | Should | A§10.9, A§14.5 (automatic review only while T-18 allows) |
| AID-FR-22 | Give R1 a blind context (no generator rationale, no model identity); validate findings with G1, G6 and G7; store them with `source: 'reviewer'` | Must | A§10.9, D-10 |
| AID-FR-23 | Key the review cache on confirmed requirements, gate evidence, retrieved facts and the rubric, never on graph hash alone | Must | A§10.9 |
| AID-FR-24 | Bind each review to what was reviewed (`proposalId` or `versionId`) and show it on every finding card | Must | A§10.9 errata 2026-12-19 |
| AID-FR-25 | Make "Fix" an explicit user action that starts an `improve` Architect job with the move pinned; on a proposal, allow it only after that proposal is applied | Must | A§10.9 |

**Approaches and shared optimisation (APR, extended)**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| APR-FR-01 | Let an editor request an approach set of up to 3 approaches (default `workspace.approachesDefault`) for a confirmed requirement revision, with an optional base version | Later | [PLATFORM §7.3](../../PLATFORM-ARCHITECTURE.md#73-approach-sets), D-39 |
| APR-FR-02 | Choose pattern sets deterministically with `selectPatternSets`, keeping only sets that differ in at least one decisive dimension, and explain when fewer are returned | Later | PLATFORM §7.3 step 3 |
| APR-FR-03 | Run the `approaches` job: draft steps A–D once, E–J per pattern set two at a time with one shared repair limit and one budget reservation, the five failure tests and N+1 on each sized design, each approach streamed as a `partial_result` | Later | PLATFORM §7.3, A§10.5 step L |
| APR-FR-04 | End a job that meets blocking questions as `Blocked` (`waiting_for_answers`) and start one continue job when the answers create a new revision | Later | PLATFORM §7.2 |
| APR-FR-05 | Report an approach that fails validation as `not_produced` with reasons, mark the set `degraded`, and fall back to one labelled template approach when the gateway stays down past the deferral limit | Later | PLATFORM §7.3, §7.6 |
| APR-FR-06 | Build the trade-off matrix with `approachMatrix` from runs and checks only, mark dominated approaches, and take the recommendation from `compare()` (A§9.7); produce no weighted score | Later | PLATFORM §7.4, D-23 |
| APR-FR-07 | Explain each approach and the matrix by claim IDs only (G6–G8); withhold text that contains a free number | Later | PLATFORM §7.1, §7.4 |
| APR-FR-08 | Apply an approach as a new version with origin `ai_approach` (a template approach keeps `reference_template`) through the live-document apply rules | Later | PLATFORM §7.3, D-32 |
| APR-FR-09 | Provide the request dialog, progress with queue position and partial results, the matrix, side-by-side diagrams, apply with undo and request review | Later | [PLATFORM §7](../../PLATFORM-ARCHITECTURE.md#7-ai-architecture-generation) |
| APR-FR-10 | Let any editor optimise any version (head, approved version or approach) with the existing Architect job, compare it with the original, and say whose version was the baseline and whether it is approved | Later | [PLATFORM §8](../../PLATFORM-ARCHITECTURE.md#8-architecture-optimisation) |
| APR-FR-11 | Show a lineage graph from requirement revisions to approach sets, approaches, versions, optimisations and approvals, each linked to its evidence | Later | PLATFORM §7.5 |
| APR-FR-12 | Support more than three approaches, user-chosen pattern sets and a fixed existing-version baseline option | Later (M2+) | Old APR-07 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| AID-NFR-01 | Grounding | Every number in AI text is a claim bound to stored engine output (G6, G7); zero free numbers displayed |
| AID-NFR-02 | Authorised tool use (T-23) | Zero disallowed dispatches; every applied Architect change has current G3, G4 and G9 evidence and a matching base revision |
| AID-NFR-03 | Architect time | 60 s per attempt [A]; at most 180 s for a job with its one recovery; first verified result in about 3 s [A] |
| AID-NFR-04 | Search limits | At most 8 binary switches in S; 3 agent rounds × 5 moves; at most 256 topologies before sizing |
| AID-NFR-05 | Paid-call safety | A completed paid call is never re-sent on a retry or resume |
| AID-NFR-06 | Reviewer quality (T-18) | Measured on the B5 P0 slice; if R1 catches fewer than 2 of 3 planted flaws, or more than a third of its findings on clean references are judged false, automatic runs become on demand |
| AID-NFR-07 | Report safety | Copy report and exports never contain prompts, credentials or raw model output |
| APR-NFR-01 | Determinism | The same revision, bundles and recorded responses give the same pattern sets, byte-identical matrices in Node and the browser, and the same recommendation |
| APR-NFR-02 | Approach job time | 150 s per attempt (`jobs.approaches.maxDurationSec`) |
| APR-NFR-03 | Tenant isolation | Approach rows are project data under RLS (row-level security); prompts contain only the authorised project's data (A§10.3) |
| APR-NFR-04 | Accessibility | Keyboard and screen-reader checks pass on the matrix and comparison screens |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `REVIEW_AUTORUN` | Env var | `true` | `true`, `false` | `false` makes R1 on demand only; `GET /api/meta` reports it as `reviewAutoRun`. A change needs a recreated container (`up -d --force-recreate`) |
| Agent rounds, moves per round | Code constant (A§10.8) | 3 rounds, 5 moves | Fixed by A§10.8 | Stops model proposals |
| Switches in S, topologies before sizing | Code constant (A§10.8) | 8, 256 | Fixed by A§10.8 | Size of the declared space |
| Architect model budget | Code constant (A§10.8) | ≤ 3 proposal calls + 1 explanation + ≤ 2 repairs | Fixed by A§10.8 | Charged when a call is dispatched |
| Architect time per attempt | Code constant (A§10.8, A§7.4); platform setting `simulation.architectSearchSec` in the extended release | 60 s | 10–120 s (platform setting) | Attempt deadline |
| Search presets | Data (CONTRACTS §5.12) | `i1_ingress`, `b10_01` | These two | Named spaces offered in the start dialog |
| `features.approaches` | Platform and workspace setting (extended) | `true` | `true`, `false`; a workspace can only opt out | Off returns `404 E_FEATURE_DISABLED` |
| `ai.approaches.max` | Platform setting (extended) | 3 | 1–3 | Approaches per set |
| `workspace.approachesDefault` | Workspace setting (extended) | 3 | 1 – `ai.approaches.max` | Default count in the request dialog |
| `jobs.approaches.maxDurationSec` | Platform setting (extended) | 150 | 10–300 | Per attempt |
| `usage.approachSetsPerDay` | Platform default, per-workspace override (extended) | 50 | 0–100,000 | Warn at 80%; `429 E_USAGE_LIMIT` above |
| Approaches composed in parallel | Code constant (PLATFORM §7.3) | 2 | Fixed | Concurrency inside one job |
| Gateway deferral limit | Owned by [01](./01-platform-and-operations.md#ops-03) | 10 minutes in total | — | After it, an approach set falls back to a template approach or fails with `E_GATEWAY_UNAVAILABLE` |

AI model routes, provider settings and limits are owned by [09 AI gateway and providers](./09-ai-gateway-and-providers.md).

### 1.6 Acceptance criteria

1. A report built from the I1 surge set fixture shows the comparison's basis, one deterministic outcome card, and at least one cited pro and con per option; every number links to its pinned run and a saving opens both runs (AID-FR-01–06).
2. A degraded fixture report shows "AI explanation unavailable — deterministic comparison shown" and still shows the deterministic decision (AID-FR-04).
3. Interrupting B10-01 after two sizings (`maxEvaluations: 2`) and continuing in a fresh process finishes the remaining two positions with zero `llm_call` events; the winner equals the uninterrupted run's, and the two slices' covered ranges are disjoint and together tile positions 0–3 (AID-FR-08, AID-FR-13).
4. A killed attempt resumes on attempt 2 without repeating a completed `architect_moves` call (AID-FR-13, AID-NFR-05).
5. `from_numbers` and `from_proposal` run, resume after a killed attempt and apply without any placeholder version: their candidate rows carry `baseline_run_id` and a null base version (AID-FR-08).
6. Before G9 certificates exist, S-B1001 shows the best verified candidate (horizontal at 216,240,000 micro-USD) with "coverage complete — verdict pending certificate", no `OPTIMAL`/`INFEASIBLE` label and no Apply (AID-FR-17).
7. A forced interruption shows `INCOMPLETE` without Apply, and "Continue search" reaches the uninterrupted result (AID-FR-15, AID-FR-18).
8. A canvas edit made while the Architect runs leads to `409 E_PROOF_STALE` and both choices, never a silent apply (AID-FR-19, AID-NFR-02).
9. A reviewer finding on an unapplied proposal shows "Fix" disabled with "Apply the proposal first"; after Apply it improves the applied version (AID-FR-24, AID-FR-25).
10. With `reviewAutoRun: false`, the panel says "Reviewer: on demand" and "Run review" is the only way to get a review (AID-FR-20, AID-FR-21).
11. (Extended) The fixture transport gives three approaches; one malformed composition makes that approach `not_produced` and the set `degraded`; the recommendation equals `compare()` over the produced approaches (APR-FR-03, APR-FR-05, APR-FR-06).
12. (Extended) Optimising a colleague's version leaves it unchanged until someone applies the result; applying needs re-approval; every lineage link resolves to a stored run (APR-FR-10, APR-FR-11).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `compare`, ranking and no-fit action; `declareScope`, `search` with resume, `sizeAll`; G9 certificates | CONTRACTS §3.4, §3.5, §8 | The I1 surge set fixture; a scripted search event stream |
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | Claims, bindings, renderer, context builder; draft steps A–J (extended) | CONTRACTS §3.7; A§10.5 | The renderer from [AIA-06](./11-ai-draft-and-advisor.md#aia-06); static `RenderedAnswer` fixtures |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Jobs, SSE, checkpoints, attempts | CONTRACTS §5.8, §6 | In-memory ports; the scripted SSE stream |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | `LLMClient` and task routes (`report`, `architect_moves`, `architect_explain`, `review`) | CONTRACTS §8 | `LLM_TRANSPORT=fixture` with `ai/fixtures/<task>/…` |
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `engine.run` for every candidate | CONTRACTS §8 | The I1 and B10-01 fixtures |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Apply rules, pin checks, versions | [Versions, runs and apply](./04-canvas-editor-and-projects.md#versions-runs-and-apply) | — |
| Uses (extended) | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | Pattern catalogue and traits | A§10.4 | Knowledge fixtures |
| Uses (extended) | [14 Requirements and design review](./14-requirements-and-design-review.md) | Confirmed revisions, blocking questions, approvals | CONTRACTS §12 | REQ fixtures |
| Uses (extended) | [01 Platform and operations](./01-platform-and-operations.md) | Admission, fair dispatch, provider limiter | PLATFORM §12 | Per-process limits |
| Used by | [08 Jobs](./08-jobs-events-and-tracing.md) | `runReport`, `runArchitect`, `runReview`; (extended) the `approaches` pipeline | CONTRACTS §8 | — |
| Used by | [04 Editor](./04-canvas-editor-and-projects.md), [10 Knowledge](./10-knowledge-and-policy-checks.md), [18 Evaluation and release](./18-evaluation-and-release.md) | Architect results to apply; findings with targets; B5 and T-18 | CONTRACTS §3.7, §5.9, §5.12 | — |
| Used by (extended) | [14 Requirements](./14-requirements-and-design-review.md), [17 Community sharing](./17-community-sharing.md) | Approach sets from a revision; decision reports as optional post extras; lineage as headline evidence | CONTRACTS §12.5 | Extras omitted |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Decision report | The AI-generated architecture documentation for a stored comparison: deterministic decision plus cited pros and cons |
| G8 | Trade-off coverage check: each option has a substantiated pro **and** con, plus evidence for the applicable dimensions |
| No-fit action | The stored deterministic outcome when no option is eligible (`withheld` or `all_blocked` are related outcomes) |
| AI Architect | The job that proposes moves through a model while the enumerator searches the declared space S |
| S (declared space) | Up to 8 binary switches `(site, move, fixed parameters)` with their legal sizes, stored as a `SearchScope` |
| Enumerator | The deterministic search over S ([12](./12-scenarios-and-optimisation.md#scn-07)) |
| G9 certificate | Proof that every branch of S is covered by evaluation or a valid bound; exists only for `OPTIMAL` and `INFEASIBLE` |
| `OPTIMAL` / `INFEASIBLE` / `INCOMPLETE` | Search statuses (not configuration verdicts): lowest cost within S; no eligible solution in S; at least one unproved configuration remains |
| Continuation record | The persisted progress of an incomplete search: cursor, frontier, covered ranges, incumbent, unresolved prices, remaining limits |
| Checked proposal | A stored candidate design that passed every check and may be applied |
| Pins | The base version, requirement revision, client revision and basis a job was submitted against |
| `E_PROOF_STALE` | The apply error when the live design no longer matches the job's pins |
| Reviewer R1 | An advisory model review with a blind context; its findings never approve or apply a change |
| Approach set | Up to three verified candidate architectures for one requirement revision, built from distinct pattern sets (extended) |
| Pattern set | A named combination of patterns (caching strategy, write path, compute model, data store family) |
| Decisive dimension | One of those four; two pattern sets must differ in at least one |
| Trade-off matrix | Engine-derived values per approach and dimension, each a claim with a pointer |
| Dominated approach | One that is worse or equal on every measured dimension |
| Lineage | The graph of where a design came from: revision → approach set → approach → versions → optimisation → approval |

### 2.2 Code layout

| Path | Contents |
|---|---|
| `ai/pipelines/src/pipelines/report.ts`, `architect.ts`, `review.ts` | The core pipelines |
| `ai/pipelines/prompts/` | Versioned prompts (`<task>@vN.md`) |
| `core/quality/src/g8/` | G8 |
| `frontend/src/features/ai/ReportView.tsx`, `ArchitectTimeline.tsx`, `ReviewerFindings.tsx` | Core panels |
| `ai/pipelines/src/pipelines/approaches.ts` (extended) | The approach-set pipeline |
| `core/knowledge/src/patterns/select.ts` (extended, with [10](./10-knowledge-and-policy-checks.md)) | `selectPatternSets` |
| `core/scenarios/src/approach-matrix.ts` (extended, with [12](./12-scenarios-and-optimisation.md)) | `approachMatrix` |
| `backend/src/modules/approaches/**`, `database/src/schema/approaches.ts`, `frontend/src/features/approaches/**` (extended) | Routes, tables and screens |
| `core/domain/src/schemas/approaches.ts` (extended) | Types, changed only through contract PRs |

### 2.3 Decision report pipeline

`pipelines/report.ts`, per [A§10.7](../../ARCHITECTURE.md#107-decision-report-d-08):

1. **Load** the stored comparison with `await deps.scenarios.get(scenarioSetId)`. Never re-plan or recompute; show the basis (version and surge).
2. **Retrieve** option-specific facts, including disqualifying conditions. Build `FactBinding`s per option from the options' actual variants and modes ([AIA-06](./11-ai-draft-and-advisor.md#aia-06)).
3. **Model call.** The `report` task returns pros and cons per option, plus notes.
4. **G8** per option: ≥ 1 cited advantage and ≥ 1 cited disadvantage **with a binding for that option**, plus evidence for the applicable dimensions. Unassessed dimensions are recorded explicitly.
5. **Render.** The renderer inserts the deterministic decision (recommendation, stored no-fit action, `withheld` or `all_blocked`) and every metric. Savings render as delta claims linked to both runs.
6. **Degraded.** G8 failure after repairs → `status: 'degraded'`, "AI explanation unavailable", and the deterministic comparison is still shown.

**Deterministic core (A§9.7).** Options, fair sizing, verdicts per check and regime, eligibility, ranking, one recommendation or the stored no-fit action, and precomputed deltas, with the binding margin and next eligible comparison. With unavailable pricing, the report names the missing evidence instead of a winner or a corrective move. Use qualitative card labels, never invented metric scores.

**Architecture documentation.** The checked report can be copied or included in the matching PDF export. It keeps the workload, assumptions, option IDs, linked evidence, origin and limitations. A stale report is never attached to a later revision. There is no extra generation job.

### 2.4 AI Architect

`pipelines/architect.ts`, per [A§10.8](../../ARCHITECTURE.md#108-ai-architect-d-07): `runArchitect(job: JobContext, deps)`.

**Modes** (`JobInput`, CONTRACTS §3.8):

| Mode | Behaviour |
|---|---|
| `improve` | The pinned `basis` and an optional `SpaceRequest` (presets `i1_ingress`, `b10_01`) |
| `from_proposal` | "Design from a requirement (draft first)". The UI first runs a normal draft job, with its own calls, clarifications and answers, then submits this mode on the draft's checked proposal. The baseline is that proposal's canonical run; the destination head is the project head at submission. This job keeps the limit of ≤ 4 LLM calls + 2 repairs; the draft's calls were budgeted by the draft job (finding 15). It pins the draft proposal's stored policy and requirement revision (`JobContext.proposal`), not the project's current requirement (errata 2026-12-19) |
| `from_numbers` | Starts from the disclosed generic B.1 topology with the given workload and constraints, never inferring a domain from RPS. The server stores it as the baseline **run**, never as a version |
| `continue` | **No pipeline** (CONTRACTS §8). The runner loads the `SearchScope` and `CoverageRecord.continuation` of `resumeOf` and searches the next slice through `search(scope, continuation)`. **No model calls**, same S, same versions |

**Steps.**

1. **Baseline and policy.** Use the canonical `job.baseline` and effective `job.policy` from the adapter. A proposal or continuation inherits its stored policy; never rebuild it from the current project. Imported or shared designs use `improve`, not a substituted topology, `from_numbers` or `draft`. Preserve constraints, locks and required behaviours; uncertain equivalence blocks a move.
2. **Declare S.** `await deps.optimizer.declareScope(baselineRun, space)` stores the `SearchScope`.
3. **Run the enumerator.** `const stream = deps.optimizer.search(scope)`. Iterate `stream.candidates` for progress and agent feedback; the port has already stored and streamed each candidate. The pinned policy excludes disqualified candidates during the search.
4. **Agent rounds, in parallel with the enumerator.**
   - `architect_moves` receives the diagnosis, the allowed moves (the A§10.8 move library) and the applicable facts.
   - Unknown moves, unbound parameters and attempts to change locked requirements are rejected before execution.
   - Each legal proposal goes through `await deps.optimizer.sizeAll`, `await deps.engine.run`, then `deps.store.saveCandidate`. Verified failures, savings and rejection reason IDs are fed back.
   - **Checkpoint** after every completed step through `deps.checkpoint`: base hash, completed round, evaluated candidates, remaining limits.
   - **Stop** after 3 rounds, a non-improving round, a completed proof, cancellation (`job.signal`) or an exhausted budget.
5. **Merge.** A final scale-down or removal is a new candidate. Outside-S proposals are kept separate and never extend the proof.
6. **Certify, store, explain.**
   - `await stream.done` returns the `SearchResult` after the port has written the coverage record and the G9 certificate.
   - `architect_explain` runs under G6 and G7.
   - For an existing design, explain the verified diff (AID-FR-16; [product cases 46–47](../INTEGRATION-AND-TESTING.md#product-cases)).
   - Store a checked proposal only for a certified, strictly better, eligible, priced result. An `INCOMPLETE` search keeps its continuation record and **no** certificate or proposal; the user may "Continue search".

**Attempts and recovery** ([08 Jobs](./08-jobs-events-and-tracing.md#job-system)).

- `job.attempt`, `attemptDeadline` and `remaining` come from the runner. The allowance is charged when a call is dispatched.
- On a second attempt, the checkpoint lists completed model steps, which are **not** repeated, and the search resumes from its last persisted checkpoint in the **same** slice.
- Every write goes through `deps`, inside the attempt's ownership check. A stale attempt gets `E_STALE_ATTEMPT`.
- A retry of the same job keeps its remaining limits; "Continue search" starts a new slice with fresh ones. Only a changed engine, catalog, pricing, assumptions or knowledge version, or a new build, invalidates a continuation; project changes are caught at apply. G9 accepts the union of slices only if their covered ranges tile S exactly once.

**Before G9 exists.** The enumerator can report complete coverage without a certificate. Until [SCN-13](./12-scenarios-and-optimisation.md#scn-13) provides G9, the result shows the best verified candidate with "coverage complete — verdict pending certificate", never `OPTIMAL` or `INFEASIBLE` (finding 30), stores no proposal and offers no Apply.

### 2.5 Architect screens and the apply flow

- **Optimise existing ([A§10.8.1](../../ARCHITECTURE.md#1081-optimise-an-existing-or-shared-design)).** From a saved or imported graph, show its current basis, required behaviours and locks before starting `improve`. Reuse Compare and the graph renderer for Original / Proposed, highlighting only changed nodes and edges. Include a text diff, signed deltas linked to both runs, reasons and trade-offs. Keep the original until Apply; a result that cannot be applied explains why.
- **Start dialog.**
  - **improve:** the current basis, plus a scope choice: default, "I1 ingress (tiers locked)" = preset `i1_ingress`, or "B10-01" = preset `b10_01`.
  - **from requirement:** runs a normal draft job first (with its clarification form); when that draft's proposal is checked, the client submits `{mode: 'from_proposal', proposalId}` automatically (finding 15).
  - **from numbers:** a workload and constraints form, with no base needed.
  - An optional pinned move from a finding.
- **Live view.**
  - The candidate list comes from SSE `candidate` events: kept ✓, rejected ✗ with the reason code in words, duplicate, pruned, unresolved.
  - A best-verified-cost chart and a before/after summary.
  - Search status `OPTIMAL` / `INFEASIBLE` / `INCOMPLETE`, with the scope from `GET /api/search/scopes/:id` (switches, locks, omitted sites) and coverage from `GET /api/search/coverage/:id` (counts or the unexplored frontier).
  - The certificate from `GET /api/search/certificates/:id`, which exists only for `OPTIMAL` and `INFEASIBLE`.
- **INCOMPLETE.** Offer "Continue search", which submits `{kind: 'architect', input: {kind: 'architect', mode: 'continue', resumeOf: jobId}}` and makes no model calls. There is never an Apply button.
- **Apply.** Shown only when `proposal.state === 'checked'` and a certificate exists.
  1. Flush, re-check the job's pins ([04: state and data flow](./04-canvas-editor-and-projects.md#state-and-data-flow) step 7), then `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`.
  2. `409 E_PROOF_STALE` shows the diff with two choices: "Re-run the Architect on the current design" (a new job) or "Save the proposed design as my edit". The second saves through `POST /api/projects/:id/versions`, labelled "Your edit — not certified, no savings claim".
  3. "Applied · Undo · View diff" appears **only** after the apply succeeds.

**Worked comparison (A§10.8.1).** I1 at 1× removes only the redundant gateway, not its downstream ALB: −$2,395.20/month and −5 ms, with the database still at 80%. If keys, usage plans, authorisation, request validation or per-client throttling are required, the boundary is not removed. At 3×, gateway removal alone cannot repair an overloaded primary.

### 2.6 Reviewer R1

`pipelines/review.ts`, per [A§10.9](../../ARCHITECTURE.md#109-reviewer-r1-d-10):

- **When it runs.** As a dependent step after drafts and Architect results (never delaying Apply), and on demand. Automatic runs follow `REVIEW_AUTORUN`, so the T-18 rule can switch them to on demand without a code change.
- **Blind context.** The requirement, graph DSL, engine-issued claims, checked facts, gate results and J1–J8; no generator rationale, no model identity. The reviewer is advisory, not a second capacity calculation. Self-reported confidence never enters ranking.
- **Validation.** `ReviewFindings` are checked with G1 (real node IDs, applicable moves), then G6 and G7, and stored with `source: 'reviewer'`.
- **Cache key.** Confirmed requirements, gate evidence, retrieved facts and the rubric; never the graph hash alone.
- **What a review binds to** (errata 2026-12-19). After a draft or Architect result, the dependent review is submitted with `input.proposalId`: it reviews that stored proposal's document, check run, gate evidence and stored effective policy (`JobContext.proposal`, resolved by the job adapter at submission), before or after Apply. "Run review" on a saved version sends `versionId`. The pipeline passes validated findings to `deps.store.saveFindings()` as `ComputedFinding[]`; the adapter attaches the job's own target (`proposal_id` or `version_id`, CONTRACTS §9 `findings`), so the pipeline never names one. G10's `alternatives` job binds the same way.
- **Fix.** A user action that starts an Architect `improve` job with the move pinned. A finding on a proposal can be fixed only after that proposal is applied (`target.appliedVersionId`); the job then improves the applied version. Fixes on an unapplied proposal are not supported.
- **Independence.** The critic route prefers a model family other than the generator's when one qualifies (A§2.2); otherwise independence is partial, mitigated by blind inputs, a separate prompt and the rubric, and the evaluation reports it (RK-10).
- **Measured on planted flaws** (T-18, errata 2026-12-19). The B5 P0 slice ([EVR-09](./18-evaluation-and-release.md#evr-09)) is written by someone other than the reviewer-prompt author, and its judgement-targeted cases are not shown to the prompt author before the live run. Do not tune the reviewer prompt on them. The reviewer prompt is frozen from the `b5` evaluation run. If it must change afterwards, the demo recordings are made with reviewer auto-runs off, and the `b5` live part is rerun and re-adjudicated before `release-1`. A flaw counts as caught only if a valid finding names the right item and node, is new compared with the original design's review, and two people confirm it.

**Findings panel.** Advisory cards: severity, nodes (click to focus) and the rendered rationale, with "Fix" and "Dismiss". Each card says what was reviewed, from `Finding.target`: "proposal" or "version vN". The proposal panel loads findings by `proposalId`; the findings panel loads the current version's by `versionId`.

- On a proposal finding, "Fix" stays disabled with "Apply the proposal first" until `target.appliedVersionId` is set. It then improves that version (`basis.versionId = appliedVersionId`).
- **Run review** is an explicit action in the proposal panel and the findings panel:
  - on a checked proposal, before or after Apply: `POST /api/jobs {kind: 'review', input: {kind: 'review', proposalId}}`;
  - on the current saved version, after flushing autosave: `{kind: 'review', versionId}`;
  - when `GET /api/meta` shows `reviewAutoRun: false`, the panel says "Reviewer: on demand" and this action is the only way to get a review;
  - disabled while a review of the same target is running; in live mode (`aiMode: 'live'`) also disabled until `routesVerified` is `true`; in simulated mode `routesVerified` is `null` and the review runs on fixtures.

### 2.7 Routes used by the core panels

| Route | Purpose | Contract |
|---|---|---|
| `POST /api/jobs` | Submit `report`, `architect` (all modes) and `review` jobs | CONTRACTS §5.8 |
| `GET /api/jobs/:id/events` | SSE: `candidate`, progress and result events | CONTRACTS §6 |
| `POST /api/jobs/:id/apply` | Apply a checked Architect proposal | CONTRACTS §5.8 |
| `GET /api/reports/:id` | `DecisionReport` (rendered segments with links; `status: "degraded"` when withheld) | CONTRACTS §5.9 |
| `GET /api/findings?projectId&versionId` or `…&proposalId` (exactly one) | Checklist and reviewer findings, severity-sorted, each with its `target` | CONTRACTS §5.9 |
| `GET /api/search/scopes/:id`, `/coverage/:id`, `/certificates/:id` | Scope, coverage and certificate; project-scoped and immutable | CONTRACTS §5.12 |

<a id="approaches-design"></a>
### 2.8 Approach sets and the trade-off matrix (extended)

**Components.**

| Component | Responsibility |
|---|---|
| `selectPatternSets(traits, knowledge, n)` | Pure and deterministic. Ranks the pattern sets applicable to the requirement's traits by applicability, then by stable ID. Keeps up to N that differ in at least one decisive dimension: caching, write path, compute model, data store family. Returns fewer when fewer differ, with the reason |
| `approaches` job | Pins the revision, any base version and the effective settings. Blocking questions end it as `Blocked` (`waiting_for_answers`); the answers start a continue job ([REQ-03](./14-requirements-and-design-review.md#req-03)). Each approach writes its own proposal (`proposals.approach_position`). Runs draft steps A–D once, then E–J for each pattern set, two at a time, sharing one repair limit and one budget reservation. Adds the five failure tests and N+1 on each sized design. Publishes each approach as a `partial_result`, then the matrix. Interactive class; 150 s per attempt |
| `approachMatrix(runs, checks)` | Pure and deterministic. Builds the dimensions below from runs and checks as claims, marks dominance, and returns the A§9.7 `Comparison` over the produced approaches (recommendation or no-fit) |
| Explanation | The draft's explain step per approach, plus one summary over the matrix; claim IDs only (G6–G8) |
| Apply | The apply rules (A§7.6) against the live document (D-32). Origin `ai_approach`, recording the set and approach |
| Optimise | The `architect` job on any version (§2.9) |
| Lineage | A graph built from stored IDs (§2.9) |
| Screens | Request dialog (revision, count); progress with queue position; the matrix (sortable, dominated approaches marked, every cell links to Explain this number); side-by-side read-only diagrams; apply; request review; the lineage panel |

**Pipeline steps ([PLATFORM §7.3](../../PLATFORM-ARCHITECTURE.md#73-approach-sets)).**

| Step | Kind | Detail |
|---|---|---|
| 1. Pin | Code | Confirmed requirement revision, optional base version, count (`workspace.approachesDefault`, at most `ai.approaches.max`, at most 3) |
| 2. Understand once | Code, then LLM | Draft steps A–D once for the set: extraction, G0, defaults, retrieval |
| 3. Choose pattern sets | Code | `selectPatternSets` |
| 4. Compose each | LLM | Draft step E per pattern set, qualitative only |
| 5. Check each | Code | Steps F–H: validate and repair (one shared repair limit), size, verify at 1× and the peak, G4 coverage, G5 checklist, then the five failure tests and N+1 |
| 6. Compare | Code | `approachMatrix`, dominance, recommendation |
| 7. Explain | LLM | Cited pros and cons per approach and a matrix summary from claim IDs (G6–G8) |
| 8. Publish | Code | `partial_result` events as each approach finishes, so a slow or failed one never hides the others |

**Matrix dimensions ([PLATFORM §7.4](../../PLATFORM-ARCHITECTURE.md#74-trade-off-analysis)).** Every value comes from engine runs and checks on the sized approach at the same workload.

| Dimension | Source |
|---|---|
| Verdict at 1× and at the peak | Engine verdict, with the binding check |
| Monthly cost, with pricing status | Cost model (priced, partly priced or unavailable) |
| Slowest synchronous path latency | Latency model at the peak regime |
| Headroom | Highest utilisation at the peak, and "Breaks at" (the surge multiplier at which a check first fails) |
| Resilience | Five failure tests passed, and the N+1 result |
| Coverage | G4 mandatory gaps against the confirmed requirement |
| Checklist | G5 findings by severity |
| Size and complexity | Component count, distinct families, managed services |
| Cheaper design | G10 status: a cheaper verified variant exists, none was found, or the search was incomplete |
| Qualitative labels | Knowledge-card labels such as operational complexity; labels, not scores |

- No weighted score (D-23). Dominated approaches are marked.
- The recommendation is A§9.7 compare-and-rank: feasibility first, then the documented ranking; otherwise the no-fit action. The LLM cannot change it.
- An unpriced approach is shown as unavailable, never ranked by price.

**Data.** New tables `approach_sets` and `approaches`, linked to `proposals`, runs and jobs; `proposals` gains `approach_position` (1–3), with the one-proposal-per-job key relaxed for approach positions only (`proposals_one_per_job` where `approach_position IS NULL`, `proposals_one_per_position` otherwise). `graph_versions` gains the origin `ai_approach`. Types: `PatternSet`, `Approach` (`status: 'produced' | 'not_produced' | 'template'`), `ApproachSet` (with `matrix` and `comparison`), `TradeoffMatrix`. ID prefixes `aps_` (approach set) and `apr_` (approach). See [CONTRACTS §12.3–§12.4](../CONTRACTS.md#124-proposed-tables).

**Routes ([CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes)).**

| Route | Access | Request → response | Rules |
|---|---|---|---|
| `POST /api/projects/:id/approach-sets` | Editor+ | `{ requirementRev, baseVersionId?, count? }` → `202 { approachSetId, jobId }` | Confirmed revision; `count` within the effective maximum (`422 E_VALIDATION`); `429 E_QUEUE_FULL`, `E_RATE_LIMITED`, `E_USAGE_LIMIT`; `503 E_BUSY`; `Idempotency-Key` accepted; SSE at `/api/jobs/:jobId/events` |
| `GET /api/projects/:id/approach-sets`, `…/:sid` | Member | → `200 ApproachSet` | — |
| `POST …/approach-sets/:sid/approaches/:aid/apply` | Editor+ | `{ headVersionId }` → `201 { versionId }` | `not_produced` → `422 E_VALIDATION`; template keeps `reference_template`; `409 E_HEAD_CHANGED` per the apply rules; one server transaction into the live document |
| `POST …/approach-sets/:sid/report` | Editor+ | → `202 { jobId }` | As the `report` job |
| `GET /api/projects/:id/lineage` | Member | `?versionId` → `200 { nodes, edges }` | — |

Every route returns `409 E_PROVIDER_KEY_REQUIRED` when it would start an AI job and the workspace has no usable AI provider, `404 E_FEATURE_DISABLED` when the feature is off, and `403 E_WORKSPACE_SUSPENDED` for a suspended workspace.

**Access and tenant isolation.** Editors start sets, apply approaches and optimise; members read. Every row is project data under RLS. Prompts contain only the authorised project's data (A§10.3).

**Errors and failure handling.**

- Admission errors: `429` and `503` ([PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)).
- Blocking questions end the job as `Blocked` (`waiting_for_answers`) and set the set's status to `waiting_for_answers`. The answers create one continue job (`input.resumeOf`, idempotency key = blocked job + revision), which becomes the set's current job and reuses the shared steps. There is no timer.
- A provider wait defers the job without failing it ([OPS-03](./01-platform-and-operations.md#ops-03)): back to `Queued` with `not_before`, for at most 10 minutes in total.
- An approach that fails validation is `not_produced`, with reasons; it is never shown as a valid design and cannot be applied.
- If the gateway stays down past the deferral limit, the set falls back to one labelled template approach (status `template`) where a compatible template exists. It is checked by steps F–H, has no LLM pros and cons, can be applied, and keeps the origin `reference_template`. Otherwise the job fails with `E_GATEWAY_UNAVAILABLE`.
- The set is `degraded` when some approaches failed.
- A worker crash resumes from checkpoints; no completed paid step is repeated.

<a id="shared-optimisation-and-lineage"></a>
### 2.9 Shared optimisation and lineage (extended)

Any editor can optimise any version of a shared architecture: the head, an approved version or an approach ([PLATFORM §8](../../PLATFORM-ARCHITECTURE.md#8-architecture-optimisation)).

```text
 version vN (any member's work) ──▶ "Optimise" (editor) ──▶ architect job, pinned to vN, rev R, constraints
      baseline run ─▶ declared space S ─▶ enumerate + agent rounds ─▶ verify ─▶ certificate (G9)
                                                     │
                       original vs optimised: diff, deltas per dimension, certificate, report
                                                     │
          apply (editor) ─▶ v(N+k) with origin ai_architect into the live document ─▶ needs re-approval
          or leave it: the result stays on the project as "ready to apply", visible to every member
```

- The compare view and diff show the change list, before and after per dimension, the certificate status and, on request, the decision report. The panel also says whose version was the baseline and whether it is approved.
- Applying an optimisation makes a new version. An existing approval stays on its own version until someone approves the new one.
- The Architect's guarantees are unchanged: allowed moves only; every candidate validated (G1, G2), sized by code and verified by the engine; G4 and mandatory traits enforced; savings only against a priced baseline; "lowest cost" only with a complete certificate; apply runs the pin and head checks against the live document.
- **Lineage** (PLATFORM §7.5). Each approach records its pattern set, proposal, job, requirement revision, check runs and claims. Each version records its parent, origin, job, approach set (if any), authors and approvals. The lineage panel shows requirement revision → approach set → applied approach → versions → optimisation → approval, each linked to its evidence; the trace view shows every LLM call, tool run and decision for the jobs involved.

## 3. Implementation plan

### 3.1 How to work in this module

- **Fixtures first.** Pipelines run on fixture LLM responses (`ai/fixtures/report/…`, `ai/fixtures/architect_moves/…`, `ai/fixtures/review/…`) and the committed search fixtures; panels run on static fixtures. Real search replaces the scripted stream with no pipeline change.
- **Nothing changes a design until the user clicks Apply.** An Architect result applies only with current G3, G4 and G9 evidence and a matching base (T-23).
- **The model never decides.** Recommendations come from `compare()`; numbers come from claims; the model only selects claim and fact IDs and writes qualitative text.
- **Never re-send a completed paid call**, never shrink S after a timeout, and never claim `OPTIMAL` or `INFEASIBLE` without a certificate.
- **(Extended) Pure functions first.** [APR-02](#apr-02) and [APR-04](#apr-04) are pure functions tested against reference fixtures (I1, flash-sale, B.4) with no job or screen. [APR-03](#apr-03) runs on the fixture transport with one recorded response per pattern set. Screens use the APR-01 fixtures (`approach-set.*.json`, including a degraded set with one approach not produced).

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Decision report** | A comparison becomes a grounded, deterministic report | [AID-01](#aid-01), [AID-04](#aid-04) | Acceptance criteria 1 and 2 pass on fixtures |
| **2 · Architect and reviewer pipelines** | The Architect searches, resumes and explains; R1 reviews blind | [AID-02](#aid-02), [AID-03](#aid-03) | Acceptance criteria 3–5 pass; reviewer findings are stored with their target |
| **3 · Architect and reviewer panels** | Users start, watch, continue and apply Architect results and act on findings | [AID-05](#aid-05) | Acceptance criteria 6–10 pass |
| **4 · Approach contracts and pure functions (extended)** | Pattern sets and the matrix are deterministic and tested | [APR-01](#apr-01), [APR-02](#apr-02), [APR-04](#apr-04) | Golden matrices and pattern sets are byte-identical in Node and the browser |
| **5 · Approach pipeline and screens (extended)** | A team requests, compares and applies approaches | [APR-03](#apr-03), [APR-05](#apr-05) | Acceptance criterion 11 passes; the AIW scenarios pass on fixtures |
| **6 · Shared optimisation and lineage (extended)** | Any editor optimises any version and sees the lineage | [APR-06](#apr-06) | Acceptance criterion 12 passes |
| **7 · More approaches (extended, M2+)** | Larger and custom approach sets | [APR-07](#apr-07) | Not scheduled |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [AID-01](#aid-01) | Decision report pipeline with G8 | 1 | AID-FR-01–05 |
| [AID-04](#aid-04) | Decision report view | 1 | AID-FR-04–07 |
| [AID-02](#aid-02) | Architect agent rounds, modes, merge and explanation | 2 | AID-FR-08–17 |
| [AID-03](#aid-03) | Reviewer R1 | 2 | AID-FR-20–25 |
| [AID-05](#aid-05) | Architect timeline, apply flow and reviewer findings | 3 | AID-FR-17–21, AID-FR-24, AID-FR-25 |
| [APR-01](#apr-01) | Contracts: approach sets, approaches and the trade-off matrix | 4 | APR-FR-01, APR-FR-06 |
| [APR-02](#apr-02) | Pattern-set selection | 4 | APR-FR-02 |
| [APR-04](#apr-04) | Trade-off matrix and recommendation | 4 | APR-FR-06, APR-FR-07 |
| [APR-03](#apr-03) | Approach-set pipeline | 5 | APR-FR-01, APR-FR-03–05 |
| [APR-05](#apr-05) | Approach comparison and apply screens | 5 | APR-FR-08, APR-FR-09 |
| [APR-06](#apr-06) | Shared optimisation and lineage | 6 | APR-FR-10, APR-FR-11 |
| [APR-07](#apr-07) | More approaches and custom pattern sets | 7 | APR-FR-12 |

### 3.4 Slices

<a id="aid-01"></a>
#### AID-01 · Decision report pipeline with G8

*Increment 1 · implements AID-FR-01–05*

- **Goal.** `runReport` turns a stored comparison into a report whose decision and numbers come from code and whose pros and cons pass G8.
- **Needs.** The compare port ([SCN-06](./12-scenarios-and-optimisation.md#scn-06)) or the I1 surge set fixture; the renderer ([AIA-06](./11-ai-draft-and-advisor.md#aia-06)) or `RenderedAnswer` fixtures; the job runner ([08](./08-jobs-events-and-tracing.md)).
- **Build.**
  1. `ai/pipelines/src/pipelines/report.ts` with the six steps in [§2.3](#23-decision-report-pipeline).
  2. G8 in `core/quality/src/g8/`: per option, ≥ 1 cited pro and ≥ 1 cited con bound to that option, applicable dimensions checked, unassessed dimensions recorded.
  3. The `report@v1` prompt and fixtures in `ai/fixtures/report/…`.
- **Rules.** Never re-plan or recompute. The renderer inserts the decision and every metric. Savings are delta claims linked to both runs. Unavailable pricing names the missing evidence instead of a winner.
- **Edge cases.** No eligible option: the stored no-fit action, `withheld` or `all_blocked` is rendered. G8 failing after repairs: `status: 'degraded'`.
- **Tests.** Fixture contract on the I1 surge set: G8 passes for every option. A fixture response missing a con for one option is repaired, and when the repair fails too the report is `degraded` and still contains the deterministic decision.
- **Done when.** The fixture contracts pass and every report meets the G8 minimum.

<a id="aid-04"></a>
#### AID-04 · Decision report view

*Increment 1 · implements AID-FR-04–07*

- **Goal.** `ReportView` presents the report as architecture documentation in which every number is a link.
- **Needs.** [AID-01](#aid-01) or its fixtures; `GET /api/reports/:id` ([08](./08-jobs-events-and-tracing.md)); Compare's outcome and metric components ([SCN-10](./12-scenarios-and-optimisation.md#scn-10)).
- **Build.** `frontend/src/features/ai/ReportView.tsx`, reusing Compare's outcome and metric components (no separate sensitivity display). Show the basis and:
  - verdict badges per option and the options table;
  - pros and cons by dimension with citations;
  - the outcome card: recommendation, no-fit, withheld or all-blocked;
  - cited "consider" notes and verified limiting margins;
  - sources (price links, cards), with missing dimensions listed explicitly;
  - a `status: degraded` banner ("AI explanation unavailable — deterministic comparison shown");
  - the origin label and charge;
  - **Copy report**: rendered text, citations and origin only, never prompts, credentials or raw model output.
- **Edge cases.** Clipboard failure: report it and allow manual selection.
- **Tests.** Every number in the fixture report is a link that opens the pinned run, and a saving opens both runs. A degraded fixture report still shows the deterministic decision.
- **Done when.** Both tests pass.

<a id="aid-02"></a>
#### AID-02 · Architect agent rounds, modes, merge and explanation

*Increment 2 · implements AID-FR-08–17*

- **Goal.** `runArchitect` runs all four modes, searches in parallel with the agent, survives interruption and stores a proposal only for a certified improvement.
- **Needs.** The search port and sizer ([SCN-07](./12-scenarios-and-optimisation.md#scn-07), [SCN-09](./12-scenarios-and-optimisation.md#scn-09)) or the scripted stream; checkpoints and attempts ([08](./08-jobs-events-and-tracing.md#job-system)); G9 from [SCN-13](./12-scenarios-and-optimisation.md#scn-13) for the final behaviour.
- **Build.** `ai/pipelines/src/pipelines/architect.ts`: the modes and six steps in [§2.4](#24-ai-architect), the attempt and recovery rules, and the `architect_moves@v1` and `architect_explain@v1` prompts with fixtures in `ai/fixtures/architect_moves/…`.
- **Rules.**
  - Budget ≤ 3 proposal calls + 1 explanation + ≤ 2 repairs.
  - The model never changes the baseline, policy, constraints or locks.
  - Before G9 exists, the result is stored as `INCOMPLETE` with "certificate pending", and no proposal is stored.
- **Tests.**
  - **Interrupted B10-01** (finding 15). Stop the first slice after two sizings (`maxEvaluations: 2`) and load the stored continuation in a fresh process (a `continue` job on another worker). It finishes the remaining two positions with zero `llm_call` events. The winner equals the uninterrupted run's, and the two slices' covered ranges are disjoint and together tile positions 0–3.
  - A killed attempt resumes on attempt 2 without repeating a completed `architect_moves` call.
  - `from_numbers` and `from_proposal` run, resume after a killed attempt and apply without any placeholder version: their candidate rows carry `baseline_run_id` and a null base version.
  - **Continuing a search on an unapplied draft** (errata 2026-12-19). Interrupt a `from_proposal` search whose draft added a trait, then submit `continue`. Before G9: it inherits the proposal reference and runs under the scope's stored policy (the draft's, with the added trait), so it is accepted with no `E_PROOF_STALE`, and the two slices' covered ranges tile the positions; the same `continue` after a change to the project's requirement is still accepted. With G9: the certificate covers both slices, and Apply after the requirement change shows the drift dialog.
- **Done when.** All tests pass on fixtures.

<a id="aid-03"></a>
#### AID-03 · Reviewer R1

*Increment 2 · implements AID-FR-20–25*

- **Goal.** `runReview` produces validated, advisory findings bound to the proposal or version it reviewed.
- **Needs.** The renderer and G6/G7 ([AIA-06](./11-ai-draft-and-advisor.md#aia-06)); findings storage ([10](./10-knowledge-and-policy-checks.md)); the job adapter's `JobContext.proposal` ([08](./08-jobs-events-and-tracing.md)).
- **Build.** `ai/pipelines/src/pipelines/review.ts` with the blind context, validation, cache key and binding rules in [§2.6](#26-reviewer-r1); the `review@v1` prompt and fixtures in `ai/fixtures/review/…`; `REVIEW_AUTORUN` read at startup.
- **Rules.** Findings go to `deps.store.saveFindings()` as `ComputedFinding[]`; the pipeline never names its target. Never reuse a review by graph hash alone. Do not tune the prompt on the B5 P0 cases; the freeze and rerun rules in §2.6 apply.
- **Tests.** A fixture review with an unknown node ID fails G1. A review submitted with `proposalId` stores findings with `target.proposalId`. Changing the rubric misses the cache for the same graph. With `REVIEW_AUTORUN=false`, no review follows a draft.
- **Done when.** T-18 can be measured on the B5 P0 slice with the frozen prompt.

<a id="aid-05"></a>
#### AID-05 · Architect timeline, apply flow and reviewer findings

*Increment 3 · implements AID-FR-17–21, AID-FR-24, AID-FR-25*

- **Goal.** Users start the Architect, watch candidates stream, continue an incomplete search, apply a certified result safely and act on reviewer findings.
- **Needs.** [AID-02](#aid-02), [AID-03](#aid-03) or their fixtures; the SSE client ([08](./08-jobs-events-and-tracing.md)); pin checks ([04](./04-canvas-editor-and-projects.md#state-and-data-flow)); the graph renderer and Compare ([SCN-10](./12-scenarios-and-optimisation.md#scn-10)).
- **Build.** `ArchitectTimeline.tsx` and `ReviewerFindings.tsx` with the optimise-existing view, start dialog, live view, INCOMPLETE handling and apply flow in [§2.5](#25-architect-screens-and-the-apply-flow), and the findings panel and Run review action in [§2.6](#26-reviewer-r1).
- **Rules.** Apply appears only for a checked proposal with a certificate. "Applied · Undo · View diff" appears only after success. Before G9, no `OPTIMAL`/`INFEASIBLE` label and no Apply.
- **Tests** (ROADMAP S4.5).
  - The forced interruption shows `INCOMPLETE` without Apply, and "Continue search" reaches the uninterrupted result.
  - A canvas edit made while the Architect runs leads to `E_PROOF_STALE` and both choices, never a silent apply.
  - On S-B1001 before G9, the view shows the best verified candidate (horizontal at 216,240,000 micro-USD) with "verdict pending certificate".
  - A proposal finding shows "Fix" disabled until the proposal is applied.
- **Done when.** All tests pass with two browsers open as well as one ([16](./16-real-time-collaboration.md#col-06)).

<a id="apr-01"></a>
#### APR-01 · Contracts: approach sets, approaches and the trade-off matrix

*Increment 4 (extended) · implements APR-FR-01, APR-FR-06*

- **Goal.** The approach types, routes and job events are frozen with fixtures, so every other APR slice can be built from them alone.
- **Needs.** Nothing beyond CONTRACTS §12.
- **Build.** A contract PR with fixtures: `PatternSet`, `Approach`, `ApproachSet`, `TradeoffMatrix`, the routes, and the `approaches` job kind with its events ([CONTRACTS §12.3](../CONTRACTS.md#123-types)). The fixtures (`approach-set.*.json`) include a degraded set with one approach not produced.
- **Tests.** Every fixture parses against its schema.
- **Done when.** The fixtures parse and the screens can be built from them alone.

<a id="apr-02"></a>
#### APR-02 · Pattern-set selection

*Increment 4 (extended) · implements APR-FR-02*

- **Goal.** `selectPatternSets` returns stable, distinct pattern sets for a requirement's traits.
- **Needs.** [APR-01](#apr-01); the pattern catalogue and traits ([10](./10-knowledge-and-policy-checks.md)).
- **Build.** `selectPatternSets` in `core/knowledge/src/patterns/select.ts` (pure; layer rules unchanged), with the four decisive dimensions and the "fewer than requested" reason.
- **Tests.**
  - Reference requirements (I1, flash-sale, B.4) give stable, distinct sets.
  - Ties break by stable ID.
  - Property test: the output never contains two sets equal on every decisive dimension.
- **Done when.** It runs in the browser and on the server with identical results.

<a id="apr-03"></a>
#### APR-03 · Approach-set pipeline

*Increment 5 (extended) · implements APR-FR-01, APR-FR-03–05*

- **Goal.** The `approaches` job produces up to three checked approaches, streams them, and degrades gracefully.
- **Needs.** [APR-01](#apr-01), [APR-02](#apr-02), [APR-04](#apr-04); draft steps A–J ([11](./11-ai-draft-and-advisor.md)); admission and the provider limiter ([01](./01-platform-and-operations.md#ops-03)); blocking questions ([REQ-03](./14-requirements-and-design-review.md#req-03)).
- **Build.**
  - Migration: `approach_sets` and `approaches`; `proposals.approach_position`, with the one-proposal-per-job key relaxed for approach positions only.
  - `POST …/approach-sets` with admission control and an idempotency key.
  - The `approaches` job as in [§2.8](#approaches-design): shared steps A–D, per-approach steps E–J two at a time, failure tests and N+1, partial results.
  - Resume from checkpoints. Blocking questions end the job `Blocked` (`waiting_for_answers`) and set the set's status to `waiting_for_answers`; the continue job after the answers becomes the set's current job and reuses the shared steps.
- **Tests.**
  - The fixture transport gives three approaches.
  - One malformed composition → that approach is `not_produced` and the set is `degraded`.
  - A worker restart resumes with no repeated paid step.
  - The gateway down past the deferral limit → one labelled template approach (status `template`), which applies with origin `reference_template`; with no compatible template → `E_GATEWAY_UNAVAILABLE`.
- **Done when.** The AIW generation scenarios in [TEST-SCENARIOS](../TEST-SCENARIOS.md) pass on fixtures.

<a id="apr-04"></a>
#### APR-04 · Trade-off matrix and recommendation

*Increment 4 (extended) · implements APR-FR-06, APR-FR-07*

- **Goal.** `approachMatrix` turns runs and checks into a claim-based matrix with a deterministic recommendation.
- **Needs.** [APR-01](#apr-01); `compare()` ([SCN-06](./12-scenarios-and-optimisation.md#scn-06)).
- **Build.**
  - `approachMatrix` in `core/scenarios/src/approach-matrix.ts` (pure): every dimension in [§2.8](#approaches-design) as a claim with its pointer, dominance, and `compare()` (A§9.7) over the produced approaches.
  - Explanation inputs: claim catalogue entries only.
- **Tests.**
  - Golden matrices for the reference requirements.
  - The recommendation equals `compare()`.
  - An unpriced approach is shown as unavailable, never ranked by price.
  - No weighted score is produced (D-23).
- **Done when.** The same inputs give byte-identical matrices in Node and the browser.

<a id="apr-05"></a>
#### APR-05 · Approach comparison and apply screens

*Increment 5 (extended) · implements APR-FR-08, APR-FR-09*

- **Goal.** A team requests approaches, compares them with every number traceable to a run, and applies one.
- **Needs.** [APR-01](#apr-01) fixtures; [APR-03](#apr-03) for live data; the live-document apply ([16](./16-real-time-collaboration.md#col-06)).
- **Build.** Screens in `frontend/src/features/approaches/`, built against the APR-01 fixtures: the request dialog; progress with queue position and partial results; the matrix with dominance markers and Explain links; side-by-side diagrams; apply with undo; request review; an empty state that explains approach sets in one sentence.
- **Tests.**
  - End to end on fixtures: request, compare, apply, then a colleague's browser shows the applied version live.
  - Keyboard and screen-reader checks on the matrix.
- **Done when.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="apr-06"></a>
#### APR-06 · Shared optimisation and lineage

*Increment 6 (extended) · implements APR-FR-10, APR-FR-11*

- **Goal.** Any editor optimises any version and every applied design traces back to its requirement revision and evidence.
- **Needs.** [AID-02](#aid-02), [AID-05](#aid-05); approvals ([14](./14-requirements-and-design-review.md)).
- **Build.**
  - "Optimise" on any version: start the `architect` job pinned to that version, and show its result against the original (compare and diff, plus the certificate).
  - Show whose version was the baseline, and whether it is approved.
  - `GET /api/projects/:id/lineage` and the lineage panel ([§2.9](#shared-optimisation-and-lineage)).
- **Tests.**
  - Optimising a colleague's version leaves it unchanged until someone applies the result.
  - Applying needs re-approval.
  - Lineage links resolve to the stored runs.
- **Done when.** Every applied design can be traced to its requirement revision and evidence.

<a id="apr-07"></a>
#### APR-07 · More approaches and custom pattern sets

*Increment 7 (extended, M2+, not scheduled) · implements APR-FR-12*

- **Goal.** Larger and user-shaped approach sets.
- **Build.** More than three approaches; pattern sets chosen by the user; approach sets that compare against an existing version as a fixed baseline option.
- **Done when.** Specified in a later revision of this guide.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** AID-01 to AID-05: `report`, `architect` and `review` jobs with their screens. The report has been used with a real model through the Advisor; the Architect on two designs (item 16); the reviewer on three designs (item 26); the screens of AID-04 and AID-05 only with simulated AI. All APR slices are not built.

- **Pipeline:** `ai/pipelines/src/pipelines/report.ts` (`createReportPipeline(prompts)`), the decision text in `src/claims/decision.ts`, the context in `src/context/report.ts` and the `report@v1` prompt.
- **G8:** `core/quality/src/g8/trade-offs.ts`: which dimension sets a comparison is about, the pro and con minimum, and the dimensions without evidence.
- **Contract:** `decisionReportDetailSchema` (`core/domain/src/schemas/reports.ts`) is the full `DecisionReport` of CONTRACTS §3.7. The read route keeps a looser schema, because other jobs store their text as a report too; the view parses the full one and shows only the text of the others.
- **Architect:** `ai/pipelines/src/pipelines/architect.ts` (the modes and the result), `architect-rounds.ts` (the model's rounds), `src/context/architect.ts`, the prompts `architect_moves@v1` and `architect_explain@v1`, and `renderSearch` in `src/claims/decision.ts`. In module 12: `legalMoves` and `positionOf` (`core/optimizer/src/space/`). On the server: the generic design of `from_numbers` (`modules/editor/samples.ts`, `modules/jobs/runner.ts`).
- **Report view:** `frontend/src/features/ai/ReportDialog.tsx` (asks for the report and follows its job), `ReportView.tsx` (the sections) and `reportText.ts` (Copy report). It reuses `CompareTable` and `ComparisonOutcome` of module 12. "Generate decision report" is in the scale, swap and compare dialog and in the surge summary.
- **Architect and reviewer screens:** the Optimise and Review tabs of the Assistant: `frontend/src/features/ai/OptimisePanel.tsx` (start and jobs), `ArchitectTimeline.tsx` (live view, result, Apply), `architect.ts` (words, differences, the pin check), `DesignSketch.tsx` and `ReviewerFindings.tsx` (also under a draft and an Architect result).
- **Reviewer:** `ai/pipelines/src/pipelines/review.ts`, its blind context in `src/context/review.ts` and the prompt `review@v1`. On the server: the automatic review in `modules/jobs/follow-ups.ts`, and `GET /api/findings` (module 10).
- **Fixtures:** `ai/fixtures/review/` has one review per sample draft, one for the I1 sample and one for its Architect result, and `edge-unknown-node`. `ai/fixtures/report/` (`surge-3x`, `edge-missing-con`, `edge-missing-con-exhausted`). The I1 sample's saved design is indexed to `surge-3x`, so a report on its 3× surge works with simulated AI; other comparisons of it end `degraded` with the decision.

**Deviations and decisions**

1. The applicable dimension sets come from the options themselves: their moves, their sizing and the components that differ. The common set (headroom, window cost and so on) is answered by the stored comparison, so it is never listed as missing.
2. With G8 met, a statement still withheld when the repairs run out is left out and counted; the report stays `complete`. Without G8 no pro, con or note is shown.
3. When every option is blocked no model is asked. The report gives the reasons and is `degraded`, because it has no trade-offs.
4. A retry finds the saved report through the job's checkpoint. A crash between saving the report and the checkpoint can leave a second one.
5. A component's figure now names its option too ("3× resized, Redis cache: utilisation is …"), because a report has several designs.
6. A break-even stays in `comparison.sensitivity`; the text does not repeat it, because it links to no single run.
7. **The model picks from a list.** `legalMoves` lists the changes that apply to the design under its policy and locks; anything else is refused before it runs. Sizes are never asked for, because the sizer sets them.
8. **What a round evaluates.** Each change of a round on the untouched baseline, then all of them together, so at most six designs. An answer with some usable changes is used without the others; one with none is repaired.
9. **Inside or outside S.** `positionOf` reads a candidate back from its place in the space and compares hashes. A design with a size the space does not list is outside it, even when its changes are searched ones, and is stored as `OUTSIDE_SCOPE`.
10. An outside idea is mentioned only when it costs less than what the search offers, and it is never proposed.
11. **A finished proof ends the rounds**, but a call already sent is waited for and its ideas are still checked. On a small design one round is therefore usual.
12. The job's result is the report (`result.type: 'report'`); the search is in `job.search` as before, which is what Apply reads. `continue` keeps module 12's result and has no text of its own.
13. A failed explanation ends the job `degraded`; a proven proposal can still be applied.
14. The rationale of a change is not stored or shown, so its fact IDs are not checked.
15. **Open:** a design with a dozen components often uses up its 256 evaluations and ends `INCOMPLETE`; "Continue search" goes on from there. Its budget may also be out of reach while the traffic shares of module 11 (item 28) are missing.
16. **Live run (2026-12-26, `openai` preset, seven jobs, $0.14 in all).** I1 with the full space was proven in 7 to 10 s five times out of five, for $0.02 to $0.03: $729.40 a month without the gateway. The model picked that change every time, in 63 to 190 of its 600 tokens. One of seven first answers did not match the schema and was repaired; its cause was not seen. A 12-component AI draft ended `INCOMPLETE` after 256 of 11,664 designs, twice.
17. When a budget is missed and nothing is proposed, code names the largest cost, says when that part alone is over the budget, and says when no allowed change is about it. This reads the stored run; it is not a proof.
18. **Open, for module 12: no cost bound for designs with sinks.** In that draft an email provider costs $13,716 against a $2,500 budget, yet no branch is pruned. `BranchModel` (`core/optimizer/src/bounds/bounds.ts`) gives up on a branch that holds a component outside `SEPARABLE`, such as an email or payment sink, or a queue whose consumer is sized. A sound floor for charges no size can change would prove such a search `INFEASIBLE` at once. It changes what counts as proven, so it needs that module's review and the independent oracle.
19. **When the automatic review starts.** It is queued in the transaction that ends a draft or an Architect job (also a `continue`), on the proposal that job stored, so it cannot delay Apply. It does not count towards a user's AI job limit, but its calls are paid like any others. A job the sweeper had to end gets none.
20. **One wrong finding never costs the others.** G1, G6 and G7 check each finding by itself. Wrong ones go back to the model while the repairs last, then they are left out and the gate shows `warn`. A suggested change that does not apply is dropped and its finding stays.
21. **No findings and no review are different.** An empty list is a `succeeded` review. When nothing passes the checks the job is `failed` with `E_CLAIMS_WITHHELD`, never an empty review.
22. `item` is one of J1–J8, and every finding names at least one component. The components of a suggested change come first in `nodeIds`: its node, or both ends of its connection with the caller first. AID-05 pins the change from them. `confidence` is not stored.
23. **Which facts the reviewer gets.** Only dimensions the rubric is about (`JUDGED` in `src/context/review.ts`), at most 160, one card at a time. The first version cut the list by ID at 80: a large design was then reviewed on load balancer prices, without one fact about idempotency or tenants.
24. **Reviewing again.** `GET /api/findings` lists only the latest finished review of a design, counting its proposal and the version it became as one. Earlier reviews stay stored with their jobs.
25. **Open, for module 10: little to cite about observability or secrets.** No card is about metrics, logs, traces, secrets management or encryption at rest. The reviewer must cite a fact, so J8 rests on a passing mention of query monitoring, and only part of J6 can be raised. Module 10 has since added a `distributed-tracing` card, but no rule or capability points to it, so retrieval never returns it.
26. **Live run (2026-12-25, `openai` preset, nine reviews, $0.40 in all).** I1, I1 with a planted flaw (the app charges cards directly and repeats failed calls that are not idempotent) and a 12-component AI draft, three times each. Every first answer passed G1, G6 and G7. A review took 3 to 8 s and cost $0.03 to $0.07, with at most 443 of its 1,500 output tokens.
    - The planted flaw, which no rule check reports, was found three times out of three as a J2 `error` on the right components.
    - Two rounds showed two faults: a serious finding hid another real one, and settings the design does not show were stated as facts. The prompt now covers both, and the third round had neither.
    - That round lists more findings (3 or 4 instead of 1 or 2), most of them `info` checks. A few are general advice, such as a separate connection pool or query monitoring. The model never suggested a change.
27. **Open, T-18.** One person judged these findings and also planted the flaw, so this says nothing about T-18. The prompt was written without the B5 cases.
28. **One report per comparison.** The job's idempotency key is the comparison's ID, so opening the report again finds the same one and costs nothing. "Try again" on a degraded or failed report is a new, paid job, and so is a report asked for after the requirement changed.
29. **Risks have their own field.** `risks` holds the cited "consider" notes and the narrative no longer repeats them; the Advisor's answer still shows both together. Reports stored before have no `risks` and show them in the text.
30. The read route adds `jobId`, from which the view shows origin and charge. A report the Advisor wrote shows the charge of the whole answer.
31. "What would change this decision" lists where the recommended (or closest) option breaks and its checks beside their targets, from its stored run. A break-even stays unshown (§3.2, no separate sensitivity display).
32. **Open:** the report cannot be added to the PDF export yet, only copied. In simulated mode only the checkout sample's 3× surge has a written explanation.
33. **Apply checks the load too.** Besides the design and the requirement, the traffic on screen has to be the one the proof was made at; otherwise the user gets the two choices of §2.5. "Save as my edit" goes through the editor and autosave, not a call of its own, so it is one undo step and keeps the current workload and targets.
34. **Best cost as steps, not a chart.** The live view lists each lower cost it reached. A chart of two to four points said no more.
35. **Two more parts of the findings route:** `review` names the newest review and its status, so "not reviewed", "running" and "nothing found" look different, and `PATCH /api/findings/:id` stores Dismiss. A new review starts with open findings again.
36. "Fix" is offered only for a finding with a change that applies. In the live run the model never suggested one, so with a real model it may be rare.
37. A finished job is not streamed again (module 08), so after a reload the list of designs tried is gone; the counts, scope and certificate stay.
38. **Open:** the comparison's "Try the Architect" hint and the import summary do not link to the Optimise tab yet; two browsers at once wait for module 16.
39. **AI effort level (D-48, 2026-12-25).** Report, review and Architect submissions (improve, from_proposal, from_numbers — never continue or alternatives, which keep the search's level) send `effort` in `input` from the Assistant's selector. The report's idempotency key is now `report:<scenarioSetId>:<effort>` of the level captured when the dialog opened, so a level change while it is open does not start a second paid report (item 28 applies per level). In live mode "Run review" is enabled when the selected effort is in `meta.aiEfforts` — one missing model of another level no longer blocks it; simulated mode is unchanged.
40. **A review outlives an edit** (2026-12-26, changes items 24 and 35). Findings belonged to one saved version, so moving a component showed "not reviewed yet", and "Review again" brought back what had been dismissed. The Review tab now keeps the findings of the nearest reviewed version and says that they are older, and a new review keeps the newest decision about the same question and components, unless it is now more serious. Reviews of proposals start open as before.
41. **Next steps on every finding** (2026-12-26). "Fix" needs a change of the reviewer's own, and none of 13 live findings had one: most are about code or operations, which a diagram cannot change. "How do I solve this?" fills in a question for Ask without sending it; "Mark as done" is for work outside the diagram. "Fix" and "Dismiss" are as they were.
42. **The rule checks beside the review** (2026-12-26). The reviewer is told not to repeat what the checks found, so on the I1 sample a live review said nothing about the database without a standby, and a user could take the review for complete. The Review tab now lists the G5 findings of the saved version in a section of its own ("Found by the automatic checks"), with one card for each rule in plain words (`ruleWords.ts`; a test covers every rule), and a line above the review says how many there are. It reads what the tab already had: no AI and no new route. The Messages tab still has the measured values.
43. **Preview fix** (2026-12-26, `PreviewFix.tsx`). For a rule finding with a change that is right whatever the design, the card tries it on a copy and shows the engine's cost, latency and capacity before and after. It is free: the browser's engine, no AI and no new route. Only Apply changes the canvas, as the person's own edit with Undo, and the rule is checked again on the saved design. Apply is not offered when a target that is met now would be missed. One change so far: `enable_multi_az` for REL-01 on a relational database. A dead-letter queue (REL-02) and a queue in front of writes (SCL-02) are next; a firewall needs a new move of module 12.
44. **Clearer results** (2026-12-26). The review starts with a count of its open findings ("1 serious, 3 to check"). When "Review again" gives the same result, which is usual for an unchanged design because the call is answered from the cache, the tab says so. The budget card (COST-01) has the engine's cost and the distance to the budget.
45. **Results of the search** (2026-12-26, changes items 15 and 24). The answer comes first, then the figures, the reasons and what to check, in the layout of module 11 §2.10. What a saving costs in speed and room to grow is always listed. When only the budget is missed, the result names the least budget that works, from a stored run. B.3, B.4, B.6 and drafts with a queue now finish within the 256 evaluations. An unfinished search offers "Use this design": the best design so far as the user's own edit (`port.edit`), with no certificate, no proposal and no Apply. An older result says so at its top; after Undo it offers the change again. Not tried with a live model.

## 4. Testing

- **Shared thresholds.** T-12 (the Architect finds a feasible design whenever one exists in B10, 100%), T-13 (certified optimality on B10; zero false certificates on interrupted runs), T-14 (INFEASIBLE verdict, limiting component and figure correct on B4, 100%) with [12](./12-scenarios-and-optimisation.md); T-18 (R1 on the B5 P0 slice, live, measured); T-21 (P1: recommendations matching the expert reference on B2, B8, ≥ 80%); T-23 (zero disallowed dispatches; apply evidence), hard in CI and at runtime.
- **Fixture contracts** for every pipeline (`report`, `architect_moves`, `architect_explain`, `review`, and in the extended release `approaches`), rerun on every prompt, schema, model or knowledge change. The G8 minimum holds on every report.
- **Integration checks.** S4.5 (Architect and enumerator through Jobs to the timeline) and S5.1 (T-12, T-13, T-14 with certificates, Apply and undo on B10-01) in [ROADMAP](../ROADMAP.md).
- **Extended.** Determinism (same revision, bundles and recorded responses → same pattern sets, matrix and recommendation); grounding (approach text with a free number is withheld); recommendation equals `compare()`; partial results (one approach failing leaves the others published, set `degraded`); the AIW group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).
- Name each test after the case or threshold it proves (`T-23`, `B10-01`).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Grounding | No free number in any displayed AI text; withheld claims fail closed | AID-01, AID-02, APR-04 |
| Write boundary | Only an explicit, undoable Apply changes a design; pins re-checked; `E_PROOF_STALE` never silently overridden | AID-05, APR-05 |
| Spend | Budgets charged at dispatch; no completed paid call re-sent; one budget reservation per approach job | AID-02, APR-03 |
| Proof honesty | No `OPTIMAL`/`INFEASIBLE` without a certificate; no savings against an unpriced baseline | AID-02, AID-05 |
| Secrets and data | Copy report and exports exclude prompts, credentials and raw output; prompts carry only the authorised project's data | AID-04, APR-03 |
| Configuration | `REVIEW_AUTORUN` and the extended settings documented with defaults and bounds (§1.5) | AID-03, APR-03 |
| Errors | Every error uses a registered code (`E_PROOF_STALE`, `E_STALE_ATTEMPT`, `E_GATEWAY_UNAVAILABLE`, `E_USAGE_LIMIT`, `E_HEAD_CHANGED`) | All slices |
| Observability | Every LLM call, candidate and decision appears in the job's trace | AID-02, APR-03 |
| Accessibility | Status and verdicts as text and icon, not colour alone; keyboard and screen-reader checks on the matrix | AID-04, AID-05, APR-05 |
| Tenant isolation (extended) | Approach rows under RLS; members read, editors write | APR-03 |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| AID-P-01 | Expose the A§10.8 Architect limits (rounds, moves per round, switches in S, topologies, time per attempt) as platform settings with the current values as defaults and bounds | UR-3 asks for every tunable value to be configurable; today they are code constants fixed by ARCHITECTURE, and only `simulation.architectSearchSec` exists (extended) | Small; needs an A§10.8 change and a note that eval results are valid only at the defaults |
| AID-P-02 | **Resolved.** Every inbound link to a removed legacy task-ID anchor now points to its slice anchor. Kept here only so existing links resolve. | — | — |
| AID-P-03 | Show "what would change this decision" in the report as one-click scenarios (for example the binding margin as a surge multiplier) | Makes the decision report visibly interactive for the judges; uses only existing scenario routes | Medium; UI only |
| APR-P-01 | Use `simulation.architectSearchSec` (PLATFORM §13.4, 10–120 s) as the single source for the Architect deadline in both releases | The core release uses a fixed 60 s (A§10.8) while the extended release adds a setting; two sources could drift | Small |
