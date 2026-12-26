import { schema, type Tx } from '@systemcraft/db';
import { hashCanonical, type JobInput } from '@systemcraft/domain';
import { and, eq } from 'drizzle-orm';
import { newId } from '#core/ids.js';
import type { JobsCore } from './core.js';
import { allowanceOf } from './kinds.js';
import type { Final } from './ownership.js';

const { jobs, proposals } = schema;

interface StoredProposal {
  id: string;
  docHash: string;
  inputHash: string;
  runId: string;
}

/**
 * One job on a proposal that another job stored, at most once per key. It pins what the proposal pins and takes that
 * job's tags, settings and priority; the dispatcher picks it up on its next loop.
 */
async function insertFollowUp(
  tx: Tx,
  parentJobId: string,
  input: JobInput,
  key: string,
  proposal: StoredProposal,
): Promise<void> {
  const [parent] = await tx.select().from(jobs).where(eq(jobs.id, parentJobId));
  if (!parent) return;
  await tx
    .insert(jobs)
    .values({
      id: newId('job'),
      projectId: parent.projectId,
      versionId: null,
      kind: input.kind,
      status: 'queued',
      input,
      inputHash: hashCanonical({
        input,
        baseDocHash: proposal.docHash,
        basisId: null,
        baselineInputHash: proposal.inputHash,
        requirementRev: parent.requirementRev,
      }),
      idempotencyKey: `${key}:${parentJobId}`,
      requirementRev: parent.requirementRev,
      baselineInputHash: proposal.inputHash,
      baselineRunId: proposal.runId,
      destinationHeadId: parent.destinationHeadId,
      proposalId: proposal.id,
      remaining: allowanceOf(input),
      config: parent.config,
      // The automatic review runs on the key its parent pinned, never on another one (KEY-03).
      keySource: parent.keySource,
      credentialId: parent.credentialId,
      priority: parent.priority,
      tags: parent.tags,
    })
    .onConflictDoNothing({ target: [jobs.projectId, jobs.kind, jobs.idempotencyKey] });
}

/**
 * G10 for a stored draft (A§10.5 I): one `alternatives` job on the proposal, inserted in the transaction that stores
 * it, so there is never a search without a proposal or two for one draft. It makes no model call.
 */
export const scheduleAlternatives = (
  tx: Tx,
  draftJobId: string,
  proposal: StoredProposal,
): Promise<void> =>
  insertFollowUp(
    tx,
    draftJobId,
    { kind: 'alternatives', proposalId: proposal.id },
    'g10',
    proposal,
  );

/**
 * R1 after a draft or an Architect result (A§10.5 K, §10.9): one review of the proposal the job stored, inserted in the
 * transaction that ends the job, so it never runs beside the work it reviews and never holds up Apply. Off with
 * `REVIEW_AUTORUN=false`; "Run review" then is the only way to get one.
 */
export async function scheduleReview(
  core: Pick<JobsCore, 'ctx' | 'pipelines'>,
  tx: Tx,
  job: { id: string; kind: string },
  final: Pick<Final, 'status'>,
): Promise<void> {
  if (!core.ctx.env.reviewAutoRun || !core.pipelines.review) return;
  if (job.kind !== 'draft' && job.kind !== 'architect') return;
  if (final.status !== 'succeeded' && final.status !== 'degraded') return;
  const [proposal] = await tx
    .select({
      id: proposals.id,
      docHash: proposals.docHash,
      inputHash: proposals.inputHash,
      runId: proposals.runId,
    })
    .from(proposals)
    .where(and(eq(proposals.jobId, job.id), eq(proposals.state, 'checked')));
  if (!proposal) return;
  await insertFollowUp(tx, job.id, { kind: 'review', proposalId: proposal.id }, 'r1', proposal);
}
