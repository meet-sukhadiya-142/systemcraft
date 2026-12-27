import type { Database } from '@systemcraft/db';
import { aiEffortSchema, type LlmPort } from '@systemcraft/domain';
import {
  type AttemptInfo,
  type CallRecorder,
  createCaller,
  type LlmTransport,
  type TransportAnswer,
} from '@systemcraft/llm';
import { newId } from '#core/ids.js';
import { restoreAllowance, takeAllowance } from './checkpoint.js';
import { scenarioOf } from './fixture-tags.js';
import type { Own } from './types.js';
import type { LlmCache } from './tracing/llm-cache.js';
import type { Ledger } from './tracing/ledger.js';
import type { PromptStore } from './tracing/prompts.js';
import type { SpanRow, SpanWriter } from './tracing/span.js';

// Module 08 §2.3 "PipelineDeps adapter", `llm`: module 09's call chain (route, cache, bounded attempts with retries,
// validation) over this module's PostgreSQL stores, with every write fenced to the attempt that owns the job:
//   1. a validated cache hit answers at no charge (project-scoped);
//   2. per attempt, in one owning transaction: one unit of allowance (first attempt of a call only), the ledger
//      reservation, the prompt record and the open LLM span (so a crash after this point still shows both);
//   3. the attempt itself, outside any transaction;
//   4. settlement by reservation ID (also when this attempt has lost its job meanwhile);
//   5. in one owning transaction: the cache entry (validated content only), the span's end and `llm_call`.

export type { Own };

export interface JobLlmDeps {
  own: Own;
  db: Database;
  job: {
    jobId: string;
    projectId: string;
    workspaceId: string;
    attempt: number;
    traceId: string;
    tags: readonly string[];
    /** The job's settings snapshot; `ai.effort` is the effort it was admitted with. */
    config: Readonly<Record<string, unknown>>;
    /** KEY-03: `workspace` spend is recorded outside the team budget, against the pinned credential. */
    keySource?: 'platform' | 'workspace';
    credentialId?: string | null;
    /** The job attempt's deadline; no transport retry starts after it. */
    attemptDeadline?: Date | null;
  };
  ledger: Ledger;
  spans: SpanWriter;
  prompts: PromptStore;
  cache: LlmCache;
  transport: LlmTransport;
  signal: AbortSignal;
}

export function createJobLlm(d: JobLlmDeps): LlmPort {
  const demo = d.job.tags.includes('demo');
  const origin = d.transport.origin;
  const parsedEffort = aiEffortSchema.safeParse(d.job.config['ai.effort']);
  const effort = parsedEffort.success ? parsedEffort.data : 'medium';
  const units = new Map<string, 'llmCalls' | 'repairs'>();

  const span = (info: AttemptInfo, spanId: string, extra: Partial<SpanRow> = {}): SpanRow => ({
    id: spanId,
    projectId: d.job.projectId,
    traceId: d.job.traceId,
    parentId: null,
    jobId: d.job.jobId,
    attempt: d.job.attempt,
    kind: 'llm',
    name: info.task.slice(0, 40),
    startedAt: info.startedAt,
    status: 'open',
    attrs: {
      llmAttempt: info.callNo,
      effort: info.effort,
      ...(info.retry > 0 ? { retry: info.retry, route: info.route } : {}),
    },
    origin,
    model: info.model,
    promptVersion: info.promptVersion,
    promptHash: info.promptHash,
    cacheHit: false,
    ...extra,
  });

  const event = (
    info: AttemptInfo,
    spanId: string,
    status: 'ok' | 'refused' | 'incomplete' | 'invalid' | 'blocked' | 'error',
    answer: TransportAnswer | null,
    cached = false,
  ) => ({
    spanId,
    task: info.task.slice(0, 40),
    model: info.model,
    origin,
    attempt: info.callNo,
    status,
    tokensIn: answer?.usage?.inputTokens ?? null,
    tokensOut: answer?.usage?.outputTokens ?? null,
    costMicroUsd: cached ? 0 : (answer?.costMicroUsd ?? (origin === 'fixture' ? 0 : null)),
    cached,
    latencyMs: answer?.latencyMs ?? Math.max(0, Date.now() - info.startedAt.getTime()),
  });

  const recorder: CallRecorder = {
    cached: (keyHash) =>
      d.own(async (o) => (await d.cache.get(o.tx, d.job.projectId, keyHash))?.response),

    hit: (info) =>
      d.own(async (o) => {
        const spanId = newId('spn');
        await d.spans.insertOpen(o.tx, span(info, spanId, { cacheHit: true }));
        await d.spans.end(o.tx, spanId, 'ok', undefined, { costMicroUsd: 0 });
        await o.append('llm_call', event(info, spanId, 'ok', null, true));
      }),

    refuse: (info, code) =>
      d.own(async (o) => {
        const spanId = newId('spn');
        const attrs = { llmAttempt: info.callNo, code };
        await d.spans.insertOpen(o.tx, span(info, spanId, { attrs }));
        await d.spans.end(o.tx, spanId, 'error', attrs);
        await o.append('llm_call', event(info, spanId, 'blocked', null));
      }),

    admit: (info, request) =>
      d.own(async (o) => {
        const unit = info.repair ? 'repairs' : 'llmCalls';
        const first = info.retry === 0;
        if (first) {
          if (!(await takeAllowance(o.tx, d.job.jobId, unit))) {
            return { ok: false as const, code: 'E_ALLOWANCE_EXHAUSTED' };
          }
          units.set(`${info.task}:${info.callNo}`, unit);
        }
        const spanId = newId('spn');
        const reserved = await d.ledger.reserve(o.tx, {
          jobId: d.job.jobId,
          attempt: d.job.attempt,
          task: info.task,
          model: info.model,
          microUsd: request.reservationMicroUsd,
          tag: demo ? 'demo' : null,
          keyClass: d.job.keySource === 'workspace' ? 'workspace' : demo ? 'demo' : 'main',
          credentialId: d.job.keySource === 'workspace' ? (d.job.credentialId ?? null) : null,
          workspaceId: d.job.workspaceId,
          spanId,
        });
        if (!reserved.ok) {
          if (first) await restoreAllowance(o.tx, d.job.jobId, unit);
          return { ok: false as const, code: reserved.code };
        }
        const promptRef = await d.prompts.store(o.tx, {
          projectId: d.job.projectId,
          spanId,
          promptVersion: info.promptVersion,
          promptHash: info.promptHash,
          messages: [...request.messages],
          retrievalManifest: request.retrievalManifest,
        });
        await d.spans.insertOpen(
          o.tx,
          span(info, spanId, { ledgerId: reserved.reservationId, promptRef }),
        );
        return { ok: true as const, reservationId: reserved.reservationId, spanId };
      }),

    settle: (reservationId, spanId, answer) =>
      d.ledger.settle(d.db, reservationId, answer.costMicroUsd, {
        costSource: answer.costSource,
        spanId,
      }),

    release: (reservationId) => d.ledger.release(d.db, reservationId),

    finish: (info, spanId, outcome) =>
      d.own(async (o) => {
        if (outcome.restoreAllowance) {
          const unit = units.get(`${info.task}:${info.callNo}`) ?? 'llmCalls';
          await restoreAllowance(o.tx, d.job.jobId, unit);
        }
        if (outcome.cache) {
          await d.cache.put(o.tx, {
            projectId: d.job.projectId,
            keyHash: outcome.cache.keyHash,
            model: info.model,
            promptVersion: info.promptVersion,
            contextHash: info.contextHash,
            response: outcome.cache.value,
            usage: outcome.answer.usage,
          });
        }
        await d.spans.end(
          o.tx,
          spanId,
          outcome.status === 'ok' ? 'ok' : 'error',
          {
            llmAttempt: info.callNo,
            effort: info.effort,
            ...(info.retry > 0 ? { retry: info.retry, route: info.route } : {}),
            status: outcome.status,
            code: outcome.code,
            // What a cut-off answer ran into, and how much of it was thinking.
            ...(info.maxOutputTokens ? { maxOutputTokens: info.maxOutputTokens } : {}),
            ...(outcome.answer.reasoningTokens
              ? { reasoningTokens: outcome.answer.reasoningTokens }
              : {}),
          },
          {
            tokensIn: outcome.answer.usage?.inputTokens ?? null,
            tokensOut: outcome.answer.usage?.outputTokens ?? null,
            costMicroUsd: outcome.answer.costMicroUsd,
            costSource: outcome.answer.costSource,
            servedModel: outcome.answer.servedModel,
          },
        );
        await o.append('llm_call', event(info, spanId, outcome.status, outcome.answer));
      }),
  };

  return createCaller({
    transport: d.transport,
    recorder,
    effort,
    scenarioId: scenarioOf(d.job.tags),
    signal: d.signal,
    deadline: () => d.job.attemptDeadline?.getTime() ?? null,
  });
}
