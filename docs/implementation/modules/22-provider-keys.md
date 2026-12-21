# 22 · AI provider keys (KEY)

> **Module guide** · owner **E3**; **E1** builds the key store and **E2** the screens · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Lets a workspace's owners and admins configure their own AI provider in the UI: the type (Crest gateway or OpenAI), the API endpoint and the API key, so that the workspace's AI jobs run on their own account. Users enter no model data; internal routes choose the models. Endpoints must be public HTTPS hosts and are checked on every connection. Keys are bound to their endpoint, checked, sealed at rest, never shown again and used only on the call path. A job never switches silently between a workspace key and the platform key (D-44).

## 1. Scope

| | |
|---|---|
| **Owns** | The provider-type registry for workspace keys; the endpoint rules; the encrypted key store and its key check; the active-provider choice; per-job key selection and its errors; the AI provider settings screen and the "AI is not set up" states |
| **Paths** | `apps/server/src/ai-provider/**`, `apps/server/src/db/schema/ai-provider.ts`, `packages/llm/src/credentials/**`, `packages/domain/src/schemas/ai-provider.ts` (through contract PRs), `apps/web/src/ai-provider/**` |
| **Not here** | The platform key, model routes and rates cards ([LLM](./09-llm.md), [Administration](./16-administration.md)); the shared limiter and deferrals ([Operations](./18-operations.md)); job admission ([Jobs](./08-jobs.md)) |
| **Design authority** | D-44 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §13.5](../../PLATFORM-ARCHITECTURE.md#135-workspace-ai-provider-keys-d-44); [CONTRACTS §12](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| AI provider routes: state, add or replace, check, remove, choose the active provider | CONTRACTS §12.5 | Settings screens |
| `resolveJobKey(ctx)` at admission → `{ keySource, credentialId, provider }`, or `409 E_PROVIDER_KEY_REQUIRED` | CONTRACTS §12.4 (`jobs.key_source`, `credential_id`) | [Jobs](./08-jobs.md) admission and every route that starts an AI job |
| `openCredential(job)` on the call path → a per-call setup: origin, key, routes, rates card | The Day 1 provider split in `packages/llm` | [LLM](./09-llm.md) `LLMClient` |
| `aiAvailable` for the active workspace | `AiProviderState` | AI entry points in [AI assistant](./10-ai-assistant.md), [AI decisions](./13-ai-decisions.md) and [Approaches](./20-approaches.md) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| The provider split: origins, routes, rates cards, the token-limit parameter | [LLM](./09-llm.md) | `packages/llm/src/provider.ts` | Existing on the Day 1 line |
| `ai.routes`, `ai.providers`, `ai.platformKey.enabled`, `features.providerKeys`, the audit helper | [Administration](./16-administration.md) | PLATFORM §13.4 | The code defaults of ADM-02 |
| Limiter buckets per key; deferral on `429` | [Operations](./18-operations.md) | OPS-03 | One bucket for the platform key |
| Admission, where each job pins its key | [Jobs](./08-jobs.md), [Operations](./18-operations.md) | CONTRACTS §12.4 | Every job uses the platform key |

## 3. Working independently

- **The fixture transport answers key checks and calls**, so every slice is built and tested without a real key.
- **The screens are built against the KEY-01 fixtures.**
- **Nothing changes until a workspace adds a key.** With no workspace key, every job keeps using the platform key, and `features.providerKeys` turns the feature off, so the module can merge before the rest of M1 is done.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [KEY-01](#key-01) | Contracts: provider keys and AI provider routes | E3 | 1 h | M1 | proposed (M1) | — |
| [KEY-02](#key-02) | Endpoint rules, encrypted key store and key check | E1 | 3.5 h | M1 | proposed (M1) | — |
| [KEY-03](#key-03) | Per-job key selection, spend and limits | E3 | 2.5 h | M1 | proposed (M1) | — |
| [KEY-04](#key-04) | AI provider settings and "AI is not set up" states | E2 | 2 h | M1 | proposed (M1) | — |
| [KEY-05](#key-05) | Personal keys, more providers, re-sealing and spend caps | E3 | 3 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **No key leaks** (M-01, boundary B7). A sentinel key used through a full approach-set job appears nowhere except as ciphertext: in no other column or table, log, trace, event, prompt record, cache entry, metric, response or error.
- **No silent fallback.** A job pinned to a workspace key never calls with the platform key, and the reverse.
- **No request forgery.** An endpoint that resolves, or later re-resolves, to a non-public address is never connected to, redirects are never followed, and a stored key is never sent to any endpoint but its own.
- **Isolation.** Another workspace can neither read nor use a key, and a ciphertext copied to another row does not decrypt.
- **Scenarios.** The BYOK group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="provider-keys-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Provider types | `crest` and `openai`, in code. For each: the internal routes from `ai.routes` (for `openai`, the OpenAI routes of [A§2.2](../../ARCHITECTURE.md#22-technique-assessment)), the rates card, the token-limit parameter, and where it is offered: `openai` with `LLM_TRANSPORT=direct`; `crest` only on `APP_ENV=crest`; neither on `preview`. Users enter the endpoint and key, never model data |
| Endpoint rules | On save and on every connection: `https` on port 443, a host name (not an IP address), no credentials, query or fragment, and a host that resolves only to public unicast addresses. A custom DNS lookup on the HTTP agent pins each connection to the checked address. No redirects; TLS always verified; responses size-capped; `ai.endpointAllowlist` if set. With the fixture transport, only the form is checked |
| Key store | Seals a key with AES-256-GCM under `PROVIDER_KEYS_KEK`, with a fresh 12-byte nonce and the workspace ID, credential ID and endpoint as associated data, so a key can only ever be used with its own endpoint. Stores the endpoint (confidential, never logged), the last four characters, the status and the times. Replacing keeps the row; changing the endpoint needs the key again; removing deletes the row. Read routes select summary columns only |
| Key check | `GET <endpoint>/models` with the key: no tokens, 10 s timeout. Every model the internal routes of that type use must be listed. Errors carry `details.reason` (`rejected`, `models_unavailable`) and never model names; the server log keeps those for operators. At most `limits.providerKeyChecksPer10Min` per workspace. A failed check stores nothing |
| Active provider | `workspaces.ai_provider`: `platform` (while `ai.platformKey.enabled`), or `crest` or `openai` with a valid key. Changes are audited and apply to jobs created afterwards |
| Job key selection | At admission, pins `key_source` and `credential_id`; resumed attempts keep the pin, and a continue job pins again. On each call: decrypt in memory, build the per-call setup from the workspace's endpoint and key and the type's internal routes, call, discard. A provider `401` or `403` marks the key `invalid` and fails the job with `E_PROVIDER_KEY_INVALID`; a removed key fails it with `E_PROVIDER_KEY_REVOKED`. There is never a fallback to another key |
| Spend and limits | Ledger rows with the key class `workspace` and the credential ID, outside the team budget and the platform caps; per-job reservations still apply. Limiter buckets per key (`limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin`) |
| Screens | Settings → AI provider: the active provider; for each offered provider type an endpoint field and a password field for the key, "Check and save", the status (valid, invalid, last checked), the endpoint and the key's last four characters, "Use this provider" and "Remove"; the estimated spend this month. No model fields or model names anywhere. AI entry points show "AI is not set up for this workspace" when `aiAvailable` is false, with a settings link for owners and admins |

**Data.** `provider_credentials`; `workspaces.ai_provider`; `jobs.key_source` and `credential_id`; `budget_ledger.credential_id` and the key class `workspace`. See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** The AI provider routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes), and `409 E_PROVIDER_KEY_REQUIRED` on every route that starts an AI job.

**Access and tenant isolation.**

- Owners and admins manage keys. Members read only the active provider and `aiAvailable`. Platform administrators see only which provider a workspace uses (`admin_workspace_summary`).
- `provider_credentials` is under RLS by `workspace_id`, and a key is decrypted only in its job's own tenant context.
- Prompts still contain only the authorised project's data (A§10.3), whichever key carries them.

**Configuration.** `features.providerKeys`, `ai.providers`, `ai.platformKey.enabled`, `ai.endpointAllowlist`, `ai.routes`, `limits.workspaceKeyConcurrency`, `limits.workspaceKeyRequestsPerMin` and `limits.providerKeyChecksPer10Min`; the environment variables `PROVIDER_KEYS_KEK` and `PROVIDER_KEYS_KEK_ID` ([REPO §5](../REPO-AND-STANDARDS.md#5-environment-variables-and-configuration)).

**Errors and failure handling.**

- `422 E_ENDPOINT_NOT_ALLOWED`, `422 E_PROVIDER_KEY_INVALID` (with `details.reason`), `503 E_PROVIDER_UNREACHABLE`, `429 E_RATE_LIMITED` on checks, `409 E_PROVIDER_KEY_REQUIRED`, and the job errors `E_PROVIDER_KEY_INVALID`, `E_PROVIDER_KEY_REVOKED` and `E_ENDPOINT_NOT_ALLOWED` (a saved endpoint that fails the rules at call time; the provider is then marked `invalid`).
- Provider error bodies are reduced to a status and a code before they are stored or logged, because some echo part of the key.
- Without a valid `PROVIDER_KEYS_KEK` (32 bytes, base64), the feature is unavailable: the routes return `404 E_FEATURE_DISABLED` and the screen says why. A malformed value is a startup error.

**Done when.** An owner enters an OpenAI or Crest endpoint and key, the workspace's AI jobs run and are recorded on it, the key appears nowhere except as ciphertext, and no endpoint can reach a non-public address.

## 7. Slice specifications

<a id="key-01"></a>
### KEY-01 · Contracts: provider keys and AI provider routes (1 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.** A contract PR with fixtures: `AiProviderId`, `ProviderKeySummary`, `AiProviderState`, the AI provider routes and their errors ([CONTRACTS §12.3](../CONTRACTS.md#123-types)). Fixture answers for the key check: a model list, a `401`, a list missing an internal model, and a timeout. Endpoint cases: valid, `http`, an IP literal, a private and a metadata address, credentials in the URL.
- **Acceptance.** The fixtures cover a workspace with no key, a valid key and an invalid key, and a member's reduced view.

<a id="key-02"></a>
### KEY-02 · Endpoint rules, encrypted key store and key check (3.5 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - Migration: `provider_credentials` with RLS, and `workspaces.ai_provider`.
  - The endpoint rules in `packages/llm/src/credentials/`: the URL checks, and an HTTP agent whose DNS lookup refuses non-public addresses on every connection, with no redirects.
  - The sealing helper: AES-256-GCM with Node's `crypto`, a fresh nonce per write, the workspace ID, credential ID and endpoint as associated data, and `kek_id`. Startup validation of `PROVIDER_KEYS_KEK`.
  - The key check: `GET <endpoint>/models`, a 10 s timeout, every internal model of the type required, with fixture answers and no model names in responses.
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
- **Acceptance.** An owner can store, check, replace and remove an endpoint and key, no key material can be read through the API, and no endpoint reaches a non-public address.

<a id="key-03"></a>
### KEY-03 · Per-job key selection, spend and limits (2.5 h)

*Proposed for platform milestone M1 · assignee E3*

- **What.**
  - Migration: `jobs.key_source` and `credential_id`; `budget_ledger.credential_id` and the key class `workspace`.
  - `resolveJobKey` at admission: the active choice becomes the job's pin, or the request gets `409 E_PROVIDER_KEY_REQUIRED`.
  - `openCredential` on the call path: decrypt, then build that provider's setup for the one call (origin, key, routes, rates card, token-limit parameter) from the Day 1 provider split.
  - Ledger rows with the key class `workspace`, outside the team budget and the platform caps; reservations unchanged.
  - Limiter buckets per key (with [OPS-03](./18-operations.md#ops-03)). A provider `401` or `403` marks the key `invalid` and fails the job; a removed key fails it with `E_PROVIDER_KEY_REVOKED`; an endpoint that fails the rules at call time fails it with `E_ENDPOINT_NOT_ALLOWED` and marks the provider `invalid`. Provider error bodies are reduced to a status and a code.
- **Tests.**
  - A sentinel key used through a full approach-set job on the fixture transport appears in no table except as ciphertext, and in no log, trace, event, prompt record, cache entry, metric or error.
  - Switching the active provider changes only jobs created afterwards.
  - Removing the key mid-job stops the job at its next call, with no call on the platform key.
  - A provider `401` mid-job marks the key `invalid` and fails the job.
  - A `429` on one workspace's key defers only that workspace's jobs.
  - A saved endpoint that starts resolving to a private address is never connected to.
- **Acceptance.** AI jobs run on the key their workspace chose, and only on it.

<a id="key-04"></a>
### KEY-04 · AI provider settings and "AI is not set up" states (2 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.**
  - Settings → AI provider, built against the KEY-01 fixtures. It shows the active provider, and for each offered provider type: an endpoint field, a password field for the key (no autocomplete, never kept in browser storage), "Check and save", the status, the endpoint and the key's last four characters, "Use this provider" and "Remove". There are no model fields. It also shows the estimated spend this month.
  - The "AI is not set up for this workspace" state on every AI entry point when `aiAvailable` is false: a settings link for owners and admins, and "Ask a workspace owner or admin" for members.
  - A message for every error in the [design](#provider-keys-design).
- **Tests.**
  - End to end on fixtures: enter an endpoint and key, see them checked, make the provider active, start an approach set, then remove it.
  - No model name appears on any screen.
  - The key field is cleared after saving, and the key is in no browser storage.
  - Keyboard and screen-reader checks on the settings panel.
- **Acceptance.** The workflow in the [user guide](../../USER-GUIDE.md) works as written.

<a id="key-05"></a>
### KEY-05 · Personal keys, more providers, re-sealing and spend caps (later, about 3 h)

*Later (M2+), not scheduled · assignee E3*

- Personal keys for one user, more providers (for example Anthropic or Azure OpenAI), model choice by tenants, a command that re-seals every key under a new key-encryption key, and spend caps set by the workspace.
