import {
  type ArchitectureDoc,
  type EdgeSpec,
  type EngineResult,
  isOutside,
  type Issue,
  type NodeMetrics,
  type Regime,
  type ValidResult,
} from '@systemcraft/domain';
import {
  healthText,
  latencyUnstable,
  pathOverlays,
  regimeOf,
  ringOf,
  worsened,
} from '@/features/results';
import { rps } from '@/shared/format';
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

/** What the canvas shows from the preview: the newest answer and the valid result on screen. */
export interface CanvasPreview {
  /** The newest engine answer; its issues mark nodes and edges. */
  result: EngineResult | null;
  /** The valid result whose numbers are drawn (the newest, or the last one while `stale`). */
  shown: ValidResult | null;
  /** The valid result before `shown`, to tell when health got worse. */
  previous: ValidResult | null;
  stale: boolean;
}

type Hop = { ms: number; origin: 'explicit' | 'assumed' } | null;

/** The hop delay: the edge's own value, else the assumed default the engine applied, else unknown. */
function hopOf(spec: EdgeSpec, assumed: Hop): Hop {
  if (spec.hopLatencyMs !== undefined) return { ms: spec.hopLatencyMs, origin: 'explicit' };
  return assumed;
}

/** "Read · 800/s · hop 0 ms": the resolved operation, its rate and the hop delay (RES-FR-10). */
export function edgeLabel(read: number, write: number, hop: Hop): { short: string; full: string } {
  const operation =
    read > 0 && write > 0 ? 'Read + write' : read > 0 ? 'Read' : write > 0 ? 'Write' : 'Idle';
  const rate = `${rps(read > 0 && write > 0 ? read + write : read > 0 ? read : write)}/s`;
  const hopShort = hop
    ? `hop ${hop.ms} ms${hop.origin === 'assumed' ? ' (assumed)' : ''}`
    : 'hop unknown';
  const hopFull = hop
    ? hop.origin === 'explicit'
      ? `hop delay ${hop.ms} ms, set on this connection`
      : `hop delay ${hop.ms} ms, the assumed default (edge.hopLatencyMs)`
    : 'hop delay not reported';
  return {
    short: `${operation} · ${rate} · ${hopShort}`,
    full: `Read ${rps(read)}/s · Write ${rps(write)}/s · ${hopFull}. The target's service time is part of its own latency, not of the hop.`,
  };
}

export function deriveCanvas(
  doc: ArchitectureDoc,
  index: CatalogIndex,
  preview: CanvasPreview,
  regime: Regime,
  highlightedPath: string | null,
  spotlight: { nodeIds: string[]; edgeIds: string[] } | null = null,
) {
  const { shown, previous, stale } = preview;
  const metrics = shown ? regimeOf(shown, regime) : null;
  const regimeKey = shown && shown.regimes[regime] ? regime : 'baseline';
  const before = previous?.regimes[regimeKey] ?? null;
  const costByNode = shown && shown.cost.status === 'AVAILABLE' ? shown.cost.byNode : null;
  const issues = preview.result ? preview.result.issues : [];
  const nodeIssues = issuesBy(issues, 'nodeId');
  const edgeIssues = issuesBy(issues, 'edgeId');
  const path =
    highlightedPath && metrics
      ? metrics.latency.paths.find((p) => p.pathId === highlightedPath)
      : undefined;
  const spotNodes = new Set(spotlight?.nodeIds ?? []);
  const spotEdges = new Set(spotlight?.edgeIds ?? []);
  // A spotlight that finds nothing changes nothing; components dim the other components and the connections.
  const pathNodes = new Set(path?.nodeIds ?? []);
  const pathEdges = new Set(path?.edgeIds ?? []);
  const overlays = pathOverlays(shown, regime);
  const breaksAt = shown?.ceilings.breaksAtNodeId;
  const assumedHop = shown?.assumptionsApplied.find((a) => a.key === 'edge.hopLatencyMs');
  const defaultHop: Hop =
    assumedHop && typeof assumedHop.value === 'number'
      ? { ms: assumedHop.value, origin: 'assumed' }
      : null;

  const nodes = new Map<string, ServiceNodeData>();
  for (const spec of doc.nodes) {
    const variant = index.variants.get(spec.variant);
    const m = metrics?.nodes[spec.id];
    const config = effectiveConfig(variant, spec);
    const replicasProp = configProperties(variant).find(([key]) => key === 'replicas')?.[1];
    const own = nodeIssues.get(spec.id) ?? [];
    const errors = own.filter((i) => i.severity === 'error');
    const warnings = own.filter((i) => i.severity === 'warning');
    const was = before?.nodes[spec.id]?.health;
    const rhoPointer = `/regimes/${regimeKey}/nodes/${spec.id}/rho`;
    nodes.set(spec.id, {
      spec,
      family: variant?.family ?? spec.type,
      variantLabel: variant?.label ?? spec.variant,
      tierLabel: spec.tier ?? null,
      replicas:
        // A provider's capacity is its own limit, so there is no count of ours to change.
        replicasProp &&
        typeof config.replicas === 'number' &&
        !isOutside(spec) &&
        !spec.policies?.autoscaling
          ? {
              value: config.replicas,
              min: replicasProp.minimum ?? 1,
              max: replicasProp.maximum ?? 1000,
            }
          : null,
      scaling: spec.policies?.autoscaling ?? null,
      health: m?.health ?? null,
      ring: ringOf(m),
      healthText: m ? healthText(m) : null,
      rhoPointer: shown && rhoPointer in shown.derivations ? rhoPointer : null,
      unstable: latencyUnstable(m),
      monthlyMicroUsd: costByNode ? (costByNode[spec.id] ?? 0) : null,
      issues: {
        errors: errors.length,
        warnings: warnings.length,
        first: (errors[0] ?? warnings[0])?.message ?? null,
      },
      onPath: pathNodes.has(spec.id),
      dimmed:
        (Boolean(path) && !pathNodes.has(spec.id)) ||
        (spotNodes.size > 0 && !spotNodes.has(spec.id)),
      spotlit: spotNodes.has(spec.id),
      breaks: breaksAt === spec.id,
      critical: overlays.critical?.nodeIds.has(spec.id) ?? false,
      miss: overlays.miss?.nodeIds.has(spec.id) ?? false,
      worsened: m && was && worsened(was, m.health) ? { from: was, to: m.health } : null,
      resultKey: shown?.resultHash ?? null,
      stale: Boolean(m) && stale,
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
      label: rates ? edgeLabel(rates.readRps, rates.writeRps, hopOf(spec, defaultHop)) : null,
      onPath: pathEdges.has(spec.id),
      dimmed:
        (Boolean(path) && !pathEdges.has(spec.id)) ||
        (spotEdges.size > 0 && !spotEdges.has(spec.id)) ||
        spotNodes.size > 0,
      spotlit: spotEdges.has(spec.id),
      critical: overlays.critical?.edgeIds.has(spec.id) ?? false,
      miss: overlays.miss?.edgeIds.has(spec.id) ?? false,
      stale: Boolean(rates) && stale,
      problem: problem
        ? problem.hint
          ? `${problem.message} ${problem.hint}`
          : problem.message
        : null,
    });
  }
  return { nodes, edges, overlays };
}
