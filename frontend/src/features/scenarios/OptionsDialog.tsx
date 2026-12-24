import type {
  ArchitectureDoc,
  Bundles,
  ConfirmedRequirement,
  MoveId,
  PolicyContext,
  PreviewBundle,
  ScenarioOption,
  ScenarioSet,
  SwapTarget,
} from '@systemcraft/domain';
import { policyFor, swapGuard } from '@systemcraft/knowledge';
import { Ban, Plus, RotateCw, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { usePreviewBundle, useVersions } from '@/shared/api/queries';
import { rps } from '@/shared/format';
import { Button, Dialog, EmptyState, Select, Spinner } from '@/shared/ui';
import { applyOption } from './apply';
import { CompareTable, DeltaValue } from './CompareTable';
import { loadLabel } from './load';
import {
  changesDesign,
  isCurrent,
  isPicked,
  isReadyToRun,
  loadOf,
  MAX_OPTIONS,
  nameOf,
  openOptions,
  openSwap,
  type Picked,
  refOf,
  runOptions,
  type Subject,
  swapChoices,
  togglePick,
  useOptions,
} from './options';
import { type EditorPort, useScenarios } from './store';

export interface OptionsDialogProps {
  doc: ArchitectureDoc;
  /** The confirmed requirement, whose traits can block a swap. */
  requirement: ConfirmedRequirement | null;
  /** The version the canvas shows, or null while it has unsaved edits. */
  savedHead: string | null;
  labelOf: (nodeId: string) => string;
  editor: EditorPort;
}

/** Scale one component, swap it, or compare chosen options, all at the load the user is viewing (SCN-10, SCN-11). */
export function OptionsDialog({
  doc,
  requirement,
  savedHead,
  labelOf,
  editor,
}: OptionsDialogProps) {
  const { subject, status, set, error, picked } = useOptions();
  const load = useScenarios((s) => s.load);
  const bundle = usePreviewBundle().data;

  useEffect(() => {
    if (status === 'idle') void runOptions(editor);
  }, [status, subject, picked, editor]);

  if (!subject) return null;
  const recompute = (label: string) => (
    <Button size="sm" onClick={() => void runOptions(editor)}>
      <RotateCw className="size-3.5" aria-hidden /> {label}
    </Button>
  );
  const waiting = !isReadyToRun({ subject, picked });

  return (
    <Dialog
      open
      onOpenChange={() => openOptions(null)}
      closeOnOutsideClick={false}
      title={titleOf(subject, doc, labelOf)}
      description={
        set
          ? `Every option at ${loadLabel(loadOf(set))}, ${rps(set.basis.effectiveWorkload.rps)} requests per second.`
          : `Every option is worked out at ${loadLabel(load)}.`
      }
      className="flex max-h-[min(90vh,860px)] w-[min(96vw,1100px)] flex-col"
    >
      <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
        {subject.kind === 'compare' && <Picks projectId={editor.projectId} picked={picked} />}
        {subject.kind === 'swap' && !subject.target && bundle && (
          <SwapMenu
            doc={doc}
            subject={subject}
            policy={policyFor(requirement?.confirmed ? requirement : null, [], bundle.knowledge)}
            bundles={bundle.bundles}
            labelOf={labelOf}
          />
        )}
        {subject.kind === 'compare' && waiting && (
          <EmptyState title="Choose what to compare" className="py-8">
            Add saved versions here, or choose “Add to compare” on a scaling or swap option. The
            current design joins automatically.
          </EmptyState>
        )}
        <div role="status">
          {(status === 'running' || (status === 'idle' && !waiting)) && (
            <p className="flex items-center gap-2 py-6 text-sm text-muted">
              <Spinner className="size-4" /> Working out the options…
            </p>
          )}
        </div>
        {status === 'error' && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-critical">
              {error}
            </p>
            {recompute('Try again')}
          </div>
        )}
        {set && (
          <Options
            set={set}
            subject={subject}
            current={isCurrent(set, savedHead, load)}
            recompute={recompute}
            bundle={bundle}
            labelOf={labelOf}
            editor={editor}
          />
        )}
      </div>
    </Dialog>
  );
}

function titleOf(subject: Subject, doc: ArchitectureDoc, labelOf: (id: string) => string) {
  if (subject.kind === 'compare') return 'Compare options';
  if (subject.kind === 'scaling') return `Scale ${labelOf(subject.nodeId)}`;
  const { site } = subject;
  if ('nodeId' in site) return `Swap ${labelOf(site.nodeId)}`;
  const edge = doc.edges.find((e) => e.id === site.edgeId);
  return edge ? `Swap ${labelOf(edge.source)} → ${labelOf(edge.target)}` : 'Swap';
}

/** The swaps on the menu; a blocked one stays visible with its rule (SCN-FR-06). */
function SwapMenu({
  doc,
  subject,
  policy,
  bundles,
  labelOf,
}: {
  doc: ArchitectureDoc;
  subject: Extract<Subject, { kind: 'swap' }>;
  policy: PolicyContext;
  bundles: Bundles;
  labelOf: (nodeId: string) => string;
}) {
  const blockerOf = (target: SwapTarget) => {
    const edge = 'edgeId' in target ? doc.edges.find((e) => e.id === target.edgeId) : undefined;
    const nodeId = 'nodeId' in target ? target.nodeId : (edge?.source ?? '');
    const to = 'nodeId' in target ? target.target : 'queue.sqs';
    return swapGuard(doc, nodeId, to, policy, bundles)?.blocker ?? null;
  };
  return (
    <ul aria-label="Possible swaps" className="space-y-2">
      {swapChoices(doc, subject.site, labelOf).map(({ target, label, hint }) => {
        const blocker = blockerOf(target);
        return (
          <li key={label}>
            <button
              type="button"
              disabled={blocker !== null}
              onClick={() => openSwap(subject.site, target)}
              className="w-full rounded-lg border border-line bg-tile px-3 py-2.5 text-left outline-none enabled:hover:border-line-strong enabled:hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed"
            >
              <span className={`block text-sm font-medium ${blocker ? 'text-muted' : 'text-text'}`}>
                {label}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                {blocker && <Ban className="size-3.5 shrink-0" aria-hidden />}
                {blocker ? `Blocked: ${blocker.message}` : hint}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const versionTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The chosen options, and saved versions to add. */
function Picks({ projectId, picked }: { projectId: string; picked: readonly Picked[] }) {
  const versions = useVersions(projectId);
  const pickOf = (versionId: string, createdAt: string): Picked => ({
    ref: { kind: 'version', versionId },
    label: `Saved ${versionTime(createdAt)}`,
  });
  const offered = (versions.data?.pages.flatMap((p) => p.versions) ?? []).filter(
    (v) => !isPicked(picked, { kind: 'version', versionId: v.versionId }),
  );
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <ul aria-label="Chosen options" className="contents">
        {picked.map((pick) => (
          <li
            key={JSON.stringify(pick.ref)}
            className="flex h-7 items-center gap-1 rounded-lg border border-line bg-tile pr-1 pl-2 text-text"
          >
            {pick.label}
            <button
              type="button"
              aria-label={`Remove ${pick.label}`}
              onClick={() => togglePick(pick)}
              className="rounded p-0.5 text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {picked.length < MAX_OPTIONS ? (
        <Select
          size="sm"
          className="w-56"
          aria-label="Add a saved version"
          placeholder="Add a saved version"
          value=""
          options={offered.map((v) => ({ value: v.versionId, label: versionTime(v.createdAt) }))}
          onValueChange={(id) => {
            const version = offered.find((v) => v.versionId === id);
            if (version) togglePick(pickOf(id, version.createdAt));
          }}
        />
      ) : (
        <span className="text-muted">Remove an option to add another.</span>
      )}
    </div>
  );
}

function Options({
  set,
  subject,
  current,
  recompute,
  bundle,
  labelOf,
  editor,
}: {
  set: ScenarioSet;
  subject: Subject;
  current: boolean;
  recompute: (label: string) => ReactNode;
  bundle: PreviewBundle | undefined;
  labelOf: (nodeId: string) => string;
  editor: EditorPort;
}) {
  const picked = useOptions((s) => s.picked);
  const [applying, setApplying] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const apply = async (option: ScenarioOption) => {
    if (!bundle) return;
    setApplying(true);
    setFailure(null);
    try {
      await applyOption(set, option, bundle.bundles, editor);
      openOptions(null);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      setApplying(false);
    }
  };
  const applyButton = (option: ScenarioOption, name = nameOf(set, option)) =>
    changesDesign(set, option) ? (
      <Button
        size="sm"
        variant="primary"
        aria-label={`Apply ${name}`}
        disabled={!current || applying || !bundle}
        onClick={() => void apply(option)}
      >
        Apply
      </Button>
    ) : null;

  return (
    <div className="space-y-4">
      {!current && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-warning">
          Computed at {loadLabel(loadOf(set))} on an earlier design. Recompute at your current view
          before applying.
          {recompute('Recompute')}
        </div>
      )}
      <Outcome set={set} labelOf={labelOf} applyButton={applyButton} />
      <CompareTable
        set={set}
        node={
          subject.kind === 'scaling'
            ? { id: subject.nodeId, label: labelOf(subject.nodeId) }
            : undefined
        }
        actions={(option) => {
          const ref = refOf(set, option);
          const added = isPicked(picked, ref);
          return (
            <>
              {applyButton(option)}
              {subject.kind !== 'compare' && (
                <Button
                  size="sm"
                  aria-pressed={added}
                  aria-label={`${added ? 'Remove' : 'Add'} ${nameOf(set, option)} ${added ? 'from' : 'to'} compare`}
                  disabled={!added && picked.length >= MAX_OPTIONS}
                  onClick={() => togglePick({ ref, label: nameOf(set, option) })}
                >
                  {!added && <Plus className="size-3.5" aria-hidden />}
                  {added ? 'Added to compare' : 'Add to compare'}
                </Button>
              )}
            </>
          );
        }}
        blockedAction={(option) => {
          const attempted = option.blocked?.attempted;
          if (!option.blocked?.stale || attempted?.kind !== 'swap') return null;
          const site =
            'nodeId' in attempted ? { nodeId: attempted.nodeId } : { edgeId: attempted.edgeId };
          return (
            <Button
              size="sm"
              onClick={() =>
                openSwap(
                  site,
                  'nodeId' in attempted
                    ? { nodeId: attempted.nodeId, target: attempted.target }
                    : { edgeId: attempted.edgeId, target: attempted.target },
                )
              }
            >
              Re-run this swap under the current requirements
            </Button>
          );
        }}
      />
      {failure && (
        <p role="alert" className="text-sm text-critical">
          {failure}
        </p>
      )}
      <p className="text-xs text-subtle">
        Applying keeps your saved workload and targets.
        {set.basis.surge &&
          ` The ${loadLabel(loadOf(set))} surge is a scenario and is not saved.`}{' '}
        You can undo it.
      </p>
    </div>
  );
}

const MOVE_LABEL: Partial<Record<MoveId, string>> = {
  apigw_to_alb: 'replace {node} with an Application Load Balancer',
  apigw_rest_to_http: 'move {node} to the HTTP API',
  add_read_replicas: 'add a read replica to {node}',
  make_async_via_queue: 'put a queue in front of the writes to {node}',
  scale_horizontal: 'run more of {node}',
  scale_vertical: 'use a larger size for {node}',
  add_cache: 'add a cache in front of {node}',
};
const moveText = (moveId: MoveId, node: string) =>
  (MOVE_LABEL[moveId] ?? `${moveId.replaceAll('_', ' ')} on {node}`).replace('{node}', () => node);

/** Why nothing is recommended, and the checked next step when there is one (SCN-FR-18). */
function Outcome({
  set,
  labelOf,
  applyButton,
}: {
  set: ScenarioSet;
  labelOf: (nodeId: string) => string;
  applyButton: (option: ScenarioOption, name?: string) => ReactNode;
}) {
  const { comparison, options } = set;
  const { outcome, noFit, withheld } = comparison;
  if (outcome === 'recommended') return null;
  const label = (optionId: string) => {
    const option = options.find((o) => o.optionId === optionId);
    return option && nameOf(set, option);
  };
  return (
    <section
      aria-label="Comparison result"
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-text"
    >
      {outcome === 'all_blocked' && (
        <p className="font-medium">Every option is blocked by your confirmed requirements.</p>
      )}
      {withheld && (
        <>
          <p className="font-medium">
            No recommendation: a price is missing, so the options cannot be ranked by cost.
          </p>
          <ul className="list-inside list-disc text-muted">
            {withheld.priceIssues.map((issue) => (
              <li key={`${issue.nodeId ?? ''} ${issue.item}`}>
                {issue.nodeId ? `${labelOf(issue.nodeId)}: ` : ''}
                {issue.message}
              </li>
            ))}
          </ul>
        </>
      )}
      {noFit && (
        <>
          <p className="font-medium">
            No option meets every target. The closest is {label(noFit.closestOptionId)}.
          </p>
          {noFit.action.kind === 'run_architect' ? (
            <p className="text-muted">None of the checked changes fits your targets.</p>
          ) : (
            <NextStep
              action={noFit.action}
              comparison={comparison}
              option={options.find((o) => o.kind === 'next_action')}
              labelOf={labelOf}
              applyButton={applyButton}
            />
          )}
        </>
      )}
    </section>
  );
}

function NextStep({
  action,
  comparison,
  option,
  labelOf,
  applyButton,
}: {
  action: Extract<NonNullable<ScenarioSet['comparison']['noFit']>['action'], { kind: 'try_move' }>;
  comparison: ScenarioSet['comparison'];
  option: ScenarioOption | undefined;
  labelOf: (nodeId: string) => string;
  applyButton: (option: ScenarioOption, name?: string) => ReactNode;
}) {
  const move = moveText(action.moveId, labelOf(action.nodeId));
  const effect = comparison.deltas[Number(action.effectPointer.split('/').at(-1))];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>
        <span className="text-muted">Try:</span> {move}
      </span>
      <DeltaValue delta={effect} />
      {option?.verdict === 'INFEASIBLE' && (
        <span className="text-muted">Closer, but still misses a target.</span>
      )}
      {option && applyButton(option, `the next step: ${move}`)}
    </div>
  );
}
