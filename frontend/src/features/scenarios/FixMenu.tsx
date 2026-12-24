import type { NodeSpec } from '@systemcraft/domain';
import { ArrowLeftRight, Scaling, Wrench } from 'lucide-react';
import { DropdownMenu as M } from 'radix-ui';
import { MenuItem } from '@/shared/ui';
import { canScale, canSwap, openScaling, openSwap } from './options';

/** What can be done about a busy component. */
export function FixMenu({ node }: { node: NodeSpec }) {
  if (!canScale(node) && !canSwap(node)) return null;
  return (
    <M.Root>
      <M.Trigger
        aria-label={`Fix ${node.label}`}
        className="flex items-center gap-1 rounded text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Wrench className="size-3" aria-hidden /> Fix…
      </M.Trigger>
      <M.Portal>
        <M.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-44 rounded-xl border border-line bg-surface p-1.5 shadow-panel"
        >
          {canScale(node) && (
            <MenuItem icon={<Scaling />} onSelect={() => openScaling(node.id)}>
              Scale…
            </MenuItem>
          )}
          {canSwap(node) && (
            <MenuItem icon={<ArrowLeftRight />} onSelect={() => openSwap({ nodeId: node.id })}>
              Swap…
            </MenuItem>
          )}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
