import type { ArchitectureDoc, Issue, Regime, ScenarioSpec, Timeline } from '@systemcraft/domain';

// Regimes and the month timeline (module 03 ENG-05, A§8.4 clock model, A§8.6): baseline always; peak when
// the workload has one; a burst surge scenario replaces the scheduled traffic over its window, starting at
// the first peak (or month start), at k × the highest regime (A§10). Entry intervals are emitted in time
// order and drive every per-request cost integral.

export const HORIZON_SEC = 2628000;
/** Burst length when neither the scenario nor the peak sets one (A§10, Assumed). */
export const DEFAULT_BURST_SEC = 900;

export interface RegimePlan {
  regimes: { name: Regime; rps: number }[];
  timeline: Timeline;
}

export function planRegimes(
  doc: ArchitectureDoc,
  spec: ScenarioSpec | undefined,
): RegimePlan | Issue {
  // A failure test carries the active surge nested; it applies exactly once, like any other (A§9.4).
  const scenario = spec?.kind === 'whatif' ? spec.surge : spec;
  const field = spec?.kind === 'whatif' ? '/scenario/surge' : '/scenario';
  if (scenario && scenario.kind !== 'surge') {
    return {
      code: 'E_CONFIG_RANGE',
      severity: 'error',
      message: `Scenario "${scenario.kind}" is evaluated by a later engine version`,
      field: '/scenario/kind',
    };
  }
  const sustained = scenario?.mode === 'sustained' ? scenario.multiplier : 1;
  if (scenario && !(scenario.multiplier >= 1)) {
    return {
      code: 'E_WORKLOAD_RANGE',
      severity: 'error',
      message: 'Surge multiplier must be ≥ 1',
      field: `${field}/multiplier`,
    };
  }
  const base = doc.workload.rps * sustained;
  const peak = doc.workload.peak;
  const hasPeak =
    peak !== undefined && peak.multiplier > 1 && peak.durationSec > 0 && peak.perMonth > 0;
  const regimes: RegimePlan['regimes'] = [{ name: 'baseline', rps: base }];
  const entry: Timeline['entry'] = [];
  const push = (startSec: number, endSec: number, regime: Regime, rps: number) => {
    if (endSec > startSec)
      entry.push({ startSec, endSec, regime, offeredRps: rps, admittedRps: rps, shedRps: 0 });
  };

  let peakEverySec: number | null = null;
  if (hasPeak) {
    const peakRps = base * peak.multiplier;
    regimes.push({ name: 'peak', rps: peakRps });
    peakEverySec = HORIZON_SEC / peak.perMonth;
    for (let k = 0; k < peak.perMonth; k += 1) {
      const start = k * peakEverySec;
      const end = k + 1 === peak.perMonth ? HORIZON_SEC : (k + 1) * peakEverySec;
      push(start, Math.min(end, start + peak.durationSec), 'peak', peakRps);
      push(start + peak.durationSec, end, 'baseline', base);
    }
  } else {
    push(0, HORIZON_SEC, 'baseline', base);
  }

  if (scenario?.mode === 'burst') {
    const duration =
      scenario.durationSec ?? (hasPeak ? peak.durationSec : undefined) ?? DEFAULT_BURST_SEC;
    if (!(duration > 0) || duration > HORIZON_SEC) {
      return {
        code: 'E_WORKLOAD_RANGE',
        severity: 'error',
        message: 'A burst needs a duration between 1 second and one month',
        field: `${field}/durationSec`,
      };
    }
    const highestRps = hasPeak ? base * peak.multiplier : base;
    const surgeRps = highestRps * scenario.multiplier;
    regimes.push({ name: 'surge', rps: surgeRps });
    // The first peak (or the month) starts at 0, so the burst covers [0, duration).
    const after = entry.filter((interval) => interval.endSec > duration);
    for (const interval of after) interval.startSec = Math.max(interval.startSec, duration);
    entry.length = 0;
    push(0, duration, 'surge', surgeRps);
    entry.push(...after);
  }

  return {
    regimes,
    timeline: {
      horizonSec: HORIZON_SEC,
      peakEverySec,
      recoveryOverlapsNextPeak: false,
      entry,
      queues: {},
    },
  };
}

/** Seconds spent in each regime over the month. */
export function secondsByRegime(timeline: Timeline): Map<Regime, number> {
  const seconds = new Map<Regime, number>();
  for (const interval of timeline.entry) {
    seconds.set(
      interval.regime,
      (seconds.get(interval.regime) ?? 0) + (interval.endSec - interval.startSec),
    );
  }
  return seconds;
}
