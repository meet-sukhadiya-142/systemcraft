import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { BASE32_ALPHABET } from './ids.js';

// A§8.2 canonical serialisation and hashing, shared by the browser preview and the server: one pure
// implementation (no node:crypto, no WebCrypto) so a hash computed in Chromium equals the one in Node.

/** Thrown for values that can never be hashed: NaN, ±Infinity, bigint, functions, symbols. */
export class CanonicalJsonError extends Error {
  constructor(
    message: string,
    readonly pointer: string,
  ) {
    super(message);
    this.name = 'CanonicalJsonError';
  }
}

const escapeToken = (token: string) => token.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * Canonical JSON: object keys in code-unit order, `undefined` members omitted, −0 written as 0 and every
 * number in ECMAScript's shortest round-trip form (exactly specified, so every engine agrees).
 * Arrays keep their order: callers sort ID-keyed lists before hashing.
 */
export const canonicalJson = (value: unknown): string => write(value, '');

const write = (value: unknown, pointer: string): string => {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new CanonicalJsonError(`Non-finite number at ${pointer || '/'}`, pointer);
      }
      return Object.is(value, -0) ? '0' : String(value);
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item, index) => write(item ?? null, `${pointer}/${index}`)).join(',')}]`;
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
      return `{${keys
        .map(
          (key) => `${JSON.stringify(key)}:${write(record[key], `${pointer}/${escapeToken(key)}`)}`,
        )
        .join(',')}}`;
    }
    default:
      throw new CanonicalJsonError(
        `Cannot serialise a ${typeof value} at ${pointer || '/'}`,
        pointer,
      );
  }
};

/** Lower-case hex SHA-256 of the UTF-8 bytes of `text`. */
export const sha256Hex = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

/** SHA-256 of the canonical JSON of `value`. */
export const hashCanonical = (value: unknown): string => sha256Hex(canonicalJson(value));

/** RFC 4648 base32 (lower case, unpadded) of the SHA-256 of `text`. */
export const sha256Base32 = (text: string): string => {
  const bytes = sha256(utf8ToBytes(text));
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
};

const EDGE_ID_MAX = 40;

/**
 * CONTRACTS §3.1: the only edge-ID generator, used by the canvas, the DSL parser, moves and swaps.
 * Deterministic: the same (source, target, taken) always gives the same slug of at most 40 characters.
 */
export const edgeId = (source: string, target: string, taken: ReadonlySet<string>): string => {
  const plain = `${source}__${target}`;
  const base =
    plain.length <= EDGE_ID_MAX
      ? plain
      : `e_${sha256Base32(`${source}\u0000${target}`).slice(0, 10)}`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = String(n);
    const candidate = `${base.slice(0, EDGE_ID_MAX - 1 - suffix.length)}_${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
};
