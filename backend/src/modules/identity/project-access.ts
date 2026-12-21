import { and, eq, inArray } from 'drizzle-orm';
import { AccessScope, AppError, type Project } from '@systemcraft/domain';
import type { Db, Tx } from '@systemcraft/db';
import { projects } from '@systemcraft/db/schema';
import { readableScopes, type Access } from './access.js';

// CONTRACTS §5.4 and module 01 §2.3 step 2: reads accept the session's scope and the samples; writes only the session's scope.
// Anything else is 404 E_NOT_FOUND, so a foreign project's existence is never revealed.

export type ProjectRow = typeof projects.$inferSelect;

export const projectNotFound = () => new AppError('E_NOT_FOUND', 'Project not found');

export function headOf(row: ProjectRow): string {
  if (row.headVersionId === null) {
    throw new Error(`project ${row.id} has no head version`);
  }
  return row.headVersionId;
}

export function projectOf(row: ProjectRow): Project {
  return {
    projectId: row.id,
    name: row.name,
    accessScope: AccessScope.parse(row.accessScope),
    headVersionId: headOf(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findReadableProject(
  db: Db | Tx,
  id: string,
  access: Access,
): Promise<ProjectRow> {
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), inArray(projects.accessScope, readableScopes(access))));
  if (row === undefined) {
    throw projectNotFound();
  }
  return row;
}

/** Writes need the session's own scope; `lock` takes the row lock the save and head transactions serialise on. */
export async function findWritableProject(
  db: Db | Tx,
  id: string,
  access: Access,
  options: { lock?: boolean } = {},
): Promise<ProjectRow> {
  const query = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.accessScope, access.scope)));
  const [row] = options.lock === true ? await query.for('update') : await query;
  if (row === undefined) {
    throw projectNotFound();
  }
  return row;
}
