import { loadKnowledge } from '../src/load.js';
import { rawFromDisk } from './disk.js';

// `pnpm knowledge:check` (and `pnpm --filter @systemcraft/knowledge run cards:check`): loads every data file from disk
// with the bundle validation rules and prints the errors, the anchor warnings and the review gaps. Exit 1 on errors.

const out = (line = '') => process.stdout.write(`${line}\n`);
const loaded = loadKnowledge(rawFromDisk());
if (!loaded.ok) {
  for (const issue of loaded.issues) process.stderr.write(`✖ ${issue}\n`);
  process.stderr.write(`knowledge check failed: ${loaded.issues.length} problem(s)\n`);
  process.exit(1);
}
const { knowledge, authored, excluded, warnings } = loaded;
const facts = authored.reduce((n, c) => n + c.facts.length, 0);
out(
  `✔ knowledge ${knowledge.version} loads: ${authored.length} cards (${facts} facts), digest ${knowledge.digest.slice(0, 12)}`,
);
out(`  ${knowledge.cards.length} approved; ${excluded.length} excluded until reviewed`);
for (const e of excluded) out(`  · ${e.cardId}: ${e.reason}`);
if (warnings.length > 0) {
  out(
    `  ${warnings.length} source(s) without a section anchor (the reviewer confirms the page has none):`,
  );
  for (const w of warnings) out(`  · ${w}`);
}
