import type { Finding } from '@systemcraft/domain';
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

function dock(tab: 'cost' | 'issues' = 'cost', savedFindings: Finding[] = []) {
  const client = new QueryClient();
  client.setQueryData(keys.previewBundle, previewBundle);
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ResultsDock
          regime="baseline"
          open
          onOpenChange={() => {}}
          tab={tab}
          onTab={() => {}}
          labelOf={(id) => id}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
          highlightedPath={null}
          onHighlightPath={() => {}}
          savedFindings={savedFindings}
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

  it('KNW-FR-13: without confirmed requirements G4 says so, never 100 %; gaps are listed with their reason', () => {
    const { result } = runI1();
    usePreview.setState({ ...INITIAL_PREVIEW_STATE, status: 'ready', result });
    const view = dock('issues');
    expect(
      screen.getByText('No confirmed requirements: requirement coverage (G4) is not assessed.'),
    ).toBeInTheDocument();
    view.unmount();
    usePreview.setState({
      coverage: {
        capabilities: [
          {
            id: 'availability.high',
            level: 'must',
            status: 'gap',
            evidence: ['/nodes/db'],
            reason: 'db is in a single availability zone',
          },
        ],
        rules: [{ ruleId: 'TR-18', level: 'MUST_NOT', status: 'violated', evidence: [] }],
        mustCoverage: 0,
        status: 'gaps',
      },
    });
    dock('issues');
    const gaps = screen.getByRole('list', { name: 'Requirement coverage gaps' });
    expect(gaps).toHaveTextContent('availability.high (must): db is in a single availability zone');
    expect(gaps).toHaveTextContent('TR-18 (MUST_NOT) violated');
  });

  it('KNW-09: stored findings the preview cannot compute show for the saved version; the rest come from the worker', () => {
    const { result } = runI1();
    usePreview.setState({ ...INITIAL_PREVIEW_STATE, status: 'ready', result });
    const target = { kind: 'version' as const, versionId: 'ver_abcdefghijklmnop' };
    dock('issues', [
      {
        source: 'checklist',
        item: 'COST-06',
        severity: 'info',
        nodeIds: ['db'],
        message: 'the engine prices provisioned capacity below on-demand for db',
        findingId: 'fnd_abcdefghijklmnop',
        status: 'open',
        target,
      },
      {
        source: 'checklist',
        item: 'COST-03',
        severity: 'info',
        nodeIds: ['app'],
        message: 'app runs on x86',
        findingId: 'fnd_bcdefghijklmnopq',
        status: 'open',
        target,
      },
    ]);
    const list = screen.getByRole('list', { name: 'Messages' });
    expect(list).toHaveTextContent(
      'COST-06: the engine prices provisioned capacity below on-demand',
    );
    expect(list).toHaveTextContent('saved version');
    expect(list).not.toHaveTextContent('COST-03: app runs on x86');
  });
});
