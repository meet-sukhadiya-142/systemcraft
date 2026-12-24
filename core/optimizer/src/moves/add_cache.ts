import type { NodeSpec } from '@systemcraft/domain';
import { addEdges, between, freeNodeId, nodeOf, omit, refuse, type Rewrite } from './edit.js';

const DEFAULT_HIT_PERCENT = 75;

/**
 * A look-aside Redis in front of a store: reads go through the cache, writes keep going straight to the store.
 * `params.hitPercent` is the assumed hit ratio in whole percent.
 */
export const addCache: Rewrite = (doc, move) => {
  const store = nodeOf(doc, move.targetIds[0]);
  if (store?.type !== 'rdbms' && store?.type !== 'nosql')
    return refuse(move, 'The target is not a database');
  const calls = doc.edges.filter((e) => e.target === store.id && e.carries !== 'writes');
  if (calls.some((e) => nodeOf(doc, e.source)?.type === 'cache'))
    return refuse(move, 'The database already has a cache');
  const reads = calls.filter((e) => e.mode === 'sync');
  const [first] = reads;
  if (!first || doc.workload.readShare <= 0)
    return refuse(move, 'No synchronous read reaches the database');
  if (reads.some((e) => e.classMap))
    return refuse(move, 'A connection to the database turns reads into writes or the reverse');
  const percent = move.params['hitPercent'] ?? DEFAULT_HIT_PERCENT;
  if (typeof percent !== 'number' || percent < 1 || percent > 99)
    return refuse(move, 'The hit ratio must be between 1 and 99 percent');

  const cache: NodeSpec = {
    id: freeNodeId(doc, 'cache'),
    type: 'cache',
    variant: 'cache.redis',
    label: 'Redis cache',
    tier: 'cache.medium',
    config: { shards: 1, replicasPerShard: 1, hitRatio: percent / 100, writePolicy: 'invalidate' },
  };
  const at = between(doc, first.source, store.id, 1 / 2);
  return {
    ...doc,
    nodes: [...doc.nodes, cache],
    edges: addEdges(
      // A call that also writes keeps its connection, and its ID, for the writes.
      doc.edges.flatMap((e) =>
        !reads.includes(e) ? [e] : e.carries === 'reads' ? [] : [{ ...e, carries: 'writes' }],
      ),
      [
        ...reads.map((e) => ({
          ...omit(e, 'id', 'retry'),
          target: cache.id,
          carries: 'reads' as const,
        })),
        { source: cache.id, target: store.id, mode: 'sync', carries: 'reads' },
      ],
    ),
    layout: { ...doc.layout, [cache.id]: { x: at.x, y: at.y - 160 } },
  };
};
