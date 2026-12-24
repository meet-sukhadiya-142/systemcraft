import { hashCanonical, type RetrievalManifest } from '@systemcraft/domain';
import type { OutputMode } from './routes.js';

// The exact cache key (LLM-FR-15, module 09 client specification): a digest of everything that can change an answer.
// The project is not in the digest because the cache port scopes every read and write by project, so another
// project can never hit an entry. Only validated content is stored under a key; no semantic reuse.

export interface CacheKeyParts {
  /** Fixture answers and live answers never share entries. */
  origin: 'fixture' | 'live';
  /** The routed model (live) or the fixture scenario (fixture). */
  source: string;
  task: string;
  promptVersion: string;
  /** The pipeline's digest of its pinned inputs: versions, runs, comparisons and bundle digests. */
  contextHash: string;
  messages: readonly { role: string; content: string }[];
  retrievalManifest: RetrievalManifest | null;
  /** Effective settings: the output cap, the response format and the reasoning effort. */
  settings: {
    maxOutputTokens: number | null;
    output: OutputMode | null;
    reasoningEffort: string | null;
  };
}

export const CACHE_KEY_VERSION = 1;

/** Lowercase hex SHA-256 of the canonical JSON of the parts. */
export const cacheKeyOf = (parts: CacheKeyParts): string =>
  hashCanonical({ v: CACHE_KEY_VERSION, ...parts });
