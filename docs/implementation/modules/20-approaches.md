# 20 · Architecture approaches and optimisation (APR)

> **Module guide** · owner **E3**; **E1** builds the deterministic parts, **E2** the screens · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Answers "what are our options?" with up to three verified architectures for the same requirements, built from distinct pattern sets. It compares them in a trade-off matrix in which every number comes from the engine. It also lets any editor optimise a shared design and compare it with the original, with the full history of where each design came from. The LLM composes and explains, and the engine decides (D-01).

## 1. Scope

| | |
|---|---|
| **Owns** | Approach sets and the `approaches` job; pattern-set selection; the trade-off matrix and its recommendation; the comparison and apply screens; optimisation of shared versions (an entry point to the existing Architect); the lineage view |
| **Paths** | `packages/ai/src/pipelines/approaches.ts`, `packages/knowledge/src/patterns/select.ts` (`selectPatternSets`, with [Knowledge](./06-knowledge.md)), `packages/scenarios/src/approach-matrix.ts` (`approachMatrix`, with [Scenarios](./11-scenarios.md)), `apps/server/src/approaches/**`, `apps/server/src/db/schema/approaches.ts`, `packages/domain/src/schemas/approaches.ts` (through contract PRs), `apps/web/src/approaches/**` |
| **Not here** | The draft pipeline's steps themselves ([AI assistant](./10-ai-assistant.md)); the Architect search and certificates ([AI decisions](./13-ai-decisions.md), [Scenarios](./11-scenarios.md)); requirement documents and questions ([Requirements](./19-requirements.md)); queue fairness ([Operations](./18-operations.md)) |
| **Design authority** | D-39 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §7](../../PLATFORM-ARCHITECTURE.md#7-ai-architecture-generation) and [§8](../../PLATFORM-ARCHITECTURE.md#8-architecture-optimisation); A§10.5 step L; [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `POST …/approach-sets` and the `approaches` job, which streams each approach as it finishes | CONTRACTS §12.5 | Approach screens, [Requirements](./19-requirements.md) (request from a revision) |
| `selectPatternSets(traits, knowledge, n)`: pure, deterministic | CONTRACTS §12.3 `PatternSet` | The approaches pipeline |
| `approachMatrix(runs, checks)`: pure, deterministic, with the §9.7 `Comparison` over the produced approaches | CONTRACTS §12.3 `TradeoffMatrix` | The approaches pipeline, screens, decision report |
| Apply an approach as a version (origin `ai_approach`) | CONTRACTS §12.5 | Version history ([Editor](./04-editor.md)), approvals ([Requirements](./19-requirements.md)) |
| `GET …/lineage` | CONTRACTS §12.5 | Lineage panel, [Community](./21-community.md) (headline evidence) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Draft steps A–J | [AI assistant](./10-ai-assistant.md) | A§10.5 | M1 entry criteria |
| Sizer, scenario batches, compare and rank (§9.7), Architect | [Scenarios](./11-scenarios.md), [AI decisions](./13-ai-decisions.md) | CONTRACTS §8 | Existing |
| Pattern catalogue and traits | [Knowledge](./06-knowledge.md) | A§10.4 | Existing |
| Confirmed revisions and blocking questions | [Requirements](./19-requirements.md) | CONTRACTS §12 | REQ fixtures |
| Admission, fair dispatch, provider limiter | [Operations](./18-operations.md) | PLATFORM §12 | Today's per-process limits |

## 3. Working independently

- **The pure functions come first.** [APR-02](#apr-02) and [APR-04](#apr-04) are pure functions tested against reference fixtures (I1, flash-sale, B.4), with no job or screen.
- **The pipeline reuses the draft steps.** [APR-03](#apr-03) runs against the fixture transport with recorded responses, one per pattern set.
- **Screens use the APR-01 fixtures.** They are built against `approach-set.*.json`, including a degraded set with one approach not produced.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [APR-01](#apr-01) | Contracts: approach sets, approaches and the trade-off matrix | E3 | 1 h | M1 | proposed (M1) | — |
| [APR-02](#apr-02) | Pattern-set selection | E1 | 2 h | M1 | proposed (M1) | — |
| [APR-03](#apr-03) | Approach-set pipeline | E3 | 3 h | M1 | proposed (M1) | — |
| [APR-04](#apr-04) | Trade-off matrix and recommendation | E1 | 2 h | M1 | proposed (M1) | — |
| [APR-05](#apr-05) | Approach comparison and apply screens | E2 | 3 h | M1 | proposed (M1) | — |
| [APR-06](#apr-06) | Shared optimisation and lineage | E3 | 2 h | M1 | proposed (M1) | — |
| [APR-07](#apr-07) | More approaches and custom pattern sets | E3 | 3 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **Determinism.** The same revision, bundles and recorded responses give the same pattern sets, the same matrix and the same recommendation.
- **Grounding.** Every number in approach text is a claim bound to a run (G6, G7); text that contains a free number is withheld.
- **Recommendation.** The recommendation equals `compare()` over the produced approaches; the LLM cannot change it.
- **Partial results.** One approach failing leaves the others published, and the set is `degraded`.
- **Scenarios.** The AIW group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="approaches-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| `selectPatternSets` | Ranks the pattern sets applicable to the requirement's traits by applicability, then by stable ID. Keeps up to N that differ in at least one decisive dimension: caching, write path, compute model, data store family. Returns fewer when fewer differ, with the reason |
| `approaches` job | Pins the revision, any base version and the effective settings. Blocking questions end it as `Blocked` (`waiting_for_answers`); the answers start a continue job ([REQ-03](./19-requirements.md#req-03)). Each approach writes its own proposal (`proposals.approach_position`). Runs draft steps A–D once, then E–J for each pattern set, two at a time, sharing one repair limit and one budget reservation. Adds the five failure tests and N+1 on each sized design. Publishes each approach as a `partial_result`, then the matrix. Interactive class; 150 s per attempt |
| `approachMatrix` | Builds the dimensions of [PLATFORM §7.4](../../PLATFORM-ARCHITECTURE.md#74-trade-off-analysis) from runs and checks as claims; dominance; the §9.7 `Comparison` (recommendation or no-fit) |
| Explanation | The draft's explain step per approach, plus one summary over the matrix; claim IDs only (G6–G8) |
| Apply | The existing apply rules (A§7.6) against the live document (D-32). Origin `ai_approach`, recording the set and approach |
| Optimise | The existing `architect` job on any version, started from the version history or an approach. Its result is compared with the original in the existing compare view and diff |
| Lineage | A graph of requirement revisions → approach sets → approaches → versions → optimisations → approvals, built from stored IDs |
| Screens | Request dialog (revision, count); progress with queue position; the matrix (sortable, dominated approaches marked, every cell links to Explain this number); side-by-side read-only diagrams; apply; request review; the lineage panel |

**Data.** New tables: `approach_sets` and `approaches`, which link to `proposals`, runs and jobs. `graph_versions` gains the origin `ai_approach`. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** The approaches and optimisation routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes).

**Access and tenant isolation.** Editors start sets, apply approaches and optimise; members read. Every row is project data under RLS. Prompts contain only the authorised project's data (A§10.3).

**Configuration.** `ai.approaches.max`, `workspace.approachesDefault`, `jobs.approaches.maxDurationSec`, `usage.approachSetsPerDay`, `features.approaches`, and the AI routes and limits.

**Errors and failure handling.**

- Admission errors: `429` and `503` ([PLATFORM §12.5](../../PLATFORM-ARCHITECTURE.md#125-fair-scheduling-and-backpressure)).
- Blocking questions end the job as `Blocked` (`waiting_for_answers`), and the answers start a continue job.
- A provider wait defers the job without failing it ([OPS-03](./18-operations.md#ops-03)).
- An approach that fails validation is `not_produced`, with reasons.
- If the gateway stays down past the deferral limit, the set falls back to one labelled template approach where a compatible template exists. It can be applied and keeps the origin `reference_template`; otherwise the job fails with `E_GATEWAY_UNAVAILABLE`.
- The set is `degraded` when some approaches failed.

**Done when.** A team requests approaches for a confirmed revision and compares them with every number traceable to a run. It applies one, optimises it, and sees the whole lineage.

## 7. Slice specifications

<a id="apr-01"></a>
### APR-01 · Contracts: approach sets, approaches and the trade-off matrix (1 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.** A contract PR with fixtures: `PatternSet`, `Approach`, `ApproachSet`, `TradeoffMatrix`, the routes, and the `approaches` job kind with its events ([CONTRACTS §12.3](../CONTRACTS.md#123-types)). The fixtures include a degraded set.
- **Acceptance.** Fixtures parse; the screens can be built from them alone.

<a id="apr-02"></a>
### APR-02 · Pattern-set selection (2 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.** `selectPatternSets` in `packages/knowledge` (pure, layer rules unchanged), with the decisive dimensions and the "fewer than requested" reason.
- **Tests.**
  - Reference requirements (I1, flash-sale, B.4) give stable, distinct sets.
  - Ties break by stable ID.
  - Property test: the output never contains two sets equal on every decisive dimension.
- **Acceptance.** It runs in the browser and on the server with identical results.

<a id="apr-03"></a>
### APR-03 · Approach-set pipeline (3 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Migration: `approach_sets` and `approaches`; `proposals.approach_position`, with the one-proposal-per-job key relaxed for approach positions only.
  - `POST …/approach-sets` (admission control, idempotency key).
  - The `approaches` job as in the [design](#approaches-design): shared steps A–D, per-approach steps E–J, two at a time, failure tests and N+1, partial results.
  - Resume from checkpoints. Blocking questions end the job `Blocked` (`waiting_for_answers`) and set the set's status to `waiting_for_answers`; the continue job after the answers becomes the set's current job and reuses the shared steps.
- **Tests.**
  - The fixture transport gives three approaches.
  - One malformed composition → that approach is `not_produced` and the set is `degraded`.
  - A worker restart resumes with no repeated paid step.
  - The gateway down past the deferral limit → one labelled template approach (status `template`), which applies with origin `reference_template`; with no compatible template → `E_GATEWAY_UNAVAILABLE`.
- **Acceptance.** The AIW generation scenarios pass on fixtures.

<a id="apr-04"></a>
### APR-04 · Trade-off matrix and recommendation (2 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - `approachMatrix` in `packages/scenarios` (pure): every dimension as a claim with its pointer, dominance, and `compare()` (§9.7) over the produced approaches.
  - Explanation inputs: claim catalogue entries only.
- **Tests.**
  - Golden matrices for the reference requirements.
  - The recommendation equals `compare()`.
  - An unpriced approach is shown as unavailable, never ranked by price.
  - No weighted score is produced (D-23).
- **Acceptance.** The same inputs give byte-identical matrices in Node and the browser.

<a id="apr-05"></a>
### APR-05 · Approach comparison and apply screens (3 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.**
  - Screens, built against the APR-01 fixtures: the request dialog; progress with queue position and partial results; the matrix with dominance markers and Explain links; side-by-side diagrams; apply with undo; request review.
  - An empty state that explains approach sets in one sentence.
- **Tests.**
  - End to end on fixtures: request, compare, apply, then the colleague's browser shows the applied version live.
  - Keyboard and screen-reader checks on the matrix.
- **Acceptance.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="apr-06"></a>
### APR-06 · Shared optimisation and lineage (2 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - "Optimise" on any version: start the existing `architect` job pinned to that version, and show its result against the original (existing compare and diff, plus the certificate).
  - Show whose version was the baseline, and whether it is approved.
  - `GET …/lineage` and the lineage panel.
- **Tests.**
  - Optimising a colleague's version leaves it unchanged until someone applies the result.
  - Applying needs re-approval.
  - Lineage links resolve to the stored runs.
- **Acceptance.** Every applied design can be traced to its requirement revision and evidence.

<a id="apr-07"></a>
### APR-07 · More approaches and custom pattern sets (later, about 3 h)

*Later (M2+), not scheduled · assignee E3*

- More than three approaches, and pattern sets chosen by the user.
- Approach sets that compare against an existing version as a fixed baseline option.
