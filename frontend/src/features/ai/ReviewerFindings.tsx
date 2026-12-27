import type { ArchitectureDoc, Finding } from '@systemcraft/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { JobStateChip, useJobState, useSubmitJob } from '@/features/jobs';
import { keys, useAiStatus, useMeta } from '@/shared/api/queries';
import { Badge, Button, cn, Skeleton, Spinner } from '@/shared/ui';
import { patchFinding, type ReviewTarget, useFindings } from './api';
import { Rendered } from './Rendered';
import { RuleFindings, RuleSummary } from './RuleFindings';
import {
  type AssistantPort,
  jobEffort,
  requestSearch,
  suggestQuestion,
  useAssistant,
} from './store';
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

/** What a finding says, without its sources. */
const wordsOf = ({ message }: Pick<Finding, 'message'>): string =>
  typeof message === 'string'
    ? message
    : message.segments
        .map((s) => (s.kind === 'text' ? s.text : s.kind === 'citation' ? '' : s.display))
        .join('');

/** "1 serious, 2 warnings, 3 to check": what is open, the most serious first. */
export function countsOf(findings: readonly Pick<Finding, 'severity'>[]): string {
  const count = (severity: Finding['severity']) =>
    findings.filter((f) => f.severity === severity).length;
  const [serious, warnings, checks] = [count('error'), count('warn'), count('info')];
  return [
    ...(serious ? [`${serious} serious`] : []),
    ...(warnings ? [`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`] : []),
    ...(checks ? [`${checks} to check`] : []),
  ].join(', ');
}

/** What a review said, whatever its order, IDs and what people decided about it since. */
const signatureOf = (findings: readonly Finding[]): string =>
  findings
    .filter((f) => f.source === 'reviewer')
    .map((f) => `${f.item} ${f.severity} ${[...f.nodeIds].sort().join()} ${wordsOf(f)}`)
    .sort()
    .join('\n');

/** The question Ask gets about a finding; well below its limit of 2,000 characters. */
export const fixQuestion = (finding: Pick<Finding, 'message'>): string =>
  `How do I fix this in my design? ${[...wordsOf(finding)].slice(0, 1500).join('')}`;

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
  /** What the review before this one said, and whether it was of this very version. */
  const [last, setLast] = useState<{ said: string; unchanged: boolean } | null>(null);
  const query = useFindings(port.projectId, target);
  const review = query.data?.review ?? null;
  // Edits make a new version; what the last review said is kept until the design is reviewed again.
  const earlier = query.data?.earlierVersionId !== undefined;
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
      const level = jobEffort(useAssistant.getState());
      const created = await submit.mutateAsync({
        kind: 'review',
        projectId: port.projectId,
        idempotencyKey: randomUuid(),
        ...('versionId' in of
          ? { versionId: of.versionId, input: { kind: 'review', ...level } }
          : { input: { kind: 'review', proposalId: of.proposalId, ...level } }),
      });
      setLast(
        review?.status === 'succeeded' || earlier
          ? { said: signatureOf(query.data?.findings ?? []), unchanged: !earlier }
          : null,
      );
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
    }: Pick<Finding, 'findingId'> & { status: Finding['status'] }) =>
      patchFinding(findingId, { status }),
    onSuccess: refresh,
    onError: (error) => setProblem(error.message),
  });

  const findings = (query.data?.findings ?? []).filter((f) => f.source === 'reviewer');
  const open = findings.filter((f) => f.status === 'open');
  const finished = findings.filter((f) => f.status === 'fixed');
  const dismissed = findings.filter((f) => f.status === 'dismissed');
  // Asked again and answered the same: said out loud, or the button seems to do nothing.
  const repeated =
    last !== null &&
    asked !== null &&
    done &&
    handle.state?.status === 'succeeded' &&
    review?.jobId === asked &&
    !earlier &&
    signatureOf(findings) === last.said;
  // Live calls wait until the routes are checked for the selected effort; simulated AI has none.
  const unready = ai.mode === 'live' && !(ai.efforts ?? []).includes(effort);
  const labelOf = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? null;
  const card = (finding: Finding) => (
    <FindingCard
      key={finding.findingId}
      finding={finding}
      port={port}
      doc={doc}
      labelOf={labelOf}
      earlier={earlier}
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
            {review || asked || earlier ? 'Review again' : 'Run review'}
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
      {earlier && !busy && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-text">
          {findings.length > 0
            ? 'The design has changed since this review. Its findings are kept; review again to check the changes.'
            : 'An earlier version was reviewed and no weakness was found. The design has changed since; review again to check it.'}
        </p>
      )}
      {repeated && (
        <p role="status" className="text-xs text-muted">
          Reviewed again: the result is the same as last time.
          {last?.unchanged && ' The design has not changed since then.'}
          {meta?.aiMode === 'live' && handle.state?.llmCostMicroUsd === 0 && ' It cost nothing.'}
        </p>
      )}
      {!busy && open.length > 0 && (
        <p className="text-[13px] font-medium text-text">{countsOf(open)}</p>
      )}
      {query.isPending && <Skeleton className="h-20" />}
      {query.data && !busy && !earlier && findings.length === 0 && (
        <p className="text-xs text-muted">
          {review?.status === 'succeeded'
            ? 'Reviewed: no weakness found.'
            : 'This design has not been reviewed yet.'}
        </p>
      )}
      {open.length > 0 && <ul className="space-y-2">{open.map(card)}</ul>}
      {finished.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Done ({finished.length})</summary>
          <ul className="mt-2 space-y-2">{finished.map(card)}</ul>
        </details>
      )}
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
  earlier,
  fixable,
  pending,
  onStatus,
}: {
  finding: Finding;
  port: AssistantPort;
  doc: ArchitectureDoc;
  /** The component's name, or null when it is no longer in the design. */
  labelOf: (nodeId: string) => string | null;
  /** The review is of a version before the one on the canvas. */
  earlier: boolean;
  /** The version "Fix" improves, or null while the proposal is not applied. */
  fixable: string | null;
  pending: boolean;
  onStatus: (status: Finding['status']) => void;
}) {
  const { label, tone, icon: Icon } = SEVERITY[finding.severity];
  const pinned = pinnedOf(finding, doc);
  // Dismissed or done: put away, and it can be taken back.
  const away = finding.status !== 'open';
  const present = finding.nodeIds.every((id) => labelOf(id) !== null);
  return (
    <li
      className={cn('space-y-2 rounded-xl border border-line bg-page/40 p-3', away && 'opacity-70')}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={tone}>
          <Icon className="size-3" aria-hidden /> {label}
        </Badge>
        <span className="font-medium text-text">{QUESTION[finding.item] ?? finding.item}</span>
        <span className="ml-auto text-subtle">
          Reviewed:{' '}
          {earlier
            ? 'earlier version'
            : finding.target.kind === 'proposal'
              ? 'proposal'
              : 'saved version'}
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
            aria-label={`Show ${labelOf(id) ?? id}`}
            title={labelOf(id) === null ? 'No longer in the design' : undefined}
            // A proposal's component is on the canvas only once it is applied.
            disabled={fixable === null || labelOf(id) === null}
            onClick={() => port.focusNode(id)}
          >
            {labelOf(id) ?? `${id} (removed)`}
          </Button>
        ))}
      </div>
      {port.canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {pinned && !away && present && (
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
          {pinned && !away && fixable === null && (
            <span className="text-muted">Apply the proposal first</span>
          )}
          {!away && (
            <>
              {/* Ask answers about the saved design, so a proposal is asked about once it is applied. */}
              {fixable !== null && (
                <Button
                  size="sm"
                  variant="outline"
                  title="Opens Ask with this question filled in. Nothing is sent until you press Ask."
                  onClick={() => suggestQuestion(fixQuestion(finding))}
                >
                  How do I solve this?
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                title="For work done outside this diagram, such as in your code"
                onClick={() => onStatus('fixed')}
              >
                Mark as done
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => onStatus(away ? 'open' : 'dismissed')}
          >
            {away ? 'Bring back' : 'Dismiss'}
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
        <div className="space-y-5">
          <RuleSummary port={port} versionId={headVersionId} />
          <ReviewerFindings
            key={headVersionId}
            port={port}
            doc={doc}
            target={{ versionId: headVersionId }}
          />
          <RuleFindings port={port} doc={doc} versionId={headVersionId} />
        </div>
      ) : (
        <Skeleton className="h-40" />
      )}
    </div>
  );
}
