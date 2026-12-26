import type {
  ArchitectureDoc,
  Bundles,
  Check,
  Finding,
  Move,
  ValidResult,
} from '@systemcraft/domain';
import { patchedDoc } from '@systemcraft/scenarios';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { checkValue, evaluatePreview } from '@/features/results';
import { rps } from '@/shared/format';
import { Button, formatMoney, Skeleton, Spinner } from '@/shared/ui';
import type { AssistantPort } from './store';

// AID-FR-20: a change that code knows for a rule finding, tried on a copy first. The engine in the browser gives the
// figures, so it is free and uses no AI. Only Apply changes the canvas, as the person's own edit with one Undo; the
// rule is checked again on the saved design, so nothing here claims that the finding is solved.

interface KnownFix {
  move: (nodeId: string) => Move;
  /** What the change does, given the names of its components. */
  does: (names: string) => string;
  done: (names: string) => string;
}

/** Few on purpose: only a change that is right whatever the design, made by a reviewed move of module 12. */
const FIXES: Readonly<Record<string, KnownFix>> = {
  'REL-01': {
    move: (nodeId) => ({ moveId: 'enable_multi_az', targetIds: [nodeId], params: {} }),
    does: (names) => `Runs ${names} with a standby in a second availability zone.`,
    done: (names) => `${names} now has a standby in a second zone`,
  },
};

export interface PlannedFix {
  doc: ArchitectureDoc;
  names: string;
  known: KnownFix;
}

/** The design with the change made wherever it applies, or null when it applies nowhere. */
export function planFix(
  item: string,
  nodeIds: readonly string[],
  doc: ArchitectureDoc,
  bundles: Bundles,
): PlannedFix | null {
  const known = Object.hasOwn(FIXES, item) ? FIXES[item] : undefined;
  if (!known) return null;
  let next = doc;
  const changed: string[] = [];
  for (const id of nodeIds) {
    const label = doc.nodes.find((n) => n.id === id)?.label;
    const moved =
      label === undefined
        ? null
        : patchedDoc(next, { moves: [known.move(id)], sizing: [] }, bundles);
    if (!moved || label === undefined) continue;
    next = moved;
    changed.push(label);
  }
  return changed.length > 0 ? { doc: next, names: changed.join(', '), known } : null;
}

const TARGET = { throughput: 'capacity', latency: 'latency', budget: 'budget' } as const;
const failing = (result: ValidResult) => result.verdict.checks.filter((c) => c.status === 'FAIL');
const keyOf = (c: Check) => `${c.check}:${'regime' in c ? (c.regime ?? '') : ''}`;
const targets = (checks: readonly Check[]) =>
  [...new Set(checks.map((c) => TARGET[c.check]))].join(' and ');

/** Targets the design meets now and would miss after the change. */
export function newlyMissed(before: ValidResult, after: ValidResult): Check[] {
  const already = new Set(failing(before).map(keyOf));
  return failing(after).filter((c) => !already.has(keyOf(c)));
}

/** The longest latency of all regimes; an overloaded path has no figure and counts as the longest. */
const slowest = (result: ValidResult): string => {
  let worst: number | string = 0;
  for (const check of result.verdict.checks) {
    if (check.status === 'UNAVAILABLE' || check.check !== 'latency') continue;
    if (typeof check.actual !== 'number') return checkValue(check.actual, 'ms');
    worst = Math.max(worst, check.actual);
  }
  return checkValue(worst, 'ms');
};
const cost = (result: ValidResult) =>
  result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;
const capacity = ({ ceilings: { systemMaxRps } }: ValidResult) =>
  typeof systemMaxRps === 'number' ? `${rps(systemMaxRps)} RPS` : String(systemMaxRps);

export function PreviewFix({
  item,
  nodeIds,
  port,
  doc,
  bundles,
}: Pick<Finding, 'item' | 'nodeIds'> & {
  port: AssistantPort;
  doc: ArchitectureDoc;
  bundles: Bundles;
}) {
  const [open, setOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const plan = useMemo(() => planFix(item, nodeIds, doc, bundles), [item, nodeIds, doc, bundles]);
  // Worked out again whenever the canvas changes, so Apply never puts back an older design.
  const query = useQuery({
    queryKey: ['preview-fix', item, doc],
    queryFn: async () => {
      const [before, after] = [
        (await evaluatePreview({ doc })).result,
        (await evaluatePreview({ doc: plan!.doc })).result,
      ];
      return before.valid && after.valid ? { before, after } : null;
    },
    enabled: open && plan !== null,
    gcTime: 0,
  });
  // It opens at the end of a card, often below the edge of the panel.
  const panel = useRef<HTMLElement>(null);
  const ready = open && !query.isPending;
  useEffect(() => {
    if (ready) panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [ready]);
  if (!plan) return null;
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Preview fix
      </Button>
    );

  const { names, known } = plan;
  const apply = async () => {
    setApplying(true);
    setProblem(null);
    try {
      const previous = await port.save();
      if (!previous) throw new Error('Your latest edits could not be saved yet. Try again.');
      await port.edit(plan.doc);
      setOpen(false);
      toast.success(known.done(names), {
        description: 'Saved as your edit. The checks run again on it.',
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () =>
            void port
              .restore(previous)
              .catch((error: Error) =>
                toast.error('Could not undo the change', { description: error.message }),
              ),
        },
      });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change could not be applied.');
    } finally {
      setApplying(false);
    }
  };

  const figures = query.data;
  const broken = figures ? newlyMissed(figures.before, figures.after) : [];
  const still = figures && broken.length === 0 ? failing(figures.after) : [];
  const [was, will] = figures ? [cost(figures.before), cost(figures.after)] : [null, null];
  const rows = figures
    ? [
        {
          name: 'Monthly cost',
          before: was === null ? 'unknown' : formatMoney(was),
          after: will === null ? 'unknown' : formatMoney(will),
          change:
            was === null || will === null || was === will
              ? null
              : `${will > was ? '+' : '−'}${formatMoney(Math.abs(will - was))}`,
        },
        { name: 'Slowest path', before: slowest(figures.before), after: slowest(figures.after) },
        { name: 'Most traffic', before: capacity(figures.before), after: capacity(figures.after) },
      ]
    : [];

  return (
    <section
      ref={panel}
      aria-label="Preview of the change"
      className="w-full scroll-mb-4 space-y-2 rounded-lg border border-line bg-tile/50 p-3 text-xs text-text"
    >
      <p>
        {known.does(names)} <span className="text-muted">Nothing has changed yet.</span>
      </p>
      {query.isPending && <Skeleton className="h-20" />}
      {(query.isError || figures === null) && (
        <p role="alert" className="text-critical">
          The effect could not be worked out for this design.
        </p>
      )}
      {figures && (
        <table className="w-full text-left tabular-nums">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="py-1 pr-3 font-normal last:pr-0">
                <span className="sr-only">Figure</span>
              </th>
              <th scope="col" className="py-1 pr-3 font-normal last:pr-0">
                Now
              </th>
              <th scope="col" className="py-1 pr-3 font-normal last:pr-0">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className="border-t border-line/60">
                <th scope="row" className="py-1.5 pr-3 font-normal text-muted">
                  {row.name}
                </th>
                <td className="py-1.5 pr-3 font-mono whitespace-nowrap">{row.before}</td>
                <td className="py-1.5 font-mono">
                  {row.after === row.before ? 'same' : row.after}
                  {row.change ? ` (${row.change})` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {broken.length > 0 && (
        <p role="alert" className="text-warning">
          This would make the design miss its {targets(broken)} target, so it is not offered here.
          You can still make the change by hand.
        </p>
      )}
      {still.length > 0 && (
        <p className="text-muted">
          The design already misses its {targets(still)} target, and still would.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-critical">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {figures && broken.length === 0 && (
          <Button size="sm" variant="primary" disabled={applying} onClick={() => void apply()}>
            {applying && <Spinner className="size-3" />} Apply to the canvas
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={applying} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
