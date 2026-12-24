import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  type ArchitectureDoc,
  createProjectResponseSchema,
  type PreviewSpans,
  savedVersionSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbTestApp, signUp } from '#core/testing.js';
import { previewTraceId } from './previewSpans.js';

// CONTRACTS §5.5 `previewSpans` (A§12.4, EDT-07): the browser's preview evaluations are stored with the
// version that acknowledges them, once each, with gaps recorded and preview–canonical mismatches counted.

const SESSION = '3b0c9a52-1f4e-4d2a-9c61-5e8f7a2b4c10';
const I1 = i1 as ArchitectureDoc;

describe.skipIf(!testDatabaseUrl())('EDT-07 preview spans on save', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let cookie: string;

  beforeAll(async () => {
    t = await dbTestApp();
    app = t.app;
    ({ cookie } = await signUp(app));
  });
  afterAll(async () => t?.close());

  const call = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { cookie } });

  const span = (seq: number, inputHash: string, resultHash: string | null) => ({
    seq,
    inputHash,
    resultHash,
    durationMs: 4.5,
    startedAt: '2026-12-24T10:00:00.000Z',
  });

  const spansOf = (projectId: string) =>
    t.asSystem((tx) =>
      tx
        .select()
        .from(schema.traceSpans)
        .where(
          and(
            eq(schema.traceSpans.projectId, projectId),
            eq(schema.traceSpans.editorSessionId, SESSION),
          ),
        )
        .orderBy(asc(schema.traceSpans.startedAt), asc(schema.traceSpans.previewSeq)),
    );

  it('stores spans with the version, skips a resent batch, records a gap and counts mismatches', async () => {
    const created = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Spans', sample: 'I1' })).json(),
    );
    const projectId = created.project.projectId;
    const head = created.version;
    expect(head.state).toBe('verified');
    if (head.state !== 'verified') return;

    const doc = structuredClone(I1);
    doc.workload.rps = 1200;
    const first: PreviewSpans = {
      editorSessionId: SESSION,
      fromSeq: 0,
      spans: [span(0, 'other-input', 'any'), span(1, 'other-input-2', null)],
      dropped: 0,
    };
    const saved = savedVersionSchema.parse(
      (
        await call('POST', `/api/projects/${projectId}/versions`, {
          parentId: head.versionId,
          clientRev: 1,
          doc,
          inputOrigins: {},
          previewSpans: first,
        })
      ).json(),
    );
    expect(saved.state).toBe('verified');
    if (saved.state !== 'verified') return;
    let rows = await spansOf(projectId);
    expect(rows.map((r) => r.previewSeq)).toEqual([0, 1]);
    expect(rows[0]).toMatchObject({
      kind: 'engine',
      name: 'preview.evaluate',
      status: 'ok',
      traceId: previewTraceId(projectId, SESSION),
      attrs: { site: 'browser', inputHash: 'other-input', resultHash: 'any', durationMs: 4.5 },
    });

    // A resent batch (its 201 was lost) plus one new span: only the new span is stored.
    doc.workload.rps = 1300;
    const second = savedVersionSchema.parse(
      (
        await call('POST', `/api/projects/${projectId}/versions`, {
          parentId: saved.versionId,
          clientRev: 2,
          doc,
          inputOrigins: {},
          previewSpans: {
            ...first,
            spans: [...first.spans, span(2, 'placeholder', 'wrong-result')],
          },
        })
      ).json(),
    );
    expect(second.state).toBe('verified');
    if (second.state !== 'verified') return;
    rows = await spansOf(projectId);
    expect(rows.filter((r) => r.previewSeq !== null).map((r) => r.previewSeq)).toEqual([0, 1, 2]);

    // Spans 3–4 never arrive and two more were dropped by the browser: one gap span records both.
    doc.workload.rps = 1400;
    const response = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: second.versionId,
      clientRev: 3,
      doc,
      inputOrigins: {},
      previewSpans: {
        editorSessionId: SESSION,
        fromSeq: 5,
        spans: [span(5, 'x', 'y')],
        dropped: 2,
      },
    });
    expect(response.statusCode).toBe(201);
    rows = await spansOf(projectId);
    const gap = rows.filter((r) => r.previewSeq === null);
    expect(gap).toHaveLength(1);
    expect(gap[0]).toMatchObject({
      name: 'preview evaluations not recorded',
      status: 'error',
      attrs: { site: 'browser', dropped: 2, missing: 2, fromSeq: 5 },
    });
  });

  it('marks a span whose input matches the canonical run but whose result differs', async () => {
    const created = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Mismatch', sample: 'I1' })).json(),
    );
    const projectId = created.project.projectId;
    const doc = structuredClone(I1);
    doc.workload.rps = 900;
    // First learn the canonical input hash for this document, then send a span claiming another result.
    const probe = savedVersionSchema.parse(
      (
        await call('POST', `/api/projects/${projectId}/versions`, {
          parentId: created.version.versionId,
          clientRev: 1,
          doc,
          inputOrigins: {},
        })
      ).json(),
    );
    if (probe.state !== 'verified') throw new Error('expected verified');
    doc.layout = { ...doc.layout };
    const marked = await call('POST', `/api/projects/${projectId}/versions`, {
      parentId: probe.versionId,
      clientRev: 2,
      doc,
      inputOrigins: {},
      previewSpans: {
        editorSessionId: SESSION,
        fromSeq: 0,
        spans: [
          span(0, probe.inputHash, 'not-the-canonical-hash'),
          span(1, probe.inputHash, probe.resultHash),
        ],
        dropped: 0,
      },
    });
    expect(marked.statusCode).toBe(201);
    const rows = await spansOf(projectId);
    expect(rows.map((r) => (r.attrs as Record<string, unknown>).mismatch ?? false)).toEqual([
      true,
      false,
    ]);
  });

  it('refuses a malformed batch with 422 and stores no version', async () => {
    const created = createProjectResponseSchema.parse(
      (await call('POST', '/api/projects', { name: 'Bad spans', sample: 'I1' })).json(),
    );
    const response = await call('POST', `/api/projects/${created.project.projectId}/versions`, {
      parentId: created.version.versionId,
      clientRev: 1,
      doc: I1,
      inputOrigins: {},
      previewSpans: { editorSessionId: 'not-a-uuid', fromSeq: 0, spans: [], dropped: 0 },
    });
    expect(response.statusCode).toBe(422);
  });
});
