import { Loader2 } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export const Kbd = ({ children, className }: { children: ReactNode; className?: string }) => (
  <kbd
    className={cn(
      'inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-tile px-1 font-mono text-[10px] text-muted',
      className,
    )}
  >
    {children}
  </kbd>
);

export const Spinner = ({ className }: { className?: string }) => (
  <Loader2 aria-hidden className={cn('h-4 w-4 animate-spin', className)} />
);

type Tone = 'neutral' | 'accent' | 'info' | 'healthy' | 'warning' | 'critical' | 'idle' | 'elastic';
const tones: Record<Tone, string> = {
  neutral: 'bg-tile text-muted border-line',
  accent: 'bg-accent/12 text-accent border-accent/35',
  info: 'bg-info/12 text-info border-info/35',
  healthy: 'bg-healthy/12 text-healthy border-healthy/35',
  warning: 'bg-warning/12 text-warning border-warning/40',
  critical: 'bg-critical/12 text-critical border-critical/40',
  idle: 'bg-idle/12 text-idle border-idle/35',
  elastic: 'bg-elastic/12 text-elastic border-elastic/35',
};

export const Badge = ({
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap',
      tones[tone],
      className,
    )}
    {...props}
  />
);

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn('animate-pulse rounded-lg bg-tile', className)} />
);

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn('flex flex-col items-center justify-center gap-3 p-8 text-center', className)}
    >
      {icon && <div className="rounded-2xl border border-line bg-tile p-3 text-accent">{icon}</div>}
      <div className="text-[15px] font-semibold text-text">{title}</div>
      {children && <div className="max-w-md text-sm text-balance text-muted">{children}</div>}
      {action}
    </div>
  );
}
