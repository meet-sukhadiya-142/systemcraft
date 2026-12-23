import {
  type Bundles,
  type ConceptCatalogEntry,
  hashCanonical,
  type Knowledge,
  type KnowledgePort,
  type PolicyContext,
  policyContextSchema,
} from '@systemcraft/domain';
import { conceptCatalog, evaluatePredicate, policyDigest, retrieve } from '@systemcraft/knowledge';

// Module 10's side of the job runner (CONTRACTS §3.5, §8): the policy digest stored with a proposal and the
// knowledge port a pipeline reads. A job's policy is built from its pinned requirement revision; a job naming a
// proposal runs on the proposal's stored policy (errata 2026-12-19).

/**
 * The digest a proposal stores: module 10's policyDigest() of a valid PolicyContext. A record made before module 10
 * (an empty policy) keeps the plain canonical hash it was stored with, so old recordings still replay.
 */
export function storedPolicyDigest(policy: unknown): string {
  const parsed = policyContextSchema.safeParse(policy);
  return parsed.success ? policyDigest(parsed.data) : hashCanonical(policy);
}

const catalogs = new WeakMap<Knowledge, ConceptCatalogEntry[]>();

/** The approved bundle with predicates bound to the job's policy. */
export function knowledgePort(
  k: Knowledge,
  policy: PolicyContext,
  bundles: Bundles,
): KnowledgePort {
  return {
    k,
    retrieve: (request) => retrieve(request, k),
    conceptCatalog: () => {
      let entries = catalogs.get(k);
      if (!entries) {
        entries = conceptCatalog(k);
        catalogs.set(k, entries);
      }
      return entries;
    },
    evaluatePredicate: (predicateId, doc, result) =>
      evaluatePredicate(predicateId, doc, result, policy, bundles),
  };
}
