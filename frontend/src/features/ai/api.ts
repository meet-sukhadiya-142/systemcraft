import type {
  AdvisorThreadResponse,
  ScenarioSet,
  ApplyJobRequest,
  ApplyJobResponse,
  DecisionReport,
  PutRequirementRequest,
  PutRequirementResponse,
} from '@systemcraft/domain';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api/client';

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

export const applyJob = (jobId: string, body: ApplyJobRequest) =>
  api<ApplyJobResponse>('POST', `/api/jobs/${enc(jobId)}/apply`, body);

export const putRequirement = (projectId: string, body: PutRequirementRequest) =>
  api<PutRequirementResponse>('PUT', `/api/projects/${enc(projectId)}/requirement`, body);
