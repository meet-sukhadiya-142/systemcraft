import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FIXTURE_SCENARIO_PATTERN,
  type FixtureIndex,
  fixtureIndexSchema,
  type LlmFixture,
  llmFixtureSchema,
} from '@systemcraft/domain';
import { answer, type LlmTransport } from '../transport.js';

// The fixture transport (GD-8, LLM-FR-02): `ai/fixtures/<task>/<scenarioId>/<attempt>.json`, synthetic answers the
// team writes for local development, CI and the preview. A request no fixture answers fails with E_FIXTURE_MISSING;
// it never switches to a live call. Every fixture attempt is free (`costMicroUsd: 0`).

/** Where fixtures come from: the files under ai/fixtures, or a test's own records. */
export interface FixtureSource {
  /** `ai/fixtures/index.json`: lookup key (`text:<sha256>`, `<kind>:<inputHash>`, `<kind>:default`) → scenario. */
  index(): Promise<Readonly<Record<string, string>>>;
  /** The raw fixture record of the `attempt`-th call of `task` in a scenario; undefined when absent. */
  read(task: string, scenarioId: string, attempt: number): Promise<unknown>;
}

const TASK_ID = /^[a-z_]{1,40}$/;

/** NFC-normalised, trimmed, whitespace-collapsed and lower-cased: the text key of fixtures and replays. */
export const normaliseText = (text: string): string =>
  text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** The `text:<sha256>` index key of a requirement or question. */
export const textKey = (text: string): string =>
  `text:${createHash('sha256').update(normaliseText(text), 'utf8').digest('hex')}`;

/** Reads ai/fixtures (or another root). A missing index means every job is `fixture:unknown`. */
export function fileFixtures(root: string): FixtureSource {
  let cached: Promise<FixtureIndex> | null = null;
  return {
    index() {
      cached ??= readFile(join(root, 'index.json'), 'utf8')
        .then((text) => {
          const parsed = fixtureIndexSchema.safeParse(JSON.parse(text));
          return parsed.success ? parsed.data : {};
        })
        .catch(() => ({}));
      return cached;
    },
    async read(task, scenarioId, attempt) {
      if (!TASK_ID.test(task) || !FIXTURE_SCENARIO_PATTERN.test(scenarioId)) return undefined;
      if (!Number.isInteger(attempt) || attempt < 1) return undefined;
      try {
        return JSON.parse(await readFile(join(root, task, scenarioId, `${attempt}.json`), 'utf8'));
      } catch {
        return undefined;
      }
    },
  };
}

/** A fixture record for exactly this task and scenario, or null when the file is malformed or misfiled. */
export function parseFixture(raw: unknown, task: string, scenarioId: string): LlmFixture | null {
  const parsed = llmFixtureSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { match } = parsed.data;
  return match.task === task && match.scenarioId === scenarioId ? parsed.data : null;
}

export function fixtureTransport(source: FixtureSource): LlmTransport {
  return {
    origin: 'fixture',
    // Effort does not pick the fixture; the plan echoes the requested effort as the effective one.
    plan: (request) => ({
      ok: true,
      model: 'fixture',
      effort: request.effort,
      maxOutputTokens: null,
      reasoningEffort: null,
      reservationMicroUsd: 0,
      bound: null,
      output: null,
    }),

    async send(request) {
      const started = performance.now();
      const raw =
        request.scenarioId === null
          ? undefined
          : await source.read(request.task, request.scenarioId, request.callNo);
      const latencyMs = Math.round(performance.now() - started);
      const fixture =
        raw === undefined || request.scenarioId === null
          ? null
          : parseFixture(raw, request.task, request.scenarioId);
      // A fixture authored for another prompt version does not answer this one: re-author it with the prompt.
      if (!fixture || fixture.match.promptVersion !== request.promptVersion) {
        return answer('error', 'E_FIXTURE_MISSING', { costMicroUsd: 0, latencyMs });
      }
      const base = { costMicroUsd: 0, usage: fixture.usage, latencyMs, servedModel: 'fixture' };
      switch (fixture.status) {
        case 'ok':
          return answer('ok', null, { ...base, value: fixture.response });
        case 'refused':
          return answer('refused', 'E_REFUSED', base);
        case 'incomplete':
          return answer('incomplete', 'E_INCOMPLETE_RESPONSE', base);
        case 'invalid':
          return answer('invalid', 'E_SCHEMA_INVALID', base);
        case 'error':
          return answer('error', 'E_GATEWAY_UNAVAILABLE', base);
      }
    },
  };
}
