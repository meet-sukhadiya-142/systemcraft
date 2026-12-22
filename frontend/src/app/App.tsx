import { useEffect, useState } from 'react';

type Check = 'checking' | 'ok' | 'down';

async function probe(path: string): Promise<Check> {
  try {
    const response = await fetch(path);
    return response.ok ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

const labels: Record<Check, string> = { checking: 'Checking…', ok: 'OK', down: 'Unavailable' };

/** Development shell: proves the web app, the server and the database are connected. */
export function App() {
  const [server, setServer] = useState<Check>('checking');
  const [database, setDatabase] = useState<Check>('checking');

  useEffect(() => {
    void probe('/healthz').then(setServer);
    void probe('/readyz').then(setDatabase);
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
          Database (<code>/readyz</code>):{' '}
          <strong data-testid="database-status">{labels[database]}</strong>
        </li>
      </ul>
    </main>
  );
}
