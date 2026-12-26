import type {
  ArchitectureDoc,
  Bundles,
  EngineInput,
  FailedCheck,
  PolicyContext,
  PriceIssue,
  SizingChoice,
  SizingResult,
  SizingTarget,
  SizingValues,
} from '@systemcraft/domain';
import { backlogRho } from './backlog.js';
import { eligibility } from '@systemcraft/knowledge';
import { assess, type Assessed, byCloseness, byRank, counts, inputHash } from './assess.js';
import {
  applySizing,
  choiceAt,
  laddersOf,
  type NodeChoices,
  sizingChoices,
  variantOf,
} from './choices.js';

// The sizer (module 12 SCN-01, A§9.8). Loads are open-loop, so a node's utilisation depends only on its own size,
// except downstream of a buffer consumer, whose size sets the drain rate. Each node's cheapest sufficient choice is
// therefore a valid lower bound, and a full pass at the sum of those bounds proves the minimum.

/** Spaces up to this size are evaluated completely. */
const EXHAUSTIVE_MAX = 64;
/** Work cap of one call: a few milliseconds per evaluation against the 5 s task limit. */
const MAX_EVALUATIONS = 400;
const MAX_IMPROVEMENTS = 24;

type Position = { ladder: number; index: number };

export type ExplicitSizing = readonly { nodeId: string; choices: readonly SizingValues[] }[];

class Work {
  used = 0;
  readonly priceIssues = new Map<string, PriceIssue>();
  private readonly seen = new Map<string, Assessed | null>();

  constructor(
    private readonly input: EngineInput,
    readonly nodes: readonly NodeChoices[],
    readonly target: SizingTarget,
    readonly bundles: Bundles,
  ) {}

  get exhausted(): boolean {
    return this.used >= MAX_EVALUATIONS;
  }
  doc(picks: readonly Position[]): ArchitectureDoc {
    const sizing = this.nodes.map((n, i) =>
      choiceAt(n, picks[i]?.ladder ?? 0, picks[i]?.index ?? 0),
    );
    return applySizing(this.input.doc, sizing as SizingChoice[], this.bundles);
  }
  at(picks: readonly Position[]): Assessed | null {
    const key = picks.map((p) => `${p.ladder}.${p.index}`).join(',');
    const known = this.seen.get(key);
    if (known !== undefined) return known;
    this.used += 1;
    const found = assess({ ...this.input, doc: this.doc(picks) }, this.target, this.bundles);
    if (found?.result.cost.status === 'UNAVAILABLE') {
      const issue = found.result.cost.reason;
      this.priceIssues.set(`${issue.nodeId ?? ''}:${issue.item}`, issue);
    }
    this.seen.set(key, found);
    return found;
  }
}

/** Drops counts that break a mandatory requirement naming this node's own count (A§9.8 step 1). */
function withinPolicy(
  doc: ArchitectureDoc,
  nodes: readonly NodeChoices[],
  policy: PolicyContext,
  bundles: Bundles,
): NodeChoices[] {
  if (!policy.capabilities.some((c) => c.level === 'must') && policy.rules.length === 0)
    return [...nodes];
  return nodes.map((node) => {
    const at = doc.nodes.findIndex((n) => n.id === node.nodeId);
    const breaks = (ladder: number, index: number): boolean => {
      const sized = applySizing(doc, [choiceAt(node, ladder, index)], bundles);
      const { gaps, violations } = eligibility(sized, null, policy, bundles);
      return [...gaps, ...violations].some((f) =>
        f.outcome.evidence.pointers.some(
          (p) =>
            /\/(replicas|readReplicas|shards|brokers)$/.test(p) && p.startsWith(`/nodes/${at}/`),
        ),
      );
    };
    const ladders = node.ladders.map((ladder, l) => {
      if (ladder.counts.length < 2) return ladder;
      const first = breaks(l, 0);
      const second = breaks(l, 1);
      if (first === second) return ladder;
      return { ...ladder, counts: first ? ladder.counts.slice(1) : ladder.counts.slice(0, 1) };
    });
    return { ...node, ladders };
  });
}

/** The caches in front of a store: every write that reaches it also clears an entry there (A§8.5). */
function cachesOf(doc: ArchitectureDoc, storeId: string): string[] {
  const callers = new Set(doc.edges.filter((e) => e.target === storeId).map((e) => e.source));
  return doc.nodes.flatMap(({ id, type }) => {
    if (type !== 'cache') return [];
    const backing = doc.edges.filter((e) => e.source === id);
    // Without a connection of its own, a cache stands in front of what its caller also calls (R-CA, A§8.4).
    const inFront =
      backing.length > 0
        ? backing.some((e) => e.target === storeId)
        : doc.edges.some((e) => e.target === id && callers.has(e.source));
    return inFront ? [id] : [];
  });
}

/** Buffers whose drain a sizable node sets alone, and the nodes whose load that drain changes. */
function couplings(doc: ArchitectureDoc, nodes: readonly NodeChoices[], bundles: Bundles) {
  const sizable = new Set(nodes.map((n) => n.nodeId));
  const isBuffer = new Set(
    doc.nodes
      .filter((n) => variantOf(n, bundles)?.archetype.startsWith('buffer.'))
      .map((n) => n.id),
  );
  const drainedBy = new Map<string, string>();
  /** Readers of a stream that has several: each is behind, or not, by itself. */
  const readers = new Set<string>();
  const coupled = new Set<string>();
  const queue: string[] = [];
  for (const id of isBuffer) {
    const consumers = doc.edges.filter((e) => e.source === id).map((e) => e.target);
    const own = consumers.filter((c) => sizable.has(c));
    if (own.length === 0) continue;
    if (consumers.length === 1 && own[0] !== undefined) drainedBy.set(id, own[0]);
    else for (const c of [id, ...own]) coupled.add(c);
    const isStream =
      variantOf(
        doc.nodes.find((n) => n.id === id)!,
        bundles,
      )?.archetype === 'buffer.stream';
    if (isStream && consumers.length > 1) for (const c of own) readers.add(c);
    queue.push(...own);
  }
  const next = (id: string): string[] => [
    ...doc.edges.filter((e) => e.source === id).map((e) => e.target),
    ...cachesOf(doc, id),
  ];
  const reach = (from: readonly string[]): Set<string> => {
    const found = new Set<string>();
    const open = [...from];
    for (let id = open.pop(); id !== undefined; id = open.pop()) {
      for (const target of next(id)) {
        if (found.has(target)) continue;
        found.add(target);
        open.push(target);
      }
    }
    return found;
  };
  for (const id of reach(queue)) coupled.add(id);
  // A node is sized after every buffer consumer upstream of it.
  const level = new Map<string, number>();
  for (const consumer of new Set(queue)) {
    for (const id of reach([consumer])) level.set(id, (level.get(id) ?? 0) + 1);
  }
  return { drainedBy, readers, coupled, level };
}

/** Highest utilisation a node answers for: its own and that of the buffers it drains alone. */
function loadOf(a: Assessed, ids: readonly string[], target: SizingTarget): number {
  let rho = 0;
  for (const [regime, r] of Object.entries(a.result.regimes)) {
    if (!counts(target, regime)) continue;
    for (const id of ids) {
      const value = r.nodes[id]?.rho;
      if (value === 'unbounded') return Number.POSITIVE_INFINITY;
      if (typeof value === 'number') rho = Math.max(rho, value);
    }
  }
  return rho;
}

const fits = (rho: number, target: SizingTarget): boolean =>
  target.feasibilityMode === 'healthy_only' ? rho < 0.7 : rho <= 0.95;

/** Finds the smallest sufficient count of one ladder by proportional steps, then bisection. */
class Probe {
  private low = -1;
  private high: number;
  private tries = 0;
  private closest = { index: 0, rho: Number.POSITIVE_INFINITY };
  /** Set once no count passes: the bounds of the smallest one that comes as close as the closest. */
  private trim: { low: number; high: number } | null = null;
  index = 0;
  done = false;

  constructor(
    private readonly ladder: readonly number[],
    private readonly target: SizingTarget,
  ) {
    this.high = ladder.length;
  }
  get found(): boolean {
    return this.high < this.ladder.length;
  }
  /** The utilisation of the least overloaded count tried; 0 once one passes, because then only cost matters. */
  get over(): number {
    return this.found ? 0 : this.closest.rho;
  }
  /** The smallest passing index, else the one with the least utilisation. */
  get best(): number {
    return this.found ? this.high : this.closest.index;
  }
  report(rho: number): void {
    if (this.done) return;
    if (this.trim) {
      if (rho <= this.closest.rho) this.trim.high = this.index;
      else this.trim.low = this.index;
      this.closest.index = this.trim.high;
      this.halve(this.trim);
      return;
    }
    this.tries += 1;
    if (rho < this.closest.rho) this.closest = { index: this.index, rho };
    if (fits(rho, this.target)) this.high = this.index;
    else this.low = this.index;
    if (this.low + 1 >= this.high) {
      if (this.found) this.done = true;
      else {
        // More of the same helps only the part that can be shared out, such as reads, so the rest would be wasted.
        this.trim = { low: -1, high: this.closest.index };
        this.halve(this.trim);
      }
      return;
    }
    const limit = this.target.feasibilityMode === 'healthy_only' ? 0.7 : 0.95;
    let next: number;
    if (!this.found && this.tries >= 4) next = this.ladder.length - 1;
    else if (this.tries >= 4) next = Math.floor((this.low + this.high) / 2);
    else {
      const count = Math.max(1, this.ladder[this.index] ?? 1);
      const wanted = Number.isFinite(rho) ? Math.ceil((count * rho) / limit) : count * 4;
      next = this.ladder.findIndex((c) => c >= wanted);
      if (next < 0) next = this.ladder.length - 1;
    }
    this.index = Math.min(this.high - 1, Math.max(this.low + 1, next));
  }
  private halve({ low, high }: { low: number; high: number }): void {
    if (low + 1 >= high) this.done = true;
    else this.index = Math.floor((low + high) / 2);
  }
}

/**
 * Per node and tier: the smallest sufficient count. Probes all nodes of one level in the same evaluations, with the
 * levels before it held at `held`.
 */
function sufficient(
  work: Work,
  answersFor: readonly (readonly string[])[],
  held: readonly (Position | undefined)[],
  probing: ReadonlySet<number>,
  /** How far a node is behind in the streams it reads beside others. */
  behind: (a: Assessed, i: number) => number,
): Probe[][] {
  const probes = work.nodes.map((n) => n.ladders.map((l) => new Probe(l.counts, work.target)));
  const rounds = Math.max(0, ...[...probing].map((i) => probes[i]?.length ?? 0));
  for (let ladder = 0; ladder < rounds; ladder += 1) {
    const current = probes.map((p) => Math.min(ladder, p.length - 1));
    const open = () => [...probing].some((i) => probes[i]?.[current[i] ?? 0]?.done === false);
    while (open() && !work.exhausted) {
      const picks = current.map((l, i) => {
        const probe = probes[i]?.[l];
        const index = probe ? (probe.done ? probe.best : probe.index) : 0;
        return held[i] ?? { ladder: l, index };
      });
      const found = work.at(picks);
      if (!found) return probes;
      for (const i of probing) {
        const load = loadOf(found, answersFor[i] ?? [], work.target);
        probes[i]?.[current[i] ?? 0]?.report(Math.max(load, behind(found, i)));
      }
    }
  }
  return probes;
}

interface Priced extends Position {
  cost: number | null;
  /** How overloaded this choice still is; 0 when it is sufficient. */
  over: number;
}

/**
 * Prices each node's sufficient choices, or all of its tiers when none is sufficient; a node's cost never depends on
 * another node's size.
 */
function priced(
  work: Work,
  probes: readonly Probe[][],
  held: readonly (Position | undefined)[],
): Priced[][] {
  const options: Priced[][] = probes.map((node, i) => {
    const fixed = held[i];
    if (fixed) return [{ ...fixed, cost: null, over: 0 }];
    const passing = node.flatMap((p, ladder) =>
      p.found ? [{ ladder, index: p.best, cost: null, over: 0 }] : [],
    );
    return passing.length > 0
      ? passing
      : node.map((p, ladder) => ({ ladder, index: p.best, cost: null, over: p.over }));
  });
  const rounds = options.reduce((most, o) => Math.max(most, o.length), 0);
  for (let round = 0; round < rounds; round += 1) {
    const picks = options.map((o) => o[Math.min(round, o.length - 1)] ?? { ladder: 0, index: 0 });
    const cost = work.at(picks)?.result.cost;
    if (cost?.status !== 'AVAILABLE') continue;
    options.forEach((o, i) => {
      const choice = o[round];
      const nodeId = work.nodes[i]?.nodeId;
      if (choice && nodeId !== undefined) choice.cost = cost.byNode[nodeId] ?? 0;
    });
  }
  return options;
}

/** The cheapest sufficient choice; when none is sufficient, the least overloaded one, whatever it costs (A§9.8). */
const closestOf = (options: readonly Priced[]): Position => {
  let best: Priced | undefined;
  for (const o of options) {
    const cheaper = best && o.cost !== null && (best.cost === null || o.cost < best.cost);
    if (!best || o.over < best.over || (o.over === best.over && cheaper)) best = o;
  }
  return { ladder: best?.ladder ?? 0, index: best?.index ?? 0 };
};

/** Overloads that no size fixes: nodes the drain never touches, still overloaded at their best size. */
function unfixable(a: Assessed, coupled: ReadonlySet<string>, target: SizingTarget): FailedCheck[] {
  const limit = target.feasibilityMode === 'healthy_only' ? 0.7 : 0.95;
  return Object.entries(a.result.regimes).flatMap(([regime, r]) => {
    if (!counts(target, regime)) return [];
    return Object.entries(r.nodes).flatMap(([nodeId, node]): FailedCheck[] => {
      const { rho } = node;
      if (coupled.has(nodeId) || typeof rho !== 'number' || fits(rho, target)) return [];
      return [
        {
          check: 'throughput',
          regime: regime as FailedCheck['regime'],
          status: 'FAIL',
          actual: rho,
          target: limit,
          unit: 'ratio',
          margin: limit - rho,
          evidencePointer: `/regimes/${regime}/nodes/${nodeId}/rho`,
          limiting: { nodeId, metric: node.binding, threshold: limit },
        } as FailedCheck,
      ];
    });
  });
}

const outcome = (
  a: Assessed,
  work: Work,
  status: SizingResult['status'],
  coverage: SizingResult['coverage'],
  extra: Partial<Extra> = {},
): SizingResult => {
  const sized = { input: a.input, inputHash: inputHash(a.input, work.bundles) };
  const issues = [...work.priceIssues.values()];
  return {
    status,
    asBuilt: sized,
    best: a.failed.length === 0 ? { ...sized, costMicroUsd: a.costMicroUsd } : null,
    failed: a.failed,
    ...(issues.length > 0 ? { priceIssues: issues } : {}),
    coverage,
    ...extra,
  };
};
type Extra = { limiting: FailedCheck[]; reason: string };

/** Every configuration of a small space, in declared order with the last node fastest. */
function exhaustive(work: Work, policy: PolicyContext): SizingResult | null {
  const rows: { a: Assessed; broken: string[] }[] = [];
  const steps = work.nodes.map((n) =>
    n.ladders.flatMap((l, ladder) => l.counts.map((_, index) => ({ ladder, index }))),
  );
  const total = steps.reduce((product, s) => product * s.length, 1);
  for (let position = 0; position < total; position += 1) {
    let rest = position;
    const picks: Position[] = [];
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      const options = steps[i] ?? [];
      picks.unshift(options[rest % options.length] ?? { ladder: 0, index: 0 });
      rest = Math.floor(rest / options.length);
    }
    const a = work.at(picks);
    if (!a) continue;
    const { gaps, violations } = eligibility(a.input.doc, a.result, policy, work.bundles);
    rows.push({
      a,
      broken: [...gaps.map((g) => g.capabilityId), ...violations.map((v) => v.ruleId)],
    });
  }
  // A requirement no size can meet is the caller's eligibility question; one that some size meets filters here.
  const admissible = rows.filter(({ broken }) =>
    broken.every((id) => rows.every((other) => other.broken.includes(id))),
  );
  const candidates = admissible.map((r) => r.a);
  const feasible = candidates.filter((a) => a.failed.length === 0).sort(byRank);
  const winner = feasible.find((a) => a.costMicroUsd !== null);
  const unpriced = feasible.filter((a) => a.costMicroUsd === null);
  if (winner) {
    return unpriced.length === 0
      ? outcome(winner, work, 'OPTIMAL', 'complete')
      : outcome(winner, work, 'FEASIBLE_CANDIDATE', 'partial', {
          reason: 'A configuration that may fit has no price',
        });
  }
  if (unpriced[0]) return outcome(unpriced[0], work, 'UNPRICED', 'partial');
  const closest = [...candidates].sort(byCloseness)[0];
  return closest
    ? outcome(closest, work, 'NO_SOLUTION', 'complete', { limiting: closest.failed })
    : null;
}

/** Sizes this near the fastest that was found are as good as it, when even that one misses the target. */
const AS_FAST = 1.05;

const fails = (a: Assessed, check: FailedCheck['check']): boolean =>
  a.failed.some((f) => f.check === check);

/**
 * When no step reached the latency target, the time is spent somewhere more capacity does not help, such as an outside
 * provider. Of the sizes tried, the cheapest that is as good as the fastest is kept: speed that misses the target anyway
 * is not worth its price. Only for sizes that carry the load; for the others the closest size is chosen as it is.
 */
function worthwhile<T extends { a: Assessed }>(tried: readonly T[], fastest: T): T {
  if (!fails(fastest.a, 'latency') || fails(fastest.a, 'throughput')) return fastest;
  const limit = fastest.a.latencyMs * AS_FAST;
  if (!Number.isFinite(limit)) return fastest;
  return tried.reduce((best, t) => {
    if (t.a.latencyMs > limit || fails(t.a, 'throughput') || t.a.costMicroUsd === null) return best;
    return best.a.costMicroUsd === null || t.a.costMicroUsd < best.a.costMicroUsd ? t : best;
  }, fastest);
}

/** Starts from the cheapest sufficient sizes and buys latency at the best rate per micro-dollar (A§9.8 step 2). */
function improve(
  work: Work,
  start: { picks: Position[]; a: Assessed },
  options: readonly Priced[][],
): { picks: Position[]; a: Assessed } {
  const steps = (at: { picks: Position[] }): Position[][] =>
    work.nodes.flatMap((node, i) => {
      const now = at.picks[i] ?? { ladder: 0, index: 0 };
      const last = (node.ladders[now.ladder]?.counts.length ?? 1) - 1;
      const larger = now.index < last ? [{ ladder: now.ladder, index: now.index + 1 }] : [];
      // A tier that overloads more is never a better choice, however cheap or fast it looks.
      const held = options[i]?.find((o) => o.ladder === now.ladder)?.over ?? 0;
      const others = (options[i] ?? []).filter((o) => o.ladder !== now.ladder && o.over <= held);
      return [...larger, ...others].map(({ ladder, index }) =>
        at.picks.map((p, j) => (j === i ? { ladder, index } : p)),
      );
    });
  let current = start;
  const tried = [start];
  for (let round = 0; round < MAX_IMPROVEMENTS && !work.exhausted; round += 1) {
    const done = !current.a.failed.some((f) => f.check === 'latency');
    let next: { picks: Position[]; a: Assessed; rate: number } | undefined;
    for (const picks of steps(current)) {
      if (work.exhausted) break;
      const a = work.at(picks);
      if (!a || a.costMicroUsd === null || current.a.costMicroUsd === null) continue;
      const extra = a.costMicroUsd - current.a.costMicroUsd;
      // Once latency passes, only free or cheaper steps that fail nothing new and rank higher.
      if (
        done
          ? a.failed.length > current.a.failed.length || byRank(a, current.a) >= 0
          : a.latencyMs >= current.a.latencyMs
      )
        continue;
      if (
        !done &&
        a.failed.some((f) => f.check === 'throughput') &&
        !current.a.failed.some((f) => f.check === 'throughput')
      )
        continue;
      const saved = current.a.latencyMs - a.latencyMs;
      const rate = extra <= 0 ? Number.POSITIVE_INFINITY : saved / extra;
      const better =
        next === undefined || rate > next.rate || (rate === next.rate && byRank(a, next.a) < 0);
      if (better) next = { picks, a, rate };
    }
    if (!next) break;
    current = next;
    tried.push(next);
  }
  return worthwhile(tried, current);
}

/**
 * Sizes a design to meet `target` at the lowest cost it can find or prove, under the pinned policy. `asBuilt` is
 * always valid and never relabelled feasible. `space` restricts the choices to an explicit list.
 */
export function sizeAll(
  input: EngineInput,
  target: SizingTarget,
  bundles: Bundles,
  policy: PolicyContext,
  space?: ExplicitSizing,
): SizingResult {
  const locks = [...target.locks, ...policy.locks];
  const declared = space
    ? laddersOf(input.doc, space, bundles)
    : sizingChoices(input.doc, bundles, locks);
  const nodes = withinPolicy(input.doc, declared, policy, bundles);
  const work = new Work(input, nodes, target, bundles);
  const size = nodes.reduce(
    (product, n) => product * n.ladders.reduce((sum, l) => sum + l.counts.length, 0),
    1,
  );
  const unsized = (): SizingResult => {
    const asIs = { input, inputHash: inputHash(input, bundles) };
    return {
      status: 'INCOMPLETE',
      asBuilt: asIs,
      best: null,
      failed: assess(input, target, bundles)?.failed ?? [],
      coverage: 'partial',
      reason: 'The design could not be sized',
    };
  };
  if (size <= EXHAUSTIVE_MAX) return exhaustive(work, policy) ?? unsized();

  const { drainedBy, readers, coupled, level } = couplings(input.doc, nodes, bundles);
  const answersFor = nodes.map((n) => [
    n.nodeId,
    ...[...drainedBy].filter(([, consumer]) => consumer === n.nodeId).map(([buffer]) => buffer),
  ]);
  const behind = (a: Assessed, i: number): number => {
    const nodeId = nodes[i]?.nodeId ?? '';
    if (!readers.has(nodeId)) return 0;
    return backlogRho(input.doc, a.result, nodeId, (regime) => counts(target, regime));
  };
  const levels = nodes.map((n) => level.get(n.nodeId) ?? 0);
  const options: Priced[][] = nodes.map(() => []);
  const held: (Position | undefined)[] = nodes.map(() => undefined);
  for (const at of [...new Set(levels)].sort((a, b) => a - b)) {
    const probing = new Set(levels.flatMap((l, i) => (l === at ? [i] : [])));
    const found = priced(work, sufficient(work, answersFor, held, probing, behind), held);
    for (const i of probing) {
      options[i] = found[i] ?? [];
      held[i] = closestOf(options[i] ?? []);
    }
  }
  const picks = held.map((p) => p ?? { ladder: 0, index: 0 });
  const floor = work.at(picks);
  if (!floor) return unsized();
  const proven =
    !work.exhausted && options.every((o) => o.every((c) => c.cost !== null)) && coupled.size === 0;
  if (floor.costMicroUsd === null && floor.failed.length === 0)
    return outcome(floor, work, 'UNPRICED', 'partial');

  const { a } = improve(work, { picks, a: floor }, options);
  const closest = byCloseness(a, floor) <= 0 ? a : floor;
  // Only what the returned design still overloads is beyond every size.
  const still = new Set(unfixable(closest, coupled, target).map((f) => f.limiting?.nodeId));
  const overloaded = work.exhausted
    ? []
    : unfixable(floor, coupled, target).filter((f) => still.has(f.limiting?.nodeId));
  if (overloaded.length > 0)
    return outcome(closest, work, 'NO_SOLUTION', 'complete', { limiting: overloaded });
  const budget = floor.failed.filter((f) => f.check === 'budget');
  if (budget.length > 0 && proven)
    return outcome(closest, work, 'NO_SOLUTION', 'complete', { limiting: budget });
  if (a.failed.length === 0) {
    return proven && a.costMicroUsd === floor.costMicroUsd
      ? outcome(a, work, 'OPTIMAL', 'complete')
      : outcome(a, work, 'FEASIBLE_CANDIDATE', 'partial');
  }
  return outcome(closest, work, 'INCOMPLETE', 'partial', {
    reason: 'No feasible size was found before the search stopped',
  });
}
