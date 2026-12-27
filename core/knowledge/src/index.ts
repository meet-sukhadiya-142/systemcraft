// @systemcraft/knowledge (module 10): the reviewed knowledge bundle and the deterministic policy checks built on it.
// Pure: no I/O, clock or randomness. The data lives in ../data and is bundled by static imports (raw.ts).

export { AI_DRAFT_AUTHOR, fragmentShape, fragmentVariants, loadKnowledge } from './load.js';
export type { ExcludedCard, KnowledgeLoad, RawKnowledge } from './load.js';
export { knowledgeDigest } from './digest.js';
export {
  DIMENSION_SET_IDS,
  FACT_DIMENSIONS,
  RUBRIC_VARIANTS,
  SWAP_COVERAGE,
  swapDimensions,
} from './dimensions.js';
export { CAPABILITY_TRAITS, deriveTraits, TRAIT_THRESHOLDS } from './traits.js';
export {
  conceptCatalog,
  EXAMPLE_WEIGHTS,
  knowledgeSubset,
  MAX_EXAMPLES,
  retrieve,
} from './retrieve.js';
export {
  type Eligibility,
  blockedByDesign,
  eligibility,
  policyDigest,
  policyFor,
  proposedPolicy,
} from './policy.js';
export { evaluatePredicate } from './evaluate-predicate.js';
export { PREDICATE_IDS, PREDICATES, type Predicate } from './predicates/index.js';
export type { PredicateContext } from './predicates/context.js';
export {
  APIGW_TO_ALB,
  gatewayEligibility,
  type GatewayEligibility,
  gatewayFeatures,
  gatewayRoute,
} from './predicates/apigw-to-alb.js';
export {
  functionDurationMs,
  type SwapBlocker,
  type SwapGuard,
  swapGuard,
  swapRuleFor,
} from './swap-guard.js';
export { Evidence, fail, notApplicable, pass } from './predicates/outcome.js';
export {
  durableWritePaths,
  entriesWithoutDurableWrites,
  entryToCompute,
  guardGaps,
  syncFromEntry,
  tenantRateLimits,
} from './predicates/requirements.js';
export * from './graph.js';
export {
  defaultRawKnowledge,
  loadDefaultKnowledge,
  SAMPLE_REQUIREMENTS,
  type SampleRequirement,
} from './raw.js';
export {
  ITEMS_PER_FILE,
  type SaidShares,
  RECORD_KB,
  SIDE_PATHS,
  type SidePathKind,
  sidePaths,
  type SystemKind,
  type TrafficUses,
  withTrafficShares,
} from './traffic-shares.js';
