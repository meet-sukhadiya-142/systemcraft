import { useReactFlow } from '@xyflow/react';
import { useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { freeSpot, rightOf } from '../canvas/placement';
import { NODE_HEIGHT, NODE_WIDTH } from '../canvas/types';
import { fitAll, viewport } from '../canvas/viewport';
import { addVariant } from '../model/actions';
import type { CatalogVariant } from '../model/catalog';
import { useCatalogIndex } from '../model/context';

/** Places a variant beside the selected component or in the middle of the view (palette and ⌘K). */
export function usePlaceVariant() {
  const index = useCatalogIndex();
  const flow = useReactFlow();
  const placed = useRef(0);

  return useCallback(
    (variant: CatalogVariant) => {
      const rect = document.querySelector('.react-flow')?.getBoundingClientRect();
      const nodes = flow.getNodes();
      const box = (n: (typeof nodes)[number]) => ({
        ...n.position,
        width: n.measured?.width ?? NODE_WIDTH,
        height: n.measured?.height ?? NODE_HEIGHT,
      });
      const occupied = nodes.map(box);
      // Continue the flow from a single selected component (the one just added); otherwise use the view.
      const selected = nodes.filter((n) => n.selected);
      const center =
        selected.length === 1
          ? rightOf(box(selected[0]!))
          : rect
            ? flow.screenToFlowPosition({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
              })
            : { x: 0, y: 0 };
      const at = freeSpot(center, occupied, placed.current);
      placed.current += 1;
      const id = addVariant(index, variant.id, at);
      if (!id) return;
      toast.success(`Added ${variant.label}`, { duration: 1500 });
      if (!rect) return;
      const inView = () => {
        const topLeft = flow.screenToFlowPosition({ x: rect.left, y: rect.top });
        const bottomRight = flow.screenToFlowPosition({ x: rect.right, y: rect.bottom });
        return (
          at.x >= topLeft.x &&
          at.y >= topLeft.y &&
          at.x + NODE_WIDTH <= bottomRight.x &&
          at.y + NODE_HEIGHT <= bottomRight.y
        );
      };
      const reveal = () => {
        if (!inView()) {
          viewport.fitted = false;
          void flow.setCenter(at.x + NODE_WIDTH / 2, at.y + NODE_HEIGHT / 2, {
            zoom: flow.getZoom(),
            duration: 200,
          });
        }
      };
      if (inView()) return;
      // A view that still shows the whole design keeps doing so; the newest node is always revealed.
      if (viewport.fitted) {
        requestAnimationFrame(() => void fitAll(flow.fitView, 200).then(reveal));
      } else {
        reveal();
      }
    },
    [index, flow],
  );
}
