import { AppError, type ArchitectureExport, type BundleManifest } from '@systemcraft/domain';

// CONTRACTS §5.11 import checks that run before any evaluation: the file must name the bundles this image
// carries (never substitute a newer price or tier) and only known variants.

const VERSION_KEYS = ['engine', 'catalog', 'pricingSnapshot', 'assumptions', 'knowledge'] as const;

export function checkBundles(file: ArchitectureExport, manifest: BundleManifest): void {
  for (const key of VERSION_KEYS) {
    if (file.versions[key] !== manifest[key]) {
      throw new AppError(
        'E_BUNDLE_MISSING',
        `This server has no ${key} bundle "${file.versions[key]}" (it carries "${manifest[key]}").`,
        { details: [{ field: `/file/versions/${key}`, expected: manifest[key] }] },
      );
    }
  }
  for (const [name, digest] of Object.entries(file.digests)) {
    if (manifest.digests[name] !== digest) {
      throw new AppError(
        'E_BUNDLE_MISSING',
        `The ${name} bundle digest does not match this server.`,
        {
          details: [{ field: `/file/digests/${name}` }],
        },
      );
    }
  }
  if (file.doc.settings.pricingSnapshotId !== manifest.pricingSnapshot) {
    throw new AppError(
      'E_BUNDLE_MISSING',
      `This server has no pricing snapshot "${file.doc.settings.pricingSnapshotId}".`,
      {
        details: [
          { field: '/file/doc/settings/pricingSnapshotId', expected: manifest.pricingSnapshot },
        ],
      },
    );
  }
}

/** Edit distance between two short IDs (two-row dynamic programme). */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        prev[j]! + 1,
        row[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length]!;
}

export function nearestVariant(id: string, known: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestScore = Infinity;
  for (const candidate of known) {
    const score = distance(id, candidate);
    if (score < bestScore || (score === bestScore && best !== undefined && candidate < best)) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export function checkVariants(file: ArchitectureExport, known: readonly string[]): void {
  const set = new Set(known);
  file.doc.nodes.forEach((node, index) => {
    if (set.has(node.variant)) return;
    const suggestion = nearestVariant(node.variant, known);
    throw new AppError(
      'E_UNKNOWN_VARIANT',
      `Node "${node.id}" uses an unknown component "${node.variant}"${suggestion ? `; did you mean "${suggestion}"?` : ''}.`,
      {
        details: [
          {
            field: `/file/doc/nodes/${index}/variant`,
            ...(suggestion ? { suggestion } : {}),
          },
        ],
      },
    );
  });
}
