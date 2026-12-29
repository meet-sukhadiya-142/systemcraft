import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberInput } from './fields';

afterEach(cleanup);

const show = (props: Partial<Parameters<typeof NumberInput>[0]> = {}) => {
  const onCommit = vi.fn();
  render(<NumberInput label="Budget" value={100} onCommit={onCommit} {...props} />);
  return { onCommit, input: screen.getByRole('textbox', { name: 'Budget' }) };
};

describe('EDT-02: very large numbers', () => {
  it('refuses 1e300 with an inline error instead of committing Infinity', async () => {
    const { onCommit, input } = show();
    await userEvent.clear(input);
    await userEvent.type(input, '1e300{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Must be at most 1,000,000,000,000');
    expect((input as HTMLInputElement).value).toBe('1e300');
  });

  it('commits a large finite value exactly, never rounded to Infinity', async () => {
    const { onCommit, input } = show();
    await userEvent.clear(input);
    await userEvent.type(input, '999999999999{Enter}');
    expect(onCommit).toHaveBeenCalledWith(999_999_999_999);
  });

  it('shows a large stored value as itself', () => {
    const { input } = show({ value: 5e11 });
    expect((input as HTMLInputElement).value).toBe('500000000000');
  });

  it("keeps a field's own maximum", async () => {
    const { onCommit, input } = show({ rules: { max: 10 } });
    await userEvent.clear(input);
    await userEvent.type(input, '11{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Must be at most 10');
  });
});

describe('EDT-03: an optional number can be cleared', () => {
  it('an empty optional field clears the value instead of showing "Enter a number"', async () => {
    const onClear = vi.fn();
    const { onCommit, input } = show({ value: 5, onClear });
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    expect(onClear).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a required field still asks for a number', async () => {
    const { onCommit, input } = show({ value: 5 });
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a number');
  });
});
