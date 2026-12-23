import type { Regime } from '@systemcraft/domain';
import {
  CircleAlert,
  CircleCheck,
  Gauge,
  Info,
  OctagonAlert,
  Sigma,
  TriangleAlert,
} from 'lucide-react';
import { ToggleGroup } from 'radix-ui';
import { type ReactNode, useMemo, useState } from 'react';
import { EmptyState, cn } from '@/shared/ui';
import { buildMessages, type Message, type MessageKind } from './messageList';
import { usePreview } from './preview';
import { explainPreviewNumber } from './run-inspector/store';

// RES-03 message list with its local filter. The filter never hides the verdict: it sits above the list.

const KINDS: { kind: MessageKind; label: string }[] = [
  { kind: 'info', label: 'Info' },
  { kind: 'bottleneck', label: 'Bottleneck' },
  { kind: 'error', label: 'Error' },
  { kind: 'success', label: 'Success' },
];

const ICON = {
  error: { icon: OctagonAlert, className: 'text-critical' },
  warning: { icon: TriangleAlert, className: 'text-warning' },
  info: { icon: Info, className: 'text-info' },
  success: { icon: CircleCheck, className: 'text-healthy' },
} as const;

export function Messages({
  regime,
  verdict,
  labelOf,
  onSelectNode,
  onSelectEdge,
}: {
  regime: Regime;
  /** The verdict line, always shown whatever the filter. */
  verdict: ReactNode;
  labelOf: (nodeId: string) => string;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
}) {
  const result = usePreview((s) => s.result);
  const findings = usePreview((s) => s.findings);
  const coverage = usePreview((s) => s.coverage);
  const [shown, setShown] = useState<MessageKind[]>(KINDS.map((k) => k.kind));
  const messages = useMemo(
    () => buildMessages(result, findings, regime, labelOf),
    [result, findings, regime, labelOf],
  );
  const counts = Object.fromEntries(
    KINDS.map(({ kind }) => [kind, messages.filter((m) => m.kind === kind).length]),
  ) as Record<MessageKind, number>;
  const visible = messages.filter((m) => shown.includes(m.kind));

  return (
    <div className="flex flex-col text-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">{verdict}</div>
        <ToggleGroup.Root
          type="multiple"
          value={shown}
          onValueChange={(value) => setShown(value as MessageKind[])}
          aria-label="Show messages of kind"
          className="flex items-center gap-1"
        >
          {KINDS.map(({ kind, label }) => (
            <ToggleGroup.Item
              key={kind}
              value={kind}
              className="flex h-6 items-center gap-1 rounded-md border border-line px-2 text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent data-[state=on]:border-line-strong data-[state=on]:bg-tile data-[state=on]:text-text"
            >
              {label}
              <span className="font-mono text-[10px] text-subtle tabular-nums">{counts[kind]}</span>
            </ToggleGroup.Item>
          ))}
        </ToggleGroup.Root>
      </div>
      {messages.length === 0 ? (
        <EmptyState title="No messages" icon={<CircleAlert className="size-5" />} className="py-6">
          {result ? 'The design validates and every rule passes.' : 'Computing…'}
        </EmptyState>
      ) : visible.length === 0 ? (
        <p className="px-3 py-4 text-muted">Every kind of message is filtered out.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line/60" aria-label="Messages">
          {visible.map((message) => (
            <MessageRow
              key={message.id}
              message={message}
              labelOf={labelOf}
              onSelectNode={onSelectNode}
              onSelectEdge={onSelectEdge}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-0.5 border-t border-line px-3 py-2 text-subtle">
        {findings.length === 0 && coverage === null && (
          <p>
            Policy checks (G4 coverage, G5 checklist) arrive with the knowledge module; nothing is
            checked on this edit yet.
          </p>
        )}
        <p>
          Computed on save, on the server: cost break-evens (COST-04, COST-06), the cheaper-design
          search (G10) and reviewer findings.
        </p>
      </div>
    </div>
  );
}

function MessageRow({
  message,
  labelOf,
  onSelectNode,
  onSelectEdge,
}: {
  message: Message;
  labelOf: (nodeId: string) => string;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
}) {
  const { icon: Icon, className } = ICON[message.severity];
  const KindIcon = message.kind === 'bottleneck' ? Gauge : Icon;
  // Issues and findings name their component unless the engine's message already starts with it.
  const named =
    message.nodeId && (message.code || message.thisEdit) ? labelOf(message.nodeId) : null;
  const target = named && !message.text.startsWith(named) ? named : null;
  const select = message.nodeId
    ? () => onSelectNode(message.nodeId!)
    : message.edgeId
      ? () => onSelectEdge(message.edgeId!)
      : undefined;
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      <KindIcon
        className={cn('mt-0.5 size-3.5 shrink-0', className)}
        aria-label={message.severity}
      />
      <button
        type="button"
        disabled={!select}
        onClick={select}
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:hover:text-inherit"
      >
        <span className="text-text">
          {target && <span className="font-medium">{target}: </span>}
          {message.text}
        </span>
        {message.detail && <span className="text-muted">{message.detail}</span>}
      </button>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {message.thisEdit && (
          <span className="rounded-full border border-line px-1.5 text-[10px] text-muted">
            this edit
          </span>
        )}
        {message.pointer && (
          <button
            type="button"
            onClick={() => explainPreviewNumber(message.pointer!)}
            aria-label={`Explain: ${message.text}`}
            title="Explain this number"
            className="rounded p-0.5 text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Sigma className="size-3.5" />
          </button>
        )}
        {message.code && <span className="font-mono text-[10px] text-subtle">{message.code}</span>}
      </span>
    </li>
  );
}
