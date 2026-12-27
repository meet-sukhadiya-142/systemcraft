import type { AdvisorMessage } from '@systemcraft/domain';

/** `ai.advisor.historyMessages` (module 11 §1.5). */
export const HISTORY_MESSAGES = 6;
const LENGTH = 400;

const refused = (plan: unknown): boolean =>
  typeof plan === 'object' && plan !== null && 'intent' in plan && plan.intent === 'out_of_scope';

/**
 * The last messages of the thread as the planner sees them. Figures are left out: a number belongs to the run it came
 * from, and the design may have changed since (A§10.3). Citations are left out too, because only this call's facts count.
 */
export const historyData = (messages: readonly AdvisorMessage[]) =>
  messages.slice(-HISTORY_MESSAGES).flatMap(({ role, question, answer, plan }) => {
    // A refusal says nothing about the design, and seeing one makes the planner refuse the next question too.
    if (refused(plan)) return [];
    const text =
      role === 'user'
        ? question
        : answer?.segments
            .map((s) => (s.kind === 'text' ? s.text : s.kind === 'citation' ? '' : '[figure]'))
            .join('');
    return text ? [{ role, text: [...text].slice(0, LENGTH).join('') }] : [];
  });
