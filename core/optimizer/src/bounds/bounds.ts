import type {
  ArchitectureDoc,
  Bundles,
  EngineInput,
  Regime,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { numeric } from '../sizer/assess.js';
import { applySizing, variantOf } from '../sizer/choices.js';
import { sizesAt, type Space } from '../space/positions.js';

// Sound bounds for one branch (A§10.8). A node's utilisation, latency and charge depend on the traffic and on its own
// size only, so a few probes read them for every choice at once and every combination follows by adding. That fails
// where a size changes the traffic of another node: a buffer passes on what its consumers can take, and a hit ratio
// can follow the shard count. Such branches, and autoscaled or free-tier ones, are enumerated instead.

const SEPARABLE = new Set([
  'source',
  'router.quota',
  'router.elastic',
  'cache.edge',
  'cache.distributed',
  'pool.instances',
  'pool.concurrency',
  'buffer.queue',
  'buffer.stream',
  'store.primaryReplica',
  'store.requestUnits',
]);

function separable(doc: ArchitectureDoc, sized: ReadonlySet<string>, bundles: Bundles): boolean {
  const buffers = new Set(
    doc.nodes
      .filter((n) => variantOf(n, bundles)?.archetype.startsWith('buffer.'))
      .map((n) => n.id),
  );
  return (
    !doc.settings.freeTier &&
    ![...buffers].some((id) => sized.has(id)) &&
    !doc.edges.some((e) => buffers.has(e.source) && sized.has(e.target)) &&
    doc.nodes.every((node) => {
      const archetype = variantOf(node, bundles)?.archetype ?? '';
      return (
        SEPARABLE.has(archetype) &&
        node.policies?.autoscaling === undefined &&
        !(archetype === 'cache.distributed' && node.config['workingSetGB'] !== undefined)
      );
    })
  );
}

/** What a combination of sizes reaches at best. Infinity stands for unstable or unbounded. */
export interface Estimate {
  rho: { regime: Regime; nodeId: string | null; value: number }[];
  latency: { regime: Regime; value: number }[];
  costMicroUsd: number | null;
}

export interface Bound {
  reasonCode: 'BOUND_CAPACITY' | 'BOUND_LATENCY' | 'BOUND_COST';
  text: string;
}

export interface Limits {
  strict: boolean;
  maxLatencyMs: number;
  budgetMicroUsd: number;
}

/** Room for floating-point addition in another order than the engine's. */
const SLACK = 1 + 1e-9;

export const overloadedAt = (rho: number, strict: boolean): boolean =>
  strict ? rho >= 0.7 * SLACK : rho > 0.95 * SLACK;

interface PathModel {
  regime: Regime;
  /** Hops of unsized nodes. */
  fixed: number;
  /** Per sized node, the time spent in it for each choice. */
  sized: number[][];
}

export class BranchModel {
  /** Sum of every node's cheapest charge; null when a price is missing. */
  readonly floorMicroUsd: number | null;

  private constructor(
    private readonly nodeIds: readonly string[],
    private readonly fixedRho: { regime: Regime; nodeId: string | null; value: number }[],
    private readonly sizedRho: { regime: Regime; rho: number[][] }[],
    private readonly paths: PathModel[],
    private readonly cost: { fixed: number; sized: number[][]; nodes: number } | null,
  ) {
    this.floorMicroUsd = cost
      ? Math.max(
          0,
          cost.sized.reduce((sum, choices) => sum + Math.min(...choices), cost.fixed) - cost.nodes,
        )
      : null;
  }

  /** Null when the branch has no safe bound, or when trying every size is no more work than the probes. */
  static of(
    input: EngineInput,
    space: Space,
    doc: ArchitectureDoc,
    applies: readonly boolean[],
    bundles: Bundles,
  ): BranchModel | null {
    const radix = space.sizing.map((s, i) => (applies[i] ? s.choices.length : 1));
    const probes = Math.max(1, ...radix);
    const nodeIds = space.sizing.map((s) => s.nodeId);
    const isSized = new Set(nodeIds.filter((_, i) => applies[i]));
    if (radix.reduce((a, b) => a * b, 1) <= probes || !separable(doc, isSized, bundles))
      return null;

    const results: ValidResult[] = [];
    for (let i = 0; i < probes; i += 1) {
      const digits = radix.map((r) => Math.min(i, r - 1));
      const sized = applySizing(doc, sizesAt(space, applies, digits), bundles);
      const result = evaluate({ ...input, doc: sized }, bundles);
      if (!result.valid) return null;
      results.push(result);
    }
    const [first] = results;
    if (!first) return null;
    /** The probe that shows a node at one of its choices. */
    const at = (choice: number): ValidResult => results[choice] ?? first;
    const regimes = Object.keys(first.regimes) as Regime[];
    const perChoice = (read: (r: ValidResult, nodeId: string) => number): number[][] =>
      nodeIds.map((id, i) =>
        applies[i] ? Array.from({ length: radix[i] ?? 1 }, (_, c) => read(at(c), id)) : [0],
      );
    const rhoOf = (r: ValidResult, regime: Regime, id: string): number => {
      const value = r.regimes[regime]?.nodes[id]?.rho;
      return value === undefined || value === 'not_applicable' ? 0 : numeric(value);
    };

    const fixedRho = regimes.flatMap((regime) =>
      Object.keys(first.regimes[regime]?.nodes ?? {})
        .filter((id) => !isSized.has(id))
        .map((nodeId) => ({
          regime,
          nodeId,
          value: Math.min(...results.map((r) => rhoOf(r, regime, nodeId))),
        })),
    );
    const sizedRho = regimes.map((regime) => ({
      regime,
      rho: perChoice((r, id) => rhoOf(r, regime, id)),
    }));

    // A choice whose path was not the slowest one in its probe leaves a zero: a lower bound, never a guess.
    const paths: PathModel[] = [];
    for (const regime of regimes) {
      const found = new Map<string, ({ ms: Map<string, number> } | undefined)[]>();
      results.forEach((r, probe) => {
        for (const path of r.regimes[regime]?.latency.paths ?? []) {
          if (!path.active) continue;
          const key = `${path.pathId}:${path.edgeIds.join(',')}`;
          const seen = found.get(key) ?? [];
          const ms = new Map<string, number>();
          for (const hop of path.hops)
            ms.set(hop.nodeId, (ms.get(hop.nodeId) ?? 0) + numeric(hop.ms));
          seen[probe] = { ms };
          found.set(key, seen);
        }
      });
      for (const seen of found.values()) {
        const probesSeen = Array.from({ length: probes }, (_, i) => seen[i]);
        const fixedIds = new Set(
          probesSeen.flatMap((p) => [...(p?.ms.keys() ?? [])]).filter((id) => !isSized.has(id)),
        );
        let fixed = 0;
        for (const id of fixedIds)
          fixed += Math.min(...probesSeen.flatMap((p) => (p ? [p.ms.get(id) ?? 0] : [])));
        paths.push({
          regime,
          fixed,
          sized: nodeIds.map((id, i) =>
            applies[i]
              ? Array.from({ length: radix[i] ?? 1 }, (_, c) => probesSeen[c]?.ms.get(id) ?? 0)
              : [0],
          ),
        });
      }
    }

    const priced = results.every((r) => r.cost.status === 'AVAILABLE');
    const charge = (r: ValidResult, id: string): number =>
      r.cost.status === 'AVAILABLE' ? (r.cost.byNode[id] ?? 0) : 0;
    const cost = priced
      ? {
          fixed: doc.nodes
            .filter((n) => !isSized.has(n.id))
            .reduce((sum, n) => sum + Math.min(...results.map((r) => charge(r, n.id))), 0),
          sized: perChoice(charge),
          nodes: doc.nodes.length,
        }
      : null;
    return new BranchModel(nodeIds, fixedRho, sizedRho, paths, cost);
  }

  estimate(digits: readonly number[]): Estimate {
    const pick = (table: readonly (readonly number[])[]): number[] =>
      table.map((choices, i) => choices[digits[i] ?? 0] ?? choices[0] ?? 0);
    const rho = this.sizedRho.map(({ regime, rho: table }) => {
      let worst: { regime: Regime; nodeId: string | null; value: number } = {
        regime,
        nodeId: null,
        value: 0,
      };
      pick(table).forEach((value, i) => {
        if (value > worst.value) worst = { regime, nodeId: this.nodeIds[i] ?? null, value };
      });
      for (const f of this.fixedRho) if (f.regime === regime && f.value > worst.value) worst = f;
      return worst;
    });
    const latency = new Map<Regime, number>();
    for (const path of this.paths) {
      const total = pick(path.sized).reduce((sum, ms) => sum + ms, path.fixed);
      latency.set(path.regime, Math.max(latency.get(path.regime) ?? 0, total));
    }
    return {
      rho,
      latency: [...latency].map(([regime, value]) => ({ regime, value })),
      costMicroUsd: this.cost
        ? Math.max(
            0,
            pick(this.cost.sized).reduce((sum, c) => sum + c, this.cost.fixed) - this.cost.nodes,
          )
        : null,
    };
  }

  /** Why this combination cannot win, or null. A tie with the budget or the best design found is never pruned. */
  bound(digits: readonly number[], limits: Limits, bestMicroUsd: number | null): Bound | null {
    const { rho, latency, costMicroUsd } = this.estimate(digits);
    const full = rho.find((r) => overloadedAt(r.value, limits.strict));
    if (full)
      return {
        reasonCode: 'BOUND_CAPACITY',
        text: `/regimes/${full.regime}/nodes/${full.nodeId ?? ''}/rho ≥ ${show(full.value)} against ${limits.strict ? 0.7 : 0.95}`,
      };
    const slow = latency.find((l) => l.value > limits.maxLatencyMs * SLACK);
    if (slow)
      return {
        reasonCode: 'BOUND_LATENCY',
        text: `/regimes/${slow.regime}/latency/e2eMs ≥ ${show(slow.value)} ms against ${limits.maxLatencyMs} ms`,
      };
    if (costMicroUsd === null) return null;
    if (costMicroUsd > limits.budgetMicroUsd)
      return {
        reasonCode: 'BOUND_COST',
        text: `/cost/totalMicroUsd ≥ ${costMicroUsd} against the budget of ${limits.budgetMicroUsd}`,
      };
    if (bestMicroUsd !== null && costMicroUsd > bestMicroUsd)
      return {
        reasonCode: 'BOUND_COST',
        text: `/cost/totalMicroUsd ≥ ${costMicroUsd} against ${bestMicroUsd} for the best design found`,
      };
    return null;
  }
}

const show = (value: number): string =>
  Number.isFinite(value) ? String(Math.floor(value * 1000) / 1000) : 'unstable';
