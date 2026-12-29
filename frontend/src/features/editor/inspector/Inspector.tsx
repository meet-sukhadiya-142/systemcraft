import {
  type EdgeSpec,
  type NodeSpec,
  STAND_INS,
  type StandsFor,
  standInOf,
  standsForSchema,
  type ValidResult,
  codePointLength,
  sanitiseLabel,
  toPointer,
} from '@systemcraft/domain';
import {
  ArrowLeftRight,
  ArrowRight,
  Copy,
  MousePointer2,
  OctagonAlert,
  Scaling,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { HEALTH, ceiling, dimension, usePreview } from '@/features/results';
import { canQueue, canScale, canSwap, openScaling, openSwap } from '@/features/scenarios';
import { ms, pct, plural, rps, seconds, usd, usdShort } from '@/shared/format';
import { Badge, Button, Select, type SelectOption, cn } from '@/shared/ui';
import { bindingUtilisation } from '../canvas/derive';
import { checkEdge } from '../model/catalog';
import { deleteSelection, duplicateSelection } from '../model/commands';
import { useCatalogIndex } from '../model/context';
import { familyChipStyle, familyIcon } from '../model/meta';
import { useEditor } from '../model/store';
import { useView } from '../model/view';
import { OriginChip } from '../workload/OriginChip';
import { Autoscaling } from './Autoscaling';
import { ConfigForm } from './ConfigForm';
import { Field, NumberInput, Segmented } from './fields';
import { ShareFields, TrafficShares } from './TrafficShares';

/** The inspector (EDT-05): the design overview, or the selected component or connection. */
const CARRIES_OPTIONS: SelectOption<EdgeSpec['carries']>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'both', label: 'Reads and writes' },
  { value: 'reads', label: 'Reads only' },
  { value: 'writes', label: 'Writes only' },
];

const CARRIES_HINT: Record<EdgeSpec['carries'], string> = {
  auto: 'Auto follows the read/write split set by the workload.',
  both: 'Every read and write from the caller goes over this connection.',
  reads: 'Only reads go over this connection; writes need another one.',
  writes: 'Only writes go over this connection; reads need another one.',
};

export function Inspector() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const node =
    selection.nodes.length === 1 && selection.edges.length === 0
      ? doc.nodes.find((n) => n.id === selection.nodes[0])
      : undefined;
  const edge =
    selection.edges.length === 1 && selection.nodes.length === 0
      ? doc.edges.find((e) => e.id === selection.edges[0])
      : undefined;
  const multi = selection.nodes.length + selection.edges.length > 1;
  // Viewers see every field and result; the disabled fieldset only stops changes.
  const readOnly = useEditor((s) => s.readOnly);

  return (
    <aside aria-label="Inspector" className="flex h-full min-h-0 flex-col">
      <fieldset disabled={readOnly} className="contents">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {node ? (
            <NodeInspector key={node.id} node={node} />
          ) : edge ? (
            <EdgeInspector key={edge.id} edge={edge} />
          ) : multi ? (
            <MultiInspector count={selection.nodes.length + selection.edges.length} />
          ) : (
            <Overview />
          )}
        </div>
      </fieldset>
    </aside>
  );
}

/** Change buttons: hidden for viewers rather than shown disabled. */
function Actions({ className, children }: { className?: string; children: ReactNode }) {
  const readOnly = useEditor((s) => s.readOnly);
  return readOnly ? null : <div className={cn('flex gap-2', className)}>{children}</div>;
}

function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-b-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-muted">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-tile px-2.5 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className={cn('mt-0.5 truncate font-mono text-[13px] text-text tabular-nums', tone)}>
        {value}
      </div>
    </div>
  );
}

function LabelEditor({
  value,
  onCommit,
  label,
}: {
  value: string;
  onCommit: (v: string) => void;
  label: string;
}) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const trimmed = sanitiseLabel(text);
    const length = codePointLength(trimmed);
    if (length === 0) return setError('A name is required');
    if (length > 60) return setError('At most 60 characters');
    setError(null);
    if (trimmed !== value) onCommit(trimmed);
  };
  return (
    <div className="min-w-0 flex-1">
      <input
        value={text}
        aria-label={label}
        aria-invalid={Boolean(error)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(value);
            setError(null);
          }
        }}
        className={cn(
          '-mx-1.5 w-[calc(100%+12px)] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[15px] font-semibold text-text outline-none hover:border-line focus:border-accent focus:bg-tile',
          error && 'border-critical',
        )}
      />
      {error && (
        <p role="alert" className="mt-0.5 text-[11px] text-critical">
          {error}
        </p>
      )}
    </div>
  );
}

/** D-47: what this component represents when the palette has none of its own for it. The checks read it, not the label. */
function StandsForField({ node }: { node: NodeSpec }) {
  const { updateNode } = useEditor.getState();
  const choices = standsForSchema.options.filter((o) => STAND_INS[o].variant === node.variant);
  if (choices.length === 0) return null;
  return (
    <Field
      label="Stands for"
      htmlFor={`stands-${node.id}`}
      hint="Tells the checks and the AI what this component represents. Its load and cost stay the same."
    >
      <Select<StandsFor | 'itself'>
        id={`stands-${node.id}`}
        size="sm"
        value={standInOf(node) && node.standsFor ? node.standsFor : 'itself'}
        onValueChange={(next) =>
          updateNode(node.id, (n) => {
            if (next === 'itself') delete n.standsFor;
            else n.standsFor = next;
          })
        }
        options={[
          { value: 'itself', label: 'Itself' },
          ...choices.map((value) => ({ value, label: STAND_INS[value].label })),
        ]}
      />
    </Field>
  );
}

function NodeInspector({ node }: { node: NodeSpec }) {
  const index = useCatalogIndex();
  const variant = index.variants.get(node.variant);
  const tiers = index.tiersByVariant.get(node.variant) ?? [];
  const result = usePreview((s) => s.result);
  const regime = useView((s) => s.regime);
  const { renameNode, updateNode } = useEditor.getState();
  const valid = result?.valid ? result : null;
  const regimeResult = valid ? (valid.regimes[regime] ?? valid.regimes.baseline) : undefined;
  const metrics = regimeResult?.nodes[node.id];
  const queue = regimeResult?.queues[node.id];
  const cost = valid && valid.cost.status === 'AVAILABLE' ? valid.cost : null;
  const lines = cost?.lines.filter((l) => l.nodeId === node.id) ?? [];
  const issues = result?.issues.filter((i) => i.nodeId === node.id) ?? [];
  const Icon = familyIcon(variant?.family ?? node.type);
  const health = metrics ? HEALTH[metrics.health] : null;
  const util = bindingUtilisation(metrics);

  return (
    <>
      <div className="flex items-start gap-3 border-b border-line px-4 py-4">
        <div
          style={familyChipStyle(variant?.family ?? node.type)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
        >
          <Icon className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1">
          <LabelEditor
            value={node.label}
            label="Component name"
            onCommit={(v) => renameNode(node.id, v)}
          />
          <div className="mt-0.5 truncate font-mono text-[11px] text-subtle">
            {node.id} · {variant?.label ?? node.variant}
          </div>
        </div>
      </div>

      {issues.length > 0 && (
        <div className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
          {issues.map((issue, i) => (
            <div
              key={`${issue.code}-${i}`}
              className={cn(
                'flex gap-2 rounded-lg border px-2.5 py-2 text-xs',
                issue.severity === 'error'
                  ? 'border-critical/40 bg-critical/8 text-text'
                  : 'border-warning/40 bg-warning/8 text-text',
              )}
            >
              {issue.severity === 'error' ? (
                <OctagonAlert className="mt-px h-3.5 w-3.5 shrink-0 text-critical" />
              ) : (
                <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0 text-warning" />
              )}
              <span>
                {issue.message}
                {issue.hint && <span className="block text-muted">{issue.hint}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      <Section
        title="Performance"
        aside={health && <Badge tone={health.tone}>{health.label}</Badge>}
      >
        {metrics ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <Metric
                label="Utilisation"
                value={util === null ? '—' : pct(util)}
                tone={health ? undefined : 'text-muted'}
              />
              <Metric label="Limited by" value={dimension(metrics.binding) || '—'} />
              <Metric
                label="Offered"
                value={`${rps(metrics.offered.readRps + metrics.offered.writeRps)} RPS`}
              />
              <Metric label="Breaks at" value={ceiling(metrics.ceilingEntryRps)} />
              <Metric
                label="Read latency"
                value={metrics.latencyMs.read === undefined ? '—' : ms(metrics.latencyMs.read)}
              />
              <Metric
                label="Write latency"
                value={metrics.latencyMs.write === undefined ? '—' : ms(metrics.latencyMs.write)}
              />
            </div>
            {Object.keys(metrics.utilisation).length > 1 && (
              <ul className="flex flex-col gap-1.5" aria-label="Utilisation by dimension">
                {Object.entries(metrics.utilisation).map(([dim, value]) => {
                  const v = value === 'unbounded' ? 1 : Math.min(1, value);
                  return (
                    <li key={dim} className="flex items-center gap-2 text-[11px]">
                      <span className="w-24 shrink-0 truncate text-muted">{dimension(dim)}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-tile">
                        <span
                          className="block h-full rounded-full transition-[width] duration-200"
                          style={{
                            width: `${v * 100}%`,
                            background:
                              v >= 0.95
                                ? 'var(--critical)'
                                : v >= 0.7
                                  ? 'var(--warning)'
                                  : 'var(--healthy)',
                          }}
                        />
                      </span>
                      <span className="w-10 text-right font-mono text-text tabular-nums">
                        {value === 'unbounded' ? '∞' : pct(value)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-xs text-subtle">
            {result && !result.valid ? 'Fix the issues to see performance.' : 'Computing…'}
          </p>
        )}
      </Section>

      {queue && (
        <Section
          title="Queue"
          aside={
            <Badge tone={queue.peakBacklog > 0 ? 'warning' : 'neutral'}>
              {queue.peakBacklog > 0 ? 'Builds a backlog' : 'Keeps up'}
            </Badge>
          }
        >
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Arrivals" value={`${rps(queue.arrivalMps)} msg/s`} />
            <Metric
              label="Drain rate"
              value={Number.isFinite(queue.drainRateMps) ? `${rps(queue.drainRateMps)} msg/s` : '—'}
            />
            <Metric label="Peak backlog" value={`${rps(Math.round(queue.peakBacklog))} msg`} />
            <Metric
              label="Oldest message"
              value={seconds(queue.maxAgeSec)}
              tone={queue.maxAgeSec === 'unbounded' ? 'text-critical' : undefined}
            />
            <Metric
              label="Drains in"
              value={seconds(queue.drainSec)}
              tone={queue.drainSec === 'unbounded' ? 'text-critical' : undefined}
            />
            <Metric
              label="Retention"
              value={queue.retentionOk ? 'Within limit' : 'Messages expire'}
              tone={queue.retentionOk ? undefined : 'text-critical'}
            />
          </div>
          <p className="mt-2 text-[11px] text-subtle">
            Over the month: {plural(Math.round(queue.departures), 'message')} processed,{' '}
            {plural(Math.round(queue.endBacklog), 'message')} still queued at the end.
          </p>
        </Section>
      )}

      <Section title="Configuration">
        <div className="flex flex-col gap-3.5">
          {tiers.length > 0 && (
            <Field label="Size" htmlFor={`tier-${node.id}`}>
              <Select
                id={`tier-${node.id}`}
                size="sm"
                value={node.tier}
                placeholder="Choose a size…"
                onValueChange={(tier) => updateNode(node.id, (n) => void (n.tier = tier))}
                options={tiers.map((t) => ({
                  value: t.id,
                  label: t.id,
                  hint:
                    [
                      t.vcpu !== undefined ? `${t.vcpu} vCPU` : '',
                      t.memoryGB !== undefined ? `${t.memoryGB} GB` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined,
                }))}
              />
            </Field>
          )}
          <ConfigForm node={node} variant={variant} />
          <Autoscaling node={node} variant={variant} />
          <StandsForField node={node} />
        </div>
      </Section>

      <Section
        title="Cost"
        aside={
          lines.length > 0 && (
            <span className="font-mono text-xs text-text">
              {usd(lines.reduce((a, l) => a + l.microUsd, 0))}/mo
            </span>
          )
        }
      >
        {lines.length > 0 ? (
          <ul className="flex flex-col gap-1.5 text-xs">
            {lines.map((line, i) => (
              <li key={`${line.item}-${i}`} className="flex items-baseline gap-2">
                <a
                  href={line.priceRefs[0].sourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="min-w-0 flex-1 truncate text-muted hover:text-info hover:underline"
                  title={`${line.derivation}`}
                >
                  {line.item}
                </a>
                <span className="font-mono text-text tabular-nums">{usdShort(line.microUsd)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-subtle">
            {cost ? 'No billable usage at this load.' : 'Not priced yet.'}
          </p>
        )}
      </Section>

      <Actions className="flex-wrap px-4 py-4">
        {canScale(node) && (
          <Button size="sm" onClick={() => openScaling(node.id)}>
            <Scaling className="h-3.5 w-3.5" /> Scale…
          </Button>
        )}
        {canSwap(node) && (
          <Button size="sm" onClick={() => openSwap({ nodeId: node.id })}>
            <ArrowLeftRight className="h-3.5 w-3.5" /> Swap…
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={duplicateSelection}>
          <Copy className="h-3.5 w-3.5" /> Duplicate
        </Button>
        <Button variant="danger" size="sm" onClick={deleteSelection}>
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </Button>
      </Actions>
    </>
  );
}

function EdgeInspector({ edge }: { edge: EdgeSpec }) {
  const index = useCatalogIndex();
  const doc = useEditor((s) => s.doc);
  const { updateEdge, setDocField } = useEditor.getState();
  const pointerTo = (field: string) =>
    toPointer(['edges', doc.edges.findIndex((e) => e.id === edge.id), field]);
  /** Sets a value a draft may have assumed or read from the text: from here on it is the user's. */
  const setOwn = (field: 'payloadKB' | 'itemsPerFile', value: number | undefined) =>
    setDocField(
      (d) => {
        const own = d.edges.find((e) => e.id === edge.id);
        if (own) own[field] = value;
      },
      { [pointerTo(field)]: 'user' },
    );
  /** Removes an optional override, so the connection uses its default again (EDT-03). */
  const clear = (field: 'payloadKB' | 'itemsPerFile' | 'callsPerRequest' | 'hopLatencyMs') =>
    setDocField(
      (d) => {
        const own = d.edges.find((e) => e.id === edge.id);
        if (own) delete own[field];
      },
      { [pointerTo(field)]: null },
    );
  const result = usePreview((s) => s.result);
  const regime = useView((s) => s.regime);
  const source = doc.nodes.find((n) => n.id === edge.source);
  const target = doc.nodes.find((n) => n.id === edge.target);
  const check = checkEdge(index, source, target, edge.mode);
  const valid = result?.valid ? result : null;
  const rates = valid
    ? (valid.regimes[regime] ?? valid.regimes.baseline).edges[edge.id]
    : undefined;
  const issues = result?.issues.filter((i) => i.edgeId === edge.id) ?? [];
  const allowed = new Set(check.allowedModes);

  return (
    <>
      <div className="border-b border-line px-4 py-4">
        <div className="text-xs font-semibold text-muted">Connection</div>
        <div className="mt-1.5 flex items-center gap-2 text-[14px] font-semibold text-text">
          <span className="truncate" title={source?.label ?? edge.source}>
            {source?.label ?? edge.source}
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-subtle" />
          <span className="truncate" title={target?.label ?? edge.target}>
            {target?.label ?? edge.target}
          </span>
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-subtle">{edge.id}</div>
      </div>

      {(issues.length > 0 || !check.ok) && (
        <div className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
          {issues.map((issue, i) => (
            <div
              key={`${issue.code}-${i}`}
              className="flex gap-2 rounded-lg border border-critical/40 bg-critical/8 px-2.5 py-2 text-xs text-text"
            >
              <OctagonAlert className="mt-px h-3.5 w-3.5 shrink-0 text-critical" />
              <span>
                {issue.message}
                {issue.hint && <span className="block text-muted">{issue.hint}</span>}
              </span>
            </div>
          ))}
          {!check.ok && issues.length === 0 && (
            <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/8 px-2.5 py-2 text-xs text-text">
              <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0 text-warning" />
              {check.allowedModes.length > 0
                ? `Only ${check.allowedModes.join(' or ')} is allowed between these components.`
                : 'These components cannot be connected in this direction.'}
            </div>
          )}
        </div>
      )}

      <Section title="Traffic">
        <div className="grid grid-cols-2 gap-2">
          <Metric label="Reads" value={rates ? `${rps(rates.readRps)}/s` : '—'} />
          <Metric label="Writes" value={rates ? `${rps(rates.writeRps)}/s` : '—'} />
        </div>
        {check.note && <p className="mt-2 text-[11px] text-subtle">{check.note}</p>}
      </Section>

      <Section title="Behaviour">
        <div className="flex flex-col gap-3.5">
          <Field
            label="Mode"
            hint={
              (edge.mode === 'async'
                ? 'The caller does not wait; the message is processed later.'
                : 'The caller waits for the response.') +
              (allowed.size === 1 && allowed.has(edge.mode)
                ? ` Only ${edge.mode} is allowed between these components.`
                : '')
            }
          >
            <Segmented
              label="Mode"
              value={edge.mode}
              onChange={(mode) => updateEdge(edge.id, (e) => void (e.mode = mode))}
              options={[
                {
                  value: 'sync',
                  label: 'Sync',
                  disabled: allowed.size > 0 && !allowed.has('sync') && edge.mode !== 'sync',
                },
                {
                  value: 'async',
                  label: 'Async',
                  disabled: allowed.size > 0 && !allowed.has('async') && edge.mode !== 'async',
                },
              ]}
            />
          </Field>
          <Field label="Carries" htmlFor={`carries-${edge.id}`} hint={CARRIES_HINT[edge.carries]}>
            <Select<EdgeSpec['carries']>
              id={`carries-${edge.id}`}
              size="sm"
              value={edge.carries}
              onValueChange={(carries) => updateEdge(edge.id, (x) => void (x.carries = carries))}
              options={CARRIES_OPTIONS}
            />
          </Field>
          <ShareFields edge={edge} />
          <Field
            label="Calls per request"
            hint="How many calls each request makes over this connection. Leave it empty for one."
          >
            <NumberInput
              label="Calls per request"
              value={edge.callsPerRequest}
              placeholder="1"
              rules={{ min: 0 }}
              onCommit={(v) => updateEdge(edge.id, (x) => void (x.callsPerRequest = v))}
              onClear={() => clear('callsPerRequest')}
            />
          </Field>
          <Field
            label="Data per call"
            hint="What each call sends. Leave it empty to use the workload's payload size."
          >
            <NumberInput
              label="Data per call"
              value={edge.payloadKB}
              placeholder={String(doc.workload.payloadKB)}
              unit="KB"
              rules={{ min: 0.01 }}
              onCommit={(v) => setOwn('payloadKB', v)}
              onClear={() => clear('payloadKB')}
            />
          </Field>
          {target?.type === 'objectStorage' && edge.carries !== 'reads' && (
            <Field
              label="Items per file"
              hint="Storage charges for each file. Use 1 when every item is a file, such as a photo; more when small records, such as log lines, are collected into one."
              aside={<OriginChip pointer={pointerTo('itemsPerFile')} />}
            >
              <NumberInput
                label="Items per file"
                value={edge.itemsPerFile}
                placeholder="1"
                rules={{ min: 1 }}
                onCommit={(v) => setOwn('itemsPerFile', v)}
                onClear={() => clear('itemsPerFile')}
              />
            </Field>
          )}
          <Field
            label="Network hop"
            hint="Extra latency on this hop, on top of each component's own. Leave it empty for the default."
          >
            <NumberInput
              label="Network hop latency"
              value={edge.hopLatencyMs}
              placeholder="Default"
              unit="ms"
              rules={{ min: 0 }}
              onCommit={(v) => updateEdge(edge.id, (x) => void (x.hopLatencyMs = v))}
              onClear={() => clear('hopLatencyMs')}
            />
          </Field>
        </div>
      </Section>

      <Actions className="flex-wrap px-4 py-4">
        {canQueue(doc, edge) && (
          <Button size="sm" onClick={() => openSwap({ edgeId: edge.id })}>
            <ArrowLeftRight className="h-3.5 w-3.5" /> Swap for a queue…
          </Button>
        )}
        <Button variant="danger" size="sm" onClick={deleteSelection}>
          <Trash2 className="h-3.5 w-3.5" /> Delete connection
        </Button>
      </Actions>
    </>
  );
}

function MultiInspector({ count }: { count: number }) {
  const readOnly = useEditor((s) => s.readOnly);
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <div className="rounded-xl border border-line bg-tile p-2.5 text-accent">
        <MousePointer2 className="h-5 w-5" />
      </div>
      <div className="text-sm font-semibold text-text">{count} items selected</div>
      <p className="text-xs text-muted">
        {readOnly
          ? 'Select one item to see its details.'
          : 'Move them together, duplicate the components, or delete everything selected.'}
      </p>
      <Actions>
        <Button variant="secondary" size="sm" onClick={duplicateSelection}>
          <Copy className="h-3.5 w-3.5" /> Duplicate
        </Button>
        <Button variant="danger" size="sm" onClick={deleteSelection}>
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </Button>
      </Actions>
    </div>
  );
}

function Overview() {
  const doc = useEditor((s) => s.doc);
  const readOnly = useEditor((s) => s.readOnly);
  const setDocField = useEditor((s) => s.setDocField);
  const select = useEditor((s) => s.select);
  const result = usePreview((s) => s.result);
  const regime = useView((s) => s.regime);
  const valid: ValidResult | null = result?.valid ? result : null;
  const metrics = valid ? (valid.regimes[regime] ?? valid.regimes.baseline) : null;

  const hotspots = metrics
    ? doc.nodes
        .map((n) => ({
          node: n,
          m: metrics.nodes[n.id],
          util: bindingUtilisation(metrics.nodes[n.id]),
        }))
        .filter((x) => x.m && x.util !== null)
        .sort((a, b) => (b.util ?? 0) - (a.util ?? 0))
        .slice(0, 5)
    : [];

  return (
    <>
      <div className="border-b border-line px-4 py-4">
        <div className="text-[15px] font-semibold text-text">Design overview</div>
        <p className="mt-1 text-xs text-muted">
          Select a component or connection to edit it. Nothing selected shows the whole design.
        </p>
      </div>
      <Section title="Summary">
        <div className="grid grid-cols-2 gap-2">
          <Metric label="Components" value={doc.nodes.length} />
          <Metric label="Connections" value={doc.edges.length} />
          <Metric
            label="Monthly cost"
            value={
              valid
                ? valid.cost.status === 'AVAILABLE'
                  ? usdShort(valid.cost.totalMicroUsd)
                  : 'Unavailable'
                : '—'
            }
          />
          <Metric label="Breaks at" value={valid ? ceiling(valid.ceilings.breaksAtRps) : '—'} />
        </div>
      </Section>
      <div className="border-b border-line px-4 py-4 empty:hidden">
        <TrafficShares canEdit={!readOnly} />
      </div>
      <Section title="Hotspots">
        {hotspots.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {hotspots.map(({ node, m, util }) => {
              const h = HEALTH[m!.health];
              const HIcon = h.icon;
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => select({ nodes: [node.id], edges: [] })}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                  >
                    <span style={{ color: h.color }} className="flex shrink-0" title={h.label}>
                      <HIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="sr-only">{h.label}</span>
                    <span className="min-w-0 flex-1 truncate text-text" title={node.label}>
                      {node.label}
                    </span>
                    <span className="text-subtle">{dimension(m!.binding)}</span>
                    <span className="w-10 text-right font-mono text-text tabular-nums">
                      {m!.rho === 'unbounded' ? '∞' : pct(util!)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-subtle">
            {doc.nodes.length === 0
              ? 'Add components to see where load concentrates.'
              : result && !result.valid
                ? 'Fix the issues to see where load concentrates.'
                : valid
                  ? 'No component reports a utilisation yet.'
                  : 'Computing…'}
          </p>
        )}
      </Section>
      <Section title="Deployment">
        <div className="flex flex-col gap-3.5">
          <Field
            label="Availability zones"
            hint="Multi-AZ components bill a standby or a replica per zone."
          >
            <Segmented
              label="Availability zones"
              value={String(doc.settings.availabilityZones) as '1' | '2' | '3'}
              onChange={(v) =>
                setDocField((d) => void (d.settings.availabilityZones = Number(v) as 1 | 2 | 3))
              }
              options={[
                { value: '1', label: '1 AZ' },
                { value: '2', label: '2 AZs' },
                { value: '3', label: '3 AZs' },
              ]}
            />
          </Field>
          {/* ENG-04: prices are on-demand with the free tier off (D-18) and the snapshot holds no allowances,
              so there is no switch here until the engine models them. */}
          <div>
            <div className="text-xs font-medium text-muted">AWS Free Tier</div>
            <div className="text-[11px] text-subtle">
              Off. Free-tier allowances are not modelled yet, so costs are full on-demand prices.
            </div>
          </div>
          <div className="text-[11px] text-subtle">
            {doc.settings.provider.toUpperCase()} · {doc.settings.region} · on-demand · prices{' '}
            {doc.settings.pricingSnapshotId}
          </div>
        </div>
      </Section>
    </>
  );
}
