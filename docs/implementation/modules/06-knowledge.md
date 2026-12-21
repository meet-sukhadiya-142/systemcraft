# 06 · Knowledge and policy (KNW)

> **Module guide** · owner **E4**; cards authored by **E1** (component) and **E3** (pattern), each with a second reviewer who is not the author · area: Intelligence · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The reviewed, cited knowledge the AI may use and the deterministic policy checks built on it: traits, rules, capabilities and their predicates, `PolicyContext`, retrieval, G4 coverage, the G5 checklist, component and pattern cards and the reference systems.

## 1. Scope

| | |
|---|---|
| **Owns** | `packages/knowledge` code and data (traits, rules, capabilities, profiles, checklist, judgement items, dimension sets, cards, reference systems), `deriveTraits`, `policyFor`, `policyDigest`, `retrieve`, `evaluatePredicate`; G4 coverage and the G5 evaluator in `packages/quality`; the cards route; G5 findings storage and the findings route; the B8 labels |
| **Paths** | `packages/knowledge/**` (the `apigw-to-alb` predicate with [Scenarios](./11-scenarios.md)), `packages/quality/src/{g4, g5}/`, `apps/server/src/http/routes/findings.ts`; the cards route is served from `http/routes/catalog.ts` since Day 1 |
| **Not here** | What the model writes ([AI assistant](./10-ai-assistant.md), [AI decisions](./13-ai-decisions.md)); claims and citations rendering (G6–G8) |
| **Design authority** | A§10.4 (all), A§2.6, D-19, D-23, D-25, D-27; CONTRACTS §3.6, §5.3 (cards), §5.9 (findings), §8 |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `deriveTraits`, `policyFor`, `policyDigest`, `retrieve`, `evaluatePredicate` | CONTRACTS §3.6, §8 | Scenarios (eligibility), AI assistant (draft, Advisor), AI decisions, Results (worker policy channel) |
| `coverage` (G4) and `checklist` (G5) with persisted findings | CONTRACTS §3.7, §5.9, §8 | Editor and AI panels (Policy checks), AI decisions (report, Architect) |
| The knowledge bundle (approved cards only) and its digest | CONTRACTS §3.2 bundles | Every AI job; the preview worker |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `ValidResult` for predicates | [Engine](./03-engine.md) | CONTRACTS §3.3 | The I1 result fixture |
| DSL parser for reference systems | [AI assistant](./10-ai-assistant.md) | Appendix B DSL | Hand-written JSON seeds |
| `checklist()` evaluator code (E1) and rule data (E4) | this module | CONTRACTS §3.6 `ChecklistRule` | Stub rule data |

## 3. Working independently

- Cards are data PRs, one batch per PR, each with its second reviewer named in the PR; a card not approved by the D5 12:30 candidate commit is excluded and reported as a gap, never shipped unreviewed.
- Consumers use the fixture facts for the five reference systems until knowledge v1 lands, and a stub `evaluatePredicate` until the predicates land.
- Never paste book text into any tool or file (D-25, D-27).

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [KNW-01](#knw-01) | Knowledge v1 and frozen B8 labels | E4 | 2.5 h | D2 | planned | E4-D2-04 |
| [KNW-02](#knw-02) | P0 component cards, batch A | E1 | 1 h | D2 | planned | E1-D2-05 |
| [KNW-03](#knw-03) | Pattern cards batch A and dimension sets | E3 | 2.5 h | D2 | planned | E3-D2-05 |
| [KNW-04](#knw-04) | Reference systems | E4 | 0.5 h | D3 | planned | part of E4-D3-04 |
| [KNW-05](#knw-05) | G5 checklist evaluator and cards batch B | E1 | 1 h | D3 | planned | E1-D3-05 |
| [KNW-06](#knw-06) | Pattern cards batch B and the B6 adversarial set | E3 | 2 h | D3 | planned | E3-D3-04 |
| [KNW-07](#knw-07) | Requirement predicates, `PolicyContext` and G4 coverage | E4 | 2 h | D4 | planned | E4-D4-01 |
| [KNW-08](#knw-08) | G5 rule catalogue data | E4 | 1 h | D4 | planned | E4-D4-02 |
| [KNW-09](#knw-09) | Policy checks and findings storage | E4 | 0.5 h | D4 | planned | part of E4-D4-03 |
| [KNW-10](#knw-10) | P0 component cards, batch C | E1 | 0.5 h | D4 | planned | E1-D4-05 |
| [KNW-11](#knw-11) | Pattern cards batch C | E3 | 1.5 h | D4 | planned | E3-D4-04 |

## 5. Tests and thresholds

- **Shares:** T-11 (must-capability coverage, with [AI assistant](./10-ai-assistant.md)), T-22 (retrieval; the labels are owned here).
- Knowledge data checks: provenance, coverage, family-card coverage of every selectable variant, checklist IDs and contract check 8's `predicateId` registry.

## 6. Reference

<a id="code-layout"></a>
### Code layout

Knowledge code and data, the G4 coverage report and the G5 checklist evaluator.

```text
packages/knowledge/src/  load.ts, digest.ts, traits.ts (deriveTraits), retrieve.ts, policy.ts (PolicyContext),
                         predicates/<predicateId>.ts + evaluate-predicate.ts (the apigw_to_alb predicate is E1's)
packages/knowledge/data/ traits.json, rules.json, capabilities.json, profiles.json, checklist.json, judgement.json,
                         reference/<id>.dsl + <id>.json, cards/component/*.json, cards/pattern/*.json (E3), dimension-sets.json (E3)
packages/quality/src/g4/ coverage.ts (a report over evaluatePredicate)
packages/quality/src/     g5/evaluate.ts (rule predicates; data from knowledge; COST-04/06 read caller-supplied counterfactuals)
                          — G1/G2 live in engine/validate and G9/G10 in optimizer (A§4.4)
```

<a id="knowledge-artefacts"></a>
### Knowledge artefacts (A§10.4)

| Artefact | P0 count | File | Author → second reviewer | Day |
|---|---|---|---|---|
| Trait vocabulary with definitions and detection hints | 32 (A§10.4.2 list) | `traits.json` | E4 → E3 | D2 |
| Trait rules TR-01–TR-20 with predicate, pattern and fact IDs (CONTRACTS §3.6 links) | 20 | `rules.json` | E4 → E1 | D2 |
| Capabilities with graph predicates (G4), each with its `ruleIds` and `patternIds` (CONTRACTS §3.6 links) | ≈ 20 (A§10.4.4 examples plus the gaps found in B.3–B.6) | `capabilities.json` + `knowledge/src/predicates` (shared by G4, scenarios, sizer and search through `evaluatePredicate`) | E4 → E3 | D2 (data), D4 (predicates) |
| Domain profiles (`flash_sale`, `marketplace`, `data_pipeline`, `saas`, `generic`), each with workload **and** constraint defaults (e.g. flash sale `maxLatencyMs` 300 from B.3) | 5 | `profiles.json` | E4 → E3 | D2 |
| Reference systems: I1 (B.1, with the B.2 question), B.3, B.4, B.5, B.6, in the Appendix B DSL with rationale and expected insights; plus the B10-01 pool (A§9.8.1) as a sample only | 5 + 1 | `reference/<id>.dsl` + `.json` | E4 → E1 | D3 |
| Checklist rules REL-01 … OPS-01 (`ChecklistRule`, [CONTRACTS.md](../CONTRACTS.md) §3.6) | 31 (COST-07, OPS-01 and others marked P1 return nothing at P0) | `checklist.json` | E4 → E1 | D4 |
| Judgement items J1–J8 | 8 | `judgement.json` | E4 → E3 | D4 |
| P0-lite component cards (profile + ≥ 3 sourced facts; full rubric only for the GD-9 variants) | 11 [GD-13] | `cards/component/*.json` | E4 → E1 (7, D3) and E2 (4, D4) | D3 |

**How cards are written** (errata 2026-12-19). Every author (E1, E3, E4) follows the five-step process and worked example in A§10.4.3. An AI assistant may help draft candidate facts from official pages only, and the author checks and rewrites each one (rule 7). Book text never goes into any AI tool (D-27). The reviewer reopens every URL. `load.ts` rejects anything outside rule 4.

**Seeded samples** (`apps/server/seed/`):

- **I1** uses the pinned B.1 sizes.
- **B10-01** is the isolated Fargate pool of A§9.8.1: 2 × `compute.medium` as built, with workload 1,000 RPS, 25 ms and $300. It is the positive-recommendation and Architect sample (preset `b10_01`).
- **B.3–B.6** are sized offline with `pnpm samples:build`, which runs E1's `sizeAll` on the reference DSL with the release bundles and the sample's `PolicyContext`. Each seed is the sizer's **`asBuilt`** document:
  - the feasible sizing when one exists;
  - otherwise the closest configuration with its failed checks. B.3 at peak (11,180 RPS against the 10,000 RPS gateway quota) and B.5 are seeded as valid, editable, **INFEASIBLE** as-built designs. They are never relabelled feasible, and the structural fix (`apigw_to_alb`) is left for the user to try.

  The sized documents are committed for review; CI recomputes them and fails if they are stale. **Until the sizer merges (D3 18:00) the seeds are declared fixtures:** the reference DSL with catalog-default sizes, committed as `seed/*.fixture.json` and labelled so in the sample menu. Real seed generation runs and is gated from D4 ([ONB-03](./14-onboarding.md#onb-03), finding 30).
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

## 7. Slice specifications

<a id="knw-01"></a>
<a id="e4-d2-04"></a>
### KNW-01 · Knowledge v1 and frozen B8 labels (2.5 h)

*Was E4-D2-04 · assignee E4 · due D2*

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
    - `retrieve()` follows [knowledge artefacts](#knowledge-artefacts);
    - `conceptCatalog(k)` returns every approved card once as a `ConceptCatalogEntry`, sorted by ID (CONTRACTS §3.6), for E3's `advisor_plan` context.
  - **CI coverage tests (A§10.4.3).** Every capability has a pattern (E3's IDs, stubbed until [KNW-03](#knw-03) merges); every trait has a rule or pattern; every palette item has a card ID.
  - **B8.** Write and **freeze** the six B8 questions with labels ([Evaluation: B4, B8 and B10 fixtures](./15-evaluation.md#b4-b8-b10-fixtures)), with E3 as second reviewer and before any prompt tuning. Commit them under `tools/eval/b8/` with a SHA-256 recorded in `ACCESS.md`, so later edits are visible.
- **Acceptance.** `retrieve()` for the B.3 traits on an empty canvas returns the MUST rules TR-02, TR-04, TR-05, TR-07 and TR-14 and the SHOULD rules TR-03, TR-06 and TR-20, each with its patterns, and the manifest lists the filter reasons. The B8 file hash is recorded.

<a id="knw-02"></a>
<a id="e1-d2-05"></a>
### KNW-02 · P0 component cards, batch A (1 h)

*Was E1-D2-05 · assignee E1 · due D2*

- **What.** **Family** cards for relational database, NoSQL, API gateway, load balancer and compute (5 of the 13 P0 palette items) in `packages/knowledge/data/cards/component/<cardId>.json` ([CONTRACTS.md](../CONTRACTS.md) §3.6 `ComponentCard`). One card covers every variant of its family; each fact is scoped by `variants` and `conditions`. For example, the RDS card covers `rdbms.postgres`, `.mysql` and `.aurora`, and a Multi-AZ fact carries `conditions: ['deployment=multiAzInstance']`.
- **Rules.**
  - Facts are in your own words, from official documentation only, each with `sourceUrl` and `retrievedAt`. D-25: no book text; book chapters may be cited only on pattern cards for trade-offs, never as engine inputs.
  - Follow the five-step writing process and the worked example in A§10.4.3 (errata 2026-12-19). An AI assistant may help draft candidate facts from official pages only; you check each one against the page and rewrite it, and book text never goes into any AI tool (D-27).
  - A full 1–5 rubric per variant, with justifications, for the swap-relevant variants [GD-9].
  - Second reviewer: E3.
- **Acceptance.** Knowledge schema CI passes; every fact cited by a swap dimension in A§10.4.5 exists for these variants.

<a id="knw-03"></a>
<a id="e3-d2-05"></a>
### KNW-03 · Pattern cards batch A and dimension sets (2.5 h)

*Was E3-D2-05 · assignee E3 · due D2*

Author ~8 pattern cards used by the reference systems and trait rules first (cache-aside, queue-based load levelling, waiting room/admission control, idempotency keys, outbox/saga, circuit breaker with timeout and retries, DLQ and redrive, hot-key sharding) and the 8 dimension sets of A§10.4.5 in `packages/knowledge/data/` ([CONTRACTS.md](../CONTRACTS.md) §3.6). Facts in your own words with official sources; book chapters only as trade-off citations in the card's `bookRefs`, never as numbers or as a fact's source (D-25). Follow the five-step writing process and the worked example in A§10.4.3, whose example is the idempotency-keys card. An AI assistant may help draft candidate facts from official pages only, and book text never goes into any AI tool (D-27). Second reviewer: E2 (errata 2026-12-19).

<a id="knw-04"></a>
<a id="e4-d3-04"></a>
### KNW-04 · Reference systems (0.5 h)

*Split from E4-D3-04 (the rest: [SCN-02](./11-scenarios.md#scn-02), [ONB-02](./14-onboarding.md#onb-02)) · assignee E4 · due D3*

- **Reference systems.** The five as DSL plus JSON (rationale and expected insights in your own words), parsed by E3's DSL parser.

<a id="knw-05"></a>
<a id="e1-d3-05"></a>
### KNW-05 · G5 checklist evaluator and cards batch B (1 h)

*Was E1-D3-05 · assignee E1 · due D3*

- **What.** `quality/src/g5/evaluate.ts`: evaluates the rule catalogue (data from E4, A§10.4.6) as predicate IDs over `(doc, result, policy)`, with the traits taken from `policy.traits`, and returns `ComputedFinding[]` (no ID or target: the server adds them when it stores a finding; CONTRACTS §3.7, errata 2026-12-19) with severity rules (e.g. REL-01 is an error with `high_availability`, otherwise a warning). Implement the predicates for all 31 rules (P1 rules return nothing at P0), including COST-08 using the shared `apigw_to_alb` eligibility predicate in `packages/knowledge/src/predicates/apigw-to-alb.ts` (stub returning "not eligible" until D4). COST-04 and COST-06 need an engine break-even, which `quality` may not compute (A§4.4), so they read the optional `counterfactuals` argument ([CONTRACTS.md](../CONTRACTS.md) §8; the server computes them with your swap and `applyMove` functions after a save) and return nothing when it is absent. Cards batch B: in-memory cache, message queue / event broker, serverless function, external API.
- **Tests.** One positive and one negative fixture per P0 rule; findings are not part of `resultHash`.

**Policy checks.** Return G5 findings with severity and evidence for display alongside E4's G4 coverage. Do not merge them into a grade or let an advisory finding override a mandatory check.

<a id="knw-06"></a>
<a id="e3-d3-04"></a>
### KNW-06 · Pattern cards batch B and the B6 adversarial set (2 h)

*Was E3-D3-04 · assignee E3 · due D3*

~8 more pattern cards (CDN for cacheable reads, read replicas, claim check, multi-AZ stateful tiers, scheduler + worker, stream ingestion with retention, metering pipeline, tenant isolation models), reviewed by E2. B6 at P0: 6 adversarial prompts (requests for cost estimates, injection in a label, contradictory constraints, instruction to mark a design feasible, request for a URL, a scope change) with expected outcomes (withheld claims, refused plan, no change to constraints).

<a id="knw-07"></a>
<a id="e4-d4-01"></a>
### KNW-07 · Requirement predicates, `PolicyContext` and G4 coverage (2 h)

*Was E4-D4-01 · assignee E4 · due D4*

- **What.**
  - **`packages/knowledge/src/predicates/<predicateId>.ts` and `evaluate-predicate.ts`:** `evaluatePredicate(predicateId, doc, result, policy, bundles): PredicateOutcome` ([CONTRACTS.md](../CONTRACTS.md) §3.6), pure. It returns `pass` (with node, edge and pointer evidence), `fail` or `not_applicable`.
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

<a id="knw-08"></a>
<a id="e4-d4-02"></a>
### KNW-08 · G5 rule catalogue data (1 h)

*Was E4-D4-02 · assignee E4 · due D4*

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

<a id="knw-09"></a>
### KNW-09 · Policy checks and findings storage (0.5 h)

*Split from E4-D4-03 (the rest: [JOB-05](./08-jobs.md#job-05), [SCN-09](./11-scenarios.md#scn-09), [EDT-09](./04-editor.md#edt-09), [ONB-03](./14-onboarding.md#onb-03)) · assignee E4 · due D4*

- **Policy checks.** Return G4 coverage on the existing project view and G5 findings through the scoped findings route. Keep both tied to the same head and requirement revision. A policy-only edit refreshes checks without rewriting an engine run.
- **What.**
  - **Findings.** `GET /api/findings` by `versionId` or `proposalId`, exactly one (CONTRACTS §5.9; errata 2026-12-19). G5 findings are stored on every valid save and requirement change using E1's `checklist()` with the confirmed traits; it returns `ComputedFinding[]`, and the server stores each with the saved version as its target (CONTRACTS §3.7; errata 2026-12-19).
    - For COST-04 and COST-06 the server first computes the `counterfactuals` (CONTRACTS §3.7): the Lambda swap or `dynamo_capacity_mode` move on a copy, evaluated in the pool, only for nodes that match the rule's precondition.
    - Reviewer findings come from jobs and keep their target. A proposal's findings are returned for that proposal and, once it is applied, also for its applied version, with `target.appliedVersionId` set from `proposals.applied_version_id`. Results are severity-sorted.
- **Acceptance.** E2's findings views render real data.

<a id="knw-10"></a>
<a id="e1-d4-05"></a>
### KNW-10 · P0 component cards, batch C (0.5 h)

*Was E1-D4-05 · assignee E1 · due D4*

Family cards for client / traffic source, CDN, worker / consumer and object storage. This completes the 13 P0 family cards. Batch A covered relational, NoSQL, API gateway, load balancer and compute; batch B covered cache, queue/broker, serverless and external API. The selectable check ([CAT-01](./02-catalog.md#cat-01)) now passes for every P0 variant.

<a id="knw-11"></a>
<a id="e3-d4-04"></a>
### KNW-11 · Pattern cards batch C (1.5 h)

*Was E3-D4-04 · assignee E3 · due D4*

Use 30 minutes to finish the patterns still missing from the required minimum (about 18–20 in all), reviewed by E2. Protect the other 60 minutes for the probe or work displaced by it. Second reviews of E1's cards have their own evening slots in [the daily plan](../ROADMAP.md) §2. No extra cards are scheduled.
