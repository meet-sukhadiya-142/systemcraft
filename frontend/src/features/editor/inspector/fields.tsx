import { Switch } from 'radix-ui';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { cn } from '@/shared/ui';

export interface NumberRules {
  min?: number;
  max?: number;
  integer?: boolean;
  /** Exclusive lower bound (payload must be > 0). */
  above?: number;
}

/** Checks a typed number; returns the problem in words, or null. */
export function numberProblem(text: string, rules: NumberRules): string | null {
  if (text.trim() === '') return 'Enter a number';
  const value = Number(text);
  if (!Number.isFinite(value)) return 'Enter a number';
  if (rules.integer && !Number.isInteger(value)) return 'Enter a whole number';
  if (rules.above !== undefined && !(value > rules.above))
    return `Must be greater than ${rules.above}`;
  if (rules.min !== undefined && value < rules.min) return `Must be at least ${rules.min}`;
  if (rules.max !== undefined && value > rules.max) return `Must be at most ${rules.max}`;
  return null;
}

/**
 * A number input that commits on Enter or blur. An invalid value stays visible with its error and is
 * never committed, so the person can correct it instead of losing it.
 */
export function NumberInput({
  value,
  onCommit,
  rules = {},
  unit,
  label,
  placeholder,
  className,
  inputClassName,
  scale = 1,
  id: idProp,
  describedBy,
  floatError = false,
}: {
  value: number | undefined;
  onCommit: (value: number) => void;
  rules?: NumberRules;
  unit?: string;
  label: string;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  /** Display multiplier (read share 0.8 is shown as 80). */
  scale?: number;
  id?: string;
  describedBy?: string;
  /** Show the error as a callout under the input instead of in the flow, for dense toolbars. */
  floatError?: boolean;
}) {
  const shown = value === undefined ? '' : String(round(value * scale));
  const [text, setText] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  const autoId = useId();
  const id = idProp ?? autoId;
  const errorId = `${id}-error`;

  useEffect(() => {
    setText(shown);
    setError(null);
  }, [shown]);

  const commit = () => {
    if (text === shown) {
      setError(null);
      return;
    }
    const scaledRules: NumberRules = {
      ...rules,
      min: rules.min === undefined ? undefined : rules.min * scale,
      max: rules.max === undefined ? undefined : rules.max * scale,
      above: rules.above === undefined ? undefined : rules.above * scale,
    };
    const problem = numberProblem(text, scaledRules);
    setError(problem);
    if (!problem) onCommit(round(Number(text) / scale));
  };

  return (
    <div className={cn('flex flex-col gap-1', floatError && 'relative', className)}>
      <div
        className={cn(
          'flex h-8 items-center rounded-lg border bg-tile transition-colors',
          error
            ? 'border-critical focus-within:ring-2 focus-within:ring-critical/25'
            : 'border-line hover:border-line-strong focus-within:border-accent',
        )}
      >
        <input
          id={id}
          inputMode="decimal"
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={cn(error && errorId, describedBy) || undefined}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
            if (e.key === 'Escape') {
              setText(shown);
              setError(null);
            }
          }}
          className={cn(
            'h-full w-full min-w-0 bg-transparent px-2.5 font-mono text-[13px] text-text tabular-nums outline-none placeholder:text-subtle',
            inputClassName,
          )}
        />
        {unit && <span className="pr-2.5 text-xs whitespace-nowrap text-subtle">{unit}</span>}
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className={cn(
            'text-[11px] text-critical',
            floatError &&
              'absolute top-full left-0 z-30 mt-1 rounded-md border border-critical/40 bg-surface px-2 py-1 whitespace-nowrap shadow-panel',
          )}
        >
          {error}
        </p>
      )}
    </div>
  );
}

const round = (v: number) => Math.round(v * 1e9) / 1e9;

export function Field({
  label,
  hint,
  htmlFor,
  children,
  aside,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {hint && <p className="text-[11px] leading-4 text-subtle">{hint}</p>}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <Switch.Root
      id={id}
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      className="relative h-5 w-9 shrink-0 rounded-full border border-line bg-tile transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent data-[state=checked]:border-accent data-[state=checked]:bg-accent"
    >
      <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-muted shadow transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-accent-ink" />
    </Switch.Root>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean; hint?: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-lg border border-line bg-tile p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-7 flex-1 rounded-md px-2 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40',
            o.value === value
              ? 'bg-surface font-medium text-text shadow-sm'
              : 'text-muted hover:text-text',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
