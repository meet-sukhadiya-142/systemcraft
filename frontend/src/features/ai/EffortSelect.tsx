import { useEffect } from 'react';
import { useMeta, useWorkspaceSettings } from '@/shared/api/queries';
import { clampEffort, type AiEffort } from '@systemcraft/domain';
import { Select, type SelectOption } from '@/shared/ui';
import { EFFORT_LEVELS, effortBlockedReason, effortLevel, effortOf } from './effort';
import { useAssistant } from './store';

// The "AI effort" selector in the Assistant header: one level applies to every tab and to reports.
// The workspace's own default seeds it once; levels above the platform cap or not live on this
// deployment are listed but disabled.

/** Seeds the chosen effort from the workspace default, once per workspace. */
export function useWorkspaceEffort(workspaceId: string | undefined) {
  const { effortWorkspace, set } = useAssistant();
  const settings = useWorkspaceSettings(workspaceId ?? '', Boolean(workspaceId));
  useEffect(() => {
    if (!workspaceId || effortWorkspace === workspaceId || !settings.data) return;
    set({
      effort: clampEffort(
        effortOf(settings.data.values['ai.effort']),
        effortOf(settings.data.values['ai.maxEffort'], 'advanced'),
      ),
      effortWorkspace: workspaceId,
    });
  }, [workspaceId, effortWorkspace, settings.data, set]);
  return settings;
}

export function EffortSelect({ workspaceId }: { workspaceId: string }) {
  const { effort, set } = useAssistant();
  const settings = useWorkspaceSettings(workspaceId);
  const meta = useMeta();
  const limits = {
    maxEffort: effortOf(settings.data?.values['ai.maxEffort'], 'advanced'),
    available: meta.data?.aiEfforts,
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
  const selected = effortLevel(effort);
  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label="AI effort"
        size="sm"
        value={effort}
        onValueChange={(value) => set({ effort: value })}
        options={options}
        className="w-full"
      />
      <p className="text-xs text-muted">{selected.description}</p>
      {meta.data?.aiMode === 'live' && meta.data.aiEfforts.length === 0 && (
        <p role="status" className="text-xs text-warning">
          The AI provider is not verified yet, so AI requests may fail until it is.
        </p>
      )}
    </div>
  );
}
