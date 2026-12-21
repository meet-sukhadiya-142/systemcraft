# Hackathon 2 · API setup for SystemCraft

**Public summary.** This guide is adapted from the organiser SOP without its connection details. Use the private invitation for the gateway origin, approved host mapping, dashboard location, team key and support channel. This repository is public: keep those details, the original SOP and all operational evidence out of Git.

## 1. Choose the environment

| Where | What to use |
|---|---|
| This documentation site | No API, key, network access or setup required. |
| Future local development and protected preview | `LLM_TRANSPORT=fixture` with `APP_ENV=local` or `preview`. No gateway variables, CA mount or team key. Use labelled synthetic responses. Locally, a developer may test the AI code against the public OpenAI API with **their own** OpenAI key (`LLM_TRANSPORT=direct`, `LLM_PROVIDER=openai`); that spend is theirs, outside the team's $10, and never reaches the preview. |
| Approved probe machine | Crest network or VPN. Only the planned probe tool accepts `APP_ENV=spike`. Its **$1 maximum is part of** the shared $10. |
| Approved Crest VM | `APP_ENV=crest`, server-side direct transport. The browser never receives credentials or contacts the model gateway. |

## 2. Prepare the approved host

1. Confirm access to the Crest network or VPN, team invitation, approved model prefix (`Hack-C-` **or** `Hack-N-`) and current balance. The normal allocation is **one virtual key and $10 for the team**, not per engineer. Do not test a second prefix by guessing model names.
2. Follow the organisers' private name-resolution instructions on the approved host. Verify that the application container can resolve the same approved hostname. Use HTTPS with that hostname, not a raw address.
3. Obtain the signing CA bundle `CDSYS-CA-bundle.crt` from the organiser. Mount the PEM bundle read-only as `/run/secrets/gateway-ca.pem`. Do not use the old server certificate. Set `NODE_EXTRA_CA_CERTS` **before Node starts**; recreate the process after changing the bundle or environment. Never bypass TLS verification.
4. When the server exists, supply these settings through the protected host environment (owner-only, mode `600`). This is a placeholder checklist, **not** a runnable configuration:

```dotenv
APP_ENV=crest
LLM_TRANSPORT=direct
LLM_BASE_URL=<approved HTTPS origin without /v1>
LLM_API_KEY=<team virtual key>
LLM_BUDGET_USD=10
MODEL_ROUTES=<validated task-to-model JSON from qualification>
NODE_EXTRA_CA_CERTS=/run/secrets/gateway-ca.pem
```

Leave `LLM_API_KEY_DEMO` absent unless a separate capped demo key is issued. Do not place a key in a client build, command history, example file, trace or screenshot. The [environment matrix](./implementation/REPO-AND-STANDARDS.md) §5 also covers database and session configuration.

## 3. Verify before spending

- The gateway is OpenAI-compatible. Configure the client with the origin plus `/v1` **once**. Discover aliases at `GET /v1/models`; the planned chat route is `POST /v1/chat/completions`. Bearer authentication belongs in the server transport only. No SDK retries outside the shared client.
- Confirm deployment attribution through authorised `GET /v1/model/info` access or an organiser-provided mapping. An alias and advertised context size alone prove neither identity nor independence. Stop before paid qualification without attribution.
- Use the [SOP list prices](./pricing.html#tokens) for planning, not authorisation. Reject prompts above 100,000 input tokens before reservation, including any repair or retry. Confirm the complete input count or a safe upper bound, and the rate pair for every possible serving model. Separately obtain a confirmed bound on billed input, attempts and fallback models **or** suitable organiser-enforced fail-closed hard caps. A dashboard showing $10 is not a $1 probe cap.
- Record the starting balance. Reserve before each dispatch. The first paid probe is **one bounded request**. Check the retry and fallback counts, deployment, call ID, usage and cost before continuing. Missing attempt counts are unknown unless the organisers have confirmed their omission means zero. Otherwise stop qualification; retain the reservation pending reconciliation. Without a call ID, coordinate one paid call at a time on that key.
- Qualify the nine tasks and only their tested fallbacks using the [AI guide](./implementation/DEV-3-AI.md) §4 and E3-PROBE-01. Do not send a manual test prompt or replay a paid request outside the ledger.

## 4. Monitor and recover

Compare the dashboard's spend, budget, request count and trend to the shared ledger. Warn at 60%, protect the last 15% for the demo and block work beyond the cap. Count unresolved reservations in full. A delayed charge is not evidence for the latest call.

| Symptom | Next check |
|---|---|
| DNS, connection or TLS error | VPN, approved hostname, container resolution, signing CA mount and Node restart. |
| 401/403 or unavailable model | Confirm the team's access, exact alias and deployment mapping privately. Keep the route blocked, not silently rerouted. |
| Rate limit, timeout or budget rejection | Follow the bounded client retry policy. Never retry a budget rejection. Reconcile uncertain charges before spending more. |
| Unverified rates, missing attribution or insufficient evidence | Hold live work. Use the deterministic engine and clearly labelled fixtures or replays; report unrun live cases as such. |

The [contracts](./implementation/CONTRACTS.md) specify `RatesCard` and the ledger. No live gateway or application is included in this handoff. [Back to the setup overview](./index.html#api-setup).
