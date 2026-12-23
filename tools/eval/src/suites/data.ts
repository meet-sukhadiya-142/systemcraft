import { loadBundles, type RawBundles } from '@systemcraft/catalog';
import type { CapacityEntry, LatencyEntry, TierDef } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';

// `pnpm data:check` (module 02 CAT-03; ARCHITECTURE §13.1 T-04, T-05). Pure: the CLI reads the files.
// EVR-03 later wraps the same runner as `pnpm eval run --suite data`.

export interface DataCheckInput {
  raw: RawBundles;
  /** Variant IDs marked delivered in core/catalog/data/delivery.json. */
  delivered: readonly string[];
}

export interface DataCheckReport {
  failures: string[];
  counts: { prices: number; capacity: number; latency: number; delivered: number };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const URL = /^https:\/\/\S+$/;
/** Relative tolerance for lfMs + S₀ = baseMs; chart values like 1/30 ms are stored as rounded doubles. */
const EPSILON = 1e-9;

type Entry = CapacityEntry | LatencyEntry;
const where = (kind: string, entry: Entry) =>
  `${kind} ${entry.variant}${entry.tier ? `/${entry.tier}` : ''}`;

/** ARCHITECTURE §2.7 registry source rules (T-05). */
function sourceRules(kind: string, entry: Entry): string[] {
  const at = where(kind, entry);
  const failures: string[] = [];
  if (!DATE.test(entry.retrievedAt)) failures.push(`${at}: retrievedAt must be a YYYY-MM-DD date`);
  const rationale = entry.rationale?.trim() ?? '';
  switch (entry.sourceType) {
    case 'official_quota':
    case 'official_spec':
    case 'official_pricing_definition':
      if (!URL.test(entry.sourceUrl ?? ''))
        failures.push(`${at}: ${entry.sourceType} needs a direct https URL`);
      break;
    case 'derived_formula':
      if (!rationale) failures.push(`${at}: derived_formula needs a rationale naming its inputs`);
      break;
    case 'benchmark_assumption':
      if (!rationale)
        failures.push(`${at}: benchmark_assumption needs a rationale and workload profile`);
      break;
    case 'organiser_assumption':
      if (!/chart/i.test(rationale))
        failures.push(`${at}: organiser_assumption must name its chart row`);
      break;
    case 'user_input':
      failures.push(`${at}: user_input never belongs in the committed registry`);
      break;
  }
  return failures;
}

/** CONTRACTS §3.2: mmc → lfMs + S₀ = baseMs with S₀ = 1,000 × c ÷ full-speed capacity; delay → lfMs = baseMs. */
function chartLatency(
  entry: LatencyEntry,
  tiers: readonly TierDef[],
  capacity: readonly CapacityEntry[],
): string[] {
  const at = where('latency', entry);
  if (entry.lfMs < 0) return [`${at}: lfMs must be ≥ 0`];
  if (entry.baseMs === undefined) return [];
  if (entry.model === 'delay') {
    return entry.lfMs === entry.baseMs ? [] : [`${at}: delay model needs lfMs = baseMs`];
  }
  const covered = entry.tier
    ? tiers.filter((t) => t.variant === entry.variant && t.id === entry.tier)
    : tiers.filter((t) => t.variant === entry.variant);
  const targets: (TierDef | undefined)[] = covered.length > 0 ? covered : [undefined];
  const failures: string[] = [];
  for (const tier of targets) {
    const full = capacity.find(
      (c) =>
        c.variant === entry.variant &&
        c.tier === tier?.id &&
        c.dimension !== 'replicaOps' &&
        c.value !== undefined,
    );
    if (!full?.value) {
      failures.push(`${at}: no full-speed capacity for ${tier?.id ?? 'the variant'} to derive S₀`);
      continue;
    }
    const servers = tier?.vcpu ?? 1;
    const s0 = (1000 * servers) / full.value;
    if (Math.abs(entry.lfMs + s0 - entry.baseMs) > EPSILON * entry.baseMs) {
      failures.push(
        `${at}: lfMs ${String(entry.lfMs)} + S₀ ${String(s0)} ≠ baseMs ${String(entry.baseMs)}` +
          `${tier ? ` (tier ${tier.id})` : ''}`,
      );
    }
  }
  return failures;
}

export function checkData({ raw, delivered }: DataCheckInput): DataCheckReport {
  const { catalog, pricing } = raw;
  const counts = {
    prices: pricing.prices.length,
    capacity: catalog.capacity.length,
    latency: catalog.latency.length,
    delivered: delivered.length,
  };
  const loaded = loadBundles(raw);
  if (!loaded.ok) return { failures: loaded.issues.map((i) => `load: ${i}`), counts };

  const failures: string[] = [];

  // T-04: every price carries its URL, date, region, unit and pricing model, with ascending tiers.
  if (!DATE.test(pricing.retrievedAt))
    failures.push('pricing: retrievedAt must be a YYYY-MM-DD date');
  for (const price of pricing.prices) {
    const at = `price ${price.priceId}`;
    if (!URL.test(price.sourceUrl)) failures.push(`${at}: needs an https source URL`);
    if (!price.unit.trim()) failures.push(`${at}: needs a unit`);
    if (!price.pricingModel.trim()) failures.push(`${at}: needs a pricing model`);
    if (price.tiers[0]?.from !== 0) failures.push(`${at}: the first tier must start at 0`);
    for (let i = 1; i < price.tiers.length; i += 1) {
      if (price.tiers[i]!.from <= price.tiers[i - 1]!.from)
        failures.push(`${at}: tiers must ascend`);
    }
  }

  // T-05 and the chart-latency identity.
  for (const entry of catalog.capacity) {
    failures.push(...sourceRules('capacity', entry));
    if (entry.value === undefined && !entry.formulaId && !entry.rationale) {
      failures.push(
        `${where('capacity', entry)}: needs a value, a formula or an explicit "no modelled ceiling"`,
      );
    }
  }
  for (const entry of catalog.latency) {
    failures.push(...sourceRules('latency', entry));
    failures.push(...chartLatency(entry, catalog.tiers, catalog.capacity));
  }

  // Selectable check: every delivered entry is known and selectable.
  for (const id of delivered) {
    const state = loaded.selectable[id];
    if (!state) failures.push(`delivered ${id}: not in the catalog`);
    else if (!state.selectable)
      failures.push(`delivered ${id}: not selectable (${state.reason ?? '?'})`);
  }

  // Positive fixture graph: the I1 sample evaluates as valid and fully priced with this data.
  const result = evaluate({ doc: i1 }, loaded.bundles);
  if (!result.valid) {
    failures.push(`fixture I1: invalid (${result.issues.map((i) => i.code).join(', ')})`);
  } else if (result.cost.status !== 'AVAILABLE') {
    failures.push(`fixture I1: cost unavailable (${result.cost.reason.item})`);
  }
  return { failures, counts };
}
