import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  type ArchitectureDoc,
  type Bundles,
  type EdgeSpec,
  type KnowledgeSubset,
  type NodeSpec,
  STAND_INS,
  type StandsFor,
  type ValidResult,
} from '@systemcraft/domain';
import type { RawKnowledge } from '../src/load.js';

// Test helpers: designs built over the real catalog, and a minimal stand-in for an engine result. The layer rules keep
// the engine out of this package, so predicates that read a result are given only the fields they read; checks on
// real engine results run in backend/src/modules/knowledge.

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error(`catalog fixtures do not load: ${loaded.issues.join('; ')}`);
export const bundles: Bundles = loaded.bundles;

type NodeTuple = [
  id: string,
  variant: string,
  config?: Record<string, unknown>,
  policies?: NodeSpec['policies'],
];

/** The component drawn for a name the palette lost in D-47 (`external.payment`, `email.ses`), as the AI mapper draws it. */
export function drawn(
  variant: string,
): Pick<NodeSpec, 'type' | 'variant' | 'standsFor' | 'config'> {
  const typed = (id: string) => ({ type: id.split('.')[0]!, variant: id });
  if (variant === 'email.ses') return { ...typed('pubsub.sns'), config: { emailSubscribers: 1 } };
  const found = Object.entries(STAND_INS).find(([, s]) => s.as === variant);
  return found
    ? { ...typed(found[1].variant), standsFor: found[0] as StandsFor, config: {} }
    : { ...typed(variant), config: {} };
}

/** `nodes`: [id, variant, config?, policies?]; `edges`: `'a->b sync|async reads|writes|both'`. */
export function design(
  nodes: NodeTuple[],
  edges: string[],
  patch: Partial<ArchitectureDoc> = {},
): ArchitectureDoc {
  return {
    schemaVersion: '1.0',
    id: 'doc',
    name: 'Test design',
    nodes: nodes.map(([id, variant, config = {}, policies]) => ({
      id,
      label: id,
      ...drawn(variant),
      config: { ...drawn(variant).config, ...config },
      ...(policies ? { policies } : {}),
    })),
    edges: edges.map((line) => {
      const [route, mode, carries, ...rest] = line.split(/\s+/);
      const [source, target] = route!.split('->');
      const edge: EdgeSpec = {
        id: `${source}__${target}`,
        source: source!,
        target: target!,
        mode: mode as EdgeSpec['mode'],
        carries: (carries ?? 'both') as EdgeSpec['carries'],
      };
      if (rest.includes('w_to_r')) edge.classMap = { write: { read: 1 } };
      return edge;
    }),
    workload: { rps: 1000, readShare: 0.8, payloadKB: 2 },
    constraints: { monthlyBudgetUsd: 1500, maxLatencyMs: 200, feasibilityMode: 'no_critical' },
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'org-chart-2026-12-18',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    layout: {},
    ...patch,
  };
}

type Regime = {
  nodes?: Record<
    string,
    {
      utilisation?: Record<string, number | 'unbounded'>;
      rho?: number;
      health?: string;
      effectiveReplicas?: number;
    }
  >;
  queues?: Record<string, { drainSec: number | 'unbounded' }>;
  /** Latency path witnesses: node IDs in order and the milliseconds spent at each. */
  paths?: { pathId: string; nodeIds: string[]; ms?: number[] }[];
};

/** The fields of a ValidResult that predicates and checklist rules read; everything else is absent. */
export function result(
  regimes: Record<string, Regime> = { baseline: {} },
  extra: Record<string, unknown> = {},
): ValidResult {
  const full = Object.fromEntries(
    Object.entries(regimes).map(([name, r]) => [
      name,
      {
        nodes: Object.fromEntries(
          Object.entries(r.nodes ?? {}).map(([id, m]) => [
            id,
            {
              utilisation: m.utilisation ?? {},
              rho: m.rho ?? 0,
              health: m.health ?? 'healthy',
              effectiveReplicas: m.effectiveReplicas,
            },
          ]),
        ),
        queues: r.queues ?? {},
        edges: {},
        latency: {
          paths: (r.paths ?? []).map((p) => ({
            pathId: p.pathId,
            active: true,
            nodeIds: p.nodeIds,
            edgeIds: p.nodeIds.slice(1).map((id, i) => `${p.nodeIds[i]!}__${id}`),
            hops: p.nodeIds.map((nodeId, i) => ({ nodeId, ms: p.ms?.[i] ?? 1 })),
          })),
        },
      },
    ]),
  );
  return {
    valid: true,
    regimes: full,
    cost: { status: 'AVAILABLE', totalMicroUsd: 0 },
    ...extra,
  } as unknown as ValidResult;
}

/** The real data with every card signed by a test author and reviewer, to test retrieval over the true links. */
export function reviewed(raw: RawKnowledge): RawKnowledge {
  return {
    ...raw,
    cards: raw.cards.map((card) => ({
      ...(card as object),
      author: 'test-author',
      reviewer: 'test-reviewer',
    })),
  };
}

/** The cards with their second review removed, to exercise the review gate whatever their state on disk. */
export function unsigned(raw: RawKnowledge): RawKnowledge {
  return { ...raw, cards: raw.cards.map((card) => ({ ...(card as object), reviewer: '' })) };
}

export const emptySubset = (digest = 'd'.repeat(64)): KnowledgeSubset => ({
  digest,
  traits: [],
  rules: [],
  capabilities: [],
  checklist: [],
});
