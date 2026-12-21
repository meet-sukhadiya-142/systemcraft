import { useId, useState, type ReactNode } from 'react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';
import { Switch } from '../ui/switch';

// Form fields shared by the schema-generated node form and the edge panel. Text-like fields keep the typed text locally
// and commit on blur or Enter, so typing in a field is one undo step per committed value (E2-D1-02).

function FieldShell({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {children}
      {hint === undefined ? null : <p className="text-[11px] text-muted-foreground">{hint}</p>}
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export type NumberFieldProps = {
  label: string;
  value: number | undefined;
  placeholder?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
  step?: number | 'any' | undefined;
  unit?: string | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
  onCommit: (value: number | undefined) => void;
};

function NumberInput({
  label,
  value,
  placeholder,
  min,
  max,
  step,
  unit,
  hint,
  error,
  disabled,
  onCommit,
}: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const commit = () => {
    const trimmed = text.trim();
    const next = trimmed === '' ? undefined : Number(trimmed);
    if (next !== undefined && !Number.isFinite(next)) {
      setText(value === undefined ? '' : String(value));
      return;
    }
    if (next !== value) {
      onCommit(next);
    }
  };
  return (
    <FieldShell
      id={id}
      label={unit === undefined ? label : `${label} (${unit})`}
      hint={hint}
      error={error}
    >
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step ?? 'any'}
        disabled={disabled}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
      />
    </FieldShell>
  );
}

/** Remounts when the stored value changes (undo, redo, another field), so the text always shows the doc. */
export function NumberField(props: NumberFieldProps) {
  return <NumberInput key={String(props.value)} {...props} />;
}

export type TextFieldProps = {
  label: string;
  value: string | undefined;
  placeholder?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
  /** Returns an error to keep the field open, or null when the value was accepted. */
  onCommit: (value: string) => string | null;
};

function TextInput({ label, value, placeholder, error, disabled, onCommit }: TextFieldProps) {
  const id = useId();
  const [text, setText] = useState(value ?? '');
  const [rejected, setRejected] = useState<string | null>(null);
  const commit = () => {
    if (text === (value ?? '')) {
      setRejected(null);
      return;
    }
    setRejected(onCommit(text));
  };
  const shown = rejected ?? error;
  return (
    <FieldShell id={id} label={label} error={shown ?? undefined}>
      <Input
        id={id}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={shown !== undefined && shown !== null}
        aria-describedby={shown === undefined || shown === null ? undefined : `${id}-error`}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
      />
    </FieldShell>
  );
}

export function TextField(props: TextFieldProps) {
  return <TextInput key={props.value ?? ''} {...props} />;
}

export function SelectField({
  label,
  value,
  options,
  emptyLabel,
  error,
  hint,
  disabled,
  onCommit,
}: {
  label: string;
  value: string | undefined;
  options: readonly { value: string; label: string }[];
  /** Offered when no value is set, e.g. "Default (invalidate)". */
  emptyLabel?: string | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  disabled?: boolean | undefined;
  onCommit: (value: string | undefined) => void;
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <NativeSelect
        id={id}
        value={value ?? ''}
        disabled={disabled}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => onCommit(event.target.value === '' ? undefined : event.target.value)}
      >
        {emptyLabel === undefined ? null : <option value="">{emptyLabel}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </FieldShell>
  );
}

export function SwitchField({
  label,
  checked,
  error,
  disabled,
  onCommit,
}: {
  label: string;
  checked: boolean;
  error?: string | undefined;
  disabled?: boolean | undefined;
  onCommit: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          aria-invalid={error !== undefined}
          onCheckedChange={(next) => onCommit(next)}
        />
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
      </div>
      {error === undefined ? null : <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

const ACRONYMS: Record<string, string> = {
  cpu: 'CPU',
  gsi: 'GSI',
  dlq: 'DLQ',
  ipv4: 'IPv4',
  rps: 'RPS',
  ttl: 'TTL',
  az: 'AZ',
};

/** "cpuMsPerRequest" → "CPU ms per request". */
export function humanise(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter((word) => word !== '')
    .map((word) => ACRONYMS[word.toLowerCase()] ?? word.toLowerCase());
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const UNITS: [RegExp, string][] = [
  [/Ms$/, 'ms'],
  [/Sec$/, 's'],
  [/GB$/, 'GB'],
  [/KB$/, 'KB'],
  [/MB$/, 'MB'],
  [/Rps$/, 'requests/s'],
];

/** "storageGB" → { label: "Storage", unit: "GB" }; keys without a unit suffix keep their whole name. */
export function fieldLabel(key: string): { label: string; unit: string | undefined } {
  const match = UNITS.find(([pattern]) => pattern.test(key));
  if (match === undefined) {
    return { label: humanise(key), unit: undefined };
  }
  const base = key.replace(match[0], '');
  return { label: humanise(base === '' ? key : base), unit: match[1] };
}
