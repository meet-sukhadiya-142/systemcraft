import type {
  ArchitectureDoc,
  EngineResult,
  Issue,
  NodeMetrics,
  Regime,
} from '@systemcraft/domain';
import type { CatalogIndex } from '../model/catalog';
import { configProperties, effectiveConfig } from '../model/actions';
import type { FlowEdgeData, ServiceNodeData } from './types';

/** The binding utilisation (the dimension the engine says limits the node), else the highest one. */
export function bindingUtilisation(metrics: NodeMetrics | undefined): number | null {
  if (!metrics) return null;
  const toNumber = (v: number | 'unbounded' | undefined) => (v === 'unbounded' ? 10 : v);
  if (metrics.binding) {
    const value = toNumber(metrics.utilisation[metrics.binding]);
    if (value !== undefined) return value;
  }
  const values = Object.values(metrics.utilisation)
    .map(toNumber)
    .filter((v): v is number => v !== undefined);
  return values.length ? Math.max(...values) : null;
}

const issuesBy = (issues: Issue[], key: 'nodeId' | 'edgeId') => {
  const map = new Map<string, Issue[]>();
  for (const issue of issues) {
    const id = issue[key];
    if (id) map.set(id, [...(map.get(id) ?? []), issue]);
  }
  return map;
};

export function deriveCanvas(
  doc: ArchitectureDoc,
  index: CatalogIndex,
  result: EngineResult | null,
  regime: Regime,
  highlightedPath: string | null,
) {
  const valid = result?.valid ? result : null;
  const metrics = valid ? (valid.regimes[regime] ?? valid.regimes.baseline) : null;
  const costByNode = valid && valid.cost.status === 'AVAILABLE' ? valid.cost.byNode : null;
  const issues = result ? result.issues : [];
  const nodeIssues = issuesBy(issues, 'nodeId');
  const edgeIssues = issuesBy(issues, 'edgeId');
  const path =
    highlightedPath && metrics
      ? metrics.latency.paths.find((p) => p.pathId === highlightedPath)
      : undefined;
  const pathNodes = new Set(path?.nodeIds ?? []);
  const pathEdges = new Set(path?.edgeIds ?? []);
  const breaksAt = valid?.ceilings.breaksAtNodeId;

  const nodes = new Map<string, ServiceNodeData>();
  for (const spec of doc.nodes) {
    const variant = index.variants.get(spec.variant);
    const m = metrics?.nodes[spec.id];
    const config = effectiveConfig(variant, spec);
    const replicasProp = configProperties(variant).find(([key]) => key === 'replicas')?.[1];
    const own = nodeIssues.get(spec.id) ?? [];
    const errors = own.filter((i) => i.severity === 'error');
    const warnings = own.filter((i) => i.severity === 'warning');
    nodes.set(spec.id, {
      spec,
      family: variant?.family ?? spec.type,
      variantLabel: variant?.label ?? spec.variant,
      tierLabel: spec.tier ?? null,
      replicas:
        replicasProp && typeof config.replicas === 'number'
          ? {
              value: config.replicas,
              min: replicasProp.minimum ?? 1,
              max: replicasProp.maximum ?? 1000,
            }
          : null,
      health: m?.health ?? null,
      utilisation: bindingUtilisation(m),
      binding: m?.binding ?? null,
      monthlyMicroUsd: costByNode ? (costByNode[spec.id] ?? 0) : null,
      issues: {
        errors: errors.length,
        warnings: warnings.length,
        first: (errors[0] ?? warnings[0])?.message ?? null,
      },
      onPath: pathNodes.has(spec.id),
      dimmed: Boolean(path) && !pathNodes.has(spec.id),
      breaks: breaksAt === spec.id,
    });
  }

  const edges = new Map<string, FlowEdgeData>();
  for (const spec of doc.edges) {
    const rates = metrics?.edges[spec.id];
    const problem = (edgeIssues.get(spec.id) ?? []).find((i) => i.severity === 'error');
    edges.set(spec.id, {
      mode: spec.mode,
      carries: spec.carries,
      readRps: rates ? rates.readRps : null,
      writeRps: rates ? rates.writeRps : null,
      onPath: pathEdges.has(spec.id),
      dimmed: Boolean(path) && !pathEdges.has(spec.id),
      problem: problem
        ? problem.hint
          ? `${problem.message} ${problem.hint}`
          : problem.message
        : null,
    });
  }
  return { nodes, edges };
}
