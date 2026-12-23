import type { Ceiling, Health } from '@systemcraft/domain';
import { CircleCheck, CircleDashed, CircleGauge, OctagonAlert, TriangleAlert } from 'lucide-react';
import type { ComponentType } from 'react';
import { rps } from '@/shared/format';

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

export const ceiling = (value: Ceiling | undefined): string => {
  if (value === undefined) return '—';
  if (value === 'unbounded') return 'No limit';
  if (value === 'unresolved') return 'Unresolved';
  return `${rps(value)} RPS`;
};

/** A readable name for the binding dimension (`cpu`, `connections`…). */
export const dimension = (id: string | undefined): string =>
  id
    ? id
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]/g, ' ')
        .toLowerCase()
    : '';
