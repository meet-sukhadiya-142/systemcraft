import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// An HTTPS double of an OpenAI-compatible endpoint, signed by a throwaway CA made with openssl per run.

export const SENTINEL_KEY = 'sk-sentinel-0123456789abcdef';

export function hasOpenssl(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Writes a CA and a localhost certificate signed by it; returns the file paths. */
export function makeCertificates(): { dir: string; caFile: string; cert: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sc-llm-tls-'));
  const file = (name: string) => join(dir, name);
  const run = (args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' });
  run([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '2',
    '-subj',
    '/CN=SystemCraft Test CA',
    '-keyout',
    file('ca.key'),
    '-out',
    file('ca.pem'),
  ]);
  writeFileSync(file('ext.cnf'), 'subjectAltName=DNS:localhost,IP:127.0.0.1\n');
  run([
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-subj',
    '/CN=localhost',
    '-keyout',
    file('leaf.key'),
    '-out',
    file('leaf.csr'),
  ]);
  run([
    'x509',
    '-req',
    '-in',
    file('leaf.csr'),
    '-CA',
    file('ca.pem'),
    '-CAkey',
    file('ca.key'),
    '-CAcreateserial',
    '-days',
    '2',
    '-extfile',
    file('ext.cnf'),
    '-out',
    file('leaf.pem'),
  ]);
  return { dir, caFile: file('ca.pem'), cert: file('leaf.pem'), key: file('leaf.key') };
}

export interface Recorded {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export interface ChatReply {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface Double {
  origin: string;
  requests: Recorded[];
  /** Next chat completion reply; default: a short successful answer with usage. */
  reply: ChatReply | null;
  models: string[];
  close(): Promise<void>;
}

export const completion = (
  overrides: {
    content?: string | null;
    finish?: string;
    refusal?: string | null;
    usage?: { prompt_tokens: number; completion_tokens: number } | null;
  } = {},
) => ({
  id: 'chatcmpl-test',
  object: 'chat.completion',
  created: 0,
  model: 'served-model',
  choices: [
    {
      index: 0,
      finish_reason: overrides.finish ?? 'stop',
      message: {
        role: 'assistant',
        content: overrides.content === undefined ? 'pong' : overrides.content,
        refusal: overrides.refusal ?? null,
      },
    },
  ],
  ...(overrides.usage === null
    ? {}
    : { usage: overrides.usage ?? { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } }),
});

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = '';
    req.on('data', (chunk: Buffer) => (data += chunk.toString()));
    req.on('end', () => resolve(data));
  });

export async function startDouble(tls: { cert: string; key: string }): Promise<Double> {
  const state: Double = {
    origin: '',
    requests: [],
    reply: null,
    models: [],
    close: async () => {},
  };
  const server: Server = createServer(
    { cert: readFileSync(tls.cert), key: readFileSync(tls.key) },
    async (req, res) => {
      const raw = await readBody(req);
      state.requests.push({
        method: req.method ?? '',
        path: req.url ?? '',
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
      });
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${SENTINEL_KEY}`) {
        // Like real providers, echo part of the presented key in the message.
        return send(401, {
          error: {
            message: `Incorrect API key provided: ${req.headers.authorization}`,
            code: 'invalid_api_key',
          },
        });
      }
      if (req.method === 'GET' && req.url === '/v1/models') {
        return send(200, {
          object: 'list',
          data: state.models.map((id) => ({ id, object: 'model' })),
        });
      }
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        const reply = state.reply ?? {};
        return send(reply.status ?? 200, reply.body ?? completion(), reply.headers);
      }
      send(404, { error: { message: 'not found' } });
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.origin = `https://localhost:${(server.address() as AddressInfo).port}`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return state;
}
