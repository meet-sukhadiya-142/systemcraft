import type { ClarificationAnswers } from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { JobStateChip, jobsKeys, useJobState, useSubmitJob } from '@/features/jobs';
import { usePreviewBundle } from '@/shared/api/queries';
import { Button, Spinner } from '@/shared/ui';
import { useReport } from './api';
import { ClarificationForm } from './ClarificationForm';
import { DRAFT_EXAMPLES } from './examples';
import { ProposalCard } from './ProposalCard';
import { Rendered } from './Rendered';
import { RequirementBox, sendable } from './RequirementBox';
import { type AssistantPort, openAssistant, rememberDraft, useAssistant } from './store';

// AIA-FR-17 to 19: describe a system, answer what is missing, then review and apply the checked design.

export function DraftPanel({
  port,
  requirementRev,
}: {
  port: AssistantPort;
  requirementRev: number | null;
}) {
  const draft = useAssistant((s) => s.draft);
  const setDraft = useAssistant((s) => s.setDraft);
  const client = useQueryClient();
  const submit = useSubmitJob();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handle = useJobState(draft.jobId);
  const { state, record } = handle;
  const busy =
    saving || submit.isPending || (draft.jobId !== null && !state?.done && !handle.error);

  const sentAlready = draft.jobId !== null && draft.text === draft.sentText;
  const capabilities = usePreviewBundle().data?.knowledge.capabilities;

  const send = async (text: string, answers: ClarificationAnswers | null) => {
    if (busy || !sendable(text)) return;
    setSaving(true);
    setProblem(null);
    try {
      // The draft is made against the saved design, so what is on screen is saved first.
      const versionId = await port.save();
      if (!versionId) throw new Error('Your latest edits could not be saved yet. Try again.');
      const { jobId } = await submit.mutateAsync({
        kind: 'draft',
        projectId: port.projectId,
        versionId,
        idempotencyKey: crypto.randomUUID(),
        input: { kind: 'draft', requirement: text, ...(answers ? { answers } : {}) },
      });
      rememberDraft({ jobId, sentText: text, answers });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The draft could not be started.');
    } finally {
      setSaving(false);
    }
  };

  // "Describe it" typed the text on the start screen; its project has just opened.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!draft.autoSend) return;
    setDraft({ autoSend: false });
    void sendRef.current(draft.text, null);
  }, [draft.autoSend, draft.text, setDraft]);

  // The proposal is stored before its explanation, so it is fetched as soon as the stream names it.
  const proposalRef = state?.proposalRef ?? null;
  const known = record?.proposal?.proposalId ?? null;
  useEffect(() => {
    if (draft.jobId && proposalRef && proposalRef !== known) {
      void client.invalidateQueries({ queryKey: jobsKeys.job(draft.jobId), exact: true });
    }
  }, [client, draft.jobId, proposalRef, known]);

  const result = state?.done ? state.result : null;
  const clarification = result?.type === 'clarification' ? result.clarification : undefined;
  const report = useReport(result?.type === 'report' ? result.id : null);
  const failed =
    state?.done && !result && !record?.proposal && state.status !== 'cancelled'
      ? (state.error?.message ?? 'The draft did not finish.')
      : null;

  return (
    <div className="space-y-4 p-4">
      {port.canEdit ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft.text, null);
          }}
          className="space-y-3"
        >
          <RequirementBox
            label="Describe the system you need"
            placeholder="What it does, its traffic and its monthly budget. For example: flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month"
            value={draft.text}
            disabled={busy}
            onChange={(text) => setDraft({ text })}
            onSubmit={() => void send(draft.text, null)}
          />
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Examples">
            {DRAFT_EXAMPLES.map((example) => (
              <Button
                key={example.label}
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setDraft({ text: example.text })}
              >
                {example.label}
              </Button>
            ))}
          </div>
          <Button
            type="submit"
            variant={sentAlready ? 'secondary' : 'primary'}
            size={sentAlready ? 'sm' : 'md'}
            disabled={busy || !sendable(draft.text)}
          >
            {busy && <Spinner className="size-3.5" />}
            {sentAlready ? 'Draft again' : 'Draft the design'}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted">Viewers can read drafts but not start or apply them.</p>
      )}
      {problem && (
        <p role="alert" className="text-xs text-critical">
          {problem}
        </p>
      )}
      {draft.jobId && <JobStateChip job={handle} readOnly={!port.canEdit} />}
      {failed && (
        <p
          role="alert"
          className="rounded-lg border border-critical/40 bg-critical/8 p-3 text-xs text-text"
        >
          {failed} Your design has not changed.
        </p>
      )}
      {clarification && draft.jobId && port.canEdit && (
        <ClarificationForm
          key={draft.jobId}
          clarification={clarification}
          sourceJobId={draft.jobId}
          text={draft.sentText}
          pending={busy}
          labelOf={(id) => capabilities?.find((c) => c.id === id)?.label ?? id}
          onAnswer={(answers) => void send(draft.sentText, answers)}
        />
      )}
      {record?.proposal && (
        <ProposalCard
          key={record.jobId}
          job={record}
          state={state}
          port={port}
          requirementRev={requirementRev}
        />
      )}
      {record?.proposal && (
        <section aria-label="Explanation" className="space-y-1.5">
          <h3 className="text-sm font-semibold text-text">Why this design</h3>
          {report.data ? (
            <Rendered answer={report.data.narrative} />
          ) : (
            <p className="text-xs text-muted">
              {!state?.done || report.isFetching
                ? 'The explanation is being written. You can apply the design now.'
                : 'No explanation is available for this draft.'}
            </p>
          )}
          {record.proposal.state === 'applied' && (
            <Button variant="outline" size="sm" onClick={() => openAssistant('requirements')}>
              Review the requirements it assumed
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
