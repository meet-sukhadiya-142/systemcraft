import type { ArchitectureDoc, PathWitness, Regime, ValidResult } from '@systemcraft/domain';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { seconds } from '@/shared/format';
import { Badge, Tooltip, cn } from '@/shared/ui';
import { percent } from './health';
import { capitalise, ms2, plain } from './numbers';
import { regimeOf } from './overlays/paths';
import { ExplainNumber } from './run-inspector/ExplainNumber';

// RES-03 latency panel: one row per path witness with its hops, exactly as the engine traced them.

const CONFIDENCE_HINT =
  'From the busiest server pool on the critical path: High below 70%, Medium 70–85%, Low above 85%.';

const sortKey = (p: PathWitness) => (typeof p.totalMs === 'number' ? p.totalMs : Infinity);

/** Why a witness carries no traffic, for example "inactive at 100% hits". */
function inactiveReason(path: PathWitness, doc: ArchitectureDoc | undefined): string {
  if (path.branch === 'miss') {
    const hit = doc?.nodes
      .filter((n) => path.nodeIds.includes(n.id))
      .map((n) => n.config['hitRatio'])
      .find((h): h is number => typeof h === 'number');
    if (hit !== undefined) return `inactive at ${percent(hit)} hits`;
  }
  if (path.branch === 'hit') return 'inactive: no reads hit the cache';
  return 'inactive: no traffic takes this path';
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-tile px-2.5 py-1.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="text-sm text-text">{children}</div>
    </div>
  );
}

/** One hop: its total and the parts the engine reports for it (L_f, S, W_q, hop delay). */
function HopRow({
  hop,
  result,
  regime,
  doc,
  labelOf,
  defaultHopMs,
  slowestMs,
}: {
  hop: PathWitness['hops'][number];
  result: ValidResult;
  regime: string;
  doc: ArchitectureDoc | undefined;
  labelOf: (id: string) => string;
  defaultHopMs: number | null;
  /** The slowest hop of this path, which scales the bar. */
  slowestMs: number;
}) {
  const node = result.regimes[regime]?.nodes[hop.nodeId];
  const lf = result.derivations[hop.pointer]?.inputs['lfMs'];
  const edge = hop.edgeId ? doc?.edges.find((e) => e.id === hop.edgeId) : undefined;
  const hopMs = edge?.hopLatencyMs ?? defaultHopMs;
  const base = `/regimes/${regime}/nodes/${hop.nodeId}`;
  return (
    <tr className="border-b border-line/40 last:border-0">
      <td className="py-0.5 pr-3 text-text">
        {labelOf(hop.nodeId)}
        {typeof hop.ms === 'number' && slowestMs > 0 && (
          // The longest bar is the slowest hop; it is the one worth looking at first.
          <div aria-hidden className="mt-0.5 h-1 w-28 overflow-hidden rounded-full bg-line">
            <div
              className={cn(
                'h-full rounded-full',
                hop.ms >= slowestMs ? 'bg-warning' : 'bg-line-strong',
              )}
              style={{ width: `${Math.max(2, (hop.ms / slowestMs) * 100)}%` }}
            />
          </div>
        )}
      </td>
      <td className="py-0.5 pr-3 text-right">
        <ExplainNumber pointer={hop.pointer} label={`${labelOf(hop.nodeId)} hop latency`}>
          {ms2(hop.ms)}
        </ExplainNumber>
      </td>
      <td className="py-0.5 pr-3 text-right text-muted">
        {typeof lf === 'number' ? (
          <ExplainNumber pointer={hop.pointer} label={`${labelOf(hop.nodeId)} fixed latency`}>
            {ms2(lf)}
          </ExplainNumber>
        ) : (
          '—'
        )}
      </td>
      <td className="py-0.5 pr-3 text-right">
        {node?.serviceMs === undefined ? (
          <span className="text-subtle">—</span>
        ) : (
          <ExplainNumber
            pointer={`${base}/serviceMs`}
            label={`${labelOf(hop.nodeId)} service time`}
          >
            {ms2(node.serviceMs)}
          </ExplainNumber>
        )}
      </td>
      <td className="py-0.5 pr-3 text-right">
        {node?.waitMs === undefined ? (
          <span className="text-subtle">—</span>
        ) : (
          <ExplainNumber pointer={`${base}/waitMs`} label={`${labelOf(hop.nodeId)} queueing wait`}>
            {ms2(node.waitMs)}
          </ExplainNumber>
        )}
      </td>
      <td className="py-0.5 text-right font-mono text-muted">
        {hop.edgeId === null ? (
          '—'
        ) : hopMs === null ? (
          'unknown'
        ) : (
          <span
            title={
              edge?.hopLatencyMs === undefined
                ? 'Assumed default (edge.hopLatencyMs)'
                : 'Set on the connection'
            }
          >
            {ms2(hopMs)}
            {edge?.hopLatencyMs === undefined && <span className="text-subtle"> assumed</span>}
          </span>
        )}
      </td>
    </tr>
  );
}

export function LatencyPanel({
  result,
  regime,
  doc,
  labelOf,
  highlightedPath,
  onHighlightPath,
  stale = false,
}: {
  result: ValidResult;
  regime: Regime;
  doc: ArchitectureDoc | undefined;
  labelOf: (nodeId: string) => string;
  highlightedPath?: string | null;
  onHighlightPath?: (pathId: string | null) => void;
  stale?: boolean;
}) {
  const r = result.regimes[regime] ? regime : 'baseline';
  const latency = regimeOf(result, regime).latency;
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(latency.criticalPathId ? [latency.criticalPathId] : []),
  );
  const paths = latency.paths
    .map((path, index) => ({ path, index }))
    .sort((a, b) => {
      const critical =
        Number(b.path.pathId === latency.criticalPathId) -
        Number(a.path.pathId === latency.criticalPathId);
      const ka = sortKey(a.path);
      const kb = sortKey(b.path);
      return critical || (ka === kb ? 0 : kb > ka ? 1 : -1);
    });
  const assumedHop = result.assumptionsApplied.find((a) => a.key === 'edge.hopLatencyMs')?.value;
  const defaultHopMs = typeof assumedHop === 'number' ? assumedHop : null;
  const asyncTarget =
    result.inputs.workload.asyncTargetSec ??
    result.assumptionsApplied.find((a) => a.key === 'workload.asyncTargetSec')?.value;
  const queues = Object.entries(latency.asyncCompletionSec);
  const toggle = (pathId: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(pathId)) next.delete(pathId);
      else next.add(pathId);
      return next;
    });

  return (
    <div className={cn('flex flex-col gap-3 p-3 text-xs', stale && 'opacity-60')}>
      <div className="flex flex-wrap items-stretch gap-2">
        <Stat label="Hit-weighted mean">
          <ExplainNumber
            pointer={`/regimes/${r}/latency/hitWeightedMs`}
            label="Hit-weighted mean latency"
          >
            {ms2(latency.hitWeightedMs)}
          </ExplainNumber>
        </Stat>
        <Stat label="End to end">
          <ExplainNumber pointer={`/regimes/${r}/latency/e2eMs`} label="End-to-end latency">
            {ms2(latency.e2eMs)}
          </ExplainNumber>
        </Stat>
        <Stat label="Read">
          <ExplainNumber pointer={`/regimes/${r}/latency/readMs`} label="Read latency">
            {ms2(latency.readMs)}
          </ExplainNumber>
        </Stat>
        <Stat label="Write">
          <ExplainNumber pointer={`/regimes/${r}/latency/writeMs`} label="Write latency">
            {ms2(latency.writeMs)}
          </ExplainNumber>
        </Stat>
        <Tooltip content={CONFIDENCE_HINT}>
          <span
            tabIndex={0}
            className="self-center outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full"
          >
            <Badge tone="neutral">Confidence {capitalise(latency.confidence)}</Badge>
          </span>
        </Tooltip>
        {stale && (
          <Badge tone="warning" className="self-center">
            Stale
          </Badge>
        )}
      </div>

      <ul className="flex flex-col gap-1.5" aria-label="Request paths">
        {paths.map(({ path, index }) => {
          const critical = path.pathId === latency.criticalPathId;
          const expanded = open.has(path.pathId);
          return (
            <li
              key={path.pathId}
              data-path={path.pathId}
              className={cn(
                'rounded-lg border',
                highlightedPath === path.pathId ? 'border-accent/50 bg-accent/8' : 'border-line',
                !path.active && 'opacity-60',
              )}
              onMouseEnter={() => onHighlightPath?.(path.pathId)}
              onMouseLeave={() => onHighlightPath?.(null)}
            >
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-2.5 py-1.5">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Hide' : 'Show'} the hops of ${path.pathId}`}
                  onClick={() => toggle(path.pathId)}
                  onFocus={() => onHighlightPath?.(path.pathId)}
                  onBlur={() => onHighlightPath?.(null)}
                  className="rounded p-0.5 text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {expanded ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                <span className="font-mono font-medium text-text">{path.pathId}</span>
                {critical && <Badge tone="warning">Critical path</Badge>}
                {!path.active && <span className="text-muted">{inactiveReason(path, doc)}</span>}
                <span className="text-muted">{path.nodeIds.map(labelOf).join(' → ')}</span>
                <span className="ml-auto">
                  <ExplainNumber
                    pointer={
                      critical
                        ? `/regimes/${r}/latency/e2eMs`
                        : `/regimes/${r}/latency/paths/${index}/totalMs`
                    }
                    label={`${path.pathId} total latency`}
                    className={cn(
                      'font-medium text-text',
                      path.totalMs === 'unstable' && 'text-critical',
                    )}
                  >
                    {ms2(path.totalMs)}
                  </ExplainNumber>
                </span>
              </div>
              {expanded && (
                <table
                  className="mx-2.5 mb-2 w-[calc(100%-1.25rem)] text-left"
                  aria-label={`Hops of ${path.pathId}`}
                >
                  <thead className="text-subtle">
                    <tr>
                      <th className="py-0.5 pr-3 font-medium">Hop</th>
                      <th className="py-0.5 pr-3 text-right font-medium">Total</th>
                      <th className="py-0.5 pr-3 text-right font-medium">
                        L<sub>f</sub>
                      </th>
                      <th className="py-0.5 pr-3 text-right font-medium">S</th>
                      <th className="py-0.5 pr-3 text-right font-medium">
                        W<sub>q</sub>
                      </th>
                      <th className="py-0.5 text-right font-medium">Hop delay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {path.hops.map((hop, i) => (
                      <HopRow
                        key={`${hop.nodeId}-${i}`}
                        hop={hop}
                        result={result}
                        regime={r}
                        doc={doc}
                        labelOf={labelOf}
                        defaultHopMs={defaultHopMs}
                        slowestMs={Math.max(
                          0,
                          ...path.hops.map((h) => (typeof h.ms === 'number' ? h.ms : 0)),
                        )}
                      />
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          );
        })}
      </ul>

      {queues.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-text">Async completion</span>
          <ul className="flex flex-col gap-0.5">
            {queues.map(([nodeId, value]) => (
              <li key={nodeId} className="flex flex-wrap items-baseline gap-1.5">
                <span className="text-text">{labelOf(nodeId)}</span>
                <ExplainNumber
                  pointer={`/regimes/${r}/latency/asyncCompletionSec/${nodeId}`}
                  label={`${labelOf(nodeId)} async completion`}
                  className={cn(value === 'unbounded' && 'text-critical')}
                >
                  {value === 'unbounded' ? 'unbounded' : seconds(value)}
                </ExplainNumber>
                {value === 'unbounded' && (
                  <span className="text-muted">the backlog never clears</span>
                )}
                {typeof asyncTarget === 'number' && (
                  <span className="text-muted">
                    target {seconds(asyncTarget)}
                    {result.inputs.workload.asyncTargetSec === undefined ? ' (assumed)' : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-subtle">
        {plain(latency.paths.length)} traced paths · latency is conditional on admission; quota
        delays are assumptions, not measured tails.
      </p>
    </div>
  );
}
