import type {
  IssuedClaim,
  MoveId,
  RenderedAnswer,
  RenderedSegment,
  ScenarioSet,
  ValidResult,
} from '@systemcraft/domain';
import { renderAnswer, type RenderInput } from './render.js';

// AID-FR-02 (A§9.7, §10.7): the decision is the stored comparison's, put into words here. No model output reaches it.

const MOVES: Partial<Record<MoveId, string>> = {
  apigw_to_alb: 'replace {node} with an Application Load Balancer',
  apigw_rest_to_http: 'move {node} to the HTTP API',
  add_read_replicas: 'add a read replica to {node}',
  make_async_via_queue: 'put a queue in front of the writes to {node}',
  scale_horizontal: 'run more of {node}',
  scale_vertical: 'use a larger size for {node}',
  add_cache: 'add a cache in front of {node}',
};
const moveText = (moveId: MoveId, node: string): string =>
  (MOVES[moveId] ?? `${moveId.replaceAll('_', ' ')} on {node}`).replace('{node}', () => node);

export const EXPLANATION_UNAVAILABLE = 'AI explanation unavailable: the checked results are shown.';

/** Claims by ID as sentences, each value linked; empty when none can be read. */
function figuresOf(claimIds: readonly string[], input: RenderInput): RenderedSegment[] {
  const accepted = { claimIds: [...claimIds], prosCons: [], notes: [] };
  const { segments } = renderAnswer({ accepted, withheld: [] }, input, 'fixture');
  return segments.length === 0 ? [] : [{ kind: 'text', text: ' ' }, ...segments];
}

/** The component with the largest share of the bill, with its figure; nothing when the cost is not known. */
export function renderLargestCost(result: ValidResult, input: RenderInput): RenderedSegment[] {
  if (result.cost.status !== 'AVAILABLE') return [];
  const [largest] = Object.entries(result.cost.byNode).sort(
    ([a, x], [b, y]) => y - x || (a < b ? -1 : 1),
  );
  if (!largest || largest[1] === 0) return [];
  const [nodeId] = largest;
  const claims = input.issued.filter((c) => c.subject === nodeId && c.metric === 'monthlyCost');
  return [
    { kind: 'text', text: `The largest cost is ${input.names?.[nodeId] ?? nodeId}.` },
    ...figuresOf(
      claims.map((c) => c.claimId),
      input,
    ),
  ];
}

const spaced = (segments: RenderedSegment[]): RenderedSegment[] =>
  segments.length === 0 ? [] : [{ kind: 'text', text: ' ' }, ...segments];

/** The engine's own answer to "what breaks first". */
export const renderFirstLimit = (result: ValidResult, input: RenderInput): RenderedSegment[] => {
  const nodeId = result.ceilings.breaksAtNodeId;
  if (nodeId === undefined) return [];
  const name = input.names?.[nodeId] ?? nodeId;
  return [
    { kind: 'text', text: `As traffic grows, ${name} is the first part to reach its limit.` },
  ];
};

/** A draft's verdict in code's words: what it misses, with each figure and its target linked to the check run. */
export function renderVerdict(
  result: ValidResult,
  input: RenderInput,
  /** What the verdict is about. */
  subject: 'draft' | 'design' = 'draft',
  /** Needed components that get almost no traffic, so no figure includes them. */
  idle: readonly string[] = [],
): RenderedSegment[] {
  const failed = input.issued.filter((c) => c.comparator === 'violates').map((c) => c.claimId);
  const say = (text: string): RenderedSegment[] => [{ kind: 'text', text }];
  const names = idle.map((id) => input.names?.[id] ?? id).join(', ');
  const caution =
    idle.length === 0
      ? []
      : say(
          ` Almost no customer traffic reaches ${names}, so the real load and cost may be higher than shown.`,
        );
  if (failed.length > 0) {
    return [
      ...say(`This ${subject} does not meet every target.`),
      ...figuresOf(failed, input),
      ...(result.verdict.checks.some((c) => c.check === 'budget' && c.status === 'FAIL')
        ? spaced(renderLargestCost(result, input))
        : []),
      ...spaced(renderFirstLimit(result, input)),
      ...caution,
    ];
  }
  return [
    ...(result.verdict.overall === 'FEASIBLE'
      ? say(`This ${subject} meets every target the engine checks.`)
      : say('A price is missing, so the budget could not be checked.')),
    ...spaced(renderFirstLimit(result, input)),
    ...caution,
  ];
}

/** `/comparison/deltas/6` → the claim of that stored delta. */
function effectClaim(
  set: ScenarioSet,
  pointer: string | undefined,
  issued: readonly IssuedClaim[],
): string[] {
  const index = /^\/comparison\/deltas\/(\d+)$/.exec(pointer ?? '')?.[1];
  const delta = index === undefined ? undefined : set.comparison.deltas[Number(index)];
  return delta === undefined ? [] : claimOf(issued, delta.deltaId);
}
const claimOf = (issued: readonly IssuedClaim[], deltaId: string): string[] =>
  issued
    .filter((c) => c.operand.kind === 'delta' && c.operand.deltaId === deltaId)
    .map((c) => c.claimId);

/** The recommendation, stored next step, missing prices or blocked options, each figure linked to its runs. */
export function renderDecision(set: ScenarioSet, input: RenderInput): RenderedSegment[] {
  const { comparison } = set;
  const name = (id: string) => input.names?.[id] ?? id;
  const say = (text: string): RenderedSegment[] => [{ kind: 'text', text }];
  const figures = (claimIds: readonly string[]) => figuresOf(claimIds, input);
  const checks = (optionId: string, comparator?: 'violates') =>
    input.issued
      .filter(
        (c) =>
          c.optionId === optionId &&
          (c.comparator === 'violates' || (!comparator && c.comparator === 'meets')),
      )
      .map((c) => c.claimId);

  switch (comparison.outcome) {
    case 'recommended': {
      const best = comparison.recommendation?.optionId ?? '';
      const costs = comparison.deltas
        .filter((d) => d.metric === 'monthlyCost' && [d.fromOptionId, d.toOptionId].includes(best))
        .flatMap((d) => claimOf(input.issued, d.deltaId));
      return [...say(`Recommended: ${name(best)}.`), ...figures([...costs, ...checks(best)])];
    }
    case 'no_fit': {
      const { noFit } = comparison;
      if (!noFit) return say('No option meets every target.');
      const { action, closestOptionId } = noFit;
      return [
        ...say(`No option meets every target. The closest is ${name(closestOptionId)}.`),
        ...figures(checks(closestOptionId, 'violates')),
        ...(action.kind === 'run_architect'
          ? say(' Next step: ask the AI Architect to search for a design that meets the targets.')
          : [
              ...say(` Next step: ${moveText(action.moveId, name(action.nodeId))}.`),
              ...figures(effectClaim(set, action.effectPointer, input.issued)),
            ]),
      ];
    }
    case 'withheld': {
      const missing = new Set(
        comparison.withheld?.priceIssues.map(({ item, nodeId }) =>
          nodeId === undefined ? item : `${item} (${name(nodeId)})`,
        ),
      );
      return say(
        `No recommendation: a price is missing, so the options cannot be ranked. Missing: ${[...missing].join(', ')}.`,
      );
    }
    case 'all_blocked':
      return say(
        `Every option is blocked. ${set.options
          .flatMap(({ label, blocked }) => (blocked ? [`${label}: ${blocked.message}.`] : []))
          .join(' ')}`.trimEnd(),
      );
  }
}

/** A narrative whose first part is the decision and whose rest is whatever of the answer was accepted. */
export const withDecision = (
  decision: readonly RenderedSegment[],
  answer: RenderedAnswer,
): RenderedAnswer => ({
  ...answer,
  segments: [
    ...decision,
    ...(answer.segments.length === 0
      ? []
      : [{ kind: 'text' as const, text: ' ' }, ...answer.segments]),
  ],
});
