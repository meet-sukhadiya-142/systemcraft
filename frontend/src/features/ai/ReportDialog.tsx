import { type AiEffort, decisionReportDetailSchema } from '@systemcraft/domain';
import { useEffect, useRef, useState } from 'react';
import { JobStateChip, useJobState, useSubmitJob } from '@/features/jobs';
import { isApiError } from '@/shared/api/client';
import { Button, Dialog, Skeleton } from '@/shared/ui';
import { useReport } from './api';
import { jobEffort, useAssistant } from './store';
import { Rendered } from './Rendered';
import {
  closeReport,
  newestReport,
  rememberReport,
  type ReportTarget,
  useReportTarget,
} from './reportStore';
import { ReportView } from './ReportView';
import { randomUuid } from '@/shared/browser';

export interface ReportDialogProps {
  projectId: string;
  readOnly: boolean;
}

/** The report on screen: one an answer wrote, or the one of a comparison, written now if there is none yet. */
export function ReportDialog(props: ReportDialogProps) {
  const target = useReportTarget((s) => s.target);
  const [question, setQuestion] = useState<string>();
  if (!target) return null;
  const key = target.kind === 'stored' ? target.reportId : target.scenarioSetId;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && closeReport()}
      title="Decision report"
      description={question ?? 'What the comparison decides, and why.'}
      className="flex max-h-[min(90vh,900px)] w-[min(96vw,1100px)] flex-col"
      closeOnOutsideClick={false}
    >
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {target.kind === 'stored' ? (
          <Stored key={key} reportId={target.reportId} onQuestion={setQuestion} {...props} />
        ) : (
          <Written
            key={`${key} ${target.attempt}`}
            target={target}
            onQuestion={setQuestion}
            {...props}
          />
        )}
      </div>
    </Dialog>
  );
}

type Inner = ReportDialogProps & { onQuestion: (question: string) => void };

/** Asks for the comparison's report. The same comparison finds the same job, so opening it again costs nothing. */
function Written({
  target,
  ...props
}: Inner & { target: Extract<ReportTarget, { kind: 'comparison' }> }) {
  const { projectId, scenarioSetId, attempt } = target;
  const { mutateAsync } = useSubmitJob();
  // The effort a report was asked with is fixed for the attempt: changing the level while the
  // dialog is open must not spend again on the same comparison. "Try again" is a new attempt, so it
  // takes the level chosen by then.
  const asked = useRef<{ attempt: number; effort?: AiEffort }>({
    attempt,
    ...jobEffort(useAssistant.getState()),
  });
  if (asked.current.attempt !== attempt)
    asked.current = { attempt, ...jobEffort(useAssistant.getState()) };
  const effort = asked.current.effort;
  const [jobId, setJobId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Made once for this attempt, not in the effect: an effect that runs twice must find the same paid job.
  const [nonce] = useState(() => randomUuid());
  useEffect(() => {
    let left = false;
    const ask = (idempotencyKey: string) =>
      mutateAsync({
        kind: 'report',
        projectId,
        idempotencyKey,
        input: { kind: 'report', scenarioSetId, ...(effort ? { effort } : {}) },
      });
    const base = `report:${scenarioSetId}:${effort ?? 'default'}`;
    const askNew = () => {
      const key = `${base}:${nonce}`;
      rememberReport(base, key);
      return ask(key);
    };
    (attempt === 1 ? ask(newestReport(base)) : askNew())
      .catch((error: unknown) => {
        // The requirement changed since the first report, so this one is a new report.
        if (isApiError(error) && error.code === 'E_IDEMPOTENCY_CONFLICT') return askNew();
        throw error;
      })
      .then(
        (job) => !left && setJobId(job.jobId),
        (error: unknown) =>
          !left &&
          setProblem(error instanceof Error ? error.message : 'The report could not be started.'),
      );
    return () => {
      left = true;
    };
  }, [mutateAsync, projectId, scenarioSetId, attempt, effort, nonce]);

  const handle = useJobState(jobId);
  const { state } = handle;
  const reportId = state?.done && state.result?.type === 'report' ? state.result.id : null;
  const again = () => useReportTarget.setState({ target: { ...target, attempt: attempt + 1 } });
  const failure =
    problem ??
    handle.error?.message ??
    (state?.done && !reportId ? (state.error?.message ?? 'The report was not written.') : null);
  if (reportId) return <Stored reportId={reportId} onAgain={again} {...props} />;
  return (
    <div className="space-y-4 py-2">
      {jobId && <JobStateChip job={handle} readOnly={props.readOnly} />}
      {failure ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-critical">
            {failure}
          </p>
          <Button size="sm" onClick={again}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted">
            Writing the report from the stored comparison…
          </p>
          <Skeleton className="h-40" />
        </>
      )}
    </div>
  );
}

function Stored({
  reportId,
  projectId,
  readOnly,
  onQuestion,
  onAgain,
}: Inner & { reportId: string; onAgain?: () => void }) {
  const report = useReport(reportId);
  const question = report.data?.question;
  useEffect(() => {
    if (question) onQuestion(question);
  }, [question, onQuestion]);
  if (report.isPending) return <Skeleton className="h-40" />;
  if (report.isError)
    return (
      <p role="alert" className="text-sm text-critical">
        {report.error.message}
      </p>
    );
  const { jobId } = report.data;
  const job = jobId ? <JobStateChip jobId={jobId} readOnly={readOnly} /> : null;
  const detail = decisionReportDetailSchema.safeParse(report.data);
  // Other jobs store plain text as a report; there is no comparison to show with it.
  if (!detail.success)
    return (
      <div className="space-y-4">
        {job}
        <Rendered answer={report.data.narrative} />
      </div>
    );
  return <ReportView report={detail.data} projectId={projectId} job={job} onAgain={onAgain} />;
}
