// @systemcraft/quality: the deterministic gates. Module 10 owns G4 (coverage) and G5 (the design checklist);
// G0, G6 and G7 arrive with module 11 and G8 with module 13 (A§4.4).

export { coverage } from './g4/coverage.js';
export { checklist, compareFindings, severityOf } from './g5/evaluate.js';
export { RULE_IDS, RULES, type Hit, type RuleCheck, type RuleContext } from './g5/rules.js';
