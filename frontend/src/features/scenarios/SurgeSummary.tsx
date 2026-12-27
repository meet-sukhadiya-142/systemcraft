import type { ScenarioSet, SizingChoice, SurgeOutcome } from '@systemcraft/domain';
import { ArrowRight, FileText, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { DeltaChip, dimension, explainRunNumber, HEALTH, percent } from '@/features/results';
import { Badge, Button, formatMoney, MoneyLink, Spinner } from '@/shared/ui';
import { loadLabel } from './load';
import { computeSurge, type EditorPort, useScenarios } from './store';

const SURVIVAL = {
  found: { label: 'Found', tone: 'healthy', hint: 'Every size of this design was covered.' },
  best_found: {
    label: 'Best found',
    tone: 'warning',
    hint: 'The cheapest size found; not every size was checked.',
  },
  not_found: {
    label: 'Not found',
    tone: 'critical',
    hint: 'No size checked survives this load.',
  },
  unavailable: {
    label: 'Unavailable',
    tone: 'warning',
    hint: 'A price is missing, so the cost is not known.',
  },
} as const satisfies Record<SurgeOutcome['survival']['status'], unknown>;

type NodeProps = { labelOf: (nodeId: string) => string; onFocusNode: (nodeId: string) => void };

/** What the chosen surge breaks and what surviving it costs, from the server's stored set. */
export function SurgeSummary({
  editor,
  currentVersionId,
  onReport,
  ...node
}: NodeProps & {
  editor: EditorPort;
  /** The version the canvas shows, or null while it has unsaved edits. */
  currentVersionId: string | null;
  /** Asks for the decision report of the stored set (module 13). */
  onReport?: (set: ScenarioSet) => void;
}) {
  const load = useScenarios((s) => s.load);
  const { status, set, error } = useScenarios((s) => s.surge);
  if (load.multiplier === 1) return null;
  const compute = (label: string) => (
    <Button size="sm" onClick={() => void computeSurge(editor)}>
      <RotateCw className="size-3.5" aria-hidden /> {label}
    </Button>
  );

  return (
    <section
      aria-label="Surge summary"
      className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-tile/50 px-3 py-2 text-xs"
    >
      <span className="font-medium text-text">At {loadLabel(load)}</span>
      {!editor.canStore && (
        <span className="text-muted">
          You can view this load. The cost to survive it needs edit access.
        </span>
      )}
      <span role="status" className="contents">
        {status === 'running' && (
          <span className="flex items-center gap-1.5 text-muted">
            <Spinner className="size-3.5" /> Working out what it costs to survive…
          </span>
        )}
      </span>
      {status === 'error' && (
        <>
          <span role="alert" className="text-critical">
            {error}
          </span>
          {compute('Try again')}
        </>
      )}
      {set?.surge && <Outcome set={set} surge={set.surge} {...node} />}
      {set && onReport && editor.canStore && (
        <Button size="sm" onClick={() => onReport(set)}>
          <FileText className="size-3.5" aria-hidden /> Generate decision report
        </Button>
      )}
      {set && set.versionId !== currentVersionId && (
        <span className="flex items-center gap-2 text-warning">
          From before your latest edits {compute('Recompute')}
        </span>
      )}
    </section>
  );
}

const load = (rho: number | 'unbounded') => (rho === 'unbounded' ? 'no capacity' : percent(rho));

const COUNTS = ['replicas', 'shards', 'partitions', 'consumers'] as const;
const sizeText = (choice: SizingChoice) =>
  [
    choice.tier?.split('.').at(-1),
    ...COUNTS.flatMap((name) =>
      choice[name] ? [`${choice[name]} ${choice[name] === 1 ? name.slice(0, -1) : name}`] : [],
    ),
    ...(choice.provisionedUnits ? ['new provisioned capacity'] : []),
  ]
    .filter(Boolean)
    .join(', ');

function Outcome({
  set,
  surge: { survival, newBottlenecks },
  labelOf,
  onFocusNode,
}: NodeProps & { set: ScenarioSet; surge: SurgeOutcome }) {
  const survivor = set.options.find((o) => o.kind === 'survival');
  const survives = survival.absoluteMicroUsd !== null;
  const delta = set.comparison.deltas.find(
    (d) => d.metric === 'monthlyCost' && d.toOptionId === survivor?.optionId,
  );
  const [from, to] = delta?.operands ?? [];
  const notes = [...new Set(set.options.flatMap((o) => (o.kind === 'next_action' ? [] : o.notes)))];
  const { label, tone, hint } = SURVIVAL[survival.status];

  return (
    <>
      <Part title="New bottlenecks">
        {newBottlenecks.length === 0 && <span className="text-text">None</span>}
        {newBottlenecks.map((b) => (
          <button
            key={b.nodeId}
            type="button"
            onClick={() => onFocusNode(b.nodeId)}
            title={`${HEALTH[b.from].label} to ${HEALTH[b.to].label}, limited by ${dimension(b.dimension)}`}
            className="inline-flex items-center gap-1 rounded border border-critical/40 bg-critical/10 px-1.5 py-0.5 text-text outline-none hover:bg-critical/20 focus-visible:ring-2 focus-visible:ring-accent"
          >
            {labelOf(b.nodeId)}
            <span className="font-mono text-muted tabular-nums">{load(b.rhoFrom)}</span>
            <ArrowRight className="size-3 text-muted" aria-label="to" />
            <span className="font-mono tabular-nums">{load(b.rhoTo)}</span>
          </button>
        ))}
      </Part>
      <Part title="Cost to survive">
        {survival.absoluteMicroUsd !== null && survivor?.runId && (
          <MoneyLink
            microUsd={survival.absoluteMicroUsd}
            suffix="/mo"
            label="Cost to survive"
            onExplain={() => explainRunNumber(survivor.runId!, '/cost/totalMicroUsd')}
            className="font-medium text-text"
          />
        )}
        {survives && delta?.value != null && from && to && (
          <DeltaChip
            display={`${delta.value > 0 ? '+' : ''}${formatMoney(delta.value)}`}
            pointer={to.pointer}
            runId={to.runId}
            vsRunId={from.runId}
            label="Change from the saved workload"
          />
        )}
        {survival.windowOnlyMicroUsd !== null && survival.windowOnlyMicroUsd > 0 && (
          <span className="text-muted">
            {formatMoney(survival.windowOnlyMicroUsd)} of it only for the burst
          </span>
        )}
        <Badge title={hint} tone={tone}>
          {label}
        </Badge>
      </Part>
      {survives && survivor?.patch && survivor.patch.sizing.length > 0 && (
        <Part title="Sizes needed">
          {survivor.patch.sizing.map((choice) => (
            <button
              key={choice.nodeId}
              type="button"
              onClick={() => onFocusNode(choice.nodeId)}
              className="rounded text-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
            >
              {labelOf(choice.nodeId)}: {sizeText(choice)}
            </button>
          ))}
        </Part>
      )}
      {notes.length > 0 && (
        <Part title="Notes">
          <span className="text-warning">{notes.join('; ')}</span>
        </Part>
      )}
    </>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    <span className="text-subtle">{title}</span>
    {children}
  </div>
);
