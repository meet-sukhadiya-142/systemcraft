import {
  type AdvisorMessage,
  type ArchitectureDoc,
  type ScenarioSpec,
  scenarioSpecSchema,
} from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, MessageSquarePlus, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { JobStateChip, useJobState, useSubmitJob } from '@/features/jobs';
import { isApiError } from '@/shared/api/client';
import { Button, Skeleton, Spinner } from '@/shared/ui';
import { aiKeys, useThread } from './api';
import { QUESTION_EXAMPLES } from './examples';
import { Outdated, useOutdated } from './Outdated';
import { Rendered } from './Rendered';
import { RequirementBox, sendable } from './RequirementBox';
import { openStoredReport } from './reportStore';
import {
  type AssistantPort,
  jobEffort,
  openAssistant,
  rememberThread,
  useAssistant,
} from './store';
import { randomUuid } from '@/shared/browser';

// AIA-FR-21: questions and answers about the saved design. A figure opens its run, a suggestion runs in one click.

/** The parts of a message its shared schema leaves open: what ran, and what to try next. */
function extrasOf(message: AdvisorMessage): {
  reportId: string | null;
  next: ScenarioSpec[];
  questions: string[];
  actions: string[];
} {
  const { toolResults, suggestedScenarios, suggestedQuestions, suggestedActions } = message;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 4) : [];
  const ran = Array.isArray(toolResults)
    ? (toolResults as { tool?: unknown; ref?: unknown }[])
    : [];
  const report = ran.find((r) => r?.tool === 'report')?.ref;
  return {
    reportId: typeof report === 'string' ? report : null,
    next: (Array.isArray(suggestedScenarios) ? suggestedScenarios : []).flatMap((spec) => {
      const parsed = scenarioSpecSchema.safeParse(spec);
      return parsed.success ? [parsed.data] : [];
    }),
    questions: strings(suggestedQuestions),
    actions: strings(suggestedActions),
  };
}

const TARGET: Readonly<Record<string, string>> = {
  'nosql.dynamodb': 'DynamoDB',
  'serverless.lambda': 'Lambda',
  'loadBalancer.alb': 'a load balancer',
  queueWorker: 'a queue and worker',
};

function suggestionLabel(spec: ScenarioSpec, doc: ArchitectureDoc): string {
  const name = (id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
  switch (spec.kind) {
    case 'surge':
      return `Try ${spec.multiplier}× traffic`;
    case 'scaling':
      return `Scale ${name(spec.nodeId)}`;
    default:
      return 'nodeId' in spec
        ? `Swap ${name(spec.nodeId)} for ${TARGET[spec.target] ?? spec.target}`
        : 'Put a queue in front of a write';
  }
}

/** Whether a suggestion still fits the design on screen. */
const fits = (spec: ScenarioSpec, doc: ArchitectureDoc): boolean =>
  'nodeId' in spec
    ? doc.nodes.some((n) => n.id === spec.nodeId)
    : 'edgeId' in spec
      ? doc.edges.some((e) => e.id === spec.edgeId)
      : true;

const Question = ({ text }: { text: string }) => (
  <p className="ml-8 self-end rounded-2xl rounded-br-md bg-accent/12 px-3 py-2 text-[13px] break-words whitespace-pre-line text-text">
    {text}
  </p>
);

function Answer({
  message,
  doc,
  port,
  onReport,
  onAgain,
  onAsk,
}: {
  message: AdvisorMessage;
  doc: ArchitectureDoc;
  port: AssistantPort;
  onReport: (reportId: string) => void;
  /** Asks the same question about the design as it is now. */
  onAgain: (() => void) | null;
  /** Asks a suggested question; null while another one is being answered. */
  onAsk: ((question: string) => void) | null;
}) {
  const { reportId, next, questions, actions } = extrasOf(message);
  const outdated = useOutdated(port.projectId, message.versionId);
  if (!message.answer) return null;
  const possible = port.canEdit ? next.filter((spec) => fits(spec, doc)) : [];
  return (
    <article className="space-y-2">
      <Rendered answer={message.answer} />
      {outdated && (
        <Outdated
          action={
            onAgain && (
              <Button size="sm" onClick={onAgain}>
                Ask again
              </Button>
            )
          }
        >
          This answer is about an earlier version of the design.
        </Outdated>
      )}
      {port.canEdit && questions.length > 0 && (
        <div className="flex flex-col items-start gap-1.5" role="group" aria-label="Try asking">
          <p className="text-xs text-muted">Try asking</p>
          {questions.map((question) => (
            <Button
              key={question}
              variant="outline"
              size="sm"
              disabled={!onAsk}
              onClick={() => onAsk?.(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      )}
      {(reportId !== null || possible.length > 0 || (port.canEdit && actions.length > 0)) && (
        <div className="flex flex-wrap gap-1.5">
          {reportId !== null && (
            <Button variant="outline" size="sm" onClick={() => onReport(reportId)}>
              <FileText className="size-3.5" aria-hidden /> Open as report
            </Button>
          )}
          {port.canEdit && actions.includes('run_review') && (
            <Button variant="outline" size="sm" onClick={() => openAssistant('review')}>
              Get an AI review
            </Button>
          )}
          {port.canEdit && actions.includes('failure_tests') && (
            <Button variant="outline" size="sm" onClick={port.openFailures}>
              Open failure tests
            </Button>
          )}
          {possible.map((spec, i) => (
            <Button key={i} variant="outline" size="sm" onClick={() => port.runScenario(spec)}>
              {suggestionLabel(spec, doc)}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}

export function AdvisorChat({ port, doc }: { port: AssistantPort; doc: ArchitectureDoc }) {
  const { threadId, asked, set, suggestedQuestion } = useAssistant();
  const client = useQueryClient();
  const submit = useSubmitJob();
  const [text, setText] = useState('');
  // A question suggested elsewhere is filled in once, for the person to read, change and send.
  useEffect(() => {
    if (suggestedQuestion === null) return;
    setText(suggestedQuestion);
    set({ suggestedQuestion: null });
  }, [suggestedQuestion, set]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handle = useJobState(asked?.jobId ?? null);
  const { state, record } = handle;
  const thread = useThread(threadId);
  const messages = thread.data?.messages ?? [];
  const busy = saving || submit.isPending || (asked !== null && !state?.done && !handle.error);

  // The first question makes the thread; its job says which one.
  const madeThread = record?.threadId ?? null;
  useEffect(() => {
    if (madeThread && madeThread !== threadId) rememberThread(port.projectId, madeThread);
  }, [madeThread, threadId, port.projectId]);

  const answered = state?.done === true && state.result?.type === 'advisor_message';
  useEffect(() => {
    if (!answered || !madeThread) return;
    let current = true;
    void client.invalidateQueries({ queryKey: aiKeys.thread(madeThread) }).then(() => {
      if (current) set({ asked: null });
    });
    return () => void (current = false);
  }, [answered, madeThread, client, set]);

  // A thread of another workspace, or one that is gone: start again.
  useEffect(() => {
    if (isApiError(thread.error) && thread.error.status === 404) {
      rememberThread(port.projectId, null);
    }
  }, [thread.error, port.projectId]);

  const send = async (question: string) => {
    if (busy || !sendable(question)) return;
    setSaving(true);
    setProblem(null);
    try {
      const versionId = await port.save();
      if (!versionId) throw new Error('Your latest edits could not be saved yet. Try again.');
      const { jobId } = await submit.mutateAsync({
        kind: 'advise',
        projectId: port.projectId,
        versionId,
        idempotencyKey: randomUuid(),
        input: {
          kind: 'advise',
          question,
          ...jobEffort(useAssistant.getState()),
          basis: port.basis(versionId),
          ...(threadId ? { threadId } : {}),
        },
      });
      set({ asked: { jobId, question } });
      setText('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The question could not be sent.');
    } finally {
      setSaving(false);
    }
  };

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, asked, state?.done]);

  // The job writes the question to the thread early on; it is shown once.
  const shown =
    asked && messages.at(-1)?.role === 'user' && messages.at(-1)?.question === asked.question
      ? messages.slice(0, -1)
      : messages;
  const failed = asked !== null && state?.done === true && !answered;
  const empty = shown.length === 0 && !asked;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div role="log" aria-label="Conversation" className="flex flex-col gap-4">
          {threadId && thread.isPending && <Skeleton className="h-24" />}
          {empty && !(threadId && thread.isPending) && (
            <div className="space-y-3">
              <p className="text-[13px] text-muted">
                Ask about this design, a what-if or how a component works. Every figure comes from
                an engine run and opens its calculation.
              </p>
              {port.canEdit && (
                <div className="flex flex-col items-start gap-1.5">
                  {QUESTION_EXAMPLES.map((question) => (
                    <Button
                      key={question}
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void send(question)}
                    >
                      {question}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
          {shown.map((message, i) =>
            message.role === 'user' ? (
              <Question key={message.messageId} text={message.question ?? ''} />
            ) : (
              <Answer
                key={message.messageId}
                message={message}
                doc={doc}
                port={port}
                onReport={openStoredReport}
                onAgain={
                  port.canEdit && !busy && shown[i - 1]?.question
                    ? () => void send(shown[i - 1]?.question ?? '')
                    : null
                }
                onAsk={busy ? null : (question) => void send(question)}
              />
            ),
          )}
          {asked && (
            <>
              <Question text={asked.question} />
              {!answered && <JobStateChip job={handle} readOnly={!port.canEdit} />}
              {failed && (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-critical/40 bg-critical/8 p-3 text-xs text-text"
                >
                  <p>
                    {state?.error?.message ??
                      (state?.status === 'cancelled'
                        ? 'The question was cancelled.'
                        : 'The question could not be answered.')}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setText(asked.question);
                      set({ asked: null });
                    }}
                  >
                    Edit and ask again
                  </Button>
                </div>
              )}
            </>
          )}
          <div ref={end} />
        </div>
      </div>
      {port.canEdit ? (
        <form
          className="border-t border-line p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send(text);
          }}
        >
          <RequirementBox
            label="Your question"
            rows={2}
            placeholder="For example: would read replicas fix the 3× bottleneck?"
            value={text}
            onChange={setText}
            onSubmit={() => void send(text)}
          />
          {problem && (
            <p role="alert" className="mb-2 text-xs text-critical">
              {problem}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            {messages.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  set({ asked: null });
                  rememberThread(port.projectId, null);
                }}
              >
                <MessageSquarePlus className="size-3.5" aria-hidden /> New conversation
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" size="sm" disabled={busy || !sendable(text)}>
              {busy ? <Spinner className="size-3" /> : <Send className="size-3.5" aria-hidden />}{' '}
              Ask
            </Button>
          </div>
        </form>
      ) : (
        <p className="border-t border-line p-4 text-xs text-muted">
          Viewers can read answers but not ask questions.
        </p>
      )}
    </div>
  );
}
