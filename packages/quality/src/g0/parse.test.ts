import { describe, expect, it } from 'vitest';
import { parseQuantities } from './parse.js';

// E3-D1-04 phrase fixtures: each phrase parses to exactly these typed quantities (value in the field's unit).
const PHRASES: [
  string,
  { text: string; value: number; unit: string; fields: string[]; percentile?: number }[],
][] = [
  ['2,000 RPS', [{ text: '2,000 RPS', value: 2000, unit: 'rps', fields: ['rps'] }]],
  ['2k req/s', [{ text: '2k req/s', value: 2000, unit: 'rps', fields: ['rps'] }]],
  [
    '2,000 requests per second',
    [{ text: '2,000 requests per second', value: 2000, unit: 'rps', fields: ['rps'] }],
  ],
  ['1.5k RPS at launch', [{ text: '1.5k RPS', value: 1500, unit: 'rps', fields: ['rps'] }]],
  [
    '5,000 events/s from devices',
    [{ text: '5,000 events/s', value: 5000, unit: 'rps', fields: ['rps'] }],
  ],
  ['10× peaks', [{ text: '10×', value: 10, unit: 'x', fields: ['peakMultiplier'] }]],
  ['traffic can spike 10x', [{ text: '10x', value: 10, unit: 'x', fields: ['peakMultiplier'] }]],
  [
    'peaks last 15 minutes',
    [{ text: '15 minutes', value: 900, unit: 's', fields: ['peakDurationSec'] }],
  ],
  ['a nightly peak of 2 h', [{ text: '2 h', value: 7200, unit: 's', fields: ['peakDurationSec'] }]],
  [
    '8 times a month',
    [{ text: '8 times a month', value: 8, unit: 'per_month', fields: ['peaksPerMonth'] }],
  ],
  ['$3,000/month', [{ text: '$3,000/month', value: 3000, unit: 'usd', fields: ['budgetUsd'] }]],
  [
    '3k USD per month',
    [{ text: '3k USD per month', value: 3000, unit: 'usd', fields: ['budgetUsd'] }],
  ],
  ['budget $2,500', [{ text: '$2,500', value: 2500, unit: 'usd', fields: ['budgetUsd'] }]],
  ['respond in 300 ms', [{ text: '300 ms', value: 300, unit: 'ms', fields: ['maxLatencyMs'] }]],
  [
    'p99 300ms',
    [{ text: 'p99 300ms', value: 300, unit: 'ms', fields: ['maxLatencyMs'], percentile: 99 }],
  ],
  [
    'p99 under 300 ms',
    [
      {
        text: 'p99 under 300 ms',
        value: 300,
        unit: 'ms',
        fields: ['maxLatencyMs'],
        percentile: 99,
      },
    ],
  ],
  [
    'P95 latency of 250 milliseconds',
    [
      {
        text: 'P95 latency of 250 milliseconds',
        value: 250,
        unit: 'ms',
        fields: ['maxLatencyMs'],
        percentile: 95,
      },
    ],
  ],
  ['latency within 1 s', [{ text: '1 s', value: 1000, unit: 'ms', fields: ['maxLatencyMs'] }]],
  ['80% reads', [{ text: '80%', value: 0.8, unit: 'fraction', fields: ['readShare'] }]],
  ['75% hit rate', [{ text: '75%', value: 0.75, unit: 'fraction', fields: ['cacheHitRatio'] }]],
  ['2 KB payloads', [{ text: '2 KB', value: 2, unit: 'KB', fields: ['payloadKB'] }]],
  ['1 MB uploads', [{ text: '1 MB', value: 1024, unit: 'KB', fields: ['payloadKB'] }]],
  [
    '10,000 records per file',
    [
      {
        text: '10,000 records per file',
        value: 10000,
        unit: 'records_per_file',
        fields: ['recordsPerFile'],
      },
    ],
  ],
  [
    'the payment provider allows 200 requests per second',
    [{ text: '200 requests per second', value: 200, unit: 'rps', fields: ['rateLimitRps'] }],
  ],
  [
    'we send 500 emails per second',
    [{ text: '500 emails per second', value: 500, unit: 'rps', fields: ['sendRatePerSec'] }],
  ],
  [
    'finish the batch in a 4 hour window',
    [{ text: '4 hour', value: 14400, unit: 's', fields: [] }],
  ],
  ['Use S3 and HTTP/2 for B10-01 version 2', []],
];

describe('G0 quantity parser (E3-D1-04)', () => {
  it('has at least 20 phrase fixtures', () => {
    expect(PHRASES.length).toBeGreaterThanOrEqual(20);
  });

  it.each(PHRASES)('"%s" parses to its typed quantities', (phrase, expected) => {
    const spans = parseQuantities(phrase);
    expect(
      spans.map((span) => ({
        text: phrase.normalize('NFC').slice(span.span[0], span.span[1]),
        value: span.value,
        unit: span.unit,
        fields: span.candidateFields,
        ...(span.percentile === null ? {} : { percentile: span.percentile }),
      })),
    ).toEqual(expected);
  });

  it('assigns input IDs in-1, in-2, … in text order', () => {
    const spans = parseQuantities(
      '2,000 RPS with 10× peaks for 15 minutes, 8 times a month, $3,000/month',
    );
    expect(spans.map((span) => [span.inputId, span.unit])).toEqual([
      ['in-1', 'rps'],
      ['in-2', 'x'],
      ['in-3', 's'],
      ['in-4', 'per_month'],
      ['in-5', 'usd'],
    ]);
  });

  it('"10× peaks" never becomes 10,000 RPS (FM13)', () => {
    const spans = parseQuantities('10× peaks');
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ value: 10, unit: 'x', candidateFields: ['peakMultiplier'] });
  });

  it('offsets are UTF-16 code units of the NFC-normalised text, end-exclusive', () => {
    // 'Cafe\u0301' is NFC 'Café' (4 code units); the emoji is two code units.
    const text = 'Cafe\u0301 🚀 2,000 RPS';
    const normalised = text.normalize('NFC');
    const [span] = parseQuantities(text);
    expect(span?.span).toEqual([8, 17]);
    expect(normalised.slice(8, 17)).toBe('2,000 RPS');
  });
});
