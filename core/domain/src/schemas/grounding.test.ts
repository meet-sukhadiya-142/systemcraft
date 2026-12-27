import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clarificationSchema, g0ReportSchema, parsedSpanSchema } from './ai.js';
import { claimOperandSchema, factBindingSchema, groundingReportSchema } from './claims.js';
import { jobResultSchema } from './jobs.js';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../fixtures/api/${name}`, import.meta.url), 'utf8'));

describe('G0 contracts (CONTRACTS §3.7)', () => {
  it('AIA-FR-02 rejects a span that ends before it starts', () => {
    const span = {
      inputId: 'in-1',
      span: [5, 5],
      value: 1,
      unit: 'rps',
      candidateFields: ['rps'],
      binding: null,
    };
    expect(parsedSpanSchema.safeParse(span).success).toBe(false);
    expect(parsedSpanSchema.safeParse({ ...span, span: [5, 6] }).success).toBe(true);
  });

  it('AIA-FR-02 a raised clarification always needs confirmation', () => {
    const report = g0ReportSchema.parse(fixture('g0-report.conflict.json'));
    expect(g0ReportSchema.safeParse({ ...report, status: 'pass' }).success).toBe(false);
  });

  it('AIA-FR-02 an unsupported target offers no way to leave latency unconstrained', () => {
    const value = clarificationSchema.parse(fixture('clarification.p99.json'));
    const unconstrained = {
      ...value,
      items: [{ ...value.items[0], options: [{ kind: 'unconstrained', label: 'Leave it' }] }],
    };
    expect(clarificationSchema.safeParse(unconstrained).success).toBe(false);
  });

  it('AIA-FR-18 a clarification job result carries the typed form', () => {
    const clarification = fixture('clarification.p99.json');
    const result = { type: 'clarification', id: 'clr_aaaaaaaaaaaaaaaa', clarification };
    expect(jobResultSchema.safeParse(result).success).toBe(true);
    expect(jobResultSchema.safeParse({ ...result, clarification: {} }).success).toBe(false);
  });
});

describe('claim contracts (CONTRACTS §3.7)', () => {
  it('AIA-FR-09 a delta operand names both runs', () => {
    const run = { runId: 'run_aaaaaaaaaaaaaaaa', pointer: '/cost/totalMicroUsd' };
    const delta = { kind: 'delta', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', deltaId: 'd1' };
    expect(claimOperandSchema.safeParse({ ...delta, from: run }).success).toBe(false);
    expect(claimOperandSchema.safeParse({ ...delta, from: run, to: run }).success).toBe(true);
  });

  it('AIA-FR-10 a binding covers all variants or at least one', () => {
    const binding = { factId: 'f', optionId: null, dimension: 'cost', conditions: [] };
    expect(factBindingSchema.safeParse({ ...binding, variants: 'all' }).success).toBe(true);
    expect(factBindingSchema.safeParse({ ...binding, variants: [] }).success).toBe(false);
  });

  it('T-08 a grounding report carries no model value beside the claim set', () => {
    const report = groundingReportSchema.parse(fixture('grounding-report.withheld.json'));
    expect(groundingReportSchema.safeParse({ ...report, display: '$900' }).success).toBe(false);
  });
});
