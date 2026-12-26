import type { MessagePort } from 'node:worker_threads';
import type {
  Bundles,
  ComputedCandidate,
  ContinuationRecord,
  EngineInput,
  EnumerateControl,
  PolicyContext,
  SearchSpace,
  SearchSummary,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import {
  type Certification,
  certify as certifySearch,
  cheapestWithoutBudget,
  enumerate,
  inputAt,
  type SearchClaim,
} from '@systemcraft/optimizer';
import { loadCatalog } from '../../config/bundles.js';

// Module 12 §2.8: a whole search on one worker thread (CONTRACTS §8 "Search port"). Rows leave in chunks over a message
// port, and the next chunk starts only after the server has stored the last one. One enumerator serves every chunk,
// because preparing a large space takes longer than searching a chunk of it.

/** A chunk is sent after this much work or this many rows. */
const CHUNK_MS = 200;
const CHUNK_ROWS = 500;

export interface SearchCall {
  input: EngineInput;
  space: SearchSpace;
  policy: PolicyContext;
  record: ContinuationRecord;
  /** Whether a design over budget everywhere is worth a second search, for the least budget that works. */
  leastBudget: boolean;
  port: MessagePort;
}

export interface SearchChunk {
  rows: ComputedCandidate[];
  /** The canonical result of every evaluated row, for its stored run. */
  runs: { input: EngineInput; result: ValidResult }[];
  /** The progress after the last row. */
  record: ContinuationRecord;
}

/** What the server answers once a chunk is stored. */
export type ChunkReply = { stop: EnumerateControl['stop'] | null };

let loaded: Bundles | undefined;

/** The next message, or a stop when the server has gone. */
const reply = (port: MessagePort): Promise<ChunkReply> =>
  new Promise((resolve) => {
    const closed = () => resolve({ stop: 'cancelled' });
    port.once('close', closed);
    port.once('message', (value: ChunkReply) => {
      port.off('close', closed);
      resolve(value);
    });
  });

export async function search(call: SearchCall): Promise<SearchSummary> {
  loaded ??= loadCatalog().bundles;
  const bundles = loaded;
  const { input, space, policy, port } = call;
  const run = enumerate(input, space, bundles, policy, call.record);
  let chunk: SearchChunk = { rows: [], runs: [], record: call.record };
  let since = performance.now();
  const send = async (): Promise<ChunkReply['stop']> => {
    const answer = reply(port);
    port.postMessage(chunk);
    chunk = { rows: [], runs: [], record: chunk.record };
    const { stop } = await answer;
    since = performance.now();
    return stop;
  };

  let next = run.next();
  while (!next.done) {
    let stop: ChunkReply['stop'] = null;
    if (next.value.kind === 'candidate') {
      const { candidate } = next.value;
      chunk.rows.push(candidate);
      if (candidate.resultHash && candidate.position) {
        const design = inputAt(input, space, candidate.position, policy, bundles);
        const result = design && evaluate(design, bundles);
        if (design && result?.valid) chunk.runs.push({ input: design, result });
      }
    } else {
      chunk.record = next.value.continuation;
      if (chunk.rows.length >= CHUNK_ROWS || performance.now() - since >= CHUNK_MS)
        stop = await send();
    }
    next = run.next(stop ? { stop } : undefined);
  }
  if (chunk.rows.length > 0 && (await send())) return next.value;
  const summary = next.value;
  if (!call.leastBudget || !summary.limiting?.some((c) => c.check === 'budget')) return summary;
  const withoutBudget = cheapestWithoutBudget(input, space, bundles, policy);
  return withoutBudget ? { ...summary, withoutBudget } : summary;
}

export interface CertifyCall {
  input: EngineInput;
  space: SearchSpace;
  policy: PolicyContext;
  claim: SearchClaim;
}

export function certify({ input, space, policy, claim }: CertifyCall): Certification {
  loaded ??= loadCatalog().bundles;
  return certifySearch(input, space, loaded, policy, claim);
}
