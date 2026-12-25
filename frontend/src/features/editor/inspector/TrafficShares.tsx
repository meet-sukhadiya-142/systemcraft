import type { ArchitectureDoc, EdgeSpec } from '@systemcraft/domain';
import { toPointer } from '@systemcraft/domain';
import { SIDE_PATHS, sidePaths } from '@systemcraft/knowledge';
import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { Badge } from '@/shared/ui';
import { useCatalogIndex } from '../model/context';
import { useEditor } from '../model/store';
import { OriginChip } from '../workload/OriginChip';
import { Field, NumberInput } from './fields';

// AIA-10: how much of the traffic takes each side path, such as payment or search. An AI draft assumes these values;
// changing one updates cost, load and targets at once, in the browser's own engine and without a model call.

type TrafficClass = 'read' | 'write';
type Doc = Pick<ArchitectureDoc, 'nodes' | 'edges'>;

const OF: Readonly<Record<string, string>> = {
  read: 'of reads',
  write: 'of writes',
  'read write': 'of requests',
};
const percent = (share: number) => `${Number((share * 100).toFixed(4))}%`;

export interface ShareRow {
  edge: EdgeSpec;
  classes: TrafficClass[];
  value: number;
  /** What the traffic is about, when the design tells. */
  about: { label: string; reason: string } | null;
  from: string;
  to: string;
  pointers: string[];
}

/** One row per connection with a share; reads and writes are one figure when they are the same. */
export function shareRows(doc: Doc): ShareRow[] {
  const paths = sidePaths(doc);
  const name = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
  return doc.edges.flatMap((edge, index) => {
    const { read, write } = edge.share ?? {};
    const kind = paths.get(edge.id);
    const row = (classes: TrafficClass[], value: number): ShareRow => ({
      edge,
      classes,
      value,
      about: kind ? SIDE_PATHS[kind] : null,
      from: name(edge.source),
      to: name(edge.target),
      pointers: classes.map((cls) => toPointer(['edges', index, 'share', cls])),
    });
    if (read !== undefined && read === write) return [row(['read', 'write'], read)];
    return [
      ...(read === undefined ? [] : [row(['read'], read)]),
      ...(write === undefined ? [] : [row(['write'], write)]),
    ];
  });
}

/** Sets a share as the user's own value. */
export function setShare(edgeId: string, classes: readonly TrafficClass[], value: number) {
  const { doc, setDocField } = useEditor.getState();
  const index = doc.edges.findIndex((e) => e.id === edgeId);
  if (index < 0) return;
  setDocField(
    (d) => {
      const edge = d.edges[index];
      if (edge)
        edge.share = { ...edge.share, ...Object.fromEntries(classes.map((c) => [c, value])) };
    },
    Object.fromEntries(classes.map((c) => [toPointer(['edges', index, 'share', c]), 'user'])),
  );
}

export function ShareInput({
  edgeId,
  classes,
  value,
  label,
  placeholder,
}: {
  edgeId: string;
  classes: readonly TrafficClass[];
  value: number | undefined;
  label: string;
  placeholder?: string;
}) {
  return (
    <NumberInput
      label={label}
      value={value}
      placeholder={placeholder}
      unit={`% ${OF[classes.join(' ')] ?? ''}`}
      scale={100}
      rules={{ min: 0, max: 1 }}
      onCommit={(share) => setShare(edgeId, classes, share)}
    />
  );
}

/**
 * The share fields of one connection. They are offered where a share means something: on what a service sends on, and
 * wherever one is already set. Setting a read share stops the even split between the service's read connections (A§8.4).
 */
export function ShareFields({ edge }: { edge: EdgeSpec }) {
  const doc = useEditor((s) => s.doc);
  const { variants } = useCatalogIndex();
  const role = (id: string) =>
    variants.get(doc.nodes.find((n) => n.id === id)?.variant ?? '')?.role;
  const about = sidePaths(doc).get(edge.id);
  const index = doc.edges.findIndex((e) => e.id === edge.id);
  const { read, write } = edge.share ?? {};
  const queued = ['buffer', 'fanout', 'batch'].includes(role(edge.target) ?? '');
  // What leaves a store is its change feed: every write, and no reads (A§8.4).
  const feed = role(edge.source) === 'store';
  const carries = {
    read: !feed && edge.carries !== 'writes' && !(edge.carries === 'auto' && queued),
    write: feed || edge.carries !== 'reads',
  };
  const offered = (['read', 'write'] as const).filter(
    (cls) =>
      edge.share?.[cls] !== undefined ||
      ((feed || role(edge.source) === 'compute') && carries[cls]),
  );
  const fields: TrafficClass[][] =
    read !== undefined && read === write ? [['read', 'write']] : offered.map((cls) => [cls]);
  return fields.map((classes) => {
    const label = `Share ${OF[classes.join(' ')]}`;
    return (
      <Field
        key={classes.join()}
        label={label}
        aside={<OriginChip pointer={classes.map((c) => toPointer(['edges', index, 'share', c]))} />}
        hint={
          about
            ? SIDE_PATHS[about].reason
            : 'How many of the requests the caller handles go over this connection.'
        }
      >
        <ShareInput
          edgeId={edge.id}
          classes={classes}
          value={edge.share?.[classes[0]!]}
          label={label}
          placeholder={classes[0] === 'write' ? '100' : 'Even split'}
        />
      </Field>
    );
  });
}

/** The assumptions of a draft that is not on the canvas yet, or the canvas's own, which can be changed. */
export function TrafficShares({ draft, canEdit }: { draft?: Doc; canEdit: boolean }) {
  const canvas = useEditor((s) => s.doc);
  const doc = draft ?? canvas;
  const rows = useMemo(() => shareRows(doc), [doc]);
  if (rows.length === 0) return null;
  const editable = canEdit && !draft;
  return (
    <section aria-label="Traffic assumptions" className="space-y-2">
      <h3 className="text-sm font-semibold text-text">Traffic assumptions</h3>
      <p className="text-xs text-muted">
        Not every request goes everywhere. These are our estimates, not measurements.{' '}
        {editable
          ? 'Change one if you know better: cost and load update at once.'
          : draft && canEdit
            ? 'You can change them once the design is on the canvas.'
            : ''}
      </p>
      <ul className="space-y-2">
        {rows.map((row) => {
          const title = row.about?.label ?? row.to;
          return (
            <li key={row.pointers.join()} className="rounded-lg border border-line p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-text">{title}</span>
                {draft ? (
                  <Badge tone="warning">Assumed</Badge>
                ) : (
                  <OriginChip pointer={row.pointers} />
                )}
              </div>
              <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-subtle">
                <span className="truncate">{row.from}</span>
                <ArrowRight className="size-3 shrink-0" aria-label="to" />
                <span className="truncate">{row.to}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-start gap-x-3 gap-y-1.5">
                {editable ? (
                  <div className="w-36 shrink-0">
                    <ShareInput
                      edgeId={row.edge.id}
                      classes={row.classes}
                      value={row.value}
                      label={`${title}, ${row.from} to ${row.to}, share ${OF[row.classes.join(' ')]}`}
                    />
                  </div>
                ) : (
                  <span className="shrink-0 font-mono text-text tabular-nums">
                    {percent(row.value)} {OF[row.classes.join(' ')]}
                  </span>
                )}
                {row.about && (
                  <span className="min-w-44 flex-1 text-muted">{row.about.reason}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
