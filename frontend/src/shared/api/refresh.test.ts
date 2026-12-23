import { describe, expect, it } from 'vitest';
import { blockingError, refreshError } from './refresh';

const down = new Error('Network error');

describe('a failed background refresh keeps the page (review r12)', () => {
  it('blocks only when a query has no data to show', () => {
    expect(blockingError({ data: undefined, error: down })).toBe(down);
    expect(blockingError({ data: { project: 1 }, error: down })).toBeNull();
    expect(blockingError({ data: null, error: down })).toBeNull();
  });

  it('reports the refresh failure separately', () => {
    expect(refreshError({ data: undefined, error: down }, { data: 1, error: null })).toBeNull();
    expect(refreshError({ data: undefined, error: null }, { data: 1, error: down })).toBe(down);
  });
});
