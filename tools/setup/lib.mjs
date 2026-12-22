// Shared helpers for setup, doctor and dev. Plain Node with no dependencies, so they run before
// `pnpm install` and on every OS.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const TOOLCHAIN = join(ROOT, '.toolchain');
export const ENV_FILE = join(ROOT, '.env');
export const PUBLIC_REGISTRY = 'https://registry.npmjs.org/';
export const isWindows = process.platform === 'win32';

// The commands to suggest in hints, for the scripts of this platform.
export const commands = isWindows
  ? {
      setup: '.\\scripts\\setup.ps1',
      dev: '.\\scripts\\dev.ps1',
      run: '.\\scripts\\dev.ps1 -Run',
      teardown: '.\\scripts\\teardown.ps1',
      shellEnv: '. .\\.toolchain\\env.ps1',
    }
  : {
      setup: './scripts/setup.sh',
      dev: './scripts/dev.sh',
      run: './scripts/dev.sh --run',
      teardown: './scripts/teardown.sh',
      shellEnv: 'source .toolchain/env.sh',
    };

export const pinned = {
  node: readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, ''),
  pnpm: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).packageManager.split('@')[1],
};

// Terminal styling, matching scripts/lib/ui.sh: colour only on a terminal and never with NO_COLOR.
const useColour = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
const colour = (code) => (text) => (useColour ? `\x1b[${code}m${text}\x1b[0m` : String(text));
export const bold = colour('1');
export const dim = colour('2');
export const red = colour('31');
export const green = colour('32');
export const yellow = colour('33');
export const blue = colour('34');
export const magenta = colour('35');
export const cyan = colour('36');

const unicode = isWindowsTerminalUnicode();
function isWindowsTerminalUnicode() {
  if (process.platform !== 'win32') return true;
  return Boolean(process.env.WT_SESSION || process.env.TERM_PROGRAM === 'vscode');
}
export const symbols = unicode
  ? { ok: '✔', fail: '✖', warn: '▲', info: '●', arrow: '➜', line: '─', brand: '◆' }
  : { ok: 'ok', fail: 'x', warn: '!', info: '*', arrow: '->', line: '-', brand: '*' };

// Steps continue the numbering of the bootstrap script that started this process.
let stepNumber = Number(process.env.SYSTEMCRAFT_UI_STEP || 0);
const stepTotal = Number(process.env.SYSTEMCRAFT_UI_TOTAL || 0);
const startedAt = Number(process.env.SYSTEMCRAFT_UI_START || 0) * 1000 || Date.now();

export const rule = () => console.log(dim(symbols.line.repeat(60)));
export function banner(title, subtitle) {
  console.log();
  rule();
  console.log(`  ${bold(magenta(`${symbols.brand} SystemCraft`))}  ${bold(title)}`);
  if (subtitle) console.log(`  ${dim(subtitle)}`);
  rule();
}
export function step(text) {
  stepNumber += 1;
  const counter = stepTotal ? `${stepNumber}/${stepTotal}` : String(stepNumber);
  console.log(`\n${bold(blue(`[${counter}]`))} ${bold(text)}`);
}
export const ok = (text) => console.log(`  ${green(symbols.ok)} ${text}`);
export const info = (text) => console.log(`  ${cyan(symbols.info)} ${text}`);
export const warn = (text) => console.log(`  ${yellow(`${symbols.warn} ${text}`)}`);
export const hint = (text) => console.log(`    ${dim(`${symbols.arrow} ${text}`)}`);
export const error = (text) => console.error(`  ${red(symbols.fail)} ${red(text)}`);
export const elapsed = () => `${Math.round((Date.now() - startedAt) / 1000)}s`;

/** A closing summary between two rules; `tone` is 'ok' or 'fail'. */
export function box(title, lines, tone = 'ok') {
  console.log();
  rule();
  console.log(`  ${bold((tone === 'ok' ? green : red)(title))}`);
  for (const line of lines) console.log(`  ${line}`);
  rule();
  console.log();
}

/** Prints the error with its hints and exits 1. */
export function fail(message, ...hints) {
  error(message);
  for (const text of hints) hint(text);
  console.log();
  process.exit(1);
}

/** Runs a command, inheriting the terminal. pnpm is a .cmd shim on Windows, so it needs a shell there. */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWindows,
    ...options,
  });
  return result.status ?? 1;
}

export function output(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', shell: isWindows });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** The root .env merged under the real environment (the environment wins, as with node --env-file). */
export function loadEnv() {
  const fromFile = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
  return { ...fromFile, ...process.env };
}

export function embeddedDb(env) {
  const dir = resolve(ROOT, env.EMBEDDED_PG_DIR || '.toolchain/pgdata');
  return {
    dir,
    passwordFile: `${dir}.password`,
    port: Number(env.EMBEDDED_PG_PORT || 5432),
    initialised: existsSync(join(dir, 'PG_VERSION')),
    // Unset DATABASE_URL on APP_ENV=local means the embedded PostgreSQL (PLT-FR-21)
    wanted: (env.APP_ENV || 'local') === 'local' && !env.DATABASE_URL,
  };
}

export function portFree(port, host = '127.0.0.1') {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen(port, host, () => server.close(() => done(true)));
  });
}
