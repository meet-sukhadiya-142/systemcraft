import type { QueueMetrics, Regime, Timeline } from '@systemcraft/domain';
import { drainRate, readerRates } from './capacity.js';
import type { Model, Propagation } from './model.js';

// Queue and stream fluid model (module 03 ENG-08, A§8.6): each processing buffer is a FIFO fluid buffer
// drained at μ. Over every constant-rate interval Q′ = max(0, Q + (m − μ)Δ), split at the instant the
// queue empties; departures = Q + mΔ − Q′. Deviation (module 03 §3.5): a buffer behind another buffer sees
// the upstream departures of the same regime, not the upstream recovery tail.

export type Segment = Timeline['queues'][string][number];

export interface QueueSim {
  nodeId: string;
  /** Drain rate μ; Infinity when no consumer has a modelled limit. */
  mu: number;
  arrivals: Map<Regime, number>;
  segments: Segment[];
  peakBacklog: number;
  endBacklog: number;
  departures: number;
  /** Seconds from the end of the first backlog-building interval until the queue is empty again. */
  drainSec: number | 'unbounded';
  maxAgeSec: number | 'unbounded';
  retentionSec: number | undefined;
  /** Each reader of a stream, by its connection, at its own pace. The sim itself is then the one furthest behind. */
  readers?: { edgeId: string; nodeId: string; sim: QueueSim }[];
}

const arrivalOf = (prop: Propagation | undefined, id: string): number => {
  const f = prop?.nodeIn.get(id);
  return (f?.read ?? 0) + (f?.write ?? 0);
};

/** Drain rates of every queue, and of every reader of a stream by its connection, in node order. */
export function drainRates(model: Model): Map<string, number> {
  const rates = new Map<string, number>();
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    if (!node) continue;
    const readers = readerRates(model, node);
    for (const [edgeId, mu] of readers) rates.set(edgeId, mu);
    const mu = readers.size > 0 ? undefined : drainRate(model, node);
    if (mu !== undefined) rates.set(id, mu);
  }
  return rates;
}

/** Runs the fluid balance for one buffer over the month's entry intervals. */
export function simulateQueue(
  nodeId: string,
  mu: number,
  intervals: readonly { startSec: number; endSec: number; regime: Regime }[],
  arrivals: ReadonlyMap<Regime, number>,
  retentionSec: number | undefined,
): QueueSim {
  const segments: Segment[] = [];
  let q = 0;
  let peak = 0;
  let departures = 0;
  let peakAt: number | undefined;
  let emptiedAt: number | undefined;
  const pointer = `/timeline/queues/${nodeId}`;
  const push = (
    startSec: number,
    endSec: number,
    regime: Regime,
    inflow: number,
    drain: number,
    opening: number,
    closing: number,
    out: number,
  ) => {
    segments.push({
      startSec,
      endSec,
      regime,
      inflowMps: inflow,
      drainMps: drain,
      openingBacklog: opening,
      closingBacklog: closing,
      departures: out,
      pointer: `${pointer}/${segments.length}`,
    });
  };
  for (const interval of intervals) {
    const m = arrivals.get(interval.regime) ?? 0;
    const dt = interval.endSec - interval.startSec;
    if (!(dt > 0)) continue;
    if (!Number.isFinite(mu)) {
      push(interval.startSec, interval.endSec, interval.regime, m, m, 0, 0, m * dt);
      departures += m * dt;
      continue;
    }
    if (m >= mu) {
      const closing = q + (m - mu) * dt;
      push(interval.startSec, interval.endSec, interval.regime, m, mu, q, closing, mu * dt);
      departures += mu * dt;
      q = closing;
      if (q > peak) {
        peak = q;
        peakAt = interval.endSec;
        emptiedAt = undefined;
      }
      continue;
    }
    if (q > 0) {
      const emptyIn = q / (mu - m);
      if (emptyIn >= dt) {
        const closing = q - (mu - m) * dt;
        push(interval.startSec, interval.endSec, 'recovery', m, mu, q, closing, mu * dt);
        departures += mu * dt;
        q = closing;
        continue;
      }
      const split = interval.startSec + emptyIn;
      push(interval.startSec, split, 'recovery', m, mu, q, 0, mu * emptyIn);
      departures += mu * emptyIn;
      q = 0;
      if (peakAt !== undefined && emptiedAt === undefined) emptiedAt = split;
      push(split, interval.endSec, interval.regime, m, m, 0, 0, m * (interval.endSec - split));
      departures += m * (interval.endSec - split);
      continue;
    }
    push(interval.startSec, interval.endSec, interval.regime, m, m, 0, 0, m * dt);
    departures += m * dt;
  }
  const drainSec: number | 'unbounded' =
    peak <= 0
      ? 0
      : peakAt !== undefined && emptiedAt !== undefined
        ? emptiedAt - peakAt
        : 'unbounded';
  const maxAgeSec: number | 'unbounded' = peak <= 0 ? 0 : mu > 0 ? peak / mu : 'unbounded';
  return {
    nodeId,
    mu,
    arrivals: new Map(arrivals),
    segments,
    peakBacklog: peak,
    endBacklog: q,
    departures,
    drainSec,
    maxAgeSec,
    retentionSec,
  };
}

/** Later first: how long the oldest message waits, then how much of the pace the arrivals take. */
function furthestBehind(a: QueueSim, b: QueueSim): number {
  const age = ({ maxAgeSec }: QueueSim) =>
    maxAgeSec === 'unbounded' ? Number.POSITIVE_INFINITY : maxAgeSec;
  const [x, y] = [age(a), age(b)];
  if (x !== y) return x > y ? -1 : 1;
  return a.mu - b.mu || 0;
}

/** Simulates every processing buffer with the arrivals of each regime's pass. */
export function simulateQueues(
  model: Model,
  drains: ReadonlyMap<string, number>,
  timeline: Timeline,
  props: ReadonlyMap<Regime, Propagation>,
): QueueSim[] {
  const sims: QueueSim[] = [];
  for (const id of model.nodeIds) {
    const node = model.nodes.get(id);
    if (!node) continue;
    const own = drains.get(id);
    const reading = (model.out.get(id) ?? []).flatMap((e) => {
      const mu = own === undefined ? drains.get(e.id) : undefined;
      return mu === undefined ? [] : [{ edgeId: e.id, nodeId: e.target, mu }];
    });
    if (own === undefined && reading.length === 0) continue;
    const arrivals = new Map<Regime, number>();
    for (const [regime, prop] of props) arrivals.set(regime, arrivalOf(prop, id));
    const retention = node.config['retentionSec'];
    const at = (mu: number): QueueSim =>
      simulateQueue(
        id,
        mu,
        timeline.entry,
        arrivals,
        typeof retention === 'number' ? retention : undefined,
      );
    if (own !== undefined) {
      sims.push(at(own));
      continue;
    }
    const readers = reading.map(({ edgeId, nodeId, mu }) => ({ edgeId, nodeId, sim: at(mu) }));
    const [last] = readers.map((r) => r.sim).sort(furthestBehind);
    if (last) sims.push({ ...last, readers });
  }
  return sims;
}

const ratio = (a: number | 'unbounded', b: number): number | 'unbounded' =>
  a === 'unbounded' ? 'unbounded' : b > 0 ? a / b : a > 0 ? 'unbounded' : 0;

/** The per-regime queue readout (CONTRACTS §3.3 QueueMetrics). */
export function queueMetrics(sim: QueueSim, regime: Regime, asyncTargetSec: number): QueueMetrics {
  const m = sim.arrivals.get(regime) ?? sim.arrivals.get('baseline') ?? 0;
  const finite = Number.isFinite(sim.mu);
  return {
    arrivalMps: m,
    drainRateMps: finite ? sim.mu : m,
    steadyUtilisation: finite ? ratio(m, sim.mu) : 0,
    peakBacklog: sim.peakBacklog,
    endBacklog: sim.endBacklog,
    departures: sim.departures,
    drainSec: sim.drainSec,
    maxAgeSec: sim.maxAgeSec,
    ageUtilisation: ratio(sim.maxAgeSec, asyncTargetSec),
    retentionOk:
      sim.retentionSec === undefined ||
      (sim.maxAgeSec !== 'unbounded' && sim.maxAgeSec < sim.retentionSec),
    ...(sim.readers === undefined || sim.readers.length < 2
      ? {}
      : {
          readers: Object.fromEntries(
            sim.readers.map(({ nodeId, sim: own }) => [
              nodeId,
              {
                drainRateMps: Number.isFinite(own.mu) ? own.mu : m,
                steadyUtilisation: Number.isFinite(own.mu) ? ratio(m, own.mu) : 0,
                peakBacklog: own.peakBacklog,
                maxAgeSec: own.maxAgeSec,
                ageUtilisation: ratio(own.maxAgeSec, asyncTargetSec),
              },
            ]),
          ),
        }),
  };
}
