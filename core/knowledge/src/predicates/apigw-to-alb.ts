import type { PolicyContext, PredicateOutcome } from '@systemcraft/domain';
import { type DesignGraph, type GNode, isGateway, isLoadBalancer, nodePointer } from '../graph.js';
import { Evidence, fail, notApplicable, pass } from './outcome.js';

// The one ingress-rewrite eligibility predicate of ARCHITECTURE §5.13 (`apigw_to_alb`), shared by the swap dialog,
// COST-08, the no-fit rule and the Architect. Its logic belongs to module 12 (SCN-05, proposal P-3 of module 10):
// it is written here so the checklist can use it, and module 12 owns and reviews it.

export const APIGW_TO_ALB = 'apigw_to_alb';

/** Capabilities whose MUST needs a gateway feature an ALB-only entry would lose (usage plans, per-client keys). */
const NEEDS_GATEWAY_FEATURES = new Set(['tenancy.rate_limiting']);

export interface GatewayEligibility {
  nodeId: string;
  eligible: boolean;
  reason: string;
  /** The ALB the route already reaches, if any: the move bypasses the gateway and keeps it. */
  albId: string | null;
}

function blockers(n: GNode): string[] {
  const c = n.config;
  const found: string[] = [];
  if (c['usagePlans'] === true) found.push('usage plans');
  if (c['apiKeys'] === true) found.push('API keys');
  if (c['requestValidation'] === true) found.push('request validation');
  if (typeof c['authoriser'] === 'string' && c['authoriser'] !== 'none')
    found.push('an authoriser');
  if (typeof c['cacheGB'] === 'number' && c['cacheGB'] > 0) found.push('response caching');
  return found;
}

/** Per gateway: may the route become ALB-only without losing a configured or required capability? */
export function gatewayEligibility(g: DesignGraph, policy: PolicyContext): GatewayEligibility[] {
  const mustFeatures = policy.capabilities.some(
    (c) => c.level === 'must' && NEEDS_GATEWAY_FEATURES.has(c.id),
  );
  return g
    .list()
    .filter(
      (n) =>
        isGateway(n) &&
        (n.spec.variant === 'apiGateway.http' || n.spec.variant === 'apiGateway.rest'),
    )
    .map((n) => {
      const out = g.out(n.id);
      const into = g.in(n.id);
      const next = out.length === 1 ? g.node(out[0]!.target) : undefined;
      const albId =
        next && isLoadBalancer(next) && next.spec.variant === 'loadBalancer.alb' ? next.id : null;
      const lost = blockers(n);
      let reason = '';
      if (lost.length > 0) reason = `the gateway uses ${lost.join(', ')}`;
      else if (mustFeatures) reason = 'a confirmed MUST needs per-client throttling or usage plans';
      else if (policy.locks.some((l) => l.nodeId === n.id && l.what === 'variant')) {
        reason = 'the gateway is locked';
      } else if (out.length !== 1 || !out[0]!.sync) {
        reason = 'the route is not one synchronous pass-through';
      } else if (into.length === 0 || into.some((e) => !e.sync)) {
        reason = 'the gateway has no synchronous caller';
      }
      return { nodeId: n.id, eligible: reason === '', reason: reason || 'eligible', albId };
    });
}

export function apigwToAlb(g: DesignGraph, policy: PolicyContext): PredicateOutcome {
  const gateways = gatewayEligibility(g, policy);
  if (gateways.length === 0) return notApplicable(APIGW_TO_ALB, 'No HTTP or REST API gateway');
  const evidence = new Evidence();
  for (const gw of gateways) {
    const n = g.node(gw.nodeId)!;
    evidence.node(n).pointer(nodePointer(n, 'variant'));
  }
  const eligible = gateways.filter((gw) => gw.eligible);
  return eligible.length > 0
    ? pass(APIGW_TO_ALB, evidence, `eligible: ${eligible.map((gw) => gw.nodeId).join(', ')}`)
    : fail(APIGW_TO_ALB, evidence, gateways.map((gw) => `${gw.nodeId}: ${gw.reason}`).join('; '));
}
