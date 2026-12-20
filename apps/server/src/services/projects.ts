import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  AppError,
  ConfirmedRequirement,
  ProjectId,
  type CreateProjectRequest,
  type CreateProjectResponse,
  type GetProjectResponse,
  type ListProjectsResponse,
  type ProjectCreated,
  type ProjectListItem,
} from '@systemcraft/domain';
import type { Db } from '../db/client.js';
import { projects, requirementRevisions } from '../db/schema.js';
import { newId } from '../ids.js';
import type { Access } from '../security/access.js';
import { projectName } from '../security/text.js';
import type { Log, ServiceDeps } from './deps.js';
import {
  findReadableProject,
  headOf,
  projectNotFound,
  projectOf,
  type ProjectRow,
} from './project-rows.js';
import { resolveRun } from './runs.js';
import { blankDoc, sampleDoc } from './samples.js';
import { insertVersion, resolveHead, savedVersionOf } from './versions.js';

// CONTRACTS §5.4: create, list, rename and read projects. A new project's first version goes through the same
// validate → canonical run → store path as every save.

function listItemOf(row: ProjectRow): ProjectListItem {
  const { projectId, name, accessScope, headVersionId, updatedAt } = projectOf(row);
  return { projectId, name, accessScope, headVersionId, updatedAt };
}

function createdOf(row: ProjectRow): ProjectCreated {
  const { projectId, name, accessScope, headVersionId, createdAt } = projectOf(row);
  return { projectId, name, accessScope, headVersionId, createdAt };
}

export async function createProject(
  deps: ServiceDeps,
  log: Log,
  access: Access,
  request: CreateProjectRequest,
): Promise<CreateProjectResponse> {
  const name = projectName(request.name);
  const projectId = newId('project');
  const snapshotId = deps.bundles.bundles.pricing.snapshotId;
  const start =
    request.sample === null
      ? blankDoc(projectId, name, snapshotId)
      : sampleDoc(request.sample, name, snapshotId);
  const resolution = await resolveRun(deps, log, projectId, { doc: start.doc });
  return deps.db.transaction(async (tx) => {
    await tx.insert(projects).values({ id: projectId, accessScope: access.scope, name });
    const inserted = await insertVersion(tx, {
      projectId,
      parentId: null,
      doc: start.doc,
      inputOrigins: start.inputOrigins,
      requirementRev: null,
      changeSummary: null,
      resolution,
    });
    const [row] = await tx
      .update(projects)
      .set({ headVersionId: inserted.versionId, updatedAt: sql`now()` })
      .where(eq(projects.id, projectId))
      .returning();
    if (row === undefined) {
      throw new Error(`project ${projectId} missing after insert`);
    }
    return { project: createdOf(row), version: savedVersionOf(inserted, resolution, undefined) };
  });
}

// Keyset paging by (updated_at DESC, id DESC). The cursor keeps PostgreSQL's own text for updated_at, so the
// comparison is exact to the microsecond, which a JavaScript Date would round to milliseconds.

const CursorKey = z.tuple([
  z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:\d{2})?|Z)$/),
  ProjectId,
]);

/** The opaque `next` cursor: the last row's updated_at as PostgreSQL prints it, and its ID. */
export function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([updatedAt, id]), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): [string, string] {
  try {
    return CursorKey.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch (error) {
    throw new AppError('E_BAD_REQUEST', 'Malformed cursor', {
      details: [{ field: '/cursor' }],
      cause: error,
    });
  }
}

export async function listProjects(
  db: Db,
  access: Access,
  query: { cursor?: string | undefined; limit: number },
): Promise<ListProjectsResponse> {
  const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
  const rows = await db
    .select({ project: projects, cursorAt: sql<string>`${projects.updatedAt}::text` })
    .from(projects)
    .where(
      and(
        eq(projects.accessScope, access.scope),
        after === undefined
          ? undefined
          : sql`(${projects.updatedAt}, ${projects.id}) < (${after[0]}::timestamptz, ${after[1]})`,
      ),
    )
    .orderBy(desc(projects.updatedAt), desc(projects.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    projects: page.map((row) => listItemOf(row.project)),
    next:
      rows.length > query.limit && last !== undefined
        ? encodeCursor(last.cursorAt, last.project.id)
        : null,
  };
}

export async function renameProject(
  db: Db,
  access: Access,
  id: string,
  rawName: string,
): Promise<ProjectListItem> {
  const name = projectName(rawName);
  const [row] = await db
    .update(projects)
    .set({ name, updatedAt: sql`now()` })
    .where(and(eq(projects.id, id), eq(projects.accessScope, access.scope)))
    .returning();
  if (row === undefined) {
    throw projectNotFound();
  }
  return listItemOf(row);
}

async function requirementOf(db: Db, row: ProjectRow): Promise<ConfirmedRequirement | null> {
  if (row.requirementRev === null) {
    return null;
  }
  const [revision] = await db
    .select()
    .from(requirementRevisions)
    .where(
      and(
        eq(requirementRevisions.projectId, row.id),
        eq(requirementRevisions.rev, row.requirementRev),
      ),
    );
  if (revision === undefined) {
    throw new Error(
      `project ${row.id} points at missing requirement revision ${row.requirementRev}`,
    );
  }
  return ConfirmedRequirement.parse({
    rev: revision.rev,
    spec: revision.spec,
    traits: revision.traits,
    source: revision.source,
    confirmed: revision.confirmed,
    createdAt: revision.createdAt.toISOString(),
  });
}

export async function getProject(db: Db, access: Access, id: string): Promise<GetProjectResponse> {
  const row = await findReadableProject(db, id, access);
  const head = await resolveHead(db, row.id, headOf(row));
  // Coverage (G4) arrives with the requirement routes; until then there is nothing to cover.
  return {
    project: projectOf(row),
    head,
    requirement: await requirementOf(db, row),
    coverage: null,
  };
}
