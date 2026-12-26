import type { ArchitectureDoc, Finding } from '@systemcraft/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { JobStateChip, useJobState, useSubmitJob } from '@/features/jobs';
import { keys, useAiStatus, useMeta } from '@/shared/api/queries';
import { Badge, Button, cn, Skeleton, Spinner } from '@/shared/ui';
import { patchFinding, type ReviewTarget, useFindings } from './api';
import { Rendered } from './Rendered';
import { type AssistantPort, requestSearch, useAssistant } from './store';
import { randomUuid } from '@/shared/browser';

// AID-FR-20 to 25 (A§10.9): the reviewer's advice on one design. It changes nothing by itself: "Fix" starts an
// Architect job with the suggested change pinned, and "Dismiss" sets a finding aside.

const QUESTION: Readonly<Record<string, string>> = {
  J1: 'Consistency',
  J2: 'Safe to repeat',
  J3: 'Outside services',
  J4: 'No data loss',
  J5: 'Tenant isolation',
  J6: 'Security basics',
  J7: 'Effort to run',
  J8: 'Monitoring',
};
const SEVERITY = {
  error: { label: 'Serious', tone: 'critical', icon: CircleAlert },
  warn: { label: 'Warning', tone: 'warning', icon: TriangleAlert },
  info: { label: 'To check', tone: 'info', icon: Info },
} as const;

/** A change is about its component, or about the connection between the first two (AID-03 puts them first). */
export function pinnedOf(
  { fixMoveId, nodeIds }: Pick<Finding, 'fixMoveId' | 'nodeIds'>,
  doc: Pick<ArchitectureDoc, 'edges'>,
) {
  if (!fixMoveId) return null;
  if (fixMoveId !== 'make_async_via_queue')
    return nodeIds[0] ? { moveId: fixMoveId, targetIds: [nodeIds[0]] } : null;
  const edge = doc.edges.find((e) => e.source === nodeIds[0] && e.target === nodeIds[1]);
  return edge ? { moveId: fixMoveId, targetIds: [edge.id] } : null;
}

export function ReviewerFindings({
  port,
  doc,
  target,
  appliedVersionId = null,
}: {
  port: AssistantPort;
  /** The design under review, for the names of its components. */
  doc: ArchitectureDoc;
  target: ReviewTarget;
  /** The version a proposal became; its findings can be fixed only then. */
  appliedVersionId?: string | null;
}) {
  const client = useQueryClient();
  const meta = useMeta().data;
  const ai = useAiStatus();
  const submit = useSubmitJob();
  const effort = useAssistant((s) => s.effort);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const query = useFindings(port.projectId, target);
  const review = query.data?.review ?? null;
  const pending = review?.status === 'queued' || review?.status === 'running';
  const jobId = asked ?? (review && review.status !== 'succeeded' ? review.jobId : null);
  const handle = useJobState(jobId);
  const done = handle.state?.done ?? false;
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['projects', port.projectId, 'findings'] });

  // Its findings are stored before the job ends, so they are read again once.
  useEffect(() => {
    if (jobId && done)
      void client.invalidateQueries({ queryKey: ['projects', port.projectId, 'findings'] });
  }, [client, port.projectId, jobId, done]);

  const busy = starting || (jobId !== null && !done && (pending || asked !== null));
  const run = async () => {
    setStarting(true);
    setProblem(null);
    try {
      let of = target;
      if ('versionId' in target) {
        // A review reads a stored version, so what is on screen is saved first.
        const versionId = await port.save();
        if (!versionId) throw new Error('Your latest edits could not be saved yet. Try again.');
        of = { versionId };
        await client.invalidateQueries({ queryKey: keys.project(port.projectId), exact: true });
      }
      const created = await submit.mutateAsync({
        kind: 'review',
        projectId: port.projectId,
        idempotencyKey: randomUuid(),
        ...('versionId' in of
          ? { versionId: of.versionId, input: { kind: 'review', effort } }
          : { input: { kind: 'review', proposalId: of.proposalId, effort } }),
      });
      setAsked(created.jobId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The review could not be started.');
    } finally {
      setStarting(false);
    }
  };
  const setAside = useMutation({
    mutationFn: ({
      findingId,
      status,
    }: Pick<Finding, 'findingId'> & { status: 'open' | 'dismissed' }) =>
      patchFinding(findingId, { status }),
    onSuccess: refresh,
    onError: (error) => setProblem(error.message),
  });

  const findings = (query.data?.findings ?? []).filter((f) => f.source === 'reviewer');
  const open = findings.filter((f) => f.status !== 'dismissed');
  const dismissed = findings.filter((f) => f.status === 'dismissed');
  // Live calls wait until the routes are checked for the selected effort; simulated AI has none.
  const unready = ai.mode === 'live' && !(ai.efforts ?? []).includes(effort);
  const labelOf = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
  const card = (finding: Finding) => (
    <FindingCard
      key={finding.findingId}
      finding={finding}
      port={port}
      doc={doc}
      labelOf={labelOf}
      fixable={'versionId' in target ? target.versionId : appliedVersionId}
      pending={setAside.isPending}
      onStatus={(status) => setAside.mutate({ findingId: finding.findingId, status })}
    />
  );

  return (
    <section aria-label="Design review" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Design review</h3>
        {port.canEdit && (
          <Button
            size="sm"
            disabled={busy || unready}
            title={unready ? 'Not available at the selected AI effort' : undefined}
            onClick={() => void run()}
          >
            {busy && <Spinner className="size-3.5" />}
            {review || asked ? 'Review again' : 'Run review'}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        A second AI looks for weaknesses the checks cannot see. It is advice: it never changes a
        result.
        {meta && !meta.reviewAutoRun && ' Reviewer: on demand.'}
      </p>
      {jobId && !(done && handle.state?.status === 'succeeded') && (
        <JobStateChip job={handle} readOnly={!port.canEdit} />
      )}
      {done && handle.state?.error && handle.state.status !== 'succeeded' && (
        <p role="alert" className="text-xs text-critical">
          {handle.state.error.message}
        </p>
      )}
      {(problem ?? query.error?.message) && (
        <p role="alert" className="text-xs text-critical">
          {problem ?? query.error?.message}
        </p>
      )}
      {query.isPending && <Skeleton className="h-20" />}
      {query.data && !busy && findings.length === 0 && (
        <p className="text-xs text-muted">
          {review?.status === 'succeeded'
            ? 'Reviewed: no weakness found.'
            : 'This design has not been reviewed yet.'}
        </p>
      )}
      {open.length > 0 && <ul className="space-y-2">{open.map(card)}</ul>}
      {dismissed.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Dismissed ({dismissed.length})</summary>
          <ul className="mt-2 space-y-2">{dismissed.map(card)}</ul>
        </details>
      )}
    </section>
  );
}

function FindingCard({
  finding,
  port,
  doc,
  labelOf,
  fixable,
  pending,
  onStatus,
}: {
  finding: Finding;
  port: AssistantPort;
  doc: ArchitectureDoc;
  labelOf: (nodeId: string) => string;
  /** The version "Fix" improves, or null while the proposal is not applied. */
  fixable: string | null;
  pending: boolean;
  onStatus: (status: 'open' | 'dismissed') => void;
}) {
  const { label, tone, icon: Icon } = SEVERITY[finding.severity];
  const pinned = pinnedOf(finding, doc);
  const dismissed = finding.status === 'dismissed';
  return (
    <li
      className={cn(
        'space-y-2 rounded-xl border border-line bg-page/40 p-3',
        dismissed && 'opacity-70',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={tone}>
          <Icon className="size-3" aria-hidden /> {label}
        </Badge>
        <span className="font-medium text-text">{QUESTION[finding.item] ?? finding.item}</span>
        <span className="ml-auto text-subtle">
          Reviewed: {finding.target.kind === 'proposal' ? 'proposal' : 'saved version'}
        </span>
      </div>
      {typeof finding.message === 'string' ? (
        <p className="text-[13px] text-text">{finding.message}</p>
      ) : (
        <Rendered answer={finding.message} />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {finding.nodeIds.map((id) => (
          <Button
            key={id}
            size="sm"
            variant="outline"
            aria-label={`Show ${labelOf(id)}`}
            // A proposal's component is on the canvas only once it is applied.
            disabled={fixable === null}
            onClick={() => port.focusNode(id)}
          >
            {labelOf(id)}
          </Button>
        ))}
      </div>
      {port.canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {pinned && !dismissed && (
            <Button
              size="sm"
              disabled={fixable === null}
              onClick={() =>
                fixable &&
                requestSearch({
                  kind: 'architect',
                  mode: 'improve',
                  basis: port.basis(fixable),
                  pinnedMove: pinned,
                })
              }
            >
              Fix
            </Button>
          )}
          {pinned && !dismissed && fixable === null && (
            <span className="text-muted">Apply the proposal first</span>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => onStatus(dismissed ? 'open' : 'dismissed')}
          >
            {dismissed ? 'Bring back' : 'Dismiss'}
          </Button>
        </div>
      )}
    </li>
  );
}

/** The Review tab: the saved design on the canvas. */
export function ReviewPanel({
  port,
  doc,
  headVersionId,
}: {
  port: AssistantPort;
  doc: ArchitectureDoc;
  headVersionId: string | null;
}) {
  return (
    <div className="p-4">
      {headVersionId ? (
        <ReviewerFindings
          key={headVersionId}
          port={port}
          doc={doc}
          target={{ versionId: headVersionId }}
        />
      ) : (
        <Skeleton className="h-40" />
      )}
    </div>
  );
}
