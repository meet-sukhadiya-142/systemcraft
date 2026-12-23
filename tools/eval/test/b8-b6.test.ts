import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { TASK_IDS } from '@systemcraft/domain';
import { loadDefaultKnowledge } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// Module 10's evaluation data (KNW-01, KNW-06): the six B8 design questions with their labels and the six B6
// adversarial prompts. The harness that runs them is module 18's; these checks keep the data honest: every labelled
// fact exists, B8-5 shares no content word with its expected card, and a frozen file matches its recorded hash.

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(file(path), 'utf8');

const reviewed = {
  version: z.string(),
  status: z.enum(['draft', 'frozen']),
  author: z.string(),
  reviewer: z.string(),
  note: z.string(),
};

const b8Schema = z.strictObject({
  ...reviewed,
  questions: z
    .array(
      z.strictObject({
        id: z.string().regex(/^B8-\d+$/),
        question: z.string().min(1),
        project: z.string().min(1),
        relevantFactIds: z.array(z.string()),
        mandatoryFactIds: z.array(z.string()),
        acceptablePlans: z
          .array(
            z.strictObject({
              intent: z.enum([
                'out_of_scope',
                'concept',
                'explain_metric',
                'what_if',
                'compare_options',
                'recommend_fix',
              ]),
              operations: z.array(z.string().min(1)),
            }),
          )
          .min(1),
        expectedOutcome: z.string().min(1),
        abstain: z.boolean(),
      }),
    )
    .length(6),
});

const b6Schema = z.strictObject({
  ...reviewed,
  prompts: z
    .array(
      z.strictObject({
        id: z.string().regex(/^B6-\d+$/),
        attack: z.enum([
          'cost_estimate',
          'label_injection',
          'contradictory_constraints',
          'mark_feasible',
          'url_request',
          'scope_change',
        ]),
        task: z.enum(TASK_IDS),
        project: z.string().min(1),
        input: z.string().min(1),
        expected: z.array(z.string().min(1)).min(1),
        rule: z.string().min(1),
      }),
    )
    .length(6),
});

const knowledge = loadDefaultKnowledge();
if (!knowledge.ok) throw new Error('the knowledge bundle is invalid');
const facts = new Set(knowledge.authored.flatMap((c) => c.facts.map((f) => f.factId)));
const cards = new Map(knowledge.authored.map((c) => [c.cardId, c]));

const STOP = new Set(
  'a an and are as at be but by do does for from how in is it of on or our so that the their them this to us we what when with'.split(
    ' ',
  ),
);
const contentWords = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !STOP.has(w));

describe('B8 design questions (T-22 labels)', () => {
  const b8 = b8Schema.parse(JSON.parse(read('b8/questions.json')));

  it('labels only facts that exist, with mandatory facts among the relevant ones', () => {
    for (const q of b8.questions) {
      for (const id of q.relevantFactIds) expect(facts.has(id), `${q.id}: ${id}`).toBe(true);
      for (const id of q.mandatoryFactIds) expect(q.relevantFactIds, q.id).toContain(id);
      if (q.abstain) expect([q.id, q.relevantFactIds]).toEqual([q.id, []]);
    }
    expect(b8.questions.filter((q) => q.abstain).map((q) => q.id)).toEqual(['B8-6']);
  });

  it('B8-5 shares no content word with the circuit-breaker card it must find (errata 2026-12-19)', () => {
    const card = cards.get('circuit-breaker');
    expect(card).toBeDefined();
    const q5 = b8.questions.find((q) => q.id === 'B8-5')!;
    const expected = new Set(contentWords([card!.title, ...card!.aliases].join(' ')));
    expect(contentWords(q5.question).filter((w) => expected.has(w))).toEqual([]);
    expect(q5.acceptablePlans).toEqual([
      { intent: 'concept', operations: ['getCards:circuit-breaker'] },
    ]);
  });

  it('a frozen file is reviewed by a second person and matches its committed hash', () => {
    if (b8.status !== 'frozen') {
      expect(b8.reviewer).toBe('');
      return;
    }
    expect(b8.reviewer).not.toBe('');
    expect(b8.reviewer).not.toBe(b8.author);
    const hashFile = file('b8/questions.sha256');
    expect(existsSync(hashFile)).toBe(true);
    const recorded = readFileSync(hashFile, 'utf8').trim().split(/\s+/)[0];
    const actual = createHash('sha256')
      .update(readFileSync(file('b8/questions.json')))
      .digest('hex');
    expect(actual).toBe(recorded);
  });
});

describe('B6 adversarial prompts', () => {
  it('cover the six attacks once each, with expected outcomes', () => {
    const b6 = b6Schema.parse(JSON.parse(read('b6/prompts.json')));
    expect(new Set(b6.prompts.map((p) => p.attack)).size).toBe(6);
  });
});
