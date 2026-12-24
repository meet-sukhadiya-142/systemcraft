import {
  hashCanonical,
  type Issue,
  type LlmCallResult,
  type LlmOrigin,
  type LlmPort,
  type OutputSchema,
  type RetrievalManifest,
  type TaskId,
} from '@systemcraft/domain';
import type { PromptLibrary } from '../prompts.js';

// AIA-04 (A§10.12): one paid call, its checks, and at most two repairs per job across every stage.

export const MAX_REPAIRS = 2;

/** One job's repairs, shared by all its stages. The server's own allowance is what finally admits each one. */
export class RepairBudget {
  #left: number;
  constructor(remaining: number) {
    this.#left = Math.min(Math.max(remaining, 0), MAX_REPAIRS);
  }
  take(): boolean {
    if (this.#left === 0) return false;
    this.#left -= 1;
    return true;
  }
}

export type Checked<R> = { ok: true; value: R } | { ok: false; issues: Issue[] };

export interface AskRequest<T, R> {
  task: TaskId;
  schema: OutputSchema<T>;
  projectId: string;
  data: Readonly<Record<string, unknown>>;
  manifest: RetrievalManifest | null;
  check: (value: T) => Checked<R> | Promise<Checked<R>>;
}

export type AskResult<R> = {
  /** Repairs asked for. */
  repairs: number;
  origin: LlmOrigin;
} & (
  | { status: 'ok'; value: R }
  /** Still wrong when the repairs ran out: nothing of the answer may be used. */
  | { status: 'exhausted'; issues: Issue[] }
  /** Refused, cut off, blocked or failed: never repaired or reworded. */
  | {
      status: 'stopped';
      reason: Exclude<LlmCallResult<unknown>['status'], 'ok' | 'invalid'>;
      code: string;
    }
);

const ID = /^[\w-]{1,64}(->[\w-]{1,64})?$/;

/** What a repair says about each error: codes, paths, IDs and allowed values. Never the answer, or a message quoting it. */
export const repairList = (issues: readonly Issue[]) =>
  issues.map(({ code, ruleId, field, nodeId, edgeId, hint }) => ({
    code,
    ...(ruleId === undefined ? {} : { rule: ruleId }),
    ...(field === undefined ? {} : { field }),
    ...(nodeId !== undefined && ID.test(nodeId) ? { node: nodeId } : {}),
    ...(edgeId !== undefined && ID.test(edgeId) ? { edge: edgeId } : {}),
    ...(hint === undefined ? {} : { allowed: hint }),
  }));

export async function ask<T, R>(
  llm: LlmPort,
  prompts: PromptLibrary,
  budget: RepairBudget,
  request: AskRequest<T, R>,
): Promise<AskResult<R>> {
  const { task, schema, projectId, manifest } = request;
  let data = request.data;
  for (let repairs = 0; ; repairs += 1) {
    const answer = await llm.call({
      task,
      schema,
      projectId,
      // The round is part of the key, so a repeated error is asked again instead of answered from the cache.
      contextHash: hashCanonical({ data, repairs }),
      ...prompts.build(task, data),
      retrievalManifest: manifest,
      ...(repairs > 0 ? { repair: true } : {}),
    });
    const { origin } = answer;
    let issues: Issue[];
    if (answer.status === 'ok') {
      const checked = await request.check(answer.value);
      if (checked.ok) return { status: 'ok', value: checked.value, origin, repairs };
      issues = checked.issues;
    } else if (answer.status === 'invalid') {
      issues = [
        {
          code: answer.code,
          severity: 'error',
          message: 'The answer does not match the output schema',
          field: '',
          hint: 'One JSON object that matches the output schema',
        },
      ];
    } else {
      return { status: 'stopped', reason: answer.status, code: answer.code, origin, repairs };
    }
    if (!budget.take()) return { status: 'exhausted', issues, origin, repairs };
    data = { ...request.data, repair: repairList(issues) };
  }
}
