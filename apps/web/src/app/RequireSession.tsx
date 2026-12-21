import { Navigate, Outlet, useLocation } from 'react-router';
import { errorMessage } from '../api/client';
import { useSession } from '../api/queries';

/** No session → /login, remembering where to come back to. */
export function RequireSession() {
  const session = useSession();
  const location = useLocation();
  if (session.isPending) {
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        Checking your session…
      </p>
    );
  }
  if (session.isError) {
    return (
      <p role="alert" className="p-6 text-sm text-destructive">
        {errorMessage(session.error)}
      </p>
    );
  }
  if (session.data === null) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}
