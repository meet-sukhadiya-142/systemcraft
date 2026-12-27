import type { EngineResult } from '@systemcraft/domain';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VerdictBar } from './VerdictBar';

// An empty design has no client, so the engine refuses it (rule V2). That is an empty state, not an error.

const refused = {
  valid: false,
  issues: [
    {
      severity: 'error',
      code: 'E_NO_ENTRY',
      message: 'The design has no client entry point',
      ruleId: 'V2',
    },
  ],
} as unknown as EngineResult;

const props = {
  result: refused,
  status: 'ready' as const,
  regime: 'baseline' as const,
  onRegime: () => {},
  labelOf: (id: string) => id,
  onFocusNode: () => {},
  onShowIssues: () => {},
};

afterEach(cleanup);

describe('verdict bar for an empty design', () => {
  it('B-EMPTY-01: shows "Empty design" and no error badge', () => {
    render(<VerdictBar {...props} empty />);
    expect(screen.getByText('Empty design')).toBeInTheDocument();
    expect(screen.queryByText(/to fix before results/)).not.toBeInTheDocument();
    expect(screen.queryByText(/no client entry point/)).not.toBeInTheDocument();
  });

  it('B-EMPTY-02: the same refusal on a design with components still shows what to fix', () => {
    render(<VerdictBar {...props} />);
    expect(screen.getByText(/to fix before results/)).toBeInTheDocument();
    expect(screen.getByText(/no client entry point/)).toBeInTheDocument();
  });
});
