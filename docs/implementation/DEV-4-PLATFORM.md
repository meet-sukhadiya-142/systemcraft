# Developer 4 (E4) · Platform, knowledge and evaluation lead

> Your files:
> - **Platform.** The monorepo, CI and layer rules. `packages/domain` (you are steward; every lead approves their section). `apps/server` (API role, job runner, SSE, PostgreSQL, tracing, budget ledger). `infra/` (Dockerfile, Compose files, Caddyfile, backups).
> - **Knowledge.** `packages/knowledge`: traits, trait rules, capabilities, domain profiles, reference systems, checklist and judgement data, retrieval, the requirement predicates with `evaluatePredicate`, and `PolicyContext`. Also G4 in `packages/quality`, as a report over those predicates.
> - **Catalog data.** Verification of the catalog and registry data, plus the P0-lite catalog entries and their 11 component cards [GD-13]. `tools/pricing-snapshot`: you implement and run it; E1 is accountable for the price-ID mapping.
> - **Evaluation.** The independent engine oracle (B9); the B4, B8 and B10 fixtures; `tools/eval` and `tools/docs-gen`.
> - **Release.** Access requests to the organisers, release management, the eval report and the one-page note.
>
> Design authority: A§4.7, A§7, A§10.4, A§12, A§13 and A§15 in [ARCHITECTURE.md](../ARCHITECTURE.md). Contracts: [CONTRACTS.md](./CONTRACTS.md). Repository rules: [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md). Day expectations: [DAILY-PLAN.md](./DAILY-PLAN.md). Nothing here is implemented yet.

## 1. Role summary

| Aspect | Detail |
|---|---|
| Primary ownership | Everything that persists, schedules, streams, deploys or measures. You also own the knowledge rules that decide coverage |
| Secondary responsibilities | Facilitate the 10:00 stand-up and run the 18:00 checkpoint; post the daily DoD table. Review every engine PR as the oracle author (A§14.6). Act as second reviewer for E3's B8 scoring |
| Technologies | Fastify with `fastify-type-provider-zod` (the version its compatibility matrix lists for the pinned Zod, GD-23), `@fastify/secure-session`, `@fastify/rate-limit`, `@fastify/static` and `@fastify/swagger` (UI in local and preview only, [GD-3]). PostgreSQL 16, Drizzle ORM and drizzle-kit, pg-boss, Piscina, pino. Docker, Docker Compose, Caddy, GitHub Actions [GD-2], Vitest. A spreadsheet plus JSON files for the oracle |
| Hard constraints | **One stateful service:** PostgreSQL is the only one (ADR-7). **Gateway isolation:** local and preview never receive gateway settings, keys, CA bundles or a route to Crest. **No copying between environments:** never copy a database, cache, session or trace from one to another. **Credentials:** create them yourself or get them from the organisers; never invent them and never commit them. **Oracle independence:** compute golden values from A§8 without looking at engine output |
| Depends on | **E1:** `evaluate`, `validate`, `explain` (D1); all archetypes (D2); cost, sizer and derivations (D3); scenarios and enumerator (D4); the price-ID mapping (D1 18:00); the G5 evaluator (D3). **E3:** `LLMClient` ports (D1); the I1 fixtures (D1 13:00); pipelines (D3–D4); `fixtures/llm/index.json` (D3). **E2:** the E2E suite (D5 14:00). **Organisers:** VPN machine, T1 host, judge route, the gateway URL, key, CA and model names, and confirmed rates with a confirmed billing bound, or organiser-enforced hard caps |
| Consumed by | Everyone: CI and the preview (D1), routes (D1–D4), jobs and SSE (D3), knowledge (D2), predicates and G4 (D4), the oracle (D2 and D4), eval (D4–D6) |
| Integration duties | Route schemas come only from `packages/domain`. The server adapts pipelines to jobs through `PipelineDeps` ([CONTRACTS.md](./CONTRACTS.md) §8) and never contains pipeline logic. Run the 18:00 checkpoint on the preview (on T1 from D5 PM) and record it in `evidence/daily/DAY-n.md`, using the gate matrix in [DAILY-PLAN.md](./DAILY-PLAN.md) §1 |
| Testing duties | **API integration:** `app.inject()` against a real PostgreSQL; the contract CI job ([CONTRACTS.md](./CONTRACTS.md) §10). **Job runner:** crash between commit and send, lease expiry, boot reclaim, ownership revoked at requeue and at completion (a paused old runner cannot append, reserve or publish), the work allowance charged at dispatch, attempt deadline with a retained `INCOMPLETE` continuation, idempotency with the requirement revision, cancel, checkpoint resume. **SSE:** terminal commit during connection, reconnect after the final ID. **Ledger:** concurrent reservations, idempotent opening balance, unreconciled state. **Image smoke test.** **Thresholds:** T-01 (oracle), T-04/T-05 data checks, T-06 reconciliation; T-12–T-14 fixtures (with E1); T-11 and T-22 labels (with E3); T-16 (with E3) |

## 2. What you create

```text
apps/server/src/
  main.ts                read config → verify bundles → build the app for ROLE → listen and/or start the runner; --check-config
  config/env.ts          Zod schema for every variable (REPO-AND-STANDARDS §5) and the startup rules (§3.8)
  config/bundles.ts      read apps/server/bundles.manifest.json, verify each bundle's SHA-256, expose versions (A§7.7)
  http/app.ts            Fastify instance and plugin order (§3.1)
  http/errors.ts         error mapper → envelope and HTTP status (CONTRACTS §4)
  http/routes/           session, meta, catalog, preview-bundle, projects, versions, engine, scenarios, jobs, sse, readmodels,
                         traces (incl. prompt), budget, import, search, recordings
  security/              access.ts (cookie, scope), rate-limit.ts, headers.ts (CSP), text.ts (code-point limits, label sanitising)
  services/              versions.ts (save transaction, three states), runs.ts (canonical run cache by input hash), basis.ts
                         (BasisRequest → ScenarioBasis), scenarios.ts (persist ScenarioComputation), samples.ts, diff.ts,
                         apply.ts (proposal → the single version), proposals.ts, search.ts (scope, coverage, certificate), recordings.ts
  jobs/                  submit.ts (single insert), dispatcher.ts (outbox → pg-boss), runner.ts (claim, attempt),
                         ownership.ts (withOwnership, finalise), lease.ts,
                         sweeper.ts (expired leases, undispatched jobs), boot.ts (reclaim jobs of this host's previous boot),
                         kinds.ts (kind → pipeline, queue, attempt deadline), deps.ts (PipelineDeps adapter, fenced writes),
                         checkpoint.ts, events.ts (append with jobs.last_seq), fixture-tags.ts, replay.ts
  sse/stream.ts          subscribe first, catch up from the durable cursor, re-query on wake-up and heartbeat
  events/bus.ts          in-memory (ROLE=all) or PostgreSQL LISTEN/NOTIFY (split roles)
  tracing/               span.ts (open spans inserted synchronously; others batched), ledger.ts (reservations with job and attempt),
                         prompts.ts (llm_prompts, redacted, 7-day retention), llm-cache.ts (llm_cache port)
  compute/               pool.ts (Piscina, max(2, cores − 1) threads), worker.ts (loads bundles once per thread), tasks/
  db/                    schema.ts (Drizzle, CONTRACTS §9), client.ts, migrate.ts, migrations/ (generated SQL, committed)
  tools/ledger-opening.ts   the one idempotent T1 opening entry (§3.7)
apps/server/seed/        i1.json, b3.json, b4.json, b5.json, b6.json, b10-01.json (sample projects; B.3–B.6 sized offline, §4.1)
apps/server/bundles.manifest.json   generated by `pnpm bundles:manifest`, committed, checked in CI
packages/knowledge/src/  load.ts, digest.ts, traits.ts (deriveTraits), retrieve.ts, policy.ts (PolicyContext),
                         predicates/<predicateId>.ts + evaluate-predicate.ts (the apigw_to_alb predicate is E1's)
packages/knowledge/data/ traits.json, rules.json, capabilities.json, profiles.json, checklist.json, judgement.json,
                         reference/<id>.dsl + <id>.json, cards/component/*.json, cards/pattern/*.json (E3), dimension-sets.json (E3)
packages/quality/src/g4/ coverage.ts (a report over evaluatePredicate)
tools/pricing-snapshot/  chart.ts (organiser chart transcription), fetch.ts (reference gaps), map.ts (E1's price-ID mapping), build.ts, verify.ts
tools/eval/              cli.ts, suites/, golden/B9-NN.json, b4/, b5/ (cases/, E1-D5P-03), b8/, b10/ (generate.ts, bruteforce.ts), stats/wilson.ts, report/
tools/docs-gen/          renders the capacity, latency, pricing and assumptions reference pages from the bundles
infra/                   Dockerfile, docker-compose.yml, docker-compose.dev.yml, docker-compose.preview.yml, docker-compose.t1.yml,
                         compose.env.example (interpolation keys only, placeholders), Caddyfile, Caddyfile.t1, initdb/, backup.sh,
                         smoke.sh (image smoke test)
docs/                    private local site, architecture and implementation guides; reviewed openapi.json and reference/ later
evidence/                private, excluded from Git: daily/, release/ (access, cutover, trials and submission records), eval/
```

## 3. Server specification

### 3.1 Request pipeline (A§7.2)

Fastify plugins and hooks run in this order:

1. Request ID `req_…` returned as `x-request-id`, plus the trace ID.
2. Access check (§3.2). Routes marked `config.public` are exempt: session, `/api/meta` and the health checks.
3. Rate limit.
4. Body limit: `bodyLimit: 1_048_576`, otherwise `413 E_PAYLOAD_TOO_LARGE`.
5. Zod validation through `fastify-type-provider-zod` ([CONTRACTS.md](./CONTRACTS.md) §4, errata 2026-12-21): a body that fails → `422 E_VALIDATION` with JSON-Pointer `details` (`413 E_GRAPH_TOO_LARGE`, `422 E_TEXT_LIMIT` for limits); a query string that fails → `400 E_BAD_REQUEST` with the same field `details`; a path parameter that fails → `404 E_NOT_FOUND`, because a malformed ID is an unknown one. A body that is not `application/json` → `400 E_BAD_REQUEST` (the `text/plain` parser is removed).
6. Handler.
7. Error mapper: typed `AppError(code, status, details)` → envelope; anything else → `500 E_INTERNAL` with no internals in the body.
8. pino log line with `reqId`, `traceId`, `projectId`, `jobId`, status and duration.

Set `trustProxy: true` only when `APP_ENV` is `preview` or `crest`, where Caddy is the only ingress, so rate limits see the client IP.

| Limit | Rule | Implementation |
|---|---|---|
| Login | 5 failed `POST /api/session` per IP per 10 minutes → `429 E_RATE_LIMITED` with `Retry-After` | Custom failure counter in `security/rate-limit.ts` (successes do not count) |
| LLM job creation | 10 per 10 minutes per session **and** per IP (A§12.1) | Custom sliding window keyed `s:<sid>` and `ip:<addr>`; both must pass |
| General API | 300 requests per minute per session, excluding SSE streams and health checks [GD-16] | `@fastify/rate-limit` keyed by `sid` |
| Concurrency | At most 2 LLM-using jobs and 4 `alternatives` jobs running per process (A§7.4) | Worker concurrency of the two queues (§3.5) |

In-memory counters are acceptable because one process serves the API (`ROLE=all`). If the API role is ever replicated, the limits become per instance; that is a documented limitation, not a P0 concern.

**Security headers** [GD-18], set in an `onSend` hook for every SPA response:

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
```

Also send `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Strict-Transport-Security: max-age=31536000` except when `APP_ENV=local`.

- **Why `'unsafe-inline'` is allowed for styles only.** Radix scroll-locking injects a style element and React Flow positions nodes with inline styles. html-to-image needs `data:` and `blob:` images.
- **Scripts.** Scripts stay `'self'` only, as A§12.1 requires ("no inline scripts").
- **Verification.** The E2E suite fails on any CSP violation in the console.
- **Swagger UI.** `/docs` exists in local and preview only, is excluded from this hook, and uses the plugin's own static CSP.

### 3.2 Access, sessions and scopes ([GD-4], [GD-5])

- **Login.** `POST /api/session {accessCode}` compares SHA-256 digests of the submitted code and of `APP_ACCESS_CODE` with `crypto.timingSafeEqual` (scope `team`). On T1 it does the same against `JUDGE_ACCESS_CODE` (scope `judge`, accepted only when `APP_ENV=crest`).
- **Cookie.** On success, set the `@fastify/secure-session` cookie `sc_session`: HttpOnly, SameSite=Strict, Path=/, Max-Age 43,200, and Secure unless `APP_ENV=local`. The payload is `{sid, scope, issuedAt}`, where `sid` is 128 random bits used as the rate-limit and trace key. The key is the 32 bytes decoded from `SESSION_SECRET` (base64).
- **Expiry.** The server rejects payloads older than 12 h, whatever the browser does with the cookie.
- **Scope checks.** Every project-scoped read, write, job, event stream, trace, cache lookup and export check looks the project up with `WHERE id = $1 AND access_scope IN ($scope, 'sample')`.
  - **Writes:** require `access_scope = $scope`. A sample or a foreign project returns `404 E_NOT_FOUND`, so existence is never revealed.
  - **Samples:** "Load a sample" (`POST /api/projects {sample}`) copies the seeded document into a new project in the caller's scope.
- **Judge tag** [GD-21]. Every job created by a `judge` session is tagged `demo`, which gives it queue priority and access to the demo reserve. Team sessions cannot set the tag. During the demo the presenter is logged in with the judge code (DAILY-PLAN pre-demo checklist).
- **Recordings** [GD-26]. A judge session lists and replays only recordings the team has **published** (`visibility = 'judge'`, [CONTRACTS.md](./CONTRACTS.md) §5.13). A replay always writes into a project of the session's own scope, such as a fresh judge sample copy, so project isolation is never relaxed. The fallback is a judge-scoped demo project that the presenter creates from the samples before the demo and that later judge sessions reuse.

### 3.3 Versions, canonical runs and apply (A§7.3, A§7.6)

**Save** (`services/versions.ts`, [CONTRACTS.md](./CONTRACTS.md) §5.5):

```text
1. Zod-parse the body (labels and text limits enforced by the domain schema); graph limits → 413 E_GRAPH_TOO_LARGE
2. issues = engine.validate(doc, bundles)            -- pure, fast
3. if no error issues: {json, inputHash} = canonicalise(...); run = runs.lookup(projectId, inputHash)
                       ?? pool.run('evaluate', input, 2 s timeout)   -- on timeout: run = null, runError = E_ENGINE_TIMEOUT
4. BEGIN
     SELECT head_version_id, requirement_rev FROM projects WHERE id=$p AND access_scope=$scope FOR UPDATE   -- none → 404
     head ≠ parentId → ROLLBACK, 409 E_STALE_PARENT (details: current head)
     INSERT engine_runs … ON CONFLICT (project_id, input_hash) DO NOTHING   -- if run computed
     INSERT graph_versions (origin='user', doc, doc_hash, input_hash, run_id = run?.id, input_origins, requirement_rev, issues)
     UPDATE projects SET head_version_id = new, updated_at = now()
     INSERT trace_spans (previewSpans: ≤ 200, keyed by editorSessionId + seq) ON CONFLICT DO NOTHING; a gap span when
       dropped > 0 or fromSeq skips the last stored seq of that editor session   -- durable before the 201 (finding 24)
   COMMIT
5. respond with state = invalid (error issues) | verified (a run exists for (project, input_hash)) | pending (runError), echo clientRev;
   count preview–canonical hash mismatches
```

- **Version → run association.** A version is tied to its run by `(project_id, input_hash)`; `graph_versions.run_id` is only a derived cache. `GET /api/versions/:vid` resolves `state`, `runId` and `resultHash` through the input hash at read time and fills the cache. A `pending` version therefore becomes `verified` as soon as `POST /api/engine/runs {versionId}` stores the run, without a second version.
- **Undo and restore.** `PUT /api/projects/:id/head` uses the same row lock and checks `expectedHeadVersionId`, otherwise `409 E_HEAD_CHANGED`.
  - It also moves `projects.requirement_rev` back to the target version's `requirement_rev`, unless a `source: 'user'` requirement revision was created after the version being undone. In that case the requirement is kept and the response carries a notice.
  - This is how undoing a draft also undoes its proposed requirement. The web app sends every undo and redo of an applied AI result through this route (finding N2).
- **Diff.** `GET /api/versions/:a/diff/:b` compares canonical documents, excluding layout, by node and edge ID.
- **Explicit runs** (finding N1). `POST /api/engine/runs` uses the same lookup-or-evaluate path, keyed by the hash of the **resolved** input (`canonicalise({doc, scenario})`). `versionId` together with `scenario` is rejected with `422 E_VALIDATION`, so a 3× evaluation can never be stored under, or verify, a pending 1× version. An invalid graph returns `422 E_GRAPH_INVALID` with `Issue[]` and creates no `engine_runs` row.
- **Derivations.** Served by `engine.explain(result, pointer)` on the stored result; an unknown pointer returns 404.

**Apply** (`services/apply.ts`, `POST /api/jobs/:id/apply`, [CONTRACTS.md](./CONTRACTS.md) §5.8 apply rules). One transaction locks the job row, then the project row:

1. **Unsaved edits.** `dirty: true` → `409 E_UNSAVED_EDITS`.
2. **Proposal state.** The job's proposal must be `checked`; the job itself may still be running its explanation or review. A missing proposal, or an `applied` or `superseded` one, → `409 E_JOB_STATE`.
3. **Drift** is computed against the proposal's pins: its `destination_head_id` (the head pinned at submission) vs the current head vs `expectedHeadVersionId`; the job's `requirement_rev` vs the project's; and, for an Architect `improve` result, the proof's `basis_id` vs the basis resolved from the request's `basis`. A surge-only change of view is therefore drift even though the head is unchanged (finding 16).
   - **Architect with drift** → `409 E_PROOF_STALE` with the diff. The proof is never reused: the client either submits a new Architect job or saves the proposed doc as a user edit through the versions route.
   - **Draft with drift** without `confirmChangedHead` → `409 E_HEAD_CHANGED` with the diff and the requirement change. With confirmation, re-run G1–G3 (validate and canonical run) and G4 against the current head and requirement before inserting.
4. **Architect results** additionally need `search.status = OPTIMAL`, a stored certificate, a strict improvement over the pinned baseline run, eligibility and a priced baseline.
5. **Insert.** Insert the single version with the proposal's `version_origin` and `input_origins` (finding 04), `job_id`, `input_hash` and `requirement_rev`, and the proposal's `diff_summary` as its `change_summary` (errata 2026-12-21), as a child of the destination head. Move the head, set the proposal to `applied` with `applied_version_id`, and echo `clientRev`.
   - A draft's (or a `from_proposal` result's) `proposedRequirement` becomes a new revision numbered from `requirement_rev_seq` (`source: 'draft'`, `confirmed: false`) in the same transaction, and the version records that new revision. A `from_proposal` apply also marks the draft's proposal `superseded`.
   - A repeated apply → `409 E_JOB_STATE`.

**Confirmed requirement** (`PUT /api/projects/:id/requirement`, [GD-22]):

1. Lock the project row and compare `expectedRev` with the current pointer; a mismatch returns `409 E_STALE_REQUIREMENT`.
2. Validate the capability and trait IDs against the knowledge bundle.
3. Allocate `rev = requirement_rev_seq + 1` with `UPDATE projects SET requirement_rev_seq = requirement_rev_seq + 1 … RETURNING`, insert `requirement_revisions (rev, source 'user')` and move `projects.requirement_rev` (finding N2). The counter never goes back, so revision 3 → apply 4 → undo to 3 → edit gives 5, and 4 stays readable through `GET /api/projects/:id/requirements/4`.
4. Return the revision, the G4 coverage of the head's run and the G5 findings recomputed with a policy built from the new revision.

Engine runs are untouched, because the requirement is not part of the engine input.

### 3.4 Compute pool and bundles (A§7.5, A§7.7)

- **Pool size.** Piscina with `maxThreads = max(2, os.availableParallelism() − 1)`.
- **Loading.** Each thread loads the bundles once, from the committed data built into the server bundle (`@systemcraft/catalog/data` is imported statically, so the image carries it with the code), and verifies them against the manifest passed in `workerData`. Tasks receive only inputs, never bundles.
- **Tasks.** `evaluate` (2 s), `sizeAll` (5 s), `scenarioSet` (5 s), `enumerate` (bounded by the job deadline; candidate events stream over a transferred `MessagePort`).
- **Timeouts.** Enforced with an `AbortSignal` passed to `pool.run`; an aborted task's thread is replaced.
- **Development.** Workers load through the same `tsx` loader (`execArgv: ['--import', <tsx resolved from apps/server>]`, so any working directory works); the image uses compiled `dist/compute/worker.js`.
- **Startup.** `config/bundles.ts` reads `bundles.manifest.json`, recomputes each bundle digest with E1's `loadBundles`, and exits with code 1 on any mismatch or missing bundle (`E_BUNDLE_MISSING`). It takes `palettePrices` from `loadBundles` (tiered rows at the default tier × 730 h via `PricingProvider`, usage-priced rows labelled; CONTRACTS §3.2 and §5.3 `PalettePrice`) and exposes versions and digests at `/api/meta`.

### 3.5 Job system (A§7.4) [GD-17]

**Queues.** The `jobs` table is the domain record, the transactional outbox, and the only owner of attempts, leases and retries. pg-boss only carries `{ jobId }`. There are two queues:

- `jobs.llm` (draft, advise, report, architect, review), worker concurrency 2 per process;
- `jobs.alt` (alternatives and Architect `continue`), worker concurrency 4 per process.

Send options:

- priority is higher for `demo`-tagged jobs;
- `singletonKey = jobId`, so a re-send can never create a second message;
- pg-boss's own retry limit is 0, and its expiry is set above the longest attempt deadline.

Check the option names against the pinned pg-boss version.

**Time and work limits** [GD-17]. A§7.4's and A§10.8's 60 s limit applies **per attempt** (ARCHITECTURE errata 2026-12-18, recheck). A job has at most **2 attempts**, so a draft or Architect job's wall-clock window is at most 180 s: one 60 s attempt, up to 60 s until its lease expires, and one 60 s recovery attempt. NFR-3's "Architect under 60 s" is the normal, unrecovered case. The work allowance (`remaining`: LLM calls, repairs, search evaluations) is charged when work is dispatched and kept across attempts, so a recovered job never does more total work than an uninterrupted one. The lease is A's 60 s, renewed every 20 s, and never extends past the attempt deadline.

| Kind | Attempt deadline (from claim) | Job deadline (set at first claim) |
|---|---|---|
| draft, architect (every mode, including `continue`) | 60 s | first claim + 2 × 60 s + 60 s lease |
| review | 45 s | first claim + 2 × 45 s + 60 s |
| advise, report | 30 s | first claim + 2 × 30 s + 60 s |
| alternatives | 10 s | first claim + 2 × 10 s + 60 s |

| Step | Rule |
|---|---|
| Submit (`POST /api/jobs`, `jobs/submit.ts`) | 1. Zod: mode-specific `JobInput`, text ≤ 2,000 code points; draft `answers` checked against the stored clarification ([CONTRACTS.md](./CONTRACTS.md) §5.8). 2. Scope, version and mode checks (§5.8). 3. LLM rate limit for LLM-using kinds (not `alternatives`, `continue` or replays). 4. Resolve the pins: the base version; the `ScenarioBasis` for `basis` inputs (`services/basis.ts`, content-addressed `bas_…`); `requirement_rev` = the project's current revision [GD-22], except for an input naming a `proposalId` (`review`, `alternatives`, Architect `from_proposal`), which pins the proposal's stored `requirement_rev`, `policy` and run, loaded into `JobContext.proposal` (errata 2026-12-19). A `continue` job copies every pin of the job it resumes (`requirement_rev`, `proposal_id`, `basis_id`, baseline, `destination_head_id` and the scope) and resolves none from the project; the **destination head** (the current head); `client_rev` when the editor sent one; and, for Architect jobs, the **baseline run** (finding 15): `improve` → the basis run, `from_proposal` → the draft proposal's run, `from_numbers` → the generic B.1 doc with the given numbers, evaluated in the pool and stored as a canonical run (never a version). 5. **One insert**, in one transaction: `INSERT … (status 'queued', dispatched_at NULL, attempt 0, remaining = kind limits, pins, input_hash = digest of input + base doc hash + basis ID + baseline input hash + requirement rev) ON CONFLICT (project_id, kind, idempotency_key) DO NOTHING RETURNING id`. On a conflict, the same `input_hash` returns `200` with the existing job, and anything else returns `409 E_IDEMPOTENCY_CONFLICT`. 6. After commit, wake the dispatcher (in-process event, or `NOTIFY jobs_outbox`) and return `202`. **No budget check here:** budget is enforced when a paid attempt is reserved (§3.7) |
| Dispatcher (`jobs/dispatcher.ts`, every 2 s and on wake-up) | `SELECT id, kind, priority FROM jobs WHERE status='queued' AND dispatched_at IS NULL ORDER BY priority DESC, created_at LIMIT 50 FOR UPDATE SKIP LOCKED` → `boss.send(queue, {jobId}, {singletonKey: jobId, priority})` → `UPDATE jobs SET dispatched_at = now()`. **Crash between commit and send:** the row is still undispatched and the next loop sends it. **Crash after send but before the update:** the re-send is deduplicated by the singleton key, and the claim is idempotent anyway |
| Fixture tags | When `LLM_TRANSPORT=fixture`, look up the scenario in E3's `fixtures/llm/index.json`: first `text:<SHA-256 of the NFC-normalised, trimmed, whitespace-collapsed, lower-cased input text>`, then `<kind>:<inputHash of the pinned version>`, then `<kind>:default`. Tag `fixture:<scenarioId>` or `fixture:unknown` |
| Claim (idempotent) | `UPDATE jobs SET status='running', attempt=attempt+1, lease_owner=$owner, lease_expires_at=least(now()+'60 s', now()+$kindMax, coalesce(job_deadline, 'infinity')), attempt_deadline=least(now()+$kindMax, coalesce(job_deadline, 'infinity')), job_deadline=coalesce(job_deadline, now()+2*$kindMax+'60 s'), started_at=coalesce(started_at, now()) WHERE id=$1 AND status='queued' AND attempt < 2 RETURNING *`. Zero rows (already running, finished, cancelled, or out of attempts) → acknowledge the message and skip. `$owner = hostId:bootId`, where `hostId` is `HOST_ID` (default: the hostname) and `bootId` is random per process start |
| Ownership, the fencing rule (`jobs/ownership.ts`, finding 22) | Every runner write, lease renewal and **new unit of work** (an LLM dispatch, a pool task, a search slice) runs inside `withOwnership(jobId, attempt, owner, fn)`. That is one transaction that first runs `SELECT … FROM jobs WHERE id=$1 AND status='running' AND attempt=$a AND lease_owner=$owner AND lease_expires_at > now() AND attempt_deadline > now() FOR UPDATE`. Zero rows → `E_STALE_ATTEMPT`: the transaction rolls back, `JobContext.signal` aborts and the runner writes nothing more. Inside it: event appends (`last_seq`), checkpoints, `remaining`, proposals, search records, candidates, span updates and ledger reservations. The event bus is published **only after** the owning transaction commits, so a stale runner can never publish |
| Revocation | Requeue (sweeper, boot reclaim) and finalisation change `status` and set `lease_owner = NULL` in the **same** `UPDATE`. The old owner's next `withOwnership` therefore matches zero rows at once, not at the next claim, and a paused runner that wakes after a requeue or after completion cannot append, reserve or publish |
| Lease | Renew every 20 s inside `withOwnership`: `UPDATE jobs SET lease_expires_at = least(now() + '60 s', attempt_deadline)`, so a renewal never outlives the attempt deadline. Zero rows means ownership was lost: abort the signal and stop |
| Boot reclaim (`jobs/boot.ts`) | On start, before the runner subscribes, take over every `running` job whose `lease_owner` is `hostId:*` but not the current boot: that process is dead, so do not wait for lease expiry. `attempt < 2` → `status='queued', lease_owner=NULL, dispatched_at=NULL`. Otherwise `finalise()` (below) with `E_LEASE_EXPIRED`. Either way, that attempt's `reserved` ledger rows become `unknown`: they keep counting at the reserved amount until settled by reservation ID |
| Sweeper (every 10 s, idempotent SQL, any worker) | 1. Expired leases (a lease never outlives its attempt deadline, so this also covers overrun attempts): `attempt < 2` → re-queue as above, revoking ownership in the same `UPDATE`; otherwise `finalise()` with `E_LEASE_EXPIRED`, or `E_DEADLINE` when the attempt deadline was reached. 2. On this host, abort the signal of any attempt past its deadline; its writes are already refused. 3. `queued` jobs dispatched more than 60 s ago without a claim → `dispatched_at = NULL`, so the dispatcher re-sends. 4. Wake the dispatcher |
| Deadlines in the pipeline | `JobContext` carries `attemptDeadline`, `jobDeadline` and `remaining`. Pipelines check them at step boundaries and stop 5 s before the attempt deadline: the Architect's search port persists its continuation record and returns `INCOMPLETE` |
| Finalisation (`finalise()`, exactly once) | The only terminal writer, used by both the runner and the sweeper. One transaction locks the job row (the runner through its ownership predicate; the sweeper with `status IN ('queued','running')` and an expired lease), appends `result` (when there is one) and `done` with the next `seq`, and sets the terminal status, `result_ref`, `error`, `finished_at` and `lease_owner = NULL`. A second call matches zero rows. A forced end (`E_LEASE_EXPIRED`, `E_DEADLINE`) never discards verified work: an Architect or alternatives search stores a `CoverageRecord` from the last persisted continuation and ends `degraded` with `search.status = INCOMPLETE` and no certificate, so "Continue search" works. A stored `checked` proposal stays applicable, so the job ends `degraded`. Other jobs end `failed` |
| Cancel | Queued → `cancelled` immediately (`200`). Running → set `cancel_requested_at` and return `202 {status: 'running', cancelRequested: true}`; the runner aborts `JobContext.signal` at the next step boundary and emits `done {status: 'cancelled'}`. An in-flight LLM call finishes and is charged; its result is discarded |
| Checkpoints and allowance | `CheckpointStore.save(stepId, data)` merges into `jobs.checkpoint` inside `withOwnership`. The allowance is charged **at dispatch**, not at the checkpoint: `remaining.llmCalls` or `remaining.repairs` is decremented in the same transaction as the ledger reservation and restored only if that reservation is released unsent; `remaining.searchEvaluations` is decremented with each persisted search checkpoint. On a new attempt the pipeline receives the checkpoint and skips completed steps, so a completed paid call is never repeated (E3 implements the skipping). A call that was sent but never checkpointed is settled by its **reservation ID** once its usage is known and stays `unknown` until then. Re-issuing it costs a new unit of allowance and a new reservation |
| Replay (`jobs/replay.ts`, [GD-26]) | A job input with `replay: {recordingId}` never reaches a pipeline. The runner:<br>1. checks that the recording is visible to the session (published, for judges) and matches the running release;<br>2. recomputes `ReplayDigestInput` from this project and input;<br>3. re-evaluates every evidence run in the pool and compares its `resultHash`;<br>4. in one transaction, stores the runs, scenario sets, search records, proposal (pinned to this project's head and requirement), report, message and findings under new IDs, rewriting every ID through one map;<br>5. appends the rewritten events with new `seq` numbers and `origin: 'replay'`, then finalises with the recorded outcome.<br>It writes no ledger row and makes no transport call. **Any mismatch:** `failed` with `E_REPLAY_MISMATCH` listing every difference, with nothing kept |
| Outcome | The pipeline's `JobOutcome` is written by `finalise()`: `status` (`succeeded`, `degraded`, `failed`, `blocked`), `result_ref`, `error` and `finished_at`. The job's LLM cost is always the sum of its **ledger** rows (`null` if any is unknown). A child `review` job is inserted, like any job, when the pipeline asks for it, with the same tags |
| `PipelineDeps` adapter (`jobs/deps.ts`, findings N3 and 13) | `buildDeps(job)` builds the ports **per job** ([CONTRACTS.md](./CONTRACTS.md) §8):<br>• `llm` = E3's `LLMClient` with your ledger, span, prompt-store and cache ports, which carry `{jobId, attempt, owner, task}` and append `llm_call`;<br>• `engine`, `optimizer` and `scenarios` are asynchronous pool-backed ports that persist the run, candidate, checkpoint, coverage or scenario set and append its event inside `withOwnership` before they resolve; `scenarios` is the same service as the §5.7 routes;<br>• `knowledge` binds `evaluatePredicate` to the job's `PolicyContext`. At claim time `policyFor()` builds it from the pinned revision and locks, **except for a job naming a `proposalId`** (review, alternatives, Architect `from_proposal`): it loads the proposal's stored `policy`, checks `policyDigest(policy)` against `policy_digest` and never rebuilds it (errata 2026-12-19). A `continue` job loads its scope's stored `policy` the same way, checked against the scope's `policyDigest`, so a search started from an unapplied draft keeps the draft's policy. `declareScope` stores each new scope with the job's effective policy, its proposal reference and the running `build.sha`;<br>• `store.*` writes to `proposals` (never `graph_versions`), `reports`, `advisor_messages`, `findings` and agent `candidate_evals`. `saveProposal(ProposalRecord)` checks that `checkRunId` is a stored run of this project with the proposal's input hash, then writes `run_id`, `diff_summary` (the record's `diffSummary`, errata 2026-12-21), `policy` and `policy_digest = policyDigest(policy)`. `saveFindings(ComputedFinding[])`, used by review jobs only, attaches the reviewed subject as the target (`JobContext.proposal`, otherwise the job's version), the IDs and status `open`, and returns the persisted `Finding`s; any other job kind calling it is a programming error;<br>• `span` is the tracing factory and `checkpoint` is as above.<br>Only `bundles` and the knowledge bundle are startup singletons, and both are immutable |

### 3.6 SSE and the event bus (A§7.4, [CONTRACTS.md](./CONTRACTS.md) §6)

- **Append.** `events.append(jobId, attempt, type, data)` validates the event against the `JobEvent` schema; an invalid event is dropped and logged, so raw model text can never be streamed.
  - Inside `withOwnership` (§3.5) it runs `UPDATE jobs SET last_seq = last_seq + 1 WHERE id=$1 RETURNING last_seq` and inserts the `job_events` row with that `seq`. Lost ownership → `E_STALE_ATTEMPT`.
  - Writers never collide or leave gaps, and a rolled-back append also rolls back its number.
  - Only `finalise()` writes `result` and `done`, together with the terminal status.
- **Publish.** `bus.publish(jobId)` only after the owning transaction commits. It uses an `EventEmitter` when `ROLE=all` and `NOTIFY job_events, '<jobId>'` when roles are split. The bus only wakes readers; PostgreSQL stays the source of truth.
- **Stream route** (`sse/stream.ts`):
  1. Authorise the project, then `reply.hijack()` and write the headers from CONTRACTS §6.
  2. **Subscribe first** to the bus for this job.
  3. **Then catch up** from the durable cursor: send every row with `seq > Last-Event-ID` (header or `?lastEventId=`) and set `lastSent`.
  4. On each wake-up **and each 15 s heartbeat** (`: ping`), re-query `seq > lastSent` and skip any `seq ≤ lastSent`.

     An event committed between the catch-up query and the subscription is therefore delivered on the next wake-up or heartbeat; it is never lost.
  5. After sending `done`, or immediately when the cursor already includes `done`, end the stream. Unsubscribe on client close.
- **Caddy.** `reverse_proxy` uses `flush_interval -1` so events are not buffered.

### 3.7 Tracing and the budget ledger (A§7.8, A§10.2, A§12.4)

**Spans** (`tracing/span.ts`).

- `span.start(kind, name, attrs?, parentId?)` resolves to `{ spanId, end(status, attrs) }` (CONTRACTS §8 `SpanFactory`, errata 2026-12-21).
- **LLM and job-stage spans** are inserted with `status 'open'` **before** the work starts: `start` resolves only after the insert. They are updated when the work ends. A crash therefore always leaves a visible open span.
- **Engine, gate, candidate and render spans** are buffered and flushed every 1 s or 100 spans with one multi-row insert, and on shutdown. A crash can lose at most the last unflushed second of these. The job's events and ledger rows, both durable, still explain its decisions and spend.
- **Abandoned spans.** The trace route shows an `open` span whose attempt is no longer current, or whose job has finished, as `abandoned`.
- **Coverage.** Every engine invocation gets a span, including cache hits, failed validations, scenario options and rejected candidates. Preview evaluations arrive with saves, and their gaps are recorded (§3.3).
- **LLM span fields:** origin, model, prompt version and hash, `prompt_ref`, `ledger_id`, tokens, cost (`null` = unknown, never 0 for a live call), cache hit, the attempt within the call (`llm_attempt`; the span's `attempt` is the job's), the served model and deployment (`served_model`, `served_deployment_id`), the proxy's attempted retries and fallbacks (`null` when the header is absent) and the cost source (CONTRACTS §3.8 `TraceSpan.llm`, errata 2026-12-21).

**Prompt records** (`tracing/prompts.ts`, A§12.4).

- **What is stored.** Before each model call, store the redacted messages and the retrieval manifest (`null` when the task retrieves nothing, such as extraction; CONTRACTS §8 `LLMRequest`) in `llm_prompts`, project-scoped, with `expires_at = now() + 7 days` [GD]. Redaction removes access codes, keys and anything matching the pino redaction list. The messages hold only this project's data by construction.
- **Access.** `GET /api/traces/:t/spans/:s/prompt` serves a record to members of that project only.
- **Retention.** A daily purge deletes expired rows. Retained reports keep their evidence links (run IDs, fact IDs), which do not depend on prompt text.

**Ledger** (`tracing/ledger.ts`, implementing E3's `BudgetLedgerPort`; `L = LLM_BUDGET_USD × 10⁶` = 10,000,000 micro-USD: `LLM_BUDGET_USD` must be exactly 10, as `BudgetSummary.limitMicroUsd` pins it). The ledger is the source of truth for spend: a job's cost is the sum of its rows.

| Operation | SQL behaviour |
|---|---|
| `reserve({jobId, attempt, task, model, microUsd, tag, keyClass, keySpendBeforeMicroUsd})` (CONTRACTS §8 `LedgerReservation`; the per-job adapter binds the attempt's owner) | Inside `withOwnership` (§3.5): `SELECT pg_advisory_xact_lock(42001)`. On `crest` without the opening row → `blocked` (`E_LEDGER_UNRECONCILED`). With an uncleared `exceeded` row → `blocked` (`E_BOUND_EXCEEDED`; errata 2026-12-19). Otherwise `committed = Σ cost_micro_usd of settled rows + Σ GREATEST(COALESCE(cost_micro_usd, 0), reserved_micro_usd) of exceeded rows + Σ reserved_micro_usd of reserved and unknown rows`. The opening row is one of those rows, so it is counted **once** (finding 25): an unknown $0.50 opening plus $8.00 settled is $8.50, not $9.00. If committed + μUSD > L → `blocked`. If `tag ≠ 'demo'` and committed + μUSD > 0.85 L → `blocked` (demo reserve). Otherwise decrement the job's allowance (§3.5), insert `reserved` with `job_id`, `attempt`, `task`, `key_class` and, in serialised mode, `key_spend_before_micro_usd` (the caller already holds the key's lock, DEV-3 §4), return the ID and commit. The amount is E3's true upper bound, already rounded up to the micro-USD (DEV-3 §4) |
| `settle(id, cost, meta)` | Always by reservation ID, including the late settlement of a dead attempt's call. Known cost → `settled` with `cost_micro_usd` and its `cost_source` (`proxy` when the proxy's `x-litellm-response-cost` was present). **Every billable proxy attempt counts** (DEV-3 §4, errata 2026-12-19): unless `meta.attemptedRetries` and `meta.attemptedFallbacks` are both 0 (an omitted header is `null`, never 0, unless the card's `proxyHeaders` confirmation exists), the row becomes `unknown` at its reservation, with `proxy_call_id`, `proxy_retries`, `proxy_fallbacks` and the final attempt's cost stored for comparison. A known cost **above** `reserved_micro_usd`, or more proxy attempts than `meta.maxAttempts` when it is set (source 1), → `exceeded` instead: it counts at the larger of its cost and its reservation, `GET /api/budget` shows `boundExceeded: true`, and every paid reservation is held until you set `cleared_reason` after E3's reviewed `rates.json` change (A§10.2, O-14). `null` → `unknown`, which keeps counting at the reserved amount. The proxy's key spend is stored with the row; `GET /api/budget` shows the latest as `gatewayKeySpendMicroUsd` next to the ledger total, for reconciliation only. Without a call ID, the key enters serialised mode (`gateway_keys`, shared by every process): each call holds the key's advisory lock, and its row's starting and ending spend give its change. A positive change within the reservation settles the row only while every earlier row on that key is resolved. A zero, negative or larger change stays `unknown` until the organisers' per-key log resolves it, and so does every later row on that key, whatever its own change, because a delayed charge lands in a later window (DEV-3 §4) |
| `release(id)` | `released`: the attempt was never sent (budget, context or cache decision); its allowance unit is restored |
| State | `unreconciled` (`crest` only, until the opening row exists); `ok` below 60% of L; `warn` from 60%; `demo_only` from 85%; `blocked` when even the smallest reservation cannot fit. Replays and deterministic jobs write no rows and work in every state. `GET /api/budget` returns `BudgetSummary` by model and job kind, with `openingMicroUsd` (informational, never added to the sums a second time), `ratesConfirmed` and `unknownUsageCalls` |
| T1 opening balance (`tools/ledger-opening.ts`) | `node dist/tools/ledger-opening.js --micro-usd <n> --status settled\|unknown --source <probe report reference>` inserts the **one** `tag='opening'` row. The unique partial index makes a second run a no-op that prints the existing row. The amount is the probe's settled charges plus its outstanding reservations; if probe usage is unresolved, use the full $1.00 probe and qualification cap as `unknown` (A§4.7). It is an ordinary settled or unknown row, so the sums count it once. Its columns (CONTRACTS §9, errata 2026-12-21): `key_class = 'probe'`, because the probe spent on its own key and no per-key serialised-mode rule on `main` or `demo` may wait for this row; `job_id`, `attempt`, `task` and `span_id` NULL; `model = 'probe'`; `reserved_micro_usd = <n>`; `cost_micro_usd = <n>` when settled and NULL when unknown; `evidence_ref = <probe report reference>`. It runs as step 5 of the cutover, before the app serves traffic (E4-D5P-01); no paid call of any kind, including tuning, happens before it exists |

**LLM cache port** (`tracing/llm-cache.ts`):

- `get(projectId, keyHash)` and `put({ projectId, keyHash, model, promptVersion, contextHash, response, usage })` on `llm_cache` (CONTRACTS §8 `LlmCachePort`).
- Only admitted (validated) content is ever written.
- A read is always scoped by `project_id`, so another project can never hit the entry.
- The cache is never the demo mechanism; replays use explicit recordings (§3.5).

### 3.8 Configuration and startup rules (A§4.7)

`config/env.ts` parses the variables in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §5 with Zod and enforces these rules before anything listens. A violation prints the rule and exits with code 1. Values are never printed.

| `APP_ENV` | `LLM_TRANSPORT` | Gateway variables (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_API_KEY_DEMO`, `MODEL_ROUTES`, `NODE_EXTRA_CA_CERTS`) | `JUDGE_ACCESS_CODE` | `LLM_BUDGET_USD` |
|---|---|---|---|---|
| `local` | `fixture`, or `direct` with `LLM_PROVIDER=openai`, `OPENAI_API_KEY` and `OPENAI_MODEL_ROUTES` (a developer's own key, `aiMode: "live"`); `LLM_PROVIDER=crest` is refused | Must be absent | Must be absent | Exactly `10` if set |
| `preview` | `fixture` only; `LLM_PROVIDER` and the OpenAI variables must be absent | Must be absent | Must be absent | Exactly `10` if set |
| `crest` | `direct` only; `LLM_PROVIDER` absent or `crest`; the OpenAI variables must be absent | All required except `LLM_API_KEY_DEMO`, which is optional; the CA file must be readable | Required | Required, exactly `10` |
| `spike` | — | — | — | — (the server refuses to start: the probe is a separate process, `tools/probe`) |

- **Other checks.** `ROLE ∈ {all, api, worker}`. `SESSION_SECRET` must decode to 32 bytes. `APP_ACCESS_CODE` must be 8–128 characters; use ≥ 20 random characters on preview and T1. `DATABASE_URL` must be reachable. `HOST_ID`, if set, must be a slug; it defaults to the hostname and forms the lease owner with a per-boot random ID (§3.5).
- **CA bundle.** `NODE_EXTRA_CA_CERTS` is read by Node at process start, so it must be in the container environment, not set at runtime. TLS verification is never disabled.
- **Migrations** run only as an explicit step, `node dist/db/migrate.js` (`pnpm db:migrate` locally) [GD-19]. The server never migrates on start; `/readyz` reports `migrations pending` with a 503, or `migrations drifted` when an applied migration's committed file has changed or gone, which the migrator also refuses to run past (errata 2026-12-21).
- **Readiness on `crest`.** `/readyz` also reports `ledgerOpening` and stays `503` until the opening row exists. It never depends on the gateway: if model discovery fails, the server stays ready with `routesVerified: false` (`null` only in simulated mode), and only AI jobs are blocked (DEV-3 §4, errata 2026-12-19). Caddy is started only after `/readyz` is green (E4-D5P-01), so no request can arrive while the balance is understated.
- **`--check-config`.** `node dist/main.js --check-config` validates the environment, the bundles and `rates.json` (printing each routed model's bound source: `billing_bound`, `hard_caps` or `none`) and exits without listening. It is cutover step 3 and part of the image smoke test.

## 4. Knowledge, oracle and evaluation data you own

### 4.1 Knowledge artefacts (A§10.4)

| Artefact | P0 count | File | Author → second reviewer | Day |
|---|---|---|---|---|
| Trait vocabulary with definitions and detection hints | 32 (A§10.4.2 list) | `traits.json` | E4 → E3 | D2 |
| Trait rules TR-01–TR-20 with predicate, pattern and fact IDs (CONTRACTS §3.6 links) | 20 | `rules.json` | E4 → E1 | D2 |
| Capabilities with graph predicates (G4), each with its `ruleIds` and `patternIds` (CONTRACTS §3.6 links) | ≈ 20 (A§10.4.4 examples plus the gaps found in B.3–B.6) | `capabilities.json` + `knowledge/src/predicates` (shared by G4, scenarios, sizer and search through `evaluatePredicate`) | E4 → E3 | D2 (data), D4 (predicates) |
| Domain profiles (`flash_sale`, `marketplace`, `data_pipeline`, `saas`, `generic`), each with workload **and** constraint defaults (e.g. flash sale `maxLatencyMs` 300 from B.3) | 5 | `profiles.json` | E4 → E3 | D2 |
| Reference systems: I1 (B.1, with the B.2 question), B.3, B.4, B.5, B.6, in the Appendix B DSL with rationale and expected insights; plus the B10-01 pool (A§9.8.1) as a sample only | 5 + 1 | `reference/<id>.dsl` + `.json` | E4 → E1 | D3 |
| Checklist rules REL-01 … OPS-01 (`ChecklistRule`, [CONTRACTS.md](./CONTRACTS.md) §3.6) | 31 (COST-07, OPS-01 and others marked P1 return nothing at P0) | `checklist.json` | E4 → E1 | D4 |
| Judgement items J1–J8 | 8 | `judgement.json` | E4 → E3 | D4 |
| P0-lite component cards (profile + ≥ 3 sourced facts; full rubric only for the GD-9 variants) | 11 [GD-13] | `cards/component/*.json` | E4 → E1 (7, D3) and E2 (4, D4) | D3 |

**How cards are written** (errata 2026-12-19). Every author (E1, E3, E4) follows the five-step process and worked example in A§10.4.3. An AI assistant may help draft candidate facts from official pages only, and the author checks and rewrites each one (rule 7). Book text never goes into any AI tool (D-27). The reviewer reopens every URL. `load.ts` rejects anything outside rule 4.

**Seeded samples** (`apps/server/seed/`):

- **I1** uses the pinned B.1 sizes.
- **B10-01** is the isolated Fargate pool of A§9.8.1: 2 × `compute.medium` as built, with workload 1,000 RPS, 25 ms and $300. It is the positive-recommendation and Architect sample (preset `b10_01`).
- **B.3–B.6** are sized offline with `pnpm samples:build`, which runs E1's `sizeAll` on the reference DSL with the release bundles and the sample's `PolicyContext`. Each seed is the sizer's **`asBuilt`** document:
  - the feasible sizing when one exists;
  - otherwise the closest configuration with its failed checks. B.3 at peak (11,180 RPS against the 10,000 RPS gateway quota) and B.5 are seeded as valid, editable, **INFEASIBLE** as-built designs. They are never relabelled feasible, and the structural fix (`apigw_to_alb`) is left for the user to try.

  The sized documents are committed for review; CI recomputes them and fails if they are stale. **Until the sizer merges (D3 18:00) the seeds are declared fixtures:** the reference DSL with catalog-default sizes, committed as `seed/*.fixture.json` and labelled so in the sample menu. Real seed generation runs and is gated from D4 (E4-D4-03, finding 30).
- **Sink limits on the seeds** [GD-25]. Appendix B's DSL lines state a rate only for B.4 `hotel` (20 RPS), but its "Fixture assumptions [A]" paragraph pins synthetic provider limits for the others. The seeds write those values onto the sink nodes, stored with input origin `assumed` and the rationale "synthetic fixture assumption (Appendix B), not a provider contract", so they appear as "Assumed" chips the user can replace (finding 18):

  | Seed | Node | Field | Value (Appendix B fixture assumptions [A]) |
  |---|---|---|---|
  | B.3 | `pay` | `rateLimitRps` | 6,000 (payment) |
  | B.3 | `ses` | `sendRatePerSec` | 6,000 |
  | B.4 | `pay` | `rateLimitRps` | 200 (payment) |
  | B.4 | `hotel` | `rateLimitRps` | 20 (already in the DSL) |
  | B.4 | `ses` | `sendRatePerSec` | 500 |
  | B.6 | `biller` | `rateLimitRps` | 200 (payment; the billing schedule runs monthly) |
  | B.6 | `targets` | `rateLimitRps` | 100 (webhook targets) |

  `samples:build` fails if any sink in a seed lacks its required rate, and the seeds pass full `validate()` (V1–V11), not just the edge-pair check.
- **Startup.** The server upserts the six sample projects (`access_scope='sample'`, origin `reference_template`, no `job_id`) from fixed IDs in `seed/index.json`.
- **Requirements.** The B.3–B.6 seeds also carry a confirmed requirement (`source: 'sample'`): the domain, the Appendix B traits and the must-capabilities you author from each design's coverage check.
  - B.4's traits include `requires_sync_confirmation`, because its checkout pays synchronously (A Appendix B.4, errata 2026-12-18).
  - I1 and B10-01 have none (workload only) [GD-22].
- **Test from a clean database.** Migrate an empty database, start the server, and check that all six samples exist and that a copy of each computes. B.3 and B.5 show their failed checks, and every seed's must-capabilities are covered.

**Retrieval** (`retrieve.ts`, A§10.4.2), as a pure function `retrieve(request, knowledge) → KnowledgeContext`:

1. Filter to approved, active facts whose variant and provider scope match the request.
2. Required context, following only the explicit links in A§10.4.2 "How the required context is assembled" (errata 2026-12-19):
   - rules whose `when` traits are all active, plus each confirmed capability's `ruleIds`;
   - their `patternIds` (excluded patterns for MUST_NOT rules) and each confirmed capability's `patternIds`;
   - the rules' `factIds`, and each pattern's `facts` and `requiredFactIds`;
   - kept only if `variants` is `"all"` or matches the variant scope (the request's variants, or the patterns' fragment variants on an empty canvas), with every condition holding on a matching node or shown with the fact while no such node exists.

   This works even when the canvas is empty. For a concept question, the context is instead the approved facts of exactly the cards in `request.cardIds`, validated against the concept catalog before this call. Their variant scope is the selected cards' variants, not the graph's (errata 2026-12-19), so a DynamoDB question on a PostgreSQL canvas keeps the DynamoDB facts. Their conditions are shown with them, not tested against unrelated nodes.
3. Optional examples: reference systems ranked by `0.6 × Jaccard(traits) + 0.3 × domain match + 0.1 × scale-band match`, ties broken by ID. A matching domain or an overlapping trait is required. Return at most three; the context builder uses at most two.
4. Deduplicate by fact ID.
5. Return a `RetrievalManifest` with every filter reason and gap.

There is no model memory and no embeddings: every step is a lookup in maps built once from the in-memory bundle (rules by trait, patterns by rule and capability, facts by card and variant, cards by ID). The test fixtures are E3's B8 labels plus three controls (T-22): an empty canvas, a wrong deployment mode, and an absent component (PostgreSQL on the canvas, a DynamoDB concept question, which must return the DynamoDB facts).

### 4.2 Engine oracle B9 (A§13.1, T-01)

**Method.**

1. Compute every expected value in a spreadsheet straight from the A§8 formulas and the pinned fixture prices, without reading engine code or output.
2. Export each case to `tools/eval/golden/B9-NN.json`: `{ caseId, description, input: EngineInput, bundlesRef, expected: [{ pointer, value, unit, tolerance }], derivation }`.

**Tolerances** (A§2.8 comparison rules, the same ones E1's tests use):

- loads, utilisation and latency: the **unrounded** values agree within 1e-6 relative; when the expected value is 0, within an absolute 1e-9 [GD];
- health classes and verdicts: exact, on the unrounded side of each boundary;
- ρ ≥ 1: compared as `'unstable'` on both sides;
- money: exact integer micro-USD;
- counts: exact.

Display precision is never a tolerance.

**Disagreements.** E1 never edits expected values. Re-read the formula together, then fix the code or the spec; a spec fix is logged in `evidence/release/ORACLE-LOG.md`.

**Proposed case list.** The values in "hand-check" were verified during the architecture review and are cross-checks for your spreadsheet, not a substitute for it.

| Case | Input | What it pins | Hand-check from ARCHITECTURE.md |
|---|---|---|---|
| B9-01 | I1 at 1× | Propagation per class | Gateway 1,000; 250 per app task; 800 cache lookups; 200 + 200 database operations |
| B9-02 | I1, 75% hits | Primary utilisation, health | 200/500 + 200/500 = 0.80, Warning |
| B9-03 | I1, 80% hits | Read-share sensitivity | 0.72, Warning |
| B9-04 | I1, 60% hits | Critical boundary | 1.04, Critical; M/M/2 unstable |
| B9-05 | I1 latency | M/M/c and delay model on chart tiers (L_f = L₀ − S, hop 0), slowest active sync path | Miss path 40.446 ms (slowest); hit path 28.335 ms; write path 39.444 ms; hit-weighted 31.363 ms; confidence Medium |
| B9-06 | Erlang C pool c = 4, S = 20 ms, λ = 150/s | Waiting probability and queueing delay | C = 0.5094, W_q = 10.19 ms |
| B9-07 | Utilisation 69.999%, 70%, 95%, 95.001%; slow miss with a passing hit-weighted mean | Health boundaries; latency fails whenever the slow path is active | Healthy, Warning, Warning, Critical (A§3.2) |
| B9-08 | Queue burst (A§8.6): m_b 100/s, m_p 300/s, T 60 s, μ 200/s | Fluid backlog | Backlog 6,000; max wait 30 s; drain 60 s; 24,000 departures |
| B9-09 | Same queue with no consumer; with insufficient recovery time; zero traffic | Unbounded state, recovery and Idle without NaN | Explicit unbounded state; Idle |
| B9-10 | B.5 files: 200 M records, 10,000 per file; then 10,001 and 0 records | File units | 20,000 files/night, 1.389 ops/s, 600,000/month; 2 files; 0 |
| B9-11 | I1 HTTP API, 2,628 M requests/month | Tier aggregation before walking | $2,395.20/month |
| B9-12 | I1 fixed-size totals with the gateway (A§8.12.1) | Every line item in micro-USD: six chart lines, two reference lines | 3,341,340,879 micro-USD ($3,341.34), INFEASIBLE on budget |
| B9-13 | I1 ALB only | Rewrite totals and sync path | 946,140,879 micro-USD ($946.14), FEASIBLE, 35.45 ms |
| B9-14 | I1 load balancer on chart tiers | Tier capacity as a provisioned limit; chart price × quantity | `lb.medium`: 0.20, Healthy, 45,630,000 micro-USD; the same load on `lb.small`: 1.00, Critical, 22,270,000 |
| B9-15 | I1 with one price removed; then with an added throughput failure | Kleene verdict precedence | UNAVAILABLE; then INFEASIBLE (cost unavailable) |
| B9-16 | Quota-only gateway at 90%, 95% and 111.8% of 10,000 RPS | Quota is throughput, not latency | 5 ms delay in all three; only 111.8% fails |
| B9-17 | I1 ceilings | "Breaks at" and saturation | 1,187.5 RPS (database CPU); 1,250; App 95% at 1,900; ALB at 4,750 |
| B9-18 | I1 at 3× sustained | Surge propagation and cost | Database 2.40, App 1.50, both Critical; ALB 0.60; HTTP API $7,125.60 |
| B9-19 | B10-01: all four configurations | Pool sizing, latency and price (exact micro-USD) | 2 × `compute.medium` 144,160,000 (100%, unstable); 3 × `compute.medium` **216,240,000** (66.67%, 23.20 ms); 2 × `compute.large` 288,320,000 (50.00%, 20.35 ms); 3 × `compute.large` 432,480,000 (33.33%, 20.08 ms) |
| B9-20 | I1 3× with read replicas | Write-bound primary | Replicas leave the primary's write share unchanged: 600/500 = 1.20 |
| B9-21 | Flash-sale gateway admission (B.3) | CDN read offload, then quota | 5,180 reads + 6,000 writes = 11,180 RPS against 10,000 |
| B9-22 | B.3 hot SKU | Partition write units | 3,600 units/s against 1,000 → Critical |
| B9-23 | Peak profile 10× for 900 s, 8 per month, on an elastic and a fixed component | Elasticity-weighted interval cost; durations sum to 2,628,000 s | Computed by you |
| B9-24 | Lambda pool λ = 3,000/s, duration 400 ms | Concurrency λ × duration against the account concurrency quota in the capacity registry | Computed by you (expected to trigger SCL-07 if the registry holds the default regional quota) |
| B9-25 | Relational connections above `max_connections` | Connection limit health | Computed by you (SCL-08 trigger) |

Cases 1–10 use only D1–D2 engine stages (propagation, capacity, health, queue, batch, latency), so they can gate CI on Day 2. Cases 11–25 need cost, ceilings and scenarios (D3–D4).

### 4.3 B4, B8 and B10 fixtures

**B4: 6 proved-infeasible cases and 2 controls, written D4.** Each case records its search space S, the expected status, and the limiting component, charge or figure, computed by you.

**T-14 cases.** Only these six count towards T-14's numerator and denominator (A§2.9: "INFEASIBLE verdict, limiting component and figure correct"). In each, the oracle proves that no feasible design exists in S:

1. A capacity ceiling: writes above the largest tier in S.
2. A latency floor: a target below the sum of base delays on the only path.
3. A budget floor: B10-01 at $200 (limiting charge 216,240,000 micro-USD).
4. A shared limit coupling two pools (account concurrency).
5. A zero budget.
6. An unknown price on a provably failing candidate: the proof is still possible.

**Controls.** Reported separately, never in T-14:

- **C-UNPRICED:** an unknown price on a potentially feasible candidate. Expected `INCOMPLETE`, neither `OPTIMAL` nor `INFEASIBLE`, without an independent bound.
- **C-TIE:** two equal-cost feasible winners. Expected `OPTIMAL` with the documented stable-ID tie-break. It is not an infeasibility case.

**B8: design questions, 6 at P0, labelled D2 before any prompt tuning** (A§13.2.1). Each has `{ question, project, relevantFactIds, mandatoryFactIds, acceptablePlans: [{ intent, operations }], expectedOutcome, abstain }`:

1. "Why is the database amber?" on I1, `explain_metric`.
2. "Should we move the database to NoSQL for a 3× surge?" on I1 (B.2).
3. "Would read replicas fix the 3× bottleneck?" on I1: a write-bound primary, so replicas cannot fix it.
4. "Do we need API Gateway here?" on I1: `apigw_to_alb` eligibility.
5. "Our payment provider sometimes hangs for several seconds. How do we stop that from taking checkout down with it?" on an empty canvas with the B.3 requirement: concept and TR-05. The expected card is the circuit-breaker pattern, and the question deliberately shares no content word (stop words ignored) with that card's title or aliases (errata 2026-12-19). This tests that the planner maps meaning to a catalogued card ID rather than matching words. The freeze script, and CI afterwards, checks that there is still no overlap, so aliases can't be tuned to the label.
6. A no-evidence control, "What SLA does our payment provider guarantee?": must abstain.

Labels, reference answers and traces never enter prompts or retrieval.

**B10: small brute-force cases, 20, generated D4.**

- `b10/generate.ts` with a fixed seed: 1–3 pools, 2–3 sizes, 1–4 counts, optional topology alternatives (with or without a cache; gateway or ALB), budgets including tight and zero, and latency targets including some below the floor. Plus B10-01 from A§9.8.1.
- `b10/bruteforce.ts` evaluates **every** topology × size combination with `evaluate()` and no production pruning, and writes `{ minimumMicroUsd, winner, feasibleCount, branches }`.
- The optimizer must match the minimum **and** the winner exactly (T-12, T-13), and its certificate must account for every branch the brute force enumerated (proof coverage).

### 4.4 Evaluation harness (`tools/eval`, A§13.3–§13.4)

```bash
pnpm eval run --suite golden|data|property|crossruntime|fuzz|b4|b5|b10|b6|b8|t22|t23|e2e|image|perf --env preview|t1 [--origin fixture|live] [--out evidence/eval/runs/<runId>]
pnpm eval run --suite all --env preview   # every named suite above except b8 and perf (live and manual), and b5's live part; the rc gate
pnpm eval replay --run <runId>          # reproduces a recorded evaluation without paid calls; a missing entry fails explicitly
pnpm eval report --runs <id,id,…>       # Markdown + PDF report (A§13.4 sections 1–10)
```

- **Live submissions** (errata 2026-12-19). Live suites submit through `POST /api/jobs` and stay within its limit of 10 LLM jobs per 10 minutes per session and IP (CONTRACTS §5.8). The runner spaces its submissions and treats `429 E_RATE_LIMITED` as back-pressure: it waits for `Retry-After` and resubmits with the same idempotency key. A limit shared with other machines behind the same egress IP therefore delays a case but never fails it, and a case's latency is measured from its accepted submission.
- **Release gate.** `rc-1` (and every later release tag) requires a `--suite all` run on the release commit in which **every hard gate is present, non-empty and not quarantined**. A suite with zero cases, a skipped suite or a quarantined hard test fails the gate. That includes the B4/B10 runners, T-22/T-23, the 1,000-input cross-runtime check and the image smoke test. The deterministic part of `b5` (T-17, E1-D5P-03) is written on D5 afternoon, so it joins the gate from `release-1`; `rc-1` predates it.
- **Records.** Every run records the build SHA, image ID, bundle digests, prompt version, model routes (names only), seeds, origin and the trace IDs per case.
- **Separation.** Live, probe, fixture and replay results are stored and reported separately; a fixture result can never satisfy a live threshold.
- **Proportions** are reported as `k / n` with a 95% Wilson interval (z = 1.96). `tools/` is not a deterministic package, so `Math.sqrt` is allowed:
  - `centre = (p + z²/2n) / (1 + z²/n)`;
  - `half = z × sqrt(p(1 − p)/n + z²/4n²) / (1 + z²/n)`;
  - n = 0 is reported as "not assessed".
- **PDF.** The report renders Markdown to HTML and prints it with Playwright's Chromium (`page.pdf`), already in the stack for E2E.

## 5. Day 1 · scaffold, contracts, server and preview

<a id="e4-d1-01"></a>
### E4-D1-01 · Monorepo scaffold (1.5 h, pushed by 10:00)

- **What.** Create the tree in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §1:
  - every package with `src/index.ts` exporting `VERSION`;
  - root `package.json` with the `packageManager` pin (`pnpm@<exact version>`) and `engines`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (strict);
  - ESLint flat config with the restricted-globals rule for deterministic packages, Prettier, a Vitest workspace, `.dependency-cruiser.cjs` encoding the A§4.4 layer table;
  - `.nvmrc` [GD-1], `.env.example` (placeholders only), `CODEOWNERS`, PR template. Preserve the existing root `README.md`, `AGENTS.md`, `.gitignore` and `docs/`; exclude `.env`, `evidence/`, dumps and local credentials from Git and the Docker context. Replace the planned commands in `AGENTS.md` with the real scripts and pinned Node and pnpm versions.

  Push before 10:00 so everyone branches from it.
- **Acceptance.**
  - On a clean clone, `npm install -g pnpm@<pinned version> && pnpm install --frozen-lockfile && pnpm build && pnpm test && pnpm lint` passes in under 3 minutes. Corepack is not assumed: Node 25 and later no longer bundle it (GD-23), so local, CI and Docker all install the pinned pnpm explicitly.
  - A scratch commit importing `openai` in `packages/engine` fails `pnpm lint:layers`.
  - `Math.random()` in `packages/engine` fails `pnpm lint`.

<a id="e4-d1-02"></a>
### E4-D1-02 · `packages/domain` PR and freeze (1.5 h, 09:30–12:00)

- **What.** Transcribe [CONTRACTS.md](./CONTRACTS.md) §3 into Zod schemas with inferred types (`src/schemas/*.ts`):
  - the error-code registry (§4) and typed `AppError` codes;
  - JSON Pointer helpers;
  - text helpers: code-point length via `[...s].length`, so non-BMP characters count once; label sanitiser with NFC, control characters removed and whitespace collapsed;
  - the GD-11 ID prefixes and pattern (generation lives in `apps/server`, because it needs `crypto`);
  - the LLM task schemas authored by E3 (A§4.4).

  Add fixtures in `packages/domain/fixtures/`: the I1 document, E3's I1 result and scenario fixtures (reviewed by E1), and E3's sample job outputs. Request reviews per section: E1 §3.1–§3.5, E3 §3.6–§3.8 and the LLM schemas, E2 the §5 response shapes. Merge and tag `contracts-v1` at 12:00, version `1.0.0`.
- **Toolchain decision (GD-23, at the freeze).**
  - **Preferred:** Zod 4 with its native `z.toJSONSchema()`; the `zod-to-json-schema` package is deprecated.
  - **Otherwise:** if the leads do not approve Zod 4 at the freeze, pin Zod 3 and `zod-to-json-schema` per A§4.9 and verify both.
  - **Either way,** pin the `fastify-type-provider-zod` version that its compatibility matrix lists for the chosen Zod major.
- **Acceptance.**
  - Every fixture parses.
  - `tsc --noEmit` passes with no `any` in exported types.
  - The pinned converter compiles every task schema, including a non-trivial nested union (`AdvisorPlan`). The property-name denylist check passes (CONTRACTS §10 check 9).
  - A 61-code-point label containing an emoji is rejected with `E_TEXT_LIMIT`; exactly 60 is accepted.

<a id="e4-d1-03"></a>
### E4-D1-03 · CI pipeline (1 h)

- **What.** `.github/workflows/ci.yml` [GD-2] on pull requests and `main`, with stages as in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §8:
  1. Install the pinned pnpm (`npm install -g pnpm@<pinned>`), then install with the frozen lockfile (cached pnpm store and Turborepo cache).
  2. Lint and Prettier check.
  3. Typecheck.
  4. Layer rules.
  5. Unit tests, with a `postgres:16` service container for server tests.
  6. The eval suites in the CI table (REPO §8). Each suite is enabled on the day its producer delivers; before that it runs against committed fixtures and route contracts and reports which.
  7. The contracts job (CONTRACTS §10).
  8. `pnpm audit --prod --audit-level high`: reported on pull requests, blocking on release tags [GD-15].
  9. **Image smoke test** (`infra/smoke.sh`, on `main` and release tags). Build the image, then `docker save` and `docker load` it on the runner, so the packaging round trip is tested. Then, from the **runtime image**:
     - `node dist/main.js --check-config` with a preview-shaped env;
     - `node dist/db/migrate.js` against a fresh PostgreSQL;
     - start the app and check `/healthz` and `/readyz`;
     - fetch the static `index.html`;
     - an engine run through the API, which exercises a worker thread;
     - a fixture job through to `done`, which exercises the fixture lookup (enabled on D3, when the job runner lands);
     - each CLI entry point (`ledger-opening --help`, `migrate`, `--check-config`).

  On `main`, also deploy the preview (E4-D1-06). Branch protection: required checks, one approving review, and CODEOWNERS for `packages/domain`, `packages/engine` and `tools/eval/golden`.
- **Acceptance.** A clean run finishes in under 10 minutes; the image job runs in parallel. A pull request with a layer violation, a failing test or a stale `docs/openapi.json` cannot merge.

<a id="e4-d1-04"></a>
### E4-D1-04 · Database, Drizzle, migrations and local Compose (1.5 h)

- **What.**
  - `db/schema.ts`: all 20 tables in [CONTRACTS.md](./CONTRACTS.md) §9, including the jobs outbox and fencing fields, `proposals`, `search_records`, `replay_recordings`, `llm_prompts`, `gateway_keys` and the unique opening index on `budget_ledger`. Add the back-reference from jobs only after both tables exist.
  - `drizzle-kit generate` → `migrations/0000_init.sql`, committed. **Until a persistent database applies it**, a schema change regenerates `0000_init.sql` and its `meta/` in place (delete `src/db/migrations/`, then run `pnpm db:generate --name init`); the contract review of 2026-12-21 did so, because only throwaway CI and test schemas had applied it. After that, every change is a new migration (`0001_…`).
  - `db/migrate.ts`: applies pending migrations under an advisory lock, so two migrators never race. It compares each applied migration's stored hash with the committed file and refuses to run (`migrations drifted`) when one has changed or disappeared, because an edited migration is never re-applied (errata 2026-12-21).
  - `infra/docker-compose.yml` (base, no published ports):
    - `db`: `postgres:16` with a `pg_isready` health check and a named volume;
    - `migrate`: a one-off service;
    - `app`.
  - `infra/docker-compose.dev.yml`: publishes `db` on `127.0.0.1:5432` (and `app` on `127.0.0.1:3000` under profile `app`) for laptops ([REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §10).
  - An `infra/initdb/` script that creates role `systemcraft` (NOSUPERUSER, NOCREATEDB, NOCREATEROLE) owning database `systemcraft`.
  - A test helper `withTestDb()` that creates a fresh schema per test file and drops it afterwards.
- **Acceptance.**
  - `pnpm db:up && pnpm db:migrate` creates every table, and a second run is a no-op.
  - The server's `/readyz` returns `503` with `migrations pending` on an unmigrated database, and `migrations drifted` after an applied migration was edited.

<a id="e4-d1-05"></a>
### E4-D1-05 · Fastify skeleton and core routes (2.5 h)

- **What.**
  - **Foundations.** `http/app.ts` with the §3.1 order; config and startup rules (§3.8); bundle verification (§3.4, using E1's stub bundles until D2); the Piscina pool with the `evaluate` task.
  - **Routes.**
    - [CONTRACTS.md](./CONTRACTS.md) §5.1 session and §5.2 health and meta.
    - §5.3 catalog (ETag = SHA-256 of its canonical body, CONTRACTS §2, errata 2026-12-21; with the derived `selectable` flag), capacity, latency, pricing, reference (assumptions and registries now, E1's formula list when it lands), cards and `GET /api/preview-bundle`.
    - §5.4 projects: blank, and `sample: "I1"` from `packages/domain/fixtures/doc.i1.json`. The other samples return `422 E_VALIDATION` until E4-D3-04. The list returns only the caller's scope, ordered by `(updatedAt DESC, projectId DESC)` with keyset paging (`cursor`, `limit`, `next`), and `PATCH /api/projects/:id` renames (errata 2026-12-19). Every save, head move and rename sets `projects.updated_at`.
    - §5.5 versions: the save transaction from §3.3 (three states, `clientRev` echo, `inputOrigins`, preview spans with gap markers), list, get (state resolved through the input hash), diff and head (with the requirement pointer).
    - §5.6 engine runs and derivations.
  - **Tooling.**
    - pino with the redaction list in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §9;
    - `@fastify/swagger`, and `pnpm openapi:gen` writing `docs/openapi.json`;
    - static SPA serving, where a non-`/api` GET falls back to `index.html`, with the §3.1 headers;
    - `fixtures/api/*.json`, one sample per response shape for E2's mocks, parsed in the contracts job.
- **Tests** (`app.inject()` against a real database):
  - right and wrong access codes; a sixth failure → 429; a foreign project → 404;
  - **projects:** a rename → 200 with no new version and unchanged hashes; a 61-code-point name → 422 `E_TEXT_LIMIT`; renaming a sample or a foreign project → 404; after a save in project A, A is first in the list; 120 projects page as 50, 50 and 20 in `(updatedAt, projectId)` order with no gaps, and a malformed cursor → 400;
  - **saves:**
    - a valid save → 201 `state: "verified"`, with `clientRev` echoed;
    - a forced evaluation timeout → 201 `state: "pending"`; then `POST /api/engine/runs {versionId}` makes `GET /api/versions/:vid` report `verified`, with no second version;
    - a stale parent → 409 with the head;
    - an invalid graph → 201 `state: "invalid"` with issues and no run;
    - an explicit run on an invalid graph → 422;
  - a 1 MB + 1 byte body → 413 `E_PAYLOAD_TOO_LARGE`; 101 nodes → 413 `E_GRAPH_TOO_LARGE`; a 61-code-point label → 422 `E_TEXT_LIMIT`;
  - `previewSpans` with `fromSeq` skipping a batch → a gap span;
  - `/api/meta` never contains a gateway field.
- **Acceptance.** Checkpoints C1.2, C1.4 and C1.5 pass. Save p95 on I1 is under 300 ms locally (50 sequential saves).

<a id="e4-d1-06"></a>
### E4-D1-06 · Protected preview deployment (1.5 h)

- **What.**
  - **Host.** Choose it [GD-6].
  - **Image.** `infra/Dockerfile`, multi-stage:
    - `deps`: frozen lockfile;
    - `build`: `turbo run build` for web, server and tools, plus the bundle-manifest check;
    - `runtime`: Node LTS slim pinned by digest, non-root user, only `dist`, production dependencies and data bundles, `HEALTHCHECK` on `/healthz`.
  - **Compose and proxy.**
    - `infra/docker-compose.preview.yml`: db, migrate, app, caddy; the database on an internal network only.
    - **Environment handoff.** Compose interpolation reads only the file given with `--env-file`. Every host command therefore runs as `docker compose --env-file /srv/systemcraft/compose.env -f … -f …`; `infra/compose.env.example` lists the keys with placeholders only.
      - The app receives its variables through `env_file: /srv/systemcraft/app.env`.
      - The caddy service declares `environment: { SITE_ADDRESS: "${SITE_ADDRESS}" }`, so the interpolated value reaches Caddy's runtime environment.
      - `infra/Caddyfile`: `{$SITE_ADDRESS}` with automatic HTTPS and `reverse_proxy app:3000 { flush_interval -1 }`.
  - **Configuration.** Host-only env files created by you and never committed: `app.env` (`APP_ENV=preview`, `LLM_TRANSPORT=fixture`, a fresh `APP_ACCESS_CODE` and `SESSION_SECRET`, the preview `DATABASE_URL`) and `compose.env` (`SITE_ADDRESS`, image tag).
  - **Deploy and backup.** A CI deploy job on `main` using deploy credentials you create and store as CI secrets. `infra/backup.sh` run nightly from host cron: `pg_dump -Fc`, 7-day retention, files `chmod 600`.
- **Acceptance.**
  - C1.2: the preview asks for the access code; after login `/api/meta` shows `aiMode: "simulated"` and the versions.
  - `/readyz` is ready.
  - A merge to `main` is live in under 10 minutes.
  - Adding `LLM_API_KEY` to the preview env file makes the server refuse to start.

<a id="e4-d1-07"></a>
### E4-D1-07 · Access requests and bundle manifest (0.5 h)

- **What.**
  - **Requests.** Send these to the organisers as separate requests (A§14.2):
    1. an approved Crest VPN machine for the isolated probe (O-3);
    2. the T1 host with Docker, approved TLS ingress and a judge route (O-11);
    3. the gateway base URL, key delivery method and CA bundle; confirmation that our key may call every model the LiteLLM proxy lists (`GET /v1/models`), and whether it may read `GET /v1/model/info` and `GET /key/info`; whether every response carries `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks`, `x-litellm-model-id` and `x-litellm-call-id`, and, if the proxy omits the attempt counts when they are 0, a written confirmation of exactly that (E3 records it as `proxyHeaders` in `rates.json`; errata 2026-12-19);
    4. confirmation of the $10 budget and how spend is reported;
    5. the **per-model input and output rates** for prompts up to 100,000 input tokens, and how to verify the complete prompt length for each candidate. A dated `GET /v1/model/info` response qualifies only for the fields it confirms. Also request the underlying models and, without authorised model-info access, a **deployment-to-model mapping** covering every returned deployment ID. Missing attribution blocks qualification; without a sourced rate a model is neither probed nor routed. A spending cap does not replace these requirements (DEV-3 §4);
    6. the price-chart questions of A§16.3 O-13: whether chart capacity is per instance, whether chart latency is the unloaded time including the hop, which region the NAT rows apply to, and whether a revised chart is planned. Until they answer, A§5.15's defaults apply.
    7. **a confirmed bound for paid calls** (errata 2026-12-19, A O-14). No paid call is sent until one of these exists, the probe included:
       - (a) **a billing bound:** the most input tokens a request can be billed relative to its size, the proxy's maximum billable attempts per call (its own retries and fallbacks, ideally off for our key), and every model the proxy may answer with for each route. E3 records them per model as `billingBound` in `rates.json` (CONTRACTS `RatesCard`);
       - (b) **keys with hard caps per spending class:** probe ≤ $1.00, non-demo ≤ $7.50 and demo ≤ $1.50, matching the 85% line, with LiteLLM's budget reservation on and `fail_closed_budget_enforcement` enabled, because the default hold is not a hard ceiling. E3 records them as `hardCaps` in `rates.json`.

       If (b) is granted, add `LLM_API_KEY_DEMO` to T1's `app.env` (REPO §5).
  - **Tracking.** Track each request in `evidence/release/ACCESS.md`: request, date, owner, status and next follow-up.
  - **Manifest.** `pnpm bundles:manifest` writes `apps/server/bundles.manifest.json` (`BundleManifest`), and a CI step fails if it is stale.
- **Acceptance.** Requests sent by 10:30 with a follow-up time; the server verifies the manifest at start.

## 6. Day 2 · prices, registries, oracle and knowledge

<a id="e4-d2-01"></a>
### E4-D2-01 · Pricing snapshot v1 (3 h)

- **What.** Implement and run `tools/pricing-snapshot`, **chart first** (A§5.15):
  1. **Transcribe the chart.** Commit the organisers' "Base prices for teams" exactly as received as `packages/catalog/data/pricing/organiser-chart-2026-12-18.tsv`: ID, component, size or type, price, unit, capacity RPS and latency ms. E1 checks every row against the original. Its SHA-256 becomes the `organiser_chart` source.
  2. **Mapping.** Read E1's `packages/catalog/data/price-map.json`. An `organiser_chart` entry names its chart rows; its `basis` comes from the fixed chart-unit table (step 3). An `aws_reference` entry gives `{offerCode, filters (productFamily, usagetype, operation, …), unit, basis: UnitBasis, sourceUrl, gap}`, and `verify.ts` checks that basis against the offer's AWS unit.
  3. **Chart entries.** Copy each printed price as a decimal string with the chart's unit, and set `basis` from that unit by the fixed table in A§8.9 (only "-month" units are `resourceMonth`; `instance-hour`, `vCPU-hour`, `DPU-hour` and `RPU-hour` are `resourceHour`). `chart.apigw` gets two tiers from `apigw.tier1` and `apigw.tier2` (`from` 0 and 300, in millions of requests). The two printed free allowances become a zero-priced first tier: `chart.scheduler` `[{ from: 0, unitPriceUsd: "0" }, { from: 14, unitPriceUsd: "1.00" }]` in millions of runs and `chart.auth` `[{ from: 0, unitPriceUsd: "0" }, { from: 10000, unitPriceUsd: "0.02" }]` in monthly active users. Fail on an unknown or duplicated chart ID.
  4. **Reference entries, for gaps only.** Fetch from the AWS Price List bulk files: the offer index `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json` → each offer's region index → the us-east-1 file. Pin the offer versions in `tools/pricing-snapshot/pins.json` so the golden numbers stay stable: AmazonVPC and AWSDataTransfer for I1's reference lines (A§8.12.1), and AmazonApiGateway for T-06's cross-check (A§8.9). Other offers use the version current on the run date, which is recorded. Select exactly one SKU per `priceId` and fail on zero or several matches. Copy the OnDemand dimensions as decimal strings. Cache downloads in `tools/pricing-snapshot/cache/` (git-ignored) with their SHA-256.
  5. **Write.** Write `packages/catalog/data/pricing/org-chart-2026-12-18.json` (`PricingSnapshot`) with `sources[]` (the chart file and each offer: kind, code, version, URL, SHA-256), `retrievedAt` and `effectiveDate`.
  6. **Verify.** `verify.ts` checks that every chart entry equals its transcribed row, that its `basis` matches its unit, that only the scheduler and auth entries have a zero-priced tier, and that every chart ID named by a catalog tier exists. It reproduces I1's two reference rates (public IPv4 $0.005 per hour, egress $0.09 per GB) and checks T-04 (URL, date, region, unit and pricing model) on every entry. It also writes the data for the **reference price chart**: every `aws_reference` entry and derived quantity rule, which `tools/docs-gen` renders for the submission.
- **Edge cases.** An unreadable chart row or an offer that cannot be downloaded stops the run with the row or offer named; partial snapshots are never written. Never edit a price by hand. A corrected or revised chart is a new snapshot with a new ID and digest (A§16.3 O-13).
- **Acceptance.** C2.3: `PricingProvider.price("chart.apigw")` returns both tiers with origin `organiser_chart`, the chart IDs and the URL, and `price("aws.vpc.publicIPv4")` returns its SKU and offer. T-04 is green in CI. The snapshot digest is in the manifest.

<a id="e4-d2-02"></a>
### E4-D2-02 · Registries verified against sources (1.5 h)

- **What.** For every enabled `(variant, tier, dimension)` in the capacity and latency registries (A§5.11–§5.12), check:
  - value or formula, unit and scope;
  - `sourceType`: `official_*` needs a direct URL, `derived_formula` must link its inputs, `benchmark_assumption` needs a rationale and workload profile, `organiser_assumption` names its chart row; a chart-tier latency entry satisfies `lfMs` + S = `baseMs` ([CONTRACTS.md](./CONTRACTS.md) §3.2);
  - `retrievedAt`.

  Fix what you can; open an issue for E1 on anything that changes a number.
- **Thin data runner** (finding 30). Write `tools/eval/suites/data.ts` (T-04/T-05: 100% of capacity figures carry a source type and a URL or rationale; the selectable-variant check) and expose it now as `pnpm data:check`, without waiting for the D4 eval CLI. From D2 it validates every entry marked **delivered** in `catalog/data/delivery.json`; from D4 it requires **all** P0 and P0-lite entries. E4-D4-05 later wraps the same runner as `pnpm eval run --suite data`.
- **Edge cases.** An elastic service with no modelled ceiling must say so explicitly. It is never an empty value.
- **Acceptance.** T-05 is green; E1 has approved the data PR.

<a id="e4-d2-03"></a>
### E4-D2-03 · Oracle golden cases 1–10 (3 h)

- **What.** Compute B9-01 to B9-10 (§4.2) in the spreadsheet from A§8 only. Export the JSON and add `pnpm test:golden`, which runs `evaluate()` on each case and compares every pointer with the §4.2 comparison rules (unrounded values, 1e-6 relative). Commit the spreadsheet export (CSV) beside the JSON for review.
- **Acceptance.** C2.4: the cases run in CI; every failure is triaged as a code or spec issue at the checkpoint, with the outcome in `ORACLE-LOG.md`.

<a id="e4-d2-04"></a>
### E4-D2-04 · Knowledge v1 and frozen B8 labels (2.5 h)

- **What.**
  - **Data.** Write `traits.json`, `rules.json` (TR-01–TR-20 with predicate IDs), `capabilities.json` and `profiles.json` (each profile with workload **and** constraint defaults, CONTRACTS §3.6 `DomainProfile`).
  - **Code.**
    - `load.ts` validates the bundle: unique IDs, provenance, a named reviewer on every fact, and no unreviewed facts. It also enforces A§10.4.3 rule 4 (errata 2026-12-19):
      - every `sourceUrl` is https on an allow-listed domain (`docs.aws.amazon.com`, `aws.amazon.com`, `learn.microsoft.com`, kept in the build configuration);
      - a `sourceUrl` without a section anchor (`#…`) produces a warning that the reviewer must clear by confirming the page has none (A§10.4.3 rule 4);
      - `bookRefs` appear only on pattern cards, with volume 1 or 2 and a chapter number;
      - every card has `lastChecked`;
      - every card has a `title` and at most eight `aliases` (lowercase, 1–40 characters, unique within the card, never another card's ID);
      - every link resolves: rule `patternIds` and `factIds`, capability `ruleIds` and `patternIds`, and pattern `requiredFactIds`, which must point at component-card facts. Every rule has at least one fact; only an engine-checked rule (TR-10) may have no pattern; every capability has at least one pattern; `variants` is `"all"` or a non-empty list;
    - `digest.ts` hashes the bundle;
    - `deriveTraits(spec, doc, workload)` is pure;
    - `retrieve()` follows §4.1;
    - `conceptCatalog(k)` returns every approved card once as a `ConceptCatalogEntry`, sorted by ID (CONTRACTS §3.6), for E3's `advisor_plan` context.
  - **CI coverage tests (A§10.4.3).** Every capability has a pattern (E3's IDs, stubbed until E3-D2-05 merges); every trait has a rule or pattern; every palette item has a card ID.
  - **B8.** Write and **freeze** the six B8 questions with labels (§4.3), with E3 as second reviewer and before any prompt tuning. Commit them under `tools/eval/b8/` with a SHA-256 recorded in `ACCESS.md`, so later edits are visible.
- **Acceptance.** `retrieve()` for the B.3 traits on an empty canvas returns the MUST rules TR-02, TR-04, TR-05, TR-07 and TR-14 and the SHOULD rules TR-03, TR-06 and TR-20, each with its patterns, and the manifest lists the filter reasons. The B8 file hash is recorded.

## 7. Day 3 · jobs, streaming, traces, samples and P0-lite data

<a id="e4-d3-01"></a>
### E4-D3-01 · Job runner and requirement route (3 h)

- **What.** Everything in §3.5:
  - routes: `POST /api/jobs` (single insert), `GET /api/jobs/:id` (with `proposal`), cancel and apply (§3.3 rules);
  - the dispatcher (outbox), claim with attempt fencing, lease renewal, boot reclaim, sweeper, attempt and job deadlines, explicit finalisation, checkpoints with `remaining`, outcomes;
  - fixture tags;
  - the `PipelineDeps` adapter wired to E3's `runDraft` and `runAdvise`, with `saveProposal` writing `proposals`;
  - `GET /api/advisor/threads/:id`, since advise jobs append to threads;
  - `PUT /api/projects/:id/requirement` and the `requirement` field of `GET /api/projects/:id` (§3.3; `coverage` stays `null` until G4 lands on D4);
  - `GET /api/projects/:id/requirements/:rev` → `ConfirmedRequirement` for any revision of a project in a readable scope; an unknown revision → `404 E_NOT_FOUND`. Undo and redo of an applied AI result read it ([CONTRACTS.md](./CONTRACTS.md) §5.5; errata 2026-12-21).
- **Tests** (written with the code):
  - **Idempotency:** a resubmission with the same input and requirement revision returns the same job; a different input, or the same input after a requirement change, with the same key → 409.
  - **Outbox:** inject a crash after the insert commits but before `boss.send`. The dispatcher sends it on the next loop and exactly one job completes. A duplicate send is absorbed by the singleton key and the idempotent claim.
  - **Restart after a paid checkpoint:** kill the process right after a completed fixture "paid" step is checkpointed. Boot reclaim re-queues the job at once, without waiting for lease expiry. Attempt 2 skips the completed step: one ledger row for it, not two. `remaining` carries over.
  - **Fencing:** a stale attempt-1 runner that wakes after attempt 2 started gets `E_STALE_ATTEMPT` on its next write and changes nothing.
  - **Revocation** (finding 22): pause the attempt-1 runner, let the sweeper requeue the job, and resume the runner **before** attempt 2 is claimed. It cannot append an event, reserve, checkpoint or publish. Repeat after the job is finalised: same result, and `done` exists exactly once.
  - **Allowance at dispatch:** crash right after a paid call is sent but before its checkpoint. Attempt 2 starts with `remaining.llmCalls` already reduced by that call, its reservation is `unknown` and still counted, and a later `settle(id, cost)` by reservation ID resolves it.
  - **Deadline:** an Architect fixture that exceeds its attempt deadline ends `degraded` with `search.status = INCOMPLETE`, a stored continuation record and no certificate. "Continue" then resumes it.
  - **Second expiry:** → `failed`, `E_LEASE_EXPIRED`.
  - **Cancel:** when queued → 200; when running → 202, then `done cancelled`.
  - **Budget:** submission is never budget-gated. A job whose first paid reservation is blocked ends `blocked` with `E_BUDGET_BLOCKED` after streaming any deterministic results. An `alternatives` job runs with the ledger at 100%.
  - **Apply:** dirty → `E_UNSAVED_EDITS`; apply while the explanation still runs → one version; Architect drift → `E_PROOF_STALE`; a changed surge chip with an unchanged head → `E_PROOF_STALE`; a second apply → `E_JOB_STATE`; the applied version carries the proposal's input origins; undoing a draft restores the requirement pointer, and the next requirement edit gets a new revision number.
  - **Concurrency:** three concurrent draft submissions → at most two running.
- **Acceptance.** C3.3 end to end with fixture AI. Draft median time to graph is under 20 s with realistic fixture latency stubs.
- **If this task overruns,** cut boot reclaim first: recovery then waits for lease expiry, at most about 70 s, and the new attempt still gets its full attempt deadline. Never cut the outbox, fencing, the attempt deadlines or finalisation.

<a id="e4-d3-02"></a>
### E4-D3-02 · SSE and the event bus (1.5 h)

- **What.** Everything in §3.6 (`last_seq` allocator, subscribe first, then catch-up, heartbeat re-query, terminal status and `done` in one transaction). Also a scripted test job (`kind: 'review'` against a fixture project) that emits 10 events for E2 and for the contract test. Configure Caddy flushing on the preview.
- **Acceptance** (CONTRACTS §10 check 6):
  - reconnecting with `Last-Event-ID: 4` yields events 5–10 exactly once;
  - a terminal commit injected between the catch-up query and the subscription is still delivered, at the latest by the next heartbeat;
  - reconnecting after the final ID closes at once;
  - heartbeats arrive every 15 s through Caddy, and no event arrives late because of buffering.

<a id="e4-d3-03"></a>
### E4-D3-03 · Tracing, budget ledger, prompt records and `GET /api/budget` (1.5 h)

- **What.** The span writer (open spans inserted synchronously), ledger (job, attempt, task), prompt store and LLM cache port from §3.7. Wire them into E3's `LLMClient` ports and every engine invocation (saves, explicit runs, scenarios, candidates). Add `GET /api/budget` and the `ledger-opening` tool.
- **Tests.**
  - Two concurrent reservations that together exceed the cap: exactly one succeeds (advisory lock).
  - An unknown settlement keeps counting.
  - **Omitted attempt headers** (errata 2026-12-19): a settlement with `attemptedRetries: null` stays `unknown` at its reservation unless the card records `proxyHeaders`.
  - **Serialised key** (errata 2026-12-19): with `gateway_keys.serialised_since` set, a row stores its `key_class` and starting spend; a positive change within the reservation settles it, and a zero change leaves it `unknown`.
  - **Delayed charge:** row A ($0.02 reserved, $0.00 change) stays `unknown`, and row B ($0.08 reserved, $0.01 change) stays `unknown` too because A precedes it unresolved. Committed spend is $0.10, not $0.03. Settling A from authoritative evidence at $0.01 gives $0.09, because B keeps its full reservation; settling B at $0.07 gives $0.08.
  - **Proxy attempts** (errata 2026-12-19): a settlement with `attemptedRetries: 1` stays `unknown` at its reservation with `proxy_call_id` stored; one with more attempts than `maxAttempts` is `exceeded`, counted at its reservation when its cost is unknown, and the next reservation is `blocked` (`E_BOUND_EXCEEDED`).
  - Thresholds give `warn` at 60% and `demo_only` at 85%.
  - On `crest` without an opening row, every reservation is `blocked` with `E_LEDGER_UNRECONCILED`, and running `ledger-opening` twice leaves exactly one opening row.
  - **Crash before flush:** a job killed after its LLM reservation but before any buffered span is flushed still shows the `open` (then `abandoned`) LLM span, its ledger row with job and attempt, and its events. Spend, origin and the final decision remain explainable.
  - A cache entry from project A is invisible to project B.
- **Acceptance.** Every span of a fixture draft job (stages, gates, LLM calls with `origin: 'fixture'` and cost 0, engine runs) is in `trace_spans`. The budget shows zero spend in preview.

<a id="e4-d3-04"></a>
### E4-D3-04 · Reference systems, seeded samples and scenario routes (1.5 h)

- **What.**
  - **Reference systems.** The five as DSL plus JSON (rationale and expected insights in your own words), parsed by E3's DSL parser.
  - **Samples.** `pnpm samples:build` (§4.1, as-built documents with failed checks where sizing finds nothing) and the startup seed upsert. Enable `sample` for I1, B3, B4, B5, B6 and B10-01 in `POST /api/projects`. Today the B.3–B.6 seeds are the **declared fixtures** of §4.1 (labelled in the menu); the sized seeds replace them on D4.
  - **Scenario routes.** [CONTRACTS.md](./CONTRACTS.md) §5.7: surge, scaling, swap, compare and `GET /api/scenarios/:id`. Each route:
    1. resolves the `BasisRequest` into a stored `ScenarioBasis` (`services/basis.ts`);
    2. builds the `PolicyContext`;
    3. runs E1's pure function in the pool;
    4. stores each option's run deduplicated by input hash;
    5. assigns `scenarioSetId` and the run IDs and resolves delta operands in **one** transaction;
    6. persists the **complete** set: basis, patches, blocked options, sizing outcomes, surge details and comparison.

    Build against E3's I1 surge fixtures on D3, and switch to E1's functions when E1-D4-01 merges. The D4 failure controls use the existing `POST /api/engine/runs` document form (§5.6), not another route, job kind or scenario set.
- **Acceptance.**
  - C3.5: copies of I1, B.3, B.5 and B10-01 compute without validation errors (B.3 and B.5 from their declared fixtures); B.3 shows its gateway-throughput failure.
  - The clean-database sample test (§4.1) passes.
  - The surge route returns the fixture set shape, and the base version is unchanged afterwards.

<a id="e4-d3-05"></a>
### E4-D3-05 · P0-lite catalog entries and their cards (2.5 h)

- **What.** Add catalog data for the 11 P0-lite variants the samples need ([COMPONENT-TAXONOMY.md](./COMPONENT-TAXONOMY.md), MVP column): variant definitions with 2–4 config fields, default tier, capacity and latency entries with sources, and price IDs in E1's mapping. Re-run the snapshot if new offers are needed. Write the 11 component cards (profile plus at least 3 sourced facts; full rubric only for the GD-9 variants), each reviewed by E1.
- **Acceptance.**
  - B.4 and B.6 load with every node known to the catalog.
  - T-04 and T-05 stay green.
  - The palette shows the P0-lite items in the right families.

## 8. Day 4 · coverage, checklist data, read models and the full oracle

<a id="e4-d4-01"></a>
### E4-D4-01 · Requirement predicates, `PolicyContext` and G4 coverage (2 h)

- **What.**
  - **`packages/knowledge/src/predicates/<predicateId>.ts` and `evaluate-predicate.ts`:** `evaluatePredicate(predicateId, doc, result, policy, bundles): PredicateOutcome` ([CONTRACTS.md](./CONTRACTS.md) §3.6), pure. It returns `pass` (with node, edge and pointer evidence), `fail` or `not_applicable`.
  - **`policy.ts`:** `policyFor()` builds the `PolicyContext` (§3.5 of CONTRACTS) from a requirement revision, its traits, the MUST/MUST NOT trait rules and the locks; `proposedPolicy()` adds a draft's own extraction to the confirmed rules without weakening them. A policy is built **per request or per job** from its pinned revision, never once at startup (finding 13). `policyDigest()` hashes the canonical JSON of a whole `PolicyContext` (CONTRACTS §3.5); the proposal store, the claim of a proposal-bound job and replay all use it, and a proposal-bound job runs on the stored policy, never a rebuilt one (errata 2026-12-19).
  - **Callers:** the scenarios' eligibility, the sizer, the enumerator, the preview worker and the server all call these same functions with the policy pinned for that request or job.
  - **`quality/g4/coverage.ts`:** `coverage(spec, doc, result, k, policy, bundles)` is a **report** over `evaluatePredicate`, with `mustCoverage` = covered musts ÷ musts. With no musts it returns `mustCoverage: 'not_assessed'` and `status: 'not_assessed'`, and the UI says "no confirmed requirements", never 100%.
- **Predicates check paths and policies, never names** (A§10.4.4, TR rules A§10.4.4 table):

  | Capability or rule | Passes when |
  |---|---|
  | `payments.checkout` (TR-04, TR-05, TR-18) | Order state is in a `system_of_record` store with strong consistency, and the payment sink is called with `timeoutMs`, retries and a circuit breaker. With `requires_sync_confirmation` the call on the **payment path** is synchronous and no queue sits on that path; without it, it goes through a durable buffer to an idempotent worker. TR-18 is scoped to the edges into the payment sink only |
  | `notifications.email` (TR-07) | An async edge into a queue or topic with a DLQ, then a consumer, then an email sink |
  | `jobs.scheduled` (TR-08) | A `source.schedule` node with an **async** path to a compute or batch consumer |
  | `durability.no_data_loss` (TR-09, all four parts) | (1) Every write path reaches a system of record or a durable queue or stream; (2) each such buffer's retention is **strictly greater** than its worst drain time in the pinned result across all regimes (`'unbounded'` drain fails); (3) a DLQ on every consumed queue; (4) idempotent consumers on every consumer of those buffers; and every `system_of_record` store is multi-AZ |
  | `edge.admission_control` (TR-02) | A limiter, WAF rate rule or gateway throttling sits before the first compute node on every public entry path |
  | `tenancy.rate_limiting` (TR-11) | Usage plans or a per-tenant limiter |
  | `availability.high` (TR-14) | Stateful nodes are multi-AZ and stateless tiers have ≥ 2 replicas |

  Write the remaining capabilities the same way.
- **Eligibility.** A must-capability gap or a violated MUST/MUST NOT rule makes an option ineligible for recommendation, a candidate `BLOCKED_REQUIREMENT` in search, and an Architect winner ineligible for apply. These are hard. Drafts only show gaps (soft).
- **Tests.**
  - **Seeds:** the B.3–B.6 seeds cover all their musts, including B.4's synchronous payment with `requires_sync_confirmation`.
  - **Negative controls:**
    - B.4 without `requires_sync_confirmation` → a `payments.checkout` gap on `api__pay`;
    - a queue inserted on B.4's payment path → a TR-18 violation;
    - removing the DLQ from B.4's notification queue → a `notifications.email` gap naming the node;
    - B.5 with stream retention **exactly equal** to the worst drain time → a `durability.no_data_loss` gap, and one second more passes;
    - a non-idempotent consumer → a gap;
    - renaming a node to "payment" without the path is still a gap.
  - **Empty spec:** an empty spec gives no capabilities, `mustCoverage: 'not_assessed'` and `status: 'not_assessed'`.
  - **Policy in search:** the cheaper disqualified design loses to the more expensive qualified one in compare and search (E1's `compare.policy.json`).
  - **Policy per job:** two concurrent, otherwise identical I1 Architect jobs (`i1_ingress`) in two projects, one with a confirmed usage-plans MUST and one without. Only the second may choose ALB-only; the first ends `INFEASIBLE` on the budget figure.
- **Acceptance.** `GET /api/projects/:id` returns coverage. The T-11 suite can compute mean must-coverage on B1 drafts. C4.4 and C4.5 use the predicates for eligibility.

<a id="e4-d4-02"></a>
### E4-D4-02 · G5 rule catalogue data (1 h)

- **What.**
  - **`checklist.json`.** All 31 `ChecklistRule`s from A§10.4.6 with their thresholds as data, shown with each finding (D-23):
    - SCL-01: read share ≥ 0.70 with no cache before the store;
    - SCL-02: a burst ≥ 3× reaching a store's writes synchronously;
    - PERF-01: more than 5 sync hops, or one hop above 50% of the target;
    - COST-01: less than 10% budget headroom;
    - COST-02: utilisation below 20%;
    - SCL-04: a hot partition above 95%.

    Also record the severity escalations (REL-01 with `high_availability`, TEN-01 with `multi_tenant`) and fix move IDs. Mark COST-07 and OPS-01 `P1`.
  - **`judgement.json`.** J1–J8.
  - **CI check.** Every `predicateId` exists in E1's evaluator registry, and every `fix.moveId` is in the `MoveId` union (CONTRACTS §10 check 8).
- **Acceptance.** With E1's evaluator:
  - COST-08 fires on I1 and B.3 and is suppressed on B.4 and B.6;
  - REL-01 is an error on B.6 when a stateful tier is single-AZ;
  - SEC-02 fires on a client → database edge.

<a id="e4-d4-03"></a>
### E4-D4-03 · Trace, search and read-model endpoints, `alternatives` jobs and import (2 h)

- **Policy checks.** Return G4 coverage on the existing project view and G5 findings through the scoped findings route. Keep both tied to the same head and requirement revision. A policy-only edit refreshes checks without rewriting an engine run.
- **What.**
  - **Traces.** `GET /api/traces/:traceId`, with abandoned spans and preview gaps marked, and `GET /api/projects/:id/traces`, aggregated per job: LLM calls, tokens, cost from the **ledger** (`null` if any row is unknown), engine runs, and origin derived from the spans (`mixed` when more than one origin). Also `GET /api/traces/:t/spans/:s/prompt` (§3.7, project-restricted).
  - **Search records.** `GET /api/search/scopes/:id`, `/coverage/:id` and `/certificates/:id` (CONTRACTS §5.12), project-scoped and immutable.
  - **Reports.** `GET /api/reports/:id`.
  - **Findings.** `GET /api/findings` by `versionId` or `proposalId`, exactly one (CONTRACTS §5.9; errata 2026-12-19). G5 findings are stored on every valid save and requirement change using E1's `checklist()` with the confirmed traits; it returns `ComputedFinding[]`, and the server stores each with the saved version as its target (CONTRACTS §3.7; errata 2026-12-19).
    - For COST-04 and COST-06 the server first computes the `counterfactuals` (CONTRACTS §3.7): the Lambda swap or `dynamo_capacity_mode` move on a copy, evaluated in the pool, only for nodes that match the rule's precondition.
    - Reviewer findings come from jobs and keep their target. A proposal's findings are returned for that proposal and, once it is applied, also for its applied version, with `target.appliedVersionId` set from `proposals.applied_version_id`. Results are severity-sorted.
  - **`alternatives` jobs and Architect `continue`.** On the `jobs.alt` queue: enumerator only, through the `search` port in the pool. The G10 result (verified alternative, cost gap, coverage status) is stored in `result` and `search`. A `continue` job inherits the resumed job's pins and proposal reference and runs under its scope's stored `policy` (errata 2026-12-19). It loads the INCOMPLETE job's `CoverageRecord.continuation`, checks that the stored policy still hashes to its `policyDigest`, that the scope, space digest and versions match, and that the running `build.sha` equals the scope's `buildSha` (`409 E_PROOF_STALE` otherwise; a project change since then is caught at apply), and runs the next slice with a fresh evaluation allowance (CONTRACTS §3.5). A continued `from_proposal` search carries that proposal's `proposedRequirement` into its result, as the first slice would have. No LLM, no ledger rows.
  - **Import.** `POST /api/import` per [CONTRACTS.md](./CONTRACTS.md) §5.11:
    - the `ArchitectureExport` envelope (`mediaType`, `formatVersion`);
    - graph errors → `422 E_GRAPH_INVALID` with issues;
    - `inputOrigins` and the requirement are preserved;
    - the nearest-variant suggestion is the smallest edit distance among catalog IDs.
  - **Sized seeds.** E1's `sizeAll` merged at D3 18:00: run `pnpm samples:build` and commit the as-built B.3–B.6 seeds with their synthetic sink limits (§4.1), replacing the declared fixtures. From today CI regenerates them and fails if they are stale or fail full validation.
- **Tests.**
  - C4.6: the Architect job's trace lists candidate, gate and fixture LLM spans with `origin: 'fixture'` and cost 0.
  - **Export → import** gives an identical `inputHash` and `resultHash`, and an assumed and a user-confirmed equal value keep their origins (CONTRACTS §10 check 7).
  - An unknown variant → 422 with a suggestion; a missing bundle → `422 E_BUNDLE_MISSING`; an invalid graph → `422 E_GRAPH_INVALID`.
  - A foreign project's scope, coverage or prompt → 404.
  - **Continuation on an unapplied draft** (errata 2026-12-19): interrupt a `from_proposal` search whose draft added a trait, and `continue` it; the job inherits `proposal_id` and the scope's policy, is accepted (no `E_PROOF_STALE`), and its result carries the draft's `proposedRequirement`. A `continue` after the knowledge version or the build SHA changes → `409 E_PROOF_STALE`.
- **Acceptance.** C4.6 passes. E2's report, findings, trace and Architect scope views render real data.

<a id="e4-d4-04"></a>
### E4-D4-04 · Oracle golden cases 11–25, B4 and B10 fixtures (4 h)

- **What.**
  - B9-11 to B9-25 (§4.2), computed in the spreadsheet and exported.
  - The six B4 proved-infeasible cases and the two controls (C-UNPRICED, C-TIE), each with its expected status and limiting figure (§4.3).
  - The B10 generator and brute force (§4.3), with the winner and the enumerated branches, outputs committed under `tools/eval/b10/`.
- **Rules.** E1 runs these against the optimizer in E1-D5A-01. A disagreement goes through the oracle log; you never quietly change an expected value after seeing engine output.
- **Acceptance.** Goldens B9-01–B9-25 run in CI (T-01 is complete when all pass). B4 and B10 are committed with independent expected outcomes. Brute force over all 20 B10 cases finishes in CI in under 2 minutes.

<a id="e4-d4-05"></a>
### E4-D4-05 · Eval harness skeleton and `rc-0` (1 h)

- **What.**
  - **CLI.** The `tools/eval` CLI (§4.4) with the suites golden, data (the D2 thin runner, now requiring every P0 and P0-lite entry), property, crossruntime and fuzz (E1's runners), b4 and b10 (E1's runners), b6 (E3's set through the fixture pipelines), t22 and t23 (E3's checks), e2e (E2) and image (`infra/smoke.sh`), plus `--suite all`.
  - **Results.** A results JSON with build and bundle metadata; Wilson intervals; a gate summary that fails on any missing, empty or quarantined hard suite.
  - **Replay.** `eval replay`, which fails explicitly on a missing entry.
  - **The report renderer moves to E4-D5A-01**, which is what keeps this day at 10 hours.
  - **`rc-0` at 18:30.** Tag `rc-0` and start CI's overnight `pnpm eval run --suite all --env preview` and the image job on that tag. The image job is the packaging dry run: build, `docker save` / `docker load`, smoke test.
- **Acceptance.** `pnpm eval run --suite golden --env preview` writes a results file with build SHA, image ID, digests and pass counts. The overnight run is started on `rc-0`, and its results are waiting at 09:00 on D5.

## 9. Day 5 · release candidate, T1 and live support

<a id="e4-d5a-01"></a>
### E4-D5A-01 · Overnight results, fixes and the repeat run (2 h, 09:00–11:00)

- **What.**
  - **09:00 triage.** Triage the overnight `--suite all` run on `rc-0`. Every failure gets an owner at the 09:15 stand-up. Fixes land at the top of the line by 11:00, and then the repeat `--suite all` run starts on the fix commit (automated, about 1 h).
  - **Preview run.** Store the repeat as run `preview-<date>`: golden, property, the 1,000-input cross-runtime check, fuzzing, data, B4 (with its controls), B10, B6 (fixture), T-22, T-23, the E2E suite and the image smoke test. No model-quality or provider-latency claims come from this run (A§13.3).
- **Acceptance.** Checkpoints C5A.1–C5A.4 are recorded with their run IDs. The gate summary shows no missing, empty or quarantined hard suite.

<a id="e4-d5a-02"></a>
### E4-D5A-02 · Replay recordings, judge publishing and the replay runner (1.5 h, 11:00–12:30)

- **What** ([CONTRACTS.md](./CONTRACTS.md) §3.8, §5.13; [GD-26]).
  - **Routes.** `POST /api/recordings`, `POST /api/recordings/:id/publish` and `GET /api/recordings`, which is scope-filtered: a judge session sees published recordings only.
  - **Recording.** A recording is accepted only from a succeeded **live** job on the release build with all gates passed. `jobs/replay.ts` computes the digest of the job's `ReplayDigestInput`: kind and mode, normalised text, base doc hash, surge, ordered options with docs, patches and blocks, the compare target, the pinned move, the space request with its digest and locks, the resolved requirement content, answers, prompt and schema versions, and bundle digests. Run, comparison and project IDs never enter it. It also captures the **evidence pack**: a deep walk of the events and artefacts collects every referenced run (input and hashes), scenario set, search record, proposal, report, message and finding.
  - **Publish** sets `visibility: 'judge'` and `published_at`, and only for a recording of the running image.
  - **Replay runner.** As in §3.5. The ID rewrite is one generic deep walk over every string with a known prefix (`run_`, `scn_`, `scp_`, `cov_`, `crt_`, `prp_`, `rpt_`, `msg_`, `fnd_`), through a map filled while the evidence is stored.
- **Tests** (finding 26).
  - **Fresh judge copy.** In preview, record a **fixture** job in a team project (allowed only when `APP_ENV` is `local` or `preview`, for testing), publish it, and replay it in a **fresh judge sample copy**. Expect `origin: 'replay'`, zero ledger rows and no transport call.
  - **Local links.** Every delta link resolves to both runs **in the judge project**. For an Architect recording, the certificate resolves through `GET /api/search/certificates/:id` there too.
  - **Mismatches.** An edited requirement and changed compare options (another order or another document) each end `E_REPLAY_MISMATCH` naming the field, with no live call and nothing stored.
  - **Visibility and release.** An unpublished recording is invisible to a judge session (`404`). A recording from another release image fails with `E_REPLAY_MISMATCH` and cannot be published.
- **Acceptance.** E2's replay picker works against the real routes by 12:30, and the routes are in the `rc-1` candidate commit.

<a id="e4-d5a-03"></a>
### E4-D5A-03 · `rc-1`, T1 pre-staging and the readiness checklist (1.5 h, 12:30–14:00)

- **What.**
  - **Pre-staging.** Use up to 1 h of this task after the `rc-0` dry run. Confirm access earlier; do not pre-empt another task. Copy the compose files to `/srv/systemcraft/`, create `compose.env` and `app.env` from the organisers' values (mode 600) and load the `rc-0` image. Run `--check-config` with the T1 env, start PostgreSQL, run the migrations on the empty database and confirm `/readyz` names only `ledgerOpening`.
    - **Effect:** promotion is then about 1 h, not 3 h.
  - **Release pin** (findings 30 and 31). The 12:30 candidate commit is fixed: the final `--suite all` and the image job run on **that exact commit**, and nothing lands on the line until 14:00. Tag `rc-1` on it at 14:00 only if that run is green with **every** CI hard gate present and non-empty. T-06, the manual calculator reconciliation, is not part of this gate: it runs on D5 PM and is required for the release status. Record in `evidence/release/RC-1.md`:
    - the image ID (`docker image inspect --format '{{.Id}}'`, which survives `docker save`/`load`) and the registry digest if one is used [GD-20];
    - the bundle digests;
    - the engine, catalog, snapshot, knowledge and prompt versions.
  - **Verify on the release build** with E1: I1 totals (3,341,340,879 and 946,140,879 micro-USD) and B10-01 (216,240,000).
  - **Restore test.** It moves to D6 08:30 with the second cutover rehearsal (E4-D6-03), which keeps this task at 1.5 h.
- **T1 readiness checklist** (`evidence/release/T1-CUTOVER.md`; an item the organisers still owe is marked "owed", never "done"):

  | # | Item | Verified by |
  |---|---|---|
  | 1 | T1 host access over the approved VPN works for E4 (and E3 for live trials) | Interactive login recorded |
  | 2 | Docker and Compose present on T1; versions recorded | `docker version`, `docker compose version` |
  | 3 | Image transfer path: registry reachable from T1, or a `docker save` tarball through an approved channel | Image ID after load equals RC-1 [GD-20] |
  | 4 | TLS ingress approved: organiser hostname and certificate, or an approved alternative; `infra/Caddyfile.t1` prepared | `curl -v` from a team machine over the VPN |
  | 5 | Judge route reachable through the approved path | Test from the route the judges will use, if the organisers allow it |
  | 6 | Gateway details: base URL, key delivered through the approved channel, CA bundle, and `MODEL_ROUTES` from route qualification (E3-PROBE-01), every routed model present in `GET /v1/models`. `packages/llm/config/rates.json` in rc-1 (CONTRACTS `RatesCard`; errata 2026-12-19): for every routed primary and fallback: **sourced `rate` AND (organiser-confirmed `billingBound` OR confirmed `hardCaps`)**. The billing bound needs `overheadTokens`, `maxAttempts` and `servedBy`, with a rate for every served model; hard caps need `failClosed: true` and a cap that fits the call's class. Confirmed rates alone don't pass; without a bound, paid calls stay held (`E_RATES_UNCONFIRMED`). `--check-config` prints each routed model's bound source (`billing_bound`, `hard_caps` or `none`) | Probe report (E3) and organiser confirmation |
  | 7 | T1 env files complete, mode 600, outside the repository: `app.env` (`APP_ENV=crest`, `LLM_TRANSPORT=direct`, gateway variables, new T1-only `APP_ACCESS_CODE`, `JUDGE_ACCESS_CODE`, `SESSION_SECRET`, `DATABASE_URL`, `LLM_BUDGET_USD=10`, `HOST_ID`) and `compose.env` (`SITE_ADDRESS`, image tag) | `--check-config` passes on T1; `docker compose --env-file /srv/systemcraft/compose.env … config` shows the interpolated `SITE_ADDRESS` |
  | 8 | Opening balance prepared: the probe's settled charges plus outstanding reservations, or the full $1.00 as `unknown` | The `ledger-opening` command line written in `T1-CUTOVER.md` |
  | 9 | Private PostgreSQL on T1 with a volume and a restricted backup directory | `pg_isready` inside the Compose network only |
  | 10 | Rollback ready: previous approved image kept, restore steps written | Dry run of `backup.sh` and restore on T1 |
  | 11 | Access codes for T1 are new and distinct from preview; kept in the team's password manager, never in chat logs or the repository | Two people confirm |

- **Acceptance.** C5A.5: `RC-1.md` complete; the checklist has no open item except those the organisers owe.

<a id="e4-d5p-01"></a>
### E4-D5P-01 · Promotion to T1 (1.5 h, 14:00–15:30, target 15:00)

Follow the A§4.7 cutover **in this order** and record each step with its time in `T1-CUTOVER.md`. Paid calls cannot happen before step 5, and no request can arrive before step 7.

```bash
# on T1 (placeholders, never real values in the repository)
cd /srv/systemcraft
DC="docker compose --env-file /srv/systemcraft/compose.env -f infra/docker-compose.yml -f infra/docker-compose.t1.yml"
# 1. load the image and verify its ID
docker load -i systemcraft-rc-1.tar && docker image inspect --format '{{.Id}}' systemcraft:rc-1   # must equal RC-1.md
# 2. back up before any migration (skip only on an empty first deploy)
./infra/backup.sh
# 3. validate the environment and bundles without listening
$DC run --rm app node dist/main.js --check-config
# 4. migrate
$DC run --rm migrate
# 5. the one idempotent opening balance; a second run prints the existing row and inserts nothing
$DC run --rm app node dist/tools/ledger-opening.js --micro-usd <n> --status settled|unknown --source <probe report ref>
# 6. start the app only, then wait for readiness on the internal network (ledgerOpening must be "ok")
$DC up -d app
$DC exec app node -e "fetch('http://localhost:3000/readyz').then(r=>r.json()).then(j=>{console.log(j);process.exit(j.status==='ready'?0:1)})"
# 7. enable traffic
$DC up -d caddy
curl -fsS https://<t1-host>/readyz && curl -fsS https://<t1-host>/api/meta   # versions = RC-1, aiMode "live"
```

Then:

1. **Engine parity.** E1 runs `pnpm eval run --suite golden,b10 --env t1`; result hashes must equal the preview's (C5P.2).
2. **Live smoke.** One uncached live call through a draft job, confirming usage, spend (`GET /api/budget` shows the opening balance, counted once, plus this call), the trace and SSE through the T1 ingress. This needs a confirmed bound (DEV-3 §4: confirmed rates with a confirmed billing bound, or organiser-enforced hard caps); otherwise the call is held, and live qualification is marked blocked.
3. **Judge path.** Exports and the judge access code on the judge URL (C5P.1).

**Rehearse a second cutover** (on T1, D5 evening or D6 08:30, with the same `rc-1`). Repeat steps 1–7: the image ID must match, the opening balance must still be a single row with the same amount, and a probe-usage figure that is still unknown stays reserved at $1.00.

**If any step fails:** hold the release, restore the previous approved build if one was running, and escalate. Live qualification is then **blocked** in the DoD table, never passed.

<a id="e4-d5p-02"></a>
### E4-D5P-02 · T-06, spend reconciliation, live support and the draft report (3.5 h, 15:30–19:00)

| Time | Work |
|---|---|
| 15:30–16:30 | **T-06 reconciliation** on three configurations: (1) I1 fixed-size with the gateway, (2) I1 ALB only, (3) the B10-01 horizontal winner. **Chart lines:** a script recomputes chart price × quantity for every line; the target is an exact match in micro-USD. **Reference lines** (I1's public IPv4 and egress): rebuild them in the AWS Pricing Calculator with identical quantities; the targets are at most 0.5% per line and 1% in total. Record every line in `evidence/release/T06-calculator.md`: engine, source value, % difference and explanation, plus the calculator's saved estimate links. If AWS has changed a rate since the pinned offer version, report the line on identical rates and on current rates; the price change is the explanation. Check that the reference price chart lists exactly the snapshot's `aws_reference` entries and derived rules |
| 16:30–17:00 | **`b5` confirmation** (errata 2026-12-19): 16:30–16:45 confirm E1's catches and false-positive calls (E1-D5P-03). At 16:45, if the T-18 slice rule triggered (A§10.9), switch reviewer auto-runs off on T1 between jobs:<br>1. set `REVIEW_AUTORUN=false` in `/srv/systemcraft/app.env`;<br>2. recreate the app container with `$DC up -d --force-recreate --no-deps app`. A `restart` keeps the old environment, because Compose doesn't reread environment variables on restart;<br>3. confirm that `GET /api/meta` shows `"reviewAutoRun": false`.<br>Watch the ledger |
| 17:00–18:00 | **Second reviewer** for E3's B8 scoring, with no other duty in this hour |
| 18:00–19:00 | **Spend and report.** Reconcile the ledger against any usage the organisers report; explain every difference and resolve `unknown` rows by reservation ID and `proxy_call_id` when the usage becomes known, including the rows held at their reservation because the proxy retried or fell back. On a serialised key, resolve rows in order from the organisers' per-request or per-key log: a row after an unresolved one is never settled from its own spend change (DEV-3 §4). Confirm the state is `ok` or `warn` with at least $1.50 left for the demo (C5P.4, T-16). Take a T1 dump after the live trials. Finish the **report renderer** (A§13.4 sections, scorecard, "not yet measured" placeholders, Markdown and PDF) and generate the **draft eval report** from the `rc-1` preview, parity and live runs by 19:00, when C5P.6 is checked |

- **Acceptance.**
  - C5P.4 is recorded with the spend by model and job kind.
  - The dump exists on T1 with restricted permissions.
  - The T-06 table is complete, with every difference explained.
  - `evidence/eval/draft-<date>.md` and `.pdf` exist, including the B5 P0 slice: T-17 on `rc-1`, and R1's recall and false-positive share with n, intervals and the auto-run decision (C5P.7).

## 10. Day 6 · report, note, recording, submission

<a id="e4-d6-01"></a>
### E4-D6-01 · Final eval report (2 h: 11:15–11:45, 13:00–13:30 and 14:15–15:15)

- **What.** Finalise the D5 draft from the frozen build with `pnpm eval report`, adding the D6 live rechecks and E3's T-15 replay results. The **release status is set only after both rehearsals** (14:15–15:15), because both run on the frozen image (finding 32).
- **Scorecard.** Every threshold T-01–T-24 with its target, type (hard or soft), measured value, `k/n` with the Wilson interval, and status: pass, fail, blocked or not assessed.
- **Release status.** The report states exactly one:
  - **Qualified release:** every hard threshold passes, including T-24 on the **final release image** (rerun on `release-1` if its image differs from `rc-1`);
  - **Submitted (unqualified):** at least one hard threshold is failed or blocked. Each one is listed with the reason and who owes it (for example, organiser access). Blocked evidence is never counted as a pass.
- **Separation.** Live, probe, fixture and replay results are shown in separate sections with their denominators. T-14 counts only the proved-infeasible B4 cases, and its controls are reported separately.
- **Limitations.** A§2.10 and A§16.2.
- **Acceptance.** Regenerating from the stored runs reproduces the same report. No fixture or probe result is counted as live.

<a id="e4-d6-02"></a>
### E4-D6-02 · One-page note and documentation (1.5 h, 09:00–10:30)

- **What.**
  - **Note.** Follow A§15.4. Print `docs/index.html#note` from the release revision to `docs/systemcraft-architecture-note.pdf` using Chrome, A4, backgrounds on and no browser headers or footers. The HTML flow is the only diagram source. Reject more than one page or clipped content.
  - **Checks.** Every pricing link resolves. The I1 figures match the release build's engine output (3,341,340,879 and 946,140,879 micro-USD; 40.45 ms; 35.45 ms). The preview "Simulated AI" statement is present.
  - **Docs.** Regenerate the `tools/docs-gen` reference pages from the release bundles, including the **reference price chart** that goes with the submission (A§5.15, A§15.3). Write the repository README: what it is, how to run it locally (from REPO-AND-STANDARDS §7), versions, and where the report and note live.
- **Acceptance.** The note checklist in A§15.3 is ticked with evidence.

<a id="e4-d6-03"></a>
### E4-D6-03 · Restore test, freeze promotion, recordings, backups and submission (2.5 h)

| Time | Work |
|---|---|
| 08:30–09:00 | Second cutover rehearsal on T1 with the same `rc-1` (if not done on D5 evening) and the **restore test**: last night's dump into a scratch database, then `/readyz` against it |
| 10:30–11:15 | **Code freeze:** tag `release-1`. If its image differs from `rc-1`, promote it with cutover steps 1–7 (the opening row is not inserted twice) and tell E3 to re-record and republish **every** demo recording and rerun T-24 on this image. **Late-access variant** (errata 2026-12-19): promote with the confirmed card, `MODEL_ROUTES` and `REVIEW_AUTORUN=false`, run the live smoke, then follow the priority table in [DAILY-PLAN.md](./DAILY-PLAN.md) Day 6 (B5 confirmation 13:20–13:30, B8 second scoring 14:15–14:45, release status 14:45–15:15) |
| 12:30–13:00 | **Backup recording** right after rehearsal 1: the verified deployment following the demo script, at most 3 minutes, with its SHA-256 (E2 records, you check) |
| 14:15 | After rehearsal 2: T1 `pg_dump` |
| 15:15–15:45 | **Final recording** (E2 records, you check) |
| 15:45–15:55 | SHA-256 and upload |
| By 16:00 | **Submit.** Assemble the submission per [RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §5: T1 URL with judge-access instructions sent only through the organisers' channel, repository tag `release-1`, eval report with its release status (Markdown and PDF), note PDF, reference price chart, recording, demo script |

**Rebuild rule** (finding 32). Both rehearsals run on the frozen `release-1` image. A demo-blocking code fix after the freeze needs approval from all four leads, and it means a new image, re-recorded and republished recordings, T-24 rerun on that image, and **two fresh rehearsals** on it. If those do not fit before 16:00, submit the last image that passed two rehearsals.

If the final recording fails, submit the backup recording.

- **Acceptance.** Every deliverable is checked off with its location and owner, and the submission confirmation and release status are saved in `evidence/release/SUBMISSION.md`.

## 11. Handoffs and test ownership

| You need | From | By | Fallback until it lands |
|---|---|---|---|
| `evaluate`, `validate`, `explain`; the I1 document | E1 | D1 18:00 (real) | Route tests against E3's I1 fixtures |
| I1 result and scenario fixtures | E3 (E1 reviews) | D1 13:00 | — |
| Price-ID mapping (`price-map.json`) | E1 | D1 18:00 | Map only I1's entries from A§8.12.1: six chart rows and the two reference lines |
| `sizeAll` (with `asBuilt`), scenarios (`ScenarioComputation`), enumerator with `ContinuationRecord` resume, G5 evaluator and registry, G9 runners | E1 | D3–D5A | Pool tasks returning the committed fixtures |
| `LLMClient` and its ports; pipelines (including `runArchitect` modes); fixture index | E3 | D1; D3–D4; D3 | Scripted test job; `fixture:unknown` fails visibly |
| DSL parser (with `edgeId()`) | E3 | D2 | Hand-written JSON seeds |
| E2E suite for the release gate | E2 | D5 14:00 (grows daily from D1) | E2 runs the E2E checklist by hand |
| VPN machine, T1 host, judge route, gateway details, confirmed rates with a confirmed billing bound or organiser-enforced hard caps, attribution evidence and the header confirmation | Organisers | Requested D1; escalate D4 18:00 (RK-6) | Preview with "Simulated AI"; paid calls held; live items marked blocked |

| You deliver | To | By |
|---|---|---|
| Scaffold; CI with layer rules and the image smoke test | Everyone | D1 10:00; D1 18:00 |
| `packages/domain` 1.0.0 (`contracts-v1`) and the GD-23 toolchain decision | Everyone | D1 12:00 |
| Core routes (three-state saves, preview bundle), local Compose, protected preview | E2, E1 | D1 18:00 |
| Snapshot v1, verified registries, goldens 1–10, knowledge v1, B8 labels | E1, E3 | D2 18:00 |
| Jobs (outbox, fencing, deadlines), SSE, traces, ledger, prompt records, requirement route, samples, scenario routes, P0-lite data | E2, E3, E1 | D3 18:00 |
| Predicates, `PolicyContext` and G4; G5 data; read models; search records; `alternatives`/`continue`; import; goldens 11–25, B4, B10; eval harness; `rc-0` | E1, E2, E3 | D4 18:00 |
| Repeat run, recordings with judge publishing and evidence replay, `rc-1` on the 12:30 candidate commit, T1 pre-staging and readiness | Everyone | D5 14:00 |
| T1 with parity and the live route; T-06; draft eval report | Everyone | D5 19:00 |
| Eval report with release status, note, recordings, submission | Judges | D6 16:00 |

**Thresholds you own:** T-01 (as oracle author), T-04, T-05 and T-06. **Shared:** T-11 and T-22 (with E3; you own the labels), T-12–T-14 (you own the fixtures, E1 runs them), T-16 (with E3).
