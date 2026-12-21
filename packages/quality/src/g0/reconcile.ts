import {
  isId,
  sha256Hex,
  type Clarification,
  type ClarificationOption,
  type CrossCheckExtractionFn,
  type DomainProfile,
  type G0Report,
  type ParsedSpan,
  type StatedInputName,
} from '@systemcraft/domain';
import { FIELD_UNITS, parseQuantities } from './parse.js';

// G0 span reconciliation (DEV-3 E3-D1-04, A§10.5 step B). The model's omissions never pass silently: every parsed span
// ends bound to a field, explicitly rejected or explicitly queried, and only then do domain defaults fill what is still
// unset. Pure and deterministic: no clock, randomness or I/O.

type Item = Clarification['items'][number];
type Field = StatedInputName;
type Answered = {
  name: Field;
  value: number;
  unit: string;
  span: [number, number] | null;
  subject?: string;
};

/** Workload and constraint fields the engine always needs: missing with no domain default → missing_required. */
export const CORE_FIELDS: readonly Field[] = [
  'rps',
  'readShare',
  'payloadKB',
  'maxLatencyMs',
  'budgetUsd',
];

const LABELS: Readonly<Record<Field, string>> = {
  rps: 'request rate',
  peakMultiplier: 'peak multiplier',
  peakDurationSec: 'peak duration',
  peaksPerMonth: 'peaks per month',
  budgetUsd: 'monthly budget',
  maxLatencyMs: 'mean-latency target',
  readShare: 'read share',
  payloadKB: 'payload size',
  cacheHitRatio: 'cache hit ratio',
  recordsPerFile: 'records per file',
  rateLimitRps: 'provider rate limit',
  sendRatePerSec: 'send rate',
};

/** The range a typed answer may take, in the field's unit. */
const TYPED_RANGES: Readonly<Record<Field, { min: number; max: number }>> = {
  rps: { min: 1, max: 1_000_000 },
  peakMultiplier: { min: 1, max: 100 },
  peakDurationSec: { min: 1, max: 86_400 },
  peaksPerMonth: { min: 1, max: 744 },
  budgetUsd: { min: 1, max: 10_000_000 },
  maxLatencyMs: { min: 1, max: 60_000 },
  readShare: { min: 0, max: 1 },
  payloadKB: { min: 0.001, max: 1_048_576 },
  cacheHitRatio: { min: 0, max: 1 },
  recordsPerFile: { min: 1, max: 1_000_000_000 },
  rateLimitRps: { min: 1, max: 1_000_000 },
  sendRatePerSec: { min: 1, max: 1_000_000 },
};

function isField(value: string): value is Field {
  return Object.hasOwn(FIELD_UNITS, value);
}

function typed(field: Field, label = `enter the ${LABELS[field]}`): ClarificationOption {
  return { kind: 'typed', unit: FIELD_UNITS[field], ...TYPED_RANGES[field], label };
}

function quote(text: string, span: ParsedSpan): string {
  return text.slice(span.span[0], span.span[1]);
}

function boundField(span: ParsedSpan): Field | null {
  return span.binding !== null && 'field' in span.binding && isField(span.binding.field)
    ? span.binding.field
    : null;
}

/** Profile values per stated input, in a stable order (workload, peak and constraint defaults, A§10.5 step C). */
function profileDefaults(profile: DomainProfile | null): Map<Field, number> {
  const defaults = new Map<Field, number>();
  if (profile === null) return defaults;
  const peak = profile.peak ?? profile.workload.peak;
  const values: [Field, number | undefined][] = [
    ['rps', profile.workload.rps],
    ['readShare', profile.workload.readShare],
    ['payloadKB', profile.workload.payloadKB],
    ['peakMultiplier', peak?.multiplier],
    ['peakDurationSec', peak?.durationSec],
    ['peaksPerMonth', peak?.perMonth],
    ['maxLatencyMs', profile.constraints.maxLatencyMs],
  ];
  for (const [field, value] of values) if (value !== undefined) defaults.set(field, value);
  return defaults;
}

export const crossCheckExtraction: CrossCheckExtractionFn = (text, spec, ctx) => {
  const normalised = text.normalize('NFC');
  const textHash = sha256Hex(normalised);
  const spans = parseQuantities(normalised);
  const subjects = new Map<number, string>();
  const items: Item[] = [];
  const conflicts: G0Report['conflicts'] = [];
  const defaults = profileDefaults(ctx.profile);
  const required = [...new Set<Field>([...CORE_FIELDS, ...ctx.requiredInputs])];

  // 1. The model's bindings: the ID exists, the unit matches the field and the field is a candidate of the span.
  for (const stated of spec.stated) {
    const index = spans.findIndex((span) => span.inputId === stated.inputId);
    const span = spans[index];
    if (span === undefined || span.binding !== null) continue;
    if (FIELD_UNITS[stated.name] !== span.unit || !span.candidateFields.includes(stated.name)) {
      continue;
    }
    span.binding = { field: stated.name, by: 'model' };
    if (stated.subject !== undefined) subjects.set(index, stated.subject);
  }

  // 2. Every span the model did not bind: one candidate → bound by code; several → asked, one option per candidate
  // field; none → rejected with the reason.
  spans.forEach((span, index) => {
    if (span.binding !== null) return;
    const fields = span.candidateFields.filter(isField);
    const [first] = fields;
    if (first === undefined) {
      span.binding = { rejected: 'No stated input takes this quantity' };
    } else if (fields.length === 1) {
      span.binding = { field: first, by: 'code' };
    } else {
      const options = fields.map((field): ClarificationOption => ({
        kind: 'use_span',
        spanIndex: index,
        field,
        label: `use it as the ${LABELS[field]}`,
      }));
      if (!fields.some((field) => required.includes(field))) {
        options.push({ kind: 'not_a_requirement', spanIndex: index, label: 'not a requirement' });
      }
      items.push({
        itemId: `unbound_quantity/${span.inputId}`,
        field: first,
        spans: [span.span],
        kind: 'unbound_quantity',
        message: `"${quote(normalised, span)}" could be the ${fields
          .map((field) => LABELS[field])
          .join(' or the ')}`,
        options,
      });
    }
  });

  // 4. Percentile latency targets are not modelled (mean only, P99 is P1): asked, or rejected when a mean target exists.
  const latencySpans = spans.filter((span) => boundField(span) === 'maxLatencyMs');
  const hasMeanTarget = latencySpans.some((span) => span.percentile === null);
  for (const span of latencySpans) {
    if (span.percentile === null) continue;
    const message = `P${span.percentile} targets are not modelled; the engine checks mean latency (P${span.percentile} is P1)`;
    if (hasMeanTarget) {
      span.binding = { rejected: message };
      continue;
    }
    span.binding = null;
    items.push({
      itemId: `unsupported_target/${span.inputId}`,
      field: 'maxLatencyMs',
      spans: [span.span],
      kind: 'unsupported_target',
      message,
      options: [
        {
          kind: 'use_value',
          value: span.value,
          unit: 'ms',
          label: `use ${span.value} ms as the mean-latency target`,
        },
        typed('maxLatencyMs', 'enter a mean-latency target'),
      ],
    });
  }

  // 3. Conflicts: spans bound to one field (and, for per-sink inputs, one subject) with different values.
  const groups = new Map<string, { field: Field; subject?: string; indexes: number[] }>();
  spans.forEach((span, index) => {
    const field = boundField(span);
    if (field === null) return;
    const subject = subjects.get(index);
    const key = `${field}/${subject ?? ''}`;
    const group = groups.get(key) ?? {
      field,
      ...(subject === undefined ? {} : { subject }),
      indexes: [],
    };
    group.indexes.push(index);
    groups.set(key, group);
  });
  for (const group of groups.values()) {
    const members = group.indexes.flatMap((index) => spans[index] ?? []);
    if (new Set(members.map((span) => span.value)).size < 2) continue;
    for (const span of members) span.binding = null;
    conflicts.push({ name: group.field, spans: members.map((span) => span.span) });
    items.push({
      itemId: `conflict/${group.field}${group.subject === undefined ? '' : `/${group.subject}`}`,
      field: group.field,
      ...(group.subject === undefined ? {} : { subject: group.subject }),
      spans: members.map((span) => span.span),
      kind: 'conflict',
      message: `The text gives ${members.length} values for the ${LABELS[group.field]}: ${members
        .map((span) => `"${quote(normalised, span)}"`)
        .join(', ')}`,
      options: [
        ...group.indexes.map((index): ClarificationOption => {
          const span = spans[index];
          return {
            kind: 'use_span',
            spanIndex: index,
            label: `use "${span === undefined ? '' : quote(normalised, span)}"`,
          };
        }),
        typed(group.field),
      ],
    });
  }

  // 5. Required inputs with no value, no open question and no domain default.
  for (const field of required) {
    if (spans.some((span) => boundField(span) === field)) continue;
    if (items.some((item) => item.field === field) || defaults.has(field)) continue;
    items.push({
      itemId: `missing_required/${field}`,
      field,
      spans: [],
      kind: 'missing_required',
      message: `No ${LABELS[field]} is stated and the domain has no default`,
      options: [typed(field)],
    });
  }

  // 7. Answers on the same text bind through their chosen option before any default; the answered item closes.
  const answered: Answered[] = [];
  const answers = ctx.answers?.textHash === textHash ? ctx.answers.items : [];
  for (const answer of answers) {
    const item = items.find((candidate) => candidate.itemId === answer.itemId);
    const option = item?.options[answer.optionIndex];
    if (item === undefined || option === undefined || !isField(item.field)) continue;
    const subject = item.subject === undefined ? {} : { subject: item.subject };
    const itemSpans = spans.filter((span) =>
      item.spans.some(([start, end]) => span.span[0] === start && span.span[1] === end),
    );
    switch (option.kind) {
      case 'use_span': {
        const chosen = spans[option.spanIndex];
        const field = option.field ?? item.field;
        if (chosen === undefined || !isField(field) || !chosen.candidateFields.includes(field)) {
          continue;
        }
        for (const span of itemSpans) span.binding = { rejected: 'Superseded by the answer' };
        chosen.binding = { field, by: 'user' };
        answered.push({
          name: field,
          value: chosen.value,
          unit: chosen.unit,
          span: chosen.span,
          ...subject,
        });
        break;
      }
      case 'use_value':
        for (const span of itemSpans) span.binding = { field: item.field, by: 'user' };
        answered.push({
          name: item.field,
          value: option.value,
          unit: option.unit,
          span: itemSpans[0]?.span ?? null,
          ...subject,
        });
        break;
      case 'typed': {
        const value = answer.value;
        if (value === undefined || value < option.min || value > option.max) continue;
        for (const span of itemSpans) span.binding = { rejected: 'Replaced by a typed answer' };
        answered.push({ name: item.field, value, unit: option.unit, span: null, ...subject });
        break;
      }
      case 'not_a_requirement': {
        const rejected = spans[option.spanIndex];
        if (rejected === undefined) continue;
        rejected.binding = { rejected: 'Not a requirement (answer)' };
        break;
      }
    }
    items.splice(items.indexOf(item), 1);
  }

  // Resolved values: answers first (origin user), then text bindings (origin draft), one per field and subject.
  const resolved: G0Report['resolved'] = answered.map((entry) => ({ ...entry, origin: 'user' }));
  const taken = new Set(resolved.map((entry) => `${entry.name}/${entry.subject ?? ''}`));
  spans.forEach((span, index) => {
    const name = boundField(span);
    const subject = subjects.get(index);
    if (name === null || taken.has(`${name}/${subject ?? ''}`)) return;
    taken.add(`${name}/${subject ?? ''}`);
    resolved.push({
      name,
      value: span.value,
      unit: span.unit,
      span: span.span,
      origin: 'draft',
      ...(subject === undefined ? {} : { subject }),
    });
  });

  // 6. Defaults last: profile values only for fields still unset and not queried, never repeating a resolved field.
  const assumed: G0Report['assumed'] = [];
  for (const [name, value] of defaults) {
    if (resolved.some((entry) => entry.name === name)) continue;
    if (items.some((item) => item.field === name)) continue;
    assumed.push({ name, value, unit: FIELD_UNITS[name], origin: 'profile_default' });
  }

  let clarification: Clarification | null = null;
  if (items.length > 0) {
    const clarificationId = ctx.clarificationId;
    if (clarificationId === undefined || !isId('clr', clarificationId)) {
      throw new RangeError(
        'G0 must raise a clarification but ctx.clarificationId holds no server-generated clr_ ID',
      );
    }
    clarification = { clarificationId, textHash, items };
  }
  return {
    spans,
    resolved,
    assumed,
    missing: items.filter((item) => item.kind === 'missing_required').map((item) => item.field),
    conflicts,
    status: clarification === null ? 'pass' : 'needs_confirmation',
    clarification,
  };
};
