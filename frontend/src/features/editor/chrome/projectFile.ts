import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { fetchMeta, fetchVersion, useImportProject } from '@/shared/api/queries';
import { buildExport, copyName, downloadJson, exportFileName } from '@/shared/exportFile';
import { useEditor } from '../model/store';
import { flush } from '../sync/autosave';

/** Saves pending edits, then builds the export of the saved head (CONTRACTS §3.1). */
async function exportHead() {
  await flush();
  const s = useEditor.getState();
  if (!s.readOnly && s.rev !== s.savedRev) throw new Error('Your latest edits are not saved yet.');
  if (!s.headVersionId) throw new Error('The project has no saved version yet.');
  const [version, meta] = await Promise.all([fetchVersion(s.headVersionId), fetchMeta()]);
  return buildExport(version, meta);
}

/** EDT-10: JSON export and Duplicate (export, then POST /api/import as a new project, §5.4). */
export function useProjectFile(name: string) {
  const navigate = useNavigate();
  const importer = useImportProject();

  const exportJson = () =>
    void exportHead().then(
      (file) => {
        downloadJson(exportFileName(name), file);
        toast.success('Exported as JSON', {
          description: file.verification ? 'Includes its verified hashes.' : undefined,
        });
      },
      (error: Error) => toast.error('Could not export', { description: error.message }),
    );

  const duplicateProject = () =>
    void exportHead()
      .then((file) => importer.mutateAsync({ name: copyName(name, '(copy)'), file }))
      .then(
        ({ projectId }) => {
          toast.success('Project duplicated');
          void navigate(`/p/${projectId}`);
        },
        (error: Error) => toast.error('Could not duplicate', { description: error.message }),
      );

  return { exportJson, duplicateProject, busy: importer.isPending };
}
