import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  type ArchitectureDoc,
  createJobResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  findingsResponseSchema,
  jobSchema,
  type Pipeline,
  policyContextSchema,
  projectDetailSchema,
  putRequirementResponseSchema,
  versionDetailSchema,
} from '@systemcraft/domain';
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { policyDigest, SAMPLE_REQUIREMENTS } from '@systemcraft/knowledge';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadKnowledgeBundle } from '#core/config/bundles.js';
import { dbTestApp, signUp } from '#core/testing.js';

// Module 10 KNW-09 against a real PostgreSQL: G5 findings stored on every verified save and requirement change,
// served by version or proposal, G4 coverage on the project view, and sample copies carrying their requirement.
// Another workspace's project answering 404 is part of the T-25 suite (backend/test/isolation).

const { engineRuns, proposals } = schema;
const TERMINAL = ['succeeded', 'degraded', 'failed', 'blocked', 'cancelled'];

const B4 = b4 as ArchitectureDoc;
const I1 = i1 as ArchitectureDoc;

/** A draft that proposes the B.4 document under the job's policy. */
const drafting: Pipeline = async function* (job, deps) {
  const head = await deps.engine.run({ doc: B4 });
  if (!head.ok || !job.destinationHeadVersionId) return { status: 'failed', result: null };
  const proposalId = await deps.store.saveProposal({
    proposedVersionDoc: B4,
    diffSummary: 'Drafted from the requirement',
    versionOrigin: 'ai_draft',
    inputOrigins: {},
    baseVersionId: job.baseVersionId,
    baselineRunId: null,
    destinationHeadVersionId: job.destinationHeadVersionId,
    basisId: null,
    checks: [{ gate: 'G1', status: 'pass' }],
    checkRunId: head.run.runId,
    policy: job.policy,
  });
  yield { type: 'partial_result', data: { kind: 'proposal', ref: proposalId } };
  return { status: 'succeeded', result: null };
};

/** A review that records one reviewer finding against its pinned proposal. */
const reviewing: Pipeline = async function* (_job, deps) {
  yield { type: 'stage', data: { stage: 'review', label: 'Reviewing', index: 1, total: 1 } };
  await deps.store.saveFindings([
    {
      source: 'reviewer',
      item: 'R1',
      severity: 'warn',
      nodeIds: ['db'],
      message: 'The reviewer would add a read replica.',
    },
  ]);
  return { status: 'succeeded', result: null };
};

describe.skipIf(!testDatabaseUrl())('policy checks and findings (module 10 KNW-09)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let cookie: string;

  beforeAll(async () => {
    t = await dbTestApp({
      jobs: {
        runner: true,
        pipelines: { draft: drafting, review: reviewing },
        timings: { dispatchIntervalMs: 100, sweepIntervalMs: 60_000, traceFlushMs: 50 },
      },
    });
    app = t.app;
    ({ cookie } = await signUp(app));
  }, 60_000);
  afterAll(async () => t?.close());

  const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { cookie } });

  const create = async (name: string, sample: 'I1' | 'B4' | 'B5' | 'B6') => {
    const response = await call('POST', '/api/projects', { name, sample });
    expect(response.statusCode).toBe(201);
    return createProjectResponseSchema.parse(response.json());
  };

  const findingsOf = async (projectId: string, target: string) => {
    const response = await call('GET', `/api/findings?projectId=${projectId}&${target}`);
    expect(response.statusCode).toBe(200);
    return findingsResponseSchema.parse(response.json()).findings;
  };

  const detail = async (projectId: string) =>
    projectDetailSchema.parse((await call('GET', `/api/projects/${projectId}`)).json());

  const settle = async (jobId: string) => {
    for (let i = 0; i < 200; i++) {
      const job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
      if (TERMINAL.includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`job ${jobId} did not finish`);
  };

  it('a sample copy carries its confirmed requirement, and the project view reports G4 coverage', async () => {
    // D-47: B.5 is the sample whose musts the 33-component palette fully covers.
    const { project, version } = await create('Pipeline', 'B5');
    const shown = await detail(project.projectId);
    expect(shown.requirement).toMatchObject({ rev: 1, source: 'sample', confirmed: true });
    expect(shown.requirement?.spec).toEqual(SAMPLE_REQUIREMENTS['B5']!.spec);
    expect(shown.coverage).toMatchObject({ status: 'pass', mustCoverage: 1 });
    const findings = await findingsOf(project.projectId, `versionId=${version.versionId}`);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.source === 'checklist' && f.status === 'open')).toBe(true);
    expect(findings.every((f) => f.target.kind === 'version')).toBe(true);
    const ranks = findings.map((f) => ['error', 'warn', 'info'].indexOf(f.severity));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('a blank or I1 project has no requirement and no coverage', async () => {
    const { project } = await create('Checkout', 'I1');
    const shown = await detail(project.projectId);
    expect(shown.requirement).toBeNull();
    expect(shown.coverage).toBeNull();
  });

  it('a requirement-only edit refreshes G4 and G5 while inputHash and resultHash stay the same', async () => {
    const { project, version } = await create('Checkout HA', 'I1');
    const before = await findingsOf(project.projectId, `versionId=${version.versionId}`);
    expect(before.find((f) => f.item === 'REL-01')).toMatchObject({
      severity: 'warn',
      nodeIds: ['db'],
    });
    const versionBefore = versionDetailSchema.parse(
      (await call('GET', `/api/versions/${version.versionId}`)).json(),
    );
    const runsBefore = await t.asSystem((tx) =>
      tx.select().from(engineRuns).where(eq(engineRuns.projectId, project.projectId)),
    );

    const put = await call('PUT', `/api/projects/${project.projectId}/requirement`, {
      expectedRev: null,
      spec: {
        domain: 'flash_sale',
        summary: 'Checkout that must stay up',
        capabilities: [{ id: 'availability.high', level: 'must' }],
        stated: [],
        unmapped: [],
        assumptions: [],
      },
      traits: ['high_availability'],
      confirmed: true,
    });
    expect(put.statusCode).toBe(200);
    const body = putRequirementResponseSchema.parse(put.json());
    // high_availability escalates REL-01 on the single-AZ database to an error (A§10.4.6).
    expect(body.findings.find((f) => f.item === 'REL-01')).toMatchObject({ severity: 'error' });
    expect(body.coverage).toMatchObject({ status: 'gaps' });
    expect(body.coverage?.capabilities).toEqual([
      expect.objectContaining({ id: 'availability.high', status: 'gap' }),
    ]);

    const after = await findingsOf(project.projectId, `versionId=${version.versionId}`);
    expect(after.map((f) => f.findingId).sort()).toEqual(
      body.findings.map((f) => f.findingId).sort(),
    );
    expect((await detail(project.projectId)).coverage).toEqual(body.coverage);
    const versionAfter = versionDetailSchema.parse(
      (await call('GET', `/api/versions/${version.versionId}`)).json(),
    );
    expect(versionAfter.inputHash).toBe(versionBefore.inputHash);
    expect(versionAfter.resultHash).toBe(versionBefore.resultHash);
    const runsAfter = await t.asSystem((tx) =>
      tx.select().from(engineRuns).where(eq(engineRuns.projectId, project.projectId)),
    );
    expect(runsAfter.length).toBe(runsBefore.length);
  });

  it('PUT requirement refuses capabilities and traits outside the knowledge bundle (422)', async () => {
    const { project } = await create('Unknown words', 'I1');
    const response = await call('PUT', `/api/projects/${project.projectId}/requirement`, {
      expectedRev: null,
      spec: {
        domain: 'flash_sale',
        summary: 'Payments',
        capabilities: [{ id: 'payments', level: 'must' }],
        stated: [],
        unmapped: [],
        assumptions: [],
      },
      traits: ['not_a_trait'],
      confirmed: true,
    });
    expect(response.statusCode).toBe(422);
    const envelope = errorEnvelopeSchema.parse(response.json());
    expect(envelope.code).toBe('E_VALIDATION');
    expect(envelope.details).toEqual([
      expect.objectContaining({ field: '/spec/capabilities/0/id', value: 'payments' }),
      expect.objectContaining({ field: '/traits/0', value: 'not_a_trait' }),
    ]);
  });

  it('COST-06 compares a stored provisioned-capacity run for steady DynamoDB tables', async () => {
    const { project, version } = await create('Tenants', 'B6');
    const findings = await findingsOf(project.projectId, `versionId=${version.versionId}`);
    const cost06 = findings.filter((f) => f.item === 'COST-06');
    expect(cost06.map((f) => f.nodeIds[0]).sort()).toEqual(['config', 'usagedb']);
    const runIds = cost06.map((f) => /priced run (run_\w+)/.exec(String(f.message))?.[1]);
    const stored = await t.asSystem((tx) =>
      tx
        .select({ id: engineRuns.id })
        .from(engineRuns)
        .where(eq(engineRuns.projectId, project.projectId)),
    );
    for (const runId of runIds) expect(stored.map((r) => r.id)).toContain(runId);
  });

  it('COST-04 compares a stored Lambda run for a lightly loaded service, and stays quiet when it is dearer', async () => {
    const quiet = await create('Busy', 'I1');
    const items = async (projectId: string, versionId: string) =>
      (await findingsOf(projectId, `versionId=${versionId}`)).filter((f) => f.item === 'COST-04');
    expect(await items(quiet.project.projectId, quiet.version.versionId)).toEqual([]);

    const doc = {
      ...I1,
      workload: { ...I1.workload, rps: 2 },
    };
    const saved = await call('POST', `/api/projects/${quiet.project.projectId}/versions`, {
      parentId: quiet.version.versionId,
      clientRev: 1,
      doc,
      inputOrigins: {},
    });
    expect(saved.statusCode, saved.body).toBe(201);
    const { versionId } = saved.json<{ versionId: string }>();
    const [finding] = await items(quiet.project.projectId, versionId);
    expect(finding).toMatchObject({ nodeIds: ['app'], severity: 'info' });
    const runId = /priced run (run_\w+)/.exec(String(finding?.message))?.[1];
    const [run] = await t.asSystem((tx) =>
      tx.select({ id: engineRuns.id }).from(engineRuns).where(eq(engineRuns.id, runId!)),
    );
    expect(run?.id).toBe(runId);
  });

  it('exactly one of versionId and proposalId (422 otherwise)', async () => {
    const { project, version } = await create('Targets', 'I1');
    const both = await call(
      'GET',
      `/api/findings?projectId=${project.projectId}&versionId=${version.versionId}&proposalId=prp_aaaaaaaaaaaaaaaa`,
    );
    const neither = await call('GET', `/api/findings?projectId=${project.projectId}`);
    for (const response of [both, neither]) {
      expect(response.statusCode).toBe(422);
      expect(errorEnvelopeSchema.parse(response.json()).code).toBe('E_VALIDATION');
    }
  });

  it("a proposal's findings are served for it, and for its applied version with appliedVersionId", async () => {
    const { project, version } = await create('Proposed', 'B4');
    const draft = createJobResponseSchema.parse(
      (
        await call('POST', '/api/jobs', {
          kind: 'draft',
          projectId: project.projectId,
          idempotencyKey: 'knw-09-draft',
          input: { kind: 'draft', requirement: 'A booking marketplace' },
        })
      ).json(),
    );
    const drafted = await settle(draft.jobId);
    expect(drafted.status).toBe('succeeded');
    const proposalId = drafted.proposal!.proposalId;

    // The proposal stores module 10's policy digest of the job's policy (CONTRACTS §3.5).
    const [row] = await t.asSystem((tx) =>
      tx.select().from(proposals).where(eq(proposals.id, proposalId)),
    );
    const stored = policyContextSchema.parse(row!.policy);
    expect(stored).toMatchObject({ requirementRev: 1, source: 'confirmed' });
    expect(row!.policyDigest).toBe(policyDigest(stored));

    const review = createJobResponseSchema.parse(
      (
        await call('POST', '/api/jobs', {
          kind: 'review',
          projectId: project.projectId,
          idempotencyKey: 'knw-09-review',
          input: { kind: 'review', proposalId },
        })
      ).json(),
    );
    expect((await settle(review.jobId)).status).toBe('succeeded');

    const forProposal = await findingsOf(project.projectId, `proposalId=${proposalId}`);
    expect(forProposal).toEqual([
      expect.objectContaining({
        source: 'reviewer',
        item: 'R1',
        target: { kind: 'proposal', proposalId, appliedVersionId: null },
      }),
    ]);

    const applied = await call('POST', `/api/jobs/${draft.jobId}/apply`, {
      expectedHeadVersionId: version.versionId,
      requirementRev: 1,
      dirty: false,
    });
    expect(applied.statusCode).toBe(201);
    const appliedVersionId = applied.json<{ versionId: string }>().versionId;

    const forVersion = await findingsOf(project.projectId, `versionId=${appliedVersionId}`);
    expect(forVersion.filter((f) => f.source === 'reviewer')).toEqual([
      expect.objectContaining({
        item: 'R1',
        target: { kind: 'proposal', proposalId, appliedVersionId },
      }),
    ]);
    expect(forVersion.some((f) => f.source === 'checklist')).toBe(true);
    const again = await findingsOf(project.projectId, `proposalId=${proposalId}`);
    expect(again[0]!.target).toEqual({ kind: 'proposal', proposalId, appliedVersionId });
  });

  it('serves exactly the reviewed knowledge cards; an unknown card is 404', async () => {
    // Unreviewed cards never reach the approved bundle (load.test.ts), so the route answers 404 for them.
    for (const card of loadKnowledgeBundle().authored) {
      const response = await call('GET', `/api/knowledge/cards/${card.cardId}`);
      expect(response.statusCode, card.cardId).toBe(card.reviewer === '' ? 404 : 200);
      if (response.statusCode === 200) {
        expect(response.json()).toMatchObject({ cardId: card.cardId, reviewer: card.reviewer });
      }
    }
    expect((await call('GET', '/api/knowledge/cards/noSuchCard')).statusCode).toBe(404);
  });
});
