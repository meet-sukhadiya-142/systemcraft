import type { ArchitectureDoc, ValidResult } from '@systemcraft/domain';
import { ExternalLink, Wallet } from 'lucide-react';
import { Bar, BarChart, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import { usePreviewBundle } from '@/shared/api/queries';
import { Badge, EmptyState, MoneyLink, cn, formatMoney, formatUnitPrice } from '@/shared/ui';
import { quantity } from './numbers';
import { ExplainNumber } from './run-inspector/ExplainNumber';
import { explainPreviewNumber } from './run-inspector/store';
import { ELASTICITY, sourceLabel, sourceUrls } from './sources';
import { useWidth } from './useWidth';

// RES-03 cost panel: one row per engine cost line with its source and derivation; the rows add up exactly
// to the engine's total because they are the engine's own lines, never regrouped or rounded first.

const SCOPE_FALLBACK = 'Taxes, support plans, free tier and savings plans';

function SourceCell({ refs }: { refs: Parameters<typeof sourceLabel>[0] }) {
  const charts = [
    ...new Set(refs.flatMap((r) => (r.origin === 'organiser_chart' ? [r.chartId] : []))),
  ];
  const reference = refs.some((r) => r.origin === 'aws_reference');
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={sourceLabel(refs)}>
      {charts.length > 0 && (
        <span>
          Organiser chart ·{' '}
          {charts.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <code className="font-mono text-[11px]">{id}</code>
            </span>
          ))}
        </span>
      )}
      {charts.length > 0 && reference && <span>+</span>}
      {reference && <span>AWS reference</span>}
    </span>
  );
}

/** The cost panel; `doc` is the input of `result`, for component names and per-meter exclusions. */
export function CostPanel({
  result,
  doc,
  labelOf,
  onSelectNode,
  stale = false,
}: {
  result: ValidResult;
  doc: ArchitectureDoc | undefined;
  labelOf: (nodeId: string) => string;
  onSelectNode?: (nodeId: string) => void;
  stale?: boolean;
}) {
  const bundle = usePreviewBundle().data?.bundles;
  const [ref, width] = useWidth<HTMLDivElement>();
  const scope =
    bundle?.assumptions.entries.find((e) => e.type === 'Scope' && typeof e.value === 'string')
      ?.value ?? SCOPE_FALLBACK;
  const meterExclusions = (doc?.nodes ?? []).flatMap((n) =>
    (bundle?.catalog.variants.find((v) => v.id === n.variant)?.costExclusions ?? []).map((x) => ({
      nodeId: n.id,
      ...x,
    })),
  );

  if (result.cost.status === 'UNAVAILABLE') {
    const { reason } = result.cost;
    return (
      <EmptyState
        title="Cost unavailable"
        icon={<Wallet className="size-5" />}
        className={cn('py-6', stale && 'opacity-60')}
      >
        <span className="block">
          Missing price for <span className="font-medium text-text">{reason.item}</span>
          {reason.nodeId && (
            <>
              {' '}
              on <span className="font-medium text-text">{labelOf(reason.nodeId)}</span>
            </>
          )}
          : {reason.message}
        </span>
        <span className="mt-1 block">
          Totals are hidden: a missing price is never counted as $0.
        </span>
      </EmptyState>
    );
  }

  const cost = result.cost;
  const byComponent = [
    ...Object.entries(cost.byNode).map(([nodeId, microUsd]) => ({
      name: labelOf(nodeId),
      microUsd,
    })),
    ...(cost.sharedMicroUsd > 0 ? [{ name: 'Shared', microUsd: cost.sharedMicroUsd }] : []),
  ]
    .filter((row) => row.microUsd > 0)
    .sort((a, b) => b.microUsd - a.microUsd)
    .map((row) => ({ ...row, dollars: row.microUsd / 1_000_000 }));

  return (
    <div ref={ref} className={cn('flex flex-col gap-3 p-3 text-xs', stale && 'opacity-60')}>
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <span className="flex items-baseline gap-1.5">
          <span className="text-muted">Monthly total (elasticity-weighted)</span>
          <MoneyLink
            microUsd={cost.totalMicroUsd}
            label="Monthly total"
            onExplain={() => explainPreviewNumber('/cost/totalMicroUsd')}
            className="text-[15px] font-semibold text-text"
          />
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="text-muted">Peak provisioned all month</span>
          <MoneyLink
            microUsd={cost.peakProvisionedMicroUsd}
            label="Peak-provisioned monthly cost"
            onExplain={() => explainPreviewNumber('/cost/peakProvisionedMicroUsd')}
            className="text-text"
          />
        </span>
        <span className="text-muted">
          Prices as of {cost.snapshot.retrievedAt} · snapshot{' '}
          <span className="font-mono">{cost.snapshot.id}</span>
        </span>
        {stale && <Badge tone="warning">Stale</Badge>}
      </div>

      {width !== null && byComponent.length > 0 && (
        <figure className="flex flex-col gap-1">
          <figcaption className="text-[11px] font-medium text-muted">Cost by component</figcaption>
          <BarChart
            width={Math.min(width, 640)}
            height={byComponent.length * 22 + 8}
            data={byComponent}
            layout="vertical"
            margin={{ top: 0, right: 16, bottom: 0, left: 0 }}
          >
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="name"
              width={120}
              tickLine={false}
              axisLine={false}
              fontSize={10}
              stroke="var(--muted)"
            />
            <ChartTooltip
              cursor={{ fill: 'var(--tile-hover)' }}
              contentStyle={{
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                borderRadius: 8,
                fontSize: 11,
              }}
              formatter={(_value, _name, item) => [
                formatMoney((item.payload as { microUsd: number }).microUsd),
                'Monthly',
              ]}
            />
            <Bar
              dataKey="dollars"
              fill="var(--info)"
              radius={[0, 3, 3, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </figure>
      )}

      <table className="w-full text-left" aria-label="Cost lines">
        <thead className="text-subtle">
          <tr className="border-b border-line">
            <th className="py-1.5 pr-3 font-medium">Component</th>
            <th className="py-1.5 pr-3 font-medium">Item</th>
            <th className="py-1.5 pr-3 text-right font-medium">Quantity</th>
            <th className="py-1.5 pr-3 font-medium">Elasticity</th>
            <th className="py-1.5 pr-3 font-medium">Unit price</th>
            <th className="py-1.5 pr-3 text-right font-medium">Monthly</th>
            <th className="py-1.5 font-medium">Source</th>
          </tr>
        </thead>
        <tbody>
          {cost.lines.map((line, index) => (
            <tr
              key={index}
              data-micro-usd={line.microUsd}
              className="border-b border-line/60 align-top hover:bg-tile-hover/60"
            >
              <td className="py-1.5 pr-3">
                {line.nodeId ? (
                  <button
                    type="button"
                    className="text-left font-medium text-text hover:text-accent"
                    onClick={() => onSelectNode?.(line.nodeId!)}
                  >
                    {labelOf(line.nodeId)}
                  </button>
                ) : (
                  <span className="font-medium text-muted">Shared</span>
                )}
              </td>
              <td className="py-1.5 pr-3">
                <span className="text-text">{line.item}</span>
                <span className="mt-0.5 block font-mono text-[10.5px] text-subtle">
                  {line.derivation}
                </span>
              </td>
              <td className="py-1.5 pr-3 text-right text-muted">
                <ExplainNumber
                  pointer={`/cost/lines/${index}/microUsd`}
                  label={`${line.item} quantity, ${quantity(line.quantity)} ${line.unit}`}
                >
                  {quantity(line.quantity)}
                </ExplainNumber>{' '}
                <span className="font-mono">{line.unit}</span>
              </td>
              <td className="py-1.5 pr-3 text-muted">{ELASTICITY[line.elasticity]}</td>
              <td className="py-1.5 pr-3 font-mono text-muted">
                {line.priceRefs.map((r, i) => (
                  <a
                    key={`${r.priceId}-${i}`}
                    href={r.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    title={`${r.priceId}${r.origin === 'organiser_chart' ? ` · ${r.chartId}` : ` · SKU ${r.sku}`}`}
                    className="block whitespace-nowrap hover:text-info hover:underline"
                  >
                    {formatUnitPrice(r.unitPriceUsd, r.unit)}
                  </a>
                ))}
              </td>
              <td className="py-1.5 pr-3 text-right text-text">
                <MoneyLink
                  microUsd={line.microUsd}
                  label={`${line.item}${line.nodeId ? `, ${labelOf(line.nodeId)}` : ''}`}
                  onExplain={() => explainPreviewNumber(`/cost/lines/${index}/microUsd`)}
                />
              </td>
              <td className="py-1.5 text-muted">
                <SourceCell refs={line.priceRefs} />
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-subtle">
                  {sourceUrls(line.priceRefs).map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-info hover:underline"
                    >
                      Official price
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ))}
                  <span>
                    retrieved {[...new Set(line.priceRefs.map((r) => r.retrievedAt))].join(', ')}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-tile/60">
            <td className="px-0 py-2 font-semibold text-text" colSpan={5}>
              Total per month · {cost.lines.length} lines
            </td>
            <td className="py-2 pr-3 text-right font-semibold text-text">
              <MoneyLink
                microUsd={cost.totalMicroUsd}
                label="Total per month"
                onExplain={() => explainPreviewNumber('/cost/totalMicroUsd')}
              />
            </td>
            <td />
          </tr>
        </tfoot>
      </table>

      <div className="flex flex-col gap-1 text-muted">
        <p>
          Lines that are not in the organisers&apos; price chart use AWS&apos;s official published
          price.
        </p>
        <p>
          <span className="font-medium text-text">Not included:</span> {String(scope)}.
        </p>
        {meterExclusions.map((x) => (
          <p key={`${x.nodeId}-${x.meterId}`}>
            <span className="font-medium text-text">{labelOf(x.nodeId)}</span> ·{' '}
            <code className="font-mono">{x.meterId}</code> not costed: {x.reason}
          </p>
        ))}
      </div>
    </div>
  );
}
