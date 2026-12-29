import type {
  Check,
  ComputedFinding,
  EngineResult,
  Finding,
  Issue,
  MeasuredCheck,
  Regime,
  ValidResult,
} from '@systemcraft/domain';
import { ms, pct, rps, usd, usdPrecise } from '@/shared/format';
import { formatMoney } from '@/shared/ui';
import { ceiling, dimension, healthText } from './health';
import { regimeOf } from './overlays/paths';

// RES-03 messages: the engine's issues, bottlenecks, checks and this edit's findings, sorted into the four
// kinds the dock filters by. All of it is read from the result; the verdict is never one of them.

export type MessageKind = 'info' | 'bottleneck' | 'error' | 'success';

export interface Message {
  id: string;
  kind: MessageKind;
  /** Error, warning or info styling within the kind. */
  severity: 'error' | 'warning' | 'info' | 'success';
  text: string;
  detail?: string;
  code?: string;
  nodeId?: string;
  edgeId?: string;
  /** The number behind the message, for "Explain this number". */
  pointer?: string;
  /** Worker findings belong to the current, unsaved edit (RES-FR-06). */
  thisEdit?: boolean;
  /** A finding stored for the saved version that the preview cannot compute (module 10 KNW-09). */
  saved?: boolean;
}

/** Checklist rules priced by server counterfactual runs after a save; the worker never computes them. */
const SERVER_ONLY_RULES = new Set(['COST-04', 'COST-06']);

/** The stored findings the preview has no copy of: the break-even rules and reviewer findings. */
export const serverOnlyFindings = (saved: readonly Finding[]): Finding[] =>
  saved.filter((f) => f.source === 'reviewer' || SERVER_ONLY_RULES.has(f.item));

const CHECK_LABEL = { throughput: 'Throughput', latency: 'Latency', budget: 'Budget' } as const;

/** A check's actual or target value in its unit (money through MoneyLink's formatter). */
export function checkValue(value: number | string, unit: string): string {
  if (typeof value !== 'number') return value === 'unbounded' ? '∞' : value;
  if (unit === 'microUSD') return `${formatMoney(value, 'short')}/mo`;
  if (unit === 'ms') return ms(value);
  if (unit === 'ratio') return pct(value);
  if (unit === 'rps' || unit === 'RPS') return `${rps(value)} RPS`;
  return `${rps(value)} ${unit}`;
}

/**
 * A check's actual and target as text. When the two would read the same but differ (a budget of $3,341.34
 * against a cost of $3,341.340879), money gains cents and then micro-dollars and milliseconds a second
 * decimal, so a FAIL never reads "$3,341 against $3,341" (ENG-05).
 */
export function checkValues(check: MeasuredCheck): [actual: string, target: string] {
  const { actual, target, unit } = check;
  const short: [string, string] = [checkValue(actual, unit), checkValue(target, unit)];
  if (typeof actual !== 'number' || typeof target !== 'number' || actual === target) return short;
  if (short[0] !== short[1]) return short;
  if (unit === 'microUSD') {
    const cents: [string, string] = [`${usd(actual)}/mo`, `${usd(target)}/mo`];
    return cents[0] !== cents[1] ? cents : [`${usdPrecise(actual)}/mo`, `${usdPrecise(target)}/mo`];
  }
  if (unit === 'ms') return [`${actual.toFixed(2)} ms`, `${target.toFixed(2)} ms`];
  return short;
}

/**
 * An issue's text for people. `E_NUMERIC_RANGE` carries the engine's internal amount ("Amount … micro-USD
 * is out of the safe range"), so it names the values to lower instead and keeps that text as the detail.
 */
export function issueText(issue: Pick<Issue, 'code' | 'message'>): string {
  if (issue.code === 'E_NUMERIC_RANGE')
    return 'The numbers are too large to compute. Lower Traffic (at most 10,000,000 RPS) or the daily peak multiplier.';
  return issue.message;
}

function checkMessage(check: Check, labelOf: (id: string) => string): Message {
  const label = CHECK_LABEL[check.check];
  const id = `check-${check.check}-${'regime' in check ? (check.regime ?? '') : ''}`;
  if (check.status === 'UNAVAILABLE') {
    return {
      id,
      kind: 'error',
      severity: 'error',
      text: `${label} unavailable: ${check.reason.message}`,
    };
  }
  const limiting = check.limiting ? ` · limited by ${labelOf(check.limiting.nodeId)}` : '';
  const pass = check.status === 'PASS';
  return {
    id,
    kind: pass ? 'success' : 'error',
    severity: pass ? 'success' : 'error',
    text: `${label} ${pass ? 'passes' : 'fails'}: ${checkValues(check).join(' against ')}${limiting}`,
    nodeId: check.limiting?.nodeId,
    pointer: check.evidencePointer,
  };
}

const findingText = (finding: ComputedFinding) =>
  typeof finding.message === 'string'
    ? finding.message
    : finding.message.segments
        .map((s) => ('text' in s ? s.text : 'display' in s ? s.display : ''))
        .join('');

export function buildMessages(
  result: EngineResult | null,
  findings: ComputedFinding[],
  regime: Regime,
  labelOf: (id: string) => string,
  saved: readonly Finding[] = [],
): Message[] {
  if (!result) return [];
  const out: Message[] = result.issues.map((issue, i) => ({
    id: `issue-${i}`,
    kind: issue.severity === 'error' ? 'error' : 'info',
    severity: issue.severity,
    text: issueText(issue),
    detail: issue.code === 'E_NUMERIC_RANGE' ? issue.message : issue.hint,
    code: issue.code,
    nodeId: issue.nodeId,
    edgeId: issue.edgeId,
  }));
  if (!result.valid) return out;
  const valid: ValidResult = result;
  const r = valid.regimes[regime] ? regime : 'baseline';
  const nodes = Object.entries(regimeOf(valid, regime).nodes)
    .filter(([, m]) => m.health === 'critical' || m.health === 'warning')
    .sort(([, a], [, b]) => (b.health === 'critical' ? 1 : 0) - (a.health === 'critical' ? 1 : 0));
  for (const [nodeId, m] of nodes) {
    out.push({
      id: `node-${nodeId}`,
      kind: 'bottleneck',
      severity: m.health === 'critical' ? 'error' : 'warning',
      text: `${labelOf(nodeId)} · ${healthText(m)}`,
      nodeId,
      pointer: `/regimes/${r}/nodes/${nodeId}/rho`,
    });
  }
  const { breaksAtRps, breaksAtNodeId, breaksAtDimension } = valid.ceilings;
  if (breaksAtNodeId) {
    out.push({
      id: 'breaks-at',
      kind: 'bottleneck',
      severity: 'warning',
      text: `First to break: ${labelOf(breaksAtNodeId)} at ${ceiling(breaksAtRps)}${breaksAtDimension ? ` (${dimension(breaksAtDimension)})` : ''}`,
      nodeId: breaksAtNodeId,
      pointer: '/ceilings/breaksAtRps',
    });
  }
  for (const check of valid.verdict.checks) out.push(checkMessage(check, labelOf));
  findings.forEach((finding, i) =>
    out.push({
      id: `finding-${i}`,
      kind: finding.severity === 'error' ? 'error' : 'info',
      severity: finding.severity === 'warn' ? 'warning' : finding.severity,
      text: `${finding.item}: ${findingText(finding)}`,
      nodeId: finding.nodeIds[0],
      thisEdit: true,
    }),
  );
  for (const finding of serverOnlyFindings(saved)) {
    out.push({
      id: `saved-${finding.findingId}`,
      kind: finding.severity === 'error' ? 'error' : 'info',
      severity: finding.severity === 'warn' ? 'warning' : finding.severity,
      text: `${finding.item}: ${findingText(finding)}`,
      nodeId: finding.nodeIds[0],
      saved: true,
    });
  }
  if (valid.assumptionsApplied.length > 0) {
    out.push({
      id: 'assumptions',
      kind: 'info',
      severity: 'info',
      text: `The engine assumed ${valid.assumptionsApplied.length} value${valid.assumptionsApplied.length === 1 ? '' : 's'} the design leaves open: ${valid.assumptionsApplied.map((a) => a.key).join(', ')}`,
    });
  }
  return out;
}
