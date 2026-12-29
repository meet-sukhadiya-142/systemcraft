import type {
  ArchitectureDoc,
  EdgeSpec,
  InputOrigins,
  NodeSpec,
  VersionDetail,
} from '@systemcraft/domain';
import { type Draft, enableMapSet } from 'immer';
import { temporal } from 'zundo';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { freeShift } from '../canvas/placement';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { edgeId, nodeId } from './ids';
import { copyLabel, duplicateSize, sizeProblem } from './limits';
import { familySlug } from './meta';
import { movedOrigins, originsById, originsByPosition } from '@systemcraft/domain';

enableMapSet();

// The editor store (EDT-02): the document is the single source of truth, keyed by entity ID. Undo history
// (zundo) records only the document and input origins; selection, view and sync state never enter it.
// Every edit is one history step: a drag commits on release and a field on commit.

export type Position = { x: number; y: number };
export type Selection = { nodes: string[]; edges: string[] };
export type ServerState = 'verified' | 'pending' | 'invalid';

export interface SyncState {
  projectId: string | null;
  /** The account whose draft this is; a draft is never saved under someone else's session. */
  userId: string | null;
  /** Viewers can look, select and inspect, but every edit is ignored and nothing is saved. */
  readOnly: boolean;
  /** The server head this draft is based on (the next save's `parentId`). */
  headVersionId: string | null;
  /** The document at `headVersionId`, the base for a three-way rebase. */
  baseDoc: ArchitectureDoc | null;
  baseInputOrigins: InputOrigins | null;
  /** Bumped on every document change; saves acknowledge only the revision they submitted. */
  rev: number;
  savedRev: number;
  saving: boolean;
  saveError: string | null;
  /** An explicit engine run for an unverified head is in flight. */
  verifying: boolean;
  serverState: ServerState | null;
  /** The canonical run's hashes for a verified head; "Verified" needs the preview to match them. */
  serverHashes: { inputHash: string; resultHash: string } | null;
  /** A version whose stored run was out of date and has been run again; it is asked for once. */
  recheckedVersionId: string | null;
  savedAt: string | null;
}

export interface EditorState extends SyncState {
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;
  selection: Selection;

  load: (args: {
    projectId: string;
    userId: string;
    readOnly: boolean;
    versionId: string;
    doc: ArchitectureDoc;
    inputOrigins: InputOrigins;
    state: ServerState;
    hashes?: { inputHash: string; resultHash: string } | null;
    at: string;
  }) => void;
  patchSync: (patch: Partial<SyncState>) => void;
  /** Replaces the document without recording history (rebase results, restores). */
  replaceDoc: (doc: ArchitectureDoc, inputOrigins?: InputOrigins) => void;

  select: (selection: Partial<Selection>) => void;
  addNode: (spec: Omit<NodeSpec, 'id'> & { family: string }, position: Position) => string;
  updateNode: (id: string, recipe: (node: NodeSpec) => void) => void;
  renameNode: (id: string, label: string) => void;
  connect: (source: string, target: string, mode: EdgeSpec['mode']) => string;
  updateEdge: (id: string, recipe: (edge: EdgeSpec) => void) => void;
  moveNodes: (positions: Record<string, Position>) => void;
  removeSelection: () => void;
  duplicateSelection: () => void;
  setBrief: (pointer: BriefPointer, value: number | string | boolean) => void;
  /** `origins` marks pointers as the user's own; `null` removes a pointer whose value was removed. */
  setDocField: (
    recipe: (doc: ArchitectureDoc) => void,
    origins?: Record<string, 'user' | null>,
  ) => void;
  /** Shows a version the server has made the head, as one undo step: it is saved already. */
  adoptVersion: (version: VersionDetail) => void;
  /** Makes a computed design current in one undo step; the name, workload and targets stay. */
  applyDoc: (doc: ArchitectureDoc) => void;
}

export type BriefPointer =
  | '/workload/rps'
  | '/workload/readShare'
  | '/workload/payloadKB'
  | '/constraints/monthlyBudgetUsd'
  | '/constraints/maxLatencyMs'
  | '/constraints/feasibilityMode';

const EMPTY_DOC: ArchitectureDoc = {
  schemaVersion: '1.0',
  id: 'doc',
  name: 'Untitled',
  nodes: [],
  edges: [],
  workload: { rps: 0, readShare: 0, payloadKB: 0 },
  constraints: { monthlyBudgetUsd: 0, maxLatencyMs: 0, feasibilityMode: 'no_critical' },
  settings: {
    provider: 'aws',
    region: 'us-east-1',
    pricingSnapshotId: 'none',
    availabilityZones: 2,
    freeTier: false,
    purchaseOption: 'onDemand',
  },
  layout: {},
};

const SYNC_RESET: SyncState = {
  projectId: null,
  userId: null,
  readOnly: false,
  headVersionId: null,
  baseDoc: null,
  baseInputOrigins: null,
  rev: 0,
  savedRev: 0,
  saving: false,
  saveError: null,
  verifying: false,
  serverState: null,
  serverHashes: null,
  recheckedVersionId: null,
  savedAt: null,
};

export const useEditor = create<EditorState>()(
  temporal(
    immer((set, get) => {
      /** Every user edit goes through here, so a read-only editor changes nothing. */
      const edit = (recipe: (s: Draft<EditorState>) => void) => {
        if (!get().readOnly) set(recipe);
      };
      return {
        ...SYNC_RESET,
        doc: EMPTY_DOC,
        inputOrigins: {},
        selection: { nodes: [], edges: [] },

        load: ({
          projectId,
          userId,
          readOnly,
          versionId,
          doc,
          inputOrigins,
          state,
          hashes,
          at,
        }) => {
          set((s) => {
            Object.assign(s, SYNC_RESET);
            s.projectId = projectId;
            s.userId = userId;
            s.readOnly = readOnly;
            s.headVersionId = versionId;
            s.baseDoc = doc;
            s.baseInputOrigins = inputOrigins;
            s.doc = doc;
            s.inputOrigins = inputOrigins;
            s.selection = { nodes: [], edges: [] };
            s.serverState = state;
            s.serverHashes = hashes ?? null;
            s.savedAt = at;
          });
          useEditor.temporal.getState().clear();
        },

        patchSync: (patch) => set((s) => void Object.assign(s, patch)),

        replaceDoc: (doc, inputOrigins) => {
          const { pause, resume } = useEditor.temporal.getState();
          pause();
          set((s) => {
            s.doc = doc;
            if (inputOrigins) s.inputOrigins = inputOrigins;
            s.selection.nodes = s.selection.nodes.filter((id) =>
              doc.nodes.some((n) => n.id === id),
            );
            s.selection.edges = s.selection.edges.filter((id) =>
              doc.edges.some((e) => e.id === id),
            );
            s.rev += 1;
          });
          resume();
        },

        select: (selection) =>
          set((s) => {
            if (selection.nodes) s.selection.nodes = selection.nodes;
            if (selection.edges) s.selection.edges = selection.edges;
          }),

        addNode: ({ family, ...spec }, position) => {
          if (get().readOnly || sizeProblem(get().doc, 1, 0)) return '';
          const id = nodeId(familySlug(family), new Set(get().doc.nodes.map((n) => n.id)));
          edit((s) => {
            s.doc.nodes.push({ ...spec, id } as NodeSpec);
            s.doc.layout[id] = { x: Math.round(position.x), y: Math.round(position.y) };
            s.selection = { nodes: [id], edges: [] };
            s.rev += 1;
          });
          return id;
        },

        updateNode: (id, recipe) =>
          edit((s) => {
            const node = s.doc.nodes.find((n) => n.id === id);
            if (!node) return;
            recipe(node as NodeSpec);
            s.rev += 1;
          }),

        renameNode: (id, label) =>
          edit((s) => {
            const node = s.doc.nodes.find((n) => n.id === id);
            if (!node || node.label === label) return;
            node.label = label;
            s.rev += 1;
          }),

        connect: (source, target, mode) => {
          if (get().readOnly || sizeProblem(get().doc, 0, 1)) return '';
          const id = edgeId(source, target, new Set(get().doc.edges.map((e) => e.id)));
          edit((s) => {
            s.doc.edges.push({ id, source, target, mode, carries: 'auto' });
            s.selection = { nodes: [], edges: [id] };
            s.rev += 1;
          });
          return id;
        },

        updateEdge: (id, recipe) =>
          edit((s) => {
            const edge = s.doc.edges.find((e) => e.id === id);
            if (!edge) return;
            recipe(edge as EdgeSpec);
            s.rev += 1;
          }),

        moveNodes: (positions) =>
          edit((s) => {
            let moved = false;
            for (const [id, p] of Object.entries(positions)) {
              const next = { x: Math.round(p.x), y: Math.round(p.y) };
              const prev = s.doc.layout[id];
              if (prev && prev.x === next.x && prev.y === next.y) continue;
              s.doc.layout[id] = next;
              moved = true;
            }
            if (moved) s.rev += 1;
          }),

        removeSelection: () =>
          edit((s) => {
            const nodes = new Set(s.selection.nodes);
            const edges = new Set(s.selection.edges);
            if (nodes.size === 0 && edges.size === 0) return;
            const origins = originsById(s.doc as ArchitectureDoc, s.inputOrigins);
            s.doc.nodes = s.doc.nodes.filter((n) => !nodes.has(n.id));
            s.doc.edges = s.doc.edges.filter(
              (e) => !edges.has(e.id) && !nodes.has(e.source) && !nodes.has(e.target),
            );
            s.inputOrigins = originsByPosition(s.doc as ArchitectureDoc, origins);
            for (const id of nodes) delete s.doc.layout[id];
            if (s.doc.groups) {
              for (const group of s.doc.groups)
                group.nodeIds = group.nodeIds.filter((id) => !nodes.has(id));
            }
            s.selection = { nodes: [], edges: [] };
            s.rev += 1;
          }),

        duplicateSelection: () =>
          edit((s) => {
            const picked = s.doc.nodes.filter((n) => s.selection.nodes.includes(n.id));
            if (picked.length === 0) return;
            const size = duplicateSize(
              s.doc,
              picked.map((n) => n.id),
            );
            if (sizeProblem(s.doc, size.nodes, size.edges)) return;
            const taken = new Set(s.doc.nodes.map((n) => n.id));
            const renamed = new Map<string, string>();
            const box = (id: string) => ({
              ...(s.doc.layout[id] ?? { x: 0, y: 0 }),
              width: NODE_WIDTH,
              height: NODE_HEIGHT,
            });
            // The copies keep their arrangement and land in the nearest clear space.
            const shift = freeShift(
              picked.map((n) => box(n.id)),
              s.doc.nodes.map((n) => box(n.id)),
            );
            for (const node of picked) {
              const id = nodeId(familySlug(node.type), taken);
              taken.add(id);
              renamed.set(node.id, id);
              const copy = JSON.parse(JSON.stringify(node)) as NodeSpec;
              copy.id = id;
              copy.label = copyLabel(node.label);
              s.doc.nodes.push(copy);
              const at = s.doc.layout[node.id] ?? { x: 0, y: 0 };
              s.doc.layout[id] = { x: at.x + shift.x, y: at.y + shift.y };
            }
            // Edges between duplicated nodes are copied too, so a duplicated subsystem stays wired.
            const edgeIds = new Set(s.doc.edges.map((e) => e.id));
            for (const edge of s.doc.edges.filter(
              (e) => renamed.has(e.source) && renamed.has(e.target),
            )) {
              const source = renamed.get(edge.source)!;
              const target = renamed.get(edge.target)!;
              const id = edgeId(source, target, edgeIds);
              edgeIds.add(id);
              s.doc.edges.push({
                ...JSON.parse(JSON.stringify(edge)),
                id,
                source,
                target,
              } as EdgeSpec);
            }
            s.selection = { nodes: [...renamed.values()], edges: [] };
            s.rev += 1;
          }),

        setBrief: (pointer, value) =>
          edit((s) => {
            const [, section, field] = pointer.split('/') as [
              string,
              'workload' | 'constraints',
              string,
            ];
            const target = s.doc[section] as Record<string, unknown>;
            if (target[field] === value && s.inputOrigins[pointer] === 'user') return;
            target[field] = value;
            s.inputOrigins[pointer] = 'user';
            s.rev += 1;
          }),

        adoptVersion: (version) =>
          edit((s) => {
            s.doc = version.doc;
            s.inputOrigins = version.inputOrigins;
            s.selection = { nodes: [], edges: [] };
            s.rev += 1;
            s.savedRev = s.rev;
            s.saveError = null;
            s.headVersionId = version.versionId;
            s.baseDoc = version.doc;
            s.baseInputOrigins = version.inputOrigins;
            s.serverState = version.state;
            s.serverHashes =
              version.inputHash && version.resultHash
                ? { inputHash: version.inputHash, resultHash: version.resultHash }
                : null;
            s.savedAt = version.createdAt;
          }),

        applyDoc: (doc) =>
          edit((s) => {
            const { name, workload, constraints } = s.doc;
            s.inputOrigins = movedOrigins(s.doc as ArchitectureDoc, doc, s.inputOrigins);
            s.doc = { ...doc, name, workload, constraints };
            s.selection.nodes = s.selection.nodes.filter((id) =>
              doc.nodes.some((n) => n.id === id),
            );
            s.selection.edges = s.selection.edges.filter((id) =>
              doc.edges.some((e) => e.id === id),
            );
            s.rev += 1;
          }),

        setDocField: (recipe, origins) =>
          edit((s) => {
            recipe(s.doc as ArchitectureDoc);
            for (const [pointer, origin] of Object.entries(origins ?? {})) {
              if (origin === null) delete s.inputOrigins[pointer];
              else s.inputOrigins[pointer] = origin;
            }
            s.rev += 1;
          }),
      };
    }),
    {
      partialize: (state) => ({ doc: state.doc, inputOrigins: state.inputOrigins }),
      equality: (a, b) => a.doc === b.doc && a.inputOrigins === b.inputOrigins,
      limit: 200,
    },
  ),
);

/** Undo/redo that also bump the revision so autosave and preview see the change. */
export function undo() {
  const temporalState = useEditor.temporal.getState();
  if (temporalState.pastStates.length === 0 || useEditor.getState().readOnly) return;
  temporalState.undo();
  bumpWithoutHistory();
}
export function redo() {
  const temporalState = useEditor.temporal.getState();
  if (temporalState.futureStates.length === 0 || useEditor.getState().readOnly) return;
  temporalState.redo();
  bumpWithoutHistory();
}
function bumpWithoutHistory() {
  const { pause, resume } = useEditor.temporal.getState();
  pause();
  useEditor.setState((s) => {
    s.rev += 1;
    const doc = s.doc;
    s.selection.nodes = s.selection.nodes.filter((id) => doc.nodes.some((n) => n.id === id));
    s.selection.edges = s.selection.edges.filter((id) => doc.edges.some((e) => e.id === id));
  });
  resume();
}

export const isDirty = (s: Pick<SyncState, 'rev' | 'savedRev'>) => s.rev !== s.savedRev;
