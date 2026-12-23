import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/ui';
import { HEALTH, HEALTH_BANDS } from '../health';

function PathSwatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <svg viewBox="0 0 16 6" className="h-1.5 w-4" aria-hidden>
        <line x1="0" y1="3" x2="16" y2="3" stroke={colour} strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="text-text">{label}</span>
    </span>
  );
}

/** The canvas legend (RES-FR-08): every band as colour, icon and text, plus the path overlays. */
export function CanvasLegend({
  critical,
  miss,
  stale,
  defaultOpen = true,
}: {
  critical: boolean;
  miss: boolean;
  stale: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      role="group"
      aria-label="Legend"
      className="flex max-w-[min(60vw,560px)] items-start gap-1.5 rounded-xl border border-line bg-surface/95 px-2 py-1.5 text-[10px] text-muted shadow-panel backdrop-blur"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? 'Hide the legend' : 'Show the legend'}
        onClick={() => setOpen(!open)}
        className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 font-medium text-text outline-none hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent"
      >
        Legend
        {open ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
      </button>
      {open && (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {HEALTH_BANDS.map(({ health, range }) => {
            const { icon: Icon, label, color } = HEALTH[health];
            return (
              <li key={health} className="inline-flex items-center gap-1">
                <span style={{ color }} className="inline-flex">
                  <Icon className="size-3" />
                </span>
                <span className="text-text">{label}</span>
                <span>{range}</span>
              </li>
            );
          })}
          {critical && (
            <li>
              <PathSwatch colour="var(--warning)" label="Critical path" />
            </li>
          )}
          {miss && (
            <li>
              <PathSwatch colour="var(--info)" label="Cache-miss path" />
            </li>
          )}
          {stale && (
            <li className={cn('font-medium text-warning')}>
              Stale: the numbers are from an earlier edit; fix the issues to recompute
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
