import type { StoredRun, VersionDetail } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';
import { runI1 } from '@/workers/testing';
import { inspectorLink, pdfText, reportContent, type ReportInput } from './report';

// EDT-10 PDF content from a real I1 engine run: every metric links to the run inspector at its pointer,
// every price to its official source, and the total is the reference I1 cost.

function input(): ReportInput {
  const { doc, result } = runI1();
  const version = {
    versionId: 'ver_aaaaaaaaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaaaaaaaa',
    parentId: null,
    origin: 'user',
    doc,
    docHash: 'd',
    inputOrigins: { '/workload/payloadKB': 'assumed' },
    requirementRev: null,
    issues: [],
    state: 'verified',
    inputHash: result.inputHash,
    runId: 'run_aaaaaaaaaaaaaaaa',
    resultHash: result.resultHash,
    jobId: null,
    createdAt: '2026-12-24T10:00:00.000Z',
  } as VersionDetail;
  const run = { runId: 'run_aaaaaaaaaaaaaaaa', input: { doc }, result, durationMs: 5 } as StoredRun;
  return {
    projectId: 'prj_aaaaaaaaaaaaaaaa',
    projectName: 'Checkout → v2',
    origin: 'https://app.example',
    version,
    run,
    reference: null,
    now: new Date('2026-12-24T10:00:00.000Z'),
  };
}

describe('reportContent', () => {
  const report = reportContent(input());
  const section = (title: string) => report.sections.find((s) => s.title.startsWith(title))!;

  it('keeps each input origin, so an assumed value stays assumed', () => {
    const rows = section('Workload').rows;
    expect(rows.find((r) => r[0]!.text === 'workload.payloadKB')![2]!.text).toBe('assumed');
    expect(rows.find((r) => r[0]!.text === 'workload.rps')![2]!.text).toBe('user');
  });

  it('totals the reference I1 cost and links it to the run inspector', () => {
    const rows = section('Cost').rows;
    const total = rows.at(-1)!;
    expect(total[0]!.text).toBe('Total per month');
    expect(total[2]!.text).toBe('$3,341.34');
    expect(total[2]!.url).toBe(inspectorLink(input(), '/cost/totalMicroUsd'));
  });

  it('links every cost line to its run-inspector pointer and its official price source', () => {
    const lines = section('Cost').rows.slice(0, -1);
    expect(lines.length).toBeGreaterThan(0);
    lines.forEach((row, index) => {
      expect(row[2]!.url).toContain(
        `pointer=${encodeURIComponent(`/cost/lines/${index}/microUsd`)}`,
      );
      expect(row[3]!.url).toMatch(/^https:\/\//);
    });
  });

  it('links every verdict check and node metric to the run inspector', () => {
    for (const row of section('Verdict').rows) expect(row[3]!.url).toContain('run=run_');
    for (const row of section('Node metrics').rows) expect(row[3]!.url).toContain('/p/prj_');
  });

  it('draws only characters a standard PDF font has', () => {
    expect(report.title).toBe('Checkout -> v2');
    expect(pdfText('a ≥ b × c')).toBe('a >= b x c');
  });
});
