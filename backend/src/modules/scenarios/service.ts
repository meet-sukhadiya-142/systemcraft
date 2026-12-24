import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type ComputedOption,
  type EngineInput,
  type PolicyContext,
  type ScenarioComputation,
  type ScenarioOption,
  type ScenarioRequest,
  type ScenarioSet,
  scenarioSetSchema,
  surgeSpecSchema,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import {
  computeScenario,
  type ScenarioCall,
  type scenarioSet as scenarioSetTask,
} from '#core/compute/tasks/scenario-set.js';
import type { ModuleContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import type { RunService } from '#modules/engine/index.js';
import type { TenantDb } from '#modules/identity/index.js';
import type { Checks } from '#modules/knowledge/index.js';
import { currentPolicy, resolveBasis } from './basis.js';

const { scenarioSets } = schema;

// Module 12 §2.7 (CONTRACTS §5.7): resolve the basis, compute in the pool, then store the runs and the complete set
// in one transaction. A read returns the stored set and never recalculates it.

export const SCENARIO_TIMEOUT_MS = 5000;

type Prepared = ScenarioCall & { setSpec: ScenarioSet['spec'] };

export function createScenarioService(ctx: ModuleContext, runs: RunService, checks: Checks) {
  const bundles = ctx.bundles.catalog.bundles;
  const facts = { bundles, knowledgeVersion: ctx.bundles.knowledge.knowledge.version };

  async function prepare(
    tx: Executor,
    projectId: string,
    request: ScenarioRequest,
    pinned: PolicyContext | undefined,
  ): Promise<Prepared> {
    const policy = pinned ?? (await currentPolicy(tx, projectId, checks));
    if (request.kind !== 'surge')
      throw new AppError('E_UNAVAILABLE', `The ${request.kind} scenario is not available yet.`);
    const spec = surgeSpecSchema.safeParse({ kind: 'surge', ...request.spec });
    if (!spec.success || request.basis.surge)
      throw new AppError('E_VALIDATION', 'A surge needs a 1× basis and a multiplier of 1 to 20.', {
        details: [{ field: request.basis.surge ? '/basis/surge' : '/multiplier' }],
      });
    const basis = await resolveBasis(tx, projectId, request.basis, policy, facts);
    return { kind: 'surge', basis, spec: spec.data, policy, setSpec: spec.data };
  }

  async function compute(call: ScenarioCall): Promise<ReturnType<typeof scenarioSetTask>> {
    if (ctx.compute)
      return ctx.compute.run('scenarioSet', call, { timeoutMs: SCENARIO_TIMEOUT_MS });
    const started = performance.now();
    return {
      computation: computeScenario(call, bundles),
      durationMs: performance.now() - started,
    };
  }

  /** Stores each distinct valid input once and returns the run ID of every option. */
  async function storeRuns(
    tx: Executor,
    projectId: string,
    options: readonly ComputedOption[],
    durationMs: number,
  ): Promise<Map<string, string>> {
    const byHash = new Map<string, string>();
    const byOption = new Map<string, string>();
    for (const { optionKey, input, result } of options) {
      if (!input || !result?.valid) continue;
      const known = byHash.get(result.inputHash);
      const runId =
        known ?? (await runs.store(tx, projectId, input, { result, durationMs })).run.runId;
      byHash.set(result.inputHash, runId);
      byOption.set(optionKey, runId);
    }
    return byOption;
  }

  const optionOf = (o: ComputedOption, runId: string | undefined): ScenarioOption => {
    const result = o.result?.valid ? o.result : null;
    return {
      optionId: o.optionKey,
      kind: o.kind,
      label: o.label,
      ...(o.spec ? { spec: o.spec } : {}),
      ...(o.versionId ? { versionId: o.versionId } : {}),
      patch: o.patch,
      runId: runId ?? null,
      inputHash: o.inputHash,
      resultHash: result?.resultHash ?? null,
      verdict: result?.verdict.overall ?? null,
      totalMicroUsd: result?.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null,
      systemMaxRps: result?.ceilings.systemMaxRps ?? null,
      e2eMs: result
        ? Object.values(result.regimes)
            .map((r) => r.latency.e2eMs)
            .reduce((a, b) => (a === 'unstable' || b === 'unstable' ? 'unstable' : Math.max(a, b)))
        : null,
      ...(o.blocked ? { blocked: o.blocked } : {}),
      ...(o.sizing ? { sizing: o.sizing } : {}),
      notes: o.notes,
    };
  };

  async function persist(
    tx: Executor,
    projectId: string,
    call: Prepared,
    computation: ScenarioComputation,
    durationMs: number,
  ): Promise<ScenarioSet> {
    const evaluated = computation.options.filter((o) => o.result).length;
    // One pool task evaluates every option, so each run carries its share of the task's time.
    const runOf = await storeRuns(
      tx,
      projectId,
      computation.options,
      durationMs / Math.max(1, evaluated),
    );
    const set: ScenarioSet = {
      scenarioSetId: newId('scn'),
      projectId,
      versionId: call.basis.versionId,
      basis: call.basis,
      kind: computation.kind,
      spec: call.setSpec,
      options: computation.options.map((o) => optionOf(o, runOf.get(o.optionKey))),
      comparison: {
        ...computation.comparison,
        deltas: computation.comparison.deltas.map(({ operands, ...delta }) => ({
          ...delta,
          operands: operands.map(({ optionKey, pointer }) => {
            const runId = runOf.get(optionKey);
            if (!runId) throw new AppError('E_INTERNAL', 'A delta names an option without a run.');
            return { runId, pointer };
          }),
        })),
      },
      ...(computation.surge ? { surge: computation.surge } : {}),
      createdAt: new Date().toISOString(),
    };
    await tx.insert(scenarioSets).values({
      id: set.scenarioSetId,
      projectId,
      versionId: set.versionId,
      basisId: set.basis.basisId,
      basis: set.basis,
      kind: set.kind,
      spec: set.spec,
      options: set.options,
      runIds: [...new Set(runOf.values())],
      comparison: set.comparison,
      surge: set.surge ?? null,
      versions: set.basis.versions,
      createdAt: new Date(set.createdAt),
    });
    return set;
  }

  /** The base design must be valid: an invalid one has no baseline to compare with. */
  function requireValid(input: EngineInput): void {
    const issues = runs.validate(input);
    if (issues.some((i) => i.severity === 'error'))
      throw new AppError('E_GRAPH_INVALID', 'The graph has validation errors.', {
        details: issues,
      });
  }

  return {
    /** The caller has checked access to the project. A job passes the policy it pinned at submission. */
    async run(
      tenant: TenantDb,
      projectId: string,
      request: ScenarioRequest,
      pinned?: PolicyContext,
    ): Promise<ScenarioSet> {
      const call = await tenant((tx) => prepare(tx, projectId, request, pinned));
      requireValid(call.basis.input);
      const { computation, durationMs } = await compute(call);
      return tenant((tx) => persist(tx, projectId, call, computation, durationMs));
    },

    /** A stored set visible in the caller's tenant transaction. */
    async get(tx: Executor, scenarioSetId: string): Promise<ScenarioSet> {
      const [row] = await tx.select().from(scenarioSets).where(eq(scenarioSets.id, scenarioSetId));
      if (!row) throw new AppError('E_NOT_FOUND', 'No such scenario set.');
      return scenarioSetSchema.parse({
        scenarioSetId: row.id,
        projectId: row.projectId,
        versionId: row.versionId,
        basis: row.basis,
        kind: row.kind,
        spec: row.spec,
        options: row.options,
        comparison: row.comparison,
        ...(row.surge ? { surge: row.surge } : {}),
        createdAt: row.createdAt.toISOString(),
      });
    },
  };
}

export type ScenarioService = ReturnType<typeof createScenarioService>;
