import type { ReactNode } from 'react';
import { cn } from '@/shared/ui';
import { explainPreviewNumber, explainRunNumber } from './store';

// Every number links to its derivation (RES-NFR-03): these open the run inspector on a JSON Pointer.

const open = (pointer: string, runId?: string, vsRunId?: string) =>
  runId ? explainRunNumber(runId, pointer, vsRunId) : explainPreviewNumber(pointer);

/** A number in a panel; without `runId` it is a number of the live preview. */
export function ExplainNumber({
  pointer,
  runId,
  label,
  children,
  className,
}: {
  pointer: string;
  runId?: string;
  /** What the number is, for screen readers ("End-to-end latency"). */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => open(pointer, runId)}
      aria-label={`${label}. Explain this number`}
      title="Explain this number"
      className={cn(
        'rounded-sm font-mono tabular-nums underline decoration-line-strong decoration-dotted underline-offset-2 outline-none hover:decoration-accent focus-visible:ring-2 focus-visible:ring-accent',
        className,
      )}
    >
      {children}
    </button>
  );
}

const chip =
  'inline-flex h-6 items-center gap-1 rounded-full border border-line bg-tile px-2 font-mono text-[11px] text-text tabular-nums outline-none hover:border-line-strong hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent';

/** A metric quoted elsewhere (an AI answer, a report): opens the pinned run's derivation. */
export function MetricChip({
  display,
  pointer,
  runId,
  label,
}: {
  display: string;
  pointer: string;
  runId?: string;
  label: string;
}) {
  return (
    <button
      type="button"
      className={chip}
      onClick={() => open(pointer, runId)}
      aria-label={`${label}: ${display}. Explain this number`}
    >
      {display}
    </button>
  );
}

/** A difference between two stored runs: opens both side by side (RES-FR-15). */
export function DeltaChip({
  display,
  pointer,
  runId,
  vsRunId,
  label,
}: {
  display: string;
  pointer: string;
  runId: string;
  vsRunId: string;
  label: string;
}) {
  return (
    <button
      type="button"
      className={chip}
      onClick={() => open(pointer, runId, vsRunId)}
      aria-label={`${label}: ${display}. Compare both runs`}
    >
      Δ {display}
    </button>
  );
}
