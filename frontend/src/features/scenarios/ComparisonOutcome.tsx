import type { MoveId, ScenarioOption, ScenarioSet } from '@systemcraft/domain';
import type { ReactNode } from 'react';
import { DeltaValue } from './CompareTable';
import { nameOf } from './options';

const MOVE_LABEL: Partial<Record<MoveId, string>> = {
  apigw_to_alb: 'replace {node} with an Application Load Balancer',
  apigw_rest_to_http: 'move {node} to the HTTP API',
  add_read_replicas: 'add a read replica to {node}',
  make_async_via_queue: 'put a queue in front of the writes to {node}',
  scale_horizontal: 'run more of {node}',
  scale_vertical: 'use a larger size for {node}',
  add_cache: 'add a cache in front of {node}',
  enable_multi_az: 'run {node} in several availability zones',
  dynamo_capacity_mode: 'give {node} provisioned capacity',
  to_graviton: 'run {node} on Graviton',
};
export const moveText = (moveId: MoveId, node: string) =>
  (MOVE_LABEL[moveId] ?? `${moveId.replaceAll('_', ' ')} on {node}`).replace('{node}', () => node);

/** Why nothing is recommended, and the checked next step when there is one (SCN-FR-18). */
export function ComparisonOutcome({
  set,
  labelOf,
  applyButton,
}: {
  set: ScenarioSet;
  labelOf: (nodeId: string) => string;
  /** Offers the checked next step; a report only names it. */
  applyButton?: (option: ScenarioOption, name?: string) => ReactNode;
}) {
  const { comparison, options } = set;
  const { outcome, noFit, withheld } = comparison;
  if (outcome === 'recommended') return null;
  const label = (optionId: string) => {
    const option = options.find((o) => o.optionId === optionId);
    return option && nameOf(set, option);
  };
  return (
    <section
      aria-label="Comparison result"
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-text"
    >
      {outcome === 'all_blocked' && (
        <p className="font-medium">Every option breaks one of this project’s requirements.</p>
      )}
      {withheld && (
        <>
          <p className="font-medium">
            No recommendation: a price is missing, so the options cannot be ranked by cost.
          </p>
          <ul className="list-inside list-disc text-muted">
            {withheld.priceIssues.map((issue) => (
              <li key={`${issue.nodeId ?? ''} ${issue.item}`}>
                {issue.nodeId ? `${labelOf(issue.nodeId)}: ` : ''}
                {issue.message}
              </li>
            ))}
          </ul>
        </>
      )}
      {noFit && (
        <>
          <p className="font-medium">
            No option meets every target. The closest is {label(noFit.closestOptionId)}.
          </p>
          {noFit.action.kind === 'run_architect' ? (
            <p className="text-muted">None of the checked changes fits your targets.</p>
          ) : (
            <NextStep
              action={noFit.action}
              comparison={comparison}
              option={options.find((o) => o.kind === 'next_action')}
              labelOf={labelOf}
              applyButton={applyButton}
            />
          )}
        </>
      )}
    </section>
  );
}

function NextStep({
  action,
  comparison,
  option,
  labelOf,
  applyButton,
}: {
  action: Extract<NonNullable<ScenarioSet['comparison']['noFit']>['action'], { kind: 'try_move' }>;
  comparison: ScenarioSet['comparison'];
  option: ScenarioOption | undefined;
  labelOf: (nodeId: string) => string;
  applyButton?: ((option: ScenarioOption, name?: string) => ReactNode) | undefined;
}) {
  const move = moveText(action.moveId, labelOf(action.nodeId));
  const effect = comparison.deltas[Number(action.effectPointer.split('/').at(-1))];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>
        <span className="text-muted">Try:</span> {move}
      </span>
      <DeltaValue delta={effect} />
      {option?.verdict === 'INFEASIBLE' && (
        <span className="text-muted">Closer, but still misses a target.</span>
      )}
      {option && applyButton?.(option, `the next step: ${move}`)}
    </div>
  );
}
