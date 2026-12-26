import { z } from 'zod';

// CONTRACTS §2 IDs. Generation needs randomness, so it lives in the backend (core/ids.ts).

export const ID_PREFIXES = {
  project: 'prj',
  version: 'ver',
  engineRun: 'run',
  scenarioSet: 'scn',
  job: 'job',
  proposal: 'prp',
  recording: 'rec',
  report: 'rpt',
  thread: 'thr',
  message: 'msg',
  finding: 'fnd',
  candidate: 'cnd',
  scope: 'scp',
  coverage: 'cov',
  certificate: 'crt',
  span: 'spn',
  trace: 'trc',
  user: 'usr',
  session: 'ses',
  workspace: 'wsp',
  membership: 'mbr',
  invitation: 'inv',
  audit: 'aud',
  /** A budget-ledger row (reservation, settlement or the T1 opening entry). */
  ledger: 'led',
  /** A redacted prompt record behind an LLM span. */
  prompt: 'prm',
  /** A raised requirement clarification (§3.7). */
  clarification: 'clr',
  /** A workspace's sealed AI provider key (D-44, D-50). */
  providerCredential: 'pcr',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;
export type IdPrefix = (typeof ID_PREFIXES)[IdKind];

/** RFC 4648 base32 alphabet, lower case. */
export const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
export const ID_RANDOM_LENGTH = 16;

export const idPattern = (prefix: IdPrefix): RegExp =>
  new RegExp(`^${prefix}_[a-z2-7]{${ID_RANDOM_LENGTH}}$`);

export const idSchema = (prefix: IdPrefix) =>
  z.string().regex(idPattern(prefix), `Expected a ${prefix}_ ID`);

/** `bas_` is content-addressed: all 52 unpadded base32 characters of a SHA-256 (§3.4). */
export const basisIdSchema = z.string().regex(/^bas_[a-z2-7]{52}$/, 'Expected a bas_ ID');

/** Node and edge IDs inside a document: user-visible slugs. */
export const SLUG_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
export const slugSchema = z.string().regex(SLUG_PATTERN, 'Expected a slug');
