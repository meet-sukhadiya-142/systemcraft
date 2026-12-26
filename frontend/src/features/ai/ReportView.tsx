import type { DecisionReportDetail, ScenarioSet, StoredRun } from '@systemcraft/domain';
import { useQueries } from '@tanstack/react-query';
import { CircleCheck, Copy, ExternalLink, TriangleAlert } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ceiling, checkValue, dimension, ExplainNumber } from '@/features/results';
import { CompareTable, ComparisonOutcome } from '@/features/scenarios';
import { engineRunQuery, useProject } from '@/shared/api/queries';
import { Button, Skeleton } from '@/shared/ui';
import { useScenarioSet } from './api';
import { cardName, Rendered, sourceNumbers } from './Rendered';
import {
  answersOf,
  basisText,
  DEGRADED,
  LIMITS,
  optionName,
  reportText,
  sidesOf,
} from './reportText';
import { copyText } from '@/shared/browser';

// AID-FR-04 to 07 (A§10.7): the stored comparison as a document. The decision, verdicts and figures are the
// comparison's own and every one opens its run; the model's part is the cited text between them.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {children}
    </section>
  );
}

export function ReportView({
  report,
  projectId,
  job,
  onAgain,
}: {
  report: DecisionReportDetail;
  projectId: string;
  /** The state, origin and charge of the job that wrote it. */
  job: ReactNode;
  onAgain?: (() => void) | undefined;
}) {
  const stored = useScenarioSet(report.scenarioSetId);
  const set = stored.data;
  const runIds = [...new Set(report.options.flatMap((o) => o.runId ?? []))];
  const runs = useQueries({ queries: runIds.map((id) => engineRunQuery(id)) });
  const runOf = (optionId: string | undefined): StoredRun | undefined => {
    const runId = report.options.find((o) => o.optionId === optionId)?.runId;
    return runId ? runs[runIds.indexOf(runId)]?.data : undefined;
  };
  const nodes = runs.flatMap((r) => r.data?.input.doc.nodes ?? []);
  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.label ?? id;
  const { recommendation, noFit } = report.comparison;
  const decided = recommendation?.optionId ?? noFit?.closestOptionId;
  const decidedRun = runOf(decided);
  const name = (optionId: string) => optionName(report, optionId, labelOf);
  const answers = answersOf(report);
  const numbers = sourceNumbers(answers);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 text-xs text-muted">
          {set && <Basis set={set} projectId={projectId} />}
          {job}
        </div>
        <CopyReport text={() => reportText(report, set, labelOf)} />
      </div>
      {report.status === 'degraded' && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-text"
        >
          <TriangleAlert className="size-3.5 text-warning" aria-hidden /> {DEGRADED}
          {onAgain && (
            <Button size="sm" onClick={onAgain}>
              Try again
            </Button>
          )}
        </div>
      )}

      <Section title="Decision">
        {recommendation && (
          <p className="flex items-center gap-2 rounded-lg border border-healthy/40 bg-healthy/10 px-3 py-2.5 text-xs font-medium text-text">
            <CircleCheck className="size-3.5 text-healthy" aria-hidden /> Recommended:{' '}
            {name(recommendation.optionId)}
          </p>
        )}
        {set && <ComparisonOutcome set={set} labelOf={labelOf} />}
        <Rendered answer={report.narrative} numbers={numbers} />
      </Section>

      <Section title="Options">
        {set ? (
          <CompareTable set={set} />
        ) : stored.isError ? (
          <p role="alert" className="text-xs text-critical">
            The stored comparison could not be loaded: {stored.error.message}
          </p>
        ) : (
          <Skeleton className="h-40" />
        )}
      </Section>

      <Section title="For and against">
        <TradeOffs report={report} numbers={numbers} name={name} />
      </Section>

      {(report.risks ?? []).length > 0 && (
        <Section title="Risks and what to do">
          <ul className="space-y-1.5">
            {(report.risks ?? []).map((risk, i) => (
              <li key={i}>
                <Rendered answer={risk} numbers={numbers} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {decided !== undefined && decidedRun && (
        <Section title="What would change this decision">
          <Margins run={decidedRun} label={name(decided)} labelOf={labelOf} />
        </Section>
      )}

      <Section title="Sources">
        <Sources
          report={report}
          numbers={numbers}
          runs={runs.flatMap((r) => (r.data ? [r.data] : []))}
        />
      </Section>

      <footer className="space-y-1 border-t border-line pt-3 text-xs text-subtle">
        <p>{LIMITS}</p>
        <p className="font-mono text-[11px] break-all">
          {Object.entries(report.versions)
            .map(([key, version]) => `${key} ${version.slice(0, 24)}`)
            .join(' · ')}
        </p>
      </footer>
    </div>
  );
}

function Basis({ set, projectId }: { set: ScenarioSet; projectId: string }) {
  const head = useProject(projectId).data?.project.headVersionId;
  const saved = new Date(set.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <>
      <p>
        <span className="text-text">Compared {saved}:</span> {basisText(set)}
      </p>
      {head && head !== set.versionId && (
        <p className="text-warning">
          This is about an earlier design. Compare again to include your later changes.
        </p>
      )}
    </>
  );
}

function TradeOffs({
  report,
  numbers,
  name,
}: {
  report: DecisionReportDetail;
  numbers: ReadonlyMap<string, number>;
  name: (optionId: string) => string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {report.options.map(({ optionId }) => {
        const label = name(optionId);
        const missing = report.missingDimensions.filter((m) => m.optionId === optionId);
        return (
          <section
            key={optionId}
            aria-label={label}
            className="rounded-xl border border-line p-3 text-xs"
          >
            <h4 className="text-sm font-semibold text-text">{label}</h4>
            {(['pro', 'con'] as const).map((polarity) => {
              const sides = sidesOf(report, optionId, polarity);
              return (
                <div key={polarity} className="mt-2">
                  <h5 className="font-medium text-muted">
                    {polarity === 'pro' ? 'For' : 'Against'}
                  </h5>
                  {sides.length === 0 && <p className="text-subtle">No reviewed evidence.</p>}
                  {sides.map((side, i) => (
                    <div key={i} className="mt-1">
                      <p className="text-[11px] text-subtle">{dimension(side.dimension)}</p>
                      <Rendered
                        answer={side.rendered}
                        numbers={numbers}
                        className="text-xs leading-5"
                      />
                    </div>
                  ))}
                </div>
              );
            })}
            {missing.length > 0 && (
              <p className="mt-2 text-subtle">
                Not assessed: {missing.map((m) => dimension(m.dimension)).join(', ')}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

const CHECK = { throughput: 'Throughput', latency: 'Latency', budget: 'Monthly cost' } as const;

/** How far the chosen design is from its limits: stored figures beside their targets, nothing worked out here. */
function Margins({
  run: { runId, result },
  label,
  labelOf,
}: {
  run: StoredRun;
  label: string;
  labelOf: (nodeId: string) => string;
}) {
  const { ceilings, verdict } = result;
  return (
    <ul className="list-inside list-disc space-y-1 text-[13px] text-text">
      <li>
        {label} breaks at{' '}
        <ExplainNumber runId={runId} pointer="/ceilings/breaksAtRps" label="Breaks at">
          {ceiling(ceilings.breaksAtRps)}
        </ExplainNumber>
        {ceilings.breaksAtNodeId && `, limited by ${labelOf(ceilings.breaksAtNodeId)}`}
        {ceilings.breaksAtDimension && ` (${dimension(ceilings.breaksAtDimension)})`}.
      </li>
      {verdict.checks.map((check) => {
        if (check.status === 'UNAVAILABLE') return null;
        const regime = check.regime && check.regime !== 'baseline' ? ` (${check.regime})` : '';
        const title = `${CHECK[check.check]}${regime}`;
        return (
          <li key={title}>
            {title}:{' '}
            <ExplainNumber runId={runId} pointer={check.evidencePointer} label={title}>
              {checkValue(check.actual, check.unit)}
            </ExplainNumber>{' '}
            {check.status === 'PASS' ? 'meets' : 'misses'} the target of{' '}
            {checkValue(check.target, check.unit)}.
          </li>
        );
      })}
    </ul>
  );
}

function Sources({
  report,
  numbers,
  runs,
}: {
  report: DecisionReportDetail;
  numbers: ReadonlyMap<string, number>;
  runs: readonly StoredRun[];
}) {
  const cited = new Map(
    answersOf(report).flatMap((a) =>
      a.segments.flatMap((s) => (s.kind === 'citation' ? [[s.factId, s] as const] : [])),
    ),
  );
  const prices = new Map<string, Set<string>>();
  for (const { result } of runs) {
    if (result.cost.status !== 'AVAILABLE') continue;
    for (const line of result.cost.lines)
      for (const { sourceUrl } of line.priceRefs)
        prices.set(sourceUrl, (prices.get(sourceUrl) ?? new Set()).add(line.item));
  }
  const link = (url: string, text: string) => (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-accent hover:underline"
    >
      {text} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
  return (
    <div className="space-y-2 text-xs text-muted">
      {cited.size === 0 && <p>No knowledge card is cited.</p>}
      <ol aria-label="Knowledge cards" className="space-y-1">
        {[...cited].map(([factId, s]) => (
          <li key={factId}>
            [{numbers.get(factId)}] {link(s.sourceUrl, cardName(s.cardId))}
          </li>
        ))}
      </ol>
      {prices.size > 0 && (
        <details>
          <summary className="cursor-pointer text-text">Price sources ({prices.size})</summary>
          <ul aria-label="Price sources" className="mt-1 space-y-1">
            {[...prices].map(([url, items]) => (
              <li key={url}>{link(url, [...items].join(', '))}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Copies the text; where the browser refuses, shows it to be selected by hand. */
function CopyReport({ text }: { text: () => string }) {
  const [manual, setManual] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const copy = async () => {
    const value = text();
    if (await copyText(value)) {
      setManual(null);
      toast.success('Report copied');
    } else {
      setManual(value);
      requestAnimationFrame(() => area.current?.select());
    }
  };
  return (
    <div className="flex flex-col items-end gap-2">
      <Button size="sm" onClick={() => void copy()}>
        <Copy className="size-3.5" aria-hidden /> Copy report
      </Button>
      {manual !== null && (
        <div className="w-[min(80vw,420px)] space-y-1 text-xs">
          <p role="alert" className="text-warning">
            Your browser did not allow copying. Select the text and copy it yourself.
          </p>
          <textarea
            ref={area}
            readOnly
            aria-label="Report text"
            value={manual}
            className="h-40 w-full rounded-lg border border-line bg-page p-2 font-mono text-[11px] text-text"
          />
        </div>
      )}
    </div>
  );
}
