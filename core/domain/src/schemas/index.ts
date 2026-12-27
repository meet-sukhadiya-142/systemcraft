import type { z } from 'zod';
import {
  aiCheckSchema,
  errorEnvelopeSchema,
  healthzSchema,
  metaSchema,
  readyzSchema,
} from './platform.js';
import {
  acceptInvitationResponseSchema,
  createInvitationRequestSchema,
  createInvitationResponseSchema,
  deleteWorkspaceRequestSchema,
  deleteWorkspaceResponseSchema,
  invitationPreviewSchema,
  judgeSessionRequestSchema,
  listAuditResponseSchema,
  listInvitationsResponseSchema,
  listSessionsResponseSchema,
  listWorkspaceMembersResponseSchema,
  listWorkspacesResponseSchema,
  loginRequestSchema,
  meSchema,
  signupRequestSchema,
} from './identity.js';
import { architectureDocSchema, engineInputSchema } from './graph.js';
import { savedVersionSchema, storedRunSchema } from './engine.js';
import {
  createProjectRequestSchema,
  createProjectResponseSchema,
  engineRunRequestSchema,
  engineRunResponseSchema,
  listProjectsResponseSchema,
  previewBundleSchema,
  projectDetailSchema,
  saveVersionRequestSchema,
} from './routes.js';
import { clarificationSchema, confirmedRequirementSchema, g0ReportSchema } from './ai.js';
import {
  claimCatalogEntrySchema,
  groundingContextSchema,
  groundingReportSchema,
  issuedClaimSchema,
} from './claims.js';
import {
  budgetSummarySchema,
  createJobRequestSchema,
  createJobResponseSchema,
  jobEventSchema,
  jobSchema,
  listRecordingsResponseSchema,
  projectTracesResponseSchema,
  promptRecordResponseSchema,
  traceResponseSchema,
  findingsResponseSchema,
} from './jobs.js';
import { effectiveSettingsResponseSchema } from './settings.js';
import { knowledgeCardSchema, policyContextSchema, retrievalManifestSchema } from './knowledge.js';
import { llmFixtureSchema, ratesCardSchema } from './llm.js';
import { decisionReportDetailSchema } from './reports.js';
import {
  aiProviderStateSchema,
  providerKeyResultSchema,
  saveProviderKeyRequestSchema,
} from './providers.js';
import {
  candidateEventSchema,
  certificateSchema,
  compareScenarioRequestSchema,
  coverageRecordSchema,
  scalingScenarioRequestSchema,
  scenarioSetSchema,
  searchScopeSchema,
  surgeScenarioRequestSchema,
  swapScenarioRequestSchema,
} from './scenarios.js';

export * from './platform.js';
export * from './graph.js';
export * from './catalog.js';
export * from './engine.js';
export * from './routes.js';
export * from './identity.js';
export * from './ai.js';
export * from './claims.js';
export * from './jobs.js';
export * from './settings.js';
export * from './knowledge.js';
export * from './llm.js';
export * from './scenarios.js';
export * from './reports.js';
export * from './providers.js';

/**
 * Schema for each fixture in `core/domain/fixtures/api/`, keyed by the file name up to its first dot
 * (`meta.preview.json` → `meta`). CONTRACTS §10 check 1 parses every fixture with its schema; a fixture
 * without an entry here fails the check. Each module adds its keys with its contract PR.
 */
export const apiFixtureSchemas: Record<string, z.ZodType> = {
  'error-envelope': errorEnvelopeSchema,
  healthz: healthzSchema,
  readyz: readyzSchema,
  meta: metaSchema,
  'ai-check': aiCheckSchema,
  'signup-request': signupRequestSchema,
  'login-request': loginRequestSchema,
  'judge-session-request': judgeSessionRequestSchema,
  me: meSchema,
  'architecture-doc': architectureDocSchema,
  'engine-input': engineInputSchema,
  'saved-version': savedVersionSchema,
  'stored-run': storedRunSchema,
  'project-create-request': createProjectRequestSchema,
  'project-create-response': createProjectResponseSchema,
  'project-list': listProjectsResponseSchema,
  'project-detail': projectDetailSchema,
  'version-save-request': saveVersionRequestSchema,
  'engine-run-request': engineRunRequestSchema,
  'engine-run-response': engineRunResponseSchema,
  'preview-bundle': previewBundleSchema,
  // 06 Accounts (IAM-01)
  workspaces: listWorkspacesResponseSchema,
  'workspace-delete-request': deleteWorkspaceRequestSchema,
  'workspace-delete-response': deleteWorkspaceResponseSchema,
  'workspace-members': listWorkspaceMembersResponseSchema,
  'invitation-create-request': createInvitationRequestSchema,
  'invitation-create-response': createInvitationResponseSchema,
  invitations: listInvitationsResponseSchema,
  'invitation-preview': invitationPreviewSchema,
  'invitation-accept-response': acceptInvitationResponseSchema,
  audit: listAuditResponseSchema,
  sessions: listSessionsResponseSchema,
  // 07 Settings (ADM-01)
  settings: effectiveSettingsResponseSchema,
  // 08 Jobs
  requirement: confirmedRequirementSchema,
  'job-create-request': createJobRequestSchema,
  'job-create-response': createJobResponseSchema,
  job: jobSchema,
  'job-event': jobEventSchema,
  budget: budgetSummarySchema,
  trace: traceResponseSchema,
  'project-traces': projectTracesResponseSchema,
  prompt: promptRecordResponseSchema,
  recordings: listRecordingsResponseSchema,
  // 09 AI gateway (LLM-01, LLM-03)
  'rates-card': ratesCardSchema,
  'llm-fixture': llmFixtureSchema,
  // 10 Knowledge (KNW-01, KNW-09)
  'knowledge-card': knowledgeCardSchema,
  'policy-context': policyContextSchema,
  'retrieval-manifest': retrievalManifestSchema,
  findings: findingsResponseSchema,
  // 11 AI draft and Advisor (AIA-01, AIA-06)
  'g0-report': g0ReportSchema,
  clarification: clarificationSchema,
  'issued-claim': issuedClaimSchema,
  'claim-catalog-entry': claimCatalogEntrySchema,
  'grounding-context': groundingContextSchema,
  'grounding-report': groundingReportSchema,
  // 12 Scenarios and optimisation
  'scenario-surge-request': surgeScenarioRequestSchema,
  'scenario-scaling-request': scalingScenarioRequestSchema,
  'scenario-swap-request': swapScenarioRequestSchema,
  'scenario-compare-request': compareScenarioRequestSchema,
  'scenario-set': scenarioSetSchema,
  'candidate-event': candidateEventSchema,
  'search-scope': searchScopeSchema,
  'coverage-record': coverageRecordSchema,
  certificate: certificateSchema,
  // 13 AI decisions (AID-01)
  'decision-report': decisionReportDetailSchema,
  // 09 AI gateway: workspace provider keys (KEY-01, D-50)
  'ai-provider-state': aiProviderStateSchema,
  'provider-key-save-request': saveProviderKeyRequestSchema,
  'provider-key-result': providerKeyResultSchema,
};
