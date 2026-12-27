import {
  assumptionsBundleSchema,
  catalogBundleSchema,
  hashCanonical,
  pricingSnapshotSchema,
  type Bundles,
  type CatalogBundle,
  type CatalogResponse,
  type PalettePrice,
  type PriceEntry,
  type PricingSnapshot,
  type TierDef,
  type VariantDef,
} from '@systemcraft/domain';
import { parseConfigSchema, validateConfig } from './config-schema.js';
import { createPricingProvider, HOURS_PER_MONTH, toSafeMicroUsd } from './pricing.js';

// loadBundles(raw) (module 02 CAT-01): validates every catalog file, cross-checks references, computes the
// SHA-256 digest of each bundle over canonical JSON, derives `selectable` and prices the palette. Pure: the
// caller reads the files.

export interface RawBundles {
  catalog: Omit<CatalogBundle, 'digest'>;
  pricing: PricingSnapshot;
  assumptions: { version: string; entries: unknown[] };
  /** Card IDs that exist (module 10); a variant needs a covering card to be selectable. */
  cardIds: readonly string[];
}

export interface Selectability {
  selectable: boolean;
  reason?: string;
}

export type LoadResult =
  | {
      ok: true;
      bundles: Bundles;
      selectable: Record<string, Selectability>;
      palettePrices: PalettePrice[];
    }
  | { ok: false; issues: string[] };

const TIERED_FORMULAS = new Set(['cost.tierInstance', 'cost.cacheNodes']);
const METER_LABELS: Record<string, string> = {
  storage: 'storage',
  publicIPv4: 'public IPv4',
  replicas: 'read replicas',
  backupStorageGB: 'backups',
  io: 'I/O requests',
  durability: 'durability',
  dataIn: 'data written',
  ec2: 'EC2',
  emr: 'EMR charge',
};
const DEPLOYMENT_LABELS: Record<string, string> = {
  singleAz: 'Single-AZ',
  multiAzInstance: 'Multi-AZ instance',
  multiAzCluster: 'Multi-AZ DB cluster',
  regional: 'Regional',
};

const isTiered = (variant: VariantDef): boolean =>
  variant.meters.some((meter) => TIERED_FORMULAS.has(meter.quantityFormulaId));

function zodIssues(prefix: string, error: { issues: { path: PropertyKey[]; message: string }[] }) {
  return error.issues
    .slice(0, 20)
    .map((issue) => `${prefix}.${issue.path.map(String).join('.')}: ${issue.message}`);
}

function crossCheck(catalog: Omit<CatalogBundle, 'digest'>): string[] {
  const issues: string[] = [];
  const families = new Set(catalog.families.map((family) => family.id));
  const variants = new Map<string, VariantDef>();
  for (const variant of catalog.variants) {
    if (variants.has(variant.id)) issues.push(`Duplicate variant "${variant.id}"`);
    variants.set(variant.id, variant);
    if (!families.has(variant.family)) {
      issues.push(`${variant.id}: unknown family "${variant.family}"`);
    }
    const schema = parseConfigSchema(variant.configSchema);
    if (typeof schema === 'string') {
      issues.push(`${variant.id}: ${schema}`);
    } else {
      for (const issue of validateConfig(schema, variant.defaults, { partial: true })) {
        issues.push(`${variant.id}: default ${issue.field}: ${issue.message}`);
      }
    }
    const deployment = variant.defaults.deployment;
    if (
      typeof deployment === 'string' &&
      !variant.deployments?.some((entry) => entry.deployment === deployment)
    ) {
      issues.push(`${variant.id}: default deployment "${deployment}" is not defined`);
    }
  }
  const tierKeys = new Set<string>();
  for (const tier of catalog.tiers) {
    const key = `${tier.variant}/${tier.id}`;
    if (tierKeys.has(key)) issues.push(`Duplicate tier "${key}"`);
    tierKeys.add(key);
    if (!variants.has(tier.variant)) issues.push(`Tier ${key}: unknown variant`);
  }
  for (const variant of catalog.variants) {
    if (variant.defaultTier && !tierKeys.has(`${variant.id}/${variant.defaultTier}`)) {
      issues.push(`${variant.id}: default tier "${variant.defaultTier}" is not defined`);
    }
  }
  for (const [kind, entries] of [
    ['capacity', catalog.capacity],
    ['latency', catalog.latency],
  ] as const) {
    for (const entry of entries) {
      if (!variants.has(entry.variant)) issues.push(`${kind}: unknown variant "${entry.variant}"`);
      if (entry.tier && !tierKeys.has(`${entry.variant}/${entry.tier}`)) {
        issues.push(`${kind}: unknown tier "${entry.variant}/${entry.tier}"`);
      }
    }
  }
  for (const alias of catalog.variantAliases) {
    if (variants.has(alias.from))
      issues.push(`alias ${alias.from}: the retired variant still exists`);
    const target = variants.get(alias.to);
    if (!target) issues.push(`alias ${alias.from}: unknown target "${alias.to}"`);
    else if (target.family !== alias.type) {
      issues.push(
        `alias ${alias.from}: ${alias.to} belongs to "${target.family}", not "${alias.type}"`,
      );
    }
  }
  const moves = new Set(catalog.moves.map((move) => move.moveId));
  for (const swap of catalog.swapMatrix) {
    if (!moves.has(swap.moveId)) issues.push(`swap ${swap.from} → ${swap.to}: unknown move`);
  }
  return issues;
}

function selectability(
  variant: VariantDef,
  catalog: Omit<CatalogBundle, 'digest'>,
  prices: ReadonlySet<string>,
  cards: ReadonlySet<string>,
): Selectability {
  const fail = (reason: string): Selectability => ({ selectable: false, reason });
  if (variant.priority !== 'P0' && variant.priority !== 'P0-lite') {
    return fail(`Outside the delivery scope (${variant.priority})`);
  }
  if (variant.pendingBenchmarks?.length) {
    return fail(
      `Benchmark needed: AWS publishes no ${variant.pendingBenchmarks.join(' or ')} figure`,
    );
  }
  if (isTiered(variant) && !variant.defaultTier) return fail('No default tier');
  const isSource = variant.archetype.startsWith('source');
  if (!isSource && !catalog.capacity.some((entry) => entry.variant === variant.id)) {
    return fail('Capacity is not modelled yet');
  }
  if (!catalog.latency.some((entry) => entry.variant === variant.id && entry.retrievedAt)) {
    return fail('Latency is not modelled yet');
  }
  const missing = variant.meters.flatMap((meter) => meter.priceIds).filter((id) => !prices.has(id));
  if (missing.length > 0) return fail(`Price missing: ${missing.join(', ')}`);
  if (variant.durability === 'system_of_record' && !variant.deployments?.length) {
    return fail('No deployment options');
  }
  if (!cards.has(variant.cardId)) return fail('No component card');
  return { selectable: true };
}

const money = (unitPriceUsd: string): string => `$${unitPriceUsd}`;

function sourceOf(entry: PriceEntry, retrievedAt: string): PalettePrice['sources'][number] {
  return entry.origin === 'organiser_chart'
    ? {
        priceId: entry.priceId,
        origin: entry.origin,
        chartId: entry.chartIds[0],
        sourceUrl: entry.sourceUrl,
        retrievedAt,
      }
    : {
        priceId: entry.priceId,
        origin: entry.origin,
        sku: entry.sku,
        sourceUrl: entry.sourceUrl,
        retrievedAt,
      };
}

/** One palette row per variant with billable meters (CONTRACTS §5.3), never $0 for a missing price. */
export function palettePrice(
  variant: VariantDef,
  tiers: readonly TierDef[],
  pricing: PricingSnapshot,
): PalettePrice | undefined {
  if (variant.meters.length === 0) return undefined;
  const provider = createPricingProvider(pricing);
  const entryOf = (priceId: string): PriceEntry | undefined => {
    const entry = provider.price(priceId);
    return 'priceId' in entry ? entry : undefined;
  };

  const tieredMeter = variant.meters.find((meter) => TIERED_FORMULAS.has(meter.quantityFormulaId));
  if (tieredMeter && variant.defaultTier) {
    const tier = tiers.find((t) => t.variant === variant.id && t.id === variant.defaultTier);
    const priceId = tier?.priceIds.find((id) => tieredMeter.priceIds.includes(id));
    const deploymentId = variant.defaults.deployment;
    const deployment = variant.deployments?.find((d) => d.deployment === deploymentId);
    const factor = deployment?.billingFactor.instance ?? 1;
    const excluded = variant.meters
      .filter((meter) => meter !== tieredMeter)
      .filter((meter) => !(meter.meterId.startsWith('replica') && !variant.defaults.readReplicas))
      .map((meter) => METER_LABELS[meter.meterId] ?? meter.meterId);
    const basis = [
      `${String(HOURS_PER_MONTH)} h`,
      tieredMeter.quantityFormulaId === 'cost.cacheNodes' ? '1 node' : '1 instance',
      deployment
        ? `${DEPLOYMENT_LABELS[deployment.deployment] ?? deployment.deployment} (${String(factor)} × chart line)`
        : undefined,
      excluded.length ? `${excluded.join(', ')} excluded` : undefined,
    ]
      .filter(Boolean)
      .join(', ');
    const billed = priceId ? provider.bill(priceId, HOURS_PER_MONTH * factor) : undefined;
    if (!priceId || !billed?.ok) {
      return {
        variant: variant.id,
        tier: variant.defaultTier,
        basis,
        monthlyMicroUsd: null,
        missingPriceIds: [priceId ?? `${variant.defaultTier} (no price ID)`],
        sources: [],
      };
    }
    return {
      variant: variant.id,
      tier: variant.defaultTier,
      basis,
      monthlyMicroUsd: toSafeMicroUsd(billed.microUsd),
      sources: [sourceOf(billed.entry, pricing.retrievedAt)],
    };
  }

  if (tieredMeter) {
    return {
      variant: variant.id,
      tier: null,
      basis: 'priced per tier; no default tier',
      monthlyMicroUsd: null,
      sources: [],
    };
  }

  const priceIds = variant.meters.flatMap((meter) => meter.priceIds);
  const missing = priceIds.filter((id) => !entryOf(id));
  const entries = priceIds.map(entryOf).filter((entry): entry is PriceEntry => !!entry);
  const sources = entries.map((entry) => sourceOf(entry, pricing.retrievedAt));
  if (missing.length > 0) {
    return {
      variant: variant.id,
      tier: null,
      basis: 'usage-priced',
      monthlyMicroUsd: null,
      missingPriceIds: missing,
      sources,
    };
  }

  // Only fixed monthly meters: one unit of each for a 730-hour month.
  if (variant.meters.every((meter) => meter.quantityFormulaId === 'cost.fixedMonth')) {
    let total = 0n;
    for (const id of priceIds) {
      const billed = provider.bill(id, HOURS_PER_MONTH);
      if (billed.ok) total += billed.microUsd;
    }
    return {
      variant: variant.id,
      tier: null,
      basis: `${String(HOURS_PER_MONTH)} h, one of each`,
      monthlyMicroUsd: toSafeMicroUsd(total),
      sources,
    };
  }

  const rates = entries.map((entry) => {
    const paid = entry.tiers.find((tier) => tier.unitPriceUsd.replace(/[0.]/g, '') !== '');
    const free = entry.tiers[0].unitPriceUsd.replace(/[0.]/g, '') === '' && paid;
    const rate = `${money(paid?.unitPriceUsd ?? '0')} per ${entry.unit}`;
    return free ? `${rate} after ${String(paid.from)} free` : rate;
  });
  return {
    variant: variant.id,
    tier: null,
    basis: `usage-priced: ${rates.join('; ')}`,
    monthlyMicroUsd: null,
    sources,
  };
}

export function loadBundles(raw: RawBundles): LoadResult {
  const catalogParse = catalogBundleSchema.omit({ digest: true }).safeParse(raw.catalog);
  const pricingParse = pricingSnapshotSchema.safeParse(raw.pricing);
  const assumptionsParse = assumptionsBundleSchema
    .omit({ digest: true })
    .safeParse(raw.assumptions);
  const issues = [
    ...(catalogParse.success ? [] : zodIssues('catalog', catalogParse.error)),
    ...(pricingParse.success ? [] : zodIssues('pricing', pricingParse.error)),
    ...(assumptionsParse.success ? [] : zodIssues('assumptions', assumptionsParse.error)),
  ];
  if (!catalogParse.success || !pricingParse.success || !assumptionsParse.success) {
    return { ok: false, issues };
  }
  const catalog = catalogParse.data;
  const crossIssues = crossCheck(catalog);
  if (crossIssues.length > 0) return { ok: false, issues: crossIssues };

  const pricing = pricingParse.data;
  const bundles: Bundles = {
    catalog: { ...catalog, digest: hashCanonical(catalog) },
    pricing: { ...pricing, digest: hashCanonical(pricing) },
    assumptions: { ...assumptionsParse.data, digest: hashCanonical(assumptionsParse.data) },
  };

  const prices = new Set(pricing.prices.map((entry) => entry.priceId));
  const cards = new Set(raw.cardIds);
  const selectable = Object.fromEntries(
    catalog.variants.map((variant) => [variant.id, selectability(variant, catalog, prices, cards)]),
  );
  const palettePrices = catalog.variants
    .map((variant) => palettePrice(variant, catalog.tiers, pricing))
    .filter((row): row is PalettePrice => row !== undefined);

  return { ok: true, bundles, selectable, palettePrices };
}

/** The `GET /api/catalog` body (CONTRACTS §5.3). */
export function catalogResponse(loaded: Extract<LoadResult, { ok: true }>): CatalogResponse {
  const { catalog } = loaded.bundles;
  return {
    version: catalog.version,
    digest: catalog.digest,
    families: catalog.families,
    variants: catalog.variants.map((variant) => {
      const state = loaded.selectable[variant.id] ?? { selectable: false, reason: 'Unknown' };
      return state.selectable
        ? { ...variant, selectable: true }
        : { ...variant, selectable: false, unselectableReason: state.reason };
    }),
    tiers: catalog.tiers,
    palettePrices: loaded.palettePrices,
    swapMatrix: catalog.swapMatrix,
    edgeRules: catalog.edgeRules,
    moves: catalog.moves,
    variantAliases: catalog.variantAliases,
  };
}
