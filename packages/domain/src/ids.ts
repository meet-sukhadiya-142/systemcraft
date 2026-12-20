import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { AppError } from './errors.js';

// CONTRACTS §2 [GD-11]. Random generation lives in apps/server, because it needs `crypto`.
export const ID_PREFIXES = {
  project: 'prj',
  version: 'ver',
  run: 'run',
  scenarioSet: 'scn',
  basis: 'bas',
  job: 'job',
  proposal: 'prp',
  recording: 'rec',
  report: 'rpt',
  thread: 'thr',
  message: 'msg',
  finding: 'fnd',
  candidate: 'cnd',
  searchScope: 'scp',
  coverage: 'cov',
  certificate: 'crt',
  span: 'spn',
  trace: 'trc',
  /** A budget-ledger row: the reservation ID (TraceSpan.llm.ledgerId). */
  ledger: 'led',
  /** A restricted, redacted prompt record (TraceSpan.llm.promptRef). */
  promptRecord: 'prm',
  clarification: 'clr',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;
export type IdPrefix = (typeof ID_PREFIXES)[IdKind];

/** Lowercase RFC 4648 base32 alphabet, unpadded. */
export const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
export const ID_RANDOM_LENGTH = 16;
/** `bas_` is content-addressed: all 52 unpadded base32 characters of a SHA-256 (§3.4). */
export const BASIS_HASH_LENGTH = 52;

export function idPattern(prefix: IdPrefix): RegExp {
  const length = prefix === 'bas' ? BASIS_HASH_LENGTH : ID_RANDOM_LENGTH;
  return new RegExp(`^${prefix}_[a-z2-7]{${length}}$`);
}

export function isId(prefix: IdPrefix, value: string): boolean {
  return idPattern(prefix).test(value);
}

function idSchema(prefix: IdPrefix) {
  return z.string().regex(idPattern(prefix), `Expected a ${prefix}_ ID`);
}

export const ProjectId = idSchema('prj');
export const VersionId = idSchema('ver');
export const RunId = idSchema('run');
export const ScenarioSetId = idSchema('scn');
export const BasisId = idSchema('bas');
export const JobId = idSchema('job');
export const ProposalId = idSchema('prp');
export const RecordingId = idSchema('rec');
export const ReportId = idSchema('rpt');
export const ThreadId = idSchema('thr');
export const MessageId = idSchema('msg');
export const FindingId = idSchema('fnd');
export const CandidateId = idSchema('cnd');
export const SearchScopeId = idSchema('scp');
export const CoverageId = idSchema('cov');
export const CertificateId = idSchema('crt');
export const SpanId = idSchema('spn');
export const TraceId = idSchema('trc');
export const LedgerId = idSchema('led');
export const PromptRecordId = idSchema('prm');
export const ClarificationId = idSchema('clr');

/** Node and edge IDs inside a document: user-visible slugs. */
export const SLUG_MAX_LENGTH = 40;
export const SLUG_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
export const Slug = z.string().regex(SLUG_PATTERN, 'Expected a slug [a-z][a-z0-9_-]{0,39}');
export const NodeId = Slug;
export const EdgeId = Slug;

/** Lowercase hex SHA-256 (CONTRACTS §2 "Hashes"). Never used as an ID. */
export const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, 'Expected lowercase hex SHA-256');

export function isSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

export function base32Lower(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET.charAt((buffer >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET.charAt((buffer << (5 - bits)) & 31);
  return out;
}

/** `bas_` + all 52 base32 characters of SHA-256 over the given canonical JSON text (§3.4). */
export function basisIdFromCanonicalJson(canonicalJson: string): string {
  return `bas_${base32Lower(sha256(utf8ToBytes(canonicalJson)))}`;
}

/**
 * The only edge-ID generator (§3.1), used by the canvas, the DSL parser, applyMove and swaps.
 * Deterministic: the same (source, target, taken) gives the same ID, always a slug of ≤ 40 characters.
 */
export function edgeId(source: string, target: string, taken: ReadonlySet<string>): string {
  if (!isSlug(source) || !isSlug(target)) {
    throw new AppError('E_VALIDATION', 'Edge endpoints must be node slugs', {
      details: [
        { field: '/source', actual: source },
        { field: '/target', actual: target },
      ],
    });
  }
  const joined = `${source}__${target}`;
  const base =
    joined.length <= SLUG_MAX_LENGTH
      ? joined
      : `e_${base32Lower(sha256(utf8ToBytes(`${source}\u0000${target}`))).slice(0, 10)}`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}
