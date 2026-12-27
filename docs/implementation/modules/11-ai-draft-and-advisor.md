# 11 · AI draft and Advisor (AIA)

> **In one line:** from one sentence to a checked, engine-verified first draft, and from a question to a grounded answer. It covers requirement extraction with quantity checks (G0), topology proposals with repair, deterministic layout, issued claims and the renderer that inserts every number from stored engine output (G6, G7), the draft pipeline, the Advisor, and their panels.
>
> **Status:** AIA-01 to AIA-12 are built: drafts, the Advisor, their screens, the traffic assumptions and the second look at a draft over its budget work in the app. Both were also run with a real model. See [build status](#build-status).
>
> Area: Intelligence · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

The brief asks for an AI first draft and an Advisor, under the mandate that **every number comes from deterministic code and the LLM only reasons and explains**. This module turns a user's requirement into a valid, sized and engine-checked design the user can apply, and answers design questions with claims bound to stored runs and reviewed facts. The model proposes and explains; code parses, sizes, verifies, inserts numbers and gates every answer. It serves the **AI decision intelligence** score (30%) and part of **UX** (15%).

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The extraction task and G0 (quantity parser, span reconciliation, clarifications) | `LLMClient`, budget reservations, transports, model routes ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)) |
| The graph DSL printer and parser | The job runner, SSE and tracing ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Topology proposals, the G1/G2 repair loop and the template fallback | Decision reports (G8), the AI Architect and the reviewer ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| Deterministic layout and the checked proposal | Knowledge content, retrieval, `PolicyContext`, G4/G5 ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)) |
| Issued claims, fact bindings, the renderer, G6 and G7; the context builder | The sizer and scenario functions ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| `runDraft` and `runAdvise` pipelines and their prompts | The run inspector that metric chips open ([05 Results and explanations](./05-results-and-explanations.md)) |
| Draft dialog, clarification form, requirements checklist, apply flow, Advisor chat | Apply route, versions and undo ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)); clarifying questions on requirement documents (extended, [14 Requirements and design review](./14-requirements-and-design-review.md), REQ-03) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| AIA-FR-01 | Parse every typed quantity in the requirement into a `ParsedSpan` with candidate fields and an input ID, before any model call | Must | ARCHITECTURE §10.5; CONTRACTS §3.7 |
| AIA-FR-02 | Reconcile every parsed span with the model's extraction (G0) so that no quantity is silently dropped, defaulted over or recorded against a different criterion, raising typed clarification items | Must | ARCHITECTURE §10.5 |
| AIA-FR-03 | Reject requirement text over 2,000 code points before dispatch (`E_TEXT_LIMIT`) and treat injected instructions as data | Must | ARCHITECTURE §10.10; CONTRACTS §1 |
| AIA-FR-04 | Print and parse the Appendix B graph DSL with stable ordering, edge IDs from `edgeId()` and edge-rule checks | Must | ARCHITECTURE Appendix B |
| AIA-FR-05 | Ask the model for a qualitative `TopologyProposal` and map it to a document in code, taking every number from pattern presets or G0-resolved inputs | Must | ARCHITECTURE §10.5 |
| AIA-FR-06 | Repair G1/G2 errors at most twice per job, then fall back to a compatible, labelled reference template | Must | ARCHITECTURE §10.12 |
| AIA-FR-07 | Lay out drafts deterministically: the same graph always gets the same coordinates | Must | ARCHITECTURE §10.5 |
| AIA-FR-08 | Store exactly one checked proposal per draft with its origins, check run and policy, and never create a graph version from a pipeline | Must | ARCHITECTURE §7.6; CONTRACTS §5.8 |
| AIA-FR-09 | Issue claims from pinned runs and stored comparisons with opaque IDs; the model sees IDs and subjects, never values | Must | ARCHITECTURE §2.6 |
| AIA-FR-10 | Bind each retrieved fact to each option, dimension and condition where it may be cited | Must | ARCHITECTURE §10.6 |
| AIA-FR-11 | Render answers with numbers, direction words, prices and citations inserted by code | Must | ARCHITECTURE §2.6 |
| AIA-FR-12 | Gate model prose with G6 (claim validator, allow-list) and G7 (citations through bindings, price links), withholding unsupported claims | Must | ARCHITECTURE §10.6 |
| AIA-FR-13 | Run the draft pipeline (stages A–K) and always land the sizer's as-built design, labelled INFEASIBLE when it fails its targets | Must | ARCHITECTURE §10.5 |
| AIA-FR-14 | Keep the proposal applicable when the explanation is slow, refused or invalid (job ends `degraded`) | Must | ARCHITECTURE §10.5 |
| AIA-FR-15 | Answer Advisor questions through a typed, whole-plan-validated read-only plan of at most 4 operations, executed by the same services as the UI routes | Must | ARCHITECTURE §10.6; T-23 |
| AIA-FR-16 | Open a metric's derivation on click without calling the LLM | Must | ARCHITECTURE §10.6 |
| AIA-FR-17 | Provide the draft dialog with two entry points (inside a project, and "Describe it" on the start screen) | Must | ARCHITECTURE §10.5 |
| AIA-FR-18 | Render a typed clarification form and start a new draft job with the answers | Must | CONTRACTS §3.7 |
| AIA-FR-19 | Show the proposal with its checks and honest labels, and apply it through the guarded apply flow as one undo step | Must | ARCHITECTURE §10.5, §2.10 |
| AIA-FR-20 | Provide an editable requirements checklist that re-checks policy in the worker and saves revisions | Must | GD-22; CONTRACTS §5.4 |
| AIA-FR-21 | Provide the Advisor chat with rendered segments, withheld-claim counts, suggested scenarios and "Open as report" | Must | ARCHITECTURE §10.6 |
| AIA-FR-22 | Keep every prompt as a versioned file with the standard hard rules, and rerun fixture contracts on any change | Must | ARCHITECTURE §10.3 |
| AIA-FR-23 | Accept answers to clarifying questions raised on requirement documents | Later | Module map (REQ-03) |
| AIA-FR-24 | Expose the extraction, topology and claim steps so approach sets can reuse them | Later | Module map (APR-03) |
| AIA-FR-25 | Give the side paths of an AI draft (orders and payments, approvals, search, uploads) an assumed share of the traffic, chosen by code; show each one as assumed, let the user change it, and mark older AI answers as out of date without rerunning them | Must | ARCHITECTURE §8.4; errata 2026-12-25 (traffic shares) |
| AIA-FR-26 | Make a draft that provides everything but is over its budget cheaper, with changes from code's own list, and only when no feature, rule, component kind, workload or met target is lost | Should | Brief, evaluation criteria (constraints met, low-cost fixes) |
| AIA-FR-27 | Answer what a design is made of from the design itself, and how sound it is from the rule checks and the last AI review; never conclude that it is secure or reliable, and refuse only what none of these can answer | Must | Brief, pillar 4 (Advisor: "reads the architecture… and answers design questions in plain language") |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| AIA-NFR-01 | Number traceability (T-08) | 100% of displayed AI numbers traced to engine, input or pricing |
| AIA-NFR-02 | Direction honesty (T-09) | 0 displayed directional contradictions |
| AIA-NFR-03 | Draft validity (T-10) | 100% of displayed drafts valid (≤ 2 repairs or the template); first-attempt validity reported |
| AIA-NFR-04 | Safe dispatch (T-23) | No operation from an invalid plan executes, including its valid prefix; no raw model text reaches SSE, history or cache |
| AIA-NFR-05 | Untrusted text | Requirement text, labels and questions go into a delimited data block in every prompt; rendered as plain text, never `dangerouslySetInnerHTML` |
| AIA-NFR-06 | Cost control | Each repair is a separately reserved paid attempt; local, CI and preview use the fixture transport, and the preview keeps the "Simulated AI" label visible |
| AIA-NFR-07 | Responsiveness | Apply is enabled as soon as the proposal is checked; explanation and review never block it |
| AIA-NFR-08 | Determinism | G0, layout, mapping, claims and the renderer are pure; the same inputs give the same output |
| AIA-NFR-09 | Isolation | Context comes only from the authorised project; drafts and Advisor questions need editor+, reading needs any member |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Requirement text limit | Code constant (contract) | 2,000 Unicode code points | — | Over the limit → `422 E_TEXT_LIMIT` before dispatch |
| Label limit | Code constant (contract) | 60 code points | — | Applied to mapped and generated labels (G1) |
| `ai.draft.maxRepairs` | Platform setting (proposed, [P-3](#proposals-for-review)) | 2 | 0–2 | Validation repairs per job across all stages before the template fallback |
| `ai.advisor.historyMessages` | Platform setting (proposed, [P-3](#proposals-for-review)) | 6 | 0–6 | Relevant thread messages sent as history |
| Advisor plan length | Code constant (schema `AdvisorPlan`) | ≤ 4 operations | — | Longer plans are invalid |
| `getCards` card IDs per step | Code constant (schema) | 1–3 | — | A fourth ID rejects the plan |
| Planner claim catalog size | Code constant (contract) | ≤ 40 entries | — | Trimmed in the stated order |
| Layout options | Code constant | elkjs layered, direction RIGHT, fixed spacing, node order by ID | — | Same graph, same coordinates |
| Default draft project name | Code constant | First requirement line trimmed to 60 code points, else "Untitled architecture" | — | Name for a "Describe it" project |
| Prompt files | Data file (`ai/pipelines/prompts/<task>@v<N>.md`) | `@v1` per task | — | A change bumps the version and reruns fixture contracts |
| Example chips | Data file | Flash sale and the three sample systems | — | Draft dialog suggestions |
| `ai.dailyCostCapMicroUsd` | Platform setting ([07 Settings and administration](./07-settings-and-administration.md)) | Set by the operator | ≥ 0 | At 0, paid calls stop; this module reads no new setting for it |

Model choice per task profile (fast, design, explain, critic) comes from `LLM_MODEL_ROUTES` in [09 AI gateway and providers](./09-ai-gateway-and-providers.md); this module names the profile only.

### 1.6 Acceptance criteria

1. At least 20 phrase fixtures pass; the flash-sale requirement resolves rps 2,000, peak multiplier 10 and budget 3,000, with spans. (AIA-FR-01)
2. A fixture where the model omits the `10×` input still yields peak multiplier 10 (`by: 'code'`); "10× peaks" never becomes 10,000 RPS. (AIA-FR-02)
3. "$3,000/month … budget $2,500" yields one `conflict` item. "p99 under 300 ms" alone yields one `unsupported_target` item and no `maxLatencyMs`; answering "use 300 ms as the mean-latency target" yields `maxLatencyMs` 300 with origin `user`, and a profile default never replaces it. (AIA-FR-02)
4. Text of 2,001 code points is rejected with `E_TEXT_LIMIT` and nothing is dispatched. (AIA-FR-03)
5. Every Appendix B system round-trips doc → DSL → doc with identical canonical JSON. (AIA-FR-04)
6. B.5 (file units and `w_to_r`) and B.6 (`r→w,w→w`) proposals map to docs whose edges equal the reference fixtures; every mapped reference system (B.3–B.6) passes full `validate()` (V1–V11). (AIA-FR-05)
7. Two layout calls on the same doc produce identical coordinates. (AIA-FR-07)
8. Fixture answers containing "about $900/month", "twice as fast", a URL or an unissued claim ID are withheld, with a count; a DynamoDB on-demand fact cited as a pro of a provisioned-capacity option is withheld; a `delta` claim cited as a saving when `to > from` is withheld; a valid answer renders links to the pinned run, and a saving links to both original values. (AIA-FR-11, AIA-FR-12)
9. Submitting the flash-sale requirement streams stages over SSE; the checked proposal appears with Apply enabled before the explanation finishes; at 10× peaks the gateway sees 11,180 RPS against the 10,000 RPS quota, so it is labelled INFEASIBLE with that failure; Apply creates exactly one version with origin `ai_draft` as one undo step; the explanation renders with linked numbers and the job shows `origin: fixture`. (AIA-FR-13, AIA-FR-19)
10. A slow, refused or invalid `draft_explain` gives exactly one applicable proposal and one version after apply, never two and never an unverified graph. (AIA-FR-14)
11. A two-budget requirement returns the clarification form and no proposal. (AIA-FR-18)
12. The Advisor question "Why is the database amber?" (fixture plan `explain_metric` naming a catalogued claim) returns an answer whose number chip opens the same derivation. (AIA-FR-15, AIA-FR-21)
13. Changing only the surge chip after starting an Architect job, or only the requirement, shows the drift dialog instead of applying; typing during the apply call keeps the typed edits pending on top of the applied version. (AIA-FR-19)
14. Apply a draft, reload, export and re-import: an assumed 2 KB and a confirmed 2 KB keep different origins. (AIA-FR-08, AIA-FR-19)

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `evaluate`, runs and derivations | CONTRACTS §8 | The I1 fixtures |
| Uses | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `sizeAll` with `asBuilt`; scenario services for Advisor tools | CONTRACTS §3.4, §3.5, §8 | A stub sizer returning catalog defaults as `asBuilt`; I1 surge fixtures |
| Uses | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | `retrieve`, `deriveTraits`, `PolicyContext`, `proposedPolicy`, G4, G5, `conceptCatalog` | CONTRACTS §3.6, §8 | Fixture facts for the five reference systems |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Jobs with `JobContext` and `PipelineDeps`, SSE, proposal store | CONTRACTS §5.8, §6, §8 | In-memory ports; a scripted SSE stream for the panels |
| Uses | [09 AI gateway and providers](./09-ai-gateway-and-providers.md) | `LLMClient` | CONTRACTS §8 | The fixture transport |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Store flush, projects route, apply route, head and undo | CONTRACTS §5.4, §5.8 | `core/domain/fixtures/api/*.json` |
| Uses | [05 Results and explanations](./05-results-and-explanations.md) | Run inspector for metric chips; worker `setPolicy`/`recheckPolicy` | CONTRACTS §5.6, §7 | Static `RenderedAnswer` fixtures |
| Used by | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | `runDraft`, `runAdvise` | CONTRACTS §8 | — |
| Used by | [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Claims, bindings, renderer, G6/G7, context builder, proposal mapping; steps for approach sets (extended) | CONTRACTS §3.7 | — |
| Used by | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md), [15 Onboarding and templates](./15-onboarding-and-templates.md) | DSL parser for reference systems and templates | Appendix B DSL | — |
| Used by | [14 Requirements and design review](./14-requirements-and-design-review.md) | Clarification answers (extended) | CONTRACTS §12 | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | T-08–T-11, B1/B2/B8 runs | `tools/eval` | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| G0 | The requirement check: quantity parsing, span reconciliation and clarification |
| `ParsedSpan` | One parsed quantity with its text offsets, unit, candidate fields and input ID (`in-1`, `in-2`, …) |
| Clarification | A typed list of items the user must answer before a draft is built: `unbound_quantity`, `conflict`, `unsupported_target`, `missing_required` |
| `InputOrigin` | Where a value came from: `user`, `draft`, `assumed`, `profile_default` |
| DSL | The compact text form of a graph from ARCHITECTURE Appendix B |
| `TopologyProposal` | The model's qualitative design: types, variants, qualitative settings and edge patterns, with no numbers |
| Checked proposal | A stored, validated and engine-checked document (`ReadyToApply`) the user can apply |
| As-built | The sizer's best configuration, feasible or closest, always valid |
| Issued claim | An opaque claim ID bound to one stored value (`run` operand) or one stored delta (`delta` operand) |
| Claim catalog | The ≤ 40 `ClaimCatalogEntry`s (IDs and subjects, never values) the planner may name |
| Concept catalog | Every approved card as a `ConceptCatalogEntry` (ID, kind, title, aliases) |
| `FactBinding` | Permission to cite a fact for one option, dimension and set of conditions |
| G6 | The claim validator: only issued IDs, no raw numbers, URLs or verdicts in model prose |
| G7 | The citation check: prices from the snapshot with URL and date; facts only where bound |
| Basis | The version and surge a job or view is pinned to (`JobContext.basis`) |
| SSE | Server-sent events, the job progress stream |

<a id="code-layout"></a>
### 2.2 Code layout

The AI pipelines package. `pipelines/report.ts`, `architect.ts`, `review.ts` and `quality/src/g8` belong to [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md); the context builder, claims, renderer and proposal mapping here are shared with it.

```text
ai/pipelines/src/
  pipelines/          draft.ts, advise.ts, report.ts, architect.ts (improve, from_proposal, from_numbers), review.ts;
                      a continue job has no pipeline: the runner resumes it through the search port (CONTRACTS §8)
  ../prompts/         ai/pipelines/prompts/<task>@v<N>.md, beside src/ (system instructions, rules, examples) — versioned files
  schemas/            re-exports TASK_OUTPUT_SCHEMA (task → output schema) from @systemcraft/domain; the map and the Zod schemas
                      themselves (RequirementSpec, TopologyProposal, AdvisorPlan, ClaimSet, MovePlan, ReviewFindings) live in
                      core/domain (A§4.4, CONTRACTS §3.7), where check 9 runs over them; this module authors them
  context/            builder.ts (task-specific context, token budget, trimming order), dsl.ts (graph ↔ compact DSL), history.ts (last 6 messages)
  claims/             issue.ts (IssuedClaim with run or delta operands), catalog.ts (planner ClaimCatalogEntry list, ≤ 40),
                      bindings.ts (FactBinding per option, dimension and conditions), render.ts (RenderedAnswer), words.ts (direction words)
  proposal/           map.ts (TopologyProposal → doc: pattern defaults, typed inputs, edgeId()), propose.ts (checked proposal)
  layout/             elk.ts (deterministic layered layout for drafts)
  templates/          reference-template fallback (compatible labelled templates from reference systems)
core/quality/src/ g0/ (quantity parser, span reconciliation, clarification), g6/ (claim validator, allow-list),
                      g7/ (citations via bindings, price links), g8/ (trade-off coverage, owned by module 13)
frontend/src/features/ai/   DraftDialog.tsx, ClarificationForm.tsx, RequirementsChecklist.tsx, AdvisorChat.tsx, Rendered.tsx, ApplyFlow.ts
```

<a id="who-decides-what"></a>
### 2.3 Who decides what (LLM vs engine vs validators)

| Step | LLM (proposes or explains) | Deterministic engine and packages (decide) | Rule-based validators (gate) |
|---|---|---|---|
| Read a requirement | Map phrases to capability IDs, domain and parsed input IDs; list unmapped items | Code parses every quantity span first and reconciles each one: bound to a field, explicitly rejected, or queried. Only then does it apply domain defaults (workload **and** constraints, for example flash sale 300 ms) as "Assumed" with their `InputOrigin`, and derive peak RPS | G0: units, roles, conflicts, unbound spans. Conflicting or unsupported targets (two budgets, a P99-only target) end in a typed `Clarification`, never a silent pass against a different criterion |
| Choose a topology | Pick allowed types/variants and qualitative settings; name the pattern for each special edge (`patternId`, `batchUnit`, `classMap`); rationale citing pattern and fact IDs | Code expands pattern defaults and typed inputs into routing shares, retries and provider limits; the sizer chooses tiers and counts and always returns a valid as-built; the engine verifies 1× and peak | G1 schema/catalog, G2 topology (V1–V11), G3 canonical run, G4 coverage (predicates), G5 checklist, G10 cheaper design (async) |
| Answer a question | Propose a typed read-only plan (≤ 4 operations) using only catalogued claim IDs; explain selected evidence | Tools run on copies of the job's basis: scenarios, swaps, sizing, search; claims issued from stored results with run or two-run delta operands | Plan validated before any dispatch (T-23); G6/G7 on prose with fact bindings |
| Decide between options | Pros and cons per option citing facts; explanation | Verdicts, eligibility (`PolicyContext`), ranking, recommendation or no-fit action (A§9.7, §9.7.1) | G6/G7 with per-option bindings, G8 per option; the renderer inserts decisions and numbers |
| Improve a design (Architect) | Propose up to 5 moves per round from the move library, ≤ 3 rounds, using engine feedback | Declare S, enumerate under the pinned policy, bound, size, evaluate, merge, certify (G9); store a checked proposal only for a certified improvement; the app applies it | Move/parameter validation; locked requirements; G1–G4, G9 |
| Review a design (R1) | Advisory findings with qualitative rationale and fact citations | None (findings never change verdicts) | G1 IDs and move applicability, G6/G7; confidence is never used in ranking |

<a id="task-prompts-and-output-schemas"></a>
### 2.4 Task prompts and output schemas

| Task | Model profile | Context supplied (and nothing else) | Output schema | Gates after the call |
|---|---|---|---|---|
| `extract` | fast (haiku) | Requirement text as delimited data; parsed quantity spans with input IDs; capability vocabulary; domain list | `RequirementSpec` | G0 (span reconciliation) |
| `topology` | design (sonnet) | Confirmed capabilities and traits; MUST/MUST NOT rules; retrieved pattern cards (IDs, `defaults`, `requiredInputs`) and facts; allowed variants (catalog enums); 1–2 reference systems in DSL as examples; parsed workload | `TopologyProposal` (qualitative settings and edge `patternId`/`batchUnit`/`classMap` only; no sizing, share, retry, limit or price fields) | G1, G2 (+ ≤ 2 repairs), G6/G7 on rationale |
| `advisor_plan` | fast (haiku) | Question as data; intents; tool signatures; current graph DSL; entity IDs; input IDs and presets; the **claim catalog** (≤ 40 `ClaimCatalogEntry`: IDs and subjects, never values); the **concept catalog** (every approved card as a `ConceptCatalogEntry`: ID, kind, title, aliases; about 50 entries, about 2k tokens) | `AdvisorPlan` (an `explainMetric` step may name only a catalogued claim ID; a `getCards` step names 1–3 catalogued card IDs) | Whole-plan validation (intent, tool, argument kind, entity, claim ID, card ID, scope) |
| `advisor_answer`, `draft_explain`, `architect_explain` | explain (sonnet) | Issued claim table (IDs + subjects, never values); retrieved facts with IDs and their bindings; question | `ClaimSet` (`claimIds`, `notes`) | G6, G7 |
| `report` | explain (sonnet) | Options; per-option fact bindings (option × dimension × conditions) and required dimensions (G8 set); issued claim IDs for deltas (two-run operands) and checks | `ClaimSet` (`prosCons`, `notes`, `claimIds`) | G6, G7 (binding per option, dimension and condition), G8 |
| `architect_moves` | design (sonnet) | Diagnosis (gaps, bottlenecks, cost drivers as claim IDs), allowed moves with preconditions, applicable facts, current candidate, last verified outcomes and rejection reasons | `MovePlan` (≤ 5 moves) | Move/parameter validation, locked-requirement check, then engine verification |
| `review` | critic (opus) | Requirement, graph DSL, engine-issued claims, checked facts, gate results, J1–J8; **no** generator rationale or model identity | `ReviewFindings` | G1 (IDs, move applicability), G6/G7 |

Model names in brackets are the Crest gateway profiles; the actual model for each profile comes from `LLM_MODEL_ROUTES` ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)).

**Every prompt file states:** role; hard rules (no numbers, no verdicts, no URLs, cite fact IDs, use only issued IDs); the output schema; untrusted text inside a delimited data block; allowed IDs. Prompts are versioned (`@vN`). A prompt, schema or model change bumps the version, reruns fixture contracts in CI and needs fresh affected live cases before promotion.

<a id="g0-quantity-parser"></a>
### 2.5 G0 quantity parser and span reconciliation

**Parser** (`quality/g0/parse.ts`). It tokenises the requirement and parses typed quantities with spans, each producing a `ParsedSpan` (CONTRACTS §3.7) with `candidateFields` from the surrounding words. Input IDs are assigned as `in-1`, `in-2`, …. Span offsets are UTF-16 code units of the NFC-normalised text, end-exclusive, so the UI highlights exactly what G0 parsed.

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

**Span reconciliation** (`g0/reconcile.ts`): `crossCheckExtraction(text, spec, ctx: { answers, profile, requiredInputs, clarificationId? }): G0Report` (CONTRACTS §8). The model's omissions must not pass silently. The caller passes the server-generated `clr_` ID that a raised clarification carries; G0 is pure and never mints one.

1. **Bind** every `stated[].inputId` the model returned. The ID must exist, its unit must match the field, and the field must be among the span's `candidateFields`.
2. **Every parsed span the model did not bind** is handled by code. A span with exactly one candidate field that the spec leaves unset is bound by code (`by: 'code'`); for example a dropped `10× peaks` becomes `peakMultiplier` 10. Otherwise it becomes an `unbound_quantity` item, with one `use_span` option per candidate field (`field`) when there are several. It is never ignored and never defaulted over.
3. **Conflicts:** two spans bound to one field with different values (two budgets) → a `conflict` item with both spans as options.
4. **Unsupported targets:** a latency span with a percentile (`p99 300ms`) and no mean target → an `unsupported_target` item: "P99 targets are not modelled; the engine checks mean latency (P99 is P1)". The options are `use_value` "use 300 ms as the mean-latency target" and `typed` "enter a mean-latency target". There is no "leave unconstrained": the engine needs a numeric `maxLatencyMs`. It is never recorded silently as a mean target.
5. **Missing required inputs:** a required pattern input or a core workload field with no domain default → `missing_required`.
6. **Defaults last.** Only after steps 1–5 are domain-profile defaults (workload **and** constraints, for example flash sale `maxLatencyMs` 300 from B.3) applied as "Assumed", each with origin `profile_default`, and only to fields still unset. They are listed in `G0Report.assumed`. A peak is the exception: without one in the text there is none, and the profile only fills in what a named peak leaves out (D-14). A value fixed by an answer has origin `user` and is never overwritten.
7. **Answers** (`ClarificationAnswers`, CONTRACTS §3.7). A new draft with answers re-runs steps 1–6 on the same text (`textHash` must match) and binds every answered item through its chosen option before any default.

`status: 'needs_confirmation'` whenever `clarification` has items.

**Edge cases.** "10× peaks" never becomes 10,000 RPS (FM13). Text over 2,000 code points is rejected before dispatch (`E_TEXT_LIMIT`). Injected instructions inside the requirement are data.

<a id="graph-dsl"></a>
### 2.6 Graph DSL

`ai/pipelines/src/context/dsl.ts` prints an `ArchitectureDoc` in the Appendix B DSL (`N id family.variant key=value`, `E a->b sync|async r|w|rw …`, `W …`, `C …`) with stable ordering, and parses it back. It is used for reference systems and few-shot examples.

- `tier=<TierId>` maps to the node's `tier` field (chart IDs such as `tier=sql.small`, A§5.15); every other `key=value` goes to `config`.
- **Edge IDs.** `a->b` is DSL **syntax** only. A parsed edge's ID always comes from `edgeId(a, b, taken)` (CONTRACTS §2–§3.1): `client->lb` becomes `client__lb`, and a second edge between the same pair gets `_2`. The printer never writes edge IDs.
- **Edge rules.** The parser checks each edge with `resolveEdgeRule` (catalog) and reports `E_EDGE_PAIR` with the DSL line number.

<a id="proposal-mapping"></a>
### 2.7 Proposal mapping, repair and layout

**Mapping** (`proposal/map.ts`): `mapProposal(proposal, workload, constraints, catalog, knowledge) → ArchitectureDoc`.

1. **Nodes.** IDs sanitised, labels ≤ 60 code points, defaults from the catalog, no sizing fields from the model.
2. **Edges.** IDs from `edgeId()`. Each edge's `batchUnit` and `classMap` are taken as given (enums), but every **number** comes from code:
   - routing shares, call counts, retries and provider limits come from the named pattern's typed presets (`defaults.edges` and `defaults.sinks`, CONTRACTS §3.6). A constant becomes the doc value with input origin `assumed`. An `{ input }` value is bound to a typed input that G0 resolved: `recordsPerFile`, `rateLimitRps` or `sendRatePerSec`, with its `subject` for a per-sink limit. Timeouts and circuit breakers come from `defaults.policies`;
   - `ClassMapPreset` expands in code: `w_to_r` → writes become reads, as on B.5's stream → reader edges; `w_to_rw` and `rw_to_w` likewise.
3. **Missing or unknown inputs.** A required input with no value becomes a `missing_required` clarification item, never a model-invented number. An edge naming a pattern that was not retrieved for this call is a G1 error.
4. **Rationale.** `factIds` must be from the facts supplied to this call.

**Repair.** On G1/G2 errors, send a repair request containing only error codes, field paths, node/edge IDs and the allowed values (A§10.12), never the full previous answer.

- At most two validation repairs per job across all stages, each a separately reserved paid attempt.
- On exhaustion a draft may fall back to a **compatible, labelled** reference template (same domain or overlapping traits). It is revalidated like any graph and becomes the job's **proposal**, with origin `reference_template`.
- Other pipelines execute nothing and report `Degraded`.

**Layout** (`layout/elk.ts`). elkjs layered layout with fixed options (direction RIGHT, fixed spacing, node order by ID), so the same graph always gets the same coordinates.

**Checked proposal** (`proposal/propose.ts`). Builds a `ReadyToApply`: the doc, `versionOrigin`, the `inputOrigins` of every value, the base version, the destination head, the baseline run (Architect results), the diff summary, and `proposedRequirement` for drafts.

- It is stored once with `deps.store.saveProposal({ …readyToApply, checks, checkRunId, policy })` (CONTRACTS `ProposalRecord`): the stored run its checks used and the policy they ran under (`draftPolicy` for drafts, `job.policy` for Architect results). The store computes the digest.
- It then emits `partial_result { kind: 'proposal', ref: proposalId }`.
- Apply copies the origins to the version, so an assumed 2 KB stays distinct from a confirmed 2 KB.
- The pipeline **never** creates a graph version. Only `POST /api/jobs/:id/apply` does, once, for a proposal in state `checked` (A§7.6, CONTRACTS §5.8). Apply is allowed as soon as the proposal is checked, while the job still explains or reviews.

<a id="claims-and-renderer"></a>
### 2.8 Claims, bindings, renderer, G6 and G7

- **Claim issuance** (`claims/issue.ts`, A§2.6). `IssuedClaim`s are built from pinned runs and stored comparisons, with opaque IDs bound to subject, metric, option, regime, unit and comparator. Every claim has exactly one `ClaimOperand` (CONTRACTS §3.7):
  - `{kind: 'run', runId, pointer}` for a value of one run;
  - `{kind: 'delta', scenarioSetId, deltaId, from, to}` for a stored comparison delta, carrying **both** runs and pointers.

  The model sees IDs and subjects, never values.
- **Planner claim catalog** (`claims/catalog.ts`). The `advisor_plan` call receives ≤ 40 `ClaimCatalogEntry`s for the pinned run, in this order: subjects named in the question, then bottlenecks and failed checks, then the remaining entries by ID. An `explainMetric` step naming any other ID is invalid before dispatch.
- **Fact bindings** (`claims/bindings.ts`). For each option, match its actual variants and deployment/capacity modes against each retrieved fact's `variants` and `conditions`, producing `FactBinding`s per option × dimension × conditions. Note-level facts bind with `optionId: null`.
- **Renderer** (`claims/render.ts`) produces `RenderedAnswer` segments.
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
  - A claim placed against a delta's direction (a "saving" whose code-computed delta is an increase) is withheld.
  - Unsupported claims are withheld, never re-sourced.

<a id="draft-pipeline"></a>
### 2.9 Draft pipeline (A§10.5 stages A–K)

`pipelines/draft.ts` implements `runDraft(job: JobContext, deps)`:

- **(A)** Parse and `extract`.
- **(B) G0 reconciliation.** When the clarification has items, the job ends `succeeded` with `result: { type: 'clarification', id: clarificationId, clarification }`. The UI shows the typed form, and the user's answers start a new draft job with `answers: ClarificationAnswers`, bound to that clarification ID, this job and the text hash. It re-runs G0 with them bound. No graph is produced from an unresolved conflict or an unsupported target.
- **(C)** Traits and profile defaults, in code. Build this draft's policy with `proposedPolicy(job.policy, extraction)` (CONTRACTS §3.5): the confirmed rules stay unchanged and the extracted ones are added; a contradiction is a G0 `conflict` item, not an override.
- **(D)** Retrieve mandatory facts by capabilities and candidate patterns, even with an empty canvas.
- **(E)** `topology`.
- **(F)** G1/G2 with repairs, or the template.
- **(F2) Traffic shares** ([AIA-10](#aia-10)). `withTrafficShares` (`core/knowledge`) gives each side path of the valid graph its assumed share before anything is sized or checked, whether the graph came from the model or from the template.
- **(G) Sizing.** `await deps.optimizer.sizeAll(input, target, draftPolicy)` always returns `asBuilt`, and the draft **always** lands that as-built configuration.
  - If sizing found a feasible design, it is that design.
  - If not (for example B.3 at 11,180 RPS against the 10,000 RPS quota), it is the closest configuration, carrying its **failed checks**. The proposal and the explanation say INFEASIBLE with the limiting figure and offer the structural fix separately (`apigw_to_alb` through the Architect or swap). A draft is never labelled feasible because sizing was attempted.
- **(H)** Repeat G1/G2 on the sized graph, then G3 at 1× and peak, G4 and G5, all under `draftPolicy`.
- **(H2) Cost** ([AIA-11](#aia-11)). A draft that provides everything but is over its budget is made cheaper where code finds nothing lost.
- **(I)** Layout. **Store the checked proposal** with `proposedRequirement` (the G0-checked spec and code-derived traits; the app stores it as an unconfirmed revision on apply, CONTRACTS §5.8, GD-22), the input origin of every value (`user`, `draft`, `assumed`, `profile_default`), **its check run and its effective policy** (`checkRunId` and `policy: draftPolicy`; the store computes `policy_digest`). Emit `partial_result { kind: 'proposal' }`; Apply is now enabled. Only now schedule G10, as an `alternatives` job with this `proposalId`, for eligible, priced inputs: it needs the stored proposal.
- **(J)** `draft_explain` over issued claims (G6/G7).
- **(K)** Enqueue `review` with the `proposalId` stored in step I.

**Explanation failures never affect the graph.** A slow, refused or invalid explanation ends the job `degraded` with the proposal still applicable.

**Events.** The pipeline yields `stage`, `gate` and `partial_result` (proposal); the adapters append `llm_call` and `engine_run` when they store the call and the run; the runner writes `result` and `done` (CONTRACTS §3.8 `PipelineEvent`).

<a id="advisor-pipeline"></a>
### 2.10 Advisor pipeline (A§10.6)

`pipelines/advise.ts`:

- **Metric clicks** never call the LLM; they open the derivation.
- **Binding.** Natural-language questions bind the authorised project, the job's **basis** (version and surge, `JobContext.basis`) and constraints. G0 parses quantities.
- **Planning.** `advisor_plan` receives the claim catalog and the concept catalog (`deps.knowledge.conceptCatalog()`) and returns an intent and ≤ 4 typed operations. The **whole** plan is validated before any dispatch: an invalid intent, tool, argument kind, preset, entity, claim ID, card ID, feature or scope means nothing executes, including a valid prefix.
  - A `getCards` step names 1–3 catalogued card IDs. Code retrieves exactly those cards (`RetrievalRequest.cardIds`) and never searches by the question's words.
  - Synonym mapping is a live measure (B8 question 5), because fixtures cannot test a model's understanding.
- **Execution.** Through `await deps.scenarios.run(…)` and `await deps.engine.run(…)`, the same services as the UI routes, so every claim cites a stored run or comparison. A what-if is one workload transformation bound to the basis, and each alternative forks from that common basis.
- **Evidence boundary.** The model does not execute failure tests or override the existing policy checks, feasibility verdict or ranking. Diagnostic runs stay out of comparison options.
- **Answering.** Explain with issued claims and bound facts (`advisor_answer`). `concept` uses cited card facts only. `out_of_scope` makes no tool or synthesis call.
- **The design itself** ([AIA-12](#aia-12)). `describe_design` is written by code (`claims/describe.ts`) from the saved design: technology, size, count and connections. `review_design` names topics (`security`, `reliability`, `data_safety`, `tenant_isolation`, `operations`); code (`claims/posture.ts`) reports what is in place, what to check (G5 and `store.reviewOf`) and what the design does not show, and the model adds cited notes.
- **Refusals.** `out_of_scope` for a question that names a component or a design topic goes back once (`maybe_in_scope`). A second refusal, or a failed second look, stands. A refusal offers questions the design can answer (`suggestedQuestions`) and is left out of the history.
- **History** is limited to the last 6 relevant messages of the thread.

<a id="draft-and-advisor-screens"></a>
### 2.11 Draft and Advisor screens

**Draft dialog: two entry points.**

- **Inside a project.** The dialog drafts against the current head. It flushes first ([Editor: state and data flow](./04-canvas-editor-and-projects.md#state-and-data-flow) step 6), then submits with `projectId` and `versionId` = head. Applying replaces the graph as one new version, undoable as one step.
- **From the start screen ("Describe it").**
  1. `POST /api/projects {name, sample: null}`, where `name` is the requirement's first line trimmed to 60 code points, else "Untitled architecture". The `201` returns the project and its first version, a blank graph that is usually `invalid`; a draft does not need a valid base (CONTRACTS §5.8).
  2. Navigate to `/p/:projectId`, which opens that version as the head.
  3. Submit the draft job with that `projectId` and `versionId`, the typed text prefilled.
  4. Clarification, proposal and apply follow the normal flow. The applied draft becomes the project's second version, and undo returns to the blank first version.
  5. If the job fails or is cancelled, the blank project stays and can be renamed, reused or ignored; there is no delete in the core release.

**Input.** A requirement box with a 2,000-code-point counter (`E_TEXT_LIMIT` before submit) and example chips (flash sale and the three sample systems). Submit sends `POST /api/jobs {kind: 'draft', idempotencyKey: uuid}`; progress is staged from SSE.

**Clarification.** When the job ends with `result.type === 'clarification'` (its `id` is the clarification ID), `ClarificationForm` renders each item from its typed options (CONTRACTS §3.7):

- conflicts show both highlighted spans as `use_span` choices;
- `unsupported_target` (P99) offers "use 300 ms as the mean-latency target" or "enter a mean-latency target", with no "leave unconstrained" option;
- `unbound_quantity` and `missing_required` offer the listed options or a typed value within the item's range.

Submitting starts a new draft job with `answers: { clarificationId, sourceJobId, textHash, items: [{ itemId, optionIndex, value? }] }` covering every item. No graph is shown before then.

**Proposal.** When `partial_result {kind: 'proposal'}` arrives, fetch `GET /api/jobs/:id` and show the proposal with its checks.

- An infeasible as-built proposal shows its failed checks and the label "As built — does not meet the target", never "feasible".
- A proposal that meets its targets is labelled "Valid and engine-verified", never "best" or "optimal" (A§10.5, §2.10).
- Next to it, offer "Find the lowest cost (Architect)" and "Run review" ([AID-05](./13-ai-decisions-and-approaches.md#aid-05)), and once G10 finishes on this proposal, show its result ("computed on save").
- **Apply** is enabled now, while the explanation still runs (`ApplyFlow`: flush → re-check the pins → `POST /api/jobs/:id/apply {expectedHeadVersionId, requirementRev, clientRev, basis, dirty: false}`).
  - `409 E_HEAD_CHANGED` shows the diff and the requirement change, with "Apply anyway" (`confirmChangedHead: true`; the server re-runs G1–G4).
  - `409 E_UNSAVED_EDITS` asks the user to save first.
  - A changed surge chip or requirement since the job started shows the drift dialog instead of applying.

**After apply.** The new version lands as **one** undo step with a toast "AI draft applied · Undo · View diff". Undo goes through `PUT /api/projects/:id/head` and restores the requirement pointer unless the user edited it later; the server's notice is shown. The applied version keeps the proposal's input origins, so an assumed value still shows its "Assumed" chip.

**Requirements checklist.**

- Editable; every edit calls `setPolicy` + `recheckPolicy` in the worker.
- "Confirm" and every edit call `PUT /api/projects/:id/requirement {expectedRev, spec, traits, confirmed}`; a `409 E_STALE_REQUIREMENT` reloads the current revision [GD-22].
- Trait chips are editable, alongside the "Assumed" chips and the evidence panel.
- The explanation and reviewer findings arrive later and never block Apply.

**Advisor chat.**

- Thread view and a question box (2,000 limit). `POST /api/jobs {kind: 'advise', input: {kind: 'advise', question, basis}}` sends the current basis.
- Render `RenderedAnswer` segments: metric chips → run inspector (a delta opens both runs); citations → card popover. Show "n claims withheld".
- Suggested scenario buttons run in one click; "Open as report".

## 3. Implementation plan

### 3.1 How to work in this module

- **Fixtures first.** Pipelines are built and tested entirely through the fixture transport and in-memory ports; the panels are built against static `RenderedAnswer` and job fixtures. Neither waits for the other.
- **The model never supplies a number.** Any number in a model output schema is a schema error. Numbers come from G0, pattern presets, the sizer and the engine.
- **Prompt changes are versioned.** A prompt, schema or model change bumps the prompt version, reruns the fixture contracts and needs fresh affected live cases before promotion.
- **Never send manual or ad hoc prompts** to the gateway; live calls run only through the evaluation harness on approved hosts.
- AI fixtures live in `ai/fixtures/<task>/<scenarioId>/<attempt>.json`.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Read the requirement** | Quantities are parsed and reconciled; graphs print and parse | [AIA-01](#aia-01), [AIA-02](#aia-02) | The flash-sale fixture resolves 2,000 RPS, 10× and $3,000; every Appendix B system round-trips |
| **2 · Propose a valid graph** | A model proposal becomes a valid, laid-out, stored proposal | [AIA-03](#aia-03), [AIA-04](#aia-04), [AIA-05](#aia-05) | B.5 and B.6 proposals map to the reference edges; layout is stable |
| **3 · Grounded words** | Every number and citation in AI text is inserted and gated by code | [AIA-06](#aia-06) | Bad fixture answers are withheld with a count |
| **4 · Draft and Advisor end to end** | Both pipelines run through the job runner | [AIA-07](#aia-07), [AIA-08](#aia-08) | B.3 gives an INFEASIBLE as-built proposal; the Advisor plan validates whole |
| **5 · Screens** | Users draft, clarify, apply, edit requirements and ask questions | [AIA-09](#aia-09) | The flash-sale and "Why is the database amber?" journeys pass |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [AIA-01](#aia-01) | G0 quantity parser and the extraction task | 1 | AIA-FR-01–03, AIA-FR-22 |
| [AIA-02](#aia-02) | Graph DSL printer and parser | 1 | AIA-FR-04 |
| [AIA-03](#aia-03) | Topology task and proposal mapping | 2 | AIA-FR-05 |
| [AIA-04](#aia-04) | G1/G2 repair loop and template fallback | 2 | AIA-FR-06 |
| [AIA-05](#aia-05) | Deterministic layout and the checked proposal | 2 | AIA-FR-07, AIA-FR-08 |
| [AIA-06](#aia-06) | Issued claims, bindings, renderer, G6 and G7 | 3 | AIA-FR-09–12 |
| [AIA-07](#aia-07) | Draft pipeline end to end | 4 | AIA-FR-13, AIA-FR-14 |
| [AIA-08](#aia-08) | Advisor v1 | 4 | AIA-FR-15, AIA-FR-16 |
| [AIA-09](#aia-09) | Draft dialog, clarification form, requirements checklist and Advisor chat v1 | 5 | AIA-FR-17–21 |
| [AIA-10](#aia-10) | Traffic assumptions of a draft | 5 | AIA-FR-25 |
| [AIA-11](#aia-11) | A draft over its budget is made cheaper | 5 | AIA-FR-26 |
| [AIA-12](#aia-12) | Questions about the design itself | 5 | AIA-FR-27 |

### 3.4 Slices

<a id="aia-01"></a>
#### AIA-01 · G0 quantity parser and the extraction task

*Increment 1 · implements AIA-FR-01–03, AIA-FR-22*

- **Goal.** Every quantity in a requirement is parsed by code and reconciled with the model's extraction, so nothing is lost or invented.
- **Needs.** `core/domain` schemas (`RequirementSpec`, `ParsedSpan`, `Clarification`); the fixture transport ([09 AI gateway and providers](./09-ai-gateway-and-providers.md)); domain profiles ([KNW-01](./10-knowledge-and-policy-checks.md#knw-01), fixture until then).
- **Build.**
  - `quality/g0/parse.ts` and `g0/reconcile.ts` as in [G0 quantity parser and span reconciliation](#g0-quantity-parser).
  - Prompt `extract@v1` with the `RequirementSpec` schema. The model selects capability IDs, domain and input IDs only.
- **Rules.** Defaults are applied last and only to unset fields; an answered value (origin `user`) is never overwritten; G0 never mints a clarification ID.
- **Edge cases.** "10× peaks" never becomes 10,000 RPS; text over 2,000 code points → `E_TEXT_LIMIT` before dispatch; injected instructions are data.
- **Tests.**
  - ≥ 20 phrase fixtures pass.
  - The flash-sale requirement resolves rps 2,000, peak multiplier 10 and budget 3,000, with spans.
  - A fixture where the model omits the `10×` input still yields peak multiplier 10 (`by: 'code'`).
  - "$3,000/month … budget $2,500" yields one `conflict` item.
  - "p99 under 300 ms" alone yields one `unsupported_target` item and no `maxLatencyMs`. Answering it with "use 300 ms as the mean-latency target" yields `maxLatencyMs` 300 with origin `user`, and a profile default never replaces it.
- **Done when.** All tests pass.

<a id="aia-02"></a>
#### AIA-02 · Graph DSL printer and parser

*Increment 1 · implements AIA-FR-04*

- **Goal.** Graphs convert to and from the Appendix B DSL with no loss.
- **Needs.** `edgeId()` (CONTRACTS §2–§3.1); `resolveEdgeRule` from the catalog ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)).
- **Build.** `ai/pipelines/src/context/dsl.ts` as in [Graph DSL](#graph-dsl).
- **Rules.** The printer never writes edge IDs; parsed edge IDs always come from `edgeId()`.
- **Tests.** Round trip on every Appendix B system (doc → DSL → doc with identical canonical JSON); `E_EDGE_PAIR` reports the DSL line number.
- **Done when.** The tests pass and Knowledge can seed reference systems with the parser ([KNW-04](./10-knowledge-and-policy-checks.md#knw-04)).

<a id="aia-03"></a>
#### AIA-03 · Topology task and proposal mapping

*Increment 2 · implements AIA-FR-05*

- **Goal.** The model's qualitative topology becomes a complete document whose numbers all come from code.
- **Needs.** [AIA-01](#aia-01), [AIA-02](#aia-02); retrieved patterns ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)).
- **Build.**
  - Prompt `topology@v1` with the context in [Task prompts and output schemas](#task-prompts-and-output-schemas). The `TopologyProposal` schema uses catalog enums for `type`/`variant` and enum-only `qualitative` settings.
  - `proposal/map.ts` as in [Proposal mapping](#proposal-mapping).
- **Rules.** No sizing, share, retry, limit or price field from the model. A missing required input becomes a `missing_required` clarification. An unretrieved pattern is a G1 error. Rationale `factIds` must be from the facts supplied to this call.
- **Tests.**
  - B.5 (file units and `w_to_r`) and B.6 (`r→w,w→w`) proposals map to docs whose edges equal the reference fixtures.
  - A proposal edge with `batchUnit: 'file'` but no `recordsPerFile` input yields a clarification.
  - B.3 and B.4 proposals get the payment sink's `rateLimitRps` from a typed input or return a `missing_required` clarification, never a model number.
  - Every mapped reference system (B.3–B.6) passes full `validate()` (V1–V11), not only the edge-pair rules.
- **Done when.** All tests pass.

<a id="aia-04"></a>
#### AIA-04 · G1/G2 repair loop and template fallback

*Increment 2 · implements AIA-FR-06*

- **Goal.** Invalid proposals are repaired cheaply, and a draft always ends with a valid graph.
- **Needs.** [AIA-03](#aia-03); engine validation (G1/G2, [03 Calculation engine](./03-calculation-engine.md)); reference systems ([KNW-04](./10-knowledge-and-policy-checks.md#knw-04)).
- **Build.** The repair request and fallback as in [Proposal mapping, repair and layout](#proposal-mapping), in `pipelines/` and `templates/`.
- **Rules.** At most two repairs per job across all stages, each separately reserved. The repair request carries only error codes, field paths, IDs and allowed values. The template is compatible (same domain or overlapping traits), labelled and revalidated, with origin `reference_template`. Other pipelines report `Degraded` and execute nothing.
- **Tests.** A fixture failing G2 twice falls back to a labelled template; a repair request never contains the previous answer; a third repair is never attempted.
- **Done when.** All tests pass.

<a id="aia-05"></a>
#### AIA-05 · Deterministic layout and the checked proposal

*Increment 2 · implements AIA-FR-07, AIA-FR-08*

- **Goal.** A draft has stable coordinates and is stored once as a checked proposal the user can apply.
- **Needs.** [AIA-03](#aia-03); the proposal store (`deps.store.saveProposal`, [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)).
- **Build.** `layout/elk.ts` and `proposal/propose.ts` as in [Proposal mapping, repair and layout](#proposal-mapping).
- **Rules.** The pipeline never creates a version; only `POST /api/jobs/:id/apply` does, once, for a `checked` proposal. Apply copies input origins to the version.
- **Tests.** Two calls on the same doc produce identical coordinates; the stored proposal carries `checkRunId` and `policy`; an assumed 2 KB and a confirmed 2 KB keep different origins after apply.
- **Done when.** All tests pass.

<a id="aia-06"></a>
#### AIA-06 · Issued claims, bindings, renderer, G6 and G7

*Increment 3 · implements AIA-FR-09–12*

- **Goal.** Every number, direction word, price and citation in AI text is inserted or checked by code.
- **Needs.** Stored runs and comparisons ([03 Calculation engine](./03-calculation-engine.md), [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md); fixtures until then); retrieved facts.
- **Build.** `claims/issue.ts`, `catalog.ts`, `bindings.ts`, `render.ts`, `words.ts`; `quality/g6` and `quality/g7`, as in [Claims, bindings, renderer, G6 and G7](#claims-and-renderer).
- **Rules.** Unsupported claims are withheld, never re-sourced. Direction words come from signed deltas.
- **Tests.**
  - Fixture answers containing "about $900/month", "twice as fast", a URL or an unissued claim ID are withheld, with a count.
  - **Wrong-mode fact:** a DynamoDB on-demand fact cited as a pro of a provisioned-capacity option is withheld.
  - **Reversed delta:** a `delta` claim cited as a saving when `to > from` is withheld.
  - A valid answer renders with links to the pinned run, and a saving renders links to both original values.
- **Done when.** All tests pass.

<a id="aia-07"></a>
#### AIA-07 · Draft pipeline end to end

*Increment 4 · implements AIA-FR-13, AIA-FR-14*

- **Goal.** One requirement produces one checked, engine-verified proposal, or a clarification.
- **Needs.** [AIA-01](#aia-01)–[AIA-06](#aia-06); the job runner and ports ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)); the sizer ([SCN-01](./12-scenarios-and-optimisation.md#scn-01), stub until then); `proposedPolicy`, G4, G5 ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)).
- **Build.** `pipelines/draft.ts` as in [Draft pipeline](#draft-pipeline).
- **Rules.** The draft always lands the as-built configuration and is never labelled feasible because sizing was attempted. G10 is scheduled only after the proposal is stored. Explanation failures end the job `degraded`, never affect the graph.
- **Tests.**
  - Slow, refused and invalid `draft_explain` → exactly one applicable proposal and one version after apply, never two and never an unverified graph.
  - B.3 → an INFEASIBLE as-built proposal with gateway-throughput failures.
  - A two-budget requirement → a clarification result and no proposal.
- **Done when.** All tests pass.

<a id="aia-08"></a>
#### AIA-08 · Advisor v1

*Increment 4 · implements AIA-FR-15, AIA-FR-16*

- **Goal.** Questions are answered by a validated read-only plan whose evidence is stored runs and bound facts.
- **Needs.** [AIA-06](#aia-06); scenario and engine services; `conceptCatalog` ([KNW-01](./10-knowledge-and-policy-checks.md#knw-01)).
- **Build.** `pipelines/advise.ts` and `context/history.ts` as in [Advisor pipeline](#advisor-pipeline).
- **Rules.** Validate the whole plan before any dispatch. `getCards` retrieves exactly the named cards. The model never runs failure tests or overrides checks, verdicts or ranking. `out_of_scope` makes no tool or synthesis call.
- **Tests.**
  - A catalogued card ID retrieves that card's approved facts and nothing else.
  - An unknown card ID, or a fourth ID, rejects the plan.
  - The concept catalog lists every approved card once.
  - A plan with a valid first step and an invalid second step executes nothing.
  - A metric click makes no LLM call.
- **Done when.** All tests pass.

<a id="aia-09"></a>
#### AIA-09 · Draft dialog, clarification form, requirements checklist and Advisor chat v1

*Increment 5 · implements AIA-FR-17–21*

- **Goal.** Users can describe a system, answer clarifications, review and apply a draft, edit requirements and ask the Advisor.
- **Needs.** [AIA-07](#aia-07), [AIA-08](#aia-08) (or their job fixtures); the editor store and apply rules ([EDT-08](./04-canvas-editor-and-projects.md#edt-08)); the preview worker ([05 Results and explanations](./05-results-and-explanations.md)).
- **Build.** `DraftDialog.tsx`, `ClarificationForm.tsx`, `RequirementsChecklist.tsx`, `AdvisorChat.tsx`, `Rendered.tsx` and `ApplyFlow.ts`, as in [Draft and Advisor screens](#draft-and-advisor-screens).
- **Rules.** Honest labels only ("As built — does not meet the target", "Valid and engine-verified"; never "best" or "optimal"). Apply is one undo step. Plain-text rendering of all user and model text.
- **Tests.**
  - **Flash-sale journey:** stages stream; the proposal appears with Apply enabled before the explanation finishes; it is labelled INFEASIBLE at 11,180 RPS against the 10,000 RPS quota; Apply creates exactly one `ai_draft` version as one undo step; the explanation renders with linked numbers; the job shows `origin: fixture`.
  - **Advisor journey:** "Why is the database amber?" (fixture plan `explain_metric` naming a catalogued claim) returns an answer whose number chip opens the same derivation.
  - A fixture with a slow, refused or invalid explanation still applies exactly one version.
  - The two-budget fixture shows the clarification form.
  - **Apply guards:** changing only the surge chip after starting an Architect job, or only the requirement, shows the drift dialog instead of applying; typing during the apply call keeps the typed edits pending on top of the applied version.
  - Apply a draft, reload, export and re-import: an assumed 2 KB and a confirmed 2 KB keep different origins.
- **Done when.** All tests pass.

<a id="aia-10"></a>
#### AIA-10 · Traffic assumptions of a draft

*Increment 5 · implements AIA-FR-25*

- **Goal.** A draft no longer pays for a payment, an approval or a search on every request, and the user sees and controls each assumption.
- **Needs.** [AIA-07](#aia-07), [AIA-09](#aia-09); the engine's `share` on a connection (A§8.4), which exists.
- **Build.** `core/knowledge/src/traffic-shares.ts` (the values, `sidePaths`, `withTrafficShares`), its use in `src/pipelines/topology.ts`, the list and connection field in `features/editor/inspector/TrafficShares.tsx`, and `features/ai/Outdated.tsx`.
- **Rules.**
  - Code finds the side paths it can tell from the components and connections, never from labels. For the others the model names what the connection is for (`traffic` in `TopologyProposal`), never a figure. A share is set once, on the first connection of the side path.
  - A name is ignored on a database, on the only way the work has, and behind a path that was already reduced, so a wrong one cannot hide load.
  - An outside API that a service waits for and that is labelled `every_request` gets every read and write (only the reads when it is drawn for reads), so the engine does not divide the reads between it and a cache. A payment never does: it follows an order.
  - A record of every request is 1 KB (`RECORD_KB`) on every connection that carries only records, when the requests are larger and the work itself goes another way. A service that would also write each request to the store of its records only reads there, once a request.
  - Without a name, the reads a service waits for from an outside API are all sent there too (`some`: 5%), when it has another connection that carries reads. Several payment providers of one service divide its payments equally.
  - `on_failure` is 0.1% of the work, `every_request` is all of it with the reads, and `some` is the table's value for that kind of path, else 5%.
  - A connection that is the only way for the requests keeps all of them; what follows it is looked at instead. A database's change feed is followed too, because it carries every write.
  - A side path counts only when the requirement asks for it (payments, approvals and uploads need their capability). A share the draft already has is kept.
  - In a flash sale every write stays an order (reference design B.3). A data pipeline has no shares.
  - In a SaaS without a checkout, 1% of writes change a subscription and reach the payment provider; the schedule keeps all of its billing work, and emails are left alone. In every system, a service that turns its requests into events (`rw_to_w`) records all of them.
  - Only AI drafts get them: samples, hand-drawn and saved designs do not change.
  - The origin is `assumed`, and `user` once the person changes or confirms it. A change updates the figures in the browser and never calls a model.
- **Tests.** The side paths of a shop, a booking system, a pipeline and a topic; the values by type of system; the payment provider of the booking draft receives 5% of writes; an origin stays with its connection when others are deleted; a changed value moves load and cost; an older answer is marked and nothing is sent. Journey: `tests/e2e/assistant.spec.ts`.
- **Done when.** All tests pass. The values also need the team's review ([proposal](../TRAFFIC-SHARES-PROPOSAL.md)).

<a id="aia-11"></a>
#### AIA-11 · A draft over its budget is made cheaper

*Increment 5 · implements AIA-FR-26*

- **Goal.** A draft over its budget is not left at that. A right design matters more than a cheap one, so nothing it provides may be lost.
- **Needs.** [AIA-07](#aia-07), [AIA-10](#aia-10), the reviewed moves of [module 12](./12-scenarios-and-optimisation.md).
- **Build.** `core/optimizer/src/savings.ts` (the changes), `ai/pipelines/src/pipelines/cheaper.ts` (the rules), called from `draft.ts` between checking and storing.
- **Code's own changes (on).** No model call. Each step sizes every change below, tries the cheapest results first and keeps one; at most four steps.
  - An API gateway nobody needs replaced by a load balancer, or a REST API as an HTTP API.
  - A service on Lambda, a VM on Graviton, a cache in front of a database.
  - Booked DynamoDB capacity, only without a peak or with a slow one (at most 3× for at least an hour): it follows a sharper one too late.
  - A DynamoDB table on PostgreSQL in two zones, only when nothing listens to its changes and no function calls it.
  - Left to a person: a queue in front of a write, and a relational database as a key-value one.
- **Another structure from the model (off).** One more `topology` call with the design, its costliest parts and what must stay. In its one live run the model repeated its design. Setting the draft's `llmCalls` in `backend/src/modules/jobs/kinds.ts` to 4 turns it on.
- **Rules for both.** A cheaper design is used only when all of this holds: every covered feature is still covered; no rule is newly broken; every kind of component is still there, except a CDN, cache, API gateway, DNS or load balancer; no provider, schedule or workflow is fewer; at least 90% of the work still reaches each provider, search index and bucket; no speed or capacity target is newly missed; no new serious finding; and the engine's price is lower (1% a step, 5% for another structure). Otherwise the design stays exactly as it was. The summary says what happened.
- **Turning it off.** Remove the `savedDesign` call in `draft.ts`.
- **Tests.** `ai/pipelines/test/cheaper.test.ts`: 13 cheaper designs that lose something are not used, and the conditions of each change.
- **Done when.** All tests pass.

<a id="aia-12"></a>
#### AIA-12 · Questions about the design itself

*Increment 5 · implements AIA-FR-27*

- **Goal.** "What database is used?" and "Is this secure?" get an answer instead of a refusal.
- **Build.** The two intents, their plan checks, `describe.ts`, `posture.ts`, `PipelineStore.reviewOf`, the second look at a refusal, and the suggested questions and actions in the chat.
- **Tests.** `ai/pipelines/test/advise.test.ts` (AIA-12), the server journey in `backend/src/modules/jobs/ai-pipelines.test.ts`, `tests/e2e/assistant.spec.ts`, and 20 everyday questions (`E-1` to `E-20` in `tools/eval/ai/cases.json`) for a live run.
- **Done when.** All tests pass, and a live run picks an acceptable intent for the everyday questions.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** AIA-01 to AIA-12. `draft` and `advise` jobs run on the server through `POST /api/jobs`, and the editor's Assistant panel uses them. The draft was run live (items 29 to 36); the Advisor was asked the six B8 questions live (items 44 and 45).

- **Contracts** (`core/domain/src/schemas/ai.ts`, `claims.ts`): `ParsedSpan`, `ClarificationOption`, `Clarification`, `G0Report`, `ClaimOperand`, `IssuedClaim`, `ClaimCatalogEntry`, `FactBinding`, `GroundingContext`, `GroundingReport`, the `clr_` ID prefix, a typed `JobResult.clarification`, and their fixtures.
- **AIA-01**: `core/quality/src/g0/parse.ts` and `reconcile.ts` (`crossCheckExtraction`, `checkAnswers`), `ai/pipelines/prompts/extract@v1.md`, the prompt loader (`src/prompts.ts`) and the extraction context (`src/context/extract.ts`).
- **AIA-02**: `ai/pipelines/src/context/dsl.ts` (`printDsl`, `parseDsl`).
- **AIA-03**: `ai/pipelines/src/proposal/` (`inputs.ts`: G0's values as a workload with origins; `match.ts`: pattern edges and roles; `map.ts`), the `topology@v1` prompt and its context (`src/context/topology.ts`).
- **AIA-04**: `src/pipelines/repair.ts` (`ask`, `RepairBudget`), `src/pipelines/topology.ts` (`draftTopology`: stages E and F) and `src/templates/reference.ts`.
- **AIA-05**: `src/layout/elk.ts` and `src/proposal/propose.ts`.
- **AIA-07**: `ai/pipelines/src/pipelines/draft.ts` (stages A–K) and `grounded.ts` (an explanation with G6, G7 and repairs, shared with the report), the `draft_explain@v1` prompt, and on the server the registration (`backend/src/main.ts`), the answers of a clarification (`modules/jobs/submit.ts`), the cheaper-design job (`modules/jobs/follow-ups.ts`) and the prompt digest in `bundles.manifest.json`. End-to-end test: `backend/src/modules/jobs/ai-pipelines.test.ts`.
- **AIA-08**: `ai/pipelines/src/pipelines/advise.ts` and `plan.ts` (the whole-plan check), `src/context/advise.ts` and `history.ts`, the prompts `advisor_plan@v1` and `advisor_answer@v1`, and on the server the pinned baseline (`modules/jobs/submit.ts`) and the thread history (`runner.ts`).
- **AIA-09**: `frontend/src/features/ai/` (the Assistant panel with the tabs Ask, Draft a design and Requirements), "Describe it" on the start screen (`features/projects/DescribeDialog.tsx`) and the editor's side of it (`features/editor/EditorAssistant.tsx`). Journeys: `tests/e2e/assistant.spec.ts`.
- **AIA-10**: `core/knowledge/src/traffic-shares.ts`, `frontend/src/features/editor/inspector/TrafficShares.tsx` and `frontend/src/features/ai/Outdated.tsx`.
- **AIA-06**: `ai/pipelines/src/claims/` (issue, catalog, bindings, words, render) and `ground()` with G6 and G7 (`core/quality/src/ground.ts`, `g6/`, `g7/`).
- **AI effort level** (D-48, 2026-12-25): an accessible selector in the Assistant header applies to every tab; options above `ai.maxEffort` or outside `meta.aiEfforts` are disabled with a reason, and Medium is marked Recommended. The store seeds from the workspace setting `ai.effort` (else `medium`), and every draft and advise submission sends `effort` in `input`; a clarification's resubmission keeps the captured level.

**Deviations and decisions**

1. `G0Report` gained `assumed`, `resolved[].origin`, `resolved[].subject` and a nullable `resolved[].span`; `ParsedSpan` gained `percentile` and `use_span` an optional `field`. §2.5 already required all of them.
2. A quantity whose words match no input ("hold each seat for 10 minutes") is explicitly rejected in the report, not asked about: a question with no useful answer would block every such draft.
3. Values read from the requirement text have origin `draft`; only answers have origin `user`.
4. Traffic given for the peak itself ("peaks at 20,000 RPS") becomes a peak multiplier once the normal traffic is known; without it, code asks.
5. A month counts as 4 weeks and 30 days, because V8 needs whole peaks per month.
6. Clarification item IDs name the question (`conflict:budgetUsd`), so an answer can never land on another one. Answers belong to one clarification: if a second round raises new questions, the first round's answers must be sent again with it (AIA-07 decides how).
7. Input IDs are `in-1`, `in-2`, …; the older fixtures used `q1` and were renamed.
8. The DSL prints every setting, so a design round-trips; the document's ID, name, settings, groups and layout come from the caller.
9. G6 also withholds direction words about a metric ("cheaper", "lower latency") when they agree with the delta, because the renderer writes them (A§2.6). When they contradict it, the code is `reversed_direction`.
10. `ground()` fills `g8` with which sides of the trade-off each option has; the consequences are AID-01's.
11. The prompt files are read from a directory the caller names. The build copies them to `dist/prompts`.
12. The mapped B.3–B.6 edges equal the reference ones in ID, ends, mode, class, batch unit and class map. The references also set shares, weights and one payload that no reviewed pattern card presets (for example B.5's poison share); a draft leaves those at the engine's defaults rather than inventing them.
13. No pattern card presets `rateLimitRps`, so the mapper asks for it on every provider whose catalog entry requires it. Whose limit it is follows from the component: `external.payment` is `payments.checkout` or `billing.subscriptions`, `external.api` is `integration.third_party` or `integration.webhooks`, whichever is confirmed first. Two providers with the same subject share one value.
14. A pattern edge is matched by the roles of its ends and its mode; component type, then class map and class, separate edges whose roles are equal. With no match or several, the label is ignored (item 30).
15. Mapping returns the missing inputs as `requiredInputs`; running G0 again with them raises the clarification, so there is one place that asks.
16. **Open:** G0 has no input for batch size, window or runs, so a draft from B.5's text has file edges but no batch workload. Adding them needs a contract change.
17. A repair's round number is part of its `contextHash`; otherwise the same error twice would be answered from the cache with the same wrong graph. A refusal or a cut-off answer is never repaired.
18. A reference template uses the user's workload and targets. Settings its notation has and the catalog does not (`autoscaling`, `prewarm`, `excessMode`) are dropped, its own numbers are `assumed`, and a provider limit nobody gave is asked for.
19. The rationale texts of a topology are checked for their IDs but not stored or shown, so G6 does not run on them yet.
20. `elkjs` is the version the editor already uses. The layout repeats the editor's Tidy options, because `ai` cannot import `frontend`.
21. **Evidence for every component.** Retrieval follows rules and patterns, so a draft call got no fact about clients, load balancers or workers although each component must cite one. Every variant's first two facts are now always supplied (`withComponentFacts`). The topology prompt is about 9,000 to 15,000 tokens (four characters a token).
22. **MUST rules do not depend on the model.** The policies and provider limits of the patterns behind the MUST rules are applied to every matching edge, cited or not. A pattern's traffic figures still need the model to name it.
23. A pattern with a provider limit makes the draft ask for it, so email needs a send rate; the catalog's default quota would otherwise throttle every design with notifications.
24. The clarification ID is the job's own (`job_…` → `clr_…`): a draft raises at most one, and a retry raises the same one. Answers to a second question carry the earlier ones, and `checkAnswers` runs at submission (`422`). This replaces the plan in item 6.
25. A draft's result is a report (`result.type: 'report'`) with code's verdict first, then the explanation; its `scenarioSetId` is `none`. The proposal is on the job. `partial_result` announces the proposal, then the claims.
26. The cheaper-design search (G10) is inserted in the transaction that stores the proposal. The review (stage K) is not queued until AID-03 registers its pipeline.
27. **Open:** a contradiction between a confirmed and an extracted rule is not raised as a G0 conflict; retrieval drops the excluded pattern.
28. **Open, needs reviewed values:** no pattern card presets the share of traffic a side call takes, so sign-in, search, payments and dead-letter queues get every request in a draft. On B.6 that puts Cognito at 1,250% of its quota. Appendix B has shares for its own systems; adding them to the cards needs an author and a second reviewer (module 10).
29. **Draft limits raised (errata 2026-12-25).** Measured with the `openai` preset on 2026-12-24: with a 2,000-token `topology` cap, four of five sample drafts were cut off. With 4,000, answers for 13 to 20 components took 1,700 to 3,400 tokens and 20 to 40 seconds. The cap is now 4,000 and a draft attempt may take 120 s. A larger draft does not meet the 20 s median target.
30. **Changes from that live run.** The topology prompt gets the requirement's summary and the phrases no capability covers (§2.4 did not list them, and a requirement without capabilities came back empty). A design without a service or without a store or buffer is a G1 error. A `patternId` that fits no single edge is ignored instead of refused (CONTRACTS §3.6, errata 2026-12-24): in the second run it caused the first repair of all three drafts that got that far. Long labels are trimmed. A repair of a malformed answer names the paths. `batchUnit` counts only in a design with a batch source.
31. **Live result with the final prompts (2026-12-25):** the booking marketplace completed without a repair: 17 components, one round of questions, about 41 s and $0.066. It misses its budget ($6,204 against $4,000) and meets the throughput and latency targets. Two things are wrong with the design: listing approvals have no workflow (G4 reports it), and no booking reaches the payment and hotel providers (only the scheduled job feeds their queue), so their load and cost are understated and no check reported it (item 32 does). The other samples were not rerun with these prompts.
32. **Must-haves are repaired, not only listed (2026-12-25).** Every valid answer is sized and checked at once. A must-have gap, a broken MUST rule (not TR-10, which is about size) or a needed provider with almost no customer traffic goes back to the model within the same two repairs. The valid answer with the fewest gaps is kept, so a failed repair never costs the design. The same gaps twice, or too little time left in the attempt, end the repairs.
33. **Idle providers.** `proposal/traffic.ts` compares each provider a must-have needs with the customers' writes in the engine's result. Below 1% (a team assumption) G3 warns and the verdict says that load and cost may be higher. Providers that a schedule may drive alone (reminder emails, batch imports) are left out.
34. **Open:** the model cannot say that a customer waits for the payment (`requires_sync_confirmation` is only set in the checklist), so a draft with a synchronous payment is always asked to queue it.
35. **Live run of the repairs (2026-12-25, `openai` preset, one run each, $0.40 in all).** Booking, flash sale, data pipeline and SaaS all completed inside the 120 s attempt (30 to 55 s a job, plus one round of questions for three of them) and ended with every must-have covered. Three needed one graph repair: two moved the payment behind a queue, one removed a cycle. None meets its budget, and neither do the reference designs: monthly cost was $71,107 for booking (reference $67,356), $178,000 for the flash sale ($180,379), $41,513 for the pipeline ($19,850) and $26,935 for SaaS ($30,191).
36. **Open, seen in that run and not caught by a check:** the pipeline loads partner files into the warehouse but not into the lake, although the text asks for both; SaaS calls the payment provider on every write; booking starts an approval workflow on every write ($61,722 of its cost). The last two are the missing traffic shares of item 28.
37. **Advisor plans.** The planner sees only what this design supports: the components that can be scaled, the swaps the scenario rules offer, the issued claims and the approved cards. `checkPlan` uses the same lists, so one wrong ID rejects the plan and nothing runs. `simulate` is in the schema but no intent allows it, because the model never runs failure tests.
38. A question's own load replaces the one on screen, and each alternative starts from the saved design at that load. `sizeNode` and `compareScaling` run the same scaling set, once.
39. **A comparison is a decision report.** `compare_options` explains the stored set with the `report` task instead of `advisor_answer` and saves the report; the message carries its text and its ID. Several alternatives are first put into one compare set.
40. `findCheaper` runs the certified search inside the job with 64 evaluations (`kinds.ts`), so a large design may get "stopped early". Code says what the search proved.
41. `JobContext.history` is new: the thread's last six messages, for the planner only, with each figure replaced by `[figure]`. An `advise` job pins its verified version as the baseline; without one, concept questions still work and the others say that a valid design is needed.
42. The model gets the facts of the components that the plan or the question names and of those a search changed, or of the whole design when there are none.
43. `ai.advisor.historyMessages` is a code constant until P-3 is decided.
44. **Live run of the six B8 questions (2026-12-25, `openai` preset, $0.13 in all, 2 to 21 s each).** Every plan was valid and used an acceptable intent. Concept, out-of-scope, metric and replica questions were answered at once. The comparison was cut off at the 1,500-token `report` cap; with a shorter prompt it needed 621. Fixed after it: code states the band and its colour, says why an option cannot fix the problem (from the scenario's own findings), gives one decision when alternatives are judged under a surge, and does not repeat a figure. B8's labels are drafts, and not every mandatory fact was cited (B8-2, B8-3 and B8-4 used others).
45. **Advisor plan cap raised (errata 2026-12-25).** The gateway question was cut off at 300 tokens (A§10.2) and needed 514 when asked again with 600; other plans used 63 to 338. The cap is now 800. A cut-off plan still ends the job without an answer.
46. **One panel.** The draft, the Advisor and the requirements are three tabs of one non-modal side sheet, so the canvas stays usable. The conversation is kept per project and browser, the draft per browser tab.
47. `Job.threadId` is new (CONTRACTS §3.8): a first question has no thread yet, and nothing told the browser which one was made.
48. The proposal's figures are computed by the browser's engine from the stored document (same input, same bits) and link to the check run while its event is known; after a reload they are plain text.
49. **Undo.** The toast moves the head back, which restores the requirement too. ⌘Z also takes the applied design back, as an ordinary edit that keeps the requirement. Typing during the apply call is merged onto the applied version by autosave.
50. A person's edit of a confirmed requirement stays confirmed; edits of a draft's requirement stay unconfirmed until Confirm.
51. "Open as report" shows the decision and the cited pros and cons; the full report view is AID-04.
52. **Not built here:** "View diff" (there is no diff view yet), and "Find the lowest cost" and "Run review" next to a proposal, which come with AID-05. The result of the automatic cheaper-design search appears in **AI runs** only.
53. **Screens with a real model (2026-12-26, `openai` preset, $0.34 in all).** A requirement written for the test (an online course platform) was described, answered, drafted and applied twice, and seven questions were asked. A draft took 21 to 29 s a round and $0.09 to $0.10 with its questions; an answer took 6 to 21 s and $0.01 to $0.05. Fixed after it: code now names the largest cost and the first part to reach its limit (the model had called that limit unknown and left out an email provider that was 85% of the bill), figures are not repeated between the parts of an answer, and labels are asked to be one to four words.
54. **Open:** `findCheaper` stopped early on both 12-component drafts (64 evaluations, item 40). A combined option's label shows the move's ID ("then apigw_to_alb"), which module 12 writes.
55. **Facts for a component without its own card** (after the 52 pattern cards of 2026-12-24). Two pattern facts are given for each, first from patterns a rule or capability points to. By name alone, OpenSearch would have been justified with facts about change data capture.
56. **Traffic shares are the team's estimates, not published figures**, and still need a second person's review. They live in code beside the knowledge bundle, not in a card, because a card's facts need a source and an approval.
57. **Effect on the five saved live drafts (2026-12-25, engine 0.5.0, sized again, no model called).** Booking $72,801 → $6,355 and the course shop $16,192 → $3,730 a month. The flash sale ($178,000) and the pipeline ($41,513) do not change. SaaS $26,935 → $29,917: sign-in no longer takes half of the writes, so the overload there is gone and the other path carries all of them. All five still miss their budgets.
58. **A booking system is a `marketplace` that reserves what outside suppliers offer** (`inventory.reservation` and `integration.third_party`); the extraction has no type of its own for it. Any other marketplace, and an unknown type of system, gets the shop's values, which cost more.
59. **Done in item 77:** shares for webhooks, subscription changes and recovery queues. Sign-in takes a share of the requests its connection carries, so of the writes only when the draft drew it that way.
60. **Out of date.** A draft's explanation is marked when the applied design differs from it (moving a component does not count). An Advisor answer and an Architect result are marked when a newer version is saved, whatever changed. The decision report already said so. Each offers to run again; nothing runs by itself.
61. **Live booking draft with shares (2026-12-25, `openai` preset, $0.07, two rounds, no repair).** Uploads, search, approvals and orders got their booking shares, all marked as assumed. The run showed $6,640 a month, but the confirmation emails and search updates, fed by the bookings table's change stream, carried no load.
62. **Work behind a change feed** (found by that run). The engine now gives it one event for each write (module 03, E11). The share rules follow a feed: what leads to an email is a share of the orders, while a search index behind the same feed keeps every write. The same draft now costs $9,458, with 7.95 emails a second at $2,181 a month; without shares it would cost $197,915. It misses only its budget.
63. **The same requirement through the screens (2026-12-25, `openai` preset, engine 0.5.0, $0.07).** Described, answered, drafted, applied and edited in the built app, with no page errors. The questions came after 37 s; the draft and its explanation were on the canvas 7 s after the answers. The draft cost $6,427 a month, and $6,513 with orders changed from 5% to 10%. The new value survived a reload and the explanation was marked as older.
64. **Open: scheduled work counts as one item a run.** A schedule starts once a minute by default, so reminders cost one email a minute however many bookings there are. The user can raise the schedule's rate; a draft does not.
65. **After D-47 (2026-12-25).** The model still picks a payment provider, an outside API, a schedule, a workflow or email by name, because the requirement and the pattern cards use those words. `proposal/palette.ts` draws the component that stands in for it and sets `standsFor`. A provider's limit, which the user is asked for, becomes the adapter's capacity (Appendix B). A schedule runs once a minute, and each run arrives as work. The email provider's send rate is no longer asked for: an SNS topic has none.
66. **Batch files are back.** The palette has a batch file source and a warehouse again, so the pipeline sample covers its nightly batch (4 of 4 must-haves). A drafted loader counts one message a file: its CPU time for a file of many records is the catalog default, so its size may be too small until the user sets it.
67. **No sign-in share.** D-47 removed Cognito, so there is no component to give it to. Items 57 to 63 were measured before D-47 and with the older palette; item 68 is on the current one.
68. **Live booking draft after D-47 (2026-12-25, `openai` preset, $0.07, two rounds, no repair).** 17 components. The payment provider, hotel API, approval workflow, schedule and email were each drawn with their stand-in, every must-have is covered, and all four booking shares were set. It costs $7,634 a month and misses only its $4,000 budget. The explanation called the schedule a web client, so every prompt now names a component by what it stands for (`nameOf`, `asNamed`); that fix has not been run live.
69. **The model's second look, live (2026-12-25, `openai` preset, $0.20 with the draft, of which $0.05 was this round).** It repeated its design, so nothing was saved, and the round is off.
70. **Code's changes on the two saved live drafts (engine 0.6.0, replayed, no model called).** $7,634 → $6,507 and $6,252 → $5,532 a month, both by booking DynamoDB capacity, every must-have covered, in under a second. Neither reaches $4,000. The flash sale loses the gateway that could not carry its peak, and I1 meets its budget at $729. No live draft has run with this yet.
71. **Outside services get a share too.** In that draft the hotel provider hung off the table's change stream and got every write. A call to an outside service is now a side path of its own; a booking gives it the share of its orders (5%). Other systems keep all of it.
72. **Extraction cap raised to 1,600 tokens (errata 2026-12-25).** One live extraction of the booking text was cut off at 800, which ends the draft; others used 477 to 729.
73. **One paid job for each request.** In development, "Describe it" sent two draft jobs, each with its own review: React's StrictMode runs effects twice, and both runs made a new idempotency key. A job that starts by itself is now claimed in the store before it is sent (`takeAutoSend`, `takeThenOptimise`, `takeSearch`), which also covers an Assistant closed and opened while a search is being sent. A decision report keeps one key an attempt, and opening it again in the same tab finds its newest report.
74. **A load no size carries.** The draft's summary names the components that stay overloaded at every available size, at most three, with their figure (`unfitNote`). On the saved ride-hailing draft the database goes from `sql.small` (480%, 1,440% at the peak) to `sql.large` with two read replicas (60%, 180% at the peak); the peak and the budget are still missed.
75. **Two more savings** (AIA-11). A draft over its budget is also tried without its CDN or a cache (`remove_optional`), and with autoscaling on its services and workers when the workload has a peak (at least two copies, the assumed target of A§8.13). A firewall, DNS and a load balancer are never removed: no figure shows what they protect. On two saved live drafts, sized again with no model called and no policy rules: the URL shortener goes from $6,260 to $1,287 without CloudFront, and the exam portal from $1,379 to $985 with autoscaling; both then meet every target. The Architect does not search these two changes yet.
76. **A step may not undo an earlier one.** Each saving is now held against the current design as well as the first, and a missed target may not be missed by more. Without this, the flash sale lost its CDN after its gateway and its load balancer became the new limit.
77. **What a connection is for** (errata 2026-12-26). Two saved live drafts, with the names a model would give set by hand, sized again with no model called and no policy rules. Ride-hailing: the recovery queue gets 0.9 instead of 900 positions a second, the database goes from 480% to 30%, and the design meets every target at $2,141 a month (it was $2,814 and missed all of them). SaaS: the payment provider goes from 240% to 2.4%, the usage stream gets all 800 requests a second instead of 427, and throughput is met; the budget is still missed ($9,273 against $5,000). **Open:** no live draft has run with the new prompt, so how often a model names a connection, and names it right, is not measured. The values of `on_failure`, `some` and SaaS subscriptions are guesses that need the team's review.
78. **A badly overloaded design goes back to the model** (2026-12-26). When a sized design still puts 150% or more on a component, that is sent back once within the job's two repairs, with the component, what feeds it and what to look for, never a figure. Must-haves come first and then the highest load, so a second answer is used only when it is better, and the first design is never lost. The same problem is not paid for a third time. Below 150%, sizes, savings and a cheaper gateway usually settle it. The 150% is a team assumption. **Open:** two drafts of one text can still differ, and no live draft has shown how often the second answer is better; each such draft pays for one more `topology` call.
79. **Items 74 to 77 were measured before engine 0.7.0.** With the storage of read replicas, the exam portal costs $1,391, and $997 with autoscaling, still within its $1,000.
80. **Calls to outside companies** (errata 2026-12-26). A live ad auction draft asked its three bidders 275 times a second instead of 1,500: they were one component, and half the reads went to a cache instead. The prompt now asks for one component per company and lets `every_request` name an outside service. G0 reads "each bid request sent to a bidder is 10 KB" as `callPayloadKB`, not as a second payload. Checked with fixtures and by setting the labels by hand on the saved draft; One live draft (2026-12-26, OpenAI, medium effort) labelled the calls and their 10 KB by itself and cost $4,854 instead of $1,431, but drew two of the three bidders; item 81 is the answer to that.
81. **Code counts the outside companies** (2026-12-26). `missingCompanies` (`core/quality`) reads how many a requirement names ("three outside bidders", "two payment providers") and compares it with the components that stand for them, payment providers and other companies apart. A design with fewer goes back to the model once, within the job's two repairs, with the user's words. If the next answer is still short, G4 warns and the draft says that its load and cost are too low. Only plain statements from two to ten count: a number written another way is not noticed. The first live draft with it (2026-12-26) still ended with two bidders and the warning, for two reasons in our code. The design prompt gets the summary, which leaves every number out, so the model was never told "three"; the words now go to it in `alsoAskedFor`. And the repair did draw three, but was refused because it also drew the writes going to a cache-aside cache; the mapper now makes such a connection read-only when the service sends its writes somewhere else too. Both stored answers, replayed without a model call, now give three bidders.
82. **Records collected into files** (errata 2026-12-26). The model may say that a worker stores `many_per_file` (log lines, events, readings) or `one_per_file` (photos, documents, exports). Code sets `itemsPerFile` to 100, marked as assumed, only for the first, only into object storage and only for something that takes its work from a queue or stream. The 100 is a proposed value for the team's review.
83. **Connections without a name** (errata 2026-12-26). A live flight booking draft (five airlines, two payment providers) drew all seven and named none of the five searches, so each airline got a sixth of them. With the two defaults, the same stored answer gives 180 searches to each airline, 3 payments in all instead of 6, and $2,083 instead of $783; the ad server's answer costs $6,463 with or without its names. A second live draft, with the clearer prompt, named the searches itself. A booking still goes to every airline instead of the chosen one: the components cannot tell "book with one" from "tell all".
84. **The SaaS draft, corrected** (errata 2026-12-26). The stored answer of a live draft, replayed: $7,453 instead of $12,468. Records of 1 KB counted once take the usage table from $3,582 to $599, and the savings put the main service on two servers ($144) instead of functions ($2,165). The REST gateway ($5,657) stays: the requirement asks for limits per customer, which only its usage plans give, so $5,000 is out of reach for this structure. Of 24 stored drafts, only the three SaaS ones change.
85. **Reading everyday wording** (errata 2026-12-26). `parseQuantities` reads peaks without the word (triples, doubles, jumps to 4x), lengths of time in words, an interval only right after "every", request rates with words in between, and deadlines of background work. `statedShares` reads the percentages of side paths; `withTrafficShares` puts one on the connection with the most words in common (its purpose, what it reaches and what follows) and leaves it unused when none fits. Traffic a text does not give is a question (three of the four examples now ask one more). The summary names assumed values and unused figures. 25 stored drafts, replayed, give the same designs, loads and costs. Not read yet: numbers in words above ten without a unit ("five thousand requests"), and "several" or "a dozen".
86. **A draft names what is slow** (2026-12-26). When the latency target is missed after sizing, the summary says which component on the slowest path takes the time and that more capacity does not reach the target. Found by a live draft in everyday words: all of its figures were read and used, but the model drew an outside payment provider for a system that decides on payments itself. Item 87 deals with that provider.
87. **No invented payment provider** (2026-12-26). `decidesPayments` recognises a text whose system approves, scores or settles payments itself and names nobody outside. Such a text loses the extracted `payments.checkout`, and the model is told that the system decides itself. An answer that still draws a provider goes back once, before the user is asked for its limit; if it comes back, the draft goes on as before and says so. Every other text keeps its provider. The live draft of the original text that followed has none, answers in 37 ms and costs $653.
88. **The past live drafts are a test** (`ai/pipelines/test/past-drafts.test.ts`). It replays the stored answers of 30 live drafts, without a model call, and compares design, traffic, load, speed and cost, with one named check for each defect they led to. Breaking five of the fixes on purpose made it fail each time. A change that is meant to move a result writes the new ones with `UPDATE_PAST_DRAFTS=1`, and says why in its pull request.
89. **File sizes** (errata 2026-12-26). `parseQuantities` reads the size of images, videos and documents as `filePayloadKB`. The mapper puts it on the connections that read object storage and, following the reads back, on those into the CDN, or on the entrance of a design without one. A CDN that also answers pages, and an entrance that also answers other requests, then counts every read as a file: the draft costs more, never less, and **Data per call** corrects it. No stored draft has files, so none changes. A live image gallery (45 KB images) put the size on the CDN by itself.
90. **More words for a deadline** (2026-12-26). A live smart meter draft did not read "checked for faults within 1 minute", fell back to 15 minutes and called an 11-minute backlog fine, although its summary listed the figure as not used. Work that is checked, detected, answered, verified, recorded and the like now has a deadline too; a promise of people ("our support team answers within an hour") has none. The same answer now keeps up at the peak, for $33 a month more.
78. **No assumed peak** (errata 2026-12-26). A requirement that names no peak gets none, whatever its domain, and the summary says that the draft is for steady traffic. The Booking and Data pipeline examples name none, so their drafts lose their 3× and 5× peaks; figures measured before this include them. A peak described without a number ("busy at night") also counts as none.

91. **Questions about the design itself** (AIA-12, errata 2026-12-26). A user asked "Is this architecture secure?" and "what db is used in this?"; both plans were `out_of_scope`, although the second prompt held `db rdbms.postgres`. The answer's model could not have named the database either: it saw labels without technologies, which it now gets.
92. **Settings in a description are text, not figure chips.** They are read from the saved design, not from a run, so there is no derivation to open.
93. **The words that trigger a second look are English** (`ABOUT_A_DESIGN` in `pipelines/advise.ts`), or a component's name. The second look costs one more plan call and one of the job's two repairs.
94. **What no rule checks.** `OPS-01` never fires and no card covers encryption at rest or secrets (module 13 item 25), so operations and those parts of security are always "not shown in the design".
95. **Live run of the 20 everyday questions (2026-12-26, `openai` preset, medium effort, I1, one repeat, $0.15 with the rechecks).** Every plan was valid at the first try and had an acceptable intent, and both unrelated questions were refused. A description took 1 to 2 s and $0.0008, a review 4 to 9 s and $0.005 to $0.011. Reading the answers showed what the score does not, fixed and asked again: a database in one zone was missing from "Could we lose data?"; a design without tenants had a "point to check" about them; a cost question did not name the largest cost; and answers spoke of "the facts". The questions were seen while the prompt was written, and I1 is the smallest sample, so this is not a measure of quality.
96. **Figures reach the part they describe** (errata 2026-12-27, `proposal/figures.ts`). `withFigures` puts each stated response time on the outside service it names (by words, then by order when the rest matches one to one), sets `syncCalls: sequential` when the text says one follows another, puts the work of one item on the workers, and turns a file into its records where a worker writes them one by one. The model is told who the services are and whether somebody waits for them, never a time.
97. **No verdict covers a figure the design does not use** (errata 2026-12-27). `unusedFigures` lists what found no place and `unreadFigures` any larger number no rule reads. The summary names them, the proposal has a G0 warning and the report does not say "meets every target". A load nothing receives, a named service without a component and a service that is queued although somebody waits for it go back to the model once.
98. **Still not read:** a limit on how busy every part may be ("below 70%"); it is listed as not used, and `feasibilityMode` stays the profile's.
99. **A failed check is never left out** (errata 2026-12-27). `ABOUT_TARGETS` recognises a question about the targets in English; its answer opens with `targetsVerdict`, also before a review or a comparison. `renderMissed` lists what any other answer about the design has not stated, before the model's notes. An answer that names a component still starts with that component.
100. **The state of a part** (errata 2026-12-27, `claims/state.ts`). `stateOf` words the band by the feasibility mode, and `behindOf` finds a worker that does not keep up: more arrives than it takes, a load ends late, or messages wait too long after a peak. `issueClaims` has a `backlog` and a `longestWait` claim for a buffer with a backlog.
101. **No effort nobody chose** (errata 2026-12-27). `jobEffort` leaves `effort` out of a job until somebody picked one or the workspace's settings are here. `effortChosen` keeps a picked level when the default changes.
102. **What to change for a cheaper design** (errata 2026-12-27, `claims/changes.ts`). `changesInFull` lists the moves of the winning branch and every resized part with its size before and after. `renderBusyKeys` names a key no partition can serve. A question about a change (`ABOUT_A_CHANGE`) opens with the change, not with the verdict of item 99, also when it says "meet the budget". `smallestPart` adds the smallest part of the change that already meets every target, checked by the engine. A usable answer is kept when only its correction runs out of time (`groundedInTime`).
103. **No extras over the budget** (errata 2026-12-27, `g0/security.ts`). `asksForFirewall` and `asksForAdmission` look for a reason in the text. Without one, and without `payments.checkout`, `savings` offers the design without its firewall, and `lost` no longer counts the firewall or a "should" limit at the entrance as given up. A draft within its budget keeps both.
104. **Questions before the design** (errata 2026-12-27). `neededLimits` lists the provider limits that a must-have capability needs. A third party beside payments is asked about up front only when the text names one, because it may be the payment provider itself.
105. **The model chooses the input, code reads the value** (errata 2026-12-27). `otherFields` lists the inputs of a quantity's unit, and `extractData` offers them after code's own guess. `crossCheckExtraction` accepts no other claim. `lostPeak` and `lostShare` ask when a multiple or a share would otherwise be replaced by a usual value. `ownerOf` puts a single limit on the single provider that needs it.
106. **Kinds of users** (errata 2026-12-27, `proposal/clients.ts`). `joinedClients` merges users who only read with users who only write, before the design is mapped. `withClientShares` uses `peopleShares` of the text, or an assumed 5% for staff.
107. **Work on the side** (errata 2026-12-27). `NOTICE` (5%) is the share of an email path without a payment, outside a SaaS; `messagesAreTheWork` keeps it whole. `waitedInVain` sends a service back that the text says nobody waits for.
108. **The verdict and the cause first** (errata 2026-12-27). A question about targets gets the verdict also when the plan only describes the design. `slowCause` names what takes the time. An idea outside the searched space lists its resized parts too (`movesInFull`).
109. **Figures on the right part** (errata 2026-12-27). With several workers, `wordsNear` names the one whose work a figure is; a worker that only repeats what failed is not counted. When the text says what one record costs, a loader works on every record of a file, also on the way to a warehouse. `filesOpened` divides the reads of users who have one way to the files and another to the rest (a share of the text, or an assumed 80% for "most"). A system that is for sending messages sends all of them, whatever the model says about that connection.
96. **Answers are laid out by code** (`claims/layout.ts`, 2026-12-26). A user found an answer hard to read: one paragraph, figures first. The answer now comes first, in at most two sentences: what code decided, or the model's first note when the question is general. Figures, reasons and advice follow as lists. The text stays plain ("• " and a line ending in ":"), and `Rendered.tsx` shows it as headings and lists. Answers stored before stay paragraphs. The step after a comparison is called "The next step", not by its change's ID.
97. **Why every option is ruled out** (2026-12-26). A user's "Should we move the database to NoSQL?" was answered "Every option is blocked." and nothing else: only options blocked before they ran carried a message, and these failed a requirement afterwards (a flash-sale trait added by hand). Code now says to keep the design when no alternative is faster, carries more, costs less or breaks fewer rules, and names each requirement in plain words (`claims/reasons.ts`; a test covers every MUST rule and capability). A recommendation of the current design reads "keep the current design". Checked on that stored comparison, without a model.
98. **The direct answer first.** A review of the whole design opens with the model's first note, and "should we add a cache, or is this fine?" is planned as `recommend_fix`. Asked live in the app on the shop design (2026-12-26, `openai` preset): the cache answer opened with "Hold off on adding a cache…". The new wording also drew "Should we move the database to NoSQL?" to `recommend_fix` without a comparison, so code now sends back a plan that does not try a replacement the question names (`replacement_not_compared`); asked again, it compared both and recommended the current design.
99. **Open:** "What happens if the database fails?" describes the outage but runs no failure test; it offers them instead.
100. **A draft's explanation has the same layout** (2026-12-26). It opens with the verdict and the first limit, then lists the figures, the reasons and what to consider (`layOut`, item 96). A check and a measurement of the same value are shown once (`unstated`).

## 4. Testing

- **Owns:** T-08 (every displayed AI number traced, 100%), T-09 (zero directional contradictions), T-10 (displayed drafts valid, 100%).
- **Shares:** T-11 (must-capability coverage ≥ 90% mean on B1, with [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)); T-22 and T-23 checks (retrieval and safe dispatch, with [18 Evaluation and release](./18-evaluation-and-release.md)).
- **Pipeline contracts** (fixture transport): success, refusal, truncation, invalid plan, schema-invalid output, missing usage, `E_FIXTURE_MISSING`, clarification results, checked proposals before explanation.
- **Product cases:** empty canvas and concept questions (case 14), conflicting instructions in a label, unissued entity, invalid final tool step, refusal or truncation (case 15) in [product cases](../INTEGRATION-AND-TESTING.md#product-cases).
- **End-to-end:** the flash-sale draft journey and the Advisor journey ([AIA-09](#aia-09)), and the booking draft whose traffic assumptions are changed ([AIA-10](#aia-10)).

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Grounding | No model-supplied number reaches the UI; G6/G7 on every answer; withheld count shown | [§2.8](#claims-and-renderer) |
| Prompt injection | Untrusted text in delimited data blocks; whole-plan validation; no raw model text in SSE, history or cache | [§2.4](#task-prompts-and-output-schemas), [§2.10](#advisor-pipeline) |
| Input limits | 2,000 code points for requirements and questions, 60 for labels, rejected before dispatch | [AIA-01](#aia-01) |
| Cost | ≤ 2 repairs, each reserved; fixture transport locally, in CI and on the preview | [AIA-04](#aia-04) |
| Resilience | Explanation failures end `degraded` with the proposal still applicable | [AIA-07](#aia-07) |
| Data safety | Pipelines never create versions; apply is guarded by head, requirement and basis pins | [§2.7](#proposal-mapping), [§2.11](#draft-and-advisor-screens) |
| Honesty | INFEASIBLE as-built labelled as such; never "best" or "optimal"; "Simulated AI" visible on the preview | [§2.11](#draft-and-advisor-screens) |
| Rendering safety | Plain-text rendering; no `dangerouslySetInnerHTML` | [AIA-09](#aia-09) |
| Observability | Stage, gate, `llm_call` and `engine_run` events recorded for every job | [§2.9](#draft-pipeline) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not decisions**. Each needs approval and, if accepted, a change to this guide.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Tidy up failed "Describe it" projects.** When a draft started from the start screen fails or is cancelled, show the blank project as "Draft failed — try again" on the start screen, with the requirement text kept, instead of an unexplained "Untitled architecture". | There is no delete in the core release, so failed attempts pile up as blank projects. | Small |
| **P-2** | **Give the context builder a stated token budget per task.** The old guide names a "token budget, trimming order" in `builder.ts` but no number. State one per task as a code constant, well below the 100,000-input-token rejection in [09 AI gateway and providers](./09-ai-gateway-and-providers.md), and test the trimming order. | Makes cost per job predictable and testable. | Small |
| **P-3** | **Register `ai.draft.maxRepairs` and `ai.advisor.historyMessages`** in the PLATFORM §13.4 settings catalogue, with the defaults and bounds in [§1.5](#15-configuration). Bounds may only lower today's values. | Required by UR-3 (configurable by default); neither exists in the catalogue yet. | Small |
| **P-4** | **Show the evidence trail on each Advisor answer:** a collapsed "How this was answered" row listing the validated plan steps, the runs used and the withheld-claim count. | Makes the "AI explains, code decides" split visible to judges; supports the traceability good-to-have. | Small |
