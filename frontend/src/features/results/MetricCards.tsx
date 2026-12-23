import type { Regime, ValidResult } from '@systemcraft/domain';
import { rps } from '@/shared/format';
import { MoneyLink, Tooltip, cn } from '@/shared/ui';
import { ms2 } from './numbers';
import { regimeOf } from './overlays/paths';
import { ExplainNumber } from './run-inspector/ExplainNumber';
import { explainPreviewNumber } from './run-inspector/store';

// RES-03 metric cards: throughput, latency, failures and drops of the displayed regime.

function Card({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-line bg-tile px-2.5 py-1.5">
      <Tooltip content={hint}>
        <span
          tabIndex={hint ? 0 : undefined}
          className="w-fit rounded-sm text-[11px] text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {label}
        </span>
      </Tooltip>
      <div className="min-w-0 text-[13px] text-text">{children}</div>
    </div>
  );
}

export function MetricCards({
  result,
  regime,
  stale = false,
  className,
}: {
  result: ValidResult;
  regime: Regime;
  stale?: boolean;
  className?: string;
}) {
  const r = result.regimes[regime] ? regime : 'baseline';
  const { entryRps, latency } = regimeOf(result, regime);
  return (
    <div
      role="group"
      aria-label={`Key metrics, ${r}`}
      className={cn('grid grid-cols-2 gap-2 sm:grid-cols-1', stale && 'opacity-60', className)}
    >
      <Card
        label="Throughput (entry RPS)"
        hint="Offered by clients against admitted past limiters."
      >
        <ExplainNumber pointer={`/regimes/${r}/entryRps/offered`} label="Offered entry RPS">
          {rps(entryRps.offered)}
        </ExplainNumber>{' '}
        <span className="text-[11px] text-muted">offered</span>
        <span className="block">
          <ExplainNumber pointer={`/regimes/${r}/entryRps/admitted`} label="Admitted entry RPS">
            {rps(entryRps.admitted)}
          </ExplainNumber>{' '}
          <span className="text-[11px] text-muted">admitted</span>
        </span>
      </Card>
      <Card label="End-to-end latency" hint="The slowest active request path (the critical path).">
        <ExplainNumber
          pointer={`/regimes/${r}/latency/e2eMs`}
          label="End-to-end latency"
          className={cn(latency.e2eMs === 'unstable' && 'text-critical')}
        >
          {ms2(latency.e2eMs)}
        </ExplainNumber>
      </Card>
      <Card
        label="Failed requests"
        hint="The engine models capacity, not individual request failures; a failed check is not a request count."
      >
        <span className="text-muted">Not modelled</span>
      </Card>
      <Card
        label="Dropped (shed)"
        hint="Requests limiters reject. Work queued or waiting at a limiter is not counted as dropped."
      >
        <ExplainNumber pointer={`/regimes/${r}/entryRps/shed`} label="Shed entry RPS">
          {rps(entryRps.shed)}
        </ExplainNumber>{' '}
        <span className="text-[11px] text-muted">RPS</span>
        {entryRps.waiting > 0 && (
          <span className="block text-[11px] text-muted">
            {rps(entryRps.waiting)} RPS waiting, not dropped
          </span>
        )}
      </Card>
      <Card label="Monthly cost" hint="Elasticity-weighted over the month.">
        {result.cost.status === 'AVAILABLE' ? (
          <MoneyLink
            microUsd={result.cost.totalMicroUsd}
            format="short"
            label="Monthly cost"
            onExplain={() => explainPreviewNumber('/cost/totalMicroUsd')}
          />
        ) : (
          <span className="text-muted">Cost unavailable</span>
        )}
      </Card>
    </div>
  );
}
