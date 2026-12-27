# 09 · AI gateway and providers (LLM, KEY)

> **In one line:** the only door to a language model. One client (`LLMClient`) sends every AI request through the official `openai` SDK to one configured OpenAI-compatible endpoint, so switching between the Crest LiteLLM gateway and a developer's own OpenAI key is a configuration change, not a code change. It reserves spend before every paid call under an app-side hard cap, settles it afterwards, and serves fixtures where no live model is allowed. In the extended release a workspace can bring its own endpoint and key.
>
> Area: Intelligence · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** increment 1 is built: [LLM-01](#llm-01) to [LLM-03](#llm-03) (the call chain with retries, fallback, cache key and the bound-source gate, the fixture transport and library v1, `pnpm fixtures:new`) and the [LLM-04](#llm-04) probe with its dry run (`pnpm probe --dry-run`). The live slices (the probe's paid run, LLM-05 to LLM-08) wait for an approved Crest machine, a bound source and the team's go-ahead; LLM-09 and KEY-05 are not built; [KEY-01](#key-01) to [KEY-04](#key-04), workspace provider keys, are built early under D-50. See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

Every AI feature (draft, Advisor, decision report, reviewer, AI Architect) needs a model, but the brief's mandate is that the model only reasons and explains; every number comes from deterministic code. This module gives those features one bounded, observable, swappable model client. It keeps the team inside its shared $10 budget, refuses oversized prompts, validates every answer against a schema, and records every attempt for the trace. It also owns the fixture library that lets every AI module run in local development, CI and the preview with no key, and the live qualification work that turns fixtures into evidence. It serves AI decision intelligence (30%), and engineering and demo (10%) through reliable live runs and recordings. The extended part (old module 22) lets a workspace's owners and admins run its AI jobs on their own provider account.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| `ai/llm`: the port, the decorator chain, the fixture and direct transports | Prompts and pipelines ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| The one provider configuration (UR-1): endpoint origin, key, model routes, extra certificate authorities, token-limit parameter | Ledger, span, prompt and cache **storage** ([08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Task profiles and routes, the rates card, output caps, the input guard, the cache key, reservations and settlement | Real keys, the gateway origin and its host mapping: host env files only, never in Git ([01 Platform and operations](./01-platform-and-operations.md)) |
| The connection check and model discovery (`GET /v1/models`) | The shared limiter and `429` deferrals ([01 Platform and operations, OPS-03](./01-platform-and-operations.md#ops-03)) |
| `ai/fixtures/`, `pnpm fixtures:new`, `pnpm llm:try` | Job admission and the runner ([08](./08-jobs-events-and-tracing.md)) |
| `tools/probe`, route qualification, T-24 live trials, B8 live runs and scoring, the prompt freeze, published demo recordings | The settings framework and audit helper ([07 Settings and administration](./07-settings-and-administration.md)) |
| Strict spend accounting for organiser bound sources (advanced) | Replay storage and the replay runner ([08](./08-jobs-events-and-tracing.md#job-07)) |
| **Extended:** workspace provider keys: provider types, endpoint rules, sealed key store, key check, active provider, per-job key selection, settings screens | |

### 1.3 Functional requirements

**Core: the client and the provider configuration**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| LLM-FR-01 | offer one port, `LLMClient.call<T>`, that returns `LLMResult<T>` with distinct outcomes `ok`, `refused`, `incomplete`, `invalid`, `blocked` and `error` | Must | ARCHITECTURE §10.2, §10.12; CONTRACTS §3.7, §8 |
| LLM-FR-02 | answer from versioned fixtures when `LLM_TRANSPORT=fixture`, fail with `E_FIXTURE_MISSING` when none matches, and never switch to a live call silently | Must | GD-8 |
| LLM-FR-03 | send every live request through the official `openai` npm SDK to one OpenAI-compatible endpoint, using chat completions only and no provider-specific feature | Must | User request (UR-1); ARCHITECTURE §4.9 |
| LLM-FR-04 | select the provider by configuration only (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE`, `LLM_TOKEN_PARAM`), so that switching between the Crest gateway and an OpenAI key needs no code change | Must | User request (UR-1) |
| LLM-FR-05 | add configured certificate authorities to Node's default roots, never replace them, and never disable TLS verification | Must | User request (UR-1); ARCHITECTURE §12 |
| LLM-FR-06 | validate the AI configuration at startup per environment: the preview accepts only fixtures and holds no key; a direct transport needs every required variable; the old split variables are refused | Must | ARCHITECTURE §4.7; User request (UR-1) |
| LLM-FR-07 | check the connection and every routed model with `GET /v1/models` (no tokens), report `routesVerified`, block only the affected profiles, and retry discovery without refusing to start | Must | ARCHITECTURE §2.2; User request (UR-1) |
| LLM-FR-08 | route each task through its profile (fast, design, explain, critic) to a primary and an optional fallback model; a profile with no qualified primary ends its tasks `blocked` with `E_ROUTE_UNAVAILABLE` | Must | ARCHITECTURE §2.2 |
| LLM-FR-09 | refuse any fully assembled prompt above 100,000 input tokens, or whose size cannot be bounded, with `E_CONTEXT_LIMIT` before reservation and transport | Must | ARCHITECTURE §10.2 |
| LLM-FR-10 | cap output tokens per task through the configured token-limit parameter | Must | ARCHITECTURE §10.2 |
| LLM-FR-11 | own retries in the client: at most 2 transport retries, the second on the fallback route, each a new reserved attempt; at most 2 validation repairs per job | Must | ARCHITECTURE §10.2, §12.2 |
| LLM-FR-12 | reserve an upper-bound cost in the shared ledger before every paid attempt and send nothing when it does not fit | Must | ARCHITECTURE §10.2; T-16 |
| LLM-FR-13 | settle every attempt from the proxy's cost header when present, otherwise from reported usage × the configured rate, otherwise as `unknown` at its reservation | Must | User request (UR-1); ARCHITECTURE §10.2 |
| LLM-FR-14 | send a paid attempt only when the routed model has a sourced rate and an accepted bound source; otherwise return `blocked` with `E_RATES_UNCONFIRMED` | Must | ARCHITECTURE §10.2; errata 2026-12-19 |
| LLM-FR-15 | reuse only validated content through an exact, project-scoped cache key | Must | ARCHITECTURE §10.2 |
| LLM-FR-16 | use strict JSON Schema output where the route supports it, otherwise JSON-only mode, with the same local validation in both | Must | ARCHITECTURE §10.2 |
| LLM-FR-17 | keep keys out of the browser, logs, traces, prompt records, cache entries and errors | Must | ARCHITECTURE §12; User request (UR-1) |
| LLM-FR-18 | provide fixture library v1 and a fixture authoring helper | Must | GD-8 |
| LLM-FR-19 | report connection failures with an actionable reason (`tls`, `connect`, `timeout`, `auth`, `model_missing`) and never echo a secret | Should | User request (UR-1, proof of concept) |
| LLM-FR-20 | let a developer try a prompt on their own key locally through `pnpm llm:try` | Should | AGENTS.md |

**Core: live qualification and release evidence**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| LLM-FR-21 | run an isolated, capped probe ($1.00) that checks gateway headers and attribution and qualifies routes per profile | Should | ARCHITECTURE §2.2, §4.7 |
| LLM-FR-22 | apply the probe findings and record the route decision in `LLM_MODEL_ROUTES` with its evidence | Should | ARCHITECTURE §2.2 |
| LLM-FR-23 | run the uncached live trials (T-24), the B1 drafts and B8 on the release build and record their trace IDs, tokens, latency and cost | Must | T-24 |
| LLM-FR-24 | score B8, freeze the prompts and record and publish the demo recordings | Must | T-15; GD-26 |
| LLM-FR-25 | re-run the live cases and re-record when the release image changes, and prove replay (T-15) | Must | T-15 |

**Advanced: strict spend accounting**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| LLM-FR-26 | authorise paid attempts through an organiser-confirmed billing bound (source 1) or organiser hard caps (source 2), count every billable proxy attempt, serialise calls on a key without call IDs, and hold delayed charges as unknown | Should | ARCHITECTURE §10.2; errata 2026-12-19 |

**Extended: workspace provider keys**

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| KEY-FR-01 | publish the contracts and fixtures for provider keys and the AI provider routes | Later | CONTRACTS §12; D-44 |
| KEY-FR-02 | let a workspace override the platform endpoint and key with its own, under the same endpoint rules as `LLM_BASE_URL`, choosing a provider type but never model data | Later | D-44; User request (UR-1); PLATFORM §13.5 |
| KEY-FR-03 | accept only public HTTPS host names as endpoints, checked on save and on every connection, with no redirects | Later | PLATFORM §13.5 |
| KEY-FR-04 | seal keys at rest with AES-256-GCM bound to their workspace, credential and endpoint, and never return them | Later | PLATFORM §13.5 |
| KEY-FR-05 | check a key against the endpoint's model list before storing it | Later | PLATFORM §13.5 |
| KEY-FR-06 | keep one active provider per workspace, audited, applying to jobs created afterwards | Later | PLATFORM §13.5 |
| KEY-FR-07 | pin each job to one key at admission and never fall back to another key | Later | D-44 |
| KEY-FR-08 | record workspace-key spend outside the team budget, with per-job reservations and per-key limiter buckets | Later | PLATFORM §13.5 |
| KEY-FR-09 | provide the AI provider settings screen and "AI is not set up" states | Later | PLATFORM §13.5 |
| KEY-FR-10 | add personal keys, more providers, tenant model choice, re-sealing and workspace spend caps | Later (M2+) | PLATFORM §13.5 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| LLM-NFR-01 | Spend (T-16) | Total LLM spend ≤ $10 with ≥ $1.50 kept for `demo`-tagged calls; warn at 60%, block non-demo calls at 85% |
| LLM-NFR-02 | Spend accuracy | Every reservation is rounded **up** to the micro-USD; unknown usage is never recorded as zero |
| LLM-NFR-03 | Input size | No request above 100,000 input tokens is ever sent, including repairs, retries and fallbacks |
| LLM-NFR-04 | Security: secrets | A sentinel key appears nowhere except where it is configured (env) or sealed (extended): no log, trace, event, prompt record, cache entry, metric, response or error (M-01, boundary B7) |
| LLM-NFR-05 | Security: TLS | Certificate verification is never disabled; extra CAs add to the default roots |
| LLM-NFR-06 | Security: request forgery (extended) | An endpoint that resolves, or later re-resolves, to a non-public address is never connected to; redirects are never followed |
| LLM-NFR-07 | Cost of checks | The connection check and model discovery spend no tokens |
| LLM-NFR-08 | Availability | A failed discovery never stops the server; the engine, scenarios and replays stay available; discovery retries every 60 s |
| LLM-NFR-09 | Portability | The same image and code run against the Crest gateway and OpenAI; `openai@7` needs Node ≥ 22 (the repository pins Node 26 in `.nvmrc`); `openai@6` also runs on Node 20 |
| LLM-NFR-10 | Determinism of tests | Every AI module's tests run on fixtures with no network |
| LLM-NFR-11 | Observability | Every attempt has a span inserted `open` before the transport call, carrying its ledger ID |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `APP_ENV` | env var (owned by [01](./01-platform-and-operations.md)) | `local` | `local`, `preview`, `crest`; `spike` only in `tools/probe` | Which transports are allowed ([startup rules](#provider-configuration)) |
| `LLM_TRANSPORT` | env var | `fixture` | `fixture`, `direct`; `preview` accepts only `fixture` | Fixture library or live endpoint |
| `LLM_PRESET` | env var | `crest` | `crest`, `openai` | The provider type's non-secret defaults (`provider.ts` `PRESETS`): origin (`openai` only), token parameter, model routes. Explicit `LLM_*` values override them |
| `LLM_BASE_URL` | env var (confidential) | the preset's origin (`openai`: `https://api.openai.com`; `crest`: none, so required) | `https` origin with a host name; no path, trailing slash or `/v1` | The SDK base is `<origin>/v1`; administrative paths such as `/key/info` are relative to the origin. Never sent to the browser or logged |
| `LLM_API_KEY` | env var (secret) | absent | non-empty | The bearer token; redacted everywhere |
| `LLM_API_KEY_DEMO` | env var (secret) | absent | non-empty; absent on `local` and `preview` | Strict path only: `demo`-tagged calls use it under per-class hard caps ([source 2](#strict-spend-accounting)); absent → every call uses `LLM_API_KEY` |
| `LLM_MODEL_ROUTES` | env var | the preset's routes ([provider configuration](#provider-configuration)) | optional JSON override (`EffortRoutesOverride`), merged over the preset: flat profile keys `fast`, `design`, `explain`, `critic` → a route override the **medium** effort (the pre-effort shape); effort keys `low`, `medium`, `high`, `advanced` → a partial profile map overriding that effort's routes; `medium` wins a profile named by both. A route is `{ primary: string \| null, fallback: string \| null, reasoningEffort?: 'low' \| 'medium' \| 'high', output?: 'json_object' \| 'json_schema' \| 'text', outputCapFactor?: number (1–2) }` ([D3](#build-status), [D10](#build-status)); every non-null model needs a sourced rate | Effort × task profile → models |
| `LLM_CA_BUNDLE` | env var | absent | comma-separated paths of PEM files that exist and parse; a relative path is read from the workspace root | Extra CAs (the Crest `CDSYS-CA-bundle.crt`; a corporate root such as Zscaler) added to `tls.rootCertificates` |
| `NODE_EXTRA_CA_CERTS` | env var (read by Node at process start) | absent | one PEM path | Alternative to `LLM_CA_BUNDLE`; a change needs a recreated process |
| `LLM_TOKEN_PARAM` | env var | the preset's (`crest`: `max_tokens`; `openai`: `max_completion_tokens`) | `max_tokens` (Crest LiteLLM, per the SOP) or `max_completion_tokens` (current OpenAI models reject `max_tokens`) | Name of the output-cap parameter |
| `LLM_BUDGET_USD` | env var (shared with [08](./08-jobs-events-and-tracing.md)) | absent (required on `crest`; `pnpm llm:try` uses 10 when absent) | exactly 10 today ([08 P-3](./08-jobs-events-and-tracing.md#proposals-for-review)) | The app-side hard cap `L` |
| `LLM_DISCOVERY_RETRY_SEC` | env var | 60 | 10–600 | Period of discovery retries after a failure |
| `LLM_CHECK_TIMEOUT_SEC` | env var | 10 | 2–30 | Timeout of the connection check, discovery and (extended) key checks |
| `ai/llm/config/rates.json` | data file (built into the image) | every value `null` until sourced | CONTRACTS `RatesCard` | Rates per model name, bounds, hard caps, `proxyHeaders`, `appCap` ([P-1](#proposals-for-review), null until decided), `estimateOverheadTokens` 2,048 |
| Input guard | code constant (ARCHITECTURE §10.2) | 100,000 input tokens | — | `E_CONTEXT_LIMIT` |
| Output caps per task | code constant (ARCHITECTURE §10.2, adopted exactly) | see [client specification](#llm-client-specification) | — | Sent as `LLM_TOKEN_PARAM` |
| Transport retries; repairs per job | code constant (ARCHITECTURE §10.2, §12.2) | 2; 2 | — | M1 platform setting `llm.transportRetries` (2, 0–3) and `llm.requestTimeoutSec` (60, 10–120) |
| Task → profile map | code constant (ARCHITECTURE §2.2) | see [client specification](#llm-client-specification) | — | — |
| Fitting estimate | code constant (GD-24) | UTF-8 bytes + 16 per message + 64 | — | Context selection only, never a bound |
| Probe cap | code constant (ARCHITECTURE §4.7) | $1.00 including retries | — | `tools/probe` |
| `features.providerKeys` | platform setting (extended) | true | true or false | Turns workspace keys off |
| `ai.providers` | platform setting (extended) | every provider this deployment can reach | subset of `crest`, `openai` | Which provider types are offered |
| `ai.platformKey.enabled` | platform setting (extended) | true | true or false | false: AI needs a workspace key |
| `ai.endpointAllowlist` | platform setting (extended) | empty: any public host | host names | Restricts workspace endpoints |
| `ai.routes` | platform setting (extended) | per provider type: `crest` from `LLM_MODEL_ROUTES`; `openai` from the OpenAI routes of ARCHITECTURE §2.2 | that type's listed and rated models only; optional reasoning effort | Next job |
| `ai.effort` | workspace setting | `medium` | `low`, `medium`, `high`, `advanced` | Default effort of the workspace's AI jobs; owners and admins set it on the workspace settings page (D-48) |
| `ai.maxEffort` | platform setting | `high` on `APP_ENV=crest`, `advanced` elsewhere | `low`, `medium`, `high`, `advanced` | Highest effort any job may use; requests are clamped to it (D-48) |
| `limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin` | platform setting (extended) | 2; 60 | 1–8; 1–10,000 | Limiter buckets per workspace key |
| `limits.providerKeyChecksPer10Min` | platform setting (extended) | 5 | 1–20 | Key checks per workspace |
| `PROVIDER_KEYS_KEK` | env var (secret, extended) | absent | 32 bytes, base64; malformed → startup error | Seals workspace keys; absent → feature unavailable |
| `PROVIDER_KEYS_KEK_ID` | env var (extended) | `k1` | label | Stored with each sealed key, for rotation |

No default holds a secret, a URL or a host mapping. The Crest origin, its host mapping and the key come from the private invitation into host env files (mode 600).

### 1.6 Acceptance criteria

1. **Config-only switch** (LLM-FR-03, LLM-FR-04): the same build, started once with a Crest-style env file (`LLM_PRESET=crest`, so `max_tokens`) and once with an OpenAI-style env file (`LLM_PRESET=openai`, so `max_completion_tokens`), passes the connection check and completes one fixture-shaped live call against an endpoint double of each kind; no source file differs. The request URL contains exactly one `/v1`.
2. **Trust store** (LLM-FR-05): with `LLM_CA_BUNDLE` set to a test CA, a double signed by that CA **and** a double signed by a public root are both trusted; without it the first fails with reason `tls`.
3. **Startup** (LLM-FR-06): `preview` with any `LLM_API_KEY`, or with `LLM_TRANSPORT=direct`, refuses to start; `direct` without `LLM_API_KEY`, without `LLM_BASE_URL` on a preset that has no origin (`crest`), or on `crest` without `LLM_CA_BUNDLE` or `LLM_BUDGET_USD`, refuses to start; `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES` or `MODEL_ROUTES` present refuses to start with a message naming the replacement.
4. **Discovery** (LLM-FR-07): a routed model missing from `GET /v1/models` moves its profile to the listed qualified fallback, or blocks it; the server still starts; `/api/meta` reports `routesVerified`.
5. **Fixtures** (LLM-FR-02): a fixture hit returns its response with `origin: 'fixture'` and cost 0; an unmatched request returns `E_FIXTURE_MISSING`.
6. **Results** (LLM-FR-01): refusal and truncation surface as `refused` and `incomplete`; schema-invalid output surfaces as `invalid`.
7. **Input guard** (LLM-FR-09): 100,000 prompt tokens can proceed to the budget check; 100,001, or framing or a repair that crosses the limit, returns `E_CONTEXT_LIMIT` with no reservation or call.
8. **Budget** (LLM-FR-12, LLM-FR-14): a reservation that would exceed the cap returns `blocked` without a transport call; two concurrent attempts whose reservations together exceed the headroom give exactly one reservation; a transport error on the attempt that used the last headroom leaves its reservation in place and the retry is `blocked`, never sent; a `null` rate returns `E_RATES_UNCONFIRMED` with no transport call.
9. **Settlement** (LLM-FR-13): a response with `x-litellm-response-cost` settles at it (`costSource: 'proxy'`); a response without it settles at reported usage × the configured rate rounded up (`'usage_rates'`); a response without usage stays `unknown` at its reservation. Reservations round up to the micro-USD.
10. **No key leaks** (LLM-FR-17, M-01): a sentinel key used through a full fixture job and a failed live call appears in no log line, trace, event, prompt record, cache entry, response or error.
11. **Strict path** (LLM-FR-26): with `maxAttempts: 3`, a response with `x-litellm-attempted-retries: 1` settles `unknown` at its full reservation; the delayed-charge case gives committed spend $0.10, then $0.09, then $0.08.
12. **Live evidence** (LLM-FR-23–LLM-FR-25): T-24 passes on the release build; every published recording replays in a fresh judge sample copy with zero new ledger rows (T-15); the two mismatch controls end `E_REPLAY_MISMATCH` with no live call.
13. **Workspace keys** (KEY-FR-01–KEY-FR-09): an owner enters an OpenAI or Crest endpoint and key, the workspace's AI jobs run and are recorded on it, the key appears nowhere except as ciphertext, and no endpoint can reach a non-public address.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | Ledger, span, prompt-store and cache ports (PostgreSQL) | CONTRACTS §8 | In-memory ports from [LLM-02](#llm-02) |
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | Startup validation, `--check-config`, `/api/meta`, the env files, the CA mount, the cutover | REPO-AND-STANDARDS §5 | — |
| Uses | Organisers (through [PLT-07](./01-platform-and-operations.md#plt-07)) | Approved Crest network machine, then T1; key; CA bundle; rates and a bound or hard caps; attribution evidence | ARCHITECTURE §4.7 | Fixtures only; paid calls held (`E_RATES_UNCONFIRMED`); live results marked blocked |
| Uses (extended) | [07 Settings and administration](./07-settings-and-administration.md) | `ai.*`, `features.providerKeys`, `limits.*`, the audit helper | PLATFORM §13.4 | Code defaults of [ADM-02](./07-settings-and-administration.md#adm-02) |
| Uses (extended) | [01 Platform and operations, OPS-03](./01-platform-and-operations.md#ops-03) | Limiter buckets per key; deferral on `429` | PLATFORM §12.6 | One bucket for the platform key |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | `LLMClient.call<T>`, fixtures | CONTRACTS §8 | — |
| Used by | [08](./08-jobs-events-and-tracing.md) | Reservation amounts and settlement metadata | CONTRACTS §8 `LedgerReservation`, `LedgerSettlement` | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | Live trials, B8 scoring, recordings | INTEGRATION-AND-TESTING §5 | — |
| Used by (extended) | [08](./08-jobs-events-and-tracing.md) admission, every route that starts an AI job | `resolveJobKey`, `aiAvailable` | CONTRACTS §12.4 | Every job uses the platform key |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| LLM | Large language model |
| SDK | Software development kit; here the official `openai` npm package |
| OpenAI-compatible endpoint | Any server that speaks the OpenAI REST API under `<origin>/v1` (the Crest LiteLLM gateway, OpenAI itself) |
| LiteLLM | The proxy the organisers run as the Crest gateway; it adds `x-litellm-*` headers |
| Origin | Scheme and host (and port) of an endpoint, with no path, for example `https://api.openai.com` |
| CA | Certificate authority; a CA bundle is a PEM file of CA certificates |
| TLS | Transport Layer Security, the encryption behind HTTPS |
| Transport | What actually answers a call: `fixture` (files) or `direct` (the configured endpoint) |
| Task | One kind of model call (`extract`, `topology`, `review`, …) |
| Task profile | A group of tasks that share a model route: fast, design, explain, critic |
| Route | A profile's primary model, optional fallback and optional reasoning effort |
| Rates card | `ai/llm/config/rates.json`: per model name a sourced input and output rate, plus bounds |
| Reservation | A ledger row with an upper-bound cost written before a paid attempt |
| Settlement | Replacing a reservation with the known cost, or marking it `unknown` |
| App-side hard cap | The ledger's own limit `L` (`LLM_BUDGET_USD`); no paid attempt is sent if its reservation does not fit |
| Bound source | What makes a reservation a trusted upper bound: `billing_bound` (source 1), `hard_caps` (source 2), or `app_cap` if [P-1](#proposals-for-review) is accepted |
| Serialised mode | Strict path only: one paid call at a time on a key whose responses carry no call ID |
| Fixture | A synthetic, labelled response file used where no live model is allowed |
| Recording | A verified live run, replayed only on explicit request ([08](./08-jobs-events-and-tracing.md#job-07)) |
| Probe | The isolated, capped tool that checks the gateway and qualifies routes |
| µUSD | Micro-USD, one millionth of a US dollar |
| KEK | Key-encryption key (`PROVIDER_KEYS_KEK`), which seals workspace keys |
| AES-256-GCM | Authenticated encryption used to seal workspace keys |
| RLS | Row-level security in PostgreSQL |
| BYOK | "Bring your own key": the extended workspace provider keys |

<a id="code-layout"></a>
### 2.2 Code layout

The only package that talks to a model, the isolated probe and the synthetic fixtures.

```text
ai/llm/src/
  call.ts             LLMClient.call<T> (createCaller): route → exact cache → attempts (admit: allowance, reservation, prompt
                      record, open span → transport → settle or release) → parse → LLMResult<T>; retries and fallback;
                      the CallRecorder port module 08 implements with PostgreSQL (port.ts of the plan)
  memory.ts           in-memory recorder for tests and the probe
  transport.ts        what the chain needs from a transport: plan (route, input guard, bound gate, reservation) and send
  client.ts           `llm:try`: one plain-text attempt through the live transport under an in-memory budget
  provider.ts         the one provider configuration (UR-1): origin, key, routes, CA bundle, token parameter, read once at startup;
                      nothing else in the code base knows which provider it is talking to
  tls.ts              builds the undici Agent whose trust store is tls.rootCertificates + the LLM_CA_BUNDLE files
  routes.ts           LLM_MODEL_ROUTES parsing (profile → {primary, fallback, reasoningEffort?, output?}), the task → profile map
                      (ARCHITECTURE §2.2), output-token caps per task (ARCHITECTURE §10.2)
  rates.ts            the rates and bound card: rates, bound sources, the reservation formula, ratesConfirmed
  config/rates.json   non-secret rate and bound card (CONTRACTS RatesCard), keyed by model name, for every provider's models
  cache-key.ts        digest of origin, model or fixture scenario, task, prompt version, the pipeline's contextHash (pinned inputs,
                      runs, bundle digests), messages, retrieval manifest and effective settings
  budget.ts           in-memory cap for llm:try and the probe; jobs reserve in module 08's ledger through the recorder
  tokens.ts           input-token upper bound: UTF-8 bytes + protocol overhead; the fitting estimate (GD-24)
  check.ts            connection check and discovery: GET /v1/models, /v1/model/info, error reasons, retry classification
  transports/fixture.ts   ai/fixtures/<task>/<scenarioId>/<attempt>.json reader and matcher; text keys; E_FIXTURE_MISSING
  transports/live.ts      the configured endpoint: plan and send with settlement (cost header, usage × rate, else unknown)
  transports/direct.ts    openai SDK: baseURL = origin + '/v1', apiKey, fetch through tls.ts, maxRetries 0; chat completions only
  strict/             advanced: bound sources 1 and 2, proxy-attempt settlement, serialised mode (LLM-09, not built)
  credentials/        extended: endpoint rules, sealing, per-call setup for workspace keys (KEY-02, KEY-03, not built)
ai/llm/scripts/fixtures-new.ts   `pnpm fixtures:new`
tools/probe/          bounded probe and route qualification runner (APP_ENV=spike only), built in LLM-04
ai/fixtures/          versioned synthetic responses (GD-8), with index.json
```

<a id="provider-configuration"></a>
### 2.3 Provider configuration (UR-1)

**The idea.** There is one code path. The app builds one `OpenAI` client from five values and calls `client.chat.completions.create(…)` for every task. Only the values change between providers. This is proven by the team's proof of concept (one chat server whose tenants differ only in base URL, key, CA bundle, token parameter and model names; `GET /v1/models` as the free connection check).

**The values.** `LLM_PRESET` selects one column's non-secret defaults (`provider.ts` `PRESETS`); the secret and private values are always set explicitly.

| Variable | Crest LiteLLM gateway (`LLM_PRESET=crest`, the default) | Developer's own OpenAI key (`LLM_PRESET=openai`) |
|---|---|---|
| `LLM_BASE_URL` | `<Crest gateway origin from the private invitation>` | `https://api.openai.com` |
| `LLM_API_KEY` | `<team virtual key>` | `<developer's own key>` |
| `LLM_MODEL_ROUTES` | gateway models, e.g. `Hack-C-haiku-5-5` (fast), `Hack-C-sonnet-5-5` (design, explain), `Hack-C-opus-5-5` (critic) | OpenAI models of ARCHITECTURE §2.2: `gpt-6-luna` (fast), `gpt-6.2-sol` (design, explain), `gpt-6.3-astra` with `reasoningEffort: "medium"` (critic) |
| `LLM_CA_BUNDLE` | `<path to CDSYS-CA-bundle.crt>` (mounted read-only) | absent, or `<path to the corporate root>` on a laptop behind Zscaler |
| `LLM_TOKEN_PARAM` | `max_tokens` | `max_completion_tokens` |

The routes and token parameters are the preset defaults; `LLM_MODEL_ROUTES` overrides any profile of any effort (flat profile keys land on `medium`). Since the effort levels (D-48) a preset holds one route set **per effort** (`EffortRoutes`): the request's effort selects the set, and a null primary steps down to a lower effort, never up. The medium set is identical to the single route set of the table; the full effort tables are in [ARCHITECTURE §2.2](../../ARCHITECTURE.md#22-technique-assessment). Route values are confirmed by qualification ([LLM-04](#llm-04), [LLM-05](#llm-05)); every routed model needs a sourced rate in the rates card. On a Crest host, the gateway host name must also resolve, which the platform module supplies through the host's environment, never in Git ([01 Platform and operations](./01-platform-and-operations.md)).

**Building the client** (`provider.ts`, `tls.ts`, `transports/direct.ts`).

1. `baseURL = LLM_BASE_URL + '/v1'`, set once. Administrative paths are relative to the origin.
2. `apiKey = LLM_API_KEY`.
3. `maxRetries: 0` (the client owns retries) and a per-attempt timeout no later than the job's attempt deadline.
4. **Trust.** If `LLM_CA_BUNDLE` is set, read each file and build an undici `Agent` with `connect.ca = [...tls.rootCertificates, ...bundleFiles]`, and give the SDK a `fetch` that uses that dispatcher. Passing `ca` alone would **replace** Node's trust store, so the default roots are always included. Alternatively `NODE_EXTRA_CA_CERTS` adds one file at process start. Verification is never disabled.
5. **Request shape.** `{ model, messages, [LLM_TOKEN_PARAM]: outputCap, temperature?, response_format?, reasoning_effort? }`: `temperature` only if the route supports it, `response_format` strict JSON Schema when supported, otherwise JSON-only mode, `reasoning_effort` only when the route sets it ([P-7](#proposals-for-review)). Nothing else is provider-specific.
6. **SDK version.** Pin the exact `openai` version in the lockfile. `openai@7` needs Node ≥ 22 (the repository pins Node 26); `openai@6` runs on Node 20.

**Startup rules** (`provider.ts`, called from the platform's startup validation).

| `APP_ENV` | Allowed | Refused (startup error) |
|---|---|---|
| `preview` | `LLM_TRANSPORT=fixture` only; no LLM key or endpoint | `direct`; any of `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `LLM_MODEL_ROUTES`, `LLM_CA_BUNDLE` |
| `local` | `fixture` (default); `direct` with a developer's own key | `LLM_API_KEY_DEMO`; the team's gateway key must never be used here (working rule, see [P-6](#proposals-for-review)) |
| `crest` | `direct` only (the release; see [01 configuration and startup rules](./01-platform-and-operations.md#configuration-and-startup-rules)) | — |
| `spike` | `tools/probe` only; the server refuses it | — |
| Any | — | `direct` without `LLM_API_KEY`, or without `LLM_BASE_URL` when the preset has no origin; on `crest`, without `LLM_CA_BUNDLE` or `LLM_BUDGET_USD`; `LLM_PRESET` outside `crest`, `openai`; `LLM_MODEL_ROUTES` that is not valid JSON of the route shape; `LLM_BASE_URL` that is not an `https` origin with a host name, or has a path, trailing slash or `/v1`; `LLM_TOKEN_PARAM` outside its two values; a CA file that is missing or does not parse; `NODE_TLS_REJECT_UNAUTHORIZED=0`; any of the replaced variables `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES`, `MODEL_ROUTES` (the message names the new variable) |

Values are never printed; errors name the variable, not its value.

**Connection check and discovery** (`check.ts`).

- `GET /v1/models` with the key: no tokens, no cost, `LLM_CHECK_TIMEOUT_SEC` timeout.
- When `LLM_TRANSPORT=direct`, startup checks every routed model against the list and never refuses to start:
  - if discovery fails, every AI profile is blocked;
  - if one model is missing, a missing primary falls to its listed, qualified fallback, and otherwise that profile is blocked;
  - the engine, scenarios and replays stay available;
  - discovery retries every `LLM_DISCOVERY_RETRY_SEC`, and `/api/meta` reports `routesVerified` (`null` in simulated mode).
- The probe (`spike`) still stops on a missing model.
- **Error reasons** (proof of concept), logged without secrets and shown to operators:

  | Reason | Cause | Next check |
  |---|---|---|
  | `tls` | Certificate error (for example `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`) | Crest: `LLM_CA_BUNDLE` includes `CDSYS-CA-bundle.crt`. Public API behind Zscaler: include the corporate root |
  | `connect` | DNS or connection failure | Crest network or VPN; the approved host mapping; container name resolution |
  | `timeout` | No answer within the timeout | Network or VPN |
  | `auth` | `401` or `403` | The key and the approved model prefix |
  | `model_missing` | A routed model is not in the list | The exact model name; keep the profile blocked, never reroute silently |
  | `rate_limited` | `429` | Wait; check the key's limits |
  | `http` | Any other HTTP status (for example `400` "unsupported parameter `max_tokens`", a wrong `LLM_TOKEN_PARAM`) | The status and the provider's error code; set `LLM_PRESET=openai` or `max_completion_tokens` |
  | `config` | Client cannot be built (for example an unreadable CA file) | The named variable |

  Provider messages are never kept, because some echo the key; only the status and error code are.

<a id="llm-client-specification"></a>
### 2.4 LLM client specification (ARCHITECTURE §10.2)

This is the core path every call takes, whichever provider is configured.

**Connection.** Configure the endpoint as in [provider configuration](#provider-configuration). For the Crest gateway, follow the [internal setup guide](../../hackathon2_api_sop.md), not a copied private endpoint: discover only the invitation's approved prefix; never translate aliases or downgrade TLS.

**Input guard.** Limit every fully assembled prompt to **100,000 input tokens**, even for a model with a larger window.

- Include system, user and history messages, schemas, tools and framing.
- For every possible serving route, use its verified tokenizer including framing, or an organiser-confirmed upper bound such as `requestBytes + overheadTokens`.
- If the count or safe upper bound is above 100,000, cannot be established, or leaves too little context for the output cap, return `E_CONTEXT_LIMIT` before reservation and transport.
- Recheck the exact body on every probe, repair, retry and fallback. A spending cap does not prove prompt length.

**Rate selection.**

- Use one confirmed input/output pair per model for the accepted range. The [model list](../../pricing.html#tokens) is not a billing bound.
- Take the highest reachable input and output rates separately across possible serving models for a bound.
- USD per million tokens × tokens gives micro-USD; round the final reservation up once using decimal arithmetic.
- Usage settlement requires the actual serving model and billed counts. Uncertain usage or identity stays unresolved unless reconciled authoritatively.
- A billed input above the verified ceiling is a bound violation, not a prompt to try another price.

**Call order.** Authorise scope (project grant) → route by task (`LLM_MODEL_ROUTES`) → open trace span → exact cache lookup → bounded attempts, each with an input check, budget reservation, timeout and transport call → local parse against the task's Zod schema → return `LLMResult<T>`; gates run in the pipeline afterwards. Only direct attempts incur charges. The cache never bypasses authorisation or validation.

| Concern | Rule |
|---|---|
| Routing | Task profiles (ARCHITECTURE §2.2, errata 2026-12-19): **fast** `extract`, `advisor_plan`; **design** `topology`, `architect_moves`; **explain** `advisor_answer`, `report`, `draft_explain`, `architect_explain`; **critic** `review`.<br>Gateway defaults are haiku, sonnet, sonnet and opus (`Hack-C-haiku-5-5`, `Hack-C-sonnet-5-5`, `Hack-C-opus-5-5`, the highest-numbered listed alias of each line on 2026-12-19) until route qualification ([LLM-04](#llm-04)) picks among the ARCHITECTURE §2.2 candidates. OpenAI defaults are `gpt-6-luna`, `gpt-6.2-sol`, `gpt-6.2-sol` and `gpt-6.3-astra` at medium effort (errata 2026-12-21).<br>Model names live only in `LLM_MODEL_ROUTES`, e.g. `{"fast":{"primary":"<model>","fallback":null}, …}` (the flat form overrides `medium`; `{"high":{"critic":{…}}}` overrides one effort). A `primary` of `null` steps down to the next lower effort's route — the profile is `E_ROUTE_UNAVAILABLE` only when no effort from the requested one down has a route; with no qualified fallback, `fallback` is `null`. The route's `outputCapFactor` (1–2) multiplies the task's cap before `LLM_TOKEN_PARAM` is sent, and the effective cap is what the reservation covers.<br>Discovery verifies every effort's models; `/api/meta` reports `routesVerified` only when all are listed, and `aiEfforts`, the levels whose four profiles verified without stepping down.<br>Discovery details: see [provider configuration](#provider-configuration) |
| Settings | Low temperature only if supported; top-p at provider default; record effective settings; `seed` only when honoured; strict JSON Schema output when the route supports it, otherwise JSON-only mode with the **same** local validation |
| Output caps (ARCHITECTURE §10.2, adopted exactly) | `extract` 1,600 (errata 2026-12-25); `advisor_plan` 1,200 (errata 2026-12-26); `topology` 4,000 (errata 2026-12-25); `architect_moves` 600; explanations and answers 1,500 (`advisor_answer`, `draft_explain`, `architect_explain`, `report`); `review` 1,500 output tokens. Sent as `LLM_TOKEN_PARAM`. For reasoning models, `max_completion_tokens` caps reasoning and visible output together, so the per-call bound still holds; a response cut short by that cap is `E_INCOMPLETE_RESPONSE`. If the probe shows a route cannot honour a cap, record it and raise an ARCHITECTURE change; do not change the table locally |
| Token budget (fitting, not billing) | For context selection only, `tokens.ts` may estimate UTF-8 bytes + 16 per message + 64 (GD-24). Prefer omitting optional examples, then old history and nonessential facts in stable order. Never drop requirements, candidate IDs or required evidence. The final input guard is mandatory; an estimate authorises neither the prompt nor the charge |
| Retries | One retry owner: the client, not the SDK (`maxRetries: 0`). At most 2 transport retries on `429`, `5xx` and transport errors, honouring `Retry-After` and the attempt deadline. The second retry uses the task's fallback route when one is set; a schema failure is repaired, never rerouted. **Each retry is a new paid attempt with its own reservation.** Validation repairs are separate (≤ 2 per job across stages) and are also reserved individually. A budget rejection from the provider is never retried |
| Budget: the app-side hard cap (T-16) | Every paid attempt reserves first in the shared ledger ([08](./08-jobs-events-and-tracing.md#tracing-and-budget-ledger)), which never lets committed spend pass `L` = $10 and keeps the last 15% for `demo`-tagged calls. The reservation is atomic and carries `{jobId, attempt, task}`. A reservation that does not fit the headroom (or the non-demo 85% line) returns `blocked` without a transport call. Warn at 60% |
| Reservation amount | `reserve = ceil_to_µUSD(attempts × ((requestBytes + overheadTokens) × inputRate + outputCap × outputRate))`. `requestBytes` is the UTF-8 length of the exact HTTP body sent, measured after serialisation and before sending; each retry or repair reserves its own body. Rates come from the rates card with a named source. `attempts` and `overheadTokens` come from the bound source: under source 1 the confirmed `maxAttempts` and `overheadTokens`; otherwise 1 and `estimateOverheadTokens` (2,048) |
| Bound-source gate | A paid attempt is sent only if its reservation is a **trusted** upper bound (ARCHITECTURE §10.2: "do not rely on the planning averages as caps"). Accepted sources: **source 1** (organiser-confirmed billing bound) and **source 2** (organiser hard caps), both in [strict spend accounting](#strict-spend-accounting); and **`app_cap`** only if [proposal P-1](#proposals-for-review) is accepted. Without one, the attempt returns `blocked` with `E_RATES_UNCONFIRMED`, and `BudgetSummary.ratesConfirmed` is `false`. This applies to the probe too. **A model without a sourced rate is neither probed nor routed**, under any source |
| Settlement (core) | Settle every attempt by its reservation ID:<br>1. the proxy's `x-litellm-response-cost` when present (`costSource: 'proxy'`);<br>2. otherwise reported usage × the configured rate, rounded up to the µUSD (`'usage_rates'`), which is the normal case for OpenAI direct;<br>3. otherwise `unknown`, which keeps counting at the full reservation, never zero.<br>Record `x-litellm-model-group` as the span's `servedModel` when present. Under sources 1 and 2, the stricter attempt-header rules of [strict spend accounting](#strict-spend-accounting) apply before steps 1 and 2 |
| Cache | Exact key (`cache-key.ts`); only admitted (validated) content is reusable; rejected attempts are diagnostics; no semantic reuse; a provider prompt cache, if any, is never assumed to be free or deterministic. The cache is **not** the demo mechanism: replays use explicit recordings ([CONTRACTS](../CONTRACTS.md) §5.13) |
| Results | `refused`, `incomplete` (truncated), `invalid` (schema), `blocked` (budget, context, rates, route), `error` (transport) are distinct; never parse a partial plan or execute tools on a refused or incomplete response |
| Secrets | The key exists only in the server's environment (or, extended, sealed in the database) and in the SDK client's memory. pino redacts keys, prompts and raw responses; provider error bodies are reduced to a status and a code before they are logged |

<a id="strict-spend-accounting"></a>
### 2.5 Strict spend accounting (advanced; organiser bound sources)

A LiteLLM proxy can retry or fall back on its own, bill hidden formatting tokens, omit the headers that report this, and update a key's spend late. These rules make a reservation a true upper bound under those conditions. They apply when the trusted bound comes from the organisers (source 1 or 2). They are built in [LLM-09](#llm-09) with [JOB-09](./08-jobs-events-and-tracing.md#job-09), after the core path. If [P-1](#proposals-for-review) is accepted, the release can run on `app_cap` without them.

**Upper-bound source 1: confirmed rates and a confirmed billing bound** (errata 2026-12-19). The formula of the [client specification](#llm-client-specification) authorises a paid call **only when the organisers have confirmed** the bound for the routed model, and `config/rates.json` records it as that model's `billingBound` with source and date (CONTRACTS `RatesCard`):

- `overheadTokens`: billed input tokens per attempt ≤ request bytes + `overheadTokens`;
- `maxAttempts` (`attempts` in the formula): the proxy's maximum billable attempts per call, including its own retries and fallbacks (1 if they are off for our key);
- `servedBy`: every model the proxy may answer with for that route (only the model itself when proxy fallbacks are off). The reservation uses the highest rates among them, each of which needs a rate.

Rates come from the organisers or the proxy's `GET /v1/model/info` (dated, `source: "litellm:model_info"`). **Without that confirmation the formula is only an estimate:** it is recorded for headroom and display, but never authorises dispatch. Confirmed prices alone do not bound billable tokens, and hidden formatting, proxy retries and fallbacks can exceed it.

**Upper-bound source 2: organiser-enforced hard caps** (errata 2026-12-19). The organisers confirm in writing that the keys have hard caps, with LiteLLM's budget reservation on **and** `fail_closed_budget_enforcement` enabled, which refuses a request whose estimated cost does not fit. Without fail-closed enforcement, LiteLLM's default hold "does not make a budget a hard ceiling". A `max_budget` shown by `GET /key/info` supports, but does not replace, that confirmation.

- **Per-class keys** (probe ≤ $1.00, non-demo ≤ $7.50, demo ≤ $1.50, matching the 85% line): each cap equals its spending class, so calls may run concurrently. The ledger reserves the estimate for headroom. `demo`-tagged calls use `LLM_API_KEY_DEMO`, and the probe has its own key.
- **A single key cap** authorises a call only if the cap is no larger than the headroom of the call's class. The attempt then reserves the whole remaining cap and runs alone. A key-wide $10 cap alone bounds nothing smaller, so such a call is held.
- A model without a sourced rate is neither probed nor routed, even under hard caps: it cannot qualify ("not qualified (rates)"), because every profile's route choice weighs cost and settlement needs a rate when the cost header is missing.
- A proxy budget-exceeded error ends the attempt as `blocked` (`E_BUDGET_BLOCKED`) and is never retried.
- The caps are recorded as `hardCaps` in `config/rates.json` (`per_class` or `single_key`, `failClosed: true`, source and date). A card whose `hardCaps` lacks `failClosed: true` fails to load.

**Every billable proxy attempt counts** (errata 2026-12-19). The final response's cost header and usage describe only the attempt that answered. So under sources 1 and 2 they settle a row only when `x-litellm-attempted-retries` and `x-litellm-attempted-fallbacks` are both present and 0. If either is above 0 or missing, the row settles `unknown` at its full reservation (under source 1 it already covers `maxAttempts`; under source 2 the class cap bounds the spend), with the final attempt's cost and `x-litellm-call-id` stored; it is resolved later by reservation ID and call ID against the organisers' spend logs. **An omitted header is never read as 0** unless `rates.json` records the organisers' `proxyHeaders` confirmation.

**No call ID: shared per-key coordination** (errata 2026-12-19). A response without `x-litellm-call-id` sets `gateway_keys.serialised_since` for its key (CONTRACTS §9), which every process and worker on T1 reads before a paid call. In serialised mode each paid call on that key:

1. takes the key's PostgreSQL session advisory lock, `pg_advisory_lock(42002, keyClassId)`, on one checked-out connection, waiting within the attempt deadline (a wait that reaches it ends the attempt under the normal deadline rule, with nothing sent or reserved);
2. captures the key's **starting spend** into the row (`key_spend_before_micro_usd`): `GET /key/info` when the key may read it, otherwise the last recorded `x-litellm-key-spend` for that key, which no other call can have moved while every call holds the lock;
3. reserves, sends, settles with the **ending spend** (`x-litellm-key-spend`, or `GET /key/info` after the response), then releases the lock. PostgreSQL releases it too if the process dies.

The change from starting to ending spend settles the row only when (a) both reads exist and come from the same source, (b) the change is positive and no larger than the reservation, and (c) **every earlier row on that key is already resolved**.

**Ambiguous or delayed changes stay `unknown`** at the reservation until the organisers' per-key or per-request log resolves them: a zero change (the proxy may update spend later), a negative or larger change, and the call that revealed the missing header together with any call in flight beside it.

**A delayed charge lands in a later call's window.** Once any row on the key is unresolved, every later row on that key also stays `unknown` at its reservation, whatever its own change shows. Resolving the earlier row does not release them, because their windows may hold its charge. Settlement from spend changes resumes only for calls that start after every earlier row on that key has been reconciled from authoritative evidence, at a moment with no call in flight. Unresolved rows are listed in the evaluation report. The probe is one process with its own key, so an in-process lock is its shared lock. Keep the last `x-litellm-key-spend` for reconciliation ([CONTRACTS](../CONTRACTS.md) §3.8).

**Bound check.** A settled cost above its reservation, or, under source 1, more proxy attempts (1 + retries + fallbacks) than the bound's `maxAttempts`, marks the row `exceeded` (counted at the larger of its cost and its reservation). Every later paid attempt returns `blocked` with `E_BOUND_EXCEEDED` until the bound is re-confirmed with the organisers (source 1) or the cause is understood (source 2), a reviewed `rates.json` change records any new allowance, and the row is cleared with a reason ([08: strict ledger reconciliation](./08-jobs-events-and-tracing.md#strict-ledger-reconciliation)).

### 2.6 Fixtures and replay recordings

**Fixture transport** (GD-8). `ai/fixtures/<task>/<scenarioId>/<attempt>.json` = `{ "match": { "task": "…", "scenarioId": "…", "promptVersion": "…" }, "status": "ok" | "refused" | "incomplete" | "invalid" | "error", "response": <task output JSON or raw text>, "usage": {"inputTokens": n, "outputTokens": n} | null }`.

- **Routing a job to a fixture.** The pipeline passes `scenarioId` through job tags (`fixture:<id>`), which the server sets at submission from `ai/fixtures/index.json`. This module maintains the index; [08](./08-jobs-events-and-tracing.md#job-system) implements the lookup.
  - Text inputs map by `text:<SHA-256 of the normalised text>`.
  - Jobs without text map by `<kind>:<inputHash of the pinned version>`, then `<kind>:default`.
  - Anything else becomes `fixture:unknown`.
- **No match.** An unmatched request returns `E_FIXTURE_MISSING`. It never switches silently to `direct` and never pretends to understand arbitrary prompts.
- **Accounting.** Every attempt records `origin: 'fixture'` and `costMicroUsd: 0`.

**Fixtures vs replay recordings.**

- **Fixtures** are synthetic text the team authors, for local, preview and CI; never copies of live outputs.
- **Replay recordings** ([CONTRACTS](../CONTRACTS.md) §5.13) are verified **live** runs on the release build, replayed only when the user explicitly chooses "Replay recorded run". They are labelled `origin: 'replay'`.
- The replay path never constructs a transport call. A digest mismatch fails with `E_REPLAY_MISMATCH` and never goes live.

<a id="provider-keys-design"></a>
### 2.7 Workspace provider keys (extended)

The extended version of the same idea as [provider configuration](#provider-configuration): a workspace's owners and admins can override the platform's endpoint and key with their own, so that the workspace's AI jobs run on their account. Users choose a provider type and enter an endpoint and a key, never model data; internal routes choose the models. A job never switches silently between a workspace key and the platform key (D-44). Design authority: D-44 in [ARCHITECTURE §1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §13.5](../../PLATFORM-ARCHITECTURE.md#135-workspace-ai-provider-keys-d-44); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1).

**Components.**

| Component | Responsibility |
|---|---|
| Provider types | `crest` and `openai`, in code. For each: the internal routes from `ai.routes` (for `openai`, the OpenAI routes of [ARCHITECTURE §2.2](../../ARCHITECTURE.md#22-technique-assessment)), the rates card entries, and the token-limit parameter (`max_tokens` for `crest`, `max_completion_tokens` for `openai`). Where offered: `openai` with `LLM_TRANSPORT=direct`; `crest` only on `APP_ENV=crest`; neither on `preview`. Users enter the endpoint and key, never model data |
| Endpoint | The same form as `LLM_BASE_URL`: an origin, with `/v1` appended by the client (UR-1; see [P-5](#proposals-for-review)) |
| Endpoint rules | On save and on every connection: `https` on port 443, a host name (not an IP address), no credentials, query or fragment, and a host that resolves only to public unicast addresses (loopback, private, link-local including `169.254.169.254`, carrier-grade NAT, unique-local and multicast are refused). A custom DNS lookup on the HTTP agent pins each connection to the checked address. No redirects; TLS always verified; responses size-capped; `ai.endpointAllowlist` if set. With the fixture transport, only the form is checked |
| Key store | Seals a key with AES-256-GCM under `PROVIDER_KEYS_KEK`, with a fresh 12-byte nonce and the workspace ID, credential ID and endpoint as associated data, so a key can only ever be used with its own endpoint. Stores the endpoint (confidential, never logged), the last four characters, the status and the times. Replacing keeps the row; changing the endpoint needs the key again; removing deletes the row. Read routes select summary columns only |
| Key check | `GET <origin>/v1/models` with the key: no tokens, 10 s timeout. Every model the internal routes of that type use must be listed. Errors carry `details.reason` (`rejected`, `models_unavailable`) and never model names; the server log keeps those for operators. At most `limits.providerKeyChecksPer10Min` per workspace. A failed check stores nothing |
| Active provider | `workspaces.ai_provider`: `platform` (while `ai.platformKey.enabled`), or `crest` or `openai` with a valid key. Changes are audited and apply to jobs created afterwards |
| Job key selection | At admission, pins `key_source` and `credential_id`; resumed attempts keep the pin, and a continue job pins again. On each call: decrypt in memory, build the per-call client from the workspace's endpoint and key and the type's routes, rates and token parameter (the same `provider.ts` path as the platform key), call, discard. A provider `401` or `403` marks the key `invalid` and fails the job with `E_PROVIDER_KEY_INVALID`; a removed key fails it with `E_PROVIDER_KEY_REVOKED`. There is never a fallback to another key |
| Spend and limits | Ledger rows with the key class `workspace` and the credential ID, outside the team budget and the platform caps; per-job reservations still apply, settled from the cost header or usage × rate. Limiter buckets per key (`limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin`) |
| Screens | Settings → AI provider: the active provider; for each offered provider type an endpoint field and a password field for the key, "Check and save", the status (valid, invalid, last checked), the endpoint and the key's last four characters, "Use this provider" and "Remove"; the estimated spend this month. No model fields or model names anywhere. AI entry points show "AI is not set up for this workspace" when `aiAvailable` is false, with a settings link for owners and admins |

**Data.** `provider_credentials`; `workspaces.ai_provider`; `jobs.key_source` and `credential_id`; `budget_ledger.credential_id` and the key class `workspace` ([CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables)).

**API.** The AI provider routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes) (state, add or replace, check, remove, choose the active provider), and `409 E_PROVIDER_KEY_REQUIRED` on every route that starts an AI job. `resolveJobKey(ctx)` at admission → `{ keySource, credentialId, provider }`; `openCredential(job)` on the call path → a per-call setup (origin, key, routes, rates, token parameter); `aiAvailable` in `AiProviderState`.

**Access and tenant isolation.**

- Owners and admins manage keys. Members read only the active provider and `aiAvailable`. Platform administrators see only which provider a workspace uses (`admin_workspace_summary`).
- `provider_credentials` is under row-level security (RLS) by `workspace_id`, and a key is decrypted only in its job's own tenant context.
- Prompts still contain only the authorised project's data (ARCHITECTURE §10.3), whichever key carries them.

**Errors and failure handling.**

- `422 E_ENDPOINT_NOT_ALLOWED`, `422 E_PROVIDER_KEY_INVALID` (with `details.reason`), `503 E_PROVIDER_UNREACHABLE`, `429 E_RATE_LIMITED` on checks, `409 E_PROVIDER_KEY_REQUIRED`, and the job errors `E_PROVIDER_KEY_INVALID`, `E_PROVIDER_KEY_REVOKED` and `E_ENDPOINT_NOT_ALLOWED` (a saved endpoint that fails the rules at call time; the provider is then marked `invalid`).
- Provider error bodies are reduced to a status and a code before they are stored or logged, because some echo part of the key.
- Without a valid `PROVIDER_KEYS_KEK` (32 bytes, base64), the feature is unavailable: the routes return `404 E_FEATURE_DISABLED` and the screen says why. A malformed value is a startup error.

## 3. Implementation plan

### 3.1 How to work in this module

- **Fixtures first.** Every AI module runs on the fixture transport in local development, CI and the preview; a missing fixture fails with `E_FIXTURE_MISSING`, never silently goes live.
- **One code path.** Nothing outside `provider.ts` may branch on which provider is configured. A provider difference that cannot be expressed as one of the five values is a design change, not a code branch.
- **Trying a prompt on a real model** before gateway access: use your own OpenAI key on `local` with `LLM_TRANSPORT=direct` and `pnpm llm:try`. Never use the team's gateway key on a developer machine.
- **Never send manual or ad hoc prompts to the gateway**; the team shares one $10 budget. Paid calls go through the ledger only.
- **Secrets.** Never print, log or commit a key, the gateway origin, the host mapping or the CA bundle. Never disable TLS verification.
- **Build the screens (extended) against the KEY-01 fixtures**; the fixture transport answers key checks and calls, so every extended slice is built and tested without a real key. With no workspace key, every job keeps using the platform key, and `features.providerKeys` turns the feature off.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · One client, one configuration** | Every AI module runs on fixtures, and the same build talks to the Crest gateway or an OpenAI key by configuration only, under the app-side cap | [LLM-01](#llm-01), [LLM-02](#llm-02), [LLM-03](#llm-03) | Acceptance criteria 1–10 pass |
| **2 · Route qualification** | Gateway behaviour is known and each profile has a qualified route | [LLM-04](#llm-04), [LLM-05](#llm-05) | `LLM_MODEL_ROUTES` for T1 is written with its evidence, and every routed model has a sourced rate and bound |
| **3 · Live evidence and recordings** | The release build has live trials, B8 scores, frozen prompts and published recordings | [LLM-06](#llm-06), [LLM-07](#llm-07), [LLM-08](#llm-08) | T-24 and T-15 pass on the final image |
| **4 · Strict spend accounting (advanced)** | Reservations stay true upper bounds under proxy retries, missing headers and delayed charges | [LLM-09](#llm-09) | Acceptance criterion 11 passes |
| **5 · Workspace provider keys (extended)** | A workspace runs its AI jobs on its own endpoint and key | [KEY-01](#key-01), [KEY-02](#key-02), [KEY-03](#key-03), [KEY-04](#key-04) | Acceptance criterion 13 passes |
| **6 · More provider options (extended)** | Personal keys, more providers, re-sealing, workspace caps | [KEY-05](#key-05) | Each is specified before it is built |

Increments 2 and 3 make paid calls, so they need an accepted bound source. If [P-1](#proposals-for-review) is accepted, `app_cap` is enough. If it is not, and the organisers confirm a billing bound or hard caps, build increment 4 before the first paid call. If neither exists, paid calls stay held (`E_RATES_UNCONFIRMED`), and the live work is reported as blocked.

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [LLM-01](#llm-01) | AI and job contract review | 1 | LLM-FR-01 |
| [LLM-02](#llm-02) | `ai/llm`: port, decorators, transports and the provider configuration | 1 | LLM-FR-01, LLM-FR-03–LLM-FR-17, LLM-FR-19, LLM-FR-20 |
| [LLM-03](#llm-03) | Fixture library v1 | 1 | LLM-FR-02, LLM-FR-18 |
| [LLM-04](#llm-04) | Build and run the isolated probe and route qualification | 2 | LLM-FR-21 |
| [LLM-05](#llm-05) | Probe findings and route decision | 2 | LLM-FR-22 |
| [LLM-06](#llm-06) | Uncached live trials on T1 (T-24) and B8 live runs | 3 | LLM-FR-23 |
| [LLM-07](#llm-07) | B8 scoring, prompt freeze and demo recordings | 3 | LLM-FR-24 |
| [LLM-08](#llm-08) | Live recheck, re-recording and T-15 replay | 3 | LLM-FR-25 |
| [LLM-09](#llm-09) | Strict spend accounting (advanced) | 4 | LLM-FR-26 |
| [KEY-01](#key-01) | Contracts: provider keys and AI provider routes | 5 | KEY-FR-01 |
| [KEY-02](#key-02) | Endpoint rules, encrypted key store and key check | 5 | KEY-FR-02–KEY-FR-06 |
| [KEY-03](#key-03) | Per-job key selection, spend and limits | 5 | KEY-FR-07, KEY-FR-08 |
| [KEY-04](#key-04) | AI provider settings and "AI is not set up" states | 5 | KEY-FR-09 |
| [KEY-05](#key-05) | Personal keys, more providers, re-sealing and spend caps | 6 | KEY-FR-10 |

### 3.4 Slices

<a id="llm-01"></a>
#### LLM-01 · AI and job contract review

*Increment 1 · implements LLM-FR-01*

- **Goal.** The AI and job contracts are safe to build on before any code depends on them.
- **Needs.** The `contracts-v1` draft.
- **Build.** Review [CONTRACTS](../CONTRACTS.md) §3.6–§3.8 (knowledge, AI artefacts, jobs, events, traces, budget) and §8 (`PipelineDeps`, pipeline signatures).
- **Rules.** Confirm the LLM schema denylist (§10 check 9) and that no output schema carries a numeric metric, verdict, ranking or URL field.
- **Done when.** Contract check 9 is specified and every LLM output schema passes the denylist review.

<a id="llm-02"></a>
#### LLM-02 · `ai/llm`: port, decorators, transports and the provider configuration

*Increment 1 · implements LLM-FR-01, LLM-FR-03 to LLM-FR-17, LLM-FR-19, LLM-FR-20*

- **Goal.** One client answers every AI task from fixtures or from the one configured endpoint, under the app-side hard cap.
- **Needs.** [LLM-01](#llm-01); the platform's startup validation ([01](./01-platform-and-operations.md#configuration-and-startup-rules)).
- **Build.**
  1. `LLMClient.call<T>({ task, schema, promptVersion, retrievalManifest, messages, projectId, contextHash, tags })` returning `LLMResult<T>` (CONTRACTS §8 `LLMRequest<T>`: the task's Zod `schema` types the value), with the decorator chain of the [client specification](#llm-client-specification).
  2. `transports/fixture.ts`.
  3. `provider.ts`, `tls.ts` and `transports/direct.ts` as in [provider configuration](#provider-configuration): `baseURL = LLM_BASE_URL + '/v1'`, `apiKey = LLM_API_KEY`, the CA agent, `maxRetries: 0`, `LLM_TOKEN_PARAM`, chat completions only.
  4. The startup rules for every `APP_ENV`, including the refusal of the replaced variables.
  5. `check.ts`: the connection check, discovery with retries, `routesVerified`, and the error reasons.
  6. `routes.ts`, `tokens.ts`, `cache-key.ts`, `budget.ts` with the core reservation, settlement and bound-source gate.
  7. **Ports for [08](./08-jobs-events-and-tracing.md)** (CONTRACTS §8, errata 2026-12-21):
     - `BudgetLedgerPort { reserve(LedgerReservation: { jobId, attempt, task, model, microUsd, tag, keyClass: 'main' | 'demo', keySpendBeforeMicroUsd: number | null }) → { ok: true, reservationId } | { ok: false, code }; settle(id, cost | null, meta: LedgerSettlement: { spanId, costSource: 'proxy' | 'usage_rates' | null; gatewayKeySpendMicroUsd; proxyCallId; attemptedRetries; attemptedFallbacks; maxAttempts }); release(id) }`. The reservation ID is a `led_` ID. The job and attempt travel with every reservation, so spend reconciles from ledger rows even if a span is never flushed; the probe and the T1 opening row have no job.
     - `LlmSpanPort` (an LLM span is inserted `open` **before** the transport call and carries `ledgerId`).
     - `PromptStorePort` (redacted prompt record → `promptRef`, a `prm_` ID).
     - `LlmCachePort`.
     
     Provide in-memory implementations for tests; [JOB-03](./08-jobs-events-and-tracing.md#job-03) implements them with PostgreSQL.
  8. `pnpm llm:try` for `local` with `direct` only: it sends one prompt through the same client and ledger.
- **Rules.** Never disable TLS verification. Nothing outside `provider.ts` branches on the provider.
- **Tests.**
  - A fixture hit; `E_FIXTURE_MISSING`.
  - Refusal and truncation surface as `refused` and `incomplete`; schema-invalid output surfaces as `invalid`.
  - **Config-only switch:** one build, two env files, two endpoint doubles (one that requires `max_tokens`, one that rejects it). With the matching `LLM_TOKEN_PARAM`, both calls succeed and send the cap under the right name; with the wrong one, the provider's `400` surfaces as `error` and is not retried. The URL contains exactly one `/v1`.
  - **Trust store:** with `LLM_CA_BUNDLE` naming a test CA, a double signed by it and a double signed by a public root are both trusted; without it, the first fails with reason `tls`.
  - **Startup:** each refused case of the startup rules exits with a message naming the variable and never its value.
  - **Connection check:** `GET /v1/models` writes no ledger row; a missing routed model blocks only its profile (or moves to its qualified fallback) and the server keeps running.
  - **Budget:** a reservation that would exceed the cap returns `blocked` without a transport call.
  - **Unknown rates:** with a `null` rate, a direct attempt returns `blocked` / `E_RATES_UNCONFIRMED` and the transport is never invoked.
  - **No bound source:** a routed model with a sourced rate but no accepted bound source returns `blocked` / `E_RATES_UNCONFIRMED`; the transport is never invoked and only the estimate is recorded.
  - **Input guard:** with the transport double and a verified counter, 100,000 prompt tokens can proceed to the budget check. At 100,001, or when framing or a repair crosses the limit, `E_CONTEXT_LIMIT` makes no new reservation or call. Repeat for an unverified count under a hard spending cap.
  - **Concurrent calls:** two concurrent attempts whose reservations together exceed the headroom produce exactly one reservation, and the other is `blocked`.
  - **Retry at the last reservation:** a transport error on an attempt that used the last headroom leaves its reservation in place (uncertain charge), and the retry is `blocked`, never sent.
  - **Settlement:** with the cost header, `costSource: 'proxy'`; without it and with usage, usage × rate rounded up, `'usage_rates'`; without usage, `unknown` at the reservation.
  - Reservations round **up** to the micro-USD.
  - **No key leaks:** a sentinel key appears in no log line, span, prompt record, cache entry or error, including after a `401`.
- **Done when.** All tests pass on fixtures and doubles, and a developer's own OpenAI key passes the connection check through `pnpm llm:try` with no code change.
- **Status (provider layer built).** `ai/llm/src`: `provider.ts` (presets), `tls.ts`, `transports/direct.ts`, `check.ts`, `routes.ts`, `rates.ts` with `config/rates.json`, `tokens.ts`, `budget.ts` (in-memory) and `client.ts` (`createLlmClient().complete()`: route, input guard, rate gate, reservation, call, settlement, `refused` / `incomplete`). Backend: startup rules in `backend/src/core/config/env.ts`, discovery and `routesVerified` in `backend/src/core/llm/discovery.ts`, and the `llm` command (`pnpm llm:check`, `pnpm llm:try`). Tests: `ai/llm/test/llm.test.ts` against a local HTTPS endpoint double (config-only switch, one `/v1`, trust store, auth, sentinel key, settlement, blocks), plus the backend env and discovery tests. Verified live with a free check and one call on both the Crest gateway and OpenAI.
  - **Deviations to review.** (1) New `LLM_PRESET` (`crest` default, `openai`) supplies the token parameter, routes and the OpenAI origin, so `LLM_MODEL_ROUTES` is an optional, per-profile override and `LLM_BASE_URL` is optional for `openai`; `LLM_PROVIDER` stays refused. (2) `LLM_BUDGET_USD` is required on `crest` only. (3) Spend uses the rates card as the bound source with an in-memory, per-process cap until [JOB-03](./08-jobs-events-and-tracing.md#job-03) provides the ledger. (4) Extra failure reasons `rate_limited`, `http` and `config`. (5) The OpenAI rates in `rates.json` come from the team price table and still need a named public source.
  - **Completed** in the second pass ([build status](#build-status)): `LLMClient.call<T>` (`call.ts`) with validation, retries and fallback, `transports/fixture.ts`, `transports/live.ts`, `cache-key.ts`, the recorder port that module 08 implements with PostgreSQL, the bound-source gate and response formats. The demo key (`LLM_API_KEY_DEMO`) belongs to the strict path ([LLM-09](#llm-09)); the demo reserve is the ledger's ([08](./08-jobs-events-and-tracing.md#tracing-and-budget-ledger)).

<a id="llm-03"></a>
#### LLM-03 · Fixture library v1

*Increment 1 · implements LLM-FR-02, LLM-FR-18*

- **Goal.** Every AI module can be built and tested with no key and no network.
- **Needs.** [LLM-02](#llm-02)'s fixture transport.
- **Build.** Synthetic fixtures for `extract`, `topology` and `advisor_plan` covering the flash-sale requirement, I1 and the three sample systems: success, refusal, truncation, invalid plan, schema-invalid output and missing usage. A small authoring helper, `pnpm fixtures:new <task> <scenarioId>`, writes a skeleton validated against the task schema. Maintain `ai/fixtures/index.json`.
- **Rules.** Fixtures are synthetic text the team writes; never copies of live outputs.
- **Tests.** Each fixture validates against its task schema; contract check 1 passes.
- **Done when.** The draft and Advisor pipelines run end to end on these fixtures.

<a id="llm-04"></a>
#### LLM-04 · Build and run the isolated probe and route qualification

*Increment 2 · implements LLM-FR-21 · spend ≤ $1.00*

- **Goal.** The team knows how the gateway behaves and which model qualifies for each profile, for at most $1.00.
- **Needs.** [LLM-02](#llm-02), [LLM-03](#llm-03); an approved Crest network machine; a qualifying upper bound (below).
- **Build** `tools/probe`:
  - a bounded runner that refuses to start unless `APP_ENV=spike`;
  - twenty synthetic prompts with pinned example engine outputs, five per profile (ARCHITECTURE §2.2, errata 2026-12-19). No prompt reuses a B8 question. The fast, design and explain prompts reuse the fixture scenarios ([LLM-03](#llm-03)), so only the critic's five designs are new; none of those is a B5 case or a seeded reference:

    | Profile | Five prompts |
    |---|---|
    | fast | 3 `extract` (a flash-sale sentence, a workload sentence, a sentence with conflicting targets); 2 `advisor_plan` (a what-if, and a concept question worded unlike its card, with the concept catalog) |
    | design | 3 `topology` (three requirements in different domains); 2 `architect_moves` (a write bottleneck, a latency target) |
    | explain | 1 `report` (a pinned comparison; G8's substantiated pro and con for every option required); 1 `draft_explain`; 2 `advisor_answer` (a metric explanation, a concept answer); 1 `architect_explain`. With the other profiles, all nine task types are exercised |
    | critic | 5 `review` of designs written for the probe: four with one known judgement issue each, one without. Bar: every finding valid (G1, G6, G7) on all five, **and** at least 3 of the 4 planted issues identified (right item and node). Valid but empty output fails |

  - a spend cap of $1.00 including retries for the probe and route qualification together, enforced through the same `budget.ts` reservation rule ([client specification](#llm-client-specification));
  - **discovery and qualification** (ARCHITECTURE §2.2, §10.2): read `GET /v1/models` and, if the key may read it, `GET /v1/model/info`.
    - **Header check first** (errata 2026-12-19). The first paid request is one bounded call: the shortest fast prompt on its default route. Before any other paid call, record which of `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id`, `x-litellm-call-id` and `x-litellm-response-cost` it carries.
      - An omitted attempt-count header is never read as 0. It means 0 only if the organisers confirm in writing that their proxy omits it exactly when no retry or fallback happened; that is recorded as `proxyHeaders` in `rates.json`.
      - Without the attempt-count headers (and no such confirmation), or without `x-litellm-model-id`, no attempt can qualify. Stop after this call, record every profile as "not qualified (headers)", and escalate to the organisers; the rest of the probe budget is not spent.
      - Without `x-litellm-call-id`, qualification continues, and settlement uses the no-call-ID evidence ([strict spend accounting](#strict-spend-accounting)).
    - Run the defaults on all twenty prompts first; they are also the O-2/O-8 check.
    - Then per profile run the ARCHITECTURE §2.2 candidates (at most two, in their listed order) on that profile's five prompts. Profiles go in the order critic, design, explain, fast, until the next reservation would exceed the cap. Record untested candidates as "not qualified (budget)", and candidates without a sourced rate as "not qualified (rates)".
    - Decide each candidate's family from `GET /v1/model/info` (underlying provider and model) or the organisers' deployment-to-model mapping, never from the name or `owned_by`, which is the same for all 14 listed models. If neither states it, record family independence as unverified (ARCHITECTURE RK-10).
    - **Attribution** (errata 2026-12-19). An attempt counts for the requested model only if `x-litellm-attempted-fallbacks` is 0 and `x-litellm-model-id` resolves to the requested model, through `/v1/model/info?litellm_model_id=` or, if the key cannot read it, an organiser-confirmed deployment-to-model mapping recorded in `evidence/release/ACCESS.md` ([PLT-07](./01-platform-and-operations.md#plt-07) request 5). Otherwise record it as served by another model; it never qualifies the requested one.
    - **Without either attribution source** no attempt could qualify, so qualification is **blocked** before any paid call. Send nothing, record every profile as "not qualified (attribution)" and O-2/O-8 as "blocked: attribution unavailable", and escalate request 5. With no qualified primary every AI profile stays blocked (ARCHITECTURE §2.2) until the evidence arrives and the probe runs.
    - **When access arrives,** score the deterministic bars: schema and gate results, the critic's planted-issue count, latency and the proxy's cost per call. Commit every shortlisted candidate's sourced rate and bound to `rates.json` at once, so the rc-1 candidate commit has them.
    - Blind rubric scoring and the final `LLM_MODEL_ROUTES` follow in [LLM-05](#llm-05).
  - **Report:** a local report covering route and revision (if exposed), effective settings, schema acceptance, local validation result, refusal and finish signals, whether the attempt, call-ID and cost headers are present (without them every call settles `unknown` under the strict path), reported tokens versus the token estimate, latency, charged or reserved cost, and unknowns.
  - No public listener and no connection to the preview.
- **Run** once an approved Crest network machine **and** a qualifying upper bound exist: confirmed rates with a confirmed billing bound (source 1), an organiser-enforced hard cap of at most $1.00 on the probe key (source 2), or the app-side cap if [P-1](#proposals-for-review) is accepted. A key-wide $10 cap does not bound a $1.00 probe (finding 25). Attribution evidence (a readable `GET /v1/model/info` or the organisers' mapping) is checked at discovery, before any paid call; without it the run stops there.
- **Rules.**
  - **If no bound exists:** send no call. Commit the dry run against the fixture transport, mark O-2/O-8 "blocked: rates unconfirmed", and escalate to the organisers.
  - **Stop** the probe before T1 calls begin.
  - **Records:** keep the raw report and spend record on the Crest machine. Save a capability matrix (supported / unsupported / unknown per feature), route scores, aggregate latency and spend in `evidence/release/O2-capabilities.md`, with no prompts, responses, keys or identifiers. Do not publish it on Pages.
  - **Spend:** the probe's settled and reserved charges become T1's opening balance ([08](./08-jobs-events-and-tracing.md#tracing-and-budget-ledger)).
  - Apply the input and spending checks even on the first call.
- **Tests.** The dry run against fixtures completes and refuses to start outside `APP_ENV=spike`; the runner stops after the header-check call when attribution headers are missing (fixture double).
- **Done when.** The capability matrix and route scores are recorded, or the run is recorded as blocked with its reason.

<a id="llm-05"></a>
#### LLM-05 · Probe findings and route decision

*Increment 2 · implements LLM-FR-22*

- **Goal.** Each profile's route is decided from evidence and recorded where the release reads it.
- **Needs.** [LLM-04](#llm-04).
- **Build.**
  - **Probe findings.** Apply the probe's capability matrix: strict schema vs JSON-only per route, refusal and finish signals, usage reporting, context limits, and how reported usage compared with the token estimate (an estimate only, never a reservation bound). Adjust schemas or transport settings.
  - **Route decision** (errata 2026-12-19). For candidates that passed the probe's deterministic bars, give blind rubric scores on two fixed prompts per profile (design, explain, critic). A second person gives a blind rating only for outputs where the route would change. Write `LLM_MODEL_ROUTES` for T1, which is set at promotion: a primary per profile (`null` if none qualified) and a fallback (`null` if none qualified). Confirm that every routed model's rate and bound (or `hardCaps`) are in `rates.json` before the rc-1 candidate commit.
- **Rules.**
  - **No paid calls before the opening entry** (finding 30). There are no tuning calls on a pre-staged T1. Paid calls start only after cutover step 5 has recorded the opening balance.
  - **Late probe** (finding 31). If the approved machine and a qualifying bound arrive late, [LLM-04](#llm-04)'s build and paid run happen within this slice too, and must finish before cutover step 5, because the probe's spend becomes the opening balance.
  - **Late access** (errata 2026-12-19). `rates.json` is built into the image, so the rc-1 candidate commit is its cut-off for rc-1.
    - **Bound confirmed before the rc-1 commit.** Commit the card with rc-1, even if the probe has not run; rc-1 can route only models whose rate and bound (or `hardCaps`) are in that commit. The probe may then run until cutover step 5. Score the defaults' deterministic bars and rubric prompts as soon as their outputs exist; a second rating is needed only where a default would fail. `LLM_MODEL_ROUTES` is T1 environment, not image: write the final value before cutover step 6 starts the app and rerun step 3's `--check-config`. A default that fails its bar gets `primary: null`. Candidates are compared before the `release-1` freeze if time allows, and can change a route only with `release-1` and its T-24 rerun.
    - **Bound confirmed after the rc-1 commit.** rc-1 cannot use it, so T1's paid calls stay held on rc-1 (`E_RATES_UNCONFIRMED`). The probe may still run before step 5. The card and routes enter `release-1` at its freeze, and every live run moves to `release-1`: T-24, the three B1 drafts for T-10/T-11, the B5 live part and B8, plus the demo recordings. They run in the late-access priority order, and whatever misses the release-status decision is reported as not run (RISKS IR-12).
- **Done when.** `LLM_MODEL_ROUTES` for T1 exists with its evidence, `--check-config` prints each routed model's bound source, and the live case list and B8 sheet are handed to [LLM-07](#llm-07).

<a id="llm-06"></a>
#### LLM-06 · Uncached live trials on T1 (T-24) and B8 live runs

*Increment 3 · implements LLM-FR-23*

- **Goal.** The release build is proven on the live model with real traces and costs.
- **Needs.** [LLM-05](#llm-05); the promoted release build on T1 with the opening balance recorded.
- **Build.** On the promoted release build, with a clean cache, run the T-24 cases (one uncached draft, Advisor answer, complete decision report and Architect proposal), the three B1 drafts (T-10/T-11) and the B8 questions live. Record trace IDs, tokens, latency and charged cost in `evidence/release/LIVE-TRIALS.md`.
- **Rules.**
  - **Stagger the submissions** to the job limit of 10 LLM jobs per 10 minutes per session and IP address (CONTRACTS §5.8; errata 2026-12-19): the B5 live part first (8 jobs), then T-24 and the B1 drafts 11 minutes later (7 jobs), then B8 another 11 minutes later (6 jobs). The runner also treats a `429` as back-pressure ([18: evaluation harness](./18-evaluation-and-release.md#evaluation-harness)).
  - Start with the live part of the B5 P0 slice, so its adjudication can begin early: `pnpm eval run --suite b5 --origin live --env t1`. It runs 8 review jobs (3 judgement-targeted flaws and 5 clean references), estimated at **$0.40** on Opus 5.5 from the evaluation bucket ([planning assumptions](../INTEGRATION-AND-TESTING.md#live-budget)). The runner scores recall; a second person adjudicates false positives ([EVR-09](./18-evaluation-and-release.md#evr-09)).
  - Probe outputs, fixtures and replays never count.
- **Done when.** Every T-24 case has a live trace ID, tokens, latency and cost recorded.

<a id="llm-07"></a>
#### LLM-07 · B8 scoring, prompt freeze and demo recordings

*Increment 3 · implements LLM-FR-24*

- **Goal.** Prompts are frozen on scored evidence, and the demo can be replayed without a live call.
- **Needs.** [LLM-06](#llm-06); the recording routes ([JOB-07](./08-jobs-events-and-tracing.md#job-07)).
- **Build**, in order:
  1. While the build is promoted: prepare the live case list and the B8 sheet; check `LLM_MODEL_ROUTES`, `rates.json` and the recording routes on rc-1 with a fixture job in preview.
  2. With a second reviewer, score B8 for faithfulness, relevance, useful completion and abstention against the frozen labels. Fix prompts, rerun every affected T-24 case, then freeze `prompts@<version>`.
  3. **Demo recordings.** Run each AI demo beat live once on T1 (draft, decision report, Architect explanation). For each succeeded job with all gates passed, call `POST /api/recordings` with a label and **publish** it for judges (`POST /api/recordings/:id/publish`). Then replay each one in a fresh judge session on a **fresh sample copy**: the digest matches, the evidence re-verifies, and its links and certificate resolve in that project (finding 26). Checkpoint C5P follows.
- **Done when.** B8 is scored, prompts are frozen, and every demo recording is published and replays in a fresh judge sample copy.

<a id="llm-08"></a>
#### LLM-08 · Live recheck, re-recording and T-15 replay

*Increment 3 · implements LLM-FR-25*

- **Goal.** The live evidence and recordings match the final release image.
- **Needs.** [LLM-07](#llm-07).
- **Build.**
  - **If `release-1`'s image differs from `rc-1`** (finding 32):
    - rerun **all** T-24 cases on `release-1`, so the live qualification evidence is on the final image;
    - **re-record and republish every** demo recording, because a recording binds to the release image ID, bundle digests and prompt version, and a stale one fails with `E_REPLAY_MISMATCH`.

    Any later image, prompt or bundle change repeats both and needs two fresh rehearsals ([EVR-13](./18-evaluation-and-release.md#evr-13) rebuild rule).
  - **Late-access variant** (errata 2026-12-19). If the confirmed bound reached only `release-1`, nothing was recorded on rc-1, and the late-access priority order replaces the rerun above: T-24's draft, report and Architect cases first, recording and publishing each passing job before rehearsal 1; then the Advisor answer, the three B1 drafts and T-15's two mismatch controls; then the B5 live part; then B8, so no 10-minute window holds more than 10 LLM jobs. T-15's replays are rehearsal 1's.
  - **T-15.** Replay each published recording in a fresh judge session on a fresh sample copy. The validated content and evidence links must equal the recording, excluding trace IDs, timings and the rewritten local IDs, with zero new ledger rows and no `live` spans. Also run two mismatch controls, an edited requirement and changed compare options, each of which must end `E_REPLAY_MISMATCH` without any live call.
  - **Spend.** Reconcile T-16, with a demo reserve of at least $1.50.
- **Done when.** T-15 and T-16 pass on the final image.

<a id="llm-09"></a>
#### LLM-09 · Strict spend accounting (advanced)

*Increment 4 · implements LLM-FR-26. Split out of the old LLM-02 so the core client stays simple; needed only under organiser bound sources 1 or 2.*

- **Goal.** A reservation stays a true upper bound even when the proxy retries, falls back, omits headers or charges late.
- **Needs.** [LLM-02](#llm-02); [JOB-09](./08-jobs-events-and-tracing.md#job-09).
- **Build** (`ai/llm/src/strict/`): the rules of [strict spend accounting](#strict-spend-accounting): sources 1 and 2 in the card loader (with `failClosed: true` required), per-class keys with `LLM_API_KEY_DEMO`, the single-key rule, attempt-header settlement with `proxyHeaders`, serialised mode with `pg_advisory_lock(42002, keyClassId)` and key-spend capture, the delayed-charge rule, and the bound check with `E_BOUND_EXCEEDED`.
- **Tests.**
  - **Proxy retries:** with `maxAttempts: 3`, the reservation is three single-attempt bounds. A response with `x-litellm-attempted-retries: 1` settles `unknown` at the full reservation, with its call ID and final cost stored, never at the final cost alone; one with both attempt headers at 0 settles at its reported cost; one reporting 3 retries (4 attempts) marks the row `exceeded`, and the next paid attempt returns `blocked` / `E_BOUND_EXCEEDED`.
  - **Hard-cap authorisation:** with `per_class` `hardCaps` and no billing bound, a call is sent and reserves its estimate; with a `single_key` cap above the class's headroom the call is held; a model without a sourced rate is held (`E_RATES_UNCONFIRMED`) even under hard caps; a card whose `hardCaps` lacks `failClosed: true` fails to load; a proxy budget-exceeded error ends `blocked` / `E_BUDGET_BLOCKED` and is never retried.
  - **Omitted attempt headers** (errata 2026-12-19): a response without `x-litellm-attempted-retries` settles `unknown` at its reservation and its span records `attemptedRetries: null`; with `proxyHeaders` confirmed in the card, the same response settles at its reported cost.
  - **No call ID:** after a response without `x-litellm-call-id`, `gateway_keys` marks the key serialised; two paid calls on that key from **two server processes** are sent one after the other, each row holds its starting and ending spend, a positive change within the reservation settles the row, and a zero change leaves it `unknown`; killing the process that holds the lock lets the other proceed.
  - **Delayed charge** (errata 2026-12-19): call A reserves $0.02 (actual $0.01) and shows a $0.00 change, so it stays `unknown`; call B reserves $0.08 (actual $0.07) and shows $0.01, which is A's delayed charge. B also stays `unknown` because A is unresolved, so committed spend is $0.10, never $0.03. **B keeps its full reservation even after A is resolved**: with A authoritatively settled at $0.01, committed spend is $0.09, and it reaches $0.08 only when the organisers' log resolves B too.
- **Done when.** All tests pass.

<a id="key-01"></a>
#### KEY-01 · Contracts: provider keys and AI provider routes

*Increment 5 (extended) · implements KEY-FR-01*

- **Goal.** The workspace key feature can be built against fixed contracts and fixtures.
- **Needs.** [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1).
- **Build.** A contract change with fixtures: `AiProviderId`, `ProviderKeySummary`, `AiProviderState`, the AI provider routes and their errors ([CONTRACTS §12.3](../CONTRACTS.md#123-types)). Fixture answers for the key check: a model list, a `401`, a list missing an internal model, and a timeout. Endpoint cases: valid, `http`, an IP literal, a private and a metadata address, credentials in the URL.
- **Done when.** The fixtures cover a workspace with no key, a valid key and an invalid key, and a member's reduced view.

<a id="key-02"></a>
#### KEY-02 · Endpoint rules, encrypted key store and key check

*Increment 5 (extended) · implements KEY-FR-02 to KEY-FR-06*

- **Goal.** An owner can store, check, replace and remove an endpoint and key safely.
- **Needs.** [KEY-01](#key-01); the settings and audit helper ([07](./07-settings-and-administration.md)).
- **Build.**
  - Migration: `provider_credentials` with RLS, and `workspaces.ai_provider`.
  - The endpoint rules in `ai/llm/src/credentials/`: the URL checks (origin form, as `LLM_BASE_URL`), and an HTTP agent whose DNS lookup refuses non-public addresses on every connection, with no redirects.
  - The sealing helper: AES-256-GCM with Node's `crypto`, a fresh nonce per write, the workspace ID, credential ID and endpoint as associated data, and `kek_id`. Startup validation of `PROVIDER_KEYS_KEK`.
  - The key check: `GET <origin>/v1/models`, a 10 s timeout, every internal model of the type required, with fixture answers and no model names in responses.
  - Routes: state, add or replace, check, remove, and choose the active provider. The check limit. Audit events with the provider and the last four characters only. Redaction of `apiKey` in logs.
- **Tests.**
  - The stored row holds ciphertext, not the key, and no response contains either.
  - A ciphertext copied to another workspace's row does not decrypt.
  - A rejected key, a missing internal model and a timeout each store nothing: `422` (`rejected`), `422` (`models_unavailable`, no model names) and `503`.
  - `http`, an IP literal, `localhost`, a private address, `169.254.169.254`, credentials in the URL and a redirect are each refused (`422 E_ENDPOINT_NOT_ALLOWED`), including a host that re-resolves to a private address after it was saved.
  - Changing the endpoint without the key → `422 E_VALIDATION`; a ciphertext paired with another endpoint does not decrypt.
  - The sixth check in 10 minutes → `429`.
  - Editors and viewers get `403` on every write; members read only `active` and `aiAvailable`.
  - Crest on a deployment that does not offer it → `404 E_FEATURE_DISABLED`.
- **Done when.** An owner can store, check, replace and remove an endpoint and key, no key material can be read through the API, and no endpoint reaches a non-public address.

<a id="key-03"></a>
#### KEY-03 · Per-job key selection, spend and limits

*Increment 5 (extended) · implements KEY-FR-07, KEY-FR-08*

- **Goal.** AI jobs run on the key their workspace chose, and only on it.
- **Needs.** [KEY-02](#key-02); [LLM-02](#llm-02); the limiter ([OPS-03](./01-platform-and-operations.md#ops-03)).
- **Build.**
  - Migration: `jobs.key_source` and `credential_id`; `budget_ledger.credential_id` and the key class `workspace`.
  - `resolveJobKey` at admission: the active choice becomes the job's pin, or the request gets `409 E_PROVIDER_KEY_REQUIRED`.
  - `openCredential` on the call path: decrypt, then build that provider's client for the one call through `provider.ts` (origin, key, routes, rates, token-limit parameter), the same path as the platform key.
  - Ledger rows with the key class `workspace`, outside the team budget and the platform caps; reservations unchanged.
  - Limiter buckets per key (with [OPS-03](./01-platform-and-operations.md#ops-03)). A provider `401` or `403` marks the key `invalid` and fails the job; a removed key fails it with `E_PROVIDER_KEY_REVOKED`; an endpoint that fails the rules at call time fails it with `E_ENDPOINT_NOT_ALLOWED` and marks the provider `invalid`. Provider error bodies are reduced to a status and a code.
- **Tests.**
  - A sentinel key used through a full approach-set job on the fixture transport appears in no table except as ciphertext, and in no log, trace, event, prompt record, cache entry, metric or error.
  - Switching the active provider changes only jobs created afterwards.
  - Removing the key mid-job stops the job at its next call, with no call on the platform key.
  - A provider `401` mid-job marks the key `invalid` and fails the job.
  - A `429` on one workspace's key defers only that workspace's jobs.
  - A saved endpoint that starts resolving to a private address is never connected to.
- **Done when.** AI jobs run on the key their workspace chose, and only on it.

<a id="key-04"></a>
#### KEY-04 · AI provider settings and "AI is not set up" states

*Increment 5 (extended) · implements KEY-FR-09*

- **Goal.** Owners and admins can set up their provider in the UI, and everyone sees a clear state when AI is unavailable.
- **Needs.** The KEY-01 fixtures, then [KEY-02](#key-02).
- **Build.**
  - Settings → AI provider, built against the KEY-01 fixtures: the active provider, and for each offered provider type an endpoint field, a password field for the key (no autocomplete, never kept in browser storage), "Check and save", the status, the endpoint and the key's last four characters, "Use this provider" and "Remove". No model fields. The estimated spend this month.
  - The "AI is not set up for this workspace" state on every AI entry point when `aiAvailable` is false: a settings link for owners and admins, and "Ask a workspace owner or admin" for members.
  - A message for every error in the [design](#provider-keys-design).
- **Tests.**
  - End to end on fixtures: enter an endpoint and key, see them checked, make the provider active, start an approach set, then remove it.
  - No model name appears on any screen.
  - The key field is cleared after saving, and the key is in no browser storage.
  - Keyboard and screen-reader checks on the settings panel.
- **Done when.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="key-05"></a>
#### KEY-05 · Personal keys, more providers, re-sealing and spend caps

*Increment 6 (extended, M2+) · implements KEY-FR-10*

- **Goal.** More ways to pay for AI, specified before they are built.
- **Build.** Personal keys for one user, more providers (for example Anthropic or Azure OpenAI), model choice by tenants, a command that re-seals every key under a new key-encryption key, and spend caps set by the workspace.
- **Done when.** Each item has its own specification and slices.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [LLM-01](#llm-01), [LLM-02](#llm-02), [LLM-03](#llm-03) and the [LLM-04](#llm-04) tool with its dry run; the **AI effort levels** (D-48) joined the same chain on 2026-12-25. **Waiting for access and approval:** the probe's paid run and [LLM-05](#llm-05) to [LLM-08](#llm-08) need an approved Crest machine (then T1), an accepted bound source, the team's explicit go-ahead (they spend the shared budget) and, for the live trials and recordings, the pipelines of modules 11 and 13. **Not built:** [LLM-09](#llm-09) (organiser bound sources; the reservation formula for source 1 and the proxy headers are in place) and the extended [KEY-01](#key-01) to [KEY-05](#key-05) (D-34: nothing of the extended release before `release-1`).

- **Contracts** (`core/domain/src/schemas/llm.ts`): `TaskId`, the task output schemas, `RatesCard` (with `appCap`, D1), `LlmFixture` and the fixture index; contract check 9 in `core/domain/test/contract-llm-schemas.test.ts`; fixtures `rates-card.bound-sources` and `llm-fixture.extract`.
- **Client** (`ai/llm/src`): `call.ts` (`createCaller`, the `LLMClient.call<T>` chain: route → exact cache → bounded attempts, each admitted (allowance, reservation, prompt record, open span) before the transport → settlement → validation), `transport.ts`, `transports/live.ts` (route, input guard on the exact body, bound-source gate, reservation, response format, settlement from the cost header, usage × rate or unknown), `transports/fixture.ts` (`fileFixtures`, `fixtureTransport`, text keys), `cache-key.ts`, `rates.ts` (the card, `reservationFor`, `boundSourceOf`, `ratesConfirmed`), `memory.ts` (in-memory recorder), and in `check.ts` the retry classification, `Retry-After`, provider budget refusals and `readModelInfo`. `transports/direct.ts` sends `response_format` and reads the LiteLLM attempt, deployment, call and spend headers. `client.ts` (`llm:try`) uses the same live transport.
- **Module 08 integration:** `backend/src/modules/jobs/llm-port.ts` is now the PostgreSQL recorder behind `createCaller` (the same fenced writes as before); `llm-transport.ts` is gone; jobs read fixtures through `fileFixtures`, and `GET /api/budget` reports `ratesConfirmed` through the bound-source gate.
- **AI effort levels** (D-48, contract change 2026-12-25): `AI_EFFORTS`, `AiEffort`, `clampEffort` and the route schemas live in `core/domain`; a preset now holds `efforts: Record<AiEffort, Routes>` (`provider.ts`, the full mapping in ARCHITECTURE §2.2 — medium byte-identical to before). `routeFor` steps down through lower efforts, never up; `verifyRoutes` checks every effort and returns the `available` levels, which `AiStatus.efforts()` feeds to `Meta.aiEfforts`. Submission clamps `input.effort ?? ai.effort` to `ai.maxEffort` and freezes it into `jobs.config['ai.effort']`; follow-ups (the automatic review, alternatives) and a `continue` job inherit the search's level, the job read model and project traces show `effort`, and llm spans carry it in attrs. The effective output cap is `OUTPUT_CAPS[task] × outputCapFactor`, and the plan returns the effective effort, cap and reasoning effort. The reviewer's Run review gates on the selected effort being in `meta.aiEfforts` instead of `routesVerified`.
- **OpenAI rates sourced** (2026-12-25): the four `gpt-6-*` entries of `rates.json` now cite `developers.openai.com/api/docs/pricing` (Standard tier), read 2026-12-25, at the values of the team's comparison table.
- **Fixtures** (`ai/fixtures`, 23 records and `index.json` with 15 text keys): `extract` and `topology` for the flash-sale requirement, I1, B.4, B.5 and B.6; `advisor_plan` for I3, a what-if, a concept question worded unlike its card, an out-of-scope question and a schema-valid but invalid plan; refusal, truncation, schema-invalid output, missing usage and a repair (invalid, then valid). `pnpm fixtures:new <task> <scenarioId> [--text …] [--status …]` writes the next attempt as a skeleton that already validates and can map a text key in the index.
- **Probe** (`tools/probe`): `pnpm probe [--dry-run] [--mapping <file>] [--out <file>]`, `APP_ENV=spike` only. Discovery, attribution, the bound gate and the single header-check call come first; then the twenty prompts on the defaults and the ARCHITECTURE §2.2 alternatives in the order critic, design, explain, fast while the $1.00 cap allows. The report (no prompt, answer, key or identifier) goes to `evidence/release/probe-report.json`.
- **Tests:** `ai/llm/test/call.test.ts` (rates card and bound gate, fixture transport, and the chain: cache, an invalid answer never retried, `Retry-After`, two retries with the second on the fallback, a retry that no longer fits the cap, the deadline, the allowance), `ai/llm/test/llm.test.ts` (against the HTTPS double: response formats, a `429` retried after `Retry-After`, a proxy budget refusal, plus the earlier provider tests), `ai/llm/test/contract-fixtures.test.ts` (check 1 over `ai/fixtures`), `tools/probe/test/probe.test.ts`, and module 08's suite and T-25 running on the new chain.

| # | Deviation | Why |
|---|---|---|
| D1 | **Bound sources today.** The gate accepts a billing bound (source 1), fail-closed hard caps (source 2) and `app_cap`. `app_cap` counts where `rates.json` records the team's decision on [P-1](#proposals-for-review) (`appCap`, null today) and on `local`, where only a developer's own key may be configured. So on `crest` every paid call is held with `E_RATES_UNCONFIRMED`, and `ratesConfirmed` is false, until P-1 is decided or the organisers confirm a bound; `pnpm llm:try` on `local` keeps working. | LLM-FR-14 (Must) as written; recording P-1 is the team's decision, not this build's |
| D2 | **Rates card in the contract shape.** `rates.json` moved from micro-USD integers to the CONTRACTS `RatesCard` (USD per million tokens with source and date, `billingBound`, `hardCaps`, `proxyHeaders`) plus `appCap`; rates convert to integer micro-USD per million tokens in code. The OpenAI rates still need a named public source. | One card for both providers ([P-4](#proposals-for-review)) in the frozen shape |
| D3 | **Output modes per route.** A route's optional `output` is `json_object` (the default, JSON-only mode), `json_schema` (strict, for a route the probe shows supports it) or `text` (for a route that refuses the parameter). OpenAI's JSON mode requires the word "JSON" in the prompt, so modules 11 and 13 must keep it in their prompts. | LLM-FR-16 with no provider branch; the probe decides per route |
| D4 | **Retry details.** At most two transport retries on `429`, `5xx`, timeouts and connection failures; `Retry-After` is honoured up to 30 s, otherwise waits of 1 s then 4 s; no retry starts past the attempt deadline. The job allowance is taken once per call; every attempt has its own reservation, span and `llm_call` event (`retry` and `route` in the span attributes). A provider budget refusal (`budget_exceeded`, `insufficient_quota`) ends `blocked` with `E_BUDGET_BLOCKED` and releases its reservation. | A retry is a new paid attempt; an allowance unit is a model call the pipeline asked for |
| D5 | **Fixture format.** `LlmFixture` adds a `description` of the synthetic case. A record answers only its own task, scenario and prompt version (otherwise `E_FIXTURE_MISSING`); an `invalid` record ends `invalid` without parsing. The index has no `<kind>:default` key. | Fixtures never pretend to understand arbitrary prompts (GD-8) |
| D6 | **One recorder port.** Instead of four separate ports the chain calls one `CallRecorder` (`cached`, `hit`, `refuse`, `admit`, `settle`, `release`, `finish`). | Module 08 must write the allowance, the reservation, the prompt record and the open span in one ownership transaction |
| D7 | **Cache key.** A digest of the origin, the model (or fixture scenario), task, prompt version, the pipeline's `contextHash`, the messages, the retrieval manifest and the effective settings; the project scopes the entry through its own column. | Everything that can change an answer, with project isolation enforced by the store |
| D8 | **Probe scope.** It scores the deterministic bars only: schema validity, latency, attribution and planted issues. The gate checks (G0–G8) need the pipelines, and the blind rubric is [LLM-05](#llm-05). A live run reads `/v1/model/info`, or an organiser mapping file passed with `--mapping` and kept under `evidence/`. | The prompts and gates of modules 11 and 13 do not exist yet |
| D9 | **Check 9 denylist.** Property names are split into words, and none may be one of cost, price, usd, budget, rps, throughput, utilisation, latency, ms, percent, ratio, score, verdict, feasible, rank, url, uri or href; no schema may contain a number type. | "rationale" must not match "ratio" |
| D10 | **Cache key carries the effective cap and reasoning effort.** The key writes the plan's effective `maxOutputTokens` and `reasoningEffort` (they were hard-coded `null`, a bug: two routes differing only in reasoning effort would have shared an entry). The effort label itself is not in the key, so two efforts that resolve to the same model and settings still share a hit. | Same model + same settings ⇒ same answer; different settings must not share |
| D12 | **Workspace keys built early (D-50).** KEY-01 to KEY-04 are built before `release-1`: `backend/src/modules/providers/` (sealing, key check, routes, the job pin and per-job transport), `providerCredentials` and the job and ledger columns (`0004_provider_keys`), `core/domain/src/schemas/providers.ts` with fixtures `ai-provider-state.*` and `provider-key-*`, and Workspace settings → AI provider with the home card. Deviations from §13.5: no user-entered endpoint (OpenAI fixed, Crest from `CREST_GATEWAY_URL`), so no endpoint rules; a key is valid when at least one AI level is usable (not every model); the KEK defaults to one derived from `SESSION_SECRET`; live calls on every deployment; no per-key limiter buckets, monthly spend view or `features.providerKeys`. Tests: `providers.test.ts` (sealing, every route, the job on the key, preview with Crest, revoked key, T-25 additions) and the screen tests | The team asked for it before the hackathon ends |
| D11 | **Effort routes and the low explain cap.** A route gained `outputCapFactor` (1–2) so levels can lengthen answers without a new cap table. OpenAI `low.explain` is `gpt-6-luna` at factor 2: the first live run cut luna answers off at the 1,500-token cap in 4 of 15 cases. Crest efforts other than medium are unqualified until the probe runs on Crest (ARCHITECTURE §2.2). | Data-driven change from the first live eval (module 18), 2026-12-25 |
| D12 | **More room for an answer that is cut off** (errata 2026-12-27). `incomplete` is retried once with `moreRoom` (twice the cap, at most `MAX_OUTPUT_TOKENS`), outside the two transport retries, when twice the last latency still fits the deadline; fixtures are never retried. Crest routes carry an `outputCapFactor` of 3 or 4, and `routesOf` takes it from the code for keys saved earlier. | Claude's thinking counts towards the cap, and a cut-off answer was paid for and thrown away |

## 4. Testing

- **Owns:** T-15 (replay reproduces validated content and links), T-24 (uncached live draft, Advisor answer, decision report and Architect proposal on Crest).
- **Shares:** T-16 (spend ≤ $10 with ≥ $1.50 kept for the demo, with [08](./08-jobs-events-and-tracing.md)).
- **Contract checks:** 1 (fixtures) and 9 (LLM schema denylist).
- **Unit:** pipeline-contract tests through the fixture transport; reservation tests (unknown rates, concurrent calls, a retry at the last reservation); the config-only switch and trust-store tests against endpoint doubles ([LLM-02](#llm-02)); strict cases ([LLM-09](#llm-09)).
- **Security:** no key leaks (M-01, boundary B7) for the platform key and, extended, for a sentinel workspace key through a full approach-set job: it appears nowhere except as ciphertext.
- **Extended:** no silent fallback (a job pinned to a workspace key never calls with the platform key, and the reverse); no request forgery; isolation (another workspace can neither read nor use a key, and a copied ciphertext does not decrypt); the BYOK group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).
- **Live:** evidence classes are kept apart: fixture results prove pipeline behaviour, probe results prove gateway compatibility, live results on the release build prove model behaviour (only these count for T-24), and replay proves reproducibility.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Secrets | Keys only in host env files (mode 600) or sealed in the database (extended); never in Git, the browser, logs, traces, prompts, cache or errors; the preview holds no key | [Provider configuration](#provider-configuration), [client specification](#llm-client-specification) |
| Secrets | The gateway origin, host mapping and CA bundle never committed | Section 3.1 |
| TLS | Extra CAs added to default roots; verification never disabled; `NODE_TLS_REJECT_UNAUTHORIZED=0` is a startup error | [Provider configuration](#provider-configuration) |
| Configuration | Startup refuses unsafe or incomplete AI configuration and the replaced variables; values never printed | [Provider configuration](#provider-configuration) |
| Spend | Reserve before every paid attempt; app-side cap $10 with a $1.50 demo reserve; bound-source gate; reservations rounded up | [Client specification](#llm-client-specification) |
| Limits | 100,000 input-token guard; output caps per task; ≤ 2 transport retries and ≤ 2 repairs | [Client specification](#llm-client-specification) |
| Health | `/api/meta` reports `routesVerified`; discovery failures block AI profiles only | [Provider configuration](#provider-configuration) |
| Errors | `E_FIXTURE_MISSING`, `E_CONTEXT_LIMIT`, `E_RATES_UNCONFIRMED`, `E_ROUTE_UNAVAILABLE`, `E_BUDGET_BLOCKED`, `E_BOUND_EXCEEDED`, `E_INCOMPLETE_RESPONSE`, `E_REPLAY_MISMATCH` and the extended `E_PROVIDER_*`, `E_ENDPOINT_NOT_ALLOWED`, `E_FEATURE_DISABLED` registered in CONTRACTS §4 | CONTRACTS §4 |
| Observability | One span per attempt, inserted before the call, with ledger ID, tokens, cost and cost source | [08](./08-jobs-events-and-tracing.md#tracing-and-budget-ledger) |
| Data safety (extended) | AES-256-GCM sealing with associated data; KEK never in the database or backups; RLS on `provider_credentials` | [Workspace provider keys](#provider-keys-design) |
| Network safety (extended) | Public HTTPS hosts only, re-checked and pinned on every connection; no redirects; size-capped responses | [Workspace provider keys](#provider-keys-design) |
| Accessibility (extended) | Settings panel passes keyboard and screen-reader checks | [KEY-04](#key-04) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not decisions**. Each changes behaviour or another document and needs approval, and, if accepted, an entry in the [decision register](../../ARCHITECTURE.md#13-decision-register).

| ID | Proposal | Why | Cost |
|---|---|---|---|
| P-1 | **Accept the app-side hard cap as a valid bound source (`app_cap`) when the organisers confirm neither a billing bound nor hard caps.** Paid calls are then authorised by the ledger's own cap (for example $8.00 for non-demo work plus the $1.50 demo reserve inside the $10), using sourced list rates (the SOP list prices for the gateway; the published price list for OpenAI), recorded as `bound: app_cap` in `rates.json`, `/api/meta` and `--check-config`. Settlement is the core rule (cost header, else usage × rate); a present attempt header above 0 still settles `unknown` at the reservation. The probe runs under the same rule with its $1.00 cap. This matches proposal P-1 of [01 Platform and operations](./01-platform-and-operations.md#proposals-for-review). | Without it, every paid call stays held until the organisers confirm something they may never confirm, and the AI is switched off on demo day. With it, the simple core path is complete and increment 4 becomes optional. The risk, a proxy retry billed beyond the reservation, is limited by the margin between the app cap and the key's balance. | Small: one more bound source in `budget.ts`, the card schema and `--check-config` |
| P-2 | **Update the other documents for UR-1.** ARCHITECTURE §10.2, REPO-AND-STANDARDS §5, the decision register, `hackathon2_api_sop.md` (its checklist still names `MODEL_ROUTES`) and PLATFORM §13.5 still use `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_ROUTES` and `MODEL_ROUTES`, and an `openai` provider allowed only on `local`. | This module replaces them with one configuration; the design authority must match. | Documentation only |
| P-3 | **Route keys.** UR-1 keys `LLM_MODEL_ROUTES` by task profile; the old `MODEL_ROUTES` was keyed by task and route qualification wrote "a primary per task". Accept optional task keys (for example `"review"`) as overrides of their profile. | Keeps the simple profile form while allowing a qualified per-task exception without a code change. | Small: one parsing rule |
| P-4 | **One rates card keyed by model name.** Fold the planned `rates.openai.json` into `rates.json`, with entries for both providers' models. | With one configuration, the client finds the rate by the routed model name; a second card would need a provider switch, which UR-1 removes. PLATFORM §13.5 still names both cards. | Small: card merge, one contract note |
| P-5 | **Endpoint form for workspace keys.** PLATFORM §13.5 shows a workspace endpoint with `/v1` (for example `https://api.openai.com/v1`) and a key check on `<endpoint>/models`; UR-1 uses an origin with `/v1` appended by the client. Align PLATFORM §13.5 and CONTRACTS §12 to the origin form. | One rule for the platform key and workspace keys; avoids a double `/v1`. | Documentation and one validation rule |
| P-6 | **Gateway key on developer machines.** The old rule refused gateway variables on `local` by name; with one set of variables this can no longer be detected. Keep it as a working rule and add it to the pull-request checklist; optionally refuse on `local` any origin listed in a host-only deny value. | The team budget must not be spent from laptops, and the gateway accepts only approved hosts anyway. | None, or one optional check |
| P-7 | **Reasoning effort.** UR-1 says no provider-specific features, but ARCHITECTURE §2.2 (errata 2026-12-21) gives OpenAI routes a reasoning effort. Keep `reasoningEffort` as an optional route field sent as `reasoning_effort` only when set; gateway routes never set it. | Preserves the critic's medium-effort route on OpenAI without a code branch. | None |
| P-8 | **Opening balance without a probe.** If P-1 is accepted and no probe runs, record a $0 settled opening row (see [08 P-2](./08-jobs-events-and-tracing.md#proposals-for-review)). | T1 refuses every paid call until the opening row exists. | None |
