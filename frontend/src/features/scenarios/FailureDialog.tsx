import type {
  ArchitectureDoc,
  Bundles,
  NodeSpec,
  ValidResult,
  WhatIfPatch,
} from '@systemcraft/domain';
import { type FailurePlan, survives } from '@systemcraft/scenarios';
import { CircleCheck, CircleX, Play, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { ceiling, ExplainNumber, setPreviewFailure, usePreview } from '@/features/results';
import { usePreviewBundle } from '@/shared/api/queries';
import { ms, plural, rps } from '@/shared/format';
import { Badge, Button, cn, Dialog, EmptyState, Spinner } from '@/shared/ui';
import { slowestLatency } from './busiest';
import { brokenChecks, type SweepRow, TESTS, useSweep } from './failures';
import { loadLabel, type ScenarioLoad } from './load';
import { canScale, openScaling } from './options';
import { type EditorPort, openFailures, useScenarios } from './store';

export interface FailureDialogProps {
  doc: ArchitectureDoc;
  labelOf: (nodeId: string) => string;
  editor: EditorPort;
}

/** Shows a failure on the canvas; the design, its bill and its history stay as they are. */
function test(patch: WhatIfPatch) {
  setPreviewFailure(patch);
  openFailures(false);
}

/** The five failure tests and the N+1 check, at the load the user is viewing (SCN-12). */
export function FailureDialog(props: FailureDialogProps) {
  const load = useScenarios((s) => s.load);
  const bundles = usePreviewBundle().data?.bundles;
  return (
    <Dialog
      open
      onOpenChange={openFailures}
      title="Failure tests"
      description={`See how this design copes at ${loadLabel(load)} when a part of it fails. A test never changes your design or its cost.`}
      className="flex max-h-[min(90vh,860px)] w-[min(96vw,980px)] flex-col"
    >
      <div className="-mx-1 min-h-0 flex-1 space-y-6 overflow-y-auto px-1">
        {bundles ? (
          <Tests {...props} load={load} bundles={bundles} />
        ) : (
          <Spinner className="size-4" />
        )}
      </div>
    </Dialog>
  );
}

function Tests({
  doc,
  labelOf,
  editor,
  load,
  bundles,
}: FailureDialogProps & { load: ScenarioLoad; bundles: Bundles }) {
  const { plan, intact, rows, verify } = useSweep(doc, load, bundles);
  const active = usePreview((s) => s.failure);
  if (!plan)
    return (
      <EmptyState title="Fix the issues first" className="py-8">
        This design does not validate, so there is nothing to test yet.
      </EmptyState>
    );
  return (
    <>
      <section aria-label="Run one test" className="space-y-2">
        {TESTS.map(({ op, title, hint }) => (
          <div
            key={op}
            role="group"
            aria-label={title}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-line bg-tile px-3 py-2.5"
          >
            <div className="min-w-56 flex-1">
              <p className="text-sm font-medium text-text">{title}</p>
              <p className="text-xs text-muted">{hint}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {op === 'az_loss' ? (
                <Button size="sm" aria-pressed={active?.op === op} onClick={() => test({ op })}>
                  <Play className="size-3.5" aria-hidden /> Run
                </Button>
              ) : (
                <Targets op={op} plan={plan} active={active} labelOf={labelOf} />
              )}
            </div>
          </div>
        ))}
      </section>
      <section aria-label="N+1 check" className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-text">N+1: lose any one part</h3>
          <p className="text-xs text-muted">
            Each row takes one instance, or the database primary, away from the design as drawn, at{' '}
            {loadLabel(load)} ({rps(doc.workload.rps * load.multiplier)} requests per second).
            Preview figures come from the engine in your browser.
          </p>
        </div>
        <NPlusOne
          {...{ intact, rows, labelOf }}
          nodeOf={(id) => doc.nodes.find((n) => n.id === id)}
          verify={editor.canStore ? (row) => void verify(row, editor.projectId) : null}
        />
        {plan.unsupported.length > 0 && (
          <div className="text-xs text-muted">
            <p className="font-medium">Not covered by this check</p>
            <ul className="mt-1 space-y-0.5">
              {plan.unsupported.map(({ nodeId, reason }) => (
                <li key={nodeId}>
                  <span className="text-text">{labelOf(nodeId)}:</span> {reason}.
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}

function Targets({
  op,
  plan,
  active,
  labelOf,
}: {
  op: Exclude<WhatIfPatch['op'], 'az_loss'>;
  plan: FailurePlan;
  active: WhatIfPatch | null;
  labelOf: (nodeId: string) => string;
}) {
  const targets = plan.targets.filter((t) => t.op === op);
  if (targets.length === 0)
    return <span className="text-xs text-subtle">No component of this kind</span>;
  return targets.map(({ nodeId, unavailable }) => (
    <Button
      key={nodeId}
      size="sm"
      disabled={unavailable !== null}
      title={unavailable ?? undefined}
      aria-pressed={active?.op === op && active.nodeId === nodeId}
      onClick={() => test({ op, nodeId })}
    >
      {labelOf(nodeId)}
      {unavailable && <span className="sr-only">: {unavailable}</span>}
    </Button>
  ));
}

const cell = 'px-3 py-2 align-top';

function NPlusOne({
  intact,
  rows,
  labelOf,
  nodeOf,
  verify,
}: {
  intact: ValidResult | null;
  rows: SweepRow[];
  labelOf: (nodeId: string) => string;
  nodeOf: (nodeId: string) => NodeSpec | undefined;
  verify: ((row: SweepRow) => void) | null;
}) {
  if (rows.length === 0)
    return (
      <EmptyState title="No eligible tiers" className="py-6">
        No part with traffic has an instance or a primary to lose, so this check says nothing about
        this design.
      </EmptyState>
    );
  const done = rows.every((r) => r.status !== 'waiting');
  const passed = rows.filter((r) => r.result && survives(r.result)).length;
  const failed = rows.filter((r) => r.status === 'error').length;
  return (
    <>
      <p role="status" className="flex items-center gap-2 text-sm text-text">
        {done ? (
          <>
            The design keeps working in {passed} of {plural(rows.length, 'case')}.
            {failed > 0 && ` ${plural(failed, 'case')} could not be worked out.`}
          </>
        ) : (
          <>
            <Spinner className="size-4" /> Working through {plural(rows.length, 'case')}…
          </>
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-180 border-collapse text-xs text-text">
          <caption className="sr-only">One loss at a time</caption>
          <thead>
            <tr className="text-left text-muted">
              {['Lost', 'Keeps working', 'System maximum', 'Slowest latency', 'Budget', ''].map(
                (title) => (
                  <th key={title} scope="col" className="px-3 pb-1.5 font-medium">
                    {title || <span className="sr-only">Actions</span>}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {intact && (
              <tr className="border-t border-line text-muted">
                <th scope="row" className={cn(cell, 'text-left font-medium')}>
                  Nothing (as drawn)
                </th>
                <Figures result={intact} label="As drawn" />
                <td />
              </tr>
            )}
            {rows.map((row) => {
              const what = row.op === 'primary_failure' ? 'primary' : 'one instance';
              const node = nodeOf(row.nodeId);
              return (
                <tr key={row.nodeId} className="border-t border-line">
                  <th scope="row" className={cn(cell, 'text-left font-medium')}>
                    {labelOf(row.nodeId)} <span className="font-normal text-muted">{what}</span>
                  </th>
                  {row.result ? (
                    <Figures
                      result={row.result}
                      label={labelOf(row.nodeId)}
                      runId={row.server?.status === 'match' ? row.server.runId : undefined}
                    />
                  ) : (
                    <td colSpan={4} className={cell}>
                      {row.status === 'error' ? (
                        <span className="text-critical">Could not be worked out: {row.error}</span>
                      ) : (
                        <span className="text-subtle">Waiting…</span>
                      )}
                    </td>
                  )}
                  <td className={cn(cell, 'space-y-1.5')}>
                    {row.result && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Show ${labelOf(row.nodeId)} failing on the canvas`}
                          onClick={() => test({ op: row.op, nodeId: row.nodeId })}
                        >
                          Show
                        </Button>
                        {verify && node && canScale(node) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Scale ${labelOf(row.nodeId)}`}
                            onClick={() => {
                              openFailures(false);
                              openScaling(row.nodeId);
                            }}
                          >
                            Scale…
                          </Button>
                        )}
                        {verify && !row.server && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Verify ${labelOf(row.nodeId)} on the server`}
                            onClick={() => verify(row)}
                          >
                            Verify
                          </Button>
                        )}
                      </div>
                    )}
                    <Verification row={row} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Verification({ row: { server } }: { row: SweepRow }) {
  if (!server) return null;
  if (server.status === 'running')
    return (
      <span className="flex items-center gap-1.5 text-muted">
        <Spinner className="size-3.5" /> Verifying…
      </span>
    );
  if (server.status === 'match')
    return (
      <span className="flex items-center gap-1.5 text-healthy">
        <ShieldCheck className="size-3.5" aria-hidden /> Verified by the server
      </span>
    );
  return (
    <span role="alert" className="flex items-center gap-1.5 text-critical">
      <TriangleAlert className="size-3.5" aria-hidden />
      {server.status === 'differs' ? 'The server’s result differs' : server.error}
    </span>
  );
}

const BUDGET = {
  PASS: { label: 'Within budget', tone: 'healthy' },
  FAIL: { label: 'Over budget', tone: 'warning' },
  UNAVAILABLE: { label: 'Cost unavailable', tone: 'idle' },
} as const;

/** Four cells; a figure links to its derivation once the server has stored the run. */
function Figures({
  result,
  label,
  runId,
}: {
  result: ValidResult;
  label: string;
  runId?: string | undefined;
}) {
  const slowest = slowestLatency(result);
  const budget = result.verdict.checks.find((c) => c.check === 'budget');
  const figure = (pointer: string, title: string, text: string): ReactNode =>
    runId ? (
      <ExplainNumber runId={runId} pointer={pointer} label={`${label} ${title}`}>
        {text}
      </ExplainNumber>
    ) : (
      <span className="font-mono tabular-nums">{text}</span>
    );
  return (
    <>
      <td className={cell}>
        <Survival result={result} />
      </td>
      <td className={cell}>
        {figure('/ceilings/systemMaxRps', 'system maximum', ceiling(result.ceilings.systemMaxRps))}
      </td>
      <td className={cell}>{figure(slowest.pointer, 'slowest latency', ms(slowest.e2eMs))}</td>
      <td className={cell}>
        {budget ? (
          <Badge tone={BUDGET[budget.status].tone}>{BUDGET[budget.status].label}</Badge>
        ) : (
          <span className="text-subtle">None set</span>
        )}
      </td>
    </>
  );
}

/** Whether the design still meets its throughput and latency targets. */
export function Survival({ result }: { result: ValidResult }) {
  const works = survives(result);
  const Icon = works ? CircleCheck : CircleX;
  return (
    <span className={cn('flex items-center gap-1.5', works ? 'text-healthy' : 'text-critical')}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {works ? 'Yes' : `No: ${brokenChecks(result).join(' and ').toLowerCase()}`}
    </span>
  );
}
