import { Handle, type NodeProps, Position } from '@xyflow/react';
import { Flame, Minus, OctagonAlert, Plus, TriangleAlert } from 'lucide-react';
import { memo } from 'react';
import { HEALTH, dimension } from '@/features/results';
import { usd, usdCompact, usdShort } from '@/shared/format';
import { cn } from '@/shared/ui';
import { familyIcon } from '../model/meta';
import { useEditor } from '../model/store';
import { NODE_WIDTH, type ServiceNodeType } from './types';

function UtilisationRing({ value, color }: { value: number; color: string }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0 -rotate-90" aria-hidden>
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--line)" strokeWidth="3.5" />
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${clamped * c} ${c}`}
        className="transition-[stroke-dasharray] duration-200 motion-reduce:transition-none"
      />
      <text
        x="18"
        y="18"
        transform="rotate(90 18 18)"
        textAnchor="middle"
        dominantBaseline="central"
        className="fill-text font-mono text-[9px] font-semibold"
      >
        {value > 9.99 ? '>999' : Math.round(value * 100)}
      </text>
    </svg>
  );
}

/** A component on the canvas (EDT-03): icon, name, variant, health, utilisation, cost and findings. */
export const ServiceNode = memo(function ServiceNode({
  id,
  data,
  selected,
}: NodeProps<ServiceNodeType>) {
  const Icon = familyIcon(data.family);
  const health = data.health ? HEALTH[data.health] : null;
  const HealthIcon = health?.icon;
  const accent = health?.color ?? 'var(--line-strong)';
  const updateNode = useEditor((s) => s.updateNode);
  const readOnly = useEditor((s) => s.readOnly);

  const step = (delta: number) => {
    if (!data.replicas) return;
    const next = Math.max(
      data.replicas.min,
      Math.min(data.replicas.max, data.replicas.value + delta),
    );
    if (next !== data.replicas.value) updateNode(id, (n) => void (n.config.replicas = next));
  };

  const label = [
    data.spec.label,
    data.variantLabel,
    health ? health.label : 'not computed',
    data.utilisation !== null
      ? `${Math.round(data.utilisation * 100)}% ${dimension(data.binding ?? undefined)}`
      : null,
    data.breaks ? 'breaks first' : null,
    data.monthlyMicroUsd !== null ? `${usdShort(data.monthlyMicroUsd)} per month` : null,
    data.issues.errors ? `${data.issues.errors} errors` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      aria-label={label}
      style={{ width: NODE_WIDTH, ['--node-accent' as string]: accent }}
      className={cn(
        'group relative rounded-xl border bg-surface text-left shadow-panel transition-[opacity,box-shadow,border-color] duration-150',
        selected ? 'border-accent ring-2 ring-accent/40' : 'border-line hover:border-line-strong',
        data.onPath && !selected && 'border-warning/70 ring-2 ring-warning/30',
        data.dimmed && 'opacity-45',
      )}
    >
      <span
        aria-hidden
        className="absolute inset-y-2 left-0 w-[3px] rounded-r-full"
        style={{ background: accent }}
      />
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5" />
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5" />

      <div className="flex items-start gap-2.5 px-3 pt-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-tile text-accent">
          <Icon className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="truncate text-[13px] leading-5 font-semibold text-text"
            title={data.spec.label}
          >
            {data.spec.label}
          </div>
          <div
            className="flex min-w-0 items-center gap-1 text-[11px] leading-4 text-subtle"
            title={[data.variantLabel, data.tierLabel].filter(Boolean).join(' · ')}
          >
            {/* The label already names the variant until the user renames it: show the size (or the
                ID when there is no size) instead of repeating it. */}
            {data.variantLabel !== data.spec.label ? (
              <span className="min-w-0 truncate">{data.variantLabel}</span>
            ) : (
              !data.tierLabel && (
                <span className="min-w-0 truncate font-mono text-[10.5px]">{data.spec.id}</span>
              )
            )}
            {data.tierLabel && (
              <span className="shrink-0 font-mono text-[10.5px]">
                {data.variantLabel !== data.spec.label && '· '}
                {data.tierLabel}
              </span>
            )}
          </div>
        </div>
        {data.utilisation !== null && health && (
          <div
            title={`${Math.round(data.utilisation * 100)}% ${dimension(data.binding ?? undefined)}`}
          >
            <UtilisationRing value={data.utilisation} color={health.color} />
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 px-3 pt-1.5 pb-2.5 whitespace-nowrap">
        {health && HealthIcon ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-medium"
            style={{
              color: health.color,
              borderColor: `color-mix(in srgb, ${health.color} 40%, transparent)`,
              background: `color-mix(in srgb, ${health.color} 10%, transparent)`,
            }}
          >
            <HealthIcon className="h-3 w-3" />
            {health.label}
          </span>
        ) : (
          <span className="rounded-full border border-line px-1.5 py-px text-[10px] text-subtle">
            Not computed
          </span>
        )}
        {data.breaks && (
          <span
            role="img"
            aria-label="Breaks first"
            title="Breaks first as traffic grows"
            className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-critical/40 bg-critical/10 text-critical"
          >
            <Flame className="h-3 w-3" />
          </span>
        )}
        {data.replicas && readOnly && (
          <span
            className="ml-auto min-w-6 rounded-md border border-line bg-tile px-1 text-center font-mono text-[10px] text-text tabular-nums"
            title="Replicas"
          >
            ×{data.replicas.value}
          </span>
        )}
        {data.replicas && !readOnly && (
          <span className="nodrag ml-auto inline-flex shrink-0 items-center rounded-md border border-line bg-tile text-[10px] text-muted opacity-80 group-hover:opacity-100">
            <button
              type="button"
              aria-label={`Fewer replicas for ${data.spec.label}`}
              className="flex h-5 w-5 items-center justify-center rounded-l-md hover:bg-tile-hover hover:text-text disabled:opacity-40"
              disabled={data.replicas.value <= data.replicas.min}
              onClick={(e) => {
                e.stopPropagation();
                step(-1);
              }}
            >
              <Minus className="h-3 w-3" />
            </button>
            <span
              className="min-w-6 px-0.5 text-center font-mono text-text tabular-nums"
              title="Replicas"
            >
              ×{data.replicas.value}
            </span>
            <button
              type="button"
              aria-label={`More replicas for ${data.spec.label}`}
              className="flex h-5 w-5 items-center justify-center rounded-r-md hover:bg-tile-hover hover:text-text disabled:opacity-40"
              disabled={data.replicas.value >= data.replicas.max}
              onClick={(e) => {
                e.stopPropagation();
                step(1);
              }}
            >
              <Plus className="h-3 w-3" />
            </button>
          </span>
        )}
        {data.monthlyMicroUsd !== null && (
          <span
            title={`${usd(data.monthlyMicroUsd)} per month`}
            className={cn(
              'shrink-0 pl-0.5 font-mono text-[11px] text-muted tabular-nums',
              !data.replicas && 'ml-auto',
            )}
          >
            {usdCompact(data.monthlyMicroUsd)}
            <span className="text-subtle">/mo</span>
          </span>
        )}
      </div>

      {(data.issues.errors > 0 || data.issues.warnings > 0) && (
        <span
          title={data.issues.first ?? undefined}
          className={cn(
            'absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full border px-1 text-[10px] font-semibold shadow-sm',
            data.issues.errors > 0
              ? 'border-critical/50 bg-critical text-white'
              : 'border-warning/50 bg-warning text-black',
          )}
        >
          {data.issues.errors > 0 ? (
            <OctagonAlert className="h-3 w-3" />
          ) : (
            <TriangleAlert className="h-3 w-3" />
          )}
          {data.issues.errors || data.issues.warnings}
        </span>
      )}
    </div>
  );
});
