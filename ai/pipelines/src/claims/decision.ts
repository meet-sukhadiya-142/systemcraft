import type {
  ArchitectureDoc,
  FailedCheck,
  IssuedClaim,
  Move,
  MoveId,
  RenderedAnswer,
  RenderedSegment,
  ScenarioSet,
  ValidResult,
} from '@systemcraft/domain';
import { reasonsFor } from './reasons.js';
import { renderAnswer, type RenderInput, unstated } from './render.js';

// AID-FR-02 (A§9.7, §10.7): the decision is the stored comparison's, put into words here. No model output reaches it.

const MOVES: Partial<Record<MoveId, string>> = {
  apigw_to_alb: 'replace {node} with an Application Load Balancer',
  apigw_rest_to_http: 'move {node} to the HTTP API',
  add_read_replicas: 'add a read replica to {node}',
  make_async_via_queue: 'put a queue in front of the writes to {node}',
  scale_horizontal: 'run more of {node}',
  scale_vertical: 'use a larger size for {node}',
  add_cache: 'add a cache in front of {node}',
  dynamo_capacity_mode: 'use provisioned capacity for {node}',
  enable_multi_az: 'run {node} in several zones',
  to_graviton: 'move {node} to the Graviton (arm64) processor',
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

/**
 * Why a missed budget may be out of reach: the largest cost, whether it alone is over the budget, and whether any
 * allowed change is about it. Plain readings of the stored run, not a proof.
 */
export function renderBudgetObstacle(
  result: ValidResult,
  legal: readonly Move[],
  input: RenderInput,
): RenderedSegment[] {
  const missed = result.verdict.checks.some((c) => c.check === 'budget' && c.status === 'FAIL');
  if (!missed || result.cost.status !== 'AVAILABLE') return [];
  const largest = Object.entries(result.cost.byNode).sort(
    ([a, x], [b, y]) => y - x || (a < b ? -1 : 1),
  )[0];
  if (!largest) return [];
  const [nodeId, cost] = largest;
  const over = cost > result.inputs.constraints.monthlyBudgetUsd * 1_000_000;
  const touched = legal.some((m) => m.targetIds.includes(nodeId));
  const say = [
    ...(over ? ['That part alone is over the budget.'] : []),
    ...(touched ? [] : ['None of the changes the Architect can make is about that part.']),
    ...(over && !touched ? ['Check how much traffic really reaches it, or raise the budget.'] : []),
  ];
  return [
    ...renderLargestCost(result, input),
    ...(say.length > 0 ? [{ kind: 'text' as const, text: ` ${say.join(' ')}` }] : []),
  ];
}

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
  /** Figures of the requirement that the design does not stand for: no check covers them. */
  partial = false,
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
      ? say(
          partial
            ? `This ${subject} meets the targets for the figures it uses, but not every figure of your text is among them. The note on the proposal names the others: check them before you rely on this result.`
            : `This ${subject} meets every target the engine checks.`,
        )
      : say('A price is missing, so the budget could not be checked.')),
    ...spaced(renderFirstLimit(result, input)),
    ...caution,
  ];
}

/**
 * A key that one partition cannot serve (A§8.7): no size and no cheaper part changes that. The cure is in how the
 * application writes the key, so it is named and not calculated: splitting a key makes reading all of it cost more.
 */
export function renderBusyKeys(
  result: ValidResult,
  input: RenderInput,
  before: readonly RenderedSegment[] = [],
): RenderedSegment[] {
  const over = (share: number | 'unbounded' | undefined) =>
    share === 'unbounded' || (share !== undefined && share > 0.95);
  const ids = Object.values(result.regimes).flatMap(({ nodes }) =>
    Object.entries(nodes).flatMap(([id, { utilisation }]) =>
      over(utilisation['hotPartitionReads']) || over(utilisation['hotPartitionWrites']) ? [id] : [],
    ),
  );
  const said = before.map((s) => (s.kind === 'text' ? s.text : '')).join('');
  const names = [...new Set(ids)]
    .map((id) => input.names?.[id] ?? id)
    .filter((name) => !said.includes(`${name} has one key`));
  return names.map((name, i) => ({
    kind: 'text',
    text: `${i === 0 ? '' : ' '}${name} has one key that takes more than a single partition can serve, which no size fixes: split that key over several partition keys (write sharding), or cache its reads.`,
  }));
}

/** The parts whose load is why a design misses its throughput target, by name. */
export function renderOverloaded(
  result: ValidResult,
  input: RenderInput,
  before: readonly RenderedSegment[] = [],
): RenderedSegment[] {
  // Where every part has to be healthy, each one that is not breaks the rule, however much room it has left.
  if (result.inputs.constraints.feasibilityMode === 'healthy_only') {
    const failed = result.verdict.checks.some(
      (c) => c.check === 'throughput' && c.status === 'FAIL',
    );
    const ids = Object.values(result.regimes).flatMap(({ nodes }) =>
      Object.entries(nodes).flatMap(([id, { health }]) =>
        health === 'warning' || health === 'critical' ? [id] : [],
      ),
    );
    const names = [...new Set(ids)].map((id) => input.names?.[id] ?? id);
    return failed && names.length > 0
      ? [
          {
            kind: 'text',
            text: `Not healthy, although this design asks every part to be: ${names.join(', ')}.`,
          },
        ]
      : [];
  }
  const parts = [
    ...new Set(
      result.verdict.checks.flatMap((c) =>
        c.check === 'throughput' && c.status === 'FAIL' && c.limiting ? [c.limiting.nodeId] : [],
      ),
    ),
  ].map((id) => input.names?.[id] ?? id);
  if (parts.length === 0) return [];
  const text =
    parts.length === 1
      ? `The overloaded part is ${parts[0]}.`
      : `The overloaded parts are ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
  return [{ kind: 'text', text }, ...spaced(renderBusyKeys(result, input, before))];
}

/** The checks a design fails that `before` does not state yet, with the parts behind them; empty when it says them all. */
export function renderMissed(
  result: ValidResult,
  input: RenderInput,
  before: readonly RenderedSegment[],
): RenderedSegment[] {
  const said = new Set(before.flatMap((s) => (s.kind === 'metric' ? [s.claimId] : [])));
  const missed = input.issued.filter((c) => c.comparator === 'violates' && !said.has(c.claimId));
  // The bill alone already answers a question about the budget.
  const left = missed.filter(
    (c) => c.unit !== 'microUSD' || unstated([c.claimId], input, before).length > 0,
  );
  if (left.length === 0) return [];
  const load = left.some((c) => c.unit === 'ratio') ? renderOverloaded(result, input, before) : [];
  return [
    ...figuresOf(
      left.map((c) => c.claimId),
      input,
    ).slice(1),
    ...spaced(load),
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

/** Whether an earlier option already ran this very design, such as a swap that needed no resizing. */
const repeats = ({ options }: ScenarioSet, optionId: string): boolean => {
  const at = options.findIndex((o) => o.optionId === optionId);
  const runId = options[at]?.runId;
  return runId != null && options.slice(0, at).some((o) => o.runId === runId);
};

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/**
 * Requirements rule every option out. That alone answers nothing, so code says which requirement, and, when no
 * alternative does better than the design as it is, that there is no reason to change it (A§9.7 step 6).
 */
function renderBlocked(set: ScenarioSet, input: RenderInput): RenderedSegment[] {
  const say = (text: string): RenderedSegment[] => [{ kind: 'text', text }];
  const name = (id: string) => input.names?.[id] ?? id;
  const { eligibility, deltas } = set.comparison;
  const failed = (id: string) => eligibility.find((e) => e.optionId === id)?.failedPredicates ?? [];
  const messages = set.options.flatMap(({ label, blocked }) =>
    blocked ? [`${label}: ${blocked.message}.`] : [],
  );
  const now = set.options.find((o) => o.kind === 'baseline' && !o.blocked && o.runId !== null);
  const others = set.options.filter(
    (o) =>
      o.optionId !== now?.optionId && !o.blocked && o.runId !== null && !repeats(set, o.optionId),
  );
  if (!now || others.length === 0) {
    const why = reasonsFor(
      eligibility.flatMap((e) => (messages.length > 0 ? [] : e.failedPredicates)),
    );
    return say(['Every option is blocked.', ...messages, ...why.map(sentence)].join(' '));
  }

  const own = failed(now.optionId);
  const shared = own.filter((id) => others.every((o) => failed(o.optionId).includes(id)));
  const extra = (o: ScenarioSet['options'][number]) =>
    failed(o.optionId).filter((id) => !own.includes(id));
  const number = (value: number | string | null) => (typeof value === 'number' ? value : null);
  /** No better in any respect the engine measured, and no closer to the requirements. */
  const noBetter = others.every((o) => {
    const worse = (a: number | null, b: number | null, lessIsBetter: boolean) =>
      a !== null && b !== null && (lessIsBetter ? a >= b : a <= b);
    return (
      own.every((id) => failed(o.optionId).includes(id)) &&
      !(o.verdict === 'FEASIBLE' && now.verdict !== 'FEASIBLE') &&
      worse(o.totalMicroUsd, now.totalMicroUsd, true) &&
      worse(number(o.systemMaxRps), number(now.systemMaxRps), false) &&
      worse(number(o.e2eMs), number(now.e2eMs), true)
    );
  });
  const costs = deltas
    .filter(
      (d) =>
        d.metric === 'monthlyCost' &&
        d.fromOptionId === now.optionId &&
        others.some((o) => o.optionId === d.toOptionId),
    )
    .flatMap((d) => claimOf(input.issued, d.deltaId));
  const missed = input.issued
    .filter((c) => c.comparator === 'violates' && others.some((o) => o.optionId === c.optionId))
    .map((c) => c.claimId);
  const reasons = reasonsFor(shared.length > 0 ? shared : own);
  return [
    ...say(
      noBetter
        ? `Keep the current design: ${others.map((o) => name(o.optionId).replace(/^(.+) → (.+)$/, 'moving $1 to $2')).join(' and ')} would not make it faster, add capacity or cut the cost.`
        : 'None of these can be recommended yet, because each one breaks a requirement.',
    ),
    ...(reasons.length > 0
      ? say(
          ` ${noBetter ? 'It still needs a change of its own' : 'What is missing'}: ${reasons.join('; ')}.`,
        )
      : []),
    ...messages.flatMap((m) => say(` ${m}`)),
    ...others.flatMap((o) => {
      const more = reasonsFor(extra(o)).filter((r) => !reasons.includes(r));
      return more.length > 0
        ? say(` ${name(o.optionId)} also breaks a requirement: ${more.join('; ')}.`)
        : [];
    }),
    ...figuresOf([...costs, ...missed], input),
    ...say(' If a requirement does not apply, remove it in the Requirements tab and ask again.'),
  ];
}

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
        .filter((d) => !repeats(set, d.fromOptionId === best ? d.toOptionId : d.fromOptionId))
        .flatMap((d) => claimOf(input.issued, d.deltaId));
      const stay = set.options.find((o) => o.optionId === best)?.kind === 'baseline';
      return [
        ...say(stay ? 'Recommended: keep the current design.' : `Recommended: ${name(best)}.`),
        // The difference is what the question is about, so it comes before the checks.
        ...figures(costs),
        ...figures(checks(best)),
      ];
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
      return renderBlocked(set, input);
  }
}

const SWAP_TO: Readonly<Record<string, string>> = {
  'nosql.dynamodb': 'DynamoDB',
  'serverless.lambda': 'Lambda functions',
};

/** What a proved or suggested design changes, by component name; sizes are named without their figures. */
export function changesText(
  moves: readonly Move[],
  resized: readonly string[],
  doc: Pick<ArchitectureDoc, 'nodes' | 'edges'>,
): string {
  const name = (id: string) => {
    const node = doc.nodes.find((n) => n.id === id);
    if (node) return node.label;
    // A queue is put on a connection, in front of the store it leads to.
    const edge = doc.edges.find((e) => e.id === id);
    return doc.nodes.find((n) => n.id === edge?.target)?.label ?? id;
  };
  const parts = moves.map((move) => {
    const site = name(move.targetIds[0] ?? '');
    const to = move.params['target'];
    return move.moveId === 'swap' && typeof to === 'string'
      ? `replace ${site} with ${SWAP_TO[to] ?? to}`
      : moveText(move.moveId, site);
  });
  if (resized.length > 0) parts.push(`resize ${resized.map(name).join(', ')}`);
  return parts.join('; ');
}

export type SearchFinding =
  | {
      status: 'improved';
      changes: string;
      saving: string[];
      compared: string[];
      proposed: string[];
    }
  | { status: 'unchanged'; met: boolean }
  | { status: 'unpriced' }
  | {
      status: 'infeasible';
      limiting: readonly FailedCheck[];
      /** The cheapest design that misses only the budget: its cost, and what it changes. */
      cheapest: { claimIds: string[]; changes: string } | null;
    }
  | {
      status: 'incomplete';
      reason: string;
      found: boolean;
      saving: string[];
      compared: string[];
      proposed: string[];
    };

/** The result in a few sentences, and the figures behind it for a list below them. */
export interface SearchText {
  lead: RenderedSegment[];
  figures: RenderedSegment[];
}

/** The Architect's result in code's words (A§10.8 step 6): only a finished proof speaks of the lowest cost. */
export function renderSearch(finding: SearchFinding, input: RenderInput): SearchText {
  const say = (text: string): RenderedSegment[] => [{ kind: 'text', text }];
  const only = (text: string): SearchText => ({ lead: say(text), figures: [] });
  switch (finding.status) {
    case 'improved':
      return {
        lead: [
          ...say(
            `Proven: the proposed design has the lowest cost of all designs in the searched space. It would ${finding.changes}.`,
          ),
          ...figuresOf(finding.saving, input),
        ],
        figures: figuresOf([...finding.compared, ...finding.proposed], input),
      };
    case 'unchanged':
      return only(
        finding.met
          ? 'No change in the searched space gives a cheaper design that meets every target, so the design stays as it is.'
          : 'The search found no design to propose, so the design stays as it is.',
      );
    case 'unpriced':
      return only(
        'A price of this design is missing, so no saving can be claimed and nothing is proposed.',
      );
    case 'infeasible': {
      const proof = 'Proven: no design in the searched space meets every target.';
      if (finding.cheapest)
        return {
          lead: [
            ...say(`${proof} Only the budget stands in the way.`),
            ...figuresOf(finding.cheapest.claimIds, input),
            ...say(' Raise the budget to at least that, or allow more changes.'),
          ],
          figures: finding.cheapest.changes
            ? say(`The cheapest design would ${finding.cheapest.changes}.`)
            : [],
        };
      // Each check of the closest design, with the component behind it.
      const missed = finding.limiting.map(({ check, limiting }) => {
        const name = limiting && (input.names?.[limiting.nodeId] ?? limiting.nodeId);
        if (name === undefined) return check;
        return check === 'budget' ? `budget (largest cost: ${name})` : `${check} (${name})`;
      });
      return only(
        `${proof}${missed.length > 0 ? ` The closest one still misses: ${[...new Set(missed)].join(', ')}.` : ''} Change a target, or allow more changes.`,
      );
    }
    case 'incomplete':
      return {
        lead: [
          ...say(
            finding.found
              ? 'The search is not finished, so nothing is proven yet. The best design checked so far meets every target, but a cheaper one may exist.'
              : `The search is not finished, so nothing is proven yet. ${finding.reason} No design that meets every target was found so far. Continue the search to finish the proof.`,
          ),
          ...figuresOf(finding.saving, input),
        ],
        figures: figuresOf([...finding.compared, ...finding.proposed], input),
      };
  }
}

/** An idea of the model that the proof does not cover: verified by the engine, and never offered as proven. */
export const renderOutside = (
  changes: string,
  claimIds: readonly string[],
  input: RenderInput,
): RenderedSegment[] => [
  {
    kind: 'text',
    text: `Outside the searched space, the AI also suggested to ${changes}. The engine checked that design and it meets every target, but no proof covers it.`,
  },
  ...figuresOf(claimIds, input),
];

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
