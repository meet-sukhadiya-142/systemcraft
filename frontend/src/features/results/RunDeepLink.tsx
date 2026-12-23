import { Navigate, useParams, useSearchParams } from 'react-router';

/**
 * `/p/:projectId/runs/:runId?pointer=…&vs=…` (RES-FR-15): the link the PDF and AI answers use. It opens
 * the project's editor with the run inspector on that run and pointer; sign-in returns here first.
 */
export function RunDeepLink() {
  const { projectId = '', runId = '' } = useParams();
  const [params] = useSearchParams();
  const next = new URLSearchParams({ run: runId });
  const pointer = params.get('pointer');
  const vs = params.get('vs');
  if (pointer) next.set('pointer', pointer);
  if (vs) next.set('vs', vs);
  return <Navigate replace to={`/p/${encodeURIComponent(projectId)}?${next}`} />;
}
