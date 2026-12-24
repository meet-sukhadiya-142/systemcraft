import type { ArchitectureDoc, Bundles, PolicyContext, SwapRule } from '@systemcraft/domain';
import { designGraph } from './graph.js';
import { APIGW_TO_ALB, gatewayEligibility } from './predicates/apigw-to-alb.js';

// The swap matrix's `blockedWhen` conditions (A§5.13), checked before anything is rewritten.

export interface SwapBlocker {
  ruleId: string;
  message: string;
  factIds: string[];
}
export interface SwapGuard {
  rule: SwapRule;
  blocker: SwapBlocker | null;
}

/** Matches `rdbms.*` or an exact variant. */
const matches = (pattern: string, variant: string): boolean =>
  pattern.endsWith('.*') ? variant.startsWith(pattern.slice(0, -1)) : pattern === variant;

export const swapRuleFor = (from: string, to: string, bundles: Bundles): SwapRule | undefined =>
  bundles.catalog.swapMatrix.find((r) => matches(r.from, from) && matches(r.to, to));

/** The mapped Lambda duration (A§5.13): the chart's 28 ms, or the CPU time at 512 MB plus I/O wait. */
export function functionDurationMs(config: Readonly<Record<string, unknown>>): number {
  const read = (key: string, fallback: number) =>
    typeof config[key] === 'number' ? config[key] : fallback;
  const cpuMs = (read('cpuMsPerRequest', 4) * 1769) / 512;
  return Math.max(28, Math.ceil(cpuMs + read('ioOverheadMs', 0)));
}

/**
 * The matrix rule for replacing `nodeId` by `to`, and what blocks it. Undefined when the matrix has no such swap.
 * `requiresMultiRowTransactions` has no recorded evidence in a design or requirement, so it cannot block; the
 * scenario says so instead.
 */
export function swapGuard(
  doc: ArchitectureDoc,
  nodeId: string,
  to: string,
  policy: PolicyContext,
  bundles: Bundles,
): SwapGuard | undefined {
  const graph = designGraph(doc, bundles);
  const node = graph.node(nodeId);
  const rule = node && swapRuleFor(node.spec.variant, to, bundles);
  if (!node || !rule) return undefined;
  const blocked = (blocker: SwapBlocker): SwapGuard => ({ rule, blocker });

  if (rule.moveId === APIGW_TO_ALB) {
    const gateway = gatewayEligibility(graph, policy).find((g) => g.nodeId === nodeId);
    return gateway?.eligible
      ? { rule, blocker: null }
      : blocked({
          ruleId: APIGW_TO_ALB,
          message: `Cannot replace ${nodeId} with a load balancer: ${gateway?.reason ?? 'not a gateway'}`,
          factIds: gateway?.reason.includes('usage plans') ? ['apigw-usage-plans'] : [],
        });
  }
  const changesVariant = rule.moveId !== 'make_async_via_queue';
  if (changesVariant && policy.locks.some((l) => l.nodeId === nodeId && l.what === 'variant'))
    return blocked({ ruleId: 'lock', message: `${nodeId} is locked`, factIds: [] });

  for (const { predicateId, message } of rule.blockedWhen) {
    if (
      predicateId === 'requiresSyncConfirmation' &&
      policy.traits.includes('requires_sync_confirmation')
    )
      return blocked({ ruleId: 'TR-18', message, factIds: ['qll-async-completion'] });
    if (predicateId === 'exceedsFunctionLimits') {
      const limits = bundles.catalog.variants.find((v) => v.id === to)?.limits;
      const { payloadKB } = doc.workload;
      const durationMs = functionDurationMs(node.config);
      const over =
        payloadKB > (limits?.maxPayloadKB ?? Number.POSITIVE_INFINITY)
          ? `payload ${payloadKB} KB`
          : durationMs > (limits?.maxDurationMs ?? Number.POSITIVE_INFINITY)
            ? `duration ${durationMs} ms`
            : null;
      if (over)
        return blocked({ ruleId: predicateId, message: `${message}: ${over}`, factIds: [] });
    }
  }
  return { rule, blocker: null };
}
