import { describe, expect, it } from 'vitest';
import {
  CanonicalJsonError,
  canonicalJson,
  edgeId,
  hashCanonical,
  sha256Base32,
  sha256Hex,
} from './canonical.js';

describe('canonicalJson', () => {
  it('sorts keys at every depth and omits undefined members', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('writes −0 as 0 and numbers in shortest round-trip form', () => {
    expect(canonicalJson([-0, 0.1 + 0.2, 1e21, 5e-7])).toBe('[0,0.30000000000000004,1e+21,5e-7]');
  });

  it('writes undefined array items as null, like JSON.stringify', () => {
    expect(canonicalJson([undefined, null])).toBe('[null,null]');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'throws on %s with the pointer',
    (bad) => {
      expect(() => canonicalJson({ a: [1, bad] })).toThrow(CanonicalJsonError);
      try {
        canonicalJson({ a: [1, bad] });
      } catch (error) {
        expect((error as CanonicalJsonError).pointer).toBe('/a/1');
      }
    },
  );

  it('rejects bigint and functions', () => {
    expect(() => canonicalJson({ n: 1n })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(CanonicalJsonError);
  });

  it('gives the same hash regardless of key order', () => {
    expect(hashCanonical({ a: 1, b: [1, 2] })).toBe(hashCanonical({ b: [1, 2], a: 1 }));
  });
});

describe('sha256', () => {
  it('matches the FIPS 180-2 test vector', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('encodes base32 without padding (52 characters for 256 bits)', () => {
    const value = sha256Base32('abc');
    expect(value).toHaveLength(52);
    expect(value).toMatch(/^[a-z2-7]+$/);
  });
});

describe('edgeId', () => {
  it('joins short slugs with a double underscore', () => {
    expect(edgeId('app', 'db', new Set())).toBe('app__db');
  });

  it('hashes pairs whose joined form exceeds 40 characters', () => {
    const long = 'a'.repeat(30);
    const id = edgeId(long, 'b'.repeat(15), new Set());
    expect(id).toMatch(/^e_[a-z2-7]{10}$/);
    expect(edgeId(long, 'b'.repeat(15), new Set())).toBe(id);
  });

  it('adds the lowest free numeric suffix and stays within 40 characters', () => {
    expect(edgeId('app', 'db', new Set(['app__db']))).toBe('app__db_2');
    expect(edgeId('app', 'db', new Set(['app__db', 'app__db_2']))).toBe('app__db_3');
    const source = 'x'.repeat(19);
    const target = 'y'.repeat(19);
    const base = `${source}__${target}`;
    expect(base).toHaveLength(40);
    const id = edgeId(source, target, new Set([base]));
    expect(id.length).toBeLessThanOrEqual(40);
    expect(id.endsWith('_2')).toBe(true);
  });
});
