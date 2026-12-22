import { lazy, Suspense } from 'react';
import type { AppRoute } from '@/shared/route';
import { EditorSkeleton } from './EditorSkeleton';

// The editor (React Flow, the engine worker client, elkjs) loads only when a project is opened.
const EditorPage = lazy(() => import('./EditorPage').then((m) => ({ default: m.EditorPage })));

export const routes: AppRoute[] = [
  {
    path: '/p/:projectId',
    element: (
      <Suspense fallback={<EditorSkeleton />}>
        <EditorPage />
      </Suspense>
    ),
  },
];
