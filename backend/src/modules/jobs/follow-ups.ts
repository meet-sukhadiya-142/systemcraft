import { schema, type Tx } from '@systemcraft/db';
import { hashCanonical, type JobInput } from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import { newId } from '#core/ids.js';
import { allowanceOf } from './kinds.js';

const { jobs } = schema;

/**
 * G10 for a stored draft (A§10.5 I): one `alternatives` job on the proposal, inserted in the transaction that stores
 * it, so there is never a search without a proposal or two for one draft. It pins what the proposal pins, makes no
 * model call and takes the draft's tags and settings; the dispatcher picks it up on its next loop.
 */
export async function scheduleAlternatives(
  tx: Tx,
  draftJobId: string,
  proposal: { id: string; docHash: string; inputHash: string; runId: string },
): Promise<void> {
  const [draft] = await tx.select().from(jobs).where(eq(jobs.id, draftJobId));
  if (!draft) return;
  const input: JobInput = { kind: 'alternatives', proposalId: proposal.id };
  await tx
    .insert(jobs)
    .values({
      id: newId('job'),
      projectId: draft.projectId,
      versionId: null,
      kind: 'alternatives',
      status: 'queued',
      input,
      inputHash: hashCanonical({
        input,
        baseDocHash: proposal.docHash,
        basisId: null,
        baselineInputHash: proposal.inputHash,
        requirementRev: draft.requirementRev,
      }),
      idempotencyKey: `g10:${draftJobId}`,
      requirementRev: draft.requirementRev,
      baselineInputHash: proposal.inputHash,
      baselineRunId: proposal.runId,
      destinationHeadId: draft.destinationHeadId,
      proposalId: proposal.id,
      remaining: allowanceOf(input),
      config: draft.config,
      priority: draft.priority,
      tags: draft.tags,
    })
    .onConflictDoNothing({ target: [jobs.projectId, jobs.kind, jobs.idempotencyKey] });
}
