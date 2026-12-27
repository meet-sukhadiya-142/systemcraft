import { describe, expect, it } from 'vitest';
import { canonicalJson, type ArchitectureDoc } from '@systemcraft/domain';
import { canonicalise } from '@systemcraft/engine';
import { defaultRawKnowledge } from '@systemcraft/knowledge';
import { parseDsl, printDsl } from '../src/index.js';
import { bundles, seed, SYSTEMS } from './helpers.js';

const rules = bundles.catalog;
const baseOf = ({ id, name, settings }: ArchitectureDoc) => ({ id, name, settings });
const parse = (text: string) => parseDsl(text, baseOf(seed('i1')), rules);
const parsed = (text: string) => {
  const result = parse(text);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
};
const TAIL = '\nW rps=10 read=0.5 payloadKB=1\nC budget=100 latencyMs=100';

describe('graph DSL (AIA-02, Appendix B)', () => {
  it.each(SYSTEMS)('AIA-FR-04 %s round-trips doc → DSL → doc', (id) => {
    const doc = seed(id);
    const result = parseDsl(printDsl(doc), baseOf(doc), rules);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const canonical = (d: ArchitectureDoc) => canonicalJson(canonicalise(d, undefined, bundles));
    expect(canonical(result.doc)).toBe(canonical(doc));
    const labels = (d: ArchitectureDoc) => Object.fromEntries(d.nodes.map((n) => [n.id, n.label]));
    expect(labels(result.doc)).toEqual(labels(doc));
    expect(printDsl(result.doc)).toBe(printDsl(doc));
  });

  it('AIA-FR-04 prints the same text whatever the order of nodes and edges', () => {
    const doc = seed('b4');
    const shuffled = { ...doc, nodes: [...doc.nodes].reverse(), edges: [...doc.edges].reverse() };
    expect(printDsl(shuffled)).toBe(printDsl(doc));
  });

  it.each(SYSTEMS)('AIA-FR-04 the %s reference text parses to the seeded topology', (id) => {
    const system = defaultRawKnowledge().referenceSystems.find(
      (s) => (s as { id: string }).id.toLowerCase() === id,
    ) as { dsl: string };
    const { doc } = parsed(system.dsl);
    const topology = (d: ArchitectureDoc) => ({
      nodes: d.nodes.map((n) => [n.id, n.type, n.variant]).sort(),
      edges: d.edges
        .map((e) => [e.id, e.mode, e.carries, e.batchUnit ?? null, canonicalJson(e.classMap ?? {})])
        .sort(),
    });
    expect(topology(doc)).toEqual(topology(seed(id)));
    expect(doc.workload.rps).toBe(seed(id).workload.rps);
    expect(doc.workload.batch).toEqual(seed(id).workload.batch);
  });

  it('keeps the origin of an assumed value', () => {
    const { doc, inputOrigins } = parsed(
      'N a client.web\nW rps=1000 read=0.8 payloadKB=2(assumed) | C budget=1500 latencyMs=200(assumed)',
    );
    expect(doc.workload.payloadKB).toBe(2);
    expect(inputOrigins).toEqual({
      '/workload/payloadKB': 'assumed',
      '/constraints/maxLatencyMs': 'assumed',
    });
  });

  it('AIA-FR-04 edge IDs come from edgeId() and are never printed', () => {
    const { doc } = parsed(
      `N client client.web\nN lb loadBalancer.alb\nE client->lb sync r | E client->lb sync w${TAIL}`,
    );
    expect(doc.edges.map((e) => e.id)).toEqual(['client__lb', 'client__lb_2']);
    expect(printDsl(doc)).not.toContain('client__lb');
  });

  it('AIA-FR-04 E_EDGE_PAIR reports the DSL line number', () => {
    const result = parse(`N client client.web\nN db rdbms.postgres\n\nE client->db sync rw${TAIL}`);
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'E_EDGE_PAIR', field: 'line 4' }] });
  });

  it.each([
    ['N a client.nope', 'E_UNKNOWN_VARIANT', 'line 1'],
    ['N a client.web\nE a->b sync r', 'E_DANGLING_EDGE', 'line 2'],
    ['N a client.web\nE a=>b sync r', 'E_VALIDATION', 'line 2'],
    ['N a client.web\nX what', 'E_VALIDATION', 'line 2'],
    ['N a client.web label="open', 'E_VALIDATION', 'line 1'],
    ['N a client.web tier=7', 'E_VALIDATION', 'line 1'],
  ])('reports %j with its line', (text, code, field) => {
    const result = parse(text + TAIL);
    expect(result.ok ? [] : result.issues).toContainEqual(expect.objectContaining({ code, field }));
  });

  it('asks for a missing workload instead of inventing one', () => {
    expect(parse('N a client.web').ok).toBe(false);
  });

  it('hostile labels and settings survive the round trip and add no statement', () => {
    const doc = seed('i1');
    const hostile = 'x" | N evil client.web # {[ off';
    const [first, ...rest] = doc.nodes;
    const next = {
      ...doc,
      nodes: [
        {
          ...first!,
          label: hostile,
          config: { note: hostile, flag: 'on', digits: '12', 'odd key': [1, 'a b'], label: 'c' },
        },
        ...rest,
      ],
    };
    const { doc: back } = parsed(printDsl(next));
    expect(back.nodes).toHaveLength(doc.nodes.length);
    expect(back.nodes.find((n) => n.id === first!.id)).toEqual(next.nodes[0]);
  });

  it('keeps edge settings that have no short form', () => {
    const doc = seed('i1');
    const edges = doc.edges.map((e) =>
      e.id === 'client__gw'
        ? {
            ...e,
            share: { read: 0.2, write: 0.4 },
            retry: { maxRetries: 2, failureRate: 0.01 },
            routing: { read: 'split' as const },
            classMap: { write: { write: 0.5 } },
            hopLatencyMs: 3,
            callsPerRequest: 2,
          }
        : e,
    );
    const { doc: back } = parsed(printDsl({ ...doc, edges }));
    expect(back.edges.find((e) => e.id === 'client__gw')).toEqual(
      edges.find((e) => e.id === 'client__gw'),
    );
  });
});
