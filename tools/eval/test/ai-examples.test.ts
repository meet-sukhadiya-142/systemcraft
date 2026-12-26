import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REQUIREMENT_MAX, codePointLength } from '@systemcraft/domain';
import { describe, expect, it } from 'vitest';

// AIA-FR-17: every example the Assistant offers must be answered by simulated AI, or a click on the preview fails with
// E_FIXTURE_MISSING. The web app may not import ai/, so the texts are read from its source.

const root = join(import.meta.dirname, '../../..');
const fixtures = join(root, 'ai/fixtures');
const source = readFileSync(join(root, 'frontend/src/features/ai/examples.ts'), 'utf8');
const [draftSource = '', questionSource = ''] = source.split('QUESTION_EXAMPLES');
const drafts = [...draftSource.matchAll(/text:\s*'([^']+)'/g)].map((m) => m[1]!);
const questions = [...questionSource.matchAll(/^\s*'([^']+)',$/gm)].map((m) => m[1]!);

const index = JSON.parse(readFileSync(join(fixtures, 'index.json'), 'utf8')) as Record<
  string,
  string
>;
/** The text key of module 09's fixture transport. */
const keyOf = (text: string) =>
  `text:${createHash('sha256')
    .update(text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase())
    .digest('hex')}`;

describe('AIA-FR-17 example texts', () => {
  it('are all found', () => {
    expect([drafts.length, questions.length]).toEqual([4, 6]);
  });

  it.each([
    ...drafts.map((text) => [text, ['extract', 'topology', 'draft_explain']] as const),
    // Code describes a design by itself: only the plan is a model's.
    ...questions.map(
      (text) =>
        [
          text,
          text === 'What components does this design use?'
            ? ['advisor_plan']
            : ['advisor_plan', 'advisor_answer'],
        ] as const,
    ),
  ])('simulated AI answers "%s"', (text, tasks) => {
    expect(codePointLength(text)).toBeLessThanOrEqual(REQUIREMENT_MAX);
    const scenario = index[keyOf(text)];
    expect(scenario).toBeDefined();
    for (const task of tasks) {
      expect(existsSync(join(fixtures, task, scenario!, '1.json')), task).toBe(true);
    }
  });
});
