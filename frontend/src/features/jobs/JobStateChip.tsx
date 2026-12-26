import { Ban, CircleCheck, CircleSlash, CircleX, Clock, TriangleAlert, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { isApiError } from '@/shared/api/client';
import { Badge, Button, Spinner, cn } from '@/shared/ui';
import { ORIGIN_LABEL, ORIGIN_TONE, type Tone, charge } from './labels';
import { type JobHandle, type JobState, useJobState } from './sse/jobStore';

// Module 08 JOB-04: one job's state as text (never colour alone), its origin and AI charge, and a
// keyboard-reachable Cancel. Pass `jobId` to follow a job, or the `job` handle of a `useJobState` you
// already hold, so one job is streamed once.

export type JobStateChipProps = { readOnly?: boolean; className?: string } & (
  { jobId: string; job?: never } | { job: JobHandle; jobId?: never }
);

interface Look {
  label: string;
  tone: Tone;
  icon: ReactNode;
  detail?: string;
}

const ICON = 'size-3';

function progressText(progress: JobState['progress']): string | undefined {
  if (!progress) return undefined;
  const done = progress.total === null ? `${progress.done}` : `${progress.done}/${progress.total}`;
  return progress.unit ? `${done} ${progress.unit}` : done;
}

function lookOf(state: JobState): Look {
  const code = state.error?.code;
  if (code === 'E_RATES_UNCONFIRMED') {
    return {
      label: 'Paid AI unavailable (rates unconfirmed)',
      tone: 'warning',
      icon: <Wallet className={ICON} aria-hidden />,
    };
  }
  if (code === 'E_BUDGET_BLOCKED') {
    return {
      label: 'Blocked by budget',
      tone: 'warning',
      icon: <Wallet className={ICON} aria-hidden />,
    };
  }
  switch (state.status) {
    case 'queued':
      return { label: 'Queued', tone: 'neutral', icon: <Clock className={ICON} aria-hidden /> };
    case 'running':
      return state.cancelRequested
        ? { label: 'Cancelling…', tone: 'neutral', icon: <Spinner className={ICON} /> }
        : {
            label: 'Running',
            tone: 'info',
            icon: <Spinner className={ICON} />,
            detail:
              [state.stage?.label, progressText(state.progress)].filter(Boolean).join(' · ') ||
              undefined,
          };
    case 'succeeded':
      return {
        label: 'Succeeded',
        tone: 'healthy',
        icon: <CircleCheck className={ICON} aria-hidden />,
      };
    case 'degraded':
      return {
        label: state.search?.status === 'INCOMPLETE' ? 'Not finished' : 'Degraded',
        tone: 'warning',
        icon: <TriangleAlert className={ICON} aria-hidden />,
        detail: state.error?.message,
      };
    case 'failed':
      return { label: 'Failed', tone: 'critical', icon: <CircleX className={ICON} aria-hidden /> };
    case 'blocked':
      return {
        label: 'Blocked',
        tone: 'warning',
        icon: <Ban className={ICON} aria-hidden />,
        detail: state.error?.message,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        tone: 'neutral',
        icon: <CircleSlash className={ICON} aria-hidden />,
      };
  }
}

function ChipView({
  handle,
  readOnly = false,
  className,
}: {
  handle: JobHandle;
  readOnly?: boolean;
  className?: string;
}) {
  const { state, error } = handle;
  const base = cn('inline-flex flex-wrap items-center gap-1.5 text-xs', className);
  if (!state) {
    return (
      <span role="status" className={cn(base, 'text-muted')}>
        {error ? (
          isApiError(error) && error.status === 404 ? (
            'Job not found'
          ) : (
            `Could not load the job: ${error.message}`
          )
        ) : (
          <>
            <Spinner className={ICON} /> Loading the job…
          </>
        )}
      </span>
    );
  }
  const look = lookOf(state);
  const origin = ORIGIN_LABEL[state.origin];
  const canCancel = !readOnly && !state.done && !state.cancelRequested;
  return (
    <div className={base} data-job-status={state.status}>
      <span role="status" aria-live="polite" className="inline-flex flex-wrap items-center gap-1.5">
        <Badge tone={look.tone}>
          {look.icon}
          {look.label}
        </Badge>
        {look.detail && <span className="text-muted">{look.detail}</span>}
        {origin && <Badge tone={ORIGIN_TONE[state.origin]}>{origin}</Badge>}
        {state.status !== 'queued' && (
          <span className="text-muted">
            AI charge{' '}
            <span className="font-mono text-text tabular-nums">
              {charge(state.llmCostMicroUsd)}
            </span>
          </span>
        )}
      </span>
      {canCancel && (
        <Button
          variant="ghost"
          size="sm"
          aria-label="Cancel this job"
          disabled={handle.cancelPending}
          onClick={handle.cancel}
        >
          {handle.cancelPending && <Spinner className={ICON} />}
          Cancel
        </Button>
      )}
    </div>
  );
}

function OwnJobChip({
  jobId,
  readOnly,
  className,
}: {
  jobId: string;
  readOnly?: boolean;
  className?: string;
}) {
  const handle = useJobState(jobId);
  return <ChipView handle={handle} readOnly={readOnly} className={className} />;
}

export function JobStateChip(props: JobStateChipProps) {
  return props.job ? (
    <ChipView handle={props.job} readOnly={props.readOnly} className={props.className} />
  ) : (
    <OwnJobChip jobId={props.jobId} readOnly={props.readOnly} className={props.className} />
  );
}
