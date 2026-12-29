import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { Inspector } from './Inspector';

// ENG-04 (bug bash): the engine prices on-demand with the free tier off (D-18) and the snapshot holds no
// allowances, so the project settings offer no switch that would change nothing; they say so instead.

const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);
afterEach(cleanup);

describe('ENG-04 AWS Free Tier', () => {
  it('ENG-04: project settings show the free tier as not modelled, with no switch', () => {
    useEditor.setState({
      doc: structuredClone(i1 as unknown as ArchitectureDoc),
      inputOrigins: {},
      readOnly: false,
      selection: { nodes: [], edges: [] },
    });
    renderWithClient(
      <CatalogContext.Provider value={catalog}>
        <Inspector />
      </CatalogContext.Provider>,
    );
    expect(screen.queryByRole('switch', { name: 'AWS Free Tier' })).not.toBeInTheDocument();
    expect(screen.getByText(/Free-tier allowances are not modelled yet/)).toBeInTheDocument();
  });
});
