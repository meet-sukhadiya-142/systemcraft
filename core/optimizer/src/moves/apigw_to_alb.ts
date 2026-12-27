import type { NodeSpec } from '@systemcraft/domain';
import { gatewayFeatures, gatewayRoute } from '@systemcraft/knowledge';
import { addEdges, exposed, freeNodeId, nodeOf, refuse, type Rewrite, without } from './edit.js';

// The one ingress rewrite (A§5.13). An ALB already on the route is kept and charged once; otherwise one is added
// where the gateway was. Callers check the policy first, through the same predicate module.

export const apigwToAlb: Rewrite = (doc, move) => {
  const gateway = nodeOf(doc, move.targetIds[0]);
  if (gateway?.variant !== 'apiGateway.http' && gateway?.variant !== 'apiGateway.rest')
    return refuse(move, 'The target is not an HTTP or REST API gateway');
  const lost = gatewayFeatures(gateway.config);
  if (lost.length > 0)
    return refuse(move, `The gateway uses ${lost.join(', ')}`, 'E_MOVE_BLOCKED', 'apigw_to_alb');
  const { problem, successorId, albId } = gatewayRoute(doc, gateway.id);
  if (problem || successorId === null) return refuse(move, problem ?? 'The route is unclear');

  const incoming = doc.edges.filter((e) => e.target === gateway.id);
  const kept = doc.edges.filter((e) => e.source !== gateway.id && e.target !== gateway.id);
  const base = without(doc, gateway.id);
  if (albId !== null)
    return {
      ...base,
      // Behind a gateway it may have been internal. Users reach it themselves now.
      nodes: base.nodes.map((n) => (n.id === albId ? exposed(n) : n)),
      edges: addEdges(
        kept,
        incoming.map((edge) => ({ ...edge, target: successorId })),
      ),
    };

  const alb: NodeSpec = {
    id: freeNodeId(base, 'lb'),
    type: 'loadBalancer',
    variant: 'loadBalancer.alb',
    label: 'Load balancer',
    tier: 'lb.medium',
    config: { scheme: 'internetFacing', publicIPv4Count: 2 },
  };
  const outgoing = doc.edges.filter((e) => e.source === gateway.id);
  return {
    ...base,
    nodes: doc.nodes.map((n) => (n.id === gateway.id ? alb : n)),
    edges: addEdges(kept, [
      ...incoming.map((edge) => ({ ...edge, target: alb.id })),
      ...outgoing.map((edge) => ({ ...edge, source: alb.id })),
    ]),
    layout: { ...base.layout, [alb.id]: doc.layout[gateway.id] ?? { x: 0, y: 0 } },
  };
};
