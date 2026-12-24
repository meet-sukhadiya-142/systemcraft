import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Button, Input, Popover, cn } from '@/shared/ui';
import { loadLabel, MAX_MULTIPLIER, PRESET_MULTIPLIERS, type ScenarioLoad } from './load';
import { chooseLoad, type EditorPort, useScenarios } from './store';

const group = 'flex rounded-lg border border-line bg-tile p-0.5';
const chip = (active: boolean) =>
  cn(
    'h-6 rounded-md px-2 text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-accent',
    active ? 'bg-surface font-medium text-text shadow-sm' : 'text-muted hover:text-text',
  );

const MODES = [
  { mode: 'sustained', label: 'Sustained', hint: 'The higher traffic lasts all month' },
  { mode: 'burst', label: 'Burst', hint: 'One surge during an otherwise normal month' },
] as const;

/** One-click traffic surge (SCN-FR-13): the whole editor shows the design at the chosen load. */
export function ScenarioBar({ editor }: { editor: EditorPort }) {
  const load = useScenarios((s) => s.load);
  const choose = (next: ScenarioLoad) => void chooseLoad(next, editor);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-subtle">Traffic</span>
      <div role="radiogroup" aria-label="Traffic" className={group}>
        {PRESET_MULTIPLIERS.map((multiplier) => (
          <button
            key={multiplier}
            type="button"
            role="radio"
            aria-checked={load.multiplier === multiplier}
            onClick={() => choose({ ...load, multiplier })}
            className={chip(load.multiplier === multiplier)}
          >
            {multiplier}×
          </button>
        ))}
      </div>
      <CustomLoad key={loadLabel(load) + load.mode} load={load} onChoose={choose} />
      <div role="radiogroup" aria-label="Surge shape" className={group}>
        {MODES.map(({ mode, label, hint }) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={load.mode === mode}
            title={hint}
            onClick={() => choose({ ...load, mode })}
            className={chip(load.mode === mode)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function CustomLoad({
  load,
  onChoose,
}: {
  load: ScenarioLoad;
  onChoose: (load: ScenarioLoad) => void;
}) {
  const id = useId();
  const [times, setTimes] = useState(String(load.multiplier === 1 ? 2 : load.multiplier));
  const [minutes, setMinutes] = useState(
    load.durationSec === undefined ? '' : String(load.durationSec / 60),
  );
  const active = !(PRESET_MULTIPLIERS as readonly number[]).includes(load.multiplier);
  const burst = load.mode === 'burst';
  const multiplier = Number(times);
  const validTimes = times.trim() !== '' && multiplier >= 1 && multiplier <= MAX_MULTIPLIER;
  const defaultLength = !burst || minutes.trim() === '';
  const validMinutes = defaultLength || Number(minutes) > 0;

  return (
    <Popover
      align="start"
      className="w-60 p-3"
      trigger={
        <Button
          size="sm"
          variant={active ? 'secondary' : 'ghost'}
          aria-label={active ? `Custom traffic, ${loadLabel(load)}` : 'Custom traffic'}
        >
          {active ? `${load.multiplier}×` : 'Custom'}
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!validTimes || !validMinutes) return;
          onChoose({
            multiplier,
            mode: load.mode,
            ...(defaultLength ? {} : { durationSec: Number(minutes) * 60 }),
          });
        }}
      >
        <NumberField
          id={`${id}-times`}
          label="Times the saved traffic"
          value={times}
          onChange={setTimes}
          error={validTimes ? null : `Enter a number from 1 to ${MAX_MULTIPLIER}.`}
        />
        {burst && (
          <NumberField
            id={`${id}-minutes`}
            label="Burst length in minutes"
            placeholder="Peak length, else 15"
            value={minutes}
            onChange={setMinutes}
            error={validMinutes ? null : 'Enter more than 0 minutes.'}
          />
        )}
        <Button
          type="submit"
          size="sm"
          variant="primary"
          className="w-full"
          disabled={!validTimes || !validMinutes}
        >
          Show this load
        </Button>
      </form>
    </Popover>
  );
}

function NumberField({
  id,
  label,
  value,
  placeholder,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error: string | null;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      <Input
        id={id}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        invalid={error !== null}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-8 font-mono"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-[11px] text-critical">
          {error}
        </p>
      )}
    </div>
  );
}
