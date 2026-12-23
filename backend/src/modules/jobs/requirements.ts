import { schema, type Tx } from '@systemcraft/db';
import {
  AppError,
  type ConfirmedRequirement,
  type PutRequirementRequest,
  type PutRequirementResponse,
  type RequirementSpec,
} from '@systemcraft/domain';
import { eq, sql } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { requirementOf } from '#modules/editor/index.js';
import { audit, requireProject, tenantDb } from '#modules/identity/index.js';
import type { JobsCore } from './core.js';

const { projects, requirementRevisions } = schema;

// Module 08 JOB-01 (CONTRACTS §5.4, GD-22): the confirmed-requirement revisions. Each edit is a new revision
// numbered from the project's counter; the project's pointer names the current one. After the commit, module 10
// re-checks the head against the new revision (KNW-09): G4 coverage and the stored G5 findings change, while the
// version, its input hash and its engine run stay as they are.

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

/** Capabilities and traits must be in the pinned knowledge bundle; free text belongs in `spec.unmapped`. */
function checkVocabulary(core: JobsCore, body: PutRequirementRequest): void {
  const { capabilities, traits } = core.checks.subset;
  const knownCapabilities = new Set(capabilities.map((cap) => cap.id));
  const knownTraits = new Set(traits.map((trait) => trait.id));
  const details = [
    ...body.spec.capabilities.flatMap((cap, i) =>
      knownCapabilities.has(cap.id)
        ? []
        : [{ field: `/spec/capabilities/${i}/id`, value: cap.id, rule: 'unknown capability' }],
    ),
    ...body.traits.flatMap((trait, i) =>
      knownTraits.has(trait)
        ? []
        : [{ field: `/traits/${i}`, value: trait, rule: 'unknown trait' }],
    ),
  ];
  if (details.length > 0) {
    throw new AppError(
      'E_VALIDATION',
      'The requirement names capabilities or traits this release does not know.',
      {
        details,
      },
    );
  }
}

export async function putRequirement(
  core: JobsCore,
  c: RequestContext,
  projectId: string,
  body: PutRequirementRequest,
): Promise<PutRequirementResponse> {
  const tenant = tenantDb(core.ctx, c);
  const written = await tenant(async (tx) => {
    await requireProject(tx, c, projectId, 'write');
    checkVocabulary(core, body);
    const [project] = await tx
      .select({ rev: projects.requirementRev, head: projects.headVersionId })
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
    return { requirement, head: project.head };
  });
  const checked = written.head ? await core.checks.refresh(tenant, projectId, written.head) : null;
  return {
    requirement: written.requirement,
    coverage: checked?.coverage ?? null,
    findings: checked?.findings ?? [],
  };
}
