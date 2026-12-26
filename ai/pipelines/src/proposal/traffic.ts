import {
  type ArchitectureDoc,
  type Bundles,
  type PolicyContext,
  type ValidResult,
} from '@systemcraft/domain';
import { nameOf } from './palette.js';

/** Below this share of the customers' writes, a provider the requirement needs is as good as unused. */
const NEGLIGIBLE = 0.01;

/** The capabilities each provider serves for customers, and those that let a schedule be its only caller. */
const PROVIDERS: Readonly<Record<string, { serves: string[]; scheduled: string[] }>> = {
  'external.payment': { serves: ['payments.checkout'], scheduled: [] },
  'external.api': {
    serves: ['integration.third_party', 'integration.webhooks'],
    scheduled: ['ingest.batch'],
  },
  'email.ses': { serves: ['notifications.email'], scheduled: ['jobs.scheduled'] },
};

export interface IdleProvider {
  nodeId: string;
  capability: string;
}

/**
 * Providers a must-have needs that get almost none of the customers' writes in the engine's own result. Their load and
 * price are then missing from every figure, so the design looks cheaper than it is. Two providers of one kind are
 * fine as long as one of them is busy: the other may be for renewals.
 */
export function idleProviders(
  doc: ArchitectureDoc,
  result: ValidResult,
  policy: Pick<PolicyContext, 'capabilities'>,
  { catalog }: Pick<Bundles, 'catalog'>,
): IdleProvider[] {
  const musts = new Set(policy.capabilities.filter((c) => c.level === 'must').map((c) => c.id));
  const { nodes } = result.regimes.baseline;
  const requests = (nodeId: string): number => {
    const offered = nodes[nodeId]?.offered;
    return offered ? offered.readRps + offered.writeRps : 0;
  };
  const archetype = (variant: string) => catalog.variants.find((v) => v.id === variant)?.archetype;
  const customers = doc.nodes.filter(
    (n) => archetype(n.variant) === 'source' && n.standsFor !== 'schedule',
  );
  const writes = customers.reduce((sum, n) => sum + (nodes[n.id]?.offered.writeRps ?? 0), 0);
  if (writes === 0) return [];
  return Object.entries(PROVIDERS).flatMap(([variant, { serves, scheduled }]) => {
    const capability = serves.find((c) => musts.has(c));
    if (capability === undefined || scheduled.some((c) => musts.has(c))) return [];
    const providers = doc.nodes.filter((n) => nameOf(n) === variant);
    if (providers.some((n) => requests(n.id) >= writes * NEGLIGIBLE)) return [];
    return providers.map((n) => ({ nodeId: n.id, capability }));
  });
}
