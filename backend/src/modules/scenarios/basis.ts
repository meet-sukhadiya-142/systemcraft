import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type ArchitectureDoc,
  architectureDocSchema,
  type BasisRequest,
  type Bundles,
  type PolicyContext,
  type ScenarioBasis,
  type SurgeRequest,
  type SurgeSpec,
} from '@systemcraft/domain';
import { createBasis } from '@systemcraft/scenarios';
import { and, eq } from 'drizzle-orm';
import { requirementAt } from '#modules/editor/index.js';
import type { Checks } from '#modules/knowledge/index.js';

const { graphVersions, projects } = schema;

// CONTRACTS §5.7 step 1: a BasisRequest becomes one content-addressed ScenarioBasis with its pinned policy.

export const surgeSpecOf = (surge: SurgeRequest): SurgeSpec => ({ kind: 'surge', ...surge });

/** The policy of the project's current requirement; only a confirmed one adds rules (module 10). */
export async function currentPolicy(
  tx: Executor,
  projectId: string,
  checks: Checks,
): Promise<PolicyContext> {
  const [project] = await tx
    .select({ rev: projects.requirementRev })
    .from(projects)
    .where(eq(projects.id, projectId));
  return checks.policyOf(await requirementAt(tx, projectId, project?.rev ?? null));
}

export async function versionDoc(
  tx: Executor,
  projectId: string,
  versionId: string,
  field: string,
): Promise<{ doc: ArchitectureDoc; docHash: string; label: string }> {
  const [version] = await tx
    .select({
      doc: graphVersions.doc,
      docHash: graphVersions.docHash,
      changeSummary: graphVersions.changeSummary,
      createdAt: graphVersions.createdAt,
    })
    .from(graphVersions)
    .where(and(eq(graphVersions.id, versionId), eq(graphVersions.projectId, projectId)));
  if (!version) throw new AppError('E_NOT_FOUND', 'No such version.', { details: [{ field }] });
  const saved = version.createdAt.toISOString().slice(0, 16).replace('T', ' ');
  return {
    doc: architectureDocSchema.parse(version.doc),
    docHash: version.docHash,
    label: version.changeSummary ?? `Saved ${saved} UTC`,
  };
}

export async function resolveBasis(
  tx: Executor,
  projectId: string,
  request: BasisRequest,
  policy: Pick<PolicyContext, 'requirementRev'>,
  facts: { bundles: Bundles; knowledgeVersion: string },
  field = '/basis/versionId',
): Promise<ScenarioBasis> {
  const { doc, docHash } = await versionDoc(tx, projectId, request.versionId, field);
  return createBasis(
    {
      versionId: request.versionId,
      docHash,
      requirementRev: policy.requirementRev,
      doc,
      surge: request.surge ? surgeSpecOf(request.surge) : null,
      knowledgeVersion: facts.knowledgeVersion,
    },
    facts.bundles,
  );
}
