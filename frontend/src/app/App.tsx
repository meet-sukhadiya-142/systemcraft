import { SearchX, TriangleAlert } from 'lucide-react';
import {
  createBrowserRouter,
  isRouteErrorResponse,
  Link,
  RouterProvider,
  useRouteError,
} from 'react-router';
import { Button, EmptyState, SimulatedAiBanner } from '@/shared/ui';
import { RequireSession } from './RequireSession';
import { routes } from './routes';

const NotFound = () => (
  <EmptyState
    icon={<SearchX className="h-6 w-6" />}
    title="Page not found"
    className="h-full"
    action={
      <Button asChild variant="primary">
        <Link to="/">Go to projects</Link>
      </Button>
    }
  >
    The address does not match any page.
  </EmptyState>
);

/** Replaces React Router's developer error page: a plain message and a way back. */
function RouteError() {
  const error = useRouteError();
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : null;
  return (
    <EmptyState
      icon={<TriangleAlert className="h-6 w-6" />}
      title="Something went wrong"
      className="h-full"
      action={
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <Button asChild>
            <a href="/">Go to projects</a>
          </Button>
        </div>
      }
    >
      The page hit an unexpected error. Edits that were already saved are kept on the server.
      {detail && <span className="mt-2 block font-mono text-xs text-subtle">{detail}</span>}
    </EmptyState>
  );
}

const router = createBrowserRouter([
  ...routes.map((route) => ({
    path: route.path,
    element: route.public ? route.element : <RequireSession>{route.element}</RequireSession>,
    errorElement: <RouteError />,
  })),
  { path: '*', element: <NotFound /> },
]);

export function App() {
  return (
    <div className="flex h-full flex-col">
      <SimulatedAiBanner />
      <div className="min-h-0 flex-1 overflow-auto">
        <RouterProvider router={router} />
      </div>
    </div>
  );
}
