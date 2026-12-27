import type { ArchitectureDoc, Finding } from '@systemcraft/domain';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { evaluatePreview } from '@/features/results';
import { Badge, Button, formatMoney } from '@/shared/ui';
import { usePreviewBundle } from '@/shared/api/queries';
import { useFindings } from './api';
import { PreviewFix } from './PreviewFix';
import { RULE_WORDS } from './ruleWords';
import { type AssistantPort, openAssistant, suggestQuestion } from './store';

// AID-FR-20: what the design rules (G5) found on the saved design, beside the AI's review. The reviewer is told not to
// repeat it, so without this a review looks complete while a missing firewall or standby goes unmentioned. It reads
// the findings the Review tab already has: no AI, no cost, and nothing here changes the design.

const SEVERITY = {
  error: { label: 'Serious', tone: 'critical', icon: CircleAlert },
  warn: { label: 'Warning', tone: 'warning', icon: TriangleAlert },
  info: { label: 'Suggestion', tone: 'info', icon: Info },
} as const;
const RANK = { error: 0, warn: 1, info: 2 } as const;

interface Group {
  item: string;
  severity: Finding['severity'];
  nodeIds: string[];
  /** The rule's own message, for one that has no plain words yet. */
  message: string;
}

/** One entry for each rule, with every component it was found on; the most serious first. */
export function groupRules(findings: readonly Finding[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of findings) {
    if (f.source !== 'checklist') continue;
    const known = groups.get(f.item);
    if (known) {
      known.nodeIds = [...new Set([...known.nodeIds, ...f.nodeIds])];
      if (RANK[f.severity] < RANK[known.severity]) known.severity = f.severity;
    } else
      groups.set(f.item, {
        item: f.item,
        severity: f.severity,
        nodeIds: [...f.nodeIds],
        message: typeof f.message === 'string' ? f.message : '',
      });
  }
  return [...groups.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const RULES_ID = 'rule-findings';

/** One line for the top of the tab, so nobody takes the AI's findings for all there is. */
export function RuleSummary({ port, versionId }: { port: AssistantPort; versionId: string }) {
  const groups = groupRules(useFindings(port.projectId, { versionId }).data?.findings ?? []);
  const count = (s: Group['severity']) => groups.filter((g) => g.severity === s).length;
  const parts = [
    ...(count('error') ? [`${count('error')} serious`] : []),
    ...(count('warn') ? [plural(count('warn'), 'warning')] : []),
  ];
  if (parts.length === 0) return null;
  return (
    <p className="rounded-lg border border-line bg-page/40 px-3 py-2 text-xs text-text">
      The automatic checks also found {parts.join(' and ')}.{' '}
      <button
        type="button"
        className="rounded text-accent underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        onClick={() => document.getElementById(RULES_ID)?.scrollIntoView?.({ block: 'start' })}
      >
        See them below
      </button>
    </p>
  );
}

export function RuleFindings({
  port,
  doc,
  versionId,
}: {
  port: AssistantPort;
  doc: ArchitectureDoc;
  versionId: string;
}) {
  const query = useFindings(port.projectId, { versionId });
  if (!query.data) return null;
  const groups = groupRules(query.data.findings);
  const important = groups.filter((g) => g.severity !== 'info');
  const suggestions = groups.filter((g) => g.severity === 'info');
  const card = (group: Group) => <RuleCard key={group.item} group={group} port={port} doc={doc} />;
  return (
    <section
      id={RULES_ID}
      aria-label="Rule checks"
      className="scroll-mt-4 space-y-3 border-t border-line pt-4"
    >
      <h3 className="text-sm font-semibold text-text">Found by the automatic checks</h3>
      <p className="text-xs text-muted">
        Fixed design rules, checked every time you save. They use no AI and cost nothing.
      </p>
      {important.length === 0 && <p className="text-xs text-muted">No warning on this design.</p>}
      {important.length > 0 && <ul className="space-y-2">{important.map(card)}</ul>}
      {suggestions.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">
            Suggestions ({suggestions.length})
          </summary>
          <ul className="mt-2 space-y-2">{suggestions.map(card)}</ul>
        </details>
      )}
    </section>
  );
}

/** How far the bill is from the budget, worked out by the engine in the browser; null until it is known. */
function useBudget(asked: boolean, doc: ArchitectureDoc): { text: string; over: boolean } | null {
  const { data } = useQuery({
    queryKey: ['budget-room', doc],
    queryFn: async () => {
      const { result } = await evaluatePreview({ doc });
      return result.valid && result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;
    },
    enabled: asked,
    gcTime: 0,
  });
  const budget = doc.constraints.monthlyBudgetUsd * 1_000_000;
  return asked && typeof data === 'number'
    ? { text: budgetText(data, budget), over: data > budget }
    : null;
}

export const budgetText = (cost: number, budget: number): string =>
  cost > budget
    ? `The monthly cost is ${formatMoney(cost)}, which is ${formatMoney(cost - budget)} over your budget of ${formatMoney(budget)}.`
    : `The monthly cost is ${formatMoney(cost)}, which leaves ${formatMoney(budget - cost)} of your budget of ${formatMoney(budget)}.`;

function RuleCard({
  group,
  port,
  doc,
}: {
  group: Group;
  port: AssistantPort;
  doc: ArchitectureDoc;
}) {
  const bundle = usePreviewBundle().data;
  const { label, tone, icon: Icon } = SEVERITY[group.severity];
  // The canvas can be a step ahead of the saved version, so a component may already be gone.
  const parts = group.nodeIds.map((id) => ({
    id,
    label: doc.nodes.find((n) => n.id === id)?.label ?? null,
  }));
  const names = parts.map((p) => p.label ?? p.id).join(', ');
  const words = RULE_WORDS[group.item];
  const budget = useBudget(group.item === 'COST-01', doc);
  const problem = budget?.text ?? words?.problem(names) ?? group.message;
  return (
    <li className="space-y-2 rounded-xl border border-line bg-page/40 p-3">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={tone}>
          <Icon className="size-3" aria-hidden /> {label}
        </Badge>
        <span className="font-medium text-text">{words?.title ?? group.item}</span>
      </div>
      <div className="space-y-1 text-[13px] leading-6 text-text">
        <p>{problem}</p>
        {words && (
          <>
            <p className="text-muted">
              {budget?.over
                ? 'The design cannot meet its targets until this is solved.'
                : words.why}
            </p>
            <p>
              <strong className="font-semibold">What to do:</strong> {words.todo}
            </p>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {parts.map((p) => (
          <Button
            key={p.id}
            size="sm"
            variant="outline"
            aria-label={`Show ${p.label ?? p.id}`}
            disabled={p.label === null}
            onClick={() => port.focusNode(p.id)}
          >
            {p.label ?? `${p.id} (removed)`}
          </Button>
        ))}
        {port.canEdit && (
          <Button
            size="sm"
            variant="outline"
            title="Opens Ask with this question filled in. Nothing is sent until you press Ask."
            onClick={() => suggestQuestion(`How do I fix this in my design? ${problem}`)}
          >
            How do I solve this?
          </Button>
        )}
        {port.canEdit && bundle && (
          <PreviewFix
            item={group.item}
            nodeIds={group.nodeIds}
            port={port}
            doc={doc}
            bundles={bundle.bundles}
          />
        )}
        {port.canEdit && group.item === 'COST-01' && (
          <Button size="sm" variant="outline" onClick={() => openAssistant('optimise')}>
            Open Optimise
          </Button>
        )}
      </div>
    </li>
  );
}
