import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolves files relative to backend/, both from source (tsx, Vitest) and from the tsup bundle in dist/, where shared
// code may sit in a chunk file rather than in the module that imported it.

const SERVER_PACKAGE = '@systemcraft/server';

function findServerRoot(start: string): string {
  let dir = start;
  for (;;) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      const parsed: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'name' in parsed &&
        parsed.name === SERVER_PACKAGE
      ) {
        return dir;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`Cannot find the ${SERVER_PACKAGE} package root above ${start}`);
    }
    dir = parent;
  }
}

const thisFile = fileURLToPath(import.meta.url);
/** True when running the TypeScript sources (tsx or Vitest) instead of the built bundle. */
export const RUNNING_FROM_SOURCE = thisFile.endsWith('.ts');
export const SERVER_ROOT = findServerRoot(dirname(thisFile));
const REPO_ROOT = join(SERVER_ROOT, '..');

export const PATHS = {
  serverRoot: SERVER_ROOT,
  /** The committed migrations: database/migrations from source, dist/migrations in the image (tsup copies them). */
  migrations: RUNNING_FROM_SOURCE
    ? join(REPO_ROOT, 'database', 'migrations')
    : join(SERVER_ROOT, 'dist', 'migrations'),
  worker: RUNNING_FROM_SOURCE
    ? join(SERVER_ROOT, 'src', 'core', 'compute', 'worker.ts')
    : join(SERVER_ROOT, 'dist', 'core', 'compute', 'worker.js'),
  manifest: join(SERVER_ROOT, 'bundles.manifest.json'),
  /** The SPA build (frontend/dist), copied next to the server in the image. */
  webDist: join(REPO_ROOT, 'frontend', 'dist'),
} as const;
