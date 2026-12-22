import { readFileSync } from 'node:fs';
import { defaultRawBundles } from '@systemcraft/catalog';
import { checkData } from './suites/data.js';

// `pnpm data:check`: exits 1 with one line per failure.
const delivery = JSON.parse(
  readFileSync(new URL('../../../core/catalog/data/delivery.json', import.meta.url), 'utf8'),
) as { delivered: string[] };
const { failures, counts } = checkData({ raw: defaultRawBundles(), delivered: delivery.delivered });
const summary =
  `${String(counts.prices)} prices, ${String(counts.capacity)} capacity and ` +
  `${String(counts.latency)} latency entries, ${String(counts.delivered)} delivered variants`;
if (failures.length > 0) {
  for (const failure of failures) process.stderr.write(`✖ ${failure}\n`);
  process.stderr.write(`data check failed: ${String(failures.length)} problem(s) in ${summary}\n`);
  process.exit(1);
}
process.stdout.write(`✔ data check passed: ${summary}\n`);
