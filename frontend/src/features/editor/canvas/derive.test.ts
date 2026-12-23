import type { CatalogResponse, NodeMetrics, ValidResult } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { ringOf } from '@/features/results';
import { bundles, i1, node, runI1 } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { type CanvasPreview, deriveCanvas, edgeLabel } from './derive';

const index = indexCatalog({
  ...bundles.catalog,
  variants: bundles.catalog.variants.map((v) => ({ ...v, selectable: true })),
  palettePrices: [],
} as unknown as CatalogResponse);

const preview = (shown: ValidResult, previous: ValidResult | null = null): CanvasPreview => ({
  result: shown,
  shown,
  previous,
  stale: false,
});

const metrics = (patch: Partial<NodeMetrics>): NodeMetrics => ({
  offered: { readRps: 0, writeRps: 0, bytesPerSec: 0 },
  capacity: {},
  utilisation: {},
  rho: 0,
  health: 'idle',
  model: 'delay',
  latencyMs: {},
  ceilingEntryRps: 'unbounded',
  ...patch,
});

describe('RES-02 health visuals and path overlays', () => {
  it('RES-02 S-I1: PostgreSQL shows "80% cpu · Warning"', () => {
    const { doc, result } = runI1();
    const db = deriveCanvas(doc, index, preview(result), 'baseline', null).nodes.get('db')!;
    expect(db.healthText).toBe('80% cpu · Warning');
    expect(db.ring).toEqual({ kind: 'value', rho: 0.8 });
    expect(db.rhoPointer).toBe('/regimes/baseline/nodes/db/rho');
    expect(db.unstable).toBe(false);
  });

  it('RES-02: a 60% cache hit ratio shows "104% cpu · Critical" with unstable latency, worse than before', () => {
    const before = runI1().result;
    const { doc, result } = runI1((d) => void (node(d, 'cache').config['hitRatio'] = 0.6));
    const db = deriveCanvas(doc, index, preview(result, before), 'baseline', null).nodes.get('db')!;
    expect(db.healthText).toBe('104% cpu · Critical');
    expect(db.unstable).toBe(true);
    expect(db.worsened).toEqual({ from: 'warning', to: 'critical' });
  });

  it('RES-01 done when: RPS 1,000 → 3,000 on I1 recolours App and PostgreSQL to Critical', () => {
    const before = runI1().result;
    const { doc, result } = runI1((d) => void (d.workload.rps = 3000));
    const nodes = deriveCanvas(doc, index, preview(result, before), 'baseline', null).nodes;
    expect(nodes.get('app')!.health).toBe('critical');
    expect(nodes.get('db')!.health).toBe('critical');
    expect(nodes.get('app')!.worsened).toEqual({ from: 'healthy', to: 'critical' });
    expect(nodes.get('cache')!.worsened).toBeNull();
  });

  it('RES-02: the critical-path overlay follows gw → lb → app → cache → db (the read:miss witness)', () => {
    const { doc, result } = runI1();
    const derived = deriveCanvas(doc, index, preview(result), 'baseline', null);
    expect(derived.overlays.critical?.witness.pathId).toBe('read:miss');
    expect(derived.overlays.critical?.witness.nodeIds).toEqual(['gw', 'lb', 'app', 'cache', 'db']);
    const onPath = doc.nodes.filter((n) => derived.nodes.get(n.id)!.critical).map((n) => n.id);
    expect(onPath).toEqual(['gw', 'lb', 'app', 'cache', 'db']);
    expect(derived.edges.get('cache__db')!.critical).toBe(true);
    expect(derived.edges.get('app__db')!.critical).toBe(false);
    expect(derived.overlays.miss?.witness.pathId).toBe('read:miss');
  });

  it('RES-02: the miss path is drawn only while read:miss is active', () => {
    const { doc, result } = runI1((d) => void (node(d, 'cache').config['hitRatio'] = 1));
    const derived = deriveCanvas(doc, index, preview(result), 'baseline', null);
    expect(derived.overlays.miss).toBeNull();
    expect(derived.overlays.critical?.witness.pathId).toBe('write');
    expect(derived.nodes.get('cache')!.miss).toBe(false);
  });

  it('RES-02: rings fill to the binding ρ; unbounded is full, not_applicable none, Elastic ∞', () => {
    expect(ringOf(metrics({ rho: 0.42, health: 'healthy' }))).toEqual({ kind: 'value', rho: 0.42 });
    expect(ringOf(metrics({ rho: 'unbounded', health: 'critical' }))).toEqual({
      kind: 'unbounded',
    });
    expect(ringOf(metrics({ rho: 'not_applicable', health: 'healthy' }))).toEqual({
      kind: 'none',
    });
    expect(ringOf(metrics({ rho: 0.3, health: 'elastic' }))).toEqual({ kind: 'elastic' });
    const { doc, result } = runI1();
    const client = deriveCanvas(doc, index, preview(result), 'baseline', null).nodes.get('client')!;
    expect(client.healthText).toBe('∞ · Elastic');
  });

  it('RES-02: edge labels name the operation, class rate and hop delay, explicit or assumed', () => {
    const { doc, result } = runI1();
    const edges = deriveCanvas(doc, index, preview(result), 'baseline', null).edges;
    expect(edges.get('app__cache')!.label!.short).toBe('Read · 800/s · hop 0 ms (assumed)');
    expect(edges.get('app__db')!.label!.short).toBe('Write · 200/s · hop 0 ms (assumed)');
    expect(edges.get('lb__app')!.label!.short).toBe('Read + write · 1,000/s · hop 0 ms (assumed)');

    const explicit = i1();
    explicit.edges.find((e) => e.id === 'app__cache')!.hopLatencyMs = 0;
    expect(
      deriveCanvas(explicit, index, preview(result), 'baseline', null).edges.get('app__cache')!
        .label!.short,
    ).toBe('Read · 800/s · hop 0 ms');
    expect(edgeLabel(800, 0, null).short).toBe('Read · 800/s · hop unknown');
  });

  it('RES-FR-05: an invalid edit keeps the last numbers, marked stale', () => {
    const { doc, result } = runI1();
    const stale = deriveCanvas(
      doc,
      index,
      { result: { valid: false, issues: [] }, shown: result, previous: null, stale: true },
      'baseline',
      null,
    );
    expect(stale.nodes.get('db')!.healthText).toBe('80% cpu · Warning');
    expect(stale.nodes.get('db')!.stale).toBe(true);
    expect(stale.edges.get('app__cache')!.stale).toBe(true);
  });
});
