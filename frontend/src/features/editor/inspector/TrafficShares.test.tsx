import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles, valid } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { ShareFields, TrafficShares } from './TrafficShares';

// AIA-10 · the traffic assumptions: shown, marked, changed as a percentage, and free to change.

const sample = b4 as unknown as ArchitectureDoc;
const edgeOf = (doc: ArchitectureDoc, target: string) =>
  doc.edges.findIndex((e) => e.source === 'api' && e.target === target);
const PAY = `/edges/${edgeOf(sample, 'pay')}/share/write`;
const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);
const label = (id: string) => sample.nodes.find((n) => n.id === id)!.label;
const nameOf = (to: string) =>
  `Orders and payments, ${label('api')} to ${label(to)}, share of writes`;
const NAME = nameOf('pay');
const payRow = () => within(screen.getByRole('textbox', { name: NAME }).closest('li')!);

beforeEach(() => {
  useEditor.setState({
    doc: structuredClone(sample),
    inputOrigins: { [PAY]: 'assumed' },
    readOnly: false,
    rev: 0,
  });
});
afterEach(cleanup);

describe('AIA-10 traffic assumptions', () => {
  it('a changed share is the user’s own, and cost follows without a model', async () => {
    const result = () => valid(evaluate({ doc: useEditor.getState().doc }, bundles));
    const load = () => result().regimes.baseline.nodes['pay']!.offered.writeRps;
    const cost = () => {
      const { cost: priced } = result();
      if (priced.status !== 'AVAILABLE') throw new Error('not priced');
      return priced.totalMicroUsd;
    };
    const before = { load: load(), cost: cost() };
    renderWithClient(<TrafficShares canEdit />);
    const payments = payRow();
    expect(payments.getByText('Assumed')).toBeInTheDocument();
    const input = payments.getByRole('textbox');
    expect(input).toHaveValue('20');
    await userEvent.clear(input);
    await userEvent.type(input, '100{Enter}');
    const { doc, inputOrigins, rev } = useEditor.getState();
    expect(doc.edges[edgeOf(doc, 'pay')]?.share).toEqual({ write: 1 });
    expect(inputOrigins[PAY]).toBe('user');
    expect(rev).toBe(1);
    expect(payments.getByText('Your value')).toBeInTheDocument();
    expect(load()).toBeCloseTo(before.load * 5);
    // The provider's own bill is not ours, but five times the calls send five times the data. A workflow bills by the step.
    const paid = cost();
    expect(paid).toBeGreaterThan(before.cost);
    const saga = screen.getByRole('textbox', { name: nameOf('saga') });
    await userEvent.clear(saga);
    await userEvent.type(saga, '1{Enter}');
    expect(cost()).toBeLessThan(paid);
  });

  it('a value outside 0 to 100 is refused and changes nothing', async () => {
    renderWithClient(<TrafficShares canEdit />);
    const input = screen.getByRole('textbox', { name: NAME });
    await userEvent.clear(input);
    await userEvent.type(input, '120{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('at most 100');
    expect(useEditor.getState().doc).toEqual(sample);
  });

  it('a draft that is not on the canvas, and a viewer, only read them', () => {
    const { rerender } = renderWithClient(<TrafficShares draft={sample} canEdit />);
    expect(screen.getAllByText('20% of writes')).toHaveLength(2);
    expect(screen.getByText(/once the design is on the canvas/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    rerender(<TrafficShares canEdit={false} />);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a design without shares shows nothing', () => {
    const doc = { ...sample, edges: sample.edges.map((edge) => ({ ...edge, share: undefined })) };
    const { container } = renderWithClient(<TrafficShares draft={doc} canEdit />);
    expect(container).toBeEmptyDOMElement();
  });

  it('a connection from a service has its own field; one behind a load balancer has none', async () => {
    const show = (source: string, target: string) =>
      renderWithClient(
        <CatalogContext.Provider value={catalog}>
          <ShareFields
            edge={sample.edges.find((e) => e.source === source && e.target === target)!}
          />
        </CatalogContext.Provider>,
      );
    show('api', 'db');
    await userEvent.type(screen.getByRole('textbox', { name: 'Share of writes' }), '50{Enter}');
    const { doc } = useEditor.getState();
    expect(doc.edges[edgeOf(doc, 'db')]?.share).toEqual({ write: 0.5 });
    cleanup();
    // What leaves a database is its change feed: writes only, whatever the connection says.
    const feed = {
      id: 'f',
      source: 'db',
      target: 'mailer',
      mode: 'async',
      carries: 'both',
    } as const;
    renderWithClient(
      <CatalogContext.Provider value={catalog}>
        <ShareFields edge={feed} />
      </CatalogContext.Provider>,
    );
    expect(screen.getByRole('textbox', { name: 'Share of writes' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Share of reads' })).toBeNull();
    cleanup();
    show('lb', 'api');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
