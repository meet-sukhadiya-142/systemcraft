import type { JobKind } from '@systemcraft/domain';
import { normaliseText, textKey } from '@systemcraft/llm';
import type { FixtureSource } from '#core/http/context.js';

export type { FixtureSource };

// Module 08 §2.3 "Fixture tags" (GD-8): with LLM_TRANSPORT=fixture each job is tagged with the fixture
// scenario that answers it, looked up in ai/fixtures/index.json (maintained by module 09, which also reads the
// fixture files: @systemcraft/llm `fileFixtures`): first the input text, then the pinned version's input hash,
// then the kind's default. Nothing found → `fixture:unknown`, which fails visibly at the first model call
// (`E_FIXTURE_MISSING`).

export { normaliseText, textKey };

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
