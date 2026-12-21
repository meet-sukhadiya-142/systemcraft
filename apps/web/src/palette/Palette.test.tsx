import type { CatalogResponse, CatalogVariant } from '@systemcraft/domain';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixtures, mockFetch, signedInRoutes } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { emptyDoc, loadDoc, state } from '../../test/store';
import { PALETTE_DRAG_TYPE } from '../canvas/dnd';
import { setAutosaveEnabled } from '../store/sync';
import { Palette } from './Palette';

// E2-D1-04: the catalog-driven palette from GET /api/catalog (fixtures/api/catalog.json).

function variant(id: string): CatalogVariant {
  const found = fixtures.catalog.variants.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

/** The sample catalog plus a delivered P1 entry, an incomplete P0 entry and one priced row. */
function catalogWithExtras(): CatalogResponse {
  const postgres: CatalogVariant = { ...variant('rdbms.postgres') };
  const dynamo: CatalogVariant = { ...variant('nosql.dynamodb') };
  delete postgres.fixture;
  delete dynamo.fixture;
  return {
    ...fixtures.catalog,
    variants: [
      ...fixtures.catalog.variants,
      {
        ...postgres,
        id: 'rdbms.aurora',
        label: 'Aurora PostgreSQL',
        priority: 'P1',
        selectable: true,
      },
      {
        ...dynamo,
        id: 'nosql.keyspaces',
        label: 'Amazon Keyspaces',
        priority: 'P0',
        selectable: false,
      },
    ],
    palettePrices: fixtures.catalog.palettePrices.map((row) =>
      row.variant === 'compute.fargate'
        ? {
            variant: row.variant,
            tier: row.tier,
            basis: row.basis,
            monthlyMicroUsd: 94_900_000,
            sources: [
              {
                priceId: 'chart.compute.medium',
                origin: 'organiser_chart',
                chartId: 'compute.medium',
                sourceUrl: 'https://aws.amazon.com/fargate/pricing/',
                retrievedAt: '2026-12-18',
              },
            ],
          }
        : row,
    ),
  };
}

beforeEach(() => {
  setAutosaveEnabled(false);
  loadDoc(emptyDoc());
});

afterEach(() => setAutosaveEnabled(true));

function renderPalette(catalog: CatalogResponse = fixtures.catalog) {
  mockFetch({ ...signedInRoutes(), 'GET /api/catalog': { body: catalog } });
  return renderWithProviders(<Palette />);
}

describe('Palette', () => {
  it('lists families in catalog order; P0 fixture entries are draggable and labelled as fixture data', async () => {
    renderPalette();
    await screen.findByTestId('palette-item-apiGateway.http');
    const families = [...document.querySelectorAll('[data-testid^="palette-family-"]')].map(
      (element) => element.getAttribute('data-testid')?.replace('palette-family-', ''),
    );
    const expected = [...fixtures.catalog.families]
      .sort((a, b) => a.order - b.order)
      .map((family) => family.id);
    expect(families).toEqual(expected);
    for (const required of [
      'apiGateway.http',
      'loadBalancer.alb',
      'compute.fargate',
      'rdbms.postgres',
    ]) {
      const item = screen.getByTestId(`palette-item-${required}`);
      expect(item.getAttribute('draggable')).toBe('true');
      expect(within(item).getByText('Fixture data')).toBeTruthy();
    }
    expect(screen.getByRole('region', { name: 'Networking' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'More (catalog only)' })).toBeNull();
  });

  it('filters by label, family and variant ID', async () => {
    renderPalette();
    const filter = await screen.findByLabelText('Filter components');
    const visible = () =>
      [...document.querySelectorAll('[data-testid^="palette-item-"]')].map((element) =>
        element.getAttribute('data-testid')?.replace('palette-item-', ''),
      );
    fireEvent.change(filter, { target: { value: 'Fargate' } });
    expect(visible()).toEqual(['compute.fargate', 'worker.fargate']);
    fireEvent.change(filter, { target: { value: 'relational' } });
    expect(visible()).toEqual(['rdbms.postgres']);
    fireEvent.change(filter, { target: { value: 'queue.sqs' } });
    expect(visible()).toEqual(['queue.sqs']);
  });

  it('puts P1/P2 and incomplete entries under "More (catalog only)" with their priority, not draggable', async () => {
    renderPalette(catalogWithExtras());
    const more = await screen.findByRole('region', { name: 'More (catalog only)' });
    fireEvent.click(within(more).getByRole('button', { name: /More \(catalog only\) · 2/ }));
    for (const [id, priority] of [
      ['rdbms.aurora', 'P1'],
      ['nosql.keyspaces', 'P0'],
    ] as const) {
      const item = within(more).getByTestId(`palette-item-${id}`);
      expect(item.getAttribute('draggable')).toBe('false');
      expect(within(item).getByText(priority)).toBeTruthy();
      expect(item.getAttribute('role')).toBeNull();
    }
  });

  it('shows prices from palettePrices: priced, unavailable with the missing ID, or usage-priced', async () => {
    renderPalette(catalogWithExtras());
    const app = await screen.findByTestId('palette-item-compute.fargate');
    const price = within(app).getByRole('button', { name: '$94.90/mo, show price sources' });
    fireEvent.click(price);
    const sources = await screen.findByRole('list', { name: 'Price sources' });
    expect(sources.textContent).toContain('Organiser chart · compute.medium');
    expect(within(sources).getByRole('link').getAttribute('href')).toBe(
      'https://aws.amazon.com/fargate/pricing/',
    );

    const db = screen.getByTestId('palette-item-rdbms.postgres');
    expect(db.textContent).toContain('price unavailable · chart.sql.small');
    expect(db.textContent).not.toContain('$0');
    const gw = screen.getByTestId('palette-item-apiGateway.http');
    expect(gw.textContent).toContain('usage-priced');
    expect(gw.textContent).not.toContain('price unavailable');
  });

  it('drags a variant ID, and Enter places a node with the defaults and default tier', async () => {
    renderPalette();
    const item = await screen.findByTestId('palette-item-rdbms.postgres');
    const data = new Map<string, string>();
    fireEvent.dragStart(item, {
      dataTransfer: {
        setData: (type: string, value: string) => data.set(type, value),
        effectAllowed: '',
      },
    });
    expect(data.get(PALETTE_DRAG_TYPE)).toBe('rdbms.postgres');

    fireEvent.keyDown(item, { key: 'Enter' });
    const db = state().doc.nodesById.db;
    expect(db).toMatchObject({
      variant: 'rdbms.postgres',
      tier: variant('rdbms.postgres').defaultTier,
      config: variant('rdbms.postgres').defaults,
    });
  });

  it('⌘K searches the catalog and Enter places the highlighted component', async () => {
    renderPalette();
    await screen.findByTestId('palette-item-queue.sqs');
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const search = await screen.findByLabelText('Search components');
    fireEvent.change(search, { target: { value: 'sqs' } });
    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('queue.sqs'),
    ]);
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(state().doc.nodeOrder).toEqual(['queue']));
  });
});
