import type { ProjectTraceRun } from '@systemcraft/domain';
import { ListTree } from 'lucide-react';
import type { ReactNode } from 'react';
import { relativeTime } from '@/shared/format';
import { Badge, EmptyState, Skeleton } from '@/shared/ui';
import { useProjectTraces } from '../api';
import {
  KIND_LABEL,
  ORIGIN_LABEL,
  ORIGIN_TONE,
  STATUS_LABEL,
  STATUS_TONE,
  charge,
  count,
  duration,
  errorText,
} from '../labels';

// Module 08 JOB-06: the project's jobs, newest first, each with what it did and what it cost. The LLM cost
// is the ledger's (CONTRACTS §5.10): unknown stays "unknown", never $0.00.

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1">
      <span className="text-subtle">{label}</span>
      <span className="truncate font-mono text-text tabular-nums">{children}</span>
    </span>
  );
}

const runDuration = (run: ProjectTraceRun): string => {
  if (run.durationMs !== null) return duration(run.durationMs);
  return run.status === 'queued' || run.status === 'running' ? 'in progress' : '—';
};

export function TraceList({
  projectId,
  onSelect,
}: {
  projectId: string;
  /** Opens the run's timeline. */
  onSelect: (run: ProjectTraceRun) => void;
}) {
  const traces = useProjectTraces(projectId);
  if (traces.isPending) {
    return (
      <div className="flex flex-col gap-2 p-4" role="status" aria-label="Loading the runs">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    );
  }
  if (traces.isError) {
    return (
      <EmptyState title="Could not load the runs" className="py-10">
        {errorText(traces.error)}
      </EmptyState>
    );
  }
  const { runs } = traces.data;
  if (runs.length === 0) {
    return (
      <EmptyState icon={<ListTree className="size-5" />} title="No AI runs yet" className="py-10">
        AI drafts, Advisor answers, reports, reviews and Architect searches appear here with their
        steps, model calls and cost.
      </EmptyState>
    );
  }
  return (
    <ul aria-label="Runs in this project" className="flex flex-col gap-2 p-4">
      {runs.map((run) => {
        const origin = ORIGIN_LABEL[run.origin];
        return (
          <li key={run.jobId}>
            <button
              type="button"
              onClick={() => onSelect(run)}
              className="flex w-full flex-col gap-1.5 rounded-lg border border-line bg-page/40 p-3 text-left text-xs outline-none hover:border-line-strong hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="flex w-full flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-medium text-text">{KIND_LABEL[run.kind]}</span>
                <Badge tone={STATUS_TONE[run.status]}>{STATUS_LABEL[run.status]}</Badge>
                {origin && <Badge tone={ORIGIN_TONE[run.origin]}>{origin}</Badge>}
                <span className="ml-auto text-subtle">
                  {run.startedAt ? relativeTime(run.startedAt) : 'Not started'}
                </span>
              </span>
              <span className="grid w-full grid-cols-2 gap-x-3 gap-y-0.5">
                <Fact label="Duration">{runDuration(run)}</Fact>
                {run.effort && (
                  <Fact label="AI effort">
                    {run.effort.slice(0, 1).toUpperCase() + run.effort.slice(1)}
                  </Fact>
                )}
                <Fact label="LLM calls">{count(run.llmCalls)}</Fact>
                <Fact label="Tokens">
                  {count(run.tokensIn)} in · {count(run.tokensOut)} out
                </Fact>
                <Fact label="LLM cost">{charge(run.llmCostMicroUsd)}</Fact>
                <Fact label="Engine runs">{count(run.engineRuns)}</Fact>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
