import { Handle, type NodeProps, Position } from '@xyflow/react';
import { Flame, Minus, OctagonAlert, Plus, TriangleAlert } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { HEALTH, type Ring, explainPreviewNumber } from '@/features/results';
import { percentNumber } from '@/shared/format';
import { MoneyLink, cn, formatMoney } from '@/shared/ui';
import { familyChipStyle, familyIcon } from '../model/meta';
import { useEditor } from '../model/store';
import { NODE_WIDTH, type ServiceNodeType } from './types';

/** Fills to the binding ρ; `unbounded` is a full red ring, Elastic shows ∞, `not_applicable` nothing. */
function UtilisationRing({ ring, color }: { ring: Ring; color: string }) {
  if (ring.kind === 'none') return null;
  const r = 15;
  const c = 2 * Math.PI * r;
  const fill =
    ring.kind === 'value' ? Math.max(0, Math.min(1, ring.rho)) : ring.kind === 'unbounded' ? 1 : 0;
  const text =
    ring.kind === 'value'
      ? ring.rho > 9.99
        ? '>999'
        : percentNumber(ring.rho)
      : ring.kind === 'elastic'
        ? '∞'
        : '';
  return (
    <svg viewBox="0 0 36 36" className="size-9 shrink-0 -rotate-90" aria-hidden>
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--line)" strokeWidth="3.5" />
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke={ring.kind === 'unbounded' ? 'var(--critical)' : color}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${fill * c} ${c}`}
        className="transition-[stroke-dasharray] duration-200 motion-reduce:transition-none"
      />
      <text
        x="18"
        y="18"
        transform="rotate(90 18 18)"
        textAnchor="middle"
        dominantBaseline="central"
        className={cn('fill-text font-mono font-semibold', text === '∞' ? 'text-sm' : 'text-[9px]')}
      >
        {text}
      </text>
    </svg>
  );
}

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A component on the canvas (EDT-03, RES-02): health, utilisation, cost and findings at a glance. */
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
  const card = useRef<HTMLDivElement>(null);
  const worseTo = data.worsened?.to ?? null;
  // Warning and Critical also tint the card, so a problem shows up before the pill is read.
  const tinted =
    !selected && !data.stale && (data.health === 'warning' || data.health === 'critical');

  // RES-FR-09: one pulse per run in which the health got worse; never with reduced motion.
  useEffect(() => {
    const el = card.current;
    if (!worseTo || !el || typeof el.animate !== 'function' || reducedMotion()) return;
    const colour = HEALTH[worseTo].color;
    el.animate(
      [
        { boxShadow: `0 0 0 0 color-mix(in srgb, ${colour} 65%, transparent)` },
        { boxShadow: '0 0 0 14px transparent' },
      ],
      { duration: 900, easing: 'ease-out', iterations: 2 },
    );
  }, [data.resultKey, worseTo]);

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
    data.healthText ?? 'not computed',
    data.stale ? 'stale, from an earlier edit' : null,
    data.unstable ? 'latency unstable' : null,
    data.worsened
      ? `health worsened from ${HEALTH[data.worsened.from].label} to ${HEALTH[data.worsened.to].label}`
      : null,
    data.critical ? 'on the critical path' : data.miss ? 'on the cache-miss path' : null,
    data.breaks ? 'breaks first' : null,
    data.monthlyMicroUsd !== null
      ? `${formatMoney(data.monthlyMicroUsd, 'short')} per month`
      : null,
    data.issues.errors ? `${data.issues.errors} errors` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      ref={card}
      aria-label={label}
      style={{
        width: NODE_WIDTH,
        ['--node-accent' as string]: accent,
        ...(tinted
          ? {
              background: `color-mix(in srgb, ${accent} ${data.health === 'critical' ? 9 : 5}%, var(--surface))`,
              borderColor: `color-mix(in srgb, ${accent} ${data.health === 'critical' ? 60 : 40}%, var(--line))`,
            }
          : null),
      }}
      className={cn(
        'group relative rounded-xl border bg-surface text-left shadow-panel transition-[opacity,box-shadow,border-color,background-color] duration-150 hover:shadow-lg',
        selected ? 'border-accent ring-2 ring-accent/40' : 'border-line hover:border-line-strong',
        // An assumption under the pointer is about this component.
        data.spotlit && 'border-accent ring-4 ring-accent/50',
        !selected && data.onPath && 'border-warning/70 ring-2 ring-warning/30',
        !selected && !data.onPath && data.critical && 'border-warning/50',
        !selected && !data.onPath && !data.critical && data.miss && 'border-info/50',
        data.dimmed && 'opacity-45',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-2 left-0 w-[3px] rounded-r-full',
          data.stale && 'opacity-40',
        )}
        style={{ background: accent }}
      />
      <Handle type="target" position={Position.Left} className="!size-2.5" />
      <Handle type="source" position={Position.Right} className="!size-2.5" />

      <div className="flex items-start gap-2.5 px-3 pt-2.5">
        <div
          style={familyChipStyle(data.family)}
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border"
        >
          <Icon className="size-4" aria-hidden />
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
            {/* The size says the most in the space; the variant is in the tooltip and the inspector.
                Without a size, show the variant once the user renamed the node, else its ID. */}
            {data.tierLabel ? (
              <span className="min-w-0 truncate font-mono text-[10.5px]">{data.tierLabel}</span>
            ) : data.variantLabel !== data.spec.label ? (
              <span className="min-w-0 truncate">{data.variantLabel}</span>
            ) : (
              <span className="min-w-0 truncate font-mono text-[10.5px]">{data.spec.id}</span>
            )}
          </div>
        </div>
        {health && (
          <div className={cn(data.stale && 'opacity-50')} title={data.healthText ?? undefined}>
            <UtilisationRing ring={data.ring} color={health.color} />
          </div>
        )}
      </div>

      <div className="flex min-w-0 items-center gap-1 px-3 pt-1.5 whitespace-nowrap">
        {health && HealthIcon && data.healthText ? (
          <HealthPill
            text={data.healthText}
            color={health.color}
            icon={<HealthIcon className="size-3 shrink-0" />}
            pointer={data.rhoPointer}
            stale={data.stale}
          />
        ) : (
          <span className="rounded-full border border-line px-1.5 py-px text-[10px] text-subtle">
            Not computed
          </span>
        )}
        {data.unstable && (
          <span
            className="shrink-0 rounded-full border border-critical/40 bg-critical/10 px-1.5 py-px text-[10px] font-medium text-critical"
            title="Latency is unstable: this component is at or past full utilisation"
          >
            unstable
          </span>
        )}
        {data.worsened && (
          <span
            className="shrink-0 rounded-full border px-1 py-px text-[9px] font-semibold tracking-wide uppercase"
            style={{
              color: HEALTH[data.worsened.to].color,
              borderColor: `color-mix(in srgb, ${HEALTH[data.worsened.to].color} 50%, transparent)`,
            }}
            title={`New: health worsened from ${HEALTH[data.worsened.from].label} to ${HEALTH[data.worsened.to].label} since the previous run`}
          >
            New
          </span>
        )}
        {data.breaks && (
          <span
            role="img"
            aria-label="Breaks first"
            title="Breaks first as traffic grows"
            className="ml-auto inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border border-critical/40 bg-critical/10 text-critical"
          >
            <Flame className="size-3" />
          </span>
        )}
      </div>

      <div className="flex min-h-5 items-center gap-1 px-3 pt-1 pb-2.5 whitespace-nowrap">
        {data.scaling && (
          <span
            className="rounded-md border border-line bg-tile px-1 text-center font-mono text-[10px] text-text tabular-nums"
            title="Copies, scaled with traffic"
          >
            ×{data.scaling.min}–{data.scaling.max}
          </span>
        )}
        {data.replicas && readOnly && (
          <span
            className="min-w-6 rounded-md border border-line bg-tile px-1 text-center font-mono text-[10px] text-text tabular-nums"
            title="Replicas"
          >
            ×{data.replicas.value}
          </span>
        )}
        {data.replicas && !readOnly && (
          <span className="nodrag inline-flex shrink-0 items-center rounded-md border border-line bg-tile text-[10px] text-muted opacity-80 group-hover:opacity-100">
            <button
              type="button"
              aria-label={`Fewer replicas for ${data.spec.label}`}
              className="flex size-5 items-center justify-center rounded-l-md hover:bg-tile-hover hover:text-text disabled:opacity-40"
              disabled={data.replicas.value <= data.replicas.min}
              onClick={(e) => {
                e.stopPropagation();
                step(-1);
              }}
            >
              <Minus className="size-3" />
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
              className="flex size-5 items-center justify-center rounded-r-md hover:bg-tile-hover hover:text-text disabled:opacity-40"
              disabled={data.replicas.value >= data.replicas.max}
              onClick={(e) => {
                e.stopPropagation();
                step(1);
              }}
            >
              <Plus className="size-3" />
            </button>
          </span>
        )}
        {data.monthlyMicroUsd !== null && (
          <span
            // Images leave prices out: they would lose their source links (EDT-10).
            data-export-omit=""
            className={cn(
              'ml-auto shrink-0 pl-0.5 text-[11px] text-muted',
              data.stale && 'opacity-60',
            )}
          >
            <MoneyLink
              microUsd={data.monthlyMicroUsd}
              format="compact"
              suffix="/mo"
              label={`${data.spec.label} monthly cost`}
            />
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
            <OctagonAlert className="size-3" />
          ) : (
            <TriangleAlert className="size-3" />
          )}
          {data.issues.errors || data.issues.warnings}
        </span>
      )}
    </div>
  );
});

/** Health as colour, icon and text; with a derivation it opens "Explain this number". */
function HealthPill({
  text,
  color,
  icon,
  pointer,
  stale,
}: {
  text: string;
  color: string;
  icon: React.ReactNode;
  pointer: string | null;
  stale: boolean;
}) {
  const className = cn(
    'inline-flex min-w-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-medium',
    stale && 'opacity-60',
  );
  const style = {
    color,
    borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
    background: `color-mix(in srgb, ${color} 10%, transparent)`,
  };
  const content = (
    <>
      {icon}
      <span className="truncate">{text}</span>
      {stale && <span className="text-subtle">· stale</span>}
    </>
  );
  if (!pointer) {
    return (
      <span className={className} style={style}>
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={cn(
        className,
        'nodrag outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-accent',
      )}
      style={style}
      aria-label={`${text}${stale ? ', stale' : ''}. Explain this number`}
      title="Explain this number"
      onClick={(e) => {
        e.stopPropagation();
        explainPreviewNumber(pointer);
      }}
    >
      {content}
    </button>
  );
}
