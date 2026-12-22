import type { VersionDetail } from '@systemcraft/domain';
import { requestPreview, resetPreview } from '@/features/results';
import { isApiError } from '@/shared/api/client';
import { fetchVersion, moveHead } from '@/shared/api/queries';
import { useEditor } from '../model/store';
import { flush } from './autosave';

/**
 * Makes an earlier version the current design (EDT-07). Pending edits are saved first, so they stay in
 * the history and restoring never loses work. The head moves only if nobody saved in between; if
 * someone did (`E_HEAD_CHANGED`), the editor switches to their head so a retry can succeed, and the
 * error is rethrown. Returns the head it replaced, so the caller can offer an undo.
 */
export async function restoreVersion(versionId: string): Promise<string> {
  await flush();
  const s = useEditor.getState();
  if (s.rev !== s.savedRev) throw new Error('Your latest edits are not saved yet. Try again.');
  const { projectId, headVersionId } = s;
  if (!projectId || !headVersionId) throw new Error('The project is not loaded.');
  if (versionId === headVersionId) return headVersionId;

  const version = await fetchVersion(versionId);
  try {
    await moveHead(projectId, versionId, headVersionId);
  } catch (error) {
    const actual = isApiError(error, 'E_HEAD_CHANGED') ? error.details[0]?.expected : undefined;
    if (typeof actual === 'string') show(projectId, await fetchVersion(actual));
    throw error;
  }
  show(projectId, version);
  return headVersionId;
}

function show(projectId: string, version: VersionDetail) {
  const s = useEditor.getState();
  // Only replace a draft that is fully saved and still on this project.
  if (s.projectId !== projectId || s.rev !== s.savedRev) return;
  s.load({
    projectId,
    userId: s.userId ?? '',
    readOnly: s.readOnly,
    versionId: version.versionId,
    doc: version.doc,
    inputOrigins: version.inputOrigins,
    state: version.state,
    at: version.createdAt,
  });
  resetPreview();
  requestPreview(version.doc);
}
