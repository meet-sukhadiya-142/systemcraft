import type { CostLine, EngineResult, Issue, PathWitness, Regime } from '@systemcraft/domain';
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  Info,
  OctagonAlert,
  Route,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { Tabs } from 'radix-ui';
import { useMemo } from 'react';
import { ms, usd, usdShort } from '@/shared/format';
import { Badge, Button, EmptyState, cn } from '@/shared/ui';

export type DockTab = 'cost' | 'latency' | 'issues';

interface Props {
  result: EngineResult | null;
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
}

/** The results dock (module 05 stand-in): cost lines with sources, latency paths and issues. */
export function ResultsDock(props: Props) {
  const { result, open, onOpenChange, tab, onTab } = props;
  const issues: Issue[] = result ? result.issues : [];
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const total =
    result?.valid && result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;

  return (
    <Tabs.Root
      value={tab}
      onValueChange={(value) => {
        onTab(value as DockTab);
        onOpenChange(true);
      }}
      data-tour="results"
      className="flex min-h-0 flex-col border-t border-line bg-surface"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 px-2">
        {/* Clicking the active tab of a collapsed dock opens it too (Radix reports no change then). */}
        <Tabs.List
          aria-label="Results"
          className="flex items-center gap-1"
          onClick={(e) => {
            if (!open && (e.target as HTMLElement).closest('[role=tab]')) onOpenChange(true);
          }}
        >
          <DockTrigger value="cost" icon={<Wallet className="h-3.5 w-3.5" />}>
            Cost{' '}
            {total !== null && (
              <span className="font-mono text-text tabular-nums">{usdShort(total)}</span>
            )}
          </DockTrigger>
          <DockTrigger value="latency" icon={<Route className="h-3.5 w-3.5" />}>
            Latency
            {result?.valid && (
              <span className="font-mono text-text tabular-nums">
                {ms(
                  result.regimes[props.regime]?.latency.e2eMs ??
                    result.regimes.baseline.latency.e2eMs,
                )}
              </span>
            )}
          </DockTrigger>
          <DockTrigger value="issues" icon={<CircleAlert className="h-3.5 w-3.5" />}>
            Issues
            {issues.length > 0 && (
              <Badge tone={errorCount > 0 ? 'critical' : 'warning'} className="px-1.5 py-0">
                {issues.length}
              </Badge>
            )}
          </DockTrigger>
        </Tabs.List>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={open ? 'Collapse results' : 'Expand results'}
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </Button>
      </div>
      {open && (
        <div className="h-52 min-h-0 overflow-auto border-t border-line">
          <Tabs.Content value="cost" className="outline-none">
            <CostTab {...props} />
          </Tabs.Content>
          <Tabs.Content value="latency" className="outline-none">
            <LatencyTab {...props} />
          </Tabs.Content>
          <Tabs.Content value="issues" className="outline-none">
            <IssuesTab {...props} issues={issues} />
          </Tabs.Content>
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
      className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted outline-none hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent data-[state=active]:bg-tile data-[state=active]:text-text"
    >
      {icon}
      {children}
    </Tabs.Trigger>
  );
}

function NotReady({ result }: { result: EngineResult | null }) {
  if (!result) return <EmptyState title="Computing…" className="py-6" />;
  return (
    <EmptyState title="Fix the issues to see results" className="py-6">
      The engine prices and times a design only once it validates. Open the Issues tab for the list.
    </EmptyState>
  );
}

function CostTab({ result, labelOf, onSelectNode }: Props) {
  const grouped = useMemo(() => {
    if (!result?.valid || result.cost.status !== 'AVAILABLE') return null;
    const map = new Map<string, CostLine[]>();
    for (const line of result.cost.lines) {
      const key = line.nodeId ?? '';
      map.set(key, [...(map.get(key) ?? []), line]);
    }
    return [...map.entries()].sort((a, b) => sum(b[1]) - sum(a[1]));
  }, [result]);

  if (!result?.valid) return <NotReady result={result} />;
  if (result.cost.status === 'UNAVAILABLE') {
    return (
      <EmptyState title="Cost unavailable" icon={<Wallet className="h-5 w-5" />} className="py-6">
        {result.cost.reason.message}. Missing prices are never counted as $0.
      </EmptyState>
    );
  }
  const cost = result.cost;
  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-surface text-subtle">
        <tr className="border-b border-line">
          <th className="px-3 py-2 font-medium">Component</th>
          <th className="px-3 py-2 font-medium">Line item</th>
          <th className="px-3 py-2 text-right font-medium">Quantity</th>
          <th className="px-3 py-2 text-right font-medium">Monthly</th>
          <th className="px-3 py-2 font-medium">Source</th>
        </tr>
      </thead>
      <tbody>
        {grouped!.map(([nodeId, lines]) =>
          lines.map((line, i) => (
            <tr
              key={`${nodeId}-${line.item}-${i}`}
              className="border-b border-line/60 hover:bg-tile-hover/60"
            >
              <td className="px-3 py-1.5">
                {i === 0 &&
                  (nodeId ? (
                    <button
                      type="button"
                      className="font-medium text-text hover:text-accent"
                      onClick={() => onSelectNode(nodeId)}
                    >
                      {labelOf(nodeId)}
                    </button>
                  ) : (
                    <span className="font-medium text-muted">Shared</span>
                  ))}
              </td>
              <td className="px-3 py-1.5 text-muted">{line.item}</td>
              <td className="px-3 py-1.5 text-right font-mono text-muted tabular-nums">
                {formatQuantity(line.quantity)} {line.unit}
              </td>
              <td className="px-3 py-1.5 text-right font-mono text-text tabular-nums">
                {usd(line.microUsd)}
              </td>
              <td className="px-3 py-1.5">
                <a
                  href={line.priceRefs[0].sourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-info hover:underline"
                  title={`${line.priceRefs[0].priceId} · $${line.priceRefs[0].unitPriceUsd}/${line.priceRefs[0].unit} · retrieved ${line.priceRefs[0].retrievedAt}`}
                >
                  {line.priceRefs[0].origin === 'organiser_chart' ? 'Price list' : 'AWS'}
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </td>
            </tr>
          )),
        )}
      </tbody>
      <tfoot>
        <tr className="bg-tile/60">
          <td className="px-3 py-2 font-semibold text-text" colSpan={3}>
            Total per month · snapshot {cost.snapshot.id}
          </td>
          <td className="px-3 py-2 text-right font-mono font-semibold text-text tabular-nums">
            {usd(cost.totalMicroUsd)}
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

const sum = (lines: CostLine[]) => lines.reduce((acc, l) => acc + l.microUsd, 0);
const formatQuantity = (q: number) =>
  q >= 1000
    ? Math.round(q).toLocaleString('en-US')
    : Number.isInteger(q)
      ? String(q)
      : q.toFixed(2);

function LatencyTab({ result, regime, labelOf, highlightedPath, onHighlightPath }: Props) {
  if (!result?.valid) return <NotReady result={result} />;
  const latency = (result.regimes[regime] ?? result.regimes.baseline).latency;
  const paths = [...latency.paths].sort((a, b) => num(b.totalMs) - num(a.totalMs));
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap gap-2 text-xs">
        <Stat label="End to end" value={ms(latency.e2eMs)} />
        <Stat label="Read" value={ms(latency.readMs)} />
        <Stat label="Write" value={ms(latency.writeMs)} />
        <Stat label="Hit-weighted" value={ms(latency.hitWeightedMs)} />
        <Badge tone="neutral" className="self-center">
          {latency.confidence.charAt(0).toUpperCase() + latency.confidence.slice(1)} confidence
        </Badge>
      </div>
      <ul className="flex flex-col gap-1.5" aria-label="Request paths">
        {paths.map((path) => (
          <PathRow
            key={path.pathId}
            path={path}
            critical={path.pathId === latency.criticalPathId}
            highlighted={path.pathId === highlightedPath}
            labelOf={labelOf}
            onHighlight={onHighlightPath}
          />
        ))}
      </ul>
    </div>
  );
}

const num = (v: number | string) => (typeof v === 'number' ? v : Number.POSITIVE_INFINITY);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-tile px-2.5 py-1.5">
      <div className="text-[10px] tracking-wide text-subtle uppercase">{label}</div>
      <div className="font-mono text-sm text-text tabular-nums">{value}</div>
    </div>
  );
}

function PathRow({
  path,
  critical,
  highlighted,
  labelOf,
  onHighlight,
}: {
  path: PathWitness;
  critical: boolean;
  highlighted: boolean;
  labelOf: (id: string) => string;
  onHighlight: (id: string | null) => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={highlighted}
        onMouseEnter={() => onHighlight(path.pathId)}
        onMouseLeave={() => onHighlight(null)}
        onFocus={() => onHighlight(path.pathId)}
        onBlur={() => onHighlight(null)}
        className={cn(
          'flex w-full flex-wrap items-center gap-x-1 gap-y-1 rounded-lg border px-2.5 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent',
          highlighted ? 'border-accent/50 bg-accent/8' : 'border-line hover:bg-tile-hover',
          !path.active && 'opacity-60',
        )}
      >
        <span className="mr-1 inline-flex items-center gap-1">
          <Badge tone={path.class === 'read' ? 'info' : 'elastic'} className="capitalize">
            {path.class}
            {path.branch !== 'all' ? ` · ${path.branch}` : ''}
          </Badge>
          {critical && <Badge tone="warning">Critical path</Badge>}
        </span>
        {path.hops.map((hop, i) => (
          <span key={`${hop.nodeId}-${i}`} className="inline-flex items-center gap-1 text-muted">
            {i > 0 && <span className="text-subtle">→</span>}
            <span className="text-text">{labelOf(hop.nodeId)}</span>
            <span className="font-mono text-[10px] text-subtle tabular-nums">{ms(hop.ms)}</span>
          </span>
        ))}
        <span className="ml-auto font-mono font-medium text-text tabular-nums">
          {ms(path.totalMs)}
        </span>
      </button>
    </li>
  );
}

const SEVERITY = {
  error: { icon: OctagonAlert, className: 'text-critical' },
  warning: { icon: TriangleAlert, className: 'text-warning' },
  info: { icon: Info, className: 'text-info' },
} as const;

function IssuesTab({ issues, labelOf, onSelectNode, onSelectEdge }: Props & { issues: Issue[] }) {
  if (issues.length === 0) {
    return (
      <EmptyState title="No issues" icon={<CircleAlert className="h-5 w-5" />} className="py-6">
        The design validates and every rule passes.
      </EmptyState>
    );
  }
  const order = { error: 0, warning: 1, info: 2 } as const;
  return (
    <ul className="flex flex-col divide-y divide-line/60" aria-label="Issues">
      {[...issues]
        .sort((a, b) => order[a.severity] - order[b.severity])
        .map((issue, i) => {
          const { icon: Icon, className } = SEVERITY[issue.severity];
          const named = issue.nodeId ? labelOf(issue.nodeId) : (issue.edgeId ?? null);
          // Most engine messages already start with the component's name.
          const target = named && !issue.message.startsWith(named) ? named : null;
          return (
            <li key={`${issue.code}-${issue.nodeId ?? issue.edgeId ?? ''}-${i}`}>
              <button
                type="button"
                disabled={!issue.nodeId && !issue.edgeId}
                onClick={() =>
                  issue.nodeId
                    ? onSelectNode(issue.nodeId)
                    : issue.edgeId && onSelectEdge(issue.edgeId)
                }
                className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs outline-none hover:bg-tile-hover focus-visible:bg-tile-hover disabled:cursor-default disabled:hover:bg-transparent"
              >
                <Icon
                  className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', className)}
                  aria-label={issue.severity}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-text">
                    {target && <span className="font-medium">{target}: </span>}
                    {issue.message}
                  </span>
                  {issue.hint && <span className="text-muted">{issue.hint}</span>}
                </span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-subtle">
                  {issue.code}
                </span>
              </button>
            </li>
          );
        })}
    </ul>
  );
}
