import type { TourId } from '@systemcraft/domain';
import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMe, useUpdateTour } from '@/shared/api/queries';
import { Button, cn } from '@/shared/ui';
import { type Rect, type TourStep, nextAvailable, placeCard } from './logic';

const PAD = 6;
const CARD_WIDTH = 352;

/** The first visible anchor: some controls render once per breakpoint and hide the other copy. */
const find = (target: string) => {
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)) {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return { element, box };
  }
  return null;
};

/** Scroll containers the tour moved, with their position before the tour, so the end can put them back. */
type ScrollMemory = Map<HTMLElement, number>;

const rememberScroll = (memory: ScrollMemory, element: HTMLElement) => {
  for (let el = element.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /(auto|scroll)/.test(getComputedStyle(el).overflowY))
      if (!memory.has(el)) memory.set(el, el.scrollTop);
  }
};

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height);

const OPEN_LAYER_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"]';

/**
 * The welcome tour for one page. It starts by itself while the account's tour state is `not_started`
 * and `ready` is true, and saves `completed` or `dismissed` when it ends. Steps whose element is not on
 * screen (a hidden panel, a narrow layout) are skipped.
 */
export function Tour({ id, steps, ready }: { id: TourId; steps: TourStep[]; ready: boolean }) {
  const { data: me } = useMe();
  const update = useUpdateTour();
  const status = me?.onboarding.tours[id];
  const [index, setIndex] = useState<number | null>(null);
  const scrolled = useRef<ScrollMemory>(new Map());

  useEffect(() => {
    if (!ready || status !== 'not_started' || index !== null) return;
    // Let the page settle (panels mount, fonts load) before measuring the first target, and wait while
    // the user already has a dialog or menu open so the tour never covers it.
    const timer = setInterval(() => {
      if (document.querySelector(OPEN_LAYER_SELECTOR)) return;
      clearInterval(timer);
      setIndex(nextAvailable(steps, 0, 1, (t) => !!find(t)));
    }, 350);
    return () => clearInterval(timer);
  }, [ready, status, index, steps]);

  const end = useCallback(
    (outcome: 'completed' | 'dismissed') => {
      setIndex(null);
      for (const [element, top] of scrolled.current) element.scrollTo({ top, behavior: 'smooth' });
      scrolled.current.clear();
      update.mutate({ tour: id, status: outcome });
    },
    [id, update],
  );
  const go = useCallback(
    (from: number, direction: 1 | -1) => {
      const next = nextAvailable(steps, from, direction, (t) => !!find(t));
      if (next === null) {
        if (direction === 1) end('completed');
        return;
      }
      setIndex(next);
    },
    [steps, end],
  );

  if (index === null || !steps[index]) return null;
  return (
    <TourStepView
      step={steps[index]}
      scrolled={scrolled.current}
      position={steps.slice(0, index + 1).length}
      total={steps.length}
      isFirst={nextAvailable(steps, index - 1, -1, (t) => !!find(t)) === null}
      isLast={nextAvailable(steps, index + 1, 1, (t) => !!find(t)) === null}
      onBack={() => go(index - 1, -1)}
      onNext={() => go(index + 1, 1)}
      onSkip={() => end('dismissed')}
    />
  );
}

function TourStepView({
  step,
  scrolled,
  position,
  total,
  isFirst,
  isLast,
  onBack,
  onNext,
  onSkip,
}: {
  step: TourStep;
  scrolled: ScrollMemory;
  position: number;
  total: number;
  isFirst: boolean;
  isLast: boolean;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardHeight, setCardHeight] = useState(180);
  const [viewport, setViewport] = useState({ width: innerWidth, height: innerHeight });

  // Bring the target into view once per step, then follow it while it moves or resizes.
  useLayoutEffect(() => {
    const target = step.target ? find(step.target)?.element : undefined;
    if (target) {
      rememberScroll(scrolled, target);
      target.scrollIntoView({ block: 'nearest' });
    }
    let frame = 0;
    const measure = () => {
      const found = step.target ? find(step.target) : null;
      const box = found
        ? {
            top: found.box.top - PAD,
            left: found.box.left - PAD,
            width: found.box.width + PAD * 2,
            height: found.box.height + PAD * 2,
          }
        : null;
      setRect((prev) => (sameRect(prev, box) ? prev : box));
      setViewport((prev) =>
        prev.width === innerWidth && prev.height === innerHeight
          ? prev
          : { width: innerWidth, height: innerHeight },
      );
      if (card.current) {
        const height = card.current.offsetHeight;
        setCardHeight((prev) => (prev === height ? prev : height));
      }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [step, scrolled]);

  useEffect(() => next.current?.focus({ preventScroll: true }), [step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSkip();
      else if (event.key === 'ArrowRight') onNext();
      else if (event.key === 'ArrowLeft' && !isFirst) onBack();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack, onNext, onSkip, isFirst]);

  const width = Math.min(CARD_WIDTH, viewport.width - 24);
  const place = placeCard(rect, { width, height: cardHeight }, viewport);

  return createPortal(
    <div className="fixed inset-0 z-[60]" data-testid="tour">
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-xl ring-2 ring-accent/80 motion-safe:transition-all motion-safe:duration-200"
          style={{ ...rect, boxShadow: '0 0 0 9999px rgb(9 9 11 / 0.7)' }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-[rgb(9_9_11/0.7)]" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        className={cn(
          'fixed rounded-2xl border border-line bg-surface p-4 shadow-panel motion-safe:transition-[top,left] motion-safe:duration-200',
          'motion-safe:animate-[pop_160ms_ease-out]',
        )}
        style={{ top: place.top, left: place.left, width }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="tour-title" className="text-[15px] font-semibold text-text">
            {step.title}
          </h2>
          <button
            type="button"
            aria-label="Close the tour"
            onClick={onSkip}
            className="-mt-1 -mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-tile-hover hover:text-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-muted">
          {step.body}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-3">
          <div
            role="img"
            className="flex shrink-0 items-center gap-1"
            aria-label={`Step ${position} of ${total}`}
          >
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  i + 1 === position ? 'w-4 bg-accent' : 'w-1.5 bg-line-strong',
                )}
              />
            ))}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {isFirst ? (
              <Button variant="ghost" size="sm" onClick={onSkip}>
                Skip tour
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={onBack}>
                Back
              </Button>
            )}
            <Button ref={next} variant="primary" size="sm" onClick={onNext}>
              {isLast ? 'Done' : isFirst ? 'Show me around' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
