import { RUBRIC_DIMENSIONS } from '@systemcraft/domain';

// The fact-dimension vocabulary (A§10.4.5, the GD-9 rubric) and which variants each swap comparison needs facts for.
// load.ts rejects a fact whose dimension is not listed; the knowledge CI check reads SWAP_COVERAGE.

const SWAP_DIMENSIONS = {
  relational_nosql: [
    'consistency',
    'schemaRigidity',
    'accessPatternRigidity',
    'scalingModel',
    'hotKeyRisk',
    'effort',
    'costModel',
    'migrationEffort',
  ],
  compute_serverless: [
    'coldStart',
    'concurrencyLimits',
    'executionTimeLimits',
    'costModel',
    'connectionManagement',
    'effort',
  ],
  sync_queue: [
    'userLatency',
    'eventualCompletion',
    'backlog',
    'idempotency',
    'dlqHandling',
    'ordering',
  ],
  vertical_horizontal: [
    'throughputCeiling',
    'costStep',
    'blastRadius',
    'partitioningEffort',
    'resizeDowntime',
  ],
  alb_nlb: ['routingFeatures', 'latency', 'protocols', 'billingUnit', 'wafAuth'],
  apigw_alb: [
    'gatewayCapabilities',
    'routeEquivalence',
    'quotaRemoval',
    'authThrottling',
    'lcuAndIpCost',
  ],
  ondemand_provisioned: ['costModel', 'throttlingRisk', 'effort'],
  common: ['headroom', 'timeAboveLimits', 'windowCost', 'changeRisk'],
} as const;

const GENERAL_DIMENSIONS = [
  'availability',
  'durability',
  'reliability',
  'security',
  'limits',
  'performance',
  'elasticity',
] as const;

export const FACT_DIMENSIONS: ReadonlySet<string> = new Set([
  ...RUBRIC_DIMENSIONS,
  ...Object.values(SWAP_DIMENSIONS).flat(),
  ...GENERAL_DIMENSIONS,
]);

/**
 * Acceptance criterion 4: every dimension of a swap comparison has a fact for each GD-9 variant on both sides
 * (`common` compares engine numbers, so it needs no card facts).
 */
export const SWAP_COVERAGE: readonly {
  comparison: keyof typeof SWAP_DIMENSIONS;
  variants: readonly string[];
}[] = [
  {
    comparison: 'relational_nosql',
    variants: ['rdbms.postgres', 'rdbms.aurora', 'nosql.dynamodb'],
  },
  {
    comparison: 'compute_serverless',
    variants: ['compute.fargate', 'compute.ec2', 'serverless.lambda'],
  },
  { comparison: 'sync_queue', variants: ['queue.sqs'] },
  {
    comparison: 'vertical_horizontal',
    variants: ['rdbms.postgres', 'rdbms.aurora', 'compute.fargate', 'compute.ec2'],
  },
  { comparison: 'alb_nlb', variants: ['loadBalancer.alb', 'loadBalancer.nlb'] },
  { comparison: 'apigw_alb', variants: ['apiGateway.http', 'apiGateway.rest', 'loadBalancer.alb'] },
  { comparison: 'ondemand_provisioned', variants: ['nosql.dynamodb'] },
];

export const swapDimensions = (comparison: keyof typeof SWAP_DIMENSIONS): readonly string[] =>
  SWAP_DIMENSIONS[comparison];

/** GD-9: the variants in P0 swap pairs, which carry a full per-variant rubric. */
export const RUBRIC_VARIANTS: readonly string[] = [
  'rdbms.postgres',
  'rdbms.aurora',
  'nosql.dynamodb',
  'compute.fargate',
  'compute.ec2',
  'serverless.lambda',
  'queue.sqs',
  'loadBalancer.alb',
  'loadBalancer.nlb',
  'apiGateway.http',
  'apiGateway.rest',
];

/** The 8 dimension sets of A§10.4.5 as authored data must match this vocabulary exactly. */
export const DIMENSION_SET_IDS = Object.keys(SWAP_DIMENSIONS);
