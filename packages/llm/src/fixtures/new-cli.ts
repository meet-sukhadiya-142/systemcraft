import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixturesNew } from './new.js';

// Entry point of `pnpm fixtures:new <task> <scenarioId>` (root package.json), run with tsx on every platform.
const root = new URL('../../../../fixtures/llm/', import.meta.url);
const result = fixturesNew(process.argv.slice(2), {
  exists: (path) => existsSync(new URL(path, root)),
  write: (path, text) => {
    const file = fileURLToPath(new URL(path, root));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: 'wx' });
  },
});
if (result.ok) {
  process.stdout.write(`Wrote ${result.path}\n`);
} else {
  process.stderr.write(`${result.error}\n`);
  process.exitCode = 1;
}
