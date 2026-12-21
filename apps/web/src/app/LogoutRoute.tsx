import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { errorMessage } from '../api/client';
import { queryKeys } from '../api/queries';
import { logout } from '../api/session';

/** A route, so leaving a project for "Log out" runs the same leave sequence as any other navigation. */
export function LogoutRoute() {
  const client = useQueryClient();
  const [state, setState] = useState<'pending' | 'done' | string>('pending');
  useEffect(() => {
    let cancelled = false;
    logout().then(
      () => {
        client.setQueryData(queryKeys.session, null);
        client.removeQueries({ queryKey: queryKeys.projects });
        if (!cancelled) setState('done');
      },
      (error: unknown) => {
        if (!cancelled) setState(errorMessage(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client]);
  if (state === 'done') {
    return <Navigate to="/login" replace />;
  }
  return (
    <p role={state === 'pending' ? 'status' : 'alert'} className="p-6 text-sm">
      {state === 'pending' ? 'Logging out…' : state}
    </p>
  );
}
