import { describe, expect, it } from 'vitest';
import { G0Report, sha256Hex, type DomainProfile, type RequirementSpec } from '@systemcraft/domain';
import { crossCheckExtraction as g0 } from './reconcile.js';

const FLASH_SALE =
  'Flash-sale checkout: 2,000 RPS with 10× peaks lasting 15 minutes, 8 times a month. Budget $3,000/month.';
const FLASH_PROFILE: DomainProfile = {
  domain: 'flash_sale',
  workload: { readShare: 0.7, payloadKB: 2 },
  peak: { multiplier: 10, durationSec: 900, perMonth: 8 },
  constraints: { maxLatencyMs: 300 },
  traits: [],
};
/** The server-generated `clr_` ID a caller that may receive a clarification passes (contract 1.1.0). */
const CLR = 'clr_bbbbbbbbbbbbbbbb';
const CONTEXT = { answers: null, profile: FLASH_PROFILE, requiredInputs: [], clarificationId: CLR };

function spec(stated: RequirementSpec['stated']): RequirementSpec {
  return {
    domain: 'flash_sale',
    summary: 'Flash-sale checkout',
    capabilities: [],
    stated,
    unmapped: [],
    assumptions: [],
  };
}

function resolvedValue(report: G0Report, name: string) {
  return report.resolved.find((entry) => entry.name === name);
}

function answersFor(
  text: string,
  items: { itemId: string; optionIndex: number; value?: number }[],
) {
  return {
    clarificationId: CLR,
    sourceJobId: 'job_aaaaaaaaaaaaaaaa',
    textHash: sha256Hex(text.normalize('NFC')),
    items,
  };
}

describe('G0 span reconciliation (E3-D1-04)', () => {
  it('binds the model’s inputs and resolves rps 2,000, peak multiplier 10 and budget 3,000 with spans', () => {
    const report = g0(
      FLASH_SALE,
      spec([
        { name: 'rps', inputId: 'in-1' },
        { name: 'peakMultiplier', inputId: 'in-2' },
        { name: 'peakDurationSec', inputId: 'in-3' },
        { name: 'peaksPerMonth', inputId: 'in-4' },
        { name: 'budgetUsd', inputId: 'in-5' },
      ]),
      CONTEXT,
    );
    expect(G0Report.safeParse(report).success).toBe(true);
    expect(report.status).toBe('pass');
    expect(resolvedValue(report, 'rps')).toMatchObject({ value: 2000, origin: 'draft' });
    expect(resolvedValue(report, 'peakMultiplier')).toMatchObject({ value: 10, origin: 'draft' });
    const budget = resolvedValue(report, 'budgetUsd');
    expect(budget?.value).toBe(3000);
    expect(budget?.span && FLASH_SALE.slice(...budget.span)).toBe('$3,000/month');
    expect(
      report.spans.every(
        (span) => span.binding !== null && 'field' in span.binding && span.binding.by === 'model',
      ),
    ).toBe(true);
  });

  it('a dropped 10× input still yields peak multiplier 10, bound by code', () => {
    const report = g0(
      FLASH_SALE,
      spec([
        { name: 'rps', inputId: 'in-1' },
        { name: 'budgetUsd', inputId: 'in-5' },
      ]),
      CONTEXT,
    );
    expect(report.spans[1]?.binding).toEqual({ field: 'peakMultiplier', by: 'code' });
    expect(resolvedValue(report, 'peakMultiplier')).toMatchObject({ value: 10, origin: 'draft' });
  });

  it('a model binding with the wrong unit is not taken: "10× peaks" never becomes 10,000 RPS', () => {
    const report = g0(FLASH_SALE, spec([{ name: 'rps', inputId: 'in-2' }]), CONTEXT);
    expect(resolvedValue(report, 'rps')?.value).toBe(2000);
    expect(resolvedValue(report, 'peakMultiplier')?.value).toBe(10);
    expect(report.resolved.some((entry) => entry.value === 10_000)).toBe(false);
  });

  it('"$3,000/month … budget $2,500" yields one conflict item with both spans as options', () => {
    const text = 'Checkout at 2,000 RPS within $3,000/month; finance says the budget is $2,500.';
    const report = g0(text, spec([{ name: 'budgetUsd', inputId: 'in-2' }]), CONTEXT);
    const items = report.clarification?.items ?? [];
    expect(items.filter((item) => item.kind === 'conflict')).toHaveLength(1);
    expect(items[0]).toMatchObject({
      field: 'budgetUsd',
      options: [{ kind: 'use_span' }, { kind: 'use_span' }, { kind: 'typed' }],
    });
    expect(report.conflicts).toEqual([{ name: 'budgetUsd', spans: items[0]?.spans }]);
    expect(resolvedValue(report, 'budgetUsd')).toBeUndefined();
    expect(report.status).toBe('needs_confirmation');
    expect(report.clarification?.clarificationId).toBe(CLR);
  });

  describe('"p99 under 300 ms" alone', () => {
    const text = 'A checkout API at 2,000 RPS for $3,000/month that must keep p99 under 300 ms.';
    const stated = spec([
      { name: 'rps', inputId: 'in-1' },
      { name: 'budgetUsd', inputId: 'in-2' },
      { name: 'maxLatencyMs', inputId: 'in-3' },
    ]);
    const profile = { ...FLASH_PROFILE, constraints: { maxLatencyMs: 250 } };

    it('yields one unsupported_target item and no maxLatencyMs, not even the profile default', () => {
      const report = g0(text, stated, { ...CONTEXT, profile });
      const items = report.clarification?.items ?? [];
      expect(items.map((item) => item.kind)).toEqual(['unsupported_target']);
      expect(items[0]?.message).toBe(
        'P99 targets are not modelled; the engine checks mean latency (P99 is P1)',
      );
      expect(items[0]?.options.map((option) => option.kind)).toEqual(['use_value', 'typed']);
      expect(resolvedValue(report, 'maxLatencyMs')).toBeUndefined();
      expect(report.assumed.some((input) => input.name === 'maxLatencyMs')).toBe(false);
    });

    it('answering "use 300 ms as the mean-latency target" yields 300 ms with origin user that no default replaces', () => {
      const first = g0(text, stated, { ...CONTEXT, profile });
      const item = first.clarification?.items[0];
      expect(item?.options[0]).toMatchObject({ label: 'use 300 ms as the mean-latency target' });
      const answers = answersFor(text, [{ itemId: item?.itemId ?? '', optionIndex: 0 }]);
      const second = g0(text, stated, { ...CONTEXT, answers, profile });
      expect(second.status).toBe('pass');
      expect(resolvedValue(second, 'maxLatencyMs')).toMatchObject({ value: 300, origin: 'user' });
      expect(second.spans[2]?.binding).toEqual({ field: 'maxLatencyMs', by: 'user' });
      expect(second.assumed.some((input) => input.name === 'maxLatencyMs')).toBe(false);
    });

    it('answers raised on a different text are not applied', () => {
      const first = g0(text, stated, { ...CONTEXT, profile });
      const answers = {
        ...answersFor(text, [
          { itemId: first.clarification?.items[0]?.itemId ?? '', optionIndex: 0 },
        ]),
        textHash: sha256Hex('another text'),
      };
      expect(g0(text, stated, { ...CONTEXT, answers, profile }).status).toBe('needs_confirmation');
    });
  });

  it('a p99 target beside a mean target is rejected, never recorded as the mean', () => {
    const text = 'Mean latency 200 ms, p99 under 500 ms, 2,000 RPS, $3,000/month.';
    const report = g0(text, spec([]), CONTEXT);
    expect(resolvedValue(report, 'maxLatencyMs')?.value).toBe(200);
    expect(report.spans[1]?.binding).toEqual({
      rejected: 'P99 targets are not modelled; the engine checks mean latency (P99 is P1)',
    });
  });

  it('asks for required inputs with no default, then applies defaults last to unset fields only, never repeating a resolved one', () => {
    const profile = { ...FLASH_PROFILE, workload: { ...FLASH_PROFILE.workload, rps: 500 } };
    const report = g0('Checkout at 2,000 RPS.', spec([]), {
      ...CONTEXT,
      profile,
      requiredInputs: ['rateLimitRps'],
    });
    expect(report.clarification?.items.map((item) => [item.kind, item.field])).toEqual([
      ['missing_required', 'budgetUsd'],
      ['missing_required', 'rateLimitRps'],
    ]);
    expect(report.missing).toEqual(['budgetUsd', 'rateLimitRps']);
    expect(resolvedValue(report, 'rps')).toMatchObject({ value: 2000, origin: 'draft' });
    expect(report.assumed).toEqual([
      { name: 'readShare', value: 0.7, unit: 'fraction', origin: 'profile_default' },
      { name: 'payloadKB', value: 2, unit: 'KB', origin: 'profile_default' },
      { name: 'peakMultiplier', value: 10, unit: 'x', origin: 'profile_default' },
      { name: 'peakDurationSec', value: 900, unit: 's', origin: 'profile_default' },
      { name: 'peaksPerMonth', value: 8, unit: 'per_month', origin: 'profile_default' },
      { name: 'maxLatencyMs', value: 300, unit: 'ms', origin: 'profile_default' },
    ]);
  });

  it('a typed answer binds with origin user and no span', () => {
    const text = 'Checkout at 2,000 RPS.';
    const first = g0(text, spec([]), CONTEXT);
    const itemId = first.clarification?.items[0]?.itemId ?? '';
    const second = g0(text, spec([]), {
      ...CONTEXT,
      answers: answersFor(text, [{ itemId, optionIndex: 0, value: 1200 }]),
    });
    expect(resolvedValue(second, 'budgetUsd')).toEqual({
      name: 'budgetUsd',
      value: 1200,
      unit: 'usd',
      span: null,
      origin: 'user',
    });
    expect(second.status).toBe('pass');
  });

  it('a span with several candidate fields is asked with one use_span option per field, and the answer binds that field', () => {
    const text = '2,000 RPS, $3,000/month, 300 ms, 2 KB, and 80% of cache reads hit.';
    const first = g0(text, spec([]), CONTEXT);
    const items = first.clarification?.items ?? [];
    expect(items.map((item) => item.kind)).toEqual(['unbound_quantity']);
    expect(items[0]?.options).toEqual([
      { kind: 'use_span', spanIndex: 4, field: 'readShare', label: 'use it as the read share' },
      {
        kind: 'use_span',
        spanIndex: 4,
        field: 'cacheHitRatio',
        label: 'use it as the cache hit ratio',
      },
    ]);
    expect(first.assumed.some((input) => input.name === 'readShare')).toBe(false);

    const answers = answersFor(text, [{ itemId: items[0]?.itemId ?? '', optionIndex: 1 }]);
    const second = g0(text, spec([]), { ...CONTEXT, answers });
    expect(second.spans[4]?.binding).toEqual({ field: 'cacheHitRatio', by: 'user' });
    expect(resolvedValue(second, 'cacheHitRatio')).toMatchObject({ value: 0.8, origin: 'user' });
    expect(second.assumed.find((input) => input.name === 'readShare')?.value).toBe(0.7);
  });

  it('a per-sink input resolves with the subject the model named, one value per subject', () => {
    const text =
      'The payment provider allows 200 requests per second and the hotel API is limited to 20 requests per second.';
    const report = g0(
      text,
      spec([
        { name: 'rateLimitRps', inputId: 'in-1', subject: 'payments' },
        { name: 'rateLimitRps', inputId: 'in-2', subject: 'hotel_booking' },
      ]),
      CONTEXT,
    );
    expect(report.conflicts).toEqual([]);
    expect(report.resolved.filter((entry) => entry.name === 'rateLimitRps')).toEqual([
      {
        name: 'rateLimitRps',
        value: 200,
        unit: 'rps',
        span: [28, 51],
        origin: 'draft',
        subject: 'payments',
      },
      {
        name: 'rateLimitRps',
        value: 20,
        unit: 'rps',
        span: [84, 106],
        origin: 'draft',
        subject: 'hotel_booking',
      },
    ]);
  });

  it('throws a RangeError rather than invent an ID when it must ask without a clarificationId', () => {
    const asking = 'Checkout at 2,000 RPS.';
    expect(() => g0(asking, spec([]), { ...CONTEXT, clarificationId: undefined })).toThrow(
      RangeError,
    );
    expect(() => g0(asking, spec([]), { ...CONTEXT, clarificationId: 'not-an-id' })).toThrow(
      RangeError,
    );
    expect(
      g0(FLASH_SALE, spec([]), { ...CONTEXT, clarificationId: undefined }).clarification,
    ).toBeNull();
  });
});
