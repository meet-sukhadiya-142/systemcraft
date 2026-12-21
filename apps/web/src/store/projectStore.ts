import { produceWithPatches, type Draft, type Patch } from 'immer';
import { temporal } from 'zundo';
import { create } from 'zustand';
import type {
  BasisRequest,
  BasisView,
  ComputedFinding,
  CoverageReport,
  EngineResult,
  InputOrigins,
  Issue,
  Regime,
  SavedVersion,
} from '@systemcraft/domain';
import { isLayoutOnly, type Conflict, type PendingEntry } from './pendingEdits';
import { requestPreview } from './preview';
import { emptyDocMaps, toDoc, type DocMaps } from './toDoc';

// DEV-2 §3: one Zustand store with the doc, selection, view, preview, policy, sync and jobPins slices. zundo keeps the
// history of the doc slice only; a history entry is one user step (a drag, a committed field value, a multi-delete),
// or one server step (an applied AI result, undone through PUT /api/projects/:id/head).

export type Selection = { nodeIds: string[]; edgeIds: string[] };

export type Badge = 'unsaved' | 'saving' | 'invalid' | 'unverified' | 'verified';

/** How the current doc was reached when the last history step was an applied server version. */
export type ServerStep = {
  kind: 'server';
  /** e.g. "Architect applied 4 changes". */
  label: string;
  parentVersionId: string;
  appliedVersionId: string;
};

export type SyncSlice = {
  projectId: string | null;
  projectName: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  loadError: string | null;
  headVersionId: string | null;
  clientRev: number;
  ackedRev: number;
  pending: PendingEntry[];
  inputOrigins: InputOrigins;
  /** Random per page load (and per opened project); previewSeq counts within it (finding 24). */
  editorSessionId: string;
  previewSeq: number;
  saving: boolean;
  lastSaved?: SavedVersion;
  /**
   * The server's issues for the head version: VersionDetail.issues on open and after a head move or rebase, then
   * SavedVersion.issues after every save (CONTRACTS §5.5). The node findings badge counts them until the worker and
   * G5 findings arrive (E2-D2-01).
   */
  issues: Issue[];
  badge: Badge;
  conflicts: Conflict[];
  saveError: string | null;
  /** 422 E_BUNDLE_MISSING: autosave stops until the pricing snapshot is switched. */
  bundleMissing: boolean;
  /** Leave sequence step 1: canvas, inspector and shortcuts are read-only. */
  frozen: boolean;
  leaveError: string | null;
  /** Kept in memory while the user logs in again after the session expired mid-work. */
  suspended: boolean;
  /** PUT head notice: the requirement was kept. */
  notice: string | null;
};

export type ViewSlice = {
  regime: Regime;
  overlays: { criticalPath: boolean; missPath: boolean };
  basis: BasisView;
  scenario: { setId?: string; optionId?: string };
};

export type PreviewSlice = {
  seq: number;
  inputHash?: string;
  result?: EngineResult;
  findings: ComputedFinding[];
  coverage: CoverageReport | null;
  status: 'idle' | 'running' | 'invalid' | 'stale';
};

export type JobPin = {
  clientRev: number;
  basis: BasisRequest | null;
  headVersionId: string;
  requirementRev: number | null;
};

export type ProjectState = {
  doc: DocMaps;
  historyStep: ServerStep | null;
  selection: Selection;
  view: ViewSlice;
  preview: PreviewSlice;
  policy: { requirementRev: number | null; policyRev: number };
  sync: SyncSlice;
  jobPins: Record<string, JobPin>;
};

export const HISTORY_LIMIT = 200;

/** 128 random bits as hex. getRandomValues, unlike randomUUID, also works outside secure contexts (plain-HTTP LAN). */
export function newEditorSessionId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function initialProjectState(): ProjectState {
  return {
    doc: emptyDocMaps(),
    historyStep: null,
    selection: { nodeIds: [], edgeIds: [] },
    view: {
      regime: 'baseline',
      overlays: { criticalPath: true, missPath: true },
      basis: { versionId: '', multiplier: 1, mode: 'sustained' },
      scenario: {},
    },
    preview: { seq: 0, findings: [], coverage: null, status: 'idle' },
    policy: { requirementRev: null, policyRev: 0 },
    sync: {
      projectId: null,
      projectName: '',
      status: 'idle',
      loadError: null,
      headVersionId: null,
      clientRev: 0,
      ackedRev: 0,
      pending: [],
      inputOrigins: {},
      editorSessionId: newEditorSessionId(),
      previewSeq: 0,
      saving: false,
      issues: [],
      badge: 'unsaved',
      conflicts: [],
      saveError: null,
      bundleMissing: false,
      frozen: false,
      leaveError: null,
      suspended: false,
      notice: null,
    },
    jobPins: {},
  };
}

type HistoryState = Pick<ProjectState, 'doc' | 'historyStep'>;

export const useProjectStore = create<ProjectState>()(
  temporal(() => initialProjectState(), {
    partialize: (state): HistoryState => ({ doc: state.doc, historyStep: state.historyStep }),
    // Only a new doc is a history step; selection, sync and preview changes are not.
    equality: (past, current) => past.doc === current.doc,
    limit: HISTORY_LIMIT,
  }),
);

export function getProjectState(): ProjectState {
  return useProjectStore.getState();
}

export function setSync(partial: Partial<SyncSlice>): void {
  useProjectStore.setState((state) => ({ sync: { ...state.sync, ...partial } }));
}

/** Resets everything, history included (opening a project, closing it, tests). */
export function resetProjectStore(partial: Partial<ProjectState> = {}): void {
  const history = useProjectStore.temporal.getState();
  history.pause();
  useProjectStore.setState({ ...initialProjectState(), ...partial }, true);
  history.clear();
  history.resume();
  group = null;
}

// Edit listeners: sync.ts arms autosave; the canvas may add others. Kept as a registry so this module never imports
// the sync module (no import cycle).
const editListeners = new Set<() => void>();

export function onEdit(listener: () => void): () => void {
  editListeners.add(listener);
  return () => editListeners.delete(listener);
}

export function notifyEdit(): void {
  for (const listener of editListeners) {
    listener();
  }
}

/** Records patches as one pending entry with a new clientRev; a newer edit always clears "Verified" (step 1). */
export function recordPatches(patches: Patch[], extra: Partial<ProjectState> = {}): void {
  const state = useProjectStore.getState();
  const rev = state.sync.clientRev + 1;
  useProjectStore.setState({
    ...extra,
    sync: {
      ...state.sync,
      clientRev: rev,
      pending: [...state.sync.pending, { rev, patches }],
      badge: 'unsaved',
    },
  });
  if (!isLayoutOnly(patches)) {
    const { doc } = useProjectStore.getState();
    requestPreview(() => ({ doc: toDoc(doc) }));
  }
  notifyEdit();
}

export type EditOptions = { selection?: Selection };

/**
 * The one way to change the document: an Immer recipe over the ID-keyed maps. Returns false when nothing changed or
 * editing is frozen (leave sequence). One call is one undo step unless a group is open.
 */
export function edit(recipe: (draft: Draft<DocMaps>) => void, options: EditOptions = {}): boolean {
  const state = useProjectStore.getState();
  if (state.sync.frozen || state.sync.status !== 'ready') {
    return false;
  }
  const [doc, patches] = produceWithPatches(state.doc, recipe);
  if (patches.length === 0) {
    if (options.selection !== undefined) {
      useProjectStore.setState({ selection: options.selection });
    }
    return false;
  }
  useProjectStore.setState({
    doc,
    historyStep: null,
    ...(options.selection === undefined ? {} : { selection: options.selection }),
  });
  recordPatches(patches);
  return true;
}

export function setSelection(selection: Selection): void {
  const current = useProjectStore.getState().selection;
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((id, index) => id === b[index]);
  if (!same(current.nodeIds, selection.nodeIds) || !same(current.edgeIds, selection.edgeIds)) {
    useProjectStore.setState({ selection });
  }
}

export function clearSelection(): void {
  setSelection({ nodeIds: [], edgeIds: [] });
}

// Grouping (E2-D1-02): every edit between beginGroup and endGroup is one undo step. Each edit still gets its own
// clientRev, so autosave and rebase stay per edit.
let group: { depth: number; label: string; start: HistoryState } | null = null;

export function beginGroup(label: string): void {
  if (group !== null) {
    group.depth += 1;
    return;
  }
  const state = useProjectStore.getState();
  group = { depth: 1, label, start: { doc: state.doc, historyStep: state.historyStep } };
  useProjectStore.temporal.getState().pause();
}

export function endGroup(): void {
  if (group === null) {
    return;
  }
  group.depth -= 1;
  if (group.depth > 0) {
    return;
  }
  const { start } = group;
  group = null;
  const history = useProjectStore.temporal;
  history.getState().resume();
  if (useProjectStore.getState().doc !== start.doc) {
    history.setState({
      pastStates: [...history.getState().pastStates, start].slice(-HISTORY_LIMIT),
      futureStates: [],
    });
  }
}

export function withGroup<T>(label: string, run: () => T): T {
  beginGroup(label);
  try {
    return run();
  } finally {
    endGroup();
  }
}
