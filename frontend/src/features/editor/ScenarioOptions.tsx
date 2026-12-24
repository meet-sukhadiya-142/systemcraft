import { OptionsDialog, type EditorPort } from '@/features/scenarios';
import { useProject } from '@/shared/api/queries';
import { useEditor } from './model/store';

/** The scale, swap and compare dialog, fed from the editor so the workspace need not follow every edit. */
export function ScenarioOptions({
  editor,
  labelOf,
}: {
  editor: EditorPort;
  labelOf: (nodeId: string) => string;
}) {
  const doc = useEditor((s) => s.doc);
  const savedHead = useEditor((s) => (s.rev === s.savedRev ? s.headVersionId : null));
  const requirement = useProject(editor.projectId).data?.requirement ?? null;
  return (
    <OptionsDialog
      doc={doc}
      requirement={requirement}
      savedHead={savedHead}
      labelOf={labelOf}
      editor={editor}
    />
  );
}
