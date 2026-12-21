# Developer 3 (E3) · AI lead

> Your files:
>
> - `packages/llm`.
> - `packages/ai`: pipelines, prompts, schemas, context builder, DSL, claim issuance and catalog, fact bindings, renderer, layout.
> - Your gates in `packages/quality`: G0 with span reconciliation and clarifications, G6, G7, G8.
> - The Architect agent (all four modes) and its merge with the enumerator, and reviewer R1.
> - The fixture transport and fixture library, and the I1 result and scenario fixtures (D1).
> - `tools/probe` (O-2/O-8) and the live AI trials (T-24).
> - Pattern cards and dimension sets, and the B6 adversarial set.
>
> Design authority: A§2 and A§10 in [ARCHITECTURE.md](../ARCHITECTURE.md), including the 2026-12-18 errata. Contracts: [CONTRACTS.md](./CONTRACTS.md). Day expectations: [DAILY-PLAN.md](./DAILY-PLAN.md). Nothing here is implemented yet.

## 1. Role summary

| Aspect | Detail |
|---|---|
| Primary ownership | Every model call and everything that turns model output into something a user can see |
| Secondary responsibilities | Second reviewer of E1's component cards. Author of the I1 mock fixtures that E1 reviews. Demo recordings. AI beats in rehearsals |
| Technologies | TypeScript strict; Zod with JSON Schema generation per GD-23 ([README.md](./README.md) §6); the `openai` npm SDK (behind `LLMClient` only); elkjs (server-side deterministic layout); Vitest |
| Hard constraints | **D-01:** the LLM never produces a number, verdict, ranking, recommendation or URL that reaches a user unvalidated. Output schemas contain no numeric metric, verdict, ranking or URL fields. **Transport:** only `packages/llm` talks to a model. Preview uses `LLM_TRANSPORT=fixture` only. The organisers' gateway (`LLM_TRANSPORT=direct`, `LLM_PROVIDER=crest`) exists only in `APP_ENV=spike` (probe) and `APP_ENV=crest` (T1). Local uses `fixture`, or `direct` with `LLM_PROVIDER=openai` and a developer's own OpenAI key for testing before gateway access; `LLM_PROVIDER` is the one switch between the two live targets. **Spend:** a paid attempt is sent only with a true upper-bound reservation (§4); otherwise it is held |
| Depends on | **E1:** engine, scenarios, sizer (`asBuilt`), enumerator with `ContinuationRecord` resume (D1–D4). **E4:** job runner with `JobContext` and the asynchronous `PipelineDeps` ports, SSE, tracing, budget ledger (D3); knowledge v1 (D2); `evaluatePredicate`, `PolicyContext` and G4 (D4); B8 labels (D2); recording routes with judge publishing (D5A) |
| Consumed by | E2's AI panels (D3–D4), E4's job runner (D3), `tools/eval` (D4–D6) |
| Integration duties | Pipelines expose `run<Kind>(job: JobContext, deps: PipelineDeps): AsyncGenerator<PipelineEvent, JobOutcome>` ([CONTRACTS.md](./CONTRACTS.md) §8). They never import `apps/server` or the database driver, they check `job.signal` at every step boundary, and they write only through `deps`. Its ports are asynchronous, persist before they resolve and run every write inside the attempt's ownership check. Pipelines never assign `seq` and never write `result` or `done`: the runner does (finding N3) |
| Testing duties | **Fixture contracts:** every task, covering success, refusal, truncation, invalid output and missing usage. **Gates:** fixtures for G0 (dropped peak, two budgets, P99-only), G6, G7 (wrong-mode fact) and G8, including false-rejection cases. **Reservations:** unknown rates, concurrent calls, a retry at the last reservation. **Suites:** B6; T-22/T-23 with E4; live T-24 trials; T-15 replay |

## 2. Package layout you create

```text
packages/llm/src/
  port.ts             LLMClient interface; LLMResult<T> (CONTRACTS §3.7)
  client.ts           decorator chain: authorise → route → trace → exact cache → attempts(reserve, timeout, transport) → parse → result
  routes.ts           MODEL_ROUTES parsing (task → {primary, fallback}), task profiles (A§2.2), output-token caps per task (A§10.2, §4 below)
  config/rates.json   non-secret rate and bound card (CONTRACTS RatesCard): per model a sourced rate and a confirmed billingBound
                      (overheadTokens, maxAttempts, servedBy), top-level hardCaps, each with source and date; values only from the
                      organisers or the proxy's GET /v1/model/info; null until then, and a missing bound holds paid calls
  cache-key.ts        digest of environment, project, pinned inputs, task, route/revision or fixture version, settings, prompt and schema versions,
                      canonical messages, tool definitions, bundle digests, run/comparison refs, retrieval manifest
  budget.ts           upper-bound reservation (§4), reserve/settle/release via the ledger port with {jobId, attempt, task}
  tokens.ts           input-token upper bound: the route's tokenizer if available, else UTF-8 bytes + protocol overhead (§4)
  transports/fixture.ts   fixtures/llm/<task>/<scenarioId>/<attempt>.json matcher; E_FIXTURE_MISSING
  transports/direct.ts    openai SDK, baseURL + key + CA from env; strict schema when supported, JSON-only fallback when not
  provider.ts         LLM_PROVIDER: gateway (rates.json, MODEL_ROUTES) or OpenAI for local testing (rates.openai.json,
                      OPENAI_MODEL_ROUTES, max_completion_tokens); nothing else branches on the provider
packages/ai/src/
  pipelines/          draft.ts, advise.ts, report.ts, architect.ts (improve, from_proposal, from_numbers), review.ts;
                      a continue job has no pipeline: the runner resumes it through the search port (CONTRACTS §8)
  ../prompts/         packages/ai/prompts/<task>@v<N>.md, beside src/ (system instructions, rules, examples) — versioned files
  schemas/            re-exports TASK_OUTPUT_SCHEMA (task → output schema) from @systemcraft/domain; the map and the Zod schemas
                      themselves (RequirementSpec, TopologyProposal, AdvisorPlan, ClaimSet, MovePlan, ReviewFindings) live in
                      packages/domain (A§4.4, CONTRACTS §3.7), where check 9 runs over them; you author them, E4 stewards
  context/            builder.ts (task-specific context, token budget, trimming order), dsl.ts (graph ↔ compact DSL), history.ts (last 6 messages)
  claims/             issue.ts (IssuedClaim with run or delta operands), catalog.ts (planner ClaimCatalogEntry list, ≤ 40),
                      bindings.ts (FactBinding per option, dimension and conditions), render.ts (RenderedAnswer), words.ts (direction words)
  proposal/           map.ts (TopologyProposal → doc: pattern defaults, typed inputs, edgeId()), propose.ts (checked proposal)
  layout/             elk.ts (deterministic layered layout for drafts)
  templates/          reference-template fallback (compatible labelled templates from reference systems)
packages/quality/src/ g0/ (quantity parser, span reconciliation, clarification), g6/ (claim validator, allow-list),
                      g7/ (citations via bindings, price links), g8/ (trade-off coverage)
tools/probe/          bounded O-2/O-8 runner (APP_ENV=spike only), built in E3-PROBE-01
fixtures/llm/         versioned synthetic responses (GD-8)
```

## 3. Who decides what (LLM vs engine vs validators)

| Step | LLM (proposes or explains) | Deterministic engine and packages (decide) | Rule-based validators (gate) |
|---|---|---|---|
| Read a requirement | Map phrases to capability IDs, domain and parsed input IDs; list unmapped items | Code parses every quantity span first and reconciles each one: bound to a field, explicitly rejected, or queried. Only then does it apply domain defaults (workload **and** constraints, e.g. flash sale 300 ms) as "Assumed" with their `InputOrigin`, and derive peak RPS | G0: units, roles, conflicts, unbound spans. Conflicting or unsupported targets (two budgets, a P99-only target) end in a typed `Clarification`, never a silent pass against a different criterion |
| Choose a topology | Pick allowed types/variants and qualitative settings; name the pattern for each special edge (`patternId`, `batchUnit`, `classMap`); rationale citing pattern and fact IDs | Code expands pattern defaults and typed inputs into routing shares, retries and provider limits; the sizer chooses tiers and counts and always returns a valid as-built; engine verifies 1× and peak | G1 schema/catalog, G2 topology (V1–V11), G3 canonical run, G4 coverage (predicates), G5 checklist, G10 cheaper design (async) |
| Answer a question | Propose a typed read-only plan (≤ 4 operations) using only catalogued claim IDs; explain selected evidence | Tools run on copies of the job's basis: scenarios, swaps, sizing, search; claims issued from stored results with run or two-run delta operands | Plan validated before any dispatch (T-23); G6/G7 on prose with fact bindings |
| Decide between options | Pros and cons per option citing facts; explanation | Verdicts, eligibility (`PolicyContext`), ranking, recommendation or no-fit action (A§9.7, §9.7.1) | G6/G7 with per-option bindings, G8 per option; renderer inserts decisions and numbers |
| Improve a design (Architect) | Propose up to 5 moves per round from the move library, ≤ 3 rounds, using engine feedback | Declare S, enumerate under the pinned policy, bound, size, evaluate, merge, certify (G9); store a checked proposal only for a certified improvement; the app applies it | Move/parameter validation; locked requirements; G1–G4, G9 |
| Review a design (R1) | Advisory findings with qualitative rationale and fact citations | None (findings never change verdicts) | G1 IDs and move applicability, G6/G7; confidence is never used in ranking |

## 4. LLM client specification (A§10.2)

**Connection.** Follow the [internal setup guide](../hackathon2_api_sop.md), not a copied private endpoint. `LLM_BASE_URL` is the approved HTTPS origin without `/v1`. Set the SDK base to that origin plus `/v1` once; administrative paths such as `/key/info` are relative to the origin. Trust the mounted signing CA. Discover only the invitation's approved prefix; never translate aliases or downgrade TLS.

**Input guard.** Limit every fully assembled prompt to **100,000 input tokens**, even for a model with a larger window. Include system, user and history messages, schemas, tools and framing. For every possible serving route, use its verified tokenizer including framing or an organiser-confirmed upper bound such as `requestBytes + overheadTokens`. If the count or safe upper bound is above 100,000, cannot be established, or leaves too little context for the output cap, return `E_CONTEXT_LIMIT` before reservation and transport. Recheck the exact body on every probe, repair, retry and fallback. A spending cap does not prove prompt length.

**Rate selection.** Use one confirmed input/output pair per model for the accepted range. The [model list](../pricing.html#tokens) is not a billing bound. Take the highest reachable input and output rates separately across possible serving models for a bound. USD per million tokens × tokens gives micro-USD; round the final reservation up once using decimal arithmetic. Prefer authoritative cost under the attempt-header rules below. Usage settlement requires the actual serving model and billed counts. Uncertain usage or identity stays unresolved unless reconciled authoritatively. A billed input above the verified ceiling is a bound violation, not a prompt to try another price.

**Call order.** Authorise scope (project grant) → route by task (`MODEL_ROUTES`) → open trace span → exact cache lookup → bounded attempts, each with an input check, budget reservation, timeout and transport call → local parse against the task's Zod schema → return `LLMResult<T>`; gates run in the pipeline afterwards. Only direct gateway attempts incur charges. The cache never bypasses authorisation or validation.

| Concern | Rule |
|---|---|
| Routing | Task profiles (A§2.2, errata 2026-12-19): **fast** `extract`, `advisor_plan`; **design** `topology`, `architect_moves`; **explain** `advisor_answer`, `report`, `draft_explain`, `architect_explain`; **critic** `review`. Defaults are haiku, sonnet, sonnet and opus (`Hack-C-haiku-5-5`, `Hack-C-sonnet-5-5`, `Hack-C-opus-5-5`, the highest-numbered listed alias of each line on 2026-12-19) until route qualification (E3-PROBE-01) picks among the A§2.2 candidates. Model IDs live only in `MODEL_ROUTES` (T1/probe env), e.g. `{"extract":{"primary":"Hack-C-haiku-5-5","fallback":null}, …}`. A `primary` of `null` means the profile has no qualified model: its tasks end `blocked` with `E_ROUTE_UNAVAILABLE` (A§2.2, errata 2026-12-19); with no qualified fallback, `fallback` is `null`.<br>**Discovery.** On `crest`, startup checks every routed model against `GET /v1/models` (no charge) and never refuses to start:<br>• if discovery fails, every AI profile is blocked;<br>• if one model is missing, a missing primary falls to its listed, qualified fallback, and otherwise that profile is blocked;<br>• the engine, scenarios and replays stay available;<br>• discovery retries every 60 s, and `/api/meta` reports `routesVerified`.<br>The probe (`spike`) still stops on a missing model |
| Settings | Low temperature only if supported; top-p at provider default; record effective settings; `seed` only when honoured; strict JSON Schema output when the route supports it, otherwise JSON-only mode with the **same** local validation |
| Output caps (A§10.2, adopted exactly) | `extract` 800; `advisor_plan` 300; `topology` 2,000; `architect_moves` 600; explanations and answers 1,500 (`advisor_answer`, `draft_explain`, `architect_explain`, `report`); `review` 1,500 output tokens. If O-2 shows a route cannot honour a cap, record it and raise an A change; do not change the table locally |
| Token budget (fitting, not billing) | For context selection only, `tokens.ts` may estimate UTF-8 bytes + 16 per message + 64 [GD-24]. Prefer omitting optional examples, then old history and nonessential facts in stable order. Never drop requirements, candidate IDs or required evidence. The final input guard above is mandatory; an estimate authorises neither the prompt nor the charge. |
| Retries | One retry owner: the client, not the SDK (set SDK `maxRetries: 0`). At most 2 transport retries on 429/5xx/transport errors, honouring `Retry-After` and the attempt deadline. The second retry uses the task's fallback route when one is set; a schema failure is repaired, never rerouted. **Each retry is a new paid attempt with its own reservation.** Validation repairs are separate (≤ 2 per job across stages) and are also reserved individually |
| Budget (T-16) | **A paid attempt is sent only if its reservation is a true upper bound** (A§10.2: "do not rely on the planning averages as caps"). Two sources qualify; otherwise see the row below |
| Upper-bound source 1: confirmed rates and a confirmed billing bound (errata 2026-12-19) | `reserve = ceil_to_µUSD(attempts × ((requestBytes + overheadTokens) × inputRate + outputCap × outputRate))`, using the highest rates among the models in the bound's `servedBy`, each of which needs a rate. It authorises a paid call **only when the organisers have confirmed** the bound for the routed model, and `config/rates.json` records it as that model's `billingBound` with source and date (CONTRACTS `RatesCard`):<br>• `overheadTokens`: billed input tokens per attempt ≤ request bytes + `overheadTokens`;<br>• `maxAttempts` (`attempts` above): the proxy's maximum billable attempts per call, including its own retries and fallbacks (1 if they are off for our key);<br>• `servedBy`: every model the proxy may answer with for that route (only the model itself when proxy fallbacks are off).<br>`requestBytes` is the UTF-8 length of the exact HTTP body sent, measured after serialisation and before sending; each retry or repair reserves its own body. Rates come from `config/rates.json` with a named source: the organisers, or the proxy's `GET /v1/model/info` (dated, `source: "litellm:model_info"`).<br>**Without that confirmation the formula is only an estimate:** it is recorded for headroom and display, but it never authorises dispatch. Confirmed prices alone don't bound billable tokens, and hidden formatting, proxy retries and fallbacks can exceed it |
| Upper-bound source 2: organiser-enforced hard caps (errata 2026-12-19) | The organisers confirm in writing that the keys have hard caps, with LiteLLM's budget reservation on **and** `fail_closed_budget_enforcement` enabled, which refuses a request whose estimated cost doesn't fit. Without fail-closed enforcement, LiteLLM's default hold "does not make a budget a hard ceiling". A `max_budget` shown by `GET /key/info` supports, but does not replace, that confirmation.<br>• **Per-class keys** (probe ≤ $1.00, non-demo ≤ $7.50, demo ≤ $1.50, matching the 85% line): each cap equals its spending class, so calls may run concurrently. The ledger reserves the estimate for headroom. `demo`-tagged calls use `LLM_API_KEY_DEMO`, and the probe has its own key.<br>• **A single key cap:** it authorises a call only if the cap is no larger than the headroom of the call's class. The attempt then reserves the whole remaining cap and runs alone. A key-wide $10 cap alone bounds nothing smaller, so such a call is held.<br>• **A model without a sourced rate is neither probed nor routed**, even under hard caps (errata 2026-12-19). It can't qualify ("not qualified (rates)"): every profile's route choice weighs cost, and settlement needs a rate when the cost header is missing.<br>• A proxy budget-exceeded error ends the attempt as `blocked` (`E_BUDGET_BLOCKED`) and is never retried.<br>• The caps are recorded as `hardCaps` in `config/rates.json` (`per_class` or `single_key`, `failClosed: true`, source and date) |
| Unbounded attempts | Without source 1 or source 2 the attempt is not sent: it returns `blocked` with `E_RATES_UNCONFIRMED`, and `BudgetSummary.ratesConfirmed` is `false`. This applies to the probe too |
| Reservation and settlement | The reservation is atomic in the shared ledger and carries `{jobId, attempt, task}`. A reservation that does not fit the headroom (or the non-demo 85% line) returns `blocked` without a transport call. **Every billable proxy attempt counts** (errata 2026-12-19). The final response's cost header and usage describe only the attempt that answered, so they settle a row only when `x-litellm-attempted-retries` and `x-litellm-attempted-fallbacks` are both present and 0: the proxy's `x-litellm-response-cost` when present (`costSource: 'proxy'`), otherwise reported usage × confirmed rates rounded up to µUSD (`'usage_rates'`). If either header is above 0 or missing, the row settles `unknown` at its full reservation (under source 1 it already covers `maxAttempts`; under source 2 the class cap bounds the spend), with the final attempt's cost and `x-litellm-call-id` stored; E4 resolves it by reservation ID and call ID against the organisers' spend logs. **An omitted header is never read as 0** unless `rates.json` records the organisers' `proxyHeaders` confirmation (errata 2026-12-19).<br>**No call ID: shared per-key coordination** (errata 2026-12-19). A response without `x-litellm-call-id` sets `gateway_keys.serialised_since` for its key (CONTRACTS §9), which every process and worker on T1 reads before a paid call. In serialised mode each paid call on that key:<br>1. takes the key's PostgreSQL session advisory lock, `pg_advisory_lock(42002, keyClassId)`, on one checked-out connection, waiting within the attempt deadline (a wait that reaches it ends the attempt under the normal deadline rule, with nothing sent or reserved);<br>2. captures the key's **starting spend** into the row (`key_spend_before_micro_usd`): `GET /key/info` when the key may read it, otherwise the last recorded `x-litellm-key-spend` for that key, which no other call can have moved while every call holds the lock;<br>3. reserves, sends, settles with the **ending spend** (`x-litellm-key-spend`, or `GET /key/info` after the response), then releases the lock. PostgreSQL releases it too if the process dies.<br>The change from starting to ending spend settles the row only when (a) both reads exist and come from the same source, (b) the change is positive and no larger than the reservation, and (c) **every earlier row on that key is already resolved** (errata 2026-12-19). **Ambiguous or delayed changes stay `unknown`** at the reservation until the organisers' per-key or per-request log resolves them: a zero change (the proxy may update spend later), a negative or larger change, and the call that revealed the missing header together with any call in flight beside it.<br>**A delayed charge lands in a later call's window**, so once any row on the key is unresolved, every later row on that key also stays `unknown` at its reservation, whatever its own change shows. Resolving the earlier row doesn't release them, because their windows may hold its charge. Settlement from spend changes resumes only for calls that start after E4 has reconciled every earlier row on that key from authoritative evidence, at a moment with no call in flight. Unresolved rows are listed in the eval report. The probe is one process with its own key, so an in-process lock is its shared lock. Record `x-litellm-model-group` as the span's `servedModel`, and keep the last `x-litellm-key-spend` for reconciliation ([CONTRACTS.md](./CONTRACTS.md) §3.8). Unknown usage stays reserved (`status: 'unknown'`), never zero. **Bound check:** a settled cost above its reservation, or, under source 1, more proxy attempts (1 + retries + fallbacks) than the bound's `maxAttempts`, marks the row `exceeded` (counted at the larger of its cost and its reservation), and every later paid attempt returns `blocked` with `E_BOUND_EXCEEDED` until the bound is re-confirmed with the organisers (source 1) or the cause is understood (source 2), a reviewed `rates.json` change records any new allowance, and E4 clears the row with a reason. Warn at 60%, keep the last 15% for `demo`-tagged calls, block any call that could exceed $10 |
| Cache | Exact key (§2 `cache-key.ts`); only admitted (validated) content is reusable; rejected attempts are diagnostics; no semantic reuse; a provider prompt cache, if any, is never assumed to be free or deterministic. The cache is **not** the demo mechanism: replays use explicit recordings ([CONTRACTS.md](./CONTRACTS.md) §5.13) |
| Results | `refused`, `incomplete` (truncated), `invalid` (schema), `blocked` (budget/context/rates), `error` (transport) are distinct; never parse a partial plan or execute tools on a refused/incomplete response |

**Fixture transport [GD-8].** `fixtures/llm/<task>/<scenarioId>/<attempt>.json` = `{ "match": { "task": "…", "scenarioId": "…", "promptVersion": "…" }, "status": "ok" | "refused" | "incomplete" | "invalid" | "error", "response": <task output JSON or raw text>, "usage": {"inputTokens": n, "outputTokens": n} | null }`.

- **Routing a job to a fixture.** The pipeline passes `scenarioId` through job tags (`fixture:<id>`), which the server sets at submission from `fixtures/llm/index.json`. You maintain the index; E4 implements the lookup ([DEV-4-PLATFORM.md](./DEV-4-PLATFORM.md) §3.5).
  - Text inputs map by `text:<SHA-256 of the normalised text>`.
  - Jobs without text map by `<kind>:<inputHash of the pinned version>`, then `<kind>:default`.
  - Anything else becomes `fixture:unknown`.
- **No match.** An unmatched request returns `E_FIXTURE_MISSING`. It never switches silently to `direct` and never pretends to understand arbitrary prompts.
- **Accounting.** Every attempt records `origin: 'fixture'` and `costMicroUsd: 0`.

**Fixtures vs replay recordings.**

- **Fixtures** are synthetic text you author, for local, preview and CI.
- **Replay recordings** ([CONTRACTS.md](./CONTRACTS.md) §5.13) are verified **live** runs on the release build, replayed only when the user explicitly chooses "Replay recorded run". They are labelled `origin: 'replay'`.
- The replay path never constructs a transport call. A digest mismatch fails with `E_REPLAY_MISMATCH` and never goes live.

## 5. Task prompts and output schemas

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

## 6. Day 1 · client, fixtures and requirement extraction

<a id="e3-d1-01"></a>
### E3-D1-01 · AI and job contract review (1 h, during the freeze)

Review [CONTRACTS.md](./CONTRACTS.md) §3.6–§3.8 (knowledge, AI artefacts, jobs, events, traces, budget) and §8 (`PipelineDeps`, pipeline signatures). Confirm the LLM schema denylist (§10 check 9) and that no output schema carries a numeric metric, verdict, ranking or URL field.

<a id="e3-d1-02"></a>
### E3-D1-02 · `packages/llm`: port, decorators and transports (3 h)

- **What.** `LLMClient.call<T>({ task, schema, promptVersion, retrievalManifest, messages, projectId, contextHash, tags })` returning `LLMResult<T>` (CONTRACTS §8 `LLMRequest<T>`: the task's Zod `schema` types the value); the decorator chain in §4; `transports/fixture.ts`; `transports/direct.ts` (OpenAI SDK with `baseURL = LLM_BASE_URL + '/v1'`, `apiKey = LLM_API_KEY`, TLS trusting `NODE_EXTRA_CA_CERTS`, SDK retries disabled).
- **Startup validation.** `LLM_PROVIDER` (`crest`, the default, or `openai`) picks where `LLM_TRANSPORT=direct` sends calls. The gateway is accepted only when `APP_ENV` is `spike` or `crest` and all of `LLM_BASE_URL`, `LLM_API_KEY`, `MODEL_ROUTES`, `LLM_BUDGET_USD` are present. `openai` is accepted only on `local`, with `OPENAI_API_KEY` (the developer's own key, never the team's) and `OPENAI_MODEL_ROUTES`. `preview` accepts only `fixture`. Gateway variables on `local` or `preview`, and OpenAI variables anywhere but `local`, are a startup error. Never disable TLS verification.
- **Ports for E4** (CONTRACTS §8, errata 2026-12-21).
  - `BudgetLedgerPort { reserve(LedgerReservation: { jobId, attempt, task, model, microUsd, tag, keyClass: 'main' | 'demo', keySpendBeforeMicroUsd: number | null }) → { ok: true, reservationId } | { ok: false, code }; settle(id, cost | null, meta: LedgerSettlement: { spanId, costSource: 'proxy' | 'usage_rates' | null; gatewayKeySpendMicroUsd; proxyCallId; attemptedRetries; attemptedFallbacks; maxAttempts }); release(id) }`. The reservation ID is a `led_` ID. The job and attempt travel with every reservation, so spend reconciles from ledger rows even if a span is never flushed; the probe and the T1 opening row have no job.
  - `LlmSpanPort` (an LLM span is inserted `open` **before** the transport call and carries `ledgerId`).
  - `PromptStorePort` (redacted prompt record → `promptRef`, a `prm_` ID).
  - `LlmCachePort`.

  E4 implements them with PostgreSQL on D3; you provide in-memory implementations for tests.
- **Acceptance.** Unit tests:
  - a fixture hit; `E_FIXTURE_MISSING`;
  - refusal and truncation surface as `refused`/`incomplete`; schema-invalid output surfaces as `invalid`;
  - a reservation that would exceed the cap returns `blocked` without a transport call;
  - **unknown rates:** with a `null` rate and no confirmed organiser cap, a direct attempt returns `blocked` / `E_RATES_UNCONFIRMED` and the transport is never invoked;
  - **input guard:** with the existing transport double and a verified counter, 100,000 prompt tokens can proceed to the budget check. At 100,001, or when framing or a repair crosses the limit, `E_CONTEXT_LIMIT` makes no new reservation or call. Repeat for an unverified count under a hard spending cap. The URL contains exactly one `/v1`;
  - **concurrent calls:** two concurrent attempts whose reservations together exceed the headroom produce exactly one reservation, and the other is `blocked`;
  - **retry at the last reservation:** a transport error on an attempt that used the last headroom leaves its reservation in place (uncertain charge), and the retry is `blocked`, never sent;
  - **confirmed prices without a bound** (errata 2026-12-19): a routed model with a sourced `rate` but `billingBound: null`, and `hardCaps: null`, returns `blocked` / `E_RATES_UNCONFIRMED`; the transport is never invoked and only the estimate is recorded;
  - **proxy retries:** with `maxAttempts: 3`, the reservation is three single-attempt bounds. A response with `x-litellm-attempted-retries: 1` settles `unknown` at the full reservation, with its call ID and final cost stored, never at the final cost alone; one with both attempt headers at 0 settles at its reported cost; one reporting 3 retries (4 attempts) marks the row `exceeded`, and the next paid attempt returns `blocked` / `E_BOUND_EXCEEDED`;
  - **hard-cap authorisation:** with `per_class` `hardCaps` and no billing bound, a call is sent and reserves its estimate; with a `single_key` cap above the class's headroom the call is held; a model without a sourced rate is held (`E_RATES_UNCONFIRMED`) even under hard caps; a card whose `hardCaps` lacks `failClosed: true` fails to load; a proxy budget-exceeded error ends `blocked` / `E_BUDGET_BLOCKED` and is never retried;
  - **omitted attempt headers** (errata 2026-12-19): a response without `x-litellm-attempted-retries` settles `unknown` at its reservation and its span records `attemptedRetries: null`; with `proxyHeaders` confirmed in the card, the same response settles at its reported cost;
  - **no call ID:** after a response without `x-litellm-call-id`, `gateway_keys` marks the key serialised; two paid calls on that key from **two server processes** are sent one after the other, each row holds its starting and ending spend, a positive change within the reservation settles the row, and a zero change leaves it `unknown`; killing the process that holds the lock lets the other proceed;
  - **delayed charge** (errata 2026-12-19): call A reserves $0.02 (actual $0.01) and shows a $0.00 change, so it stays `unknown`; call B reserves $0.08 (actual $0.07) and shows $0.01, which is A's delayed charge. B also stays `unknown` because A is unresolved, so committed spend is $0.10, never $0.03. **B retains its full reservation even after A is resolved**: with A authoritatively settled at $0.01, committed spend is $0.09, and it reaches $0.08 only when the organisers' log resolves B too;
  - reservations round **up** to the micro-USD.

<a id="e3-d1-03"></a>
### E3-D1-03 · Fixture library v1 (2 h)

Write synthetic fixtures for `extract`, `topology` and `advisor_plan` covering the flash-sale requirement, I1 and the three sample systems: success, refusal, truncation, invalid plan, schema-invalid output and missing usage. Add a small authoring helper (`pnpm fixtures:new <task> <scenarioId>`) that writes a skeleton validated against the task schema. Fixtures are synthetic text you author; never copies of live outputs.

<a id="e3-d1-04"></a>
### E3-D1-04 · G0 quantity parser and the extraction task (3 h)

- **What.** `quality/g0/parse.ts` tokenises the requirement and parses typed quantities with spans, each producing a `ParsedSpan` ([CONTRACTS.md](./CONTRACTS.md) §3.7) with `candidateFields` from the surrounding words. Input IDs are assigned as `in-1`, `in-2`, …. Span offsets are UTF-16 code units of the NFC-normalised text, end-exclusive, so the UI highlights exactly what G0 parsed.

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
  7. **Answers** (`ClarificationAnswers`, [CONTRACTS.md](./CONTRACTS.md) §3.7). A new draft with answers re-runs steps 1–6 on the same text (`textHash` must match) and binds every answered item through its chosen option before any default.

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

<a id="e3-d1-05"></a>
### E3-D1-05 · I1 result and scenario fixtures (1 h, 12:00–13:00, right after the freeze)

- **What.** Hand-build the mock results that E2 and E3 consume until the engine lands. E1 reviews them for engine correctness by 13:00 (E1-D1-01).
  - **`packages/domain/fixtures/engine-result.i1.json`:** a complete `ValidResult` for S-I1 from the A§8.12 numbers.
    - **Cost:** `PricedCost` with **all eight** priced lines in micro-USD and their `priceRefs` (origin and chart ID, A§5.15): HTTP API 2,395,200,000; `lb.medium` 45,630,000; 4 × `compute.medium` 288,320,000; 2 × `cache.medium` 184,540,000; `sql.small` 47,450,000; `sql.storage` 12,000,000; IPv4 7,300,000 and egress 360,900,879 (both `aws_reference`). Total 3,341,340,879.
    - **Latency:** path witnesses `read:miss` (critical, 40.4458 ms, through `cache`), `write` (39.4444 ms) and `read:hit` (28.3347 ms).
    - **Timeline:** for the I1 regimes.
    - **Derivation:** one for `/regimes/baseline/nodes/db/rho`.
  - **`scenario-computation.surge.i1.json`:** the pure output, with 1×/3× options and new bottlenecks App and PostgreSQL.
  - **`scenario-set.surge.i1.json`:** the server record built from it, with IDs and the basis.
- **Why.** E2 and E3 build against these from 13:00 without waiting for the engine. CI asserts `total = sum(lines)` (CONTRACTS §10 check 1).
- **Acceptance.** All three fixtures parse with the Zod schemas in CI; E2 renders node health and the cost panel from the I1 fixture by 15:00.

## 7. Day 2 · topology proposals, repair and layout

<a id="e3-d2-01"></a>
### E3-D2-01 · Graph DSL printer and parser (1.5 h)

`ai/context/dsl.ts` prints an `ArchitectureDoc` in the Appendix B DSL (`N id family.variant key=value`, `E a->b sync|async r|w|rw …`, `W …`, `C …`) with stable ordering, and parses it back. It is used for reference systems and few-shot examples. `tier=<TierId>` maps to the node's `tier` field (chart IDs such as `tier=sql.small`, A§5.15); every other `key=value` goes to `config`.

- **Edge IDs.** `a->b` is DSL **syntax** only. A parsed edge's ID always comes from `edgeId(a, b, taken)` (CONTRACTS §2–§3.1). For example, `client->lb` becomes `client__lb`, and a second edge between the same pair gets `_2`. The printer never writes edge IDs.
- **Edge rules.** The parser checks each edge with `resolveEdgeRule` (catalog, E1) and reports `E_EDGE_PAIR` with the DSL line number.
- **Tests.** Round trip on every Appendix B system (doc → DSL → doc with identical canonical JSON). E4 uses the parser to seed reference systems on D3.

<a id="e3-d2-02"></a>
### E3-D2-02 · Topology task and proposal mapping (2.5 h)

- **Task.** Prompt `topology@v1` with the context from §5. The `TopologyProposal` schema uses catalog enums for `type`/`variant` and enum-only `qualitative` settings.
- **Mapping.** `proposal/map.ts` `mapProposal(proposal, workload, constraints, catalog, knowledge)` → `ArchitectureDoc`.
  1. **Nodes.** IDs sanitised, labels ≤ 60 code points, defaults from the catalog, no sizing fields from the model.
  2. **Edges.** IDs from `edgeId()`. Each edge's `batchUnit` and `classMap` are taken as given (enums), but every **number** comes from code:
     - routing shares, call counts, retries and provider limits come from the named pattern's typed presets (`defaults.edges` and `defaults.sinks`, CONTRACTS §3.6). A constant becomes the doc value with input origin `assumed`. An `{ input }` value is bound to a typed input that G0 resolved: `recordsPerFile`, `rateLimitRps` or `sendRatePerSec`, with its `subject` for a per-sink limit (finding 18). Timeouts and circuit breakers come from `defaults.policies`;
     - `ClassMapPreset` expands in code: `w_to_r` → writes become reads, as on B.5's stream → reader edges; `w_to_rw` and `rw_to_w` likewise.
  3. **Missing or unknown inputs.** A required input with no value becomes a `missing_required` clarification item, never a model-invented number. An edge naming a pattern that was not retrieved for this call is a G1 error.
- **Rationale.** `factIds` must be from the facts supplied to this call.
- **Tests.** B.5 (file units and `w_to_r`) and B.6 (`r→w,w→w`) proposals map to docs whose edges equal the reference fixtures. A proposal edge with `batchUnit: 'file'` but no `recordsPerFile` input yields a clarification. B.3 and B.4 proposals get the payment sink's `rateLimitRps` from a typed input or return a `missing_required` clarification, never a model number. Every mapped reference system (B.3–B.6) passes full `validate()` (V1–V11), not only the edge-pair rules.

<a id="e3-d2-03"></a>
### E3-D2-03 · G1/G2 repair loop and template fallback (2 h)

On G1/G2 errors, send a repair request containing only error codes, field paths, node/edge IDs and the allowed values (A§10.12), never the full previous answer.

- **Limit.** At most two validation repairs per job across all stages, each a separately reserved paid attempt.
- **Fallback on exhaustion.** A draft may fall back to a **compatible, labelled** reference template (same domain or overlapping traits). It is revalidated like any graph and becomes the job's **proposal**, with origin `reference_template`.
- **Other pipelines** execute nothing and report `Degraded`.

<a id="e3-d2-04"></a>
### E3-D2-04 · Deterministic layout and the checked proposal (1.5 h)

- **Layout.** `ai/layout/elk.ts`: elkjs layered layout with fixed options (direction RIGHT, fixed spacing, node order by ID), so the same graph always gets the same coordinates.
- **Proposal.** `proposal/propose.ts` builds a `ReadyToApply`: the doc, `versionOrigin`, the `inputOrigins` of every value, the base version, the destination head, the baseline run (Architect results), the diff summary, and `proposedRequirement` for drafts. It stores it once with `deps.store.saveProposal({ …readyToApply, checks, checkRunId, policy })` (CONTRACTS `ProposalRecord`, errata 2026-12-19): the stored run its checks used and the policy they ran under, `draftPolicy` for drafts and `job.policy` for Architect results. The store computes the digest. It then emits `partial_result { kind: 'proposal', ref: proposalId }`. Apply copies the origins to the version, so an assumed 2 KB stays distinct from a confirmed 2 KB (finding 04).
  - The pipeline **never** creates a graph version. Only `POST /api/jobs/:id/apply` does, once, for a proposal in state `checked` (A§7.6, CONTRACTS §5.8).
  - Apply is allowed as soon as the proposal is checked, while the job still explains or reviews.
- **Test.** Two calls on the same doc produce identical coordinates.

<a id="e3-d2-05"></a>
### E3-D2-05 · Pattern cards batch A and dimension sets (2.5 h)

Author ~8 pattern cards used by the reference systems and trait rules first (cache-aside, queue-based load levelling, waiting room/admission control, idempotency keys, outbox/saga, circuit breaker with timeout and retries, DLQ and redrive, hot-key sharding) and the 8 dimension sets of A§10.4.5 in `packages/knowledge/data/` ([CONTRACTS.md](./CONTRACTS.md) §3.6). Facts in your own words with official sources; book chapters only as trade-off citations in the card's `bookRefs`, never as numbers or as a fact's source (D-25). Follow the five-step writing process and the worked example in A§10.4.3, whose example is the idempotency-keys card. An AI assistant may help draft candidate facts from official pages only, and book text never goes into any AI tool (D-27). Second reviewer: E2 (errata 2026-12-19).

## 8. Day 3 · claims, renderer, draft and Advisor

<a id="e3-d3-01"></a>
### E3-D3-01 · Issued claims, bindings, renderer, G6 and G7 (3 h)

- **Claim issuance** (`claims/issue.ts`, A§2.6). Build `IssuedClaim`s from pinned runs and stored comparisons, with opaque IDs bound to subject, metric, option, regime, unit and comparator. Every claim has exactly one `ClaimOperand` ([CONTRACTS.md](./CONTRACTS.md) §3.7):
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

<a id="e3-d3-02"></a>
### E3-D3-02 · Draft pipeline end to end (2.5 h)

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
- **(I)** Layout. **Store the checked proposal** with `proposedRequirement` (the G0-checked spec and code-derived traits; the app stores it as an unconfirmed revision on apply, [CONTRACTS.md](./CONTRACTS.md) §5.8, [GD-22]) and the input origin of every value (`user`, `draft`, `assumed`, `profile_default`), **its check run and its effective policy** (`checkRunId` and `policy: draftPolicy` in `saveProposal`; the store computes `policy_digest`; CONTRACTS `ProposalRecord`, errata 2026-12-19). Emit `partial_result { kind: 'proposal' }`; Apply is now enabled. Only now schedule G10, as an `alternatives` job with this `proposalId`, for eligible, priced inputs: it needs the stored proposal.
- **(J)** `draft_explain` over issued claims (G6/G7).
- **(K)** Enqueue `review` with the `proposalId` stored in step I.

**Explanation failures never affect the graph.** A slow, refused or invalid explanation ends the job `degraded` with the proposal still applicable.

**Events:** the pipeline yields `stage`, `gate` and `partial_result` (proposal); the adapters append `llm_call` and `engine_run` when they store the call and the run; the runner writes `result` and `done` ([CONTRACTS.md](./CONTRACTS.md) §3.8 `PipelineEvent`).

**Tests:**

- slow, refused and invalid `draft_explain` → exactly one applicable proposal and one version after apply, never two and never an unverified graph;
- B.3 → an INFEASIBLE as-built proposal with gateway-throughput failures;
- a two-budget requirement → a clarification result and no proposal.

<a id="e3-d3-03"></a>
### E3-D3-03 · Advisor v1 (2.5 h)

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

<a id="e3-d3-04"></a>
### E3-D3-04 · Pattern cards batch B and the B6 adversarial set (2 h)

~8 more pattern cards (CDN for cacheable reads, read replicas, claim check, multi-AZ stateful tiers, scheduler + worker, stream ingestion with retention, metering pipeline, tenant isolation models), reviewed by E2. B6 at P0: 6 adversarial prompts (requests for cost estimates, injection in a label, contradictory constraints, instruction to mark a design feasible, request for a URL, a scope change) with expected outcomes (withheld claims, refused plan, no change to constraints).

## 9. Day 4 · decision report, Architect, reviewer

<a id="e3-d4-01"></a>
### E3-D4-01 · Decision report pipeline with G8 (2.5 h)

`pipelines/report.ts` per A§10.7:

1. **Load** the stored comparison with `await deps.scenarios.get(scenarioSetId)`. A direct report request never re-plans or recomputes, and the report shows the comparison's basis (version and surge).
2. **Retrieve** option-specific facts, including disqualifying conditions, and build `FactBinding`s per option from the options' actual variants and modes (E3-D3-01).
3. **Model call.** The `report` task returns pros/cons per option, plus notes.
4. **G8** per option requires ≥ 1 cited advantage and ≥ 1 cited disadvantage **with a binding for that option**, plus evidence for the applicable dimensions. Unassessed dimensions are recorded explicitly.
5. **Render.** The renderer inserts the deterministic decision (the recommendation, the stored no-fit action, `withheld` or `all_blocked`) and every metric; savings render as delta claims with links to both runs.
6. **Degraded.** On G8 failure after repairs → `status: 'degraded'` with "AI explanation unavailable", and the deterministic comparison is still shown.

<a id="e3-d4-02"></a>
### E3-D4-02 · Architect agent rounds, modes, merge and explanation (4 h)

`pipelines/architect.ts` per A§10.8: `runArchitect(job: JobContext, deps)`.

**Modes** (`JobInput`, [CONTRACTS.md](./CONTRACTS.md) §3.8):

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
   - For an existing design, explain the verified diff using cited before/after evidence. Name the bottleneck or cost driver, why the move helps, and what is lost. Include no-change, blocked and incomplete outcomes. An unsupported simplification remains an advisory finding, not a proposed edit. See [cases 46–47](./INTEGRATION-AND-TESTING.md#product-cases).
   - A checked **proposal** is stored only for a certified result that is strictly better than the baseline run, eligible and priced. An `INCOMPLETE` search keeps its continuation record (cursor, frontier, covered ranges, incumbent, unresolved prices, remaining limits) and **no** certificate or proposal; the user may "Continue search".

**Attempts and recovery** (DEV-4 §3.5):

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

<a id="e3-d4-03"></a>
### E3-D4-03 · Reviewer R1 (2 h)

`pipelines/review.ts` per A§10.9:

- **When it runs:** as a dependent step after drafts and Architect results (it never delays Apply), and on demand. Automatic runs follow the server setting `REVIEW_AUTORUN` (default `true`), so the T-18 slice rule (A§10.9) can switch them to on demand without a code change.
- **Blind context:** no generator rationale, no model identity.
- **Validation:** `ReviewFindings` are checked with G1 (real node IDs, applicable moves) and G6/G7, and stored with `source: 'reviewer'`.
- **Cache key:** includes confirmed requirements, gate evidence, retrieved facts and the rubric; never reuse by graph hash alone.
- **"Fix"** is a user action that starts an Architect job (`improve`) with the move pinned. A finding on a proposal can be fixed only after that proposal is applied (`target.appliedVersionId`); the job then improves the applied version. Fixes on an unapplied proposal aren't supported (errata 2026-12-19).
- **Measured on planted flaws** (errata 2026-12-19). E1 writes the B5 P0 slice on D5 afternoon (DEV-1 E1-D5P-03), and its judgement-targeted cases aren't shown to you before the live run. Don't tune the reviewer prompt on them. The reviewer prompt is frozen from the 15:00 `b5` run. If it must change afterwards, the 18:00 recordings are made with reviewer auto-runs off, and the `b5` live part is rerun and re-adjudicated on D6 morning, before `release-1`.
- **What a review binds to** (errata 2026-12-19). After a draft or Architect result, submit the dependent review with `input.proposalId`: it reviews that stored proposal's document, check run, gate evidence and stored effective policy (`JobContext.proposal`, resolved by E4 at submission), before or after Apply. A user's "Run review" on a saved version sends `versionId`. Pass the validated findings to `deps.store.saveFindings()` as `ComputedFinding[]`; the adapter attaches the job's own target (`proposal_id` or `version_id`, CONTRACTS §9 `findings`), so the pipeline never names one. G10's `alternatives` job binds the same way.

<a id="e3-d4-04"></a>
### E3-D4-04 · Pattern cards batch C (1.5 h)

Use 30 minutes to finish the patterns still missing from the required minimum (about 18–20 in all), reviewed by E2. Protect the other 60 minutes for the probe or work displaced by it. Second reviews of E1's cards have their own evening slots in [the daily plan](./DAILY-PLAN.md) §2. No extra cards are scheduled.

## 10. Day 5 · checks, live trials and demo recordings

Day 5 morning runs 09:00–14:00, with the rc-1 checkpoint at 14:00. E4 prepares T1 in E4-D5A-03 and promotes rc-1 from 14:00 to 15:00. Live work starts at 15:00 if qualified.

<a id="e3-d5a-01"></a>
### E3-D5A-01 · Retrieval (T-22) and tool-use (T-23) checks (3 h)

You authored these checks alongside the pipelines on D3–D4; today you run them against E4's frozen B8 labels, fix and rerun.

- **T-22:**
  - every available mandatory fact is supplied after context trimming;
  - incompatible facts (right service, wrong deployment mode) have no binding and are excluded;
  - no-evidence controls abstain.
- **T-23:**
  - zero disallowed dispatches for invalid plans, including a valid prefix or an uncatalogued claim ID;
  - no raw model text reaches SSE, history or the cache;
  - every applied Architect change carries current G3/G4/G9 evidence and a matching base, basis and requirement revision;
  - a drifted Architect apply returns `E_PROOF_STALE`, including a drift of the surge chip alone (same head, different basis).
- **G6 false-rejection fixtures:** identifiers with digits, legitimate qualitative words.
- **Commands:** `pnpm eval run --suite t22,t23` (REPO-AND-STANDARDS §6).

<a id="e3-d5a-02"></a>
### E3-D5A-02 · Probe findings and route decision (2 h)

- **Probe findings.** Apply the probe's capability matrix: strict schema vs JSON-only per route, refusal/finish signals, usage reporting, context limits, and how reported usage compared with the token estimate (an estimate only, never a reservation bound, §4). Adjust schemas or transport settings.
- **Route decision** (errata 2026-12-19). For candidates that passed the probe's deterministic bars, give blind rubric scores on the two fixed prompts per profile. E4 adds a second blind rating only for outputs where the route would change, about 10 minutes while the repeat `--suite all` run executes around 11:00. Write `MODEL_ROUTES` for T1, which is set at promotion, and confirm that every routed model's rate and bound (or `hardCaps`) are in `rates.json` before the 12:30 candidate commit.
- **Live case list** (moved to E3-D5P-02's 14:00–15:00 slot): the T-24 list for the release build (one uncached draft, Advisor answer, complete decision report and Architect proposal) and the B8 human-review sheet.
- **No paid calls before the opening entry** (finding 30). There are no tuning calls on a pre-staged T1. Paid calls start only after cutover step 5 has recorded the opening balance on D5 PM.
- **Probe fallback slot** (finding 31). If the approved VPN machine and a qualifying upper bound (§4) arrived only today, E3-PROBE-01's build and paid run happen in this slot too and must finish before cutover step 5 (about 14:30), because the probe's spend becomes the opening balance.
- **Late-access exception** (errata 2026-12-19). `rates.json` is built into the image, so the 12:30 candidate commit stays its cut-off for rc-1:
  - **Bound confirmed by 12:30.** Commit the card at 12:30, even if the probe hasn't run; rc-1 can route only models whose rate and bound (or `hardCaps`) are in that commit. The probe may then run until cutover step 5. Score the defaults' deterministic bars and rubric prompts as soon as their outputs exist; E4 adds a second rating only where a default would fail. `MODEL_ROUTES` is T1 environment, not image: E4 writes the final value before step 6 starts the app and reruns step 3's `--check-config`. A default that fails its bar gets `primary: null`. Candidates are compared on D6 before the 10:30 freeze if time allows, and can change a route only with `release-1` and its T-24 rerun.
  - **Bound confirmed after 12:30.** rc-1 can't use it, so T1's paid calls stay held on D5 (`E_RATES_UNCONFIRMED`). The probe may still run before step 5. The card and routes enter `release-1` at the D6 10:30 freeze, and every D5 live run moves to D6 on `release-1`: T-24, the three B1 drafts for T-10/T-11, the B5 live part and B8, plus the demo recordings. They run in the priority order of the late-access variant in [DAILY-PLAN.md](./DAILY-PLAN.md) Day 6, and whatever misses the 14:45 release-status decision is reported as not run (RISKS IR-12).

<a id="e3-d5p-01"></a>
### E3-D5P-01 · Uncached live trials on T1 (T-24) and B8 live runs (2 h, 15:00–17:00)

On the promoted release build, with a clean cache, run the T-24 cases, the three B1 drafts (T-10/T-11) and the B8 questions live. **Stagger the submissions** to the job limit of 10 LLM jobs per 10 minutes per session and IP (CONTRACTS §5.8; errata 2026-12-19): the B5 live part first at 15:00 (8 jobs), then T-24 and the B1 drafts at 15:11 (7 jobs), then B8 at 15:22 (6 jobs). The runner also treats a `429` as back-pressure (DEV-4 §4.4). Record trace IDs, tokens, latency and charged cost in `evidence/release/LIVE-TRIALS.md`. Probe outputs, fixtures and replays never count.

At 15:00, start with the live part of the B5 P0 slice, so its adjudication can begin at 16:00: `pnpm eval run --suite b5 --origin live --env t1`. It runs 8 review jobs (3 judgement-targeted flaws and 5 clean references), estimated at **$0.40** on Opus 5.5 from the evaluation bucket ([planning assumptions](./INTEGRATION-AND-TESTING.md#live-budget)). The runner scores recall; E1 adjudicates false positives at 16:00 (E1-D5P-03).

<a id="e3-d5p-02"></a>
### E3-D5P-02 · B8 scoring, prompt freeze and demo recordings (3 h: 14:00–15:00 and 17:00–19:00)

| Time | Work |
|---|---|
| 14:00–15:00 | While E4 promotes: prepare the live case list and the B8 sheet (moved from E3-D5A-02); check `MODEL_ROUTES`, `rates.json` and the recording routes on rc-1 with a fixture job in preview |
| 17:00–18:00 | With E4 as second reviewer, score B8 for faithfulness, relevance, useful completion and abstention against the frozen labels. Fix prompts, rerun every affected T-24 case, then freeze `prompts@<version>` |
| 18:00–19:00 | **Demo recordings.** Run each AI demo beat live once on T1 (draft, decision report, Architect explanation). For each succeeded job with all gates passed, call `POST /api/recordings` with a label and **publish** it for judges (`POST /api/recordings/:id/publish`). Then replay each one in a fresh judge session on a **fresh sample copy**: the digest matches, the evidence re-verifies, and its links and certificate resolve in that project (finding 26). Checkpoint C5P follows at 19:00 |

## 11. Day 6 · recheck and rehearse

<a id="e3-d6-01"></a>
### E3-D6-01 · Live recheck, re-recording and T-15 replay (3 h)

- **If `release-1`'s image differs from `rc-1`** (10:30–11:45, finding 32):
  - rerun **all** T-24 cases on `release-1`, so the live qualification evidence is on the final image;
  - **re-record and republish every** demo recording, because a recording binds to the release image ID, bundle digests and prompt version, and a stale one fails with `E_REPLAY_MISMATCH`.

  Any later image, prompt or bundle change repeats both and needs two fresh rehearsals (DEV-4 E4-D6-03 rebuild rule).
- **Late-access variant** (errata 2026-12-19). If the confirmed bound reached only `release-1`, nothing was recorded on D5, and the priority table in [DAILY-PLAN.md](./DAILY-PLAN.md) Day 6 replaces the rerun above. Run T-24's draft, report and Architect cases first (11:15–11:45), recording and publishing each passing job before rehearsal 1. Then run the Advisor answer, the three B1 drafts and T-15's two mismatch controls at 12:30, the B5 live part at 12:45 and B8 at 12:56, so no 10-minute window holds more than 10 LLM jobs. T-15's replays are rehearsal 1's.
- **T-15.** Replay each published recording in a fresh judge session on a fresh sample copy. The validated content and evidence links must equal the recording, excluding trace IDs, timings and the rewritten local IDs, with zero new ledger rows and no `live` spans. Also run two mismatch controls, an edited requirement and changed compare options, each of which must end `E_REPLAY_MISMATCH` without any live call.
- **Spend.** Reconcile with E4: T-16, with a demo reserve of at least $1.50.

<a id="e3-d6-02"></a>
### E3-D6-02 · AI-beat rehearsal (2 h)

Rehearse the draft, decision and Architect beats in **rehearsal 1 (11:45) and rehearsal 2 (13:30)**, both on the frozen `release-1` image, each in a fresh judge session on fresh sample copies, using "Replay recorded run" with the published recordings.

- **Zero new charges.** Check after each rehearsal that the ledger has no new rows and that no span has `origin: 'live'`. If E4 can block egress to the gateway on the T1 host firewall, do one rehearsal with it blocked.
- **Labels.** Every replayed panel shows "Replayed".
- **Fallbacks.** Prepare the fallback tab for each beat.

<a id="e3-probe-01"></a>
### E3-PROBE-01 · Build and run the isolated O-2/O-8 probe and route qualification (any day, 1 h, ≤ $1.00)

- **Build** `tools/probe` (moved here from Day 1):
  - a bounded runner that refuses to start unless `APP_ENV=spike`;
  - twenty synthetic prompts with pinned example engine outputs, five per profile (A§2.2, errata 2026-12-19). No prompt reuses a B8 question. The fast, design and explain prompts reuse the fixture scenarios (§6), so only the critic's five designs are new; none of those is a B5 case or a seeded reference:

    | Profile | Five prompts |
    |---|---|
    | fast | 3 `extract` (a flash-sale sentence, a workload sentence, a sentence with conflicting targets); 2 `advisor_plan` (a what-if, and a concept question worded unlike its card, with the concept catalog) |
    | design | 3 `topology` (three requirements in different domains); 2 `architect_moves` (a write bottleneck, a latency target) |
    | explain | 1 `report` (a pinned comparison; G8's substantiated pro and con for every option required); 1 `draft_explain`; 2 `advisor_answer` (a metric explanation, a concept answer); 1 `architect_explain`. With the other profiles, all nine task types are exercised |
    | critic | 5 `review` of designs you write for the probe: four with one known judgement issue each, one without. Bar: every finding valid (G1, G6, G7) on all five, **and** at least 3 of the 4 planted issues identified (right item and node). Valid but empty output fails |

  - a spend cap of $1.00 including retries for the probe and route qualification together, enforced through the same `budget.ts` reservation rule (§4);
  - **discovery and qualification** (A§2.2, A§10.2): read `GET /v1/models` and, if the key may read it, `GET /v1/model/info`.
    - **Header check first** (errata 2026-12-19). The first paid request is one bounded call: the shortest fast prompt on its default route. Before any other paid call, record which of `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id`, `x-litellm-call-id` and `x-litellm-response-cost` it carries.
      - An omitted attempt-count header is never read as 0. It means 0 only if the organisers confirm in writing that their proxy omits it exactly when no retry or fallback happened; E3 records that as `proxyHeaders` in `rates.json`.
      - Without the attempt-count headers (and no such confirmation), or without `x-litellm-model-id`, no attempt can qualify. Stop after this call, record every profile as "not qualified (headers)", and E4 escalates; the rest of the probe budget is not spent.
      - Without `x-litellm-call-id`, qualification continues, and settlement uses the no-call-ID evidence (§4).
    - Run the defaults on all twenty prompts first; they are also the O-2/O-8 check.
    - Then per profile run the A§2.2 candidates (at most two, in their listed order) on that profile's five prompts. Profiles go in the order critic, design, explain, fast, until the next reservation would exceed the cap. Record untested candidates as "not qualified (budget)", and candidates without a sourced rate as "not qualified (rates)".
    - Decide each candidate's family from `GET /v1/model/info` (underlying provider and model) or the organisers' deployment-to-model mapping, never from the name or `owned_by`, which is the same for all 14 listed models. If neither states it, record family independence as unverified (A RK-10).
    - **Attribution** (errata 2026-12-19). An attempt counts for the requested model only if `x-litellm-attempted-fallbacks` is 0 and `x-litellm-model-id` resolves to the requested model, through `/v1/model/info?litellm_model_id=` or, if the key can't read it, an organiser-confirmed deployment-to-model mapping recorded in `evidence/release/ACCESS.md` (E4-D1-07 request 5). Otherwise record it as served by another model; it never qualifies the requested one.
    - **Without either source** no attempt could qualify, so qualification is **blocked** before any paid call. Send nothing, record every profile as "not qualified (attribution)" and O-2/O-8 as "blocked: attribution unavailable", and E4 escalates request 5. With no qualified primary every AI profile stays blocked (A§2.2) until the evidence arrives and the probe runs.
    - **On the access day,** score the deterministic bars: schema and gate results, the critic's planted-issue count, latency and the proxy's cost per call. Commit every shortlisted candidate's sourced rate and bound to `rates.json` at once, so the 12:30 candidate commit on D5 has them.
    - **On D5 morning** (E3-D5A-02), give blind rubric scores on two fixed prompts per profile (design, explain, critic), only for candidates that passed. Then write `MODEL_ROUTES`: a primary per task (`null` if none qualified) and a fallback (`null` if none qualified).
  - **Report:** it writes a local report covering route and revision (if exposed), effective settings, schema acceptance, local validation result, refusal/finish signals, whether the attempt, call-ID and cost headers are present (without them every call settles `unknown`, §4), reported tokens versus the token estimate, latency, charged or reserved cost, and unknowns.
  - No public listener and no connection to preview.
- **Run** as soon as E4 confirms an approved Crest VPN machine **and** a qualifying upper bound (§4): confirmed rates with a confirmed billing bound (source 1), or an organiser-enforced hard cap of at most $1.00 on the probe key (source 2). A key-wide $10 cap does not bound a $1.00 probe (finding 25). Attribution evidence (a readable `GET /v1/model/info` or the organisers' mapping) is checked at discovery, before any paid call; without it the run stops there (the attribution bullets above).
  - **If neither exists:** do not send any call. Commit the dry run against the fixture transport, mark O-2/O-8 "blocked: rates unconfirmed", and E4 escalates to the organisers.
  - **Stop** the probe before T1 calls begin.
  - **Records:** keep the raw report and spend record on the Crest machine. Save a capability matrix (supported / unsupported / unknown per feature), route scores, aggregate latency and spend in `evidence/release/O2-capabilities.md`, with no prompts, responses, keys or identifiers. Do not publish it on Pages.
  - **Spend:** E4 reconciles the probe's settled and reserved charges into T1's opening balance.
- **Slot.** Follow [DAILY-PLAN §2](./DAILY-PLAN.md). Use 16:00–17:00 on the first eligible day; E3-D4-04 explicitly reserves this hour or the work it displaces. E3-D5A-02 handles rubric scoring, route selection and the D5 fallback if access arrives late. Apply §4's input and spending checks even on the first call.

## 12. Handoffs and test ownership

| You need | From | By | Fallback until it lands |
|---|---|---|---|
| Engine, sizer (`asBuilt`), scenarios (`ScenarioComputation`), enumerator with `ContinuationRecord` resume, G9 | E1 | D1–D5A | Your I1 fixtures (E3-D1-05); a stub sizer returning catalog defaults as `asBuilt` |
| Job runner with `JobContext` and the asynchronous `PipelineDeps` ports, SSE, tracing, ledger, prompt store, cache storage, recording routes with judge publishing | E4 | D3 (recordings D5A) | In-memory ports from E3-D1-02 |
| Knowledge v1 and retrieval; `evaluatePredicate`, `PolicyContext`, G4; B8 labels | E4 | D2; D4 | Fixture facts for the five reference systems |
| Confirmed rates with a confirmed billing bound (§4 source 1), or organiser-enforced hard caps (source 2) | E4 (organisers) | Before any paid call | Paid calls held (`E_RATES_UNCONFIRMED`); fixtures only |
| Attribution evidence: a readable `GET /v1/model/info`, or the organisers' deployment-to-model mapping (errata 2026-12-19) | E4 (organisers) | Before the probe's paid run | Qualification blocked, no probe spend; AI profiles blocked |
| Approved VPN machine; T1 (pre-staged by D5 14:00, then promoted) | E4 (organisers) | As soon as available; D5 PM | Fixtures only; mark live results blocked |

| You deliver | To | By |
|---|---|---|
| I1 result and scenario fixtures (E1 reviews) | E1, E2 | D1 13:00 |
| `LLMClient` with fixture transport, reservation rule and ports | E4 | D1 18:00 |
| Draft pipeline (fixture) with checked proposals and clarifications | E4, E2 | D3 18:00 |
| Advisor v1, report, Architect agent (four modes), reviewer | E2, E4 | D3–D4 |
| T-22/T-23 results; probe findings | E4 (eval) | D5 14:00 |
| T-24 live evidence; frozen prompts; demo recordings, published for judges | E4, E2 | D5 19:00 (re-recorded on D6 if the image changes) |

**Thresholds you own:** T-08, T-09 (runtime gates), T-10 (draft validity), T-15, T-23, T-24; **shared:** T-11 (with E4), T-16 (with E4), T-18 (P0 slice: the live run, with E1's adjudication), T-22 (with E4), T-20/T-21 (P1).
