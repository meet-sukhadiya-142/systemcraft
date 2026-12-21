import { Trash } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { errorMessage } from '../api/client';
import { useCapacity, useCatalog } from '../api/queries';
import { indexCatalog } from '../canvas/connect';
import { deleteSelection } from '../canvas/operations';
import { useProjectStore } from '../store/projectStore';
import { Button } from '../ui/button';
import { EdgePanel } from './EdgePanel';
import { NodePanel } from './NodePanel';
import { OverviewPanel } from './OverviewPanel';

/** E2-D1-05: Overview, Node or Edge by selection; read-only while the leave sequence saves. */
export function Inspector() {
  const doc = useProjectStore((state) => state.doc);
  const selection = useProjectStore((state) => state.selection);
  const frozen = useProjectStore((state) => state.sync.frozen);
  const catalog = useCatalog();
  const capacity = useCapacity();
  const index = useMemo(() => (catalog.data ? indexCatalog(catalog.data) : null), [catalog.data]);

  const { nodeIds, edgeIds } = selection;
  const node =
    nodeIds.length === 1 && edgeIds.length === 0 ? doc.nodesById[nodeIds[0] ?? ''] : undefined;
  const edge =
    edgeIds.length === 1 && nodeIds.length === 0 ? doc.edgesById[edgeIds[0] ?? ''] : undefined;
  const count = nodeIds.length + edgeIds.length;

  let body: ReactNode;
  if (catalog.isError) {
    body = (
      <p role="alert" className="text-sm text-destructive">
        {errorMessage(catalog.error)}
      </p>
    );
  } else if (catalog.data === undefined || index === null) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Loading the catalog…
      </p>
    );
  } else if (node !== undefined) {
    body = (
      <NodePanel
        key={node.id}
        node={node}
        catalog={catalog.data}
        capacity={capacity.data?.entries ?? []}
        disabled={frozen}
      />
    );
  } else if (edge !== undefined) {
    body = <EdgePanel key={edge.id} edge={edge} doc={doc} catalog={index} disabled={frozen} />;
  } else if (count > 1) {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          {nodeIds.length} components and {edgeIds.length} connections selected
        </p>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={frozen}
          onClick={() => deleteSelection()}
        >
          <Trash aria-hidden />
          Delete selection
        </Button>
      </div>
    );
  } else {
    body = <OverviewPanel doc={doc} />;
  }

  return (
    <aside
      aria-label="Inspector"
      className="flex w-80 shrink-0 flex-col overflow-y-auto border-l p-4"
    >
      {body}
    </aside>
  );
}
