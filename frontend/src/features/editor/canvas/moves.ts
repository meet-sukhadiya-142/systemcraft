import type { NodeChange } from '@xyflow/react';
import type { ServiceNodeType } from './types';

/**
 * Positions that have come to rest: the end of a mouse drag and every arrow-key move. React Flow sends
 * keyboard moves as `dragging: false` and never calls onNodeDragStop, so these must commit to the document.
 */
export function settledPositions(
  changes: Iterable<NodeChange<ServiceNodeType>>,
): Record<string, { x: number; y: number }> | null {
  let out: Record<string, { x: number; y: number }> | null = null;
  for (const change of changes) {
    if (change.type === 'position' && change.position && change.dragging === false) {
      out ??= {};
      out[change.id] = change.position;
    }
  }
  return out;
}
