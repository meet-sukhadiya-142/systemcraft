import { describe, expect, it } from 'vitest';
import { numberProblem } from './fields';

describe('numberProblem', () => {
  it('accepts a value inside the rules', () => {
    expect(numberProblem('4', { min: 1, max: 10, integer: true })).toBeNull();
  });

  it.each([
    ['', {}, 'Enter a number'],
    ['abc', {}, 'Enter a number'],
    ['2.5', { integer: true }, 'Enter a whole number'],
    ['0', { above: 0 }, 'Must be greater than 0'],
    ['0', { min: 1 }, 'Must be at least 1'],
    ['11', { max: 10 }, 'Must be at most 10'],
  ])('%j with %j → %s', (text, rules, problem) => {
    expect(numberProblem(text, rules)).toBe(problem);
  });
});
