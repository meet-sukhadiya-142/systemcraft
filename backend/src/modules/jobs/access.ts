import { type Executor, schema } from '@systemcraft/db';
import { AppError } from '@systemcraft/domain';
import { and, eq, inArray } from 'drizzle-orm';
import type { RequestContext } from '#core/http/context.js';
import { type ProjectAction, requireProject } from '#modules/identity/index.js';

const { jobs, projects } = schema;

const noSuchJob = () => new AppError('E_NOT_FOUND', 'No such job.');

/**
 * A job of the caller's workspace, with the caller allowed `action` on its project (D-31). The row is read only
 * among the workspace's projects, not just through row-level security, and a job elsewhere, in a deleted
 * project or that never existed all answer the same 404 "No such job." (AI-07), so no ID leaks across tenants.
 */
export async function requireJob(
  tx: Executor,
  c: RequestContext,
  jobId: string,
  action: ProjectAction,
  options: { lock?: boolean } = {},
): Promise<typeof jobs.$inferSelect> {
  const query = tx
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        inArray(
          jobs.projectId,
          tx
            .select({ id: projects.id })
            .from(projects)
            .where(eq(projects.workspaceId, c.workspace.id)),
        ),
      ),
    );
  const [job] = options.lock ? await query.for('update') : await query;
  if (!job) throw noSuchJob();
  await requireProject(tx, c, job.projectId, action).catch((error: unknown) => {
    throw error instanceof AppError && error.code === 'E_NOT_FOUND' ? noSuchJob() : error;
  });
  return job;
}
