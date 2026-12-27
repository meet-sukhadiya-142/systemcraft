import type { DecisionReportDetail, RenderedAnswer, ScenarioSet } from '@systemcraft/domain';
import { dimension } from '@/features/results';
import { loadLabel, loadOf, moveText } from '@/features/scenarios';
import { rps, usd, usdWhole } from '@/shared/format';
import { cardName, sourceNumbers } from './Rendered';

// AID-FR-07: the report as plain text. Only what the page shows goes in: checked text, stored figures, sources and
// origin. Prompts, raw answers and credentials are not in the report, so they cannot get here.

export const ORIGIN_TEXT = {
  fixture: 'Simulated AI',
  live: 'Live AI',
  replay: 'Replayed AI',
} as const;
export const DEGRADED = 'AI explanation unavailable — deterministic comparison shown';
export const LIMITS = 'Engine-verified within model assumptions.';

const VERDICT = {
  FEASIBLE: 'Feasible',
  INFEASIBLE: 'Infeasible',
  UNAVAILABLE: 'Cost unavailable',
} as const;

export const answersOf = (report: DecisionReportDetail): RenderedAnswer[] => [
  report.narrative,
  ...report.options.flatMap((o) =>
    (['pro', 'con'] as const).flatMap((polarity) =>
      sidesOf(report, o.optionId, polarity).map((p) => p.rendered),
    ),
  ),
  ...(report.risks ?? []),
];

export const sidesOf = (report: DecisionReportDetail, optionId: string, polarity: 'pro' | 'con') =>
  report.prosCons.filter((p) => p.optionId === optionId && p.polarity === polarity);

/** Options by the names the comparison uses; the checked next step by what it changes. */
export function optionName(
  { options, comparison }: DecisionReportDetail,
  optionId: string,
  labelOf: (nodeId: string) => string,
): string {
  const option = options.find((o) => o.optionId === optionId);
  const action = comparison.noFit?.action;
  return option?.kind === 'next_action' && action?.kind === 'try_move'
    ? `Next step: ${moveText(action.moveId, labelOf(action.nodeId))}`
    : (option?.label ?? optionId);
}

/** "3× sustained, 3,000 requests per second, $1,500 a month, 200 ms". */
export const basisText = (set: ScenarioSet): string => {
  const { effectiveWorkload, constraints } = set.basis;
  const { spec } = set;
  // A surge comparison starts from the saved load and names the surge apart from it.
  const surge =
    'kind' in spec && spec.kind === 'surge' ? ` compared with ${loadLabel({ ...spec })}` : '';
  return [
    `${loadLabel(loadOf(set))}${surge}`,
    `${rps(effectiveWorkload.rps)} requests per second${surge && ` at ${loadLabel(loadOf(set))}`}`,
    `target ${usdWhole(constraints.monthlyBudgetUsd)} a month and ${constraints.maxLatencyMs} ms`,
  ].join(', ');
};

export function reportText(
  report: DecisionReportDetail,
  set: ScenarioSet | undefined,
  labelOf: (nodeId: string) => string,
): string {
  const name = (optionId: string) => optionName(report, optionId, labelOf);
  const answers = answersOf(report);
  const numbers = sourceNumbers(answers);
  const say = (answer: RenderedAnswer) =>
    answer.segments
      .map((s) =>
        s.kind === 'text'
          ? s.text
          : s.kind === 'citation'
            ? ` [${numbers.get(s.factId) ?? 0}]`
            : s.display,
      )
      .join('');
  const section = (title: string, lines: string[]) =>
    lines.length === 0 ? [] : ['', title, ...lines];
  const sources = new Map(
    answers.flatMap((a) =>
      a.segments.flatMap((s) => (s.kind === 'citation' ? [[s.factId, s] as const] : [])),
    ),
  );
  return [
    'Decision report',
    report.question,
    ...(set ? [`Basis: ${basisText(set)}, version ${set.versionId}`] : []),
    ...(report.status === 'degraded' ? [DEGRADED] : []),
    ...section('Decision', [say(report.narrative)]),
    ...section(
      'Options',
      report.options.map((o) =>
        [
          `- ${name(o.optionId)} (${o.optionId})`,
          o.blocked
            ? `blocked: ${o.blocked.message}`
            : o.verdict
              ? VERDICT[o.verdict]
              : 'Not a valid design',
          ...(o.totalMicroUsd === null ? [] : [`${usd(o.totalMicroUsd)} a month`]),
        ].join(', '),
      ),
    ),
    ...section(
      'For and against',
      report.options.flatMap((o) => {
        const lines = (['pro', 'con'] as const).flatMap((polarity) =>
          sidesOf(report, o.optionId, polarity).map(
            (p) =>
              `  ${polarity === 'pro' ? '+' : '-'} ${dimension(p.dimension)}: ${say(p.rendered)}`,
          ),
        );
        const missing = report.missingDimensions.filter((m) => m.optionId === o.optionId);
        return [
          ...(lines.length + missing.length > 0 ? [name(o.optionId), ...lines] : []),
          ...(missing.length > 0
            ? [`  Not assessed: ${missing.map((m) => dimension(m.dimension)).join(', ')}`]
            : []),
        ];
      }),
    ),
    ...section(
      'Risks and what to do',
      (report.risks ?? []).map((r) => `- ${say(r)}`),
    ),
    ...section(
      'Sources',
      [...sources].map(
        ([factId, s]) => `[${numbers.get(factId) ?? 0}] ${cardName(s.cardId)}: ${s.sourceUrl}`,
      ),
    ),
    '',
    `${LIMITS} Text: ${ORIGIN_TEXT[report.narrative.origin]}.`,
    Object.entries(report.versions)
      .map(([name, version]) => `${name} ${version}`)
      .join(', '),
  ].join('\n');
}
