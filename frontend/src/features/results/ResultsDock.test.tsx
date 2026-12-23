import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import { INITIAL_PREVIEW_STATE } from '@/workers/previewClient';
import { previewBundle, runI1 } from '@/workers/testing';
import { selectPreviewBlocked, usePreview } from './preview';
import { PreviewAlerts } from './PreviewAlerts';
import { ResultsDock } from './ResultsDock';

afterEach(() => usePreview.setState(INITIAL_PREVIEW_STATE));

function dock() {
  const client = new QueryClient();
  client.setQueryData(keys.previewBundle, previewBundle);
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ResultsDock
          regime="baseline"
          open
          onOpenChange={() => {}}
          tab="cost"
          onTab={() => {}}
          labelOf={(id) => id}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
          highlightedPath={null}
          onHighlightPath={() => {}}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('RES-01 preview states in the editor', () => {
  it('RES-FR-03: a digest mismatch shows "Engine data out of date — reload" with a Reload button', () => {
    usePreview.setState({ ...INITIAL_PREVIEW_STATE, mismatchedDigests: ['catalog'] });
    render(<PreviewAlerts />);
    expect(screen.getByRole('alert')).toHaveTextContent('Engine data out of date — reload.');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('RES-FR-05: an invalid graph keeps the last results, labelled stale, and blocks reports', () => {
    const { doc, result } = runI1();
    const invalid = {
      valid: false as const,
      issues: [
        {
          code: 'E_WORKLOAD_RANGE',
          severity: 'error' as const,
          message: 'Read share must be between 0 and 1',
        },
      ],
    };
    usePreview.setState({
      ...INITIAL_PREVIEW_STATE,
      status: 'invalid',
      result: invalid,
      lastValid: result,
      lastValidInput: { doc },
      stale: true,
    });
    dock();
    expect(screen.getAllByText(/Stale/).length).toBeGreaterThan(0);
    expect(screen.getByRole('row', { name: /Total per month/ })).toHaveTextContent('$3,341.34');
    expect(selectPreviewBlocked(usePreview.getState())).toBe(
      'Fix the issues first: this design does not validate.',
    );
    usePreview.setState({ status: 'ready', result, stale: false });
    expect(selectPreviewBlocked(usePreview.getState())).toBeNull();
  });
});
