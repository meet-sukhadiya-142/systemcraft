import type { PriceRef, SourceType } from '@systemcraft/domain';

// Labels for where a number comes from: price references (RES-FR-13) and registry source types.

/** "Organiser chart · apigw.tier1, apigw.tier2", "AWS reference", or both joined. */
export function sourceLabel(refs: readonly PriceRef[]): string {
  const charts = [
    ...new Set(refs.flatMap((r) => (r.origin === 'organiser_chart' ? [r.chartId] : []))),
  ];
  const parts: string[] = [];
  if (charts.length) parts.push(`Organiser chart · ${charts.join(', ')}`);
  if (refs.some((r) => r.origin === 'aws_reference')) parts.push('AWS reference');
  return parts.join(' + ');
}

/** The official pages a line's prices come from, each once. */
export const sourceUrls = (refs: readonly PriceRef[]) => [...new Set(refs.map((r) => r.sourceUrl))];

export const SOURCE_TYPE: Record<SourceType, string> = {
  official_quota: 'Official quota',
  official_spec: 'Official specification',
  official_pricing_definition: 'Official pricing definition',
  derived_formula: 'Derived formula',
  benchmark_assumption: 'Benchmark assumption',
  organiser_assumption: 'Organiser assumption',
  user_input: 'User input',
};

export const ELASTICITY = {
  fixed: 'Fixed',
  autoscaled: 'Autoscaled',
  'per-request': 'Per request',
} as const;
