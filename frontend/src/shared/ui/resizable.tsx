import { Group, Panel, Separator } from 'react-resizable-panels';
import type { ComponentProps } from 'react';
import { cn } from './cn';

// The shadcn Resizable primitive (react-resizable-panels 4), styled with this app's tokens.
// Numbers are pixels and strings are percentages, as in react-resizable-panels.

export function ResizablePanelGroup({ className, ...props }: ComponentProps<typeof Group>) {
  return (
    <Group
      className={cn(
        'flex h-full w-full',
        props.orientation === 'vertical' && 'flex-col',
        className,
      )}
      {...props}
    />
  );
}

export function ResizablePanel({ className, ...props }: ComponentProps<typeof Panel>) {
  return <Panel className={cn('min-h-0 min-w-0', className)} {...props} />;
}

/**
 * The drag handle between two panels: a 1 px line with a wider invisible hit area. Keyboard users
 * focus it with Tab and resize with the arrow keys (react-resizable-panels' separator role).
 */
export function ResizableHandle({ className, ...props }: ComponentProps<typeof Separator>) {
  return (
    <Separator
      className={cn(
        'relative shrink-0 bg-line outline-none transition-colors',
        'hover:bg-accent focus-visible:bg-accent data-[separator=active]:bg-accent',
        // The visible line stays 1 px; the ::after area makes it easy to grab.
        'aria-[orientation=vertical]:w-px aria-[orientation=vertical]:after:absolute aria-[orientation=vertical]:after:inset-y-0 aria-[orientation=vertical]:after:-left-1 aria-[orientation=vertical]:after:w-2',
        'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:after:absolute aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:-top-1 aria-[orientation=horizontal]:after:h-2',
        className,
      )}
      {...props}
    />
  );
}
