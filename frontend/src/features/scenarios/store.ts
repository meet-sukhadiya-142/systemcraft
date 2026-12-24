import type { ArchitectureDoc, ScenarioSet, SurgeScenarioRequest } from '@systemcraft/domain';
import { create } from 'zustand';
import { setPreviewFailure, setPreviewSurge } from '@/features/results';
import { api } from '@/shared/api/client';
import { SAVED_LOAD, type ScenarioLoad, sameLoad, surgeOf } from './load';

// The load every view uses, and the server's stored surge set for it. The preview shows the load at once;
// the set adds what it costs to survive.

/** What this feature needs from the editor, passed in because the editor already imports this feature. */
export interface EditorPort {
  projectId: string;
  /** Viewers cannot store a scenario set; they still see the preview. */
  canStore: boolean;
  /** Saves pending edits and returns the head version, or null when they could not be saved. */
  save: () => Promise<string | null>;
  /** Makes a design current in one undo step, keeping the name, workload and targets, and saves it. */
  apply: (doc: ArchitectureDoc) => Promise<void>;
}

interface SurgeState {
  status: 'idle' | 'running' | 'ready' | 'error';
  set: ScenarioSet | null;
  error: string | null;
}

interface ScenarioState {
  load: ScenarioLoad;
  surge: SurgeState;
  /** The failure tests dialog is open. */
  failuresOpen: boolean;
}

const NO_SURGE: SurgeState = { status: 'idle', set: null, error: null };

export const useScenarios = create<ScenarioState>(() => ({
  load: SAVED_LOAD,
  surge: NO_SURGE,
  failuresOpen: false,
}));

let latest = 0;

/** Opening a project starts at its saved workload. */
export function resetScenarios() {
  latest += 1;
  useScenarios.setState({ load: SAVED_LOAD, surge: NO_SURGE, failuresOpen: false });
  setPreviewSurge(null);
  setPreviewFailure(null);
}

export const openFailures = (failuresOpen = true) => useScenarios.setState({ failuresOpen });

export async function chooseLoad(load: ScenarioLoad, editor: EditorPort): Promise<void> {
  const unchanged = sameLoad(load, useScenarios.getState().load);
  useScenarios.setState({ load });
  if (unchanged) return;
  latest += 1;
  useScenarios.setState({ surge: NO_SURGE });
  setPreviewSurge(surgeOf(load));
  await computeSurge(editor);
}

/** The server's set for the current load on the saved head; a newer choice supersedes it. */
export async function computeSurge(editor: EditorPort): Promise<void> {
  const spec = surgeOf(useScenarios.getState().load);
  if (!spec || !editor.canStore) return;
  const ticket = ++latest;
  const show = (surge: Partial<SurgeState>) => {
    if (ticket === latest) useScenarios.setState({ surge: { ...NO_SURGE, ...surge } });
  };
  show({ status: 'running' });
  try {
    const versionId = await editor.save();
    if (ticket !== latest) return;
    if (!versionId) throw new Error('Your latest edits could not be saved yet.');
    const { multiplier, mode, durationSec } = spec;
    const common = { projectId: editor.projectId, basis: { versionId }, multiplier };
    const body: SurgeScenarioRequest =
      mode === 'sustained'
        ? { ...common, mode }
        : { ...common, mode, ...(durationSec === undefined ? {} : { durationSec }) };
    show({ status: 'ready', set: await api<ScenarioSet>('POST', '/api/scenarios/surge', body) });
  } catch (error) {
    show({ status: 'error', error: error instanceof Error ? error.message : String(error) });
  }
}
