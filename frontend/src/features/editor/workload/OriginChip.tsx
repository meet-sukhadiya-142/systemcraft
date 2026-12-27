import type { InputOrigin } from '@systemcraft/domain';
import { Check } from 'lucide-react';
import { Button, Popover, Tooltip, cn } from '@/shared/ui';
import { useEditor } from '../model/store';

const ORIGIN: Partial<Record<InputOrigin, { label: string; hint: string; className: string }>> = {
  sample: {
    label: 'Sample',
    hint: 'From the sample design. Edit it to make it yours.',
    className: 'border-info/40 text-info',
  },
  profile_default: {
    label: 'Default',
    hint: 'A profile default, not a stated requirement.',
    className: 'border-line-strong text-muted',
  },
  assumed: {
    label: 'Assumed',
    hint: 'Assumed to complete the brief. Confirm or change it.',
    className: 'border-warning/50 text-warning',
  },
  user: {
    label: 'Your value',
    hint: 'You entered or confirmed this value.',
    className: 'border-healthy/40 text-healthy',
  },
  draft: {
    label: 'Draft',
    hint: 'Drafted from the requirement text. Review before relying on it.',
    className: 'border-elastic/50 text-elastic',
  },
};

/** Where a value came from; more than one pointer when one field on screen sets several inputs. */
export function OriginChip({ pointer }: { pointer: string | readonly string[] }) {
  const pointers = typeof pointer === 'string' ? [pointer] : pointer;
  const origin = useEditor((s) => s.inputOrigins[pointers[0] ?? '']);
  const setDocField = useEditor((s) => s.setDocField);
  const meta = origin ? ORIGIN[origin] : undefined;
  if (!meta) return null;
  if (origin === 'user') {
    return (
      <Tooltip content={meta.hint}>
        <span
          tabIndex={0}
          className={cn(
            'rounded-full border px-1.5 text-[10px] leading-4 font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent',
            meta.className,
          )}
        >
          {meta.label}
        </span>
      </Tooltip>
    );
  }
  return (
    <Popover
      align="start"
      className="w-64 p-3"
      trigger={
        <button
          type="button"
          aria-label={`${meta.label} value. Explain or confirm it`}
          className={cn(
            'rounded-full border px-1.5 text-[10px] leading-4 font-medium transition-colors outline-none hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent',
            meta.className,
          )}
        >
          {meta.label}
        </button>
      }
    >
      <p className="text-xs font-semibold">{meta.label} value</p>
      <p className="mt-1 text-xs text-muted">{meta.hint}</p>
      <Button
        size="sm"
        className="mt-3 w-full"
        // Only the origin changes; the number, and so the engine result, stays the same.
        onClick={() =>
          setDocField(() => undefined, Object.fromEntries(pointers.map((p) => [p, 'user'])))
        }
      >
        <Check className="h-3.5 w-3.5" />
        Use as my value
      </Button>
    </Popover>
  );
}
