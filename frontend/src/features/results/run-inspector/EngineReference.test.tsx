import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { ReferenceResponse } from '@/shared/api/queries';
import { previewBundle } from '@/workers/testing';
import { EngineReference } from './EngineReference';

const { catalog, assumptions, pricing } = previewBundle.bundles;

// GET /api/reference, built from the committed bundle (registries and assumptions) and a few formulas.
const reference: ReferenceResponse = {
  formulas: [
    {
      formulaId: 'util.primaryReplica',
      title: 'Primary utilisation',
      expression: 'λw/μw + λr/μr',
      section: 'A§8.7',
    },
    {
      formulaId: 'latency.erlangC',
      title: 'Queueing wait (M/M/c)',
      expression: 'Wq = C·S / (c(1 − ρ))',
      section: 'A§8.8',
    },
    {
      formulaId: 'cost.line',
      title: 'Cost line',
      expression: 'quantity × unit price',
      section: 'A§8.9',
    },
  ],
  assumptions: assumptions.entries,
  capacity: catalog.capacity,
  latency: catalog.latency,
  pricing: {
    snapshotId: pricing.snapshotId,
    retrievedAt: pricing.retrievedAt,
    entries: pricing.prices.length,
  },
};

function Page({ initial = '' }: { initial?: string }) {
  const [query, setQuery] = useState(initial);
  return <EngineReference data={reference} query={query} onQuery={setQuery} />;
}

const bodyRows = (name: string) =>
  within(screen.getByRole('table', { name })).getAllByRole('row').slice(1);

describe('RES-06 engine reference', () => {
  it('RES-06: every formula, registry entry and assumption appears, with its source', () => {
    render(<Page />);
    expect(bodyRows('Formulas')).toHaveLength(reference.formulas.length);
    expect(bodyRows('Capacity registry')).toHaveLength(catalog.capacity.length);
    expect(bodyRows('Latency registry')).toHaveLength(catalog.latency.length);
    expect(bodyRows('Assumptions register')).toHaveLength(assumptions.entries.length);
    const sqlSmall = bodyRows('Capacity registry').find(
      (row) => row.textContent?.includes('rdbms.postgres') && row.textContent.includes('sql.small'),
    )!;
    expect(sqlSmall).toHaveTextContent('Organiser assumption');
    expect(within(sqlSmall).getByRole('link')).toHaveAttribute(
      'href',
      'https://meet-sukhadiya-142.github.io/systemcraft/pricing.html#chart',
    );
    expect(screen.getByText(/price entries/)).toHaveTextContent(
      `Pricing snapshot org-chart-2026-12-18, retrieved 2026-12-18, ${pricing.prices.length} price entries.`,
    );
  });

  it('RES-06: one sortable table sorts by any column, both ways', async () => {
    render(<Page />);
    const ids = () => bodyRows('Formulas').map((row) => row.firstChild?.textContent);
    expect(ids()).toEqual(['cost.line', 'latency.erlangC', 'util.primaryReplica']);
    const formulas = screen.getByRole('table', { name: 'Formulas' });
    await userEvent.click(within(formulas).getByRole('button', { name: /Section/ }));
    expect(ids()).toEqual(['util.primaryReplica', 'latency.erlangC', 'cost.line']);
    expect(within(formulas).getByRole('columnheader', { name: /Section/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await userEvent.click(within(formulas).getByRole('button', { name: /Section/ }));
    expect(ids()).toEqual(['cost.line', 'latency.erlangC', 'util.primaryReplica']);
    expect(within(formulas).getByRole('columnheader', { name: /Section/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('RES-06: the filter narrows every table, as the inspector links with ?q=', async () => {
    render(<Page initial="util.primaryReplica" />);
    expect(bodyRows('Formulas').map((row) => row.firstChild?.textContent)).toEqual([
      'util.primaryReplica',
    ]);
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Filter the reference' }));
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Filter the reference' }),
      'sql.small',
    );
    expect(bodyRows('Formulas')[0]).toHaveTextContent('No rows match.');
    expect(
      bodyRows('Capacity registry').every((row) => row.textContent?.includes('sql.small')),
    ).toBe(true);
  });
});
