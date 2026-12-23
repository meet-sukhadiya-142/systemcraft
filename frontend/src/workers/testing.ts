import type {
  ArchitectureDoc,
  Bundles,
  EngineResult,
  PreviewBundle,
  ValidResult,
} from '@systemcraft/domain';
import i1Json from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import bundleJson from '@systemcraft/domain/fixtures/api/preview-bundle.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';

// Test support for module 05: the committed I1 and preview-bundle fixtures and real engine results.
// Only tests import this file.

/** The committed check-12 fixture, exactly as GET /api/preview-bundle serves it. */
export const previewBundle = bundleJson as unknown as PreviewBundle;
export const bundles: Bundles = previewBundle.bundles;

export const i1 = (): ArchitectureDoc => structuredClone(i1Json) as ArchitectureDoc;

export function valid(result: EngineResult): ValidResult {
  if (!result.valid) throw new Error(`Expected a valid result: ${JSON.stringify(result.issues)}`);
  return result;
}

/** I1 through the real engine, after an optional change to the document. */
export function runI1(change?: (doc: ArchitectureDoc) => void): {
  doc: ArchitectureDoc;
  result: ValidResult;
} {
  const doc = i1();
  change?.(doc);
  return { doc, result: valid(evaluate({ doc }, bundles)) };
}

export const node = (doc: ArchitectureDoc, id: string) => {
  const found = doc.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`No node ${id}`);
  return found;
};

/** A generated 100-node graph: ingress, then 48 app services each with its own cache, one database. */
export function hundredNodeDoc(): ArchitectureDoc {
  const doc = i1();
  const keep = new Set(['client', 'gw', 'lb', 'db']);
  doc.nodes = doc.nodes.filter((n) => keep.has(n.id));
  doc.edges = doc.edges.filter((e) => e.id === 'client__gw' || e.id === 'gw__lb');
  node(doc, 'db').tier = 'sql.large';
  doc.layout = {};
  for (let i = 1; i <= 48; i += 1) {
    const n = String(i).padStart(2, '0');
    doc.nodes.push(
      {
        id: `app-${n}`,
        type: 'compute',
        variant: 'compute.fargate',
        label: `App ${n}`,
        tier: 'compute.medium',
        config: { replicas: 1 },
      },
      {
        id: `cache-${n}`,
        type: 'cache',
        variant: 'cache.redis',
        label: `Cache ${n}`,
        tier: 'cache.medium',
        config: { shards: 1, replicasPerShard: 1, hitRatio: 0.9, writePolicy: 'invalidate' },
      },
    );
    doc.edges.push(
      { id: `lb__app-${n}`, source: 'lb', target: `app-${n}`, mode: 'sync', carries: 'both' },
      {
        id: `app-${n}__cache-${n}`,
        source: `app-${n}`,
        target: `cache-${n}`,
        mode: 'sync',
        carries: 'reads',
      },
      {
        id: `cache-${n}__db`,
        source: `cache-${n}`,
        target: 'db',
        mode: 'sync',
        carries: 'reads',
      },
      { id: `app-${n}__db`, source: `app-${n}`, target: 'db', mode: 'sync', carries: 'writes' },
    );
  }
  return doc;
}
