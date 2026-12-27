import {
  claimSetSchema,
  type GroundingContext,
  type GroundingReport,
  type Issue,
  type JobContext,
  type LlmOrigin,
  type LlmPort,
} from '@systemcraft/domain';
import { ground } from '@systemcraft/quality';
import type { PromptLibrary } from '../prompts.js';
import { ask, type AskRequest, type AskResult, type RepairBudget } from './repair.js';
import { beforeWrapUp } from './wrap-up.js';

/** Withheld items as repair errors: a path and a code, never the text. */
const groundingIssues = ({ withheld }: GroundingReport): Issue[] =>
  withheld.map(({ path, code }) => ({
    code,
    severity: 'error',
    ruleId: 'G7',
    message: 'The item was withheld',
    field: path,
  }));

type GroundedRequest = Pick<
  AskRequest<never, never>,
  'task' | 'projectId' | 'data' | 'manifest'
> & {
  context: GroundingContext;
  also?: (report: GroundingReport) => Issue[];
};
type Grounded = AskResult<GroundingReport> & { grounded: GroundingReport | null };

/**
 * `askGrounded` until the job has to wrap up. An answer that could be used is kept when only its correction is still
 * under way: it was paid for, and what was withheld stays out of it. Null when there is none.
 */
export async function groundedInTime(
  signal: JobContext['signal'],
  llm: LlmPort,
  prompts: PromptLibrary,
  budget: RepairBudget,
  request: GroundedRequest,
): Promise<Grounded | null> {
  const usable: GroundingReport[] = [];
  let origin: LlmOrigin = 'live';
  const port: LlmPort = {
    async call(asked) {
      const reply = await llm.call(asked);
      origin = reply.origin;
      return reply;
    },
  };
  const answer = await beforeWrapUp(askGrounded(port, prompts, budget, request, usable), signal);
  const grounded = usable.at(-1);
  if (answer || !grounded) return answer;
  return { status: 'stopped', reason: 'error', code: 'E_DEADLINE', origin, repairs: 1, grounded };
}

/**
 * An explanation checked by G6 and G7, and by `also`. Withheld items are repaired while the budget lasts. After that the
 * last answer that `also` accepts is still used, without them; `grounded` is null when there is none.
 */
export async function askGrounded(
  llm: LlmPort,
  prompts: PromptLibrary,
  budget: RepairBudget,
  request: GroundedRequest,
  /** Every answer so far that can be used, the last one first in line. */
  usable: GroundingReport[] = [],
): Promise<Grounded> {
  const { context, also, ...call } = request;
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
