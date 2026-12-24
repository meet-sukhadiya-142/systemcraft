import type { Job } from '@systemcraft/domain';
import { isApiError } from '@/shared/api/client';
import { applyJob } from './api';
import type { AssistantPort } from './store';

// AIA-FR-19: flush → check the pins → apply → show the new head. The server decides; this only keeps the user's work.

export type ApplyOutcome =
  | { status: 'applied'; previous: string; versionId: string }
  /** The design or the requirement moved since the draft began; the user may still apply it. */
  | { status: 'drifted'; changed: ('design' | 'requirement')[] }
  | { status: 'failed'; message: string };

export async function applyProposal(
  job: Job,
  requirementRev: number | null,
  port: AssistantPort,
  confirmed = false,
): Promise<ApplyOutcome> {
  const head = await port.save();
  if (!head) {
    return { status: 'failed', message: 'Your latest edits could not be saved yet. Try again.' };
  }
  const changed: ('design' | 'requirement')[] = [
    ...(head === job.destinationHeadVersionId ? [] : ['design' as const]),
    ...(requirementRev === job.requirementRev ? [] : ['requirement' as const]),
  ];
  if (changed.length > 0 && !confirmed) return { status: 'drifted', changed };
  // Typing from here on stays pending, on top of the version this call makes.
  const revision = port.revision();
  try {
    const { versionId } = await applyJob(job.jobId, {
      expectedHeadVersionId: head,
      requirementRev,
      clientRev: revision,
      dirty: false,
      ...(confirmed ? { confirmChangedHead: true } : {}),
    });
    await port.adopt(versionId, revision);
    return { status: 'applied', previous: head, versionId };
  } catch (error) {
    if (isApiError(error, 'E_HEAD_CHANGED') && !confirmed) {
      return { status: 'drifted', changed: ['design'] };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'The draft could not be applied.',
    };
  }
}
