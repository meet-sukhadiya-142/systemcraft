import type { ArchitectureDoc, PolicyContext, PredicateOutcome } from '@systemcraft/domain';
import { type DesignGraph, isGateway, nodePointer } from '../graph.js';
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

/** The gateway features in use that an ALB cannot provide. Every one is off by default in the catalog. */
export function gatewayFeatures(config: Readonly<Record<string, unknown>>): string[] {
  const found: string[] = [];
  if (config['usagePlans'] === true) found.push('usage plans');
  if (config['apiKeys'] === true) found.push('API keys');
  if (config['requestValidation'] === true) found.push('request validation');
  if (typeof config['authoriser'] === 'string' && config['authoriser'] !== 'none')
    found.push('an authoriser');
  if (typeof config['cacheGB'] === 'number' && config['cacheGB'] > 0)
    found.push('response caching');
  return found;
}

const ALB = 'loadBalancer.alb';
/** Controls a request passes through unchanged on its way to an existing ALB. */
const PASS_THROUGH = new Set(['limiter', 'waf']);
/** Edge settings that change the traffic, so dropping the hop would change the design. */
const RESHAPING = ['routing', 'weight', 'share', 'callsPerRequest', 'classMap', 'retry'] as const;

export interface GatewayRoute {
  /** Why the gateway hop cannot be removed, or null when it can. */
  problem: string | null;
  successorId: string | null;
  albId: string | null;
}

/** The structural half of the ingress rewrite, read from the document alone so `applyMove` shares it. */
export function gatewayRoute(doc: ArchitectureDoc, gatewayId: string): GatewayRoute {
  const node = (id: string) => doc.nodes.find((n) => n.id === id);
  const outOf = (id: string) => doc.edges.filter((e) => e.source === id);
  const into = doc.edges.filter((e) => e.target === gatewayId);
  const out = outOf(gatewayId);
  const [hop] = out;
  const no = (problem: string): GatewayRoute => ({ problem, successorId: null, albId: null });
  if (!hop || out.length !== 1 || hop.mode !== 'sync')
    return no('the route is not one synchronous pass-through');
  if (into.length === 0 || into.some((e) => e.mode !== 'sync'))
    return no('the gateway has no synchronous caller');
  if (hop.carries === 'reads' || hop.carries === 'writes' || RESHAPING.some((k) => k in hop))
    return no('the gateway’s outgoing connection changes the traffic it forwards');

  const seen = new Set([gatewayId]);
  let at = node(hop.target);
  while (at && !seen.has(at.id) && PASS_THROUGH.has(at.type)) {
    seen.add(at.id);
    const next = outOf(at.id);
    at = next.length === 1 && next[0]?.mode === 'sync' ? node(next[0].target) : undefined;
  }
  const alb = at?.variant === ALB ? at : undefined;
  if (alb?.config['scheme'] === 'internal')
    return no(`${alb.id} is an internal load balancer, which clients cannot reach`);
  const parallel = into.some((e) =>
    doc.edges.some((o) => o.source === e.source && o.target === hop.target),
  );
  if (alb && parallel) return no('the caller already connects to the gateway’s target');
  return { problem: null, successorId: hop.target, albId: alb?.id ?? null };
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
      const lost = gatewayFeatures(n.config);
      const route = gatewayRoute(g.doc, n.id);
      let reason = '';
      if (lost.length > 0) reason = `the gateway uses ${lost.join(', ')}`;
      else if (mustFeatures) reason = 'a confirmed MUST needs per-client throttling or usage plans';
      else if (policy.locks.some((l) => l.nodeId === n.id && l.what === 'variant')) {
        reason = 'the gateway is locked';
      } else if (route.problem) reason = route.problem;
      return {
        nodeId: n.id,
        eligible: reason === '',
        reason: reason || 'eligible',
        albId: route.albId,
      };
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
