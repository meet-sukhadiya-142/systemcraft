import type {
  AdvisorPlan,
  AdvisorStep,
  ArchitectureDoc,
  Bundles,
  ClaimCatalogEntry,
  ConceptCatalogEntry,
  Issue,
  PolicyContext,
  ReviewTopic,
  SwapTarget,
} from '@systemcraft/domain';
import { sizingChoices } from '@systemcraft/optimizer';
import { parseQuantities } from '@systemcraft/quality';
import { swapProblem } from '@systemcraft/scenarios';

// AIA-08 (A§10.6 step 2): the model proposes IDs, code decides whether the whole plan may run. One wrong step means
// that nothing runs, including the valid steps before it.

/** The surge chips of the scenario bar, by the name a plan may use. */
export const SURGE_PRESETS: Readonly<Record<string, number>> = { 'surge-3x': 3, 'surge-5x': 5 };
const MAX_MULTIPLIER = 20;

type Tool = AdvisorStep['tool'];
/** `simulate` is in no list: failure tests are the user's to run (module 11 §2.10). */
const ALLOWED: Readonly<Record<AdvisorPlan['intent'], readonly Tool[]>> = {
  out_of_scope: [],
  concept: ['getCards'],
  describe_design: ['describeComponents', 'getArchitecture', 'explainMetric'],
  review_design: ['reviewDesign', 'describeComponents'],
  explain_metric: ['explainMetric', 'getArchitecture', 'getCards'],
  what_if: [
    'runSurge',
    'compareScaling',
    'sizeNode',
    'swapComponent',
    'explainMetric',
    'getArchitecture',
    'getCards',
    'suggestScenarios',
  ],
  compare_options: [
    'runSurge',
    'compareScaling',
    'sizeNode',
    'swapComponent',
    'findCheaper',
    'getArchitecture',
    'getCards',
  ],
  recommend_fix: [
    'runSurge',
    'compareScaling',
    'sizeNode',
    'swapComponent',
    'findCheaper',
    'explainMetric',
    'getArchitecture',
    'getCards',
    'suggestScenarios',
  ],
};
const DESIGN_FREE: ReadonlySet<Tool> = new Set(['getCards']);

/** How people name what a component can be replaced with. */
const REPLACEMENT_WORDS: readonly [target: string, words: RegExp][] = [
  ['nosql.dynamodb', /\b(?:no-?sql|dynamo ?db|dynamo)\b/i],
  ['serverless.lambda', /\b(?:serverless|lambdas?)\b/i],
];
/** Intents that weigh a change; explaining a term or describing the design needs no comparison. */
const WEIGHS: ReadonlySet<AdvisorPlan['intent']> = new Set([
  'what_if',
  'compare_options',
  'recommend_fix',
]);

export interface PlanInputs {
  /** Swaps of this design to something the question names: advice about one has to come from its figures. */
  named: readonly SwapTarget[];
  /** Multipliers the question states, by input ID. */
  inputs: Readonly<Record<string, number>>;
  /** Every component of the design, by ID. */
  components: readonly string[];
  scalable: readonly string[];
  swaps: readonly SwapTarget[];
  claims: readonly ClaimCatalogEntry[];
  concepts: readonly ConceptCatalogEntry[];
  hasDesign: boolean;
}

/** Everything a plan may name for this question and design. */
export function planInputs(
  question: string,
  doc: ArchitectureDoc | null,
  bundles: Bundles,
  claims: readonly ClaimCatalogEntry[],
  concepts: readonly ConceptCatalogEntry[],
  locks: PolicyContext['locks'],
): PlanInputs {
  const inputs = Object.fromEntries(
    parseQuantities(question)
      .filter((q) => q.unit === 'x' && q.value >= 1 && q.value <= MAX_MULTIPLIER)
      .map((q) => [q.inputId, q.value]),
  );
  const swaps: SwapTarget[] = [];
  for (const node of doc?.nodes ?? []) {
    for (const target of ['nosql.dynamodb', 'serverless.lambda', 'loadBalancer.alb'] as const) {
      const swap = { nodeId: node.id, target };
      if (doc && !swapProblem(doc, swap)) swaps.push(swap);
    }
  }
  for (const edge of doc?.edges ?? []) {
    const swap = { edgeId: edge.id, target: 'queueWorker' as const };
    if (doc && edge.mode === 'sync' && edge.carries !== 'reads' && !swapProblem(doc, swap)) {
      swaps.push(swap);
    }
  }
  const wanted = REPLACEMENT_WORDS.filter(([, words]) => words.test(question)).map(([t]) => t);
  return {
    named: swaps.filter((s) => wanted.includes(s.target)),
    inputs,
    components: doc?.nodes.map((n) => n.id) ?? [],
    scalable: doc ? sizingChoices(doc, bundles, locks).map((n) => n.nodeId) : [],
    swaps,
    claims,
    concepts,
    hasDesign: doc !== null,
  };
}

/** A checked plan. Alternatives all start from the base design at one load; equal steps are done once. */
export interface Operations {
  surge: { multiplier: number; mode: 'sustained' | 'burst' } | null;
  scaling: string[];
  swaps: SwapTarget[];
  findCheaper: boolean;
  suggest: boolean;
  claimIds: string[];
  cardIds: string[];
  /** Components to describe, and whether the whole design was asked for. */
  describe: string[];
  whole: boolean;
  topics: ReviewTopic[];
}

export type PlanCheck =
  { ok: true; operations: Operations; needsDesign: boolean } | { ok: false; issues: Issue[] };

type Swap = Extract<AdvisorStep, { tool: 'swapComponent' }>;
const same = (a: SwapTarget, b: SwapTarget | Swap): boolean =>
  a.target === b.target &&
  ('nodeId' in a && 'nodeId' in b
    ? a.nodeId === b.nodeId
    : 'edgeId' in a && 'edgeId' in b && a.edgeId === b.edgeId);

export function checkPlan(plan: AdvisorPlan, known: PlanInputs): PlanCheck {
  const issues: Issue[] = [];
  const operations: Operations = {
    surge: null,
    scaling: [],
    swaps: [],
    findCheaper: false,
    suggest: false,
    claimIds: [],
    cardIds: [],
    describe: [],
    whole: false,
    topics: [],
  };
  const add = <T>(list: T[], item: T, equal = (x: T) => x === item) => {
    if (!list.some(equal)) list.push(item);
  };
  const allowed = ALLOWED[plan.intent];
  plan.steps.forEach((step: AdvisorStep, index) => {
    const bad = (code: string, field: string, message: string, hint: string) =>
      issues.push({
        code,
        severity: 'error',
        ruleId: 'plan',
        message,
        field: `/steps/${index}${field}`,
        hint,
      });
    const { tool } = step;
    if (!allowed.includes(tool)) {
      bad('tool_not_allowed', '/tool', 'Not a tool of this intent', allowed.join(', ') || 'none');
      return;
    }
    // Without a saved, valid design its IDs do not exist; the caller says so instead of asking again.
    if (!known.hasDesign && !DESIGN_FREE.has(tool)) return;
    switch (step.tool) {
      case 'runSurge': {
        const { kind, id } = step.multiplier;
        const from = kind === 'preset' ? SURGE_PRESETS : known.inputs;
        const multiplier = Object.hasOwn(from, id) ? from[id] : undefined;
        if (operations.surge) {
          bad('second_surge', '/tool', 'A plan has one load', 'One runSurge step');
        } else if (multiplier === undefined) {
          bad(
            'unknown_input',
            '/multiplier',
            'Not a multiplier of the data block',
            [
              ...Object.keys(known.inputs).map((i) => `input ${i}`),
              ...Object.keys(SURGE_PRESETS).map((i) => `preset ${i}`),
            ].join(', '),
          );
        } else operations.surge = { multiplier, mode: step.mode };
        return;
      }
      case 'compareScaling':
      case 'sizeNode':
        if (known.scalable.includes(step.nodeId)) add(operations.scaling, step.nodeId);
        else
          bad(
            'unknown_entity',
            '/nodeId',
            'Not a component that can be scaled',
            known.scalable.join(', ') || 'none',
          );
        return;
      case 'swapComponent': {
        const swap = known.swaps.find((s) => same(s, step));
        if (swap) add(operations.swaps, swap, (x) => same(x, swap));
        else
          bad(
            'unknown_swap',
            '',
            'Not a swap of this design',
            known.swaps
              .map((s) => `${'nodeId' in s ? s.nodeId : s.edgeId} to ${s.target}`)
              .join(', ') || 'none',
          );
        return;
      }
      case 'explainMetric':
        if (known.claims.some((c) => c.claimId === step.claimId)) {
          add(operations.claimIds, step.claimId);
        } else
          bad('unknown_claim', '/claimId', 'Not a claim of the data block', 'An id from claims');
        return;
      case 'getCards':
        step.cardIds.forEach((id, i) => {
          if (known.concepts.some((c) => c.cardId === id)) add(operations.cardIds, id);
          else bad('unknown_card', `/cardIds/${i}`, 'Not an approved card', 'An id from cards');
        });
        return;
      case 'findCheaper':
        operations.findCheaper = true;
        return;
      case 'suggestScenarios':
        operations.suggest = true;
        return;
      case 'describeComponents':
        step.nodeIds.forEach((id, i) => {
          if (known.components.includes(id)) add(operations.describe, id);
          else
            bad(
              'unknown_entity',
              `/nodeIds/${i}`,
              'Not a component of this design',
              known.components.join(', ') || 'none',
            );
        });
        return;
      case 'reviewDesign':
        step.topics.forEach((topic) => add(operations.topics, topic));
        return;
      case 'getArchitecture':
        operations.whole = true;
        return;
      case 'simulate':
    }
  });
  const alternatives = operations.scaling.length + operations.swaps.length;
  if (
    issues.length === 0 &&
    known.hasDesign &&
    plan.intent === 'compare_options' &&
    alternatives === 0 &&
    !operations.findCheaper
  ) {
    issues.push({
      code: 'nothing_to_compare',
      severity: 'error',
      ruleId: 'plan',
      message: 'A comparison needs an alternative',
      field: '/steps',
      hint: 'compareScaling, swapComponent or findCheaper',
    });
  }
  const missing = (code: string, message: string, hint: string) =>
    issues.push({ code, severity: 'error', ruleId: 'plan', message, field: '/steps', hint });
  if (issues.length === 0 && known.hasDesign) {
    if (WEIGHS.has(plan.intent) && known.named.length > 0 && operations.swaps.length === 0) {
      missing(
        'replacement_not_compared',
        'The question names a replacement that the plan does not try',
        `compare_options with swapComponent: ${known.named
          .map((s) => `${'nodeId' in s ? s.nodeId : s.edgeId} to ${s.target}`)
          .join(', ')}`,
      );
    }
    if (
      plan.intent === 'describe_design' &&
      operations.describe.length === 0 &&
      !operations.whole
    ) {
      missing(
        'nothing_to_describe',
        'A description needs its components',
        'describeComponents, or getArchitecture for the whole design',
      );
    }
    if (plan.intent === 'review_design' && operations.topics.length === 0) {
      missing('nothing_to_review', 'A review needs its topics', 'reviewDesign');
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    operations,
    needsDesign: plan.steps.some((s) => !DESIGN_FREE.has(s.tool)),
  };
}
