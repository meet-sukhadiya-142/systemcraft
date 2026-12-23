import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Meta } from '@systemcraft/domain';
import { Badge, Logo } from '@/shared/ui';

type Check = 'checking' | 'ok' | 'down';

async function probe(path: string): Promise<Check> {
  try {
    const response = await fetch(path);
    return response.ok ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

async function loadMeta(): Promise<Meta | null> {
  try {
    const response = await fetch('/api/meta');
    return response.ok ? ((await response.json()) as Meta) : null;
  } catch {
    return null;
  }
}

const labels: Record<Check, string> = { checking: 'Checking…', ok: 'OK', down: 'Unavailable' };

function CheckBadge({ state, testId }: { state: Check; testId: string }) {
  const Icon = state === 'ok' ? CheckCircle2 : state === 'down' ? CircleAlert : Loader2;
  return (
    <Badge tone={state === 'ok' ? 'healthy' : state === 'down' ? 'critical' : 'neutral'}>
      <Icon
        aria-hidden
        className={
          state === 'checking' ? 'size-3 animate-spin motion-reduce:animate-none' : 'size-3'
        }
      />
      <span data-testid={testId}>{labels[state]}</span>
    </Badge>
  );
}

function Row({ title, path, children }: { title: string; path: string; children: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <div className="text-sm font-medium text-text">{title}</div>
        <code className="font-mono text-xs text-muted">{path}</code>
      </div>
      {children}
    </li>
  );
}

/** Service status: shows whether the web app, the server and the database are connected. */
export function StatusPage() {
  const [server, setServer] = useState<Check>('checking');
  const [ready, setReady] = useState<Check>('checking');
  const [meta, setMeta] = useState<Meta | null>(null);

  useEffect(() => {
    void probe('/healthz').then(setServer);
    void probe('/readyz').then(setReady);
    void loadMeta().then(setMeta);
  }, []);

  return (
    <div className="flex min-h-full flex-col bg-page">
      <header className="flex h-14 items-center border-b border-line px-5">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-5 py-16">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text">Service status</h1>
          <p className="text-sm text-muted">
            Whether the server, the database and its migrations are up.
          </p>
        </div>
        <ul
          aria-label="Service status"
          className="divide-y divide-line rounded-xl border border-line bg-surface"
        >
          <Row title="Server" path="/healthz">
            <CheckBadge state={server} testId="server-status" />
          </Row>
          <Row title="Database, migrations and bundles" path="/readyz">
            <CheckBadge state={ready} testId="database-status" />
          </Row>
          <Row title="Environment" path="/api/meta">
            <span data-testid="environment" className="text-sm text-text">
              {meta
                ? `${meta.appEnv}, ${meta.aiMode === 'simulated' ? 'Simulated AI' : 'live AI'}`
                : '—'}
            </span>
          </Row>
        </ul>
      </main>
    </div>
  );
}
