import type { ArchitectureDoc, KnowledgeSubset } from '@systemcraft/domain';
import { Activity, Sparkles, X } from 'lucide-react';
import { Dialog as D, Tabs } from 'radix-ui';
import type { CSSProperties, ReactNode } from 'react';
import { usePreviewBundle, useProject } from '@/shared/api/queries';
import { AiRunsView } from '@/features/jobs';
import { SheetResizeHandle, Skeleton, cn, useSheetWidth } from '@/shared/ui';
import { AdvisorChat } from './AdvisorChat';
import { EffortSelect, useWorkspaceEffort } from './EffortSelect';
import { DraftPanel } from './DraftPanel';
import { OptimisePanel } from './OptimisePanel';
import { RequirementsChecklist } from './RequirementsChecklist';
import { ReviewPanel } from './ReviewerFindings';
import { type AssistantPort, type AssistantTab, useAssistant } from './store';

export interface AssistantPanelProps {
  port: AssistantPort;
  doc: ArchitectureDoc;
}

function PanelTab({ value, children }: { value: AssistantTab; children: ReactNode }) {
  return (
    <Tabs.Trigger
      value={value}
      className="flex h-8 shrink-0 flex-auto items-center justify-center rounded-md px-1.5 text-xs font-medium whitespace-nowrap text-muted outline-none transition-colors hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent data-[state=active]:bg-accent data-[state=active]:text-accent-ink data-[state=active]:shadow-sm"
    >
      {children}
    </Tabs.Trigger>
  );
}

function ViewSwitch({
  view,
  onChange,
}: {
  view: 'assistant' | 'runs';
  onChange: (view: 'assistant' | 'runs') => void;
}) {
  const item = (value: 'assistant' | 'runs', label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => onChange(value)}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent',
        // The same filled pill as the tabs below it.
        view === value
          ? 'bg-accent text-accent-ink shadow-sm'
          : 'text-muted hover:bg-tile-hover hover:text-text',
      )}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="AI panel view"
      className="flex items-center gap-0.5 rounded-lg border border-line bg-page p-0.5"
    >
      {item('assistant', 'Assistant', <Sparkles className="size-4" aria-hidden />)}
      {item('runs', 'AI runs', <Activity className="size-4" aria-hidden />)}
    </div>
  );
}

// `relative` keeps hidden labels inside the scrolling part; without it they make the whole page taller.
const body = 'relative min-h-0 flex-1 overflow-y-auto outline-none data-[state=inactive]:hidden';

/** The non-modal side sheet: the canvas stays usable beside it. */
export function AssistantPanel({ port, doc }: AssistantPanelProps) {
  const { open, tab, view, set } = useAssistant();
  const runs = view === 'runs';
  const project = useProject(port.projectId).data;
  const knowledge: KnowledgeSubset | undefined = usePreviewBundle().data?.knowledge;
  const requirement = project?.requirement ?? null;
  useWorkspaceEffort(project?.project.workspaceId);
  const sheet = useSheetWidth('systemcraft.assistant.width', {
    initial: 400,
    min: 340,
    label: 'Resize the Assistant',
  });
  return (
    <D.Root open={open} onOpenChange={(next) => set({ open: next })} modal={false}>
      {/* No portal: the panel sits in the editor's layout and the canvas gives way to it. */}
      <D.Content
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        style={{ '--sheet-w': `${sheet.width}px` } as CSSProperties}
        className="relative z-30 flex min-h-0 w-full shrink-0 flex-col border-l border-line bg-surface max-sm:absolute max-sm:inset-0 sm:w-[var(--sheet-w)]"
      >
        <SheetResizeHandle {...sheet.handleProps} />
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <D.Title className="sr-only">{runs ? 'AI runs' : 'Assistant'}</D.Title>
          <ViewSwitch view={view} onChange={(next) => set({ view: next })} />
          <D.Close
            aria-label="Close"
            className="rounded-md p-1.5 text-muted outline-none hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="size-4" />
          </D.Close>
        </div>
        {runs ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <D.Description className="px-5 pt-3 pb-2 text-xs text-muted">
              Every AI and search job in this project: its steps, model calls and cost.
            </D.Description>
            <AiRunsView
              projectId={port.projectId}
              versionId={project?.head?.versionId ?? null}
              readOnly={!port.canEdit}
            />
          </div>
        ) : (
          <>
            <div className="border-b border-line px-5 py-3">
              <D.Description className="text-xs text-muted">
                AI explains and proposes; the engine does every calculation.
              </D.Description>
              {project && (
                <div className="mt-2">
                  <EffortSelect workspaceId={project.project.workspaceId} />
                </div>
              )}
            </div>
            <Tabs.Root
              value={tab}
              onValueChange={(value) => set({ tab: value as AssistantTab })}
              className="flex min-h-0 flex-1 flex-col"
            >
              <Tabs.List
                aria-label="Assistant views"
                // They fit the narrowest panel; with larger text the row scrolls by itself, never the page.
                className="mx-2.5 my-2.5 flex min-w-0 shrink-0 items-center gap-0.5 overflow-x-auto rounded-lg border border-line bg-page p-0.5 [scrollbar-width:none]"
              >
                <PanelTab value="ask">Advisor</PanelTab>
                <PanelTab value="draft">Draft</PanelTab>
                <PanelTab value="optimise">Optimise</PanelTab>
                <PanelTab value="review">Review</PanelTab>
                <PanelTab value="requirements">Requirements</PanelTab>
              </Tabs.List>
              {/* Kept mounted, so an answer or a draft in progress survives a look at another tab. */}
              <Tabs.Content value="ask" forceMount className={body}>
                <AdvisorChat port={port} doc={doc} />
              </Tabs.Content>
              <Tabs.Content value="draft" forceMount className={body}>
                <DraftPanel port={port} doc={doc} requirementRev={requirement?.rev ?? null} />
              </Tabs.Content>
              <Tabs.Content value="optimise" forceMount className={body}>
                <OptimisePanel port={port} doc={doc} requirement={requirement} />
              </Tabs.Content>
              <Tabs.Content value="review" className={body}>
                <ReviewPanel
                  port={port}
                  doc={doc}
                  headVersionId={project?.head?.versionId ?? null}
                />
              </Tabs.Content>
              <Tabs.Content value="requirements" className={body}>
                {project && knowledge ? (
                  <RequirementsChecklist
                    projectId={port.projectId}
                    requirement={requirement}
                    knowledge={knowledge}
                    canEdit={port.canEdit}
                  />
                ) : (
                  <Skeleton className="m-4 h-40" />
                )}
              </Tabs.Content>
            </Tabs.Root>
          </>
        )}
      </D.Content>
    </D.Root>
  );
}
