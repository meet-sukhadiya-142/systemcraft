import type { Regime, Timeline, ValidResult } from '@systemcraft/domain';

// RES-05: the engine's timeline intervals as chart points. Each interval becomes a step (entry traffic,
// latency) or a straight segment from its opening to its closing backlog (queues); nothing is recomputed.

export interface TimeWindow {
  start: number;
  end: number;
}

/**
 * The part of the month worth plotting: the first peak or burst and the recovery after it (the next peak
 * too when recovery overlaps it), with some room after; the whole month when nothing changes.
 */
export function focusWindow(timeline: Timeline): TimeWindow {
  const cycle = timeline.peakEverySec;
  const limit =
    cycle === null ? timeline.horizonSec : cycle * (timeline.recoveryOverlapsNextPeak ? 2 : 1);
  const events = [
    ...timeline.entry.filter((i) => i.regime !== 'baseline').map((i) => i.endSec),
    ...Object.values(timeline.queues).flatMap((segments) =>
      segments.filter((s) => s.openingBacklog > 0 || s.closingBacklog > 0).map((s) => s.endSec),
    ),
  ].filter((t) => t <= limit);
  if (events.length === 0) return { start: 0, end: timeline.horizonSec };
  const last = Math.max(...events);
  return { start: 0, end: Math.min(timeline.horizonSec, last + Math.max(60, last * 0.25)) };
}

export interface TrafficPoint {
  t: number;
  offered: number;
  admitted: number;
  shed: number;
}

/** Entry traffic as steps: each interval holds its rates from its start to its end. */
export const trafficSeries = (timeline: Timeline): TrafficPoint[] =>
  timeline.entry.flatMap((i) => [
    { t: i.startSec, offered: i.offeredRps, admitted: i.admittedRps, shed: i.shedRps },
    { t: i.endSec, offered: i.offeredRps, admitted: i.admittedRps, shed: i.shedRps },
  ]);

export interface LatencyStep {
  t: number;
  /** null where the regime's latency is `unstable`, so the line breaks there. */
  ms: number | null;
}

/** End-to-end latency of each interval's regime, as steps, and where it is unstable. */
export function latencySeries(
  timeline: Timeline,
  result: Pick<ValidResult, 'regimes'>,
): { points: LatencyStep[]; unstable: { start: number; end: number; regime: Regime }[] } {
  const points: LatencyStep[] = [];
  const unstable: { start: number; end: number; regime: Regime }[] = [];
  for (const i of timeline.entry) {
    const e2e = result.regimes[i.regime]?.latency.e2eMs;
    const ms = typeof e2e === 'number' ? e2e : null;
    if (e2e === 'unstable') unstable.push({ start: i.startSec, end: i.endSec, regime: i.regime });
    points.push({ t: i.startSec, ms }, { t: i.endSec, ms });
  }
  return { points, unstable };
}

export interface BacklogPoint {
  t: number;
  backlog: number;
}

/** Each queue's backlog as straight segments from the engine's opening to closing values. */
export const queueSeries = (timeline: Timeline): { nodeId: string; points: BacklogPoint[] }[] =>
  Object.entries(timeline.queues).map(([nodeId, segments]) => ({
    nodeId,
    points: segments.flatMap((s) => [
      { t: s.startSec, backlog: s.openingBacklog },
      { t: s.endSec, backlog: s.closingBacklog },
    ]),
  }));

/** Where the next peak starts while the previous recovery still drains (`recoveryOverlapsNextPeak`). */
export function overlapBand(timeline: Timeline): TimeWindow | null {
  if (!timeline.recoveryOverlapsNextPeak || timeline.peakEverySec === null) return null;
  const next = timeline.entry.find(
    (i) => i.regime !== 'baseline' && i.startSec >= timeline.peakEverySec!,
  );
  return next ? { start: next.startSec, end: next.endSec } : null;
}
