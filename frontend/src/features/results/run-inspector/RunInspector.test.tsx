import type { StoredRun, ValidResult } from '@systemcraft/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireSession } from '@/app/RequireSession';
import { keys } from '@/shared/api/queries';
import { createPreviewApi } from '@/workers/previewApi';
import { INITIAL_PREVIEW_STATE } from '@/workers/previewClient';
import { previewBundle, runI1 } from '@/workers/testing';
import { setPreviewConnector, usePreview } from '../preview';
import { routes } from '../routes';
import { useInspectorDeepLink } from './deepLink';
import { DeltaChip } from './ExplainNumber';
import { RunInspector } from './RunInspector';
import { explainPreviewNumber, runLink, useInspector } from './store';

const RUN = 'run_aaaaaaaaaaaaaaaa';
const OTHER = 'run_bbbbbbbbbbbbbbbb';
const PROJECT = 'prj_aaaaaaaaaaaaaaaa';
const RHO = '/regimes/baseline/nodes/db/rho';

function client() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  c.setQueryData(keys.previewBundle, previewBundle);
  return c;
}

const wrap = (ui: ReactNode, c = client()) =>
  render(<QueryClientProvider client={c}>{ui}</QueryClientProvider>);

/** The server side of CONTRACTS §5.6 for stored runs, answered from real engine results. */
function serveRuns(runs: Record<string, StoredRun>, me: { signedIn: boolean }) {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/me') {
        return me.signedIn
          ? json(200, { user: { userId: 'usr_aaaaaaaaaaaaaaaa' } })
          : json(401, { code: 'E_UNAUTHENTICATED', message: 'Sign in' });
      }
      const match = /^\/api\/engine\/runs\/([^/]+)(\/derivations)?$/.exec(url.pathname);
      const run = match ? runs[match[1]!] : undefined;
      if (!run) return json(404, { code: 'E_NOT_FOUND', message: 'No such run' });
      if (!match![2]) return json(200, run);
      const pointer = url.searchParams.get('pointer') ?? '';
      const derivation = run.result.derivations[pointer];
      if (!derivation)
        return json(404, { code: 'E_NOT_FOUND', message: `No derivation at ${pointer}.` });
      return json(200, { pointer, derivation, resolvedInputs: [] });
    }),
  );
}

const stored = (runId: string, change?: Parameters<typeof runI1>[0]): StoredRun => {
  const { doc, result } = runI1(change);
  return { runId, input: { doc }, result, durationMs: 9 };
};

function showPreview(result: ValidResult, doc: StoredRun['input']['doc']) {
  usePreview.setState({
    ...INITIAL_PREVIEW_STATE,
    status: 'ready',
    result,
    input: { doc },
    lastValid: result,
    lastValidInput: { doc },
    inputHash: result.inputHash,
    seq: 1,
  });
}

describe('RES-04 run inspector ("Explain this number")', () => {
  beforeEach(() => setPreviewConnector(() => createPreviewApi()));
  afterEach(() => {
    useInspector.getState().close();
    usePreview.setState(INITIAL_PREVIEW_STATE);
    vi.unstubAllGlobals();
  });

  it('RES-04: PostgreSQL utilisation shows util.primaryReplica, its inputs and the sql.small organiser-chart source', async () => {
    const { doc, result } = runI1();
    showPreview(result, doc);
    wrap(<RunInspector />);
    explainPreviewNumber(RHO);
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    expect(await within(sheet).findByText('util.primaryReplica')).toBeInTheDocument();
    expect(
      within(sheet).getByText('λw ÷ μw + λr,primary ÷ μr = 200 ÷ 500 + 200 ÷ 500 = 0.8'),
    ).toBeInTheDocument();
    const inputs = within(sheet)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(inputs).toEqual(['writeRps200', 'primaryReadRps200', 'muWrite500', 'muRead500']);
    // Hashes, versions and the raw path are internal detail: the dialog no longer shows them.
    expect(within(sheet).queryByText(result.resultHash)).not.toBeInTheDocument();
    expect(within(sheet).queryByText('Live preview · this edit')).not.toBeInTheDocument();
    // The capacity entry behind μ, with its source type and official source.
    expect(within(sheet).getByText(/Chart tier sql\.small: 500 operations\/s/)).toBeInTheDocument();
    expect(within(sheet).getAllByText('Organiser assumption').length).toBeGreaterThan(0);
    // The price behind the instance line.
    expect(within(sheet).getByText('Organiser chart · sql.small')).toBeInTheDocument();
    // The source is a short link; the official page is its target.
    const sources = within(sheet).getAllByRole('link', { name: /source/i });
    expect(
      sources.some((link) =>
        /aws\.amazon\.com\/rds\/postgresql\/pricing/.test(link.getAttribute('href') ?? ''),
      ),
    ).toBe(true);
    expect(within(sheet).getByText('edge.hopLatencyMs')).toBeInTheDocument();
  });

  it('ENG-01: a cost line (pointer …/microUsd) shows dollars beside its micro-USD', async () => {
    const { doc, result } = runI1();
    showPreview(result, doc);
    wrap(<RunInspector />);
    const lines = result.cost.status === 'AVAILABLE' ? result.cost.lines : [];
    const index = lines.findIndex((l) => l.nodeId === 'app');
    const micro = lines[index]!.microUsd;
    explainPreviewNumber(`/cost/lines/${index}/microUsd`);
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    const dollars = `$${(micro / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    expect(
      await within(sheet).findAllByText(`${dollars} (${micro.toLocaleString('en-US')} µUSD)`, {
        exact: false,
      }),
    ).not.toHaveLength(0);
  });

  it('RES-04: an input with its own derivation is clickable, and Back returns', async () => {
    const { doc, result } = runI1();
    showPreview(result, doc);
    wrap(<RunInspector />);
    explainPreviewNumber(RHO);
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    await userEvent.click(
      await within(sheet).findByRole('button', { name: 'writeRps 200: explain this input' }),
    );
    expect(await within(sheet).findByText('route.split')).toBeInTheDocument();
    expect(
      within(sheet).queryByText('/regimes/baseline/nodes/db/offered/writeRps'),
    ).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Back' }));
    expect(await within(sheet).findByText('util.primaryReplica')).toBeInTheDocument();
  });

  it('RES-04: a stored run is explained by the server from the pinned run, never the canvas', async () => {
    serveRuns({ [RUN]: stored(RUN) }, { signedIn: true });
    // The live preview shows another design; the sheet must still explain the stored run.
    const live = runI1((d) => void (d.workload.rps = 3000));
    showPreview(live.result, live.doc);
    wrap(<RunInspector projectId={PROJECT} />);
    useInspector.getState().open({ source: 'run', runId: RUN, pointer: RHO });
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    expect(within(sheet).queryByText(`Run ${RUN}`)).not.toBeInTheDocument();
    expect(
      await within(sheet).findByText('λw ÷ μw + λr,primary ÷ μr = 200 ÷ 500 + 200 ÷ 500 = 0.8'),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: /Copy link/ })).toBeInTheDocument();
  });

  it('RES-04: a delta chip opens both runs side by side', async () => {
    serveRuns(
      {
        [RUN]: stored(RUN),
        [OTHER]: stored(OTHER, (d) => void (d.workload.rps = 1200)),
      },
      { signedIn: true },
    );
    wrap(
      <>
        <DeltaChip display="+0.16" pointer={RHO} runId={RUN} vsRunId={OTHER} label="PostgreSQL ρ" />
        <RunInspector projectId={PROJECT} />
      </>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'PostgreSQL ρ: +0.16. Compare both runs' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    expect(await within(sheet).findByText('This run')).toBeInTheDocument();
    expect(within(sheet).getByText('Compared with')).toBeInTheDocument();
    expect(within(sheet).queryByText(`Run ${OTHER}`)).not.toBeInTheDocument();
    expect(await within(sheet).findByText(/= 240 ÷ 500 \+ 240 ÷ 500 = 0\.96$/)).toBeInTheDocument();
  });

  it('RES-04: the deep link opens the same sheet after login', async () => {
    const me = { signedIn: false };
    serveRuns({ [RUN]: stored(RUN) }, me);
    const c = client();

    function SignIn() {
      const navigate = useNavigate();
      const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
      return (
        <button
          type="button"
          onClick={() => {
            me.signedIn = true;
            c.setQueryData(keys.me, { user: { userId: 'usr_aaaaaaaaaaaaaaaa' } });
            void navigate(from, { replace: true });
          }}
        >
          Sign in
        </button>
      );
    }
    function EditorStandIn() {
      useInspectorDeepLink();
      const location = useLocation();
      return (
        <>
          <output aria-label="Location">{location.pathname + location.search}</output>
          <RunInspector projectId={PROJECT} />
        </>
      );
    }
    const router = createMemoryRouter(
      [
        { path: '/signin', element: <SignIn /> },
        {
          path: '/p/:projectId',
          element: (
            <RequireSession>
              <EditorStandIn />
            </RequireSession>
          ),
        },
        ...routes.map((r) => ({
          path: r.path,
          element: <RequireSession>{r.element}</RequireSession>,
        })),
      ],
      { initialEntries: [runLink(PROJECT, RUN, RHO)] },
    );
    wrap(<RouterProvider router={router} />, c);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const sheet = await screen.findByRole('dialog', { name: 'Explain this number' });
    expect(
      await within(sheet).findByText('λw ÷ μw + λr,primary ÷ μr = 200 ÷ 500 + 200 ÷ 500 = 0.8'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Location')).toHaveTextContent(
      `/p/${PROJECT}?run=${RUN}&pointer=%2Fregimes%2Fbaseline%2Fnodes%2Fdb%2Frho`,
    );

    // Closing the sheet drops the link's parameters, so a reload does not reopen it.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.getByLabelText('Location')).toHaveTextContent(new RegExp(`^/p/${PROJECT}$`));
  });
});
