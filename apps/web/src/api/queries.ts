import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  CreateProjectRequest,
  CreateProjectResponse,
  ProjectListItem,
} from '@systemcraft/domain';
import {
  createProject,
  getCapacity,
  getCatalog,
  getLatency,
  getMeta,
  getProject,
  listProjects,
} from './endpoints';
import { getSession } from './session';

// TanStack Query hooks with the CONTRACTS §5 query keys.

export const queryKeys = {
  session: ['session'] as const,
  meta: ['meta'] as const,
  catalog: ['catalog'] as const,
  capacity: ['catalog', 'capacity'] as const,
  latency: ['catalog', 'latency'] as const,
  projects: ['projects'] as const,
  projectsList: ['projects', 'list'] as const,
  project: (projectId: string) => ['project', projectId] as const,
};

export function useSession() {
  return useQuery({ queryKey: queryKeys.session, queryFn: getSession, retry: false });
}

export function useMeta() {
  return useQuery({ queryKey: queryKeys.meta, queryFn: getMeta, staleTime: Infinity });
}

export function useCatalog() {
  return useQuery({ queryKey: queryKeys.catalog, queryFn: getCatalog, staleTime: 5 * 60_000 });
}

export function useCapacity() {
  return useQuery({ queryKey: queryKeys.capacity, queryFn: getCapacity, staleTime: Infinity });
}

export function useLatency() {
  return useQuery({ queryKey: queryKeys.latency, queryFn: getLatency, staleTime: Infinity });
}

/** One infinite query serves the start screen and the header menu (CONTRACTS §5.4), de-duplicated by projectId. */
export function useProjectsList() {
  const query = useInfiniteQuery({
    queryKey: queryKeys.projectsList,
    queryFn: ({ pageParam }) => listProjects(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
  const seen = new Set<string>();
  const projects: ProjectListItem[] = [];
  for (const page of query.data?.pages ?? []) {
    for (const project of page.projects) {
      if (!seen.has(project.projectId)) {
        seen.add(project.projectId);
        projects.push(project);
      }
    }
  }
  return { ...query, projects };
}

export function invalidateProjects(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.projects });
}

export function useCreateProject() {
  const client = useQueryClient();
  return useMutation<CreateProjectResponse, Error, CreateProjectRequest>({
    mutationFn: createProject,
    onSuccess: () => invalidateProjects(client),
  });
}

export function useProject(projectId: string) {
  return useQuery({ queryKey: queryKeys.project(projectId), queryFn: () => getProject(projectId) });
}
