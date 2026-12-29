import type { EngineRunResponse, SavedVersion } from '@systemcraft/domain';
import { canonicalJson } from '@systemcraft/domain';
import { create } from 'zustand';
import { api, isApiError } from '@/shared/api/client';
import { fetchVersion } from '@/shared/api/queries';
import { acknowledgePreviewSpans, takePreviewSpans } from '@/features/results';
import { TOO_MANY_EDGES, TOO_MANY_NODES } from '../model/limits';
import { type Conflict, type Resolution, rebase } from '../model/rebase';
import { useEditor } from '../model/store';

// Autosave (EDT-07). Two seconds after the last edit the draft is saved with `parentId` = the head it
// was based on. Each save acknowledges only the revision it submitted, so edits made while it was in
// flight stay dirty and go out next. A stale parent (another tab or person moved the head) is rebased
// entity by entity onto the new head and saved again; the only question ever asked is what to do with
// a component someone else deleted that this draft changed. A save that got no answer may still have
// landed; when the next stale parent turns out to be exactly that save, it is adopted, not rebased.

/** `editor.autosaveIdleMs`: the code default until `/api/meta` delivers the platform's (P-6). */
export const IDLE_MS = 2000;
const MAX_BACKOFF_MS = 30_000;
let idleMs = IDLE_MS;

/** Applies the platform's `editor.autosaveIdleMs` (500–10,000 ms) to the next scheduled save. */
export function setAutosaveIdleMs(ms: number) {
  idleMs = Math.min(10_000, Math.max(500, ms));
}

interface ConflictPrompt {
  conflicts: Conflict[];
  resolve: (resolution: Resolution) => void;
}

export const useConflict = create<{ prompt: ConflictPrompt | null }>(() => ({ prompt: null }));

let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight: Promise<void> | null = null;
let failures = 0;
let onSaved: ((projectId: string) => void) | undefined;
/** Saves since the last confirmed one that failed without a definite answer (network or server). */
let unconfirmed: { projectId: string; rev: number; doc: string; inputOrigins: string }[] = [];

/** Registers a callback after each successful save (used to refresh cached project queries). */
export const setOnSaved = (callback: typeof onSaved) => void (onSaved = callback);

export function schedule(delay = idleMs) {
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), delay);
}

export function cancelScheduled() {
  clearTimeout(timer);
  timer = undefined;
}

/** Saves now if the draft is dirty; resolves when everything submitted so far is acknowledged. */
export async function flush(): Promise<void> {
  clearTimeout(timer);
  while (inFlight) await inFlight;
  const s = useEditor.getState();
  if (s.rev === s.savedRev) return;
  inFlight = saveOnce().finally(() => (inFlight = null));
  await inFlight;
}

async function saveOnce(): Promise<void> {
  const s = useEditor.getState();
  if (!s.projectId || s.rev === s.savedRev) return;
  const { projectId, rev, doc, inputOrigins, headVersionId } = s;
  s.patchSync({ saving: true, saveError: null });
  const previewSpans = takePreviewSpans();
  try {
    const saved = await api<SavedVersion>('POST', `/api/projects/${projectId}/versions`, {
      parentId: headVersionId,
      clientRev: rev,
      doc,
      inputOrigins,
      ...(previewSpans ? { previewSpans } : {}),
    });
    // The spans are stored with the version, so the 201 acknowledges them (CONTRACTS §5.5).
    if (previewSpans) acknowledgePreviewSpans(previewSpans);
    failures = 0;
    unconfirmed = [];
    if (useEditor.getState().projectId !== projectId) return;
    useEditor.getState().patchSync({
      saving: false,
      headVersionId: saved.versionId,
      baseDoc: doc,
      baseInputOrigins: inputOrigins,
      savedRev: rev,
      serverState: saved.state,
      serverHashes:
        saved.state === 'verified'
          ? { inputHash: saved.inputHash, resultHash: saved.resultHash }
          : null,
      savedAt: new Date().toISOString(),
    });
    onSaved?.(projectId);
    // The save waited only the engine timeout; one explicit run usually verifies it (EDT-07).
    if (saved.state === 'pending') void verifyHead();
    if (useEditor.getState().rev !== rev) schedule();
  } catch (error) {
    if (useEditor.getState().projectId !== projectId) return;
    if (isApiError(error, 'E_STALE_PARENT')) {
      const expected = error.details[0]?.expected;
      if (typeof expected === 'string') {
        try {
          await rebaseOnto(projectId, expected);
          useEditor.getState().patchSync({ saving: false });
          return saveOnce();
        } catch (rebaseError) {
          return fail(rebaseError);
        }
      }
    }
    if (!isApiError(error) || error.status === 0 || error.status >= 500) {
      unconfirmed.push({
        projectId,
        rev,
        doc: canonicalJson(doc),
        inputOrigins: canonicalJson(inputOrigins),
      });
    }
    return fail(error);
  }
}

/** The reason a save failed, in words the person can act on. */
function saveErrorText(error: unknown): string {
  // A design over the graph size limits (CONTRACTS §3.1) can only be saved after removing something.
  if (isApiError(error, 'E_GRAPH_TOO_LARGE')) {
    const edges = error.details.some((d) => d.field?.endsWith('/edges'));
    return `${edges ? TOO_MANY_EDGES : TOO_MANY_NODES}. Remove some to save again.`;
  }
  return error instanceof Error ? error.message : 'The save failed.';
}

function fail(error: unknown) {
  const message = saveErrorText(error);
  useEditor.getState().patchSync({ saving: false, saveError: message });
  // Retry only what can recover by itself: the network and server errors, with capped backoff.
  const retriable =
    !isApiError(error) || error.status === 0 || error.status >= 500 || error.status === 429;
  if (retriable) {
    failures += 1;
    schedule(Math.min(MAX_BACKOFF_MS, idleMs * 2 ** failures));
  }
}

/**
 * Runs the server engine for an unverified head. The version turns verified through its input hash,
 * so no second version is stored. Returns whether the head is now verified.
 */
export async function verifyHead(): Promise<boolean> {
  const s = useEditor.getState();
  if (!s.projectId || !s.headVersionId || s.serverState !== 'pending' || s.verifying) return false;
  const { projectId, headVersionId } = s;
  s.patchSync({ verifying: true });
  try {
    const run = await api<EngineRunResponse>('POST', '/api/engine/runs', {
      projectId,
      versionId: headVersionId,
    });
    const now = useEditor.getState();
    if (now.projectId !== projectId) return false;
    if (now.headVersionId === headVersionId) {
      now.patchSync({
        serverState: 'verified',
        serverHashes: { inputHash: run.inputHash, resultHash: run.resultHash },
      });
    }
    onSaved?.(projectId);
    return true;
  } catch {
    return false;
  } finally {
    if (useEditor.getState().projectId === projectId) {
      useEditor.getState().patchSync({ verifying: false });
    }
  }
}

/**
 * Runs a saved version again when its stored run can no longer match this browser: an engine or catalog update since
 * then changes the hash of the same design. Without it the save status would wait for that match for good. Once per
 * version; when the run fails, the version is unverified and can be verified by hand.
 */
export async function recheckOutdated(previewInputHash: string): Promise<void> {
  const s = useEditor.getState();
  if (
    s.readOnly ||
    s.saving ||
    s.rev !== s.savedRev ||
    s.serverState !== 'verified' ||
    !s.serverHashes ||
    s.serverHashes.inputHash === previewInputHash ||
    s.recheckedVersionId === s.headVersionId
  )
    return;
  s.patchSync({
    recheckedVersionId: s.headVersionId,
    serverState: 'pending',
    serverHashes: null,
  });
  await verifyHead();
}

async function rebaseOnto(projectId: string, headId: string) {
  const theirs = await fetchVersion(headId);
  const s = useEditor.getState();
  const doc = canonicalJson(theirs.doc);
  const origins = canonicalJson(theirs.inputOrigins);
  const mine = unconfirmed.find(
    (u) => u.projectId === projectId && u.doc === doc && u.inputOrigins === origins,
  );
  unconfirmed = [];
  if (mine) {
    // The head is my own earlier save whose answer was lost: adopt it and save only what came after.
    s.patchSync({
      headVersionId: headId,
      baseDoc: theirs.doc,
      baseInputOrigins: theirs.inputOrigins,
      savedRev: Math.max(s.savedRev, mine.rev),
      serverState: theirs.state,
      serverHashes:
        theirs.inputHash && theirs.resultHash
          ? { inputHash: theirs.inputHash, resultHash: theirs.resultHash }
          : null,
      savedAt: theirs.createdAt,
    });
    onSaved?.(projectId);
    if (theirs.state === 'pending') void verifyHead();
    return;
  }
  const base = {
    doc: s.baseDoc ?? theirs.doc,
    inputOrigins: s.baseInputOrigins ?? theirs.inputOrigins,
  };
  const head = { doc: theirs.doc, inputOrigins: theirs.inputOrigins };
  let merged = rebase(base, head, { doc: s.doc, inputOrigins: s.inputOrigins });
  if (merged.conflicts.length > 0) {
    const resolution = await new Promise<Resolution>((resolve) =>
      useConflict.setState({ prompt: { conflicts: merged.conflicts, resolve } }),
    );
    useConflict.setState({ prompt: null });
    // Edits made while the question was open are part of "mine".
    const now = useEditor.getState();
    merged = rebase(base, head, { doc: now.doc, inputOrigins: now.inputOrigins }, resolution);
  }
  const editor = useEditor.getState();
  editor.replaceDoc(merged.doc, merged.inputOrigins);
  editor.patchSync({
    headVersionId: headId,
    baseDoc: theirs.doc,
    baseInputOrigins: theirs.inputOrigins,
  });
  // Undoing past a merge would silently drop the other side's changes on the next save.
  useEditor.temporal.getState().clear();
}

/** Clears timers and pending prompts when the editor unmounts or switches project. */
export function resetAutosave() {
  cancelScheduled();
  failures = 0;
  unconfirmed = [];
  useConflict.setState({ prompt: null });
}
