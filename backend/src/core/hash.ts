import { canonicalJson, sha256Hex } from '@systemcraft/domain';

// CONTRACTS §2 canonical JSON and hashes: one implementation, in packages/domain.
export { canonicalJson, sha256Hex };

/** graph_versions.doc_hash: SHA-256 of the stored document's canonical JSON, layout included. */
export function docHashOf(doc: unknown): string {
  return sha256Hex(canonicalJson(doc));
}
