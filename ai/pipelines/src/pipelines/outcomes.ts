import type { JobOutcome, PipelineEvent } from '@systemcraft/domain';
import type { AskResult } from './repair.js';

// What every pipeline says in the same way: a gate's result, a failure, and a model step that gave nothing.

type Gate = Extract<PipelineEvent, { type: 'gate' }>['data'];
/** At most 50 details of 500 characters each fit an event. */
export const gate = (
  name: Gate['gate'],
  status: Gate['status'],
  details: readonly { code: string; message: string }[] = [],
): PipelineEvent => ({
  type: 'gate',
  data: {
    gate: name,
    status,
    details: details
      .slice(0, 50)
      .map(({ code, message }) => ({ code, message: message.slice(0, 500) })),
  },
});

export const failed = (code: string, message: string): JobOutcome => ({
  status: 'failed',
  result: null,
  error: { code, message },
});

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** A model step that gave nothing usable: a blocked budget is not a failure of the requirement. */
export function unavailable(
  answer: Extract<AskResult<never>, { status: 'stopped' }>,
  step: string,
) {
  const status = answer.reason === 'blocked' ? ('blocked' as const) : ('failed' as const);
  // Simulated AI answers only what a fixture prepares (AI-04): say so, rather than suggest an outage.
  if (answer.code === 'E_FIXTURE_MISSING') {
    return {
      status,
      result: null,
      error: {
        code: answer.code,
        message: `Simulated AI has no prepared answer for this request, so ${lowerFirst(step)} stopped. In this preview only the example questions, descriptions and designs have answers: try one of the suggestions.`,
      },
    } satisfies JobOutcome;
  }
  const why = {
    refused: 'the model declined to answer',
    incomplete:
      'the AI’s answer was too long and was cut off, also with more room. Your text is fine: try again, or shorten it',
    blocked: 'the call was not allowed',
    error: 'the AI service did not answer',
  }[answer.reason];
  return {
    status,
    result: null,
    error: { code: answer.code, message: `${step} stopped: ${why}.` },
  } satisfies JobOutcome;
}
