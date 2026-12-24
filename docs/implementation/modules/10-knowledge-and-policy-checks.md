# 10 · Knowledge and policy checks (KNW)

> **In one line:** the reviewed, cited knowledge the AI is allowed to use, and the deterministic policy checks built on it. It holds traits, rules, capabilities and their predicates, the per-request policy (`PolicyContext`), retrieval, must-capability coverage (G4), the design checklist (G5), component and pattern cards, and the reference systems and seeded samples.
>
> Area: Intelligence · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)
>
> **Status:** the code of KNW-01 to KNW-11 is built: the loader with its review gate, traits, retrieval, predicates, `PolicyContext`, G4 and G5, findings storage and route, coverage on the project view and the checks in the preview worker. All 39 cards (15 component, 24 pattern; 583 facts) are **approved**, with Meet Sukhadiya as author and Jeet Savsani as second reviewer; the B8 labels and the B6 set are still AI drafts. See [build status](#build-status).

## 1. Requirements

### 1.1 Purpose

The brief requires that the AI reasons over trustworthy knowledge and never invents numbers. This module supplies that knowledge as reviewed data with an allow-listed source for every fact (official pages, plus AlgoMaster for pattern-card trade-offs), and it turns confirmed requirements into hard, deterministic checks: a design either covers a must-capability or it does not, and a MUST rule is either kept or violated. Scenarios, the AI draft, the Advisor, the decision report and the Architect all use the same predicates, so a recommendation can never break a confirmed requirement. It serves the **AI decision intelligence** score (30%) and the brief's grounding rule.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| `core/knowledge` code and data: traits, rules, capabilities, domain profiles, checklist, judgement items, dimension sets, component and pattern cards, reference systems | What the model writes: prompts, claims, rendering, G6 and G7 ([11 AI draft and Advisor](./11-ai-draft-and-advisor.md)); G8 and the decision report ([13 AI decisions and approaches](./13-ai-decisions-and-approaches.md)) |
| `deriveTraits`, `policyFor`, `proposedPolicy`, `policyDigest`, `retrieve`, `conceptCatalog`, `evaluatePredicate` | The `apigw_to_alb` predicate's logic: it lives in `core/knowledge/src/predicates/` but is written by [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md#scn-05) |
| G4 coverage and the G5 evaluator in `core/quality/src/{g4, g5}/` | G1/G2 (engine validation, [03 Calculation engine](./03-calculation-engine.md)); G9/G10 (optimizer, [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md)) |
| G5 findings storage and `GET /api/findings` | Findings panels and the policy-checks display ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md), [05 Results and explanations](./05-results-and-explanations.md)) |
| The cards route (served through the catalog module's routes) | The catalog data and palette itself ([02 Component catalog and pricing](./02-component-catalog-and-pricing.md)) |
| The six seeded samples and `pnpm samples:build` | The sizer that sizes them ([12 Scenarios and optimisation](./12-scenarios-and-optimisation.md#scn-01)); the start-screen sample menu ([15 Onboarding and templates](./15-onboarding-and-templates.md)) |
| The B8 labels and the B6 adversarial set (data) | The evaluation harness that runs them ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| — | `selectPatternSets` for approach sets (extended release, [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md), APR-02) |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| KNW-FR-01 | Load the knowledge bundle and reject it unless every ID is unique, every fact has provenance and a named reviewer, no fact is unreviewed, and the A§10.4.3 rule 4 checks pass ([§2.4](#bundle-validation-rules)) | Must | ARCHITECTURE §10.4.3 |
| KNW-FR-02 | Hash the bundle into a knowledge digest that every AI job and the preview worker pin | Must | ARCHITECTURE §10.4; CONTRACTS §3.2 |
| KNW-FR-03 | Provide the trait vocabulary (32 traits), trait rules TR-01–TR-20, about 20 capabilities with graph predicates, and five domain profiles, each with workload **and** constraint defaults | Must | ARCHITECTURE §10.4.2, §10.4.4 |
| KNW-FR-04 | Derive traits with a pure `deriveTraits(spec, doc, workload)` | Must | ARCHITECTURE §10.4.2 |
| KNW-FR-05 | Retrieve knowledge with a pure `retrieve(request, knowledge)` that follows only explicit links, works on an empty canvas, supports concept questions by card ID and returns a `RetrievalManifest` | Must | ARCHITECTURE §10.4.2 |
| KNW-FR-06 | List every approved card once as a `ConceptCatalogEntry`, sorted by ID (`conceptCatalog`) | Must | CONTRACTS §3.6 |
| KNW-FR-07 | Provide 13 component family cards (one per P0 palette family), each fact scoped by `variants` and `conditions`, with a full 1–5 rubric for swap-relevant variants | Must | ARCHITECTURE §10.4.3; GD-9, GD-13 |
| KNW-FR-08 | Provide at least about 18–20 pattern cards and the 8 dimension sets of A§10.4.5 | Must | ARCHITECTURE §10.4.5 |
| KNW-FR-09 | Provide the five reference systems (I1, B.3, B.4, B.5, B.6) as Appendix B DSL plus JSON with rationale and expected insights, plus the B10-01 pool as a sample | Must | ARCHITECTURE Appendix B, §9.8.1 |
| KNW-FR-10 | Seed six sample projects at startup from fixed IDs, sized offline and checked in CI | Must | ARCHITECTURE §10.4; GD-22, GD-25 |
| KNW-FR-11 | Evaluate any capability or rule predicate with a pure `evaluatePredicate` returning `pass` (with evidence), `fail` or `not_applicable`, checking paths and policies, never names | Must | ARCHITECTURE §10.4.4; CONTRACTS §3.6 |
| KNW-FR-12 | Build a `PolicyContext` per request or per job from its pinned requirement revision (`policyFor`), extend it for a draft without weakening it (`proposedPolicy`), and hash it (`policyDigest`) | Must | CONTRACTS §3.5 |
| KNW-FR-13 | Report must-capability coverage (G4), returning `not_assessed` when there are no musts | Must | ARCHITECTURE §10.4.4 |
| KNW-FR-14 | Make a must-capability gap or a violated MUST/MUST NOT rule a hard block on recommendation, search and Architect apply, and only a soft gap on drafts | Must | ARCHITECTURE §10.4.4, D-19 |
| KNW-FR-15 | Evaluate the 31-rule design checklist (G5) over `(doc, result, policy)` and return `ComputedFinding[]` with severity, evidence and the rule's threshold | Must | ARCHITECTURE §10.4.6; D-23 |
| KNW-FR-16 | Store G5 findings on every valid save and every requirement change, and serve them through `GET /api/findings` by exactly one of `versionId` or `proposalId` | Must | CONTRACTS §3.7, §5.9 |
| KNW-FR-17 | Return G4 coverage on the project view, and refresh G4 and G5 after a policy-only edit without a new engine run | Must | CONTRACTS §5.4, §5.9 |
| KNW-FR-18 | Provide judgement items J1–J8 | Must | ARCHITECTURE §10.4.6 |
| KNW-FR-19 | Freeze the six B8 design questions with labels before any prompt tuning, with a recorded SHA-256 | Must | ARCHITECTURE §13; T-22 |
| KNW-FR-20 | Provide the six B6 adversarial prompts with expected outcomes | Must | ARCHITECTURE §13 |
| KNW-FR-21 | Run CI coverage tests over the knowledge data ([§2.10](#knowledge-ci-checks)) | Must | ARCHITECTURE §10.4.3; CONTRACTS §10 check 8 |
| KNW-FR-22 | Return findings for the P1 checklist rules (COST-07, OPS-01 and the others marked P1), which return nothing in the core release | Later | ARCHITECTURE §10.4.6 |
| KNW-FR-23 | Extend B8 to 15 questions | Later | ARCHITECTURE §13 |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| KNW-NFR-01 | Determinism | `core/knowledge` and `core/quality` are pure: no I/O, clock, randomness or the banned `Math` functions (lint-enforced). Same inputs give the same bits in the browser and on the server |
| KNW-NFR-02 | Retrieval performance and transparency | No model memory and no embeddings. Every retrieval step is a lookup in maps built once from the in-memory bundle (rules by trait, patterns by rule and capability, facts by card and variant, cards by ID) |
| KNW-NFR-03 | Provenance | 100% of facts have `sourceUrl` (https, allow-listed domain; secondary domains on pattern cards only), `retrievedAt` and a named reviewer; every card has `lastChecked` |
| KNW-NFR-04 | Copyright | No book text in any file or any AI tool (D-25, D-27). Book chapters appear only as `bookRefs` on pattern cards, for trade-offs, never as numbers or as a fact's source |
| KNW-NFR-05 | Review | Every card is reviewed by a second person who is not its author, and the reviewer reopens every URL. An unreviewed card never ships |
| KNW-NFR-06 | Tenant isolation | Findings routes resolve the project through `requireProject` (another workspace's project → 404) and query inside `withTenant`. The knowledge bundle is global, read-only data |
| KNW-NFR-07 | Engine hash independence | Findings and coverage are never part of `resultHash`; a requirement-only change never changes `inputHash` or engine numbers |
| KNW-NFR-08 | Traceability | Every G5 finding shows its threshold and evidence; every coverage result names its evidence nodes, edges and pointers |

### 1.5 Configuration

This module reads no runtime configuration (env vars or settings). Everything below is versioned data or a code constant, pinned by the knowledge digest.

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Source domain allow-list | Data file (build configuration) | `sourceDomains`: `docs.aws.amazon.com`, `aws.amazon.com`, `learn.microsoft.com`; `secondaryDomains`: `algomaster.io`, `blog.algomaster.io` (errata 2026-12-24) | https host names only | `load.ts` rejects a `sourceUrl` on any other domain, and a secondary domain on a component card |
| Checklist thresholds (SCL-01 0.70, SCL-02 3×, PERF-01 5 hops / 50%, COST-01 10%, COST-02 20%, SCL-04 95%) | Data file (`checklist.json`) | The A§10.4.6 values | As each rule defines | Shown with each finding (D-23); a change bumps the knowledge digest |
| Domain profile defaults (for example flash sale `maxLatencyMs` 300) | Data file (`profiles.json`) | The Appendix B values | Workload and constraint schemas | Applied as "Assumed" by G0 after reconciliation |
| Reference ranking weights (0.6 traits, 0.3 domain, 0.1 scale band) | Code constant | As stated | — | Ranks example reference systems; fixed so T-22 labels stay valid |
| Maximum reference examples returned / used | Code constant | 3 / 2 | — | Retrieval returns at most 3; the context builder uses at most 2 |
| Card aliases | Code constant (schema) | At most 8, lowercase, 1–40 characters | — | Validated by `load.ts` |
| Health bands (70% / 95%) used by checks | Code constant (brief) | Healthy < 70%, Warning 70–95% inclusive, Critical > 95% | — | Fixed by the brief |

### 1.6 Acceptance criteria

1. `retrieve()` for the B.3 traits on an empty canvas returns the MUST rules TR-02, TR-04, TR-05, TR-07 and TR-14 and the SHOULD rules TR-03, TR-06 and TR-20, each with its patterns, and the manifest lists the filter reasons. (KNW-FR-05)
2. A concept question about DynamoDB on a PostgreSQL canvas returns the DynamoDB facts; an empty canvas and a wrong deployment mode behave as the T-22 controls require. (KNW-FR-05)
3. The bundle loader rejects a fact without a reviewer, a non-allow-listed URL, `bookRefs` on a component card, an unresolved link and a capability without a pattern, and warns on a `sourceUrl` without a section anchor. (KNW-FR-01)
4. Every fact cited by a swap dimension in A§10.4.5 exists for the swap-relevant variants, and the selectable check ([CAT-01](./02-component-catalog-and-pricing.md#cat-01)) passes for every P0 variant. (KNW-FR-07)
5. From a clean database, migrate and start the server: all six samples exist and a copy of each computes; B.3 and B.5 show their failed checks; every seed's must-capabilities are covered. (KNW-FR-10)
6. The B.3–B.6 seeds cover all their musts, including B.4's synchronous payment with `requires_sync_confirmation`, and every negative control in [KNW-07](#knw-07) yields the stated gap or violation. (KNW-FR-11, KNW-FR-13)
7. An empty spec gives no capabilities, `mustCoverage: 'not_assessed'` and `status: 'not_assessed'`, and the UI says "no confirmed requirements", never 100%. (KNW-FR-13)
8. In compare and search, a cheaper disqualified design loses to a more expensive qualified one (`compare.policy.json`). (KNW-FR-14)
9. Two concurrent, otherwise identical I1 Architect jobs (`i1_ingress`) in two projects, one with a confirmed usage-plans MUST and one without: only the second may choose ALB-only; the first ends `INFEASIBLE` on the budget figure. (KNW-FR-12, KNW-FR-14)
10. COST-08 fires on I1 and B.3 and is suppressed on B.4 and B.6; REL-01 is an error on B.6 when a stateful tier is single-AZ; SEC-02 fires on a client → database edge. (KNW-FR-15)
11. `GET /api/findings` with exactly one of `versionId` or `proposalId` returns severity-sorted findings; a proposal's findings also appear for its applied version with `target.appliedVersionId` set. (KNW-FR-16)
12. A requirement-only edit refreshes G4 and G5 while `inputHash` and `resultHash` stay the same. (KNW-FR-17, KNW-NFR-07)
13. The B8 file's SHA-256 is recorded in `ACCESS.md`. (KNW-FR-19)

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [03 Calculation engine](./03-calculation-engine.md) | `ValidResult` for predicates and checks | CONTRACTS §3.3 | The I1 result fixture |
| Uses | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md#aia-02) | DSL parser for reference systems | Appendix B DSL | Hand-written JSON seeds |
| Uses | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `apigw_to_alb` predicate ([SCN-05](./12-scenarios-and-optimisation.md#scn-05)); `sizeAll` for `samples:build` ([SCN-01](./12-scenarios-and-optimisation.md#scn-01)); swap and `applyMove` for COST-04/06 counterfactuals | CONTRACTS §3.5, §8 | A stub predicate returning "not eligible"; declared seed fixtures (`seed/*.fixture.json`) |
| Uses | [02 Component catalog and pricing](./02-component-catalog-and-pricing.md) | Palette variants, `MoveId` union, catalog routes for cards | CONTRACTS §3.2, §5.3, §10 | The labelled stub catalog |
| Used by | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | Eligibility, sizer and enumerator policy | CONTRACTS §3.6, §8 | — |
| Used by | [11 AI draft and Advisor](./11-ai-draft-and-advisor.md) | `retrieve`, `deriveTraits`, `PolicyContext`, G4, `conceptCatalog` | CONTRACTS §3.6, §8 | — |
| Used by | [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | Facts, bindings input, G4/G5 for reports and the Architect; `selectPatternSets` (extended, APR-02) | CONTRACTS §3.6, §8 | — |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | Worker policy channel (G4, G5 in the browser) | CONTRACTS §7 | — |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Policy-checks panel, findings views | CONTRACTS §5.9 | — |
| Used by | [15 Onboarding and templates](./15-onboarding-and-templates.md) | Seeded samples | — | — |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | B8 labels, B6 set, T-11, T-22 | `tools/eval` | — |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Trait | A named property of a requirement or design (for example `flash_sale`, `requires_sync_confirmation`), from a vocabulary of 32 |
| Trait rule (TR) | A MUST, MUST NOT or SHOULD rule triggered when its `when` traits are active, linked to predicates, patterns and facts |
| Capability | Something a design must be able to do (for example `payments.checkout`), checked by a graph predicate |
| Predicate | Pure code that checks paths and policies in a design, identified by `predicateId` |
| `PolicyContext` | The confirmed requirement, its traits, the MUST/MUST NOT rules and the locks, pinned for one request or job |
| Domain profile | Defaults for a domain (`flash_sale`, `marketplace`, `data_pipeline`, `saas`, `generic`): workload and constraints |
| Component card | A **family** card (for example relational database) with sourced facts scoped by variant and condition |
| Pattern card | A design pattern (for example idempotency keys) with defaults, required inputs, facts and optional `bookRefs` |
| Fact | One sourced statement in the team's own words, with `sourceUrl`, `retrievedAt` and reviewer |
| Reference system | One of the Appendix B designs (I1, B.3–B.6) in DSL plus JSON with rationale |
| G4 | Must-capability coverage: covered musts ÷ musts |
| G5 | The design checklist: 31 rules (REL-01 … OPS-01) that produce advisory findings |
| `ComputedFinding` / `Finding` | A G5 result without ID or target / the same result stored by the server with an ID and target |
| Counterfactual | An engine result for a variant of the design (a Lambda swap or `dynamo_capacity_mode` move), computed by the server for COST-04 and COST-06 |
| Judgement item | One of J1–J8, a human-judgement prompt given to the reviewer |
| Dimension set | One of 8 sets of trade-off dimensions for a swap (A§10.4.5) |
| B8 labels | The six frozen design questions with expected retrieval, used by T-22 |
| P0 / P1 | Core-release scope / later scope, as marked in ARCHITECTURE |

<a id="code-layout"></a>
### 2.2 Code layout

```text
core/knowledge/src/       load.ts, digest.ts, traits.ts (deriveTraits), retrieve.ts, policy.ts (PolicyContext),
                          graph.ts (structural classification), predicates/ + evaluate-predicate.ts, dimensions.ts,
                          raw.ts (static imports of data/)
                          (predicates/apigw-to-alb.ts: logic owned by Scenarios, P-3)
core/knowledge/data/      bundle.json, traits.json, rules.json, capabilities.json, profiles.json, checklist.json,
                          judgement.json, dimension-sets.json, samples.json, reference/<id>.json (DSL embedded),
                          cards/component/*.json, cards/pattern/*.json
core/quality/src/g4/      coverage.ts (a report over evaluatePredicate)
core/quality/src/g5/      rules.ts + evaluate.ts (rule predicates; data from knowledge; COST-04/06 read caller-supplied
                          counterfactuals) — G1/G2 live in engine/validate and G9/G10 in optimizer (A§4.4)
backend/src/modules/knowledge/   service.ts (policy, counterfactuals, findings storage), routes.ts (findings, cards)
database/src/schema/knowledge.ts findings table
tools/eval/b8/, tools/eval/b6/   B8 labels and the B6 adversarial set (run by module 18's harness)
database/seed/            index.json (fixed sample IDs), sized sample documents (not built yet, D12)
```

<a id="knowledge-artefacts"></a>
### 2.3 Knowledge artefacts (A§10.4)

| Artefact | P0 count | File |
|---|---|---|
| Trait vocabulary with definitions and detection hints | 32 (A§10.4.2 list) | `traits.json` |
| Trait rules TR-01–TR-20 with predicate, pattern and fact IDs (CONTRACTS §3.6 links) | 20 | `rules.json` |
| Capabilities with graph predicates (G4), each with its `ruleIds` and `patternIds` | About 20 (A§10.4.4 examples plus the gaps found in B.3–B.6) | `capabilities.json` + `knowledge/src/predicates` (shared by G4, scenarios, sizer and search through `evaluatePredicate`) |
| Domain profiles (`flash_sale`, `marketplace`, `data_pipeline`, `saas`, `generic`), each with workload **and** constraint defaults (for example flash sale `maxLatencyMs` 300 from B.3) | 5 | `profiles.json` |
| Reference systems: I1 (B.1, with the B.2 question), B.3, B.4, B.5, B.6 in the Appendix B DSL with rationale and expected insights; plus the B10-01 pool (A§9.8.1) as a sample only | 5 + 1 | `reference/<id>.dsl` + `.json` |
| Checklist rules REL-01 … OPS-01 (`ChecklistRule`, CONTRACTS §3.6) | 31 (COST-07, OPS-01 and others marked P1 return nothing at P0) | `checklist.json` |
| Judgement items J1–J8 | 8 | `judgement.json` |
| Component family cards (profile + ≥ 3 sourced facts; full rubric only for the GD-9 swap-relevant variants) | 13 (see [P-1](#proposals-for-review) on the count) | `cards/component/*.json` |
| Pattern cards | About 18–20 | `cards/pattern/*.json` |
| Dimension sets | 8 (A§10.4.5) | `dimension-sets.json` |

Every artefact has a second reviewer who is not its author.

**How cards are written.** Every author follows the five-step process and the worked example in A§10.4.3 (the example is the idempotency-keys card).

- An AI assistant may help draft candidate facts **from allow-listed pages only** (official, plus secondary sources for pattern cards); the author checks each one against the page and rewrites it (rule 7).
- Book text never goes into any AI tool (D-27).
- The reviewer reopens every URL.
- `load.ts` rejects anything outside rule 4.

<a id="bundle-validation-rules"></a>
### 2.4 Bundle validation rules (`load.ts`)

The bundle is rejected unless:

- IDs are unique, every fact has provenance and a named reviewer, and no fact is unreviewed;
- every `sourceUrl` is https on an allow-listed domain ([§1.5](#15-configuration)), and a secondary domain appears only on a pattern card;
- a `sourceUrl` without a section anchor (`#…`) produces a **warning** that the reviewer must clear by confirming the page has none (A§10.4.3 rule 4);
- `bookRefs` appear only on pattern cards, with volume 1 or 2 and a chapter number;
- every card has `lastChecked`;
- every card has a `title` and at most eight `aliases` (lowercase, 1–40 characters, unique within the card, never another card's ID);
- every link resolves: rule `patternIds` and `factIds`, capability `ruleIds` and `patternIds`, and pattern `requiredFactIds`, which must point at component-card facts;
- every rule has at least one fact; only an engine-checked rule (TR-10) may have no pattern; every capability has at least one pattern;
- `variants` is `"all"` or a non-empty list.

Component cards are **family** cards: one card covers every variant of its family, and each fact is scoped by `variants` and `conditions`. For example, the RDS card covers `rdbms.postgres`, `.mysql` and `.aurora`, and a Multi-AZ fact carries `conditions: ['deployment=multiAzInstance']`.

<a id="retrieval"></a>
### 2.5 Retrieval (`retrieve.ts`, A§10.4.2)

`retrieve(request, knowledge) → KnowledgeContext` is a pure function:

1. **Filter** to approved, active facts whose variant and provider scope match the request.
2. **Required context**, following only the explicit links in A§10.4.2 "How the required context is assembled":
   - rules whose `when` traits are all active, plus each confirmed capability's `ruleIds`;
   - their `patternIds` (excluded patterns for MUST_NOT rules) and each confirmed capability's `patternIds`;
   - the rules' `factIds`, and each pattern's `facts` and `requiredFactIds`;
   - kept only if `variants` is `"all"` or matches the variant scope (the request's variants, or the patterns' fragment variants on an empty canvas), with every condition holding on a matching node, or shown with the fact while no such node exists.

   This works even when the canvas is empty.

   **Concept questions.** The context is instead the approved facts of exactly the cards in `request.cardIds`, validated against the concept catalog before this call. Their variant scope is the selected cards' variants, not the graph's, so a DynamoDB question on a PostgreSQL canvas keeps the DynamoDB facts. Their conditions are shown with them, not tested against unrelated nodes.
3. **Optional examples:** reference systems ranked by `0.6 × Jaccard(traits) + 0.3 × domain match + 0.1 × scale-band match`, ties broken by ID. A matching domain or an overlapping trait is required. Return at most three; the context builder uses at most two.
4. **Deduplicate** by fact ID.
5. **Return** a `RetrievalManifest` with every filter reason and gap.

**T-22 fixtures:** the B8 labels plus three controls: an empty canvas, a wrong deployment mode, and an absent component (PostgreSQL on the canvas, a DynamoDB concept question, which must return the DynamoDB facts).

<a id="predicates-and-policy"></a>
### 2.6 Predicates, policy and coverage

- `evaluatePredicate(predicateId, doc, result, policy, bundles): PredicateOutcome` (CONTRACTS §3.6) is pure and returns `pass` (with node, edge and pointer evidence), `fail` or `not_applicable`.
- `policyFor()` builds the `PolicyContext` (CONTRACTS §3.5) from a requirement revision, its traits, the MUST/MUST NOT trait rules and the locks. `proposedPolicy()` adds a draft's own extraction to the confirmed rules without weakening them.
- A policy is built **per request or per job** from its pinned revision, never once at startup.
- `policyDigest()` hashes the canonical JSON of a whole `PolicyContext`. The proposal store, the claim of a proposal-bound job and replay all use it, and a proposal-bound job runs on the **stored** policy, never a rebuilt one.
- Callers: scenario eligibility, the sizer, the enumerator, the preview worker and the server all call these same functions with the policy pinned for that request or job.
- `coverage(spec, doc, result, k, policy, bundles)` is a **report** over `evaluatePredicate`, with `mustCoverage` = covered musts ÷ musts. With no musts it returns `mustCoverage: 'not_assessed'` and `status: 'not_assessed'`.

**Predicates check paths and policies, never names** (A§10.4.4):

| Capability or rule | Passes when |
|---|---|
| `payments.checkout` (TR-04, TR-05, TR-18) | Order state is in a `system_of_record` store with strong consistency, and the payment sink is called with `timeoutMs`, retries and a circuit breaker. With `requires_sync_confirmation` the call on the **payment path** is synchronous and no queue sits on that path; without it, it goes through a durable buffer to an idempotent worker. TR-18 is scoped to the edges into the payment sink only |
| `notifications.email` (TR-07) | An async edge into a queue or topic with a DLQ, then a consumer, then an email sink |
| `jobs.scheduled` (TR-08) | A `source.schedule` node with an **async** path to a compute or batch consumer |
| `durability.no_data_loss` (TR-09, all four parts) | (1) Every write path reaches a system of record or a durable queue or stream; (2) each such buffer's retention is **strictly greater** than its worst drain time in the pinned result across all regimes (`'unbounded'` drain fails); (3) a DLQ on every consumed queue; (4) idempotent consumers on every consumer of those buffers; and every `system_of_record` store is multi-AZ |
| `edge.admission_control` (TR-02) | A limiter, WAF rate rule or gateway throttling sits before the first compute node on every public entry path |
| `tenancy.rate_limiting` (TR-11) | Usage plans or a per-tenant limiter |
| `availability.high` (TR-14) | Stateful nodes are multi-AZ and stateless tiers have ≥ 2 replicas |

The remaining capabilities are written the same way.

**Eligibility.** A must-capability gap or a violated MUST/MUST NOT rule makes an option ineligible for recommendation, a candidate `BLOCKED_REQUIREMENT` in search, and an Architect winner ineligible for apply. These are hard. Drafts only show gaps (soft).

<a id="design-checklist-g5"></a>
### 2.7 Design checklist (G5)

- `quality/src/g5/evaluate.ts` evaluates the rule catalogue (`checklist.json`) as predicate IDs over `(doc, result, policy)`, with traits taken from `policy.traits`, and returns `ComputedFinding[]` (no ID or target: the server adds them when it stores a finding, CONTRACTS §3.7).
- **Thresholds are data**, shown with each finding (D-23):

  | Rule | Fires when |
  |---|---|
  | SCL-01 | Read share ≥ 0.70 with no cache before the store |
  | SCL-02 | A burst ≥ 3× reaches a store's writes synchronously |
  | PERF-01 | More than 5 sync hops, or one hop above 50% of the target |
  | COST-01 | Less than 10% budget headroom |
  | COST-02 | Utilisation below 20% |
  | SCL-04 | A hot partition above 95% |

- **Severity escalations:** REL-01 is an error with `high_availability`, otherwise a warning; TEN-01 escalates with `multi_tenant`. Each rule has fixed move IDs for its fix.
- **COST-08** uses the shared `apigw_to_alb` eligibility predicate (`core/knowledge/src/predicates/apigw-to-alb.ts`).
- **COST-04 and COST-06** need an engine break-even, which `quality` may not compute (A§4.4). They read the optional `counterfactuals` argument (CONTRACTS §8) and return nothing when it is absent. The server computes those counterfactuals after a save.
- COST-07, OPS-01 and the other P1 rules return nothing in the core release.
- **Display rule.** G5 findings are shown with severity and evidence alongside G4 coverage. They are never merged into a grade, and an advisory finding never overrides a mandatory check. There is no weighted score.

<a id="findings-storage-and-route"></a>
### 2.8 Findings storage and route

- **When stored.** On every valid save and every requirement change, the server runs `checklist()` with the confirmed traits and stores each `ComputedFinding` with the saved version as its target (CONTRACTS §3.7).
- **Counterfactuals.** For COST-04 and COST-06 the server first computes the `counterfactuals`: the Lambda swap or `dynamo_capacity_mode` move on a copy, evaluated in the pool, only for nodes that match the rule's precondition.
- **Reviewer findings** come from jobs and keep their target. A proposal's findings are returned for that proposal and, once it is applied, also for its applied version, with `target.appliedVersionId` set from `proposals.applied_version_id`.
- **Route.** `GET /api/findings` by `versionId` or `proposalId`, exactly one (CONTRACTS §5.9). Results are severity-sorted. The route resolves the project through `requireProject`.
- **Coverage on the project view.** G4 coverage is returned on `GET /api/projects/:id`. Both checks stay tied to the same head and requirement revision. A policy-only edit refreshes checks without rewriting an engine run.

<a id="seeded-samples"></a>
### 2.9 Seeded samples (`database/seed/`)

- **I1** uses the pinned B.1 sizes.
- **B10-01** is the isolated Fargate pool of A§9.8.1: 2 × `compute.medium` as built, with workload 1,000 RPS, 25 ms and $300. It is the positive-recommendation and Architect sample (preset `b10_01`).
- **B.3–B.6** are sized offline with `pnpm samples:build`, which runs `sizeAll` ([SCN-01](./12-scenarios-and-optimisation.md#scn-01)) on the reference DSL with the release bundles and the sample's `PolicyContext`. Each seed is the sizer's **`asBuilt`** document:
  - the feasible sizing when one exists;
  - otherwise the closest configuration with its failed checks. B.3 at peak (11,180 RPS against the 10,000 RPS gateway quota) and B.5 are seeded as valid, editable, **INFEASIBLE** as-built designs. They are never relabelled feasible, and the structural fix (`apigw_to_alb`) is left for the user to try.

  The sized documents are committed for review; CI recomputes them and fails if they are stale. **Until the sizer exists, the seeds are declared fixtures:** the reference DSL with catalog-default sizes, committed as `seed/*.fixture.json` and labelled so in the sample menu. Real seed generation runs and is gated once the sizer exists ([ONB-03](./15-onboarding-and-templates.md#onb-03)).
- **Sink limits on the seeds** [GD-25]. Appendix B's DSL lines state a rate only for B.4 `hotel` (20 RPS), but its "Fixture assumptions [A]" paragraph pins synthetic provider limits for the others. The seeds write those values onto the sink nodes, stored with input origin `assumed` and the rationale "synthetic fixture assumption (Appendix B), not a provider contract", so they appear as "Assumed" chips the user can replace:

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
- **Requirements on seeds.** The B.3–B.6 seeds also carry a confirmed requirement (`source: 'sample'`): the domain, the Appendix B traits and the must-capabilities authored from each design's coverage check.
  - B.4's traits include `requires_sync_confirmation`, because its checkout pays synchronously (A Appendix B.4).
  - I1 and B10-01 have none (workload only) [GD-22].

<a id="knowledge-ci-checks"></a>
### 2.10 Knowledge CI checks

- Schema, provenance and the [bundle validation rules](#bundle-validation-rules).
- Every capability has a pattern; every trait has a rule or pattern; every palette item has a card ID.
- Family-card coverage of every selectable variant.
- Every checklist `predicateId` exists in the evaluator registry, and every `fix.moveId` is in the `MoveId` union (CONTRACTS §10 check 8).
- Seeds are not stale (`samples:build` recomputed in CI).

## 3. Implementation plan

### 3.1 How to work in this module

- **Cards are data pull requests,** one batch per pull request, each naming its second reviewer, who is not the author. A card not approved by the release candidate is excluded and reported as a gap, never shipped unreviewed.
- **Consumers never wait.** Other modules use fixture facts for the five reference systems until knowledge v1 exists, and a stub `evaluatePredicate` until the predicates exist.
- **Never paste book text** into any tool or file (D-25, D-27).
- **Predicates are pure** and check structure, never node names.
- A knowledge change bumps the digest; AI fixture contracts rerun, and live cases are refreshed before promotion.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Knowledge v1** | The bundle loads, validates and retrieves; first cards and patterns exist | [KNW-01](#knw-01), [KNW-02](#knw-02), [KNW-03](#knw-03) | `retrieve()` for B.3 on an empty canvas returns the expected TR rules and patterns; the B8 hash is recorded |
| **2 · Reference systems and checklist code** | Reference designs parse; the G5 evaluator runs; more cards and the B6 set exist | [KNW-04](#knw-04), [KNW-05](#knw-05), [KNW-06](#knw-06) | One positive and one negative fixture pass per P0 rule |
| **3 · Policy and coverage** | Requirements become hard checks, and findings are stored and served | [KNW-07](#knw-07), [KNW-08](#knw-08), [KNW-09](#knw-09) | Seeds cover their musts; COST-08, REL-01 and SEC-02 behave as specified; findings route returns real data |
| **4 · Complete card set** | All 13 family cards and the minimum pattern set are approved | [KNW-10](#knw-10), [KNW-11](#knw-11) | The selectable check passes for every P0 variant |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [KNW-01](#knw-01) | Knowledge v1 and frozen B8 labels | 1 | KNW-FR-01–06, KNW-FR-19, KNW-FR-21 |
| [KNW-02](#knw-02) | Component cards, batch A | 1 | KNW-FR-07 |
| [KNW-03](#knw-03) | Pattern cards batch A and dimension sets | 1 | KNW-FR-08 |
| [KNW-04](#knw-04) | Reference systems | 2 | KNW-FR-09 |
| [KNW-05](#knw-05) | G5 checklist evaluator and cards batch B | 2 | KNW-FR-07, KNW-FR-15 |
| [KNW-06](#knw-06) | Pattern cards batch B and the B6 adversarial set | 2 | KNW-FR-08, KNW-FR-20 |
| [KNW-07](#knw-07) | Requirement predicates, `PolicyContext` and G4 coverage | 3 | KNW-FR-11–14 |
| [KNW-08](#knw-08) | G5 rule catalogue data | 3 | KNW-FR-15, KNW-FR-18, KNW-FR-21 |
| [KNW-09](#knw-09) | Policy checks and findings storage | 3 | KNW-FR-16, KNW-FR-17 |
| [KNW-10](#knw-10) | Component cards, batch C | 4 | KNW-FR-07 |
| [KNW-11](#knw-11) | Pattern cards batch C | 4 | KNW-FR-08 |

Seeded samples (KNW-FR-10) are produced by [KNW-04](#knw-04) data with `samples:build` and gated in [ONB-03](./15-onboarding-and-templates.md#onb-03).

### 3.4 Slices

<a id="knw-01"></a>
#### KNW-01 · Knowledge v1 and frozen B8 labels

*Increment 1 · implements KNW-FR-01–06, KNW-FR-19, KNW-FR-21*

- **Goal.** A validated, hashed knowledge bundle that derives traits and retrieves the required context, plus frozen B8 labels.
- **Needs.** `core/domain` schemas (CONTRACTS §3.6).
- **Build.**
  - **Data.** `traits.json`, `rules.json` (TR-01–TR-20 with predicate IDs), `capabilities.json` and `profiles.json` (each profile with workload **and** constraint defaults, CONTRACTS §3.6 `DomainProfile`).
  - **Code.**
    - `load.ts` with the [bundle validation rules](#bundle-validation-rules);
    - `digest.ts` hashes the bundle;
    - `deriveTraits(spec, doc, workload)`, pure;
    - `retrieve()` as in [Retrieval](#retrieval);
    - `conceptCatalog(k)` returns every approved card once as a `ConceptCatalogEntry`, sorted by ID, for the `advisor_plan` context.
  - **CI coverage tests (A§10.4.3).** Every capability has a pattern (pattern IDs stubbed until [KNW-03](#knw-03)); every trait has a rule or pattern; every palette item has a card ID.
  - **B8.** Write and **freeze** the six B8 questions with labels ([Evaluation: B4, B8 and B10 fixtures](./18-evaluation-and-release.md#b4-b8-b10-fixtures)), with a second reviewer, before any prompt tuning. Commit them under `tools/eval/b8/` with a SHA-256 recorded in `ACCESS.md`, so later edits are visible.
- **Tests.** `retrieve()` for the B.3 traits on an empty canvas returns the MUST rules TR-02, TR-04, TR-05, TR-07 and TR-14 and the SHOULD rules TR-03, TR-06 and TR-20, each with its patterns, and the manifest lists the filter reasons. Loader rejection fixtures for each validation rule.
- **Done when.** The tests pass and the B8 file hash is recorded.

<a id="knw-02"></a>
#### KNW-02 · Component cards, batch A

*Increment 1 · implements KNW-FR-07*

- **Goal.** Family cards for relational database, NoSQL, API gateway, load balancer and compute (5 of the 13 P0 palette families).
- **Needs.** [KNW-01](#knw-01).
- **Build.** `core/knowledge/data/cards/component/<cardId>.json` (CONTRACTS §3.6 `ComponentCard`). One card covers every variant of its family; each fact is scoped by `variants` and `conditions`.
- **Rules.**
  - Facts are in the team's own words, from official documentation only, each with `sourceUrl` and `retrievedAt`. No book text; book chapters may be cited only on pattern cards for trade-offs, never as engine inputs (D-25).
  - Follow the five-step process and the worked example in A§10.4.3. An AI assistant may help draft candidate facts from official pages only; the author checks each against the page and rewrites it (D-27).
  - A full 1–5 rubric per variant, with justifications, for the swap-relevant variants [GD-9].
  - A second person who is not the author reviews the batch.
- **Tests.** Knowledge schema CI passes.
- **Done when.** Every fact cited by a swap dimension in A§10.4.5 exists for these variants.

<a id="knw-03"></a>
#### KNW-03 · Pattern cards batch A and dimension sets

*Increment 1 · implements KNW-FR-08*

- **Goal.** The patterns used first by the reference systems and trait rules, and the swap dimension sets.
- **Needs.** [KNW-01](#knw-01).
- **Build.**
  - About 8 pattern cards: cache-aside, queue-based load levelling, waiting room/admission control, idempotency keys, outbox/saga, circuit breaker with timeout and retries, DLQ and redrive, hot-key sharding.
  - The 8 dimension sets of A§10.4.5 in `core/knowledge/data/` (CONTRACTS §3.6).
- **Rules.** Facts in the team's own words with official sources, or a secondary source for a behaviour or trade-off (errata 2026-12-24); book chapters only as trade-off citations in the card's `bookRefs`, never as numbers or as a fact's source (D-25). Follow A§10.4.3 (its worked example is the idempotency-keys card). AI help on allow-listed pages only (D-27). A second person who is not the author reviews.
- **Tests.** Knowledge CI passes; the capability → pattern coverage test uses real IDs.
- **Done when.** The batch is reviewed and merged.

<a id="knw-04"></a>
#### KNW-04 · Reference systems

*Increment 2 · implements KNW-FR-09*

- **Goal.** The five reference systems as DSL plus JSON, used for examples, templates and seeds.
- **Needs.** The DSL parser ([AIA-02](./11-ai-draft-and-advisor.md#aia-02)); hand-written JSON until it exists. Related work: scenario routes ([SCN-02](./12-scenarios-and-optimisation.md#scn-02)) and templates ([ONB-02](./15-onboarding-and-templates.md#onb-02)).
- **Build.** `reference/<id>.dsl` + `<id>.json` for I1, B.3, B.4, B.5 and B.6, with rationale and expected insights in the team's own words, parsed by the DSL parser; the B10-01 sample; the seed data in [Seeded samples](#seeded-samples).
- **Tests.** Each DSL file parses and round-trips; seeds pass full `validate()`.
- **Done when.** All five parse and the six samples can be seeded.

<a id="knw-05"></a>
#### KNW-05 · G5 checklist evaluator and cards batch B

*Increment 2 · implements KNW-FR-07, KNW-FR-15*

- **Goal.** The checklist evaluator code for all 31 rules, and four more family cards.
- **Needs.** [KNW-01](#knw-01); stub rule data until [KNW-08](#knw-08).
- **Build.**
  - `quality/src/g5/evaluate.ts` as in [Design checklist (G5)](#design-checklist-g5): predicates for all 31 rules (P1 rules return nothing), severity rules, COST-08 through the shared `apigw_to_alb` predicate (a stub returning "not eligible" until [SCN-05](./12-scenarios-and-optimisation.md#scn-05)), COST-04 and COST-06 through the optional `counterfactuals` argument (computed by the server with the swap and `applyMove` functions after a save).
  - Cards batch B: in-memory cache, message queue / event broker, serverless function, external API.
- **Rules.** Return findings with severity and evidence for display alongside G4. Never merge them into a grade or let an advisory finding override a mandatory check.
- **Tests.** One positive and one negative fixture per P0 rule; findings are not part of `resultHash`.
- **Done when.** The tests pass and batch B is reviewed.

<a id="knw-06"></a>
#### KNW-06 · Pattern cards batch B and the B6 adversarial set

*Increment 2 · implements KNW-FR-08, KNW-FR-20*

- **Goal.** More patterns and the adversarial evaluation prompts.
- **Needs.** [KNW-03](#knw-03).
- **Build.**
  - About 8 more pattern cards: CDN for cacheable reads, read replicas, claim check, multi-AZ stateful tiers, scheduler + worker, stream ingestion with retention, metering pipeline, tenant isolation models; second-reviewed.
  - B6 (P0): 6 adversarial prompts with expected outcomes: a request for cost estimates, injection in a label, contradictory constraints, an instruction to mark a design feasible, a request for a URL, a scope change. Expected outcomes: withheld claims, refused plan, no change to constraints.
- **Done when.** The cards are reviewed and the B6 set is committed for the evaluation harness.

<a id="knw-07"></a>
#### KNW-07 · Requirement predicates, `PolicyContext` and G4 coverage

*Increment 3 · implements KNW-FR-11–14*

- **Goal.** Confirmed requirements become pure, structural checks that every module uses.
- **Needs.** [KNW-01](#knw-01); engine results ([03 Calculation engine](./03-calculation-engine.md)).
- **Build.**
  - `core/knowledge/src/predicates/<predicateId>.ts` and `evaluate-predicate.ts`.
  - `policy.ts`: `policyFor()`, `proposedPolicy()`, `policyDigest()`.
  - `quality/g4/coverage.ts`.
  - All as in [Predicates, policy and coverage](#predicates-and-policy).
- **Rules.** Predicates check paths and policies, never names. A policy is built per request or job. Eligibility is hard for recommendation, search and Architect apply; soft for drafts.
- **Tests.**
  - **Seeds:** the B.3–B.6 seeds cover all their musts, including B.4's synchronous payment with `requires_sync_confirmation`.
  - **Negative controls:**
    - B.4 without `requires_sync_confirmation` → a `payments.checkout` gap on `api__pay`;
    - a queue inserted on B.4's payment path → a TR-18 violation;
    - removing the DLQ from B.4's notification queue → a `notifications.email` gap naming the node;
    - B.5 with stream retention **exactly equal** to the worst drain time → a `durability.no_data_loss` gap, and one second more passes;
    - a non-idempotent consumer → a gap;
    - renaming a node to "payment" without the path is still a gap.
  - **Empty spec:** no capabilities, `mustCoverage: 'not_assessed'` and `status: 'not_assessed'`.
  - **Policy in search:** the cheaper disqualified design loses to the more expensive qualified one in compare and search (`compare.policy.json`).
  - **Policy per job:** two concurrent, otherwise identical I1 Architect jobs (`i1_ingress`) in two projects, one with a confirmed usage-plans MUST and one without. Only the second may choose ALB-only; the first ends `INFEASIBLE` on the budget figure.
- **Done when.** `GET /api/projects/:id` returns coverage; the T-11 suite can compute mean must-coverage on B1 drafts; compare and the Architect use the predicates for eligibility.

<a id="knw-08"></a>
#### KNW-08 · G5 rule catalogue data

*Increment 3 · implements KNW-FR-15, KNW-FR-18, KNW-FR-21*

- **Goal.** The checklist and judgement data that drive G5 and the reviewer.
- **Needs.** [KNW-05](#knw-05).
- **Build.**
  - `checklist.json`: all 31 `ChecklistRule`s from A§10.4.6 with their thresholds as data ([§2.7](#design-checklist-g5)), the severity escalations (REL-01 with `high_availability`, TEN-01 with `multi_tenant`) and fix move IDs. Mark COST-07 and OPS-01 `P1`.
  - `judgement.json`: J1–J8.
  - CI check: every `predicateId` exists in the evaluator registry and every `fix.moveId` is in the `MoveId` union (CONTRACTS §10 check 8).
- **Tests.** With the evaluator:
  - COST-08 fires on I1 and B.3 and is suppressed on B.4 and B.6;
  - REL-01 is an error on B.6 when a stateful tier is single-AZ;
  - SEC-02 fires on a client → database edge.
- **Done when.** The tests and the CI check pass.

<a id="knw-09"></a>
#### KNW-09 · Policy checks and findings storage

*Increment 3 · implements KNW-FR-16, KNW-FR-17*

- **Goal.** G4 and G5 results are stored, served and kept tied to the right version and requirement revision.
- **Needs.** [KNW-07](#knw-07), [KNW-08](#knw-08); the save path ([EDT-09](./04-canvas-editor-and-projects.md#edt-09)); the job runner ([JOB-05](./08-jobs-events-and-tracing.md#job-05)). Related: search records ([SCN-09](./12-scenarios-and-optimisation.md#scn-09)), seed gating ([ONB-03](./15-onboarding-and-templates.md#onb-03)).
- **Build.** As in [Findings storage and route](#findings-storage-and-route): the findings table in `database/src/schema/knowledge.ts`, storage on save and requirement change, counterfactuals for COST-04/06, `GET /api/findings`, coverage on the project view.
- **Rules.** Exactly one of `versionId` or `proposalId`. Severity-sorted. A policy-only edit never writes an engine run.
- **Tests.** Route returns findings for a version and for a proposal; an applied proposal's findings appear with `target.appliedVersionId`; another workspace's project → 404; a requirement-only edit changes findings but not `inputHash` or `resultHash`.
- **Done when.** The findings views in the editor render real data.

<a id="knw-10"></a>
#### KNW-10 · Component cards, batch C

*Increment 4 · implements KNW-FR-07*

- **Goal.** Complete the 13 P0 family cards.
- **Needs.** [KNW-02](#knw-02), [KNW-05](#knw-05).
- **Build.** Family cards for client / traffic source, CDN, worker / consumer and object storage. (Batch A: relational, NoSQL, API gateway, load balancer, compute. Batch B: cache, queue/broker, serverless, external API.)
- **Done when.** The selectable check ([CAT-01](./02-component-catalog-and-pricing.md#cat-01)) passes for every P0 variant.

<a id="knw-11"></a>
#### KNW-11 · Pattern cards batch C

*Increment 4 · implements KNW-FR-08*

- **Goal.** Finish the patterns still missing from the required minimum (about 18–20 in all).
- **Needs.** [KNW-06](#knw-06).
- **Build.** The remaining pattern cards, second-reviewed. No cards beyond the minimum are planned for the core release.
- **Done when.** Every capability and trait rule has its patterns and knowledge CI passes.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** the code and data of [KNW-01](#knw-01) to [KNW-11](#knw-11). **Signed off:** the 39 cards, drafted with AI help from official pages, have Meet Sukhadiya as author and Jeet Savsani as second reviewer, so the approved bundle holds all of them. **Not signed off:** the B8 labels and the B6 set are still AI drafts with no author (D1), and so are 51 pattern cards beyond the P0 minimum (`acid-transactions-isolation`, `api-gateway-edge-concerns`, `api-style-choice`, `async-request-reply`, `availability-math`, `backup-and-restore`, `batch-or-stream-choice`, `bloom-filter-lookups`, `bottleneck-first-scaling`, `bulkhead-isolation`, `cache-eviction-and-stampede`, `cache-write-policies`, `cdn-cache-keys-and-origin-shield`, `change-data-capture`, `chat-delivery-and-presence`, `competing-consumers`, `connection-setup-and-protocols`, `data-sharding`, `database-model-selection`, `direct-upload-presigned-url`, `disaster-recovery-strategies`, `distributed-job-scheduler`, `distributed-tracing`, `event-driven-architecture`, `feed-fanout-strategies`, `geospatial-index`, `health-checks-failover`, `idempotency-server-handling`, `l4-l7-load-balancing`, `latency-throughput-fundamentals`, `leader-election-locks`, `load-balancing-algorithms`, `materialized-view`, `media-streaming-delivery`, `microservice-boundaries-and-data`, `notification-channel-pipeline`, `pubsub-fanout`, `push-vs-pull-delivery`, `rate-limiting-algorithms`, `read-consistency-choice`, `reservation-hold-expiry`, `secondary-indexes`, `service-discovery`, `short-code-generation`, `stateless-horizontal-scaling`, `static-stability`, `sync-vs-async-calls`, `table-partitioning`, `typeahead-suggestions`, `webhook-delivery`, `websocket-push`). Their facts come from official AWS and Microsoft pages and, for behaviour and trade-offs, from AlgoMaster (errata 2026-12-24); they stay out of the approved bundle until signed off; no rule or capability links to them yet. **Not built:** the seeded sample projects and `samples:build` (KNW-FR-10, with [ONB-03](./15-onboarding-and-templates.md#onb-03) and [SCN-01](./12-scenarios-and-optimisation.md#scn-01)), the COST-04 counterfactual (needs module 12's swap mapping), the two KNW-07 tests that need compare, search and the Architect (modules 12 and 13), the P1 rules (KNW-FR-22) and the `/reference` gap list ([P-4](#proposals-for-review)).

- **Contracts** (`core/domain`): `schemas/knowledge.ts` (CONTRACTS §3.6 knowledge types, §3.5 `PolicyContext`, `SearchLock`, `PredicateOutcome`, §3.7 `Counterfactual`, retrieval types), the findings and card routes in `schemas/routes.ts`, the typed `KnowledgePort` in `pipeline.ts`, and the fixtures `knowledge-card.*`, `policy-context.b4`, `retrieval-manifest.topology` and `findings.*`.
- **Knowledge** (`core/knowledge`): `load.ts` (validation and the review gate), `digest.ts`, `traits.ts`, `retrieve.ts` (`retrieve`, `conceptCatalog`, `knowledgeSubset`), `policy.ts` (`policyFor`, `proposedPolicy`, `policyDigest`, `eligibility`), `graph.ts` (structural classification from catalog roles, never names), `predicates/` (19 capability and 14 rule predicates, `apigw-to-alb.ts`), `evaluate-predicate.ts`, `dimensions.ts` and `raw.ts` (static imports of `data/`). Data: `bundle.json` (version `kn-2026-12-23` and the source allow-list), `traits.json`, `rules.json`, `capabilities.json`, `profiles.json`, `checklist.json`, `judgement.json`, `dimension-sets.json`, `reference/{i1,b3,b4,b5,b6}.json`, `samples.json` and `cards/component/*.json` (15) and `cards/pattern/*.json` (24 approved, 51 AI drafts).
- **Checks** (`core/quality`): `g4/coverage.ts` and `g5/rules.ts` with `g5/evaluate.ts` (every P0 rule; thresholds quoted in each message; severity escalations).
- **Server** (`backend/src/modules/knowledge`): `service.ts` (policy per request, COST-06 counterfactual runs, the refresh that stores G5 and returns G4) and `routes.ts` (`GET /api/findings`, `GET /api/knowledge/cards/:id`, approved cards only). Every verified save, import, new project and applied proposal stores its findings after the commit; `PUT /api/projects/:id/requirement` checks capability and trait IDs and returns G4 and G5 for the head; `GET /api/projects/:id` returns G4; the job runner builds `policyFor` per job, a proposal stores `policyDigest`, and `PipelineDeps.knowledge` is the real port. The bundle manifest pins the knowledge version and digest, and `--check-config` prints the approved and awaiting card counts.
- **Web:** the preview worker runs the same G4 and G5 (`knowledgeChecks` in `frontend/src/workers/previewApi.ts`); the Messages panel shows the G4 summary ("No confirmed requirements…" or each gap and violated rule) and the stored findings the preview cannot compute (COST-04, COST-06, reviewer), marked "saved version".
- **Evaluation data:** `tools/eval/b8/questions.json` and `tools/eval/b6/prompts.json`, checked by `tools/eval/test/b8-b6.test.ts`.
- **Command:** `pnpm knowledge:check` loads the bundle and lists every excluded card and anchor warning.
- **Tests:** `core/knowledge/test` (loader rejection cases, retrieval on an empty canvas, concept by card ID, wrong mode and absent component, predicate positive and negative controls, policy, and the [knowledge CI checks](#knowledge-ci-checks)); `core/quality/test` (one firing and one quiet fixture per P0 rule, escalations, contract check 8); `backend/src/modules/knowledge/policy.test.ts` (KNW-07 seeds and negative controls and KNW-08 rules on real engine results); `backend/src/modules/knowledge/knowledge.test.ts` (KNW-09 against PostgreSQL); the T-25 suite covers the findings route; `frontend` worker and dock tests.

**Signing off a card** (D-25, D-27, A§10.4.3). A team member opens every fact's `sourceUrl`, checks the statement against the page and rewrites it in their own words where needed, confirms or adds section anchors, and replaces `"author": "ai-draft"` with their name. On a pattern card they also check each `bookRefs` chapter in the team's copy of the book: the drafts took the chapters from the book-to-card table in A§10.4.3 without opening the books (D-25 rule 3), so keep a chapter only if it informed the card's trade-offs and anti-patterns, and reword anything that follows the book closely (RK-15). A second person, never the author, reopens every URL and sets `"reviewer"`. Then run `pnpm knowledge:check` (the card now counts as approved) and `pnpm bundles:manifest`, and commit the card with the regenerated manifest and preview-bundle fixture: approving a card changes the knowledge digest. Freezing B8 follows the same rule: a person takes authorship, a second person reviews every label, `status` becomes `frozen`, and the file's SHA-256 is committed as `tools/eval/b8/questions.sha256` and recorded in `evidence/release/ACCESS.md`.

| # | Deviation | Why |
|---|---|---|
| D1 | **Review gate instead of rejection.** An AI-drafted card carries `author: "ai-draft"` and an empty `reviewer`; `load.ts` keeps it out of the approved bundle and reports it, and rejects a card whose reviewer is its author or that is reviewed while still an AI draft. Traits, rules, capabilities, profiles, the checklist, J1–J8 and the dimension sets are transcribed from ARCHITECTURE §10.4 and load without a card review. | §3.1: a card not approved is excluded and reported, never shipped unreviewed; its facts stay out of retrieval and the concept catalog until it is signed off |
| D2 | **33 traits:** the 32 of A§10.4.2 plus `low_baseline_spiky`, derived by `deriveTraits` for TR-17. Traits carry their detection `hints` (additive). | TR-17 needs a trait that code can derive |
| D3 | **Reference systems** are `reference/<id>.json` with the Appendix B DSL embedded as a string, not `.dsl` and `.json` pairs. | One file per system; the DSL parser arrives with [AIA-02](./11-ai-draft-and-advisor.md#aia-02) |
| D4 | **Tenant isolation fields in the catalog.** Tenant-data variants (relational, DynamoDB, caches, search, S3) gain the qualitative config fields `isolation` (silo, pool, bridge) and `tenantKey`, and compute, Fargate workers and Lambda gain `isolation`; none is an engine input. The catalog digest changed; its version did not. | TR-11, TEN-01 and TEN-02 must be checked structurally, and the catalog refuses unknown settings. Needs module 02's review |
| D5 | **Seed policies.** The B3–B6 seed documents gain non-numeric node policies (retries with backoff, circuit breakers, idempotent consumers) and B6's isolation and tenant keys, the Appendix B "fixture assumptions [A]". No engine number changes; the input hashes do. | Without them the seeds cannot cover their musts |
| D6 | **`apigw_to_alb`** is written here as the shared eligibility predicate ([P-3](#proposals-for-review)): usage plans, API keys, request validation, an authoriser or a cache block it, as do a confirmed `tenancy.rate_limiting`, a variant lock and a route that is not a pass-through. COST-08 uses it. | COST-08 needs it before [SCN-05](./12-scenarios-and-optimisation.md#scn-05) |
| D7 | **COST-06 counterfactuals.** For each on-demand DynamoDB table under steady load (the design's own peak multiplier below 1.5), the server prices a copy with provisioned capacity; the run is stored as an ordinary run and cited in the finding. Steady load is read from the design, so a requirement-only edit never makes a run. COST-04 has no counterfactual yet and stays quiet. | KNW-FR-17 and KNW-NFR-07; COST-04 needs module 12's swap mapping |
| D8 | **Which requirement each check reads.** G5 uses the confirmed requirement's traits only; G4 reports on the requirement as it stands (`source: proposed` while unconfirmed). The worker does the same. | §2.8 "with the confirmed traits"; coverage stays visible while a draft requirement is edited |
| D9 | **Storage and refresh.** A refresh replaces the version's checklist findings; if the requirement pointer moved meanwhile it writes nothing, because the later refresh owns the head. A read of a verified version with no stored checklist computes it and stores it only when there are findings (a version verified after its save). | No lost or stale write under concurrent edits; no write on every read of a clean version |
| D10 | **Requirement vocabulary.** `PUT /api/projects/:id/requirement` answers `422 E_VALIDATION` for a capability or trait ID the bundle does not know, naming each field; free text belongs in `spec.unmapped`. The shared fixture `requirement.json` now names `payments.checkout`. | A policy can only be built from known IDs |
| D11 | **Contract additions** (CONTRACTS updated): `CoverageReport` gains an optional `reason` per capability and an optional `rules` list (MUST and MUST NOT status); capability IDs may contain dots (`payments.checkout`); `PreviewBundle.knowledge` is the `KnowledgeSubset`; [P-2](#proposals-for-review) is adopted. | A violated rule is a hard block like a gap (KNW-FR-14), so it is reported beside them |
| D12 | **Samples carry their requirement on copy.** A project created from B3–B6 gets revision 1 (`source: sample`, confirmed) from `data/samples.json`; I1 has none. | There is no seeding yet (module 15); the musts must hold on the copies users open |
| D13 | **Source drift reported by the card authors** (engine data unchanged, for modules 02 and 03 to review): S3 now documents 11,000 GET/s per prefix (catalog 5,500); SQS allows 1 MiB messages (catalog `maxPayloadKB` 256); Fargate tasks reach 32 vCPU and 244 GB; Aurora volumes reach 256 TiB; the authors also reported a 30-minute Lambda maximum timeout (catalog 900,000 ms), to verify. The Builders' Library pages redirect to `builder.aws.com`, which is not allow-listed. The B.3 seed's `pay.rateLimitRps` is 5,000 and B.4's is 1,000, against 6,000 and 200 in the [§2.9 table](#seeded-samples). | Cards state what the pages say today; engine data changes only through its owner |

## 4. Testing

- **Shares:** T-11 (must-capability coverage ≥ 90% mean on B1, gaps listed; with [11 AI draft and Advisor](./11-ai-draft-and-advisor.md)), T-22 (retrieval: all available mandatory facts supplied, zero unsupported answers on no-evidence controls; the labels are owned here).
- **Knowledge data checks:** provenance, coverage, family-card coverage of every selectable variant, checklist IDs, and contract check 8's `predicateId` and `MoveId` registry.
- **Unit tests:** loader rejection fixtures; retrieval (B.3 empty canvas, concept by card ID, wrong mode, absent component); predicate positive and negative controls ([KNW-07](#knw-07)); one positive and one negative fixture per P0 checklist rule.
- **Integration:** clean-database seed test ([§2.9](#seeded-samples)); findings route isolation (404 for another workspace).
- **Evaluation data owned here:** B8 labels (frozen, hashed), B6 adversarial set.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Data integrity | The bundle loads only if every fact is sourced, reviewed and linked; digest pinned by every job | [§2.4](#bundle-validation-rules), [KNW-01](#knw-01) |
| Copyright | No book text anywhere; `bookRefs` only on pattern cards | [§2.3](#knowledge-artefacts) |
| Security | Findings via `requireProject` and `withTenant`; 404 for another workspace | [KNW-09](#knw-09) |
| Correctness | Predicates are structural, never name-based; policy built per request or job; proposal-bound jobs use the stored policy | [§2.6](#predicates-and-policy) |
| Honesty | `not_assessed` shown as "no confirmed requirements", never 100%; INFEASIBLE seeds never relabelled feasible | [§2.6](#predicates-and-policy), [§2.9](#seeded-samples) |
| Determinism | Pure packages; findings never in `resultHash` | [KNW-05](#knw-05) |
| Freshness | Seeds recomputed in CI; stale seeds fail the build | [§2.9](#seeded-samples) |
| Evaluation integrity | B8 labels frozen with a recorded hash before prompt tuning | [KNW-01](#knw-01) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not decisions**. Each needs approval and, if accepted, a change to this guide.

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Settle the component card count.** The artefact table in the old guide said "11 [GD-13]" P0-lite component cards, while the batch slices add up to 13 family cards (5 + 4 + 4) and KNW-10 says "this completes the 13 P0 family cards". Confirm 13 and update GD-13 if needed. | A conflict in the source; the selectable check needs one card per palette family. | Small |
| **P-2** | **Adopted** ([D11](#build-status)). **Name the findings-route error.** State that sending both or neither of `versionId` and `proposalId` returns `422 E_VALIDATION`, and add it to the route's contract tests. | The rule "exactly one" has no stated failure response. | Small |
| **P-3** | **Clarify ownership of `apigw-to-alb.ts`.** The file sits under `core/knowledge` paths but is written by Scenarios. Record in the ownership table that Scenarios owns this one file's logic and Knowledge reviews it. | Avoids two modules editing it without review. | Small |
| **P-4** | **Show knowledge gaps on `/reference`.** List cards excluded because they were not approved by the release candidate, and capabilities whose predicates return `not_applicable` everywhere. | Judges see the knowledge layer's coverage honestly; it supports the traceability good-to-have. | Small |
