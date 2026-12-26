import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles, i1, valid } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { Inspector } from './Inspector';

// AIA-11 · copies that run only while the traffic needs them: set by hand, or by a draft.

const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);
const app = () => useEditor.getState().doc.nodes.find((n) => n.id === 'app')!;
const show = (nodeId = 'app', change: (doc: ArchitectureDoc) => void = () => undefined) => {
  const doc = i1();
  doc.workload = {
    ...doc.workload,
    rps: 300,
    peak: { multiplier: 10, durationSec: 3600, perMonth: 4 },
  };
  doc.nodes.find((n) => n.id === 'app')!.config['replicas'] = 8;
  change(doc);
  useEditor.setState({
    doc,
    inputOrigins: {},
    readOnly: false,
    selection: { nodes: [nodeId], edges: [] },
  });
  renderWithClient(
    <CatalogContext.Provider value={catalog}>
      <Inspector />
    </CatalogContext.Provider>,
  );
};
const cost = () => {
  const priced = valid(evaluate({ doc: useEditor.getState().doc }, bundles)).cost;
  if (priced.status !== 'AVAILABLE') throw new Error('not priced');
  return priced.totalMicroUsd;
};
afterEach(cleanup);

describe('AIA-11 the autoscaling setting', () => {
  it('turns on from the copies there are, costs less at once, and is the user’s own value', async () => {
    show();
    const before = cost();
    expect(screen.getByRole('textbox', { name: 'Replicas' })).toHaveValue('8');
    await userEvent.click(screen.getByRole('switch', { name: 'Scale with traffic' }));
    expect(app().policies?.autoscaling).toEqual({ min: 2, max: 8, target: 0.6 });
    expect(cost()).toBeLessThan(before);
    // The fixed count no longer means anything, so it is not offered beside the range.
    expect(screen.queryByRole('textbox', { name: 'Replicas' })).toBeNull();
    const at = useEditor.getState().doc.nodes.findIndex((n) => n.id === 'app');
    expect(useEditor.getState().inputOrigins[`/nodes/${at}/policies/autoscaling`]).toBe('user');
  });

  it('the range and the target can be changed, and the fewest never passes the most', async () => {
    show();
    await userEvent.click(screen.getByRole('switch', { name: 'Scale with traffic' }));
    const type = async (name: string, value: string) => {
      const box = screen.getByRole('textbox', { name });
      await userEvent.clear(box);
      await userEvent.type(box, `${value}{Enter}`);
    };
    await type('Most copies', '20');
    await type('Fewest copies', '3');
    await type('Target load', '70');
    expect(app().policies?.autoscaling).toEqual({ min: 3, max: 20, target: 0.7 });
    await type('Fewest copies', '21');
    expect(screen.getByRole('alert')).toHaveTextContent('Must be at most 20');
    expect(app().policies?.autoscaling?.min).toBe(3);
  });

  it('turning it off keeps enough copies for the peak', async () => {
    show('app', (doc) => {
      const node = doc.nodes.find((n) => n.id === 'app')!;
      node.config['replicas'] = 2;
      node.policies = { ...node.policies, autoscaling: { min: 2, max: 13, target: 0.6 } };
    });
    await userEvent.click(screen.getByRole('switch', { name: 'Scale with traffic' }));
    expect(app().policies?.autoscaling).toBeUndefined();
    expect(app().config['replicas']).toBe(13);
  });

  it('says when it saves nothing, and is offered only where the count is ours', () => {
    show('app', (doc) => void delete doc.workload.peak);
    expect(screen.getByText(/no peak/i)).toBeInTheDocument();
    cleanup();
    show('app', (doc) => void (doc.nodes.find((n) => n.id === 'app')!.standsFor = 'payment'));
    expect(screen.queryByRole('switch', { name: 'Scale with traffic' })).toBeNull();
    cleanup();
    show('db');
    expect(screen.queryByRole('switch', { name: 'Scale with traffic' })).toBeNull();
  });
});
