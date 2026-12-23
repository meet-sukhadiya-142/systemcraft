import type { JobEvent } from '@systemcraft/domain';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeEventSource, JOB_ID, SCRIPTED, at, manualTimers } from '../testing';
import { type JobStreamOptions, openJobStream } from './jobStream';

const EVENTS_URL = `/api/jobs/${JOB_ID}/events`;

function follow(options: Partial<JobStreamOptions> = {}) {
  const clock = manualTimers();
  const delivered: JobEvent[] = [];
  const finished: string[] = [];
  const stream = openJobStream(JOB_ID, {
    EventSourceImpl: FakeEventSource,
    timers: clock.timers,
    onEvent: (event) => delivered.push(event),
    onDone: (status) => finished.push(status),
    ...options,
  });
  return { clock, delivered, finished, stream, seqs: () => delivered.map((e) => e.seq) };
}

const range = (from: number, to: number) => SCRIPTED.slice(from - 1, to);

describe('JOB-04 job event stream (CONTRACTS §6)', () => {
  beforeEach(() => FakeEventSource.reset());

  it('JOB-04 contract check 6: disconnecting after event 4 and reconnecting delivers events 5–10 exactly once', () => {
    const { clock, delivered, finished, seqs } = follow();
    const first = FakeEventSource.latest;
    expect(first.url).toBe(EVENTS_URL);
    expect(first.init).toEqual({ withCredentials: true });
    for (const event of range(1, 4)) first.emit(event);

    first.fail();
    expect(first.closed).toBe(true);
    expect(clock.delays).toEqual([1000]);
    clock.runNext();

    const second = FakeEventSource.latest;
    expect(second).not.toBe(first);
    expect(second.url).toBe(`${EVENTS_URL}?lastEventId=4`);
    for (const event of range(5, 10)) second.emit(event);

    expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(delivered).toEqual(SCRIPTED);
    expect(finished).toEqual(['succeeded']);
    expect(second.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('JOB-04: a duplicate or older seq is ignored, also across a reconnect that overlaps', () => {
    const { clock, seqs } = follow();
    const first = FakeEventSource.latest;
    for (const event of [...range(1, 3), SCRIPTED[1]!, SCRIPTED[0]!, SCRIPTED[3]!]) {
      first.emit(event);
    }
    first.fail();
    clock.runNext();
    // A server that re-sends what the client already has must not deliver it twice.
    for (const event of range(3, 6)) FakeEventSource.latest.emit(event);
    expect(seqs()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('JOB-04: after done the stream is closed for good; the server closing it never reconnects', () => {
    const { clock, finished } = follow();
    const source = FakeEventSource.latest;
    for (const event of SCRIPTED) source.emit(event);
    expect(source.closed).toBe(true);
    expect(finished).toEqual(['succeeded']);

    source.fail();
    source.emit(at(SCRIPTED[0]!, 11));
    expect(clock.pending()).toBe(0);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('JOB-04 §1.5: reconnects back off 1, 2, 4, 8, then 10 s, and an event resets the wait', () => {
    const { clock } = follow();
    for (let i = 0; i < 6; i += 1) {
      FakeEventSource.latest.fail();
      clock.runNext();
    }
    expect(clock.delays).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);

    FakeEventSource.latest.emit(SCRIPTED[0]!);
    FakeEventSource.latest.fail();
    expect(clock.delays.at(-1)).toBe(1000);
  });

  it('JOB-NFR-07: frames that fail the JobEvent schema are dropped and do not move the cursor', () => {
    const { clock, seqs } = follow();
    const source = FakeEventSource.latest;
    source.frame('stage', '{not json', '1');
    source.frame(
      'stage',
      JSON.stringify({ stage: 'load', label: 'x'.repeat(121), index: 1, total: 3 }),
      '1',
    );
    source.frame('stage', JSON.stringify(SCRIPTED[0]!.data), '');
    source.frame('progress', JSON.stringify(SCRIPTED[0]!.data), '1');
    expect(seqs()).toEqual([]);

    source.emit(SCRIPTED[0]!);
    source.fail();
    clock.runNext();
    expect(FakeEventSource.latest.url).toBe(`${EVENTS_URL}?lastEventId=1`);
  });

  it('JOB-04: a job’s own error event is delivered as an event, not taken for a dropped connection', () => {
    const { clock, delivered } = follow();
    const failure: JobEvent = {
      type: 'error',
      seq: 1,
      data: { code: 'E_BUDGET_BLOCKED', message: 'The AI budget is used up.', retryable: false },
    };
    FakeEventSource.latest.emit(failure);
    expect(delivered).toEqual([failure]);
    expect(clock.pending()).toBe(0);
    expect(FakeEventSource.latest.closed).toBe(false);
  });

  it('JOB-04: resuming from a known id asks only for what follows, and close() cancels a pending reconnect', () => {
    const { clock, stream } = follow({ lastEventId: 7 });
    expect(FakeEventSource.latest.url).toBe(`${EVENTS_URL}?lastEventId=7`);
    FakeEventSource.latest.fail();
    expect(clock.pending()).toBe(1);
    stream.close();
    expect(clock.pending()).toBe(0);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
