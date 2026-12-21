import { and, eq } from 'drizzle-orm';
import {
  AppError,
  ArchitectureDoc,
  ValidResult,
  type CapacityEntry,
  type Derivation,
  type DerivationResponse,
  type EngineInput,
  type Issue,
  type ResolvedInput,
  type RunRequest,
  type RunResponse,
  type StoredRun,
} from '@systemcraft/domain';
import type { EngineApi } from '../../core/compute/engine.js';
import { graphVersions } from '@systemcraft/db/schema';
import { newId } from '../../core/ids.js';
import { readableScopes, type Access } from '../identity/index.js';
import type { Log, ServiceDeps } from '../../core/context.js';
import { findWritableProject } from '../identity/index.js';
import {
  assertSnapshotLoaded,
  fillRunCache,
  findReadableRun,
  findRun,
  hasErrors,
  runResponse,
  storeRun,
  storedRunOf,
} from './runs.js';

// CONTRACTS §5.6: an explicit canonical evaluation of a saved version or an unsaved document (with an optional
// scenario). Runs are stored under the hash of the resolved input; only a scenario-free run verifies a version.

/**
 * The engine evaluates what-if scenarios (the failure tests, §5.6) only from SCN-08 (module 12) and throws for them until then,
 * so such a request is refused as a field error before any lookup and never reaches the compute pool.
 */
function assertEvaluableScenario(request: RunRequest): void {
  if (request.scenario?.kind === 'whatif') {
    throw new AppError('E_VALIDATION', 'What-if scenarios are not available yet', {
      details: [{ field: '/scenario/kind' }],
    });
  }
}

/** G1 or G2 errors on an explicit evaluation: 422 with the engine's issues, and no run is stored. */
export function graphInvalid(issues: Issue[]): AppError {
  return new AppError('E_GRAPH_INVALID', 'The graph has validation errors', { details: issues });
}

async function inputOf(
  deps: ServiceDeps,
  projectId: string,
  request: RunRequest,
): Promise<EngineInput> {
  if (request.versionId !== undefined) {
    const [version] = await deps.db
      .select({ doc: graphVersions.doc })
      .from(graphVersions)
      .where(and(eq(graphVersions.id, request.versionId), eq(graphVersions.projectId, projectId)));
    if (version === undefined) {
      throw new AppError('E_NOT_FOUND', 'Version not found');
    }
    const doc = ArchitectureDoc.parse(version.doc);
    assertSnapshotLoaded(doc, deps, '/versionId');
    return { doc };
  }
  if (request.doc === undefined) {
    throw new AppError('E_VALIDATION', 'Send exactly one of versionId or doc', {
      details: [{ field: '/versionId' }],
    });
  }
  assertSnapshotLoaded(request.doc, deps, '/doc/settings/pricingSnapshotId');
  return request.scenario === undefined
    ? { doc: request.doc }
    : { doc: request.doc, scenario: request.scenario };
}

export async function explicitRun(
  deps: ServiceDeps,
  log: Log,
  access: Access,
  request: RunRequest,
): Promise<RunResponse> {
  assertEvaluableScenario(request);
  const project = await findWritableProject(deps.db, request.projectId, access);
  const input = await inputOf(deps, project.id, request);
  const { bundles } = deps.bundles;
  const issues = deps.engine.validate(input.doc, bundles);
  if (hasErrors(issues)) {
    throw graphInvalid(issues);
  }
  const { inputHash } = deps.engine.canonicalise(input, bundles);
  const verifiesVersions = input.scenario === undefined;
  const stored = await findRun(deps.db, project.id, inputHash);
  if (stored !== null) {
    if (verifiesVersions) {
      await fillRunCache(deps.db, project.id, inputHash, stored.id);
    }
    return runResponse(stored, true);
  }
  let evaluation;
  try {
    evaluation = await deps.compute.evaluate(input);
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === 'E_ENGINE_TIMEOUT' || error.code === 'E_UNAVAILABLE')
    ) {
      throw error;
    }
    log.error({ err: error, projectId: project.id, inputHash }, 'evaluation failed');
    throw new AppError('E_UNAVAILABLE', 'The engine is unavailable; try again', { cause: error });
  }
  const { result, durationMs } = evaluation;
  if (!result.valid) {
    throw new AppError('E_GRAPH_INVALID', 'The graph cannot be evaluated', {
      details: result.issues,
    });
  }
  const runId = newId('run');
  const row = await storeRun(deps.db, project.id, inputHash, {
    id: runId,
    input,
    result,
    durationMs: Math.round(durationMs),
  });
  if (verifiesVersions) {
    await fillRunCache(deps.db, project.id, inputHash, row.id);
  }
  return runResponse(row, row.id !== runId);
}

export async function getRun(deps: ServiceDeps, access: Access, runId: string): Promise<StoredRun> {
  return storedRunOf(await findReadableRun(deps.db, runId, readableScopes(access)));
}

const CATALOG_REF = 'catalog:';

/** `catalog:<variant>/<tier>/<dimension>` or `catalog:<variant>/<dimension>`: (variant, tier) first, then variant. */
function capacityEntryOf(
  entries: readonly CapacityEntry[],
  ref: string,
): CapacityEntry | undefined {
  const parts = ref.slice(CATALOG_REF.length).split('/');
  const [variant, second, third] = parts;
  const tier = parts.length === 3 ? second : undefined;
  const dimension = parts.length === 3 ? third : second;
  const matches = (entry: CapacityEntry, wantedTier: string | undefined) =>
    entry.variant === variant && entry.tier === wantedTier && entry.dimension === dimension;
  return (
    entries.find((entry) => matches(entry, tier)) ??
    (tier === undefined ? undefined : entries.find((entry) => matches(entry, undefined)))
  );
}

function resolvedInputsOf(
  derivation: Derivation,
  capacity: readonly CapacityEntry[],
): ResolvedInput[] {
  const resolved: ResolvedInput[] = [];
  for (const [name, ref] of Object.entries(derivation.inputs)) {
    if (typeof ref !== 'string' || !ref.startsWith(CATALOG_REF)) {
      continue;
    }
    const entry = capacityEntryOf(capacity, ref);
    if (entry?.value === undefined) {
      continue;
    }
    resolved.push({
      name,
      value: entry.value,
      source: {
        type: entry.sourceType,
        ...(entry.sourceUrl === undefined ? {} : { sourceUrl: entry.sourceUrl }),
        ...(entry.rationale === undefined ? {} : { rationale: entry.rationale }),
        retrievedAt: entry.retrievedAt,
      },
    });
  }
  return resolved;
}

/** How one value of a stored result was derived, with the catalog inputs it cites and their provenance. */
export function derivationOf(
  engine: Pick<EngineApi, 'explain'>,
  capacity: readonly CapacityEntry[],
  result: ValidResult,
  pointer: string,
): DerivationResponse {
  if (!Object.hasOwn(result.derivations, pointer)) {
    throw new AppError('E_NOT_FOUND', `No derivation for ${pointer}`, {
      details: [{ field: '/pointer' }],
    });
  }
  const derivation = engine.explain(result, pointer);
  return { pointer, derivation, resolvedInputs: resolvedInputsOf(derivation, capacity) };
}

export async function getDerivation(
  deps: ServiceDeps,
  access: Access,
  runId: string,
  pointer: string,
): Promise<DerivationResponse> {
  const row = await findReadableRun(deps.db, runId, readableScopes(access));
  return derivationOf(
    deps.engine,
    deps.bundles.bundles.catalog.capacity,
    ValidResult.parse(row.result),
    pointer,
  );
}
