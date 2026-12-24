import type { ScenarioSet, SurgeSpec } from '@systemcraft/domain';
import surgeJson from '@systemcraft/domain/fixtures/api/scenario-set.surge-3x.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePreview } from '@/features/results';
import { api } from '@/shared/api/client';
import { bundles, i1, runI1, valid } from '@/workers/testing';
import { BottleneckBanner } from './BottleneckBanner';
import { busiestNodes } from './busiest';
import { basisAt, loadLabel } from './load';
import { ScenarioBar } from './ScenarioBar';
import { type EditorPort, resetScenarios, useScenarios } from './store';
import { SurgeSummary } from './SurgeSummary';

vi.mock('@/shared/api/client', () => ({ api: vi.fn() }));

const set = surgeJson as unknown as ScenarioSet;
const labelOf = (id: string) => i1().nodes.find((n) => n.id === id)?.label ?? id;
const editor = (over: Partial<EditorPort> = {}): EditorPort => ({
  projectId: 'prj_a',
  canStore: true,
  save: () => Promise.resolve(set.versionId),
  apply: () => Promise.resolve(),
  ...over,
});
const at = (scenario: SurgeSpec) => valid(evaluate({ doc: i1(), scenario }, bundles));

function show(port = editor(), currentVersionId: string | null = set.versionId) {
  const node = { labelOf, onFocusNode: vi.fn() };
  render(
    <>
      <ScenarioBar editor={port} />
      <SurgeSummary editor={port} currentVersionId={currentVersionId} {...node} />
    </>,
  );
  return node;
}
const summary = () => screen.getByRole('region', { name: 'Surge summary' });

beforeEach(() => {
  resetScenarios();
  vi.mocked(api).mockReset().mockResolvedValue(set);
});
afterEach(cleanup);

describe('SCN-03 scenario bar', () => {
  it('3× changes the preview at once and asks the server from the saved version', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('radio', { name: '3×' }));
    expect(usePreview.getState().surge).toEqual({
      kind: 'surge',
      multiplier: 3,
      mode: 'sustained',
    });
    expect(api).toHaveBeenCalledExactlyOnceWith('POST', '/api/scenarios/surge', {
      projectId: 'prj_a',
      basis: { versionId: set.versionId },
      multiplier: 3,
      mode: 'sustained',
    });
    const shown = within(summary());
    expect(shown.getByRole('button', { name: /50%.*150%/ })).toBeVisible();
    expect(shown.getByRole('button', { name: /80%.*240%/ })).toBeVisible();
    expect(summary()).toHaveTextContent('$8,931.36');
    expect(summary()).toHaveTextContent('+$5,590.02');
    expect(summary()).toHaveTextContent('Found');
    expect(summary()).toHaveTextContent('budget still exceeded');
  });

  it('1× sends nothing and removes the summary', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('radio', { name: '3×' }));
    await user.click(screen.getByRole('radio', { name: '1×' }));
    expect(api).toHaveBeenCalledTimes(1);
    expect(usePreview.getState().surge).toBeNull();
    expect(screen.queryByRole('region', { name: 'Surge summary' })).toBeNull();
  });

  it('a custom burst sends its length; an out-of-range multiplier is refused', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('radio', { name: 'Burst' }));
    expect(api).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Custom traffic' }));
    const times = screen.getByLabelText('Times the saved traffic');
    await user.clear(times);
    await user.type(times, '21');
    expect(screen.getByRole('button', { name: 'Show this load' })).toBeDisabled();
    await user.clear(times);
    await user.type(times, '2.5');
    await user.type(screen.getByLabelText('Burst length in minutes'), '10');
    await user.click(screen.getByRole('button', { name: 'Show this load' }));
    expect(vi.mocked(api).mock.calls[0]?.[2]).toMatchObject({
      multiplier: 2.5,
      mode: 'burst',
      durationSec: 600,
    });
  });

  it('a slow reply for an earlier load never replaces the newer one', async () => {
    const user = userEvent.setup();
    let answerFirst: (value: ScenarioSet) => void = () => {};
    const second = { ...set, scenarioSetId: 'scn_second' } as ScenarioSet;
    vi.mocked(api)
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce(second);
    show();
    await user.click(screen.getByRole('radio', { name: '3×' }));
    await user.click(screen.getByRole('radio', { name: '5×' }));
    answerFirst(set);
    await Promise.resolve();
    expect(useScenarios.getState().surge.set).toBe(second);
  });

  it('a viewer sees the load without storing a set', async () => {
    const user = userEvent.setup();
    show(editor({ canStore: false }));
    await user.click(screen.getByRole('radio', { name: '3×' }));
    expect(usePreview.getState().surge?.multiplier).toBe(3);
    expect(api).not.toHaveBeenCalled();
    expect(summary()).toHaveTextContent('needs edit access');
  });

  it('results from before an edit are labelled, and failures can be retried', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(set.versionId);
    show(editor({ save }), null);
    await user.click(screen.getByRole('radio', { name: '3×' }));
    expect(screen.getByRole('alert')).toHaveTextContent('could not be saved');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('button', { name: 'Recompute' })).toBeVisible();
  });

  it('labels a load and builds its basis; 1× carries no surge', () => {
    const burst = { multiplier: 3, mode: 'burst', durationSec: 900 } as const;
    expect(loadLabel(burst)).toBe('3× burst for 15 min');
    expect(basisAt('ver_a', burst).surge).toEqual(burst);
    expect(basisAt('ver_a', { multiplier: 1, mode: 'burst' })).toEqual({ versionId: 'ver_a' });
  });
});

describe('SCN-03 bottleneck banner', () => {
  it('shows the three busiest components and where I1 breaks', async () => {
    const onFocusNode = vi.fn();
    render(
      <BottleneckBanner
        result={runI1().result}
        regime="baseline"
        labelOf={labelOf}
        onFocusNode={onFocusNode}
      />,
    );
    const banner = screen.getByRole('group', { name: 'Bottlenecks' });
    expect(within(banner).getAllByRole('listitem')).toHaveLength(3);
    expect(within(banner).getAllByRole('listitem')[0]).toHaveTextContent('80%');
    expect(banner).toHaveTextContent('1,187.5 RPS');
    expect(banner).toHaveTextContent('1,250 RPS');
    await userEvent.click(within(banner).getAllByRole('button', { name: labelOf('db') })[0]!);
    expect(onFocusNode).toHaveBeenCalledWith('db');
  });

  it('ranks by the displayed regime', () => {
    const surged = at({ kind: 'surge', multiplier: 3, mode: 'burst' });
    expect(busiestNodes(surged, 'surge')[0]).toMatchObject({ nodeId: 'db', rho: 2.4 });
    expect(busiestNodes(surged, 'baseline')[0]).toMatchObject({ nodeId: 'db', rho: 0.8 });
  });
});
