import {
  JOB_EVENT_TYPES,
  type JobEvent,
  type TerminalJobStatus,
  jobEventSchema,
} from '@systemcraft/domain';

// CONTRACTS §6 and module 08 JOB-04: the browser end of `GET /api/jobs/:id/events`. Each frame is validated
// against `JobEvent` (invalid ones are dropped), delivered at most once by `seq`, and the stream ends for good
// after `done`. A dropped connection is closed and reopened after 1 → 2 → 4 → 8 s, then every 10 s, resuming
// after the last delivered `seq` with `?lastEventId=` (EventSource cannot set the Last-Event-ID header).

/** The part of `EventSource` the client uses, so tests can pass a fake. */
export interface EventSourceLike {
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}

export type EventSourceConstructor = new (url: string, init?: EventSourceInit) => EventSourceLike;

export interface StreamTimers {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface JobStreamOptions {
  onEvent: (event: JobEvent) => void;
  /** After `done`; the stream is already closed and never reconnects. */
  onDone?: (status: TerminalJobStatus) => void;
  /** The connection dropped; it reopens after `delayMs` (`retry` counts failures since the last event). */
  onError?: (info: { retry: number; delayMs: number }) => void;
  /** Resume after this `seq`; 0 or absent replays the job's events from the start. */
  lastEventId?: number;
  EventSourceImpl?: EventSourceConstructor;
  timers?: StreamTimers;
}

export interface JobStream {
  close(): void;
}

const MAX_DELAY_MS = 10_000;

/** The wait before reconnect number `retry` (1-based): 1, 2, 4 and 8 s, then 10 s. */
export const reconnectDelayMs = (retry: number): number =>
  Math.min(1000 * 2 ** Math.max(0, retry - 1), MAX_DELAY_MS);

const browserTimers: StreamTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A frame from the server; a failed connection fires a plain `error` Event without `data`. */
const isFrame = (event: Event): event is MessageEvent => 'data' in event;

function parseFrame(type: string, frame: MessageEvent): JobEvent | null {
  if (typeof frame.data !== 'string' || !/^[1-9]\d*$/.test(frame.lastEventId)) return null;
  let data: unknown;
  try {
    data = JSON.parse(frame.data);
  } catch {
    return null;
  }
  const parsed = jobEventSchema.safeParse({ type, seq: Number(frame.lastEventId), data });
  return parsed.success ? parsed.data : null;
}

export function openJobStream(jobId: string, options: JobStreamOptions): JobStream {
  const Source = options.EventSourceImpl ?? globalThis.EventSource;
  if (!Source) throw new Error('This browser cannot receive server-sent events.');
  const timers = options.timers ?? browserTimers;
  let lastSeq = options.lastEventId ?? 0;
  let failures = 0;
  let closed = false;
  let source: EventSourceLike | null = null;
  let timer: unknown = null;

  const close = () => {
    closed = true;
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    source?.close();
    source = null;
  };

  const reconnectLater = () => {
    source?.close();
    source = null;
    failures += 1;
    const delayMs = reconnectDelayMs(failures);
    timer = timers.setTimeout(connect, delayMs);
    options.onError?.({ retry: failures, delayMs });
  };

  function connect() {
    timer = null;
    if (closed) return;
    const resume = lastSeq > 0 ? `?lastEventId=${lastSeq}` : '';
    const current = new Source(`/api/jobs/${encodeURIComponent(jobId)}/events${resume}`, {
      withCredentials: true,
    });
    source = current;
    for (const type of JOB_EVENT_TYPES) {
      current.addEventListener(type, (event) => {
        if (closed || source !== current) return;
        // `error` is both a job event type and EventSource's connection failure; only frames carry data.
        if (!isFrame(event)) {
          if (type === 'error') reconnectLater();
          return;
        }
        const parsed = parseFrame(type, event);
        if (!parsed || parsed.seq <= lastSeq) return;
        lastSeq = parsed.seq;
        failures = 0;
        if (parsed.type === 'done') close();
        options.onEvent(parsed);
        if (parsed.type === 'done') options.onDone?.(parsed.data.status);
      });
    }
  }

  connect();
  return { close };
}
