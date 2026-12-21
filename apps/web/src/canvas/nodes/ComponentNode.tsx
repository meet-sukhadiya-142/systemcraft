import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { CatalogVariant, Issue, NodeSpec } from '@systemcraft/domain';
import { CircleDashed, CircleX, Info, Minus, Plus, TriangleExclamationPoint } from 'lucide-react';
import { memo } from 'react';
import { cn } from '../../ui/utils';
import type { ReplicaControl } from '../connect';
import { changeReplicas } from '../operations';
import { useCanvasCatalog } from '../context';
import { familyIcon } from '../icons';

/** The node's own issues from the last version the server checked, counted by severity. */
export type NodeIssues = {
  total: number;
  error: number;
  warning: number;
  info: number;
  /** One line per issue, for the tooltip, and the identity used to skip unchanged rebuilds. */
  lines: string;
};

export type ComponentNodeData = {
  spec: NodeSpec;
  variant: CatalogVariant | undefined;
  replicas: ReplicaControl | null;
  issues: NodeIssues | null;
  frozen: boolean;
};

/** Groups issues by node ID; issues that name only an edge stay on the edge. */
export function issuesByNode(issues: readonly Issue[]): Map<string, NodeIssues> {
  const byNode = new Map<string, NodeIssues>();
  for (const issue of issues) {
    if (issue.nodeId === undefined) {
      continue;
    }
    const entry = byNode.get(issue.nodeId) ?? {
      total: 0,
      error: 0,
      warning: 0,
      info: 0,
      lines: '',
    };
    entry.total += 1;
    entry[issue.severity] += 1;
    entry.lines += `${entry.lines === '' ? '' : '\n'}${issue.code}: ${issue.message}`;
    byNode.set(issue.nodeId, entry);
  }
  return byNode;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "2 issues from the last save: 1 error, 1 warning". */
export function issuesText(issues: NodeIssues): string {
  const parts = (['error', 'warning', 'info'] as const)
    .filter((severity) => issues[severity] > 0)
    .map((severity) => plural(issues[severity], severity === 'info' ? 'note' : severity));
  return `${plural(issues.total, 'issue')} from the last save: ${parts.join(', ')}`;
}

/** Icon + text, never colour alone; the icon and colour follow the most severe issue. */
function FindingsBadge({ issues }: { issues: NodeIssues }) {
  const severity = issues.error > 0 ? 'error' : issues.warning > 0 ? 'warning' : 'info';
  const Icon =
    severity === 'error' ? CircleX : severity === 'warning' ? TriangleExclamationPoint : Info;
  return (
    <span
      role="img"
      aria-label={issuesText(issues)}
      title={issues.lines}
      data-testid="findings-badge"
      className={cn(
        'inline-flex items-center gap-0.5 rounded border px-1 text-[11px] font-medium',
        severity === 'error' && 'border-red-300 bg-red-50 text-red-800',
        severity === 'warning' && 'border-amber-300 bg-amber-50 text-amber-900',
        severity === 'info' && 'border-slate-300 bg-slate-50 text-slate-700',
      )}
    >
      <Icon aria-hidden className="size-3" />
      {plural(issues.total, 'issue')}
    </span>
  );
}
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
  if (data.issues !== null) {
    parts.push(plural(data.issues.total, 'issue'));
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
      <div className="mt-0.5 flex items-center gap-1">
        <span className="truncate text-xs text-muted-foreground" title={configurationSummary(data)}>
          {configurationSummary(data)}
        </span>
        {data.issues === null ? null : (
          <span className="ml-auto shrink-0">
            <FindingsBadge issues={data.issues} />
          </span>
        )}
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
