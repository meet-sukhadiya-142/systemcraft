// `pnpm pricing:build` writes the committed snapshot; `pnpm pricing:verify` rebuilds it, fails on any
// difference and checks that every price the catalog references exists (CAT-02, REPO §8).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { canonicalJson } from '@systemcraft/domain';
import { buildSnapshot, type PriceMap, type ReferenceRecord } from './build.js';

const data = fileURLToPath(new URL('../../../core/catalog/data/', import.meta.url));
const SNAPSHOT_ID = 'org-chart-2026-12-18';
const EFFECTIVE_DATE = '2026-12-18';
const CHART_URL = 'core/catalog/data/pricing/organiser-chart-2026-12-18.tsv';
const OUTPUT = `${data}pricing/${SNAPSHOT_ID}.json`;

const readJson = <T>(file: string): T => JSON.parse(readFileSync(`${data}${file}`, 'utf8')) as T;

function render(): string {
  const snapshot = buildSnapshot({
    snapshotId: SNAPSHOT_ID,
    effectiveDate: EFFECTIVE_DATE,
    chartUrl: CHART_URL,
    chartTsv: readFileSync(`${data}pricing/organiser-chart-2026-12-18.tsv`, 'utf8'),
    priceMap: readJson<PriceMap>('price-map.json'),
    reference: readJson<ReferenceRecord>('pricing/aws-reference-2026-12-17.json'),
  });
  return `${JSON.stringify(JSON.parse(canonicalJson(snapshot)), null, 2)}\n`;
}

function referencedPriceIds(): string[] {
  const variants = readJson<{ meters: { priceIds: string[] }[] }[]>('variants.json');
  const tiers = readJson<{ priceIds: string[] }[]>('tiers.json');
  return [
    ...new Set([
      ...variants.flatMap((variant) => variant.meters.flatMap((meter) => meter.priceIds)),
      ...tiers.flatMap((tier) => tier.priceIds),
    ]),
  ].sort();
}

function main(command: string | undefined): number {
  const text = render();
  if (command === 'build') {
    writeFileSync(OUTPUT, text);
    console.log(`Wrote ${SNAPSHOT_ID}.json`);
    return 0;
  }
  if (command !== 'verify') {
    console.error('Usage: pricing-snapshot build|verify');
    return 2;
  }
  const problems: string[] = [];
  let committed = '';
  try {
    committed = readFileSync(OUTPUT, 'utf8');
  } catch {
    problems.push(`${SNAPSHOT_ID}.json is missing; run pnpm pricing:build`);
  }
  if (committed && committed !== text) {
    problems.push(`${SNAPSHOT_ID}.json differs from its sources; run pnpm pricing:build`);
  }
  const priceIds = new Set(
    (JSON.parse(text) as { prices: { priceId: string }[] }).prices.map((p) => p.priceId),
  );
  for (const id of referencedPriceIds()) {
    if (!priceIds.has(id)) problems.push(`Catalog references missing price "${id}"`);
  }
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length === 0) console.log(`✓ ${SNAPSHOT_ID}: ${String(priceIds.size)} prices`);
  return problems.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv[2]);
