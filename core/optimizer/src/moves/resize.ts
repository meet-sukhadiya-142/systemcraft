import { isAurora, type NodeSpec, withoutRdsDeployment } from '@systemcraft/domain';
import { nodeOf, refuse, replaceNode, type Rewrite } from './edit.js';

// Moves that keep the topology: sizes, the processor family and the cheaper API gateway.

export const scaleVertical: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  const tier = move.params['tier'];
  if (!node) return refuse(move, 'The target is not in the design');
  if (typeof tier !== 'string' || tier === node.tier)
    return refuse(move, 'The move names no other size');
  return replaceNode(doc, { ...node, tier });
};

const COUNT_KEY: Readonly<Record<string, string>> = {
  compute: 'replicas',
  worker: 'replicas',
  rdbms: 'readReplicas',
  cache: 'shards',
  stream: 'shards',
};

function withCount(node: NodeSpec, key: string, count: number): NodeSpec {
  const scaling = node.policies?.autoscaling;
  if (scaling && key === 'replicas')
    return {
      ...node,
      policies: {
        ...node.policies,
        autoscaling: { ...scaling, min: Math.min(scaling.min, count), max: count },
      },
    };
  return { ...node, config: { ...node.config, [key]: count } };
}

const scaleCount =
  (param: string, only?: string): Rewrite =>
  (doc, move) => {
    const node = nodeOf(doc, move.targetIds[0]);
    const key = node?.variant === 'stream.msk' ? 'brokers' : node && COUNT_KEY[node.type];
    const count = move.params[param];
    if (!node || !key || (only && node.type !== only))
      return refuse(move, 'The target does not scale by count');
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0)
      return refuse(move, 'The move names no whole count');
    return replaceNode(doc, withCount(node, key, count));
  };

export const scaleHorizontal = scaleCount('replicas');
export const addReadReplicas = scaleCount('count', 'rdbms');

/** The burstable x86 sizes have an equivalent Graviton size with the same CPU and memory. */
export const toGraviton: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  if (!node?.tier?.startsWith('vm.t3.'))
    return refuse(move, 'The target has no equivalent Graviton size');
  return replaceNode(doc, {
    ...node,
    tier: node.tier.replace('vm.t3.', 'vm.t4g.'),
    config: { ...node.config, arch: 'arm64' },
  });
};

export const restToHttp: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  if (node?.variant !== 'apiGateway.rest') return refuse(move, 'The target is not a REST API');
  const { usagePlans, apiKeys, requestValidation, cacheGB, ...config } = node.config;
  const needed = [
    ...(usagePlans === true ? ['usage plans'] : []),
    ...(apiKeys === true ? ['API keys'] : []),
    ...(requestValidation === true ? ['request validation'] : []),
    ...(typeof cacheGB === 'number' && cacheGB > 0 ? ['response caching'] : []),
  ];
  if (needed.length > 0)
    return refuse(
      move,
      `Only a REST API offers ${needed.join(', ')}`,
      'E_MOVE_BLOCKED',
      'apigw_rest_to_http',
    );
  return replaceNode(doc, { ...node, variant: 'apiGateway.http', config });
};

/** On-demand request units to provisioned ones. The engine sizes the provisioned units from the load. */
export const dynamoCapacityMode: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  if (node?.variant !== 'nosql.dynamodb') return refuse(move, 'The target is not DynamoDB');
  const mode = move.params['capacityMode'] ?? 'provisioned';
  if (mode !== 'provisioned' && mode !== 'onDemand')
    return refuse(move, 'The move names no capacity mode');
  if ((node.config['capacityMode'] ?? 'onDemand') === mode)
    return refuse(move, 'The table already uses this capacity mode');
  return replaceNode(doc, { ...node, config: { ...node.config, capacityMode: mode } });
};

/** A standby in a second zone, for a single-AZ relational database. */
export const enableMultiAz: Rewrite = (doc, move) => {
  const node = nodeOf(doc, move.targetIds[0]);
  if (node?.type !== 'rdbms') return refuse(move, 'The target is not a relational database');
  if (isAurora(node)) {
    const { config } = withoutRdsDeployment(node);
    if (Number(config['readReplicas'] ?? 1) > 0)
      return refuse(move, 'The database already runs in several zones');
    return replaceNode(doc, { ...node, config: { ...config, readReplicas: 1 } });
  }
  if ((node.config['deployment'] ?? 'singleAz') !== 'singleAz')
    return refuse(move, 'The database already runs in several zones');
  return replaceNode(doc, { ...node, config: { ...node.config, deployment: 'multiAzInstance' } });
};
