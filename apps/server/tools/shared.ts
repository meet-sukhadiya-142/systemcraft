import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { SERVER_ROOT } from '../src/config/paths.js';

// Shared by the generators behind `pnpm openapi:gen`, `pnpm bundles:manifest` and `pnpm fixtures:api`. Each writes
// committed files; with --check it writes nothing and exits 1 when a committed file differs (REPO §8 stage 9).

export const REPOSITORY_ROOT = join(SERVER_ROOT, '..', '..');

export const CHECK = process.argv.slice(2).includes('--check');

export function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function complain(line: string): void {
  process.stderr.write(`${line}\n`);
}

export function display(path: string): string {
  return relative(REPOSITORY_ROOT, path).replaceAll('\\', '/');
}

/** Two-space JSON with a final newline, the form every generated file is committed in. */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function readIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/** Writes `text` to `path`, or with --check reports whether the committed copy differs. Returns true when fresh. */
export async function emit(path: string, text: string): Promise<boolean> {
  const committed = await readIfPresent(path);
  // A Windows checkout without .gitattributes could hold CRLF; compare content, not line endings.
  const fresh = committed !== null && committed.replaceAll('\r\n', '\n') === text;
  if (CHECK) {
    if (!fresh) {
      complain(`${display(path)} is ${committed === null ? 'missing' : 'stale'}`);
    }
    return fresh;
  }
  if (!fresh) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, 'utf8');
    say(`wrote ${display(path)}`);
  }
  return true;
}

/** Runs a generator and sets the exit code; stale files under --check name the command that refreshes them. */
export function run(command: string, body: () => Promise<boolean>): void {
  body().then(
    (fresh) => {
      if (!fresh) {
        complain(`Run pnpm ${command} and commit the result.`);
        process.exitCode = 1;
      }
    },
    (error: unknown) => {
      complain(`pnpm ${command} failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    },
  );
}
