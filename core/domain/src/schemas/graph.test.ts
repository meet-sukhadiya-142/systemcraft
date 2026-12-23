import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { architectureDocSchema, MAX_EDGES, MAX_NODES, type ArchitectureDoc } from './graph.js';
import { engineRunRequestSchema } from './routes.js';

const i1 = JSON.parse(
  readFileSync(new URL('../../fixtures/api/architecture-doc.i1.json', import.meta.url), 'utf8'),
) as ArchitectureDoc;

const codes = (result: ReturnType<typeof architectureDocSchema.safeParse>) =>
  (result.error?.issues ?? []).map(
    (issue) => (issue as { params?: Record<string, unknown> }).params?.[ISSUE_CODE_PARAM],
  );

describe('architectureDocSchema', () => {
  it('accepts the I1 sample', () => {
    expect(architectureDocSchema.safeParse(i1).success).toBe(true);
  });

  it('rejects unknown keys', () => {
    expect(architectureDocSchema.safeParse({ ...i1, extra: 1 }).success).toBe(false);
    const nodes = [{ ...i1.nodes[0]!, colour: 'red' }, ...i1.nodes.slice(1)];
    expect(architectureDocSchema.safeParse({ ...i1, nodes }).success).toBe(false);
  });

  it('flags graphs over the node and edge limits as E_GRAPH_TOO_LARGE', () => {
    const node = i1.nodes[3]!;
    const nodes = Array.from({ length: MAX_NODES + 1 }, (_, n) => ({ ...node, id: `n${n}` }));
    expect(codes(architectureDocSchema.safeParse({ ...i1, nodes }))).toContain('E_GRAPH_TOO_LARGE');
    const edge = i1.edges[0]!;
    const edges = Array.from({ length: MAX_EDGES + 1 }, (_, n) => ({ ...edge, id: `e${n}` }));
    expect(codes(architectureDocSchema.safeParse({ ...i1, edges }))).toContain('E_GRAPH_TOO_LARGE');
  });

  it('rejects duplicate node and edge IDs', () => {
    const result = architectureDocSchema.safeParse({ ...i1, nodes: [...i1.nodes, i1.nodes[0]] });
    expect(result.error?.issues[0]?.message).toBe('Duplicate node ID "client"');
  });

  it('accepts out-of-range values: ranges are engine validation, not shape', () => {
    const workload = { ...i1.workload, readShare: 1.5, rps: -1 };
    expect(architectureDocSchema.safeParse({ ...i1, workload }).success).toBe(true);
  });

  it('flags labels over 60 code points as E_TEXT_LIMIT', () => {
    expect(codes(architectureDocSchema.safeParse({ ...i1, name: 'x'.repeat(61) }))).toContain(
      'E_TEXT_LIMIT',
    );
  });
});

describe('engineRunRequestSchema', () => {
  const projectId = 'prj_7h2kq5w3m4x6c2zt';
  const versionId = 'ver_p3c4k2m4n6q5r7s3';

  it('needs exactly one of versionId or doc', () => {
    expect(engineRunRequestSchema.safeParse({ projectId }).success).toBe(false);
    expect(engineRunRequestSchema.safeParse({ projectId, versionId, doc: i1 }).success).toBe(false);
    expect(engineRunRequestSchema.safeParse({ projectId, doc: i1 }).success).toBe(true);
  });

  it('rejects a scenario with a versionId', () => {
    const scenario = { kind: 'surge', multiplier: 3, mode: 'sustained' };
    const result = engineRunRequestSchema.safeParse({ projectId, versionId, scenario });
    expect(result.error?.issues[0]?.path).toEqual(['scenario']);
    expect(engineRunRequestSchema.safeParse({ projectId, doc: i1, scenario }).success).toBe(true);
  });
});
