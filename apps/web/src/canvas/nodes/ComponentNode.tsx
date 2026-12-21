import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { CatalogVariant, NodeSpec } from '@systemcraft/domain';
import { CircleDashed, Minus, Plus } from 'lucide-react';
import { memo } from 'react';
import { cn } from '../../ui/utils';
import type { ReplicaControl } from '../connect';
import { changeReplicas } from '../operations';
import { useCanvasCatalog } from '../context';
import { familyIcon } from '../icons';

export type ComponentNodeData = {
  spec: NodeSpec;
  variant: CatalogVariant | undefined;
  replicas: ReplicaControl | null;
  frozen: boolean;
};
export type ComponentFlowNode = Node<ComponentNodeData, 'component'>;

/** "RDS PostgreSQL · sql.small × 2", or the variant and tier, or the variant alone (A§6.3). */
export function configurationSummary(data: ComponentNodeData): string {
  const { spec, variant, replicas } = data;
  const parts = [variant?.label ?? spec.variant];
  if (spec.tier !== undefined && replicas !== null) {
    parts.push(`${spec.tier} × ${replicas.value}`);
  } else if (spec.tier !== undefined) {
    parts.push(spec.tier);
  } else if (replicas !== null) {
    parts.push(`× ${replicas.value}`);
  }
  return parts.join(' · ');
}

/** "Orders DB, RDS PostgreSQL, 2 instances, not evaluated" (A§6.3; health arrives with the preview worker on D2). */
export function nodeAccessibleName(data: ComponentNodeData): string {
  const { spec, variant, replicas } = data;
  const parts = [spec.label, variant?.label ?? spec.variant];
  if (replicas !== null) {
    parts.push(`${replicas.value} ${replicas.value === 1 ? 'instance' : 'instances'}`);
  }
  parts.push('not evaluated');
  return parts.join(', ');
}

function ComponentNodeView({ id, data, selected }: NodeProps<ComponentFlowNode>) {
  const catalog = useCanvasCatalog();
  const Icon = familyIcon(data.spec.type);
  const { replicas } = data;
  return (
    <div
      className={cn(
        'w-60 rounded-lg border bg-card px-3 py-2 text-left text-card-foreground shadow-sm',
        selected && 'border-primary ring-2 ring-ring',
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-3 !bg-slate-500" />
      <div className="flex items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0 text-slate-600" />
        <span className="truncate font-medium" title={data.spec.label}>
          {data.spec.label}
        </span>
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-500">
          <CircleDashed aria-hidden className="size-3" />
          Not evaluated
        </span>
      </div>
      <div
        className="mt-0.5 truncate text-xs text-muted-foreground"
        title={configurationSummary(data)}
      >
        {configurationSummary(data)}
      </div>
      {replicas !== null && catalog !== null ? (
        <div className="nodrag mt-1 flex items-center gap-1 text-xs">
          <button
            type="button"
            aria-label={`Fewer replicas for ${data.spec.label}`}
            className="rounded border p-0.5 hover:bg-accent disabled:opacity-40"
            disabled={data.frozen || replicas.value <= replicas.min}
            onClick={() => changeReplicas(catalog, id, -1)}
          >
            <Minus aria-hidden className="size-3" />
          </button>
          <span aria-label="Replicas" className="min-w-6 text-center tabular-nums">
            {replicas.value}
          </span>
          <button
            type="button"
            aria-label={`More replicas for ${data.spec.label}`}
            className="rounded border p-0.5 hover:bg-accent disabled:opacity-40"
            disabled={data.frozen || replicas.value >= replicas.max}
            onClick={() => changeReplicas(catalog, id, 1)}
          >
            <Plus aria-hidden className="size-3" />
          </button>
        </div>
      ) : null}
      <Handle type="source" position={Position.Right} className="!size-3 !bg-slate-500" />
    </div>
  );
}

export const ComponentNode = memo(ComponentNodeView);
