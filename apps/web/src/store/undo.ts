import { diffDoc } from './pendingEdits';
import { getProjectState, recordPatches, useProjectStore, type ServerStep } from './projectStore';
import { moveHead } from './sync';

// E2-D1-02 undo rules. A local step restores the previous doc and is saved like any edit (a new clientRev). A server
// step (an applied AI result, "Architect applied 4 changes") is undone and redone with PUT /api/projects/:id/head.

let busy: Promise<boolean> | null = null;

function restoredBy(move: () => void): boolean {
  const before = getProjectState().doc;
  move();
  const after = getProjectState().doc;
  const patches = diffDoc(before, after);
  if (patches.length === 0) {
    return false;
  }
  recordPatches(patches);
  return true;
}

async function serverMove(step: ServerStep, direction: 'undo' | 'redo'): Promise<boolean> {
  const target = direction === 'undo' ? step.parentVersionId : step.appliedVersionId;
  const before = { doc: getProjectState().doc, historyStep: getProjectState().historyStep };
  // moveHead flushes pending edits, moves the head and reloads it, without touching the history.
  const moved = await moveHead(target);
  if (!moved) {
    return false;
  }
  const temporal = useProjectStore.temporal;
  const reloaded = getProjectState().doc;
  if (direction === 'undo') {
    temporal.getState().undo();
    // zundo stored the reloaded doc as the state being left; the redo entry is the state before the move.
    temporal.setState({ futureStates: [...temporal.getState().futureStates.slice(0, -1), before] });
  } else {
    temporal.getState().redo();
    temporal.setState({ pastStates: [...temporal.getState().pastStates.slice(0, -1), before] });
  }
  // The server's document is the current state; the history pointer has moved one step.
  temporal.getState().pause();
  useProjectStore.setState({ doc: reloaded });
  temporal.getState().resume();
  return true;
}

function editingAllowed(): boolean {
  const { sync } = getProjectState();
  return sync.status === 'ready' && !sync.frozen;
}

/** ⌘Z. Resolves true when a step was undone. */
export function undo(): Promise<boolean> {
  if (busy !== null || !editingAllowed()) {
    return Promise.resolve(false);
  }
  const history = useProjectStore.temporal.getState();
  if (history.pastStates.length === 0) {
    return Promise.resolve(false);
  }
  const step = getProjectState().historyStep;
  if (step !== null) {
    return track(serverMove(step, 'undo'));
  }
  return Promise.resolve(restoredBy(() => history.undo()));
}

/** ⇧⌘Z. Resolves true when a step was redone. */
export function redo(): Promise<boolean> {
  if (busy !== null || !editingAllowed()) {
    return Promise.resolve(false);
  }
  const history = useProjectStore.temporal.getState();
  const next = history.futureStates.at(-1);
  if (next === undefined) {
    return Promise.resolve(false);
  }
  const step = next.historyStep ?? null;
  if (step !== null) {
    return track(serverMove(step, 'redo'));
  }
  return Promise.resolve(restoredBy(() => history.redo()));
}

function track(run: Promise<boolean>): Promise<boolean> {
  busy = run;
  return run.finally(() => {
    busy = null;
  });
}

export function canUndo(): boolean {
  return useProjectStore.temporal.getState().pastStates.length > 0;
}

export function canRedo(): boolean {
  return useProjectStore.temporal.getState().futureStates.length > 0;
}
