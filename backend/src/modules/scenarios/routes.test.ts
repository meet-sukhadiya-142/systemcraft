import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  canonicalJson,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  scenarioSetSchema,
  storedRunSchema,
} from '@systemcraft/domain';
import surgeRequest from '@systemcraft/domain/fixtures/api/scenario-surge-request.sustained-3x.json' with { type: 'json' };
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createComputePool } from '#core/compute/pool.js';
import { dbTestApp, signUp } from '#core/testing.js';

describe.skipIf(!testDatabaseUrl())('SCN-02 scenario routes', () => {
  const compute = createComputePool(1);
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let cookie = '';
  let projectId = '';
  let versionId = '';

  const call = (method: 'GET' | 'POST', url: string, payload?: unknown, as = cookie) =>
    t.app.inject({ method, url, payload: payload as never, headers: { cookie: as } });
  const surge = (extra: object = {}, as = cookie) =>
    call(
      'POST',
      '/api/scenarios/surge',
      { ...surgeRequest, projectId, basis: { versionId }, ...extra },
      as,
    );
  const code = (r: { json: () => unknown }) => errorEnvelopeSchema.parse(r.json()).code;

  beforeAll(async () => {
    t = await dbTestApp({ compute });
    ({ cookie } = await signUp(t.app));
    const created = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Surge', sample: 'I1' })).json(),
    );
    projectId = created.project.projectId;
    versionId = created.version.versionId;
  }, 60_000);
  afterAll(async () => {
    await t?.close();
    await compute.destroy();
  });

  it('stores a complete set that reloads unchanged, with every delta bound to its runs', async () => {
    const response = await surge();
    expect(response.statusCode).toBe(201);
    const set = scenarioSetSchema.parse(response.json());
    expect(set.options.map((o) => [o.optionId, o.kind])).toEqual([
      ['A', 'baseline'],
      ['B', 'stressed'],
      ['C', 'survival'],
    ]);
    const loaded = await call('GET', `/api/scenarios/${set.scenarioSetId}`);
    expect(canonicalJson(loaded.json())).toBe(canonicalJson(response.json()));

    const cost = set.comparison.deltas.find((d) => d.deltaId === 'A-C-monthlyCost');
    const totals = await Promise.all(
      cost!.operands.map(async ({ runId }) => {
        const run = storedRunSchema.parse((await call('GET', `/api/engine/runs/${runId}`)).json());
        return run.result.cost.status === 'AVAILABLE' ? run.result.cost.totalMicroUsd : null;
      }),
    );
    expect(totals[0]).toBe(3_341_340_879);
    expect(cost!.value).toBe(totals[1]! - totals[0]!);
  });

  it('shares runs between sets: 1× is the version’s own run', async () => {
    const [version] = await t.asSystem((tx) =>
      tx.select().from(schema.graphVersions).where(eq(schema.graphVersions.id, versionId)),
    );
    const again = scenarioSetSchema.parse((await surge()).json());
    const one = scenarioSetSchema.parse((await surge({ multiplier: 1 })).json());
    expect(one.options).toHaveLength(1);
    expect(one.options[0]).toMatchObject({
      runId: again.options[0]?.runId,
      inputHash: version?.inputHash,
    });
    const runs = await t.asSystem((tx) =>
      tx.select().from(schema.engineRuns).where(eq(schema.engineRuns.projectId, projectId)),
    );
    expect(runs).toHaveLength(3);
  });

  it('refuses a missing version, a bad load, an invalid design and another workspace', async () => {
    const missing = await surge({ basis: { versionId: 'ver_aaaaaaaaaaaaaaaa' } });
    expect([missing.statusCode, code(missing)]).toEqual([404, 'E_NOT_FOUND']);
    const load = await surge({ multiplier: 0.5 });
    expect([load.statusCode, code(load)]).toEqual([422, 'E_VALIDATION']);

    const blank = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Blank', sample: null })).json(),
    );
    const invalid = await surge({
      projectId: blank.project.projectId,
      basis: { versionId: blank.version.versionId },
    });
    expect([invalid.statusCode, code(invalid)]).toEqual([422, 'E_GRAPH_INVALID']);

    const { cookie: other } = await signUp(t.app);
    expect((await surge({}, other)).statusCode).toBe(404);
  });
});
