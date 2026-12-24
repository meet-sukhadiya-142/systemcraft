import {
  claimSetSchema,
  type GroundingContext,
  type GroundingReport,
  type Issue,
  type LlmPort,
} from '@systemcraft/domain';
import { ground } from '@systemcraft/quality';
import type { PromptLibrary } from '../prompts.js';
import { ask, type AskRequest, type AskResult, type RepairBudget } from './repair.js';

/** Withheld items as repair errors: a path and a code, never the text. */
const groundingIssues = ({ withheld }: GroundingReport): Issue[] =>
  withheld.map(({ path, code }) => ({
    code,
    severity: 'error',
    ruleId: 'G7',
    message: 'The item was withheld',
    field: path,
  }));

/**
 * An explanation checked by G6 and G7, and by `also`. Withheld items are repaired while the budget lasts. After that the
 * last answer that `also` accepts is still used, without them; `grounded` is null when there is none.
 */
export async function askGrounded(
  llm: LlmPort,
  prompts: PromptLibrary,
  budget: RepairBudget,
  request: Pick<AskRequest<never, never>, 'task' | 'projectId' | 'data' | 'manifest'> & {
    context: GroundingContext;
    also?: (report: GroundingReport) => Issue[];
  },
): Promise<AskResult<GroundingReport> & { grounded: GroundingReport | null }> {
  const { context, also, ...call } = request;
  const usable: GroundingReport[] = [];
  const answer = await ask(llm, prompts, budget, {
    ...call,
    schema: claimSetSchema,
    check: (claims) => {
      const report = ground(claims, context);
      const issues = also?.(report) ?? [];
      if (issues.length === 0 && report.status !== 'degraded') usable.push(report);
      if (issues.length === 0 && report.status === 'pass') return { ok: true, value: report };
      const empty: Issue[] =
        report.status === 'degraded' && report.withheld.length === 0
          ? [
              {
                code: 'empty_answer',
                severity: 'error',
                message: 'Nothing was selected',
                field: '',
              },
            ]
          : [];
      return { ok: false, issues: [...groundingIssues(report), ...issues, ...empty] };
    },
  });
  return { ...answer, grounded: usable.at(-1) ?? null };
}
