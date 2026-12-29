import type { ArchitectureDoc, CatalogResponse } from '@systemcraft/domain';
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithClient } from '@/shared/testing';
import { bundles } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { CatalogContext } from '../model/context';
import { useEditor } from '../model/store';
import { Inspector } from './Inspector';

// A§8.9 · a connection's own sizes: the data of each call, and the items a worker collects into one file.

// The booking sample with one more store: files its service writes.
const sample = structuredClone(b4) as unknown as ArchitectureDoc;
sample.nodes.push({
  id: 'files',
  type: 'objectStorage',
  variant: 'objectStorage.s3',
  label: 'Files',
  config: {},
});
sample.edges.push({
  id: 'api__files',
  source: 'api',
  target: 'files',
  mode: 'sync',
  carries: 'writes',
});
const catalog = indexCatalog({
  ...bundles.catalog,
  palettePrices: [],
} as unknown as CatalogResponse);
const intoFiles = sample.edges.length - 1;
const show = (index: number) => {
  const doc = structuredClone(sample);
  useEditor.setState({
    doc,
    inputOrigins: { [`/edges/${intoFiles}/itemsPerFile`]: 'assumed' },
    readOnly: false,
    selection: { nodes: [], edges: [doc.edges[index]!.id] },
  });
  renderWithClient(
    <CatalogContext.Provider value={catalog}>
      <Inspector />
    </CatalogContext.Provider>,
  );
};
afterEach(cleanup);

describe('the sizes of a connection', () => {
  it('items per file is offered into object storage, and an edit makes it the user’s own', async () => {
    show(intoFiles);
    const input = screen.getByRole('textbox', { name: 'Items per file' });
    await userEvent.type(input, '500{Enter}');
    const { doc, inputOrigins } = useEditor.getState();
    expect(doc.edges[intoFiles]?.itemsPerFile).toBe(500);
    expect(inputOrigins[`/edges/${intoFiles}/itemsPerFile`]).toBe('user');
  });

  it('elsewhere there is only the data of each call', async () => {
    const other = sample.edges.findIndex(
      (e) => sample.nodes.find((n) => n.id === e.target)?.type !== 'objectStorage',
    );
    show(other);
    expect(screen.queryByRole('textbox', { name: 'Items per file' })).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Data per call' }), '10{Enter}');
    expect(useEditor.getState().doc.edges[other]?.payloadKB).toBe(10);
  });
});

describe('EDT-03: clearing an override goes back to the default', () => {
  it.each([
    ['Data per call', 'payloadKB', '5'],
    ['Calls per request', 'callsPerRequest', '2'],
    ['Network hop latency', 'hopLatencyMs', '3'],
  ] as const)('an empty %s removes the override', async (name, field, typed) => {
    const other = sample.edges.findIndex(
      (e) => sample.nodes.find((n) => n.id === e.target)?.type !== 'objectStorage',
    );
    show(other);
    const input = screen.getByRole('textbox', { name });
    await userEvent.type(input, `${typed}{Enter}`);
    expect(useEditor.getState().doc.edges[other]?.[field]).toBe(Number(typed));
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    const { doc, inputOrigins } = useEditor.getState();
    expect(field in doc.edges[other]!).toBe(false);
    expect(inputOrigins[`/edges/${other}/${field}`]).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
