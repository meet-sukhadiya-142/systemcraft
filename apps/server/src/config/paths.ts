import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolves files relative to apps/server, both from source (tsx, Vitest) and from the tsup bundle in dist/, where
// shared code may sit in a chunk file rather than in the module that imported it.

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

const codeDir = join(SERVER_ROOT, RUNNING_FROM_SOURCE ? 'src' : 'dist');

export const PATHS = {
  serverRoot: SERVER_ROOT,
  migrations: join(codeDir, 'db', 'migrations'),
  worker: join(codeDir, 'compute', RUNNING_FROM_SOURCE ? 'worker.ts' : 'worker.js'),
  manifest: join(SERVER_ROOT, 'bundles.manifest.json'),
  /** The SPA build (apps/web/dist), copied next to the server in the image. */
  webDist: join(SERVER_ROOT, '..', 'web', 'dist'),
} as const;
