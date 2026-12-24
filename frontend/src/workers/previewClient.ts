import { recordPreviewSpan } from './previewSpans';
import type {
  ArchitectureDoc,
  ComputedFinding,
  CoverageReport,
  Derivation,
  EngineInput,
  EngineResult,
  PreviewBundle,
  SurgeSpec,
  ValidResult,
  WhatIfPatch,
} from '@systemcraft/domain';
import * as Comlink from 'comlink';
import type { PreviewPolicy, PreviewWorkerApi, SurgeReply } from './previewApi';

// The preview client (RES-01, ARCHITECTURE §6.11): sequence numbers, a 50 ms typing debounce flushed on
// commit, one evaluation in flight and one pending, duplicate inputs skipped and stale replies dropped.
// It never evaluates anything itself; the engine runs in the worker.

/** `preview.typingDebounceMs` (RES §1.5); a platform setting once module 07 serves it. */
export const TYPING_DEBOUNCE_MS = 50;

export type PreviewStatus = 'idle' | 'loading' | 'running' | 'ready' | 'invalid' | 'error';

export interface PreviewState {
  status: PreviewStatus;
  /** The engine's answer for the newest edit that has one, valid or not. */
  result: EngineResult | null;
  /** The input that produced `result`. */
  input: EngineInput | null;
  /** The newest valid result; while `stale` the panels keep showing it, greyed out. */
  lastValid: ValidResult | null;
  lastValidInput: EngineInput | null;
  /** The valid result shown before `lastValid`, to tell when a node's health got worse. */
  previousValid: ValidResult | null;
  /** The newest edit does not validate, so `lastValid` belongs to an older edit. */
  stale: boolean;
  inputHash: string | null;
  /** The surge every evaluation runs at (module 12's scenario bar); null = the saved workload, 1×. */
  surge: SurgeSpec | null;
  /** The failure test every evaluation runs (module 12), at the surge above; null = nothing has failed. */
  failure: WhatIfPatch | null;
  /** During a failure test, the same design at the same load with nothing failed. */
  intact: ValidResult | null;
  /**
   * Hashes at the saved workload for the newest edit. Under a surge or a failure test they come from a
   * second evaluation, because the server verifies a version at 1×.
   */
  baseHashes: { inputHash: string; resultHash: string | null } | null;
  /** G5 findings and G4 coverage for this edit (module 10); empty and null until it lands. */
  findings: ComputedFinding[];
  coverage: CoverageReport | null;
  policyRev: number;
  /** Engine time of `result` in the worker. */
  ms: number | null;
  seq: number;
  error: string | null;
  engineVersion: string | null;
  /** What the worker loaded (`init`) and what the server reports (`/api/meta`). */
  digests: Record<string, string> | null;
  expectedDigests: Record<string, string> | null;
  /** Bundle names whose digests differ: the engine data is out of date and the page needs a reload. */
  mismatchedDigests: string[];
}

export const INITIAL_PREVIEW_STATE: PreviewState = {
  status: 'idle',
  result: null,
  input: null,
  lastValid: null,
  lastValidInput: null,
  previousValid: null,
  stale: false,
  inputHash: null,
  surge: null,
  failure: null,
  intact: null,
  baseHashes: null,
  findings: [],
  coverage: null,
  policyRev: 0,
  ms: null,
  seq: 0,
  error: null,
  engineVersion: null,
  digests: null,
  expectedDigests: null,
  mismatchedDigests: [],
};

export interface PreviewStore {
  getState: () => PreviewState;
  setState: (patch: Partial<PreviewState>) => void;
}

/** Bundles whose digest differs between the worker and `/api/meta`; empty until both are known. */
export function mismatchedDigests(
  worker: Record<string, string> | null,
  server: Record<string, string> | null,
): string[] {
  if (!worker || !server) return [];
  return Object.keys(worker)
    .filter((name) => server[name] !== worker[name])
    .sort();
}

/** Opens the engine Web Worker; tests and non-browser hosts pass an in-process API instead. */
export function connectWorker(): PreviewWorkerApi {
  if (typeof Worker === 'undefined') {
    throw new Error('This browser cannot run the engine preview (no Web Worker support)');
  }
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  return Comlink.wrap<PreviewWorkerApi>(worker) as unknown as PreviewWorkerApi;
}

interface Job {
  seq: number;
  key: string;
  input: EngineInput;
  generation: number;
  policySerial: number;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function mark(name: string) {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  performance.mark(name);
}

function measure(name: string, start: string, end: string) {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') return;
  try {
    performance.measure(name, start, end);
  } catch {
    // The start mark was never set (a reply for a reset or dropped edit).
  }
}

/** Marks the React commit that painted the result of `seq`: `preview:submit` → `preview:paint`. */
export function markPreviewPaint(seq: number) {
  if (seq <= 0) return;
  mark(`preview:paint:${seq}`);
  measure(`preview:commit-to-paint:${seq}`, `preview:submit:${seq}`, `preview:paint:${seq}`);
  if (seq % 100 === 0) trimEntries();
}

/** Keeps the performance timeline to the last few hundred preview entries of a long session. */
function trimEntries() {
  if (typeof performance.getEntriesByType !== 'function') return;
  for (const type of ['mark', 'measure'] as const) {
    const entries = performance.getEntriesByType(type).filter((e) => e.name.startsWith('preview:'));
    for (const entry of entries.slice(0, Math.max(0, entries.length - 300))) {
      if (type === 'mark') performance.clearMarks(entry.name);
      else performance.clearMeasures(entry.name);
    }
  }
}

/** An edit removed or idled what the failure test acts on; the design itself is fine. */
const failureNoLongerFits = (result: EngineResult) => {
  const errors = result.valid ? [] : result.issues.filter((i) => i.severity === 'error');
  return errors.length > 0 && errors.every((i) => i.field?.startsWith('/scenario/patch'));
};

const policyKeyOf = (policy: PreviewPolicy) =>
  `${policy.requirement?.rev ?? 'none'}|${[...policy.traits].sort().join(',')}`;

export interface PreviewClientOptions {
  store: PreviewStore;
  connect: () => PreviewWorkerApi;
  debounceMs?: number;
}

export type PreviewClient = ReturnType<typeof createPreviewClient>;

export function createPreviewClient({
  store,
  connect,
  debounceMs: initialDebounceMs = TYPING_DEBOUNCE_MS,
}: PreviewClientOptions) {
  /** `preview.typingDebounceMs` from `/api/meta` (module 04 P-6); the code default until it loads. */
  let debounceMs = initialDebounceMs;
  let api: PreviewWorkerApi | null = null;
  let ready: Promise<void> | null = null;
  let initialised = false;
  let initDigest: string | null = null;
  // Bumped when the worker gets other bundles: older replies and dedupe keys no longer apply.
  let generation = 0;
  // Bumped by `reset`: an evaluation still in flight belongs to the forgotten state and its reply is
  // dropped, so it must not count as a duplicate of a request made after the reset.
  let epoch = 0;
  let counter = 0;
  /** The sequence number whose reply the screen waits for; any other reply is stale. */
  let latestSeq = 0;
  let inFlight: Job | null = null;
  let pending: Job | null = null;
  let shown: { seq: number; key: string; inputHash: string } | null = null;
  let typing: { doc: ArchitectureDoc; timer: ReturnType<typeof setTimeout> } | null = null;
  let lastDoc: ArchitectureDoc | null = null;
  let policy: PreviewPolicy = { requirement: null, traits: [] };
  let policyKey = policyKeyOf(policy);
  let policySerial = 0;
  let surgeSeq = 0;
  let surge: SurgeSpec | null = null;
  let failure: WhatIfPatch | null = null;
  const stats = { evaluations: 0, dropped: 0, skipped: 0, maxPending: 0 };

  const worker = () => (api ??= connect());
  const keyOf = (doc: ArchitectureDoc) =>
    `${generation}:${epoch}:${JSON.stringify([doc.nodes, doc.edges, doc.workload, doc.constraints, doc.settings, surge, failure])}`;
  const shownStatus = (): PreviewStatus => {
    const result = store.getState().result;
    return result ? (result.valid ? 'ready' : 'invalid') : initialised ? 'idle' : 'loading';
  };

  function apply(job: Job, reply: Awaited<ReturnType<PreviewWorkerApi['evaluate']>>) {
    if (failure && failureNoLongerFits(reply.result)) {
      setFailure(null);
      return;
    }
    const prev = store.getState();
    const same =
      reply.inputHash !== '' && shown?.inputHash === reply.inputHash && prev.result !== null;
    shown = { seq: job.seq, key: job.key, inputHash: reply.inputHash };
    if (same) {
      // An identical input (a label edit, an undo): keep the objects on screen, so nothing re-renders.
      store.setState({
        status: shownStatus(),
        seq: job.seq,
        error: null,
        input: job.input,
        ...(prev.result?.valid ? { lastValidInput: job.input } : {}),
      });
    } else if (reply.result.valid) {
      store.setState({
        status: 'ready',
        result: reply.result,
        input: job.input,
        lastValid: reply.result,
        lastValidInput: job.input,
        previousValid: prev.lastValid,
        stale: false,
        inputHash: reply.inputHash,
        findings: reply.findings,
        coverage: reply.coverage,
        ms: reply.durationMs,
        seq: job.seq,
        error: null,
      });
    } else {
      store.setState({
        status: 'invalid',
        result: reply.result,
        input: job.input,
        stale: prev.lastValid !== null,
        inputHash: reply.inputHash,
        findings: [],
        coverage: null,
        ms: reply.durationMs,
        seq: job.seq,
        error: null,
      });
    }
    if (!job.input.scenario) setBase(reply);
    // The worker evaluated with an older policy than the one set since: refresh G4 and G5 only.
    if (job.policySerial !== policySerial) void recheck();
  }

  type Reply = Awaited<ReturnType<PreviewWorkerApi['evaluate']>>;
  const setBase = ({ inputHash, result }: Reply) =>
    store.setState({
      baseHashes: { inputHash, resultHash: result.valid ? result.resultHash : null },
    });

  /** Every evaluation the worker answered is a browser engine span, sent with the next save. */
  const recordSpan = (reply: Reply, startedAt: string) =>
    recordPreviewSpan({
      inputHash: reply.inputHash,
      resultHash: reply.result.valid ? reply.result.resultHash : null,
      durationMs: reply.durationMs,
      startedAt,
    });

  const isCurrent = (job: Job) => job.seq === latestSeq && job.generation === generation;

  /** Evaluations run one at a time, so the last base stored always belongs to the result on screen. */
  async function evaluateBase(job: Job) {
    const [atGeneration, atEpoch] = [generation, epoch];
    const startedAt = new Date().toISOString();
    try {
      const { doc, scenario } = job.input;
      const reply = await worker().evaluate({ seq: job.seq, input: { doc } });
      recordSpan(reply, startedAt);
      if (atGeneration !== generation || atEpoch !== epoch) return;
      setBase(reply);
      if (scenario?.kind !== 'whatif') return;
      const intact = scenario.surge
        ? await worker().evaluate({ seq: job.seq, input: { doc, scenario: scenario.surge } })
        : reply;
      if (atGeneration !== generation || atEpoch !== epoch || !failure) return;
      store.setState({ intact: intact.result.valid ? intact.result : null });
    } catch {
      // The surged result stands; the save status stays "Verifying…" until the next evaluation.
    }
  }

  async function send(job: Job) {
    inFlight = job;
    store.setState({ status: 'running' });
    mark(`preview:submit:${job.seq}`);
    const startedAt = new Date().toISOString();
    let reply: Reply;
    try {
      await ready;
      // Stamped as it is posted: the worker answers with whichever bundle it loaded last.
      job.generation = generation;
      stats.evaluations += 1;
      reply = await worker().evaluate({ seq: job.seq, input: job.input });
    } catch (error) {
      inFlight = null;
      if (isCurrent(job)) {
        store.setState({ status: 'error', error: message(error) });
      }
      next();
      return;
    }
    mark(`preview:reply:${job.seq}`);
    recordSpan(reply, startedAt);
    if (reply.seq === job.seq && isCurrent(job)) {
      apply(job, reply);
      if (job.input.scenario) await evaluateBase(job);
      inFlight = null;
    } else {
      inFlight = null;
      stats.dropped += 1;
    }
    next();
  }

  function next() {
    if (!pending || inFlight || !ready) return;
    const job = pending;
    pending = null;
    void send(job);
  }

  /** The failure moves the surge inside itself (CONTRACTS §5.6). */
  const inputFor = (doc: ArchitectureDoc): EngineInput => {
    if (failure)
      return { doc, scenario: { kind: 'whatif', patch: failure, ...(surge ? { surge } : {}) } };
    return surge ? { doc, scenario: surge } : { doc };
  };

  function setFailure(next: WhatIfPatch | null) {
    if (JSON.stringify(next) === JSON.stringify(failure)) return;
    const doc = cancelTyping() ?? lastDoc;
    failure = next;
    store.setState({ failure, intact: null });
    if (doc) submit(doc);
  }

  function submit(doc: ArchitectureDoc) {
    lastDoc = doc;
    const key = keyOf(doc);
    const newest = pending ?? inFlight;
    if (newest ? newest.key === key : shown?.key === key && shown.seq === latestSeq) {
      stats.skipped += 1;
      return;
    }
    // Back to the input on screen, or to the one already in flight: nothing new to evaluate.
    if (inFlight && shown?.key === key) {
      pending = null;
      latestSeq = shown.seq;
      stats.skipped += 1;
      store.setState({ status: shownStatus() });
      return;
    }
    if (pending && inFlight?.key === key) {
      pending = null;
      latestSeq = inFlight.seq;
      stats.skipped += 1;
      return;
    }
    counter += 1;
    const job: Job = {
      seq: counter,
      key,
      input: inputFor(doc),
      generation,
      policySerial,
    };
    latestSeq = job.seq;
    pending = null;
    if (inFlight || !ready) {
      pending = job;
      stats.maxPending = Math.max(stats.maxPending, 1);
      if (ready) store.setState({ status: 'running' });
      return;
    }
    void send(job);
  }

  function cancelTyping() {
    if (!typing) return null;
    clearTimeout(typing.timer);
    const doc = typing.doc;
    typing = null;
    return doc;
  }

  async function recheck() {
    const s = store.getState();
    if (!ready || !s.result?.valid || !s.input) return;
    const { result, seq } = s;
    try {
      await ready;
      const reply = await worker().recheckPolicy({ seq, result, doc: s.input.doc });
      const now = store.getState();
      if (reply.seq !== now.seq || now.result !== result) return;
      store.setState({ findings: reply.findings, coverage: reply.coverage });
    } catch (error) {
      store.setState({ error: message(error) });
    }
  }

  async function sendPolicy() {
    try {
      await ready;
      const { policyRev } = await worker().setPolicy(policy);
      store.setState({ policyRev });
    } catch (error) {
      store.setState({ error: message(error) });
    }
  }

  return {
    /** Loads the bundle once per digest; another digest re-seeds the worker and re-runs the newest edit. */
    init(bundle: PreviewBundle): Promise<void> {
      if (initDigest === bundle.digest && ready) {
        return ready.then(
          () => undefined,
          () => undefined,
        );
      }
      initDigest = bundle.digest;
      generation += 1;
      initialised = false;
      const gen = generation;
      store.setState({
        status: 'loading',
        error: null,
        digests: null,
        engineVersion: null,
        mismatchedDigests: [],
      });
      let started: Promise<Awaited<ReturnType<PreviewWorkerApi['init']>>>;
      try {
        started = worker().init(bundle);
      } catch (error) {
        started = Promise.reject(error);
      }
      ready = started.then((reply) => {
        if (gen !== generation) return;
        initialised = true;
        const { expectedDigests } = store.getState();
        store.setState({
          engineVersion: reply.engineVersion,
          digests: reply.digests,
          mismatchedDigests: mismatchedDigests(reply.digests, expectedDigests),
          status: inFlight || pending ? 'running' : shownStatus(),
        });
      });
      const settled = ready.catch((error: unknown) => {
        if (gen !== generation) return;
        // Let a later call retry the same bundle.
        initDigest = null;
        store.setState({ status: 'error', error: message(error) });
      });
      if (policyKey !== policyKeyOf({ requirement: null, traits: [] })) void sendPolicy();
      // Results computed with other bundles no longer count: evaluate the newest edit again.
      shown = null;
      if (lastDoc) submit(lastDoc);
      return settled;
    },

    /** The digests `/api/meta` reports; a difference from the worker's asks the user to reload. */
    checkDigests(server: Record<string, string>) {
      store.setState({
        expectedDigests: server,
        mismatchedDigests: mismatchedDigests(store.getState().digests, server),
      });
    },

    /** Committed edits go out at once; typing waits `debounceMs` after the last keystroke. */
    request(doc: ArchitectureDoc, options: { typing?: boolean } = {}) {
      if (options.typing) {
        cancelTyping();
        typing = { doc, timer: setTimeout(() => submit(cancelTyping() ?? doc), debounceMs) };
        return;
      }
      cancelTyping();
      submit(doc);
    },

    /** Module 12: evaluate the design at this surge from now on, or at the saved workload (null). */
    setSurge(next: SurgeSpec | null) {
      if (JSON.stringify(next) === JSON.stringify(surge)) return;
      const doc = cancelTyping() ?? lastDoc;
      surge = next;
      store.setState({ surge });
      if (doc) submit(doc);
    },

    /** Module 12: evaluate the design with this failure from now on, or with nothing failed (null). */
    setFailure,

    /** One evaluation beside the preview (the N+1 sweep); it never changes what the preview shows. */
    async evaluate(input: EngineInput): Promise<{ inputHash: string; result: EngineResult }> {
      await ready;
      const { inputHash, result } = await worker().evaluate({ seq: 0, input });
      return { inputHash, result };
    },

    /** Applies the platform's `preview.typingDebounceMs` (0–250 ms) to the next keystroke. */
    setTypingDebounce(ms: number) {
      debounceMs = Math.min(250, Math.max(0, ms));
    },

    /** Sends a debounced edit now (a commit, blur or Enter). */
    flush() {
      const doc = cancelTyping();
      if (doc) submit(doc);
    },

    /** Forgets the current project's results; a late reply for it is dropped. */
    reset() {
      cancelTyping();
      pending = null;
      shown = null;
      lastDoc = null;
      surge = null;
      failure = null;
      epoch += 1;
      counter += 1;
      latestSeq = counter;
      const { digests, expectedDigests, mismatchedDigests, engineVersion, policyRev } =
        store.getState();
      store.setState({
        ...INITIAL_PREVIEW_STATE,
        status: initialised ? 'idle' : ready ? 'loading' : 'idle',
        digests,
        expectedDigests,
        mismatchedDigests,
        engineVersion,
        policyRev,
      });
    },

    /** A requirement or trait edit: refresh G4 and G5 without re-running the engine (RES-FR-04). */
    async setPolicy(next: PreviewPolicy) {
      const key = policyKeyOf(next);
      if (key === policyKey) return;
      policy = next;
      policyKey = key;
      policySerial += 1;
      if (!ready) return;
      await sendPolicy();
      await recheck();
    },

    /** The derivation behind one number of a preview result, from the worker. */
    async explain(result: ValidResult, pointer: string): Promise<Derivation | null> {
      return worker().explain({ result, pointer });
    },

    /** Evaluates the document at each multiplier (module 12 previews a surge at its basis). */
    async surge(
      doc: ArchitectureDoc,
      multipliers: number[],
      mode: 'sustained' | 'burst',
    ): Promise<SurgeReply> {
      surgeSeq += 1;
      await ready;
      return worker().surgePreview({ seq: surgeSeq, input: { doc }, multipliers, mode });
    },

    /** Scheduler counters for tests and the performance panel. */
    debug() {
      return {
        ...stats,
        inFlight: inFlight ? 1 : 0,
        pending: pending ? 1 : 0,
        latestSeq,
        typing: typing !== null,
      };
    },
  };
}
