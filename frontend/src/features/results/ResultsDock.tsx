import type { Finding, Regime } from '@systemcraft/domain';
import {
  BookOpen,
  ChartLine,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Route,
  Wallet,
} from 'lucide-react';
import { Tabs } from 'radix-ui';
import { ms } from '@/shared/format';
import { Badge, Button, EmptyState, cn, formatMoney } from '@/shared/ui';
import { CostPanel } from './CostPanel';
import { LatencyPanel } from './LatencyPanel';
import { Messages } from './Messages';
import { MetricCards } from './MetricCards';
import { regimeOf } from './overlays/paths';
import { PeakTimeline } from './PeakTimeline';
import { usePreview } from './preview';
import { VerdictLine } from './VerdictBar';

export type DockTab = 'cost' | 'latency' | 'timeline' | 'issues';

export interface ResultsDockProps {
  regime: Regime;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: DockTab;
  onTab: (tab: DockTab) => void;
  labelOf: (nodeId: string) => string;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  highlightedPath: string | null;
  onHighlightPath: (pathId: string | null) => void;
  /** Findings stored for the saved head version (module 10). */
  savedFindings?: readonly Finding[];
  /** Fill the parent's height (inside the editor's resizable panel) instead of a fixed body height. */
  fill?: boolean;
  /** The design has no components: show an empty state instead of the engine's refusal. */
  empty?: boolean;
}

/** The results dock (RES-03): cost, latency, the peak timeline and messages, with the key metrics. */
export function ResultsDock(props: ResultsDockProps) {
  const { open, onOpenChange, tab, onTab, regime, labelOf, fill = false, empty = false } = props;
  const result = usePreview((s) => s.result);
  const shown = usePreview((s) => s.lastValid);
  const doc = usePreview((s) => s.lastValidInput?.doc);
  const stale = usePreview((s) => s.stale);
  // An empty design has no client, so the engine refuses it; that is an empty state, not messages to fix.
  const issues = result && !empty ? result.issues : [];
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const total = shown?.cost.status === 'AVAILABLE' ? shown.cost.totalMicroUsd : null;

  const notReady = (
    <EmptyState
      title={
        empty
          ? 'Nothing to compute yet'
          : result && !result.valid
            ? 'Fix the issues to see results'
            : 'Computing…'
      }
      className="py-6"
    >
      {empty
        ? 'Add a component, or draft a design with AI, and cost, latency and health appear here.'
        : result && !result.valid
          ? 'The engine prices and times a design only once it validates. Open Messages for the list.'
          : undefined}
    </EmptyState>
  );

  return (
    <Tabs.Root
      value={tab}
      onValueChange={(value) => {
        onTab(value as DockTab);
        onOpenChange(true);
      }}
      data-tour="results"
      className={cn('flex min-h-0 flex-col border-t border-line bg-surface', fill && 'h-full')}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 px-2">
        {/* Clicking the active tab of a collapsed dock opens it too (Radix reports no change then). The padding
            keeps the tabs' 2px focus ring inside this scroll container, which would otherwise clip it. */}
        <Tabs.List
          aria-label="Results"
          className="flex min-w-0 items-center gap-1 overflow-x-auto p-0.5"
          onClick={(e) => {
            if (!open && (e.target as HTMLElement).closest('[role=tab]')) onOpenChange(true);
          }}
        >
          <DockTrigger value="cost" icon={<Wallet className="size-3.5" />}>
            Cost
            {total !== null && (
              <span className={cn('font-mono text-text tabular-nums', stale && 'opacity-60')}>
                {formatMoney(total, 'short')}
              </span>
            )}
          </DockTrigger>
          <DockTrigger value="latency" icon={<Route className="size-3.5" />}>
            Latency
            {shown && (
              <span className={cn('font-mono text-text tabular-nums', stale && 'opacity-60')}>
                {ms(regimeOf(shown, regime).latency.e2eMs)}
              </span>
            )}
          </DockTrigger>
          <DockTrigger value="timeline" icon={<ChartLine className="size-3.5" />}>
            Timeline
          </DockTrigger>
          <DockTrigger value="issues" icon={<CircleAlert className="size-3.5" />}>
            Messages
            {issues.length > 0 && (
              <Badge tone={errorCount > 0 ? 'critical' : 'warning'} className="px-1.5 py-0">
                {issues.length}
              </Badge>
            )}
          </DockTrigger>
        </Tabs.List>
        {stale && (
          <Badge tone="warning" className="ml-1 hidden sm:inline-flex">
            Stale: from an earlier edit
          </Badge>
        )}
        <a
          href="/reference"
          target="_blank"
          rel="noreferrer noopener"
          className="ml-auto hidden h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted hover:bg-tile-hover hover:text-text sm:inline-flex"
        >
          <BookOpen className="size-3.5" aria-hidden /> Formulas and sources
        </a>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto sm:ml-0"
          aria-label={open ? 'Collapse results' : 'Expand results'}
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          {open ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </Button>
      </div>
      {open && (
        <div
          className={cn(
            'flex min-h-0 flex-col overflow-auto border-t border-line sm:flex-row sm:overflow-hidden',
            fill ? 'flex-1' : 'h-64',
          )}
        >
          <div className="min-h-0 min-w-0 flex-1 sm:overflow-auto">
            <Tabs.Content value="cost" className="outline-none">
              {shown ? (
                <CostPanel
                  result={shown}
                  doc={doc}
                  labelOf={labelOf}
                  onSelectNode={props.onSelectNode}
                  stale={stale}
                />
              ) : (
                notReady
              )}
            </Tabs.Content>
            <Tabs.Content value="latency" className="outline-none">
              {shown ? (
                <LatencyPanel
                  result={shown}
                  regime={regime}
                  doc={doc}
                  labelOf={labelOf}
                  highlightedPath={props.highlightedPath}
                  onHighlightPath={props.onHighlightPath}
                  stale={stale}
                />
              ) : (
                notReady
              )}
            </Tabs.Content>
            <Tabs.Content value="timeline" className="outline-none">
              {shown ? <PeakTimeline result={shown} labelOf={labelOf} stale={stale} /> : notReady}
            </Tabs.Content>
            <Tabs.Content value="issues" className="outline-none">
              <Messages
                regime={regime}
                verdict={<VerdictLine result={result} />}
                labelOf={labelOf}
                onSelectNode={props.onSelectNode}
                onSelectEdge={props.onSelectEdge}
                saved={props.savedFindings}
              />
            </Tabs.Content>
          </div>
          {shown && (
            <aside
              aria-label="Key metrics"
              className="shrink-0 border-t border-line p-3 sm:w-56 sm:overflow-auto sm:border-t-0 sm:border-l"
            >
              <MetricCards result={shown} regime={regime} stale={stale} />
            </aside>
          )}
        </div>
      )}
    </Tabs.Root>
  );
}

function DockTrigger({
  value,
  icon,
  children,
}: {
  value: DockTab;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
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
