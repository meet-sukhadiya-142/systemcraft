import type {
  ArchitectureDoc,
  ConfirmedRequirement,
  SearchLock,
  SpaceRequest,
} from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { JobStateChip, jobsKeys, useJobState, useSubmitJob } from '@/features/jobs';
import { loadLabel, useScenarios } from '@/features/scenarios';
import { usePreviewBundle } from '@/shared/api/queries';
import { Button, cn, Input, Select, Spinner } from '@/shared/ui';
import { ArchitectTimeline } from './ArchitectTimeline';
import {
  type ArchitectInput,
  type AssistantPort,
  rememberSearch,
  requestSearch,
  useAssistant,
} from './store';

// AID-FR-18 (A§10.8.1): choose what to search from and what must stay, start the Architect, and follow it.

type Start = 'improve' | 'numbers' | 'describe';
const START: { value: Start; label: string }[] = [
  { value: 'improve', label: 'This design' },
  { value: 'numbers', label: 'From numbers' },
  { value: 'describe', label: 'From a description' },
];
type Scope = 'default' | NonNullable<SpaceRequest['preset']>;
const SCOPE: { value: Scope; label: string }[] = [
  { value: 'default', label: 'Changes and sizes of the whole design' },
  { value: 'i1_ingress', label: 'Only the entry path, every size kept' },
  { value: 'b10_01', label: 'Only the sizes of one container service' },
];

export function OptimisePanel({
  port,
  doc,
  requirement,
}: {
  port: AssistantPort;
  doc: ArchitectureDoc;
  requirement: ConfirmedRequirement | null;
}) {
  const { jobId, request } = useAssistant((s) => s.optimise);
  const effort = useAssistant((s) => s.effort);
  const submit = useSubmitJob();
  const client = useQueryClient();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handle = useJobState(jobId);
  const { state, record } = handle;
  const busy =
    sending || request !== null || (jobId !== null && !state?.done && handle.error === null);

  const send = async (input: ArchitectInput) => {
    setSending(true);
    setProblem(null);
    try {
      const { jobId: created } = await submit.mutateAsync({
        kind: 'architect',
        projectId: port.projectId,
        idempotencyKey: crypto.randomUUID(),
        // 'continue' and 'alternatives' keep the search's admitted effort; every new search sends one.
        input: input.mode === 'continue' ? input : { ...input, effort },
      });
      rememberSearch(created);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The search could not be started.');
      useAssistant.setState({ optimise: { jobId, request: null } });
    } finally {
      setSending(false);
    }
  };
  // "Fix", "Find the lowest cost" on a draft, "Continue search" and a new try all come in here, once each.
  const sendRef = useRef(send);
  sendRef.current = send;
  const taken = useRef<ArchitectInput | null>(null);
  useEffect(() => {
    if (!request || taken.current === request) return;
    taken.current = request;
    void sendRef.current(request);
  }, [request]);

  // The proposal is stored before the job ends, and the record is what Apply reads.
  const proposalRef = state?.proposalRef ?? null;
  const known = record?.proposal?.proposalId ?? null;
  useEffect(() => {
    if (jobId && proposalRef && proposalRef !== known)
      void client.invalidateQueries({ queryKey: jobsKeys.job(jobId), exact: true });
  }, [client, jobId, proposalRef, known]);

  return (
    <div className="space-y-4 p-4">
      {port.canEdit ? (
        <StartForm
          port={port}
          doc={doc}
          requirement={requirement}
          busy={busy}
          onStart={requestSearch}
          onProblem={setProblem}
        />
      ) : (
        <p className="text-sm text-muted">Viewers can read a search but not start or apply one.</p>
      )}
      {problem && (
        <p role="alert" className="text-xs text-critical">
          {problem}
        </p>
      )}
      {jobId && <JobStateChip job={handle} readOnly={!port.canEdit} />}
      {jobId && state && (
        <ArchitectTimeline
          key={jobId}
          state={state}
          job={record}
          port={port}
          doc={doc}
          requirementRev={requirement?.rev ?? null}
        />
      )}
    </div>
  );
}

const LOCKED: SearchLock['what'][] = ['variant', 'tier', 'count'];

function StartForm({
  port,
  doc,
  requirement,
  busy,
  onStart,
  onProblem,
}: {
  port: AssistantPort;
  doc: ArchitectureDoc;
  requirement: ConfirmedRequirement | null;
  busy: boolean;
  onStart: (input: ArchitectInput) => void;
  onProblem: (message: string | null) => void;
}) {
  const [start, setStart] = useState<Start>('improve');
  const [scope, setScope] = useState<Scope>('default');
  const [kept, setKept] = useState<string[]>([]);
  const [numbers, setNumbers] = useState({
    rps: String(doc.workload.rps),
    reads: String(Math.round(doc.workload.readShare * 100)),
    payloadKB: String(doc.workload.payloadKB),
    budget: String(doc.constraints.monthlyBudgetUsd),
    latency: String(doc.constraints.maxLatencyMs),
  });
  const load = useScenarios((s) => s.load);
  const capabilities = usePreviewBundle().data?.knowledge.capabilities;
  const musts = (requirement?.confirmed ? requirement.spec.capabilities : []).flatMap((c) =>
    c.level === 'must' ? [capabilities?.find((k) => k.id === c.id)?.label ?? c.id] : [],
  );
  const parsed = Object.values(numbers).map(Number);
  const usable =
    Object.values(numbers).every((v) => v.trim() !== '') &&
    parsed.every((v) => Number.isFinite(v) && v >= 0) &&
    Number(numbers.rps) > 0 &&
    Number(numbers.reads) <= 100;

  const begin = async () => {
    onProblem(null);
    if (start === 'describe') {
      useAssistant.getState().setDraft({ thenOptimise: true });
      useAssistant.setState({ tab: 'draft' });
      return;
    }
    if (start === 'numbers') {
      onStart({
        kind: 'architect',
        mode: 'from_numbers',
        workload: {
          rps: Number(numbers.rps),
          readShare: Number(numbers.reads) / 100,
          payloadKB: Number(numbers.payloadKB),
        },
        constraints: {
          monthlyBudgetUsd: Number(numbers.budget),
          maxLatencyMs: Number(numbers.latency),
          feasibilityMode: doc.constraints.feasibilityMode,
        },
      });
      return;
    }
    // The search starts from a stored, checked version, so what is on screen is saved first.
    const versionId = await port.save();
    if (!versionId) {
      onProblem('Your latest edits could not be saved yet. Try again.');
      return;
    }
    const locks = kept
      .filter((id) => doc.nodes.some((n) => n.id === id))
      .flatMap((nodeId) => LOCKED.map((what) => ({ nodeId, what })));
    const space: SpaceRequest = {
      ...(scope === 'default' ? {} : { preset: scope }),
      ...(locks.length > 0 ? { locks } : {}),
    };
    onStart({
      kind: 'architect',
      mode: 'improve',
      basis: port.basis(versionId),
      ...(Object.keys(space).length > 0 ? { space } : {}),
    });
  };
  const field = (key: keyof typeof numbers, label: string) => (
    <label className="space-y-1 text-xs text-muted">
      {label}
      <Input
        inputMode="decimal"
        value={numbers[key]}
        disabled={busy}
        onChange={(event) => setNumbers({ ...numbers, [key]: event.target.value })}
      />
    </label>
  );

  return (
    <form
      aria-label="Find the lowest cost"
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void begin();
      }}
    >
      <p className="text-[13px] text-muted">
        Finds the cheapest design that meets every target, and proves it for the changes it
        searches. Your design stays as it is until you apply the result.
      </p>
      <div role="radiogroup" aria-label="Start from" className="flex flex-wrap gap-1.5">
        {START.map(({ value, label }) => (
          <Button
            key={value}
            role="radio"
            aria-checked={start === value}
            size="sm"
            variant={start === value ? 'secondary' : 'ghost'}
            disabled={busy}
            onClick={() => setStart(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {start === 'improve' && (
        <>
          <p className="text-xs text-muted">
            At <span className="text-text">{loadLabel(load)}</span>, the traffic on screen.
            {musts.length > 0 && (
              <>
                {' '}
                Must keep: <span className="text-text">{musts.join(', ')}</span>.
              </>
            )}
          </p>
          <Select
            aria-label="What may change"
            size="sm"
            value={scope}
            options={SCOPE}
            disabled={busy}
            onValueChange={setScope}
          />
          <div className="space-y-1.5">
            <p className="text-xs text-muted">Leave these as they are:</p>
            <div role="group" aria-label="Leave as they are" className="flex flex-wrap gap-1.5">
              {doc.nodes.map((n) => {
                const on = kept.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => setKept(on ? kept.filter((id) => id !== n.id) : [...kept, n.id])}
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      on
                        ? 'border-accent/50 bg-accent/12 text-accent'
                        : 'border-line text-muted hover:text-text',
                    )}
                  >
                    {n.label}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
      {start === 'numbers' && (
        <div className="grid grid-cols-2 gap-2">
          {field('rps', 'Requests per second')}
          {field('reads', 'Reads, %')}
          {field('payloadKB', 'Payload, KB')}
          {field('budget', 'Budget, $ a month')}
          {field('latency', 'Slowest response, ms')}
        </div>
      )}
      {start === 'describe' && (
        <p className="text-xs text-muted">
          Describe the system on the next tab. The search starts when its draft is ready.
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        size="sm"
        disabled={busy || (start === 'numbers' && !usable)}
      >
        {busy && <Spinner className="size-3.5" />}
        {start === 'describe' ? 'Describe it' : 'Find the lowest cost'}
      </Button>
    </form>
  );
}
