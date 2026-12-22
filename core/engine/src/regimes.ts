import type { ArchitectureDoc, Issue, Regime, ScenarioSpec, Timeline } from '@systemcraft/domain';

// Regimes and the month timeline (module 03 ENG-05, A§8.6): baseline always; peak when the workload has
// one; a burst surge scenario adds a `surge` interval at the end of the month. Entry intervals are emitted in
// time order and drive every per-request cost integral.

export const HORIZON_SEC = 2628000;

export interface RegimePlan {
  regimes: { name: Regime; rps: number }[];
  timeline: Timeline;
}

export function planRegimes(
  doc: ArchitectureDoc,
  scenario: ScenarioSpec | undefined,
): RegimePlan | Issue {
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
      field: '/scenario/multiplier',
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
    const duration = scenario.durationSec ?? 0;
    const last = entry[entry.length - 1];
    if (
      !(duration > 0) ||
      !last ||
      last.regime !== 'baseline' ||
      last.endSec - last.startSec < duration
    ) {
      return {
        code: 'E_WORKLOAD_RANGE',
        severity: 'error',
        message: 'A burst needs a duration that fits in the baseline time after the last peak',
        field: '/scenario/durationSec',
      };
    }
    const surgeRps = doc.workload.rps * scenario.multiplier;
    regimes.push({ name: 'surge', rps: surgeRps });
    last.endSec = HORIZON_SEC - duration;
    if (last.endSec <= last.startSec) entry.pop();
    push(HORIZON_SEC - duration, HORIZON_SEC, 'surge', surgeRps);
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
