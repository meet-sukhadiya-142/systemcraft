# 02 · Component catalog and pricing (CAT)

> **In one line:** the spec sheet and price list of every component. For each component it records the sizes (tiers) it comes in, how many requests per second each size can handle, its base latency, its price with the official source link, and which components may connect to which. It is **data plus one pricing calculator**, frozen per release, so the same diagram always costs the same.
>
> Area: Modelling · Release: Core · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

Every number the engine produces starts from a capacity, a latency or a price. This module supplies those inputs, each with a source a judge can follow, and the single calculator that turns a quantity and a price into exact money. It serves the brief's engine pillar (engine accuracy is 30% of the score) and its demand for cost "with official pricing links". Developers of the engine, scenarios, knowledge, results and editor modules consume it; judges see it through the reference pages and the reference price chart.

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| Component families, variants and tiers (13 P0, 11 P0-lite) | Formulas that use the data ([03 Calculation engine](./03-calculation-engine.md)) |
| Capacity and latency registries with sources | Knowledge cards' policy rules and retrieval ([10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md)); this module writes only the P0-lite component cards ([CAT-04](#cat-04)) |
| The frozen price snapshot and its build tool | The palette, inspector and canvas UI ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)) |
| `PricingProvider`: all money arithmetic | Drawing results and the `/reference` page UI ([05 Results and explanations](./05-results-and-explanations.md)) |
| Edge rules and the single edge-rule resolver | Golden expected values and T-06 reconciliation ([18 Evaluation and release](./18-evaluation-and-release.md)) |
| Catalog routes, preview bundle route, generated reference pages and the reference price chart | Bundle digest check at startup ([01 Platform and operations](./01-platform-and-operations.md)) |
| `pnpm data:check` (T-04, T-05, selectable check) | |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| CAT-FR-01 | Load and validate every catalog file through one pure loader, `loadBundles(raw)`, returning bundles or a list of issues, with a SHA-256 digest per bundle over canonical JSON | Must | CONTRACTS §3.2 |
| CAT-FR-02 | Mark a variant **selectable** only when the CONTRACTS §3.2 completeness rule holds, and hide the rest from the palette | Must | CONTRACTS §3.2 |
| CAT-FR-03 | Price one palette row per variant with billable meters (`PalettePrice`): tiered variants at the default tier and deployment, usage-priced variants with `tier: null` | Must | CONTRACTS §5.3 |
| CAT-FR-04 | Provide one `PricingProvider` (`price`, `walkTiers`, `extendLine`) that is the only price arithmetic in the system, returning exact integer micro-USD with round-half-even | Must | ARCHITECTURE §8.9, D-24 |
| CAT-FR-05 | Return `E_PRICE_MISSING` for a missing price and never return zero or an estimate | Must | ARCHITECTURE §8.9 |
| CAT-FR-06 | Provide one first-match edge-rule resolver, `resolveEdgeRule`, shared by validation rule V3, the canvas and the DSL parser | Must | CONTRACTS §3.2, COMPONENT-TAXONOMY §3 |
| CAT-FR-07 | Ship the 13 P0 variants (stubs first, labelled `fixture: true`) with chart tiers, capacity and latency | Must | ARCHITECTURE §5.8, §5.15 |
| CAT-FR-08 | Build a dated, hashed price snapshot with the organisers' chart as the first source and official AWS prices only for gaps | Must | ARCHITECTURE §5.15, §8.9; Brief |
| CAT-FR-09 | Record for every price entry its origin, source URL, retrieval date, region, unit and pricing model (T-04) | Must | ARCHITECTURE §2.9 |
| CAT-FR-10 | Record for every capacity and latency figure a source type and a URL or rationale (T-05) | Must | ARCHITECTURE §2.9, §5.11–§5.12 |
| CAT-FR-11 | Serve the catalog, capacity, latency, pricing, reference and preview-bundle routes | Must | CONTRACTS §5.3 |
| CAT-FR-12 | Generate the reference pages and the **reference price chart** for the submission | Must | ARCHITECTURE §5.15, §15.3 |
| CAT-FR-13 | Run `pnpm data:check` in CI, blocking a merge on a T-04, T-05 or selectable-check failure | Must | ARCHITECTURE §13.1 |
| CAT-FR-14 | Ship the 11 P0-lite variants and their cards so the sample systems load with every node known | Should | ARCHITECTURE §5.9 |
| CAT-FR-15 | Let a user add a custom component (see [proposal P-1](#proposals-for-review)) | Later | Proposal |

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| CAT-NFR-01 | Determinism | The loader and `PricingProvider` are pure: no I/O, clock or randomness; the caller reads the files. `extendLine` gives identical results in every JavaScript engine |
| CAT-NFR-02 | Exactness | Money is `bigint` micro-USD; conversion to `number` only after checking `≤ Number.MAX_SAFE_INTEGER`, else `E_NUMERIC_RANGE` |
| CAT-NFR-03 | Repeatability | One snapshot per release, with its digest in the bundle manifest; a change is a new snapshot with a new ID and digest |
| CAT-NFR-04 | Traceability | 100% of price entries pass T-04; 100% of capacity figures pass T-05 |
| CAT-NFR-05 | Data safety | A partial snapshot is never written; the build stops on the first unreadable row or failed download |
| CAT-NFR-06 | Caching | Catalog, pricing and reference routes return `ETag` = the bundle digest and honour `If-None-Match` (CONTRACTS conventions) |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| Price snapshot ID | Data file (`core/catalog/data/pricing/<snapshotId>.json`, named in the bundle manifest) | `org-chart-2026-12-18` | Must exist and match its digest | Which prices every cost line uses |
| Organiser chart transcription | Data file (`organiser-chart-2026-12-18.tsv`) | As received | Exact copy, second-person checked | First price source |
| Price-ID mapping | Data file (`data/price-map.json`) | I1's entries | Every P0 meter and deployment price ID | Maps each `priceId` to a chart row or an AWS reference SKU |
| AWS offer pins | Data file (`tools/pricing-snapshot/pins.json`) | AmazonVPC, AWSDataTransfer, AmazonApiGateway pinned | Pinned offers stay fixed; others use the run-date version, recorded | Keeps golden numbers stable |
| AWS Price List source | Tool constant | The official AWS Price List bulk offer index (see [CAT-02](#cat-02)) | us-east-1 only | Where reference gap prices come from |
| Delivery list | Data file (`data/delivery.json`) | Entries marked delivered | Every P0 and P0-lite entry after [CAT-04](#cat-04) | Which entries `pnpm data:check` must validate |
| Hours per month | Code constant | 730 | Fixed (ARCHITECTURE §8.9) | Only `resourceMonth` divides hours by it |
| Assumption values | Data file (`data/assumptions.json`) | ARCHITECTURE §8.13 | Per entry, labelled `[A]` | Engine assumptions such as hit ratios and padding |

### 1.6 Acceptance criteria

1. 2,628,000,000 HTTP requests price at exactly $2,395.20 (300 M × $1.00/M + 2,328 M × $0.90/M). Proves CAT-FR-04.
2. 4,010.009765625 GB × $0.09 = 360,900,879 micro-USD. Proves CAT-FR-04.
3. Chart lines are price × quantity: 4 × `compute.medium` = 288,320,000; 100 GB `sql.storage` = 12,000,000; 2,628 million requests on `chart.apigw` = 2,395,200,000. Proves CAT-FR-04, CAT-FR-08.
4. `chart.scheduler` at 14,000,000 runs = 0, at 14,000,001 = 1 micro-USD; `chart.auth` at 10,001 users = 20,000. Proves CAT-FR-04, CAT-FR-08.
5. `price()` on an unknown ID returns `E_PRICE_MISSING`, never 0. Proves CAT-FR-05.
6. The canvas, V3 and the DSL parser return the same verdict on one shared (source, target, mode) fixture table. Proves CAT-FR-06.
7. The 13 P0 stubs load through `/api/catalog`, labelled as fixtures. Proves CAT-FR-01, CAT-FR-07, CAT-FR-11.
8. `price("chart.apigw")` returns both tiers with origin `organiser_chart`, the chart IDs and the URL; `price("aws.vpc.publicIPv4")` returns its SKU and offer. Proves CAT-FR-08, CAT-FR-09.
9. T-04 and T-05 are green in CI through `pnpm data:check`. Proves CAT-FR-09, CAT-FR-10, CAT-FR-13.
10. Sample systems B.4 and B.6 load with every node known to the catalog. Proves CAT-FR-14.

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [01 Platform and operations](./01-platform-and-operations.md) | `@systemcraft/domain` schemas, `canonicalJson()`, server kernel, startup digest check | CONTRACTS §3.2 | — (frozen in `contracts-v1`) |
| Uses | [03 Calculation engine](./03-calculation-engine.md) | The price IDs its meters need (`price-map.json`) | CONTRACTS §3.2 | Map only I1's entries from ARCHITECTURE §8.12.1: six chart rows and two reference lines |
| Used by | [03 Calculation engine](./03-calculation-engine.md) | `Bundles`, `PricingProvider`, `resolveEdgeRule` | CONTRACTS §3.2, §8 | The labelled stub catalog |
| Used by | [12 Scenarios and optimisation](./12-scenarios-and-optimisation.md) | `PricingProvider`, swap matrix, moves | CONTRACTS §3.2 | The labelled stub catalog |
| Used by | [10 Knowledge and policy checks](./10-knowledge-and-policy-checks.md) | Families and variants for cards | CONTRACTS §3.2 | The labelled stub catalog |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | `GET /api/preview-bundle`, `/api/reference` | CONTRACTS §5.3 | `core/domain/fixtures/api/preview-bundle.json` |
| Used by | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | `GET /api/catalog` (palette prices, `selectable`), edge rules | CONTRACTS §5.3 | `core/domain/fixtures/api/catalog.json` |
| Used by | [18 Evaluation and release](./18-evaluation-and-release.md) | Snapshot entries (T-04, T-06), the data runner | CONTRACTS §3.2 | — |

## 2. Design

The design authority is [ARCHITECTURE](../../ARCHITECTURE.md) §5 (taxonomy, registries, swap matrix, §5.15 organiser price chart) and §8.9; CONTRACTS §3.2 and §5.3; [COMPONENT-TAXONOMY](../COMPONENT-TAXONOMY.md).

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| Family / variant / tier | A component type (load balancer), a concrete product (ALB), and a size of it (`lb.medium`) |
| P0 / P0-lite | The 13 fully modelled components / the 11 simpler ones the sample systems need |
| Capacity registry | Requests per second each tier can serve, with its source |
| Latency registry | Each tier's fixed latency (`lfMs`) and service time, so an idle node shows exactly the chart latency |
| Organiser chart | The organisers' "Base prices for teams" table: the **first** price source |
| AWS reference | An official AWS price used **only** for items missing from the chart (for example public IPv4, data transfer out) |
| Price snapshot | A dated, hashed file of every price used, so results are repeatable |
| `PricingProvider` | The one place that turns a quantity and a price into exact micro-dollars |
| Basis (`UnitBasis`) | How a quantity maps onto a price unit: `resourceMonth`, `resourceHour`, `perCount` with a size |
| Edge rule | Which component may connect to which, and whether the call is sync or async |
| Selectable | A variant the palette lets you drag: its data is complete and priced |
| Fixture entry | A stub entry labelled `fixture: true`, served labelled and draggable before real data lands |
| Micro-USD | Money as an integer number of millionths of a dollar, so sums are exact |
| SKU | Stock-keeping unit: one priced product line in the AWS Price List |

### 2.2 What this module provides

| What | Contract | Used by |
|---|---|---|
| `loadBundles(raw)`, `Bundles`, `PricingProvider`, `resolveEdgeRule` | CONTRACTS §3.2, §8 | Engine, Scenarios, Knowledge, Results (worker), Editor (canvas connect) |
| `GET /api/catalog`, `/api/catalog/capacity`, `/api/catalog/latency`, `/api/pricing/:snapshotId`, `/api/reference`, `/api/preview-bundle` | CONTRACTS §5.3 | Editor (palette, inspector), Results (worker, reference page) |
| Price snapshot entries with origin, URL, date, region, unit and pricing model | CONTRACTS §3.2 | Engine (cost), Evaluation (T-04, T-06) |
| Generated reference pages, including the reference price chart | `tools/docs-gen` | Results (`/reference`), the submission |

### 2.3 Pricing arithmetic

- **`price(priceId)`** returns the entry or `PriceIssue { code: 'E_PRICE_MISSING', item: priceId }`. It never returns zero for a missing rate.
- **`extendLine(quantity, unitPriceUsd)`:**
  1. parse `unitPriceUsd` (a decimal string) into a `bigint` with scale k;
  2. convert `quantity` to its ECMAScript shortest round-trip decimal string (identical in every JavaScript engine) and parse it into a `bigint` with scale s;
  3. multiply;
  4. rescale to micro-USD with round-half-even using `bigint` division;
  5. return `bigint`; convert to `number` only after checking `≤ Number.MAX_SAFE_INTEGER`, else `E_NUMERIC_RANGE`.
- **`walkTiers(q, tiers)`:** sort tiers by `from`; for each tier take `min(remaining, nextFrom − from)` units at that tier's rate; sum the extended lines.
- **Units** follow the entry's `basis`; only `resourceMonth` divides hours by 730.
- **Edge cases:** quantity 0 → 0 micro-USD; negative quantity → `E_NUMERIC_RANGE`; a tier list starting above 0 → units below the first `from` are a missing price (`E_PRICE_MISSING`), never free.

### 2.4 Selectable rule and palette prices

A variant is selectable only when all of these hold (CONTRACTS §3.2): a default tier; capacity; latency with `retrievedAt`; every meter priced in the snapshot or excluded; deployments for stateful variants; a covering family card. The "positive fixture graph" condition is checked in CI by `pnpm data:check`, not at load time.

Palette prices (`PalettePrice`, CONTRACTS §5.3): one row per variant with billable meters. A tiered variant is priced at its default tier and deployment, or `null` with `missingPriceIds`. A usage-priced variant has `tier: null`, `monthlyMicroUsd: null` and `basis: "usage-priced: …"`.

The stubs are labelled fixture data: each carries `fixture: true`, so `/api/catalog` serves it labelled and the palette may drag it (CONTRACTS §3.2 "Fixture entries"). The derived `selectable` flag first applies to entries marked delivered, then to every entry once the family cards are complete.

### 2.5 Price map entries

For every `priceId` the P0 meters and deployments use, `data/price-map.json` gives one of:

- `{ origin: 'organiser_chart', chartIds, unit, sourceUrl }`: the default for every meter with a chart row. Its `basis` comes from the fixed chart-unit table in ARCHITECTURE §8.9.
- For gaps only: `{ origin: 'aws_reference', offerCode, filters: { productFamily, usagetype, operation, … }, unit, basis: UnitBasis, sourceUrl, gap }`. For example `{ kind: 'perCount', size: 10000 }` for CloudFront HTTPS requests.

I1's two reference lines (public IPv4, egress) are mapped exactly as in ARCHITECTURE §8.12.1.

### 2.6 Chart-unit basis table

Set from the chart's printed unit by the fixed table in ARCHITECTURE §8.9:

- only "-month" units are `resourceMonth`;
- `instance-hour`, `vCPU-hour`, `DPU-hour` and `RPU-hour` are `resourceHour`;
- per-count units divide by their count size (10⁶, 1,000 or 1).

Special chart entries:

- `chart.apigw` has two tiers from `apigw.tier1` and `apigw.tier2` (`from` 0 and 300, in millions of requests).
- The two printed free allowances become a zero-priced first tier: `chart.scheduler` `[{ from: 0, unitPriceUsd: "0" }, { from: 14, unitPriceUsd: "1.00" }]` in millions of runs, and `chart.auth` `[{ from: 0, unitPriceUsd: "0" }, { from: 10000, unitPriceUsd: "0.02" }]` in monthly active users. Only these two entries may have a zero-priced tier.

### 2.7 Registry source rules

Every enabled `(variant, tier, dimension)` in the capacity and latency registries records its value or formula, unit and scope, its `retrievedAt`, and a `sourceType`:

| `sourceType` | Requires |
|---|---|
| `official_*` | A direct URL |
| `derived_formula` | Links to its inputs |
| `benchmark_assumption` | A rationale and a workload profile |
| `organiser_assumption` | The chart row it comes from |

A chart-tier latency entry satisfies `lfMs` + S = `baseMs` (CONTRACTS §3.2). An elastic service with no modelled ceiling says so explicitly; it is never an empty value.

<a id="code-layout"></a>
### 2.8 Code layout

```text
core/catalog/src/
  schemas.ts          catalog-internal file shapes only (the price map, data-file wrappers); the CONTRACTS §3.2 schemas (VariantDef,
                      TierDef, CapacityEntry, LatencyEntry, PriceEntry, PricingSnapshot, AssumptionEntry, SwapRule, EdgeRule, MoveDef,
                      CatalogFamily) are imported from @systemcraft/domain
  load.ts             loadBundles(raw) → { bundles, selectable, palettePrices } | { issues } (validates, computes digests)
  pricing.ts          createPricingProvider(pricing) → PricingProvider: price(priceId), walkTiers(qty, tiers),
                      extendLine(qty, unitPriceUsd) → bigint micro-USD
  resolve-edge-rule.ts  the single first-match resolver (CONTRACTS §3.2)
  data/               variants/*.json, tiers/*.json, capacity.json, latency.json, swap-matrix.json, moves.json,
                      edge-rules.json, assumptions.json, price-map.json, delivery.json, pricing/<snapshotId>.json
tools/pricing-snapshot/  chart.ts (organiser chart transcription), fetch.ts (reference gaps), map.ts (price-ID mapping),
                         build.ts, verify.ts, pins.json
tools/docs-gen/          renders the capacity, latency, pricing and assumptions reference pages, and the reference price chart
tools/eval/suites/data.ts  the data check runner behind pnpm data:check
backend/src/modules/catalog/   catalog, cards and preview-bundle routes
```

## 3. Implementation plan

<a id="3-how-to-work-in-this-module"></a>
### 3.1 How to work in this module

- **Data pull requests are data only:** one family or one registry change per pull request, checked by `pnpm data:check` (T-04, T-05) once it exists, and by the loader's issues before that.
- **Never estimate a missing price.** The entry stays out, and the engine reports the cost as `UNAVAILABLE`. Consumers keep working on the labelled stub catalog until real entries land.
- **Never edit a price by hand.** A corrected or revised chart becomes a new snapshot with a new ID and digest (ARCHITECTURE §16.3 O-13).
- **The UI needs no change for a data change:** the palette and preview worker read only the routes and the preview bundle.
- **Any change that moves an engine number** is raised as an engine issue and checked against the engine's tests before it is merged.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Catalog code and stub data** | Every module can load a catalog and price a line, using labelled stub data | [CAT-01](#cat-01) | The 13 P0 stubs load, and the I1 price lines come out exactly |
| **2 · Real prices** | Every price comes from the organiser chart or, for gaps, from an official AWS source, frozen in a snapshot | [CAT-02](#cat-02) | `price("chart.apigw")` returns both tiers with their source; T-04 is green |
| **3 · Verified sources** | Every capacity and latency figure has a source the judges can follow | [CAT-03](#cat-03) | T-05 is green and `pnpm data:check` runs in CI |
| **4 · Full palette** | The 11 simpler components the sample systems need are in the catalog | [CAT-04](#cat-04) | Sample systems B.4 and B.6 load with every node known |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [CAT-01](#cat-01) | Catalog schemas, loader, `PricingProvider` and edge-rule resolver | 1 | CAT-FR-01 to CAT-FR-07, CAT-FR-11 |
| [CAT-02](#cat-02) | Price snapshot v1 | 2 | CAT-FR-08, CAT-FR-09, CAT-FR-12 |
| [CAT-03](#cat-03) | Registries verified against sources | 3 | CAT-FR-10, CAT-FR-13 |
| [CAT-04](#cat-04) | P0-lite catalog entries and their cards | 4 | CAT-FR-14 |

### 3.4 Slices

<a id="cat-01"></a>
#### CAT-01 · Catalog schemas, loader, `PricingProvider` and edge-rule resolver

*Increment 1 · implements CAT-FR-01 to CAT-FR-07, CAT-FR-11*

> **Status: built.** The catalog starts from the full sourced variant list rather than 13 `fixture: true` stubs ([B4](#build-status)). The cards routes wait for module 10.

- **Goal.** One pure loader and one pricing calculator that every module uses, so prices and connection rules are computed identically everywhere.
- **Needs.** The CONTRACTS §3.2 schemas in `@systemcraft/domain` (frozen in `contracts-v1`).
- **Build.**
  1. **Schemas.** Import the CONTRACTS §3.2 schemas from `@systemcraft/domain`. `core/catalog/src/schemas.ts` holds only catalog-internal file shapes, such as the price map.
  2. **`loadBundles(raw)`** → `{ ok: true; bundles; selectable; palettePrices } | { ok: false; issues }`. It is pure: the caller reads the files.
     - Validates every file and computes each bundle's SHA-256 digest over canonical JSON (`canonicalJson()` from `@systemcraft/domain`).
     - Applies the [selectable rule](#24-selectable-rule-and-palette-prices).
     - Prices one palette row per variant with billable meters ([palette prices](#24-selectable-rule-and-palette-prices)).
  3. **`createPricingProvider(bundles.pricing)`** → `PricingProvider` with `price(priceId)`, `walkTiers(quantity, tiers)` and `extendLine(quantity, unitPriceUsd)`, per [pricing arithmetic](#23-pricing-arithmetic). It is the **only** price arithmetic: engine, optimizer, scenarios, quality and the server all import it.
  4. **`resolveEdgeRule(rules, source, target, mode?)`:** the single first-match resolver used by validation rule V3, the canvas and the DSL parser.
  5. **Stub data.** `core/catalog` with 13 P0 variant stubs: IDs, family, archetype, role, config schema skeleton, `meters` and `deployments` skeletons, and chart tiers (ARCHITECTURE §5.15) with the organisers' capacity and latency but no prices yet, plus the palette families (`CatalogBundle.families`). Each stub carries `fixture: true`.
  6. **`data/price-map.json`**, so the snapshot tool can run ([CAT-02](#cat-02)), with entries per [price map entries](#25-price-map-entries).
  7. **Routes.** `backend/src/modules/catalog/`: the CONTRACTS §5.3 catalog, cards and preview-bundle routes, with `ETag` = bundle digest.
- **Rules.**
  - `price()` never returns zero for a missing rate.
  - `resolveEdgeRule` returns the **first** matching rule, even when a later rule would accept the mode.
  - Units follow the entry's `basis`; only `resourceMonth` divides hours by 730.
- **Edge cases.** Quantity 0 → 0 micro-USD. Negative quantity → `E_NUMERIC_RANGE`. A tier list starting above 0 → units below the first `from` are `E_PRICE_MISSING`, never free.
- **Tests.**
  - 2,628,000,000 HTTP requests → $2,395.20 exactly (300 M × $1.00/M + 2,328 M × $0.90/M).
  - 4,010.009765625 GB × $0.09 = $360.900879 (360,900,879 micro-USD).
  - Chart lines are price × quantity: 4 × `compute.medium` $72.08 = 288,320,000; 100 GB × `sql.storage` $0.12 = 12,000,000; 2,628 million requests on `chart.apigw` (unit: 1M requests) = 2,395,200,000.
  - Basis handling: 2,920 replica-hours of `compute.medium` = 4 instance-months = 288,320,000; `pooler` for a 2-vCPU database over a month = 2 × 730 vCPU-hours × $0.02 = 29,200,000; `etl` 10 DPUs × 0.5 h × 30 runs × $0.44 = 66,000,000; 5 `batch` instance-hours × $0.10 = 500,000.
  - A reference entry with basis `perCount` size 10,000 (CloudFront HTTPS requests) bills 26,280,000 requests as 2,628 units, never as 26.28 per-million units.
  - Zero-priced first tiers: `chart.scheduler` at 14,000,000 runs = 0, at 14,000,001 = 1 micro-USD, at 15,000,000 = 1,000,000; `chart.auth` at 10,000 users = 0, at 10,001 = 20,000, at 12,500 = 50,000,000.
  - The canvas, V3 and the DSL parser share one fixture table of (source, target, mode) → verdict, and all three agree.
- **Done when.** Every test above passes and the 13 P0 stubs load through `/api/catalog`.

<a id="cat-02"></a>
#### CAT-02 · Price snapshot v1

*Increment 2 · implements CAT-FR-08, CAT-FR-09, CAT-FR-12*

> **Status: built** with [P-2](#proposals-for-review): the chart is transcribed and the gap prices are recorded by hand from the official pages ([B1](#build-status)). The second-person row check is still to do.

- **Goal.** One frozen, dated, hashed price file that every cost line comes from, organiser chart first and official AWS prices only for gaps.
- **Needs.** [CAT-01](#cat-01) (the loader and `price-map.json`); the organisers' chart as received.
- **Build.** Implement and run `tools/pricing-snapshot`:
  1. **Transcribe the chart.** Commit the organisers' "Base prices for teams" exactly as received as `core/catalog/data/pricing/organiser-chart-2026-12-18.tsv`: ID, component, size or type, price, unit, capacity RPS and latency ms. A second person checks every row against the original. Its SHA-256 becomes the `organiser_chart` source.
  2. **Read the mapping** in `core/catalog/data/price-map.json`. An `organiser_chart` entry names its chart rows; an `aws_reference` entry gives its offer, filters, unit, basis, source URL and gap reason. `verify.ts` checks the basis against the offer's AWS unit.
  3. **Chart entries.** Copy each printed price as a decimal string with the chart's unit, and set `basis` from the [chart-unit basis table](#26-chart-unit-basis-table), including the API Gateway tiers and the two zero-priced first tiers. Fail on an unknown or duplicated chart ID.
  4. **Reference entries, for gaps only.** Fetch from the AWS Price List bulk files: the offer index `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json` → each offer's region index → the us-east-1 file.
     - Pin the offer versions in `tools/pricing-snapshot/pins.json` so the golden numbers stay stable: AmazonVPC and AWSDataTransfer for I1's reference lines (ARCHITECTURE §8.12.1), and AmazonApiGateway for T-06's cross-check (ARCHITECTURE §8.9). Other offers use the version current on the run date, which is recorded.
     - Select exactly one SKU per `priceId`; fail on zero or several matches.
     - Copy the OnDemand dimensions as decimal strings.
     - Cache downloads in `tools/pricing-snapshot/cache/` (git-ignored) with their SHA-256.
  5. **Write** `core/catalog/data/pricing/org-chart-2026-12-18.json` (`PricingSnapshot`) with `sources[]` (the chart file and each offer: kind, code, version, URL, SHA-256), `retrievedAt` and `effectiveDate`.
  6. **Verify** with `verify.ts`:
     - every chart entry equals its transcribed row, and its `basis` matches its unit;
     - only the scheduler and auth entries have a zero-priced tier;
     - every chart ID a catalog tier names exists;
     - I1's two reference rates come out right (public IPv4 $0.005 per hour, egress $0.09 per GB);
     - T-04 holds on every entry (URL, date, region, unit and pricing model).
  7. **Reference price chart data.** `verify.ts` also writes every `aws_reference` entry and derived quantity rule, which `tools/docs-gen` renders for the submission.
- **Rules.** Chart first; AWS reference only where the chart has no row, with a `gap` reason. Never hand-edit a price.
- **Edge cases.** An unreadable chart row or an offer that cannot be downloaded stops the run, naming the row or offer. A partial snapshot is never written.
- **Tests.**
  - `PricingProvider.price("chart.apigw")` returns both tiers with origin `organiser_chart`, the chart IDs and the URL.
  - `price("aws.vpc.publicIPv4")` returns its SKU and offer.
- **Done when.** Both tests pass, T-04 is green in CI, and the snapshot digest is in the bundle manifest.

<a id="cat-03"></a>
#### CAT-03 · Registries verified against sources

*Increment 3 · implements CAT-FR-10, CAT-FR-13*

> **Status: built.** `pnpm data:check` runs in CI over every P0 and P0-lite entry (all 33 variants of the D-47 palette). The second-person data review is still to do.

- **Goal.** Every capacity and latency figure has a source the judges can follow, and CI proves it.
- **Needs.** [CAT-01](#cat-01); the registries in ARCHITECTURE §5.11–§5.12.
- **Build.**
  1. **Check** every enabled `(variant, tier, dimension)` in the capacity and latency registries against the [registry source rules](#27-registry-source-rules). Fix what you can. Anything that changes a number becomes an engine issue, checked against the engine's tests before it is merged.
  2. **Data check runner.** Write `tools/eval/suites/data.ts` and expose it as `pnpm data:check`, without waiting for the evaluation command-line tool:
     - T-04 / T-05: 100% of capacity figures carry a source type and a URL or rationale;
     - the selectable-variant check (including the "positive fixture graph" condition).

     It first validates every entry marked **delivered** in `catalog/data/delivery.json`, then requires **all** P0 and P0-lite entries once [CAT-04](#cat-04) lands. [EVR-03](./18-evaluation-and-release.md#evr-03) later wraps the same runner as `pnpm eval run --suite data`.
- **Edge cases.** An elastic service with no modelled ceiling says so explicitly; it is never an empty value.
- **Tests.** The runner fails on one entry with no source type, one `official_*` entry with no URL and one chart-tier latency entry where `lfMs` + S ≠ `baseMs`; it passes on the delivered set.
- **Done when.** T-05 is green and the data pull request has been reviewed by a second person.

<a id="cat-04"></a>
#### CAT-04 · P0-lite catalog entries and their cards

*Increment 4 · implements CAT-FR-14*

> **Status: built except the cards.** All 43 P0 and P0-lite variants are selectable, with sourced capacity, latency, prices and default tiers. The P2 `loadBalancer.global` (Global Accelerator) is no longer in the catalog data, so the palette shows only usable components. B.3–B.6 load as samples with every node known to the catalog. Real cards wait for module 10 ([B2](#build-status)).

- **Goal.** The 11 simpler components the sample systems need can be dragged, priced and explained.
- **Needs.** [CAT-02](#cat-02), [CAT-03](#cat-03); the MVP column of [COMPONENT-TAXONOMY](../COMPONENT-TAXONOMY.md).
- **Build.**
  - For each of the 11 P0-lite variants: a variant definition with 2–4 config fields, a default tier, capacity and latency entries with sources, and price IDs in the price map. Re-run the snapshot tool if new AWS offers are needed.
  - 11 component cards: a profile plus at least 3 sourced facts (the full rubric only for the GD-9 variants), each reviewed by a second person.
- **Tests.**
  - B.4 and B.6 load with every node known to the catalog.
  - T-04 and T-05 stay green.
- **Done when.** The palette shows the P0-lite items in the right families, and both tests pass.

<a id="build-status"></a>
### 3.5 Build status and recorded deviations

**Built:** [CAT-01](#cat-01), [CAT-02](#cat-02), [CAT-03](#cat-03) and [CAT-04](#cat-04) except the cards. The routes are `GET /api/catalog`, `/api/catalog/capacity`, `/api/catalog/latency`, `/api/pricing/:snapshotId`, `/api/reference` and `/api/preview-bundle`, all with an `ETag` and `304` on `If-None-Match`: the pricing snapshot and preview bundle use their digests, and the catalog, registry and reference routes, which mix bundles (the palette shows prices), use the SHA-256 of the body served, so a price-only change refreshes the palette. The bundle manifest is generated by `pnpm bundles:manifest`, verified at startup and checked for drift in CI.

The snapshot is rebuilt with `pnpm pricing:build` and checked with `pnpm pricing:verify`. The registries are checked with `pnpm data:check`. Today that check covers 196 prices (70 organiser-chart rows and 126 AWS reference prices, 87 of them added for D-47 by SKU from the AWS Price List offer files), 164 capacity entries, 56 latency entries and the 33 components, and the warehouse and batch file source added on 2026-12-25, (the throughput and latency of Memcached, DAX, Global Accelerator, Kinesis Data Analytics and EMR (Flink) are labelled `benchmark_assumption` or `derived_formula` entries, not AWS figures): every selectable entry of the 33-component palette in [COMPONENT-TAXONOMY §6](../COMPONENT-TAXONOMY.md#d47-palette), from the clients, edge, gateways and compute to queues, streams, stores, batch and external sinks.

**Not built:** the cards routes and card content (module 10). `loadBalancer.global` (P2, outside the delivery scope) was removed from `variants.json` and comes back only with its slice.

These choices differ from the slice text above. They were approved with the modules 02–04 plan; the slice text is kept as the original intent.

| # | Deviation | Why |
|---|---|---|
| B1 | [P-2](#proposals-for-review) **adopted:** no AWS bulk-file fetcher. Two files are committed: `organiser-chart-2026-12-18.tsv` (the chart as received) and `aws-reference-2026-12-17.json`, the gap prices recorded by hand from the official pricing pages and offer indexes, with URL, offer version and retrieval date. `tools/pricing-snapshot` builds `org-chart-2026-12-18.json` from both, and its source digests cover both files. | Only a handful of prices are gaps; the bulk tooling was the riskiest part |
| B2 | **Stub card index.** `data/cards.json` (`status: "stub"`) names the families a pending card will cover, which satisfies the selectable rule's card condition until module 10 ships real cards. | Keeps the selectable rule intact without blocking on module 10 |
| B3 | **Selectable also needs an engine model.** A variant whose archetype the engine cannot model yet is listed in the palette, disabled, with "Capacity is not modelled yet" or "Latency is not modelled yet". It is never priced at zero. | Module 03 ENG P-1: an unsupported variant is unavailable, never wrong |
| B4 | **No fixture stubs.** Every entry is sourced from the start (`fixture: false`), so CAT-01's labelled stub phase was skipped. | The chart and the registries were ready before the code |
| B5 | `delivery.json` lists the delivered variants; `data:check` fails if one of them stops being selectable. | Makes "delivered" a checked promise |
| B6 | **Provider-billed sinks.** The third-party API and the payment provider have no AWS price line; their cost reads "billed by the provider" instead of a $0 line. All 71 organiser rows are in the snapshot (70 entries: `apigw.tier1` and `tier2` become one tiered price). Seven rows price nothing yet because no palette component needs them: `batch`, `logging`, `monitoring`, `nat.base`, `nat.data`, `pooler` and `secrets`. | A price the chart does not give is never invented |

## 4. Testing

- **Owns:** T-04 (prices with URL, date, region, unit and model) and T-05 (capacities and latencies with sources), both hard in CI through `pnpm data:check`.
- **Shares:** T-06 with [18 Evaluation and release](./18-evaluation-and-release.md) (chart lines exactly price × quantity; reference lines against the AWS Pricing Calculator).
- **Contract checks:** contract check 8 (registries) and the selectable-variant check.
- **Unit tests:** every value in [CAT-01](#cat-01) and [CAT-02](#cat-02), colocated as `*.test.ts` in `core/catalog`.
- **Shared fixture:** the (source, target, mode) → verdict table run by the canvas, V3 and the DSL parser.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Repeatability | Every price comes from one dated, hashed snapshot; the digest is in the manifest and checked at startup | [CAT-02](#cat-02), [01 Platform and operations](./01-platform-and-operations.md#compute-pool-and-bundles) |
| Traceability | Every price and capacity figure has a source link or rationale and a retrieval date (T-04, T-05) | [CAT-02](#cat-02), [CAT-03](#cat-03) |
| Correctness | Money is exact integer micro-USD with round-half-even; one `PricingProvider` only | [CAT-01](#cat-01) |
| Safety | A missing price is `UNAVAILABLE`, never zero or estimated | [CAT-01](#cat-01) |
| Data safety | A partial snapshot is never written; downloads are cached with their SHA-256 | [CAT-02](#cat-02) |
| Change control | A price change is a new snapshot and a reviewed data pull request; never a hand edit | [How to work in this module](#31-how-to-work-in-this-module) |
| CI | `pnpm data:check` and the selectable check block a merge | [CAT-03](#cat-03) |
| Caching | Catalog routes return `ETag` = bundle digest | [CAT-01](#cat-01) |

<a id="proposals-for-review"></a>
## 6. Proposals for review

These are **not yet decisions**. Each needs approval and, if accepted, an entry in the [decision register](../../ARCHITECTURE.md#13-decision-register).

| ID | Proposal | Why | Cost |
|---|---|---|---|
| **P-1** | **Custom components.** Let a user add their own component (capacity, latency, price and a source link), stored with the project and labelled "user-supplied" everywhere it appears. It is part of the engine input, so it is hashed like any other input. | The brief requires the palette to be "extendable with more". This shows it live, and it is a strong demo moment. | Medium: a contract change (a `customVariants` field on the document) plus an inspector form in module 04 |
| **P-2** | **Timebox the AWS bulk download** in [CAT-02](#cat-02). If the bulk files fight you, record the two or three gap prices (public IPv4, egress, the API Gateway cross-check) from the official pricing pages, with URL and retrieval date, reviewed by a second person. | Only a handful of prices are gaps; the bulk-file tooling is the riskiest part of this module. This keeps the "never edit by hand" rule for chart prices and keeps every gap price sourced. | Saves effort; needs a wording change to the "never edit a price by hand" rule for gap prices only |
| **P-3** | **"Prices as of" label** wherever money is shown: snapshot ID and date, linking to `/reference`. | Makes "stored prices, repeatable results" visible to judges in one glance. | Small: data already in the snapshot; UI in module 05 |
| **P-4** | **Snapshot diff report.** `tools/pricing-snapshot diff <old> <new>` lists every changed entry and the golden cases and demo figures whose cost lines use it. | Makes a price change reviewable in one table and shows at once which reference values (I1's 3,341,340,879 micro-USD) will move. | Small: a read-only script over two snapshot files |
