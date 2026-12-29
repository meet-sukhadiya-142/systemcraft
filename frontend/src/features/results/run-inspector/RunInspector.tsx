import type { ArchitectureDoc, Derivation, ValidResult } from '@systemcraft/domain';
import { ArrowLeft, BookOpen, Copy, ExternalLink, MousePointerClick, X } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { isApiError } from '@/shared/api/client';
import {
  type DerivationResponse,
  useEngineRun,
  usePreviewBundle,
  useRunDerivation,
} from '@/shared/api/queries';
import {
  Badge,
  Button,
  EmptyState,
  MoneyLink,
  Skeleton,
  cn,
  formatMoney,
  formatUnitPrice,
} from '@/shared/ui';
import { plain } from '../numbers';
import { explainPreview, usePreview } from '../preview';
import { SOURCE_TYPE, sourceLabel, sourceUrls } from '../sources';
import { catalogEntries, costLinesFor, linkedInputs, pointerContext, valueAt } from './explain';
import { runLink, useInspector } from './store';
import { copyText } from '@/shared/browser';

// The run inspector ("Explain this number", RES-04): the formula, inputs and sources behind one number.
// Preview numbers come from the worker's explain(); stored runs from the server, always the pinned run.

type DerivationState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'done';
      derivation: Derivation | null;
      resolved?: DerivationResponse['resolvedInputs'];
    };

type Source =
  { kind: 'preview'; stale: boolean } | { kind: 'run'; runId: string; heading: string | null };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A stored value as text; amounts of money (`…MicroUsd`, cost lines' `…/microUsd`) also in dollars. */
function show(value: unknown, pointer?: string): string {
  if (typeof value === 'number' && pointer !== undefined && /microusd$/i.test(pointer)) {
    return `${formatMoney(value)} (${plain(value)} µUSD)`;
  }
  if (typeof value === 'number' || typeof value === 'string') return plain(value);
  if (typeof value === 'boolean') return String(value);
  if (value === undefined) return '—';
  return JSON.stringify(value);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <dt className="w-24 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-text">{children}</dd>
    </div>
  );
}

function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1 break-all text-info hover:underline"
    >
      {children}
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  );
}

/** Everything the inspector shows for one number of one result. */
function Explanation({
  result,
  doc,
  pointer,
  state,
  source,
  onSelectNode,
}: {
  result: ValidResult;
  doc: ArchitectureDoc | undefined;
  pointer: string;
  state: DerivationState;
  source: Source;
  onSelectNode?: (nodeId: string) => void;
}) {
  const bundle = usePreviewBundle().data;
  const follow = useInspector((s) => s.follow);
  const derivation = state.status === 'done' ? state.derivation : null;
  const context = pointerContext(result, pointer, derivation);
  const labelOf = (id: string) => doc?.nodes.find((n) => n.id === id)?.label ?? id;
  const links = derivation ? linkedInputs(result, pointer, derivation) : {};
  const resolved = new Map(
    (state.status === 'done' ? (state.resolved ?? []) : []).map((r) => [r.name, r.value]),
  );
  const catalog = bundle?.bundles.catalog;
  const entries = catalog ? catalogEntries(catalog, doc, context.nodeId) : null;
  const lines = costLinesFor(result, pointer, context);
  const registry = new Map(bundle?.bundles.assumptions.entries.map((e) => [e.key, e]));
  const stored = valueAt(result, pointer);

  return (
    <div className="flex min-w-0 flex-col gap-5 p-5 text-xs">
      <Section title="About this number">
        {source.kind === 'run' && source.heading && (
          <p className="text-[13px] font-semibold text-text">{source.heading}</p>
        )}
        <dl className="flex flex-col gap-1">
          {context.nodeId && (
            <Field label="Component">
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {labelOf(context.nodeId)}
                {onSelectNode && source.kind === 'preview' && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectNode(context.nodeId!);
                      useInspector.getState().close();
                    }}
                    className="inline-flex items-center gap-1 rounded text-info outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <MousePointerClick className="size-3" aria-hidden /> Show on canvas
                  </button>
                )}
              </span>
            </Field>
          )}
          {context.edgeId && (
            <Field label="Connection">
              <span className="font-mono">{context.edgeId}</span>
            </Field>
          )}
          {context.regime && (
            <Field label="Scenario">
              <span className="capitalize">{context.regime}</span>
            </Field>
          )}
          {source.kind === 'preview' && source.stale && (
            <Field label="Status">
              <Badge tone="warning">From an earlier edit</Badge>
            </Field>
          )}
        </dl>
      </Section>

      <Section title="Formula">
        {state.status === 'loading' && <Skeleton className="h-16" />}
        {state.status === 'error' && <p className="text-critical">{state.message}</p>}
        {state.status === 'done' && !derivation && (
          <div className="flex flex-col gap-1 text-muted">
            <p>No derivation is recorded for this pointer.</p>
            {stored !== undefined && typeof stored !== 'object' && (
              <p>
                Stored value: <span className="font-mono text-text">{show(stored, pointer)}</span>
              </p>
            )}
            {stored !== null && typeof stored === 'object' && (
              <dl className="flex flex-col gap-0.5">
                {Object.entries(stored as Record<string, unknown>)
                  .filter(([, v]) => typeof v !== 'object')
                  .map(([key, v]) => (
                    <Field key={key} label={key}>
                      <span className="font-mono">{show(v, key)}</span>
                    </Field>
                  ))}
              </dl>
            )}
          </div>
        )}
        {derivation && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-text tabular-nums">
                {show(derivation.value, pointer)}
              </span>
              <a
                href={`/reference?q=${encodeURIComponent(derivation.formulaId)}`}
                target="_blank"
                rel="noreferrer noopener"
                className="font-mono text-xs text-muted hover:text-info hover:underline"
                title="Open this formula in the engine reference"
              >
                {derivation.formulaId}
              </a>
            </div>
            <p className="rounded-lg border border-line bg-tile px-3 py-2 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-text">
              {derivation.expression}
            </p>
          </div>
        )}
      </Section>

      {derivation && Object.keys(derivation.inputs).length > 0 && (
        <Section title="Inputs">
          <table className="w-full text-left">
            <tbody>
              {Object.entries(derivation.inputs).map(([name, value]) => {
                const link = links[name];
                const shownValue = resolved.has(name) ? resolved.get(name)! : value;
                return (
                  <tr key={name} className="border-b border-line/60 last:border-0">
                    <th scope="row" className="py-1 pr-3 font-mono font-normal text-muted">
                      {name}
                    </th>
                    <td className="py-1 text-right font-mono text-text tabular-nums">
                      {link ? (
                        <button
                          type="button"
                          onClick={() => follow(link)}
                          aria-label={`${name} ${show(shownValue, name)}: explain this input`}
                          title={link}
                          className="rounded-sm underline decoration-dotted underline-offset-2 outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {show(shownValue, name)}
                        </button>
                      ) : (
                        show(shownValue, name)
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      )}

      {entries && (entries.capacity.length > 0 || entries.latency.length > 0) && (
        <Section title="Catalog entries">
          <p className="text-muted">
            <span className="font-mono text-text">{entries.variant}</span>
            {entries.tier && (
              <>
                {' '}
                · <span className="font-mono text-text">{entries.tier}</span>
              </>
            )}
            {catalog && catalog.version !== result.versions.catalog && (
              <span className="block text-warning">
                From catalog {catalog.version}; this result used {result.versions.catalog}.
              </span>
            )}
          </p>
          <ul className="flex flex-col gap-1.5">
            {entries.capacity.map((e) => (
              <li
                key={`cap-${e.dimension}-${e.tier ?? ''}`}
                className="rounded-lg border border-line px-2.5 py-1.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-text">
                    Capacity · {e.dimension}{' '}
                    <span className="font-mono">
                      {e.value === undefined ? (e.formulaId ?? '—') : plain(e.value)} {e.unit}
                    </span>{' '}
                    <span className="text-subtle">per {e.scope}</span>
                  </span>
                  <Badge tone="neutral">{SOURCE_TYPE[e.sourceType]}</Badge>
                </div>
                {e.rationale && <p className="mt-0.5 text-muted">{e.rationale}</p>}
                {e.sourceUrl && (
                  <p className="mt-0.5 text-subtle" title={`Retrieved ${e.retrievedAt}`}>
                    <SourceLink href={e.sourceUrl}>Source</SourceLink>
                  </p>
                )}
              </li>
            ))}
            {entries.latency.map((e) => (
              <li
                key={`lat-${e.tier ?? ''}`}
                className="rounded-lg border border-line px-2.5 py-1.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-text">
                    Latency · L<sub>f</sub> <span className="font-mono">{plain(e.lfMs)} ms</span>
                    {e.baseMs !== undefined && (
                      <>
                        {' '}
                        · base <span className="font-mono">{plain(e.baseMs)} ms</span>
                      </>
                    )}{' '}
                    <span className="text-subtle">{e.model === 'mmc' ? 'M/M/c' : 'delay'}</span>
                  </span>
                  <Badge tone="neutral">{SOURCE_TYPE[e.sourceType]}</Badge>
                </div>
                {e.rationale && <p className="mt-0.5 text-muted">{e.rationale}</p>}
                {e.sourceUrl && (
                  <p className="mt-0.5 text-subtle" title={`Retrieved ${e.retrievedAt}`}>
                    <SourceLink href={e.sourceUrl}>Source</SourceLink>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {lines.length > 0 && result.cost.status === 'AVAILABLE' && (
        <Section title="Prices">
          <p className="text-muted">Prices as of {result.cost.snapshot.retrievedAt}.</p>
          <ul className="flex flex-col gap-1.5">
            {lines.map(({ line, index }) => (
              <li key={index} className="rounded-lg border border-line px-2.5 py-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-text">{line.item}</span>
                  <MoneyLink
                    microUsd={line.microUsd}
                    label={line.item}
                    onExplain={() => follow(`/cost/lines/${index}/microUsd`)}
                    className="text-text"
                  />
                </div>
                <p className="mt-0.5 text-muted">{sourceLabel(line.priceRefs)}</p>
                <ul className="mt-0.5 flex flex-col gap-0.5 text-subtle">
                  {line.priceRefs.map((ref, i) => (
                    <li key={`${ref.priceId}-${i}`}>
                      {formatUnitPrice(ref.unitPriceUsd, ref.unit)}
                    </li>
                  ))}
                </ul>
                <p className="mt-0.5 flex flex-wrap gap-2">
                  {sourceUrls(line.priceRefs).map((url, i) => (
                    <SourceLink key={url} href={url}>
                      {i === 0 ? 'Price source' : `Price source ${i + 1}`}
                    </SourceLink>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Assumptions used">
        {result.assumptionsApplied.length === 0 ? (
          <p className="text-muted">None: the design states every value the engine needed.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {result.assumptionsApplied.map((a) => (
              <li key={a.key} className="flex flex-col">
                <span>
                  <code className="font-mono text-text">{a.key}</code> ={' '}
                  <span className="font-mono">{show(a.value)}</span>{' '}
                  <span className="text-subtle">
                    ({a.source === 'global' ? 'global default' : 'profile default'})
                  </span>
                </span>
                {registry.get(a.key)?.rationale && (
                  <span className="text-muted">{registry.get(a.key)!.rationale}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** The worker explains a preview number; it answers from the result it is given. */
function useWorkerDerivation(result: ValidResult | null, pointer: string): DerivationState {
  const [state, setState] = useState<DerivationState>({ status: 'loading' });
  useEffect(() => {
    if (!result) return;
    let live = true;
    setState({ status: 'loading' });
    explainPreview(result, pointer).then(
      (derivation) => live && setState({ status: 'done', derivation }),
      (error: unknown) => live && setState({ status: 'error', message: message(error) }),
    );
    return () => {
      live = false;
    };
  }, [result, pointer]);
  return state;
}

function PreviewExplanation({
  pointer,
  onSelectNode,
}: {
  pointer: string;
  onSelectNode?: (nodeId: string) => void;
}) {
  const result = usePreview((s) => s.lastValid);
  const input = usePreview((s) => s.lastValidInput);
  const stale = usePreview((s) => s.stale);
  const state = useWorkerDerivation(result, pointer);
  if (!result) {
    return (
      <EmptyState title="No result to explain" className="py-10">
        The engine has no valid result for this design yet.
      </EmptyState>
    );
  }
  return (
    <Explanation
      result={result}
      doc={input?.doc}
      pointer={pointer}
      state={state}
      source={{ kind: 'preview', stale }}
      onSelectNode={onSelectNode}
    />
  );
}

function RunExplanation({
  runId,
  pointer,
  heading,
}: {
  runId: string;
  pointer: string;
  heading: string | null;
}) {
  const run = useEngineRun(runId);
  const derivation = useRunDerivation(runId, pointer);
  if (run.isPending) {
    return (
      <div className="flex flex-col gap-3 p-5" role="status" aria-label="Loading the run">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-16" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  if (run.isError) {
    const missing = isApiError(run.error) && run.error.status === 404;
    return (
      <EmptyState title={missing ? 'Run not found' : 'Could not load the run'} className="py-10">
        {missing
          ? `Run ${runId} does not exist, or you cannot see its project.`
          : message(run.error)}
      </EmptyState>
    );
  }
  const state: DerivationState = derivation.isPending
    ? { status: 'loading' }
    : derivation.isError
      ? isApiError(derivation.error) && derivation.error.status === 404
        ? { status: 'done', derivation: null }
        : { status: 'error', message: message(derivation.error) }
      : {
          status: 'done',
          derivation: derivation.data.derivation,
          resolved: derivation.data.resolvedInputs,
        };
  return (
    <Explanation
      result={run.data.result}
      doc={run.data.input.doc}
      pointer={pointer}
      state={state}
      source={{ kind: 'run', runId, heading }}
    />
  );
}

export interface RunInspectorProps {
  /** For the deep link a stored run's sheet can copy. */
  projectId?: string;
  onSelectNode?: (nodeId: string) => void;
}

/** A centred dialog over the editor, so it never covers the canvas for good; Esc or the close button returns to it. */
export function RunInspector({ projectId, onSelectNode }: RunInspectorProps) {
  const target = useInspector((s) => s.target);
  const canGoBack = useInspector((s) => s.history.length > 0);
  const { back, close } = useInspector.getState();
  const compare = target?.source === 'run' && target.vsRunId ? target.vsRunId : null;

  const copyLink = () => {
    if (target?.source !== 'run' || !projectId) return;
    const url = `${window.location.origin}${runLink(projectId, target.runId, target.pointer, target.vsRunId)}`;
    const manual = () => toast.message('Copy this link', { description: url });
    void copyText(url).then((copied) => (copied ? toast.success('Link copied') : manual()));
  };

  return (
    <D.Root open={target !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/50 motion-safe:animate-[pop_120ms_ease-out]" />
        <D.Content
          aria-describedby={undefined}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-panel motion-safe:animate-[pop_150ms_ease-out]',
            compare ? 'w-[min(calc(100vw-2rem),1000px)]' : 'w-[min(calc(100vw-2rem),620px)]',
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="flex min-w-0 items-start gap-2">
              {canGoBack && (
                <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={back}>
                  <ArrowLeft className="size-4" />
                </Button>
              )}
              <D.Title className="text-base font-semibold text-text">Explain this number</D.Title>
            </div>
            <D.Close
              aria-label="Close"
              className="rounded-md p-1 text-muted outline-none hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="size-4" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {target?.source === 'preview' && (
              <PreviewExplanation pointer={target.pointer} onSelectNode={onSelectNode} />
            )}
            {target?.source === 'run' &&
              (compare ? (
                <div className="grid grid-cols-1 divide-line sm:grid-cols-2 sm:divide-x">
                  <RunExplanation
                    runId={target.runId}
                    pointer={target.pointer}
                    heading="This run"
                  />
                  <RunExplanation
                    runId={compare}
                    pointer={target.pointer}
                    heading="Compared with"
                  />
                </div>
              ) : (
                <RunExplanation runId={target.runId} pointer={target.pointer} heading={null} />
              ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            {target?.source === 'run' && projectId && (
              <Button size="sm" onClick={copyLink}>
                <Copy className="size-3.5" aria-hidden /> Copy link
              </Button>
            )}
            <a
              href="/reference"
              target="_blank"
              rel="noreferrer noopener"
              className={cn(
                'ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted hover:bg-tile-hover hover:text-text',
              )}
            >
              <BookOpen className="size-3.5" aria-hidden /> Engine reference
            </a>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
