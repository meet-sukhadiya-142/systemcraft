import { beforeAll, describe, expect, it } from 'vitest';
import { JobEvent } from '@systemcraft/domain';
import { loadEngine } from '../../src/core/compute/engine.js';
import { repositoryBundles } from '../support/bundles.js';
import { i1 } from '../support/http.js';

// CONTRACTS §10 check 6 at fixture level (ROADMAP §2: a route contract with a stub stream until Stage 3). The §6
// replay rules run against a stub of the module 08 stream (JOB-02) over a scripted, contract-valid job journal. There is no
// job or SSE route yet: JOB-02's test of GET /api/jobs/:id/events replaces the stub.

/** §6 framing: `id: <seq>`, `event: <type>`, `data: <JSON of JobEvent.data>`, then a blank line. */
function frame(event: JobEvent): string {
  return `id: ${String(event.seq)}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

/** What EventSource hands the client: one event per frame; comment frames (`: ping`) carry none. */
function readFrames(text: string): JobEvent[] {
  return text
    .split('\n\n')
    .filter((block) => block !== '' && !block.startsWith(':'))
    .map((block) => {
      const lines = block.split('\n');
      const field = (name: string) =>
        lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2) ?? '';
      return JobEvent.parse({
        seq: Number(field('id')),
        type: field('event'),
        data: JSON.parse(field('data')),
      });
    });
}

/** job_events and the bus: the bus only wakes readers; the journal stays the source of truth (JOB-02). */
class Journal {
  readonly events: JobEvent[] = [];
  /** Test hook: runs once, right after the next query, to commit inside the catch-up window. */
  afterNextQuery: (() => void) | null = null;
  private readonly readers = new Set<() => void>();

  commit(event: JobEvent, wake = true): void {
    this.events.push(event);
    if (wake) {
      for (const reader of [...this.readers]) {
        reader();
      }
    }
  }

  after(seq: number): JobEvent[] {
    const rows = this.events.filter((event) => event.seq > seq);
    const hook = this.afterNextQuery;
    this.afterNextQuery = null;
    hook?.();
    return rows;
  }

  subscribe(reader: () => void): () => void {
    this.readers.add(reader);
    return () => {
      this.readers.delete(reader);
    };
  }
}

/**
 * The stub stream: subscribe first, then catch up from the cursor; every wake-up and heartbeat re-queries past the
 * last sent seq and skips what was sent; it ends after `done`, and at once when the cursor already includes it.
 */
function connect(journal: Journal, lastEventId: number) {
  let body = '';
  let lastSent = lastEventId;
  let closed = journal.events.some((event) => event.type === 'done' && event.seq <= lastEventId);
  let unsubscribe = (): void => undefined;
  const send = (): void => {
    for (const event of journal.after(lastSent)) {
      if (closed || event.seq <= lastSent) {
        continue;
      }
      body += frame(event);
      lastSent = event.seq;
      closed = event.type === 'done';
    }
    if (closed) {
      unsubscribe();
    }
  };
  if (!closed) {
    unsubscribe = journal.subscribe(send);
    send();
  }
  return {
    heartbeat(): void {
      if (!closed) {
        body += ': ping\n\n';
        send();
      }
    },
    get body() {
      return body;
    },
    get closed() {
      return closed;
    },
  };
}

let script: JobEvent[];

/** A scripted fixture draft job: ten events, the last one `done`. The engine run is the I1 evaluation (ENG-02 fixture). */
beforeAll(async () => {
  const engine = await loadEngine();
  const { bundles } = await repositoryBundles();
  const result = engine.evaluate({ doc: i1() }, bundles);
  if (!result.valid) {
    throw new Error('I1 does not evaluate');
  }
  const llmCall = (seq: number, task: 'extract' | 'topology', spanId: string) => ({
    seq,
    type: 'llm_call',
    data: {
      spanId,
      task,
      model: 'fixture',
      origin: 'fixture',
      attempt: 1,
      status: 'ok',
      tokensIn: null,
      tokensOut: null,
      costMicroUsd: 0,
      cached: false,
      latencyMs: 4,
    },
  });
  script = [
    { seq: 1, type: 'stage', data: { stage: 'extract', label: 'Reading', index: 1, total: 3 } },
    llmCall(2, 'extract', 'spn_aaaaaaaaaaaaaaaa'),
    { seq: 3, type: 'gate', data: { gate: 'G0', status: 'pass', details: [] } },
    { seq: 4, type: 'stage', data: { stage: 'topology', label: 'Drafting', index: 2, total: 3 } },
    llmCall(5, 'topology', 'spn_bbbbbbbbbbbbbbbb'),
    { seq: 6, type: 'gate', data: { gate: 'G1', status: 'pass', details: [] } },
    { seq: 7, type: 'stage', data: { stage: 'evaluate', label: 'Checking', index: 3, total: 3 } },
    {
      seq: 8,
      type: 'engine_run',
      data: {
        runId: 'run_aaaaaaaaaaaaaaaa',
        inputHash: result.inputHash,
        resultHash: result.resultHash,
        verdict: result.verdict.overall,
        totalMicroUsd: result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null,
      },
    },
    { seq: 9, type: 'partial_result', data: { kind: 'proposal', ref: 'prp_aaaaaaaaaaaaaaaa' } },
    { seq: 10, type: 'done', data: { status: 'succeeded' } },
  ].map((event) => JobEvent.parse(event));
});

function journalOf(events: JobEvent[]): Journal {
  const journal = new Journal();
  for (const event of events) {
    journal.commit(event);
  }
  return journal;
}

function scripted(seq: number): JobEvent {
  const event = script.find((candidate) => candidate.seq === seq);
  if (event === undefined) {
    throw new Error(`no scripted event ${String(seq)}`);
  }
  return event;
}

const seqs = (body: string) => readFrames(body).map((event) => event.seq);

describe('Check 6 · SSE replay (stub stream until JOB-02)', () => {
  it('frames the 10 contract-valid events of a scripted job as §6 SSE that reads back unchanged', () => {
    const body = script.map(frame).join('');
    expect(readFrames(body)).toEqual(script);
    expect(body.split('\n\n')[0]).toBe(
      `id: 1\nevent: stage\ndata: ${JSON.stringify(script[0]?.data)}`,
    );
    expect(script.at(-1)?.type).toBe('done');
  });

  it('replays 5–10 exactly once after Last-Event-ID 4, then closes after done', () => {
    const stream = connect(journalOf(script), 4);
    expect(seqs(stream.body)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(stream.closed).toBe(true);
  });

  it('delivers commits made during the connection once: one racing the catch-up, one only a heartbeat finds, then done', () => {
    const journal = journalOf(script.slice(0, 7));
    // Committed after the catch-up query but before its frames are sent: the subscription made first wakes the reader.
    journal.afterNextQuery = () => journal.commit(scripted(8));
    const stream = connect(journal, 4);
    expect(seqs(stream.body)).toEqual([5, 6, 7, 8]);
    journal.commit(scripted(9));
    // A terminal commit whose wake-up is lost (another process's NOTIFY): the next heartbeat's re-query finds it.
    journal.commit(scripted(10), false);
    expect(stream.closed).toBe(false);
    stream.heartbeat();
    expect(seqs(stream.body)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(stream.body).toContain(': ping\n\n');
    expect(stream.closed).toBe(true);
  });

  it('closes at once, sending nothing, when reconnecting after the final ID', () => {
    const stream = connect(journalOf(script), 10);
    expect(stream.body).toBe('');
    expect(stream.closed).toBe(true);
  });

  it.todo(
    'replays GET /api/jobs/:id/events from Last-Event-ID or ?lastEventId= over the job journal and bus (needs JOB-02)',
  );
});
