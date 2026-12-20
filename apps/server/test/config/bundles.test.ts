import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '@systemcraft/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  formatManifest,
  manifestFor,
  readManifest,
  verifyBundles,
} from '../../src/config/bundles.js';
import { fixtureLoadedBundles } from '../support/bundles.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sc-manifest-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function manifestFile(name: string, text: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, text);
  return path;
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected an error');
}

describe('bundle manifest gate (server start)', () => {
  it('starts with the manifest that bundles:manifest writes for the same bundles', async () => {
    const loaded = fixtureLoadedBundles();
    const path = await manifestFile('ok.json', formatManifest(manifestFor(loaded)));

    const verified = verifyBundles(loaded, await readManifest(path));

    expect(verified.manifest).toEqual(manifestFor(loaded));
    expect(verified.previewBundle.version).toMatch(/^pb-[0-9a-f]{12}$/);
  });

  it('refuses any version or digest difference and names each field', () => {
    const loaded = fixtureLoadedBundles();
    const committed = manifestFor(loaded);
    const stale = {
      ...committed,
      engine: 'engine-other',
      digests: { ...committed.digests, pricing: 'f'.repeat(64), extra: '0'.repeat(64) },
    };

    const error = thrown(() => verifyBundles(loaded, stale));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'E_BUNDLE_MISSING',
      details: [{ field: '/engine' }, { field: '/digests/extra' }, { field: '/digests/pricing' }],
    });
  });

  it('refuses a missing manifest', async () => {
    await expect(readManifest(join(dir, 'absent.json'))).rejects.toMatchObject({
      code: 'E_BUNDLE_MISSING',
      message: 'bundles.manifest.json is missing; run pnpm bundles:manifest',
    });
  });

  it.each([
    ['not valid JSON', '<<<<<<< HEAD\n{}\n', 'bundles.manifest.json is not valid JSON'],
    [
      'not a BundleManifest',
      '{"engine":"engine-fixture-d1"}\n',
      'bundles.manifest.json does not match BundleManifest',
    ],
  ])('refuses a manifest that is %s', async (name, text, message) => {
    const path = await manifestFile(`${name.replaceAll(' ', '-')}.json`, text);

    await expect(readManifest(path)).rejects.toMatchObject({ code: 'E_BUNDLE_MISSING', message });
  });
});
