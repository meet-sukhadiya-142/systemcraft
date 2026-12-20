import type { EngineScenario, Regime, Workload } from '@systemcraft/domain';

// A§8.4 regimes and clock model. Baseline R₀ (× k under a sustained surge); peak m_p × R₀ when a peak is set; a burst
// surge is k × the highest regime for T_s (the peak duration if set, else 900 s [A]). The recovery regime belongs to
// the queue model (E1-D2-01): with no buffers there is no backlog to drain.

export const SECONDS_PER_MONTH = 2_628_000;
const DEFAULT_BURST_SEC = 900;

export type RegimeRate = { regime: Regime; entryRps: number };
export type ClockInterval = { startSec: number; endSec: number; regime: Regime };

export type Schedule = {
  regimes: RegimeRate[];
  intervals: ClockInterval[];
  peakEverySec: number | null;
};

/** A peak with multiplier 1, zero duration or zero occurrences is absent (A§8.4). */
export function activePeak(workload: Workload): NonNullable<Workload['peak']> | undefined {
  const { peak } = workload;
  if (peak === undefined || peak.multiplier <= 1 || peak.durationSec <= 0 || peak.perMonth <= 0) {
    return undefined;
  }
  return peak;
}

function surgeOf(scenario: EngineScenario | undefined) {
  if (scenario?.kind === 'surge') {
    return scenario;
  }
  return scenario?.kind === 'whatif' ? scenario.surge : undefined;
}

/** Splits [0, month) into the scheduled regimes; repeated peaks are spaced evenly from the start of the month. */
export function scheduleOf(workload: Workload, scenario: EngineScenario | undefined): Schedule {
  const surge = surgeOf(scenario);
  const sustained = surge?.mode === 'sustained' ? surge.multiplier : 1;
  const base = workload.rps * sustained;
  const peak = activePeak(workload);
  const regimes: RegimeRate[] = [{ regime: 'baseline', entryRps: base }];
  let intervals: ClockInterval[] = [{ startSec: 0, endSec: SECONDS_PER_MONTH, regime: 'baseline' }];
  let peakEverySec: number | null = null;
  if (peak !== undefined) {
    regimes.push({ regime: 'peak', entryRps: base * peak.multiplier });
    peakEverySec = SECONDS_PER_MONTH / peak.perMonth;
    intervals = [];
    for (let index = 0; index < peak.perMonth; index += 1) {
      const start = index * peakEverySec;
      const peakEnd = start + peak.durationSec;
      const next = index + 1 === peak.perMonth ? SECONDS_PER_MONTH : (index + 1) * peakEverySec;
      intervals.push({ startSec: start, endSec: Math.min(peakEnd, next), regime: 'peak' });
      if (peakEnd < next) {
        intervals.push({ startSec: peakEnd, endSec: next, regime: 'baseline' });
      }
    }
  }
  if (surge?.mode === 'burst' && surge.multiplier > 1) {
    const highest = Math.max(...regimes.map((rate) => rate.entryRps));
    const length = Math.min(
      surge.durationSec ?? peak?.durationSec ?? DEFAULT_BURST_SEC,
      SECONDS_PER_MONTH,
    );
    regimes.push({ regime: 'surge', entryRps: highest * surge.multiplier });
    // The burst replaces scheduled traffic over its window, starting at the first peak (or the month start: the first
    // peak starts at 0), so its seconds are never added twice.
    const rest: ClockInterval[] = [];
    for (const interval of intervals) {
      if (interval.endSec <= length) {
        continue;
      }
      rest.push({ ...interval, startSec: Math.max(interval.startSec, length) });
    }
    intervals = [{ startSec: 0, endSec: length, regime: 'surge' }, ...rest];
  }
  return { regimes, intervals, peakEverySec };
}
