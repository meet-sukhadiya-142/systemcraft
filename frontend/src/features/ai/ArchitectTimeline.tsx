import type { ArchitectureDoc, Job, StoredRun, ValidResult } from '@systemcraft/domain';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, CircleX, TriangleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { type JobState, jobsKeys } from '@/features/jobs';
import { ceiling, checkValue, ExplainNumber } from '@/features/results';
import { engineRunQuery } from '@/shared/api/queries';
import { ms } from '@/shared/format';
import { Badge, Button, Dialog, formatMoney, Skeleton, Spinner } from '@/shared/ui';
import { useCertificate, useCoverage, useReport, useSearchScope } from './api';
import {
  applyArchitect,
  candidateText,
  diffOf,
  reasonText,
  type Stale,
  switchText,
} from './architect';
import { DesignSketch } from './DesignSketch';
import { Outdated, useOutdated } from './Outdated';
import { Rendered } from './Rendered';
import { ReviewerFindings } from './ReviewerFindings';
import { type AssistantPort, requestSearch } from './store';

// AID-FR-17 to 19: the search as it runs, what it proved, and Apply. Only a certificate gives a result its label, and
// only a proven improvement can be applied.

const LIST = 40;

export function ArchitectTimeline({
  state,
  job,
  port,
  doc,
  requirementRev,
}: {
  state: JobState;
  job: Job | undefined;
  port: AssistantPort;
  /** The design on the canvas, for names while the search runs. */
  doc: ArchitectureDoc;
  requirementRev: number | null;
}) {
  const names = [...doc.nodes, ...(job?.proposal?.readyToApply.proposedVersionDoc.nodes ?? [])];
  const labelOf = (id: string) => names.find((n) => n.id === id)?.label ?? id;
  return (
    <div className="space-y-4">
      <Progress state={state} labelOf={labelOf} />
      {state.done && job && (
        <Outcome state={state} job={job} port={port} requirementRev={requirementRev} />
      )}
    </div>
  );
}

function Progress({ state, labelOf }: { state: JobState; labelOf: (id: string) => string }) {
  const { progress, candidates, engineRuns } = state;
  const best = candidates.filter(
    (c) =>
      c.decision === 'kept' && c.reasonCode === 'FEASIBLE_BEST' && c.costMicroUsd !== undefined,
  );
  // Both the search and the model's ideas report a best; only real steps down are shown.
  const steps = best.filter((c, i) =>
    best.slice(0, i).every((b) => (c.costMicroUsd ?? 0) < (b.costMicroUsd ?? 0)),
  );
  const cost = (c: (typeof best)[number]) => {
    const text = `${formatMoney(c.costMicroUsd ?? 0)}/mo`;
    const runId = engineRuns.find((r) => r.inputHash === c.inputHash)?.runId;
    return runId ? (
      <ExplainNumber runId={runId} pointer="/cost/totalMicroUsd" label="Monthly cost">
        {text}
      </ExplainNumber>
    ) : (
      <span className="font-mono tabular-nums">{text}</span>
    );
  };
  if (!progress && candidates.length === 0) return null;
  const share = progress?.total ? Math.min(1, progress.done / progress.total) : null;
  return (
    <section aria-label="Search" className="space-y-2 text-xs">
      {progress && (
        <div className="space-y-1">
          <div
            role="progressbar"
            aria-label="Designs covered"
            aria-valuemin={0}
            aria-valuemax={progress.total ?? undefined}
            aria-valuenow={progress.done}
            className="h-1.5 overflow-hidden rounded-full bg-tile"
          >
            <div
              className="h-full bg-accent"
              style={{ width: `${Math.round((share ?? 0) * 100)}%` }}
            />
          </div>
          <p className="text-muted">
            {progress.done.toLocaleString('en-US')}
            {progress.total !== null && ` of ${progress.total.toLocaleString('en-US')}`} designs
            covered
          </p>
        </div>
      )}
      {steps.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-text">
          <span className="text-muted">Best cost so far:</span>
          {steps.map((c, i) => (
            <span key={c.candidateId}>
              {i > 0 && <span className="mr-1.5 text-subtle">→</span>}
              {cost(c)}
            </span>
          ))}
        </p>
      )}
      {candidates.length > 0 && (
        <details open={!state.done}>
          <summary className="cursor-pointer text-muted">
            Designs tried ({candidates.length})
          </summary>
          <ol
            aria-label="Designs tried, newest first"
            className="mt-2 max-h-56 space-y-1.5 overflow-y-auto"
          >
            {candidates
              .slice(-LIST)
              .reverse()
              .map((c) => (
                <li key={c.candidateId} className="flex items-start gap-1.5">
                  {c.decision === 'kept' ? (
                    <CircleCheck
                      className="mt-0.5 size-3.5 shrink-0 text-healthy"
                      aria-label="Kept"
                    />
                  ) : c.decision === 'rejected' || c.decision === 'invalid' ? (
                    <CircleX
                      className="mt-0.5 size-3.5 shrink-0 text-critical"
                      aria-label="Rejected"
                    />
                  ) : (
                    <CircleDashed
                      className="mt-0.5 size-3.5 shrink-0 text-idle"
                      aria-label={c.decision}
                    />
                  )}
                  <span className="min-w-0 text-text">
                    {candidateText(c, labelOf)}
                    <span className="block text-muted">
                      {c.source === 'agent' && 'AI idea: '}
                      {c.source === 'pinned' && 'Suggested fix: '}
                      {reasonText(c)}
                      {c.costMicroUsd !== undefined && <> · {cost(c)}</>}
                    </span>
                  </span>
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}

const STALE: Record<Stale, string> = {
  design: 'Your design changed after this search started.',
  requirement: 'The requirements changed after this search started.',
  load: 'The traffic on screen is not the traffic this result was proven for.',
};

function Outcome({
  state,
  job,
  port,
  requirementRev,
}: {
  state: JobState;
  job: Job;
  port: AssistantPort;
  requirementRev: number | null;
}) {
  const { search } = state;
  const proposal = job.proposal;
  const report = useReport(state.result?.type === 'report' ? state.result.id : null);
  const coverage = useCoverage(search?.coverageId ?? null);
  const foundId =
    search?.status === 'OPTIMAL'
      ? search.winnerRunId
      : search?.status === 'INCOMPLETE'
        ? (search.bestVerifiedRunId ?? null)
        : null;
  const [before, after] = useQueries({
    queries: [job.baselineRunId, foundId].map((id) => ({
      ...engineRunQuery(id ?? ''),
      enabled: id !== null,
    })),
  });
  if (!search)
    return state.status === 'cancelled' ? null : (
      <p role="alert" className="text-sm text-critical">
        {state.error?.message ?? 'The search did not finish.'}
      </p>
    );

  // Everything was covered but no certificate exists: no verdict may be claimed.
  const uncertified = search.status === 'INCOMPLETE' && coverage.data?.complete === true;
  const improved = search.status === 'OPTIMAL' && proposal !== null;
  const {
    label,
    tone,
    icon: Icon,
  } = improved
    ? ({ label: 'Proven lowest cost', tone: 'healthy', icon: CircleCheck } as const)
    : search.status === 'OPTIMAL'
      ? ({ label: 'Proven: nothing cheaper', tone: 'healthy', icon: CircleCheck } as const)
      : search.status === 'INFEASIBLE'
        ? ({ label: 'Proven: no design fits', tone: 'critical', icon: CircleX } as const)
        : uncertified
          ? ({
              label: 'Coverage complete — verdict pending certificate',
              tone: 'warning',
              icon: TriangleAlert,
            } as const)
          : ({ label: 'Search not finished', tone: 'warning', icon: TriangleAlert } as const);
  const changed = before?.data && after?.data && after.data.runId !== before.data.runId;
  return (
    <section aria-label="Search result" className="space-y-3 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>
          <Icon className="size-3" aria-hidden /> {label}
        </Badge>
        {!improved && changed && (
          <span className="text-xs text-muted">Best design so far below</span>
        )}
      </div>
      {report.data ? (
        <Rendered answer={report.data.narrative} />
      ) : report.isFetching ? (
        <Skeleton className="h-16" />
      ) : (
        search.status === 'INCOMPLETE' && <p className="text-[13px] text-muted">{search.reason}</p>
      )}
      {changed && <BeforeAfter before={before.data} after={after.data} open={improved} />}
      {search.status === 'INCOMPLETE' && !uncertified && port.canEdit && (
        <div className="space-y-1">
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              requestSearch({ kind: 'architect', mode: 'continue', resumeOf: job.jobId })
            }
          >
            Continue search
          </Button>
          <p className="text-xs text-muted">Goes on where it stopped. It makes no AI call.</p>
        </div>
      )}
      {improved && proposal && (
        <Apply job={job} port={port} requirementRev={requirementRev} before={before?.data} />
      )}
      <Searched job={job} search={search} />
      {improved && proposal && (
        <ReviewerFindings
          port={port}
          doc={proposal.readyToApply.proposedVersionDoc}
          target={{ proposalId: proposal.proposalId }}
          appliedVersionId={proposal.appliedVersionId}
        />
      )}
    </section>
  );
}

const VERDICT = {
  FEASIBLE: 'Meets every target',
  INFEASIBLE: 'Misses a target',
  UNAVAILABLE: 'Cost unavailable',
} as const;

/** The two stored runs side by side; each figure opens its own run, and nothing is worked out here. */
function BeforeAfter({
  before,
  after,
  open,
}: {
  before: StoredRun;
  after: StoredRun;
  open: boolean;
}) {
  const diff = diffOf(before.input.doc, after.input.doc);
  const row = (title: string, cell: (result: ValidResult, runId: string) => ReactNode) => (
    <tr className="border-t border-line">
      <th scope="row" className="py-1.5 pr-2 text-left font-medium text-muted">
        {title}
      </th>
      <td className="px-2 py-1.5">{cell(before.result, before.runId)}</td>
      <td className="px-2 py-1.5">{cell(after.result, after.runId)}</td>
    </tr>
  );
  const link = (runId: string, pointer: string, label: string, text: string) => (
    <ExplainNumber
      runId={runId}
      pointer={pointer}
      label={`${runId === before.runId ? 'Original' : 'Proposed'} ${label}: ${text}`}
    >
      {text}
    </ExplainNumber>
  );
  return (
    <div className="space-y-3">
      <table className="w-full text-xs text-text">
        <caption className="sr-only">Original and proposed design</caption>
        <thead>
          <tr>
            <td />
            <th scope="col" className="px-2 pb-1 text-left font-medium">
              Original
            </th>
            <th scope="col" className="px-2 pb-1 text-left font-medium">
              Proposed
            </th>
          </tr>
        </thead>
        <tbody>
          {row('Targets', ({ verdict }) => VERDICT[verdict.overall])}
          {row('Monthly cost', ({ cost }, runId) =>
            cost.status === 'AVAILABLE'
              ? link(runId, '/cost/totalMicroUsd', 'monthly cost', formatMoney(cost.totalMicroUsd))
              : 'Unavailable',
          )}
          {row('Breaks at', ({ ceilings }, runId) =>
            link(runId, '/ceilings/breaksAtRps', 'breaks at', ceiling(ceilings.breaksAtRps)),
          )}
          {row('Slowest latency', ({ regimes }, runId) =>
            link(
              runId,
              '/regimes/baseline/latency/e2eMs',
              'slowest latency',
              ms(regimes.baseline.latency.e2eMs),
            ),
          )}
          {row('Checks', ({ verdict }, runId) => (
            <ul>
              {verdict.checks.map((c) =>
                c.status === 'UNAVAILABLE' ? null : (
                  <li key={`${c.check} ${c.regime ?? ''}`} className="text-muted">
                    {c.check}{' '}
                    {link(runId, c.evidencePointer, c.check, checkValue(c.actual, c.unit))}{' '}
                    {c.status === 'PASS' ? 'met' : 'missed'}
                  </li>
                ),
              )}
            </ul>
          ))}
        </tbody>
      </table>
      <details open={open} className="text-xs">
        <summary className="cursor-pointer text-text">What changes ({diff.lines.length})</summary>
        <ul aria-label="What changes" className="mt-1.5 list-inside list-disc space-y-1 text-muted">
          {diff.lines.map((line) => (
            <li key={line} className="break-words">
              {line}
            </li>
          ))}
        </ul>
        <div className="mt-2 grid gap-2">
          <DesignSketch doc={before.input.doc} title="Original" changed={diff.original} />
          <DesignSketch doc={after.input.doc} title="Proposed" changed={diff.proposed} />
        </div>
      </details>
    </div>
  );
}

function Apply({
  job,
  port,
  requirementRev,
  before,
}: {
  job: Job;
  port: AssistantPort;
  requirementRev: number | null;
  before: StoredRun | undefined;
}) {
  const proposal = job.proposal!;
  const doc = proposal.readyToApply.proposedVersionDoc;
  const client = useQueryClient();
  const [working, setWorking] = useState(false);
  const [stale, setStale] = useState<Stale[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const applied = proposal.state === 'applied';
  const outdated = useOutdated(
    port.projectId,
    applied ? proposal.appliedVersionId : job.destinationHeadVersionId,
  );

  const attempt = async (work: () => Promise<void>) => {
    setWorking(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work. Try again.');
    } finally {
      setWorking(false);
    }
  };
  const apply = () =>
    attempt(async () => {
      const outcome = await applyArchitect(job, requirementRev, port);
      if (outcome.status === 'failed') setProblem(outcome.message);
      else if (outcome.status === 'stale') setStale(outcome.changed);
      else {
        setPrevious(outcome.previous);
        await client.invalidateQueries({ queryKey: jobsKeys.job(job.jobId), exact: true });
      }
    });
  const undo = () =>
    attempt(async () => {
      if (previous) await port.restore(previous);
      setPrevious(null);
    });
  const rerun = () =>
    attempt(async () => {
      const versionId = await port.save();
      if (!versionId) throw new Error('Your latest edits could not be saved yet. Try again.');
      setStale(null);
      requestSearch({ kind: 'architect', mode: 'improve', basis: port.basis(versionId) });
    });
  const keepAsEdit = () =>
    attempt(async () => {
      await port.edit(doc);
      setStale(null);
      toast.success('Your edit — not certified, no savings claim', {
        description: 'The proposed design is on the canvas. Undo takes it back.',
      });
    });

  return (
    <div className="space-y-2">
      {problem && (
        <p role="alert" className="text-xs text-critical">
          {problem}
        </p>
      )}
      {outdated && (
        <Outdated
          action={
            port.canEdit && (
              <Button size="sm" disabled={working} onClick={() => void rerun()}>
                Search again
              </Button>
            )
          }
        >
          This result is about an earlier version of the design.
        </Outdated>
      )}
      {applied ? (
        <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-text">
          <CircleCheck className="size-3.5 text-healthy" aria-hidden /> Applied to your design
          {previous && (
            <Button size="sm" variant="ghost" disabled={working} onClick={() => void undo()}>
              Undo
            </Button>
          )}
          <span className="text-muted">The changes are listed above.</span>
        </p>
      ) : (
        port.canEdit &&
        proposal.state === 'checked' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={working} onClick={() => void apply()}>
              {working && <Spinner className="size-3" />} Apply to the canvas
            </Button>
            <span className="text-xs text-muted">One step. You can undo it.</span>
          </div>
        )
      )}
      <Dialog
        open={stale !== null}
        onOpenChange={(open) => !open && setStale(null)}
        title="This result no longer matches your design"
        description={`${(stale ?? []).map((s) => STALE[s]).join(' ')} The proof does not cover that, so it cannot be applied.`}
        className="w-[min(94vw,560px)]"
      >
        <div className="space-y-3">
          {before && (
            <ul
              aria-label="What the result would change"
              className="max-h-40 list-inside list-disc overflow-y-auto text-xs text-muted"
            >
              {diffOf(before.input.doc, doc).lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2">
            <Button variant="primary" disabled={working} onClick={() => void rerun()}>
              Re-run the Architect on the current design
            </Button>
            <Button disabled={working} onClick={() => void keepAsEdit()}>
              Save the proposed design as my edit
            </Button>
            <p className="text-xs text-muted">
              Your edit is not certified and makes no savings claim. It replaces what is on the
              canvas; you can undo it.
            </p>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

/** What the proof is about: the changes searched, what was left out, and how each design was settled. */
function Searched({ job, search }: { job: Job; search: NonNullable<JobState['search']> }) {
  const scope = useSearchScope(search.scopeId).data;
  const coverage = useCoverage(search.coverageId).data;
  const certificate = useCertificate(
    search.status === 'INCOMPLETE' ? null : search.certificateId,
  ).data;
  const nodes = job.proposal?.readyToApply.proposedVersionDoc.nodes ?? [];
  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.label ?? id;
  if (!scope || !coverage) return null;
  const { counts } = coverage;
  return (
    <details className="text-xs text-muted">
      <summary className="cursor-pointer text-text">What was searched</summary>
      <dl className="mt-1.5 space-y-1.5">
        <div>
          <dt className="font-medium">Changes</dt>
          <dd>
            {scope.space.switches.length === 0
              ? 'None: only sizes were searched.'
              : scope.space.switches.map((s) => switchText(s.switchId, labelOf)).join('; ')}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Sizes</dt>
          <dd>
            {scope.space.sizing.length === 0
              ? 'Kept as they are.'
              : scope.space.sizing
                  .map((s) => `${labelOf(s.nodeId)} (${s.choices.length} choices)`)
                  .join(', ')}
          </dd>
        </div>
        {scope.space.locks.length > 0 && (
          <div>
            <dt className="font-medium">Left as they are</dt>
            <dd>{[...new Set(scope.space.locks.map((l) => labelOf(l.nodeId)))].join(', ')}</dd>
          </div>
        )}
        {scope.space.omitted.length > 0 && (
          <div>
            <dt className="font-medium">Not searched</dt>
            <dd>
              <ul className="list-inside list-disc">
                {scope.space.omitted.map((o) => (
                  <li key={`${o.site} ${o.reason}`}>
                    {labelOf(o.site)}: {o.reason}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        <div>
          <dt className="font-medium">Designs</dt>
          <dd>
            {counts.evaluated} worked out, {counts.boundPruned} skipped because they could not win,{' '}
            {counts.duplicate} the same as another, {counts.excluded} against a requirement,{' '}
            {counts.unexplored} not reached.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Certificate</dt>
          <dd className="break-all">
            {certificate
              ? `${certificate.certificateId}, ${certificate.slices.length} ${certificate.slices.length === 1 ? 'part' : 'parts'}, checked again by code`
              : 'None: the search has not proven anything yet.'}
          </dd>
        </div>
      </dl>
    </details>
  );
}
