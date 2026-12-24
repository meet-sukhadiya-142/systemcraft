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
      ['next', 'next_action'],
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
    expect(one.options[0]).toMatchObject({
      runId: again.options[0]?.runId,
      inputHash: version?.inputHash,
    });
    const runs = await t.asSystem((tx) =>
      tx.select().from(schema.engineRuns).where(eq(schema.engineRuns.projectId, projectId)),
    );
    // As built, 3×, 3× resized, the verified next step at each load, and the COST-04 Lambda run of the first save.
    const lambda = runs.filter((r) => JSON.stringify(r.result).includes('concurrency'));
    expect([runs.length, lambda.length]).toEqual([6, 1]);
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

  const post = (kind: string, body: object, as = cookie) =>
    call('POST', `/api/scenarios/${kind}`, { projectId, ...body }, as);
  const at3 = () => ({ versionId, surge: { multiplier: 3, mode: 'sustained' } });
  const stored = (r: Awaited<ReturnType<typeof post>>) => {
    expect(r.statusCode, r.body).toBe(201);
    return scenarioSetSchema.parse(r.json());
  };

  it('compares two scaling options, a swap and the version at one load after a reload', async () => {
    const scale = stored(await post('scaling', { basis: at3(), nodeId: 'db' }));
    const queue = stored(
      await post('swap', { basis: at3(), target: { edgeId: 'app__db', target: 'queueWorker' } }),
    );
    const of = (scenarioSetId: string, optionId: string) => ({
      kind: 'scenario_option',
      scenarioSetId,
      optionId,
    });
    const set = stored(
      await post('compare', {
        target: at3(),
        options: [
          { kind: 'version', versionId },
          of(scale.scenarioSetId, 'vertical'),
          of(scale.scenarioSetId, 'horizontal'),
          of(queue.scenarioSetId, 'swapped_sized'),
        ],
      }),
    );
    const runOf = (from: typeof set, id: string) =>
      from.options.find((o) => o.optionId === id)?.runId;
    expect(['A', 'B', 'C', 'D'].map((id) => runOf(set, id))).toEqual([
      runOf(scale, 'baseline'),
      runOf(scale, 'vertical'),
      runOf(scale, 'horizontal'),
      runOf(queue, 'swapped_sized'),
    ]);
    expect(set.comparison).toMatchObject({
      outcome: 'no_fit',
      noFit: { action: { kind: 'try_move', nodeId: 'gw', moveId: 'apigw_to_alb' } },
    });
    const loaded = await call('GET', `/api/scenarios/${set.scenarioSetId}`);
    expect(canonicalJson(loaded.json())).toBe(canonicalJson(set));

    // The verified next step replays to the same run when it is compared in turn.
    const again = stored(
      await post('compare', {
        target: at3(),
        options: [{ kind: 'version', versionId }, of(set.scenarioSetId, 'next')],
      }),
    );
    expect(runOf(again, 'B')).toBe(runOf(set, 'next'));
  });

  it('stores a blocked swap without a run, and compares it without evaluating it', async () => {
    const b4 = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Store', sample: 'B4' })).json(),
    );
    const ids = { projectId: b4.project.projectId, versionId: b4.version.versionId };
    const basis = { versionId: ids.versionId };
    const swapped = stored(
      await post('swap', {
        projectId: ids.projectId,
        basis,
        target: { nodeId: 'gw', target: 'loadBalancer.alb' },
      }),
    );
    expect(swapped.options.find((o) => o.optionId === 'swapped')).toMatchObject({
      patch: null,
      runId: null,
      blocked: { ruleId: 'apigw_to_alb' },
    });
    const set = stored(
      await post('compare', {
        projectId: ids.projectId,
        target: basis,
        options: [
          { kind: 'version', versionId: ids.versionId },
          { kind: 'scenario_option', scenarioSetId: swapped.scenarioSetId, optionId: 'swapped' },
        ],
      }),
    );
    expect(set.options[1]).toMatchObject({ runId: null, blocked: { stale: false } });
    // A set of one project cannot be compared in another.
    const crossed = await post('compare', {
      target: { versionId },
      options: [
        { kind: 'version', versionId },
        { kind: 'scenario_option', scenarioSetId: swapped.scenarioSetId, optionId: 'baseline' },
      ],
    });
    expect([crossed.statusCode, code(crossed)]).toEqual([404, 'E_NOT_FOUND']);
  });

  it('refuses unknown targets with 404 and targets without options with 422', async () => {
    const basis = { versionId };
    for (const [kind, body, status] of [
      ['scaling', { basis, nodeId: 'gone' }, 404],
      ['scaling', { basis, nodeId: 'gw' }, 422],
      ['swap', { basis, target: { nodeId: 'gone', target: 'nosql.dynamodb' } }, 404],
      ['swap', { basis, target: { edgeId: 'gone', target: 'queueWorker' } }, 404],
      ['swap', { basis, target: { nodeId: 'db', target: 'rdbms.aurora' } }, 422],
      ['swap', { basis, target: { edgeId: 'client__gw', target: 'queueWorker' } }, 422],
      ['compare', { target: basis, options: [{ kind: 'version', versionId }] }, 422],
    ] as const)
      expect((await post(kind, body)).statusCode, JSON.stringify(body)).toBe(status);
  });
});
