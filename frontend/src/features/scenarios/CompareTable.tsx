import type {
  Check,
  Delta,
  ScenarioOption,
  ScenarioSet,
  StoredRun,
  ValidResult,
} from '@systemcraft/domain';
import { useQueries } from '@tanstack/react-query';
import { Ban, CircleCheck, CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  ceiling,
  checkValue,
  DeltaChip,
  dimension,
  ExplainNumber,
  explainRunNumber,
  percent,
} from '@/features/results';
import { engineRunQuery } from '@/shared/api/queries';
import { ms } from '@/shared/format';
import { Badge, cn, formatMoney, MoneyLink, Skeleton } from '@/shared/ui';
import { slowestLatency } from './busiest';
import { nameOf, twinOf } from './options';

const VERDICT = {
  FEASIBLE: { label: 'Feasible', tone: 'healthy' },
  INFEASIBLE: { label: 'Infeasible', tone: 'critical' },
  UNAVAILABLE: { label: 'Cost unavailable', tone: 'idle' },
} as const;

const DELTA_TEXT: Record<Delta['unit'], (value: number) => string> = {
  microUSD: (value) => formatMoney(value),
  rps: (value) => ceiling(value),
  ms: (value) => ms(value),
  ratio: percent,
};
const DELTA_LABEL: Partial<Record<Delta['metric'], string>> = {
  monthlyCost: 'Change in monthly cost',
  systemMaxRps: 'Change in system maximum',
  nodeMaxRps: 'Change in component maximum',
  e2eMs: 'Change in slowest latency',
};
const sign = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '');

/** A stored difference; the screen never subtracts two figures itself. */
export function DeltaValue({ delta }: { delta: Delta | undefined }) {
  const [from, to] = delta?.operands ?? [];
  if (!delta || !from || !to) return null;
  if (delta.value === null)
    return <span className="text-subtle">Δ n/a: one of the two figures is not a number</span>;
  return (
    <DeltaChip
      display={`${sign(delta.value)}${DELTA_TEXT[delta.unit](Math.abs(delta.value))}`}
      pointer={to.pointer}
      runId={to.runId}
      vsRunId={from.runId}
      label={DELTA_LABEL[delta.metric] ?? delta.metric}
    />
  );
}

const loadOfNode = (rho: number | 'unbounded') =>
  rho === 'unbounded' ? Number.POSITIVE_INFINITY : rho;

/** The most loaded component over every regime. */
function busiest(result: ValidResult) {
  let top: { nodeId: string; rho: number | 'unbounded'; pointer: string } | null = null;
  for (const [regime, { nodes }] of Object.entries(result.regimes))
    for (const [nodeId, { rho }] of Object.entries(nodes))
      if (rho !== 'not_applicable' && (!top || loadOfNode(rho) > loadOfNode(top.rho)))
        top = { nodeId, rho, pointer: `/regimes/${regime}/nodes/${nodeId}/rho` };
  return top;
}

interface Column {
  option: ScenarioOption;
  runId: string | null;
  result: ValidResult | undefined;
  loading: boolean;
  labelOf: (nodeId: string) => string;
  delta: (metric: Delta['metric']) => Delta | undefined;
}

export interface CompareTableProps {
  set: ScenarioSet;
  /** The component being scaled, whose own maximum gets a row. */
  node?: { id: string; label: string } | undefined;
  /** What the user can do with an option that was evaluated. */
  actions?: (option: ScenarioOption) => ReactNode;
  blockedAction?: (option: ScenarioOption) => ReactNode;
}

/** Options side by side (SCN-FR-15). The verified next step is not a column: it was never ranked. */
export function CompareTable({ set, node, actions, blockedAction }: CompareTableProps) {
  const { comparison } = set;
  const options = set.options.filter((o) => o.kind !== 'next_action');
  // Options with the same design share one run.
  const runIds = [...new Set(options.flatMap((o) => o.runId ?? []))];
  const runs = useQueries({ queries: runIds.map((id) => engineRunQuery(id)) });
  const columns = options.map((option): Column => {
    const query = option.runId === null ? undefined : runs[runIds.indexOf(option.runId)];
    const run: StoredRun | undefined = query?.data;
    return {
      option,
      runId: option.runId,
      result: run?.result,
      loading: query?.isLoading ?? false,
      labelOf: (id) => run?.input.doc.nodes.find((n) => n.id === id)?.label ?? id,
      delta: (metric) =>
        comparison.deltas.find((d) => d.metric === metric && d.toOptionId === option.optionId),
    };
  });

  const row = (title: string, cell: (column: Column) => ReactNode) => (
    <tr key={title} className="border-t border-line">
      <th scope="row" className="w-36 py-2 pr-3 text-left align-top font-medium text-muted">
        {title}
      </th>
      {columns.map((column) => (
        <td
          key={column.option.optionId}
          className={cn('px-3 py-2 align-top', column.option.blocked && 'text-subtle')}
        >
          {column.option.blocked && title !== 'Verdict' ? '—' : cell(column)}
        </td>
      ))}
    </tr>
  );
  const fromRun = (
    title: string,
    cell: (result: ValidResult, runId: string, labelOf: Column['labelOf']) => ReactNode,
  ) =>
    row(title, ({ result, runId, loading, labelOf }) =>
      result && runId ? cell(result, runId, labelOf) : <Missing loading={loading} />,
    );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 border-collapse text-xs text-text">
        <caption className="sr-only">Options compared at the same load</caption>
        <thead>
          <tr>
            <td className="w-36" />
            {columns.map(({ option }) => {
              const twin = twinOf(set, option);
              return (
                <th
                  key={option.optionId}
                  scope="col"
                  className="min-w-44 px-3 pb-2 text-left align-top"
                >
                  <span className="flex flex-col items-start gap-1.5">
                    <span className={cn('font-semibold', option.blocked && 'text-muted')}>
                      {nameOf(set, option)}
                    </span>
                    {twin && (
                      <span className="font-normal text-muted">
                        Same design as {nameOf(set, twin)}
                      </span>
                    )}
                    {comparison.recommendation?.optionId === option.optionId && (
                      <Badge tone="accent">
                        <CircleCheck className="size-3" aria-hidden /> Recommended
                      </Badge>
                    )}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {row('Verdict', (column) => (
            <Verdict
              {...column}
              failed={
                comparison.eligibility.find((e) => e.optionId === column.option.optionId)
                  ?.failedPredicates ?? []
              }
              blockedAction={blockedAction}
            />
          ))}
          {row('Monthly cost', ({ option, runId, delta }) => (
            <Figures delta={delta('monthlyCost')}>
              {option.totalMicroUsd !== null && runId ? (
                <MoneyLink
                  microUsd={option.totalMicroUsd}
                  suffix="/mo"
                  label={`${nameOf(set, option)} monthly cost`}
                  onExplain={() => explainRunNumber(runId, '/cost/totalMicroUsd')}
                  className="font-medium"
                />
              ) : (
                'Unavailable'
              )}
            </Figures>
          ))}
          {row('System maximum', ({ option, runId, delta }) => (
            <Figures delta={delta('systemMaxRps')}>
              {option.systemMaxRps !== null && runId ? (
                <ExplainNumber
                  runId={runId}
                  pointer="/ceilings/systemMaxRps"
                  label={`${nameOf(set, option)} system maximum`}
                >
                  {ceiling(option.systemMaxRps)}
                </ExplainNumber>
              ) : (
                '—'
              )}
            </Figures>
          ))}
          {node &&
            row(`${node.label} maximum`, ({ runId, result, loading, delta }) => {
              const metrics = result?.regimes.baseline.nodes[node.id];
              return metrics && runId ? (
                <Figures delta={delta('nodeMaxRps')}>
                  <ExplainNumber
                    runId={runId}
                    pointer={`/regimes/baseline/nodes/${node.id}/ceilingEntryRps`}
                    label={`${node.label} maximum`}
                  >
                    {ceiling(metrics.ceilingEntryRps)}
                  </ExplainNumber>
                </Figures>
              ) : (
                <Missing loading={loading} />
              );
            })}
          {fromRun('Breaks at', ({ ceilings }, runId, labelOf) => (
            <>
              <ExplainNumber runId={runId} pointer="/ceilings/breaksAtRps" label="Breaks at">
                {ceiling(ceilings.breaksAtRps)}
              </ExplainNumber>
              {ceilings.breaksAtNodeId && (
                <span className="block text-muted">
                  limited by {labelOf(ceilings.breaksAtNodeId)}
                  {ceilings.breaksAtDimension ? ` (${dimension(ceilings.breaksAtDimension)})` : ''}
                </span>
              )}
            </>
          ))}
          {row('Slowest latency', ({ option, runId, result, loading, delta }) =>
            option.e2eMs !== null && runId && result ? (
              <Figures delta={delta('e2eMs')}>
                <ExplainNumber
                  runId={runId}
                  pointer={slowestLatency(result).pointer}
                  label={`${nameOf(set, option)} slowest latency`}
                >
                  {ms(option.e2eMs)}
                </ExplainNumber>
              </Figures>
            ) : (
              <Missing loading={loading} />
            ),
          )}
          {fromRun('Average latency', ({ regimes }, runId) => (
            <ExplainNumber
              runId={runId}
              pointer="/regimes/baseline/latency/hitWeightedMs"
              label="Average latency, weighted by cache hits"
            >
              {ms(regimes.baseline.latency.hitWeightedMs)}
            </ExplainNumber>
          ))}
          {fromRun('Busiest component', (result, runId, labelOf) => {
            const top = busiest(result);
            return top ? (
              <>
                <ExplainNumber runId={runId} pointer={top.pointer} label="Highest utilisation">
                  {top.rho === 'unbounded' ? 'No capacity' : percent(top.rho)}
                </ExplainNumber>{' '}
                <span className="text-muted">{labelOf(top.nodeId)}</span>
              </>
            ) : (
              '—'
            );
          })}
          {options.some((o) => o.notes.length > 0) &&
            row('Notes', ({ option }) => (
              <ul className="space-y-1 text-muted">
                {option.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ))}
          {actions && (
            <tr className="border-t border-line">
              <td />
              {options.map((option) => (
                <td key={option.optionId} className="px-3 pt-3 align-top">
                  {!option.blocked && (
                    <div className="flex flex-col items-start gap-1.5">{actions(option)}</div>
                  )}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const Missing = ({ loading }: { loading: boolean }) =>
  loading ? <Skeleton className="h-4 w-20" /> : <span className="text-subtle">Not available</span>;

const Figures = ({ delta, children }: { delta: Delta | undefined; children: ReactNode }) => (
  <span className="flex flex-wrap items-center gap-1.5">
    {children}
    <DeltaValue delta={delta} />
  </span>
);

function Verdict({
  option,
  runId,
  result,
  failed,
  blockedAction,
}: Column & {
  failed: readonly string[];
  blockedAction: CompareTableProps['blockedAction'];
}) {
  if (option.blocked)
    return (
      <div className="space-y-1.5 text-muted">
        <Badge tone="idle">
          <Ban className="size-3" aria-hidden /> Blocked
        </Badge>
        <p>{option.blocked.message}</p>
        <p className="text-[11px] text-subtle">Rule: {dimension(option.blocked.ruleId)}</p>
        {blockedAction?.(option)}
      </div>
    );
  const verdict = option.verdict && VERDICT[option.verdict];
  const manyRegimes = result !== undefined && Object.keys(result.regimes).length > 1;
  return (
    <div className="space-y-1.5">
      <Badge tone={verdict?.tone ?? 'critical'}>{verdict?.label ?? 'Not a valid design'}</Badge>
      {failed.length > 0 && (
        <p className="text-critical">
          Misses your requirements: {failed.map(dimension).join(', ')}
        </p>
      )}
      {result && runId && (
        <ul className="space-y-0.5">
          {result.verdict.checks.map((check) => (
            <CheckLine
              key={`${check.check} ${'regime' in check ? (check.regime ?? '') : ''}`}
              check={check}
              runId={runId}
              showRegime={manyRegimes}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

const CHECK_LABEL = { throughput: 'Throughput', latency: 'Latency', budget: 'Budget' } as const;
const CHECK_STATUS = {
  PASS: { label: 'Pass', icon: CircleCheck, tone: 'text-healthy' },
  FAIL: { label: 'Fail', icon: CircleX, tone: 'text-critical' },
  UNAVAILABLE: { label: 'Unavailable', icon: Ban, tone: 'text-idle' },
} as const;

function CheckLine({
  check,
  runId,
  showRegime,
}: {
  check: Check;
  runId: string;
  showRegime: boolean;
}) {
  const { label, icon: Icon, tone } = CHECK_STATUS[check.status];
  const regime = showRegime && 'regime' in check && check.regime ? ` (${check.regime})` : '';
  const title = `${CHECK_LABEL[check.check]}${regime}`;
  return (
    <li className="flex flex-wrap items-center gap-1.5">
      <Icon className={cn('size-3.5 shrink-0', tone)} aria-label={label} />
      <span className="text-muted">{title}</span>
      {check.status === 'UNAVAILABLE' ? (
        'no price'
      ) : (
        <ExplainNumber runId={runId} pointer={check.evidencePointer} label={title}>
          {checkValue(check.actual, check.unit)}
        </ExplainNumber>
      )}
    </li>
  );
}
