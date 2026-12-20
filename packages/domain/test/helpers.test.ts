import { describe, expect, it } from 'vitest';
import {
  AppError,
  Label,
  SLUG_MAX_LENGTH,
  appErrorFromZod,
  base32Lower,
  basisIdFromCanonicalJson,
  canonicalJson,
  codePointLength,
  edgeId,
  formatPointer,
  isSlug,
  parsePointer,
  resolvePointer,
  sanitiseLabel,
  sha256Hex,
} from '../src/index.js';

const EMOJI = '\u{1F600}';

function labelError(text: string): AppError {
  const parsed = Label.safeParse(text);
  if (parsed.success) throw new Error(`expected '${text}' to be rejected`);
  return appErrorFromZod(parsed.error);
}

describe('labels', () => {
  it('accepts exactly 60 code points when one is an emoji', () => {
    const label = EMOJI + 'a'.repeat(59);
    expect(label.length).toBe(61);
    expect(codePointLength(label)).toBe(60);
    expect(Label.safeParse(label).success).toBe(true);
  });

  it('rejects 61 code points containing an emoji with E_TEXT_LIMIT (422)', () => {
    const error = labelError(EMOJI + 'a'.repeat(60));
    expect(error.code).toBe('E_TEXT_LIMIT');
    expect(error.status).toBe(422);
  });

  it('rejects empty, blank and control-character labels with E_VALIDATION', () => {
    for (const text of ['', '   ', 'a\u0007b']) {
      expect(labelError(text).code).toBe('E_VALIDATION');
    }
  });

  it('sanitises: NFC, control characters removed, whitespace collapsed and trimmed', () => {
    expect(sanitiseLabel('  Cafe\u0301\u0007  \t main\n')).toBe('Caf\u00e9 main');
  });
});

describe('edgeId', () => {
  it('joins the endpoints and suffixes repeats of the same pair', () => {
    expect(edgeId('client', 'gw', new Set())).toBe('client__gw');
    expect(edgeId('client', 'gw', new Set(['client__gw']))).toBe('client__gw_2');
    expect(edgeId('client', 'gw', new Set(['client__gw', 'client__gw_2']))).toBe('client__gw_3');
  });

  it('truncates before suffixing, so a repeat stays within 40 characters', () => {
    const source = 'a'.repeat(19);
    const target = 'b'.repeat(19);
    const first = edgeId(source, target, new Set());
    expect(first).toHaveLength(SLUG_MAX_LENGTH);
    const second = edgeId(source, target, new Set([first]));
    expect(second).toBe(`${first.slice(0, SLUG_MAX_LENGTH - 2)}_2`);
  });

  it('hashes pairs too long to join into a stable, ordered slug', () => {
    const source = 'a'.repeat(40);
    const target = 'b'.repeat(40);
    const id = edgeId(source, target, new Set());
    // First 10 base32 characters of SHA-256("a"×40 + NUL + "b"×40), from Python's base64.b32encode.
    expect(id).toBe('e_ans6b5rfrd');
    expect(isSlug(id)).toBe(true);
    expect(edgeId(target, source, new Set())).not.toBe(id);
    expect(edgeId(source, target, new Set([id]))).toBe(`${id}_2`);
  });

  it('rejects endpoints that are not node slugs', () => {
    expect(() => edgeId('Gateway', 'lb', new Set())).toThrow(AppError);
  });
});

describe('content-addressed IDs', () => {
  it('encodes lowercase unpadded RFC 4648 base32', () => {
    expect(base32Lower(new TextEncoder().encode('foobar'))).toBe('mzxw6ytboi');
  });

  it('derives a basis ID from all 52 characters of the SHA-256', () => {
    expect(basisIdFromCanonicalJson('{"a":1}')).toBe(
      'bas_afnl2724yv5c3wklowipaswybbbhhec64m7mltv6vzrco2ux7bra',
    );
  });
});

describe('canonical JSON (CONTRACTS §2)', () => {
  it('sorts keys by UTF-16 code unit at every level, drops undefined members and writes −0 as 0', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: undefined, c: -0 }], '10': true, '9': null })).toBe(
      '{"10":true,"9":null,"a":[2,{"c":0}],"b":1}',
    );
  });

  it('refuses non-finite numbers', () => {
    expect(() => canonicalJson({ rps: Number.POSITIVE_INFINITY })).toThrow(TypeError);
  });

  it('hashes the UTF-8 text as lowercase hex SHA-256', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('JSON Pointer', () => {
  it('round-trips tokens containing ~ and /', () => {
    const tokens = ['regimes', 'peak', 'a/b', 'm~n', '0'];
    const pointer = formatPointer(tokens);
    expect(pointer).toBe('/regimes/peak/a~1b/m~0n/0');
    expect(parsePointer(pointer)).toEqual(tokens);
    expect(parsePointer('')).toEqual([]);
  });

  it('rejects malformed pointers', () => {
    expect(parsePointer('regimes')).toBeNull();
    expect(parsePointer('/a~2')).toBeNull();
  });

  it('resolves into parsed JSON and reports missing steps', () => {
    const root = { nodes: [{ id: 'db' }], 'a/b': true };
    expect(resolvePointer(root, '/nodes/0/id')).toEqual({ found: true, value: 'db' });
    expect(resolvePointer(root, '/a~1b')).toEqual({ found: true, value: true });
    expect(resolvePointer(root, '/nodes/1')).toEqual({ found: false });
    expect(resolvePointer(root, '/nodes/01')).toEqual({ found: false });
  });
});
