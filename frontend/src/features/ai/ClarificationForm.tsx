import type { Clarification, ClarificationAnswers } from '@systemcraft/domain';
import { type FormEvent, useId, useState } from 'react';
import { Button, Input, cn } from '@/shared/ui';

// AIA-FR-18: every question comes with its own typed options, so an answer is always one the engine can use.

type Item = Clarification['items'][number];
interface Choice {
  optionIndex: number;
  text: string;
}

const UNIT: Readonly<Record<string, string>> = {
  rps: 'requests per second',
  x: '× normal traffic',
  s: 'seconds',
  perMonth: 'times a month',
  usd: 'US dollars a month',
  ms: 'milliseconds',
  ratio: 'between 0 and 1',
  KB: 'KB',
  records: 'records',
  perSec: 'per second',
};

const valueOf = (item: Item, choice: Choice): number | null => {
  const option = item.options[choice.optionIndex];
  if (option?.kind !== 'typed' || choice.text.trim() === '') return null;
  const value = Number(choice.text.replaceAll(',', ''));
  return Number.isFinite(value) && value >= option.min && value <= option.max ? value : null;
};
const answered = (item: Item, choice: Choice | undefined): boolean =>
  choice !== undefined &&
  (item.options[choice.optionIndex]?.kind !== 'typed' || valueOf(item, choice) !== null);

/** The requirement with the words a question is about marked. */
function Marked({ text, spans }: { text: string; spans: Item['spans'] }) {
  if (spans.length === 0) return null;
  const parts: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (start < at) continue;
    parts.push({ text: text.slice(at, start), marked: false });
    parts.push({ text: text.slice(start, end), marked: true });
    at = end;
  }
  parts.push({ text: text.slice(at), marked: false });
  return (
    <p className="rounded-lg bg-page/60 px-2.5 py-2 text-xs text-muted">
      {parts.map((p, i) =>
        p.marked ? (
          <mark key={i} className="rounded bg-warning/25 px-0.5 text-text">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}

export function ClarificationForm({
  clarification,
  sourceJobId,
  text,
  pending,
  labelOf = (id) => id,
  onAnswer,
}: {
  clarification: Clarification;
  sourceJobId: string;
  /** The requirement the questions are about. */
  text: string;
  pending: boolean;
  /** A capability's name: questions name it by its ID. */
  labelOf?: (capabilityId: string) => string;
  onAnswer: (answers: ClarificationAnswers) => void;
}) {
  const id = useId();
  const [choices, setChoices] = useState<Record<string, Choice>>(() =>
    // One option needs no choosing.
    Object.fromEntries(
      clarification.items
        .filter((item) => item.options.length === 1)
        .map((item) => [item.itemId, { optionIndex: 0, text: '' }]),
    ),
  );
  const source = text.normalize('NFC');
  const ready = clarification.items.every((item) => answered(item, choices[item.itemId]));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    onAnswer({
      clarificationId: clarification.clarificationId,
      sourceJobId,
      textHash: clarification.textHash,
      items: clarification.items.map((item) => {
        const choice = choices[item.itemId]!;
        const value = valueOf(item, choice);
        return {
          itemId: item.itemId,
          optionIndex: choice.optionIndex,
          ...(value === null ? {} : { value }),
        };
      }),
    });
  };
  return (
    <form onSubmit={submit} aria-label="Questions about the requirement" className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-text">
          {clarification.items.length === 1 ? 'One question first' : 'A few questions first'}
        </h3>
        <p className="mt-0.5 text-xs text-muted">
          The draft starts once these are answered. It lists anything else your text leaves out.
        </p>
      </div>
      {clarification.items.map((item, index) => {
        const choice = choices[item.itemId];
        const { subject } = item;
        const message = subject
          ? item.message.replace(subject, () => `“${labelOf(subject)}”`)
          : item.message;
        return (
          <fieldset key={item.itemId} className="space-y-2 rounded-xl border border-line p-3">
            <legend className="sr-only">{message}</legend>
            <p className="text-[13px] font-medium text-text" aria-hidden>
              {message}
            </p>
            <Marked text={source} spans={item.spans} />
            {item.options.map((option, optionIndex) => {
              const selected = choice?.optionIndex === optionIndex;
              const field = `${id}-${index}-${optionIndex}`;
              const typed = option.kind === 'typed';
              const wrong =
                typed && selected && choice.text.trim() !== '' && valueOf(item, choice) === null;
              return (
                <div key={optionIndex} className="space-y-1.5">
                  {item.options.length > 1 && (
                    <label
                      className={cn(
                        'flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px]',
                        selected
                          ? 'border-accent/60 bg-accent/8 text-text'
                          : 'border-line text-muted hover:bg-tile-hover',
                      )}
                    >
                      <input
                        type="radio"
                        name={`${id}-${index}`}
                        className="accent-[var(--accent)]"
                        checked={selected}
                        onChange={() =>
                          setChoices((c) => ({
                            ...c,
                            [item.itemId]: { optionIndex, text: c[item.itemId]?.text ?? '' },
                          }))
                        }
                      />
                      {option.label}
                    </label>
                  )}
                  {typed && selected && (
                    <div>
                      <label htmlFor={field} className="mb-1 block text-xs text-muted">
                        {item.options.length > 1 ? 'Value' : option.label} ·{' '}
                        {UNIT[option.unit] ?? option.unit}
                      </label>
                      <Input
                        id={field}
                        inputMode="decimal"
                        autoComplete="off"
                        value={choice.text}
                        invalid={wrong}
                        aria-describedby={wrong ? `${field}-error` : undefined}
                        onChange={(e) =>
                          setChoices((c) => ({
                            ...c,
                            [item.itemId]: { optionIndex, text: e.target.value },
                          }))
                        }
                      />
                      {wrong && (
                        <p
                          id={`${field}-error`}
                          role="alert"
                          className="mt-1 text-xs text-critical"
                        >
                          Enter a number from {option.min.toLocaleString('en-US')} to{' '}
                          {option.max.toLocaleString('en-US')}.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        );
      })}
      <Button type="submit" variant="primary" size="sm" disabled={!ready || pending}>
        Continue the draft
      </Button>
    </form>
  );
}
