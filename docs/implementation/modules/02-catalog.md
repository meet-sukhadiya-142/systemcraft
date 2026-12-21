# 02 · Catalog and pricing (CAT)

> **Module guide** · owner **E4** (data), with **E1** reviewing the loader and pricing semantics · area: Modelling · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> The versioned component and price data every number depends on: variants, tiers, capacity and latency registries, edge rules, the organiser chart with AWS reference gaps, and the single `PricingProvider`.

## 1. Scope

| | |
|---|---|
| **Owns** | `core/catalog` code and data, the price-ID map, the pricing snapshots and the organiser-chart transcription, `tools/pricing-snapshot`, the catalog, preview-bundle, pricing and reference routes, `tools/docs-gen` (capacity, latency, pricing and assumptions pages, including the reference price chart) |
| **Paths** | `core/catalog/**`, `tools/pricing-snapshot/**`, `tools/docs-gen/**`, `backend/src/modules/catalog/**` (catalog, cards and preview-bundle routes), `backend/src/core/config/bundles.ts` (with Platform) |
| **Not here** | Formulas that use the data ([Engine](./03-engine.md)); knowledge cards ([Knowledge](./06-knowledge.md)); the palette UI ([Editor](./04-editor.md)) |
| **Design authority** | A§5 (taxonomy, capacity and latency registries, swap matrix, A§5.15 base price chart), A§8.9; CONTRACTS §3.2, §5.3; [COMPONENT-TAXONOMY.md](../COMPONENT-TAXONOMY.md) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `loadBundles(raw)`, `Bundles`, `PricingProvider`, `resolveEdgeRule` | CONTRACTS §3.2, §8 | Engine, Scenarios, Knowledge, Results (worker), Editor (canvas connect) |
| `GET /api/catalog` (palette prices, `selectable`), capacity, latency, pricing, reference, `GET /api/preview-bundle` | CONTRACTS §5.3 | Editor (palette, inspector), Results (worker, reference page) |
| Pricing snapshot with origin, URL, date, region, unit and model per entry | CONTRACTS §3.2 | Engine cost, Evaluation (T-04, T-06) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Price-ID mapping (`price-map.json`) | [Engine](./03-engine.md) (E1) | CONTRACTS §3.2 | Map only I1's entries from A§8.12.1: six chart rows and the two reference lines |

## 3. Working independently

- Data PRs are data only: one family or one registry change per PR, validated by `pnpm data:check` (T-04, T-05) once it lands, and by the loader's issues before that.
- A missing price is never estimated: the entry stays out and the engine reports `UNAVAILABLE` (AGENTS.md). Consumers keep working on the labelled Day 1 stub catalog until the real entries land.
- The palette and preview worker read only the routes and the preview bundle, so a data change needs no UI change.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [CAT-01](#cat-01) | Catalog schemas, loaders, `PricingProvider` and the edge-rule resolver | E1 | 2 h | D1 | landed (Day 1 line) | E1-D1-02 |
| [CAT-02](#cat-02) | Pricing snapshot v1 | E4 | 3 h | D2 | planned | E4-D2-01 |
| [CAT-03](#cat-03) | Registries verified against sources | E4 | 1.5 h | D2 | planned | E4-D2-02 |
| [CAT-04](#cat-04) | P0-lite catalog entries and their cards | E4 | 2.5 h | D3 | planned | E4-D3-05 |

## 5. Tests and thresholds

- **Owns:** T-04 (prices with URL, date, region, unit and model), T-05 (capacities and latencies with source).
- **Shares:** T-06 with [Evaluation](./15-evaluation.md) (chart lines exactly price × quantity; reference lines against the calculator).
- Contract check 8 (registries) and the selectable-variant check.

## 6. Reference

<a id="code-layout"></a>
### Code layout

Catalog code and data, the offline price snapshot tool and the generated reference pages.

```text
core/catalog/src/
  schemas.ts          catalog-internal file shapes only (the price map, data-file wrappers); the CONTRACTS §3.2 schemas (VariantDef, TierDef,
                      CapacityEntry, LatencyEntry, PriceEntry, PricingSnapshot, AssumptionEntry, SwapRule, EdgeRule, MoveDef,
                      CatalogFamily) are imported from @systemcraft/domain
  load.ts             loadBundles(raw) → { bundles, selectable, palettePrices } | { issues } (validates, computes digests)
  pricing.ts          createPricingProvider(pricing) → PricingProvider: price(priceId), walkTiers(qty, tiers), extendLine(qty, unitPriceUsd) → bigint micro-USD
  data/               variants/*.json, tiers/*.json, capacity.json, latency.json, swap-matrix.json, moves.json,
                      edge-rules.json, assumptions.json, price-map.json, pricing/<snapshotId>.json   (data owned with E4)
core/catalog/src/         resolve-edge-rule.ts (the single first-match resolver, CONTRACTS §3.2), pricing.ts (PricingProvider)
tools/pricing-snapshot/  chart.ts (organiser chart transcription), fetch.ts (reference gaps), map.ts (E1's price-ID mapping), build.ts, verify.ts
tools/docs-gen/          renders the capacity, latency, pricing and assumptions reference pages from the bundles
```

## 7. Slice specifications

<a id="cat-01"></a>
<a id="e1-d1-02"></a>
### CAT-01 · Catalog schemas, loaders, `PricingProvider` and the edge-rule resolver (2 h)

*Was E1-D1-02 · assignee E1 · landed on the Day 1 line*

- **What.** The catalog structures of [CONTRACTS.md](../CONTRACTS.md) §3.2 are the Zod schemas in `@systemcraft/domain`, frozen in `contracts-v1`: import them. `catalog/src/schemas.ts` holds only catalog-internal file shapes, such as the price map.
  - `loadBundles(raw): { ok: true; bundles; selectable; palettePrices } | { ok: false; issues }` (CONTRACTS §3.2) is pure: the caller reads the data files and the family cards. It validates and computes each bundle's SHA-256 digest over canonical JSON (`canonicalJson()` from `@systemcraft/domain`). It derives **selectable** for each variant only when the §3.2 completeness rule holds (default tier, capacity, latency with `retrievedAt`, every meter priced in the snapshot or excluded, deployments for stateful variants, a covering family card); E2's palette hides the rest. The positive-fixture-graph condition is checked in CI by `pnpm data:check`, not at load time. It prices one palette row per variant with billable meters, as `PalettePrice` in [CONTRACTS.md](../CONTRACTS.md) §5.3 specifies: a tiered variant at its default tier and deployment, or `null` with `missingPriceIds`; a usage-priced variant with `tier: null`, `monthlyMicroUsd: null` and `basis: "usage-priced: …"` (errata 2026-12-21).
  - `createPricingProvider(bundles.pricing)` → `PricingProvider` with `price(priceId)`, `walkTiers(quantity, tiers)` and `extendLine(quantity, unitPriceUsd)`. It is the only price arithmetic; engine, optimizer, scenarios, quality and the server import it (A§4.4 errata).
  - `resolveEdgeRule(rules, source, target, mode?)`: the **single first-match resolver** used by V3, the canvas and the DSL parser.
- **Business logic.**
  - `price(priceId)` returns the entry or a `PriceIssue { code: 'E_PRICE_MISSING', item: priceId }`; it never returns zero for a missing rate.
  - `extendLine`: parse `unitPriceUsd` (decimal string) into a `bigint` with scale k; convert `quantity` to its ECMAScript shortest round-trip decimal string (exactly specified, identical in every engine) and parse it into a `bigint` with scale s; multiply; rescale to micro-USD with round-half-even using `bigint` division. Return `bigint`; convert to `number` only after checking `≤ Number.MAX_SAFE_INTEGER` (else `E_NUMERIC_RANGE`).
  - `walkTiers(q, tiers)`: tiers sorted by `from`; for each tier take `min(remaining, nextFrom − from)` units at that tier's rate; sum the extended lines.
- **Edge cases.** Quantity 0 → 0 micro-USD; negative quantity → `E_NUMERIC_RANGE`; tier list starting above 0 → treat units below the first `from` as missing price (`E_PRICE_MISSING`), never free.
- **Tests.**
  - 2,628,000,000 HTTP requests → $2,395.20 exactly (300 M × $1.00/M + 2,328 M × $0.90/M).
  - 4,010.009765625 GB × $0.09 = $360.900879 (micro-USD 360,900,879).
  - Chart lines are price × quantity: 4 × `compute.medium` $72.08 = 288,320,000 micro-USD; 100 GB × `sql.storage` $0.12 = 12,000,000; 2,628 million requests on `chart.apigw` (unit 1M requests) = 2,395,200,000.
  - Units follow the entry's `basis`, and only `resourceMonth` divides hours by 730: 2,920 replica-hours of `compute.medium` = 4 instance-months = 288,320,000; `pooler` for a 2-vCPU database over a month = 2 × 730 vCPU-hours × $0.02 = 29,200,000; `etl` 10 DPUs × 0.5 h × 30 runs × $0.44 = 66,000,000; 5 `batch` instance-hours × $0.10 = 500,000.
  - A reference entry with basis `perCount` size 10,000 (CloudFront HTTPS requests) bills 26,280,000 requests as 2,628 units, never as 26.28 per-million units.
  - Zero-priced first tiers: `chart.scheduler` at 14,000,000 runs = 0, at 14,000,001 runs = 1 micro-USD, at 15,000,000 runs = 1,000,000; `chart.auth` at 10,000 users = 0, at 10,001 = 20,000, at 12,500 = 50,000,000.
  - `resolveEdgeRule` returns the first matching rule even when a later rule would accept the mode. The canvas, V3 and the DSL parser share one fixture table of (source, target, mode) → verdict.
- **Output.**
  - `core/catalog` with 13 P0 variant stubs: IDs, family, archetype, role, config schema skeleton, `meters` and `deployments` skeletons, chart tiers (A§5.15) with organiser-assumption capacity and latency but no prices yet, plus the palette families (`CatalogBundle.families`). They are **labelled fixture data** (finding 30): each stub carries `fixture: true`, so `/api/catalog` serves it labelled and the palette may drag it (CONTRACTS §3.2 "Fixture entries"). From D2 the derived `selectable` flag applies to entries marked delivered, and from D4 to every entry, once the family cards are complete.
  - `data/price-map.json` by 18:00, so E4 can run `tools/pricing-snapshot` on D2 ([CAT-02](#e4-d2-01)). For every `priceId` the P0 meters and deployments reference, give either `{ origin: 'organiser_chart', chartIds, unit, sourceUrl }` (the default: every meter with a chart row, A§5.15; its `basis` comes from the fixed chart-unit table in A§8.9) or, for gaps only, `{ origin: 'aws_reference', offerCode, filters: { productFamily, usagetype, operation, … }, unit, basis: UnitBasis, sourceUrl, gap }` ([CONTRACTS.md](../CONTRACTS.md) §3.2; for example `{ kind: 'perCount', size: 10000 }` for CloudFront HTTPS requests). Map I1's two reference lines (public IPv4, egress) exactly as in A§8.12.1.

<a id="cat-02"></a>
<a id="e4-d2-01"></a>
### CAT-02 · Pricing snapshot v1 (3 h)

*Was E4-D2-01 · assignee E4 · due D2*

- **What.** Implement and run `tools/pricing-snapshot`, **chart first** (A§5.15):
  1. **Transcribe the chart.** Commit the organisers' "Base prices for teams" exactly as received as `core/catalog/data/pricing/organiser-chart-2026-12-18.tsv`: ID, component, size or type, price, unit, capacity RPS and latency ms. E1 checks every row against the original. Its SHA-256 becomes the `organiser_chart` source.
  2. **Mapping.** Read E1's `core/catalog/data/price-map.json`. An `organiser_chart` entry names its chart rows; its `basis` comes from the fixed chart-unit table (step 3). An `aws_reference` entry gives `{offerCode, filters (productFamily, usagetype, operation, …), unit, basis: UnitBasis, sourceUrl, gap}`, and `verify.ts` checks that basis against the offer's AWS unit.
  3. **Chart entries.** Copy each printed price as a decimal string with the chart's unit, and set `basis` from that unit by the fixed table in A§8.9 (only "-month" units are `resourceMonth`; `instance-hour`, `vCPU-hour`, `DPU-hour` and `RPU-hour` are `resourceHour`). `chart.apigw` gets two tiers from `apigw.tier1` and `apigw.tier2` (`from` 0 and 300, in millions of requests). The two printed free allowances become a zero-priced first tier: `chart.scheduler` `[{ from: 0, unitPriceUsd: "0" }, { from: 14, unitPriceUsd: "1.00" }]` in millions of runs and `chart.auth` `[{ from: 0, unitPriceUsd: "0" }, { from: 10000, unitPriceUsd: "0.02" }]` in monthly active users. Fail on an unknown or duplicated chart ID.
  4. **Reference entries, for gaps only.** Fetch from the AWS Price List bulk files: the offer index `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json` → each offer's region index → the us-east-1 file. Pin the offer versions in `tools/pricing-snapshot/pins.json` so the golden numbers stay stable: AmazonVPC and AWSDataTransfer for I1's reference lines (A§8.12.1), and AmazonApiGateway for T-06's cross-check (A§8.9). Other offers use the version current on the run date, which is recorded. Select exactly one SKU per `priceId` and fail on zero or several matches. Copy the OnDemand dimensions as decimal strings. Cache downloads in `tools/pricing-snapshot/cache/` (git-ignored) with their SHA-256.
  5. **Write.** Write `core/catalog/data/pricing/org-chart-2026-12-18.json` (`PricingSnapshot`) with `sources[]` (the chart file and each offer: kind, code, version, URL, SHA-256), `retrievedAt` and `effectiveDate`.
  6. **Verify.** `verify.ts` checks that every chart entry equals its transcribed row, that its `basis` matches its unit, that only the scheduler and auth entries have a zero-priced tier, and that every chart ID named by a catalog tier exists. It reproduces I1's two reference rates (public IPv4 $0.005 per hour, egress $0.09 per GB) and checks T-04 (URL, date, region, unit and pricing model) on every entry. It also writes the data for the **reference price chart**: every `aws_reference` entry and derived quantity rule, which `tools/docs-gen` renders for the submission.
- **Edge cases.** An unreadable chart row or an offer that cannot be downloaded stops the run with the row or offer named; partial snapshots are never written. Never edit a price by hand. A corrected or revised chart is a new snapshot with a new ID and digest (A§16.3 O-13).
- **Acceptance.** C2.3: `PricingProvider.price("chart.apigw")` returns both tiers with origin `organiser_chart`, the chart IDs and the URL, and `price("aws.vpc.publicIPv4")` returns its SKU and offer. T-04 is green in CI. The snapshot digest is in the manifest.

<a id="cat-03"></a>
<a id="e4-d2-02"></a>
### CAT-03 · Registries verified against sources (1.5 h)

*Was E4-D2-02 · assignee E4 · due D2*

- **What.** For every enabled `(variant, tier, dimension)` in the capacity and latency registries (A§5.11–§5.12), check:
  - value or formula, unit and scope;
  - `sourceType`: `official_*` needs a direct URL, `derived_formula` must link its inputs, `benchmark_assumption` needs a rationale and workload profile, `organiser_assumption` names its chart row; a chart-tier latency entry satisfies `lfMs` + S = `baseMs` ([CONTRACTS.md](../CONTRACTS.md) §3.2);
  - `retrievedAt`.

  Fix what you can; open an issue for E1 on anything that changes a number.
- **Thin data runner** (finding 30). Write `tools/eval/suites/data.ts` (T-04/T-05: 100% of capacity figures carry a source type and a URL or rationale; the selectable-variant check) and expose it now as `pnpm data:check`, without waiting for the D4 eval CLI. From D2 it validates every entry marked **delivered** in `catalog/data/delivery.json`; from D4 it requires **all** P0 and P0-lite entries. [EVR-03](./15-evaluation.md#evr-03) later wraps the same runner as `pnpm eval run --suite data`.
- **Edge cases.** An elastic service with no modelled ceiling must say so explicitly. It is never an empty value.
- **Acceptance.** T-05 is green; E1 has approved the data PR.

<a id="cat-04"></a>
<a id="e4-d3-05"></a>
### CAT-04 · P0-lite catalog entries and their cards (2.5 h)

*Was E4-D3-05 · assignee E4 · due D3*

- **What.** Add catalog data for the 11 P0-lite variants the samples need ([COMPONENT-TAXONOMY.md](../COMPONENT-TAXONOMY.md), MVP column): variant definitions with 2–4 config fields, default tier, capacity and latency entries with sources, and price IDs in E1's mapping. Re-run the snapshot if new offers are needed. Write the 11 component cards (profile plus at least 3 sourced facts; full rubric only for the GD-9 variants), each reviewed by E1.
- **Acceptance.**
  - B.4 and B.6 load with every node known to the catalog.
  - T-04 and T-05 stay green.
  - The palette shows the P0-lite items in the right families.
