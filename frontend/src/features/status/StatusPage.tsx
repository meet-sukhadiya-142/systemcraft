import { useEffect, useState } from 'react';
import type { Meta } from '@systemcraft/domain';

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

/** Development shell: proves the web app, the server and the database are connected. */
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
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 560, margin: '64px auto' }}>
      <h1>SystemCraft</h1>
      <p>Development shell. Features arrive with their module slices.</p>
      <ul aria-label="Service status">
        <li>
          Server (<code>/healthz</code>):{' '}
          <strong data-testid="server-status">{labels[server]}</strong>
        </li>
        <li>
          Database, migrations and bundles (<code>/readyz</code>):{' '}
          <strong data-testid="database-status">{labels[ready]}</strong>
        </li>
        <li>
          Environment (<code>/api/meta</code>):{' '}
          <strong data-testid="environment">
            {meta
              ? `${meta.appEnv}, ${meta.aiMode === 'simulated' ? 'Simulated AI' : 'live AI'}`
              : '—'}
          </strong>
        </li>
      </ul>
    </main>
  );
}
