import type {
  AdvisorThreadResponse,
  Certificate,
  CoverageRecord,
  Finding,
  FindingsResponse,
  PatchFindingRequest,
  ScenarioSet,
  SearchScope,
  ApplyJobRequest,
  ApplyJobResponse,
  DecisionReport,
  PutRequirementRequest,
  PutRequirementResponse,
} from '@systemcraft/domain';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { keys } from '@/shared/api/queries';

const enc = encodeURIComponent;

export const aiKeys = {
  thread: (threadId: string) => ['advisor', 'threads', threadId] as const,
  report: (reportId: string) => ['reports', reportId] as const,
};

export const useThread = (threadId: string | null) =>
  useQuery({
    queryKey: aiKeys.thread(threadId ?? 'none'),
    queryFn: () => api<AdvisorThreadResponse>('GET', `/api/advisor/threads/${enc(threadId!)}`),
    enabled: threadId !== null,
    retry: false,
  });

/** A stored report never changes. */
export const useReport = (reportId: string | null) =>
  useQuery({
    queryKey: aiKeys.report(reportId ?? 'none'),
    queryFn: () => api<DecisionReport>('GET', `/api/reports/${enc(reportId!)}`),
    enabled: reportId !== null,
    staleTime: Infinity,
  });

/** A stored comparison never changes. */
export const useScenarioSet = (scenarioSetId: string | null) =>
  useQuery({
    queryKey: ['scenario-sets', scenarioSetId ?? 'none'],
    queryFn: () => api<ScenarioSet>('GET', `/api/scenarios/${enc(scenarioSetId!)}`),
    enabled: scenarioSetId !== null,
    staleTime: Infinity,
  });

/** What a review was made of. */
export type ReviewTarget = { versionId: string } | { proposalId: string };

/** The design's findings and the state of its newest review. */
export const useFindings = (projectId: string, target: ReviewTarget | null) => {
  const id = !target ? 'none' : 'versionId' in target ? target.versionId : target.proposalId;
  const name = target && 'proposalId' in target ? 'proposalId' : 'versionId';
  return useQuery({
    queryKey: keys.findings(projectId, id),
    queryFn: () =>
      api<FindingsResponse>(
        'GET',
        `/api/findings?projectId=${enc(projectId)}&${name}=${enc(id)}${name === 'versionId' ? '&earlier=true' : ''}`,
      ),
    enabled: target !== null,
    // A review may have been run in another window since this was last read.
    refetchOnMount: 'always',
  });
};

export const patchFinding = (findingId: string, body: PatchFindingRequest) =>
  api<Finding>('PATCH', `/api/findings/${enc(findingId)}`, body);

/** What a search covered; each record never changes. */
const searchRecord = <T>(kind: 'scopes' | 'coverage' | 'certificates', id: string | null) => ({
  queryKey: ['search', kind, id ?? 'none'],
  queryFn: () => api<T>('GET', `/api/search/${kind}/${enc(id!)}`),
  enabled: id !== null,
  staleTime: Infinity,
});
export const useSearchScope = (id: string | null) =>
  useQuery(searchRecord<SearchScope>('scopes', id));
export const useCoverage = (id: string | null) =>
  useQuery(searchRecord<CoverageRecord>('coverage', id));
export const useCertificate = (id: string | null) =>
  useQuery(searchRecord<Certificate>('certificates', id));

export const applyJob = (jobId: string, body: ApplyJobRequest) =>
  api<ApplyJobResponse>('POST', `/api/jobs/${enc(jobId)}/apply`, body);

export const putRequirement = (projectId: string, body: PutRequirementRequest) =>
  api<PutRequirementResponse>('PUT', `/api/projects/${enc(projectId)}/requirement`, body);
