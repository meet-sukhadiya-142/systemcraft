import type { CatalogResponse, ValidResult } from '@systemcraft/domain';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type NodeProps, ReactFlowProvider } from '@xyflow/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useInspector } from '@/features/results';
import { bundles, node, runI1 } from '@/workers/testing';
import { indexCatalog } from '../model/catalog';
import { deriveCanvas } from './derive';
import { ServiceNode } from './ServiceNode';
import type { ServiceNodeData, ServiceNodeType } from './types';

const index = indexCatalog({
  ...bundles.catalog,
  variants: bundles.catalog.variants.map((v) => ({ ...v, selectable: true })),
  palettePrices: [],
} as unknown as CatalogResponse);

function dataOf(id: string, change?: Parameters<typeof runI1>[0], previous?: ValidResult) {
  const { doc, result } = runI1(change);
  return deriveCanvas(
    doc,
    index,
    { result, shown: result, previous: previous ?? null, stale: false },
    'baseline',
    null,
  ).nodes.get(id)!;
}

function renderNode(data: ServiceNodeData) {
  const props = {
    id: data.spec.id,
    data,
    selected: false,
  } as unknown as NodeProps<ServiceNodeType>;
  return render(
    <ReactFlowProvider>
      <ServiceNode {...props} />
    </ReactFlowProvider>,
  );
}

describe('RES-02 the node on the canvas', () => {
  afterEach(() => useInspector.getState().close());

  it('RES-02 S-I1: PostgreSQL shows "80% cpu · Warning" as colour, icon and text', () => {
    renderNode(dataOf('db'));
    expect(screen.getByText('80% cpu · Warning')).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^PostgreSQL, RDS \(PostgreSQL\), 80% cpu · Warning/),
    ).toBeInTheDocument();
    expect(screen.queryByText('unstable')).not.toBeInTheDocument();
  });

  it('RES-02: at a 60% hit ratio PostgreSQL shows "104% cpu · Critical", unstable latency and a New mark', () => {
    renderNode(
      dataOf('db', (d) => void (node(d, 'cache').config['hitRatio'] = 0.6), runI1().result),
    );
    expect(screen.getByText('104% cpu · Critical')).toBeInTheDocument();
    expect(screen.getByText('unstable')).toBeInTheDocument();
    expect(screen.getByText('New')).toHaveAttribute(
      'title',
      'New: health worsened from Warning to Critical since the previous run',
    );
  });

  it('D-47: a provider outside the system has no replicas to change', () => {
    const { unmount } = renderNode(dataOf('app'));
    expect(screen.getByRole('button', { name: /^More replicas/ })).toBeInTheDocument();
    unmount();
    renderNode(dataOf('app', (d) => void (node(d, 'app').standsFor = 'payment')));
    expect(screen.queryByRole('button', { name: /^More replicas/ })).toBeNull();
  });

  it('RES-04: clicking PostgreSQL utilisation opens the inspector on its binding ρ', async () => {
    renderNode(dataOf('db'));
    await userEvent.click(
      screen.getByRole('button', { name: '80% cpu · Warning. Explain this number' }),
    );
    expect(useInspector.getState().target).toEqual({
      source: 'preview',
      pointer: '/regimes/baseline/nodes/db/rho',
    });
  });
});
