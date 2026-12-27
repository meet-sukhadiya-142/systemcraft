import {
  type Clarification,
  type ClarificationAnswers,
  type ClarificationOption,
  type DomainProfile,
  type G0Report,
  type Issue,
  type ParsedSpan,
  type PatternInput,
  type RequirementSpec,
  sha256Hex,
  STATED_INPUTS,
} from '@systemcraft/domain';
import {
  isOfRequests,
  mayBePeak,
  otherFields,
  parseQuantities,
  PEAK_RPS,
  saysHowOften,
} from './parse.js';
import { statedShares } from './shares.js';

// AIA-01, module 11 §2.5: every parsed quantity ends up bound to one input, explicitly rejected or explicitly asked
// about. What the model left out is handled here, never dropped, and defaults come last.

type Input = (typeof STATED_INPUTS)[number];
type Item = Clarification['items'][number];

/** Why a quantity was left out: nothing in the calculation takes it. */
export const NO_INPUT = 'Matches no input of the calculation';

/** What the model could not place, when it is a figure code would otherwise fill in with a usual value. */
const PEAK_WORDS = /\b(?:peak|surge|burst|spike|busy|normal|usual)\b/i;
const TIMES_WORDS = /\b(?:times|multiplier|double|twice|triple|\d+\s?x)\b/i;
const SHARE_WORDS = /%|\b(?:half|thirds?|quarters?|percent|most|majority|share)\b/i;
const READ_WORDS = /\b(?:reads?|writes?)\b/i;

export interface G0Context {
  answers: ClarificationAnswers | null;
  profile: DomainProfile;
  /** Typed inputs the cited patterns need; `subject` names the capability whose provider the limit belongs to. */
  requiredInputs: readonly { name: PatternInput; subject?: string }[];
  /** The server-made `clr_` ID a raised clarification carries. G0 never mints one. */
  clarificationId?: string;
}

interface Field {
  label: string;
  unit: string;
  min: number;
  max: number;
  /** Where the value lives in the document; pattern inputs land on a node or an edge instead. */
  pointer?: string;
}

/** Units and typed ranges, inside V8's. */
export const G0_FIELDS: Readonly<Record<Input, Field>> = {
  rps: {
    label: 'normal traffic',
    unit: 'rps',
    min: 1,
    max: 10_000_000,
    pointer: '/workload/rps',
  },
  peakMultiplier: {
    label: 'peak multiplier',
    unit: 'x',
    min: 1,
    max: 1000,
    pointer: '/workload/peak/multiplier',
  },
  peakDurationSec: {
    label: 'peak duration',
    unit: 's',
    min: 1,
    max: 86_400,
    pointer: '/workload/peak/durationSec',
  },
  peaksPerMonth: {
    label: 'number of peaks a month',
    unit: 'perMonth',
    min: 1,
    max: 1000,
    pointer: '/workload/peak/perMonth',
  },
  budgetUsd: {
    label: 'monthly budget',
    unit: 'usd',
    min: 1,
    max: 100_000_000,
    pointer: '/constraints/monthlyBudgetUsd',
  },
  maxLatencyMs: {
    label: 'latency target',
    unit: 'ms',
    min: 1,
    max: 60_000,
    pointer: '/constraints/maxLatencyMs',
  },
  readShare: {
    label: 'share of reads',
    unit: 'ratio',
    min: 0,
    max: 1,
    pointer: '/workload/readShare',
  },
  payloadKB: {
    label: 'payload size',
    unit: 'KB',
    min: 0.01,
    max: 10_240,
    pointer: '/workload/payloadKB',
  },
  callPayloadKB: {
    label: 'size of each call to an outside service',
    unit: 'KB',
    min: 0.01,
    max: 10_240,
  },
  filePayloadKB: { label: 'file size', unit: 'KB', min: 0.01, max: 10_485_760 },
  cacheHitRatio: { label: 'cache hit ratio', unit: 'ratio', min: 0, max: 1 },
  recordsPerFile: {
    label: 'number of records per file',
    unit: 'records',
    min: 1,
    max: 1_000_000_000,
  },
  rateLimitRps: { label: 'provider rate limit', unit: 'rps', min: 0.01, max: 10_000_000 },
  asyncTargetSec: {
    label: 'deadline for background work',
    unit: 's',
    min: 1,
    max: 86_400,
    pointer: '/workload/asyncTargetSec',
  },
  sendRatePerSec: { label: 'provider send rate', unit: 'perSec', min: 0.01, max: 1_000_000 },
  batchRecords: {
    label: 'number of records in one load',
    unit: 'records',
    min: 1,
    max: 1_000_000_000_000,
    pointer: '/workload/batch/records',
  },
  batchWindowSec: {
    label: 'time a load may take',
    unit: 's',
    min: 1,
    max: 2_628_000,
    pointer: '/workload/batch/windowSec',
  },
  batchRunsPerMonth: {
    label: 'number of loads a month',
    unit: 'perMonth',
    min: 1,
    max: 1000,
    pointer: '/workload/batch/runsPerMonth',
  },
  providerLatencyMs: {
    label: 'response time of an outside service',
    unit: 'ms',
    min: 1,
    max: 60_000,
  },
  itemWorkMs: { label: 'work for one item', unit: 'ms', min: 0.1, max: 10_000 },
  hotKeyShare: { label: 'share of the busiest item', unit: 'ratio', min: 0, max: 1 },
  maxUtilisation: {
    label: 'highest load of a part',
    unit: 'ratio',
    min: 0.7,
    max: 0.95,
    pointer: '/constraints/feasibilityMode',
  },
};
/** 1500 as `1,500`. */
const grouped = (value: number): string => String(value).replace(/\B(?=(\d{3})+$)/g, ',');
const WHOLE: ReadonlySet<Input> = new Set(['peaksPerMonth', 'batchRecords', 'batchRunsPerMonth']);
/** A load runs every night unless the text says otherwise. */
const RUNS_PER_MONTH = 30;
const PEAK_INPUTS = ['peakMultiplier', 'peakDurationSec', 'peaksPerMonth'] as const;

const isInput = (name: string): name is Input => STATED_INPUTS.some((input) => input === name);
const inputs = (names: readonly string[]): Input[] => names.filter(isInput);

/** A span's value in the unit of `field` (a seconds span may be a duration or a latency). */
const valueIn = (span: ParsedSpan, field: Input): number =>
  G0_FIELDS[field].unit === 'ms' && span.unit === 's' ? span.value * 1000 : span.value;

const inRange = (field: Input, value: number): boolean =>
  value >= G0_FIELDS[field].min &&
  value <= G0_FIELDS[field].max &&
  (!WHOLE.has(field) || Number.isInteger(value));

/**
 * Checks answers against the clarification they were given for (else the server returns 422): the same ID and text,
 * every item answered exactly once, an option that exists, and a value in range for `typed` options only.
 */
export function checkAnswers(clarification: Clarification, answers: ClarificationAnswers): Issue[] {
  const issues: Issue[] = [];
  const bad = (field: string, message: string) =>
    issues.push({ code: 'E_VALIDATION', severity: 'error', field, message });
  if (answers.clarificationId !== clarification.clarificationId) {
    bad('/clarificationId', 'These answers belong to another clarification');
  }
  if (answers.textHash !== clarification.textHash) {
    bad('/textHash', 'The requirement text has changed since the questions were asked');
  }
  for (const item of clarification.items) {
    const count = answers.items.filter((a) => a.itemId === item.itemId).length;
    if (count !== 1) bad('/items', `${item.itemId} needs exactly one answer`);
  }
  answers.items.forEach((answer, index) => {
    const item = clarification.items.find((i) => i.itemId === answer.itemId);
    if (!item) return bad(`/items/${index}/itemId`, `Unknown question ${answer.itemId}`);
    const option = item.options[answer.optionIndex];
    if (!option) return bad(`/items/${index}/optionIndex`, 'Unknown option');
    if (!validValue(item, option, answer.value)) {
      bad(`/items/${index}/value`, 'Give a value in range, and only for a typed answer');
    }
    return undefined;
  });
  return issues;
}

const validValue = (item: Item, option: ClarificationOption, value: number | undefined): boolean =>
  option.kind === 'typed'
    ? value !== undefined &&
      value >= option.min &&
      value <= option.max &&
      (!isInput(item.field) || inRange(item.field, value))
    : value === undefined;

/** `text` is the requirement; `spec` the model's extraction, of which only input IDs are used. */
export function crossCheckExtraction(
  text: string,
  spec: RequirementSpec,
  ctx: G0Context,
): G0Report {
  const source = text.normalize('NFC');
  const textHash = sha256Hex(source);
  const answers = ctx.answers?.textHash === textHash ? ctx.answers : null;
  const spans: ParsedSpan[] = parseQuantities(source).map((q) => ({ ...q, binding: null }));
  const words = (span: ParsedSpan) => source.slice(...span.span);

  const items: Item[] = [];
  const resolved: G0Report['resolved'] = [];
  const missing: string[] = [];
  const conflicts: G0Report['conflicts'] = [];
  /** Inputs a question is open for: never defaulted over. */
  const open = new Set<string>();

  const valueOf = (name: Input) => resolved.find((r) => r.name === name);
  const resolve = (
    name: Input,
    value: number,
    span: ParsedSpan | null,
    origin: 'user' | 'draft',
    subject?: string,
  ) => {
    resolved.push({
      name,
      value,
      unit: G0_FIELDS[name].unit,
      span: span?.span ?? null,
      origin,
      ...(subject === undefined ? {} : { subject }),
    });
  };
  const reject = (span: ParsedSpan, reason: string) => (span.binding = { rejected: reason });
  const typed = (name: Input): ClarificationOption => {
    const { label, unit, min, max } = G0_FIELDS[name];
    return { kind: 'typed', unit, min, max, label: `Enter the ${label}` };
  };

  /** Applies the user's answer to a question, or asks it. Returns whether it was answered. */
  const ask = (item: Omit<Item, 'spans'>, about: readonly ParsedSpan[]): boolean => {
    const answer = answers?.items.find((a) => a.itemId === item.itemId);
    const option = answer && item.options[answer.optionIndex];
    const full: Item = { ...item, spans: about.map((s) => s.span) };
    if (!answer || !option || !validValue(full, option, answer.value)) {
      items.push(full);
      open.add(item.field);
      return false;
    }
    const chosen = 'spanIndex' in option ? spans[option.spanIndex] : undefined;
    const target = option.kind === 'use_span' ? (option.field ?? item.field) : item.field;
    for (const span of about) {
      if (span !== chosen) reject(span, 'Another value was chosen');
    }
    if (option.kind === 'not_a_requirement') {
      if (chosen) reject(chosen, 'Not a requirement');
    } else if (isInput(target)) {
      const value =
        option.kind === 'use_span'
          ? chosen && valueIn(chosen, target)
          : option.kind === 'use_value'
            ? option.value
            : answer.value;
      if (value !== undefined) resolve(target, value, chosen ?? null, 'user', item.subject);
      if (chosen) chosen.binding = { field: target, by: 'code' };
    }
    return true;
  };

  /** Whose limit it is, when only one is needed and the text gives only one: whatever name the model filed it under. */
  const ownerOf = (name: Input, subject: string | undefined): string | undefined => {
    const wanted = ctx.requiredInputs.filter((r) => r.name === name);
    const said = new Set(spec.stated.filter((s) => s.name === name).map((s) => s.inputId));
    const given = spans.filter((s) => s.candidateFields.includes(name) || said.has(s.inputId));
    if (name !== 'rateLimitRps' || wanted.length !== 1 || given.length !== 1) return subject;
    return wanted[0]?.subject ?? subject;
  };

  // 1 · Bind what the model selected: the ID exists and the words around it allow the field.
  const claims = new Map<ParsedSpan, { name: Input; subject?: string }[]>();
  for (const { name, inputId, subject: named } of spec.stated) {
    const subject = ownerOf(name, named);
    const span = spans.find((s) => s.inputId === inputId);
    if (!span || span.percentile !== undefined) continue;
    if (!span.candidateFields.includes(name) && !otherFields(span).includes(name)) continue;
    const known = claims.get(span) ?? [];
    if (!known.some((c) => c.name === name)) {
      claims.set(span, [...known, { name, ...(subject === undefined ? {} : { subject }) }]);
    }
  }
  // Two sizes, one of them of something that is sent to somebody: they do not compete for the workload's payload.
  const plainSizes = spans.filter((s) => s.candidateFields.join() === 'payloadKB');
  for (const span of spans) {
    const [claim, ...others] = claims.get(span) ?? [];
    if (!span.candidateFields.includes('callPayloadKB') || others.length > 0) continue;
    if (claim?.name === 'callPayloadKB' || plainSizes.every((s) => s.value === span.value))
      continue;
    claims.set(span, [{ name: 'callPayloadKB' }]);
  }
  const bound: { span: ParsedSpan; name: Input; subject?: string }[] = [];
  const bind = (span: ParsedSpan, name: Input, by: 'code' | 'model', subject?: string) => {
    span.binding = { field: name, by };
    bound.push({ span, name, ...(subject === undefined ? {} : { subject }) });
  };

  // 2 · Everything the model left out, or put on two inputs at once.
  for (const span of spans) {
    const [claim, ...others] = claims.get(span) ?? [];
    const candidates = inputs(span.candidateFields);
    const [only, ...rest] = candidates;
    if (claim && others.length === 0) bind(span, claim.name, 'model', claim.subject);
    else if (span.percentile !== undefined || span.candidateFields.includes(PEAK_RPS)) continue;
    else if (only === undefined) reject(span, NO_INPUT);
    else if (rest.length === 0) {
      const subjects = ctx.requiredInputs.filter((r) => r.name === only);
      bind(span, only, 'code', subjects.length === 1 ? subjects[0]?.subject : undefined);
    } else {
      const asked = !ask(
        {
          itemId: `unbound_quantity:${span.inputId}`,
          field: only,
          kind: 'unbound_quantity',
          message: `What does “${words(span)}” describe?`,
          options: [
            ...candidates.map((field): ClarificationOption => ({
              kind: 'use_span',
              spanIndex: spans.indexOf(span),
              field,
              label: `The ${G0_FIELDS[field].label}`,
            })),
            {
              kind: 'not_a_requirement',
              spanIndex: spans.indexOf(span),
              label: 'Neither: ignore it',
            },
          ],
        },
        [span],
      );
      if (asked) candidates.forEach((field) => open.add(field));
    }
  }

  // 3 · One input, one value.
  const slots = new Map<string, typeof bound>();
  for (const entry of bound) {
    const slot = `${entry.name}${entry.subject === undefined ? '' : `:${entry.subject}`}`;
    slots.set(slot, [...(slots.get(slot) ?? []), entry]);
  }
  for (const [slot, entries] of slots) {
    const [first] = entries;
    if (!first) continue;
    const { name, subject } = first;
    const about = entries.map((e) => e.span);
    const answered = valueOf(name);
    if (answered && answered.subject === subject) {
      about.forEach((span) => reject(span, 'Another value was chosen'));
      continue;
    }
    // Each outside service has a time of its own, so several are no conflict.
    if (name === 'providerLatencyMs') {
      for (const span of about) {
        if (inRange(name, valueIn(span, name)))
          resolve(name, valueIn(span, name), span, 'draft', subject);
        else reject(span, NO_INPUT);
      }
      continue;
    }
    const distinct = about.filter(
      (s, i) => about.findIndex((o) => valueIn(o, name) === valueIn(s, name)) === i,
    );
    if (distinct.length === 1 && inRange(name, valueIn(first.span, name))) {
      resolve(name, valueIn(first.span, name), first.span, 'draft', subject);
      continue;
    }
    // The design has one deadline for background work, so the strictest one covers them all.
    if (name === 'asyncTargetSec') {
      const [strictest] = distinct.sort((a, b) => a.value - b.value);
      if (strictest) resolve(name, strictest.value, strictest, 'draft', subject);
      continue;
    }
    const usable = distinct.filter((s) => inRange(name, valueIn(s, name)));
    about.forEach((span) => (span.binding = null));
    const label = G0_FIELDS[name].label;
    const settled = ask(
      {
        itemId: `conflict:${slot}`,
        field: name,
        ...(subject === undefined ? {} : { subject }),
        kind: 'conflict',
        message:
          distinct.length > 1
            ? `Different values were given for the ${label}. Which one applies?`
            : `“${words(first.span)}” is outside the range of the ${label}.`,
        options: [
          ...usable.map((span): ClarificationOption => ({
            kind: 'use_span',
            spanIndex: spans.indexOf(span),
            label: `Use ${words(span)}`,
          })),
          ...(usable.length < 2 ? [typed(name)] : []),
        ],
      },
      about,
    );
    if (!settled) conflicts.push({ name, spans: about.map((s) => s.span) });
  }

  // 4 · A percentile is never silently recorded as a mean.
  const percentiles = spans.filter((s) => s.percentile !== undefined);
  if (percentiles.length > 0) {
    if (valueOf('maxLatencyMs') || open.has('maxLatencyMs')) {
      percentiles.forEach((s) => reject(s, 'Percentile targets are not modelled (mean only)'));
    } else {
      const values = [...new Set(percentiles.map((s) => s.value))].filter((v) =>
        inRange('maxLatencyMs', v),
      );
      const names = [...new Set(percentiles.map((s) => `P${s.percentile}`))].join(' and ');
      ask(
        {
          itemId: 'unsupported_target:maxLatencyMs',
          field: 'maxLatencyMs',
          kind: 'unsupported_target',
          message: `${names} targets are not modelled; the engine checks mean latency.`,
          options: [
            ...values.map((value): ClarificationOption => ({
              kind: 'use_value',
              value,
              unit: 'ms',
              label: `Use ${value} ms as the mean-latency target`,
            })),
            { ...typed('maxLatencyMs'), label: 'Enter a mean-latency target' },
          ],
        },
        percentiles,
      );
    }
  }

  // 5 · Traffic given for the peak itself becomes a multiplier; then whatever is required and still unknown.
  const peakSpans = spans.filter((s) => s.candidateFields.includes(PEAK_RPS));
  const [peak] = peakSpans;
  const { workload, peak: usualPeak, constraints } = ctx.profile;
  if (peak && !valueOf('rps') && !open.has('rps')) {
    ask(
      {
        itemId: 'missing_required:rps',
        field: 'rps',
        kind: 'missing_required',
        message: `“${words(peak)}” is the peak. What is the normal traffic?`,
        options: [
          typed('rps'),
          {
            kind: 'use_span',
            spanIndex: spans.indexOf(peak),
            label: `Use ${words(peak)} as the normal traffic`,
          },
        ],
      },
      [],
    );
  }
  const normal = valueOf('rps');
  for (const span of peakSpans) {
    if (span.binding) continue;
    const multiplier = normal ? Math.round((span.value / normal.value) * 1e6) / 1e6 : null;
    const known = valueOf('peakMultiplier');
    if (multiplier === null || open.has('peakMultiplier')) open.add('peakMultiplier');
    else if (known && known.value === multiplier) {
      span.binding = { field: 'peakMultiplier', by: 'code' };
    } else if (!known && inRange('peakMultiplier', multiplier)) {
      resolve('peakMultiplier', multiplier, span, 'draft');
      span.binding = { field: 'peakMultiplier', by: 'code' };
    } else {
      const options: ClarificationOption[] = [];
      for (const value of [known?.value, multiplier]) {
        if (value !== undefined && inRange('peakMultiplier', value)) {
          options.push({ kind: 'use_value', value, unit: 'x', label: `Use a ${value}× peak` });
        }
      }
      if (known) resolved.splice(resolved.indexOf(known), 1);
      const about = [...spans.filter((s) => s.span === known?.span), span];
      about.forEach((s) => (s.binding = null));
      const settled = ask(
        {
          itemId: 'conflict:peakMultiplier',
          field: 'peakMultiplier',
          kind: 'conflict',
          message: `“${words(span)}” does not agree with the rest of the peak.`,
          options: [...options, typed('peakMultiplier')],
        },
        about,
      );
      if (!settled) conflicts.push({ name: 'peakMultiplier', spans: about.map((s) => s.span) });
    }
  }

  const defaults: Partial<Record<Input, number>> = {
    ...(workload.readShare === undefined ? {} : { readShare: workload.readShare }),
    ...(workload.payloadKB === undefined ? {} : { payloadKB: workload.payloadKB }),
    ...(constraints.maxLatencyMs === undefined ? {} : { maxLatencyMs: constraints.maxLatencyMs }),
    ...(usualPeak
      ? {
          peakMultiplier: usualPeak.multiplier,
          peakDurationSec: usualPeak.durationSec,
          peaksPerMonth: usualPeak.perMonth,
        }
      : {}),
  };
  // D-14: a design has a peak only when the text names one. The profile then fills in what the text leaves out.
  // A usual value never stands in for something the text says and nothing here could read: the user is asked instead.
  const isLost = (s: ParsedSpan): boolean =>
    s.binding !== null && 'rejected' in s.binding && s.binding.rejected === NO_INPUT;
  const noted = (...words: RegExp[]): boolean =>
    spec.unmapped.some((u) => words.every((w) => w.test(u)));
  const knownPeak = PEAK_INPUTS.some((name) => valueOf(name) || open.has(name));
  const multiples = spans.filter((s) => s.unit === 'x' && isLost(s) && mayBePeak(source, s.span));
  const unsaid = (name: Input): boolean => !valueOf(name) && !open.has(name);
  const lostPeak =
    unsaid('peakMultiplier') && (multiples.length > 0 || noted(PEAK_WORDS, TIMES_WORDS));
  if (lostPeak) delete defaults.peakMultiplier;
  const paths = statedShares(source).map((s) => s.words);
  const portions = spans.filter(
    (s) =>
      s.unit === 'ratio' &&
      isLost(s) &&
      isOfRequests(source, s.span) &&
      !paths.some((p) => p.startsWith(words(s))),
  );
  const lostShare = unsaid('readShare') && (portions.length > 0 || noted(SHARE_WORDS, READ_WORDS));
  if (lostShare) delete defaults.readShare;
  const hasPeak = knownPeak || lostPeak;
  // The number of peaks sets the cost of every one of them, so a text that says it is never filled in from the profile.
  const usualCount = defaults.peaksPerMonth;
  const lostCount =
    hasPeak &&
    unsaid('peaksPerMonth') &&
    (saysHowOften(source) || spans.some((s) => s.unit === 'perMonth' && isLost(s)));
  if (lostCount) delete defaults.peaksPerMonth;
  const core: Input[] = [
    'rps',
    ...(hasPeak ? PEAK_INPUTS : []),
    'budgetUsd',
    'maxLatencyMs',
    'readShare',
    'payloadKB',
    // How long a load may take decides its size, so it is asked for rather than assumed.
    ...(valueOf('batchRecords') ? (['batchWindowSec'] as const) : []),
  ];
  const required: { name: Input; subject?: string }[] = [
    ...core.filter((name) => defaults[name] === undefined).map((name) => ({ name })),
    ...ctx.requiredInputs,
  ];
  for (const { name, subject } of required) {
    if (resolved.some((r) => r.name === name && r.subject === subject)) continue;
    const slot = `${name}${subject === undefined ? '' : `:${subject}`}`;
    if (open.has(name) && subject === undefined) {
      if (!conflicts.some((c) => c.name === name)) missing.push(slot);
      continue;
    }
    // A limit given without saying whose it is can still be the answer.
    const unnamed = resolved.filter(
      (r) => r.name === name && r.subject === undefined && r.span !== null,
    );
    const options = unnamed.flatMap((r): ClarificationOption[] => {
      const spanIndex = spans.findIndex((s) => s.span === r.span);
      const span = spans[spanIndex];
      return span ? [{ kind: 'use_span', spanIndex, label: `Use ${words(span)}` }] : [];
    });
    const settled = ask(
      {
        itemId: `missing_required:${slot}`,
        field: name,
        ...(subject === undefined ? {} : { subject }),
        kind: 'missing_required',
        message: `The ${G0_FIELDS[name].label}${subject === undefined ? '' : ` for ${subject}`} is needed and was not given.`,
        // Traffic drives every figure, so it is never assumed: the usual value is an answer to choose.
        options: [
          ...options,
          ...(name === 'rps' && workload.rps !== undefined
            ? [
                {
                  kind: 'use_value' as const,
                  value: workload.rps,
                  unit: 'rps',
                  label: `Use ${grouped(workload.rps)} requests a second, typical for this kind of system`,
                },
              ]
            : []),
          ...(name === 'peakMultiplier' && lostPeak
            ? multiples.map((s): ClarificationOption => ({
                kind: 'use_span',
                spanIndex: spans.indexOf(s),
                label: `Use ${words(s)}`,
              }))
            : []),
          ...(name === 'peaksPerMonth' && lostCount && usualCount !== undefined
            ? [
                {
                  kind: 'use_value' as const,
                  value: usualCount,
                  unit: 'perMonth',
                  label: `Use ${usualCount} a month, typical for this kind of system`,
                },
              ]
            : []),
          ...(name === 'readShare' && lostShare && workload.readShare !== undefined
            ? [
                {
                  kind: 'use_value' as const,
                  value: workload.readShare,
                  unit: 'ratio',
                  label: `Use ${Math.round(workload.readShare * 100)}% reads, typical for this kind of system`,
                },
              ]
            : []),
          typed(name),
        ],
      },
      [],
    );
    if (!settled) missing.push(slot);
  }

  // 6 · Defaults, last, and only where nothing else is set or asked.
  const assumed: G0Report['assumed'] = [];
  const assume = (pointer: string, value: number | string | undefined) => {
    if (value !== undefined) assumed.push({ pointer, value, origin: 'profile_default' });
  };
  for (const name of core) {
    const { pointer } = G0_FIELDS[name];
    if (pointer && !valueOf(name) && !open.has(name)) assume(pointer, defaults[name]);
  }
  if (valueOf('batchRecords') && !valueOf('batchRunsPerMonth') && !open.has('batchRunsPerMonth'))
    assume('/workload/batch/runsPerMonth', RUNS_PER_MONTH);
  if (!valueOf('asyncTargetSec')) assume('/workload/asyncTargetSec', workload.asyncTargetSec);
  if (!valueOf('maxUtilisation') && !open.has('maxUtilisation'))
    assume('/constraints/feasibilityMode', constraints.feasibilityMode);

  const order = (name: Input) => STATED_INPUTS.indexOf(name);
  return {
    spans,
    resolved: resolved.sort((a, b) => order(a.name) - order(b.name)),
    assumed,
    missing,
    conflicts,
    status: items.length > 0 ? 'needs_confirmation' : 'pass',
    clarification:
      items.length > 0 && ctx.clarificationId !== undefined
        ? { clarificationId: ctx.clarificationId, textHash, items }
        : null,
  };
}
