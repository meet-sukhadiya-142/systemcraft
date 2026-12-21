import type {
  ConfirmedRequirement,
  EdgeSpec,
  NodeSpec,
  PutRequirementRequest,
  SavedVersion,
  VersionState,
} from '@systemcraft/domain';
import { ApiError, errorMessage } from '../api/client';
import * as api from '../api/endpoints';
import { dropEntityPatches, rebaseByIds } from './pendingEdits';
import { sendPolicy } from './policy';
import {
  edit,
  getProjectState,
  newEditorSessionId,
  onEdit,
  resetProjectStore,
  setSync,
  useProjectStore,
  type Badge,
} from './projectStore';
import { fromDoc, toDoc } from './toDoc';

// DEV-2 §3 edit cycle steps 3–5 and 8: autosave after 2 s idle with prefix acknowledgement, rebase by ID on 409, the
// leave sequence, opening a project and the policy channel. Every response is checked against the editorSessionId
// that sent the request: a late answer for another project or session never touches the store.

export const AUTOSAVE_IDLE_MS = 2_000;
const FAILED_SAVE_RETRY_MS = 10_000;

let autosaveEnabled = true;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<SaveOutcome> | null = null;
let retryDelayMs: number | null = null;

/** Tests drive saves explicitly. */
export function setAutosaveEnabled(enabled: boolean): void {
  autosaveEnabled = enabled;
  if (!enabled) {
    cancelAutosave();
  }
}

export function cancelAutosave(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function dirty(): boolean {
  const { sync } = getProjectState();
  return sync.clientRev > sync.ackedRev;
}

function canAutosave(): boolean {
  const { sync } = getProjectState();
  return (
    autosaveEnabled &&
    sync.status === 'ready' &&
    sync.conflicts.length === 0 &&
    !sync.bundleMissing &&
    !sync.suspended &&
    dirty()
  );
}

/** Step 3: after 2 s idle. Every edit restarts the wait. */
export function scheduleAutosave(delayMs = AUTOSAVE_IDLE_MS): void {
  cancelAutosave();
  if (!canAutosave()) {
    return;
  }
  timer = setTimeout(() => {
    timer = null;
    void save();
  }, delayMs);
}

onEdit(() => scheduleAutosave());

export function badgeFor(state: VersionState): Badge {
  // E2-D2-04 adds the worker hash comparison ("Unverified · preview differs") and the pending-run retry.
  return state === 'invalid' ? 'invalid' : state === 'pending' ? 'unverified' : 'verified';
}

function isCurrent(editorSessionId: string): boolean {
  return getProjectState().sync.editorSessionId === editorSessionId;
}

export type SaveOutcome = 'saved' | 'nothing' | 'rebased' | 'conflict' | 'failed' | 'stale';

/** Step 4: the 201 echoes clientRev R; only the pending entries with rev ≤ R are dropped. */
function acknowledge(saved: SavedVersion, sentRev: number): void {
  const { sync } = getProjectState();
  const acked = Math.max(sync.ackedRev, saved.clientRev ?? sentRev);
  const pending = sync.pending.filter((entry) => entry.rev > acked);
  useProjectStore.setState((state) => ({
    view: { ...state.view, basis: { ...state.view.basis, versionId: saved.versionId } },
  }));
  setSync({
    headVersionId: saved.versionId,
    ackedRev: acked,
    pending,
    lastSaved: saved,
    issues: saved.issues,
    saveError: null,
    badge: sync.clientRev > acked ? 'unsaved' : badgeFor(saved.state),
  });
}

/** Step 5: fetch the head named by details[].expected (field /parentId) and replay the pending entries by ID. */
async function rebaseOnto(headVersionId: string, editorSessionId: string): Promise<SaveOutcome> {
  const head = await api.getVersion(headVersionId);
  if (!isCurrent(editorSessionId)) {
    return 'stale';
  }
  const state = getProjectState();
  const entries = state.sync.pending.filter((entry) => entry.rev > state.sync.ackedRev);
  const { doc, conflicts } = rebaseByIds(fromDoc(head.doc), entries, state.doc);
  const history = useProjectStore.temporal.getState();
  history.pause();
  useProjectStore.setState({
    doc,
    selection: {
      nodeIds: state.selection.nodeIds.filter((id) => Object.hasOwn(doc.nodesById, id)),
      edgeIds: state.selection.edgeIds.filter((id) => Object.hasOwn(doc.edgesById, id)),
    },
  });
  history.resume();
  setSync({
    headVersionId,
    issues: head.issues,
    inputOrigins: { ...head.inputOrigins, ...state.sync.inputOrigins },
    conflicts: [...state.sync.conflicts, ...conflicts],
    badge: 'unsaved',
  });
  return conflicts.length > 0 ? 'conflict' : 'rebased';
}

function recordFailure(error: unknown): void {
  if (error instanceof ApiError && error.code === 'E_BUNDLE_MISSING') {
    setSync({ bundleMissing: true, saveError: error.message });
    return;
  }
  if (error instanceof ApiError && error.code === 'E_UNAUTHENTICATED') {
    setSync({
      suspended: true,
      saveError: 'Your session expired. Log in again to save your edits.',
    });
    return;
  }
  setSync({ saveError: errorMessage(error) });
  if (error instanceof ApiError && error.retryAfterSec !== null) {
    retryDelayMs = error.retryAfterSec * 1_000;
  }
}

async function saveRound(): Promise<SaveOutcome> {
  const state = getProjectState();
  const { projectId, headVersionId, editorSessionId, clientRev, ackedRev } = state.sync;
  if (projectId === null || headVersionId === null || state.sync.status !== 'ready') {
    return 'nothing';
  }
  if (clientRev <= ackedRev) {
    return 'nothing';
  }
  if (state.sync.conflicts.length > 0) {
    return 'conflict';
  }
  if (state.sync.bundleMissing) {
    return 'failed';
  }
  setSync({ saving: true, badge: 'saving', saveError: null });
  try {
    const saved = await api.saveVersion(projectId, {
      parentId: headVersionId,
      clientRev,
      doc: toDoc(state.doc),
      inputOrigins: state.sync.inputOrigins,
    });
    if (!isCurrent(editorSessionId)) {
      return 'stale';
    }
    acknowledge(saved, clientRev);
    return 'saved';
  } catch (error) {
    if (!isCurrent(editorSessionId)) {
      return 'stale';
    }
    if (error instanceof ApiError && error.code === 'E_STALE_PARENT') {
      const head = error.details.find((detail) => detail.field === '/parentId')?.['expected'];
      if (typeof head === 'string') {
        try {
          return await rebaseOnto(head, editorSessionId);
        } catch (rebaseError) {
          if (isCurrent(editorSessionId)) {
            recordFailure(rebaseError);
          }
          return isCurrent(editorSessionId) ? 'failed' : 'stale';
        }
      }
    }
    recordFailure(error);
    return 'failed';
  } finally {
    if (isCurrent(editorSessionId)) {
      const { sync } = getProjectState();
      setSync({
        saving: false,
        ...(sync.badge === 'saving' ? { badge: 'unsaved' as const } : {}),
      });
    }
  }
}

/**
 * One autosave or explicit save: saves the current revision, rebases on 409 and saves again with the head as parent.
 * A save already in flight is awaited rather than doubled; edits made meanwhile go into the next save.
 */
export function save(): Promise<SaveOutcome> {
  if (inFlight !== null) {
    return inFlight;
  }
  cancelAutosave();
  retryDelayMs = null;
  const run = (async () => {
    let outcome = await saveRound();
    while (outcome === 'rebased') {
      outcome = await saveRound();
    }
    return outcome;
  })();
  inFlight = run;
  void run.then(
    (outcome) => {
      if (inFlight === run) {
        inFlight = null;
      }
      // Edits typed during the save go into the next one; a failure retries after a back-off (or Retry-After).
      if (outcome === 'saved' && dirty()) {
        scheduleAutosave();
      } else if (outcome === 'failed') {
        scheduleAutosave(retryDelayMs ?? FAILED_SAVE_RETRY_MS);
      }
    },
    () => {
      if (inFlight === run) {
        inFlight = null;
      }
    },
  );
  return run;
}

/** Saves until every revision is acknowledged (step 6 flush, step 8 drain). Resolves true when nothing is pending. */
export async function flush(): Promise<boolean> {
  for (;;) {
    if (inFlight !== null) {
      await inFlight;
      continue;
    }
    if (!dirty()) {
      return true;
    }
    const outcome = await save();
    if (outcome !== 'saved') {
      return !dirty();
    }
  }
}

export function inFlightSave(): Promise<SaveOutcome> | null {
  return inFlight;
}

/** Step 8, freeze and drain: resolves 'left' when everything is acknowledged, otherwise unfreezes and stays. */
export async function leaveProject(): Promise<'left' | 'stayed'> {
  if (getProjectState().sync.projectId === null) {
    return 'left';
  }
  cancelAutosave();
  setSync({ frozen: true, leaveError: null });
  const drained = await flush();
  if (drained) {
    return 'left';
  }
  setSync({ frozen: false, leaveError: 'Your last edits are not saved' });
  return 'stayed';
}

/** "Discard and leave": drops the pending entries. */
export function discardPending(): void {
  cancelAutosave();
  const { sync } = getProjectState();
  setSync({
    pending: [],
    ackedRev: sync.clientRev,
    conflicts: [],
    frozen: false,
    leaveError: null,
  });
}

/** Leaving for good: a fresh, empty store (history included). */
export function closeProject(): void {
  cancelAutosave();
  inFlight = null;
  resetProjectStore();
}

/** The session expired mid-work: keep the document in memory until the user is back (E2-D1-01 edge case). */
export function suspendProject(): void {
  cancelAutosave();
  setSync({ suspended: true, frozen: false });
}

async function requirementAt(
  projectId: string,
  rev: number | null,
): Promise<ConfirmedRequirement | null> {
  return rev === null ? null : api.getRequirement(projectId, rev);
}

/** The worker policy follows the confirmed requirement; the store records its revision. */
export async function adoptRequirement(requirement: ConfirmedRequirement | null): Promise<void> {
  useProjectStore.setState((state) => ({
    policy: { requirementRev: requirement?.rev ?? null, policyRev: state.policy.policyRev + 1 },
  }));
  await sendPolicy(requirement);
}

/**
 * Opening a project replaces the store from GET /api/projects/:id and its head version: a new editorSessionId,
 * clientRev = ackedRev = 0, an empty history and jobPins, and the basis at the head and 1×. Returning to the same
 * project after the session expired keeps the unsaved document instead and saves it.
 */
export async function openProject(projectId: string): Promise<void> {
  const current = getProjectState().sync;
  if (current.projectId === projectId && current.suspended && current.status === 'ready') {
    setSync({ suspended: false, frozen: false, saveError: null });
    if (dirty()) {
      void save();
    }
    return;
  }
  if (current.projectId === projectId && current.status !== 'idle' && current.status !== 'error') {
    return;
  }
  cancelAutosave();
  inFlight = null;
  const editorSessionId = newEditorSessionId();
  resetProjectStore();
  setSync({ projectId, status: 'loading', editorSessionId });
  try {
    const project = await api.getProject(projectId);
    const version = await api.getVersion(project.head.versionId);
    if (!isCurrent(editorSessionId)) {
      return;
    }
    const history = useProjectStore.temporal.getState();
    history.pause();
    useProjectStore.setState((state) => ({
      doc: fromDoc(version.doc),
      view: {
        ...state.view,
        basis: { versionId: version.versionId, multiplier: 1, mode: 'sustained' },
      },
    }));
    history.clear();
    history.resume();
    setSync({
      status: 'ready',
      projectName: project.project.name,
      headVersionId: version.versionId,
      inputOrigins: version.inputOrigins,
      issues: version.issues,
      badge: badgeFor(project.head.state),
    });
    await adoptRequirement(project.requirement);
  } catch (error) {
    if (isCurrent(editorSessionId)) {
      setSync({ status: 'error', loadError: errorMessage(error) });
    }
  }
}

/**
 * An applied server version (an AI result, D4 apply flow) becomes exactly one history step. Pending edits typed after
 * the call (rev > sentClientRev) are rebased onto it by ID and saved next; they are never overwritten (step 7.4).
 */
export async function adoptAppliedVersion(step: {
  label: string;
  parentVersionId: string;
  appliedVersionId: string;
  sentClientRev: number;
}): Promise<void> {
  const { editorSessionId, projectId } = getProjectState().sync;
  if (projectId === null) {
    return;
  }
  const applied = await api.getVersion(step.appliedVersionId);
  if (!isCurrent(editorSessionId)) {
    return;
  }
  const state = getProjectState();
  const remaining = state.sync.pending.filter((entry) => entry.rev > step.sentClientRev);
  const { doc, conflicts } = rebaseByIds(fromDoc(applied.doc), remaining, state.doc);
  useProjectStore.setState({
    doc,
    historyStep: {
      kind: 'server',
      label: step.label,
      parentVersionId: step.parentVersionId,
      appliedVersionId: step.appliedVersionId,
    },
  });
  setSync({
    headVersionId: step.appliedVersionId,
    ackedRev: Math.max(state.sync.ackedRev, step.sentClientRev),
    pending: remaining,
    inputOrigins: applied.inputOrigins,
    issues: applied.issues,
    conflicts: [...state.sync.conflicts, ...conflicts],
    badge: remaining.length > 0 ? 'unsaved' : badgeFor(applied.state),
  });
  await adoptRequirement(await requirementAt(projectId, applied.requirementRev));
  scheduleAutosave();
}

/**
 * Undo and redo of a server step move the head with PUT /api/projects/:id/head, never a local patch plus autosave,
 * because only that route moves the requirement pointer. Pending local edits are flushed first.
 */
export async function moveHead(versionId: string): Promise<boolean> {
  const { projectId, editorSessionId } = getProjectState().sync;
  if (projectId === null || !(await flush())) {
    return false;
  }
  const expectedHeadVersionId = getProjectState().sync.headVersionId;
  if (expectedHeadVersionId === null) {
    return false;
  }
  try {
    const moved = await api.setHead(projectId, { versionId, expectedHeadVersionId });
    const head = await api.getVersion(moved.headVersionId);
    const requirement = await requirementAt(projectId, moved.requirementRev);
    if (!isCurrent(editorSessionId)) {
      return false;
    }
    const history = useProjectStore.temporal.getState();
    history.pause();
    useProjectStore.setState((state) => ({
      doc: fromDoc(head.doc),
      view: { ...state.view, basis: { ...state.view.basis, versionId: moved.headVersionId } },
    }));
    history.resume();
    const { sync } = getProjectState();
    setSync({
      headVersionId: moved.headVersionId,
      inputOrigins: head.inputOrigins,
      issues: head.issues,
      ackedRev: sync.clientRev,
      pending: [],
      badge: badgeFor(head.state),
      notice: moved.notice ?? null,
    });
    await adoptRequirement(requirement);
    return true;
  } catch (error) {
    if (isCurrent(editorSessionId)) {
      setSync({ saveError: errorMessage(error) });
    }
    return false;
  }
}

/** Requirement edits (checklist from D3): a new monotonic revision from the server, then the worker policy. */
export async function saveRequirement(
  input: Omit<PutRequirementRequest, 'expectedRev'>,
): Promise<ConfirmedRequirement> {
  const state = getProjectState();
  if (state.sync.projectId === null) {
    throw new Error('No project is open');
  }
  const response = await api.putRequirement(state.sync.projectId, {
    expectedRev: state.policy.requirementRev,
    ...input,
  });
  await adoptRequirement(response.requirement);
  return response.requirement;
}

/** "Keep mine" re-adds the local copy as a new edit; "Discard mine" drops it. Autosave resumes when none are left. */
export function resolveConflict(id: string, choice: 'keep' | 'discard'): void {
  const state = getProjectState();
  const conflict = state.sync.conflicts.find((item) => item.id === id);
  if (conflict === undefined) {
    return;
  }
  setSync({
    conflicts: state.sync.conflicts.filter((item) => item !== conflict),
    pending: dropEntityPatches(state.sync.pending, conflict.kind, conflict.id),
  });
  const mine = conflict.mine;
  if (choice === 'keep' && mine !== undefined) {
    edit((draft) => {
      if (conflict.kind === 'node') {
        draft.nodesById[id] = mine as NodeSpec;
        if (!draft.nodeOrder.includes(id)) draft.nodeOrder.push(id);
        if (conflict.position !== undefined) draft.layout[id] = conflict.position;
      } else {
        draft.edgesById[id] = mine as EdgeSpec;
        if (!draft.edgeOrder.includes(id)) draft.edgeOrder.push(id);
      }
    });
  } else {
    scheduleAutosave();
  }
}

/**
 * Step 4, 422 E_BUNDLE_MISSING: the image no longer has the document's pricing snapshot, so nothing was stored. The
 * offered fix is a settings edit to `meta.versions.pricingSnapshot`, saved like any other edit.
 */
export function switchPricingSnapshot(snapshotId: string): boolean {
  setSync({ bundleMissing: false, saveError: null });
  const changed = edit((draft) => {
    draft.settings.pricingSnapshotId = snapshotId;
  });
  if (!changed) {
    scheduleAutosave();
  }
  return changed;
}

/** True while leaving would lose edits: the beforeunload guard. */
export function hasUnsavedEdits(): boolean {
  return dirty() || inFlight !== null;
}
