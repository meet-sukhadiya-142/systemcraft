import { schema, withTenant } from '@systemcraft/db';
import {
  AppError,
  type ApplyJobResponse,
  type applyJobRequestSchema,
  architectureDocSchema,
  aiVersionOriginSchema,
  hashCanonical,
  inputOriginsSchema,
  jobInputSchema,
  requirementSpecSchema,
  type SavedVersion,
  traitIdSchema,
} from '@systemcraft/domain';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '#core/http/context.js';
import { audit, requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from './core.js';
import { finaliseLocked, systemAppender } from './ownership.js';
import { newRequirementRevision } from './requirements.js';

const { jobs, projects, proposals } = schema;

// CONTRACTS §5.8 "Apply rules" and "Cancel" (module 04's apply rules, served here): one transaction locks
// the job and project rows; a checked proposal becomes one version with its origin, input origins and job.

export const proposedRequirementSchema = z.strictObject({
  spec: requirementSpecSchema,
  traits: z.array(traitIdSchema),
});
const searchStatusSchema = z.looseObject({
  search: z.looseObject({ status: z.string() }).optional(),
});

export async function applyJob(
  core: JobsCore,
  c: RequestContext,
  jobId: string,
  body: z.output<typeof applyJobRequestSchema>,
): Promise<ApplyJobResponse> {
  // 1. Local edits must be saved first, so no edit is ever invisible.
  if (body.dirty) {
    throw new AppError('E_UNSAVED_EDITS', 'Save your edits before applying.');
  }
  const tenant = tenantDb(core.ctx, c);

  // Read without locks, then evaluate outside the transaction (a confirmed draft re-runs its checks).
  const peek = await tenant(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    if (!job) throw new AppError('E_NOT_FOUND', 'No such job.');
    await requireProject(tx, c, job.projectId, 'apply');
    const [proposal] = await tx.select().from(proposals).where(eq(proposals.jobId, jobId));
    return { job, proposal };
  });
  if (!peek.proposal) throw new AppError('E_JOB_STATE', 'The job has no proposal to apply.');
  const proposalId = peek.proposal.id;
  const doc = architectureDocSchema.parse(peek.proposal.doc);
  const evaluated = await core.versions.evaluateDoc(tenant, peek.job.projectId, doc);

  let saved: SavedVersion | null = null;
  const applied = await tenant(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    const [project] = await tx
      .select({ head: projects.headVersionId, requirementRev: projects.requirementRev })
      .from(projects)
      .where(eq(projects.id, peek.job.projectId))
      .for('update');
    const [proposal] = await tx
      .select()
      .from(proposals)
      .where(and(eq(proposals.jobId, jobId), eq(proposals.id, proposalId)))
      .for('update');
    if (!job || !project || !proposal) throw new AppError('E_NOT_FOUND', 'No such job.');
    // 2. Only a checked proposal, once.
    if (proposal.state !== 'checked') {
      throw new AppError('E_JOB_STATE', `The proposal is already ${proposal.state}.`);
    }
    const origin = aiVersionOriginSchema.parse(proposal.versionOrigin);

    // 3. Drift: the pinned head and requirement against the current ones and the client's view.
    const drift: Record<string, unknown>[] = [];
    if (
      proposal.destinationHeadId !== project.head ||
      project.head !== body.expectedHeadVersionId
    ) {
      drift.push({
        field: '/expectedHeadVersionId',
        pinned: proposal.destinationHeadId,
        current: project.head,
        expected: body.expectedHeadVersionId,
      });
    }
    if (
      proposal.requirementRev !== project.requirementRev ||
      project.requirementRev !== body.requirementRev
    ) {
      drift.push({
        field: '/requirementRev',
        pinned: proposal.requirementRev,
        current: project.requirementRev,
        expected: body.requirementRev,
      });
    }
    // A continued search is judged by the request that began it.
    const input =
      (await core.search.lineage(tx, job.id)).at(-1)?.input ?? jobInputSchema.parse(job.input);
    if (input.kind === 'architect' && input.mode === 'improve') {
      // A proof holds at its basis only: another surge with the same head is drift (finding 16).
      if (hashCanonical(input.basis) !== hashCanonical(body.basis ?? null)) {
        drift.push({ field: '/basis', pinned: input.basis, supplied: body.basis ?? null });
      }
    }

    if (origin === 'ai_architect') {
      if (drift.length > 0) {
        throw new AppError(
          'E_PROOF_STALE',
          'The proof no longer matches the design; run the Architect again.',
          {
            details: drift,
          },
        );
      }
      const ref = searchStatusSchema.safeParse(job.resultRef);
      if (!ref.success || ref.data.search?.status !== 'OPTIMAL') {
        throw new AppError('E_JOB_STATE', 'Only a proven (OPTIMAL) improvement can be applied.');
      }
    } else if (drift.length > 0 && !body.confirmChangedHead) {
      throw new AppError('E_HEAD_CHANGED', 'The design or requirement changed since this draft.', {
        details: drift,
      });
    }
    if (drift.length > 0 && evaluated.state === 'invalid') {
      throw new AppError(
        'E_GRAPH_INVALID',
        'The draft is no longer valid against the current design.',
        {
          details: evaluated.issues,
        },
      );
    }

    // 4. One version with the proposal's origin, input origins and job; a draft, or a design proved from one,
    //    also adds its requirement.
    let requirementRev = project.requirementRev;
    if (proposal.proposedRequirement) {
      const proposed = proposedRequirementSchema.parse(proposal.proposedRequirement);
      const revision = await newRequirementRevision(tx, job.projectId, {
        spec: proposed.spec,
        traits: proposed.traits,
        source: 'draft',
        confirmed: false,
      });
      requirementRev = revision.rev;
    }
    const version = await core.versions.insertVersion(
      tx,
      job.projectId,
      project.head,
      architectureDocSchema.parse(proposal.doc),
      inputOriginsSchema.parse(proposal.inputOrigins),
      evaluated,
      {
        origin,
        jobId: job.id,
        changeSummary: proposal.diffSummary || undefined,
        ...(body.clientRev === undefined ? {} : { clientRev: body.clientRev }),
        now: new Date(),
        requirementRev,
      },
    );
    saved = version;
    await tx
      .update(proposals)
      .set({ state: 'applied', appliedVersionId: version.versionId })
      .where(eq(proposals.id, proposal.id));
    await audit(tx, {
      workspaceId: c.workspace.id,
      actorUserId: c.actor.userId,
      action: 'job.applied',
      targetType: 'project',
      targetId: job.projectId,
      details: { jobId: job.id, proposalId: proposal.id, versionId: version.versionId, origin },
    });
    return {
      versionId: version.versionId,
      headVersionId: version.versionId,
      origin,
      requirementRev,
      ...(body.clientRev === undefined ? {} : { clientRev: body.clientRev }),
    };
  });
  // The applied version's own checklist findings (module 10), after the commit.
  if (saved) await core.versions.checked(tenant, peek.job.projectId, saved);
  return applied;
}

/** Queued → cancelled now (200); running → cancel requested, ended at the next step boundary (202). */
export async function cancelJob(
  core: JobsCore,
  c: RequestContext,
  jobId: string,
): Promise<{ status: 'cancelled' } | { status: 'running'; cancelRequested: true }> {
  let published = false;
  const outcome = await tenantDb(
    core.ctx,
    c,
  )(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw new AppError('E_NOT_FOUND', 'No such job.');
    await requireProject(tx, c, job.projectId, 'run_job');
    if (job.status === 'queued') {
      const writer = systemAppender(tx, core.events, job.id, job.attempt);
      await finaliseLocked(tx, writer.append, job.id, {
        status: 'cancelled',
        result: null,
        error: null,
      });
      published = writer.appended() > 0;
      return { status: 'cancelled' as const };
    }
    if (job.status === 'running') {
      await tx.update(jobs).set({ cancelRequestedAt: new Date() }).where(eq(jobs.id, job.id));
      return { status: 'running' as const, cancelRequested: true as const };
    }
    throw new AppError('E_JOB_STATE', `The job is already ${job.status}.`);
  });
  if (published) core.bus.publish(jobId);
  return outcome;
}

/**
 * ADM-04 (D-51): after a workspace is deleted, its queued jobs end `cancelled` and its running ones are asked to
 * stop at their next step, exactly as the Cancel button does. Runs inside that workspace's tenant context.
 */
export async function cancelWorkspaceJobs(core: JobsCore, workspaceId: string): Promise<number> {
  const db = core.ctx.db?.db;
  if (!db) return 0;
  const touched: string[] = [];
  await withTenant(db, workspaceId, async (tx) => {
    const open = await tx
      .select({ id: jobs.id, status: jobs.status, attempt: jobs.attempt })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(
        and(eq(projects.workspaceId, workspaceId), inArray(jobs.status, ['queued', 'running'])),
      )
      .for('update', { of: jobs });
    for (const job of open) {
      if (job.status === 'queued') {
        const writer = systemAppender(tx, core.events, job.id, job.attempt);
        await finaliseLocked(tx, writer.append, job.id, {
          status: 'cancelled',
          result: null,
          error: null,
        });
      } else {
        await tx.update(jobs).set({ cancelRequestedAt: new Date() }).where(eq(jobs.id, job.id));
      }
      touched.push(job.id);
    }
  });
  for (const id of touched) core.bus.publish(id);
  return touched.length;
}
