import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  createAdvisorPipeline,
  createArchitectPipeline,
  createDraftPipeline,
  createReportPipeline,
  createReviewPipeline,
} from '@systemcraft/ai';
import {
  architectureDocSchema,
  type Clarification,
  clarificationSchema,
  createJobResponseSchema,
  createProjectResponseSchema,
  decisionReportSchema,
  errorEnvelopeSchema,
  findingsResponseSchema,
  type Job,
  jobSchema,
  projectDetailSchema,
  scenarioSetSchema,
  sha256Hex,
} from '@systemcraft/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPromptFiles } from '#core/config/bundles.js';
import { dbTestApp, signUp, testEnv } from '#core/testing.js';

// AIA-07 and AID-01 through the real server: PostgreSQL, the job runner, the stores and the committed fixtures, with
// the pipelines main.ts registers. Only the model is simulated.

const { candidateEvals, graphVersions, jobEvents, jobs, llmPrompts, proposals } = schema;
const FLASH = 'Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month';
const TERMINAL = ['succeeded', 'degraded', 'failed', 'blocked', 'cancelled'];

describe.skipIf(!testDatabaseUrl())('AI pipelines on the server', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let cookie: string;
  beforeAll(async () => {
    const prompts = loadPromptFiles();
    t = await dbTestApp({
      jobs: {
        runner: true,
        pipelines: {
          advise: createAdvisorPipeline(prompts),
          architect: createArchitectPipeline(prompts),
          draft: createDraftPipeline(prompts),
          report: createReportPipeline(prompts),
          review: createReviewPipeline(prompts),
        },
        timings: { dispatchIntervalMs: 100, sweepIntervalMs: 60_000, traceFlushMs: 50 },
      },
    });
    ({ cookie } = await signUp(t.app));
  }, 60_000);
  afterAll(async () => t?.close());

  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    t.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const newProject = async (name: string) =>
    createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name, sample: 'I1' })).json(),
    ).project;
  const submit = (
    projectId: string,
    key: string,
    input: { kind: string } & Record<string, unknown>,
  ) => call('POST', '/api/jobs', { kind: input.kind, projectId, idempotencyKey: key, input });
  const settled = async (jobId: string): Promise<Job> => {
    for (let i = 0; i < 300; i++) {
      const job = jobSchema.parse((await call('GET', `/api/jobs/${jobId}`)).json());
      if (TERMINAL.includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`job ${jobId} did not finish`);
  };
  const run = async (
    projectId: string,
    key: string,
    input: { kind: string } & Record<string, unknown>,
  ) => {
    const response = await submit(projectId, key, input);
    expect(response.statusCode, response.body).toBe(202);
    return settled(createJobResponseSchema.parse(response.json()).jobId);
  };
  const answersFor = (job: Job, question: Clarification) => ({
    clarificationId: question.clarificationId,
    sourceJobId: job.jobId,
    textHash: question.textHash,
    items: question.items.map((item) => ({ itemId: item.itemId, optionIndex: 0, value: 6000 })),
  });

  it('a requirement is asked about, answered, drafted, applied once and searched for a cheaper design', async () => {
    const project = await newProject('Flash sale');
    const asked = await run(project.projectId, 'draft-round-1', {
      kind: 'draft',
      requirement: FLASH,
    });
    expect(asked).toMatchObject({ status: 'succeeded', result: { type: 'clarification' } });
    expect(asked.proposal ?? null).toBeNull();
    const question = clarificationSchema.parse(asked.result?.clarification);
    const answers = answersFor(asked, question);

    const partial = await submit(project.projectId, 'draft-partial', {
      kind: 'draft',
      requirement: FLASH,
      answers: { ...answers, items: answers.items.slice(1) },
    });
    expect(partial.statusCode).toBe(422);
    expect(errorEnvelopeSchema.parse(partial.json()).code).toBe('E_VALIDATION');
    const elsewhere = await submit(project.projectId, 'draft-elsewhere', {
      kind: 'draft',
      requirement: `${FLASH}, please`,
      answers,
    });
    expect(elsewhere.statusCode).toBe(422);

    const drafted = await run(project.projectId, 'draft-round-2', {
      kind: 'draft',
      requirement: FLASH,
      answers,
    });
    expect(drafted).toMatchObject({
      status: 'succeeded',
      origin: 'fixture',
      result: { type: 'report' },
      proposal: { state: 'checked', readyToApply: { versionOrigin: 'ai_draft' } },
    });
    const report = decisionReportSchema.parse(
      (await call('GET', `/api/reports/${drafted.result!.id}`)).json(),
    );
    expect(report.status).toBe('complete');
    expect(report.narrative.segments.some((s) => s.kind === 'metric')).toBe(true);

    // G10 was queued with the proposal, on the same draft, once.
    const search = await t.asSystem((tx) =>
      tx
        .select({ id: jobs.id, proposalId: jobs.proposalId })
        .from(jobs)
        .where(and(eq(jobs.projectId, project.projectId), eq(jobs.kind, 'alternatives'))),
    );
    expect(search).toEqual([
      { id: expect.any(String), proposalId: drafted.proposal!.readyToApply.proposalId },
    ]);
    expect(TERMINAL).toContain((await settled(search[0]!.id)).status);

    const applied = await call('POST', `/api/jobs/${drafted.jobId}/apply`, {
      expectedHeadVersionId: project.headVersionId,
      requirementRev: null,
      dirty: false,
    });
    expect(applied.statusCode, applied.body).toBe(201);
    const detail = projectDetailSchema.parse(
      (await call('GET', `/api/projects/${project.projectId}`)).json(),
    );
    expect(detail.project.headVersionId).toBe(applied.json().versionId);
    const stored = await t.asSystem(async (tx) => ({
      versions: await tx
        .select({ id: graphVersions.id })
        .from(graphVersions)
        .where(eq(graphVersions.projectId, project.projectId)),
      proposals: await tx
        .select({ doc: proposals.doc })
        .from(proposals)
        .where(eq(proposals.projectId, project.projectId)),
    }));
    expect(stored.versions).toHaveLength(2);
    expect(stored.proposals).toHaveLength(1);
    const { doc } = stored.proposals[0]!;
    expect(Object.keys(architectureDocSchema.parse(doc).layout)).toHaveLength(14);
  }, 60_000);

  it('answers to a second question keep the ones already given', async () => {
    const project = await newProject('Two rounds');
    const requirement = 'Flash-sale checkout at 2,000 RPS';
    const first = await submit(project.projectId, 'rounds-1', { kind: 'draft', requirement });
    const { jobId } = createJobResponseSchema.parse(first.json());
    await settled(jobId);
    // The text has no fixture, so the two raised questions are written in place of a model's.
    const item = (field: string) => ({
      itemId: `missing_required:${field}`,
      field,
      kind: 'missing_required',
      spans: [],
      message: field,
      options: [{ kind: 'typed', unit: 'usd', min: 1, max: 100_000, label: field }],
    });
    const raise = async (id: string, clarificationId: string, field: string) => {
      const clarification = {
        clarificationId,
        textHash: sha256Hex(requirement),
        items: [item(field)],
      };
      await t.asSystem((tx) =>
        tx
          .update(jobs)
          .set({
            resultRef: { result: { type: 'clarification', id: clarificationId, clarification } },
          })
          .where(eq(jobs.id, id)),
      );
      return { clarification, id };
    };
    const reply = ({ clarification, id }: Awaited<ReturnType<typeof raise>>, value: number) => ({
      kind: 'draft',
      requirement,
      answers: {
        clarificationId: clarification.clarificationId,
        sourceJobId: id,
        textHash: clarification.textHash,
        items: [{ itemId: clarification.items[0]!.itemId, optionIndex: 0, value }],
      },
    });
    const one = await raise(jobId, 'clr_aaaaaaaaaaaaaaaa', 'budgetUsd');
    const second = await submit(project.projectId, 'rounds-2', reply(one, 900));
    const secondId = createJobResponseSchema.parse(second.json()).jobId;
    await settled(secondId);
    const two = await raise(secondId, 'clr_bbbbbbbbbbbbbbbb', 'sendRatePerSec');
    const third = await submit(project.projectId, 'rounds-3', reply(two, 50));
    const [row] = await t.asSystem((tx) =>
      tx
        .select({ input: jobs.input })
        .from(jobs)
        .where(eq(jobs.id, createJobResponseSchema.parse(third.json()).jobId)),
    );
    expect(row?.input).toMatchObject({
      answers: {
        clarificationId: 'clr_bbbbbbbbbbbbbbbb',
        items: [
          { itemId: 'missing_required:budgetUsd', value: 900 },
          { itemId: 'missing_required:sendRatePerSec', value: 50 },
        ],
      },
    });
  }, 60_000);

  it('a stored surge comparison becomes a report that passes G8', async () => {
    const project = await newProject('Report');
    const surge = await call('POST', '/api/scenarios/surge', {
      projectId: project.projectId,
      basis: { versionId: project.headVersionId },
      multiplier: 3,
      mode: 'sustained',
    });
    const set = scenarioSetSchema.parse(surge.json());
    const job = await run(project.projectId, 'report-1', {
      kind: 'report',
      scenarioSetId: set.scenarioSetId,
    });
    expect(job).toMatchObject({ status: 'succeeded', tags: ['fixture:surge-3x'] });
    const report = (await call('GET', `/api/reports/${job.result!.id}`)).json();
    expect(report).toMatchObject({
      jobId: job.jobId,
      status: 'complete',
      comparison: { outcome: 'no_fit' },
    });
    expect(report.prosCons).toHaveLength(8);
  }, 60_000);

  const textOf = (answer: { segments: { text?: string; display?: string }[] }) =>
    answer.segments.map((x) => x.text ?? x.display ?? '').join('');

  it('the Advisor answers in one thread: a comparison, a what-if, a search and a concept', async () => {
    // Its own user: five questions and the drafts above are over one user's AI job limit.
    ({ cookie } = await signUp(t.app));
    const project = await newProject('Advisor');
    let threadId: string | undefined;
    const ask = async (key: string, question: string) => {
      const response = await submit(project.projectId, key, {
        kind: 'advise',
        question,
        ...(threadId ? { threadId } : {}),
      });
      expect(response.statusCode, response.body).toBe(202);
      const job = await settled(createJobResponseSchema.parse(response.json()).jobId);
      expect(job, question).toMatchObject({
        status: 'succeeded',
        result: { type: 'advisor_message' },
      });
      // The job says which thread it writes to, so a first question can be followed up.
      threadId ??= job.threadId;
      expect(job.threadId).toBe(threadId);
      const thread = (await call('GET', `/api/advisor/threads/${threadId}`)).json();
      return thread.messages.at(-1);
    };

    const amber = await ask('advisor-0', 'Why is the database amber?');
    expect(textOf(amber.answer)).toMatch(
      /^PostgreSQL is in the Warning band, shown in amber[\s\S]*utilisation is 80%/,
    );

    const database = await ask('advisor-db', 'what db is used in this?');
    expect(textOf(database.answer)).toMatch(/^PostgreSQL: RDS \(PostgreSQL\), size sql\.small/);
    const secure = await ask('advisor-secure', 'Is this architecture secure?');
    expect(textOf(secure.answer)).toContain('There is no web application firewall');
    expect(secure.suggestedActions).toEqual(['run_review']);

    const compared = await ask('advisor-1', 'Should we move the database to NoSQL for a 3× surge?');
    expect(textOf(compared.answer)).toMatch(/^No option meets every target\./);
    const refs = compared.toolResults as { tool: string; ref: string }[];
    expect(refs.map((r) => r.tool)).toEqual(['runSurge', 'swapComponent', 'report']);
    const report = (await call('GET', `/api/reports/${refs.at(-1)!.ref}`)).json();
    expect(report).toMatchObject({ status: 'complete', comparison: { outcome: 'no_fit' } });

    const surged = await ask('advisor-2', 'What happens at 3× traffic?');
    expect(textOf(surged.answer)).toContain('The closest is 3× resized.');

    const cheaper = await ask('advisor-3', 'Do we need API Gateway here?');
    expect(textOf(cheaper.answer)).toMatch(
      /costs less than this one[\s\S]*Monthly cost|This design: monthly cost/i,
    );
    expect(cheaper.toolResults).toMatchObject([{ tool: 'findCheaper' }]);

    const concept = await ask('advisor-4', 'How does cache-aside work?');
    expect(concept.answer.segments.some((x: { kind: string }) => x.kind === 'citation')).toBe(true);

    const thread = (await call('GET', `/api/advisor/threads/${threadId}`)).json();
    expect(thread.messages.map((m: { role: string }) => m.role)).toEqual(
      Array.from({ length: 7 }, () => ['user', 'assistant']).flat(),
    );
    // The last planner call saw the thread, without a figure in it.
    const calls = await t.asSystem((tx) =>
      tx
        .select({ messages: llmPrompts.redactedMessages })
        .from(llmPrompts)
        .where(eq(llmPrompts.projectId, project.projectId)),
    );
    const histories = calls
      .map((c) => JSON.stringify(c.messages))
      .filter((m) => m.includes('\\"history\\":[{'));
    expect(histories.length).toBeGreaterThan(0);
    for (const m of histories)
      expect(m.split('\\"history\\":')[1]!.split(']')[0]).not.toContain('$');
  }, 90_000);

  const reviewsOf = (projectId: string) =>
    t.asSystem((tx) =>
      tx
        .select({ id: jobs.id, proposalId: jobs.proposalId, tags: jobs.tags })
        .from(jobs)
        .where(and(eq(jobs.projectId, projectId), eq(jobs.kind, 'review'))),
    );
  const findingsOf = async (projectId: string, target: string) =>
    findingsResponseSchema
      .parse((await call('GET', `/api/findings?projectId=${projectId}&${target}`)).json())
      .findings.filter((f) => f.source === 'reviewer');

  describe('the reviewer', () => {
    beforeAll(async () => {
      ({ cookie } = await signUp(t.app));
    });
    const ITEMS = ['J1', 'J2'];
    /** The flash-sale draft, its one question answered. */
    const draftOf = async (projectId: string) => {
      const input = { kind: 'draft', requirement: FLASH };
      const asked = await run(projectId, 'reviewed-round-1', input);
      const answers = answersFor(asked, clarificationSchema.parse(asked.result?.clarification));
      expect(await reviewsOf(projectId)).toEqual([]);
      return run(projectId, 'reviewed-round-2', { ...input, answers });
    };

    it('AID-FR-21 · a draft is reviewed once by itself, after it ended and without holding up Apply', async () => {
      const project = await newProject('Reviewed draft');
      const drafted = await draftOf(project.projectId);
      expect(drafted, JSON.stringify(drafted.error)).toMatchObject({ status: 'succeeded' });
      const { proposalId } = drafted.proposal!.readyToApply;
      const reviews = await reviewsOf(project.projectId);
      expect(reviews).toEqual([{ id: expect.any(String), proposalId, tags: drafted.tags }]);

      const applied = await call('POST', `/api/jobs/${drafted.jobId}/apply`, {
        expectedHeadVersionId: project.headVersionId,
        requirementRev: null,
        dirty: false,
      });
      expect(applied.statusCode, applied.body).toBe(201);
      const review = await settled(reviews[0]!.id);
      expect(review, JSON.stringify(review.error)).toMatchObject({
        status: 'succeeded',
        result: { type: 'findings', id: review.jobId },
      });
      expect(review.startedAt! >= drafted.finishedAt!).toBe(true);
      const found = await findingsOf(project.projectId, `proposalId=${proposalId}`);
      expect(found.map((f) => f.item)).toEqual(ITEMS);
      const { versionId } = applied.json<{ versionId: string }>();
      for (const f of found)
        expect(f.target).toEqual({ kind: 'proposal', proposalId, appliedVersionId: versionId });
      expect(await findingsOf(project.projectId, `versionId=${versionId}`)).toHaveLength(
        ITEMS.length,
      );

      // "Run review" on the same proposal is answered in simulated mode too.
      const again = await run(project.projectId, 'review-again', { kind: 'review', proposalId });
      expect(again).toMatchObject({ status: 'succeeded', tags: drafted.tags });
      // One of them is set aside and stays so; the checks of the design are not for the user to dismiss.
      const patch = (id: string, status: string) =>
        t.app.inject({
          method: 'PATCH',
          url: `/api/findings/${id}`,
          headers: { cookie },
          payload: { status },
        });
      const { findings: open, review: state } = findingsResponseSchema.parse(
        (
          await call('GET', `/api/findings?projectId=${project.projectId}&versionId=${versionId}`)
        ).json(),
      );
      expect(state).toEqual({ jobId: again.jobId, status: 'succeeded' });
      const [first] = open.filter((f) => f.source === 'reviewer');
      const dismissed = await patch(first!.findingId, 'dismissed');
      expect(dismissed.json()).toMatchObject({ findingId: first!.findingId, status: 'dismissed' });
      const after = await findingsOf(project.projectId, `versionId=${versionId}`);
      expect(after.find((f) => f.findingId === first!.findingId)?.status).toBe('dismissed');
      const computed = open.find((f) => f.source === 'checklist')!;
      expect((await patch(computed.findingId, 'dismissed')).statusCode).toBe(422);
      expect((await patch('fnd_zzzzzzzzzzzzzzzz', 'open')).statusCode).toBe(404);

      // Only the latest review of a design is listed, also through the version it became.
      for (const target of [`proposalId=${proposalId}`, `versionId=${versionId}`]) {
        const listed = await findingsOf(project.projectId, target);
        expect(listed.map((f) => f.item)).toEqual(ITEMS);
        for (const f of listed) expect(found.map((x) => x.findingId)).not.toContain(f.findingId);
      }
    }, 60_000);

    it('a review outlives an edit, and what people decided about it outlives a new review', async () => {
      const project = await newProject('Review after an edit');
      const { projectId } = project;
      const first = project.headVersionId;
      await run(projectId, 'review-first', { kind: 'review' });
      const read = async (versionId: string, more = '') =>
        findingsResponseSchema.parse(
          (
            await call('GET', `/api/findings?projectId=${projectId}&versionId=${versionId}${more}`)
          ).json(),
        );
      const reviewer = (r: Awaited<ReturnType<typeof read>>) =>
        r.findings
          .filter((f) => f.source === 'reviewer')
          .map(({ item, status, target }) => ({ item, status, target }));
      const found = (await read(first)).findings.filter((f) => f.source === 'reviewer');
      for (const [item, status] of [
        ['J6', 'fixed'],
        ['J7', 'dismissed'],
      ] as const) {
        const patched = await t.app.inject({
          method: 'PATCH',
          url: `/api/findings/${found.find((f) => f.item === item)!.findingId}`,
          headers: { cookie },
          payload: { status },
        });
        expect(patched.json()).toMatchObject({ status });
      }

      // An edit that leaves the engine's input as it is, so simulated AI still knows the design.
      const { doc } = (await call('GET', `/api/versions/${first}`)).json();
      const edit = async (label: string, parentId: string) => {
        doc.nodes[0].label = label;
        const saved = await call('POST', `/api/projects/${projectId}/versions`, {
          parentId,
          clientRev: 1,
          doc,
          inputOrigins: {},
        });
        expect(saved.statusCode, saved.body).toBe(201);
        return saved.json<{ versionId: string }>().versionId;
      };
      const second = await edit('Shoppers', first);
      const third = await edit('Shoppers and guests', second);

      // Without the flag nothing changes for other readers; with it the review is still there, with its version.
      const plainRead = await read(third);
      expect(reviewer(plainRead)).toEqual([]);
      expect(plainRead).not.toHaveProperty('earlierVersionId');
      const kept = await read(third, '&earlier=true');
      const target = { kind: 'version', versionId: first };
      expect(kept).toMatchObject({ review: null, earlierVersionId: first });
      expect(reviewer(kept)).toEqual([
        { item: 'J6', status: 'fixed', target },
        { item: 'J7', status: 'dismissed', target },
      ]);

      // Reviewed again: its own findings, with the decisions carried over.
      await run(projectId, 'review-third', { kind: 'review' });
      const again = await read(third, '&earlier=true');
      expect(again).not.toHaveProperty('earlierVersionId');
      expect(reviewer(again)).toEqual([
        { item: 'J6', status: 'fixed', target: { kind: 'version', versionId: third } },
        { item: 'J7', status: 'dismissed', target: { kind: 'version', versionId: third } },
      ]);
      // Another project never sees any of it.
      const other = await newProject('Not reviewed');
      expect(
        reviewer(
          findingsResponseSchema.parse(
            (
              await call(
                'GET',
                `/api/findings?projectId=${other.projectId}&versionId=${other.headVersionId}&earlier=true`,
              )
            ).json(),
          ),
        ),
      ).toEqual([]);
    }, 60_000);

    it('AID-FR-20 · a saved version is reviewed on demand, against its stored run', async () => {
      const project = await newProject('Reviewed version');
      const job = await run(project.projectId, 'review-version', { kind: 'review' });
      expect(job, JSON.stringify(job.error)).toMatchObject({
        status: 'succeeded',
        versionId: project.headVersionId,
        baselineRunId: expect.any(String),
      });
      const target = { kind: 'version', versionId: project.headVersionId };
      const found = await findingsOf(project.projectId, `versionId=${project.headVersionId}`);
      expect(found).toMatchObject([
        { item: 'J6', nodeIds: ['gw'], target },
        { item: 'J7', nodeIds: ['gw', 'lb'], fixMoveId: 'apigw_to_alb', target },
      ]);
    }, 60_000);

    it('a second attempt stores no finding twice', async () => {
      const project = await newProject('Review crash');
      const job = await run(project.projectId, 'review-crash', { kind: 'review' });
      // Back to a crash after the findings were stored and before the checkpoint was.
      await t.asSystem((tx) =>
        tx
          .update(jobs)
          .set({
            status: 'queued',
            attempt: 1,
            checkpoint: {},
            resultRef: null,
            finishedAt: null,
            dispatchedAt: null,
          })
          .where(eq(jobs.id, job.jobId)),
      );
      expect(await settled(job.jobId)).toMatchObject({ attempt: 2, status: 'succeeded' });
      const target = `versionId=${project.headVersionId}`;
      expect(await findingsOf(project.projectId, target)).toHaveLength(2);
    }, 60_000);

    it('REVIEW_AUTORUN=false · no review follows a draft, and "Run review" still works', async () => {
      const prompts = loadPromptFiles();
      const off = await dbTestApp({
        env: testEnv({ REVIEW_AUTORUN: 'false' }),
        jobs: {
          runner: true,
          pipelines: { draft: createDraftPipeline(prompts), review: createReviewPipeline(prompts) },
          timings: { dispatchIntervalMs: 100, sweepIntervalMs: 60_000, traceFlushMs: 50 },
        },
      });
      const before = { t, cookie };
      try {
        t = off;
        ({ cookie } = await signUp(off.app));
        const project = await newProject('On demand');
        const drafted = await draftOf(project.projectId);
        expect(drafted.proposal).not.toBeNull();
        expect(await reviewsOf(project.projectId)).toEqual([]);
        const { proposalId } = drafted.proposal!.readyToApply;
        const asked = await run(project.projectId, 'review-asked', { kind: 'review', proposalId });
        expect(asked.status).toBe('succeeded');
      } finally {
        ({ t, cookie } = before);
        await off.close();
      }
    }, 60_000);
  });

  describe('the Architect', () => {
    beforeAll(async () => {
      // Its own user, below one user's AI job limit.
      ({ cookie } = await signUp(t.app));
    });
    const improve = (versionId: string | null) => ({
      kind: 'architect',
      mode: 'improve',
      basis: { versionId },
      space: { preset: 'i1_ingress' },
    });
    const callsOf = (jobId: string) =>
      t.asSystem(async (tx) =>
        (
          await tx
            .select({ payload: jobEvents.payload })
            .from(jobEvents)
            .where(and(eq(jobEvents.jobId, jobId), eq(jobEvents.type, 'llm_call')))
            .orderBy(jobEvents.seq)
        ).map((e) => (e.payload as { task: string }).task),
      );

    it('proves I1 without its gateway, explains it, and applies it once', async () => {
      const project = await newProject('Architect');
      const job = await run(project.projectId, 'architect-1', improve(project.headVersionId));
      expect(job, JSON.stringify(job.error)).toMatchObject({
        status: 'succeeded',
        origin: 'fixture',
        result: { type: 'report' },
        search: { status: 'OPTIMAL' },
        proposal: { state: 'checked', readyToApply: { versionOrigin: 'ai_architect' } },
      });
      const report = decisionReportSchema.parse(
        (await call('GET', `/api/reports/${job.result!.id}`)).json(),
      );
      expect(textOf(report.narrative as never)).toMatch(
        /^Proven: .*replace API Gateway with an Application Load Balancer.*saves \$2,395\.20/,
      );
      const [review] = await reviewsOf(project.projectId);
      expect(review).toMatchObject({ proposalId: job.proposal!.readyToApply.proposalId });
      expect(await settled(review!.id)).toMatchObject({ status: 'succeeded' });
      const apply = (basis: object) =>
        call('POST', `/api/jobs/${job.jobId}/apply`, {
          expectedHeadVersionId: project.headVersionId,
          requirementRev: null,
          basis,
          dirty: false,
        });
      // The proof holds at the load it was made for.
      const stale = await apply({
        versionId: project.headVersionId,
        surge: { multiplier: 3, mode: 'sustained' },
      });
      expect(errorEnvelopeSchema.parse(stale.json()).code).toBe('E_PROOF_STALE');
      const applied = await apply({ versionId: project.headVersionId });
      expect(applied.statusCode, applied.body).toBe(201);
      const twice = await apply({ versionId: project.headVersionId });
      expect(twice.statusCode).toBe(409);
    }, 60_000);

    it('starts from numbers alone, without a version of its own', async () => {
      const project = await newProject('Numbers');
      const job = await run(project.projectId, 'architect-numbers', {
        kind: 'architect',
        mode: 'from_numbers',
        workload: { rps: 500, readShare: 0.8, payloadKB: 2 },
        constraints: { monthlyBudgetUsd: 1500, maxLatencyMs: 200, feasibilityMode: 'no_critical' },
        space: { preset: 'i1_ingress' },
      });
      // No simulated answer exists for these numbers: the search proves its result without the model.
      expect(job).toMatchObject({
        status: 'degraded',
        versionId: null,
        search: { status: 'OPTIMAL' },
        proposal: { state: 'checked', readyToApply: { baseVersionId: null } },
      });
      const { proposedVersionDoc, inputOrigins } = job.proposal!.readyToApply;
      expect(proposedVersionDoc.workload.rps).toBe(500);
      expect(inputOrigins['/workload/rps']).toBe('user');
      const rows = await t.asSystem((tx) =>
        tx
          .select({ base: candidateEvals.baseVersionId, run: candidateEvals.baselineRunId })
          .from(candidateEvals)
          .where(eq(candidateEvals.jobId, job.jobId)),
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row).toEqual({ base: null, run: job.baselineRunId });
      const applied = await call('POST', `/api/jobs/${job.jobId}/apply`, {
        expectedHeadVersionId: project.headVersionId,
        requirementRev: null,
        dirty: false,
      });
      expect(applied.statusCode, applied.body).toBe(201);
    }, 60_000);

    it('a second attempt repeats no paid round', async () => {
      const project = await newProject('Crash');
      const job = await run(project.projectId, 'architect-crash', improve(project.headVersionId));
      const before = await callsOf(job.jobId);
      expect(before.filter((task) => task === 'architect_moves').length).toBeGreaterThan(0);
      // Back to where a crash before the explanation would leave it.
      await t.asSystem(async (tx) => {
        const [row] = await tx.select().from(jobs).where(eq(jobs.id, job.jobId));
        const checkpoint = { ...(row!.checkpoint as Record<string, unknown>) };
        delete checkpoint['architect.report'];
        const rounds = checkpoint['architect.rounds'] as { finished: boolean };
        checkpoint['architect.rounds'] = { ...rounds, finished: true };
        await tx
          .update(jobs)
          .set({
            status: 'queued',
            attempt: 1,
            checkpoint,
            resultRef: null,
            finishedAt: null,
            dispatchedAt: null,
          })
          .where(eq(jobs.id, job.jobId));
      });
      const again = await settled(job.jobId);
      expect(again).toMatchObject({ attempt: 2, search: job.search });
      expect(again.proposal?.proposalId).toBe(job.proposal?.proposalId);
      const calls = await callsOf(job.jobId);
      const rounds = (of: string[]) => of.filter((task) => task === 'architect_moves').length;
      expect(rounds(calls)).toBe(rounds(before));
      expect(calls.slice(before.length)).not.toContain('architect_moves');
    }, 60_000);
  });
});
