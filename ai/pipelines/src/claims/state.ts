import { type ArchitectureDoc, isOutside, type ValidResult } from '@systemcraft/domain';

// How a part is doing, in the words and colours of the canvas (errata 2026-12-27). A band alone does not say it: amber
// is a miss where every part has to be healthy, and a worker is handed no more than it can take, so one that falls
// behind never looks fuller than 95%.

const BANDS = {
  idle: 'has no traffic',
  healthy: 'is in the Healthy band, shown in green',
  warning: 'is in the Warning band, shown in amber',
  critical: 'is in the Critical band, shown in red: it has no safe room left',
  elastic: 'scales with its load, so it has no band',
} as const;
const COPES = ': it still copes, with little room to spare';
const BREAKS_RULE = '. That is a miss here, because this design asks every part to stay healthy';

const CRITICAL = 0.95;
const over = (share: number | 'unbounded' | undefined, limit: number): boolean =>
  share === 'unbounded' || (share !== undefined && share > limit);

export interface Behind {
  /** The queue or stream whose messages wait. */
  bufferId: string;
  why: 'pace' | 'batch' | 'wait';
}

/** What a worker does not keep up with (A§8.6), or null: more arrives than it takes, a load ends late, or it waits too long. */
export function behindOf(
  { edges }: Pick<ArchitectureDoc, 'edges'>,
  { regimes }: Pick<ValidResult, 'regimes'>,
  nodeId: string,
): Behind | null {
  const found: Behind[] = [];
  const feeds = edges.filter((e) => e.target === nodeId && e.mode === 'async');
  for (const { source: bufferId } of feeds)
    for (const [regime, { queues, nodes }] of Object.entries(regimes)) {
      const queue = queues[bufferId];
      if (!queue) continue;
      const own = queue.readers?.[nodeId] ?? queue;
      const burst = regime === 'peak' || regime === 'surge';
      if (!burst && over(own.steadyUtilisation, 1)) found.push({ bufferId, why: 'pace' });
      // The buffer reports its slowest reader; another one may be in time.
      const slowest = Object.values(queue.readers ?? {}).every(
        (r) => r.drainRateMps >= own.drainRateMps,
      );
      if (slowest && over(nodes[bufferId]?.utilisation['batchWindow'], CRITICAL))
        found.push({ bufferId, why: 'batch' });
      if (burst && over(own.ageUtilisation, CRITICAL)) found.push({ bufferId, why: 'wait' });
    }
  return (
    (['pace', 'batch', 'wait'] as const)
      .flatMap((why) => found.filter((b) => b.why === why))
      .at(0) ?? null
  );
}

const REASON = {
  pace: 'more messages arrive than it takes, so they pile up',
  batch: 'the load ends after the time it has',
  wait: 'after a peak, messages wait longer than their target allows',
} as const;

/** One sentence on the state of a part; empty when the run has none. */
export function stateOf(
  doc: Pick<ArchitectureDoc, 'edges'>,
  result: ValidResult,
  nodeId: string,
  regime: 'baseline' | 'peak',
  names: Readonly<Record<string, string>>,
): string {
  const node = result.regimes[regime]?.nodes[nodeId];
  if (!node) return '';
  const name = names[nodeId] ?? nodeId;
  const behind = behindOf(doc, result, nodeId);
  if (behind) {
    const buffer = names[behind.bufferId] ?? behind.bufferId;
    return `${name} cannot keep up with ${buffer}: ${REASON[behind.why]}, which its own load does not show.`;
  }
  const strict = result.inputs.constraints.feasibilityMode === 'healthy_only';
  const then = node.health === 'warning' ? (strict ? BREAKS_RULE : COPES) : '';
  return `${name} ${BANDS[node.health]}${then}.`;
}

const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** What takes the time when a design misses its latency target, in words; empty when it meets it. */
export function slowCause(doc: ArchitectureDoc, result: ValidResult): string {
  const [worst] = result.verdict.checks
    .flatMap((c) => (c.check === 'latency' && c.status === 'FAIL' ? [c] : []))
    .sort((a, b) => Number(b.actual) - Number(a.actual));
  const metrics = worst && result.regimes[worst.regime ?? 'baseline'];
  if (!metrics) return '';
  const onPath = new Set(metrics.latency.criticalPath);
  const took = (id: string): number => {
    const { read, write } = metrics.nodes[id]?.latencyMs ?? {};
    return Math.max(...[read, write].map((v) => (typeof v === 'number' ? v : 0)));
  };
  // Calls made one after another all add up, and only one of them is on the path.
  const inTurn = new Set(
    doc.nodes
      .filter((n) => onPath.has(n.id) && n.policies?.syncCalls === 'sequential')
      .flatMap((n) => doc.edges.filter((e) => e.source === n.id && e.mode === 'sync'))
      .map((e) => e.target),
  );
  const outside = doc.nodes.filter((n) => isOutside(n) && (onPath.has(n.id) || inTurn.has(n.id)));
  const total = Number(worst.actual);
  const waiting = outside.reduce((sum, n) => sum + took(n.id), 0);
  if (outside.length > 0 && (!Number.isFinite(total) || waiting * 2 >= total)) {
    const several = outside.length > 1;
    const turn =
      several && outside.every((n) => inTurn.has(n.id)) ? ' and asked one after another' : '';
    return `Most of the time is spent waiting for ${listed(outside.map((n) => n.label))}, which ${several ? 'are' : 'is'} run by ${several ? 'other companies' : 'another company'}${turn}. More servers do not make ${several ? 'them' : 'it'} faster.`;
  }
  const [slowest] = doc.nodes
    .filter((n) => onPath.has(n.id) && took(n.id) > 0)
    .sort((a, b) => took(b.id) - took(a.id) || (a.id < b.id ? -1 : 1));
  return slowest ? `${slowest.label} takes the most time on the slowest path.` : '';
}
