import type { InputOrigin } from '@systemcraft/domain';
import { Check, Gauge, Lightbulb, SlidersHorizontal } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { usePreviewBundle } from '@/shared/api/queries';
import { Button, Popover, Tooltip, cn } from '@/shared/ui';
import { usePreview } from '@/features/results';
import { Field, NumberInput, Segmented, Toggle } from '../inspector/fields';
import { type BriefPointer, useEditor } from '../model/store';

// The workload bar (EDT-06): the five brief values that drive every number stay visible. Values the person
// has not confirmed carry an origin chip, so an assumption never passes for a requirement.

const ORIGIN: Partial<Record<InputOrigin, { label: string; hint: string; className: string }>> = {
  sample: {
    label: 'Sample',
    hint: 'From the sample design. Edit it to make it yours.',
    className: 'border-info/40 text-info',
  },
  profile_default: {
    label: 'Default',
    hint: 'A profile default, not a stated requirement.',
    className: 'border-line-strong text-muted',
  },
  assumed: {
    label: 'Assumed',
    hint: 'Assumed to complete the brief. Confirm or change it.',
    className: 'border-warning/50 text-warning',
  },
  user: {
    label: 'Your value',
    hint: 'You entered or confirmed this value.',
    className: 'border-healthy/40 text-healthy',
  },
  draft: {
    label: 'Draft',
    hint: 'Drafted from the requirement text. Review before relying on it.',
    className: 'border-elastic/50 text-elastic',
  },
};

function OriginChip({ pointer }: { pointer: string }) {
  const origin = useEditor((s) => s.inputOrigins[pointer]);
  const setDocField = useEditor((s) => s.setDocField);
  const meta = origin ? ORIGIN[origin] : undefined;
  if (!meta) return null;
  if (origin === 'user') {
    return (
      <Tooltip content={meta.hint}>
        <span
          tabIndex={0}
          className={cn(
            'rounded-full border px-1.5 text-[10px] leading-4 font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent',
            meta.className,
          )}
        >
          {meta.label}
        </span>
      </Tooltip>
    );
  }
  return (
    <Popover
      align="start"
      className="w-64 p-3"
      trigger={
        <button
          type="button"
          aria-label={`${meta.label} value. Explain or confirm it`}
          className={cn(
            'rounded-full border px-1.5 text-[10px] leading-4 font-medium transition-colors outline-none hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent',
            meta.className,
          )}
        >
          {meta.label}
        </button>
      }
    >
      <p className="text-xs font-semibold">{meta.label} value</p>
      <p className="mt-1 text-xs text-muted">{meta.hint}</p>
      <Button
        size="sm"
        className="mt-3 w-full"
        // Only the origin changes; the number, and so the engine result, stays the same.
        onClick={() => setDocField(() => undefined, { [pointer]: 'user' })}
      >
        <Check className="h-3.5 w-3.5" />
        Use as my value
      </Button>
    </Popover>
  );
}

/** Values the engine filled in because the document leaves them open (`result.assumptionsApplied`). */
function AssumptionsChip() {
  const applied = usePreview((s) => (s.result?.valid ? s.result.assumptionsApplied : null));
  const registry = usePreviewBundle().data?.bundles.assumptions.entries;
  if (!applied?.length) return null;
  const byKey = new Map(registry?.map((entry) => [entry.key, entry]));
  return (
    <Popover
      className="w-80 p-3"
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-warning"
          aria-label={`${applied.length} ${applied.length === 1 ? 'assumption' : 'assumptions'}`}
          title="Values the engine assumed"
        >
          <Lightbulb className="h-3.5 w-3.5" />
          {applied.length}
          <span className="hidden min-[1400px]:inline">
            {applied.length === 1 ? 'assumption' : 'assumptions'}
          </span>
        </Button>
      }
    >
      <p className="text-xs font-semibold">Assumed by the engine</p>
      <p className="mt-0.5 text-xs text-muted">
        The design leaves these open, so the engine used the catalog values below.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {applied.map(({ key, value }) => {
          const entry = byKey.get(key);
          return (
            <li key={key} className="py-2 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <code className="font-mono text-[11px]">{key}</code>
                <span className="font-medium tabular-nums">{String(value)}</span>
              </div>
              {entry && (
                <p className="mt-0.5 text-muted">
                  {entry.usedFor}. {entry.rationale.replace(/\.$/, '')}.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Popover>
  );
}

function Brief({
  label,
  pointer,
  children,
  htmlFor,
}: {
  label: string;
  pointer: string;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex h-4 items-center gap-1.5">
        <label
          htmlFor={htmlFor}
          className="text-[10px] font-semibold tracking-wide whitespace-nowrap text-subtle uppercase"
        >
          {label}
        </label>
        <OriginChip pointer={pointer} />
      </div>
      {children}
    </div>
  );
}

export function WorkloadBar() {
  const workload = useEditor((s) => s.doc.workload);
  const constraints = useEditor((s) => s.doc.constraints);
  const setBrief = useEditor((s) => s.setBrief);
  const readOnly = useEditor((s) => s.readOnly);
  const id = useId();
  const set = (pointer: BriefPointer) => (value: number | string) => setBrief(pointer, value);

  return (
    <section
      aria-label="Workload and targets"
      data-tour="workload"
      className="border-b border-line bg-surface px-4 py-2.5"
    >
      <fieldset disabled={readOnly} className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex items-center gap-2 self-center pr-1 text-muted">
          <Gauge className="h-4 w-4 text-accent" />
          <span className="hidden text-xs font-semibold text-text xl:inline">Workload</span>
        </div>
        <Brief label="Traffic" pointer="/workload/rps" htmlFor={`${id}-rps`}>
          <NumberInput
            floatError
            id={`${id}-rps`}
            label="Traffic, requests per second"
            className="w-32"
            unit="RPS"
            value={workload.rps}
            rules={{ min: 0 }}
            onCommit={set('/workload/rps')}
          />
        </Brief>
        <Brief label="Reads" pointer="/workload/readShare" htmlFor={`${id}-read`}>
          <NumberInput
            floatError
            id={`${id}-read`}
            label="Reads, percent of requests"
            className="w-24"
            unit="%"
            scale={100}
            value={workload.readShare}
            rules={{ min: 0, max: 1 }}
            onCommit={set('/workload/readShare')}
          />
        </Brief>
        <Brief label="Payload" pointer="/workload/payloadKB" htmlFor={`${id}-kb`}>
          <NumberInput
            floatError
            id={`${id}-kb`}
            label="Payload, kilobytes"
            className="w-24"
            unit="KB"
            value={workload.payloadKB}
            rules={{ above: 0 }}
            onCommit={set('/workload/payloadKB')}
          />
        </Brief>
        <div className="mx-1 hidden h-9 w-px self-end bg-line md:block" aria-hidden />
        <Brief label="Budget" pointer="/constraints/monthlyBudgetUsd" htmlFor={`${id}-budget`}>
          <NumberInput
            floatError
            id={`${id}-budget`}
            label="Budget, US dollars per month"
            className="w-32"
            unit="$/mo"
            value={constraints.monthlyBudgetUsd}
            rules={{ min: 0 }}
            onCommit={set('/constraints/monthlyBudgetUsd')}
          />
        </Brief>
        <Brief label="Latency target" pointer="/constraints/maxLatencyMs" htmlFor={`${id}-lat`}>
          <NumberInput
            floatError
            id={`${id}-lat`}
            label="Latency target, milliseconds"
            className="w-28"
            unit="ms"
            value={constraints.maxLatencyMs}
            rules={{ min: 0 }}
            onCommit={set('/constraints/maxLatencyMs')}
          />
        </Brief>
        <Brief label="Feasible when" pointer="/constraints/feasibilityMode" htmlFor={`${id}-mode`}>
          <div id={`${id}-mode`} className="w-52">
            <Segmented
              label="Feasible when"
              value={constraints.feasibilityMode}
              onChange={set('/constraints/feasibilityMode')}
              options={[
                {
                  value: 'no_critical',
                  label: 'No critical',
                  hint: 'Warnings are acceptable; any critical component fails the design.',
                },
                {
                  value: 'healthy_only',
                  label: 'All healthy',
                  hint: 'Every component must be healthy.',
                },
              ]}
            />
          </div>
        </Brief>
        <div className="ml-auto flex items-center gap-1 self-end">
          <AssumptionsChip />
          <AdvancedWorkload />
        </div>
      </fieldset>
    </section>
  );
}

function AdvancedWorkload() {
  const workload = useEditor((s) => s.doc.workload);
  const setDocField = useEditor((s) => s.setDocField);
  const peak = workload.peak;
  const id = useId();
  const setPeak = (patch: Partial<NonNullable<typeof peak>>, pointer: string) =>
    setDocField(
      (d) =>
        void (d.workload.peak = {
          multiplier: 2,
          durationSec: 3600,
          perMonth: 30,
          ...d.workload.peak,
          ...patch,
        }),
      { [pointer]: 'user' },
    );

  return (
    <Popover
      align="end"
      className="w-80"
      trigger={
        <Button variant="ghost" size="sm" aria-label="Advanced workload settings">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Advanced</span>
          {peak && (
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="Peak configured" />
          )}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-text">Daily peak</div>
            <div className="text-[11px] text-subtle">Adds a peak regime to every result.</div>
          </div>
          <Toggle
            label="Daily peak"
            checked={Boolean(peak)}
            onChange={(on) =>
              setDocField(
                (d) => {
                  if (on) d.workload.peak = { multiplier: 2, durationSec: 3600, perMonth: 30 };
                  else delete d.workload.peak;
                },
                { '/workload/peak': 'user' },
              )
            }
          />
        </div>
        {peak && (
          <div className="grid grid-cols-3 gap-2">
            <Field label="Multiplier" htmlFor={`${id}-m`}>
              <NumberInput
                id={`${id}-m`}
                label="Peak multiplier"
                unit="×"
                value={peak.multiplier}
                rules={{ min: 1 }}
                onCommit={(v) => setPeak({ multiplier: v }, '/workload/peak/multiplier')}
              />
            </Field>
            <Field label="Lasts" htmlFor={`${id}-d`}>
              <NumberInput
                id={`${id}-d`}
                label="Peak duration in minutes"
                unit="min"
                scale={1 / 60}
                value={peak.durationSec}
                rules={{ min: 0, max: 2_628_000 }}
                onCommit={(v) => setPeak({ durationSec: v }, '/workload/peak/durationSec')}
              />
            </Field>
            <Field label="Per month" htmlFor={`${id}-n`}>
              <NumberInput
                id={`${id}-n`}
                label="Peaks per month"
                value={peak.perMonth}
                rules={{ min: 0, integer: true }}
                onCommit={(v) => setPeak({ perMonth: v }, '/workload/peak/perMonth')}
              />
            </Field>
          </div>
        )}
        <Field
          label="Async completion target"
          htmlFor={`${id}-async`}
          hint="How quickly queued work must finish."
        >
          <NumberInput
            id={`${id}-async`}
            label="Async completion target in seconds"
            unit="s"
            placeholder="Not set"
            value={workload.asyncTargetSec}
            rules={{ above: 0 }}
            onCommit={(v) =>
              setDocField((d) => void (d.workload.asyncTargetSec = v), {
                '/workload/asyncTargetSec': 'user',
              })
            }
          />
        </Field>
      </div>
    </Popover>
  );
}
