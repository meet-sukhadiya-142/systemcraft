import type { BudgetSummary } from '@systemcraft/domain';
import { Wallet } from 'lucide-react';
import { useAiStatus } from '@/shared/api/queries';
import { pct, plural } from '@/shared/format';
import { Badge, Skeleton, cn, formatMoney } from '@/shared/ui';
import { useBudget } from './api';
import { type Tone, errorText } from './labels';

// Module 08 JOB-03 (CONTRACTS §5.10): the shared $10 AI budget from the ledger, spent plus reserved, its
// state as text, and the active workspace's share. In preview every figure is zero: the AI is simulated.

const STATE: Record<BudgetSummary['state'], { label: string; tone: Tone; note?: string }> = {
  ok: { label: 'OK', tone: 'healthy' },
  warn: {
    label: 'Warning',
    tone: 'warning',
    note: 'Over 60% of the budget is spent or reserved.',
  },
  demo_only: {
    label: 'Demo reserve only',
    tone: 'warning',
    note: 'Over 85% is used: only demo runs may still make paid calls.',
  },
  blocked: {
    label: 'Blocked',
    tone: 'critical',
    note: 'The budget is used up: paid AI calls are refused. Replays and searches still run.',
  },
  unreconciled: {
    label: 'Unreconciled',
    tone: 'warning',
    note: 'Paid AI calls wait until the opening balance is recorded.',
  },
};

const BAR: Record<BudgetSummary['state'], string> = {
  ok: 'bg-healthy',
  warn: 'bg-warning',
  demo_only: 'bg-warning',
  blocked: 'bg-critical',
  unreconciled: 'bg-warning',
};

export function BudgetIndicator({ className }: { className?: string }) {
  const budget = useBudget();
  const simulated = useAiStatus().mode === 'simulated';
  if (budget.isPending) return <Skeleton className={cn('h-12', className)} />;
  if (budget.isError) {
    return (
      <p className={cn('text-xs text-muted', className)}>
        AI budget unavailable: {errorText(budget.error)}
      </p>
    );
  }
  const b = budget.data;
  const used = b.spentMicroUsd + b.reservedMicroUsd;
  const share = Math.min(used / b.limitMicroUsd, 1);
  const look = STATE[b.state];
  const ws = b.workspace;
  return (
    <section aria-label="AI budget" className={cn('flex flex-col gap-1.5 text-xs', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Wallet className="size-3.5 text-muted" aria-hidden />
        <span className="font-medium text-text">AI budget</span>
        <Badge tone={look.tone}>{look.label}</Badge>
        <span className="ml-auto font-mono text-muted tabular-nums">
          <span className="text-text">{formatMoney(b.spentMicroUsd)}</span> spent ·{' '}
          <span className="text-text">{formatMoney(b.reservedMicroUsd)}</span> reserved of{' '}
          {formatMoney(b.limitMicroUsd)}
        </span>
      </div>
      <div
        role="meter"
        aria-label="AI budget used"
        aria-valuemin={0}
        aria-valuemax={b.limitMicroUsd}
        aria-valuenow={used}
        aria-valuetext={`${formatMoney(used)} of ${formatMoney(b.limitMicroUsd)} (${pct(share)})`}
        className="h-1.5 overflow-hidden rounded-full bg-tile"
      >
        <div
          className={cn('h-full rounded-full', BAR[b.state])}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      {look.note && <p className="text-muted">{look.note}</p>}
      <p className="text-muted">
        This workspace: {formatMoney(ws.spentMicroUsd)} spent · {formatMoney(ws.reservedMicroUsd)}{' '}
        reserved
        {ws.quotaMicroUsd !== null && ` of its ${formatMoney(ws.quotaMicroUsd)} quota`}
      </p>
      {b.unknownUsageCalls > 0 && (
        <p className="text-warning">
          {plural(b.unknownUsageCalls, 'call')} with unknown usage still count at their reserved
          amount.
        </p>
      )}
      {b.boundExceeded && (
        <p className="text-warning">
          A charge exceeded its bound: paid calls are held until it is reviewed.
        </p>
      )}
      {simulated && (
        <p className="text-elastic">
          Simulated AI: no paid calls are made here, so spend stays at {formatMoney(0)}.
        </p>
      )}
    </section>
  );
}
