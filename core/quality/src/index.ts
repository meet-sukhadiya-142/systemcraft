// @systemcraft/quality: the deterministic gates. Module 10 owns G4 (coverage) and G5 (the design checklist);
// Module 11 owns G0 (requirement quantities), G6 and G7 (grounding); G8 (trade-off coverage) is module 13's (A§4.4).

export { coverage } from './g4/coverage.js';
export {
  type CompanyKind,
  missingCompanies,
  type NamedCompanies,
  namedCompanies,
} from './g0/companies.js';
export { decidesPayments } from './g0/payments.js';
export { asksForAdmission, asksForFirewall, asksForGatewayFeatures } from './g0/security.js';
export {
  filesOpened,
  messagesAreTheWork,
  peopleShares,
  type StatedShare,
  statedShares,
} from './g0/shares.js';
export {
  type OutsideCalls,
  otherFields,
  outsideCalls,
  wordsNear,
  parseQuantities,
  PEAK_RPS,
  type Quantity,
  unreadFigures,
} from './g0/parse.js';
export {
  checkAnswers,
  crossCheckExtraction,
  type G0Context,
  G0_FIELDS,
  NO_INPUT,
} from './g0/reconcile.js';
export { checklist, compareFindings, severityOf } from './g5/evaluate.js';
export { RULE_IDS, RULES, type Hit, type RuleCheck, type RuleContext } from './g5/rules.js';
export { allowList, proseProblem, type ProseCode } from './g6/prose.js';
export { ground } from './ground.js';
export {
  comparisonsOf,
  factDimensions,
  requiredDimensions,
  type TradeOffCoverage,
  type TradeOffOption,
  tradeOffs,
} from './g8/trade-offs.js';
