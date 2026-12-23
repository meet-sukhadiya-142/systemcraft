import type { JobEvent } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { SCRIPTED, at, queuedJob, runningJob, succeededJob } from '../testing';
import { applyCancel, initialJobState, mergeJobRecord, reduceJobEvent } from './jobStore';

const llmCall = SCRIPTED[2] as Extract<JobEvent, { type: 'llm_call' }>;

describe('JOB-04 job store', () => {
  it('JOB-04: the scripted stream reduces to a succeeded review: render 3/3, progress 2/3, simulated, $0, one call, gate and run, a report', () => {
    const state = SCRIPTED.reduce(reduceJobEvent, initialJobState(queuedJob));
    expect(state).toMatchObject({
      status: 'succeeded',
      done: true,
      lastSeq: 10,
      stage: { stage: 'render', label: 'Writing the answer', index: 3, total: 3 },
      progress: { done: 2, total: 3, unit: 'steps' },
      origin: 'fixture',
      llmCostMicroUsd: 0,
      llmCalls: 1,
      result: { type: 'report', id: 'rpt_reportscripted23' },
      error: null,
    });
    expect(state.gates).toEqual([{ gate: 'G1', status: 'pass', details: [] }]);
    expect(state.engineRuns.map((r) => r.runId)).toEqual(['run_runcheckout23456']);
  });

  it('JOB-04: a duplicate or older seq, or anything after done, leaves the state unchanged', () => {
    const afterThree = SCRIPTED.slice(0, 3).reduce(reduceJobEvent, initialJobState(queuedJob));
    expect(reduceJobEvent(afterThree, SCRIPTED[2]!)).toBe(afterThree);
    expect(reduceJobEvent(afterThree, SCRIPTED[0]!)).toBe(afterThree);
    const ended = SCRIPTED.reduce(reduceJobEvent, initialJobState(queuedJob));
    expect(reduceJobEvent(ended, at(SCRIPTED[1]!, 11))).toBe(ended);
  });

  it('JOB-FR-21: one call of unknown cost makes the charge unknown (never $0); live and replayed calls are mixed', () => {
    const unknown = at({ ...llmCall, data: { ...llmCall.data, costMicroUsd: null } }, 4);
    const replayed = at({ ...llmCall, data: { ...llmCall.data, origin: 'replay' } }, 5);
    const state = [SCRIPTED[2]!, unknown, replayed].reduce(
      reduceJobEvent,
      initialJobState(runningJob),
    );
    expect(state.llmCalls).toBe(3);
    expect(state.llmCostMicroUsd).toBeNull();
    expect(state.origin).toBe('mixed');
  });

  it('JOB-FR-21: once the job has ended, its record settles the state and the charge is the ledger’s', () => {
    const live = SCRIPTED.slice(0, 8).reduce(reduceJobEvent, initialJobState(runningJob));
    const settled = mergeJobRecord(live, { ...succeededJob, llmCostMicroUsd: 1_250 });
    expect(settled).toMatchObject({
      status: 'succeeded',
      done: true,
      llmCostMicroUsd: 1_250,
      result: { type: 'report', id: 'rpt_reportscripted23' },
      stage: { label: 'Writing the answer' },
    });
    // A finished job is not streamed: its seed already carries the record's ledger charge.
    expect(initialJobState({ ...succeededJob, llmCostMicroUsd: null })).toMatchObject({
      done: true,
      llmCostMicroUsd: null,
    });
  });

  it('JOB-FR-08: cancel 200 ends the job at once; 202 marks it cancelling until done arrives', () => {
    expect(applyCancel(initialJobState(queuedJob), { status: 'cancelled' })).toMatchObject({
      status: 'cancelled',
      done: true,
    });
    const requested = applyCancel(initialJobState(runningJob), {
      status: 'running',
      cancelRequested: true,
    });
    expect(requested).toMatchObject({ status: 'running', done: false, cancelRequested: true });
    const done = reduceJobEvent(requested, { type: 'done', seq: 1, data: { status: 'cancelled' } });
    expect(done).toMatchObject({ status: 'cancelled', done: true });
  });
});
