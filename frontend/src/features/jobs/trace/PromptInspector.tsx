import type { PromptRecordResponse } from '@systemcraft/domain';
import type { ReactNode } from 'react';
import { isApiError } from '@/shared/api/client';
import { plural } from '@/shared/format';
import { EmptyState, Skeleton } from '@/shared/ui';
import { usePromptRecord } from '../api';
import { errorText, fullTime } from '../labels';

// Module 08 JOB-08: the redacted prompt behind one LLM call (ARCHITECTURE §12.4). Project members only; the
// record expires after 7 days. Every text is rendered as plain text.

const ROLE_LABEL: Record<PromptRecordResponse['redactedMessages'][number]['role'], string> = {
  system: 'System',
  user: 'User',
  assistant: 'Assistant',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[11px] font-semibold tracking-wide text-subtle uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** How long until the record is purged; the daily purge deletes it after this. */
function expiresIn(iso: string, now = Date.now()): string {
  const hours = (Date.parse(iso) - now) / 3_600_000;
  if (hours <= 0) return 'expired';
  if (hours < 1) return 'in under an hour';
  if (hours < 48) return `in ${plural(Math.round(hours), 'hour')}`;
  return `in ${plural(Math.round(hours / 24), 'day')}`;
}

const block =
  'max-h-80 overflow-auto rounded-md border border-line bg-page/60 p-2.5 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-text';

export function PromptInspector({ traceId, spanId }: { traceId: string; spanId: string }) {
  const prompt = usePromptRecord(traceId, spanId);
  if (prompt.isPending) {
    return (
      <div className="flex flex-col gap-2 p-4" role="status" aria-label="Loading the prompt">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  if (prompt.isError) {
    return isApiError(prompt.error) && prompt.error.status === 404 ? (
      <EmptyState
        title="Prompt record not available (expired or not in this project)"
        className="py-10"
      >
        Prompt records are kept for 7 days, and only members of the project can read them.
      </EmptyState>
    ) : (
      <EmptyState title="Could not load the prompt" className="py-10">
        {errorText(prompt.error)}
      </EmptyState>
    );
  }
  const record = prompt.data;
  const manifest =
    record.retrievalManifest === null || record.retrievalManifest === undefined
      ? null
      : JSON.stringify(record.retrievalManifest, null, 2);
  return (
    <div className="flex flex-col gap-5 p-4 text-xs">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted">
        <dt>Prompt</dt>
        <dd className="font-mono text-text">{record.promptVersion}</dd>
        <dt>Hash</dt>
        <dd className="font-mono break-all text-text">{record.promptHash}</dd>
        <dt>Expires</dt>
        <dd className="text-text">
          <time dateTime={record.expiresAt}>{fullTime(record.expiresAt)}</time>
          <span className="text-muted"> ({expiresIn(record.expiresAt)})</span>
        </dd>
      </dl>
      <Section title="Redacted messages">
        <ol className="flex flex-col gap-3">
          {record.redactedMessages.map((message, index) => (
            <li key={index} className="flex flex-col gap-1">
              <span className="font-medium text-text">{ROLE_LABEL[message.role]}</span>
              <pre className={block}>{message.text}</pre>
            </li>
          ))}
        </ol>
      </Section>
      <Section title="Retrieval manifest">
        {manifest === null ? (
          <p className="text-muted">None</p>
        ) : (
          <pre className={block}>{manifest}</pre>
        )}
      </Section>
    </div>
  );
}
