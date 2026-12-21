import { useEffect, useState } from 'react';
import type { MetaResponse, ReadyResponse } from '@systemcraft/domain';

// Module 01's placeholder page until module 04 delivers the app shell: it proves the dev proxy, the static build and
// the security headers, and shows what the server reports. Everything is rendered as plain text.

type Load<T> =
  { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; message: string };

function useJson<T>(url: string): Load<T> {
  const [load, setLoad] = useState<Load<T>>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    fetch(url, { headers: { accept: 'application/json' } })
      .then(async (response) => {
        const body = (await response.json()) as T;
        if (live) {
          setLoad({ state: 'ok', data: body });
        }
      })
      .catch((error: unknown) => {
        if (live) {
          setLoad({
            state: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => {
      live = false;
    };
  }, [url]);
  return load;
}

const page = {
  fontFamily: 'system-ui, sans-serif',
  maxWidth: 760,
  margin: '40px auto',
  lineHeight: 1.5,
};
const banner = {
  background: '#fff4ce',
  border: '1px solid #e0c060',
  padding: '8px 12px',
  borderRadius: 6,
};
const table = { borderCollapse: 'collapse' as const, marginTop: 8 };
const cell = { border: '1px solid #ddd', padding: '4px 10px', textAlign: 'left' as const };

function Rows({ entries }: { entries: [string, string][] }) {
  return (
    <table style={table}>
      <tbody>
        {entries.map(([name, value]) => (
          <tr key={name}>
            <th style={cell}>{name}</th>
            <td style={cell}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PlatformStatus() {
  const meta = useJson<MetaResponse>('/api/meta');
  const ready = useJson<ReadyResponse>('/readyz');
  return (
    <main style={page}>
      <h1>SystemCraft</h1>
      <p>
        The platform is running. The editor, results and AI screens arrive with their modules; until
        then this page shows what the server reports.
      </p>
      {meta.state === 'ok' && meta.data.aiMode === 'simulated' && (
        <p style={banner}>
          Simulated AI — responses are synthetic and are not evidence of model quality
        </p>
      )}
      <h2>Server</h2>
      {meta.state === 'loading' && <p>Loading /api/meta…</p>}
      {meta.state === 'error' && (
        <p>Cannot reach the API: {meta.message}. Is the server running?</p>
      )}
      {meta.state === 'ok' && (
        <Rows
          entries={[
            ['Environment', meta.data.appEnv],
            ['AI mode', meta.data.aiMode],
            ['Build', `${meta.data.build.sha} (${meta.data.build.builtAt})`],
            ...Object.entries(meta.data.versions).map(([name, version]): [string, string] => [
              `Version: ${name}`,
              version,
            ]),
          ]}
        />
      )}
      <h2>Readiness</h2>
      {ready.state === 'ok' && (
        <Rows
          entries={[
            ['Status', ready.data.status],
            ...Object.entries(ready.data.checks).map(([name, value]): [string, string] => [
              name,
              String(value),
            ]),
          ]}
        />
      )}
      {ready.state === 'error' && <p>Cannot read /readyz: {ready.message}</p>}
      <p>
        API documentation: <a href="/docs">/docs</a> (local and preview only)
      </p>
    </main>
  );
}
