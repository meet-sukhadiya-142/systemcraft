import type { DbHandle } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  AppError,
  type ArchitectureDoc,
  createProjectResponseSchema,
  engineRunResponseSchema,
  errorEnvelopeSchema,
  listProjectsResponseSchema,
  importResponseSchema,
  listVersionsResponseSchema,
  metaSchema,
  projectDetailSchema,
  savedVersionSchema,
  storedRunSchema,
  versionDetailSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ComputePool } from '#core/compute/pool.js';
import { dbTestApp, signUp, testApp } from '#core/testing.js';
import { canDeleteProject } from '#modules/identity/index.js';
import { sql } from 'drizzle-orm';

// Modules 03–04 API (CONTRACTS §5.4–5.6) against a real PostgreSQL.

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const I1 = i1 as ArchitectureDoc;

describe.skipIf(!testDatabaseUrl())('projects, versions, head and engine runs', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let db: DbHandle;
  let app: FastifyInstance;
  let cookie: string;

  beforeAll(async () => {
    t = await dbTestApp();
    ({ app, db } = t);
    ({ cookie } = await signUp(app));
  });
  afterAll(async () => t?.close());

  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    target = app,
  ) => target.inject({ method, url, payload: payload as never, headers: { cookie } });

  const create = async (name: string, sample: 'I1' | null = 'I1') => {
    const response = await call('POST', '/api/projects', { name, sample });
    expect(response.statusCode).toBe(201);
    return createProjectResponseSchema.parse(response.json());
  };

  const save = (
    projectId: string,
    parentId: string | null,
    doc: ArchitectureDoc,
    clientRev = 1,
    target = app,
  ) =>
    call(
      'POST',
      `/api/projects/${projectId}/versions`,
      { parentId, clientRev, doc, inputOrigins: {} },
      target,
    );

  const code = (response: { json: () => unknown }) =>
    errorEnvelopeSchema.parse(response.json()).code;

  describe('projects', () => {
    it('creates an I1 sample copy that is verified at the reference cost', async () => {
      const { project, version } = await create('Checkout');
      expect(project.headVersionId).toBe(version.versionId);
      expect(version.state).toBe('verified');
      const detail = projectDetailSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}`)).json(),
      );
      expect(detail.head).toMatchObject({
        versionId: version.versionId,
        state: 'verified',
        origin: 'import',
      });
      const full = versionDetailSchema.parse(
        (await call('GET', `/api/versions/${version.versionId}`)).json(),
      );
      expect(full.doc.nodes).toHaveLength(I1.nodes.length);
      expect(full.inputOrigins['/workload/rps']).toBe('sample');
      const run = storedRunSchema.parse(
        (await call('GET', `/api/engine/runs/${version.runId}`)).json(),
      );
      expect(run.result.cost.status === 'AVAILABLE' && run.result.cost.totalMicroUsd).toBe(
        3_341_340_879,
      );
    });

    it('creates a blank project with the I1 brief as profile defaults; the empty graph is invalid (E_NO_ENTRY)', async () => {
      const { project, version } = await create('  Blank   one ', null);
      expect(project.name).toBe('Blank one');
      expect(version.state).toBe('invalid');
      expect(version.issues.map((i) => i.code)).toEqual(['E_NO_ENTRY']);
      const full = versionDetailSchema.parse(
        (await call('GET', `/api/versions/${version.versionId}`)).json(),
      );
      expect(full.origin).toBe('user');
      expect(full.doc.nodes).toEqual([]);
      expect(full.doc.workload.rps).toBe(I1.workload.rps);
      expect(full.inputOrigins['/workload/rps']).toBe('profile_default');
    });

    it('EDT-08: creates each Appendix B sample (B3–B6) as a verified copy', async () => {
      for (const sample of ['B3', 'B4', 'B5', 'B6'] as const) {
        const response = await call('POST', '/api/projects', { name: `Sample ${sample}`, sample });
        expect(response.statusCode).toBe(201);
        const { version } = createProjectResponseSchema.parse(response.json());
        expect(version.state).toBe('verified');
        const run = storedRunSchema.parse(
          (await call('GET', `/api/engine/runs/${version.runId}`)).json(),
        );
        expect(run.result.cost.status).toBe('AVAILABLE');
      }
    });

    it('refuses a sample that is not available yet, and an empty name', async () => {
      const sample = await call('POST', '/api/projects', { name: 'x', sample: 'B10-01' });
      expect(sample.statusCode).toBe(422);
      expect(code(sample)).toBe('E_VALIDATION');
      const empty = await call('POST', '/api/projects', { name: '   ', sample: null });
      expect(empty.statusCode).toBe(422);
    });

    it('renames and pages the list newest first with an opaque cursor', async () => {
      const a = await create('Page A', null);
      const b = await create('Page B', null);
      const renamed = await call('PATCH', `/api/projects/${a.project.projectId}`, {
        name: 'Page A2',
      });
      expect(renamed.statusCode).toBe(200);
      expect(renamed.json().project.name).toBe('Page A2');

      const first = listProjectsResponseSchema.parse(
        (await call('GET', '/api/projects?limit=1')).json(),
      );
      expect(first.projects[0]?.projectId).toBe(a.project.projectId);
      expect(first.next).toBeTruthy();
      const second = listProjectsResponseSchema.parse(
        (await call('GET', `/api/projects?limit=1&cursor=${first.next}`)).json(),
      );
      expect(second.projects[0]?.projectId).toBe(b.project.projectId);

      const all = listProjectsResponseSchema.parse(
        (await call('GET', '/api/projects?limit=100')).json(),
      );
      const ids = all.projects.map((p) => p.projectId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(all.next).toBeNull();

      const bad = await call('GET', '/api/projects?cursor=not-a-cursor');
      expect(bad.statusCode).toBe(400);
      expect(code(bad)).toBe('E_BAD_REQUEST');
    });

    it("hides another workspace's project, with its versions and runs, behind 404", async () => {
      const other = await signUp(app);
      const theirs = createProjectResponseSchema.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/projects',
            payload: { name: 'Theirs', sample: 'I1' },
            headers: { cookie: other.cookie },
          })
        ).json(),
      );
      const { project, version } = theirs;
      for (const url of [
        `/api/projects/${project.projectId}`,
        `/api/projects/${project.projectId}/versions`,
        `/api/versions/${version.versionId}`,
        `/api/engine/runs/${version.runId}`,
        `/api/engine/runs/${version.runId}/derivations?pointer=/ceilings/breaksAtRps`,
      ]) {
        const response = await call('GET', url);
        expect([url, response.statusCode, code(response)]).toEqual([url, 404, 'E_NOT_FOUND']);
      }
      const write = await call('POST', `/api/projects/${project.projectId}/versions`, {
        parentId: version.versionId,
        clientRev: 1,
        doc: I1,
        inputOrigins: {},
      });
      expect(write.statusCode).toBe(404);
    });

    it('needs a session', async () => {
      expect((await app.inject({ method: 'GET', url: '/api/projects' })).statusCode).toBe(401);
    });

    it('B-DEL-01: deleting hides a project everywhere, and restoring brings it back unchanged', async () => {
      const { project } = await create('Delete me');
      const id = project.projectId;
      const deleted = await call('DELETE', `/api/projects/${id}`);
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toMatchObject({ projectId: id });

      const listed = listProjectsResponseSchema.parse((await call('GET', '/api/projects')).json());
      expect(listed.projects.map((p) => p.projectId)).not.toContain(id);
      for (const [method, url] of [
        ['GET', `/api/projects/${id}`],
        ['GET', `/api/projects/${id}/versions`],
        ['PATCH', `/api/projects/${id}`],
      ] as const) {
        const response = await call(method, url, method === 'PATCH' ? { name: 'x' } : undefined);
        expect([url, response.statusCode, code(response)]).toEqual([url, 404, 'E_NOT_FOUND']);
      }

      const restored = await call('POST', `/api/projects/${id}/restore`);
      expect(restored.statusCode).toBe(200);
      expect(restored.json().project).toMatchObject({ projectId: id, name: 'Delete me' });
      expect((await call('GET', `/api/projects/${id}`)).statusCode).toBe(200);
      const again = listProjectsResponseSchema.parse((await call('GET', '/api/projects')).json());
      expect(again.projects.map((p) => p.projectId)).toContain(id);
    });

    it('B-DEL-02: another workspace cannot delete or restore a project (404), and it stays', async () => {
      const { project } = await create('Not yours');
      const other = await signUp(app);
      for (const [method, url] of [
        ['DELETE', `/api/projects/${project.projectId}`],
        ['POST', `/api/projects/${project.projectId}/restore`],
      ] as const) {
        const response = await app.inject({ method, url, headers: { cookie: other.cookie } });
        expect([url, response.statusCode]).toEqual([url, 404]);
      }
      expect((await call('GET', `/api/projects/${project.projectId}`)).statusCode).toBe(200);
    });

    it('B-DEL-03: a project that is not deleted cannot be "restored", and an old delete cannot be undone', async () => {
      const { project } = await create('Window');
      const id = project.projectId;
      expect((await call('POST', `/api/projects/${id}/restore`)).statusCode).toBe(404);
      expect((await call('DELETE', `/api/projects/${id}`)).statusCode).toBe(200);
      await t.asSystem((tx) =>
        tx.execute(
          sql`UPDATE projects SET deleted_at = now() - interval '2 hours' WHERE id = ${id}`,
        ),
      );
      expect((await call('POST', `/api/projects/${id}/restore`)).statusCode).toBe(404);
    });

    it('B-DEL-04: who may delete: owners and admins always, an editor only their own project, never a viewer', () => {
      expect(canDeleteProject('owner', 'usr_a', 'usr_b')).toBe(true);
      expect(canDeleteProject('admin', 'usr_a', 'usr_b')).toBe(true);
      expect(canDeleteProject('editor', 'usr_a', 'usr_a')).toBe(true);
      expect(canDeleteProject('editor', 'usr_a', 'usr_b')).toBe(false);
      expect(canDeleteProject('viewer', 'usr_a', 'usr_a')).toBe(false);
    });
  });

  describe('versions and head', () => {
    it('saves a child version, reuses the canonical run for a label-only change and lists newest first', async () => {
      const { project, version } = await create('Versions');
      const relabelled = clone(I1);
      relabelled.nodes[0]!.label = 'Renamed';
      relabelled.layout = {};
      const response = await save(project.projectId, version.versionId, relabelled, 7);
      expect(response.statusCode).toBe(201);
      const saved = savedVersionSchema.parse(response.json());
      expect(saved).toMatchObject({
        state: 'verified',
        clientRev: 7,
        runId: version.runId,
        inputHash: version.inputHash,
      });
      expect(saved.docHash).not.toBe(version.docHash);

      const list = listVersionsResponseSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}/versions`)).json(),
      );
      expect(list.versions.map((v) => v.versionId)).toEqual([saved.versionId, version.versionId]);
      expect(list.versions[0]?.parentId).toBe(version.versionId);
      const page = listVersionsResponseSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}/versions?limit=1`)).json(),
      );
      expect(page.next).toBe(saved.versionId);
      const older = listVersionsResponseSchema.parse(
        (
          await call('GET', `/api/projects/${project.projectId}/versions?before=${page.next}`)
        ).json(),
      );
      expect(older.versions.map((v) => v.versionId)).toEqual([version.versionId]);
    });

    it('stores an invalid graph as an invalid version with its issues and no run', async () => {
      const { project, version } = await create('Invalid');
      const broken = clone(I1);
      broken.edges.push({ ...broken.edges[0]!, id: 'dangling', target: 'missing' });
      const saved = savedVersionSchema.parse(
        (await save(project.projectId, version.versionId, broken)).json(),
      );
      expect(saved.state).toBe('invalid');
      expect(saved.runId).toBeNull();
      expect(saved.issues.some((i) => i.severity === 'error')).toBe(true);
      const detail = projectDetailSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}`)).json(),
      );
      expect(detail.head).toMatchObject({
        versionId: saved.versionId,
        state: 'invalid',
        runId: null,
      });
    });

    it('answers 409 E_STALE_PARENT with the current head when the parent is not the head', async () => {
      const { project, version } = await create('Stale');
      const first = savedVersionSchema.parse(
        (await save(project.projectId, version.versionId, clone(I1))).json(),
      );
      const stale = await save(project.projectId, version.versionId, clone(I1));
      expect(stale.statusCode).toBe(409);
      const body = errorEnvelopeSchema.parse(stale.json());
      expect(body.code).toBe('E_STALE_PARENT');
      expect(body.details).toEqual([
        { field: '/parentId', expected: first.versionId, actual: version.versionId },
      ]);
    });

    it('lets exactly one of two concurrent saves on the same parent win', async () => {
      const { project, version } = await create('Race');
      const a = clone(I1);
      a.workload.rps = 900;
      const b = clone(I1);
      b.workload.rps = 950;
      const results = await Promise.all([
        save(project.projectId, version.versionId, a),
        save(project.projectId, version.versionId, b),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
      const list = listVersionsResponseSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}/versions`)).json(),
      );
      expect(list.versions).toHaveLength(2);
    });

    it('moves the head to an older version only when the expected head matches', async () => {
      const { project, version } = await create('Head');
      const child = savedVersionSchema.parse(
        (await save(project.projectId, version.versionId, clone(I1))).json(),
      );
      const url = `/api/projects/${project.projectId}/head`;
      const changed = await call('PUT', url, {
        versionId: version.versionId,
        expectedHeadVersionId: version.versionId,
      });
      expect(changed.statusCode).toBe(409);
      expect(code(changed)).toBe('E_HEAD_CHANGED');
      const moved = await call('PUT', url, {
        versionId: version.versionId,
        expectedHeadVersionId: child.versionId,
      });
      expect(moved.json()).toEqual({ headVersionId: version.versionId, requirementRev: null });

      const other = await create('Other');
      const foreign = await call('PUT', url, {
        versionId: other.version.versionId,
        expectedHeadVersionId: version.versionId,
      });
      expect(foreign.statusCode).toBe(404);
    });

    it('saves as pending with E_UNAVAILABLE when the engine fails for any other reason', async () => {
      const broken: ComputePool = {
        run: () => Promise.reject(new Error('worker crashed')),
        warm: () => Promise.resolve(),
        destroy: async () => {},
      };
      const { app: brokenApp } = await testApp({ db, compute: broken });
      try {
        const { project, version } = await create('Broken engine');
        const doc = clone(I1);
        doc.workload.rps = 1234;
        const response = await save(project.projectId, version.versionId, doc, 4, brokenApp);
        expect(response.statusCode).toBe(201);
        const saved = savedVersionSchema.parse(response.json());
        expect(saved).toMatchObject({ state: 'pending', runError: 'E_UNAVAILABLE', runId: null });
        const head = projectDetailSchema.parse(
          (await call('GET', `/api/projects/${project.projectId}`)).json(),
        );
        expect(head.head).toMatchObject({ versionId: saved.versionId, state: 'pending' });
      } finally {
        await brokenApp.close();
      }
    });

    it('saves as pending when the engine times out, and verifies once a run exists for that input', async () => {
      const slow: ComputePool = {
        run: () => Promise.reject(new AppError('E_ENGINE_TIMEOUT', 'The engine took too long.')),
        warm: () => Promise.resolve(),
        destroy: async () => {},
      };
      const { app: slowApp } = await testApp({ db, compute: slow });
      try {
        const { project, version } = await create('Pending');
        const doc = clone(I1);
        doc.workload.rps = 1111;
        const response = await save(project.projectId, version.versionId, doc, 3, slowApp);
        expect(response.statusCode).toBe(201);
        const saved = savedVersionSchema.parse(response.json());
        expect(saved).toMatchObject({
          state: 'pending',
          runError: 'E_ENGINE_TIMEOUT',
          runId: null,
        });

        const run = await call('POST', '/api/engine/runs', {
          projectId: project.projectId,
          versionId: saved.versionId,
        });
        expect(run.statusCode).toBe(200);
        const detail = versionDetailSchema.parse(
          (await call('GET', `/api/versions/${saved.versionId}`)).json(),
        );
        expect(detail).toMatchObject({ state: 'verified', runId: run.json().runId });
      } finally {
        await slowApp.close();
      }
    });
  });

  describe('engine runs', () => {
    it('evaluates a doc, then answers the same input from the stored run', async () => {
      const { project } = await create('Runs');
      const doc = clone(I1);
      doc.workload.rps = 640;
      const first = engineRunResponseSchema.parse(
        (await call('POST', '/api/engine/runs', { projectId: project.projectId, doc })).json(),
      );
      expect(first.cached).toBe(false);
      doc.name = 'Label only';
      const again = engineRunResponseSchema.parse(
        (await call('POST', '/api/engine/runs', { projectId: project.projectId, doc })).json(),
      );
      expect(again).toMatchObject({
        cached: true,
        runId: first.runId,
        resultHash: first.resultHash,
      });
    });

    it('answers 422 E_GRAPH_INVALID with the issues and stores nothing', async () => {
      const { project } = await create('Bad graph');
      const doc = clone(I1);
      doc.edges.push({ ...doc.edges[0]!, id: 'dangling', target: 'missing' });
      const response = await call('POST', '/api/engine/runs', {
        projectId: project.projectId,
        doc,
      });
      expect(response.statusCode).toBe(422);
      const body = errorEnvelopeSchema.parse(response.json());
      expect(body.code).toBe('E_GRAPH_INVALID');
      expect(body.details?.length).toBeGreaterThan(0);
    });

    it('runs a failure test, and answers 422 on the field of one that does not fit', async () => {
      const { project, version } = await create('Failure tests');
      const test = (nodeId: string) => {
        const scenario = { kind: 'whatif', patch: { op: 'primary_failure', nodeId } };
        return call('POST', '/api/engine/runs', {
          projectId: project.projectId,
          doc: I1,
          scenario,
        });
      };
      const lost = await test('db');
      expect(lost.statusCode).toBe(200);
      const run = storedRunSchema.parse(
        (await call('GET', `/api/engine/runs/${lost.json().runId}`)).json(),
      );
      expect(run.result.ceilings.systemMaxRps).toBe(0);
      expect(run.runId).not.toBe(version.runId);

      const refused = await test('app');
      expect(refused.statusCode).toBe(422);
      expect(errorEnvelopeSchema.parse(refused.json())).toMatchObject({
        code: 'E_VALIDATION',
        details: [{ field: '/scenario/patch/op' }],
      });
    });

    it('needs exactly one of versionId and doc', async () => {
      const { project, version } = await create('Xor');
      const both = await call('POST', '/api/engine/runs', {
        projectId: project.projectId,
        versionId: version.versionId,
        doc: I1,
      });
      expect(both.statusCode).toBe(422);
      const neither = await call('POST', '/api/engine/runs', { projectId: project.projectId });
      expect(neither.statusCode).toBe(422);
    });

    it('explains a derivation by pointer and 404s an unknown one', async () => {
      const { version } = await create('Explain');
      const base = `/api/engine/runs/${version.runId}/derivations?pointer=`;
      const ok = await call('GET', `${base}${encodeURIComponent('/cost/totalMicroUsd')}`);
      expect(ok.statusCode).toBe(200);
      expect(ok.json().derivation.value).toBe(3_341_340_879);
      for (const pointer of ['/nope', 'constructor']) {
        const missing = await call('GET', `${base}${encodeURIComponent(pointer)}`);
        expect(missing.statusCode).toBe(404);
        expect(errorEnvelopeSchema.parse(missing.json()).details).toEqual([{ field: 'pointer' }]);
      }
    });
  });

  describe('import (EDT-09)', () => {
    const exportOf = async (versionId: string) => {
      const meta = metaSchema.parse((await call('GET', '/api/meta')).json());
      const detail = versionDetailSchema.parse(
        (await call('GET', `/api/versions/${versionId}`)).json(),
      );
      const { engine, catalog, pricingSnapshot, assumptions, knowledge } = meta.versions;
      return {
        mediaType: 'application/vnd.systemcraft.architecture+json',
        formatVersion: '1.0',
        exportedAt: new Date().toISOString(),
        doc: detail.doc,
        inputOrigins: detail.inputOrigins,
        versions: { engine, catalog, pricingSnapshot, assumptions, knowledge },
        digests: meta.digests,
        requirement: null,
        verification: detail.inputHash
          ? { inputHash: detail.inputHash, resultHash: detail.resultHash! }
          : null,
      };
    };

    it('round-trips an export to the same inputHash and resultHash, keeping origins', async () => {
      const { project, version } = await create('Round trip');
      const file = await exportOf(version.versionId);
      file.inputOrigins = { '/workload/payloadKB': 'assumed', '/workload/rps': 'user' };
      const response = await call('POST', '/api/import', { projectId: null, name: 'Copy', file });
      expect(response.statusCode).toBe(201);
      const imported = importResponseSchema.parse(response.json());
      expect(imported.projectId).not.toBe(project.projectId);
      expect(imported.version).toMatchObject({
        state: 'verified',
        inputHash: version.inputHash,
        resultHash: version.resultHash,
      });
      const detail = versionDetailSchema.parse(
        (await call('GET', `/api/versions/${imported.version.versionId}`)).json(),
      );
      expect(detail.origin).toBe('import');
      expect(detail.inputOrigins).toEqual(file.inputOrigins);
    });

    it('adds the file as the new head of an existing project', async () => {
      const { project, version } = await create('Append');
      const file = await exportOf(version.versionId);
      file.doc.workload.rps = 500;
      const response = await call('POST', '/api/import', {
        projectId: project.projectId,
        name: 'Append',
        file,
      });
      expect(response.statusCode).toBe(201);
      const imported = importResponseSchema.parse(response.json());
      expect(imported.projectId).toBe(project.projectId);
      const head = projectDetailSchema.parse(
        (await call('GET', `/api/projects/${project.projectId}`)).json(),
      ).head;
      expect(head).toMatchObject({ versionId: imported.version.versionId, origin: 'import' });
    });

    it('rejects a wrong envelope, a missing bundle, an unknown variant and an invalid graph', async () => {
      const { version } = await create('Rejects');
      const file = await exportOf(version.versionId);
      const send = (f: unknown) =>
        call('POST', '/api/import', { projectId: null, name: 'X', file: f });

      const envelope = await send({ ...file, formatVersion: '2.0' });
      expect([envelope.statusCode, code(envelope)]).toEqual([422, 'E_VALIDATION']);

      const bundle = await send({
        ...file,
        versions: { ...file.versions, pricingSnapshot: 'org-2025' },
      });
      expect([bundle.statusCode, code(bundle)]).toEqual([422, 'E_BUNDLE_MISSING']);

      const typo = clone(file);
      typo.doc.nodes[0]!.variant = `${typo.doc.nodes[0]!.variant}x`;
      const unknown = await send(typo);
      expect([unknown.statusCode, code(unknown)]).toEqual([422, 'E_UNKNOWN_VARIANT']);
      expect(errorEnvelopeSchema.parse(unknown.json()).details?.[0]).toMatchObject({
        suggestion: file.doc.nodes[0]!.variant,
      });

      const broken = clone(file);
      broken.doc.edges.push({ ...broken.doc.edges[0]!, id: 'dangling', target: 'missing' });
      const invalid = await send(broken);
      expect([invalid.statusCode, code(invalid)]).toEqual([422, 'E_GRAPH_INVALID']);
    });

    it('needs write access to import into an existing project', async () => {
      const { project, version } = await create('Guarded');
      const file = await exportOf(version.versionId);
      const { cookie: stranger } = await signUp(app);
      const response = await app.inject({
        method: 'POST',
        url: '/api/import',
        payload: { projectId: project.projectId, name: 'X', file },
        headers: { cookie: stranger },
      });
      expect(response.statusCode).toBe(404);
    });
  });
});
