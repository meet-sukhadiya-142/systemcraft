import { loadBundles } from '@systemcraft/catalog';
import { catalogData } from '@systemcraft/catalog/data';
import {
  ArchitectureDoc,
  type Bundles,
  type EngineResult,
  type ValidResult,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };
import { topologicalOrder } from '../src/graph/order.js';
import { propagate, type Flow, type RegimeFlows } from '../src/propagate/propagate.js';
import { resolveGraph, type ResolvedGraph } from '../src/resolve/resolve.js';

// Shared by the engine tests: the committed Day 1 bundles and the I1 document (A§8.12).

const loaded = loadBundles({ ...catalogData, cards: [] });
if (!loaded.ok) {
  throw new Error(`catalog data failed to load: ${JSON.stringify(loaded.issues)}`);
}
export const bundles: Bundles = loaded.bundles;

export function i1Doc(): ArchitectureDoc {
  return ArchitectureDoc.parse(JSON.parse(JSON.stringify(i1)));
}

export function valid(result: EngineResult): ValidResult {
  if (!result.valid) {
    throw new Error(`expected a valid result, got ${JSON.stringify(result.issues)}`);
  }
  return result;
}

/** Resolve, order and propagate one regime at `entryRps` (the document's baseline rate by default). */
export function flowsOf(
  doc: ArchitectureDoc,
  using: Bundles = bundles,
  entryRps = doc.workload.rps,
): { graph: ResolvedGraph; flows: RegimeFlows } {
  const graph = resolveGraph(doc, using);
  const { order } = topologicalOrder(graph);
  return { graph, flows: propagate(graph, order, doc.workload, entryRps) };
}

/** The flow on a document edge, by its ID. */
export function edgeFlow(
  { graph, flows }: { graph: ResolvedGraph; flows: RegimeFlows },
  edgeId: string,
): Flow | undefined {
  const edge = graph.edges.find((candidate) => candidate.id === edgeId);
  return edge === undefined ? undefined : flows.edges.get(edge.key);
}
