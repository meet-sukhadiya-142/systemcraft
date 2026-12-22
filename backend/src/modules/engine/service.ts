import { type Database, schema } from '@systemcraft/db';
import {
  AppError,
  type EngineInput,
  type Issue,
  type StoredRun,
  type ValidResult,
} from '@systemcraft/domain';
import { canonicalise, evaluate, inputHashOf, validate } from '@systemcraft/engine';
import { and, eq } from 'drizzle-orm';
import type { ModuleContext } from '#core/http/context.js';
import { requireProject } from '#modules/identity/index.js';
import { newId } from '#core/ids.js';
import type { EvaluateOutput } from '#core/compute/tasks/evaluate.js';

const { engineRuns } = schema;

// Module 03 canonical runs (CONTRACTS §5.6): stored once per (project, input hash), evaluated on the compute
// pool with the 2 s limit, and shared by the explicit run route and every version save (module 04).

export const ENGINE_TIMEOUT_MS = 2000;

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

export interface RunRef {
  runId: string;
  resultHash: string;
  durationMs: number;
}

export type RunOutcome =
  | { kind: 'ok'; run: RunRef; cached: boolean; result: ValidResult }
  | { kind: 'invalid'; issues: Issue[] };

export function createRunService(ctx: ModuleContext) {
  const bundles = ctx.bundles.catalog.bundles;

  async function compute(input: EngineInput): Promise<EvaluateOutput> {
    if (!ctx.compute) {
      const started = performance.now();
      return { result: evaluate(input, bundles), durationMs: performance.now() - started };
    }
    return ctx.compute.run<EvaluateOutput>('evaluate', input, { timeoutMs: ENGINE_TIMEOUT_MS });
  }

  async function find(
    db: Executor,
    projectId: string,
    inputHash: string,
  ): Promise<RunRef | undefined> {
    const [row] = await db
      .select({
        runId: engineRuns.id,
        resultHash: engineRuns.resultHash,
        durationMs: engineRuns.durationMs,
      })
      .from(engineRuns)
      .where(and(eq(engineRuns.projectId, projectId), eq(engineRuns.inputHash, inputHash)));
    return row;
  }

  return {
    /** Issues only; cheap, so a save can classify a graph even when evaluation times out. */
    validate: (input: EngineInput) => validate(input, bundles),
    inputHash: (input: EngineInput) =>
      inputHashOf(canonicalise(input.doc, input.scenario, bundles), bundles),
    find,
    compute,

    /** Stores a valid result under its own input hash; a concurrent identical run keeps the first row. */
    async store(
      db: Executor,
      projectId: string,
      input: EngineInput,
      out: { result: ValidResult; durationMs: number },
    ) {
      const inserted = await db
        .insert(engineRuns)
        .values({
          id: newId('run'),
          projectId,
          inputHash: out.result.inputHash,
          input,
          result: out.result,
          resultHash: out.result.resultHash,
          versions: out.result.versions,
          durationMs: Math.max(0, Math.round(out.durationMs)),
        })
        .onConflictDoNothing({ target: [engineRuns.projectId, engineRuns.inputHash] })
        .returning({
          runId: engineRuns.id,
          resultHash: engineRuns.resultHash,
          durationMs: engineRuns.durationMs,
        });
      const run = inserted[0] ?? (await find(db, projectId, out.result.inputHash));
      if (!run) throw new AppError('E_INTERNAL', 'The run could not be stored.');
      return { run, cached: inserted.length === 0 };
    },

    /** The stored run for this input, or a new evaluation stored under the hash of the resolved input. */
    async run(db: Database, projectId: string, input: EngineInput): Promise<RunOutcome> {
      const issues = validate(input, bundles);
      if (issues.some((i) => i.severity === 'error')) return { kind: 'invalid', issues };
      const existing = await find(db, projectId, this.inputHash(input));
      if (existing) {
        const stored = await this.get(db, existing.runId);
        return { kind: 'ok', run: existing, cached: true, result: stored.result };
      }
      const out = await compute(input);
      if (!out.result.valid) return { kind: 'invalid', issues: out.result.issues };
      const { run, cached } = await this.store(db, projectId, input, {
        result: out.result,
        durationMs: out.durationMs,
      });
      return { kind: 'ok', run, cached, result: out.result };
    },

    /** A stored run; with `userId`, only from a project that user can read (else 404). */
    async get(
      db: Executor,
      runId: string,
      userId?: string,
    ): Promise<StoredRun & { projectId: string }> {
      const [row] = await db
        .select({ run: engineRuns })
        .from(engineRuns)
        .where(eq(engineRuns.id, runId));
      if (!row) throw new AppError('E_NOT_FOUND', 'No such run.');
      if (userId) {
        await requireProject(db, row.run.projectId, userId, 'read').catch((error: unknown) => {
          throw error instanceof AppError && error.code === 'E_NOT_FOUND'
            ? new AppError('E_NOT_FOUND', 'No such run.')
            : error;
        });
      }
      return {
        runId: row.run.id,
        projectId: row.run.projectId,
        input: row.run.input as EngineInput,
        result: row.run.result as ValidResult,
        durationMs: row.run.durationMs,
      };
    },
  };
}

export type RunService = ReturnType<typeof createRunService>;
