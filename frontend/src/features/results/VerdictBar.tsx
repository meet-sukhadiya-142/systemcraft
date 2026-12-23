import type { Check, EngineResult, Regime } from '@systemcraft/domain';
import {
  Ban,
  CircleCheck,
  CircleX,
  Gauge,
  Loader2,
  OctagonAlert,
  Timer,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Tooltip, cn } from '@/shared/ui';
import { ceiling, dimension } from './health';
import { checkValue } from './messageList';
import type { PreviewStatus } from './preview';
import { ExplainNumber } from './run-inspector/ExplainNumber';

const CHECK_META = {
  throughput: { label: 'Throughput', icon: Gauge },
  latency: { label: 'Latency', icon: Timer },
  budget: { label: 'Budget', icon: Wallet },
} as const;

/** A check: the label selects the limiting component, the value opens its evidence (RES-04). */
function CheckChip({
  check,
  labelOf,
  onFocusNode,
}: {
  check: Check;
  labelOf: (nodeId: string) => string;
  onFocusNode: (nodeId: string) => void;
}) {
  const meta = CHECK_META[check.check];
  const Icon = meta.icon;
  const unavailable = check.status === 'UNAVAILABLE';
  const pass = check.status === 'PASS';
  const detail = unavailable
    ? check.reason.message
    : check.check === 'throughput'
      ? `The busiest component runs at ${checkValue(check.actual, check.unit)} utilisation; the limit is ${checkValue(check.target, check.unit)}.`
      : `${checkValue(check.actual, check.unit)} against a limit of ${checkValue(check.target, check.unit)}.`;
  const limiting = !unavailable ? check.limiting?.nodeId : undefined;
  const hint = limiting ? `${detail} Limited by ${labelOf(limiting)}; click to select it.` : detail;
  return (
    <span
      className={cn(
        'flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs',
        unavailable
          ? 'border-line bg-tile text-muted'
          : pass
            ? 'border-healthy/35 bg-healthy/8'
            : 'border-critical/40 bg-critical/8',
      )}
    >
      <Tooltip content={hint}>
        <button
          type="button"
          aria-label={`${meta.label}: ${unavailable ? 'unavailable' : pass ? 'pass' : 'fail'}. ${hint}`}
          aria-disabled={!limiting}
          onClick={limiting ? () => onFocusNode(limiting) : undefined}
          className={cn(
            'flex items-center gap-2 rounded outline-none focus-visible:ring-2 focus-visible:ring-accent',
            limiting ? 'cursor-pointer hover:brightness-125' : 'cursor-default',
          )}
        >
          <Icon className="size-3.5 text-subtle" aria-hidden />
          <span className="text-muted">{meta.label}</span>
        </button>
      </Tooltip>
      {unavailable ? (
        <span className="font-mono font-medium text-text">—</span>
      ) : (
        <ExplainNumber
          pointer={check.evidencePointer}
          label={`${meta.label} ${checkValue(check.actual, check.unit)}`}
          className="font-medium text-text"
        >
          {checkValue(check.actual, check.unit)}
        </ExplainNumber>
      )}
      {unavailable ? (
        <Ban className="size-3.5 text-idle" aria-hidden />
      ) : pass ? (
        <CircleCheck className="size-3.5 text-healthy" aria-hidden />
      ) : (
        <CircleX className="size-3.5 text-critical" aria-hidden />
      )}
    </span>
  );
}

/** The overall verdict in one line; the dock's message filter never hides it. */
export function VerdictLine({
  result,
  onShowIssues,
}: {
  result: EngineResult | null;
  onShowIssues?: () => void;
}) {
  if (!result) {
    return (
      <Badge tone="neutral">
        <Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden />{' '}
        Computing…
      </Badge>
    );
  }
  if (!result.valid) {
    const errors = result.issues.filter((i) => i.severity === 'error');
    const first = errors[0] ?? result.issues[0];
    return (
      <button
        type="button"
        onClick={onShowIssues}
        disabled={!onShowIssues}
        className="flex min-w-0 items-center gap-2 rounded-full text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-default"
      >
        <Badge tone="critical" className="shrink-0 hover:bg-critical/20">
          <OctagonAlert className="size-3" aria-hidden /> {errors.length || result.issues.length} to
          fix before results
        </Badge>
        {first && (
          <span className="truncate text-xs text-muted hover:text-text">{first.message}</span>
        )}
      </button>
    );
  }
  const v = result.verdict.overall;
  return (
    <Badge
      tone={v === 'FEASIBLE' ? 'healthy' : v === 'INFEASIBLE' ? 'critical' : 'idle'}
      className="text-xs"
    >
      {v === 'FEASIBLE' ? (
        <CircleCheck className="size-3.5" aria-hidden />
      ) : (
        <CircleX className="size-3.5" aria-hidden />
      )}
      {v === 'FEASIBLE' ? 'Feasible' : v === 'INFEASIBLE' ? 'Infeasible' : 'Cost unavailable'}
    </Badge>
  );
}

/** The verdict row (EDT-07, RES-02): feasibility, the three checks and where the design breaks. */
export function VerdictBar({
  result,
  status,
  regime,
  onRegime,
  labelOf,
  onFocusNode,
  onShowIssues,
  extra,
}: {
  result: EngineResult | null;
  status: PreviewStatus;
  regime: Regime;
  onRegime: (regime: Regime) => void;
  labelOf: (nodeId: string) => string;
  onFocusNode: (nodeId: string) => void;
  onShowIssues: () => void;
  extra?: ReactNode;
}) {
  const waiting = !result && status !== 'loading' && status !== 'running';
  const regimes = result?.valid ? (Object.keys(result.regimes) as Regime[]) : [];
  const breaksAt = result?.valid ? result.ceilings : null;
  const checkRegime = (c: Check) => ('regime' in c ? c.regime : undefined);
  const checks = result?.valid
    ? result.verdict.checks.filter((c) => {
        const r = checkRegime(c);
        return regimes.length <= 1 || !r || r === regime;
      })
    : [];
  const failing = new Set(
    result?.valid
      ? result.verdict.checks
          .filter((c) => c.status === 'FAIL')
          .map(checkRegime)
          .filter((r): r is Regime => Boolean(r))
      : [],
  );

  return (
    <div
      role="region"
      aria-label="Verdict"
      data-tour="verdict"
      className="flex min-h-12 flex-wrap items-center gap-2 border-b border-line bg-surface/60 px-3 py-2"
    >
      <div aria-live="polite" className="flex min-w-0 items-center gap-2">
        {waiting ? (
          <Badge tone="neutral">Waiting</Badge>
        ) : (
          <VerdictLine result={result} onShowIssues={onShowIssues} />
        )}
      </div>
      {regimes.length > 1 && (
        <div
          role="radiogroup"
          aria-label="Regime shown in checks and on the canvas"
          className="flex rounded-lg border border-line bg-tile p-0.5"
        >
          {regimes.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={r === regime}
              aria-label={`${r.charAt(0).toUpperCase()}${r.slice(1)}${failing.has(r) ? ', has failing checks' : ''}`}
              onClick={() => onRegime(r)}
              className={cn(
                'flex h-6 items-center gap-1.5 rounded-md px-2 text-xs capitalize',
                r === regime ? 'bg-surface text-text shadow-sm' : 'text-muted hover:text-text',
              )}
            >
              {r}
              {failing.has(r) && <span className="size-1.5 rounded-full bg-critical" aria-hidden />}
            </button>
          ))}
        </div>
      )}
      {result?.valid && (
        <div className="flex flex-wrap items-center gap-2">
          {checks.map((check) => (
            <CheckChip
              key={`${check.check}-${'regime' in check ? check.regime : ''}`}
              check={check}
              labelOf={labelOf}
              onFocusNode={onFocusNode}
            />
          ))}
        </div>
      )}
      {breaksAt && (
        <div className="flex items-center gap-1.5 text-xs text-muted">
          <span className="text-subtle">Breaks at</span>
          <ExplainNumber
            pointer="/ceilings/breaksAtRps"
            label={`Breaks at ${ceiling(breaksAt.breaksAtRps)}`}
            className="font-medium text-text"
          >
            {ceiling(breaksAt.breaksAtRps)}
          </ExplainNumber>
          {breaksAt.breaksAtNodeId && (
            <button
              type="button"
              onClick={() => onFocusNode(breaksAt.breaksAtNodeId!)}
              className="rounded px-1 text-accent underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              {labelOf(breaksAt.breaksAtNodeId)}
              {breaksAt.breaksAtDimension ? ` · ${dimension(breaksAt.breaksAtDimension)}` : ''}
            </button>
          )}
        </div>
      )}
      {extra && <div className="ml-auto flex items-center gap-2">{extra}</div>}
    </div>
  );
}
