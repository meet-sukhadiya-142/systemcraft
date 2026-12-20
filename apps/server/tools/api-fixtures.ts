import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  base32Lower,
  type ArchitectureDoc,
  type Bundles,
  type IdPrefix,
  type InputOrigins,
} from '@systemcraft/domain';
import { diffDocs } from '../src/services/diff.js';
import { docHashOf, sha256Hex } from '../src/services/hash.js';
import { blankDoc, sampleDoc } from '../src/services/samples.js';
import { buildTestApp, login } from '../test/support/app.js';
import { apiFixtureSchema } from '../test/support/api-fixtures.js';
import { engineDouble } from '../test/support/engine.js';
import { REPOSITORY_ROOT, display, emit, jsonText, run, say } from './shared.js';

// `pnpm fixtures:api` writes fixtures/api/*.json: one request or response sample per shape for E2's mocks (DEV-4
// E4-D1-05), each parsed with its registered schema here and again by the contracts job (CONTRACTS §10 check 1).
//
// - Routes that need no database are recorded from the real app through inject(), served from the labelled D1
//   fixture bundles (`*-fixture-d1`) until E1's loadBundles is wired; regenerate then.
// - Database-backed shapes are composed from the same server functions the routes use (sample and blank documents,
//   document hashes, the diff), with deterministic IDs and times. Input and result hashes are labelled placeholders
//   (`sha256("fixture-d1:…")`) until E1's engine computes them.
// - RunResponse, StoredRun and DerivationResponse wait for E3's packages/domain/fixtures/engine-result.i1.json.

const FIXTURES_DIR = join(REPOSITORY_ROOT, 'fixtures', 'api');
const T0 = Date.parse('2026-12-19T09:00:00.000Z');

function at(minutes: number): string {
  return new Date(T0 + minutes * 60_000).toISOString();
}

function fixtureId(prefix: Exclude<IdPrefix, 'bas'>, name: string): string {
  const digest = createHash('sha256').update(`fixture-d1:${name}`, 'utf8').digest();
  return `${prefix}_${base32Lower(digest.subarray(0, 10))}`;
}

function placeholderHash(name: string): string {
  return sha256Hex(`fixture-d1:${name}`);
}

type Fixtures = Map<string, unknown>;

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

async function routeFixtures(fixtures: Fixtures): Promise<Bundles> {
  const { app, bundles } = await buildTestApp();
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
    const cardId = bundles.knowledge.cards[0]?.cardId ?? 'missing';
    fixtures.set('card', await get(`/api/knowledge/cards/${encodeURIComponent(cardId)}`));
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
    return bundles.bundles;
  } finally {
    await app.close();
  }
}

function composedFixtures(fixtures: Fixtures, bundles: Bundles): void {
  const { snapshotId } = bundles.pricing;
  const projectId = fixtureId('prj', 'project:i1');
  const blankProjectId = fixtureId('prj', 'project:blank');
  const v1 = fixtureId('ver', 'version:i1:1');
  const v2 = fixtureId('ver', 'version:i1:2');
  const pendingVersion = fixtureId('ver', 'version:i1:pending');
  const blankVersion = fixtureId('ver', 'version:blank:1');
  const run1 = fixtureId('run', 'run:i1:1');
  const run2 = fixtureId('run', 'run:i1:2');
  const input1 = placeholderHash('input:i1:1');
  const input2 = placeholderHash('input:i1:2');
  const result1 = placeholderHash('result:i1:1');
  const result2 = placeholderHash('result:i1:2');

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
  const origins2: InputOrigins = { ...sample.inputOrigins, '/workload/rps': 'user' };
  const blank = blankDoc(blankProjectId, 'Untitled', snapshotId);
  const blankIssues = engineDouble.validate(blank.doc, bundles);
  const changeSummary = 'Scale the app tier to 6 replicas';

  fixtures.set('session-request', { accessCode: 'example-access-code' });
  fixtures.set('create-project-request.blank', { name: 'Untitled', sample: null });
  fixtures.set('create-project-request.sample-i1', { name, sample: 'I1' });
  fixtures.set('create-project-response.sample-i1', {
    project: { projectId, name, accessScope: 'team', headVersionId: v1, createdAt: at(0) },
    version: {
      versionId: v1,
      docHash: docHashOf(doc1),
      issues: [],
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
  fixtures.set('list-projects', {
    projects: [
      { projectId, name, accessScope: 'team', headVersionId: v2, updatedAt: at(5) },
      {
        projectId: blankProjectId,
        name: 'Untitled',
        accessScope: 'team',
        headVersionId: blankVersion,
        updatedAt: at(1),
      },
    ],
    next: null,
  });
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
    issues: [],
    clientRev: 7,
    state: 'verified',
    inputHash: input2,
    runId: run2,
    resultHash: result2,
  });
  fixtures.set('saved-version.pending', {
    versionId: pendingVersion,
    docHash: docHashOf(doc2),
    issues: [],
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
    issues: [],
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
}

run('fixtures:api', async () => {
  const fixtures: Fixtures = new Map();
  composedFixtures(fixtures, await routeFixtures(fixtures));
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
    `fixtures:api: ${fixtures.size} samples; RunResponse, StoredRun and DerivationResponse wait for E3's engine-result.i1.json`,
  );
  return fresh;
});
