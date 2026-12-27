import type { NodeSpec } from '@systemcraft/domain';
import { functionDurationMs } from '@systemcraft/knowledge';
import {
  addEdges,
  between,
  freeNodeId,
  nodeOf,
  omit,
  refuse,
  replaceNode,
  type Rewrite,
} from './edit.js';

// Type swaps and the queue-backed write (A§5.13). Settings that are not mapped fall back to the catalog defaults.

const carried = (node: NodeSpec, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.flatMap((k) => (k in node.config ? [[k, node.config[k]]] : [])));

/** `params.target` names the new variant. `params.readConsistency` asks DynamoDB for strong reads. */
export const swapVariant: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  const to = move.params['target'];
  if (!node) return refuse(move, 'The target is not in the design');

  if (to === 'nosql.dynamodb' && node.type === 'rdbms') {
    return replaceNode(doc, {
      ...omit(node, 'tier'),
      type: 'nosql',
      variant: to,
      label: 'DynamoDB',
      config: {
        capacityMode: 'onDemand',
        readConsistency: move.params['readConsistency'] === 'strong' ? 'strong' : 'eventual',
        ...carried(node, ['storageGB', 'isolation', 'tenantKey']),
      },
    });
  }
  if (to === 'serverless.lambda' && node.type === 'compute') {
    const kept = omit(node.policies ?? {}, 'autoscaling');
    return replaceNode(doc, {
      ...omit(node, 'tier', 'policies'),
      type: 'serverless',
      variant: to,
      config: {
        memoryMB: 512,
        durationMs: functionDurationMs(node.config),
        ...carried(node, ['arch', 'isolation']),
      },
      ...(Object.keys(kept).length > 0 ? { policies: kept } : {}),
    });
  }
  return refuse(move, `No mapping from ${node.variant} to ${String(to)}`);
};

/** The writes of one synchronous call go through a queue and a worker; its reads, if any, stay synchronous. */
export const asyncViaQueue: Rewrite = (doc, move) => {
  const edge = doc.edges.find((e) => e.id === move.targetIds[0]);
  const source = nodeOf(doc, edge?.source);
  if (!edge || !source) return refuse(move, 'The target is not a connection in the design');
  if (edge.mode !== 'sync') return refuse(move, 'The connection is already asynchronous');
  if (source.type !== 'compute')
    return refuse(move, 'Only a service can hand its writes to a queue');
  if (edge.carries === 'reads') return refuse(move, 'A read needs its answer straight away');
  if (doc.workload.readShare >= 1) return refuse(move, 'The workload has no writes to queue');

  const {
    source: from,
    target,
    carries,
    classMap,
    retry,
    hopLatencyMs,
    batchUnit,
    payloadKB,
    itemsPerFile,
  } = edge;
  const sending = omit(
    edge,
    'id',
    'classMap',
    'retry',
    'hopLatencyMs',
    'batchUnit',
    'payloadKB',
    'itemsPerFile',
  );
  const payload = payloadKB === undefined ? {} : { payloadKB };
  const queue: NodeSpec = {
    id: freeNodeId(doc, 'queue'),
    type: 'queue',
    variant: 'queue.sqs',
    label: 'Write queue',
    config: { dlq: true },
  };
  const worker: NodeSpec = {
    id: freeNodeId(doc, 'worker'),
    type: 'worker',
    variant: 'worker.fargate',
    label: 'Write worker',
    tier: 'worker',
    config: { replicas: 2 },
    policies: { idempotent: true },
  };
  const below = (share: number) => {
    const at = between(doc, from, target, share);
    return { x: at.x, y: at.y + 160 };
  };
  const kept =
    carries === 'writes'
      ? doc.edges.filter((e) => e !== edge)
      : doc.edges.map((e) => (e === edge ? { ...e, carries: 'reads' as const } : e));
  return {
    ...doc,
    nodes: [...doc.nodes, queue, worker],
    edges: addEdges(kept, [
      { ...sending, ...payload, target: queue.id, mode: 'async', carries: 'writes' },
      { source: queue.id, target: worker.id, mode: 'async', carries: 'writes', ...payload },
      {
        source: worker.id,
        target,
        mode: 'sync',
        carries: 'writes',
        ...payload,
        ...(classMap ? { classMap } : {}),
        ...(retry ? { retry } : {}),
        ...(hopLatencyMs === undefined ? {} : { hopLatencyMs }),
        ...(batchUnit ? { batchUnit } : {}),
        ...(itemsPerFile === undefined ? {} : { itemsPerFile }),
      },
    ]),
    layout: { ...doc.layout, [queue.id]: below(1 / 3), [worker.id]: below(2 / 3) },
  };
};
