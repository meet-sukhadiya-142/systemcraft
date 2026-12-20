import {
  AssumptionsBundle,
  CatalogBundle,
  PricingSnapshot,
  canonicalJson,
  sha256Hex,
  type Bundles,
  type Issue,
  type LoadBundlesFn,
  type PalettePrice,
  type PaletteSource,
  type PriceEntry,
  type VariantDef,
  type VariantId,
} from '@systemcraft/domain';
import type { z } from 'zod';
import { createPricingProvider, microUsdNumber } from './pricing.js';

// E1-D1-02: validates the raw catalog, pricing and assumptions data, recomputes each digest over canonical JSON and
// derives what is not authored: the `selectable` flag (CONTRACTS §3.2 completeness rule) and the palette prices. Pure:
// the caller reads the files (`@systemcraft/catalog/data` or the preview bundle) and passes the family cards' coverage.

const CatalogBodySchema = CatalogBundle.omit({ digest: true });
const AssumptionsBodySchema = AssumptionsBundle.omit({ digest: true });
type CatalogBody = z.infer<typeof CatalogBodySchema>;

/** The palette offers P0 and P0-lite variants (CONTRACTS §5.3); P1/P2 rows are not priced for it. */
const PALETTE_PRIORITIES = new Set<VariantDef['priority']>(['P0', 'P0-lite']);
const SOURCE_ARCHETYPES = new Set<VariantDef['archetype']>([
  'source',
  'source.schedule',
  'source.batch',
]);
/** Stateful variants declare their deployment patterns (A§5.6, COMPONENT-TAXONOMY §5 step 4). */
const STATEFUL_ARCHETYPES = new Set<VariantDef['archetype']>(['store.primaryReplica']);

function bundleIssue(bundle: string, message: string, field?: string): Issue {
  return {
    code: 'E_BUNDLE_MISSING',
    severity: 'error',
    message: `${bundle}: ${message}`,
    ...(field === undefined ? {} : { field }),
  };
}

function pointerOf(path: readonly PropertyKey[]): string {
  return `/${path.map((part) => String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}`;
}

function parse<T>(bundle: string, schema: z.ZodType<T>, raw: unknown, issues: Issue[]): T | null {
  const parsed = schema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  for (const issue of parsed.error.issues) {
    issues.push(bundleIssue(bundle, issue.message, pointerOf(issue.path)));
  }
  return null;
}

function withDigest<T extends object>(body: T): T & { digest: string } {
  return { ...body, digest: sha256Hex(canonicalJson(body)) };
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      repeated.add(value);
    }
    seen.add(value);
  }
  return [...repeated].sort();
}

/** Cross-references the schemas cannot express: unique IDs and every reference resolving inside the catalog. */
function integrityIssues(catalog: CatalogBody): Issue[] {
  const issues: Issue[] = [];
  const families = new Set(catalog.families.map((family) => family.id));
  const variants = new Map(catalog.variants.map((variant) => [variant.id, variant]));
  const tierKey = (variant: string, tier: string) => `${variant}\u0000${tier}`;
  const tiers = new Set(catalog.tiers.map((tier) => tierKey(tier.variant, tier.id)));
  for (const id of duplicates(catalog.families.map((family) => family.id))) {
    issues.push(bundleIssue('catalog', `family ${id} is listed twice`));
  }
  for (const id of duplicates(catalog.variants.map((variant) => variant.id))) {
    issues.push(bundleIssue('catalog', `variant ${id} is listed twice`));
  }
  for (const id of duplicates(catalog.tiers.map((tier) => tierKey(tier.variant, tier.id)))) {
    issues.push(bundleIssue('catalog', `tier ${id.replace('\u0000', ' ')} is listed twice`));
  }
  for (const tier of catalog.tiers) {
    if (tier.priceIds.length === 0) {
      issues.push(bundleIssue('catalog', `tier ${tier.id} of ${tier.variant} names no price ID`));
    }
  }
  for (const id of duplicates(catalog.moves.map((move) => move.moveId))) {
    issues.push(bundleIssue('catalog', `move ${id} is listed twice`));
  }
  for (const variant of catalog.variants) {
    if (!families.has(variant.family)) {
      issues.push(
        bundleIssue('catalog', `variant ${variant.id} names unknown family ${variant.family}`),
      );
    }
    if (variant.id.split('.')[0] !== variant.family) {
      issues.push(
        bundleIssue('catalog', `variant ${variant.id} is not in family ${variant.family}`),
      );
    }
    if (variant.defaultTier !== undefined && !tiers.has(tierKey(variant.id, variant.defaultTier))) {
      issues.push(
        bundleIssue(
          'catalog',
          `variant ${variant.id} defaults to unknown tier ${variant.defaultTier}`,
        ),
      );
    }
  }
  const entries = [
    ...catalog.tiers.map((entry) => ({ kind: 'tier', entry, tier: undefined })),
    ...catalog.capacity.map((entry) => ({ kind: 'capacity entry', entry, tier: entry.tier })),
    ...catalog.latency.map((entry) => ({ kind: 'latency entry', entry, tier: entry.tier })),
  ];
  for (const { kind, entry, tier } of entries) {
    if (!variants.has(entry.variant)) {
      issues.push(bundleIssue('catalog', `${kind} names unknown variant ${entry.variant}`));
    } else if (tier !== undefined && !tiers.has(tierKey(entry.variant, tier))) {
      issues.push(bundleIssue('catalog', `${kind} names unknown tier ${tier} of ${entry.variant}`));
    }
  }
  return issues;
}

function priceRows(entry: PriceEntry, retrievedAt: string): PaletteSource[] {
  if (entry.origin === 'organiser_chart') {
    return entry.chartIds.map((chartId) => ({
      priceId: entry.priceId,
      sourceUrl: entry.sourceUrl,
      retrievedAt,
      origin: 'organiser_chart' as const,
      chartId,
    }));
  }
  return [
    {
      priceId: entry.priceId,
      sourceUrl: entry.sourceUrl,
      retrievedAt,
      origin: 'aws_reference' as const,
      sku: entry.sku,
    },
  ];
}

/**
 * One row per palette variant with billable meters: a tiered variant is priced at its default tier for one 730-hour
 * month (× the default deployment's instance factor); a missing rate is null with its price IDs, never zero (G7).
 * Usage-priced variants depend on the workload, so they carry no monthly figure; their sources are the unit prices.
 */
function palettePrice(bundles: Bundles, variant: VariantDef): PalettePrice | null {
  if (variant.meters.length === 0 || !PALETTE_PRIORITIES.has(variant.priority)) {
    return null;
  }
  const provider = createPricingProvider(bundles.pricing);
  const retrievedAt = bundles.pricing.retrievedAt;
  const tier =
    variant.defaultTier === undefined
      ? undefined
      : bundles.catalog.tiers.find(
          (entry) => entry.variant === variant.id && entry.id === variant.defaultTier,
        );
  if (tier === undefined) {
    const unitPrices = [...new Set(variant.meters.flatMap((meter) => meter.priceIds))].sort();
    return {
      variant: variant.id,
      tier: null,
      basis: `usage-priced: ${variant.meters.map((meter) => meter.meterId).join(', ')}`,
      monthlyMicroUsd: null,
      sources: unitPrices.flatMap((priceId) => {
        const entry = provider.price(priceId);
        return 'code' in entry ? [] : priceRows(entry, retrievedAt);
      }),
    };
  }
  const deployment = variant.deployments?.find(
    (candidate) => candidate.deployment === variant.defaults['deployment'],
  );
  const factor = deployment?.billingFactor.instance ?? 1;
  const basis = `${String(factor)} × ${tier.id} for one 730-hour month${deployment === undefined ? '' : ` (${deployment.deployment})`}`;
  const missing: string[] = [];
  const sources: PaletteSource[] = [];
  let total = 0n;
  for (const priceId of tier.priceIds) {
    const entry = provider.price(priceId);
    const amount =
      'code' in entry || entry.basis.kind !== 'resourceMonth'
        ? null
        : provider.extendLine(factor, entry.tiers[0].unitPriceUsd);
    if (typeof amount !== 'bigint' || 'code' in entry) {
      missing.push(priceId);
      continue;
    }
    total += amount;
    sources.push(...priceRows(entry, retrievedAt));
  }
  const monthly = missing.length === 0 ? microUsdNumber(total) : null;
  if (typeof monthly !== 'number') {
    return {
      variant: variant.id,
      tier: tier.id,
      basis,
      monthlyMicroUsd: null,
      sources: [],
      missingPriceIds: missing.length > 0 ? missing : [...tier.priceIds],
    };
  }
  return { variant: variant.id, tier: tier.id, basis, monthlyMicroUsd: monthly, sources };
}

/**
 * The CONTRACTS §3.2 completeness rule; the "one positive fixture graph" condition is checked in CI (data:check). A
 * load source (client, scheduler, batch) has no capacity model in A§8.7, so it needs no capacity entry.
 */
function isSelectable(
  bundles: Bundles,
  variant: VariantDef,
  coveredByCard: ReadonlySet<string>,
): boolean {
  const { catalog, pricing } = bundles;
  const hasTiers = catalog.tiers.some((tier) => tier.variant === variant.id);
  if (hasTiers && variant.defaultTier === undefined) {
    return false;
  }
  if (
    !SOURCE_ARCHETYPES.has(variant.archetype) &&
    !catalog.capacity.some((entry) => entry.variant === variant.id)
  ) {
    return false;
  }
  if (!catalog.latency.some((entry) => entry.variant === variant.id)) {
    return false;
  }
  const priced = new Set(pricing.prices.map((entry) => entry.priceId));
  const excluded = new Set(variant.costExclusions.map((exclusion) => exclusion.meterId));
  const meterResolved = (meter: VariantDef['meters'][number]) =>
    excluded.has(meter.meterId) ||
    (meter.priceIds.length > 0 && meter.priceIds.every((priceId) => priced.has(priceId)));
  if (!variant.meters.every(meterResolved)) {
    return false;
  }
  if (STATEFUL_ARCHETYPES.has(variant.archetype) && (variant.deployments?.length ?? 0) === 0) {
    return false;
  }
  return coveredByCard.has(variant.id);
}

export const loadBundles: LoadBundlesFn = (raw) => {
  const issues: Issue[] = [];
  const catalog = parse('catalog', CatalogBodySchema, raw.catalog, issues);
  const pricing = parse('pricing', PricingSnapshot, raw.pricing, issues);
  const assumptions = parse('assumptions', AssumptionsBodySchema, raw.assumptions, issues);
  if (catalog === null || pricing === null || assumptions === null) {
    return { ok: false, issues };
  }
  issues.push(...integrityIssues(catalog));
  for (const id of duplicates(pricing.prices.map((entry) => entry.priceId))) {
    issues.push(bundleIssue('pricing', `price ${id} is listed twice`));
  }
  for (const key of duplicates(assumptions.entries.map((entry) => entry.key))) {
    issues.push(bundleIssue('assumptions', `assumption ${key} is listed twice`));
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  const bundles: Bundles = {
    catalog: withDigest(catalog),
    pricing: withDigest(pricing),
    assumptions: withDigest(assumptions),
  };
  const coveredByCard = new Set(raw.cards.flatMap((card) => card.variants));
  const selectable: VariantId[] = bundles.catalog.variants
    .filter((variant) => isSelectable(bundles, variant, coveredByCard))
    .map((variant) => variant.id);
  const palettePrices = bundles.catalog.variants
    .map((variant) => palettePrice(bundles, variant))
    .filter((row): row is PalettePrice => row !== null);
  return { ok: true, bundles, selectable, palettePrices };
};
