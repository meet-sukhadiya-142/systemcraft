import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { startCommand, stopTree } from './child.js';
import { localEnv } from './env-file.js';
import { REPO_ROOT } from './paths.js';

// `pnpm run check:api` (PLT-13): the API test scenarios of the setup guide (docs/SETUP-GUIDE.md §2.6), the same on
// macOS, Linux and Windows. It uses a server already listening on 127.0.0.1:$PORT (for example under `pnpm dev`);
// otherwise it starts one from source, runs the scenarios and stops it. The root script wraps it in with-db.ts, so the
// embedded PostgreSQL is started too when needed. Each scenario prints pass or fail; any failure exits 1. Every run
// adds three projects ("check:api …") to your own scope; `pnpm db:reset` clears them. It prints no secret and no cookie.
//
// The engine is the labelled stand-in until module 03 ships (backend/src/core/compute/fixture-engine.ts): the I1 sample
// gets the recorded I1 result, any other valid design is saved `pending` with E_UNAVAILABLE.

const env = localEnv();
const port = Number(env['PORT'] ?? '3000');
const BASE = `http://127.0.0.1:${port}`;
const READY_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 25_000;

type Reply = { status: number; headers: Headers; body: unknown };
type Json = Record<string, unknown>;

class CheckFailed extends Error {}

let cookie = '';
let failures = 0;

async function call(method: string, path: string, body?: unknown, raw?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== '') {
    headers['cookie'] = cookie;
  }
  if (body !== undefined || raw !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    // Not JSON (for example the SPA's index.html): keep the text.
  }
  return { status: response.status, headers: response.headers, body: parsed };
}

function field(value: unknown, path: string): unknown {
  let current = value;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Json)[key];
  }
  return current;
}

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw new CheckFailed(message);
  }
}

function expectStatus(reply: Reply, status: number, code?: string): void {
  const actualCode = field(reply.body, 'code');
  expect(
    reply.status === status && (code === undefined || actualCode === code),
    `expected ${status}${code === undefined ? '' : ` ${code}`}, got ${reply.status}${
      typeof actualCode === 'string' ? ` ${actualCode}` : ''
    }`,
  );
}

async function scenario(id: string, title: string, run: () => Promise<string>): Promise<void> {
  try {
    const detail = await run();
    console.log(`  ✓ ${id} ${title}: ${detail}`);
  } catch (error) {
    failures += 1;
    const reason = error instanceof Error ? error.message : String(error);
    console.log(`  ✗ ${id} ${title}: ${reason}`);
  }
}

async function serverIsUp(): Promise<boolean> {
  try {
    return (await fetch(`${BASE}/healthz`, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

/** Starts the server from source (as `pnpm dev` does, without watching), keeping its last output lines for errors. */
function startServer(output: string[]): ChildProcess {
  const child = startCommand(
    'pnpm',
    ['--silent', 'exec', 'tsx', '--env-file-if-exists=../.env', 'src/main.ts'],
    {
      cwd: join(REPO_ROOT, 'backend'),
      env: { ...process.env, LOG_LEVEL: process.env['LOG_LEVEL'] ?? 'warn' },
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk: Buffer) => {
      output.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      output.splice(0, Math.max(0, output.length - 40));
    });
  }
  return child;
}

async function waitForReady(child: ChildProcess | null): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let last = 'no answer';
  while (Date.now() < deadline) {
    if (child !== null && child.exitCode !== null) {
      throw new CheckFailed(`the server exited with code ${child.exitCode} before it was ready`);
    }
    try {
      const reply = await call('GET', '/readyz');
      if (reply.status === 200) {
        return;
      }
      last = `/readyz ${reply.status} ${JSON.stringify(field(reply.body, 'checks'))}`;
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new CheckFailed(
    `the server was not ready within ${READY_TIMEOUT_MS / 1000} s (${last}); run pnpm run doctor`,
  );
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const exited = new Promise<void>((done) => child.once('exit', () => done()));
  stopTree(child, 'SIGTERM');
  const timer = setTimeout(() => stopTree(child, 'SIGKILL'), STOP_TIMEOUT_MS);
  await exited;
  clearTimeout(timer);
}

async function scenarios(accessCode: string): Promise<void> {
  let projectId = '';
  let versionId = '';
  let runId = '';
  let doc: Json | null = null;
  let pendingVersionId = '';

  console.log('\nHealth and configuration');
  await scenario('S1', 'Liveness', async () => {
    const reply = await call('GET', '/healthz');
    expectStatus(reply, 200);
    expect(field(reply.body, 'status') === 'ok', 'status is not ok');
    return 'GET /healthz → 200 {"status":"ok"}';
  });
  await scenario('S2', 'Readiness', async () => {
    const reply = await call('GET', '/readyz');
    expectStatus(reply, 200);
    return `GET /readyz → 200 ready, checks ${JSON.stringify(field(reply.body, 'checks'))}`;
  });
  await scenario('S3', 'Build and versions (simulated AI)', async () => {
    const reply = await call('GET', '/api/meta');
    expectStatus(reply, 200);
    expect(field(reply.body, 'aiMode') === 'simulated', 'aiMode is not "simulated"');
    return `aiMode simulated, engine ${String(field(reply.body, 'versions.engine'))}, catalog ${String(
      field(reply.body, 'versions.catalog'),
    )}`;
  });
  await scenario('S4', 'Security headers', async () => {
    const reply = await call('GET', '/api/meta');
    const csp = reply.headers.get('content-security-policy') ?? '';
    expect(csp.includes("default-src 'self'"), 'no Content-Security-Policy');
    expect(reply.headers.get('x-content-type-options') === 'nosniff', 'no X-Content-Type-Options');
    expect(reply.headers.get('x-request-id') !== null, 'no X-Request-Id');
    return 'Content-Security-Policy, X-Content-Type-Options and X-Request-Id are set';
  });

  console.log('\nAccess code session');
  await scenario('S5', 'A protected route without a session', async () => {
    expectStatus(await call('GET', '/api/projects'), 401, 'E_UNAUTHENTICATED');
    return 'GET /api/projects → 401 E_UNAUTHENTICATED';
  });
  await scenario('S6', 'A wrong access code', async () => {
    expectStatus(
      await call('POST', '/api/session', { accessCode: 'not-the-access-code' }),
      401,
      'E_ACCESS_DENIED',
    );
    return 'POST /api/session → 401 E_ACCESS_DENIED (1 of 5 failures allowed in 10 minutes)';
  });
  await scenario('S7', 'Log in with APP_ACCESS_CODE from .env', async () => {
    const reply = await call('POST', '/api/session', { accessCode });
    expectStatus(reply, 204);
    const session = reply.headers.getSetCookie().find((value) => value.startsWith('sc_session='));
    expect(session !== undefined, 'no sc_session cookie');
    expect(/;\s*HttpOnly/i.test(session ?? ''), 'the session cookie is not HttpOnly');
    cookie = (session ?? '').split(';')[0] ?? '';
    expectStatus(await call('GET', '/api/session'), 200);
    return '204 with an HttpOnly sc_session cookie; GET /api/session → 200';
  });

  console.log('\nSample I1 and the engine (stand-in until module 03)');
  await scenario('S8', 'Copy the I1 sample', async () => {
    const reply = await call('POST', '/api/projects', { name: 'check:api I1 copy', sample: 'I1' });
    expectStatus(reply, 201);
    projectId = String(field(reply.body, 'project.projectId'));
    versionId = String(field(reply.body, 'version.versionId'));
    runId = String(field(reply.body, 'version.runId'));
    expect(field(reply.body, 'version.state') === 'verified', 'the first version is not verified');
    return `201, project ${projectId}, version ${versionId} verified, run ${runId}`;
  });
  await scenario('S9', 'The I1 result (AGENTS.md reference values)', async () => {
    const reply = await call('GET', `/api/engine/runs/${runId}`);
    expectStatus(reply, 200);
    const rho = field(reply.body, 'result.regimes.baseline.nodes.db.rho');
    const health = field(reply.body, 'result.regimes.baseline.nodes.db.health');
    const total = field(reply.body, 'result.cost.totalMicroUsd');
    const e2eMs = Number(field(reply.body, 'result.regimes.baseline.latency.e2eMs'));
    expect(rho === 0.8 && health === 'warning', `PostgreSQL is ${String(rho)} ${String(health)}`);
    expect(total === 3_341_340_879, `the monthly cost is ${String(total)} micro-USD`);
    expect(Math.round(e2eMs * 100) / 100 === 40.45, `the slowest path is ${e2eMs} ms`);
    return 'PostgreSQL 80% Warning, $3,341.34 a month (3341340879 micro-USD), slowest path 40.45 ms';
  });
  await scenario('S10', 'Run it again (served from the stored run)', async () => {
    const reply = await call('POST', '/api/engine/runs', { projectId, versionId });
    expectStatus(reply, 200);
    expect(field(reply.body, 'cached') === true, 'not cached');
    expect(field(reply.body, 'runId') === runId, 'a different run');
    return 'POST /api/engine/runs → cached: true, same runId';
  });
  await scenario('S11', 'How a number was derived', async () => {
    const pointer = encodeURIComponent('/regimes/baseline/nodes/db/rho');
    const reply = await call('GET', `/api/engine/runs/${runId}/derivations?pointer=${pointer}`);
    expectStatus(reply, 200);
    return 'GET …/derivations?pointer=/regimes/baseline/nodes/db/rho → 200';
  });
  await scenario('S12', 'A changed design (no stand-in result)', async () => {
    const version = await call('GET', `/api/versions/${versionId}`);
    expectStatus(version, 200);
    doc = field(version.body, 'doc') as Json;
    const workload = doc['workload'] as Json;
    workload['rps'] = 1500;
    const reply = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: versionId,
      clientRev: 2,
      doc,
      inputOrigins: { '/workload/rps': 'user' },
    });
    expectStatus(reply, 201);
    pendingVersionId = String(field(reply.body, 'versionId'));
    expect(
      field(reply.body, 'state') === 'pending' && field(reply.body, 'runError') === 'E_UNAVAILABLE',
      `state ${String(field(reply.body, 'state'))}, runError ${String(field(reply.body, 'runError'))}`,
    );
    const run = await call('POST', '/api/engine/runs', {
      projectId,
      versionId: pendingVersionId,
    });
    expectStatus(run, 503, 'E_UNAVAILABLE');
    return 'saved 201 pending E_UNAVAILABLE; an explicit run → 503 E_UNAVAILABLE';
  });
  await scenario('S13', 'A save from a stale parent', async () => {
    const reply = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: versionId,
      clientRev: 3,
      doc,
      inputOrigins: {},
    });
    expectStatus(reply, 409, 'E_STALE_PARENT');
    return '409 E_STALE_PARENT (the head moved)';
  });
  await scenario('S14', 'A blank project', async () => {
    const reply = await call('POST', '/api/projects', { name: 'check:api blank', sample: null });
    expectStatus(reply, 201);
    const issues = (field(reply.body, 'version.issues') ?? []) as Json[];
    expect(field(reply.body, 'version.state') === 'invalid', 'the blank version is not invalid');
    expect(
      issues.some((issue) => issue['code'] === 'E_NO_ENTRY'),
      'no E_NO_ENTRY issue',
    );
    return '201, state invalid with issue E_NO_ENTRY (nothing to evaluate yet)';
  });

  console.log('\nLimits');
  await scenario('S15', 'Text limit (60 code points)', async () => {
    expectStatus(
      await call('POST', '/api/projects', { name: '😀'.repeat(61), sample: null }),
      422,
      'E_TEXT_LIMIT',
    );
    const ok = await call('POST', '/api/projects', { name: '😀'.repeat(60), sample: null });
    expectStatus(ok, 201);
    return '61 emoji → 422 E_TEXT_LIMIT; 60 → 201';
  });
  await scenario('S16', 'Graph limit (100 nodes)', async () => {
    const big = structuredClone(doc ?? {}) as Json;
    const nodes = big['nodes'] as Json[];
    const template = nodes.find((node) => node['id'] === 'app') ?? nodes[0];
    for (let index = nodes.length; index < 101; index += 1) {
      nodes.push({ ...template, id: `extra${index}`, label: `Extra ${index}` });
    }
    const reply = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: pendingVersionId,
      clientRev: 4,
      doc: big,
      inputOrigins: {},
    });
    expectStatus(reply, 413, 'E_GRAPH_TOO_LARGE');
    return '101 nodes → 413 E_GRAPH_TOO_LARGE';
  });
  await scenario('S17', 'Body limit (1 MB)', async () => {
    const raw = JSON.stringify({ name: 'x'.repeat(1_048_576), sample: null });
    expectStatus(await call('POST', '/api/projects', undefined, raw), 413, 'E_PAYLOAD_TOO_LARGE');
    return '1 MB + 1 byte → 413 E_PAYLOAD_TOO_LARGE';
  });

  console.log('\nLog out');
  await scenario('S18', 'Log out (CONTRACTS §5.1: 204 and clears the cookie)', async () => {
    const reply = await call('DELETE', '/api/session');
    expectStatus(reply, 204);
    const cleared = reply.headers.getSetCookie().find((value) => value.startsWith('sc_session='));
    expect(
      cleared !== undefined && /max-age=0|expires=thu, 01 jan 1970/i.test(cleared),
      'the response does not clear the sc_session cookie',
    );
    cookie = '';
    expectStatus(await call('GET', '/api/projects'), 401, 'E_UNAUTHENTICATED');
    return 'DELETE /api/session → 204 and clears sc_session; then GET /api/projects → 401';
  });
}

async function main(): Promise<number> {
  const accessCode = env['APP_ACCESS_CODE'] ?? '';
  if (accessCode === '') {
    console.error(
      '✗ APP_ACCESS_CODE is not set in .env\n  Fix: run the setup script (docs/SETUP-GUIDE.md)',
    );
    return 1;
  }
  let server: ChildProcess | null = null;
  const output: string[] = [];
  if (await serverIsUp()) {
    console.log(`Using the server already running on ${BASE}`);
  } else {
    console.log(`Starting the server on ${BASE} for the checks…`);
    server = startServer(output);
  }
  try {
    await waitForReady(server);
    await scenarios(accessCode);
  } catch (error) {
    failures += 1;
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    if (output.length > 0) {
      console.error(`  Last server output:\n    ${output.join('\n    ')}`);
    }
  } finally {
    if (server !== null) {
      await stopServer(server);
      console.log('\nStopped the server started for the checks');
    }
  }
  console.log(failures === 0 ? '\n✓ All API checks passed' : `\n✗ ${failures} API check(s) failed`);
  return failures === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
