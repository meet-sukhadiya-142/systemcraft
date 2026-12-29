import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { Inspector } from './Inspector';

const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);

/** Shows the I1 PostgreSQL database in the inspector. */
const showDatabase = () => {
  const doc = structuredClone(i1) as unknown as ArchitectureDoc;
  useEditor.setState({
    doc,
    inputOrigins: {},
    readOnly: false,
    selection: { nodes: ['db'], edges: [] },
  });
  renderWithClient(
    <CatalogContext.Provider value={catalog}>
      <Inspector />
    </CatalogContext.Provider>,
  );
};
const db = () => useEditor.getState().doc.nodes.find((n) => n.id === 'db')!;
afterEach(cleanup);

describe('EDT-04: free-text settings', () => {
  it('the tenant key is a text box, not "Unsupported setting"', () => {
    showDatabase();
    expect(screen.queryByText('Unsupported setting')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Tenant key' })).toBeDefined();
  });

  it('commits the cleaned text on Enter, and an empty box removes the setting', async () => {
    showDatabase();
    const input = screen.getByRole('textbox', { name: 'Tenant key' });
    await userEvent.type(input, '  tenant_id {Enter}');
    expect(db().config['tenantKey']).toBe('tenant_id');
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    expect('tenantKey' in db().config).toBe(false);
  });

  it('refuses more than 60 characters with an inline error', async () => {
    showDatabase();
    const input = screen.getByRole('textbox', { name: 'Tenant key' });
    await userEvent.type(input, `${'k'.repeat(61)}{Enter}`);
    expect('tenantKey' in db().config).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('At most 60 characters');
  });
});
