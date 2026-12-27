// @systemcraft/ai: the AI pipelines (modules 11 and 13). They reach the outside world only through `PipelineDeps`.
export { type DslBase, type DslParse, parseDsl, printDsl } from './context/dsl.js';
export { extractData } from './context/extract.js';
export { topologyData, withComponentFacts } from './context/topology.js';
export { type DraftInputs, draftInputs } from './proposal/inputs.js';
export {
  mapProposal,
  type MapContext,
  type MapResult,
  type RequiredInput,
} from './proposal/map.js';
export { type CheckedDesign, draftSummary, propose } from './proposal/propose.js';
export { layoutOf } from './layout/elk.js';
export { templateFor, type TemplateDraft } from './templates/reference.js';
export { createAdvisorPipeline } from './pipelines/advise.js';
export { createArchitectPipeline } from './pipelines/architect.js';
export { createDraftPipeline } from './pipelines/draft.js';
export { createReportPipeline } from './pipelines/report.js';
export { createReviewPipeline } from './pipelines/review.js';
export { ask, type AskResult, RepairBudget } from './pipelines/repair.js';
export { draftTopology, type TopologyOutcome } from './pipelines/topology.js';
export { loadPrompts, type PromptLibrary, type PromptMessages } from './prompts.js';
export { bindConceptFacts, bindFacts } from './claims/bindings.js';
export { CLAIM_CATALOG_MAX, claimCatalog } from './claims/catalog.js';
export { type ClaimRun, issueClaims } from './claims/issue.js';
export { renderAnswer, renderCited, type RenderInput, renderPrice } from './claims/render.js';
