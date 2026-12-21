import {
  canonicalJson,
  sha256Hex,
  type LLMMessage,
  type RetrievalManifest,
} from '@systemcraft/domain';

// DEV-3 §2 / A§10.2 exact response cache key: a digest of everything that makes two requests the same request. The
// caller's contextHash covers the pinned inputs, requirement, bundle digests and run or comparison references; the
// same graph under different constraints, policy, sources or rubric is a different context and so a different key.

export type CacheKeyInput = {
  environment: string;
  projectId: string;
  task: string;
  /** Route and revision (primary/fallback models), or the fixture version. */
  route: string;
  settings: Record<string, string | number | boolean | null>;
  promptVersion: string;
  /** SHA-256 of the output schema's canonical JSON Schema. */
  schemaDigest: string;
  messages: readonly LLMMessage[];
  tools: readonly unknown[];
  contextHash: string;
  retrievalManifest: RetrievalManifest | null;
};

export function llmCacheKey(input: CacheKeyInput): string {
  return sha256Hex(canonicalJson({ cacheKeyVersion: 1, ...input }));
}
