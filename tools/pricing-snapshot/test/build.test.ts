import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSnapshot, type PriceMap, type ReferenceRecord } from '../src/build.js';
import { basisFor, parseChart } from '../src/chart.js';

const data = new URL('../../../core/catalog/data/', import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, data), 'utf8');
const input = {
  snapshotId: 'org-chart-2026-12-18',
  effectiveDate: '2026-12-18',
  chartUrl: 'https://meet-sukhadiya-142.github.io/systemcraft/pricing.html#chart',
  chartTsv: read('pricing/organiser-chart-2026-12-18.tsv'),
  priceMap: JSON.parse(read('price-map.json')) as PriceMap,
  reference: JSON.parse(read('pricing/aws-reference-2026-12-17.json')) as ReferenceRecord,
};
const HEADER = 'chartId\tusd\tper\trps\tms\tcondition';

describe('organiser chart', () => {
  it('parses all 71 rows with numeric capacity and latency', () => {
    const rows = parseChart(input.chartTsv);
    expect(rows).toHaveLength(71);
    expect(rows.find((row) => row.chartId === 'lb.medium')).toEqual({
      chartId: 'lb.medium',
      usd: '45.63',
      per: 'instance-month',
      rps: 5000,
      ms: 1,
      condition: 'Load balancer · 5 LCUs',
    });
    expect(rows.find((row) => row.chartId === 'sql.storage')?.rps).toBeUndefined();
  });

  it('rejects a bad header, a duplicate id and a non-decimal price', () => {
    expect(() => parseChart('id\tusd\n')).toThrow(/header/);
    const row = 'lb.small\t22.27\tinstance-month\t1,000\t1\tx';
    expect(() => parseChart(`${HEADER}\n${row}\n${row}\n`)).toThrow(/duplicate/);
    expect(() => parseChart(`${HEADER}\nlb.small\t$22\tinstance-month\t—\t—\tx\n`)).toThrow(
      /price/,
    );
  });

  it('maps every chart unit to a billing basis', () => {
    expect(basisFor('GB-month')).toEqual({ kind: 'gbMonth' });
    expect(basisFor('GB out')).toEqual({ kind: 'gb' });
    expect(basisFor('shard-month')).toEqual({ kind: 'resourceMonth' });
    expect(basisFor('vCPU-hour')).toEqual({ kind: 'resourceHour' });
    expect(basisFor('1M HTTP requests')).toEqual({ kind: 'perCount', size: 1000000 });
    expect(basisFor('1,000 emails')).toEqual({ kind: 'perCount', size: 1000 });
    expect(basisFor('monthly active user')).toEqual({ kind: 'perCount', size: 1 });
    expect(() => basisFor('per fortnight')).toThrow(/basis/);
  });
});

describe('snapshot builder', () => {
  const snapshot = buildSnapshot(input);
  const price = (id: string) => snapshot.prices.find((entry) => entry.priceId === id);

  it('has 70 chart prices plus 126 AWS reference prices (D-47), sorted by id', () => {
    expect(snapshot.prices).toHaveLength(196);
    const ids = snapshot.prices.map((entry) => entry.priceId);
    expect(ids).toEqual([...ids].sort());
    expect(snapshot.prices.filter((entry) => entry.origin === 'aws_reference')).toHaveLength(126);
  });

  it('merges the API gateway rows into one tiered price', () => {
    expect(price('chart.apigw')).toMatchObject({
      chartIds: ['apigw.tier1', 'apigw.tier2'],
      tiers: [
        { from: 0, unitPriceUsd: '1.00' },
        { from: 300, unitPriceUsd: '0.90' },
      ],
    });
    expect(price('chart.apigw.tier1')).toBeUndefined();
  });

  it('models free allowances as a zero-priced first tier', () => {
    expect(price('chart.scheduler')?.tiers).toEqual([
      { from: 0, unitPriceUsd: '0' },
      { from: 14, unitPriceUsd: '1.00' },
    ]);
    expect(price('chart.auth')?.tiers).toEqual([
      { from: 0, unitPriceUsd: '0' },
      { from: 10000, unitPriceUsd: '0.02' },
    ]);
  });

  it('is deterministic and records source digests', () => {
    expect(JSON.stringify(buildSnapshot(input))).toBe(JSON.stringify(snapshot));
    const kinds = snapshot.sources.map((source) => source.kind);
    expect(kinds[0]).toBe('organiser_chart');
    expect(kinds.slice(1).every((kind) => kind === 'aws_offer')).toBe(true);
    expect(snapshot.sources.every((source) => /^[0-9a-f]{64}$/.test(source.sha256))).toBe(true);
  });

  it('fails on a merged row that does not exist', () => {
    const priceMap = { ...input.priceMap, merged: { 'chart.x': ['nope'] } };
    expect(() => buildSnapshot({ ...input, priceMap })).toThrow(/unknown chart row/);
  });
});
