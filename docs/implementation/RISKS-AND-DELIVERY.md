# Risks, scope control and delivery

> The hackathon deadline is a hard limit. This file holds the risk register, LLM API failure handling, the order in which scope is cut, fallbacks for every major feature and external dependency, and the final deliverables checklist. The register is reviewed at each stage checkpoint ([ROADMAP.md](./ROADMAP.md)); the team decides cuts together, in the order of §3, and records them with the checkpoint. It expands A§3.10, A§14.5 and A§15 of [ARCHITECTURE.md](../ARCHITECTURE.md). **Never sacrifice deterministic accuracy to add AI polish** (A§14.5).
>
> The owner columns name the responsible **module** ([module map](./modules/README.md#2-module-map)); the module's guide holds the slices that carry the mitigation.

## 1. Risk register

### 1.1 Architecture risks (A§3.10)

| ID | Risk | Likelihood · impact | Owner | Early warning | Mitigation | Fallback |
|---|---|---|---|---|---|---|
| RK-1 | Engine maths errors found late (30% of the score) | Medium · high | 03 Engine, 18 Evaluation | A golden or property failure; a hand-check disagreement at a checkpoint | Oracle from Stage 2; goldens 1–10 by the Stage 2 checkpoint, 25 by Stage 4; property tests; the oracle author (module 18) reviews every engine PR | Fix the code or the spec through the oracle log; never ship a number that disagrees with the oracle (that feature waits) |
| RK-2 | Pricing and capacity data effort | Medium · medium | 02 Catalog | Snapshot not merged by the Stage 2 checkpoint | Scripted snapshot for P0 services with pinned offers | Manual cited entries in the same schema (URL, date, region, unit, model); T-04 still applies |
| RK-3 | Volume of knowledge content | High · medium | 10 Knowledge (with the card authors) | Cards behind the GD-13 split at the Stage 3 checkpoint | 24 cards with GD-9 depth; 5 reference systems; ~25 patterns | Profile + 3 facts for every card; rubric only where G8 needs it; patterns limited to those referenced by trait rules and reference systems |
| RK-4 | Unknown gateway capabilities | Medium · high | 09 AI gateway | No approved VPN machine by Stage 3 | Isolated probe on first access; JSON-only fallback with the same local validation | Fixtures continue; live qualification marked blocked until tested |
| RK-5 | $10 budget runs out before the eval or demo | Medium · high | 08 Jobs, 09 AI gateway | Ledger reaches `warn` (60%) before Stage 6 | True upper-bound reservations per paid attempt (never planning averages), exact cache, right-sized eval, recorded demo replays that spend nothing | `demo_only` at 85%; cut P1 live evaluations first (§3) |
| RK-6 | Late VM/VPN access or unreachable judge URL | Medium · high | 01 Platform | No T1 confirmation by the Stage 4 checkpoint | Requests in Stage 1; escalate in Stage 4 for an approved alternative host; reserve pre-staging in [PLT-09](./modules/01-platform-and-operations.md#plt-09) | Mark live validation **blocked**, never passed; submit as **Submitted (unqualified)**; demo the preview labelled "Simulated AI" plus a recording |
| RK-7 | QA work crowds out features | Medium · high | All modules | A P0 item misses its stage | P0/P1 split; the cut order in §3 | Cut P1 first |
| RK-8 | Catalog scope creep | High · medium | 02 Catalog, 03 Engine | A PR adds a variant outside the A§5.8–§5.9 lists | P0, P0-lite, P1, P2 tiers; P1/P2 are data only | Revert the variant; unsupported variants are not selectable |
| RK-9 | Canvas performance | Low · medium | 04 Editor, 05 Results | Preview p95 > 50 ms at 100 nodes in Stage 2 | Worker engine; memoised nodes; 100-node test | Reduce re-render scope; disable minimap and animated edges |
| RK-10 | Reviewer and jury share the generator's model family | Medium · low (errata 2026-12-19) | 09 AI gateway | Route qualification finds no other family that meets the critic bar | Prefer another family for the critic and jury (A§2.2); otherwise blind prompts, rubric, human calibration, disclosure | Report it in the limitations |
| RK-11 | Draft latency (three sequential LLM steps) | Medium · medium | 11 AI draft | Live draft median > 20 s on T1 | Progressive delivery: verified graph before the explanation | Report the measured latency; never present replay time as live |
| RK-12 | Gateway outage during judging | Low · high | 08 Jobs, 09 AI gateway | `/api/budget` or job errors show gateway failures | Explicit replay recordings of verified live runs; engine-only mode; recording | Demo fallbacks in the [demo execution plan](./ROADMAP.md#demo-execution-plan) (replay tab → engine-only → backup host → recording) |
| RK-13 | Gateway key exposure | Low · high | 01 Platform, 09 AI gateway | A secret pattern in a log or diff | Server-side only; redaction; startup rules; never committed | Rotate through the organisers immediately; purge logs |
| RK-14 | Name collision with systemcraft.in | Medium · medium | 04 Editor, 18 Evaluation | Judges compare visuals | Own identity; nothing copied (D-26); the note states the differences | — |
| RK-15 | Cards drift towards book wording | Low · medium | 10 Knowledge (card reviewers) | Reviewer flags close paraphrase | Own-words rule, chapter citations (D-25), second reviewer | Rewrite or drop the card |
| RK-16 | The organisers' chart differs from AWS bills: rounded prices, assumed capacities and latencies, NAT labelled Ohio, WAF ACL and rule prices valid until 31 January 2027 (A§5.15) | Certain · low | 02 Catalog, 03 Engine | T-06 reference-line differences; judges ask why a figure differs from AWS | The chart is used as printed and labelled in the UI; the reference price chart lists every other price; the O-13 questions go out in Stage 1 | State the chart's assumptions in the eval report and the note |

### 1.2 Implementation and integration risks [GD]

| ID | Risk | Likelihood · impact | Owner | Early warning | Mitigation | Fallback |
|---|---|---|---|---|---|---|
| IR-1 | Contract churn after the Stage 1 freeze | Medium · high | 01 Platform | More than two `contract-change` PRs between two stage checkpoints | Freeze as `contracts-v1` in Stage 1 with fixtures; CODEOWNERS approvals | From Stage 4 allow only additive, optional fields |
| IR-2 | Preview and server hashes differ (browser vs Node) | Medium · high | 03 Engine | Any mismatch span; "Verified" missing | Canonical JSON, `@noble/hashes`, restricted maths, cross-runtime test | Show the canonical result; log the defect (A§12.2) |
| IR-3 | Duplicate job execution, lost dispatch or lost lease | Low · high | 08 Jobs | Two claims in one job's events; repeated paid steps; a `queued` job with no message | Transactional outbox and dispatcher; singleton send key; attempt fencing on every write; checkpoints; boot reclaim [GD-17] | LLM queue concurrency 1 until fixed |
| IR-4 | SSE buffered by a proxy on preview or T1 | Medium · medium | 01 Platform, 08 Jobs | Events arrive in bursts at the end | `flush_interval -1`, no compression on the events path, heartbeat, `x-accel-buffering: no` | The job chip already reads `GET /api/jobs/:id` on reconnect; switch it to 2 s polling (no contract change) |
| IR-5 | Draft layout slow or unstable (elkjs) | Low · medium | 11 AI draft | Layout > 1 s or different coordinates for the same graph | Fixed options, sorted inputs | Deterministic layered grid by topological order |
| IR-6 | Piscina workers with TypeScript in development | Medium · low | 01 Platform | Workers fail to load under `tsx` | `--import tsx` loader; compiled workers in the image | Development only: evaluate in-process behind the same interface |
| IR-7 | Export fidelity (fonts, CSP, large canvases) | Medium · medium | 04 Editor | Blank or clipped images; PDF links broken | CSP allows `data:`/`blob:` images [GD-18]; fixed export viewport | SVG from the canvas viewport; PDF with the tables and links only |
| IR-8 | T1 host constraints (no registry, old Docker, restricted egress) | Medium · high | 01 Platform | Readiness checklist items 2–4 open in Stage 5 | `docker save` tarball, image ID check [GD-20], `--check-config` | Approved VPN backup host with the same image (never a substitute for live validation) |
| IR-9 | AWS rates changed since the pinned offers (reference lines only; chart lines are fixed by the chart) | Medium · low | 02 Catalog | T-06 reference-line differences | Pinned offer versions; record both rates | Report both rates; the price change is the explanation |
| IR-10 | A developer is unavailable for part of a stage | Medium · medium | All modules | Stand-up | Self-contained module guides; an owner and a reviewer on every module | The reviewer of that module takes the P0 items; P1 items are cut |
| IR-11 | E2E flakiness on the shared preview | Medium · medium | 04 Editor | Intermittent failures | Fixture AI, seeded data, no shared mutable state between tests | Quarantine at once, with the owning module named; never for a hard-threshold test, and never on `rc-1` or later (a quarantined hard suite fails the release gate) |
| IR-12 | No confirmed bound for paid calls: rates, a billing bound and hard caps all unconfirmed by the organisers | Medium · high | 09 AI gateway, 08 Jobs | No rate card, billing-bound answer or capped keys by the Stage 3 checkpoint | Requests 5 and 7 in Stage 1 ([PLT-07](./modules/01-platform-and-operations.md#plt-07)). Source 1 needs sourced rates in `rates.json` plus a confirmed billing bound; source 2 needs hard caps per spending class with LiteLLM's fail-closed enforcement ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)). The five non-default A§2.2 candidates also need rates, or they stay "not qualified (rates)" | Paid calls stay held (`E_RATES_UNCONFIRMED`); live qualification is **blocked**; submit as unqualified with the reason. A bound confirmed after the `rc-1` candidate cut-off can't reach `rc-1`: every live run planned on `rc-1` (T-24, the three B1 drafts for T-10/T-11, the B5 live part, B8) and the demo recordings move to `release-1`, in the priority order of the late-access rule ([LLM-05](./modules/09-ai-gateway-and-providers.md#llm-05), [ROADMAP Stage 6](./ROADMAP.md#stage-6)). Any that miss their slot are reported as not run, and a missing hard threshold leaves the release unqualified |
| IR-13 | A fix after `rc-1` changes the release image and invalidates the demo recordings | Medium · medium | 09 AI gateway, 01 Platform | `release-1` image ID ≠ `rc-1` | Fixes only for P0 defects; every image change is promoted with the same cutover steps; the Stage 6 code freeze comes before both rehearsals | Module 09 reruns T-24 and re-records and republishes **every** demo recording on `release-1` straight after the code freeze; old recordings fail visibly with `E_REPLAY_MISMATCH`, never live. A rebuild after that needs two fresh rehearsals, or the last image that passed two is submitted |
| IR-14 | Toolchain drift (Corepack absent on Node 25+, a deprecated JSON Schema converter, a type-provider version mismatch) | Medium · medium | 01 Platform | Clean-clone install or image smoke test fails | GD-23: pinned pnpm installed explicitly; one converter chosen at the freeze; provider pinned to its compatibility matrix; the image smoke test on every `main` build | Fall back to A§4.9's Zod 3 stack, verified by the same smoke test |
| IR-15 | Stage overrun of the review-driven additions (job runner in Stage 3, recordings in Stage 5) | Medium · medium | 08 Jobs | [JOB-01](./modules/08-jobs-events-and-tracing.md#job-01) not green at the Stage 3 checkpoint | Stage checklist in [ROADMAP.md](./ROADMAP.md); tests written with the code | Cut boot reclaim first (lease expiry still recovers within about 70 s); never cut the outbox, the ownership check, revocation or finalisation |
| IR-16 | A fresh judge project cannot use a team recording, or replays a different question | Medium · high | 08 Jobs, 09 AI gateway | A judge replay returns 404 or `E_REPLAY_MISMATCH` in rehearsal | Recordings are published for judges explicitly; the digest covers options, moves, scope, locks and the resolved requirement; replay re-verifies and re-stores the evidence locally (CONTRACTS §5.13, [GD-26]) | Use the judge-scoped demo project in which every beat was already replayed; never relax project isolation or fall back to a live call |
| IR-17 | A chart row is mistyped in the transcription, or the organisers revise the chart | Low · high | 02 Catalog, 03 Engine | `verify.ts` mismatch; a new chart announced | Two-person transcription check; one snapshot ID per chart; goldens pinned to the snapshot ([GD-27]) | New snapshot ID and regenerated goldens, never a hand edit |
| IR-18 | The B5 P0 slice, written in Stage 6, exposes a gate bug or a weak reviewer late | Medium · medium | 18 Evaluation, 13 AI decisions | A gate-targeted flaw missed on `rc-1`; R1 recall below 2 of 3, or false positives above a third, at the reviewer decision | Cases written from the rule text; deterministic misses go on the fix list before the code freeze; the reviewer rule decides before the demo recordings ([GD-28]) | A gate fix that misses `release-1` leaves T-17 failed and the release unqualified, with the reason listed. A weak reviewer runs on demand only (`REVIEW_AUTORUN=false`) |
| IR-19 | Card second reviews fall behind authoring, tempting reviewers to skim | Medium · high | 10 Knowledge | Reviews still open at the next stage checkpoint; cards unapproved at the Stage 4 checkpoint | Explicit review plan in which every card has a second reviewer who is not its author ([GD-30]); deep-linked sources; cards beyond the P0 minimum are P1 | A card not approved by the `rc-1` candidate cut-off is excluded and reported as a gap, never shipped unreviewed |
| IR-20 | A confirmed bound proves wrong: a settled cost exceeds its reservation (hidden formatting, proxy retries or fallbacks) | Low · medium | 09 AI gateway, 08 Jobs | `boundExceeded: true` in `GET /api/budget` | Paid dispatch only under a confirmed billing bound or hard caps (A§10.2, O-14); proxy attempts counted in the reservation; deployment and attempt headers recorded per call | Paid calls hold at the first overrun (`E_BOUND_EXCEEDED`); with hard caps the proxy still refuses spend beyond the class cap. Re-confirm with the organisers before clearing |
| IR-21 | No attribution evidence: our key can't read `GET /v1/model/info` and the organisers give no deployment-to-model mapping, or responses omit the attempt-count or deployment headers without the organisers confirming that omitted counts mean 0 (errata 2026-12-19) | Medium · high | 09 AI gateway, 01 Platform | `/v1/model/info` returns 401/403 at discovery and request 5's mapping is unanswered; the probe's first bounded call lacks `x-litellm-attempted-*` or `x-litellm-model-id` | Requests 3 and 5 in Stage 1 ask for the header behaviour and the mapping ([PLT-07](./modules/01-platform-and-operations.md#plt-07)); the probe reads `/v1/model/info` before any paid call and checks the headers on its first call before spending more | Route qualification is **blocked**. Missing attribution evidence is found before any paid call, so nothing is spent; missing headers are found on the probe's single bounded first call, so that one call is the only spend. With no qualified primary every AI profile stays blocked (A§2.2); the engine, scenarios and replays stay available; submit as unqualified with the reason |
| IR-22 | A query skips the workspace filter and leaks another tenant's project, job, trace or cache entry | Medium · critical | 06 Accounts | An isolation-suite failure; a route test that needs no session | `requireProject` on every ID route; row-level security under a non-owner role; the isolation suite (T-25) over every route, stream and the live document | Keep API-level isolation and the T-25 suite if row-level security slips (the first new-scope cut, §3 step 6) |
| IR-23 | Collaborative edits diverge, lose an edit or break an invariant (a dangling edge, a duplicate slug ID) | Medium · high | 16 Collaboration | A convergence property failure; a `repair` notice in a journey | Yjs CRDT types with typed transactions; server-side `repair` after every merge; convergence properties (T-26) from Stage 2 | Read-only followers (one editor at a time) for the demo, keeping presence |
| IR-24 | Live sync competes with recompute in the browser, or with jobs in the API process | Medium · medium | 16 Collaboration | fps under the T-08 target with two users; event-loop lag over 50 ms | Debounced persistence (2 s, at most 10 s); awareness at 10 Hz; recompute on the merged state only; per-project and per-user connection limits | Throttle remote updates to 5 Hz; hide cursors above five users |
| IR-25 | Accounts and sessions add a security hole (credential stuffing, session fixation, invitation reuse) | Low · high | 06 Accounts | A security-review finding; an auth test that passes without a cookie | scrypt hashes, rate limits, rotation on sign-in, hashed single-use invitation tokens, an audit log; no third-party sign-in in the hackathon | Keep access codes as the only sign-in for T1 |
| IR-26 | The new scope (multi-tenancy, real-time collaboration, guided onboarding) does not fit the core release | High · high | 06 Accounts, 15 Onboarding, 16 Collaboration | New-scope slices still open at their stage checkpoint | Slices placed in Stages 2–5 ([core-release scope](./ROADMAP.md#new-scope)); the fit is checked at every stage checkpoint | The new-scope cut order (§3 step 6) |

### Failure tests and documentation access

| Risk | Prevent or detect | If the check fails |
|---|---|---|
| A simulated failure changes the saved design or looks like a saving | Module 12 Scenarios tests independent inputs, zero serving capacity and unchanged billed counts. Its screens label previews and invalidate stale sweep rows. | Discard stale diagnostics, restore the untouched basis and report an incomplete check. Do not rank failures. |
| A secret or connection detail becomes public | The repository and Pages site are public (A§0, 2026-12-20). Keep keys, the gateway origin and host mapping, the signing CA bundle, the original connection sheet, staging research and operational evidence out of Git. Review staged files before each push; keep secret scanning and push protection on. | Revoke or rotate the exposed credential first and tell the organisers. Then remove it from the repository; history and forks keep the old commit. |

## 2. LLM API risks and handling

**Input and spend gates.** Test the 100,000-input-token ceiling before paid work ([LLM-04](./modules/09-ai-gateway-and-providers.md#llm-04)). A list price does not prove the served model, billed tokens or attempt count. Verify both length and spending bounds.

| Failure | Detected by | Behaviour (A§10.2, §10.12, §12.2) | Owner |
|---|---|---|---|
| Gateway unreachable or VPN down | Transport error | At most 2 retries within the job deadline; job `failed` or `blocked` with `E_GATEWAY_UNAVAILABLE`; engine, scenarios and replays unaffected | 09 AI gateway |
| Rate limited (429) | Status and `Retry-After` | Retries respect `Retry-After` and per-attempt reservations; at most 2 concurrent LLM jobs; queue position shown | 09 AI gateway, 08 Jobs |
| Strict JSON Schema unsupported on a route | Probe capability matrix | JSON-only mode with the same local schema validation; never trust an unvalidated shape | 09 AI gateway |
| Refusal or truncated output | Typed `LLMResult` status | No tool dispatch, no cache admission; explicit status; deterministic results still shown | 09 AI gateway |
| Invalid structured output | Zod parse, G1/G6–G8 | Up to 2 repairs per job, then template fallback (drafts) or `degraded` (reports, explanations) | 11 AI draft, 13 AI decisions |
| Usage not reported | `usage: null` | Cost recorded as unknown; the reservation stays counted (never zero) until reconciled | 09 AI gateway, 08 Jobs |
| Proxy retried or fell back | `x-litellm-attempted-retries` or `x-litellm-attempted-fallbacks` above 0, or missing | The row settles `unknown` at its full reservation, never at the final response's cost; resolved by reservation ID and `x-litellm-call-id` ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | 09 AI gateway, 08 Jobs |
| No proxy call ID | A response without `x-litellm-call-id` | The key enters serialised mode for every process (`gateway_keys`): each paid call holds the key's PostgreSQL advisory lock, and its row records the starting and ending key spend. A positive change within the reservation settles the row only while every earlier row on that key is resolved. Zero, negative, larger or overlapping changes stay `unknown` until the organisers' per-key log resolves them, and so does every later row on that key, because a delayed charge lands in a later window. Unresolved rows are listed in the eval report ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | 09 AI gateway, 08 Jobs |
| No attribution evidence | `GET /v1/model/info` unreadable and no organiser mapping; or the first probe call lacks the attempt-count or deployment headers without the organisers' `proxyHeaders` confirmation | Qualification blocked before any further paid call, never assuming a missing header means 0; affected AI profiles blocked (`E_ROUTE_UNAVAILABLE`); deterministic results and replays unaffected (IR-21) | 09 AI gateway, 08 Jobs |
| No confirmed bound | No sourced rate, no confirmed billing bound and no hard cap that fits the bucket | No paid call is sent; the attempt is `blocked` with `E_RATES_UNCONFIRMED`; deterministic results still shown ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | 09 AI gateway, 08 Jobs |
| Reservation bound exceeded | A settled cost above its reservation, or more proxy attempts than the bound's `maxAttempts`; `GET /api/budget` shows `boundExceeded: true` | Every later paid attempt is `blocked` with `E_BOUND_EXCEEDED`; deterministic results still shown; module 09 raises `overheadTokens` in a reviewed PR, and the ledger row is cleared with a reason through module 08 ([LLM: client specification](./modules/09-ai-gateway-and-providers.md#llm-client-specification)) | 09 AI gateway, 08 Jobs |
| Opening balance missing on T1 | Ledger state `unreconciled`; `/readyz` 503 | No paid call is reserved (`E_LEDGER_UNRECONCILED`); Caddy is not started until `/readyz` is green ([PLT-10](./modules/01-platform-and-operations.md#plt-10)) | 01 Platform, 08 Jobs |
| Model route renamed or withdrawn, or discovery fails | Startup or periodic discovery; `routesVerified: false`; 4xx | The server keeps running. A missing primary falls to its qualified fallback, otherwise the profile is blocked (`E_ROUTE_UNAVAILABLE`); replays and the engine stay available. Fix `LLM_MODEL_ROUTES` (configuration, no code) and rerun affected live cases before promotion | 09 AI gateway |
| Live latency above targets | Spans | Progressive delivery; report measured latency; no claims from fixture or replay timing | 11 AI draft, 13 AI decisions |
| Spend overrun | Ledger thresholds | Warn at 60%; non-demo calls blocked at 85%; everything blocked at the cap | 08 Jobs |
| Prompt injection through labels or requirements | Delimited data, plan validation, G6 | Whole-plan rejection; nothing from an invalid plan runs; claims withheld | 11 AI draft, 13 AI decisions |
| Provider-side prompt caching unknown | — | Never assumed free or deterministic; our exact cache is the only reuse, and the demo uses explicit replay recordings, not cache hits | 09 AI gateway |

## 3. Scope-cut order

Follow the [single priority table](../ARCHITECTURE.md#delivery-scope). At each stage checkpoint, record cuts and their impact in `evidence/stages/STAGE-n.md`. Optional work has no reserved capacity; drop it before touching the scheduled Stage 4 work.

1. **P1 evaluations:** LLM jury (T-19), B3 holdout, the full B5 set beyond the P0 slice (T-17, T-18 at their P1 targets), knowledge ablation, stability rerun, T-20 human audit.
2. **P1 UI polish:** click-to-connect, subsystem and AZ group boxes, `[`/`]` replica shortcuts, minimap polish, daily-cycle profile, Markdown report export polish.
3. **Optional engine work:** additional swap shortcuts, crossover search, P99 latency, inter-AZ and NAT costs, tenancy skew modelling, gateway response-cache effect.
4. **P1 platform:** `api`/`worker` role split, Prometheus `/metrics`, BM25 retrieval.
5. **Scheduled work:** switch automatic review to on demand if required by the T-18 slice rule (A§10.9). If S4.7 cannot finish within Stage 4, record the affected failure cases as not delivered. Never move unfinished features into proof, qualification or rehearsal slots.
6. **New scope, if the core release does not fit:** cut in the order of the [core-release scope](./ROADMAP.md#new-scope). The first cut moves IAM-06 row-level security to the extended release and keeps API-level isolation and the T-25 suite; collaboration and onboarding stay demonstrable until the last step.
7. **Demo, if rehearsal exceeds 2:45.** Cut only items that are in the timed script, in this order:
   1. the 5× surge step (keep 1× → 3×);
   2. trace-timeline detail (keep the scorecard).

   The timed script exports only the PDF, so there are no image or JSON export clicks to cut. The B10-01 $200 infeasibility witness is not in the timed script at all; it lives in the eval report. Never cut the positive B10-01 recommendation or the I1 verification.

**Never cut** (A§14.5 "Must"):

- the 13 P0 components and the P0-lite items the samples need;
- sync and async edges; workload controls with peaks; exports;
- engine propagation, cache and queue maths, capacity, health, Erlang C, cost with official links, determinism, verdict, "Breaks at";
- surge, scaling and swap;
- the validated, sized, verified draft; the Advisor; the decision report; the Architect with certificates; claim tokens with G6/G7; basic traces;
- the eval report, the demo and the one-page note;
- tenant isolation (T-25) and convergence (T-26) for whatever part of the new scope ships.

**Allowed simplifications** (they do not violate the brief) are in [README.md](./README.md) §3.3.

## 4. Time sinks and feature fallbacks

### 4.1 Features most likely to overrun

| Feature | Why it eats time | Containment | Module · stage |
|---|---|---|---|
| Cost model with tiers and elasticity | Many billing units, decimal arithmetic, account-level tier aggregation | P0 services only; aggregate per price ID once per month; goldens B9-11–B9-14 | 03 Engine · Stage 3 |
| Queue and stream fluid model | Interval splitting, recovery, unbounded states | Piecewise-constant regimes only; B9-08/09 from the oracle | 03 Engine · Stage 2 |
| Live collaboration (shared document, sync, versions, collaborative apply) | Two state models (CRDT and store), version semantics, apply while others edit, reconnect edge cases | One Yjs document per project; the server owns versions and apply; no offline editing or comments in P0 | 16 Collaboration · Stages 3–4 |
| Accounts, workspaces and invitations | Password storage, sessions, role checks on every route, invitation links | No email, no SSO; scrypt from Node; one `requireProject` helper; the isolation suite | 06 Accounts · Stages 2–4 |
| Enumerator, bounds and certificates | Proof rules and missing-price handling | ≤ 8 switches and ≤ 256 topologies declared up front; brute-force oracle (B10) | 12 Scenarios · Stages 4–5 |
| Architect agent and merge | Runs alongside the enumerator; checkpoints | Agent proposals go through the same sizing and engine path; model failure never stops the search | 13 AI decisions · Stage 4 |
| Chart transcription and reference mapping | Typos in transcribed chart rows; SKU filters for the gap offers | Two-person check against the original chart; pinned offers; exactly one SKU per reference price ID; fail loudly | 02 Catalog · Stage 2 |
| Knowledge authoring (A§10.4.3) | 24 cards, ≈ 18–20 patterns at P0 (≈ 25 at P1), rules, references | GD-9 depth; GD-13 split; patterns limited to those referenced; the five-step process with AI-assisted drafting from official pages ([GD-29], D-27) | 10 Knowledge · Stages 2–4 |
| G6 claim validation and renderer | False rejections of legitimate text | Allow-list generated from the catalog; false-rejection fixtures | 11 AI draft · Stage 3 |
| Exports | DOM-to-image quirks, fonts, CSP | Fixed export viewport; IR-7 fallback | 04 Editor · Stage 5 |
| T1 promotion | Unknown host constraints | Confirm access early; packaging dry run on `rc-0` (end of Stage 4); pre-staging and readiness in [PLT-09](./modules/01-platform-and-operations.md#plt-09); tarball path; `--check-config`; promotion of the pre-staged host takes about 1 h | 01 Platform · Stages 4–6 |
| Job runner hardening | Outbox, fencing, deadlines, finalisation and boot reclaim in one slice | Tests written with the code; boot reclaim is the first cut (IR-15) | 08 Jobs · Stage 3 |

### 4.2 Feature priorities and fallbacks

| Feature | Priority | If its dependency fails | Fallback that still satisfies the brief |
|---|---|---|---|
| Palette, canvas, inspector | P0 | — | — |
| Preview worker | P0 | Worker bundle fails in a browser | Canonical server run after each committed edit ("Verifying…"); slower but correct |
| Engine | P0 | — | Never replaced or approximated; a defect blocks the affected feature until fixed |
| Pricing data | P0 | Price List download fails for a gap offer | Chart entries are unaffected; manual cited entries in the same schema for the reference gaps (RK-2) |
| Scenarios (surge, scaling, swap) | P0 | — | — |
| AI draft | P0 | Gateway unavailable or output invalid after repairs | Labelled reference template that passed G1–G3; preview fixture; never an unverified graph, and an infeasible as-built design is shown as infeasible |
| Advisor | P0 | Gateway unavailable | Click-a-number derivations and one-click scenario buttons still work; the chat shows the job's status |
| Decision report | P0 | Prose fails G8 | Deterministic comparison with its recommendation, no-fit action, `withheld` or `all_blocked` outcome; "AI explanation unavailable" (`degraded`) |
| AI Architect | P0 | Model fails mid-run, or the attempt runs out of time | The enumerator continues; the certified result comes from the deterministic search alone; an unfinished search keeps `INCOMPLETE` with its frontier and "Continue search" |
| Reviewer R1 | P0 (advisory) | Model fails | G5 checklist findings only |
| Traces | P0 | Timeline view slips | Basic span list from `GET /api/traces/:id` |
| Exports | P0 | Image export fails | SVG from the viewport; table-only PDF |
| Eval report PDF | P0 | PDF rendering fails | Markdown report, PDF regenerated later |
| Live AI qualification (T-24) | P0 (hard) | Access or rates missing | Mark **blocked**; submit as **Submitted (unqualified)** with the reason; the preview demo stays labelled "Simulated AI"; a recording of the last verified deployment if one exists |

## 5. Final deliverables checklist

| # | Deliverable (brief R6.x, A§15.3) | Owner | Verified by | Due | Location |
|---|---|---|---|---|---|
| 1 | **Working platform**: approved Crest (T1) URL with tested judge access, distinct from the team preview | 01 Platform | S6.1; the E2E judge path on T1; `/api/meta` shows the release versions | Stage 6 (final build at the code freeze) | Submission form (access instructions only through the organisers' channel) |
| 2 | **Evaluation report** (Markdown and PDF) with the release status | 18 Evaluation (inputs from 03 Engine and 09 AI gateway) | Regenerates from stored runs; every threshold has a status; live, probe, fixture and replay separated; states **Qualified release** or **Submitted (unqualified)**, set after both rehearsals | Stage 6: draft after T1 qualification; final after both rehearsals | `evidence/eval/` |
| 3 | **Short demo** (live, about 2:45) | 18 Evaluation (rehearsals); one presenter, the team supports | Two timed rehearsals ≤ 2:45 on the frozen release image in fresh judge sessions, with zero new charges ([demo execution plan](./ROADMAP.md#demo-execution-plan)) | Stage 6, rehearsal 2 | Live |
| 4 | **Recorded videos** of the verified deployment: a backup and a final one | 18 Evaluation | Backup after rehearsal 1; final after rehearsal 2; SHA-256 stored for both; uploaded before submission | Stage 6, before submission | `evidence/release/` (or the submission's file store) |
| 5 | **One-page architecture note** printed from the HTML flow per A§15.4 | 18 Evaluation | One A4 page; pricing links resolve; I1 figures match the release build; preview label present | Stage 6 | `docs/systemcraft-architecture-note.pdf` |
| 6 | **Exports**: image (PNG, SVG), PDF, JSON | 04 Editor | E2E: files open; PDF price and metric links resolve; the JSON `ArchitectureExport` re-import gives the same `inputHash`, `resultHash` and input origins | Stage 5 | In the app |
| 7 | Repository README with run instructions and versions; generated capacity, latency, pricing and assumptions pages | 01 Platform; 02 Catalog for the generated pages | `pnpm docs:gen` fresh in CI; a clean-clone run following the README | Stage 6 | Repository root, `docs/reference/` |
| 8 | Traces of engine and AI runs (R5.1) | 08 Jobs | The trace view shows the demo jobs with tokens and spend | Stage 6 | In the app |
| 9 | Live AI evidence (T-24) | 09 AI gateway | Trace IDs for the uncached draft, Advisor answer, decision report and Architect proposal | Stage 6 | `evidence/release/LIVE-TRIALS.md` |
| 10 | Release record (image ID, bundle digests, versions) | 01 Platform | Matches `/api/meta` on T1 | Stage 6, at the code freeze | `evidence/release/RC-1.md`, tag `release-1` |
| 11 | Blueprint and [interactive HTML architecture](../index.html#architecture) | 18 Evaluation | Check links, keyboard access and all component and flow details locally and on the Pages site; Markdown links open GitHub's rendered view there. Distinguish planned and shipped scope. | Stage 6 | `docs/` on public `main`, published at <https://meet-sukhadiya-142.github.io/systemcraft/> |
| 12 | Demo replay recordings for the AI beats | 09 AI gateway, 08 Jobs | Made after the prompt freeze on the release image and **published** for judges; each replays in a fresh judge session on a fresh sample copy with zero ledger rows | Stage 6, after T1 qualification (re-recorded and republished after the code freeze if the image changes) | In the app (`GET /api/recordings`) |
| 13 | **Reference price chart** (organisers' requirement for prices outside their chart): every AWS-reference price and derived quantity rule the release uses, with official links and retrieval dates (A§5.15) | 02 Catalog (a second person checks) | Generated by `tools/docs-gen` from the release snapshot; T-06 confirms it lists exactly the `aws_reference` entries and derived rules | Stage 6 | `evidence/release/reference-price-chart.md` and `.pdf`, attached to the submission |

**Submission rule.**

- A deliverable is checked off only with its location and the person who verified it.
- Anything blocked is submitted with an explicit "blocked" note saying what is owed.
- The submission states the release status. "Submitted (unqualified)" is an honest, complete submission. It is never relabelled "done" or "qualified".

## 6. Environment and demo fallbacks

| Situation | Fallback | Never |
|---|---|---|
| Preview host down | Run the stage checkpoint on local Compose; redeploy to another team-controlled host [GD-6] | Develop on T1 |
| T1 late | Escalate in Stage 4; keep preparing; mark live qualification blocked at the Stage 6 checkpoint if still missing | Connect the preview to Crest; copy data between environments |
| Gateway down during judging | Explicit replay of the published recordings, labelled "Replayed"; engine-only beats | Present fixture output as live AI; rely on a cache hit |
| A judge replay fails in a fresh sample copy | The judge-scoped demo project, in which every beat's recording was already replayed ([GD-26]) | Relax project isolation; fall back to a live call |
| T1 unreachable during judging | Approved VPN backup host with the same image and the latest dump | Send judges to the preview as if it were the release |
| Database failure | Restore the latest dump (restore tested in Stage 6, before the code freeze) | Restore a dump from another environment |
| Everything down | The recording of the verified deployment | — |
