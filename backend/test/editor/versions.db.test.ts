import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  CreateProjectResponse,
  DerivationResponse,
  GetProjectResponse,
  ListVersionsResponse,
  RunResponse,
  SavedVersion,
  SetHeadResponse,
  StoredRun,
  VersionDetail,
  VersionDiff,
  type ArchitectureDoc,
  type PreviewSpan,
} from '@systemcraft/domain';
import { buildTestApp, login, type TestApp } from '../support/app.js';
import { describeDb, withTestDb } from '@systemcraft/db/testing';
import { OFFERED_POINTER } from '../support/engine.js';
import { apiAs, expectError, expectStatus, i1, i1WithRps, type Api } from '../support/http.js';

// CONTRACTS §5.5–§5.6 against a real PostgreSQL (PLT-05 tests, contract check 5): the save transaction's
// three states, history, diff, head, preview spans, explicit runs and derivations. The app runs the engine double on
// the repository bundles through the in-thread pool stand-in, which forces the timeouts and lost workers on demand.

const SAVE_P95_BUDGET_MS = 300;

describeDb('versions and engine runs', () => {
  const testDb = withTestDb();
  let test: TestApp;
  let api: Api;
  let projectId: string;
  let head: string;
  let rps = 2_000;
  let clientRev = 0;

  /** I1 with an offered load no earlier save used, so its canonical run is new. */
  const freshDoc = (): ArchitectureDoc => i1WithRps((rps += 1));

  beforeAll(async () => {
    const { db, migrations } = testDb();
    test = await buildTestApp({ db, migrations });
    api = apiAs(test.app, await login(test.app));
    const created = await api('POST', '/api/projects', { name: 'Versions', sample: 'I1' });
    expectStatus(created, 201);
    const { project, version } = CreateProjectResponse.parse(created.json());
    projectId = project.projectId;
    head = version.versionId;
  });

  afterAll(async () => {
    await test.app.close();
  });

  beforeEach(() => {
    test.compute.mode = 'ok';
  });

  /** Every save sends the editor's revision and the input origins (CONTRACTS §5.5: both are required). */
  async function save(doc: ArchitectureDoc, extra: object = {}, parentId = head) {
    const response = await api('POST', `/api/projects/${projectId}/versions`, {
      parentId,
      clientRev: (clientRev += 1),
      doc,
      inputOrigins: {},
      ...extra,
    });
    if (response.statusCode === 201) {
      head = SavedVersion.parse(response.json()).versionId;
    }
    return response;
  }

  async function saved(doc: ArchitectureDoc, extra: object = {}): Promise<SavedVersion> {
    const response = await save(doc, extra);
    expectStatus(response, 201);
    return SavedVersion.parse(response.json());
  }

  async function version(versionId: string): Promise<VersionDetail> {
    const response = await api('GET', `/api/versions/${versionId}`);
    expectStatus(response, 200);
    return VersionDetail.parse(response.json());
  }

  async function versionIds(): Promise<string[]> {
    const response = await api('GET', `/api/projects/${projectId}/versions?limit=100`);
    expectStatus(response, 200);
    return ListVersionsResponse.parse(response.json()).versions.map((item) => item.versionId);
  }

  async function run(body: object): Promise<RunResponse> {
    const response = await api('POST', '/api/engine/runs', { projectId, ...body });
    expectStatus(response, 200);
    return RunResponse.parse(response.json());
  }

  it('saves a valid document as verified, echoes clientRev and moves the head', async () => {
    const result = await saved(freshDoc(), { clientRev: 7 });
    expect(result).toMatchObject({ state: 'verified', clientRev: 7 });
    expect(result.runId).not.toBeNull();
    expect(result.resultHash).not.toBeNull();

    const project = GetProjectResponse.parse(
      (await api('GET', `/api/projects/${projectId}`)).json(),
    );
    expect(project.head).toMatchObject({
      versionId: result.versionId,
      state: 'verified',
      runId: result.runId,
      resultHash: result.resultHash,
    });
  });

  it('reuses the stored run when only hash-excluded fields change', async () => {
    const doc = freshDoc();
    const first = await saved(doc);
    const evaluations = test.compute.evaluations;
    const second = await saved({ ...doc, name: 'Same graph, new name' });
    expect(second).toMatchObject({
      state: 'verified',
      inputHash: first.inputHash,
      runId: first.runId,
    });
    expect(test.compute.evaluations).toBe(evaluations);
  });

  it('saves as pending when the evaluation times out; an explicit run verifies it without a new version', async () => {
    test.compute.mode = 'timeout';
    const pending = await saved(freshDoc());
    expect(pending).toMatchObject({
      state: 'pending',
      runId: null,
      resultHash: null,
      runError: 'E_ENGINE_TIMEOUT',
    });
    expect(pending.inputHash).not.toBeNull();
    expect((await version(pending.versionId)).state).toBe('pending');
    expectError(
      await api('POST', '/api/engine/runs', { projectId, versionId: pending.versionId }),
      503,
      'E_ENGINE_TIMEOUT',
    );

    const before = await versionIds();
    test.compute.mode = 'ok';
    const first = await run({ versionId: pending.versionId });
    expect(first).toMatchObject({ inputHash: pending.inputHash, cached: false });
    expect(await version(pending.versionId)).toMatchObject({
      state: 'verified',
      runId: first.runId,
      resultHash: first.resultHash,
    });
    expect(await versionIds()).toEqual(before);
    expect(await run({ versionId: pending.versionId })).toMatchObject({
      runId: first.runId,
      cached: true,
    });
  });

  it('saves as pending with E_UNAVAILABLE when the worker is lost', async () => {
    test.compute.mode = 'crash';
    expect(await saved(freshDoc())).toMatchObject({ state: 'pending', runError: 'E_UNAVAILABLE' });
  });

  it('rejects a stale parent with 409 E_STALE_PARENT naming the head', async () => {
    const older = head;
    await saved(freshDoc());
    const envelope = expectError(await save(freshDoc(), {}, older), 409, 'E_STALE_PARENT');
    expect(envelope.details).toEqual([{ field: '/parentId', expected: head, actual: older }]);
  });

  it('saves an invalid graph as invalid with its issues and no run; an explicit run on it is 422', async () => {
    const evaluations = test.compute.evaluations;
    const empty = { ...i1(), nodes: [], edges: [], layout: {} };
    const invalid = await saved(empty);
    expect(invalid).toMatchObject({
      state: 'invalid',
      inputHash: null,
      runId: null,
      resultHash: null,
    });
    expect(invalid.issues.map((issue) => issue.code)).toContain('E_NO_ENTRY');
    expect(test.compute.evaluations).toBe(evaluations);

    expectError(
      await api('POST', '/api/engine/runs', { projectId, versionId: invalid.versionId }),
      422,
      'E_GRAPH_INVALID',
    );
    expectError(
      await api('POST', '/api/engine/runs', { projectId, doc: empty }),
      422,
      'E_GRAPH_INVALID',
    );
  });

  it('rejects 101 nodes with 413 E_GRAPH_TOO_LARGE and a 61-code-point label with 422 E_TEXT_LIMIT', async () => {
    const doc = i1();
    const template = doc.nodes[0];
    if (template === undefined) {
      throw new Error('I1 has no nodes');
    }
    const nodes = Array.from({ length: 101 }, (_, index) => ({
      ...template,
      id: `n${index}`,
      label: `Node ${index}`,
    }));
    expectError(await save({ ...doc, nodes, edges: [], layout: {} }), 413, 'E_GRAPH_TOO_LARGE');

    const labelled = i1();
    labelled.nodes[0] = { ...template, label: '😀'.repeat(61) };
    expectError(await save(labelled), 422, 'E_TEXT_LIMIT');
  });

  it('stores preview spans in the save, skips retried sequence numbers and records a gap', async () => {
    const editorSessionId = 'editor-session-gap';
    const span = (
      seq: number,
      inputHash = 'a'.repeat(64),
      resultHash = 'b'.repeat(64),
    ): PreviewSpan => ({
      seq,
      inputHash,
      resultHash,
      durationMs: 3,
      startedAt: '2026-12-19T09:00:00.000Z',
    });
    await saved(freshDoc(), {
      previewSpans: { editorSessionId, fromSeq: 0, spans: [span(0), span(1), span(2)], dropped: 0 },
    });

    // The next batch starts at 5 (3 and 4 never arrived), drops one more, retries 2, and disagrees with the canonical run.
    const doc = freshDoc();
    const canonicalInput = test.engine.canonicalise({ doc }, test.bundles.bundles).inputHash;
    await saved(doc, {
      previewSpans: {
        editorSessionId,
        fromSeq: 5,
        spans: [span(5), span(2), span(6, canonicalInput, 'c'.repeat(64))],
        dropped: 1,
      },
    });

    const rows = await testDb().pool.query<{
      name: string;
      preview_seq: number | null;
      attrs: Record<string, unknown>;
    }>(
      `SELECT name, preview_seq, attrs FROM trace_spans
        WHERE project_id = $1 AND editor_session_id = $2 ORDER BY preview_seq NULLS LAST`,
      [projectId, editorSessionId],
    );
    const evaluated = rows.rows.filter((row) => row.name === 'preview.evaluate');
    expect(evaluated.map((row) => row.preview_seq)).toEqual([0, 1, 2, 5, 6]);
    expect(evaluated.find((row) => row.preview_seq === 6)?.attrs).toMatchObject({ mismatch: true });
    expect(evaluated.find((row) => row.preview_seq === 5)?.attrs).not.toHaveProperty('mismatch');
    const gaps = rows.rows.filter((row) => row.name === 'preview.gap');
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.attrs).toMatchObject({
      gap: 'preview_spans_not_recorded',
      count: 3,
      dropped: 1,
      fromSeq: 5,
      lastStoredSeq: 2,
    });
  });

  it('lists history newest first, reads a version, diffs two versions and moves the head', async () => {
    const a = await saved(freshDoc(), {
      changeSummary: 'A',
      inputOrigins: { '/workload/rps': 'user' },
    });
    const b = await saved(freshDoc(), { changeSummary: 'B' });

    const listed = ListVersionsResponse.parse(
      (await api('GET', `/api/projects/${projectId}/versions?limit=2`)).json(),
    );
    expect(listed.versions.map((item) => item.versionId)).toEqual([b.versionId, a.versionId]);
    expect(listed.versions[0]).toMatchObject({
      parentId: a.versionId,
      origin: 'user',
      state: 'verified',
      changeSummary: 'B',
    });
    expect(listed.next).toBe(a.versionId);
    const page2 = ListVersionsResponse.parse(
      (
        await api('GET', `/api/projects/${projectId}/versions?limit=1&before=${a.versionId}`)
      ).json(),
    );
    expect(page2.versions[0]?.versionId).toBe((await version(a.versionId)).parentId);
    expectError(
      await api('GET', `/api/projects/${projectId}/versions?before=ver_aaaaaaaaaaaaaaaa`),
      400,
      'E_BAD_REQUEST',
    );

    const detail = await version(a.versionId);
    expect(detail).toMatchObject({
      projectId,
      origin: 'user',
      inputOrigins: { '/workload/rps': 'user' },
    });

    const diff = VersionDiff.parse(
      (await api('GET', `/api/versions/${a.versionId}/diff/${b.versionId}`)).json(),
    );
    // Paths are relative to the section (§5.5).
    expect(diff.workload).toEqual([{ path: '/rps', from: detail.doc.workload.rps, to: rps }]);
    expect(diff.nodes).toEqual({ added: [], removed: [], changed: [] });

    const moved = await api('PUT', `/api/projects/${projectId}/head`, {
      versionId: a.versionId,
      expectedHeadVersionId: b.versionId,
    });
    expectStatus(moved, 200);
    expect(SetHeadResponse.parse(moved.json())).toEqual({
      headVersionId: a.versionId,
      requirementRev: null,
    });
    head = a.versionId;
    expectError(
      await api('PUT', `/api/projects/${projectId}/head`, {
        versionId: b.versionId,
        expectedHeadVersionId: b.versionId,
      }),
      409,
      'E_HEAD_CHANGED',
    );
    const branched = await saved(freshDoc());
    expect((await version(branched.versionId)).parentId).toBe(a.versionId);
  });

  it('hides a foreign project and its versions and runs (404), and never diffs across projects', async () => {
    const created = await api('POST', '/api/projects', { name: 'Foreign', sample: 'I1' });
    const foreign = CreateProjectResponse.parse(created.json());
    await testDb().pool.query("UPDATE projects SET access_scope = 'judge' WHERE id = $1", [
      foreign.project.projectId,
    ]);
    const foreignUrl = `/api/projects/${foreign.project.projectId}/versions`;
    expectError(
      await api('POST', foreignUrl, {
        parentId: foreign.version.versionId,
        clientRev: 1,
        doc: i1(),
        inputOrigins: {},
      }),
      404,
      'E_NOT_FOUND',
    );
    expectError(await api('GET', `/api/versions/${foreign.version.versionId}`), 404, 'E_NOT_FOUND');
    expectError(
      await api('GET', `/api/engine/runs/${foreign.version.runId ?? ''}`),
      404,
      'E_NOT_FOUND',
    );
    expectError(
      await api('POST', '/api/engine/runs', {
        projectId: foreign.project.projectId,
        versionId: foreign.version.versionId,
      }),
      404,
      'E_NOT_FOUND',
    );

    const second = CreateProjectResponse.parse(
      (await api('POST', '/api/projects', { name: 'Second', sample: 'I1' })).json(),
    );
    expectError(
      await api('GET', `/api/versions/${head}/diff/${second.version.versionId}`),
      404,
      'E_NOT_FOUND',
    );
  });

  it('C1.5: on the engine stand-in, the I1 copy is verified and its run has PostgreSQL at rho 0.8, warning', async () => {
    const { db, migrations } = testDb();
    const standIn = await buildTestApp({ db, migrations, standIn: true });
    try {
      const standInApi = apiAs(standIn.app, await login(standIn.app));
      const created = await standInApi('POST', '/api/projects', { name: 'Stand-in', sample: 'I1' });
      expectStatus(created, 201);
      const { project, version } = CreateProjectResponse.parse(created.json());
      expect(version.state).toBe('verified');

      const ran = await standInApi('POST', '/api/engine/runs', {
        projectId: project.projectId,
        versionId: version.versionId,
      });
      expectStatus(ran, 200);
      const response = RunResponse.parse(ran.json());
      expect(response).toMatchObject({ runId: version.runId, cached: true });
      expect(response.result.regimes.baseline.nodes['db']).toMatchObject({
        rho: 0.8,
        health: 'warning',
        binding: 'cpu',
      });
      expect(response.result.versions.engine).toBe('0.0.0-fixture');
      expect(response.result.cost).toMatchObject({
        status: 'AVAILABLE',
        totalMicroUsd: 3_341_340_879,
      });
      expect(response.result.verdict.overall).toBe('INFEASIBLE');

      const pointer = encodeURIComponent('/regimes/baseline/nodes/db/rho');
      const derivation = await standInApi(
        'GET',
        `/api/engine/runs/${response.runId}/derivations?pointer=${pointer}`,
      );
      expectStatus(derivation, 200);
      expect(DerivationResponse.parse(derivation.json()).derivation).toMatchObject({
        formulaId: 'util.primaryReplica',
        value: 0.8,
      });

      // Any other valid graph has no canonical result until module 03: saved as pending, explicit runs 503.
      const other = i1WithRps(1_500);
      const pending = await standInApi('POST', `/api/projects/${project.projectId}/versions`, {
        parentId: version.versionId,
        clientRev: 1,
        doc: other,
        inputOrigins: {},
      });
      expectStatus(pending, 201);
      expect(SavedVersion.parse(pending.json())).toMatchObject({
        state: 'pending',
        runError: 'E_UNAVAILABLE',
        runId: null,
        resultHash: null,
      });
      expectError(
        await standInApi('POST', '/api/engine/runs', { projectId: project.projectId, doc: other }),
        503,
        'E_UNAVAILABLE',
      );
    } finally {
      await standIn.app.close();
    }
  });

  it('answers an engine failure in the pool with 503 E_UNAVAILABLE and stores no run', async () => {
    const doc = freshDoc();
    test.compute.mode = 'crash';
    expectError(await api('POST', '/api/engine/runs', { projectId, doc }), 503, 'E_UNAVAILABLE');
    test.compute.mode = 'ok';
    expect((await run({ doc })).cached).toBe(false);
  });

  // The engine double's stored derivation cites the labelled test catalog's capacity entry (support/engine.ts), so the
  // resolved catalog inputs are checked in a project of its own.
  it('serves a stored run and the derivation of a result value with its catalog inputs', async () => {
    const { db, migrations } = testDb();
    const double = await buildTestApp({ db, migrations, fixtures: true });
    try {
      const doubleApi = apiAs(double.app, await login(double.app));
      const created = await doubleApi('POST', '/api/projects', {
        name: 'Derivations',
        sample: 'I1',
      });
      expectStatus(created, 201);
      const { version } = CreateProjectResponse.parse(created.json());
      const runId = version.runId ?? '';
      const stored = StoredRun.parse((await doubleApi('GET', `/api/engine/runs/${runId}`)).json());
      expect(stored.runId).toBe(runId);
      expect(stored.input.doc.workload.rps).toBe(i1().workload.rps);

      const pointer = encodeURIComponent(OFFERED_POINTER);
      const response = await doubleApi(
        'GET',
        `/api/engine/runs/${runId}/derivations?pointer=${pointer}`,
      );
      expectStatus(response, 200);
      const derivation = DerivationResponse.parse(response.json());
      expect(derivation.pointer).toBe(OFFERED_POINTER);
      expect(derivation.resolvedInputs).toMatchObject([
        { name: 'capacity', value: 1000, source: { type: 'organiser_assumption' } },
      ]);
      expect(
        expectError(
          await doubleApi(
            'GET',
            `/api/engine/runs/${runId}/derivations?pointer=${encodeURIComponent('/regimes/none')}`,
          ),
          404,
          'E_NOT_FOUND',
        ).details,
      ).toEqual([{ field: '/pointer' }]);
      expectError(
        await doubleApi('GET', '/api/engine/runs/run_aaaaaaaaaaaaaaaa'),
        404,
        'E_NOT_FOUND',
      );
    } finally {
      await double.app.close();
    }
  });

  it('runs an unsaved document once, then serves it and a later save of it from the store', async () => {
    const doc = freshDoc();
    const first = await run({ doc });
    expect(first.cached).toBe(false);
    expect(await run({ doc })).toMatchObject({ runId: first.runId, cached: true });

    const evaluations = test.compute.evaluations;
    expect(await saved(doc)).toMatchObject({ state: 'verified', runId: first.runId });
    expect(test.compute.evaluations).toBe(evaluations);
  });

  it(`keeps the save p95 under ${SAVE_P95_BUDGET_MS} ms over 50 sequential I1 saves`, async () => {
    const durations: number[] = [];
    for (let index = 0; index < 50; index += 1) {
      const doc = freshDoc();
      const started = performance.now();
      const response = await save(doc);
      durations.push(performance.now() - started);
      expectStatus(response, 201);
    }
    durations.sort((x, y) => x - y);
    const p95 = durations[Math.ceil(0.95 * durations.length) - 1] ?? Number.POSITIVE_INFINITY;
    process.stdout.write(
      `save p95 over 50 sequential I1 saves (engine double, in-thread pool): ${p95.toFixed(1)} ms\n`,
    );
    expect(p95).toBeLessThan(SAVE_P95_BUDGET_MS);
  });
});
