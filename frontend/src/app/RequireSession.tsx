import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useMe } from '@/shared/api/queries';
import { blockingError } from '@/shared/api/refresh';
import { Button, Spinner } from '@/shared/ui';

/** Gate for signed-in routes: waits for the account check, then shows the page or the sign-in screen. */
export function RequireSession({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) {
    return (
      <div className="flex h-full items-center justify-center text-muted" role="status">
        <Spinner className="mr-2" /> Loading…
      </div>
    );
  }
  // A failed refresh of an account already known keeps the page mounted, with its autosave and leave guards.
  if (blockingError(me)) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 text-muted"
        role="alert"
      >
        <p>Cannot reach the server.</p>
        <Button onClick={() => void me.refetch()}>Retry</Button>
      </div>
    );
  }
  if (!me.data)
    return <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}
