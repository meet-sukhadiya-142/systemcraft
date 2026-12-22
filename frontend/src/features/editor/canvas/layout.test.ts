import type { ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { describe, expect, it } from 'vitest';
import { layeringEdges } from './layout';

const doc = i1 as unknown as ArchitectureDoc;

describe('layeringEdges', () => {
  it('drops an edge between siblings so the cache and the database share a tier', () => {
    const ids = layeringEdges(doc).map((e) => e.id);
    expect(ids).not.toContain('cache__db');
    expect(ids).toEqual(['client__gw', 'gw__lb', 'lb__app', 'app__cache', 'app__db']);
  });

  it('keeps every edge of a plain chain', () => {
    const chain = { ...doc, edges: doc.edges.filter((e) => e.id !== 'app__db') };
    expect(layeringEdges(chain)).toHaveLength(chain.edges.length);
  });
});
