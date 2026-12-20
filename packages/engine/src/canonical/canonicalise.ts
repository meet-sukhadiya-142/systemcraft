import {
  canonicalJson,
  sha256Hex,
  type ArchitectureDoc,
  type Bundles,
  type EdgeSpec,
  type EngineInput,
  type EngineScenario,
  type NodeSpec,
} from '@systemcraft/domain';
import { ENGINE_VERSION } from '../version.js';
import { assumptionNumber } from '../resolve/assumptions.js';

// E1-D1-03, A§8.2 canonical input. Resolve explicit defaults (an omitted value and an explicit default hash the same),
// sort nodes and edges by ID, and exclude everything that changes no number: the document's id and name, labels,
// layout and groups. Origins (InputOrigins) are not part of the input either. The engine version and the three bundle
// digests join the hash, so a catalog, price or assumption change re-keys every run.

const byId = <T extends { id: string }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function canonicalNode(node: NodeSpec, bundles: Bundles): Record<string, unknown> {
  const variant = bundles.catalog.variants.find((candidate) => candidate.id === node.variant);
  const config = { ...(variant?.defaults ?? {}), ...node.config };
  const tier = node.tier ?? variant?.defaultTier;
  const policies = node.policies ?? {};
  return {
    id: node.id,
    type: node.type,
    variant: node.variant,
    ...(tier === undefined ? {} : { tier }),
    config,
    policies: { ...policies, syncCalls: policies.syncCalls ?? 'parallel' },
  };
}

function canonicalEdge(
  edge: EdgeSpec,
  doc: ArchitectureDoc,
  bundles: Bundles,
): Record<string, unknown> {
  const retry = edge.retry ?? { maxRetries: 0, failureRate: 0 };
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    mode: edge.mode,
    carries: edge.carries,
    ...(edge.routing === undefined ? {} : { routing: edge.routing }),
    weight: edge.weight ?? 1,
    ...(edge.share === undefined ? {} : { share: edge.share }),
    callsPerRequest: edge.callsPerRequest ?? 1,
    batchUnit: edge.batchUnit ?? 'record',
    ...(edge.classMap === undefined ? {} : { classMap: edge.classMap }),
    retry: retry.maxRetries === 0 ? { maxRetries: 0, failureRate: 0 } : retry,
    hopLatencyMs: edge.hopLatencyMs ?? assumptionNumber(bundles, 'edge.hopLatencyMs', 0),
    payloadKB: edge.payloadKB ?? doc.workload.payloadKB,
  };
}

/** A§8.4 clock model: a 1× surge is the original input. */
export function effectiveScenario(
  scenario: EngineScenario | undefined,
): EngineScenario | undefined {
  if (scenario?.kind === 'surge' && scenario.multiplier === 1) {
    return undefined;
  }
  if (scenario?.kind === 'whatif' && scenario.surge?.multiplier === 1) {
    return { kind: 'whatif', patch: scenario.patch };
  }
  return scenario;
}

export function canonicalInput(input: EngineInput, bundles: Bundles): Record<string, unknown> {
  const { doc } = input;
  const scenario = effectiveScenario(input.scenario);
  return {
    nodes: byId(doc.nodes).map((node) => canonicalNode(node, bundles)),
    edges: byId(doc.edges).map((edge) => canonicalEdge(edge, doc, bundles)),
    workload: {
      ...doc.workload,
      asyncTargetSec:
        doc.workload.asyncTargetSec ?? assumptionNumber(bundles, 'workload.asyncTargetSec', 300),
    },
    constraints: doc.constraints,
    settings: doc.settings,
    ...(scenario === undefined ? {} : { scenario }),
  };
}

/** CONTRACTS §8: `json` is the canonical input; `inputHash` also binds the engine version and bundle digests. */
export function canonicalise(
  input: EngineInput,
  bundles: Bundles,
): { json: string; inputHash: string } {
  const canonical = canonicalInput(input, bundles);
  const json = canonicalJson(canonical);
  const inputHash = sha256Hex(
    canonicalJson({
      engine: ENGINE_VERSION,
      digests: {
        assumptions: bundles.assumptions.digest,
        catalog: bundles.catalog.digest,
        pricing: bundles.pricing.digest,
      },
      input: canonical,
    }),
  );
  return { json, inputHash };
}
