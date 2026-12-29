import type { Ceiling, Health, NodeMetrics } from '@systemcraft/domain';
import { CircleCheck, CircleDashed, CircleGauge, OctagonAlert, TriangleAlert } from 'lucide-react';
import type { ComponentType } from 'react';
import { pct } from '@/shared/format';

// Health is always colour + icon + text (WCAG 1.4.1): the colour alone never carries the meaning.

export const HEALTH: Record<
  Health,
  { label: string; tone: Health; icon: ComponentType<{ className?: string }>; color: string }
> = {
  healthy: { label: 'Healthy', tone: 'healthy', icon: CircleCheck, color: 'var(--healthy)' },
  warning: { label: 'Warning', tone: 'warning', icon: TriangleAlert, color: 'var(--warning)' },
  critical: { label: 'Critical', tone: 'critical', icon: OctagonAlert, color: 'var(--critical)' },
  elastic: { label: 'Elastic', tone: 'elastic', icon: CircleGauge, color: 'var(--elastic)' },
  idle: { label: 'Idle', tone: 'idle', icon: CircleDashed, color: 'var(--idle)' },
};

/** The legend's bands (A§8.7, fixed by the brief): Warning includes both 70% and 95%. */
export const HEALTH_BANDS: { health: Health; range: string }[] = [
  { health: 'healthy', range: 'below 70%' },
  { health: 'warning', range: '70–95% inclusive' },
  { health: 'critical', range: 'above 95%' },
  { health: 'idle', range: 'no work' },
  { health: 'elastic', range: 'no modelled ceiling' },
];

/** How much worse a health is; only a move into Warning or Critical counts as getting worse. */
const RANK: Record<Health, number> = { idle: 0, elastic: 0, healthy: 1, warning: 2, critical: 3 };
export const worsened = (from: Health, to: Health) => RANK[to] > RANK[from] && RANK[to] >= 2;

const rpsCeiling = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** An entry-RPS ceiling as the engine reports it, for example "1,187.5 RPS". */
export const ceiling = (value: Ceiling | undefined): string => {
  if (value === undefined) return '—';
  if (value === 'unbounded') return 'No limit';
  if (value === 'unresolved') return 'Unresolved';
  return `${rpsCeiling.format(value)} RPS`;
};

/** A readable name for the binding dimension (`cpu`, `connections`…). */
export const dimension = (id: string | undefined): string =>
  id
    ? id
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]/g, ' ')
        .toLowerCase()
    : '';

/** What the utilisation ring shows (RES §2.5): the binding ρ, a full ring, ∞ or nothing. */
export type Ring =
  { kind: 'value'; rho: number } | { kind: 'unbounded' } | { kind: 'elastic' } | { kind: 'none' };

export function ringOf(metrics: NodeMetrics | undefined): Ring {
  if (!metrics) return { kind: 'none' };
  if (metrics.health === 'elastic') return { kind: 'elastic' };
  if (metrics.rho === 'not_applicable') return { kind: 'none' };
  if (metrics.rho === 'unbounded') return { kind: 'unbounded' };
  return { kind: 'value', rho: metrics.rho };
}

export const percent = (rho: number) => pct(rho);

/** The node's one-line verdict, for example "80% cpu · Warning" or "∞ · Elastic". */
export function healthText(metrics: NodeMetrics): string {
  const ring = ringOf(metrics);
  const label = HEALTH[metrics.health].label;
  const dim = dimension(metrics.binding);
  if (ring.kind === 'value') return `${percent(ring.rho)}${dim ? ` ${dim}` : ''} · ${label}`;
  if (ring.kind === 'unbounded') return `unbounded${dim ? ` ${dim}` : ''} · ${label}`;
  if (ring.kind === 'elastic') return `∞ · ${label}`;
  return label;
}

/** True when a node's read or write latency has no finite value (M/M/c at ρ ≥ 1). */
export const latencyUnstable = (metrics: NodeMetrics | undefined) =>
  metrics?.latencyMs.read === 'unstable' || metrics?.latencyMs.write === 'unstable';
