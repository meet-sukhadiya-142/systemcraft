export { backlogRho } from './sizer/backlog.js';
export { applyMove } from './moves/apply-move.js';
export {
  applySizing,
  choiceAt,
  currentSizing,
  type NodeChoices,
  sizingChoices,
  sizingDiff,
  variantOf,
} from './sizer/choices.js';
export { inputHash } from './sizer/assess.js';
export { type ExplicitSizing, sizeAll } from './sizer/size-all.js';
export { declareSpace, legalMoves } from './space/declare.js';
export {
  inputAt,
  lockedPolicy,
  moveProblem,
  positionOf,
  positionsPerBranch,
  totalPositions,
} from './space/positions.js';
export {
  enumerate,
  interrupted,
  nextSlice,
  spaceDigest,
  startRecord,
} from './enumerate/enumerate.js';
export { type CheaperDesign, cheaperDesign } from './alternatives/g10.js';
export { type Certification, certify, type SearchClaim } from './certificate/g9.js';
export { changesOf, winnerProposal } from './alternatives/proposal.js';
export { cheapestWithoutBudget } from './alternatives/without-budget.js';
export { monthlyCost, type Saving, savings } from './savings.js';
