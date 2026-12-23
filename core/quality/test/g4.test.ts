import type { KnowledgeSubset, RequirementSpec } from '@systemcraft/domain';
import { policyFor } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import { rawFromDisk } from '../../knowledge/test/disk.js';
import { bundles, design, result } from '../../knowledge/test/helpers.js';
import { coverage } from '../src/index.js';

// KNW-07 · G4 must-capability coverage: a report over evaluatePredicate, never a score (acceptance criterion 7).

const raw = rawFromDisk();
const k = {
  digest: 'd'.repeat(64),
  traits: raw.traits,
  rules: raw.rules,
  capabilities: raw.capabilities,
  checklist: raw.checklist,
} as KnowledgeSubset;

const spec = (capabilities: [string, 'must' | 'should'][]): RequirementSpec => ({
  domain: 'generic',
  summary: 't',
  capabilities: capabilities.map(([id, level]) => ({ id, level })),
  stated: [],
  unmapped: [],
  assumptions: [],
});

const notifying = (dlq: boolean) =>
  design(
    [
      ['api', 'compute.fargate'],
      ['mailq', 'queue.sqs', { dlq }],
      ['mailer', 'worker.lambda'],
      ['ses', 'email.ses'],
    ],
    ['api->mailq async writes', 'mailq->mailer async writes', 'mailer->ses sync writes'],
  );

const reportFor = (s: RequirementSpec, traits: string[], dlq = true) => {
  const policy = policyFor({ rev: 1, confirmed: true, traits, spec: s }, [], k);
  return coverage(s, notifying(dlq), result(), k, policy, bundles);
};

describe('G4 coverage', () => {
  it('acceptance 7 · an empty spec gives no capabilities and not_assessed, never 100 %', () => {
    const empty = spec([]);
    const report = coverage(empty, notifying(true), result(), k, policyFor(null, [], k), bundles);
    expect(report).toEqual({
      capabilities: [],
      rules: [],
      mustCoverage: 'not_assessed',
      status: 'not_assessed',
    });
  });

  it('covered musts give 1 and pass, with node evidence', () => {
    const report = reportFor(spec([['notifications.email', 'must']]), ['notifications']);
    expect(report.status).toBe('pass');
    expect(report.mustCoverage).toBe(1);
    expect(report.capabilities[0]).toMatchObject({ id: 'notifications.email', status: 'covered' });
    expect(report.capabilities[0]!.evidence).toEqual(
      expect.arrayContaining(['mailq', 'mailer', 'ses']),
    );
    expect(report.rules).toEqual([
      expect.objectContaining({ ruleId: 'TR-07', level: 'MUST', status: 'kept' }),
    ]);
  });

  it('a gap lowers mustCoverage, names its reason and violates the rule behind it', () => {
    const report = reportFor(
      spec([
        ['notifications.email', 'must'],
        ['jobs.scheduled', 'must'],
      ]),
      ['notifications'],
      false,
    );
    expect(report.status).toBe('gaps');
    expect(report.mustCoverage).toBe(0);
    expect(report.capabilities.map((c) => [c.id, c.status])).toEqual([
      ['jobs.scheduled', 'gap'],
      ['notifications.email', 'gap'],
    ]);
    expect(report.capabilities[1]!.reason).toBe('mailq has no dead-letter queue');
    expect(report.rules?.find((r) => r.ruleId === 'TR-07')?.status).toBe('violated');
  });

  it('should-capabilities are reported but do not count towards mustCoverage', () => {
    const report = reportFor(
      spec([
        ['notifications.email', 'must'],
        ['jobs.scheduled', 'should'],
      ]),
      [],
    );
    expect(report.mustCoverage).toBe(1);
    expect(report.capabilities.find((c) => c.id === 'jobs.scheduled')).toMatchObject({
      level: 'should',
      status: 'gap',
    });
    expect(report.status).toBe('pass');
  });

  it('a capability unknown to the pinned bundle is a gap, never silently covered', () => {
    const report = reportFor(spec([['made.up', 'must']]), []);
    expect(report.capabilities).toEqual([
      {
        id: 'made.up',
        level: 'must',
        status: 'gap',
        evidence: ['unknown capability in this knowledge bundle'],
      },
    ]);
    expect(report.status).toBe('gaps');
  });
});
