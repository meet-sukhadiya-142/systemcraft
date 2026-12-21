import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { EdgeSpec } from '@systemcraft/domain';
import { TriangleExclamationPoint } from 'lucide-react';
import { memo } from 'react';
import { cn } from '../../ui/utils';
import type { EdgeIssue } from '../connect';

export type FlowEdgeData = { spec: EdgeSpec; issues: EdgeIssue[] };
export type FlowEdgeType = Edge<FlowEdgeData, 'flow'>;

/** Sync edges are solid and async edges dashed, both with arrowheads; E_EDGE_PAIR shows on the edge (A§6.3). */
function FlowEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<FlowEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const mode = data?.spec.mode ?? 'sync';
  const issues = data?.issues ?? [];
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: issues.length > 0 ? '#b91c1c' : '#475569',
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: mode === 'async' ? '6 4' : undefined,
        }}
      />
      <EdgeLabelRenderer>
        <div
          data-testid={`edge-label-${id}`}
          className={cn(
            'nodrag nopan pointer-events-auto absolute flex items-center gap-1 rounded border bg-background px-1 text-[10px] leading-4',
            selected && 'border-primary',
          )}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <span>{mode}</span>
          {issues.map((issue) => (
            <span
              key={issue.code}
              role="img"
              aria-label={`${issue.code}: ${issue.message}`}
              title={issue.message}
              className="inline-flex items-center gap-0.5 font-medium text-red-700"
            >
              <TriangleExclamationPoint aria-hidden className="size-3" />
              {issue.code}
            </span>
          ))}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export const FlowEdge = memo(FlowEdgeView);
