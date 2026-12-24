import { X } from 'lucide-react';
import { Dialog as D, Popover as P, Tooltip as T } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <T.Provider delayDuration={300} skipDelayDuration={100}>
    {children}
  </T.Provider>
);

export function Tooltip({
  content,
  children,
  side = 'top',
}: {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  if (!content) return <>{children}</>;
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-50 max-w-xs rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-text shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  dismissable = true,
  closeOnOutsideClick = dismissable,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  dismissable?: boolean;
  /** Off for a dialog that opens another panel over itself, such as the run inspector. */
  closeOnOutsideClick?: boolean;
}) {
  return (
    <D.Root
      open={open}
      onOpenChange={(next) => (dismissable || next ? onOpenChange(next) : undefined)}
    >
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
        <D.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onEscapeKeyDown={(event) => (dismissable ? undefined : event.preventDefault())}
          onPointerDownOutside={(event) =>
            closeOnOutsideClick ? undefined : event.preventDefault()
          }
          className={cn(
            'fixed top-1/2 left-1/2 z-50 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-5 shadow-panel',
            className,
          )}
        >
          <div className="mb-3 flex items-start justify-between gap-4">
            <div>
              <D.Title className="text-base font-semibold text-text">{title}</D.Title>
              {description && (
                <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>
              )}
            </div>
            {dismissable && (
              <D.Close
                aria-label="Close"
                className="rounded-md p-1 text-muted hover:bg-tile-hover hover:text-text"
              >
                <X className="h-4 w-4" />
              </D.Close>
            )}
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** A panel that slides in from the right edge; the page stays visible beside it. */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className="fixed inset-y-0 right-0 z-50 flex w-[min(100vw,400px)] flex-col border-l border-line bg-surface shadow-panel motion-safe:animate-[slide-in_180ms_ease-out]"
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <D.Title className="text-base font-semibold text-text">{title}</D.Title>
              {description && (
                <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>
              )}
            </div>
            <D.Close
              aria-label="Close"
              className="rounded-md p-1 text-muted hover:bg-tile-hover hover:text-text"
            >
              <X className="h-4 w-4" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Popover({
  trigger,
  children,
  align = 'end',
  className,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          align={align}
          sideOffset={8}
          collisionPadding={8}
          className={cn(
            'z-50 rounded-xl border border-line bg-surface p-4 shadow-panel',
            className,
          )}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
