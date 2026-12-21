import { Navigate, createBrowserRouter, type RouteObject } from 'react-router';
import { AppLayout } from './App';
import { LoginPage } from './LoginPage';
import { LogoutRoute } from './LogoutRoute';
import { ProjectPage } from './ProjectPage';
import { RequireSession } from './RequireSession';
import { StartPage } from './StartPage';

// DEV-2 §2 routes. Later days add /p/:projectId/runs/:runId, /p/:projectId/trace/:traceId and /reference.
export const appRoutes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/logout', element: <LogoutRoute /> },
      {
        element: <RequireSession />,
        children: [
          { path: '/', element: <StartPage /> },
          { path: '/p/:projectId', element: <ProjectPage /> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(appRoutes);
}
