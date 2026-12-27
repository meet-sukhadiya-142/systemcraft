import type { GroundingContext, GroundingReport, Issue, ScenarioOption } from '@systemcraft/domain';
import { swapDimensions } from '@systemcraft/knowledge';

// G8 (A§10.4.5): every option needs a substantiated pro and con, and the dimensions its comparison is about are either
// covered or named as missing.

type Comparison = Parameters<typeof swapDimensions>[0];

/** One evaluated option: what it runs and how it differs from the design under comparison. */
export type TradeOffOption = Pick<ScenarioOption, 'optionId' | 'kind' | 'patch'> & {
  nodes: readonly { variant: string; config: Readonly<Record<string, unknown>> }[];
};

const MOVE_COMPARISON: Readonly<Record<string, Comparison>> = {
  make_async_via_queue: 'sync_queue',
  apigw_to_alb: 'apigw_alb',
  dynamo_capacity_mode: 'ondemand_provisioned',
  scale_vertical: 'vertical_horizontal',
  scale_horizontal: 'vertical_horizontal',
  add_read_replicas: 'vertical_horizontal',
};

/** One option runs a component of the first kind where another runs one of the second. */
const REPLACEMENTS: readonly [Comparison, RegExp, RegExp][] = [
  ['relational_nosql', /^rdbms\./, /^nosql\./],
  ['compute_serverless', /^(?:compute|worker\.fargate)/, /^(?:serverless|worker\.lambda)/],
  ['alb_nlb', /^loadBalancer\.alb$/, /^loadBalancer\.nlb$/],
];

/** The comparisons a set of options is about, from its moves, its sizing and the components that differ. */
export function comparisonsOf(options: readonly TradeOffOption[]): Comparison[] {
  const found = new Set<Comparison>();
  for (const { kind, patch } of options) {
    for (const { moveId } of patch?.moves ?? []) {
      const comparison = MOVE_COMPARISON[moveId];
      if (comparison) found.add(comparison);
    }
    if (kind === 'vertical' || kind === 'horizontal' || (patch?.sizing.length ?? 0) > 0) {
      found.add('vertical_horizontal');
    }
  }
  const variants = options.map(({ nodes }) => new Set(nodes.map((n) => n.variant)));
  const only = (own: ReadonlySet<string>, other: ReadonlySet<string>, kind: RegExp) =>
    [...own].some((v) => kind.test(v) && !other.has(v));
  for (const a of variants) {
    for (const b of variants) {
      for (const [comparison, left, right] of REPLACEMENTS) {
        if (only(a, b, left) && only(b, a, right)) found.add(comparison);
      }
      if (only(a, b, /^apiGateway\./) && ![...b].some((v) => v.startsWith('apiGateway.'))) {
        found.add('apigw_alb');
      }
      if (only(a, b, /^queue\./)) found.add('sync_queue');
    }
  }
  const modes = new Set(
    options.flatMap(({ nodes }) =>
      nodes
        .filter((n) => n.variant === 'nosql.dynamodb')
        .map((n) => String(n.config['capacityMode'] ?? 'onDemand')),
    ),
  );
  if (modes.size > 1) found.add('ondemand_provisioned');
  return [...found].sort();
}

/** The dimensions facts must cover. The common set (headroom, window cost…) is the stored comparison's own figures. */
export const factDimensions = (comparisons: readonly Comparison[]): string[] => [
  ...new Set(comparisons.flatMap((c) => swapDimensions(c))),
];

/** Every option with every applicable dimension; the common ones put an option with nothing else under G8 too. */
export const requiredDimensions = (
  options: readonly TradeOffOption[],
): GroundingContext['requiredDimensions'] => {
  const dimensions = [...factDimensions(comparisonsOf(options)), ...swapDimensions('common')];
  return options.flatMap(({ optionId }) =>
    dimensions.map((dimension) => ({ optionId, dimension })),
  );
};

export interface TradeOffCoverage {
  ok: boolean;
  /** One issue per missing side, for a repair. */
  issues: Issue[];
  missingDimensions: { optionId: string; dimension: string }[];
}

export function tradeOffs(
  { accepted, g8 }: Pick<GroundingReport, 'accepted' | 'g8'>,
  required: GroundingContext['requiredDimensions'],
): TradeOffCoverage {
  const issues = g8.flatMap((option) =>
    (['pro', 'con'] as const)
      .filter((side) => !option[side])
      .map((side): Issue => ({
        code: `missing_${side}`,
        severity: 'error',
        ruleId: 'G8',
        message: `Option ${option.optionId} has no substantiated ${side}`,
        field: '/prosCons',
        hint: `Add a ${side} for option ${option.optionId} that cites a fact bound to it in the same dimension`,
      })),
  );
  const engine: ReadonlySet<string> = new Set(swapDimensions('common'));
  const missingDimensions = required.filter(
    ({ optionId, dimension }) =>
      !engine.has(dimension) &&
      !accepted.prosCons.some((p) => p.optionId === optionId && p.dimension === dimension),
  );
  return { ok: issues.length === 0, issues, missingDimensions };
}
