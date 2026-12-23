import { lazy, Suspense } from 'react';
import type { AppRoute } from '@/shared/route';
import { Spinner } from '@/shared/ui';
import { RunDeepLink } from './RunDeepLink';

// The reference page loads on its own, like the editor; the deep link only redirects into the editor.
const ReferencePage = lazy(() =>
  import('./ReferencePage').then((m) => ({ default: m.ReferencePage })),
);

export const routes: AppRoute[] = [
  {
    path: '/reference',
    element: (
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-muted" role="status">
            <Spinner className="mr-2" /> Loading…
          </div>
        }
      >
        <ReferencePage />
      </Suspense>
    ),
  },
  { path: '/p/:projectId/runs/:runId', element: <RunDeepLink /> },
];
