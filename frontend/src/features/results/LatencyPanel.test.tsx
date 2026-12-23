import type { ValidResult } from '@systemcraft/domain';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { node, runI1 } from '@/workers/testing';
import { LatencyPanel } from './LatencyPanel';
import { Messages } from './Messages';
import { MetricCards } from './MetricCards';
import { usePreview } from './preview';
import { useInspector } from './run-inspector/store';
import { INITIAL_PREVIEW_STATE } from '@/workers/previewClient';

const labelOf = (id: string) =>
  ({
    gw: 'API Gateway',
    lb: 'Load balancer',
    app: 'App service',
    cache: 'Redis cache',
    db: 'PostgreSQL',
  })[id] ?? id;

afterEach(() => {
  useInspector.getState().close();
  usePreview.setState(INITIAL_PREVIEW_STATE);
});

const pathRows = () =>
  screen
    .getAllByRole('listitem')
    .filter((li) => li.hasAttribute('data-path'))
    .map((li) => li.getAttribute('data-path'));

describe('RES-03 latency panel', () => {
  it('RES-03 S-I1: read:miss 40.45 ms via cache (critical), write 39.44 ms, read:hit 28.33 ms, hit-weighted 31.36 ms, confidence Medium', () => {
    const { doc, result } = runI1();
    render(
      <TooltipProvider>
        <LatencyPanel result={result} regime="baseline" doc={doc} labelOf={labelOf} />
      </TooltipProvider>,
    );
    expect(pathRows()).toEqual(['read:miss', 'write', 'read:hit']);
    const miss = screen.getAllByRole('listitem').find((li) => li.dataset.path === 'read:miss')!;
    expect(within(miss).getByText('Critical path')).toBeInTheDocument();
    expect(miss).toHaveTextContent(
      'API Gateway → Load balancer → App service → Redis cache → PostgreSQL',
    );
    expect(
      within(miss).getByRole('button', { name: 'read:miss total latency. Explain this number' }),
    ).toHaveTextContent('40.45 ms');
    const write = screen.getAllByRole('listitem').find((li) => li.dataset.path === 'write')!;
    expect(write).toHaveTextContent('39.44 ms');
    expect(within(write).queryByText('Critical path')).not.toBeInTheDocument();
    const hit = screen.getAllByRole('listitem').find((li) => li.dataset.path === 'read:hit')!;
    expect(hit).toHaveTextContent('28.33 ms');
    expect(
      screen.getByRole('button', { name: 'Hit-weighted mean latency. Explain this number' }),
    ).toHaveTextContent('31.36 ms');
    expect(screen.getByText('Confidence Medium')).toBeInTheDocument();
  });

  it('RES-03: the critical witness lists its hops with L_f, S and W_q, each linked to its derivation', async () => {
    const { doc, result } = runI1();
    render(
      <TooltipProvider>
        <LatencyPanel result={result} regime="baseline" doc={doc} labelOf={labelOf} />
      </TooltipProvider>,
    );
    const hops = screen.getByRole('table', { name: 'Hops of read:miss' });
    const db = within(hops)
      .getAllByRole('row')
      .find((row) => row.textContent?.startsWith('PostgreSQL'))!;
    expect(db).toHaveTextContent('12.11 ms');
    expect(db).toHaveTextContent('1.00 ms');
    expect(db).toHaveTextContent('4.00 ms');
    expect(db).toHaveTextContent('7.11 ms');
    expect(db).toHaveTextContent('0.00 ms assumed');
    await userEvent.click(
      within(db).getByRole('button', { name: 'PostgreSQL queueing wait. Explain this number' }),
    );
    expect(useInspector.getState().target).toEqual({
      source: 'preview',
      pointer: '/regimes/baseline/nodes/db/waitMs',
    });
  });

  it('RES-03: an inactive witness is greyed, for example read:miss inactive at 100% hits', () => {
    const { doc, result } = runI1((d) => void (node(d, 'cache').config['hitRatio'] = 1));
    render(
      <TooltipProvider>
        <LatencyPanel result={result} regime="baseline" doc={doc} labelOf={labelOf} />
      </TooltipProvider>,
    );
    const miss = screen.getAllByRole('listitem').find((li) => li.dataset.path === 'read:miss')!;
    expect(miss).toHaveTextContent('inactive at 100% hits');
    expect(miss).toHaveClass('opacity-60');
  });

  it('RES-03: async completion shows "unbounded" as such', () => {
    const { doc, result } = runI1();
    const baseline = result.regimes.baseline;
    const queued = {
      ...result,
      regimes: {
        ...result.regimes,
        baseline: {
          ...baseline,
          latency: { ...baseline.latency, asyncCompletionSec: { orders: 'unbounded' } },
        },
      },
    } as ValidResult;
    render(
      <TooltipProvider>
        <LatencyPanel result={queued} regime="baseline" doc={doc} labelOf={labelOf} />
      </TooltipProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'orders async completion. Explain this number' }),
    ).toHaveTextContent('unbounded');
    expect(screen.getByText('the backlog never clears')).toBeInTheDocument();
  });
});

describe('RES-03 dock metrics and messages', () => {
  it('RES-03: failed requests are "Not modelled" and dropped counts entryRps.shed only', () => {
    const { result } = runI1();
    render(
      <TooltipProvider>
        <MetricCards result={result} regime="baseline" />
      </TooltipProvider>,
    );
    expect(screen.getByText('Not modelled')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Shed entry RPS. Explain this number' }),
    ).toHaveTextContent('0');
    expect(
      screen.getByRole('button', { name: 'Offered entry RPS. Explain this number' }),
    ).toHaveTextContent('1,000');
    expect(
      screen.getByRole('button', { name: 'End-to-end latency. Explain this number' }),
    ).toHaveTextContent('40.45 ms');
  });

  it('RES-03: the message filter never hides the verdict', async () => {
    const { doc, result } = runI1();
    usePreview.setState({
      ...INITIAL_PREVIEW_STATE,
      status: 'ready',
      result,
      lastValid: result,
      input: { doc },
    });
    render(
      <TooltipProvider>
        <Messages
          regime="baseline"
          verdict={<span>Verdict: Infeasible</span>}
          labelOf={labelOf}
          onSelectNode={() => {}}
          onSelectEdge={() => {}}
        />
      </TooltipProvider>,
    );
    const list = screen.getByRole('list', { name: 'Messages' });
    expect(within(list).getByText('PostgreSQL · 80% cpu · Warning')).toBeInTheDocument();
    expect(
      within(list).getByText(/^Budget fails: \$3,341\/mo against \$1,500\/mo/),
    ).toBeInTheDocument();
    expect(within(list).getByText(/^Latency passes/)).toBeInTheDocument();
    for (const kind of ['Info', 'Bottleneck', 'Error', 'Success']) {
      await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${kind}`) }));
    }
    expect(screen.queryByRole('list', { name: 'Messages' })).not.toBeInTheDocument();
    expect(screen.getByText('Verdict: Infeasible')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Policy checks \(G4 coverage, G5 checklist\) arrive with the knowledge module/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Computed on save, on the server/)).toBeInTheDocument();
  });
});
