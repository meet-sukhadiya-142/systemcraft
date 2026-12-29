import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from '@xyflow/react';
import { memo } from 'react';
import { cn } from '@/shared/ui';
import type { FlowEdgeData, FlowEdgeType } from './types';

/** Stroke width grows with log₁₀(1 + RPS), so a 10× busier edge is visibly but not absurdly thicker. */
export const edgeWidth = (total: number | null) =>
  total === null ? 1.5 : Math.min(6, 1.25 + Math.log10(1 + Math.max(0, total)) * 0.9);

// 10 px monospace is about 6.1 px a character, plus padding and a little air at each end.
const labelFits = (text: string, length: number) => length >= text.length * 6.1 + 28;

/** Problems first, then selection, then the focused path, then the engine's path overlays. */
export function edgeColour(
  data:
    Partial<Pick<FlowEdgeData, 'problem' | 'spotlit' | 'onPath' | 'critical' | 'miss'>> | undefined,
  selected: boolean | undefined,
) {
  if (data?.problem) return 'var(--critical)';
  if (data?.spotlit) return 'var(--accent)';
  if (selected) return 'var(--accent)';
  if (data?.onPath || data?.critical) return 'var(--warning)';
  if (data?.miss) return 'var(--info)';
  return 'var(--line-strong)';
}

/**
 * A connection (EDT-03, RES-02): sync solid, async dashed and flowing, thickness by the displayed regime's
 * traffic, and a compact label with the operation, its rate and the hop delay.
 */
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
  const text = data?.problem ? '⚠ not allowed' : (data?.label?.short ?? null);
  const showLabel =
    text !== null &&
    (selected ||
      Boolean(data?.problem) ||
      labelFits(
        `${text}${data?.mode === 'async' ? ' async' : ''}`,
        Math.hypot(targetX - sourceX, targetY - sourceY),
      ));
  const overlay = data?.critical || data?.miss;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={cn(data?.mode === 'async' && 'edge-async')}
        style={{
          stroke: edgeColour(data, selected),
          strokeWidth: edgeWidth(total) + (selected ? 0.75 : 0) + (overlay ? 0.5 : 0),
          strokeDasharray: data?.mode === 'async' ? '6 5' : undefined,
          opacity: data?.dimmed ? 0.35 : data?.stale ? 0.6 : 1,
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
              (data?.dimmed || data?.stale) && 'opacity-40',
            )}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            title={data?.problem ?? data?.label?.full}
          >
            {text}
            {data?.mode === 'async' && !data.problem && (
              <span className="ml-1 text-elastic">async</span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
