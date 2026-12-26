import type {
  ArchitectureDoc,
  ConfirmedRequirement,
  ScenarioOption,
  ScenarioSet,
} from '@systemcraft/domain';
import nosqlJson from '@systemcraft/domain/fixtures/api/scenario-set.compare-nosql.json' with { type: 'json' };
import policyJson from '@systemcraft/domain/fixtures/api/scenario-set.compare-policy.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { patchedDoc } from '@systemcraft/scenarios';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInspector, usePreview } from '@/features/results';
import { api } from '@/shared/api/client';
import { bundles, i1, node, previewBundle, runI1 } from '@/workers/testing';
import { BottleneckBanner } from './BottleneckBanner';
import { CompareButton } from './CompareButton';
import { OptionsDialog } from './OptionsDialog';
import { openCompare, openScaling, openSwap, resetOptions, useOptions } from './options';
import { ScenarioBar } from './ScenarioBar';
import { type EditorPort, resetScenarios, useScenarios } from './store';

vi.mock('@/shared/api/client', () => ({ api: vi.fn() }));

const nosql = nosqlJson as unknown as ScenarioSet;
const policy = policyJson as unknown as ScenarioSet;
const HEAD = nosql.versionId;

/** What each POST answers; reads are served from the real engine. */
let answer: (path: string, body: { basis?: unknown }) => ScenarioSet = () => nosql;

function runOf(set: ScenarioSet, runId: string) {
  const option = set.options.find((o) => o.runId === runId)!;
  const doc = patchedDoc(set.basis.input.doc, option.patch, bundles)!;
  const { scenario } = set.basis.input;
  const input = { doc, ...(scenario ? { scenario } : {}) };
  return { runId, input, result: evaluate(input, bundles), durationMs: 1 };
}

const posts = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([method]) => method === 'POST')
    .map(([, path, body]) => ({ path, body }));

const editorPort = (over: Partial<EditorPort> = {}): EditorPort => ({
  projectId: 'prj_a',
  canStore: true,
  save: () => Promise.resolve(HEAD),
  apply: vi.fn(() => Promise.resolve()),
  ...over,
});

function show({
  editor = editorPort(),
  doc = i1(),
  requirement = null as ConfirmedRequirement | null,
  savedHead = HEAD as string | null,
} = {}) {
  const labelOf = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ScenarioBar editor={editor} />
      <CompareButton />
      <OptionsDialog {...{ doc, requirement, savedHead, labelOf, editor }} />
    </QueryClientProvider>,
  );
  return editor;
}
const cells = (row: string) =>
  within(screen.getByRole('row', { name: new RegExp(`^${row}`) }))
    .getAllByRole('cell')
    .map((c) => c.textContent);
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

beforeEach(() => {
  resetScenarios();
  resetOptions();
  answer = () => nosql;
  let shown = nosql;
  vi.mocked(api)
    .mockReset()
    .mockImplementation((method, path, body) => {
      if (method === 'POST') return Promise.resolve((shown = answer(path, body as never)) as never);
      const runId = /^\/api\/engine\/runs\/(\w+)$/.exec(path)?.[1];
      if (runId) return Promise.resolve(runOf(shown, runId) as never);
      if (path.includes('/versions?'))
        return Promise.resolve({ versions: [], next: null } as never);
      if (path.startsWith('/api/versions/')) return Promise.resolve({ doc: i1() } as never);
      return Promise.resolve(previewBundle as never);
    });
});
afterEach(cleanup);

const pickTwo = () =>
  useOptions.setState({
    picked: ['A', 'B'].map((optionId) => ({
      ref: { kind: 'scenario_option', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', optionId },
      label: optionId,
    })),
  });

describe('SCN-10 compare view', () => {
  it('S-NOSQL: four infeasible options, no badge, and a next step linked to its stored effect', async () => {
    pickTwo();
    openCompare();
    show();
    await waitFor(() => expect(cells('Average latency')).toContain('unstable'));
    expect(headers()).toHaveLength(4);
    expect(cells('Verdict').every((text) => text?.startsWith('Infeasible'))).toBe(true);
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(cells('Monthly cost')[2]).toContain('$9,941.01/mo');
    const result = within(screen.getByRole('region', { name: 'Comparison result' }));
    expect(result.getByText(/replace API Gateway with an Application Load Balancer/)).toBeVisible();
    await userEvent.click(result.getByRole('button', { name: /−\$7,125\.60\. Compare both runs/ }));
    expect(useInspector.getState().target).toMatchObject({
      runId: 'run_eeeeeeeeeeeeeeee',
      vsRunId: 'run_cccccccccccccccc',
      pointer: '/cost/totalMicroUsd',
    });
  });

  it('a difference without two numbers reads n/a, never a figure', async () => {
    pickTwo();
    openCompare();
    show();
    expect(await screen.findAllByText(/Δ n\/a/)).not.toHaveLength(0);
  });

  it('recommends the option that meets the requirements over the cheaper one', async () => {
    answer = () => policy;
    pickTwo();
    openCompare();
    show();
    await waitFor(() => expect(headers()).toEqual(['As built', 'Multi-AZ Recommended']));
    expect(cells('Verdict')[0]).toContain('Misses your requirements: high availability');
    expect(cells('Monthly cost')[1]).toContain('+$59.45');
  });

  it('says so when requirements block every option, and names no closest one', async () => {
    const blocked = (o: ScenarioOption): ScenarioOption => ({
      ...o,
      runId: null,
      verdict: null,
      totalMicroUsd: null,
      systemMaxRps: null,
      e2eMs: null,
      patch: null,
      blocked: {
        ruleId: 'TR-18',
        message: 'Synchronous confirmation required',
        factIds: [],
        attempted: { kind: 'swap', edgeId: 'app__db', target: 'queueWorker' },
        requirementRev: 1,
        stale: true,
      },
    });
    answer = () => ({
      ...policy,
      options: policy.options.map(blocked),
      comparison: {
        ...policy.comparison,
        outcome: 'all_blocked',
        ranking: null,
        recommendation: null,
        deltas: [],
      },
    });
    pickTwo();
    openCompare();
    show();
    expect(
      await screen.findByText(/Every option breaks one of this project’s requirements/),
    ).toBeVisible();
    expect(screen.queryByText(/closest/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull();
    await userEvent.click(screen.getAllByRole('button', { name: /^Re-run this swap/ })[0]!);
    expect(posts().at(-1)).toMatchObject({
      path: '/api/scenarios/swap',
      body: { target: { edgeId: 'app__db', target: 'queueWorker' } },
    });
  });

  it('names your own design, says which option repeats it, and never offers to apply it', async () => {
    const [vertical, horizontal] = nosql.options as [ScenarioOption, ScenarioOption];
    const { inputHash, runId } = vertical;
    answer = () => ({
      ...nosql,
      options: [
        { ...vertical, kind: 'saved_version', label: 'Saved at some time', patch: null },
        { ...vertical, optionId: 'B', kind: 'hybrid', label: 'Hybrid: sql.medium' },
        { ...horizontal, optionId: 'C' },
      ],
      comparison: { ...nosql.comparison, deltas: [] },
    });
    expect([inputHash, runId]).not.toContain(null);
    openScaling('db');
    show();
    await waitFor(() =>
      expect(headers()).toEqual([
        'As built',
        'Hybrid: sql.mediumSame design as As built',
        'Horizontal: sql.small + 1 read replica',
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Apply Hybrid: sql.medium' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Apply Horizontal/ })).toBeVisible();
    // The two columns read one run, asked for once.
    expect(
      vi.mocked(api).mock.calls.filter(([, path]) => path === `/api/engine/runs/${runId}`),
    ).toHaveLength(1);
  });

  it('the current design joins the chosen options, and a removed one is computed out', async () => {
    pickTwo();
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Compare (2)' }));
    expect(posts()[0]?.body).toMatchObject({
      target: { versionId: HEAD },
      options: [{ kind: 'version', versionId: HEAD }, { optionId: 'A' }, { optionId: 'B' }],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Remove A' }));
    expect(posts()).toHaveLength(2);
    expect(posts()[1]?.body).toMatchObject({ options: [{ kind: 'version' }, { optionId: 'B' }] });
  });
});

describe('SCN-11 scale and swap', () => {
  it('1× → 3× → scale → swap → 1×: requests carry the load on screen, and 1× carries none', async () => {
    const user = userEvent.setup();
    show();
    const at1 = usePreview.getState().surge;
    await user.click(screen.getByRole('radio', { name: '3×' }));
    openScaling('db');
    await screen.findByRole('table');
    openSwap({ nodeId: 'gw' }, { nodeId: 'gw', target: 'loadBalancer.alb' });
    await waitFor(() => expect(posts()).toHaveLength(3));
    openSwap({ nodeId: 'gw' });
    resetOptions();
    await user.click(await screen.findByRole('radio', { name: '1×' }));
    expect(usePreview.getState().surge).toBe(at1);
    openScaling('db');
    await waitFor(() => expect(posts()).toHaveLength(4));

    const surge = { multiplier: 3, mode: 'sustained' };
    const [, scale, swap, back] = posts();
    expect(scale).toEqual({
      path: '/api/scenarios/scaling',
      body: { projectId: 'prj_a', basis: { versionId: HEAD, surge }, nodeId: 'db' },
    });
    expect(swap).toEqual({
      path: '/api/scenarios/swap',
      body: {
        projectId: 'prj_a',
        basis: { versionId: HEAD, surge },
        target: { nodeId: 'gw', target: 'loadBalancer.alb' },
      },
    });
    expect(back?.body).toEqual({ projectId: 'prj_a', basis: { versionId: HEAD }, nodeId: 'db' });
  });

  it('B4/B6: a gateway with usage plans keeps its swap visible, blocked and with the rule', async () => {
    const doc = i1();
    node(doc, 'gw').variant = 'apiGateway.rest';
    node(doc, 'gw').config['usagePlans'] = true;
    openSwap({ nodeId: 'gw' });
    show({ doc });
    const choice = await screen.findByRole('button', { name: /Application Load Balancer/ });
    expect(choice).toBeDisabled();
    expect(choice).toHaveTextContent(/Blocked: .*usage plans/);
    expect(posts()).toHaveLength(0);
  });

  it('a compute service can also move its writes behind a queue', async () => {
    openSwap({ nodeId: 'app' });
    show();
    const menu = await screen.findByRole('list', { name: 'Possible swaps' });
    expect(within(menu).getAllByRole('button')).toHaveLength(2);
    await userEvent.click(within(menu).getByRole('button', { name: /^Queue and worker/ }));
    expect(posts()[0]?.body).toMatchObject({
      target: { edgeId: 'app__db', target: 'queueWorker' },
    });
  });

  it('applies the rebuilt design and closes', async () => {
    useScenarios.setState({ load: { multiplier: 3, mode: 'sustained' } });
    openScaling('db');
    const editor = show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Apply Vertical: sql.medium' }),
    );
    const applied = vi.mocked(editor.apply).mock.calls[0]?.[0] as ArchitectureDoc;
    expect(node(applied, 'db').tier).toBe('sql.medium');
    expect(applied.workload.rps).toBe(1000);
    expect(useOptions.getState().subject).toBeNull();
  });

  it('refuses to apply at another load or on another version', async () => {
    openScaling('db');
    const editor = show();
    expect(await screen.findByText(/Computed at 3× sustained on an earlier/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Apply Vertical: sql.medium' })).toBeDisabled();
    cleanup();

    useScenarios.setState({ load: { multiplier: 3, mode: 'sustained' } });
    openScaling('db');
    const save = vi.fn().mockResolvedValueOnce(HEAD).mockResolvedValue('ver_newer');
    const moved = show({ editor: editorPort({ save }) });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Apply Vertical: sql.medium' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Recompute the options first');
    expect(editor.apply).not.toHaveBeenCalled();
    expect(moved.apply).not.toHaveBeenCalled();
  });

  it('a busy component offers its changes to editors only', async () => {
    const { doc, result } = runI1();
    const banner = { result, regime: 'baseline', labelOf: String, onFocusNode: vi.fn() } as const;
    const { rerender } = render(<BottleneckBanner {...banner} />);
    expect(screen.queryByRole('button', { name: /^Fix/ })).toBeNull();
    rerender(<BottleneckBanner {...banner} nodeToFix={(id) => node(doc, id)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fix PostgreSQL' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Scale…' }));
    expect(useOptions.getState().subject).toEqual({ kind: 'scaling', nodeId: 'db' });
  });
});
