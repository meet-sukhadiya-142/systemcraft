import type { CatalogResponse } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { bundles, runI1 } from '@/workers/testing';
import { deriveCanvas } from '../canvas/derive';
import { assumptionTargets } from './assumptionTargets';
import { indexCatalog } from './catalog';

// Pointing at an assumption lights the parts of the design it is about (the sample: gateway, load balancer,
// app service, Redis cache and PostgreSQL).

const index = indexCatalog({
  ...bundles.catalog,
  variants: bundles.catalog.variants.map((v) => ({ ...v, selectable: true })),
  palettePrices: [],
} as unknown as CatalogResponse);

describe('assumption targets', () => {
  const { doc, result } = runI1();

  it('B-ASM-01: a family key is about that family’s components', () => {
    expect(assumptionTargets('rdbms.readsPerVcpu', doc, index)).toMatchObject({
      nodeIds: ['db'],
      scope: 'components',
    });
    expect(assumptionTargets('cache.memoryWarnShare', doc, index).nodeIds).toEqual(['cache']);
    expect(assumptionTargets('compute.cpuMsPerRequest', doc, index).nodeIds).toEqual(['app']);
  });

  it('B-ASM-02: edge keys are about every connection, and workload keys about the whole design', () => {
    const edges = assumptionTargets('edge.hopLatencyMs', doc, index);
    expect(edges).toMatchObject({ nodeIds: [], scope: 'connections' });
    expect(edges.edgeIds).toHaveLength(doc.edges.length);
    expect(assumptionTargets('workload.payloadKB', doc, index)).toEqual({
      nodeIds: [],
      edgeIds: [],
      scope: 'design',
    });
  });

  it('B-ASM-03: a key for a component the design does not have finds nothing', () => {
    expect(assumptionTargets('cdn.edgeHitRatio', doc, index).nodeIds).toEqual([]);
  });

  it('B-ASM-04: the canvas lights the spotlit component and dims the others, and nothing else changes', () => {
    const preview = { result, shown: result, previous: null, stale: false };
    const lit = deriveCanvas(doc, index, preview, 'baseline', null, {
      nodeIds: ['db'],
      edgeIds: [],
    });
    expect(lit.nodes.get('db')).toMatchObject({ spotlit: true, dimmed: false });
    expect(lit.nodes.get('cache')).toMatchObject({ spotlit: false, dimmed: true });
    const none = deriveCanvas(doc, index, preview, 'baseline', null, { nodeIds: [], edgeIds: [] });
    expect([...none.nodes.values()].some((n) => n.dimmed || n.spotlit)).toBe(false);
  });
});
