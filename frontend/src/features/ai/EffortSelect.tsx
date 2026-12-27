import { useEffect } from 'react';
import { useAiStatus, useWorkspaceSettings } from '@/shared/api/queries';
import { clampEffort, type AiEffort } from '@systemcraft/domain';
import { Select, type SelectOption } from '@/shared/ui';
import { EFFORT_LEVELS, effortBlockedReason, effortOf } from './effort';
import { useAssistant } from './store';

// The "AI effort" selector in the Assistant header: one level applies to every tab and to reports.
// The workspace's own default seeds it once; levels above the platform cap or not live on this
// deployment are listed but disabled.

/** The workspace default is the effort until somebody picks another one; a new workspace starts from its own. */
export function useWorkspaceEffort(workspaceId: string | undefined) {
  const { effort, effortWorkspace, effortChosen, set } = useAssistant();
  const settings = useWorkspaceSettings(workspaceId ?? '', Boolean(workspaceId));
  useEffect(() => {
    if (!workspaceId || !settings.data) return;
    const known = effortWorkspace === workspaceId;
    if (effortChosen && (known || effortWorkspace === null)) {
      if (!known) set({ effortWorkspace: workspaceId });
      return;
    }
    const usual = clampEffort(
      effortOf(settings.data.values['ai.effort']),
      effortOf(settings.data.values['ai.maxEffort'], 'advanced'),
    );
    if (!known || effort !== usual)
      set({ effort: usual, effortWorkspace: workspaceId, effortChosen: false });
  }, [workspaceId, effort, effortWorkspace, effortChosen, settings.data, set]);
  return settings;
}

export function EffortSelect({ workspaceId }: { workspaceId: string }) {
  const { effort, set } = useAssistant();
  const settings = useWorkspaceSettings(workspaceId);
  // The workspace's own key (D-50) when one is active, else the platform's discovery.
  const ai = useAiStatus();
  const limits = {
    maxEffort: effortOf(settings.data?.values['ai.maxEffort'], 'advanced'),
    available: ai.efforts,
  };
  // The platform ceiling clamps the choice itself: a seeded or picked level above it moves down
  // once settings load or the ceiling drops. "Not available" levels stay chosen; the server
  // steps those down itself.
  useEffect(() => {
    if (!settings.data) return;
    const clamped = clampEffort(effort, limits.maxEffort);
    if (clamped !== effort) set({ effort: clamped });
  }, [settings.data, effort, limits.maxEffort, set]);
  const options: SelectOption<AiEffort>[] = EFFORT_LEVELS.map((level) => {
    const blocked = effortBlockedReason(level.value, limits);
    return {
      value: level.value,
      label: level.recommended ? `${level.label} · Recommended` : level.label,
      hint: level.cost,
      description: blocked ? `${blocked}. ${level.description}` : level.description,
      disabled: Boolean(blocked),
    };
  });
  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label="AI effort"
        size="sm"
        value={effort}
        onValueChange={(value) => set({ effort: value, effortChosen: true })}
        options={options}
        className="w-full"
      />
      {!ai.aiAvailable ? (
        <p role="status" className="text-xs text-warning">
          AI is not set up for this workspace: its AI key is missing or was rejected. A workspace
          owner or admin can fix it in Workspace settings.
        </p>
      ) : (
        ai.mode === 'live' &&
        ai.efforts?.length === 0 && (
          <p role="status" className="text-xs text-warning">
            The AI provider is not verified yet, so AI requests may fail until it is.
          </p>
        )
      )}
    </div>
  );
}
