import type { UnitBasis } from '@systemcraft/domain';

// One row of the organiser chart TSV (docs/pricing.html, transcribed by hand).
export interface ChartRow {
  chartId: string;
  usd: string;
  per: string;
  rps: number | undefined;
  ms: number | undefined;
  condition: string;
}

const HEADER = ['chartId', 'usd', 'per', 'rps', 'ms', 'condition'];
const NONE = '—';

const optionalNumber = (cell: string, where: string): number | undefined => {
  if (cell === NONE) return undefined;
  const value = Number(cell.replaceAll(',', ''));
  if (!Number.isFinite(value)) throw new Error(`${where}: "${cell}" is not a number`);
  return value;
};

export function parseChart(tsv: string): ChartRow[] {
  const lines = tsv.split('\n').filter((line) => line.trim() !== '');
  const [header, ...body] = lines;
  if (header?.split('\t').join(',') !== HEADER.join(',')) {
    throw new Error(`Chart header must be: ${HEADER.join(' · ')}`);
  }
  const seen = new Set<string>();
  return body.map((line, index) => {
    const cells = line.split('\t').map((cell) => cell.trim());
    const where = `Chart line ${String(index + 2)}`;
    if (cells.length !== HEADER.length) throw new Error(`${where}: expected 6 columns`);
    const [chartId = '', usd = '', per = '', rps = '', ms = '', condition = ''] = cells;
    if (!/^[a-z0-9]+(\.[a-z0-9]+)*$/.test(chartId))
      throw new Error(`${where}: bad id "${chartId}"`);
    if (seen.has(chartId)) throw new Error(`${where}: duplicate id "${chartId}"`);
    seen.add(chartId);
    if (!/^\d+(\.\d+)?$/.test(usd)) throw new Error(`${where}: bad price "${usd}"`);
    return {
      chartId,
      usd,
      per,
      rps: optionalNumber(rps, where),
      ms: optionalNumber(ms, where),
      condition,
    };
  });
}

// The chart's unit column decides how a quantity is billed (CONTRACTS §3.2 UnitBasis).
export function basisFor(per: string): UnitBasis {
  if (per === 'GB-month') return { kind: 'gbMonth' };
  if (per === 'GB' || per === 'GB out' || per === 'GB ingested') return { kind: 'gb' };
  if (per.endsWith('-month')) return { kind: 'resourceMonth' };
  if (per.endsWith('-hour')) return { kind: 'resourceHour' };
  if (per.startsWith('1M ')) return { kind: 'perCount', size: 1000000 };
  if (per.startsWith('1,000 ')) return { kind: 'perCount', size: 1000 };
  if (per === 'monthly active user') return { kind: 'perCount', size: 1 };
  throw new Error(`No unit basis for chart unit "${per}"`);
}
