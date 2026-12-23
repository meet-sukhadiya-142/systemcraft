import { createDb } from '@systemcraft/db';
import { openLedger } from './tracing/ledger.js';

// Module 08 JOB-FR-17, cutover step 5 (PLT-10): the one idempotent T1 opening entry, before any paid call.
//   node dist/modules/jobs/ledger-opening.js --micro-usd <n> --status settled|unknown --source <probe report ref>
// A second run prints the existing row and changes nothing. Reads only DATABASE_URL.

const USAGE =
  'usage: ledger-opening --micro-usd <n> --status settled|unknown --source "<probe report reference>"';
const out = (line: string) => process.stdout.write(`${line}\n`);
const fail = (line: string): never => {
  process.stderr.write(`[ledger-opening] ${line}\n`);
  process.exit(2);
};

function option(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? undefined : process.argv[index + 1];
  if (value === undefined || value.startsWith('--')) return fail(`${name} is required\n${USAGE}`);
  return value;
}

const microUsd = Number(option('--micro-usd'));
const status = option('--status');
const source = option('--source');
if (!Number.isSafeInteger(microUsd) || microUsd < 0) fail('--micro-usd must be a whole number ≥ 0');
if (status !== 'settled' && status !== 'unknown') fail('--status must be settled or unknown');
const url = process.env.DATABASE_URL ?? fail('DATABASE_URL is not set');

const handle = createDb(url, { max: 1 });
try {
  const row = await openLedger(handle.db, {
    microUsd,
    status: status === 'settled' ? 'settled' : 'unknown',
    source,
  });
  out(
    `${row.created ? 'opening row created' : 'opening row already exists (unchanged)'}: ` +
      `${row.id} ${row.microUsd} micro-USD ${row.status} source=${row.source ?? '-'}`,
  );
} catch (error) {
  fail(`failed: ${error instanceof Error ? error.message : 'unknown error'}`);
} finally {
  await handle.close();
}
