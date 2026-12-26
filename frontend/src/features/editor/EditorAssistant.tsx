import type { ScenarioSpec } from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Assistant, type AssistantPort } from '@/features/ai';
import {
  basisAt,
  chooseLoad,
  type EditorPort,
  openFailures,
  openScaling,
  openSwap,
  useScenarios,
} from '@/features/scenarios';
import { fetchVersion, keys } from '@/shared/api/queries';
import { TrafficShares } from './inspector/TrafficShares';
import { useEditor } from './model/store';
import { flush } from './sync/autosave';
import { restoreVersion } from './sync/restore';

/** A suggested what-if, opened the way its own button does. */
function runScenario(spec: ScenarioSpec, editor: EditorPort) {
  if (spec.kind === 'surge') {
    const { multiplier, mode } = spec;
    void chooseLoad({ multiplier, mode }, editor);
  } else if (spec.kind === 'scaling') openScaling(spec.nodeId);
  else if (spec.kind === 'swap') {
    if ('nodeId' in spec) {
      const { nodeId, target } = spec;
      openSwap({ nodeId }, { nodeId, target });
    } else {
      const { edgeId, target } = spec;
      openSwap({ edgeId }, { edgeId, target });
    }
  }
}

/** The Assistant panel, fed from the editor so the workspace need not follow every edit. */
export function EditorAssistant({
  editor,
  onFocusNode,
}: {
  editor: EditorPort;
  onFocusNode: (nodeId: string) => void;
}) {
  const doc = useEditor((s) => s.doc);
  const client = useQueryClient();
  const port = useMemo<AssistantPort>(() => {
    const refresh = () => client.invalidateQueries({ queryKey: keys.project(editor.projectId) });
    return {
      projectId: editor.projectId,
      canEdit: editor.canStore,
      save: editor.save,
      basis: (versionId) => basisAt(versionId, useScenarios.getState().load),
      revision: () => useEditor.getState().rev,
      async adopt(versionId, revision) {
        const version = await fetchVersion(versionId);
        const s = useEditor.getState();
        if (s.projectId !== editor.projectId) return;
        // Something was typed meanwhile: autosave merges it onto the new head and keeps it.
        if (s.rev === revision) s.adoptVersion(version);
        else await flush();
        await refresh();
      },
      async restore(versionId) {
        await restoreVersion(versionId);
        await refresh();
      },
      runScenario: (spec) => runScenario(spec, editor),
      openFailures: () => openFailures(),
      async edit(next) {
        useEditor.getState().applyDoc(next);
        await flush();
        await refresh();
      },
      focusNode: onFocusNode,
      trafficShares: (draft) => <TrafficShares draft={draft} canEdit={editor.canStore} />,
    };
  }, [client, editor, onFocusNode]);
  return <Assistant port={port} doc={doc} />;
}
