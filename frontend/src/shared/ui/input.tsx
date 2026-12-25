import { Check, ChevronDown } from 'lucide-react';
import { Select as S } from 'radix-ui';
import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from './cn';

const field =
  'w-full rounded-lg border bg-page/60 px-3 text-sm text-text placeholder:text-subtle transition-colors duration-150 outline-none focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-50';

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(({ className, invalid, ...props }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(
      field,
      'h-9',
      invalid ? 'border-danger focus:border-danger focus:ring-danger/25' : 'border-line',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export type SelectOption<V extends string = string> = {
  value: V;
  label: string;
  /** Muted text after the label, shown in the list and on the trigger (for example "2 vCPU · 4 GB"). */
  hint?: string;
  /** A second line in the list only, explaining the choice. */
  description?: string;
  /** Greyed out and not selectable. */
  disabled?: boolean;
};

type SelectProps<V extends string> = {
  value: V | undefined;
  onValueChange: (value: V) => void;
  options: readonly SelectOption<V>[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  'aria-label'?: string;
};

export function Select<V extends string>({
  value,
  onValueChange,
  options,
  placeholder = 'Choose…',
  id,
  disabled,
  size = 'md',
  className,
  'aria-label': ariaLabel,
}: SelectProps<V>) {
  const selected = options.find((o) => o.value === value);
  return (
    <S.Root
      value={selected ? selected.value : ''}
      onValueChange={(v) => onValueChange(v as V)}
      disabled={disabled}
    >
      <S.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          field,
          'group flex cursor-pointer items-center justify-between gap-2 border-line text-left hover:border-line-strong',
          'data-[state=open]:border-accent data-[state=open]:ring-2 data-[state=open]:ring-accent/25',
          'disabled:cursor-not-allowed',
          size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9',
          className,
        )}
      >
        <span className={cn('min-w-0 truncate', !selected && 'text-subtle')}>
          <S.Value placeholder={placeholder}>
            {selected && (
              <>
                {selected.label}
                {selected.hint && <span className="text-muted"> · {selected.hint}</span>}
              </>
            )}
          </S.Value>
        </span>
        <S.Icon asChild>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-muted transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={6}
          collisionPadding={8}
          className="z-[60] max-h-[min(320px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] max-w-[min(max(var(--radix-select-trigger-width),24rem),calc(100vw-16px))] overflow-hidden rounded-xl border border-line bg-surface shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
        >
          <S.Viewport className="p-1.5">
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className={cn(
                  'relative flex cursor-pointer items-start gap-3 rounded-md py-1.5 pr-2 pl-7 text-sm text-text outline-none select-none',
                  'data-[highlighted]:bg-tile-hover data-[state=checked]:text-accent',
                  'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60',
                )}
              >
                <S.ItemIndicator className="absolute top-[9px] left-2 flex">
                  <Check className="h-3.5 w-3.5" aria-hidden />
                </S.ItemIndicator>
                <span className="flex min-w-0 flex-1 flex-col">
                  <S.ItemText>{o.label}</S.ItemText>
                  {o.description && <span className="text-xs text-muted">{o.description}</span>}
                </span>
                {o.hint && (
                  <span className="mt-0.5 min-w-8 shrink-0 text-right text-[11px] text-subtle tabular-nums">
                    {o.hint}
                  </span>
                )}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
