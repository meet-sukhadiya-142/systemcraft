import { Activity, ArrowLeft, Clapperboard, ListTree, X } from 'lucide-react';
import { Dialog as D, Tabs } from 'radix-ui';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Button, SheetResizeHandle, Tooltip, useSheetWidth } from '@/shared/ui';
import { BudgetIndicator } from './BudgetIndicator';
import { KIND_LABEL, STATUS_LABEL } from './labels';
import { ReplayPicker } from './ReplayPicker';
import { PromptInspector } from './trace/PromptInspector';
import { TraceList } from './trace/TraceList';
import { TraceTimeline } from './trace/TraceTimeline';

// Module 08 JOB-06 and JOB-08: the editor header's "AI runs" button and its side sheet. Runs drill down from
// the project's jobs to a trace timeline and an LLM call's prompt; Replays lists recordings. The sheet is
// non-modal, so the canvas stays usable beside it.

export interface JobsButtonProps {
  projectId: string;
  /** The version a replay is pinned to (the editor's head). */
  versionId?: string | null;
  /** Viewers: no replay and no publishing. */
  readOnly?: boolean;
}

type Tab = 'runs' | 'replays';

type View =
  | { name: 'list' }
  | { name: 'trace'; traceId: string; title: string }
  | { name: 'prompt'; traceId: string; spanId: string; title: string; spanName: string };

function PanelTab({ value, icon, children }: { value: Tab; icon: ReactNode; children: ReactNode }) {
  return (
    <Tabs.Trigger
      value={value}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted outline-none hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent data-[state=active]:bg-tile data-[state=active]:text-text"
    >
      {icon}
      {children}
    </Tabs.Trigger>
  );
}

function BackBar({ label, title, onBack }: { label: string; title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-3 py-2">
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onBack}>
        <ArrowLeft className="size-4" />
      </Button>
      <span className="min-w-0 truncate text-[13px] font-medium text-text" title={title}>
        {title}
      </span>
    </div>
  );
}

function PanelBody({ projectId, versionId, readOnly }: Required<JobsButtonProps>) {
  const [tab, setTab] = useState<Tab>('runs');
  const [view, setView] = useState<View>({ name: 'list' });
  const openTrace = (traceId: string, title: string) => {
    setTab('runs');
    setView({ name: 'trace', traceId, title });
  };
  return (
    <Tabs.Root
      value={tab}
      onValueChange={(value) => setTab(value === 'replays' ? 'replays' : 'runs')}
      className="flex min-h-0 flex-1 flex-col"
    >
      <Tabs.List
        aria-label="AI runs views"
        className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-2"
      >
        <PanelTab value="runs" icon={<ListTree className="size-3.5" />}>
          Runs
        </PanelTab>
        <PanelTab value="replays" icon={<Clapperboard className="size-3.5" />}>
          Replays
        </PanelTab>
      </Tabs.List>
      <Tabs.Content value="runs" className="min-h-0 flex-1 overflow-y-auto outline-none">
        {view.name === 'list' && (
          <TraceList
            projectId={projectId}
            onSelect={(run) =>
              openTrace(run.traceId, `${KIND_LABEL[run.kind]} · ${STATUS_LABEL[run.status]}`)
            }
          />
        )}
        {view.name === 'trace' && (
          <>
            <BackBar
              label="Back to the runs"
              title={view.title}
              onBack={() => setView({ name: 'list' })}
            />
            <TraceTimeline
              traceId={view.traceId}
              onViewPrompt={(span) =>
                setView({
                  name: 'prompt',
                  traceId: view.traceId,
                  spanId: span.spanId,
                  title: view.title,
                  spanName: span.name,
                })
              }
            />
          </>
        )}
        {view.name === 'prompt' && (
          <>
            <BackBar
              label="Back to the trace"
              title={`Prompt · ${view.spanName}`}
              onBack={() => setView({ name: 'trace', traceId: view.traceId, title: view.title })}
            />
            <PromptInspector traceId={view.traceId} spanId={view.spanId} />
          </>
        )}
      </Tabs.Content>
      {/* Kept mounted, so a replay in progress survives a look at the runs. */}
      <Tabs.Content
        value="replays"
        forceMount
        className="min-h-0 flex-1 overflow-y-auto outline-none data-[state=inactive]:hidden"
      >
        <ReplayPicker
          projectId={projectId}
          versionId={versionId}
          readOnly={readOnly}
          onOpenTrace={openTrace}
        />
      </Tabs.Content>
    </Tabs.Root>
  );
}

/** The budget and the runs / replays views, for a host panel that supplies its own frame. */
export function AiRunsView({ projectId, versionId = null, readOnly = false }: JobsButtonProps) {
  return (
    <>
      <BudgetIndicator className="border-b border-line px-5 py-3" />
      <PanelBody projectId={projectId} versionId={versionId} readOnly={readOnly} />
    </>
  );
}

/** The header button and its non-modal "AI runs" side sheet. */
export function JobsButton({ projectId, versionId = null, readOnly = false }: JobsButtonProps) {
  const [open, setOpen] = useState(false);
  const sheet = useSheetWidth('systemcraft.jobs.width', { label: 'Resize AI runs' });
  return (
    <D.Root open={open} onOpenChange={setOpen} modal={false}>
      <Tooltip content="AI runs: traces, costs and replays">
        <D.Trigger asChild>
          <Button variant="ghost" size="sm" aria-label="AI runs" className="h-8">
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">AI runs</span>
          </Button>
        </D.Trigger>
      </Tooltip>
      <D.Portal>
        <D.Content
          onInteractOutside={(event) => event.preventDefault()}
          style={{ '--sheet-w': `${sheet.width}px` } as CSSProperties}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col sm:w-[var(--sheet-w)] border-l border-line bg-surface shadow-panel motion-safe:animate-[slide-in_180ms_ease-out]"
        >
          <SheetResizeHandle {...sheet.handleProps} />
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <D.Title className="text-base font-semibold text-text">AI runs</D.Title>
              <D.Description className="mt-1 text-sm text-muted">
                Every AI and search job in this project: its steps, model calls and cost.
              </D.Description>
            </div>
            <D.Close
              aria-label="Close"
              className="rounded-md p-1 text-muted hover:bg-tile-hover hover:text-text"
            >
              <X className="size-4" />
            </D.Close>
          </div>
          <BudgetIndicator className="border-b border-line px-5 py-3" />
          <PanelBody projectId={projectId} versionId={versionId} readOnly={readOnly} />
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
