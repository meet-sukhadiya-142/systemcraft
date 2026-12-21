# 10 · AI draft and Advisor (AIA)

> **Module guide** · owner **E3**; **E2** builds the panels listed here · area: Intelligence · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> From one sentence to a checked, engine-verified draft, and from a question to a grounded answer: requirement extraction with G0, topology proposals with repair, deterministic layout, issued claims and the renderer (G6, G7), the draft pipeline, the Advisor, and their panels.

## 1. Scope

| | |
|---|---|
| **Owns** | The extraction task and G0; the graph DSL; topology proposals, the G1/G2 repair loop and the template fallback; deterministic layout; issued claims, bindings, the renderer, G6 and G7; the context builder; the draft and advise pipelines and their prompts; the draft dialog, clarification form, requirements checklist, apply flow and Advisor chat |
| **Paths** | `ai/pipelines/src/{pipelines/draft.ts, pipelines/advise.ts, context/, claims/, proposal/, layout/, templates/}`, `ai/pipelines/prompts/` (extract, topology, advisor, draft explanation), `core/quality/src/{g0, g6, g7}/`, `frontend/src/features/ai/{DraftDialog, ClarificationForm, RequirementsChecklist, AdvisorChat, Rendered}.tsx`, `frontend/src/features/ai/ApplyFlow.ts` |
| **Not here** | `LLMClient` ([LLM](./09-llm.md)); the job runner ([Jobs](./08-jobs.md)); decision reports, the Architect and the reviewer ([AI decisions](./13-ai-decisions.md)); knowledge content ([Knowledge](./06-knowledge.md)) |
| **Design authority** | A§10.1, A§10.3, A§10.5, A§10.6, A§10.10, A§2.6, D-01, D-09, D-21; CONTRACTS §3.7, §5.8, §5.9, §8 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `runDraft`, `runAdvise` as `AsyncGenerator<PipelineEvent, JobOutcome>` | CONTRACTS §8 | Jobs |
| Claims, bindings and `RenderedAnswer` (G6, G7), the context builder | CONTRACTS §3.7 | AI decisions; every AI panel |
| DSL printer and parser (`edgeId()` everywhere) | Appendix B DSL | Knowledge (reference systems), Onboarding (templates) |
| Checked proposals and clarifications | CONTRACTS §3.7, §5.8 | Jobs (apply), Editor (apply pins) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `evaluate`, `sizeAll` with `asBuilt` | [Engine](./03-engine.md), [Scenarios](./11-scenarios.md) | CONTRACTS §8 | The I1 fixtures; a stub sizer returning catalog defaults as `asBuilt` |
| `retrieve`, `deriveTraits`, `PolicyContext`, G4 | [Knowledge](./06-knowledge.md) | CONTRACTS §3.6, §8 | Fixture facts for the five reference systems |
| Jobs with `JobContext` and `PipelineDeps`, SSE | [Jobs](./08-jobs.md) | CONTRACTS §5.8, §6, §8 | In-memory ports; the scripted SSE stream for the panels |
| `LLMClient` | [LLM](./09-llm.md) | CONTRACTS §8 | Fixture transport (landed) |

## 3. Working independently

- Pipelines are built and tested entirely through the fixture transport and in-memory ports; the panels are built against static `RenderedAnswer` and job fixtures. Neither waits for the other.
- A prompt, schema or model change bumps the prompt version, reruns the fixture contracts and, after the D5 afternoon, needs fresh live cases before promotion.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [AIA-01](#aia-01) | G0 quantity parser and the extraction task | E3 | 3 h | D1 | landed (Day 1 line) | E3-D1-04 |
| [AIA-02](#aia-02) | Graph DSL printer and parser | E3 | 1.5 h | D2 | planned | E3-D2-01 |
| [AIA-03](#aia-03) | Topology task and proposal mapping | E3 | 2.5 h | D2 | planned | E3-D2-02 |
| [AIA-04](#aia-04) | G1/G2 repair loop and template fallback | E3 | 2 h | D2 | planned | E3-D2-03 |
| [AIA-05](#aia-05) | Deterministic layout and the checked proposal | E3 | 1.5 h | D2 | planned | E3-D2-04 |
| [AIA-06](#aia-06) | Issued claims, bindings, renderer, G6 and G7 | E3 | 3 h | D3 | planned | E3-D3-01 |
| [AIA-07](#aia-07) | Draft pipeline end to end | E3 | 2.5 h | D3 | planned | E3-D3-02 |
| [AIA-08](#aia-08) | Advisor v1 | E3 | 2.5 h | D3 | planned | E3-D3-03 |
| [AIA-09](#aia-09) | Draft dialog, clarification form, requirements checklist and Advisor chat v1 | E2 | 2 h | D3 | planned | part of E2-D3-05 |

## 5. Tests and thresholds

- **Owns:** T-08 (every displayed AI number traced), T-09 (zero directional contradictions), T-10 (displayed drafts valid).
- **Shares:** T-11 (coverage, with [Knowledge](./06-knowledge.md)).
- Pipeline contracts: success, refusal, truncation, invalid plan, schema-invalid output, missing usage, `E_FIXTURE_MISSING`, clarification results, checked proposals before explanation.

## 6. Reference

<a id="code-layout"></a>
### Code layout

The AI pipelines package. `pipelines/report.ts`, `architect.ts`, `review.ts` and `quality/src/g8` belong to [AI decisions](./13-ai-decisions.md); the context builder, claims, renderer and proposal mapping here are shared with it.

```text
ai/pipelines/src/
  pipelines/          draft.ts, advise.ts, report.ts, architect.ts (improve, from_proposal, from_numbers), review.ts;
                      a continue job has no pipeline: the runner resumes it through the search port (CONTRACTS §8)
  ../prompts/         ai/pipelines/prompts/<task>@v<N>.md, beside src/ (system instructions, rules, examples) — versioned files
  schemas/            re-exports TASK_OUTPUT_SCHEMA (task → output schema) from @systemcraft/domain; the map and the Zod schemas
                      themselves (RequirementSpec, TopologyProposal, AdvisorPlan, ClaimSet, MovePlan, ReviewFindings) live in
                      core/domain (A§4.4, CONTRACTS §3.7), where check 9 runs over them; you author them, E4 stewards
  context/            builder.ts (task-specific context, token budget, trimming order), dsl.ts (graph ↔ compact DSL), history.ts (last 6 messages)
  claims/             issue.ts (IssuedClaim with run or delta operands), catalog.ts (planner ClaimCatalogEntry list, ≤ 40),
                      bindings.ts (FactBinding per option, dimension and conditions), render.ts (RenderedAnswer), words.ts (direction words)
  proposal/           map.ts (TopologyProposal → doc: pattern defaults, typed inputs, edgeId()), propose.ts (checked proposal)
  layout/             elk.ts (deterministic layered layout for drafts)
  templates/          reference-template fallback (compatible labelled templates from reference systems)
core/quality/src/ g0/ (quantity parser, span reconciliation, clarification), g6/ (claim validator, allow-list),
                      g7/ (citations via bindings, price links), g8/ (trade-off coverage)
```

<a id="who-decides-what"></a>
### Who decides what (LLM vs engine vs validators)

| Step | LLM (proposes or explains) | Deterministic engine and packages (decide) | Rule-based validators (gate) |
|---|---|---|---|
| Read a requirement | Map phrases to capability IDs, domain and parsed input IDs; list unmapped items | Code parses every quantity span first and reconciles each one: bound to a field, explicitly rejected, or queried. Only then does it apply domain defaults (workload **and** constraints, e.g. flash sale 300 ms) as "Assumed" with their `InputOrigin`, and derive peak RPS | G0: units, roles, conflicts, unbound spans. Conflicting or unsupported targets (two budgets, a P99-only target) end in a typed `Clarification`, never a silent pass against a different criterion |
| Choose a topology | Pick allowed types/variants and qualitative settings; name the pattern for each special edge (`patternId`, `batchUnit`, `classMap`); rationale citing pattern and fact IDs | Code expands pattern defaults and typed inputs into routing shares, retries and provider limits; the sizer chooses tiers and counts and always returns a valid as-built; engine verifies 1× and peak | G1 schema/catalog, G2 topology (V1–V11), G3 canonical run, G4 coverage (predicates), G5 checklist, G10 cheaper design (async) |
| Answer a question | Propose a typed read-only plan (≤ 4 operations) using only catalogued claim IDs; explain selected evidence | Tools run on copies of the job's basis: scenarios, swaps, sizing, search; claims issued from stored results with run or two-run delta operands | Plan validated before any dispatch (T-23); G6/G7 on prose with fact bindings |
| Decide between options | Pros and cons per option citing facts; explanation | Verdicts, eligibility (`PolicyContext`), ranking, recommendation or no-fit action (A§9.7, §9.7.1) | G6/G7 with per-option bindings, G8 per option; renderer inserts decisions and numbers |
| Improve a design (Architect) | Propose up to 5 moves per round from the move library, ≤ 3 rounds, using engine feedback | Declare S, enumerate under the pinned policy, bound, size, evaluate, merge, certify (G9); store a checked proposal only for a certified improvement; the app applies it | Move/parameter validation; locked requirements; G1–G4, G9 |
| Review a design (R1) | Advisory findings with qualitative rationale and fact citations | None (findings never change verdicts) | G1 IDs and move applicability, G6/G7; confidence is never used in ranking |

<a id="task-prompts-and-output-schemas"></a>
### Task prompts and output schemas

| Task | Model | Context supplied (and nothing else) | Output schema | Gates after the call |
|---|---|---|---|---|
| `extract` | fast (haiku) | Requirement text as delimited data; parsed quantity spans with input IDs; capability vocabulary; domain list | `RequirementSpec` | G0 (span reconciliation) |
| `topology` | design (sonnet) | Confirmed capabilities and traits; MUST/MUST NOT rules; retrieved pattern cards (IDs, `defaults`, `requiredInputs`) and facts; allowed variants (catalog enums); 1–2 reference systems in DSL as examples; parsed workload | `TopologyProposal` (qualitative settings and edge `patternId`/`batchUnit`/`classMap` only; no sizing, share, retry, limit or price fields) | G1, G2 (+ ≤ 2 repairs), G6/G7 on rationale |
| `advisor_plan` | fast (haiku) | Question as data; intents; tool signatures; current graph DSL; entity IDs; input IDs and presets; the **claim catalog** (≤ 40 `ClaimCatalogEntry`: IDs and subjects, never values); the **concept catalog** (every approved card as a `ConceptCatalogEntry`: ID, kind, title, aliases; about 50 entries, about 2k tokens) | `AdvisorPlan` (an `explainMetric` step may name only a catalogued claim ID; a `getCards` step names 1–3 catalogued card IDs) | Whole-plan validation (intent, tool, argument kind, entity, claim ID, card ID, scope) |
| `advisor_answer`, `draft_explain`, `architect_explain` | explain (sonnet) | Issued claim table (IDs + subjects, never values); retrieved facts with IDs and their bindings; question | `ClaimSet` (`claimIds`, `notes`) | G6, G7 |
| `report` | explain (sonnet) | Options; per-option fact bindings (option × dimension × conditions) and required dimensions (G8 set); issued claim IDs for deltas (two-run operands) and checks | `ClaimSet` (`prosCons`, `notes`, `claimIds`) | G6, G7 (binding per option, dimension and condition), G8 |
| `architect_moves` | design (sonnet) | Diagnosis (gaps, bottlenecks, cost drivers as claim IDs), allowed moves with preconditions, applicable facts, current candidate, last verified outcomes and rejection reasons | `MovePlan` (≤ 5 moves) | Move/parameter validation, locked-requirement check, then engine verification |
| `review` | critic (opus) | Requirement, graph DSL, engine-issued claims, checked facts, gate results, J1–J8; **no** generator rationale or model identity | `ReviewFindings` | G1 (IDs, move applicability), G6/G7 |

Every prompt file states: role; hard rules (no numbers, no verdicts, no URLs, cite fact IDs, use only issued IDs); the output schema; untrusted text inside a delimited data block; allowed IDs. Prompts are versioned (`@vN`); a change reruns fixture contracts in CI and requires fresh affected live cases before promotion.

## 7. Slice specifications

<a id="aia-01"></a>
<a id="e3-d1-04"></a>
### AIA-01 · G0 quantity parser and the extraction task (3 h)

*Was E3-D1-04 · assignee E3 · landed on the Day 1 line*

- **What.** `quality/g0/parse.ts` tokenises the requirement and parses typed quantities with spans, each producing a `ParsedSpan` ([CONTRACTS.md](../CONTRACTS.md) §3.7) with `candidateFields` from the surrounding words. Input IDs are assigned as `in-1`, `in-2`, …. Span offsets are UTF-16 code units of the NFC-normalised text, end-exclusive, so the UI highlights exactly what G0 parsed.

  | Kind | Examples |
  |---|---|
  | RPS | `2,000 RPS`, `2k req/s`, `2,000 requests per second` |
  | Multipliers | `10× peaks`, `10x` |
  | Durations | `15 minutes`, `2 h` |
  | Frequency | `8 times a month` |
  | Money | `$3,000/month`, `3k USD per month` |
  | Latency | `300 ms`, `p99 300ms` (percentile recorded on the span, `ParsedSpan.percentile`) |
  | Percentages | `80% reads`, `75% hit rate` |
  | Payload | `2 KB` |

- **Span reconciliation** (`g0/reconcile.ts`, `crossCheckExtraction(text, spec, ctx: { answers, profile, requiredInputs, clarificationId? }): G0Report`, CONTRACTS §8). The model's omissions must not pass silently. The caller passes the server-generated `clr_` ID that a raised clarification carries; G0 is pure and never mints one (contract-change 1.1.0).
  1. Bind every `stated[].inputId` the model returned. The ID must exist, its unit must match the field, and the field must be among the span's `candidateFields`.
  2. **Every parsed span the model did not bind** is handled by code. A span with exactly one candidate field that the spec leaves unset is bound by code (`by: 'code'`), e.g. a dropped `10× peaks` becomes `peakMultiplier` 10. Otherwise it becomes an `unbound_quantity` clarification item, with one `use_span` option per candidate field (`field`, contract-change 1.1.0) when there are several. It is never ignored and never defaulted over.
  3. **Conflicts:** two spans bound to one field with different values (two budgets) → a `conflict` item with both spans as options.
  4. **Unsupported targets:** a latency span with a percentile (`p99 300ms`) and no mean target → an `unsupported_target` item: "P99 targets are not modelled; the engine checks mean latency (P99 is P1)". The options are `use_value` "use 300 ms as the mean-latency target" and `typed` "enter a mean-latency target" (finding 17). There is no "leave unconstrained": the engine needs a numeric `maxLatencyMs`. It is never recorded silently as a mean target.
  5. **Missing required inputs:** a required pattern input or a core workload field with no domain default → `missing_required`.
  6. **Defaults last.** Only after steps 1–5 are domain-profile defaults (workload **and** constraints, e.g. flash sale `maxLatencyMs` 300 from B.3) applied as "Assumed", each with its `InputOrigin` (`profile_default`), and only to fields that are still unset. They are listed in `G0Report.assumed` (contract-change 1.1.0). A value fixed by an answer has origin `user` and is never overwritten.
  7. **Answers** (`ClarificationAnswers`, [CONTRACTS.md](../CONTRACTS.md) §3.7). A new draft with answers re-runs steps 1–6 on the same text (`textHash` must match) and binds every answered item through its chosen option before any default.

  `status: 'needs_confirmation'` whenever `clarification` has items.
- **Extraction task.** Prompt `extract@v1` with the `RequirementSpec` schema. The model selects capability IDs, domain and input IDs only.
- **Edge cases.**
  - "10× peaks" never becomes 10,000 RPS (FM13).
  - Text over 2,000 code points is rejected before dispatch (`E_TEXT_LIMIT`).
  - Injected instructions inside the requirement are data.
- **Acceptance.**
  - ≥ 20 phrase fixtures pass.
  - The flash-sale requirement resolves rps 2,000, peak multiplier 10 and budget 3,000, with spans.
  - A fixture where the model omits the `10×` input still yields peak multiplier 10 (`by: 'code'`).
  - "$3,000/month … budget $2,500" yields one `conflict` item.
  - "p99 under 300 ms" alone yields one `unsupported_target` item and no `maxLatencyMs`. Answering it with "use 300 ms as the mean-latency target" yields `maxLatencyMs` 300 with origin `user`, and a profile default never replaces it.

<a id="aia-02"></a>
<a id="e3-d2-01"></a>
### AIA-02 · Graph DSL printer and parser (1.5 h)

*Was E3-D2-01 · assignee E3 · due D2*

`ai/pipelines/src/context/dsl.ts` prints an `ArchitectureDoc` in the Appendix B DSL (`N id family.variant key=value`, `E a->b sync|async r|w|rw …`, `W …`, `C …`) with stable ordering, and parses it back. It is used for reference systems and few-shot examples. `tier=<TierId>` maps to the node's `tier` field (chart IDs such as `tier=sql.small`, A§5.15); every other `key=value` goes to `config`.

- **Edge IDs.** `a->b` is DSL **syntax** only. A parsed edge's ID always comes from `edgeId(a, b, taken)` (CONTRACTS §2–§3.1). For example, `client->lb` becomes `client__lb`, and a second edge between the same pair gets `_2`. The printer never writes edge IDs.
- **Edge rules.** The parser checks each edge with `resolveEdgeRule` (catalog, E1) and reports `E_EDGE_PAIR` with the DSL line number.
- **Tests.** Round trip on every Appendix B system (doc → DSL → doc with identical canonical JSON). E4 uses the parser to seed reference systems on D3.

<a id="aia-03"></a>
<a id="e3-d2-02"></a>
### AIA-03 · Topology task and proposal mapping (2.5 h)

*Was E3-D2-02 · assignee E3 · due D2*

- **Task.** Prompt `topology@v1` with the context from [task prompts and schemas](#task-prompts-and-output-schemas). The `TopologyProposal` schema uses catalog enums for `type`/`variant` and enum-only `qualitative` settings.
- **Mapping.** `proposal/map.ts` `mapProposal(proposal, workload, constraints, catalog, knowledge)` → `ArchitectureDoc`.
  1. **Nodes.** IDs sanitised, labels ≤ 60 code points, defaults from the catalog, no sizing fields from the model.
  2. **Edges.** IDs from `edgeId()`. Each edge's `batchUnit` and `classMap` are taken as given (enums), but every **number** comes from code:
     - routing shares, call counts, retries and provider limits come from the named pattern's typed presets (`defaults.edges` and `defaults.sinks`, CONTRACTS §3.6). A constant becomes the doc value with input origin `assumed`. An `{ input }` value is bound to a typed input that G0 resolved: `recordsPerFile`, `rateLimitRps` or `sendRatePerSec`, with its `subject` for a per-sink limit (finding 18). Timeouts and circuit breakers come from `defaults.policies`;
     - `ClassMapPreset` expands in code: `w_to_r` → writes become reads, as on B.5's stream → reader edges; `w_to_rw` and `rw_to_w` likewise.
  3. **Missing or unknown inputs.** A required input with no value becomes a `missing_required` clarification item, never a model-invented number. An edge naming a pattern that was not retrieved for this call is a G1 error.
- **Rationale.** `factIds` must be from the facts supplied to this call.
- **Tests.** B.5 (file units and `w_to_r`) and B.6 (`r→w,w→w`) proposals map to docs whose edges equal the reference fixtures. A proposal edge with `batchUnit: 'file'` but no `recordsPerFile` input yields a clarification. B.3 and B.4 proposals get the payment sink's `rateLimitRps` from a typed input or return a `missing_required` clarification, never a model number. Every mapped reference system (B.3–B.6) passes full `validate()` (V1–V11), not only the edge-pair rules.

<a id="aia-04"></a>
<a id="e3-d2-03"></a>
### AIA-04 · G1/G2 repair loop and template fallback (2 h)

*Was E3-D2-03 · assignee E3 · due D2*

On G1/G2 errors, send a repair request containing only error codes, field paths, node/edge IDs and the allowed values (A§10.12), never the full previous answer.

- **Limit.** At most two validation repairs per job across all stages, each a separately reserved paid attempt.
- **Fallback on exhaustion.** A draft may fall back to a **compatible, labelled** reference template (same domain or overlapping traits). It is revalidated like any graph and becomes the job's **proposal**, with origin `reference_template`.
- **Other pipelines** execute nothing and report `Degraded`.

<a id="aia-05"></a>
<a id="e3-d2-04"></a>
### AIA-05 · Deterministic layout and the checked proposal (1.5 h)

*Was E3-D2-04 · assignee E3 · due D2*

- **Layout.** `ai/pipelines/src/layout/elk.ts`: elkjs layered layout with fixed options (direction RIGHT, fixed spacing, node order by ID), so the same graph always gets the same coordinates.
- **Proposal.** `proposal/propose.ts` builds a `ReadyToApply`: the doc, `versionOrigin`, the `inputOrigins` of every value, the base version, the destination head, the baseline run (Architect results), the diff summary, and `proposedRequirement` for drafts. It stores it once with `deps.store.saveProposal({ …readyToApply, checks, checkRunId, policy })` (CONTRACTS `ProposalRecord`, errata 2026-12-19): the stored run its checks used and the policy they ran under, `draftPolicy` for drafts and `job.policy` for Architect results. The store computes the digest. It then emits `partial_result { kind: 'proposal', ref: proposalId }`. Apply copies the origins to the version, so an assumed 2 KB stays distinct from a confirmed 2 KB (finding 04).
  - The pipeline **never** creates a graph version. Only `POST /api/jobs/:id/apply` does, once, for a proposal in state `checked` (A§7.6, CONTRACTS §5.8).
  - Apply is allowed as soon as the proposal is checked, while the job still explains or reviews.
- **Test.** Two calls on the same doc produce identical coordinates.

<a id="aia-06"></a>
<a id="e3-d3-01"></a>
### AIA-06 · Issued claims, bindings, renderer, G6 and G7 (3 h)

*Was E3-D3-01 · assignee E3 · due D3*

- **Claim issuance** (`claims/issue.ts`, A§2.6). Build `IssuedClaim`s from pinned runs and stored comparisons, with opaque IDs bound to subject, metric, option, regime, unit and comparator. Every claim has exactly one `ClaimOperand` ([CONTRACTS.md](../CONTRACTS.md) §3.7):
  - `{kind: 'run', runId, pointer}` for a value of one run;
  - `{kind: 'delta', scenarioSetId, deltaId, from, to}` for a stored comparison delta, carrying **both** runs and pointers.

  The model sees IDs and subjects, never values.
- **Planner claim catalog** (`claims/catalog.ts`). The `advisor_plan` call receives ≤ 40 `ClaimCatalogEntry`s for the pinned run, in this order: subjects named in the question, then bottlenecks and failed checks, then the remaining entries by ID. An `explainMetric` step naming any other ID is invalid before dispatch.
- **Fact bindings** (`claims/bindings.ts`). For each option, match its actual variants and deployment/capacity modes against each retrieved fact's `variants` and `conditions`, producing `FactBinding`s per option × dimension × conditions. Note-level facts bind with `optionId: null`.
- **Renderer** (`claims/render.ts`). Produces `RenderedAnswer` segments.
  - Metric values are inserted by code. A run claim renders one link; a delta claim renders **two links**, to the `from` and `to` values.
  - Direction words ("saves", "higher", "meets", "violates") are derived from the signed delta and the checks, never from model text.
  - Prices render from the snapshot with official URL and date. Citations resolve to `factId` + `sourceUrl`.
- **G6** (`quality/g6`).
  - Accept only IDs issued for this job.
  - Reject raw metrics, number words ("double", "half", "twice"), magnitude phrases, embedded reference syntax, URLs and verdict/ranking assertions in model prose.
  - Allow-list identifiers with digits generated from the catalog, plus a short fixed list (`S3`, `EC2`, `HTTP/2`, `L4`, `L7`).
  - Every qualitative assertion cites ≥ 1 supplied fact.
- **G7** (`quality/g7`).
  - Every displayed price renders from the snapshot with its official URL and retrieval date.
  - Every cited fact must have a **binding** for the option, dimension and conditions where it is cited; membership in the retrieved set is not enough.
  - A claim the model places against a delta's direction (a "saving" whose code-computed delta is an increase) is withheld.
  - Unsupported claims are withheld, never re-sourced.
- **Acceptance.**
  - Fixture answers containing "about $900/month", "twice as fast", a URL or an unissued claim ID are withheld, with a count.
  - **Wrong-mode fact:** a DynamoDB on-demand fact cited as a pro of a provisioned-capacity option is withheld.
  - **Reversed delta:** a `delta` claim cited as a saving when `to > from` is withheld.
  - A valid answer renders with links to the pinned run, and a saving renders links to both original values.

<a id="aia-07"></a>
<a id="e3-d3-02"></a>
### AIA-07 · Draft pipeline end to end (2.5 h)

*Was E3-D3-02 · assignee E3 · due D3*

`pipelines/draft.ts` implements A§10.5 stages A–K as `runDraft(job: JobContext, deps)`:

- **(A)** Parse and `extract`.
- **(B) G0 reconciliation.** When the clarification has items, the job ends `succeeded` with `result: { type: 'clarification', id: clarificationId, clarification }`. The UI shows the typed form, and the user's answers start a new draft job with `answers: ClarificationAnswers`, bound to that clarification ID, this job and the text hash. It re-runs G0 with them bound. No graph is produced from an unresolved conflict or an unsupported target.
- **(C)** Traits and profile defaults, in code. Build this draft's policy with `proposedPolicy(job.policy, extraction)` (CONTRACTS §3.5): the confirmed rules stay unchanged and the extracted ones are added; a contradiction is a G0 `conflict` item, not an override (finding 13).
- **(D)** Retrieve mandatory facts by capabilities and candidate patterns, even with an empty canvas.
- **(E)** `topology`.
- **(F)** G1/G2 with repairs, or the template.
- **(G) Sizing.** `await deps.optimizer.sizeAll(input, target, draftPolicy)` always returns `asBuilt`. The draft **always** lands that as-built configuration.
  - If sizing found a feasible design, it is that design.
  - If not, for example B.3 at 11,180 RPS against the 10,000 RPS quota, it is the closest configuration, carrying its **failed checks**. The proposal and the explanation say INFEASIBLE with the limiting figure and offer the structural fix separately (`apigw_to_alb` through the Architect or swap). A draft is never labelled feasible because sizing was attempted.
- **(H)** Repeat G1/G2 on the sized graph, then G3 at 1× and peak, G4 and G5, all under `draftPolicy`.
- **(I)** Layout. **Store the checked proposal** with `proposedRequirement` (the G0-checked spec and code-derived traits; the app stores it as an unconfirmed revision on apply, [CONTRACTS.md](../CONTRACTS.md) §5.8, [GD-22]) and the input origin of every value (`user`, `draft`, `assumed`, `profile_default`), **its check run and its effective policy** (`checkRunId` and `policy: draftPolicy` in `saveProposal`; the store computes `policy_digest`; CONTRACTS `ProposalRecord`, errata 2026-12-19). Emit `partial_result { kind: 'proposal' }`; Apply is now enabled. Only now schedule G10, as an `alternatives` job with this `proposalId`, for eligible, priced inputs: it needs the stored proposal.
- **(J)** `draft_explain` over issued claims (G6/G7).
- **(K)** Enqueue `review` with the `proposalId` stored in step I.

**Explanation failures never affect the graph.** A slow, refused or invalid explanation ends the job `degraded` with the proposal still applicable.

**Events:** the pipeline yields `stage`, `gate` and `partial_result` (proposal); the adapters append `llm_call` and `engine_run` when they store the call and the run; the runner writes `result` and `done` ([CONTRACTS.md](../CONTRACTS.md) §3.8 `PipelineEvent`).

**Tests:**

- slow, refused and invalid `draft_explain` → exactly one applicable proposal and one version after apply, never two and never an unverified graph;
- B.3 → an INFEASIBLE as-built proposal with gateway-throughput failures;
- a two-budget requirement → a clarification result and no proposal.

<a id="aia-08"></a>
<a id="e3-d3-03"></a>
### AIA-08 · Advisor v1 (2.5 h)

*Was E3-D3-03 · assignee E3 · due D3*

`pipelines/advise.ts` per A§10.6:

- **Metric clicks.** A click on a metric never calls the LLM; it opens the derivation.
- **Binding.** Natural-language questions bind the authorised project, the job's **basis** (version and surge, `JobContext.basis`) and constraints. G0 parses quantities.
- **Planning.** `advisor_plan` receives the claim catalog and the concept catalog (`deps.knowledge.conceptCatalog()`, errata 2026-12-19) and returns an intent and ≤ 4 typed operations. Validate the **whole** plan before any dispatch: an invalid intent, tool, argument kind, preset, entity, claim ID, card ID, feature or scope means nothing executes, including a valid prefix.
  - A `getCards` step names 1–3 catalogued card IDs. Code retrieves exactly those cards (`RetrievalRequest.cardIds`) and never searches by the question's words.
  - Fixture tests:
    - a catalogued ID retrieves that card's approved facts and nothing else;
    - an unknown ID, or a fourth ID, rejects the plan;
    - the catalog lists every approved card once.
  - Synonym mapping is a live measure (B8 question 5, D5 PM), because fixtures can't test a model's understanding.
- **Execution.** Run through `await deps.scenarios.run(…)` and `await deps.engine.run(…)`, the same services as the UI routes, so every claim cites a stored run or comparison. A what-if is one workload transformation bound to the basis, and each alternative forks from that common basis.
- **Evidence boundary.** The model does not execute failure tests or override the existing policy checks, feasibility verdict or ranking. Keep diagnostic runs out of comparison options.
- **Answering.** Explain with issued claims and bound facts (`advisor_answer`).
  - `concept` uses cited card facts only.
  - `out_of_scope` makes no tool or synthesis call.
- **History** is limited to the last 6 relevant messages of the thread.

<a id="aia-09"></a>
<a id="e2-d3-05"></a>
### AIA-09 · Draft dialog, clarification form, requirements checklist and Advisor chat v1 (2 h)

*Split from E2-D3-05 (the rest: [EDT-08](./04-editor.md#edt-08)) · assignee E2 · due D3*

- **Draft dialog.**
  - **Two entry points** (errata 2026-12-19).
    - **Inside a project:** the dialog drafts against the current head. It flushes first ([Editor: state and data flow](./04-editor.md#state-and-data-flow) step 6), then submits with `projectId` and `versionId` = head. Applying replaces the graph as one new version, undoable as one step.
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
  - **Proposal:** when `partial_result {kind: 'proposal'}` arrives, fetch `GET /api/jobs/:id` and show the proposal with its checks. An infeasible as-built proposal shows its failed checks and the label "As built — does not meet the target", never "feasible". A proposal that meets its targets is labelled "Valid and engine-verified", never "best" or "optimal" (A§10.5, §2.10, errata 2026-12-19). Next to it, offer "Find the lowest cost (Architect)" and "Run review" ([AID-05](./13-ai-decisions.md#aid-05)), and once G10 finishes on this proposal, show its result ("computed on save"). **Apply** is enabled now, while the explanation still runs (`ApplyFlow`, §3 step 7: flush → re-check the pins → `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`).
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
- **Acceptance.**
  - C3.3 and C3.4 in [ROADMAP.md](../ROADMAP.md).
  - A fixture with a slow, refused or invalid explanation still applies exactly one version.
  - The two-budget fixture shows the clarification form.
  - **Apply guards** (finding 16): changing only the surge chip after starting an Architect job, or only the requirement, shows the drift dialog instead of applying; typing during the apply call keeps the typed edits pending on top of the applied version.
  - Apply a draft, reload, export and re-import: an assumed 2 KB and a confirmed 2 KB keep different origins (finding 04).
