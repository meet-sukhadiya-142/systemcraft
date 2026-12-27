import { REQUIREMENT_MAX, codePointLength } from '@systemcraft/domain';
import { useId } from 'react';
import { cn } from '@/shared/ui';

/** A text box with the contract's 2,000-character counter (`E_TEXT_LIMIT`), checked before anything is sent. */
export function RequirementBox({
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  rows = 5,
  disabled = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** ⌘/Ctrl + Enter. */
  onSubmit?: () => void;
  placeholder: string;
  rows?: number;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const length = codePointLength(value);
  const over = length > REQUIREMENT_MAX;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-muted">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-invalid={over || undefined}
        aria-describedby={`${id}-count`}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          onSubmit?.();
        }}
        className={cn(
          'w-full resize-y rounded-lg border bg-page/60 px-3 py-2 text-[13px] leading-5 text-text outline-none placeholder:text-subtle focus:ring-2 disabled:opacity-60',
          over
            ? 'border-critical focus:ring-critical/25'
            : 'border-line focus:border-accent focus:ring-accent/25',
        )}
      />
      <p
        id={`${id}-count`}
        role={over ? 'alert' : undefined}
        className={cn('mt-0.5 text-right text-[11px]', over ? 'text-critical' : 'text-subtle')}
      >
        {length.toLocaleString('en-US')}/{REQUIREMENT_MAX.toLocaleString('en-US')}
        {over && ' · shorten the text to continue'}
      </p>
    </div>
  );
}

/** Ready to send: some text, within the limit. */
export const sendable = (text: string): boolean =>
  text.trim() !== '' && codePointLength(text) <= REQUIREMENT_MAX;
