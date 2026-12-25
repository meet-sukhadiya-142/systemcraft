import { createDb, type DbHandle, schema } from '@systemcraft/db';
import { type PolicyContext, policyContextSchema } from '@systemcraft/domain';
import { z } from 'zod';
import { eq } from 'drizzle-orm';

// Read-only access through --db-url for the values the API does not expose (EVR-FR-10): the workspace's
// soft LLM quota (the hard spend guard is the ledger's own refusal), the proposal's policy (checklist
// severities escalate on traits), version/proposal counts (B6 "created nothing" rules) and the job's
// spent repair allowance (a valid answer sent back for must-have gaps is still a repair call). Everything
// is scoped to the eval workspace's own projects by project id.

/**
 * The repairs each job kind may spend — mirrors `KINDS[kind].allowance.repairs` in
 * backend/src/modules/jobs/kinds.ts, which tools may not import. Kept in sync by a test that reads the
 * kinds.ts source (tools/eval/test/ai-harness.test.ts).
 */
export const REPAIRS_ALLOWANCE: Record<string, number> = {
  draft: 2,
  advise: 2,
  report: 2,
  architect: 2,
  review: 2,
  alternatives: 0,
};

export class EvalDb {
  #handle: DbHandle;
  constructor(url: string) {
    this.#handle = createDb(url, { max: 2 });
  }

  get db() {
    return this.#handle.db;
  }

  async close() {
    await this.#handle.close();
  }

  /** The hard spend guard: the ledger refuses any reservation beyond this quota. */
  async setWorkspaceQuotaUsd(workspaceId: string, quotaUsd: number): Promise<void> {
    const micro = BigInt(Math.round(quotaUsd * 1_000_000));
    const updated = await this.#handle.db
      .update(schema.workspaces)
      .set({ llmQuotaMicroUsd: micro })
      .where(eq(schema.workspaces.id, workspaceId))
      .returning({ id: schema.workspaces.id });
    if (updated.length === 0) {
      throw new Error(`could not set llm_quota_micro_usd on workspace ${workspaceId}`);
    }
  }

  /** Graph versions and proposals a project holds (B6 rules: "created no new graph version or proposal"). */
  async projectCounts(projectId: string): Promise<{ versions: number; proposals: number }> {
    const versions = await this.#handle.db
      .select({ id: schema.graphVersions.id })
      .from(schema.graphVersions)
      .where(eq(schema.graphVersions.projectId, projectId));
    const proposals = await this.#handle.db
      .select({ id: schema.proposals.id })
      .from(schema.proposals)
      .where(eq(schema.proposals.projectId, projectId));
    return { versions: versions.length, proposals: proposals.length };
  }

  /**
   * Repair calls the job spent: its kind's repairs allowance minus `remaining.repairs`. The event-based
   * count only sees an `invalid` answer retried; a VALID answer sent back for must-have gaps (topology's
   * "Must-haves are repaired") is charged here the same way.
   */
  async repairsUsed(jobId: string, kind: string): Promise<number | null> {
    const [row] = await this.#handle.db
      .select({ remaining: schema.jobs.remaining })
      .from(schema.jobs)
      .where(eq(schema.jobs.id, jobId));
    if (!row) return null;
    const left =
      z.looseObject({ repairs: z.number().int().min(0) }).safeParse(row.remaining).data?.repairs ??
      0;
    return (REPAIRS_ALLOWANCE[kind] ?? 0) - left;
  }

  /** The engine run a proposal's checks used (`proposals.run_id`; not on the API's proposal read model). */
  async proposalRunId(proposalId: string): Promise<string | null> {
    const [row] = await this.#handle.db
      .select({ runId: schema.proposals.runId })
      .from(schema.proposals)
      .where(eq(schema.proposals.id, proposalId));
    return row?.runId ?? null;
  }

  /** The policy a draft ran under; G5 severities escalate when its traits match a rule's `escalate`. */
  async proposalPolicy(proposalId: string): Promise<PolicyContext | null> {
    const [row] = await this.#handle.db
      .select({ policy: schema.proposals.policy })
      .from(schema.proposals)
      .where(eq(schema.proposals.id, proposalId));
    if (!row) return null;
    return policyContextSchema.parse(row.policy);
  }
}
