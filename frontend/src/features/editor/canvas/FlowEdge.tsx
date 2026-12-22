import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from '@xyflow/react';
import { memo } from 'react';
import { rps } from '@/shared/format';
import { cn } from '@/shared/ui';
import type { FlowEdgeType } from './types';

/** Stroke width grows with log₁₀(1 + RPS), so a 10× busier edge is visibly but not absurdly thicker. */
export const edgeWidth = (total: number | null) =>
  total === null ? 1.5 : Math.min(6, 1.25 + Math.log10(1 + Math.max(0, total)) * 0.9);

function rateLabel(
  read: number | null,
  write: number | null,
): { short: string; full: string } | null {
  if (read === null || write === null) return null;
  if (read === 0 && write === 0) return { short: 'idle', full: 'No traffic' };
  if (write === 0) return { short: `Read · ${rps(read)}/s`, full: `Read ${rps(read)}/s` };
  if (read === 0) return { short: `Write · ${rps(write)}/s`, full: `Write ${rps(write)}/s` };
  return {
    short: `${rps(read + write)}/s`,
    full: `Read ${rps(read)}/s · Write ${rps(write)}/s`,
  };
}

// 10 px monospace is about 6.1 px a character, plus padding and a little air at each end.
const labelFits = (text: string, length: number) => length >= text.length * 6.1 + 28;

/** A connection (EDT-03): sync solid, async dashed and flowing, thickness by traffic, label by rate. */
export const FlowEdge = memo(function FlowEdge(props: EdgeProps<FlowEdgeType>) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    selected,
    markerEnd,
  } = props;
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const total =
    data && data.readRps !== null && data.writeRps !== null ? data.readRps + data.writeRps : null;
  const rate = data ? rateLabel(data.readRps, data.writeRps) : null;
  const text = data?.problem
    ? '⚠ not allowed'
    : rate
      ? `${rate.short}${data?.mode === 'async' ? ' async' : ''}`
      : null;
  const showLabel =
    text !== null &&
    (selected ||
      Boolean(data?.problem) ||
      labelFits(text, Math.hypot(targetX - sourceX, targetY - sourceY)));
  const color = data?.problem
    ? 'var(--critical)'
    : selected
      ? 'var(--accent)'
      : data?.onPath
        ? 'var(--warning)'
        : 'var(--line-strong)';

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={cn(data?.mode === 'async' && 'edge-async')}
        style={{
          stroke: color,
          strokeWidth: edgeWidth(total) + (selected ? 0.75 : 0),
          strokeDasharray: data?.mode === 'async' ? '6 5' : undefined,
          opacity: data?.dimmed ? 0.35 : 1,
          transition: 'stroke 150ms, opacity 150ms',
        }}
        interactionWidth={18}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className={cn(
              'nodrag nopan pointer-events-auto absolute rounded-full border px-1.5 py-px font-mono text-[10px] whitespace-nowrap tabular-nums shadow-sm',
              data?.problem
                ? 'border-critical/50 bg-surface text-critical'
                : selected
                  ? 'border-accent/50 bg-surface text-text'
                  : 'border-line bg-surface/95 text-muted',
              data?.dimmed && 'opacity-40',
            )}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            title={data?.problem ?? rate?.full}
          >
            {data?.problem ? '⚠ not allowed' : rate?.short}
            {data?.mode === 'async' && !data.problem && (
              <span className="ml-1 text-elastic">async</span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
