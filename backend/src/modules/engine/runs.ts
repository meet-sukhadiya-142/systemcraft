import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import {
  AppError,
  EngineInput,
  StoredRun,
  ValidResult,
  type AccessScope,
  type ArchitectureDoc,
  type Issue,
  type RunResponse,
} from '@systemcraft/domain';
import type { Db, Tx } from '@systemcraft/db';
import { engineRuns, graphVersions, projects } from '@systemcraft/db/schema';
import { newId } from '../../core/ids.js';
import type { Log, ServiceDeps } from '../../core/context.js';

// Module 04 §2.5 and CONTRACTS §5.5: canonical runs are looked up by (project_id, input_hash) first and evaluated in the compute pool
// otherwise. A run is stored under the hash of its resolved input only, never under a hash the caller names.

export type RunRow = typeof engineRuns.$inferSelect;
export type RunError = 'E_ENGINE_TIMEOUT' | 'E_UNAVAILABLE';
export type ComputedRun = {
  id: string;
  input: EngineInput;
  result: ValidResult;
  durationMs: number;
};

/** G1/G2 errors (no hash, no run), or the canonical hash with a stored run, a fresh one or the reason for neither. */
export type Resolution =
  | { state: 'invalid'; issues: Issue[] }
  | {
      state: 'valid';
      issues: Issue[];
      inputHash: string;
      stored: RunRow | null;
      computed: ComputedRun | null;
      runError: RunError | null;
    };

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

/** Settings.pricingSnapshotId must name a snapshot present in the image. */
export function assertSnapshotLoaded(doc: ArchitectureDoc, deps: ServiceDeps, field: string): void {
  const loaded = deps.bundles.bundles.pricing.snapshotId;
  if (doc.settings.pricingSnapshotId !== loaded) {
    throw new AppError(
      'E_BUNDLE_MISSING',
      `Pricing snapshot ${doc.settings.pricingSnapshotId} is not in this build (it has ${loaded})`,
      { details: [{ field }] },
    );
  }
}

export async function findRun(
  db: Db | Tx,
  projectId: string,
  inputHash: string,
): Promise<RunRow | null> {
  const [row] = await db
    .select()
    .from(engineRuns)
    .where(and(eq(engineRuns.projectId, projectId), eq(engineRuns.inputHash, inputHash)));
  return row ?? null;
}

export async function resolveRun(
  deps: ServiceDeps,
  log: Log,
  projectId: string,
  input: EngineInput,
): Promise<Resolution> {
  const { bundles } = deps.bundles;
  const issues = deps.engine.validate(input.doc, bundles);
  if (hasErrors(issues)) {
    return { state: 'invalid', issues };
  }
  const { inputHash } = deps.engine.canonicalise(input, bundles);
  const stored = await findRun(deps.db, projectId, inputHash);
  if (stored !== null) {
    return { state: 'valid', issues, inputHash, stored, computed: null, runError: null };
  }
  try {
    const { result, durationMs } = await deps.compute.evaluate(input);
    if (!result.valid) {
      return { state: 'invalid', issues: result.issues };
    }
    const computed = { id: newId('run'), input, result, durationMs: Math.round(durationMs) };
    return { state: 'valid', issues, inputHash, stored: null, computed, runError: null };
  } catch (error) {
    const runError: RunError =
      error instanceof AppError && error.code === 'E_ENGINE_TIMEOUT'
        ? 'E_ENGINE_TIMEOUT'
        : 'E_UNAVAILABLE';
    // An expected "no canonical result" (E_UNAVAILABLE from the engine) is one line; anything else keeps its stack.
    const reason =
      error instanceof AppError && error.code === 'E_UNAVAILABLE'
        ? { reason: error.message }
        : { err: error };
    log.warn({ ...reason, projectId, inputHash, runError }, 'canonical run not computed');
    return { state: 'valid', issues, inputHash, stored: null, computed: null, runError };
  }
}

/** Inserts the run unless the project already has one for the hash, then returns whichever is stored. */
export async function storeRun(
  tx: Db | Tx,
  projectId: string,
  inputHash: string,
  run: ComputedRun,
): Promise<RunRow> {
  await tx
    .insert(engineRuns)
    .values({
      id: run.id,
      projectId,
      inputHash,
      input: run.input,
      result: run.result,
      resultHash: run.result.resultHash,
      versions: run.result.versions,
      durationMs: run.durationMs,
    })
    .onConflictDoNothing({ target: [engineRuns.projectId, engineRuns.inputHash] });
  const stored = await findRun(tx, projectId, inputHash);
  if (stored === null) {
    throw new Error(`engine run for ${inputHash} missing after insert`);
  }
  return stored;
}

/** graph_versions.run_id is a derived cache of the (project_id, input_hash) association. */
export async function fillRunCache(
  db: Db | Tx,
  projectId: string,
  inputHash: string,
  runId: string,
): Promise<void> {
  await db
    .update(graphVersions)
    .set({ runId })
    .where(
      and(
        eq(graphVersions.projectId, projectId),
        eq(graphVersions.inputHash, inputHash),
        or(isNull(graphVersions.runId), ne(graphVersions.runId, runId)),
      ),
    );
}

export function runResponse(row: RunRow, cached: boolean): RunResponse {
  return {
    runId: row.id,
    inputHash: row.inputHash,
    resultHash: row.resultHash,
    cached,
    durationMs: row.durationMs,
    result: ValidResult.parse(row.result),
  };
}

export function storedRunOf(row: RunRow): StoredRun {
  return StoredRun.parse({
    runId: row.id,
    input: EngineInput.parse(row.input),
    result: row.result,
    durationMs: row.durationMs,
  });
}

/** A run of a project the scopes may read; anything else is 404, so existence is never revealed. */
export async function findReadableRun(
  db: Db,
  runId: string,
  scopes: AccessScope[],
): Promise<RunRow> {
  const [row] = await db
    .select({ run: engineRuns })
    .from(engineRuns)
    .innerJoin(projects, eq(projects.id, engineRuns.projectId))
    .where(and(eq(engineRuns.id, runId), inArray(projects.accessScope, scopes)));
  if (row === undefined) {
    throw new AppError('E_NOT_FOUND', 'Run not found');
  }
  return row.run;
}
