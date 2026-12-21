import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { setUnauthenticatedHandler } from '../api/client';
import { queryKeys, useMeta, useSession } from '../api/queries';
import { Footer } from './Footer';
import { SimulatedAiBanner } from './SimulatedAiBanner';

/** The shell around every route: the "Simulated AI" banner, the header and the version footer. */
export function AppLayout() {
  const meta = useMeta();
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const here = useRef(location);
  here.current = location;

  useEffect(() => {
    // An expired session mid-work: go to the login screen and come back here afterwards. Stores keep their state.
    setUnauthenticatedHandler(() => {
      client.setQueryData(queryKeys.session, null);
      const { pathname, search } = here.current;
      if (pathname !== '/login') {
        void navigate(`/login?next=${encodeURIComponent(pathname + search)}`);
      }
    });
    return () => setUnauthenticatedHandler(null);
  }, [client, navigate]);

  return (
    <div className="flex h-dvh flex-col">
      {meta.data?.aiMode === 'simulated' ? <SimulatedAiBanner /> : null}
      <header className="flex h-11 shrink-0 items-center gap-4 border-b px-4">
        <Link to="/" className="font-semibold tracking-tight">
          SystemCraft
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-3 text-sm">
          {session.data ? (
            <>
              <Link to="/" className="hover:underline">
                All projects
              </Link>
              <Link to="/logout" className="hover:underline">
                Log out
              </Link>
            </>
          ) : null}
        </nav>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </main>
      <Footer meta={meta.data} unavailable={meta.isError} />
    </div>
  );
}
