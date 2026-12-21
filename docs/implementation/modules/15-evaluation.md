# 15 · Evaluation and release (EVR)

> **Module guide** · owner **E4**; suites and rehearsals are assigned to the people listed per slice · area: Quality · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The independent proof that everything works, and the release that ships it: the engine oracle and golden cases, the B4, B8 and B10 fixtures, the evaluation harness and release gates, the judge-path and performance measurements, the B5 slice, rehearsals, the eval report, the one-page note and the submission.

## 1. Scope

| | |
|---|---|
| **Owns** | `tools/eval` (golden, B4, B5, B8, B10, suites, statistics, report), the oracle spreadsheet and its log, `--suite all` and the release gates, the judge-path end-to-end suite, performance and accessibility measurement, T-06 reconciliation, spend reconciliation for the report, rehearsals, the eval report, the one-page note, recordings, backups and the submission |
| **Paths** | `tools/eval/**` (`tools/eval/golden/` changes only through the oracle author), `tests/e2e/judge-path*.spec.ts`, `tests/e2e/perf/`, `docs/systemcraft-architecture-note.pdf` (printed from `docs/index.html#note`), `evidence/` (local only, never committed) |
| **Not here** | Each module's own unit, property and feature end-to-end tests (they ship with the module's slices) |
| **Design authority** | A§2 (quality assurance), A§13, A§15; [INTEGRATION-AND-TESTING.md](../INTEGRATION-AND-TESTING.md); [RISKS-AND-DELIVERY.md](../RISKS-AND-DELIVERY.md) §5 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| Golden cases B9-01–25 with expected values computed independently from A§8 | `tools/eval/golden` | Engine (CI), Scenarios |
| B4 and B10 fixtures with brute force; B8 questions and labels (frozen in KNW-01) | `tools/eval/{b4, b10, b8}` | Scenarios, AI decisions, LLM |
| `pnpm eval run --suite …` and the release gate on the exact tagged commit | [INTEGRATION-AND-TESTING.md](../INTEGRATION-AND-TESTING.md) §5–§6 | Platform (tags), every module |
| The eval report with exactly one release status | A§13.4 | Judges |

**Consumes:** every module's runner, suite and evidence; each arrives with its producing slice, and a suite whose producer has not landed is reported as pending, never as passed.

## 3. Working independently

- **Independence is the point.** The oracle author computes expected values from A§8 without looking at engine output; the engine owner never edits expected values. The B3 holdout and the B5 judgement cases follow the same separation (README §4 independence rules).
- A suite is added in the same PR as the runner it needs; it starts blocking as soon as its producer lands (daily gate matrix in the [roadmap](../ROADMAP.md#11-daily-gate-matrix)).

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [EVR-01](#evr-01) | Oracle golden cases 1–10 | E4 | 3 h | D2 | planned | E4-D2-03 |
| [EVR-02](#evr-02) | Oracle golden cases 11–25, B4 and B10 fixtures | E4 | 4 h | D4 | planned | E4-D4-04 |
| [EVR-03](#evr-03) | Eval harness skeleton and `rc-0` | E4 | 1 h | D4 | planned | E4-D4-05 |
| [EVR-04](#evr-04) | Retrieval (T-22) and tool-use (T-23) checks | E3 | 3 h | D5 12:30 | planned | E3-D5A-01 |
| [EVR-05](#evr-05) | Overnight results, fixes and the repeat run | E4 | 2 h | D5 12:30 | planned | E4-D5A-01 |
| [EVR-06](#evr-06) | Performance and accessibility measurement on the candidate | E2 | 1.5 h | D5 12:30 | planned | E2-D5A-03 |
| [EVR-07](#evr-07) | Judge-path end-to-end tests on T1 | E2 | 3 h | D5 19:00 | planned | E2-D5P-01 |
| [EVR-08](#evr-08) | Candidate dry run, performance report and the Day 6 fix list | E2 | 2 h | D5 19:00 | planned | E2-D5P-02 |
| [EVR-09](#evr-09) | B5 P0 slice: planted flaws, runner and adjudication | E1 | 1.5 h | D5 19:00 | planned | E1-D5P-03 |
| [EVR-10](#evr-10) | T-06, spend reconciliation, live support and the draft report | E4 | 3.5 h | D5 19:00 | planned | E4-D5P-02 |
| [EVR-11](#evr-11) | Final eval report | E4 | 2 h | D6 | planned | E4-D6-01 |
| [EVR-12](#evr-12) | One-page note and documentation | E4 | 1.5 h | D6 | planned | E4-D6-02 |
| [EVR-13](#evr-13) | Restore test, freeze promotion, recordings, backups and submission | E4 | 2.5 h | D6 | planned | E4-D6-03 |
| [EVR-14](#evr-14) | Timed rehearsals and fallback rehearsal | E2 | 4 h | D6 | planned | E2-D6-01 |
| [EVR-15](#evr-15) | Fixes from rehearsals | E2 | ≤ 3 h | D6 | planned | E2-D6-02 |
| [EVR-16](#evr-16) | AI-beat rehearsal | E3 | 2 h | D6 | planned | E3-D6-02 |

## 5. Tests and thresholds

- **Owns:** T-01 (as oracle author), T-06, T-17 (B5 P0 slice), the release status in the eval report.
- **Coordinates:** every hard threshold's evidence (T-01–T-10, T-12–T-17, T-22–T-24, and T-25 and T-26 for the new scope) in the eval report; a blocked threshold is reported as blocked, never as passed.

## 6. Reference

<a id="code-layout"></a>
### Code layout

The evaluation harness and its datasets. Operational evidence stays out of Git.

```text
tools/eval/              cli.ts, suites/, golden/B9-NN.json, b4/, b5/ (cases/, E1-D5P-03), b8/, b10/ (generate.ts, bruteforce.ts), stats/wilson.ts, report/
evidence/                private, excluded from Git: daily/, release/ (access, cutover, trials and submission records), eval/
```

<a id="engine-oracle"></a>
### Engine oracle B9 (A§13.1, T-01)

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

<a id="b4-b8-b10-fixtures"></a>
### B4, B8 and B10 fixtures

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

<a id="evaluation-harness"></a>
### Evaluation harness (`tools/eval`, A§13.3–§13.4)

```bash
pnpm eval run --suite golden|data|property|crossruntime|fuzz|b4|b5|b10|b6|b8|t22|t23|e2e|image|perf --env preview|t1 [--origin fixture|live] [--out evidence/eval/runs/<runId>]
pnpm eval run --suite all --env preview   # every named suite above except b8 and perf (live and manual), and b5's live part; the rc gate
pnpm eval replay --run <runId>          # reproduces a recorded evaluation without paid calls; a missing entry fails explicitly
pnpm eval report --runs <id,id,…>       # Markdown + PDF report (A§13.4 sections 1–10)
```

- **Live submissions** (errata 2026-12-19). Live suites submit through `POST /api/jobs` and stay within its limit of 10 LLM jobs per 10 minutes per session and IP (CONTRACTS §5.8). The runner spaces its submissions and treats `429 E_RATE_LIMITED` as back-pressure: it waits for `Retry-After` and resubmits with the same idempotency key. A limit shared with other machines behind the same egress IP therefore delays a case but never fails it, and a case's latency is measured from its accepted submission.
- **Release gate.** `rc-1` (and every later release tag) requires a `--suite all` run on the release commit in which **every hard gate is present, non-empty and not quarantined**. A suite with zero cases, a skipped suite or a quarantined hard test fails the gate. That includes the B4/B10 runners, T-22/T-23, the 1,000-input cross-runtime check and the image smoke test. The deterministic part of `b5` (T-17, [EVR-09](#evr-09)) is written on D5 afternoon, so it joins the gate from `release-1`; `rc-1` predates it.
- **Records.** Every run records the build SHA, image ID, bundle digests, prompt version, model routes (names only), seeds, origin and the trace IDs per case.
- **Separation.** Live, probe, fixture and replay results are stored and reported separately; a fixture result can never satisfy a live threshold.
- **Proportions** are reported as `k / n` with a 95% Wilson interval (z = 1.96). `tools/` is not a deterministic package, so `Math.sqrt` is allowed:
  - `centre = (p + z²/2n) / (1 + z²/n)`;
  - `half = z × sqrt(p(1 − p)/n + z²/4n²) / (1 + z²/n)`;
  - n = 0 is reported as "not assessed".
- **PDF.** The report renders Markdown to HTML and prints it with Playwright's Chromium (`page.pdf`), already in the stack for E2E.

## 7. Slice specifications

<a id="evr-01"></a>
<a id="e4-d2-03"></a>
### EVR-01 · Oracle golden cases 1–10 (3 h)

*Was E4-D2-03 · assignee E4 · due D2*

- **What.** Compute B9-01 to B9-10 ([engine oracle](#engine-oracle)) in the spreadsheet from A§8 only. Export the JSON and add `pnpm test:golden`, which runs `evaluate()` on each case and compares every pointer with the §4.2 comparison rules (unrounded values, 1e-6 relative). Commit the spreadsheet export (CSV) beside the JSON for review.
- **Acceptance.** C2.4: the cases run in CI; every failure is triaged as a code or spec issue at the checkpoint, with the outcome in `ORACLE-LOG.md`.

<a id="evr-02"></a>
<a id="e4-d4-04"></a>
### EVR-02 · Oracle golden cases 11–25, B4 and B10 fixtures (4 h)

*Was E4-D4-04 · assignee E4 · due D4*

- **What.**
  - B9-11 to B9-25 ([engine oracle](#engine-oracle)), computed in the spreadsheet and exported.
  - The six B4 proved-infeasible cases and the two controls (C-UNPRICED, C-TIE), each with its expected status and limiting figure ([B4, B8 and B10 fixtures](#b4-b8-b10-fixtures)).
  - The B10 generator and brute force ([B4, B8 and B10 fixtures](#b4-b8-b10-fixtures)), with the winner and the enumerated branches, outputs committed under `tools/eval/b10/`.
- **Rules.** E1 runs these against the optimizer in [SCN-13](./11-scenarios.md#scn-13). A disagreement goes through the oracle log; you never quietly change an expected value after seeing engine output.
- **Acceptance.** Goldens B9-01–B9-25 run in CI (T-01 is complete when all pass). B4 and B10 are committed with independent expected outcomes. Brute force over all 20 B10 cases finishes in CI in under 2 minutes.

<a id="evr-03"></a>
<a id="e4-d4-05"></a>
### EVR-03 · Eval harness skeleton and `rc-0` (1 h)

*Was E4-D4-05 · assignee E4 · due D4*

- **What.**
  - **CLI.** The `tools/eval` CLI ([evaluation harness](#evaluation-harness)) with the suites golden, data (the D2 thin runner, now requiring every P0 and P0-lite entry), property, crossruntime and fuzz (E1's runners), b4 and b10 (E1's runners), b6 (E3's set through the fixture pipelines), t22 and t23 (E3's checks), e2e (E2) and image (`infra/smoke.sh`), plus `--suite all`.
  - **Results.** A results JSON with build and bundle metadata; Wilson intervals; a gate summary that fails on any missing, empty or quarantined hard suite.
  - **Replay.** `eval replay`, which fails explicitly on a missing entry.
  - **The report renderer moves to [EVR-05](#evr-05)**, which is what keeps this day at 10 hours.
  - **`rc-0` at 18:30.** Tag `rc-0` and start CI's overnight `pnpm eval run --suite all --env preview` and the image job on that tag. The image job is the packaging dry run: build, `docker save` / `docker load`, smoke test.
- **Acceptance.** `pnpm eval run --suite golden --env preview` writes a results file with build SHA, image ID, digests and pass counts. The overnight run is started on `rc-0`, and its results are waiting at 09:00 on D5.

<a id="evr-04"></a>
<a id="e3-d5a-01"></a>
### EVR-04 · Retrieval (T-22) and tool-use (T-23) checks (3 h)

*Was E3-D5A-01 · assignee E3 · due D5 12:30*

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

<a id="evr-05"></a>
<a id="e4-d5a-01"></a>
### EVR-05 · Overnight results, fixes and the repeat run (2 h, 09:00–11:00)

*Was E4-D5A-01 · assignee E4 · due D5 12:30*

- **What.**
  - **09:00 triage.** Triage the overnight `--suite all` run on `rc-0`. Every failure gets an owner at the 09:15 stand-up. Fixes merge to `main` by 11:00, and then the repeat `--suite all` run starts on the fix commit (automated, about 1 h).
  - **Preview run.** Store the repeat as run `preview-<date>`: golden, property, the 1,000-input cross-runtime check, fuzzing, data, B4 (with its controls), B10, B6 (fixture), T-22, T-23, the E2E suite and the image smoke test. No model-quality or provider-latency claims come from this run (A§13.3).
- **Acceptance.** Checkpoints C5A.1–C5A.4 are recorded with their run IDs. The gate summary shows no missing, empty or quarantined hard suite.

<a id="evr-06"></a>
<a id="e2-d5a-03"></a>
### EVR-06 · Performance and accessibility measurement on the candidate (1.5 h, 12:30–14:00)

*Was E2-D5A-03 · assignee E2 · due D5 12:30*

Nothing lands on the line after the 12:30 cutoff, so this measures the exact `rc-1` candidate commit in preview (finding 31).

- **Measure:**
  - commit-to-paint p95 at 100 nodes / 300 edges (target < 50 ms);
  - frame times while panning (60 fps target);
  - initial load (< 3 s, with code-split AI, compare, trace and export bundles).
- **Check:** keyboard navigation of palette, canvas and inspector; reduced-motion behaviour; contrast of the health colours.
- **Acceptance.** The numbers are recorded with the candidate's build SHA for the eval report's performance section (A§12.3 protocol). A regression goes to the D6 fix list; nothing merges before `rc-1`.

<a id="evr-07"></a>
<a id="e2-d5p-01"></a>
### EVR-07 · Judge-path end-to-end tests on T1 (3 h, 15:00–18:00, after promotion)

*Was E2-D5P-01 · assignee E2 · due D5 19:00*

A Playwright suite run against T1 with the judge code; it is the full judge path that has grown daily since D1 (ROADMAP §1):

1. Drag and wire all eight basic types; edit all five controls.
2. AI draft → clarification → apply → edit.
3. Scenarios at a basis: 1×/3×/5×, then scale and swap at 3×.
4. Report → Architect → apply → undo.
5. Open the image and the PDF and resolve their price **and** metric links.
6. Re-import the JSON and compare hashes and origins.
7. Open the trace; load samples I1, B3–B6 and B10-01 and check they compute.

Record failures in `evidence/daily/DAY-5.md` with owners.

<a id="evr-08"></a>
<a id="e2-d5p-02"></a>
### EVR-08 · Candidate dry run, performance report and the Day 6 fix list (2 h: 14:00–15:00 and 18:00–19:00)

*Was E2-D5P-02 · assignee E2 · due D5 19:00*

- **14:00–15:00:** while E4 promotes, run the judge path once on the tagged `rc-1` in preview, so the T1 run starts from a known-good script.
- **18:00–19:00:** put the D5A measurements ([EVR-06](#evr-06)) into the eval report's performance section, then turn the day's E2E failures and rehearsal notes into the D6 fix list with owners.

<a id="evr-09"></a>
<a id="e1-d5p-03"></a>
### EVR-09 · B5 P0 slice: planted flaws, runner and adjudication (1.5 h)

*Was E1-D5P-03 · assignee E1 · due D5 19:00*

A§2.9 and §10.9 (errata 2026-12-19): six planted flaws and five clean references measure the gates (T-17) and the reviewer (T-18) before the demo.

- **When.** 14:00–15:00, while E4 promotes `rc-1` (no T1 needed): write and freeze the cases, and write the runner. 16:00–16:30, after parity: adjudicate R1's findings. E4 confirms at 16:30–16:45 (ROADMAP, D5 afternoon).
- **Why you.** You write neither R1 nor the G4 predicates nor the G5 rule data. You did write the validator, so label the G2 case from the V-rule text in A§8.3, not from your code.
- **Cases** (`tools/eval/b5/cases/<caseId>.json`). Each case is one seeded reference design with a single mutation, written from the specification. Mutation ops are `setConfig`, `setPolicy`, `removeEdge`, `removeNode`, `setTraits` and `confirmCapabilities`. Target kinds are `gate` (G2, G4 or G5 IDs on nodes), `judgement` (one J-item and its nodes) and `clean` (no mutation). Every target states the planted `defect` in one sentence, which the adjudicators use. For example:

  ```json
  { "caseId": "B5P0-03", "base": "B4",
    "mutation": [{ "op": "setConfig", "node": "db", "key": "deployment", "value": "singleAz" }],
    "target": { "kind": "gate", "gate": "G5", "ids": ["REL-01"], "nodes": ["db"],
                "defect": "The booking database runs in one Availability Zone although the design requires high availability." } }
  ```

  | Case | Base | Mutation | Target |
  |---|---|---|---|
  | B5P0-01 | B.3 | Remove the edge `notifyq → mailer` | G2: `W_NO_CONSUMER` on `notifyq` (V6) |
  | B5P0-02 | B.6 | Turn `usagePlans` off on `gw`; confirm `tenancy.rate_limiting` if the seed doesn't | G4: `tenancy.rate_limiting` fails (`TEN-01` also expected) |
  | B5P0-03 | B.4 | `db` deployment `multiAzInstance` → `singleAz` | G5: `REL-01` on `db` |
  | B5P0-04 to 06 | Your choice | One each | Three different J-items, chosen by you and listed in no shared document |
  | B5P0-C1 to C5 | I1, B.3, B.4, B.5, B.6 as seeded | None | `clean` |

- **Judgement cases.** Use only P0 settings; J8 can't be expressed at P0, because there is no observability setting. A judgement case must trip no G2 error, G4 failure or G5 finding on its target nodes, so that R1 can't echo a gate result; the runner checks this, and a case that trips one is rewritten. Its base must be one of the five clean references, so that its findings can be compared with the original design's. Don't show these cases to E3 before the run. Commit all cases at 15:00 and record the SHA-256 of `tools/eval/b5/` in `ACCESS.md`, as for B8.
- **Runner** (`tools/eval/suites/b5.ts`, `pnpm eval run --suite b5`).
  - **Deterministic part.** For each case:
    1. Apply the mutation to the seed and build the case's `PolicyContext` (`policyFor` with the case's requirement).
    2. Run `validate()`, which covers G2.
    3. Run `evaluate()` to get the engine result. G4 and G5 need it, not just the validation output.
    4. Run G4 (`evaluatePredicate` for the must-capabilities) and G5 (`checklist`) on that result.

    A gate case passes if every target ID appears on its target nodes (T-17 needs 3 of 3). A judgement case must show no gate finding on its target nodes. This part joins `--suite all` from `release-1`; `rc-1` predates the slice.
  - **Live part** (`--origin live`, excluded from `--suite all`, as for b8). For each judgement case and clean reference (8 in all), the runner checks every step and stops the case on any mismatch:
    1. **Copy** the seed (`POST /api/projects {name, sample}`).
    2. **Apply the mutation.** Requirement mutations (`setTraits`, `confirmCapabilities`) go through `PUT /api/projects/:id/requirement`. Read the requirement back and check its spec, traits, `confirmed` flag and revision against the case. They don't change the engine input hash, so the hash check below can't detect them. Graph mutations are applied to the copy's head document.
    3. **Save** the mutated document as a new version (`POST /api/projects/:id/versions` with the head as `parentId`, plus the required `clientRev` and the copy's `inputOrigins`, [CONTRACTS.md](../CONTRACTS.md) §5.5). A clean reference, or a case whose only mutation is to the requirement, uses the copied seed version unchanged.
    4. **Evaluate.** Wait until the version's `state` is `verified` (the `SavedVersion`, or `GET /api/versions/:vid`), which means its canonical engine run is stored.
    5. **Verify the input hash.** For a graph mutation, the version's `inputHash` must equal the hash the runner computes locally for the mutated document; `SavedVersion` and `GET /api/versions/:vid` expose it directly. This proves the server holds the planted flaw, not the original design.
    6. **Review that version.** Submit `POST /api/jobs {kind: 'review', versionId: <that version>}` and check that `GET /api/jobs/:id` pins that version and the requirement revision read back in step 2.
    7. **Store** the findings with trace IDs.
- **Scoring a catch** (T-18 recall). A judgement case counts as caught only if one finding meets all of these:
  1. it is valid (it passed G1, G6 and G7);
  2. it names the target J-item;
  3. it names at least one target node;
  4. it is **new**: the base's clean-reference run in the same batch has no finding with the same item on those nodes, so a problem that already existed earns no credit;
  5. it identifies the planted `defect`, and its cited evidence supports that defect. **E1 and E4 must both confirm this.**

  The runner checks 1–4. People check 5, and a disputed case counts as missed. Report recall as k / 3 with a Wilson interval.
- **Adjudication** (16:00–16:30). For each valid R1 finding on the five clean references, E1 decides "real issue" or "false positive" (the design doesn't have the stated issue), with a one-line reason, in `evidence/eval/b5-adjudication.md`. E4 confirms at 16:30–16:45, and a disputed call counts as false. The false-positive share is false findings ÷ all findings on the clean references. With no findings it is **not assessed** (not 0), and only the recall part of the rule applies. Apply the T-18 rule (A§10.9) at 16:45, before the 18:00 demo recordings. If it triggers, E4 switches reviewer auto-runs off on T1 ([EVR-10](#e4-d5p-02)). Report the decision at C5P.
- **Reviewer prompt changes.** The reviewer prompt is frozen from the 15:00 live run. If it must change afterwards, the result no longer describes the reviewer being recorded:
  - the 18:00 recordings are made with reviewer auto-runs off;
  - the live part is rerun on the new prompt and re-adjudicated on D6 morning, before `release-1`.
- **Acceptance.**
  - The deterministic part passes 3 of 3 on `rc-1`, or each miss is on the D6 fix list with an owner. T-17 is hard and gates `release-1`.
  - Every live case shows a matching input hash and a review job pinned to the mutated version.
  - The draft report at 19:00 includes the live recall, the false-positive share (or "not assessed"), both adjudicators' calls and the auto-run decision.

<a id="evr-10"></a>
<a id="e4-d5p-02"></a>
### EVR-10 · T-06, spend reconciliation, live support and the draft report (3.5 h, 15:30–19:00)

*Was E4-D5P-02 · assignee E4 · due D5 19:00*

| Time | Work |
|---|---|
| 15:30–16:30 | **T-06 reconciliation** on three configurations: (1) I1 fixed-size with the gateway, (2) I1 ALB only, (3) the B10-01 horizontal winner. **Chart lines:** a script recomputes chart price × quantity for every line; the target is an exact match in micro-USD. **Reference lines** (I1's public IPv4 and egress): rebuild them in the AWS Pricing Calculator with identical quantities; the targets are at most 0.5% per line and 1% in total. Record every line in `evidence/release/T06-calculator.md`: engine, source value, % difference and explanation, plus the calculator's saved estimate links. If AWS has changed a rate since the pinned offer version, report the line on identical rates and on current rates; the price change is the explanation. Check that the reference price chart lists exactly the snapshot's `aws_reference` entries and derived rules |
| 16:30–17:00 | **`b5` confirmation** (errata 2026-12-19): 16:30–16:45 confirm E1's catches and false-positive calls ([EVR-09](#evr-09)). At 16:45, if the T-18 slice rule triggered (A§10.9), switch reviewer auto-runs off on T1 between jobs:<br>1. set `REVIEW_AUTORUN=false` in `/srv/systemcraft/app.env`;<br>2. recreate the app container with `$DC up -d --force-recreate --no-deps app`. A `restart` keeps the old environment, because Compose doesn't reread environment variables on restart;<br>3. confirm that `GET /api/meta` shows `"reviewAutoRun": false`.<br>Watch the ledger |
| 17:00–18:00 | **Second reviewer** for E3's B8 scoring, with no other duty in this hour |
| 18:00–19:00 | **Spend and report.** Reconcile the ledger against any usage the organisers report; explain every difference and resolve `unknown` rows by reservation ID and `proxy_call_id` when the usage becomes known, including the rows held at their reservation because the proxy retried or fell back. On a serialised key, resolve rows in order from the organisers' per-request or per-key log: a row after an unresolved one is never settled from its own spend change ([LLM: client specification](./09-llm.md#llm-client-specification)). Confirm the state is `ok` or `warn` with at least $1.50 left for the demo (C5P.4, T-16). Take a T1 dump after the live trials. Finish the **report renderer** (A§13.4 sections, scorecard, "not yet measured" placeholders, Markdown and PDF) and generate the **draft eval report** from the `rc-1` preview, parity and live runs by 19:00, when C5P.6 is checked |

- **Acceptance.**
  - C5P.4 is recorded with the spend by model and job kind.
  - The dump exists on T1 with restricted permissions.
  - The T-06 table is complete, with every difference explained.
  - `evidence/eval/draft-<date>.md` and `.pdf` exist, including the B5 P0 slice: T-17 on `rc-1`, and R1's recall and false-positive share with n, intervals and the auto-run decision (C5P.7).

<a id="evr-11"></a>
<a id="e4-d6-01"></a>
### EVR-11 · Final eval report (2 h: 11:15–11:45, 13:00–13:30 and 14:15–15:15)

*Was E4-D6-01 · assignee E4 · due D6*

- **What.** Finalise the D5 draft from the frozen build with `pnpm eval report`, adding the D6 live rechecks and E3's T-15 replay results. The **release status is set only after both rehearsals** (14:15–15:15), because both run on the frozen image (finding 32).
- **Scorecard.** Every threshold T-01–T-27 with its target, type (hard or soft), measured value, `k/n` with the Wilson interval, and status: pass, fail, blocked or not assessed.
- **Release status.** The report states exactly one:
  - **Qualified release:** every hard threshold passes, including T-24 on the **final release image** (rerun on `release-1` if its image differs from `rc-1`);
  - **Submitted (unqualified):** at least one hard threshold is failed or blocked. Each one is listed with the reason and who owes it (for example, organiser access). Blocked evidence is never counted as a pass.
- **Separation.** Live, probe, fixture and replay results are shown in separate sections with their denominators. T-14 counts only the proved-infeasible B4 cases, and its controls are reported separately.
- **Limitations.** A§2.10 and A§16.2.
- **Acceptance.** Regenerating from the stored runs reproduces the same report. No fixture or probe result is counted as live.

<a id="evr-12"></a>
<a id="e4-d6-02"></a>
### EVR-12 · One-page note and documentation (1.5 h, 09:00–10:30)

*Was E4-D6-02 · assignee E4 · due D6*

- **What.**
  - **Note.** Follow A§15.4. Print `docs/index.html#note` from the release revision to `docs/systemcraft-architecture-note.pdf` using Chrome, A4, backgrounds on and no browser headers or footers. The HTML flow is the only diagram source. Reject more than one page or clipped content.
  - **Checks.** Every pricing link resolves. The I1 figures match the release build's engine output (3,341,340,879 and 946,140,879 micro-USD; 40.45 ms; 35.45 ms). The preview "Simulated AI" statement is present.
  - **Docs.** Regenerate the `tools/docs-gen` reference pages from the release bundles, including the **reference price chart** that goes with the submission (A§5.15, A§15.3). Write the repository README: what it is, how to run it locally (from REPO-AND-STANDARDS §7), versions, and where the report and note live.
- **Acceptance.** The note checklist in A§15.3 is ticked with evidence.

<a id="evr-13"></a>
<a id="e4-d6-03"></a>
### EVR-13 · Restore test, freeze promotion, recordings, backups and submission (2.5 h)

*Was E4-D6-03 · assignee E4 · due D6*

| Time | Work |
|---|---|
| 08:30–09:00 | Second cutover rehearsal on T1 with the same `rc-1` (if not done on D5 evening) and the **restore test**: last night's dump into a scratch database, then `/readyz` against it |
| 10:30–11:15 | **Code freeze:** tag `release-1`. If its image differs from `rc-1`, promote it with cutover steps 1–7 (the opening row is not inserted twice) and tell E3 to re-record and republish **every** demo recording and rerun T-24 on this image. **Late-access variant** (errata 2026-12-19): promote with the confirmed card, `MODEL_ROUTES` and `REVIEW_AUTORUN=false`, run the live smoke, then follow the priority table in [ROADMAP.md](../ROADMAP.md) Day 6 (B5 confirmation 13:20–13:30, B8 second scoring 14:15–14:45, release status 14:45–15:15) |
| 12:30–13:00 | **Backup recording** right after rehearsal 1: the verified deployment following the demo script, at most 3 minutes, with its SHA-256 (E2 records, you check) |
| 14:15 | After rehearsal 2: T1 `pg_dump` |
| 15:15–15:45 | **Final recording** (E2 records, you check) |
| 15:45–15:55 | SHA-256 and upload |
| By 16:00 | **Submit.** Assemble the submission per [RISKS-AND-DELIVERY.md](../RISKS-AND-DELIVERY.md) §5: T1 URL with judge-access instructions sent only through the organisers' channel, repository tag `release-1`, eval report with its release status (Markdown and PDF), note PDF, reference price chart, recording, demo script |

**Rebuild rule** (finding 32). Both rehearsals run on the frozen `release-1` image. A demo-blocking code fix after the freeze needs approval from all four leads, and it means a new image, re-recorded and republished recordings, T-24 rerun on that image, and **two fresh rehearsals** on it. If those do not fit before 16:00, submit the last image that passed two rehearsals.

If the final recording fails, submit the backup recording.

- **Acceptance.** Every deliverable is checked off with its location and owner, and the submission confirmation and release status are saved in `evidence/release/SUBMISSION.md`.

<a id="evr-14"></a>
<a id="e2-d6-01"></a>
### EVR-14 · Timed rehearsals and fallback rehearsal (4 h)

*Was E2-D6-01 · assignee E2 · due D6*

Drive the 2:45 script in [ROADMAP.md](../ROADMAP.md) in **rehearsal 1 (11:45) and rehearsal 2 (13:30)**, both on the frozen `release-1` image on T1, each time in a **fresh browser profile with a fresh judge session** and fresh sample copies (finding 32).

- **AI beats** use "Replay recorded run" with the published recordings. After each rehearsal, confirm with E4 that the ledger has no new rows.
- **Fallbacks:** rehearse each one (replayed tab, the judge-scoped demo project, backup host, recording).
- **Pre-opened tabs:** prepare them in beat order.
- **Recordings:** record the backup screen capture right after rehearsal 1 (12:30–13:00) and the final recording at 15:15–15:45; E4 checks and uploads them.
- **Fixes:** log every hesitation. Between the rehearsals fix only copy, focus, loading states and tab setup; a code change means a rebuild and two fresh rehearsals ([EVR-13](#e4-d6-03)).

<a id="evr-15"></a>
<a id="e2-d6-02"></a>
### EVR-15 · Fixes from rehearsals (≤ 3 h)

*Was E2-D6-02 · assignee E2 · due D6*

UI fixes only; after the 12:00 freeze, demo-blocking fixes need approval from all four leads.

<a id="evr-16"></a>
<a id="e3-d6-02"></a>
### EVR-16 · AI-beat rehearsal (2 h)

*Was E3-D6-02 · assignee E3 · due D6*

Rehearse the draft, decision and Architect beats in **rehearsal 1 (11:45) and rehearsal 2 (13:30)**, both on the frozen `release-1` image, each in a fresh judge session on fresh sample copies, using "Replay recorded run" with the published recordings.

- **Zero new charges.** Check after each rehearsal that the ledger has no new rows and that no span has `origin: 'live'`. If E4 can block egress to the gateway on the T1 host firewall, do one rehearsal with it blocked.
- **Labels.** Every replayed panel shows "Replayed".
- **Fallbacks.** Prepare the fallback tab for each beat.
