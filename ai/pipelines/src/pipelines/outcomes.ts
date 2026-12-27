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

/** A model step that gave nothing usable: a blocked budget is not a failure of the requirement. */
export function unavailable(
  answer: Extract<AskResult<never>, { status: 'stopped' }>,
  step: string,
) {
  const status = answer.reason === 'blocked' ? ('blocked' as const) : ('failed' as const);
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
