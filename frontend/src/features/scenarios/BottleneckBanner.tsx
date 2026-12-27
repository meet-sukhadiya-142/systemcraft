import type { NodeSpec, Regime, ValidResult } from '@systemcraft/domain';
import { ceiling, dimension, ExplainNumber, HEALTH, percent } from '@/features/results';
import { cn } from '@/shared/ui';
import { busiestNodes } from './busiest';
import { FixMenu } from './FixMenu';

const TONE = {
  healthy: 'border-line bg-tile',
  warning: 'border-warning/40 bg-warning/10',
  critical: 'border-critical/40 bg-critical/10',
  elastic: 'border-line bg-tile',
  idle: 'border-line bg-tile',
} as const;

/** The three busiest components and the load at which the design breaks (SCN-FR-14). */
export function BottleneckBanner({
  result,
  regime,
  labelOf,
  onFocusNode,
  nodeToFix,
}: {
  result: ValidResult;
  regime: Regime;
  labelOf: (nodeId: string) => string;
  onFocusNode: (nodeId: string) => void;
  /** The component to offer changes for; none for viewers. */
  nodeToFix?: ((nodeId: string) => NodeSpec | undefined) | undefined;
}) {
  const shown = result.regimes[regime] ? regime : 'baseline';
  const nodes = busiestNodes(result, shown);
  const { breaksAtRps, breaksAtNodeId, breaksAtDimension, systemMaxRps } = result.ceilings;
  return (
    <div
      role="group"
      aria-label="Bottlenecks"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs min-w-[24rem] flex-1"
    >
      {nodes.length > 0 && <span className="text-subtle">Busiest</span>}
      <ol className="flex flex-wrap items-center gap-1.5">
        {nodes.map((n, index) => {
          const { icon: Icon, label, color } = HEALTH[n.health];
          const fixable = nodeToFix?.(n.nodeId);
          const load = n.rho === 'unbounded' ? 'No capacity' : percent(n.rho);
          return (
            <li
              key={n.nodeId}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-lg border px-2',
                TONE[n.health],
                // Two chips keep the line short enough to sit beside the scenario controls.
                index >= 2 && 'hidden',
              )}
            >
              <span style={{ color }} aria-hidden>
                <Icon className="size-3.5" />
              </span>
              <span className="sr-only">{label}:</span>
              <button
                type="button"
                onClick={() => onFocusNode(n.nodeId)}
                title="Show on the canvas"
                className="max-w-36 truncate rounded text-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
              >
                {labelOf(n.nodeId)}
              </button>
              <ExplainNumber
                pointer={`/regimes/${shown}/nodes/${n.nodeId}/rho`}
                label={`${labelOf(n.nodeId)} utilisation ${load}`}
                className="font-medium text-text"
              >
                {load}
              </ExplainNumber>
              {n.dimension && <span className="text-muted">{dimension(n.dimension)}</span>}
              {fixable && <FixMenu node={fixable} />}
            </li>
          );
        })}
      </ol>
      <span className="flex flex-wrap items-center gap-1 text-muted">
        Breaks at
        <ExplainNumber
          pointer="/ceilings/breaksAtRps"
          label={`Breaks at ${ceiling(breaksAtRps)}`}
          className="font-medium text-text"
        >
          {ceiling(breaksAtRps)}
        </ExplainNumber>
        {breaksAtNodeId && (
          <>
            limited by
            <button
              type="button"
              onClick={() => onFocusNode(breaksAtNodeId)}
              className="rounded text-accent underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
            >
              {labelOf(breaksAtNodeId)}
              {breaksAtDimension ? ` (${dimension(breaksAtDimension)})` : ''}
            </button>
          </>
        )}
        <span className="hidden text-subtle 2xl:inline">
          · maximum{' '}
          <ExplainNumber
            pointer="/ceilings/systemMaxRps"
            label={`Maximum ${ceiling(systemMaxRps)}`}
            className="text-muted"
          >
            {ceiling(systemMaxRps)}
          </ExplainNumber>
        </span>
      </span>
    </div>
  );
}
