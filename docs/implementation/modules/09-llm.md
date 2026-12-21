# 09 · LLM gateway and live AI (LLM)

> **Module guide** · owner **E3** · area: Intelligence · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The one door to a model: `LLMClient`, its decorators and budget reservations, the fixture and direct transports, rates and routes, and the live qualification work that turns fixtures into evidence: the isolated probe, T-24 trials, the prompt freeze and the demo recordings.

## 1. Scope

| | |
|---|---|
| **Owns** | `packages/llm` (port, decorator chain, routes and task profiles, rates cards, cache key, upper-bound reservations, token bounds, fixture and direct transports, the `LLM_PROVIDER` switch), `fixtures/llm/` and `pnpm fixtures:new`, `pnpm llm:try`, `tools/probe` and route qualification, the T-24 live trials, B8 live runs and scoring, the prompt freeze and the published demo recordings |
| **Paths** | `packages/llm/**`, `fixtures/llm/**`, `tools/probe/**` |
| **Not here** | Prompts and pipelines ([AI assistant](./10-ai-assistant.md), [AI decisions](./13-ai-decisions.md)); the ledger, span and cache storage ([Jobs](./08-jobs.md)); the gateway key and host details (never in Git) |
| **Design authority** | A§10.2, A§2.2, A§10.11–§10.12, D-04, D-05; CONTRACTS §3.7 (`LLMResult`), §3.8 (`RatesCard`), §8; [hackathon2_api_sop.md](../../hackathon2_api_sop.md) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `LLMClient.call<T>({ task, schema, messages, projectId, contextHash, promptVersion, retrievalManifest })` | CONTRACTS §8 | AI assistant, AI decisions |
| Fixture transport and the fixture library (`fixtures/llm/<task>/<scenarioId>/<attempt>.json`) | GD-8, CONTRACTS §10 check 1 | Every AI module, CI and the preview |
| Rates, bounds and routes per task profile | CONTRACTS §3.8 `RatesCard` | Jobs (ledger), Platform (`--check-config`) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Ledger, span, prompt-store and cache ports | [Jobs](./08-jobs.md) | CONTRACTS §8 | The in-memory ports from LLM-02 |
| Confirmed rates with a billing bound, or organiser hard caps; attribution evidence | Organisers, through E4 | [client specification](#llm-client-specification) | Paid calls held (`E_RATES_UNCONFIRMED`); fixtures only |
| Approved VPN machine, then T1 | Organisers, through [Platform](./01-platform.md) | A§4.7 | Fixtures only; live results marked blocked |

## 3. Working independently

- Every AI module runs on the fixture transport in local development, CI and the preview; a missing fixture fails with `E_FIXTURE_MISSING`, never silently goes live.
- To try a prompt on a real model before gateway access, use your own key with `LLM_TRANSPORT=direct` and `LLM_PROVIDER=openai`; `pnpm llm:try` refuses the gateway ([AGENTS.md](https://github.com/meet-sukhadiya-142/systemcraft/blob/main/AGENTS.md)).
- **OpenAI routes** (errata 2026-12-21). The team uses OpenAI for now. With `LLM_PROVIDER=openai`, the routes are those of [A§2.2](../../ARCHITECTURE.md#22-technique-assessment): `gpt-6-luna` (fast), `gpt-6.2-sol` (design, explain) and `gpt-6.3-astra` at medium effort (critic), replacing the gateway's haiku, sonnet and opus. The next slice that touches `provider.ts` adds these models to `config/rates.openai.json` with a named source, updates the example `OPENAI_MODEL_ROUTES` in `.env.example`, and adds the optional route field `reasoningEffort`. The gateway routes are unchanged.
- Never send manual or ad hoc prompts to the gateway; the team shares one $10 budget.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [LLM-01](#llm-01) | AI and job contract review | E3 | 1 h | D1 | landed (Day 1 line) | E3-D1-01 |
| [LLM-02](#llm-02) | `packages/llm`: port, decorators and transports | E3 | 3 h | D1 | landed (Day 1 line) | E3-D1-02 |
| [LLM-03](#llm-03) | Fixture library v1 | E3 | 2 h | D1 | landed (Day 1 line) | E3-D1-03 |
| [LLM-04](#llm-04) | Build and run the isolated O-2/O-8 probe and route qualification | E3 | 1 h | any day | planned | E3-PROBE-01 |
| [LLM-05](#llm-05) | Probe findings and route decision | E3 | 2 h | D5 12:30 | planned | E3-D5A-02 |
| [LLM-06](#llm-06) | Uncached live trials on T1 (T-24) and B8 live runs | E3 | 2 h | D5 19:00 | planned | E3-D5P-01 |
| [LLM-07](#llm-07) | B8 scoring, prompt freeze and demo recordings | E3 | 3 h | D5 19:00 | planned | E3-D5P-02 |
| [LLM-08](#llm-08) | Live recheck, re-recording and T-15 replay | E3 | 3 h | D6 | planned | E3-D6-01 |

## 5. Tests and thresholds

- **Owns:** T-15 (replay reproduces validated content and links), T-24 (uncached live draft, Advisor answer, decision report and Architect proposal on Crest).
- **Shares:** T-16 (spend ≤ $10 with ≥ $1.50 kept for the demo, with [Jobs](./08-jobs.md)).
- Pipeline-contract tests through the fixture transport; reservation tests (unknown rates, concurrent calls, a retry at the last reservation).

## 6. Reference

<a id="code-layout"></a>
### Code layout

The only package that talks to a model, the isolated probe and the synthetic fixtures.

```text
packages/llm/src/
  port.ts             LLMClient interface; LLMResult<T> (CONTRACTS §3.7)
  client.ts           decorator chain: authorise → route → trace → exact cache → attempts(reserve, timeout, transport) → parse → result
  routes.ts           MODEL_ROUTES parsing (task → {primary, fallback}), task profiles (A§2.2), output-token caps per task (A§10.2, client specification below)
  config/rates.json   non-secret rate and bound card (CONTRACTS RatesCard): per model a sourced rate and a confirmed billingBound
                      (overheadTokens, maxAttempts, servedBy), top-level hardCaps, each with source and date; values only from the
                      organisers or the proxy's GET /v1/model/info; null until then, and a missing bound holds paid calls
  cache-key.ts        digest of environment, project, pinned inputs, task, route/revision or fixture version, settings, prompt and schema versions,
                      canonical messages, tool definitions, bundle digests, run/comparison refs, retrieval manifest
  budget.ts           upper-bound reservation (client specification, below), reserve/settle/release via the ledger port with {jobId, attempt, task}
  tokens.ts           input-token upper bound: the route's tokenizer if available, else UTF-8 bytes + protocol overhead (client specification, below)
  transports/fixture.ts   fixtures/llm/<task>/<scenarioId>/<attempt>.json matcher; E_FIXTURE_MISSING
  transports/direct.ts    openai SDK, baseURL + key + CA from env; strict schema when supported, JSON-only fallback when not
  provider.ts         LLM_PROVIDER: gateway (rates.json, MODEL_ROUTES) or OpenAI for local testing (rates.openai.json,
                      OPENAI_MODEL_ROUTES, max_completion_tokens); nothing else branches on the provider
tools/probe/          bounded O-2/O-8 runner (APP_ENV=spike only), built in LLM-04 (was E3-PROBE-01)
fixtures/llm/         versioned synthetic responses (GD-8)
```

<a id="llm-client-specification"></a>
### LLM client specification (A§10.2)

**Connection.** Follow the [internal setup guide](../../hackathon2_api_sop.md), not a copied private endpoint. `LLM_BASE_URL` is the approved HTTPS origin without `/v1`. Set the SDK base to that origin plus `/v1` once; administrative paths such as `/key/info` are relative to the origin. Trust the mounted signing CA. Discover only the invitation's approved prefix; never translate aliases or downgrade TLS.

**Input guard.** Limit every fully assembled prompt to **100,000 input tokens**, even for a model with a larger window. Include system, user and history messages, schemas, tools and framing. For every possible serving route, use its verified tokenizer including framing or an organiser-confirmed upper bound such as `requestBytes + overheadTokens`. If the count or safe upper bound is above 100,000, cannot be established, or leaves too little context for the output cap, return `E_CONTEXT_LIMIT` before reservation and transport. Recheck the exact body on every probe, repair, retry and fallback. A spending cap does not prove prompt length.

**Rate selection.** Use one confirmed input/output pair per model for the accepted range. The [model list](../../pricing.html#tokens) is not a billing bound. Take the highest reachable input and output rates separately across possible serving models for a bound. USD per million tokens × tokens gives micro-USD; round the final reservation up once using decimal arithmetic. Prefer authoritative cost under the attempt-header rules below. Usage settlement requires the actual serving model and billed counts. Uncertain usage or identity stays unresolved unless reconciled authoritatively. A billed input above the verified ceiling is a bound violation, not a prompt to try another price.

**Call order.** Authorise scope (project grant) → route by task (`MODEL_ROUTES`) → open trace span → exact cache lookup → bounded attempts, each with an input check, budget reservation, timeout and transport call → local parse against the task's Zod schema → return `LLMResult<T>`; gates run in the pipeline afterwards. Only direct gateway attempts incur charges. The cache never bypasses authorisation or validation.

| Concern | Rule |
|---|---|
| Routing | Task profiles (A§2.2, errata 2026-12-19): **fast** `extract`, `advisor_plan`; **design** `topology`, `architect_moves`; **explain** `advisor_answer`, `report`, `draft_explain`, `architect_explain`; **critic** `review`. Defaults are haiku, sonnet, sonnet and opus (`Hack-C-haiku-5-5`, `Hack-C-sonnet-5-5`, `Hack-C-opus-5-5`, the highest-numbered listed alias of each line on 2026-12-19) until route qualification ([LLM-04](#llm-04)) picks among the A§2.2 candidates. Model IDs live only in `MODEL_ROUTES` (T1/probe env), e.g. `{"extract":{"primary":"Hack-C-haiku-5-5","fallback":null}, …}`. A `primary` of `null` means the profile has no qualified model: its tasks end `blocked` with `E_ROUTE_UNAVAILABLE` (A§2.2, errata 2026-12-19); with no qualified fallback, `fallback` is `null`.<br>**Discovery.** On `crest`, startup checks every routed model against `GET /v1/models` (no charge) and never refuses to start:<br>• if discovery fails, every AI profile is blocked;<br>• if one model is missing, a missing primary falls to its listed, qualified fallback, and otherwise that profile is blocked;<br>• the engine, scenarios and replays stay available;<br>• discovery retries every 60 s, and `/api/meta` reports `routesVerified`.<br>The probe (`spike`) still stops on a missing model |
| Settings | Low temperature only if supported; top-p at provider default; record effective settings; `seed` only when honoured; strict JSON Schema output when the route supports it, otherwise JSON-only mode with the **same** local validation |
| Output caps (A§10.2, adopted exactly) | `extract` 800; `advisor_plan` 300; `topology` 2,000; `architect_moves` 600; explanations and answers 1,500 (`advisor_answer`, `draft_explain`, `architect_explain`, `report`); `review` 1,500 output tokens. If O-2 shows a route cannot honour a cap, record it and raise an A change; do not change the table locally |
| Token budget (fitting, not billing) | For context selection only, `tokens.ts` may estimate UTF-8 bytes + 16 per message + 64 [GD-24]. Prefer omitting optional examples, then old history and nonessential facts in stable order. Never drop requirements, candidate IDs or required evidence. The final input guard above is mandatory; an estimate authorises neither the prompt nor the charge. |
| Retries | One retry owner: the client, not the SDK (set SDK `maxRetries: 0`). At most 2 transport retries on 429/5xx/transport errors, honouring `Retry-After` and the attempt deadline. The second retry uses the task's fallback route when one is set; a schema failure is repaired, never rerouted. **Each retry is a new paid attempt with its own reservation.** Validation repairs are separate (≤ 2 per job across stages) and are also reserved individually |
| Budget (T-16) | **A paid attempt is sent only if its reservation is a true upper bound** (A§10.2: "do not rely on the planning averages as caps"). Two sources qualify; otherwise see the row below |
| Upper-bound source 1: confirmed rates and a confirmed billing bound (errata 2026-12-19) | `reserve = ceil_to_µUSD(attempts × ((requestBytes + overheadTokens) × inputRate + outputCap × outputRate))`, using the highest rates among the models in the bound's `servedBy`, each of which needs a rate. It authorises a paid call **only when the organisers have confirmed** the bound for the routed model, and `config/rates.json` records it as that model's `billingBound` with source and date (CONTRACTS `RatesCard`):<br>• `overheadTokens`: billed input tokens per attempt ≤ request bytes + `overheadTokens`;<br>• `maxAttempts` (`attempts` above): the proxy's maximum billable attempts per call, including its own retries and fallbacks (1 if they are off for our key);<br>• `servedBy`: every model the proxy may answer with for that route (only the model itself when proxy fallbacks are off).<br>`requestBytes` is the UTF-8 length of the exact HTTP body sent, measured after serialisation and before sending; each retry or repair reserves its own body. Rates come from `config/rates.json` with a named source: the organisers, or the proxy's `GET /v1/model/info` (dated, `source: "litellm:model_info"`).<br>**Without that confirmation the formula is only an estimate:** it is recorded for headroom and display, but it never authorises dispatch. Confirmed prices alone don't bound billable tokens, and hidden formatting, proxy retries and fallbacks can exceed it |
| Upper-bound source 2: organiser-enforced hard caps (errata 2026-12-19) | The organisers confirm in writing that the keys have hard caps, with LiteLLM's budget reservation on **and** `fail_closed_budget_enforcement` enabled, which refuses a request whose estimated cost doesn't fit. Without fail-closed enforcement, LiteLLM's default hold "does not make a budget a hard ceiling". A `max_budget` shown by `GET /key/info` supports, but does not replace, that confirmation.<br>• **Per-class keys** (probe ≤ $1.00, non-demo ≤ $7.50, demo ≤ $1.50, matching the 85% line): each cap equals its spending class, so calls may run concurrently. The ledger reserves the estimate for headroom. `demo`-tagged calls use `LLM_API_KEY_DEMO`, and the probe has its own key.<br>• **A single key cap:** it authorises a call only if the cap is no larger than the headroom of the call's class. The attempt then reserves the whole remaining cap and runs alone. A key-wide $10 cap alone bounds nothing smaller, so such a call is held.<br>• **A model without a sourced rate is neither probed nor routed**, even under hard caps (errata 2026-12-19). It can't qualify ("not qualified (rates)"): every profile's route choice weighs cost, and settlement needs a rate when the cost header is missing.<br>• A proxy budget-exceeded error ends the attempt as `blocked` (`E_BUDGET_BLOCKED`) and is never retried.<br>• The caps are recorded as `hardCaps` in `config/rates.json` (`per_class` or `single_key`, `failClosed: true`, source and date) |
| Unbounded attempts | Without source 1 or source 2 the attempt is not sent: it returns `blocked` with `E_RATES_UNCONFIRMED`, and `BudgetSummary.ratesConfirmed` is `false`. This applies to the probe too |
| Reservation and settlement | The reservation is atomic in the shared ledger and carries `{jobId, attempt, task}`. A reservation that does not fit the headroom (or the non-demo 85% line) returns `blocked` without a transport call. **Every billable proxy attempt counts** (errata 2026-12-19). The final response's cost header and usage describe only the attempt that answered, so they settle a row only when `x-litellm-attempted-retries` and `x-litellm-attempted-fallbacks` are both present and 0: the proxy's `x-litellm-response-cost` when present (`costSource: 'proxy'`), otherwise reported usage × confirmed rates rounded up to µUSD (`'usage_rates'`). If either header is above 0 or missing, the row settles `unknown` at its full reservation (under source 1 it already covers `maxAttempts`; under source 2 the class cap bounds the spend), with the final attempt's cost and `x-litellm-call-id` stored; E4 resolves it by reservation ID and call ID against the organisers' spend logs. **An omitted header is never read as 0** unless `rates.json` records the organisers' `proxyHeaders` confirmation (errata 2026-12-19).<br>**No call ID: shared per-key coordination** (errata 2026-12-19). A response without `x-litellm-call-id` sets `gateway_keys.serialised_since` for its key (CONTRACTS §9), which every process and worker on T1 reads before a paid call. In serialised mode each paid call on that key:<br>1. takes the key's PostgreSQL session advisory lock, `pg_advisory_lock(42002, keyClassId)`, on one checked-out connection, waiting within the attempt deadline (a wait that reaches it ends the attempt under the normal deadline rule, with nothing sent or reserved);<br>2. captures the key's **starting spend** into the row (`key_spend_before_micro_usd`): `GET /key/info` when the key may read it, otherwise the last recorded `x-litellm-key-spend` for that key, which no other call can have moved while every call holds the lock;<br>3. reserves, sends, settles with the **ending spend** (`x-litellm-key-spend`, or `GET /key/info` after the response), then releases the lock. PostgreSQL releases it too if the process dies.<br>The change from starting to ending spend settles the row only when (a) both reads exist and come from the same source, (b) the change is positive and no larger than the reservation, and (c) **every earlier row on that key is already resolved** (errata 2026-12-19). **Ambiguous or delayed changes stay `unknown`** at the reservation until the organisers' per-key or per-request log resolves them: a zero change (the proxy may update spend later), a negative or larger change, and the call that revealed the missing header together with any call in flight beside it.<br>**A delayed charge lands in a later call's window**, so once any row on the key is unresolved, every later row on that key also stays `unknown` at its reservation, whatever its own change shows. Resolving the earlier row doesn't release them, because their windows may hold its charge. Settlement from spend changes resumes only for calls that start after E4 has reconciled every earlier row on that key from authoritative evidence, at a moment with no call in flight. Unresolved rows are listed in the eval report. The probe is one process with its own key, so an in-process lock is its shared lock. Record `x-litellm-model-group` as the span's `servedModel`, and keep the last `x-litellm-key-spend` for reconciliation ([CONTRACTS.md](../CONTRACTS.md) §3.8). Unknown usage stays reserved (`status: 'unknown'`), never zero. **Bound check:** a settled cost above its reservation, or, under source 1, more proxy attempts (1 + retries + fallbacks) than the bound's `maxAttempts`, marks the row `exceeded` (counted at the larger of its cost and its reservation), and every later paid attempt returns `blocked` with `E_BOUND_EXCEEDED` until the bound is re-confirmed with the organisers (source 1) or the cause is understood (source 2), a reviewed `rates.json` change records any new allowance, and E4 clears the row with a reason. Warn at 60%, keep the last 15% for `demo`-tagged calls, block any call that could exceed $10 |
| Cache | Exact key (§2 `cache-key.ts`); only admitted (validated) content is reusable; rejected attempts are diagnostics; no semantic reuse; a provider prompt cache, if any, is never assumed to be free or deterministic. The cache is **not** the demo mechanism: replays use explicit recordings ([CONTRACTS.md](../CONTRACTS.md) §5.13) |
| Results | `refused`, `incomplete` (truncated), `invalid` (schema), `blocked` (budget/context/rates), `error` (transport) are distinct; never parse a partial plan or execute tools on a refused/incomplete response |

**Fixture transport [GD-8].** `fixtures/llm/<task>/<scenarioId>/<attempt>.json` = `{ "match": { "task": "…", "scenarioId": "…", "promptVersion": "…" }, "status": "ok" | "refused" | "incomplete" | "invalid" | "error", "response": <task output JSON or raw text>, "usage": {"inputTokens": n, "outputTokens": n} | null }`.

- **Routing a job to a fixture.** The pipeline passes `scenarioId` through job tags (`fixture:<id>`), which the server sets at submission from `fixtures/llm/index.json`. You maintain the index; E4 implements the lookup ([Jobs: job system](./08-jobs.md#job-system)).
  - Text inputs map by `text:<SHA-256 of the normalised text>`.
  - Jobs without text map by `<kind>:<inputHash of the pinned version>`, then `<kind>:default`.
  - Anything else becomes `fixture:unknown`.
- **No match.** An unmatched request returns `E_FIXTURE_MISSING`. It never switches silently to `direct` and never pretends to understand arbitrary prompts.
- **Accounting.** Every attempt records `origin: 'fixture'` and `costMicroUsd: 0`.

**Fixtures vs replay recordings.**

- **Fixtures** are synthetic text you author, for local, preview and CI.
- **Replay recordings** ([CONTRACTS.md](../CONTRACTS.md) §5.13) are verified **live** runs on the release build, replayed only when the user explicitly chooses "Replay recorded run". They are labelled `origin: 'replay'`.
- The replay path never constructs a transport call. A digest mismatch fails with `E_REPLAY_MISMATCH` and never goes live.

## 7. Slice specifications

<a id="llm-01"></a>
<a id="e3-d1-01"></a>
### LLM-01 · AI and job contract review (1 h, during the freeze)

*Was E3-D1-01 · assignee E3 · landed on the Day 1 line*

Review [CONTRACTS.md](../CONTRACTS.md) §3.6–§3.8 (knowledge, AI artefacts, jobs, events, traces, budget) and §8 (`PipelineDeps`, pipeline signatures). Confirm the LLM schema denylist (§10 check 9) and that no output schema carries a numeric metric, verdict, ranking or URL field.

<a id="llm-02"></a>
<a id="e3-d1-02"></a>
### LLM-02 · `packages/llm`: port, decorators and transports (3 h)

*Was E3-D1-02 · assignee E3 · landed on the Day 1 line*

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

<a id="llm-03"></a>
<a id="e3-d1-03"></a>
### LLM-03 · Fixture library v1 (2 h)

*Was E3-D1-03 · assignee E3 · landed on the Day 1 line*

Write synthetic fixtures for `extract`, `topology` and `advisor_plan` covering the flash-sale requirement, I1 and the three sample systems: success, refusal, truncation, invalid plan, schema-invalid output and missing usage. Add a small authoring helper (`pnpm fixtures:new <task> <scenarioId>`) that writes a skeleton validated against the task schema. Fixtures are synthetic text you author; never copies of live outputs.

<a id="llm-04"></a>
<a id="e3-probe-01"></a>
### LLM-04 · Build and run the isolated O-2/O-8 probe and route qualification (any day, 1 h, ≤ $1.00)

*Was E3-PROBE-01 · assignee E3 · due any day*

- **Build** `tools/probe` (moved here from Day 1):
  - a bounded runner that refuses to start unless `APP_ENV=spike`;
  - twenty synthetic prompts with pinned example engine outputs, five per profile (A§2.2, errata 2026-12-19). No prompt reuses a B8 question. The fast, design and explain prompts reuse the fixture scenarios ([LLM-03](#e3-d1-03)), so only the critic's five designs are new; none of those is a B5 case or a seeded reference:

    | Profile | Five prompts |
    |---|---|
    | fast | 3 `extract` (a flash-sale sentence, a workload sentence, a sentence with conflicting targets); 2 `advisor_plan` (a what-if, and a concept question worded unlike its card, with the concept catalog) |
    | design | 3 `topology` (three requirements in different domains); 2 `architect_moves` (a write bottleneck, a latency target) |
    | explain | 1 `report` (a pinned comparison; G8's substantiated pro and con for every option required); 1 `draft_explain`; 2 `advisor_answer` (a metric explanation, a concept answer); 1 `architect_explain`. With the other profiles, all nine task types are exercised |
    | critic | 5 `review` of designs you write for the probe: four with one known judgement issue each, one without. Bar: every finding valid (G1, G6, G7) on all five, **and** at least 3 of the 4 planted issues identified (right item and node). Valid but empty output fails |

  - a spend cap of $1.00 including retries for the probe and route qualification together, enforced through the same `budget.ts` reservation rule ([client specification](#llm-client-specification));
  - **discovery and qualification** (A§2.2, A§10.2): read `GET /v1/models` and, if the key may read it, `GET /v1/model/info`.
    - **Header check first** (errata 2026-12-19). The first paid request is one bounded call: the shortest fast prompt on its default route. Before any other paid call, record which of `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id`, `x-litellm-call-id` and `x-litellm-response-cost` it carries.
      - An omitted attempt-count header is never read as 0. It means 0 only if the organisers confirm in writing that their proxy omits it exactly when no retry or fallback happened; E3 records that as `proxyHeaders` in `rates.json`.
      - Without the attempt-count headers (and no such confirmation), or without `x-litellm-model-id`, no attempt can qualify. Stop after this call, record every profile as "not qualified (headers)", and E4 escalates; the rest of the probe budget is not spent.
      - Without `x-litellm-call-id`, qualification continues, and settlement uses the no-call-ID evidence ([client specification](#llm-client-specification)).
    - Run the defaults on all twenty prompts first; they are also the O-2/O-8 check.
    - Then per profile run the A§2.2 candidates (at most two, in their listed order) on that profile's five prompts. Profiles go in the order critic, design, explain, fast, until the next reservation would exceed the cap. Record untested candidates as "not qualified (budget)", and candidates without a sourced rate as "not qualified (rates)".
    - Decide each candidate's family from `GET /v1/model/info` (underlying provider and model) or the organisers' deployment-to-model mapping, never from the name or `owned_by`, which is the same for all 14 listed models. If neither states it, record family independence as unverified (A RK-10).
    - **Attribution** (errata 2026-12-19). An attempt counts for the requested model only if `x-litellm-attempted-fallbacks` is 0 and `x-litellm-model-id` resolves to the requested model, through `/v1/model/info?litellm_model_id=` or, if the key can't read it, an organiser-confirmed deployment-to-model mapping recorded in `evidence/release/ACCESS.md` ([PLT-07](./01-platform.md#plt-07) request 5). Otherwise record it as served by another model; it never qualifies the requested one.
    - **Without either source** no attempt could qualify, so qualification is **blocked** before any paid call. Send nothing, record every profile as "not qualified (attribution)" and O-2/O-8 as "blocked: attribution unavailable", and E4 escalates request 5. With no qualified primary every AI profile stays blocked (A§2.2) until the evidence arrives and the probe runs.
    - **On the access day,** score the deterministic bars: schema and gate results, the critic's planted-issue count, latency and the proxy's cost per call. Commit every shortlisted candidate's sourced rate and bound to `rates.json` at once, so the 12:30 candidate commit on D5 has them.
    - **On D5 morning** ([LLM-05](#llm-05)), give blind rubric scores on two fixed prompts per profile (design, explain, critic), only for candidates that passed. Then write `MODEL_ROUTES`: a primary per task (`null` if none qualified) and a fallback (`null` if none qualified).
  - **Report:** it writes a local report covering route and revision (if exposed), effective settings, schema acceptance, local validation result, refusal/finish signals, whether the attempt, call-ID and cost headers are present (without them every call settles `unknown`, §4), reported tokens versus the token estimate, latency, charged or reserved cost, and unknowns.
  - No public listener and no connection to preview.
- **Run** as soon as E4 confirms an approved Crest VPN machine **and** a qualifying upper bound ([client specification](#llm-client-specification)): confirmed rates with a confirmed billing bound (source 1), or an organiser-enforced hard cap of at most $1.00 on the probe key (source 2). A key-wide $10 cap does not bound a $1.00 probe (finding 25). Attribution evidence (a readable `GET /v1/model/info` or the organisers' mapping) is checked at discovery, before any paid call; without it the run stops there (the attribution bullets above).
  - **If neither exists:** do not send any call. Commit the dry run against the fixture transport, mark O-2/O-8 "blocked: rates unconfirmed", and E4 escalates to the organisers.
  - **Stop** the probe before T1 calls begin.
  - **Records:** keep the raw report and spend record on the Crest machine. Save a capability matrix (supported / unsupported / unknown per feature), route scores, aggregate latency and spend in `evidence/release/O2-capabilities.md`, with no prompts, responses, keys or identifiers. Do not publish it on Pages.
  - **Spend:** E4 reconciles the probe's settled and reserved charges into T1's opening balance.
- **Slot.** Follow [ROADMAP §2](../ROADMAP.md). Use 16:00–17:00 on the first eligible day; [KNW-11](./06-knowledge.md#knw-11) explicitly reserves this hour or the work it displaces. [LLM-05](#llm-05) handles rubric scoring, route selection and the D5 fallback if access arrives late. Apply §4's input and spending checks even on the first call.

<a id="llm-05"></a>
<a id="e3-d5a-02"></a>
### LLM-05 · Probe findings and route decision (2 h)

*Was E3-D5A-02 · assignee E3 · due D5 12:30*

- **Probe findings.** Apply the probe's capability matrix: strict schema vs JSON-only per route, refusal/finish signals, usage reporting, context limits, and how reported usage compared with the token estimate (an estimate only, never a reservation bound, §4). Adjust schemas or transport settings.
- **Route decision** (errata 2026-12-19). For candidates that passed the probe's deterministic bars, give blind rubric scores on the two fixed prompts per profile. E4 adds a second blind rating only for outputs where the route would change, about 10 minutes while the repeat `--suite all` run executes around 11:00. Write `MODEL_ROUTES` for T1, which is set at promotion, and confirm that every routed model's rate and bound (or `hardCaps`) are in `rates.json` before the 12:30 candidate commit.
- **Live case list** (moved to [LLM-07](#llm-07)'s 14:00–15:00 slot): the T-24 list for the release build (one uncached draft, Advisor answer, complete decision report and Architect proposal) and the B8 human-review sheet.
- **No paid calls before the opening entry** (finding 30). There are no tuning calls on a pre-staged T1. Paid calls start only after cutover step 5 has recorded the opening balance on D5 PM.
- **Probe fallback slot** (finding 31). If the approved VPN machine and a qualifying upper bound ([client specification](#llm-client-specification)) arrived only today, [LLM-04](#llm-04)'s build and paid run happen in this slot too and must finish before cutover step 5 (about 14:30), because the probe's spend becomes the opening balance.
- **Late-access exception** (errata 2026-12-19). `rates.json` is built into the image, so the 12:30 candidate commit stays its cut-off for rc-1:
  - **Bound confirmed by 12:30.** Commit the card at 12:30, even if the probe hasn't run; rc-1 can route only models whose rate and bound (or `hardCaps`) are in that commit. The probe may then run until cutover step 5. Score the defaults' deterministic bars and rubric prompts as soon as their outputs exist; E4 adds a second rating only where a default would fail. `MODEL_ROUTES` is T1 environment, not image: E4 writes the final value before step 6 starts the app and reruns step 3's `--check-config`. A default that fails its bar gets `primary: null`. Candidates are compared on D6 before the 10:30 freeze if time allows, and can change a route only with `release-1` and its T-24 rerun.
  - **Bound confirmed after 12:30.** rc-1 can't use it, so T1's paid calls stay held on D5 (`E_RATES_UNCONFIRMED`). The probe may still run before step 5. The card and routes enter `release-1` at the D6 10:30 freeze, and every D5 live run moves to D6 on `release-1`: T-24, the three B1 drafts for T-10/T-11, the B5 live part and B8, plus the demo recordings. They run in the priority order of the late-access variant in [ROADMAP.md](../ROADMAP.md) Day 6, and whatever misses the 14:45 release-status decision is reported as not run (RISKS IR-12).

<a id="llm-06"></a>
<a id="e3-d5p-01"></a>
### LLM-06 · Uncached live trials on T1 (T-24) and B8 live runs (2 h, 15:00–17:00)

*Was E3-D5P-01 · assignee E3 · due D5 19:00*

On the promoted release build, with a clean cache, run the T-24 cases, the three B1 drafts (T-10/T-11) and the B8 questions live. **Stagger the submissions** to the job limit of 10 LLM jobs per 10 minutes per session and IP (CONTRACTS §5.8; errata 2026-12-19): the B5 live part first at 15:00 (8 jobs), then T-24 and the B1 drafts at 15:11 (7 jobs), then B8 at 15:22 (6 jobs). The runner also treats a `429` as back-pressure ([Evaluation: evaluation harness](./15-evaluation.md#evaluation-harness)). Record trace IDs, tokens, latency and charged cost in `evidence/release/LIVE-TRIALS.md`. Probe outputs, fixtures and replays never count.

At 15:00, start with the live part of the B5 P0 slice, so its adjudication can begin at 16:00: `pnpm eval run --suite b5 --origin live --env t1`. It runs 8 review jobs (3 judgement-targeted flaws and 5 clean references), estimated at **$0.40** on Opus 5.5 from the evaluation bucket ([planning assumptions](../INTEGRATION-AND-TESTING.md#live-budget)). The runner scores recall; E1 adjudicates false positives at 16:00 ([EVR-09](./15-evaluation.md#evr-09)).

<a id="llm-07"></a>
<a id="e3-d5p-02"></a>
### LLM-07 · B8 scoring, prompt freeze and demo recordings (3 h: 14:00–15:00 and 17:00–19:00)

*Was E3-D5P-02 · assignee E3 · due D5 19:00*

| Time | Work |
|---|---|
| 14:00–15:00 | While E4 promotes: prepare the live case list and the B8 sheet (moved from [LLM-05](#llm-05)); check `MODEL_ROUTES`, `rates.json` and the recording routes on rc-1 with a fixture job in preview |
| 17:00–18:00 | With E4 as second reviewer, score B8 for faithfulness, relevance, useful completion and abstention against the frozen labels. Fix prompts, rerun every affected T-24 case, then freeze `prompts@<version>` |
| 18:00–19:00 | **Demo recordings.** Run each AI demo beat live once on T1 (draft, decision report, Architect explanation). For each succeeded job with all gates passed, call `POST /api/recordings` with a label and **publish** it for judges (`POST /api/recordings/:id/publish`). Then replay each one in a fresh judge session on a **fresh sample copy**: the digest matches, the evidence re-verifies, and its links and certificate resolve in that project (finding 26). Checkpoint C5P follows at 19:00 |

<a id="llm-08"></a>
<a id="e3-d6-01"></a>
### LLM-08 · Live recheck, re-recording and T-15 replay (3 h)

*Was E3-D6-01 · assignee E3 · due D6*

- **If `release-1`'s image differs from `rc-1`** (10:30–11:45, finding 32):
  - rerun **all** T-24 cases on `release-1`, so the live qualification evidence is on the final image;
  - **re-record and republish every** demo recording, because a recording binds to the release image ID, bundle digests and prompt version, and a stale one fails with `E_REPLAY_MISMATCH`.

  Any later image, prompt or bundle change repeats both and needs two fresh rehearsals ([EVR-13](./15-evaluation.md#e4-d6-03) rebuild rule).
- **Late-access variant** (errata 2026-12-19). If the confirmed bound reached only `release-1`, nothing was recorded on D5, and the priority table in [ROADMAP.md](../ROADMAP.md) Day 6 replaces the rerun above. Run T-24's draft, report and Architect cases first (11:15–11:45), recording and publishing each passing job before rehearsal 1. Then run the Advisor answer, the three B1 drafts and T-15's two mismatch controls at 12:30, the B5 live part at 12:45 and B8 at 12:56, so no 10-minute window holds more than 10 LLM jobs. T-15's replays are rehearsal 1's.
- **T-15.** Replay each published recording in a fresh judge session on a fresh sample copy. The validated content and evidence links must equal the recording, excluding trace IDs, timings and the rewritten local IDs, with zero new ledger rows and no `live` spans. Also run two mismatch controls, an edited requirement and changed compare options, each of which must end `E_REPLAY_MISMATCH` without any live call.
- **Spend.** Reconcile with E4: T-16, with a demo reserve of at least $1.50.
