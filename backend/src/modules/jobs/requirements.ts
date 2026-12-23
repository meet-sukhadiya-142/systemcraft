import { schema, type Tx } from '@systemcraft/db';
import {
  AppError,
  type ConfirmedRequirement,
  type PutRequirementRequest,
  type RequirementSpec,
} from '@systemcraft/domain';
import { eq, sql } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { requirementOf } from '#modules/editor/index.js';
import { audit, requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from './core.js';

const { projects, requirementRevisions } = schema;

// Module 08 JOB-01 (CONTRACTS §5.4, GD-22): the confirmed-requirement revisions. Each edit is a new revision
// numbered from the project's counter; the project's pointer names the current one. G4 coverage and G5
// findings arrive with module 10, so until then `coverage` is null and no findings are stored.

/** Inside the caller's transaction, with the project row locked: a new revision becomes the pointer. */
export async function newRequirementRevision(
  tx: Tx,
  projectId: string,
  revision: {
    spec: RequirementSpec;
    traits: string[];
    source: 'draft' | 'user' | 'sample';
    confirmed: boolean;
  },
): Promise<ConfirmedRequirement> {
  const [counter] = await tx
    .update(projects)
    .set({ requirementRevSeq: sql`${projects.requirementRevSeq} + 1` })
    .where(eq(projects.id, projectId))
    .returning({ rev: projects.requirementRevSeq });
  if (!counter) throw new AppError('E_NOT_FOUND', 'No such project.');
  const [row] = await tx
    .insert(requirementRevisions)
    .values({
      projectId,
      rev: counter.rev,
      spec: revision.spec,
      traits: revision.traits,
      source: revision.source,
      confirmed: revision.confirmed,
    })
    .returning();
  if (!row) throw new AppError('E_INTERNAL', 'The requirement could not be stored.');
  await tx
    .update(projects)
    .set({ requirementRev: counter.rev, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  return requirementOf(row);
}

export async function putRequirement(
  core: JobsCore,
  c: RequestContext,
  projectId: string,
  body: PutRequirementRequest,
) {
  return tenantDb(
    core.ctx,
    c,
  )(async (tx) => {
    await requireProject(tx, c, projectId, 'write');
    const [project] = await tx
      .select({ rev: projects.requirementRev })
      .from(projects)
      .where(eq(projects.id, projectId))
      .for('update');
    if (!project) throw new AppError('E_NOT_FOUND', 'No such project.');
    if (project.rev !== body.expectedRev) {
      throw new AppError('E_STALE_REQUIREMENT', 'The requirement changed; reload it first.', {
        details: [{ field: '/expectedRev', expected: body.expectedRev, current: project.rev }],
      });
    }
    const requirement = await newRequirementRevision(tx, projectId, {
      spec: body.spec,
      traits: [...new Set(body.traits)],
      source: 'user',
      confirmed: body.confirmed,
    });
    await audit(tx, {
      workspaceId: c.workspace.id,
      actorUserId: c.actor.userId,
      action: 'requirement.changed',
      targetType: 'project',
      targetId: projectId,
      details: { rev: requirement.rev, confirmed: requirement.confirmed },
    });
    return { requirement, coverage: null, findings: [] };
  });
}
