import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useState } from 'react';
import { cn } from './cn';

// A right-hand side sheet whose width the user drags from its left edge (or sets with the arrow
// keys on the focused handle). The width is remembered per sheet in localStorage; on a phone the
// sheet stays full width and the handle is hidden.

const STEP_PX = 24;

const clampWidth = (px: number, min: number, max: number) =>
  Math.round(Math.min(Math.max(px, min), Math.max(min, Math.min(max, window.innerWidth - 48))));

function readWidth(key: string, fallback: number): number {
  try {
    const stored = Number(window.localStorage.getItem(key));
    return Number.isFinite(stored) && stored > 0 ? stored : fallback;
  } catch {
    return fallback;
  }
}

export interface SheetWidth {
  width: number;
  handleProps: {
    role: 'separator';
    'aria-orientation': 'vertical';
    'aria-label': string;
    'aria-valuemin': number;
    'aria-valuemax': number;
    'aria-valuenow': number;
    tabIndex: 0;
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
    onDoubleClick: () => void;
  };
}

export function useSheetWidth(
  storageKey: string,
  { initial = 440, min = 360, max = 960, label = 'Resize panel' } = {},
): SheetWidth {
  // The width the user chose; what is shown is that width fitted to the current window, so a sheet
  // narrowed by a small window grows back when the window does.
  const [preferred, setPreferred] = useState(() => readWidth(storageKey, initial));
  const [, setWindowWidth] = useState(() => window.innerWidth);
  const width = clampWidth(preferred, min, max);

  const commit = useCallback(
    (px: number) => {
      const next = clampWidth(px, min, max);
      setPreferred(next);
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        // Private windows may refuse storage; the width still applies for this page.
      }
    },
    [storageKey, min, max],
  );

  // Re-fit on window resize; the preferred width itself is kept.
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = width;
    const move = (e: globalThis.PointerEvent) => commit(startWidth + (startX - e.clientX));
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      document.body.style.removeProperty('cursor');
    };
    document.body.style.cursor = 'col-resize';
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowLeft: STEP_PX, ArrowRight: -STEP_PX }[event.key];
    if (delta !== undefined) commit(width + delta);
    else if (event.key === 'Home') commit(min);
    else if (event.key === 'End') commit(max);
    else return;
    event.preventDefault();
  };

  return {
    width,
    handleProps: {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': label,
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': width,
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
      onDoubleClick: () => commit(initial),
    },
  };
}

/** The drag handle on a sheet's left edge: a 1 px line on hover or focus, with a wider grab area. */
export function SheetResizeHandle({
  className,
  ...props
}: SheetWidth['handleProps'] & { className?: string }) {
  return (
    <div
      {...props}
      title="Drag to resize · double-click to reset"
      className={cn(
        'absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none outline-none sm:block',
        'after:absolute after:inset-y-0 after:left-1 after:w-px after:bg-transparent after:transition-colors',
        'hover:after:bg-accent focus-visible:after:w-0.5 focus-visible:after:bg-accent',
        className,
      )}
    />
  );
}
