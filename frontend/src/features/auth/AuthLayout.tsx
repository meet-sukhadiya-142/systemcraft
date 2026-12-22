import { Activity, Eye, EyeOff, Gauge, Users } from 'lucide-react';
import { forwardRef, type InputHTMLAttributes, type ReactNode, useState } from 'react';
import { Input, Logo, ThemeToggle, cn } from '@/shared/ui';

const highlights = [
  {
    icon: Gauge,
    title: 'See it computed',
    body: 'Health, latency and monthly cost update as you draw, from real AWS prices.',
  },
  {
    icon: Activity,
    title: 'Know where it breaks',
    body: 'A verdict against your budget and latency target, with the first bottleneck named.',
  },
  {
    icon: Users,
    title: 'Design together',
    body: 'Share a project with teammates as editors or viewers.',
  },
];

/** The frame shared by sign-in and sign-up: the form card, plus a short product story on wide screens. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="relative flex min-h-full overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 [background-image:radial-gradient(var(--grid)_1px,transparent_1px)] [background-size:22px_22px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
      />
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between border-r border-line bg-surface/40 p-10 lg:flex">
        <Logo />
        <div>
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">
            Design it.
            <br />
            <span className="text-accent">See it computed.</span>
          </h2>
          <ul className="mt-8 space-y-5">
            {highlights.map(({ icon: Icon, title: heading, body }) => (
              <li key={heading} className="flex gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-tile text-accent">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{heading}</span>
                  <span className="mt-0.5 block text-sm text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-subtle">Architecture decisions you can trust</p>
      </aside>

      <main className="relative flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px] motion-safe:animate-[fade-up_240ms_ease-out]">
          <div className="mb-6 flex justify-center lg:hidden">
            <Logo />
          </div>
          <div className="rounded-2xl border border-line bg-surface/90 p-6 shadow-panel backdrop-blur sm:p-7">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1 text-sm text-muted">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
          <p className="mt-5 text-center text-sm text-muted">{footer}</p>
        </div>
      </main>
    </div>
  );
}

/** A labelled field with its error (or hint) underneath, linked for screen readers. */
export function Field({
  id,
  label,
  error,
  hint,
  aside,
  children,
}: {
  id: string;
  label: string;
  error?: ReactNode;
  hint?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-muted">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <div id={`${id}-hint`} className="mt-1.5 text-xs text-subtle">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export const describedBy = (id: string, error?: string, hint?: boolean) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

/** A password box with a show/hide toggle; the toggle sits in the layout, never over the text. */
export const PasswordInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { invalid?: boolean }
>(({ className, invalid, ...props }, ref) => {
  const [visible, setVisible] = useState(false);
  return (
    <div
      className={cn(
        'flex h-10 items-center rounded-lg border bg-page/60 transition-colors duration-150 focus-within:ring-2',
        invalid
          ? 'border-danger focus-within:border-danger focus-within:ring-danger/25'
          : 'border-line focus-within:border-accent focus-within:ring-accent/25',
        className,
      )}
    >
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        invalid={invalid}
        className="h-full min-w-0 flex-1 border-0 bg-transparent focus:ring-0"
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-tile-hover hover:text-text"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});
PasswordInput.displayName = 'PasswordInput';
