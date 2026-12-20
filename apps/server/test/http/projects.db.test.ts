import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  CreateProjectResponse,
  GetProjectResponse,
  ListProjectsResponse,
  ListVersionsResponse,
  RenameProjectResponse,
  SavedVersion,
  VersionDetail,
  type ProjectListItem,
} from '@systemcraft/domain';
import { buildTestApp, login, type TestApp } from '../support/app.js';
import { FIXTURE_SNAPSHOT_ID } from '../support/bundles.js';
import { describeDb, withTestDb } from '../support/db.js';
import { apiAs, expectError, expectStatus, i1, type Api } from '../support/http.js';

// CONTRACTS §5.4 against a real PostgreSQL (DEV-4 E4-D1-05 tests): create, read, rename, scopes and keyset paging.

describeDb('projects', () => {
  const testDb = withTestDb();
  let test: TestApp;
  let api: Api;

  beforeAll(async () => {
    const { db, migrations } = testDb();
    test = await buildTestApp({ db, migrations });
    api = apiAs(test.app, await login(test.app));
  });

  afterAll(async () => {
    await test.app.close();
  });

  async function create(name: string, sample: 'I1' | null = null) {
    const response = await api('POST', '/api/projects', { name, sample });
    expectStatus(response, 201);
    return CreateProjectResponse.parse(response.json());
  }

  async function list(query = ''): Promise<{ projects: ProjectListItem[]; next: string | null }> {
    const response = await api('GET', `/api/projects${query}`);
    expectStatus(response, 200);
    return ListProjectsResponse.parse(response.json());
  }

  async function listAll(limit: number): Promise<{ pages: number[]; ids: string[] }> {
    const pages: number[] = [];
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { projects: ProjectListItem[]; next: string | null } = await list(
        `?limit=${limit}${cursor === null ? '' : `&cursor=${cursor}`}`,
      );
      pages.push(page.projects.length);
      ids.push(...page.projects.map((project) => project.projectId));
      cursor = page.next;
    } while (cursor !== null);
    return { pages, ids };
  }

  async function setScope(projectId: string, scope: 'team' | 'judge' | 'sample') {
    await testDb().pool.query('UPDATE projects SET access_scope = $1 WHERE id = $2', [
      scope,
      projectId,
    ]);
  }

  // First, while the schema holds no other projects: 120 projects page as exactly 50, 50 and 20.
  it('pages 120 projects as 50, 50 and 20 in (updatedAt DESC, projectId DESC) order with no gaps', async () => {
    const created: string[] = [];
    for (let index = 0; index < 120; index += 1) {
      created.push((await create(`Paging ${index}`)).project.projectId);
    }
    const byIdDesc = [...created].sort().reverse();

    // Every updated_at tied (to the microsecond, an hour ago): the order falls back to projectId.
    await testDb().pool.query(
      `UPDATE projects SET updated_at = date_trunc('second', now()) - interval '1 hour' + interval '123456 microseconds'`,
    );
    const tied = await listAll(50);
    expect(tied.pages).toEqual([50, 50, 20]);
    expect(tied.ids).toEqual(byIdDesc);

    // Distinct by one microsecond each, finer than a JavaScript Date: the cursor must keep PostgreSQL's precision.
    await testDb().pool.query(
      `UPDATE projects p SET updated_at = date_trunc('second', now()) - interval '1 hour' + o.n * interval '1 microsecond'
         FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM projects) o WHERE o.id = p.id`,
    );
    const distinct = await listAll(50);
    expect(distinct.pages).toEqual([50, 50, 20]);
    expect(distinct.ids).toEqual(byIdDesc);
  });

  it('rejects a malformed cursor with 400 E_BAD_REQUEST', async () => {
    expectError(await api('GET', '/api/projects?cursor=not-a-cursor'), 400, 'E_BAD_REQUEST');
    const wellEncodedNonsense = Buffer.from(JSON.stringify(['yesterday', 'prj_x'])).toString(
      'base64url',
    );
    expectError(
      await api('GET', `/api/projects?cursor=${wellEncodedNonsense}`),
      400,
      'E_BAD_REQUEST',
    );
  });

  it('creates a blank project whose first version is invalid (no entry point) and has no run', async () => {
    const { project, version } = await create('Blank');
    expect(project.accessScope).toBe('team');
    expect(project.headVersionId).toBe(version.versionId);
    expect(version).toMatchObject({
      state: 'invalid',
      inputHash: null,
      runId: null,
      resultHash: null,
    });
    expect(version.issues.map((issue) => issue.code)).toContain('E_NO_ENTRY');

    const read = GetProjectResponse.parse(
      (await api('GET', `/api/projects/${project.projectId}`)).json(),
    );
    expect(read.head).toMatchObject({
      versionId: version.versionId,
      state: 'invalid',
      runId: null,
    });
    expect(read.requirement).toBeNull();
    expect(read.coverage).toBeNull();
  });

  it('copies the I1 sample, named after the project and priced with the loaded snapshot, and verifies it', async () => {
    const evaluations = test.compute.evaluations;
    const { project, version } = await create('My I1', 'I1');
    expect(version.state).toBe('verified');
    expect(version.runId).not.toBeNull();
    expect(test.compute.evaluations).toBe(evaluations + 1);

    const detail = await api('GET', `/api/versions/${version.versionId}`);
    expectStatus(detail, 200);
    const { doc, inputOrigins } = VersionDetail.parse(detail.json());
    expect(doc.name).toBe('My I1');
    expect(doc.settings.pricingSnapshotId).toBe(FIXTURE_SNAPSHOT_ID);
    expect(doc.nodes).toEqual(i1().nodes);
    // A§8.12 and Appendix B.1 assume I1's payload and latency target; its other inputs come with the sample.
    expect(inputOrigins).toMatchObject({
      '/workload/rps': 'sample',
      '/workload/payloadKB': 'assumed',
      '/constraints/maxLatencyMs': 'assumed',
      '/constraints/monthlyBudgetUsd': 'sample',
    });
    expect(project.name).toBe('My I1');
  });

  it('rejects the samples that arrive later with 422 E_VALIDATION', async () => {
    const envelope = expectError(
      await api('POST', '/api/projects', { name: 'B3', sample: 'B3' }),
      422,
      'E_VALIDATION',
    );
    expect(envelope.details).toEqual([{ field: '/sample' }]);
  });

  it('renames with 200, no new version and unchanged hashes', async () => {
    const { project, version } = await create('Before', 'I1');
    const response = await api('PATCH', `/api/projects/${project.projectId}`, {
      name: '  After \t rename ',
    });
    expectStatus(response, 200);
    const renamed = RenameProjectResponse.parse(response.json()).project;
    expect(renamed).toMatchObject({ projectId: project.projectId, name: 'After rename' });
    expect(renamed.headVersionId).toBe(version.versionId);

    const versions = ListVersionsResponse.parse(
      (await api('GET', `/api/projects/${project.projectId}/versions`)).json(),
    );
    expect(versions.versions.map((item) => item.versionId)).toEqual([version.versionId]);
    const detail = VersionDetail.parse(
      (await api('GET', `/api/versions/${version.versionId}`)).json(),
    );
    expect(detail).toMatchObject({
      docHash: version.docHash,
      inputHash: version.inputHash,
      resultHash: version.resultHash,
    });
  });

  it('limits names to 60 code points (422 E_TEXT_LIMIT) and rejects empty names (422 E_VALIDATION)', async () => {
    const { project } = await create('Limits');
    const url = `/api/projects/${project.projectId}`;
    expectStatus(await api('PATCH', url, { name: '😀'.repeat(60) }), 200);
    expectError(await api('PATCH', url, { name: '😀'.repeat(61) }), 422, 'E_TEXT_LIMIT');
    expectError(await api('PATCH', url, { name: ' \t ' }), 422, 'E_VALIDATION');
    expectError(
      await api('POST', '/api/projects', { name: 'x'.repeat(61), sample: null }),
      422,
      'E_TEXT_LIMIT',
    );
    expectError(
      await api('POST', '/api/projects', { name: ' \t ', sample: null }),
      422,
      'E_VALIDATION',
    );
  });

  it('sanitises a new project name like a rename: "a\\tb" is stored as "a b"', async () => {
    const { project, version } = await create('a\tb');
    expect(project.name).toBe('a b');
    const detail = VersionDetail.parse(
      (await api('GET', `/api/versions/${version.versionId}`)).json(),
    );
    expect(detail.doc.name).toBe('a b');
  });

  it('hides a foreign project (404) and lets a sample be read but not renamed', async () => {
    const foreign = (await create('Judge project')).project.projectId;
    await setScope(foreign, 'judge');
    expectError(await api('GET', `/api/projects/${foreign}`), 404, 'E_NOT_FOUND');
    expectError(
      await api('PATCH', `/api/projects/${foreign}`, { name: 'Mine now' }),
      404,
      'E_NOT_FOUND',
    );
    expectError(await api('GET', `/api/projects/${foreign}/versions`), 404, 'E_NOT_FOUND');

    const sample = (await create('Sample project', 'I1')).project.projectId;
    await setScope(sample, 'sample');
    expectStatus(await api('GET', `/api/projects/${sample}`), 200);
    expectError(
      await api('PATCH', `/api/projects/${sample}`, { name: 'Renamed sample' }),
      404,
      'E_NOT_FOUND',
    );

    const listed = (await listAll(100)).ids;
    expect(listed).not.toContain(foreign);
    expect(listed).not.toContain(sample);
    expectError(await api('GET', '/api/projects/prj_aaaaaaaaaaaaaaaa'), 404, 'E_NOT_FOUND');
  });

  it('moves a project to the top of the list when a version is saved', async () => {
    const a = await create('Project A', 'I1');
    const b = await create('Project B', 'I1');
    expect((await list('?limit=2')).projects.map((item) => item.projectId)).toEqual([
      b.project.projectId,
      a.project.projectId,
    ]);

    const doc = { ...i1(), name: 'Project A' };
    const saved = await api('POST', `/api/projects/${a.project.projectId}/versions`, {
      parentId: a.version.versionId,
      clientRev: 1,
      doc: { ...doc, workload: { ...doc.workload, rps: 1500 } },
      inputOrigins: { '/workload/rps': 'user' },
    });
    expectStatus(saved, 201);
    expect(SavedVersion.parse(saved.json()).state).toBe('verified');
    expect((await list('?limit=1')).projects[0]?.projectId).toBe(a.project.projectId);
  });
});
