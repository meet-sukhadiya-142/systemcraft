import type {
  AcceptInvitationResponse,
  DeleteWorkspaceResponse,
  AiProviderChoice,
  AiProviderId,
  AiProviderState,
  ProviderKeyResult,
  ArchitectureExport,
  CatalogResponse,
  CreateInvitationRequest,
  CreateInvitationResponse,
  CreateProjectResponse,
  EffectiveSettingsResponse,
  FindingsResponse,
  ImportResponse,
  InvitationPreview,
  JudgeSessionRequest,
  ListAuditResponse,
  ListInvitationsResponse,
  ListProjectsResponse,
  ListSessionsResponse,
  ListVersionsResponse,
  ListWorkspaceMembersResponse,
  LoginRequest,
  Me,
  AiCheck,
  Meta,
  Readyz,
  PreviewBundle,
  ProjectDetail,
  Role,
  SampleId,
  SignupRequest,
  TourId,
  TourStatus,
  VersionDetail,
  Workspace,
  WorkspaceMember,
} from '@systemcraft/domain';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isApiError } from './client';

// TanStack Query keys and hooks for server state. Editor drafts live in the editor store, never here.

export const keys = {
  me: ['me'] as const,
  meta: ['meta'] as const,
  catalog: ['catalog'] as const,
  previewBundle: ['preview-bundle'] as const,
  /** Prefix of every project query, so one invalidation refreshes lists, details and versions. */
  projects: ['projects'] as const,
  /** The active workspace's projects (IAM-02): switching workspace removes every project query. */
  projectList: ['projects', 'list'] as const,
  project: (id: string) => ['projects', id] as const,
  versions: (id: string) => ['projects', id, 'versions'] as const,
  /** G5 findings stored for one saved version (module 10). */
  findings: (id: string, versionId: string) => ['projects', id, 'findings', versionId] as const,
  version: (id: string) => ['versions', id] as const,
  /** Prefix of every workspace query (members, invitations, audit, settings). */
  workspaces: ['workspaces'] as const,
  members: (workspaceId: string) => ['workspaces', workspaceId, 'members'] as const,
  invitations: (workspaceId: string) => ['workspaces', workspaceId, 'invitations'] as const,
  audit: (workspaceId: string) => ['workspaces', workspaceId, 'audit'] as const,
  settings: (workspaceId: string) => ['workspaces', workspaceId, 'settings'] as const,
  /** D-50: the workspace's AI provider (its own Crest or OpenAI key, or the platform's AI). */
  aiProvider: (workspaceId: string) => ['workspaces', workspaceId, 'ai-provider'] as const,
  invitation: (token: string) => ['invitation', token] as const,
  sessions: ['me', 'sessions'] as const,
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
      client.removeQueries({ queryKey: keys.workspaces });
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

/** A free test of the AI connection (the provider's model list). It refreshes `meta`, which shows the result. */
export function useAiCheck() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<AiCheck>('POST', '/api/ai/check'),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.meta }),
  });
}

/** `/readyz`: each readiness check by name. It answers 503 with the same body while not ready, so it is read raw. */
export const useReadyz = () =>
  useQuery({
    queryKey: ['readyz'] as const,
    queryFn: async (): Promise<Readyz> => {
      const response = await fetch('/readyz', { credentials: 'same-origin' });
      return (await response.json()) as Readyz;
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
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

/** The active workspace's projects, most recently edited first; pages follow the server's keyset cursor. */
export const useProjects = (enabled = true) =>
  useInfiniteQuery({
    queryKey: keys.projectList,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<ListProjectsResponse>(
        'GET',
        `/api/projects?limit=${PROJECTS_PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    getNextPageParam: (last) => last.next,
    enabled,
  });

export const useProject = (id: string) =>
  useQuery({
    queryKey: keys.project(id),
    queryFn: () => api<ProjectDetail>('GET', `/api/projects/${id}`),
  });

/** The findings stored for a saved version: the checklist, server-only break-evens and reviewer findings. */
export const useVersionFindings = (projectId: string, versionId: string | undefined) =>
  useQuery({
    queryKey: keys.findings(projectId, versionId ?? 'none'),
    queryFn: () =>
      api<FindingsResponse>(
        'GET',
        `/api/findings?projectId=${encodeURIComponent(projectId)}&versionId=${encodeURIComponent(versionId!)}`,
      ),
    enabled: Boolean(projectId && versionId),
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

/** Soft delete (D-49): the project leaves every list; `useRestoreProject` is its Undo. */
export function useDeleteProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<{ projectId: string; deletedAt: string }>('DELETE', `/api/projects/${id}`),
    onSuccess: (_data, id) => {
      void client.invalidateQueries({ queryKey: keys.projectList });
      // An open editor still observes the project until it navigates away; clearing the cache sooner would
      // make it refetch a project that no longer answers.
      setTimeout(() => client.removeQueries({ queryKey: keys.project(id) }), 1000);
    },
  });
}

export function useRestoreProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<{ project: ProjectDetail['project'] }>('POST', `/api/projects/${id}/restore`),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.projects }),
  });
}

// ── Module 06 workspaces (IAM-07) ──

/**
 * Switches the session's active workspace (IAM-FR-09). Every project query belonged to the old workspace, so
 * they are removed rather than refetched into 404s.
 */
export function useSwitchWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (workspaceId: string) =>
      api<Me>('PUT', '/api/me/active-workspace', { workspaceId }),
    onSuccess: (me) => {
      client.removeQueries({ queryKey: keys.projects });
      client.setQueryData(keys.me, me);
    },
  });
}

/** "Create workspace" asks only for a name; the creator becomes its owner and switches to it. */
export function useCreateWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const workspace = await api<Workspace>('POST', '/api/workspaces', { name });
      return api<Me>('PUT', '/api/me/active-workspace', { workspaceId: workspace.workspaceId });
    },
    onSuccess: (me) => {
      client.removeQueries({ queryKey: keys.projects });
      client.setQueryData(keys.me, me);
    },
  });
}

/**
 * ADM-04 (D-51): the owner deletes a workspace by typing its name. The server moves this session to another
 * workspace, so the cache of the deleted one is dropped and the new active workspace is loaded.
 */
export function useDeleteWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workspaceId,
      confirmName,
    }: {
      workspaceId: string;
      confirmName: string;
    }) => {
      await api<DeleteWorkspaceResponse>('DELETE', `/api/workspaces/${workspaceId}`, {
        confirmName,
      });
      return api<Me>('GET', '/api/me');
    },
    onSuccess: (me, { workspaceId }) => {
      client.removeQueries({ queryKey: keys.projects });
      client.removeQueries({ queryKey: ['workspaces', workspaceId] });
      client.setQueryData(keys.me, me);
    },
  });
}

export function useRenameWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, name }: { workspaceId: string; name: string }) =>
      api<Workspace>('PATCH', `/api/workspaces/${workspaceId}`, { name }),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.me }),
  });
}

export const useWorkspaceMembers = (workspaceId: string, enabled = true) =>
  useQuery({
    queryKey: keys.members(workspaceId),
    queryFn: () =>
      api<ListWorkspaceMembersResponse>('GET', `/api/workspaces/${workspaceId}/members`),
    enabled,
  });

/** A role change or removal can change what this account may do, so the account refreshes too. */
function useMemberChange<Vars extends { workspaceId: string }, Result>(
  request: (vars: Vars) => Promise<Result>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: keys.members(vars.workspaceId) });
      void client.invalidateQueries({ queryKey: keys.audit(vars.workspaceId) });
      void client.invalidateQueries({ queryKey: keys.me });
    },
  });
}

export const useUpdateWorkspaceMember = () =>
  useMemberChange(
    ({ workspaceId, userId, role }: { workspaceId: string; userId: string; role: Role }) =>
      api<WorkspaceMember>('PATCH', `/api/workspaces/${workspaceId}/members/${userId}`, { role }),
  );

export const useRemoveWorkspaceMember = () =>
  useMemberChange(({ workspaceId, userId }: { workspaceId: string; userId: string }) =>
    api<void>('DELETE', `/api/workspaces/${workspaceId}/members/${userId}`),
  );

export const useInvitations = (workspaceId: string, enabled = true) =>
  useQuery({
    queryKey: keys.invitations(workspaceId),
    queryFn: () =>
      api<ListInvitationsResponse>('GET', `/api/workspaces/${workspaceId}/invitations`),
    enabled,
  });

/** The link is returned once, by this call: the caller shows it with Copy (there is no email delivery). */
export function useCreateInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, ...body }: CreateInvitationRequest & { workspaceId: string }) =>
      api<CreateInvitationResponse>('POST', `/api/workspaces/${workspaceId}/invitations`, body),
    onSuccess: (_data, { workspaceId }) => {
      void client.invalidateQueries({ queryKey: keys.invitations(workspaceId) });
      void client.invalidateQueries({ queryKey: keys.audit(workspaceId) });
    },
  });
}

export function useRevokeInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, invitationId }: { workspaceId: string; invitationId: string }) =>
      api<void>('DELETE', `/api/workspaces/${workspaceId}/invitations/${invitationId}`),
    onSuccess: (_data, { workspaceId }) => {
      void client.invalidateQueries({ queryKey: keys.invitations(workspaceId) });
      void client.invalidateQueries({ queryKey: keys.audit(workspaceId) });
    },
  });
}

/** Public: what `/invite/:token` shows before anyone signs in. */
export const useInvitationPreview = (token: string) =>
  useQuery({
    queryKey: keys.invitation(token),
    queryFn: () => api<InvitationPreview>('GET', `/api/invitations/${encodeURIComponent(token)}`),
    enabled: token.length > 0,
    retry: false,
  });

/** Joins the workspace; the server switches this session to it, so the account is refetched. */
export function useAcceptInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      api<AcceptInvitationResponse>('POST', `/api/invitations/${encodeURIComponent(token)}/accept`),
    onSuccess: async () => {
      client.removeQueries({ queryKey: keys.projects });
      await client.invalidateQueries({ queryKey: keys.me });
    },
  });
}

export const useAudit = (workspaceId: string, enabled = true) =>
  useQuery({
    queryKey: keys.audit(workspaceId),
    queryFn: () => api<ListAuditResponse>('GET', `/api/workspaces/${workspaceId}/audit?limit=50`),
    enabled,
  });

export const useSessions = (enabled = true) =>
  useQuery({
    queryKey: keys.sessions,
    queryFn: () => api<ListSessionsResponse>('GET', '/api/me/sessions'),
    enabled,
  });

export function useRevokeSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api<void>('DELETE', `/api/me/sessions/${sessionId}`),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.sessions }),
  });
}

/** Module 07 ADM-02: the workspace's effective settings (members read; owners and admins change). */
export const useWorkspaceSettings = (workspaceId: string, enabled = true) =>
  useQuery({
    queryKey: keys.settings(workspaceId),
    queryFn: () => api<EffectiveSettingsResponse>('GET', `/api/workspaces/${workspaceId}/settings`),
    enabled,
  });

export function useUpdateWorkspaceSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      workspaceId,
      patch,
      reason,
    }: {
      workspaceId: string;
      patch: Record<string, unknown>;
      reason?: string;
    }) =>
      api<EffectiveSettingsResponse>('PATCH', `/api/workspaces/${workspaceId}/settings`, {
        patch,
        ...(reason ? { reason } : {}),
      }),
    onSuccess: (data, { workspaceId }) => {
      client.setQueryData(keys.settings(workspaceId), data);
      void client.invalidateQueries({ queryKey: keys.audit(workspaceId) });
    },
  });
}

// ── Module 05 Results ──
import type {
  derivationResponseSchema,
  referenceResponseSchema,
  StoredRun,
} from '@systemcraft/domain';

type Output<T extends { _zod: { output: unknown } }> = T['_zod']['output'];
export type ReferenceResponse = Output<typeof referenceResponseSchema>;
export type DerivationResponse = Output<typeof derivationResponseSchema>;

export const resultsKeys = {
  reference: ['reference'] as const,
  run: (runId: string) => ['engine-runs', runId] as const,
  derivation: (runId: string, pointer: string) =>
    ['engine-runs', runId, 'derivations', pointer] as const,
};

/** RES-06: every formula, registry entry, the pricing snapshot summary and the assumptions register. */
export const useReference = () =>
  useQuery({
    queryKey: resultsKeys.reference,
    queryFn: () => api<ReferenceResponse>('GET', '/api/reference'),
    staleTime: Infinity,
  });

/** RES-04: a stored run never changes, so it is fetched once. */
export const engineRunQuery = (runId: string) => ({
  queryKey: resultsKeys.run(runId),
  queryFn: () => api<StoredRun>('GET', `/api/engine/runs/${encodeURIComponent(runId)}`),
  staleTime: Infinity,
});
export const useEngineRun = (runId: string | null) =>
  useQuery({ ...engineRunQuery(runId ?? ''), enabled: Boolean(runId) });

/** RES-04: the derivation of one number of a pinned run, by JSON Pointer. */
export const useRunDerivation = (runId: string | null, pointer: string) =>
  useQuery({
    queryKey: resultsKeys.derivation(runId ?? '', pointer),
    queryFn: () =>
      api<DerivationResponse>(
        'GET',
        `/api/engine/runs/${encodeURIComponent(runId ?? '')}/derivations?pointer=${encodeURIComponent(pointer)}`,
      ),
    enabled: Boolean(runId),
    staleTime: Infinity,
  });

// ── Workspace AI provider keys (module 09 KEY-04, D-50) ──────────────────────────────────────────────
// Keys are write-only: the key a user types goes to the server once and is never read back, cached or kept
// in browser storage; responses carry only its last four characters.

/** The active workspace's AI provider state (every member; owners and admins also get the key summaries). */
export function useAiProvider(workspaceId?: string) {
  const me = useMe().data;
  // Signed out (or a partial `me`): no workspace, so no request.
  const id = workspaceId ?? me?.activeWorkspace?.workspaceId;
  return useQuery({
    queryKey: keys.aiProvider(id ?? 'none'),
    queryFn: () => api<AiProviderState>('GET', `/api/workspaces/${id}/ai-provider`),
    enabled: Boolean(id),
  });
}

const aiProviderBase = (workspaceId: string) => `/api/workspaces/${workspaceId}/ai-provider`;

export function useSaveProviderKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      workspaceId,
      provider,
      apiKey,
      test = true,
    }: {
      workspaceId: string;
      provider: AiProviderId;
      apiKey: string;
      /** False: "Save" without contacting the provider; true: "Save & test". */
      test?: boolean;
    }) =>
      api<ProviderKeyResult>('PUT', `${aiProviderBase(workspaceId)}/keys/${provider}`, {
        apiKey,
        test,
      }),
    onSuccess: (result, { workspaceId }) => {
      client.setQueryData(keys.aiProvider(workspaceId), result.state);
    },
  });
}

export function useCheckProviderKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, provider }: { workspaceId: string; provider: AiProviderId }) =>
      api<ProviderKeyResult>('POST', `${aiProviderBase(workspaceId)}/keys/${provider}/check`),
    onSuccess: (result, { workspaceId }) => {
      client.setQueryData(keys.aiProvider(workspaceId), result.state);
    },
  });
}

export function useRemoveProviderKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, provider }: { workspaceId: string; provider: AiProviderId }) =>
      api<null>('DELETE', `${aiProviderBase(workspaceId)}/keys/${provider}`),
    onSuccess: (_, { workspaceId }) =>
      client.invalidateQueries({ queryKey: keys.aiProvider(workspaceId) }),
  });
}

export function useSetAiProvider() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, active }: { workspaceId: string; active: AiProviderChoice }) =>
      api<AiProviderState>('PUT', aiProviderBase(workspaceId), { active }),
    onSuccess: (state, { workspaceId }) => {
      client.setQueryData(keys.aiProvider(workspaceId), state);
    },
  });
}

/**
 * What AI the active workspace's new jobs use: its own key when one is active, else the platform's AI
 * (`/api/meta`). Screens that say "Simulated AI" or list the available AI levels read this.
 */
export function useAiStatus(): {
  mode: 'live' | 'simulated' | null;
  efforts: AiProviderState['efforts'] | undefined;
  active: AiProviderChoice;
  aiAvailable: boolean;
} {
  const meta = useMeta().data;
  const provider = useAiProvider().data;
  if (provider && provider.active !== 'platform') {
    return {
      mode: provider.mode,
      efforts: provider.efforts,
      active: provider.active,
      aiAvailable: provider.aiAvailable,
    };
  }
  return {
    mode: meta?.aiMode ?? null,
    efforts: meta?.aiEfforts,
    active: 'platform',
    aiAvailable: true,
  };
}
