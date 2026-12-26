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
// can follow the cache's size. Each size of such a node gets its own model, in which the traffic is fixed again.
// Free-tier designs, batch windows and branches with too many of those sizes are enumerated instead.

const SEPARABLE = new Set([
  'source',
  'router.quota',
  'router.elastic',
  'router.connections',
  'router.dns',
  'router.fanout',
  'filter',
  'cache.edge',
  'cache.distributed',
  'pool.instances',
  'pool.concurrency',
  'buffer.queue',
  'buffer.stream',
  'store.primaryReplica',
  'store.requestUnits',
  'store.requestQuota',
]);

const separable = (doc: ArchitectureDoc, bundles: Bundles): boolean =>
  !doc.settings.freeTier &&
  doc.nodes.every((node) => SEPARABLE.has(variantOf(node, bundles)?.archetype ?? ''));

/** The nodes whose own size changes the traffic of others: buffers, what reads from them, and caches with a working set. */
function steering(doc: ArchitectureDoc, bundles: Bundles): Set<string> {
  const archetype = new Map(doc.nodes.map((n) => [n.id, variantOf(n, bundles)?.archetype ?? '']));
  const isBuffer = (id: string): boolean => archetype.get(id)?.startsWith('buffer.') ?? false;
  return new Set([
    ...doc.nodes
      .filter(
        (n) =>
          isBuffer(n.id) ||
          (archetype.get(n.id) === 'cache.distributed' && n.config['workingSetGB'] !== undefined),
      )
      .map((n) => n.id),
    ...doc.edges.filter((e) => isBuffer(e.source)).map((e) => e.target),
  ]);
}

/** A store's open connections follow its callers' counts (A§8.7), so they count only where no caller is sized. */
const CALLER_DIMENSION = 'connections';

/** Engine runs that the bounds of one branch may take. */
const MAX_PROBES = 256;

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

/** What the search needs from a branch: a floor for its cost, and a bound and an estimate per combination. */
export interface BranchBounds {
  /** Engine runs it took to build. */
  readonly probes: number;
  /** Sum of every node's cheapest charge; null when a price is missing. */
  readonly floorMicroUsd: number | null;
  estimate(digits: readonly number[]): Estimate;
  /** Why this combination cannot win, or null. A tie with the budget or the best design found is never pruned. */
  bound(digits: readonly number[], limits: Limits, bestMicroUsd: number | null): Bound | null;
}

/**
 * The bounds of a branch, or null when it has none that are safe, or when trying every size is no more work than the
 * probes. One model is built for each combination of the sizes that steer traffic.
 */
export function boundsOf(
  input: EngineInput,
  space: Space,
  doc: ArchitectureDoc,
  applies: readonly boolean[],
  bundles: Bundles,
): BranchBounds | null {
  if (!separable(doc, bundles)) return null;
  const steers = steering(doc, bundles);
  const fixed = space.sizing.map((s, i) => applies[i] === true && steers.has(s.nodeId));
  const free = applies.map((on, i) => on && !fixed[i]);
  const radix = space.sizing.map((s, i) => (applies[i] ? s.choices.length : 1));
  const product = (of: readonly boolean[]): number =>
    radix.reduce((n, r, i) => n * (of[i] ? r : 1), 1);
  const parts = product(fixed);
  const probes = parts * Math.max(1, ...radix.filter((_, i) => free[i]));
  if (product(applies) <= probes || probes > MAX_PROBES) return null;

  const partOf = (digits: readonly number[]): number =>
    digits.reduce((n, digit, i) => (fixed[i] ? n * (radix[i] ?? 1) + digit : n), 0);
  const models: BranchModel[] = [];
  for (let part = 0; part < parts; part += 1) {
    const digits = radix.map(() => 0);
    let rest = part;
    for (let i = radix.length - 1; i >= 0; i -= 1)
      if (fixed[i]) {
        digits[i] = rest % (radix[i] ?? 1);
        rest = Math.floor(rest / (radix[i] ?? 1));
      }
    const sized = applySizing(doc, sizesAt(space, fixed, digits), bundles);
    const model = BranchModel.of(input, space, sized, free, bundles);
    if (!model) return null;
    models.push(model);
  }
  const [first] = models;
  if (!first) return null;
  if (models.length === 1) return first;
  const floors = models.map((m) => m.floorMicroUsd);
  const at = (digits: readonly number[]): BranchModel => models[partOf(digits)] ?? first;
  return {
    probes,
    floorMicroUsd: floors.some((f) => f === null)
      ? null
      : Math.min(...floors.map((f) => f ?? Infinity)),
    estimate: (digits) => at(digits).estimate(digits),
    bound: (digits, limits, best) => at(digits).bound(digits, limits, best),
  };
}

class BranchModel implements BranchBounds {
  readonly floorMicroUsd: number | null;

  private constructor(
    readonly probes: number,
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

  /** Null when a probe is not a valid design. */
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
    const followsCallers = new Set(
      doc.edges.filter((e) => isSized.has(e.source)).map((e) => e.target),
    );
    const rhoOf = (r: ValidResult, regime: Regime, id: string): number => {
      const node = r.regimes[regime]?.nodes[id];
      return Object.entries(node?.utilisation ?? {}).reduce(
        (most, [dimension, value]) =>
          dimension === CALLER_DIMENSION && followsCallers.has(id)
            ? most
            : Math.max(most, numeric(value)),
        0,
      );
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
    return new BranchModel(probes, nodeIds, fixedRho, sizedRho, paths, cost);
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
