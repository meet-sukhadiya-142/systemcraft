import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles, valid } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { Inspector } from './Inspector';

// D-47 · "Stands for" says what a component represents. It never changes load. A system someone else runs costs nothing
// itself, and the data sent to it is billed (A§8.9).

const sample = b4 as unknown as ArchitectureDoc;
const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);
const show = (nodeId: string) => {
  useEditor.setState({
    doc: structuredClone(sample),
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
const nodeOf = (id: string) => useEditor.getState().doc.nodes.find((n) => n.id === id)!;
// jsdom has no layout, which the menu asks for when it opens.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(cleanup);

describe('D-47 stands for', () => {
  it('is set on the component: the load stays, and an outside system is no longer ours to pay', async () => {
    show('api');
    const field = screen.getByRole('combobox', { name: 'Stands for' });
    expect(field).toHaveTextContent('Itself');
    await userEvent.click(field);
    await userEvent.click(await screen.findByRole('option', { name: 'Payment provider' }));
    expect(nodeOf('api').standsFor).toBe('payment');
    const before = valid(evaluate({ doc: sample }, bundles));
    const after = valid(evaluate({ doc: useEditor.getState().doc }, bundles));
    expect(after.regimes).toEqual(before.regimes);
    const own = ({ cost }: typeof after) =>
      cost.status === 'AVAILABLE' ? cost.lines.filter((l) => /^compute\./.test(l.item)) : [];
    expect(own(before).some((l) => l.nodeId === 'api')).toBe(true);
    expect(own(after).some((l) => l.nodeId === 'api')).toBe(false);
    expect(after.inputHash).not.toBe(before.inputHash);
  });

  it('a provider cannot be scaled or swapped, and most components have no such setting', () => {
    show('pay');
    expect(screen.getByRole('combobox', { name: 'Stands for' })).toHaveTextContent(
      'Payment provider',
    );
    expect(screen.queryByRole('button', { name: /Scale…|Swap…/ })).toBeNull();
    cleanup();
    show('db');
    expect(screen.queryByRole('combobox', { name: 'Stands for' })).toBeNull();
    expect(screen.getByRole('button', { name: /Scale…/ })).toBeInTheDocument();
  });
});
