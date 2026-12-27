import { type DomainProfile, g0ReportSchema, type RequirementSpec } from '@systemcraft/domain';
import { defaultRawKnowledge } from '@systemcraft/knowledge';
import { describe, expect, it } from 'vitest';
import {
  crossCheckExtraction,
  type G0Context,
  outsideCalls,
  parseQuantities,
  unreadFigures,
} from '../src/index.js';

// AIA-01 · figures the draft used to lose without a word (evaluation of 2026-12-26, issue A2): a nightly load, the
// response times of outside services, everyday words for a busy period and events of any kind.

function check(text: string, stated: RequirementSpec['stated'] = []) {
  const profile = (defaultRawKnowledge().profiles as DomainProfile[]).find(
    (p) => p.domain === 'generic',
  )!;
  const spec: RequirementSpec = {
    domain: 'generic',
    summary: 'A synthetic requirement',
    capabilities: [],
    stated,
    unmapped: [],
    assumptions: [],
  };
  const report = crossCheckExtraction(text, spec, {
    answers: null,
    profile,
    requiredInputs: [],
    clarificationId: 'clr_aaaaaaaaaaaaaaaa',
  });
  expect(g0ReportSchema.safeParse(report).error?.issues).toBeUndefined();
  const values: Record<string, number[]> = {};
  for (const r of report.resolved) (values[r.name] ??= []).push(r.value);
  return { report, values, asks: report.clarification?.items.map((i) => i.itemId) ?? [] };
}
const BASE = 'A shop handles 120 requests per second for $4,500 a month and answers within 300 ms.';

describe('a load that comes in one go', () => {
  it.each([
    [
      'Every night 40 million stock records arrive in files of 2,000 records. All of them must be loaded within 3 hours.',
      {
        batchRecords: [40e6],
        batchWindowSec: [10_800],
        batchRunsPerMonth: [30],
        recordsPerFile: [2000],
      },
    ],
    [
      'We import 500,000 rows once a week in a 2-hour window.',
      { batchRecords: [500_000], batchWindowSec: [7200], batchRunsPerMonth: [4] },
    ],
    [
      'A nightly batch of 12 million transactions has to finish within 90 minutes.',
      { batchRecords: [12e6], batchWindowSec: [5400], batchRunsPerMonth: [30] },
    ],
  ])('%s', (text, expected) => {
    const { values, asks } = check(`${BASE} ${text}`);
    expect(asks).toEqual([]);
    expect(values).toMatchObject({ rps: [120], maxLatencyMs: [300], ...expected });
    expect(values).not.toHaveProperty('asyncTargetSec');
  });

  it('asks how long it may take when the text does not say, and assumes it runs every night', () => {
    const { report, asks } = check(`${BASE} A nightly job loads 40 million records.`);
    expect(asks).toEqual(['missing_required:batchWindowSec']);
    expect(report.status).toBe('needs_confirmation');
    const { report: imported } = check(
      `${BASE} We import 40 million records in a batch within 3 hours.`,
    );
    expect(imported.assumed).toContainEqual({
      pointer: '/workload/batch/runsPerMonth',
      value: 30,
      origin: 'profile_default',
    });
  });

  it('is not made of what a system merely keeps, or of a deadline for something else', () => {
    const { values } = check(
      `${BASE} We store 40 million records. Orders are processed within 5 minutes.`,
    );
    expect(values).not.toHaveProperty('batchRecords');
    expect(values).toMatchObject({ asyncTargetSec: [300] });
  });
});

describe('the time something takes', () => {
  const LOAN =
    'A loan app gets 40 requests per second for $1,500 a month. Three outside services are called one after another: a credit bureau that takes 450 ms, a fraud check that takes 350 ms and a bank account check that takes 200 ms. The customer waits on screen, so the decision must come back within 900 ms.';

  it('of outside services is theirs, not the latency target', () => {
    const { values, asks } = check(LOAN);
    expect(asks).toEqual([]);
    expect(values).toMatchObject({ maxLatencyMs: [900], providerLatencyMs: [450, 350, 200] });
  });

  it('is read from a list that names the unit once', () => {
    const { values, asks } = check(
      `${BASE} Three outside checks take 450, 350 and 200 ms one after another.`,
    );
    expect(asks).toEqual([]);
    expect(values).toMatchObject({ maxLatencyMs: [300], providerLatencyMs: [450, 350, 200] });
  });

  it('for one item is work, whatever the target is', () => {
    const { values, asks } = check(`${BASE} It takes about 8 ms to process one record.`);
    expect(asks).toEqual([]);
    expect(values).toMatchObject({ maxLatencyMs: [300], itemWorkMs: [8] });
  });

  it('two targets of the system itself are still a question', () => {
    expect(check(`${BASE} Pages must load within 500 ms.`).asks).toEqual(['conflict:maxLatencyMs']);
  });

  it('comes with who takes it, whether one follows another and whether somebody waits', () => {
    const { calls, sequential, awaited } = outsideCalls(LOAN);
    expect(calls.map((c) => [c.ms, c.words])).toEqual([
      [450, 'a credit bureau'],
      [350, 'a fraud check'],
      [200, 'a bank account check'],
    ]);
    expect([sequential, awaited]).toEqual([true, true]);
    const alone = outsideCalls(`${BASE} An external tax service takes 120 ms.`);
    expect(alone).toMatchObject({ calls: [{ ms: 120 }], sequential: false, awaited: false });
  });
});

describe('everyday words', () => {
  it('a busy period without the word peak is a whole one', () => {
    for (const [text, expected] of [
      ['Traffic is 3 times that for 2 hours every weekday evening.', [3, 7200, 22]],
      ['Load is 4 times higher for 4 hours every evening.', [4, 14_400, 30]],
      ['Traffic doubles for 90 minutes every Friday.', [2, 5400, 4]],
    ] as const) {
      const { values, asks } = check(`${BASE} ${text}`);
      expect(asks, text).toEqual([]);
      expect(
        [values['peakMultiplier'], values['peakDurationSec'], values['peaksPerMonth']].flat(),
        text,
      ).toEqual([...expected]);
    }
  });

  it('events of any kind are the traffic when nothing else is', () => {
    expect(check('Couriers send 3,000 scans per second. $900 a month.').values['rps']).toEqual([
      3000,
    ]);
    expect(check(`${BASE} It shows 3,000 scans per second.`).values['rps']).toEqual([120]);
    expect(parseQuantities('video at 30 frames per second')).toEqual([]);
  });
});

describe('figures nobody read', () => {
  it('are named, with the words after them', () => {
    expect(unreadFigures(`${BASE} There are 25,000 warehouses and 40 TB of history.`)).toEqual([
      '25,000 warehouses',
      '40 TB',
    ]);
  });
  it('are not years, small counts or part of a name', () => {
    expect(unreadFigures(`${BASE} Since 2019 we run 3 shops on S3, open 24/7.`)).toEqual([]);
  });
});

describe('how busy a part may be (A6)', () => {
  it.each([
    'Every part must stay below 70% load.',
    'No component may be more than 70% busy.',
    'All servers have to stay under 70% utilisation.',
    'Every part of the system must stay healthy.',
  ])('%s', (text) => {
    const { report, values, asks } = check(`${BASE} ${text}`);
    expect(asks).toEqual([]);
    expect(values['maxUtilisation']).toEqual([0.7]);
    expect(report.assumed.map((a) => a.pointer)).not.toContain('/constraints/feasibilityMode');
  });

  it('another limit is no mode of the engine, so it is not used and said to be', () => {
    const { report, values } = check(`${BASE} Every part must stay below 50% load.`);
    expect(values).not.toHaveProperty('maxUtilisation');
    expect(report.spans.at(-1)?.binding).toHaveProperty('rejected');
    expect(report.assumed).toContainEqual({
      pointer: '/constraints/feasibilityMode',
      value: 'no_critical',
      origin: 'profile_default',
    });
  });

  it('other percentages keep their meaning', () => {
    const { values } = check(`${BASE} 70% of the load is reads.`);
    expect(values).toMatchObject({ readShare: [0.7] });
    expect(values).not.toHaveProperty('maxUtilisation');
    expect(check(`${BASE} 70% of all parts are sold online.`).values).not.toHaveProperty(
      'maxUtilisation',
    );
  });
});

describe('everyday words for a peak and for shares', () => {
  const peakOf = (text: string) => {
    const { values, asks } = check(
      `${text} The budget is $900 a month and pages load within 300 ms.`,
    );
    expect(asks).toEqual([]);
    return [values['peakMultiplier'], values['peakDurationSec'], values['peaksPerMonth']];
  };
  it.each([
    [
      '300 requests per second on a normal day, and 4 times that for 2 hours every weekday morning.',
      [4],
      [7200],
      [22],
    ],
    [
      'We handle 2,000 requests per second normally, and 5 times that for 1 hour every evening.',
      [5],
      [3600],
      [30],
    ],
    [
      'Scanners send 3,000 scans per second, and twice as many for 4 hours every night.',
      [2],
      [14_400],
      [30],
    ],
    [
      'It gets 6,000 requests per second, and double that for 3 hours every evening.',
      [2],
      [10_800],
      [30],
    ],
    [
      'It gets 600 requests per second, and five times that for 3 hours every evening.',
      [5],
      [10_800],
      [30],
    ],
    [
      '500 requests per second on a normal day, and 3 times that for 6 hours on the last 3 days of every month.',
      [3],
      [21_600],
      [3],
    ],
    [
      'We get 250 requests per second, and 6 times that for 3 hours a day, 10 days a month.',
      [6],
      [10_800],
      [10],
    ],
  ])('%s', (text, multiplier, duration, perMonth) => {
    expect(peakOf(text)).toEqual([multiplier, duration, perMonth]);
  });

  it.each([
    ['Half of the requests are writes.', 0.5],
    ['A quarter of all requests are writes.', 0.75],
    ['Two thirds of the traffic are reads.', 0.666667],
    ['Only 10% of the requests are customers looking up a parcel.', 0.1],
  ])('%s', (text, share) => {
    const { values, asks } = check(`${BASE} ${text}`);
    expect([values['readShare'], asks]).toEqual([[share], []]);
  });

  it.each([
    'It pays through an outside payment provider, which accepts at most 500 requests per second.',
    'An outside bank service takes 400 ms and accepts 500 requests per second.',
    'Each supplier accepts 500 requests per second.',
  ])('a limit belongs to whoever has it: %s', (text) => {
    const { values, asks } = check(`${BASE} ${text}`);
    expect([values['rateLimitRps'], values['rps'], asks]).toEqual([[500], [120], []]);
  });

  it('one busy item, and a deadline in seconds for work', () => {
    const { values } = check(
      `${BASE} One famous lot takes 20% of all bids. Every consumer should have handled a scan within 60 seconds.`,
    );
    expect(values).toMatchObject({ hotKeyShare: [0.2], asyncTargetSec: [60], maxLatencyMs: [300] });
  });

  it.each([
    'If a supplier does not answer, we try again up to 2 times.',
    'Every file is stored 3 times.',
    'It must be 5 times faster than today.',
    'The old system costs 3 times that.',
    'Half of the team works from home.',
    '30% of requests search for a product.',
  ])('no traffic figure, and nothing asked: %s', (text) => {
    const { values, asks } = check(`${BASE} ${text}`);
    expect(asks).toEqual([]);
    expect(values).not.toHaveProperty('peakMultiplier');
    expect(values).not.toHaveProperty('readShare');
  });
});

describe('a usual value never stands in for something the text says', () => {
  const asked = (
    text: string,
    unmapped: string[],
    requiredInputs: G0Context['requiredInputs'] = [],
    stated: RequirementSpec['stated'] = [],
  ) => {
    const profile = (defaultRawKnowledge().profiles as DomainProfile[]).find(
      (p) => p.domain === 'flash_sale',
    )!;
    const report = crossCheckExtraction(
      text,
      { domain: 'flash_sale', summary: 'x', capabilities: [], stated, unmapped, assumptions: [] },
      { answers: null, profile, requiredInputs, clarificationId: 'clr_aaaaaaaaaaaaaaaa' },
    );
    return report.clarification?.items.map((i) => [i.itemId, i.options.map((o) => o.label)]) ?? [];
  };

  it('asks for a peak or a share that only the model noticed', () => {
    expect(asked(BASE, [])).toEqual([]);
    expect(asked(BASE, ['Load grows to a multiple, three times the normal traffic'])[0]?.[0]).toBe(
      'missing_required:peakMultiplier',
    );
    expect(asked(BASE, ['Most requests are writes, with no matching quantity'])[0]?.[0]).toBe(
      'missing_required:readShare',
    );
    // What the text gives plainly is not asked for again, and a remark without a figure asks nothing.
    expect(asked(`${BASE} 70% are reads.`, ['Most requests are reads'])).toEqual([]);
    expect(
      asked(BASE, ['Popular links are opened often, so hot-link read caching is needed']),
    ).toEqual([]);
  });

  it('offers the multiple it could not place', () => {
    const [item] = asked(`${BASE} On match days it is 7 times that.`, []);
    expect(item?.[0]).toBe('missing_required:peakMultiplier');
    expect(item?.[1]).toContain('Use 7 times');
  });

  it('one limit and one provider belong together, whatever name the model gave it', () => {
    const text = `${BASE} A text message provider accepts 300 requests per second.`;
    const needed = [{ name: 'rateLimitRps' as const, subject: 'integration.third_party' }];
    for (const subject of [undefined, 'notifications.email', 'integration.third_party'])
      expect(
        asked(text, [], needed, [
          {
            name: 'rateLimitRps',
            inputId: 'in-4',
            ...(subject ? { subject: subject as never } : {}),
          },
        ]),
      ).toEqual([]);
  });
});

describe('what a number means is the choice of the model, among the inputs of its unit', () => {
  const text =
    'A payroll system gets 30 requests per second, 60% of them reads, and answers in 500 ms for $1,200 a month. Once a month, 2 million payslips have to be calculated within 4 hours, and each takes 50 ms of processing. A tax service can take 200 requests per second. Payslips are kept for 90 days.';
  const idOf = (words: string) =>
    parseQuantities(text).find((q) => text.slice(...q.span) === words)!.inputId;
  const claim = (name: RequirementSpec['stated'][number]['name'], words: string) => ({
    name,
    inputId: idOf(words),
  });

  it('puts each on its input, with the value code read', () => {
    const { values, asks } = check(text, [
      claim('batchRecords', '2 million payslips'),
      claim('batchWindowSec', '4 hours'),
      claim('batchRunsPerMonth', 'Once a month'),
      claim('itemWorkMs', '50 ms'),
      claim('rateLimitRps', '200 requests per second'),
      claim('maxLatencyMs', '500 ms'),
      claim('rps', '30 requests per second'),
    ]);
    expect(asks).toEqual([]);
    expect(values).toEqual({
      rps: [30],
      budgetUsd: [1200],
      maxLatencyMs: [500],
      readShare: [0.6],
      rateLimitRps: [200],
      batchRecords: [2_000_000],
      batchWindowSec: [14_400],
      batchRunsPerMonth: [1],
      itemWorkMs: [50],
    });
  });

  it('never on an input of another unit, and without a choice the user is asked', () => {
    const { values, asks } = check(text, [
      claim('budgetUsd', '50 ms'),
      claim('rps', '4 hours'),
      claim('hotKeyShare', '60%'),
    ]);
    expect(values).toMatchObject({ budgetUsd: [1200], readShare: [0.6] });
    expect(values).not.toHaveProperty('hotKeyShare');
    expect(asks).toEqual(expect.arrayContaining(['conflict:rps', 'conflict:maxLatencyMs']));
  });

  it.each([
    [
      'During holidays the 400 requests every second go up fivefold for 6 hours, 5 days a month.',
      'peakMultiplier',
      5,
    ],
    [
      '60 requests per second is normal, and it doubles for 4 hours every evening.',
      'peakMultiplier',
      2,
    ],
    ['Nine out of ten requests are reads.', 'readShare', 0.9],
    ['9 in 10 requests are writes.', 'readShare', 0.1],
  ])('%s', (words, name, value) => {
    const { values } = check(words);
    expect(values[name]).toEqual([value]);
  });
});

describe('how often the traffic peaks', () => {
  const NORMAL =
    'A shop handles 120 requests per second for $4,500 a month and answers within 300 ms.';
  it.each([
    ['At rush hour, twice every weekday, it is 2.5 times that for 90 minutes.', 44],
    ['On Friday afternoons we get 3.5 times as much for 3 hours.', 4],
    ['On Fridays we get 3 times the usual traffic for 3 hours.', 4],
    ['Traffic is 3 times as high every Monday and Thursday for 2 hours.', 8],
    ['Traffic is 3 times as high on Mondays, Wednesdays and Fridays for 2 hours.', 12],
    ['From Monday to Friday the traffic is 2.5 times higher for 8 hours.', 22],
    ['The load is 4 times the usual every other day for 1 hour.', 15],
    ['On weekdays we see 3 times that for 2 hours.', 22],
    ['Weekday peaks of 3x last 2 hours, three times a day.', 90],
    ['On the four busiest days of a month we get 6 times the usual traffic for 10 hours.', 4],
    ['The load is 5 times the usual for 1 hour every weekday evening.', 22],
    ['Traffic is 3 times that for 4 hours every evening.', 30],
    ['There is a 10x peak for 15 minutes, 8 times a month.', 8],
  ])('%s', (text, perMonth) => {
    const { values, asks } = check(`${NORMAL} ${text}`);
    expect(asks).toEqual([]);
    expect(values['peaksPerMonth']).toEqual([perMonth]);
  });

  it('a stretch of the day is how long it lasts', () => {
    const { values, asks } = check(
      `${NORMAL} Between 4 and 6 in the afternoon, on weekdays, we see roughly triple that.`,
    );
    expect(asks).toEqual([]);
    expect(values).toMatchObject({
      peakMultiplier: [3],
      peakDurationSec: [7200],
      peaksPerMonth: [22],
    });
    expect(check(`${NORMAL} From 6 to 9 pm on weekdays it is 3 times that.`).values).toMatchObject({
      peakDurationSec: [10_800],
    });
  });

  it.each([
    'In the week before the deadline, once a year, traffic is 40 times the usual for 12 hours.',
    'During the holiday season traffic is 4 times the usual for 3 hours.',
    'At weekends traffic is 1.5 times the usual for 5 hours.',
    'On match days traffic is 6 times the usual for 2 hours.',
    'Traffic rises to 4 times the usual for 20 minutes. Big news breaks 8 times a month.',
  ])('is asked for when the words give no clear number: %s', (text) => {
    const { asks, report } = check(`${NORMAL} ${text}`);
    expect(asks).toContain('missing_required:peaksPerMonth');
    expect(report.assumed.map((a) => a.pointer)).not.toContain('/workload/peak/perMonth');
  });

  it('is no matter of a text without a peak, or of other habits', () => {
    for (const more of [
      'The shop is open from Monday to Friday.',
      'Reports are written every Friday.',
      'Backups run twice every day.',
      'Support answers between 9 and 5 pm.',
    ]) {
      const { values, asks } = check(`${NORMAL} ${more}`);
      expect(asks).toEqual([]);
      expect(values).not.toHaveProperty('peaksPerMonth');
      expect(values).not.toHaveProperty('peakDurationSec');
    }
    // A peak whose text says nothing about how often still gets the usual number, and the draft says so.
    const { asks } = check(`${NORMAL} Peaks reach 5x for 1 hour.`);
    expect(asks).not.toContain('missing_required:rps');
  });
});
