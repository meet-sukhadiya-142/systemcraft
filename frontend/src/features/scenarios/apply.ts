import type { Bundles, ScenarioOption, ScenarioSet } from '@systemcraft/domain';
import { patchedDoc } from '@systemcraft/scenarios';
import { fetchVersion } from '@/shared/api/queries';
import { isCurrent } from './options';
import { type EditorPort, useScenarios } from './store';

/**
 * Rebuilds an option's design from its saved version with the server's own functions, then hands
 * it to the editor. The editor keeps the saved workload, so a surge is never saved.
 */
export async function applyOption(
  set: ScenarioSet,
  option: ScenarioOption,
  bundles: Bundles,
  editor: EditorPort,
): Promise<void> {
  const head = await editor.save();
  if (!isCurrent(set, head, useScenarios.getState().load))
    throw new Error('The design or the load changed. Recompute the options first.');
  const { doc } = await fetchVersion(option.versionId ?? set.versionId);
  const next = option.patch && patchedDoc(doc, option.patch, bundles);
  if (!next) throw new Error('This option no longer fits the design. Recompute the options first.');
  await editor.apply(next);
}
