import { describe, expect, it } from 'vitest';
import { hashMatch } from './SaveStatus';

// EDT-07 (D6): "Verified" needs the browser's result for the same input to equal the server's.

const server = { inputHash: 'in-a', resultHash: 'out-a' };

describe('hashMatch', () => {
  it('matches when the preview gave the same result for the same input', () => {
    expect(hashMatch(server, { inputHash: 'in-a', resultHash: 'out-a' })).toBe('match');
  });
  it('differs when the same input gave another result', () => {
    expect(hashMatch(server, { inputHash: 'in-a', resultHash: 'out-b' })).toBe('differs');
  });
  it('waits while the preview has not evaluated the saved input yet', () => {
    expect(hashMatch(server, { inputHash: 'in-b', resultHash: 'out-b' })).toBe('waiting');
    expect(hashMatch(server, { inputHash: 'in-a', resultHash: null })).toBe('waiting');
  });
  it('is unknown without server hashes', () => {
    expect(hashMatch(null, { inputHash: 'in-a', resultHash: 'out-a' })).toBe('unknown');
  });
});
