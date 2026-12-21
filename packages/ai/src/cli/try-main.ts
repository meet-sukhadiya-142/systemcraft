import { runTry } from './try.js';

// Entry point of `pnpm llm:try` (root package.json, tsx with the root .env): see try.ts.
process.exitCode = await runTry(process.argv.slice(2), process.env, {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
});
