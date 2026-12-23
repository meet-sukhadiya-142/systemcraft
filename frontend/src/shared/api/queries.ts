import type {
  ArchitectureExport,
  CatalogResponse,
  CreateProjectResponse,
  ImportResponse,
  JudgeSessionRequest,
  ListMembersResponse,
  ListProjectsResponse,
  ListVersionsResponse,
  LoginRequest,
  Me,
  Meta,
  PreviewBundle,
  ProjectDetail,
  SampleId,
  ShareRole,
  SignupRequest,
  TourId,
  TourStatus,
  VersionDetail,
} from '@systemcraft/domain';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isApiError } from './client';

// TanStack Query keys and hooks for server state. Editor drafts live in the editor store, never here.

export type ProjectScope = 'mine' | 'shared';

export const keys = {
  me: ['me'] as const,
  meta: ['meta'] as const,
  catalog: ['catalog'] as const,
  previewBundle: ['preview-bundle'] as const,
  /** Prefix of every project query, so one invalidation refreshes lists, details and versions. */
  projects: ['projects'] as const,
  projectList: (scope: ProjectScope) => ['projects', 'list', scope] as const,
  project: (id: string) => ['projects', id] as const,
  members: (id: string) => ['projects', id, 'members'] as const,
  versions: (id: string) => ['projects', id, 'versions'] as const,
  version: (id: string) => ['versions', id] as const,
};

/** The signed-in account, or `null` when signed out (401 is an answer here, not an error). */
export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api<Me>('GET', '/api/me');
      } catch (error) {
        if (isApiError(error) && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** Signing in or up starts a fresh account context: nothing cached for someone else may leak into it. */
function useEnter<Body>(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Body) => api<Me>('POST', path, body),
    onSuccess: (me) => {
      client.removeQueries({ queryKey: keys.projects });
      client.setQueryData(keys.me, me);
    },
  });
}
export const useSignUp = () => useEnter<SignupRequest>('/api/auth/signup');
/** 06 IAM-FR-13: the judge access code opens the shared Judges guest session (crest only). */
export const useJudgeSession = () => useEnter<JudgeSessionRequest>('/api/session');
export const useSignIn = () => useEnter<LoginRequest>('/api/auth/login');

export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('POST', '/api/auth/logout'),
    onSuccess: () => {
      client.clear();
      client.setQueryData(keys.me, null);
    },
  });
}

/** Saves a tour's state; the cached account updates first so the tour never shows twice. */
export function useUpdateTour() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tour, status }: { tour: TourId; status: TourStatus }) =>
      api<Me>('PATCH', '/api/me/onboarding', { tour, status }),
    onMutate: ({ tour, status }) => {
      client.setQueryData<Me | null>(keys.me, (me) =>
        me ? { ...me, onboarding: { tours: { ...me.onboarding.tours, [tour]: status } } } : me,
      );
    },
    onSuccess: (me) => client.setQueryData(keys.me, me),
  });
}

export const useMeta = () =>
  useQuery({
    queryKey: keys.meta,
    queryFn: () => api<Meta>('GET', '/api/meta'),
    staleTime: Infinity,
  });

export const useCatalog = (enabled = true) =>
  useQuery({
    queryKey: keys.catalog,
    queryFn: () => api<CatalogResponse>('GET', '/api/catalog'),
    staleTime: Infinity,
    enabled,
  });

export const usePreviewBundle = (enabled = true) =>
  useQuery({
    queryKey: keys.previewBundle,
    queryFn: () => api<PreviewBundle>('GET', '/api/preview-bundle'),
    staleTime: Infinity,
    enabled,
  });

export const PROJECTS_PAGE_SIZE = 24;

/** Most recently edited first; each page follows the server's keyset cursor. */
export const useProjects = (scope: ProjectScope = 'mine', enabled = true) =>
  useInfiniteQuery({
    queryKey: keys.projectList(scope),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<ListProjectsResponse>(
        'GET',
        `/api/projects?scope=${scope}&limit=${PROJECTS_PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    getNextPageParam: (last) => last.next,
    enabled,
  });

export const useProject = (id: string) =>
  useQuery({
    queryKey: keys.project(id),
    queryFn: () => api<ProjectDetail>('GET', `/api/projects/${id}`),
  });

export const VERSIONS_PAGE_SIZE = 30;

/** Newest first; each page continues `before` the last version of the previous one. */
export const useVersions = (id: string, enabled = true) =>
  useInfiniteQuery({
    queryKey: keys.versions(id),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<ListVersionsResponse>(
        'GET',
        `/api/projects/${id}/versions?limit=${VERSIONS_PAGE_SIZE}${pageParam ? `&before=${pageParam}` : ''}`,
      ),
    getNextPageParam: (last) => last.next,
    enabled,
  });

export const moveHead = (projectId: string, versionId: string, expectedHeadVersionId: string) =>
  api<{ headVersionId: string; requirementRev: number | null }>(
    'PUT',
    `/api/projects/${projectId}/head`,
    { versionId, expectedHeadVersionId },
  );

export const fetchVersion = (id: string) => api<VersionDetail>('GET', `/api/versions/${id}`);

export function useCreateProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; sample: SampleId | null }) =>
      api<CreateProjectResponse>('POST', '/api/projects', body),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.projects }),
  });
}

/** EDT-09/10: imports an export as a new project (`projectId: null`); Duplicate uses the same route. */
export function useImportProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; file: ArchitectureExport }) =>
      api<ImportResponse>('POST', '/api/import', { projectId: null, ...body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.projects }),
  });
}

/** The server's bundle versions for a one-off export. */
export const fetchMeta = () => api<Meta>('GET', '/api/meta');

export function useRenameProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<{ project: ProjectDetail['project'] }>('PATCH', `/api/projects/${id}`, { name }),
    onSuccess: (_data, { id }) => {
      void client.invalidateQueries({ queryKey: keys.projects });
      void client.invalidateQueries({ queryKey: keys.project(id) });
    },
  });
}

export const useMembers = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: keys.members(projectId),
    queryFn: () => api<ListMembersResponse>('GET', `/api/projects/${projectId}/members`),
    enabled,
  });

/** Sharing changes who sees a project, so the lists and the project itself refresh with the members. */
function useMemberChange<Vars>(request: (vars: Vars) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data, vars) => {
      const { projectId, userId } = vars as { projectId: string; userId?: string };
      // Leaving: this account can no longer read the project, so drop its queries instead of
      // refetching them into 404s.
      if (userId && userId === client.getQueryData<Me | null>(keys.me)?.user.userId) {
        client.removeQueries({ queryKey: keys.project(projectId) });
        void client.invalidateQueries({ queryKey: ['projects', 'list'] });
        return;
      }
      if (data && typeof data === 'object' && 'members' in data)
        client.setQueryData(keys.members(projectId), data);
      else void client.invalidateQueries({ queryKey: keys.members(projectId) });
      void client.invalidateQueries({ queryKey: ['projects', 'list'] });
    },
  });
}

export const useAddMember = () =>
  useMemberChange(
    ({ projectId, email, role }: { projectId: string; email: string; role: ShareRole }) =>
      api<ListMembersResponse>('POST', `/api/projects/${projectId}/members`, { email, role }),
  );

export const useUpdateMember = () =>
  useMemberChange(
    ({ projectId, userId, role }: { projectId: string; userId: string; role: ShareRole }) =>
      api<ListMembersResponse>('PATCH', `/api/projects/${projectId}/members/${userId}`, { role }),
  );

export const useRemoveMember = () =>
  useMemberChange(({ projectId, userId }: { projectId: string; userId: string }) =>
    api<void>('DELETE', `/api/projects/${projectId}/members/${userId}`),
  );
