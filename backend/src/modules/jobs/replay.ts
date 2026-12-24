import { schema, withTenant } from '@systemcraft/db';
import {
  architectureDocSchema,
  engineInputSchema,
  hashCanonical,
  inputOriginsSchema,
  type JobEvent,
  type JobResult,
  jobResultSchema,
  type TerminalJobStatus,
  type ValidResult,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { newId } from '#core/ids.js';
import { requirementAt } from '#modules/editor/index.js';
import type { JobsCore } from './core.js';
import { finaliseLocked } from './ownership.js';
import { storedPolicyDigest } from './policy.js';
import { digestInputOf, evidenceSchema, questionOf, releaseOf, validEvents } from './recordings.js';
import type { Claimed, Own } from './types.js';
import { traceIdOf } from './tracing/span.js';

const {
  advisorMessages,
  findings,
  graphVersions,
  jobs,
  proposals,
  replayRecordings,
  reports,
  traceSpans,
  workspaces,
} = schema;

// Module 08 §2.3 "Replay" (CONTRACTS §5.13, GD-26): a job with `replay: {recordingId}` never reaches a
// pipeline. The release, the question and every evidence run are re-verified; then, in one owning
// transaction, the evidence is stored under new IDs in this project, the recorded events are appended with
// their IDs rewritten and `origin: 'replay'`, and the job ends with the recorded outcome. No model call and
// no ledger row; any mismatch fails with E_REPLAY_MISMATCH and keeps nothing.

const REWRITABLE = /^(run|scn|scp|cov|crt|prp|rpt|msg|fnd|spn)_[a-z2-7]{16}$/;

/** One generic deep walk: every string with a known prefix is replaced through the map. */
export function rewriteIds(value: unknown, map: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return REWRITABLE.test(value) ? (map.get(value) ?? value) : value;
  if (Array.isArray(value)) return value.map((item) => rewriteIds(item, map));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewriteIds(v, map)]));
  }
  return value;
}

const record = z.record(z.string(), z.unknown());

function differingFields(
  recorded: Record<string, unknown>,
  current: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(recorded), ...Object.keys(current)]);
  return [...keys]
    .filter((key) => hashCanonical(recorded[key] ?? null) !== hashCanonical(current[key] ?? null))
    .map((key) => `question.${key}`);
}

export async function runReplay(core: JobsCore, job: Claimed, own: Own): Promise<void> {
  const input = job.input;
  const recordingId = 'replay' in input && input.replay ? input.replay.recordingId : null;
  const fail = (differences: string[]) =>
    own(async (owned) => {
      await finaliseLocked(owned.tx, owned.append, job.id, {
        status: 'failed',
        result: null,
        error: {
          code: 'E_REPLAY_MISMATCH',
          message: `The recording does not match: ${differences.join(', ')}.`.slice(0, 500),
        },
      });
    });
  if (!recordingId) return fail(['replay.recordingId']);

  const loaded = await withTenant(core.db, job.workspaceId, async (tx) => {
    const [recording] = await tx
      .select()
      .from(replayRecordings)
      .where(eq(replayRecordings.id, recordingId));
    const [workspace] = await tx
      .select({ kind: workspaces.kind })
      .from(workspaces)
      .where(eq(workspaces.id, job.workspaceId));
    const [version] = job.versionId
      ? await tx
          .select({ docHash: graphVersions.docHash })
          .from(graphVersions)
          .where(eq(graphVersions.id, job.versionId))
      : [];
    const requirement = await requirementAt(tx, job.projectId, job.requirementRev);
    return {
      recording,
      demo: workspace?.kind === 'demo',
      docHash: version?.docHash ?? null,
      requirement,
    };
  });
  const recording = loaded.recording;
  // A judge session sees published recordings only; a content match never grants access (finding 26).
  if (!recording || (loaded.demo && recording.visibility !== 'judge'))
    return fail(['replay.recordingId']);
  if (recording.kind !== input.kind) return fail(['kind']);

  const differences: string[] = [];
  const release = record.parse(recording.release);
  const running = releaseOf(core);
  for (const [key, value] of Object.entries(running)) {
    if (hashCanonical(release[key] ?? null) !== hashCanonical(value))
      differences.push(`release.${key}`);
  }
  const evidence = evidenceSchema.parse(recording.evidence);
  const question = digestInputOf(core, questionOf(input), loaded.docHash, loaded.requirement);
  if (hashCanonical(question) !== recording.inputDigest) {
    const fields = differingFields(
      evidence.question,
      record.parse(JSON.parse(JSON.stringify(question))),
    );
    differences.push(...(fields.length ? fields : ['question']));
  }
  // Every evidence run is re-evaluated (pure, no model) and must reproduce its result hash.
  const verified: {
    inputHash: string;
    input: z.infer<typeof engineInputSchema>;
    result: ValidResult;
    durationMs: number;
  }[] = [];
  for (const [index, run] of evidence.runs.entries()) {
    const parsed = engineInputSchema.safeParse(run.input);
    if (!parsed.success) {
      differences.push(`evidence.runs[${index}]`);
      continue;
    }
    const out = await core.runs.compute(parsed.data);
    if (!out.result.valid || out.result.resultHash !== run.resultHash) {
      differences.push(`evidence.runs[${index}]`);
      continue;
    }
    verified.push({
      inputHash: run.inputHash,
      input: parsed.data,
      result: out.result,
      durationMs: out.durationMs,
    });
  }
  if (differences.length > 0) return fail(differences);

  const events = validEvents(recording.events);
  await own(async (owned) => {
    const { tx } = owned;
    const ids = new Map<string, string>();
    const runByHash = new Map<string, string>();
    for (const run of verified) {
      const stored = await core.runs.store(tx, job.projectId, run.input, {
        result: run.result,
        durationMs: run.durationMs,
      });
      runByHash.set(run.inputHash, stored.run.runId);
    }
    for (const event of events) {
      if (event.type === 'engine_run') {
        const local = runByHash.get(event.data.inputHash);
        if (local) ids.set(event.data.runId, local);
      }
    }

    const recordedProposal = events.find(
      (e): e is Extract<JobEvent, { type: 'partial_result' }> =>
        e.type === 'partial_result' && e.data.kind === 'proposal',
    );
    if (evidence.proposal && job.destinationHeadId) {
      const p = evidence.proposal;
      const doc = architectureDocSchema.parse(p.proposedVersionDoc);
      const proposalId = newId('prp');
      if (recordedProposal) ids.set(recordedProposal.data.ref, proposalId);
      await tx.insert(proposals).values({
        id: proposalId,
        jobId: job.id,
        projectId: job.projectId,
        baseVersionId: job.versionId,
        baselineRunId: null,
        destinationHeadId: job.destinationHeadId,
        requirementRev: job.requirementRev,
        basisId: null,
        clientRev: job.clientRev,
        doc,
        docHash: hashCanonical(doc),
        inputHash: p.checkRunInputHash,
        diffSummary: p.diffSummary,
        proposedRequirement: p.proposedRequirement ?? null,
        checks: p.checks,
        runId: runByHash.get(p.checkRunInputHash) ?? '',
        policy: p.policy,
        policyDigest: storedPolicyDigest(p.policy),
        inputOrigins: inputOriginsSchema.parse(p.inputOrigins),
        versionOrigin: p.versionOrigin,
        state: 'checked',
      });
      await tx.update(jobs).set({ proposalId }).where(eq(jobs.id, job.id));
    }
    if (evidence.report) {
      const reportId = newId('rpt');
      const old = evidence.report.reportId;
      if (typeof old === 'string') ids.set(old, reportId);
      const report = record.parse(rewriteIds({ ...evidence.report, reportId }, ids));
      await tx.insert(reports).values({
        id: reportId,
        projectId: job.projectId,
        jobId: job.id,
        kind: job.kind === 'advise' ? 'advisor' : 'decision',
        question: typeof report.question === 'string' ? report.question : null,
        report,
      });
    }
    if (evidence.message && 'threadId' in input && input.threadId) {
      const messageId = newId('msg');
      const old = evidence.message.messageId;
      if (typeof old === 'string') ids.set(old, messageId);
      await tx.insert(advisorMessages).values({
        id: messageId,
        threadId: input.threadId,
        versionId: job.versionId,
        role: 'assistant',
        content: rewriteIds({ ...evidence.message, messageId, threadId: input.threadId }, ids),
        jobId: job.id,
      });
    }
    for (const f of evidence.findings ?? []) {
      const parsed = z
        .looseObject({
          source: z.enum(['checklist', 'reviewer']),
          item: z.string(),
          severity: z.string(),
          nodeIds: z.array(z.string()),
        })
        .safeParse(f);
      if (!parsed.success) continue;
      const proposalId = job.proposalId;
      await tx.insert(findings).values({
        id: newId('fnd'),
        projectId: job.projectId,
        versionId: proposalId ? null : job.versionId,
        proposalId,
        jobId: job.id,
        source: parsed.data.source,
        item: parsed.data.item,
        severity: parsed.data.severity,
        nodeIds: parsed.data.nodeIds,
        payload: f,
        status: 'open',
      });
    }

    let final: { status: TerminalJobStatus; result: JobResult | null } = {
      status: 'succeeded',
      result: null,
    };
    for (const event of events) {
      if (event.type === 'done') final = { ...final, status: event.data.status };
      if (event.type === 'result') {
        final = { ...final, result: jobResultSchema.parse(rewriteIds(event.data.result, ids)) };
      }
      if (event.type === 'result' || event.type === 'done') continue;
      if (event.type === 'llm_call') {
        const spanId = newId('spn');
        ids.set(event.data.spanId, spanId);
        const now = new Date();
        await tx.insert(traceSpans).values({
          id: spanId,
          projectId: job.projectId,
          traceId: traceIdOf(job.id),
          parentId: null,
          jobId: job.id,
          attempt: job.attempt,
          kind: 'llm',
          name: event.data.task,
          startedAt: now,
          endedAt: now,
          status: event.data.status === 'ok' ? 'ok' : 'error',
          attrs: { replayOf: recording.id },
          origin: 'replay',
          model: event.data.model,
          promptVersion:
            release.promptVersion === undefined ? 'replay' : String(release.promptVersion),
          promptHash: 'replay',
          tokensIn: event.data.tokensIn,
          tokensOut: event.data.tokensOut,
          costMicroUsd: 0n,
          cacheHit: false,
        });
        await owned.append('llm_call', {
          ...event.data,
          spanId,
          origin: 'replay',
          costMicroUsd: 0,
          cached: false,
        });
        continue;
      }
      await owned.append(event.type, rewriteIds(event.data, ids));
    }
    await finaliseLocked(tx, owned.append, job.id, { ...final, error: null });
  });
}
