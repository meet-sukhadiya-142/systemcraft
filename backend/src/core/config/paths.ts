import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The image keeps the monorepo layout (/app/backend/dist, /app/frontend/dist, /app/database/migrations),
// so these paths are the same from src (tsx) and from the tsup bundle in dist.
function findBackendRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      const { name } = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string };
      if (name === '@systemcraft/server') return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error('Cannot find the @systemcraft/server package root');
    dir = parent;
  }
}

const root = findBackendRoot();
const compiled = fileURLToPath(import.meta.url).endsWith('.js');

export const paths = {
  backend: root,
  migrations: join(root, '..', 'database', 'migrations'),
  webDist: join(root, '..', 'frontend', 'dist'),
  bundlesManifest: join(root, 'bundles.manifest.json'),
  /** CONTRACTS §10 check 12: the body of GET /api/preview-bundle, written by `pnpm bundles:manifest`. */
  previewBundleFixture: join(
    root,
    '..',
    'core',
    'domain',
    'fixtures',
    'api',
    'preview-bundle.json',
  ),
  /** True when running the tsup bundle rather than TypeScript sources through tsx or Vitest. */
  compiled,
  /** D-50: the Crest gateway's public CA certificates, committed so every deployment trusts the gateway. */
  crestCa: join(root, '..', 'infra', 'certs', 'crest-gateway-ca.pem'),
  /** Versioned prompt files (module 11); the build copies them next to the server bundle. */
  prompts: compiled
    ? join(root, 'dist', 'prompts')
    : join(root, '..', 'ai', 'pipelines', 'prompts'),
};
