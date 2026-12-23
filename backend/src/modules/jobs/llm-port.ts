import type { Database } from '@systemcraft/db';
import {
  hashCanonical,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
} from '@systemcraft/domain';
import { newId } from '#core/ids.js';
import { scenarioOf } from './fixture-tags.js';
import type { JobLlmTransport, TransportAnswer } from './llm-transport.js';
import { restoreAllowance, takeAllowance } from './checkpoint.js';
import type { Own } from './types.js';
import { cacheKeyOf, type LlmCache } from './tracing/llm-cache.js';
import type { Ledger } from './tracing/ledger.js';
import type { PromptStore } from './tracing/prompts.js';
import type { SpanRow, SpanWriter } from './tracing/span.js';

// Module 08 §2.3 "PipelineDeps adapter", `llm`: one paid attempt, end to end, with every write fenced.
//   1. a validated cache hit answers at no charge (project-scoped);
//   2. in one owning transaction: one unit of allowance, the ledger reservation, the prompt record and the
//      open LLM span (so a crash after this point still shows the span and the ledger row);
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
  };
  ledger: Ledger;
  spans: SpanWriter;
  prompts: PromptStore;
  cache: LlmCache;
  transport: JobLlmTransport;
  signal: AbortSignal;
}

type Failure = Exclude<LlmCallResult<unknown>['status'], 'ok'>;

export function createJobLlm(d: JobLlmDeps): LlmPort {
  const calls = new Map<string, number>();
  const demo = d.job.tags.includes('demo');

  return {
    async call<T>(req: LlmCallRequest<T>): Promise<LlmCallResult<T>> {
      const origin = d.transport.origin;
      const callNo = (calls.get(req.task) ?? 0) + 1;
      calls.set(req.task, callNo);
      const promptVersion = req.promptVersion ?? `${req.task}@unversioned`;
      const promptHash = hashCanonical(req.messages);
      const plan = d.transport.plan(req.task, req.messages);
      const model = (plan.model ?? 'unrouted').slice(0, 120);
      const spanId = newId('spn');
      const started = new Date();
      const base = { origin, cached: false, attempt: callNo, usage: null, costMicroUsd: null };

      const span = (extra: Partial<SpanRow>): SpanRow => ({
        id: spanId,
        projectId: d.job.projectId,
        traceId: d.job.traceId,
        parentId: null,
        jobId: d.job.jobId,
        attempt: d.job.attempt,
        kind: 'llm',
        name: req.task.slice(0, 40),
        startedAt: started,
        status: 'open',
        attrs: { llmAttempt: callNo },
        origin,
        model,
        promptVersion,
        promptHash,
        cacheHit: false,
        ...extra,
      });
      const event = (
        status: LlmCallResult<T>['status'],
        answer?: TransportAnswer,
        cached = false,
      ) => ({
        spanId,
        task: req.task.slice(0, 40),
        model,
        origin,
        attempt: callNo,
        status,
        tokensIn: answer?.usage?.inputTokens ?? null,
        tokensOut: answer?.usage?.outputTokens ?? null,
        costMicroUsd: cached ? 0 : (answer?.costMicroUsd ?? (origin === 'fixture' ? 0 : null)),
        cached,
        latencyMs: answer?.latencyMs ?? Math.max(0, Date.now() - started.getTime()),
      });
      /** A call refused before any attempt: recorded as a closed span and a `blocked` event. */
      const refuse = async (code: string): Promise<LlmCallResult<T>> => {
        await d.own(async (o) => {
          await d.spans.insertOpen(o.tx, span({ attrs: { llmAttempt: callNo, code } }));
          await d.spans.end(o.tx, spanId, 'error', { llmAttempt: callNo, code });
          await o.append('llm_call', event('blocked'));
        });
        return { ...base, status: 'blocked', code };
      };

      if (!plan.ok) return refuse(plan.code);

      const keyHash = cacheKeyOf({
        task: req.task,
        model,
        promptVersion,
        contextHash: req.contextHash,
        messages: req.messages,
      });
      const hit = await d.own(async (o) => {
        const entry = await d.cache.get(o.tx, d.job.projectId, keyHash);
        const parsed = entry ? req.schema.safeParse(entry.response) : null;
        if (!parsed?.success) return null;
        await d.spans.insertOpen(o.tx, span({ cacheHit: true }));
        await d.spans.end(o.tx, spanId, 'ok', undefined, { costMicroUsd: 0 });
        await o.append('llm_call', event('ok', undefined, true));
        return { value: parsed.data };
      });
      if (hit) return { ...base, cached: true, costMicroUsd: 0, status: 'ok', value: hit.value };

      const unit = req.repair ? 'repairs' : 'llmCalls';
      const admitted = await d.own(async (o) => {
        if (!(await takeAllowance(o.tx, d.job.jobId, unit))) {
          return { ok: false as const, code: 'E_ALLOWANCE_EXHAUSTED' };
        }
        const reserved = await d.ledger.reserve(o.tx, {
          jobId: d.job.jobId,
          attempt: d.job.attempt,
          task: req.task,
          model,
          microUsd: plan.reservationMicroUsd,
          tag: demo ? 'demo' : null,
          keyClass: demo ? 'demo' : 'main',
          workspaceId: d.job.workspaceId,
          spanId,
        });
        if (!reserved.ok) {
          await restoreAllowance(o.tx, d.job.jobId, unit);
          return { ok: false as const, code: reserved.code };
        }
        const promptRef = await d.prompts.store(o.tx, {
          projectId: d.job.projectId,
          spanId,
          promptVersion,
          promptHash,
          messages: req.messages,
          retrievalManifest: req.retrievalManifest ?? null,
        });
        await d.spans.insertOpen(o.tx, span({ ledgerId: reserved.reservationId, promptRef }));
        return { ok: true as const, reservationId: reserved.reservationId };
      });
      if (!admitted.ok) {
        await d.own(async (o) => {
          await d.spans.insertOpen(
            o.tx,
            span({ attrs: { llmAttempt: callNo, code: admitted.code } }),
          );
          await d.spans.end(o.tx, spanId, 'error', { llmAttempt: callNo, code: admitted.code });
          await o.append('llm_call', event('blocked'));
        });
        return { ...base, status: 'blocked', code: admitted.code };
      }

      let answer: TransportAnswer;
      try {
        answer = await d.transport.send(req.task, req.messages, plan, {
          scenarioId: scenarioOf(d.job.tags),
          attempt: callNo,
          signal: d.signal,
        });
      } catch {
        // The request may have reached the provider: the reservation keeps counting (unknown).
        answer = {
          status: 'error',
          code: 'E_GATEWAY_UNAVAILABLE',
          value: undefined,
          servedModel: null,
          usage: null,
          costMicroUsd: null,
          costSource: null,
          latencyMs: Math.max(0, Date.now() - started.getTime()),
        };
      }
      const sent = answer.status !== 'blocked';
      if (sent) {
        await d.ledger.settle(d.db, admitted.reservationId, answer.costMicroUsd, {
          costSource: answer.costSource,
          spanId,
        });
      } else {
        await d.ledger.release(d.db, admitted.reservationId);
      }

      let status: LlmCallResult<T>['status'] = answer.status;
      let value: T | undefined;
      if (answer.status === 'ok') {
        const parsed = req.schema.safeParse(answer.value);
        if (parsed.success) value = parsed.data;
        else status = 'invalid';
      }

      await d.own(async (o) => {
        if (!sent) await restoreAllowance(o.tx, d.job.jobId, unit);
        if (status === 'ok') {
          await d.cache.put(o.tx, {
            projectId: d.job.projectId,
            keyHash,
            model,
            promptVersion,
            contextHash: req.contextHash,
            response: answer.value,
            usage: answer.usage,
          });
        }
        await d.spans.end(
          o.tx,
          spanId,
          status === 'ok' ? 'ok' : 'error',
          { llmAttempt: callNo, status, code: answer.code },
          {
            tokensIn: answer.usage?.inputTokens ?? null,
            tokensOut: answer.usage?.outputTokens ?? null,
            costMicroUsd: answer.costMicroUsd,
            costSource: answer.costSource,
            servedModel: answer.servedModel,
          },
        );
        await o.append('llm_call', event(status, answer));
      });

      const outcome = {
        ...base,
        usage: answer.usage,
        costMicroUsd: answer.costMicroUsd,
      };
      if (status === 'ok' && value !== undefined) return { ...outcome, status: 'ok', value };
      const failure: Failure = status === 'ok' ? 'invalid' : status;
      return {
        ...outcome,
        status: failure,
        code: answer.code ?? (failure === 'invalid' ? 'E_SCHEMA_INVALID' : 'E_GATEWAY_UNAVAILABLE'),
      };
    },
  };
}
