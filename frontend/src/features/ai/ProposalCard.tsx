import type { Job, Proposal } from '@systemcraft/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { type JobGate, type JobState, jobsKeys } from '@/features/jobs';
import { ExplainNumber, checkValue, evaluatePreview } from '@/features/results';
import { Badge, Button, Dialog, Skeleton, Spinner } from '@/shared/ui';
import { applyProposal } from './applyFlow';
import type { AssistantPort } from './store';

// AIA-FR-19: the checked proposal, with honest labels, and Apply. It is usable as soon as it is stored; the
// explanation may still be running.

type ProposalCheck = Proposal['checks'][number];
const CHECK_LABEL: Partial<Record<ProposalCheck['gate'], string>> = {
  G0: 'Figures of your text',
  G1: 'Design structure',
  G2: 'Design rules',
  G3: 'Targets',
  G4: 'Requirement coverage',
  G5: 'Best-practice checklist',
};
const METRIC = { throughput: 'Throughput', latency: 'Latency', budget: 'Budget' } as const;

function Checks({
  checks,
  gates,
}: {
  checks: readonly ProposalCheck[];
  gates: readonly JobGate[];
}) {
  return (
    <ul aria-label="Checks" className="space-y-1.5 text-xs">
      {checks.map(({ gate, status }) => {
        const details = gates.filter((g) => g.gate === gate).at(-1)?.details ?? [];
        const ok = status === 'pass';
        const label = CHECK_LABEL[gate] ?? gate;
        const row = (
          <span className="flex items-center gap-2">
            {ok ? (
              <CircleCheck className="size-3.5 shrink-0 text-healthy" aria-hidden />
            ) : (
              <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
            )}
            <span className="text-text">{label}</span>
            <span className="text-muted">
              {ok
                ? 'passed'
                : details.length > 0
                  ? `${details.length} ${details.length === 1 ? 'point' : 'points'} to review`
                  : 'points to review'}
            </span>
          </span>
        );
        return (
          <li key={gate}>
            {ok || details.length === 0 ? (
              row
            ) : (
              <details>
                <summary className="cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <span className="inline-flex align-middle">{row}</span>
                </summary>
                <ul className="mt-1 mb-2 ml-6 list-disc space-y-1 text-muted">
                  {details.map((d, i) => (
                    <li key={i} className="break-words">
                      {d.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const DRIFT = {
  design: 'The design was edited after this draft started. Applying replaces those edits.',
  requirement: 'The requirements changed after this draft started, so it answers the earlier ones.',
};

export function ProposalCard({
  job,
  state,
  port,
  requirementRev,
  outdated = false,
}: {
  job: Job;
  state: JobState | null;
  port: AssistantPort;
  /** The project's current requirement revision. */
  requirementRev: number | null;
  /** It was applied, and the canvas no longer shows it (undone or edited since). */
  outdated?: boolean;
}) {
  const proposal = job.proposal!;
  const { proposedVersionDoc: doc, versionOrigin, diffSummary } = proposal.readyToApply;
  const client = useQueryClient();
  const [applying, setApplying] = useState(false);
  const [drift, setDrift] = useState<('design' | 'requirement')[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The browser's engine is the server's: the same input gives the same bits.
  const checked = useQuery({
    queryKey: ['proposals', proposal.proposalId, 'result'],
    queryFn: async () => (await evaluatePreview({ doc })).result,
    staleTime: Infinity,
  });
  const result = checked.data?.valid ? checked.data : null;
  const runId = state?.engineRuns.find((r) => r.inputHash === result?.inputHash)?.runId;
  const feasible = result?.verdict.overall === 'FEASIBLE';
  // A verdict only covers the figures the design uses; the summary names the others.
  const partial = proposal.checks.some((c) => c.gate === 'G0' && c.status !== 'pass');
  const applied = proposal.state === 'applied';
  // AI-05: a draft is applied once on the server; after an undo (or later edits) its version can come back.
  const again = applied && outdated;

  const apply = async (confirmed: boolean) => {
    setApplying(true);
    setProblem(null);
    const outcome = await applyProposal(job, requirementRev, port, confirmed);
    setApplying(false);
    setDrift(outcome.status === 'drifted' ? outcome.changed : null);
    if (outcome.status === 'failed') setProblem(outcome.message);
    if (outcome.status !== 'applied') return;
    void client.invalidateQueries({ queryKey: jobsKeys.job(job.jobId), exact: true });
    toast.success('AI draft applied', {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: () =>
          void port
            .restore(outcome.previous)
            .catch((error: Error) =>
              toast.error('Could not undo the draft', { description: error.message }),
            ),
      },
    });
  };

  // The version the draft became holds its workload and targets too, so it is made the current design again.
  const applyAgain = async () => {
    setApplying(true);
    setProblem(null);
    try {
      if (proposal.appliedVersionId) await port.restore(proposal.appliedVersionId);
      else await port.edit(doc);
      toast.success('The draft is on the canvas again', {
        description: 'The design it replaced stays in the version history.',
      });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The draft could not be applied again.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <section
      aria-label="Proposed design"
      className="space-y-3 rounded-xl border border-line bg-page/40 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-text">Proposed design</h3>
        {result &&
          (feasible && partial ? (
            <Badge tone="warning">
              <TriangleAlert className="size-3" aria-hidden /> Not checked against every figure
            </Badge>
          ) : feasible ? (
            <Badge tone="healthy">
              <CircleCheck className="size-3" aria-hidden /> Valid and engine-verified
            </Badge>
          ) : (
            <Badge tone="critical">
              <CircleX className="size-3" aria-hidden /> As built — does not meet the target
            </Badge>
          ))}
        {versionOrigin === 'reference_template' && <Badge tone="info">Reference template</Badge>}
      </div>
      <p className="text-[13px] text-muted">{diffSummary}</p>
      {checked.isPending && <Skeleton className="h-14" />}
      {result && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {result.verdict.checks.map((check, i) => (
            <div key={i} className="contents">
              <dt className="text-muted">
                {METRIC[check.check]}
                {check.status !== 'UNAVAILABLE' && check.regime && check.regime !== 'baseline'
                  ? ` at ${check.regime}`
                  : ''}
              </dt>
              <dd className="flex flex-wrap items-center gap-1.5 text-text">
                {check.status === 'UNAVAILABLE' ? (
                  'unavailable'
                ) : (
                  <>
                    {runId ? (
                      <ExplainNumber
                        runId={runId}
                        pointer={check.evidencePointer}
                        label={`${METRIC[check.check]} ${checkValue(check.actual, check.unit)}`}
                      >
                        {checkValue(check.actual, check.unit)}
                      </ExplainNumber>
                    ) : (
                      <span className="font-mono tabular-nums">
                        {checkValue(check.actual, check.unit)}
                      </span>
                    )}
                    <span className="text-muted">limit {checkValue(check.target, check.unit)}</span>
                    <span className={check.status === 'PASS' ? 'text-healthy' : 'text-critical'}>
                      {check.status === 'PASS' ? 'met' : 'missed'}
                    </span>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer rounded text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent">
          {doc.nodes.length} components
        </summary>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {doc.nodes.map((n) => (
            <li key={n.id}>
              <Badge title={n.variant}>{n.label}</Badge>
            </li>
          ))}
        </ul>
      </details>
      <Checks checks={proposal.checks} gates={state?.gates ?? []} />
      {problem && (
        <p role="alert" className="text-xs text-critical">
          {problem}
        </p>
      )}
      {port.canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={applying || (proposal.state !== 'checked' && !again)}
            onClick={() => void (again ? applyAgain() : apply(false))}
          >
            {applying && <Spinner className="size-3" />}
            {again ? 'Apply it again' : applied ? 'Applied' : 'Apply to the canvas'}
          </Button>
          {(proposal.state === 'checked' || again) && (
            <span className="text-xs text-muted">
              {again
                ? 'Makes the version this draft became your design again; the current one stays in the history.'
                : 'Replaces the canvas as one step. You can undo it.'}
            </span>
          )}
        </div>
      )}
      <Dialog
        open={drift !== null}
        onOpenChange={(open) => !open && setDrift(null)}
        title="Something changed since this draft started"
        description={drift?.map((d) => DRIFT[d]).join(' ')}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDrift(null)}>
            Keep my design
          </Button>
          <Button variant="primary" disabled={applying} onClick={() => void apply(true)}>
            Apply anyway
          </Button>
        </div>
      </Dialog>
    </section>
  );
}
