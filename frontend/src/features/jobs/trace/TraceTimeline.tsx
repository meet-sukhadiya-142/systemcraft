import type { TraceResponse, TraceSpan } from '@systemcraft/domain';
import { FileText } from 'lucide-react';
import { plural } from '@/shared/format';
import { Badge, Button, EmptyState, Skeleton, cn } from '@/shared/ui';
import { useTrace } from '../api';
import {
  ORIGIN_LABEL,
  ORIGIN_TONE,
  SPAN_KIND_LABEL,
  SPAN_STATUS_LABEL,
  charge,
  count,
  duration,
  errorText,
} from '../labels';

// Module 08 JOB-08: a trace as simple time bars, measured from its first span. Open spans run to now; an
// abandoned span (left open by an attempt that stopped) is marked in text and with a dashed bar. LLM calls show
// their model, tokens, charge, origin and prompt version and hash; the prompt itself is one click away.

/** The narrowest bar, so an instant span stays visible. */
const MIN_WIDTH_PCT = 0.75;
const MAX_DEPTH = 4;

const BAR: Record<TraceSpan['kind'], string> = {
  http: 'bg-muted/60',
  engine: 'bg-info/70',
  scenario: 'bg-info/50',
  gate: 'bg-healthy/70',
  retrieval: 'bg-elastic/50',
  llm: 'bg-accent/70',
  candidate: 'bg-elastic/70',
  render: 'bg-muted/60',
  job: 'bg-line-strong',
};

const STATUS_TEXT: Record<TraceSpan['status'], string> = {
  open: 'text-info',
  ok: 'text-muted',
  error: 'text-critical',
  abandoned: 'text-warning',
};

export interface SpanRow {
  span: TraceSpan;
  depth: number;
  offsetPct: number;
  widthPct: number;
  /** Null for an abandoned span: it never ended. */
  durationMs: number | null;
}

/** Positions every span on one axis from the first start to the last end (open spans end now). */
export function layoutSpans(spans: TraceSpan[], now: number): { totalMs: number; rows: SpanRow[] } {
  if (spans.length === 0) return { totalMs: 0, rows: [] };
  const startOf = (s: TraceSpan) => Date.parse(s.startedAt);
  const t0 = Math.min(...spans.map(startOf));
  const lastSeen = Math.max(...spans.map((s) => Date.parse(s.endedAt ?? s.startedAt)));
  const endOf = (s: TraceSpan) =>
    s.endedAt ? Date.parse(s.endedAt) : s.status === 'open' ? Math.max(now, startOf(s)) : lastSeen;
  const totalMs = Math.max(...spans.map(endOf)) - t0;
  const scale = totalMs > 0 ? 100 / totalMs : 0;
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const depthOf = (span: TraceSpan) => {
    let depth = 0;
    for (let p = span.parentId; p && depth < MAX_DEPTH; p = byId.get(p)?.parentId ?? null) {
      if (!byId.has(p)) break;
      depth += 1;
    }
    return depth;
  };
  return {
    totalMs,
    rows: spans.map((span) => {
      const start = startOf(span);
      const end = endOf(span);
      return {
        span,
        depth: depthOf(span),
        offsetPct: Math.min((start - t0) * scale, 100 - MIN_WIDTH_PCT),
        widthPct: Math.max((end - start) * scale, MIN_WIDTH_PCT),
        durationMs: span.status === 'abandoned' && !span.endedAt ? null : end - start,
      };
    }),
  };
}

const gapText = (gap: TraceResponse['gaps'][number]): string =>
  `${plural(gap.count, 'preview evaluation')} not recorded`;

function LlmDetails({
  span,
  onViewPrompt,
}: {
  span: TraceSpan;
  onViewPrompt?: (span: TraceSpan) => void;
}) {
  const llm = span.llm;
  if (!llm) return null;
  const served = llm.servedModel && llm.servedModel !== llm.model ? llm.servedModel : null;
  return (
    <div className="flex flex-col gap-1.5 pl-1">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted">
        <dt>Model</dt>
        <dd className="font-mono break-all text-text">
          {llm.model}
          {served && <span className="text-muted"> (served by {served})</span>}
        </dd>
        <dt>Origin</dt>
        <dd>
          <Badge tone={ORIGIN_TONE[llm.origin]}>{ORIGIN_LABEL[llm.origin]}</Badge>
          {llm.cacheHit && <span className="ml-1.5">Cache hit</span>}
        </dd>
        {typeof span.attrs.effort === 'string' && (
          <>
            <dt>AI effort</dt>
            <dd className="text-text">
              {String(span.attrs.effort).slice(0, 1).toUpperCase() +
                String(span.attrs.effort).slice(1)}
            </dd>
          </>
        )}
        <dt>Tokens</dt>
        <dd className="font-mono text-text tabular-nums">
          {count(llm.tokensIn)} in · {count(llm.tokensOut)} out
        </dd>
        <dt>Charge</dt>
        <dd className="font-mono text-text tabular-nums">{charge(llm.costMicroUsd)}</dd>
        <dt>Prompt</dt>
        <dd className="min-w-0 text-text">
          <span className="font-mono">{llm.promptVersion}</span>
          {llm.promptHash && (
            <>
              {' · '}
              <span className="font-mono" title={llm.promptHash}>
                {llm.promptHash.slice(0, 12)}
              </span>
            </>
          )}
        </dd>
        {llm.attempt > 1 && (
          <>
            <dt>Attempt</dt>
            <dd className="text-text">{llm.attempt}</dd>
          </>
        )}
      </dl>
      {onViewPrompt &&
        (llm.promptRef ? (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            aria-label={`View prompt: ${span.name}`}
            onClick={() => onViewPrompt(span)}
          >
            <FileText className="size-3.5" aria-hidden /> View prompt
          </Button>
        ) : (
          <span className="text-subtle">No prompt record for this call.</span>
        ))}
    </div>
  );
}

function Attributes({ attrs }: { attrs: TraceSpan['attrs'] }) {
  const entries = Object.entries(attrs);
  if (entries.length === 0) return null;
  return (
    <p className="pl-1 font-mono break-all text-subtle">
      {entries.map(([key, value]) => `${key}: ${String(value)}`).join(' · ')}
    </p>
  );
}

function Row({ row, onViewPrompt }: { row: SpanRow; onViewPrompt?: (span: TraceSpan) => void }) {
  const { span } = row;
  const abandoned = span.status === 'abandoned';
  return (
    <li
      data-status={span.status}
      className={cn(
        'flex flex-col gap-1 rounded-md px-2 py-1.5',
        abandoned && 'border border-dashed border-warning/60 bg-warning/5',
      )}
    >
      <div className="flex min-w-0 items-baseline gap-2" style={{ paddingLeft: row.depth * 12 }}>
        <span className="shrink-0 font-medium text-text">{SPAN_KIND_LABEL[span.kind]}</span>
        <span className="min-w-0 truncate text-muted" title={span.name}>
          {span.name}
        </span>
        <span className={cn('ml-auto shrink-0', STATUS_TEXT[span.status])}>
          {SPAN_STATUS_LABEL[span.status]}
        </span>
        <span className="w-16 shrink-0 text-right font-mono text-subtle tabular-nums">
          {row.durationMs === null ? '—' : duration(row.durationMs)}
        </span>
      </div>
      <div className="relative h-2 overflow-hidden rounded-full bg-tile" aria-hidden>
        <div
          className={cn(
            'absolute inset-y-0 rounded-full',
            span.status === 'error' ? 'bg-critical/70' : BAR[span.kind],
            span.status === 'open' && 'motion-safe:animate-pulse',
            abandoned && 'border border-dashed border-warning bg-transparent',
          )}
          style={{ left: `${row.offsetPct}%`, width: `${row.widthPct}%` }}
        />
      </div>
      {abandoned && (
        <p className="text-warning">
          Abandoned: the attempt that opened this span stopped (for example in a crash), so it never
          ended.
        </p>
      )}
      {span.llm ? (
        <LlmDetails span={span} onViewPrompt={onViewPrompt} />
      ) : (
        <Attributes attrs={span.attrs} />
      )}
    </li>
  );
}

export function TraceTimeline({
  traceId,
  onViewPrompt,
}: {
  traceId: string;
  onViewPrompt?: (span: TraceSpan) => void;
}) {
  const trace = useTrace(traceId);
  if (trace.isPending) {
    return (
      <div className="flex flex-col gap-2 p-4" role="status" aria-label="Loading the trace">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    );
  }
  if (trace.isError) {
    return (
      <EmptyState title="Could not load the trace" className="py-10">
        {errorText(trace.error)}
      </EmptyState>
    );
  }
  const { spans, gaps } = trace.data;
  const layout = layoutSpans(spans, Date.now());
  return (
    <div className="flex flex-col gap-3 p-4 text-xs">
      <p className="text-muted">
        {plural(spans.length, 'span')}
        {spans.length > 0 && ` over ${duration(layout.totalMs)}`} ·{' '}
        <span className="font-mono">{traceId}</span>
      </p>
      {gaps.map((gap, index) => (
        <p
          key={`${gap.kind}-${index}`}
          role="note"
          className="rounded-md bg-tile px-2.5 py-1.5 text-muted"
        >
          {gapText(gap)}
        </p>
      ))}
      {spans.length === 0 ? (
        <p className="text-muted">No spans were recorded for this trace.</p>
      ) : (
        <ol aria-label="Spans" className="flex flex-col gap-1.5">
          {layout.rows.map((row) => (
            <Row key={row.span.spanId} row={row} onViewPrompt={onViewPrompt} />
          ))}
        </ol>
      )}
    </div>
  );
}
