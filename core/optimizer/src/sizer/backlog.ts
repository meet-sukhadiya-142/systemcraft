import type { ArchitectureDoc, ValidResult } from '@systemcraft/domain';

/**
 * How far a worker is behind what waits for it (A§8.6). Its own load never shows that: a buffer hands it no more than it
 * can take, so a worker that is far too small looks merely busy. During a burst a backlog is what the buffer is for, and
 * the time to work it off counts.
 */
export function backlogRho(
  { edges }: Pick<ArchitectureDoc, 'edges'>,
  { regimes }: Pick<ValidResult, 'regimes'>,
  nodeId: string,
  counts: (regime: string) => boolean = () => true,
): number {
  const feeds = edges.filter((e) => e.target === nodeId && e.mode === 'async');
  let worst = 0;
  for (const [regime, { queues, nodes }] of Object.entries(regimes)) {
    if (!counts(regime)) continue;
    for (const { source } of feeds) {
      const queue = queues[source];
      if (!queue) continue;
      const own = queue.readers?.[nodeId] ?? queue;
      const burst = regime === 'peak' || regime === 'surge';
      const share = burst ? own.ageUtilisation : own.steadyUtilisation;
      worst = Math.max(worst, share === 'unbounded' ? Number.POSITIVE_INFINITY : share);
      // A batch that has to end within its window. The buffer reports its slowest reader; the others are ahead by pace.
      const batch = nodes[source]?.utilisation['batchWindow'];
      if (batch === undefined) continue;
      const slowest = Math.min(
        ...Object.values(queue.readers ?? { [nodeId]: queue }).map((r) => r.drainRateMps),
      );
      const pace = own.drainRateMps > 0 ? slowest / own.drainRateMps : 1;
      worst = Math.max(worst, batch === 'unbounded' ? Number.POSITIVE_INFINITY : batch * pace);
    }
  }
  return worst;
}
