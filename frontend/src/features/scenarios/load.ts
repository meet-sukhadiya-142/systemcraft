import { type BasisRequest, type SurgeSpec, toBasisRequest } from '@systemcraft/domain';

/** The load the user is looking at: the saved workload (1×) or a surge of it. Never saved. */
export interface ScenarioLoad {
  multiplier: number;
  mode: 'sustained' | 'burst';
  /** Burst only; without it the engine uses the peak's length, else 15 minutes. */
  durationSec?: number;
}

export const SAVED_LOAD: ScenarioLoad = { multiplier: 1, mode: 'sustained' };
export const PRESET_MULTIPLIERS = [1, 3, 5] as const;
export const MAX_MULTIPLIER = 20;

const lengthOf = (load: ScenarioLoad) =>
  load.mode === 'burst' && load.durationSec !== undefined ? { durationSec: load.durationSec } : {};

/** The engine scenario at this load; null at 1×, so the saved input and its hash come back. */
export const surgeOf = (load: ScenarioLoad): SurgeSpec | null =>
  load.multiplier === 1
    ? null
    : { kind: 'surge', multiplier: load.multiplier, mode: load.mode, ...lengthOf(load) };

/** Scale, swap and compare requests carry this basis, never an implied load. */
export const basisAt = (versionId: string, load: ScenarioLoad): BasisRequest =>
  toBasisRequest({ versionId, ...load });

/** "1×", "3× sustained", "5× burst for 15 min". */
export function loadLabel(load: ScenarioLoad): string {
  if (load.multiplier === 1) return '1×';
  const { durationSec } = lengthOf(load);
  const length =
    durationSec === undefined ? '' : ` for ${Math.round((durationSec / 60) * 10) / 10} min`;
  return `${load.multiplier}× ${load.mode}${length}`;
}

export const sameLoad = (a: ScenarioLoad, b: ScenarioLoad) => loadKey(a) === loadKey(b);
const loadKey = (load: ScenarioLoad) => JSON.stringify(surgeOf(load));
