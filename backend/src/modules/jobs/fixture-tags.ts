import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JobKind } from '@systemcraft/domain';
import { z } from 'zod';
import type { FixtureSource } from '#core/http/context.js';

export type { FixtureSource };

// Module 08 §2.3 "Fixture tags" (GD-8): with LLM_TRANSPORT=fixture each job is tagged with the fixture
// scenario that answers it, looked up in ai/fixtures/index.json (maintained by module 09): first the input
// text, then the pinned version's input hash, then the kind's default. Nothing found → `fixture:unknown`,
// which fails visibly at the first model call (`E_FIXTURE_MISSING`).

/** NFC-normalised, trimmed, whitespace-collapsed and lower-cased: the text key of fixtures and replays. */
export const normaliseText = (text: string) =>
  text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

export const textKey = (text: string) =>
  `text:${createHash('sha256').update(normaliseText(text), 'utf8').digest('hex')}`;

const SCENARIO_ID = /^[A-Za-z0-9_.-]{1,80}$/;
const TASK_ID = /^[a-z_]{1,40}$/;
const indexSchema = z.record(z.string(), z.string().regex(SCENARIO_ID));
const fixtureFileSchema = z.looseObject({ output: z.unknown() });

/**
 * Reads `ai/fixtures/index.json` and `ai/fixtures/<task>/<scenarioId>/<attempt>.json` (`{ "output": … }`).
 * A stand-in until module 09's fixture transport (LLM-02) owns the format; a missing directory means
 * every job is `fixture:unknown`.
 */
export function fileFixtureSource(root: string): FixtureSource {
  let cached: Promise<Readonly<Record<string, string>>> | null = null;
  return {
    index() {
      cached ??= readFile(join(root, 'index.json'), 'utf8')
        .then((text) => {
          const parsed = indexSchema.safeParse(JSON.parse(text));
          return parsed.success ? parsed.data : {};
        })
        .catch(() => ({}));
      return cached;
    },
    async read(task, scenarioId, attempt) {
      if (!TASK_ID.test(task) || !SCENARIO_ID.test(scenarioId) || !Number.isInteger(attempt)) {
        return undefined;
      }
      try {
        const text = await readFile(join(root, task, scenarioId, `${attempt}.json`), 'utf8');
        const parsed = fixtureFileSchema.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data.output : undefined;
      } catch {
        return undefined;
      }
    },
  };
}

/** The job's `fixture:<scenarioId>` tag (or `fixture:unknown`). */
export async function fixtureTag(
  source: FixtureSource,
  kind: JobKind,
  text: string | null,
  versionInputHash: string | null,
): Promise<string> {
  const index = await source.index();
  const keys = [
    ...(text ? [textKey(text)] : []),
    ...(versionInputHash ? [`${kind}:${versionInputHash}`] : []),
    `${kind}:default`,
  ];
  for (const key of keys) {
    const scenario = Object.hasOwn(index, key) ? index[key] : undefined;
    if (scenario) return `fixture:${scenario}`;
  }
  return 'fixture:unknown';
}

/** The scenario of a fixture-tagged job; null when unknown or untagged. */
export function scenarioOf(tags: readonly string[]): string | null {
  const tag = tags.find((t) => t.startsWith('fixture:'));
  const scenario = tag?.slice('fixture:'.length);
  return scenario && scenario !== 'unknown' ? scenario : null;
}
