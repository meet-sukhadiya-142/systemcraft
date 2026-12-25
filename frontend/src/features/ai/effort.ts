import { AI_EFFORTS, type AiEffort, effortRank } from '@systemcraft/domain';

// The AI effort levels a user may pick. Users never see or choose model names; code maps a level to routes.

export interface EffortLevel {
  value: AiEffort;
  label: string;
  /** One line under the option, and under the selector for the chosen level. */
  description: string;
  /** Relative cost marker, cheapest to most expensive. */
  cost: '$' | '$$' | '$$$' | '$$$$';
  recommended?: boolean;
}

export const EFFORT_LEVELS: readonly EffortLevel[] = [
  {
    value: 'low',
    label: 'Low',
    description: 'Lowest cost. Good for questions, explanations and simple designs.',
    cost: '$',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Balanced quality and cost; the default for every job.',
    cost: '$$',
    recommended: true,
  },
  {
    value: 'high',
    label: 'High',
    description:
      'A stronger model drafts and optimises the design. Slower, and several times the cost of Medium.',
    cost: '$$$',
  },
  {
    value: 'advanced',
    label: 'Advanced',
    description:
      'The strongest models for every step, including reviews. Slowest and most expensive.',
    cost: '$$$$',
  },
];

export const effortLevel = (effort: AiEffort): EffortLevel =>
  EFFORT_LEVELS.find((level) => level.value === effort)!;

/** A stored effort value that is no longer one of the four falls back to the given default. */
export const effortOf = (value: unknown, fallback: AiEffort = 'medium'): AiEffort =>
  AI_EFFORTS.includes(value as AiEffort) ? (value as AiEffort) : fallback;

/**
 * Why an option is unavailable, or null when it is selectable. `available` is meta's `aiEfforts`:
 * undefined while meta loads, and empty while the live provider is unverified. Neither marks single
 * levels unavailable (the selector shows one notice for the provider instead); only a partial list does.
 */
export function effortBlockedReason(
  effort: AiEffort,
  limits: { maxEffort: AiEffort; available: readonly AiEffort[] | undefined },
): string | null {
  if (effortRank(effort) > effortRank(limits.maxEffort)) return 'Limited by your administrator';
  if (limits.available?.length && !limits.available.includes(effort))
    return 'Not available right now';
  return null;
}
