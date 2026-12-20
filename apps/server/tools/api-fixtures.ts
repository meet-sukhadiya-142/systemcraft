import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ErrorEnvelope,
  ValidResult,
  base32Lower,
  type ArchitectureDoc,
  type Bundles,
  type IdPrefix,
  type InputOrigins,
} from '@systemcraft/domain';
import engineResultI1 from '@systemcraft/domain/fixtures/engine-result.i1.json' with { type: 'json' };
import type { EngineModule } from '../src/compute/engine.js';
import { errorEnvelope } from '../src/http/errors.js';
import { LOGIN_FAILURE_LIMIT } from '../src/security/rate-limit.js';
import { diffDocs } from '../src/services/diff.js';
import { derivationOf, graphInvalid } from '../src/services/engine-runs.js';
import { docHashOf } from '../src/services/hash.js';
import { projectNotFound } from '../src/services/project-rows.js';
import { encodeCursor } from '../src/services/projects.js';
import { hasErrors, runResponse, storedRunOf, type RunRow } from '../src/services/runs.js';
import { blankDoc, sampleDoc } from '../src/services/samples.js';
import { buildTestApp, login } from '../test/support/app.js';
import { apiFixtureSchema } from '../test/support/api-fixtures.js';
import { REPOSITORY_ROOT, display, emit, jsonText, run, say } from './shared.js';

// `pnpm fixtures:api` writes fixtures/api/*.json: one request or response sample per shape for E2's mocks (DEV-4
// E4-D1-02 and E4-D1-05), each parsed with its registered schema here and again by the contracts job (CONTRACTS §10
// check 1). IDs, times and the app's clock are fixed, so a rerun writes nothing.
//
// - Routes that need no database are recorded from the app through inject(), served from the repository bundles
//   (E1's loadBundles over the committed D1 data, with the Day 1 knowledge and prompts stand-ins): the reads, and the
//   errors answered without one (unauthenticated, wrong access code, the sixth login attempt's 429, validation, text
//   limit, what-if refused, unknown pricing snapshot). The card sample is the exception: the knowledge stand-in has
//   no card until E4-D2-04, so it is recorded from the labelled fixture card (`*-fixture-d1`, test/support/bundles.ts).
// - Database-backed shapes are composed from the same server functions the routes use (sample and blank documents,
//   document hashes, the diff, run responses, the list cursor and the errors), with E1's engine for issues, hashes
//   and results.
// - The derivation sample is E3's hand-built mock until E1-D3-03: E1's engine stores no derivation yet, so the db rho
//   derivation of packages/domain/fixtures/engine-result.i1.json is resolved against the real catalog the way the
//   route resolves a stored run's. When E1-D3-03 lands, regenerate it from the engine's own run.

const FIXTURES_DIR = join(REPOSITORY_ROOT, 'fixtures', 'api');
const T0 = Date.parse('2026-12-19T09:00:00.000Z');

function at(minutes: number): string {
  return new Date(T0 + minutes * 60_000).toISOString();
}

function fixtureId(prefix: Exclude<IdPrefix, 'bas'>, name: string): string {
  const digest = createHash('sha256').update(`fixture-d1:${name}`, 'utf8').digest();
  return `${prefix}_${base32Lower(digest.subarray(0, 10))}`;
}

/** A stored run's evaluation time is measured; the samples use a fixed one. */
const RUN_DURATION_MS = 6;
const DB_RHO = '/regimes/baseline/nodes/db/rho';

type Fixtures = Map<string, unknown>;
type Repository = { bundles: Bundles; engine: EngineModule };

/** What a verified version of `doc` records from E1's engine: its issues, and its run's result and hashes. */
function verifiedRun({ bundles, engine }: Repository, doc: ArchitectureDoc) {
  const result = engine.evaluate({ doc }, bundles);
  if (!result.valid) {
    throw new Error(`${doc.name} does not evaluate: ${JSON.stringify(result.issues)}`);
  }
  return {
    issues: engine.validate(doc, bundles),
    inputHash: result.inputHash,
    resultHash: result.resultHash,
    result,
  };
}

/** A whole-second UTC time as PostgreSQL prints a timestamptz (`::text`) in a UTC session. */
function pgTimestamp(iso: string): string {
  return iso.replace('T', ' ').replace('.000Z', '+00');
}

/** The document without its traffic source, which E1's validate rejects (V2, no entry node). */
function withoutClient(doc: ArchitectureDoc): ArchitectureDoc {
  const kept = (id: string) => id !== 'client';
  return {
    ...doc,
    nodes: doc.nodes.filter((node) => kept(node.id)),
    edges: doc.edges.filter((edge) => kept(edge.source) && kept(edge.target)),
    layout: Object.fromEntries(Object.entries(doc.layout).filter(([id]) => kept(id))),
  };
}

async function recorded(
  app: FastifyInstance,
  cookie: string,
  method: 'GET' | 'POST',
  url: string,
  status: number,
  payload?: object,
): Promise<unknown> {
  const response = await app.inject({
    method,
    url,
    headers: cookie === '' ? {} : { cookie },
    ...(payload === undefined ? {} : { payload }),
  });
  if (response.statusCode !== status) {
    throw new Error(`${method} ${url} answered ${response.statusCode}, expected ${status}`);
  }
  return response.json();
}

async function routeFixtures(fixtures: Fixtures): Promise<Repository> {
  const { app, bundles, engine } = await buildTestApp();
  try {
    const cookie = await login(app);
    const get = (url: string, status = 200): Promise<unknown> =>
      recorded(app, cookie, 'GET', url, status);
    const { pricing } = bundles.bundles;
    fixtures.set('session-response', await get('/api/session'));
    fixtures.set('health', await get('/healthz'));
    fixtures.set('meta', await get('/api/meta'));
    fixtures.set('catalog', await get('/api/catalog'));
    fixtures.set('capacity', await get('/api/catalog/capacity'));
    fixtures.set('latency', await get('/api/catalog/latency'));
    fixtures.set('pricing', await get(`/api/pricing/${pricing.snapshotId}`));
    fixtures.set('reference', await get('/api/reference'));
    fixtures.set('preview-bundle', await get('/api/preview-bundle'));
    fixtures.set('error.unauthenticated', await recorded(app, '', 'GET', '/api/catalog', 401));
    fixtures.set('error.not-found', await get('/api/pricing/no-such-snapshot', 404));
    fixtures.set(
      'error.text-limit',
      await recorded(app, cookie, 'POST', '/api/projects', 422, {
        name: 'x'.repeat(61),
        sample: null,
      }),
    );
    fixtures.set(
      'error.validation',
      await recorded(app, cookie, 'POST', '/api/projects', 422, { name: '   ', sample: null }),
    );
    // Refused before the project lookup until E1-D4-06, so no database is needed.
    fixtures.set(
      'error.whatif-refused',
      await recorded(app, cookie, 'POST', '/api/engine/runs', 422, {
        projectId: fixtureId('prj', 'project:i1'),
        doc: sampleDoc('I1', 'I1 sample', pricing.snapshotId).doc,
        scenario: { kind: 'whatif', patch: { op: 'cold_cache', nodeId: 'cache' } },
      }),
    );
    return { bundles: bundles.bundles, engine };
  } finally {
    await app.close();
  }
}

/**
 * POST /api/session with a wrong code (401 E_ACCESS_DENIED) until the address has used up its failures, then the
 * next attempt (429 E_RATE_LIMITED). A fresh app counts from zero, and its fixed clock fixes the wait.
 */
async function loginErrorFixtures(fixtures: Fixtures): Promise<void> {
  const { app } = await buildTestApp();
  try {
    const attempt = () =>
      app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { accessCode: 'not-the-access-code' },
      });
    for (let failure = 1; failure <= LOGIN_FAILURE_LIMIT; failure += 1) {
      const denied = await attempt();
      if (denied.statusCode !== 401) {
        throw new Error(`failed login ${failure} answered ${denied.statusCode}, expected 401`);
      }
      if (failure === 1) {
        fixtures.set('error.access-denied', denied.json());
      }
    }
    const limited = await attempt();
    const retryAfterSec = ErrorEnvelope.parse(limited.json()).details[0]?.['retryAfterSec'];
    // CONTRACTS §4: the Retry-After header and details[].retryAfterSec carry the same wait.
    if (
      limited.statusCode !== 429 ||
      typeof retryAfterSec !== 'number' ||
      limited.headers['retry-after'] !== String(retryAfterSec)
    ) {
      throw new Error(`the sixth login attempt answered ${limited.statusCode}: ${limited.body}`);
    }
    fixtures.set('error.rate-limited', limited.json());
  } finally {
    await app.close();
  }
}

/** The card route, served from the labelled fixture card: the D1 knowledge stand-in has none (E4-D2-04). */
async function cardFixture(fixtures: Fixtures): Promise<void> {
  const { app, bundles } = await buildTestApp({ fixtures: true });
  try {
    const cookie = await login(app);
    const cardId = bundles.knowledge.cards[0]?.cardId ?? 'missing';
    fixtures.set(
      'card',
      await recorded(app, cookie, 'GET', `/api/knowledge/cards/${encodeURIComponent(cardId)}`, 200),
    );
  } finally {
    await app.close();
  }
}

function composedFixtures(fixtures: Fixtures, repository: Repository): void {
  const { bundles, engine } = repository;
  const { snapshotId } = bundles.pricing;
  const projectId = fixtureId('prj', 'project:i1');
  const blankProjectId = fixtureId('prj', 'project:blank');
  const v1 = fixtureId('ver', 'version:i1:1');
  const v2 = fixtureId('ver', 'version:i1:2');
  const pendingVersion = fixtureId('ver', 'version:i1:pending');
  const blankVersion = fixtureId('ver', 'version:blank:1');
  const run1 = fixtureId('run', 'run:i1:1');
  const run2 = fixtureId('run', 'run:i1:2');

  const name = 'I1 sample';
  const sample = sampleDoc('I1', name, snapshotId);
  const doc1 = sample.doc;
  const doc2: ArchitectureDoc = {
    ...doc1,
    nodes: doc1.nodes.map((node) =>
      node.id === 'app'
        ? { ...node, label: 'App tier', config: { ...node.config, replicas: 6 } }
        : node,
    ),
  };
  const {
    issues: issues1,
    inputHash: input1,
    resultHash: result1,
    result: evaluated1,
  } = verifiedRun(repository, doc1);
  const { issues: issues2, inputHash: input2, resultHash: result2 } = verifiedRun(repository, doc2);
  const origins2: InputOrigins = { ...sample.inputOrigins, '/workload/rps': 'user' };
  const blank = blankDoc(blankProjectId, 'Untitled', snapshotId);
  const blankIssues = engine.validate(blank.doc, bundles);
  const changeSummary = 'Scale the app tier to 6 replicas';

  fixtures.set('session-request', { accessCode: 'example-access-code' });
  fixtures.set('create-project-request.blank', { name: 'Untitled', sample: null });
  fixtures.set('create-project-request.sample-i1', { name, sample: 'I1' });
  fixtures.set('create-project-response.sample-i1', {
    project: { projectId, name, accessScope: 'team', headVersionId: v1, createdAt: at(0) },
    version: {
      versionId: v1,
      docHash: docHashOf(doc1),
      issues: issues1,
      state: 'verified',
      inputHash: input1,
      runId: run1,
      resultHash: result1,
    },
  });
  fixtures.set('create-project-response.blank', {
    project: {
      projectId: blankProjectId,
      name: 'Untitled',
      accessScope: 'team',
      headVersionId: blankVersion,
      createdAt: at(1),
    },
    version: {
      versionId: blankVersion,
      docHash: docHashOf(blank.doc),
      issues: blankIssues,
      state: 'invalid',
      inputHash: null,
      runId: null,
      resultHash: null,
    },
  });
  const listed = [
    { projectId, name, accessScope: 'team', headVersionId: v2, updatedAt: at(5) },
    {
      projectId: blankProjectId,
      name: 'Untitled',
      accessScope: 'team',
      headVersionId: blankVersion,
      updatedAt: at(1),
    },
  ];
  fixtures.set('list-projects', { projects: listed, next: null });
  // The same list a page at a time (`?limit=1`, then `?limit=1&cursor=<next>`). The cursor holds the page's last
  // updated_at as PostgreSQL prints it, and its ID.
  fixtures.set('list-projects.page1', {
    projects: listed.slice(0, 1),
    next: encodeCursor(pgTimestamp(at(5)), projectId),
  });
  fixtures.set('list-projects.page2', { projects: listed.slice(1), next: null });
  fixtures.set('get-project.i1', {
    project: {
      projectId,
      name,
      accessScope: 'team',
      headVersionId: v2,
      createdAt: at(0),
      updatedAt: at(5),
    },
    head: {
      versionId: v2,
      state: 'verified',
      runId: run2,
      resultHash: result2,
      origin: 'user',
      createdAt: at(5),
    },
    requirement: null,
    coverage: null,
  });
  fixtures.set('rename-project-request', { name: 'Checkout v2' });
  fixtures.set('rename-project-response', {
    project: {
      projectId,
      name: 'Checkout v2',
      accessScope: 'team',
      headVersionId: v2,
      updatedAt: at(10),
    },
  });
  fixtures.set('save-version-request.i1', {
    parentId: v1,
    clientRev: 7,
    doc: doc2,
    inputOrigins: origins2,
    changeSummary,
    previewSpans: {
      editorSessionId: 'ed-fixture-d1',
      fromSeq: 3,
      spans: [
        { seq: 3, inputHash: input2, resultHash: result2, durationMs: 14.2, startedAt: at(4) },
      ],
      dropped: 0,
    },
  });
  fixtures.set('saved-version.verified', {
    versionId: v2,
    docHash: docHashOf(doc2),
    issues: issues2,
    clientRev: 7,
    state: 'verified',
    inputHash: input2,
    runId: run2,
    resultHash: result2,
  });
  fixtures.set('saved-version.pending', {
    versionId: pendingVersion,
    docHash: docHashOf(doc2),
    issues: issues2,
    clientRev: 7,
    state: 'pending',
    inputHash: input2,
    runId: null,
    resultHash: null,
    runError: 'E_ENGINE_TIMEOUT',
  });
  fixtures.set('saved-version.invalid', {
    versionId: blankVersion,
    docHash: docHashOf(blank.doc),
    issues: blankIssues,
    state: 'invalid',
    inputHash: null,
    runId: null,
    resultHash: null,
  });
  fixtures.set('list-versions', {
    versions: [
      {
        versionId: v2,
        parentId: v1,
        origin: 'user',
        state: 'verified',
        runId: run2,
        changeSummary,
        jobId: null,
        createdAt: at(5),
      },
      {
        versionId: v1,
        parentId: null,
        origin: 'user',
        state: 'verified',
        runId: run1,
        changeSummary: null,
        jobId: null,
        createdAt: at(0),
      },
    ],
    next: null,
  });
  fixtures.set('version-detail.i1', {
    versionId: v2,
    projectId,
    parentId: v1,
    origin: 'user',
    doc: doc2,
    docHash: docHashOf(doc2),
    inputOrigins: origins2,
    requirementRev: null,
    issues: issues2,
    state: 'verified',
    inputHash: input2,
    runId: run2,
    resultHash: result2,
    jobId: null,
    createdAt: at(5),
  });
  fixtures.set('version-diff', diffDocs(v1, doc1, v2, doc2));
  fixtures.set('set-head-request', { versionId: v1, expectedHeadVersionId: v2 });
  fixtures.set('set-head-response', { headVersionId: v1, requirementRev: null });
  fixtures.set('run-request.version', { projectId, versionId: v2 });
  fixtures.set('run-request.doc', { projectId, doc: doc2 });
  // POST /api/engine/runs {projectId, doc: I1}: the project's first version stored this run, so it is served from the
  // store (`cached`), and GET /api/engine/runs/:runId returns it with its input.
  const storedRun1: RunRow = {
    id: run1,
    projectId,
    inputHash: input1,
    input: { doc: doc1 },
    result: evaluated1,
    resultHash: result1,
    versions: evaluated1.versions,
    durationMs: RUN_DURATION_MS,
    createdAt: new Date(at(0)),
  };
  fixtures.set('run-response.i1', runResponse(storedRun1, true));
  fixtures.set('stored-run.i1', storedRunOf(storedRun1));
  fixtures.set(
    'derivation.db-rho',
    derivationOf(engine, bundles.catalog.capacity, ValidResult.parse(engineResultI1), DB_RHO),
  );
  fixtures.set('ready', {
    status: 'ready',
    checks: { db: 'ok', migrations: 'ok', bundles: 'ok', jobRunner: 'ok', ledgerOpening: 'ok' },
  });
  fixtures.set('error.stale-parent', {
    code: 'E_STALE_PARENT',
    message: `Head moved to ${v2}; reload and replay your edits.`,
    details: [{ field: '/parentId', expected: v2, actual: v1 }],
    nodeId: null,
    edgeId: null,
  });
  fixtures.set('error.head-changed', {
    code: 'E_HEAD_CHANGED',
    message: `Head moved to ${v2}; reload first.`,
    details: [{ field: '/expectedHeadVersionId', expected: v2, actual: v1 }],
    nodeId: null,
    edgeId: null,
  });
  // A project outside the session's scope answers as a missing one (§4: existence is never revealed). 403
  // E_ACCESS_DENIED belongs to team-only actions such as publishing a recording (E4-D5A-02), which no route has yet.
  fixtures.set('error.foreign-project', errorEnvelope(projectNotFound()));
  // POST /api/engine/runs on I1 without its client: E1's validate issues, and no run is stored.
  const invalidIssues = engine.validate(withoutClient(doc1), bundles);
  if (!hasErrors(invalidIssues)) {
    throw new Error('I1 without its client validates; pick another invalid variant');
  }
  fixtures.set('error.graph-invalid', errorEnvelope(graphInvalid(invalidIssues)));
}

run('fixtures:api', async () => {
  const fixtures: Fixtures = new Map();
  composedFixtures(fixtures, await routeFixtures(fixtures));
  await loginErrorFixtures(fixtures);
  await cardFixture(fixtures);
  let fresh = true;
  for (const [name, value] of [...fixtures].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const path = join(FIXTURES_DIR, `${name}.json`);
    const schema = apiFixtureSchema(path);
    if (schema === undefined) {
      throw new Error(`no schema registered for ${display(path)}`);
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      throw new Error(`${display(path)} does not parse: ${parsed.error.message}`);
    }
    fresh = (await emit(path, jsonText(value))) && fresh;
  }
  say(
    `fixtures:api: ${fixtures.size} samples; derivation.db-rho is E3's mock until E1-D3-03, then regenerate it`,
  );
  return fresh;
});
