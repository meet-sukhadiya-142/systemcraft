import type { Timeline, ValidResult } from '@systemcraft/domain';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PeakTimeline } from './PeakTimeline';
import { useInspector } from './run-inspector/store';
import { focusWindow, overlapBand, queueSeries, trafficSeries } from './timeline';

// ARCHITECTURE §8.6 oracle example, as the engine reports it: m_b = 100/s, m_p = 300/s for T = 60 s,
// μ = 200/s. The backlog peaks at B = 6,000 when the burst ends and clears D = 60 s later.
const HORIZON = 2_628_000;
const segment = (
  index: number,
  startSec: number,
  endSec: number,
  regime: 'peak' | 'recovery' | 'baseline',
  inflowMps: number,
  drainMps: number,
  openingBacklog: number,
  closingBacklog: number,
) => ({
  startSec,
  endSec,
  regime,
  inflowMps,
  drainMps,
  openingBacklog,
  closingBacklog,
  departures: 0,
  pointer: `/timeline/queues/orders/${index}`,
});

function exampleTimeline(drop = false): Timeline {
  const recovery = drop
    ? [
        segment(1, 60, 90, 'recovery', 100, 200, 6000, 3000),
        // Recovery capacity drops to 150/s mid-drain: a new segment with a gentler slope.
        segment(2, 90, 150, 'recovery', 100, 150, 3000, 0),
        segment(3, 150, HORIZON, 'baseline', 100, 100, 0, 0),
      ]
    : [
        segment(1, 60, 120, 'recovery', 100, 200, 6000, 0),
        segment(2, 120, HORIZON, 'baseline', 100, 100, 0, 0),
      ];
  return {
    horizonSec: HORIZON,
    peakEverySec: null,
    recoveryOverlapsNextPeak: false,
    entry: [
      { startSec: 0, endSec: 60, regime: 'peak', offeredRps: 300, admittedRps: 300, shedRps: 0 },
      {
        startSec: 60,
        endSec: HORIZON,
        regime: 'baseline',
        offeredRps: 100,
        admittedRps: 100,
        shedRps: 0,
      },
    ],
    queues: { orders: [segment(0, 0, 60, 'peak', 300, 200, 0, 6000), ...recovery] },
  };
}

const latency = (e2eMs: number | 'unstable') => ({ latency: { e2eMs } });
const resultOf = (timeline: Timeline) =>
  ({
    timeline,
    regimes: { baseline: latency(35.2), peak: latency('unstable') },
  }) as unknown as Pick<ValidResult, 'timeline' | 'regimes'>;

const slope = (a: { t: number; backlog: number }, b: { t: number; backlog: number }) =>
  (b.backlog - a.backlog) / (b.t - a.t);

describe('RES-05 peak timeline', () => {
  it('RES-05 A§8.6: the backlog peaks at 6,000 when the burst ends and clears 60 s later', async () => {
    const timeline = exampleTimeline();
    const [orders] = queueSeries(timeline);
    expect(orders!.nodeId).toBe('orders');
    const peak = orders!.points.reduce((a, b) => (b.backlog > a.backlog ? b : a));
    expect(peak).toEqual({ t: 60, backlog: 6000 });
    const cleared = orders!.points.find((p) => p.t > peak.t && p.backlog === 0);
    expect(cleared!.t - 60).toBe(60);
    // The chart window covers the burst and the drain, not the whole month.
    expect(focusWindow(timeline)).toEqual({ start: 0, end: 180 });
    expect(trafficSeries(timeline).slice(0, 2)).toEqual([
      { t: 0, offered: 300, admitted: 300, shed: 0 },
      { t: 60, offered: 300, admitted: 300, shed: 0 },
    ]);

    render(
      <PeakTimeline
        result={resultOf(timeline)}
        labelOf={(id) => (id === 'orders' ? 'Orders queue' : id)}
      />,
    );
    const table = screen.getByRole('table', { name: 'Timeline intervals' });
    const backlog = within(table)
      .getAllByRole('row')
      .filter((row) => row.textContent?.includes('Orders queue backlog'));
    expect(backlog.map((row) => row.textContent)).toEqual([
      '0 s – 1 minpeakOrders queue backlog0 → 6,000 in 300/s · drain 200/s',
      '1 min – 2 minrecoveryOrders queue backlog6,000 → 0 in 100/s · drain 200/s',
      '2 min – 730 hbaselineOrders queue backlog0 → 0 in 100/s · drain 100/s',
    ]);
    // Each segment links to its own pointer in the stored result.
    const links = within(table).getAllByRole('button', {
      name: 'Orders queue backlog segment. Explain this number',
    });
    expect(links).toHaveLength(3);
    await userEvent.click(links[1]!);
    expect(useInspector.getState().target).toEqual({
      source: 'preview',
      pointer: '/timeline/queues/orders/1',
    });
    useInspector.getState().close();
  });

  it('RES-05: a recovery-capacity drop mid-drain appears as a new segment with a changed slope', () => {
    const timeline = exampleTimeline(true);
    const points = queueSeries(timeline)[0]!.points;
    expect(points.slice(2, 6)).toEqual([
      { t: 60, backlog: 6000 },
      { t: 90, backlog: 3000 },
      { t: 90, backlog: 3000 },
      { t: 150, backlog: 0 },
    ]);
    expect(slope(points[2]!, points[3]!)).toBe(-100);
    expect(slope(points[4]!, points[5]!)).toBe(-50);

    render(<PeakTimeline result={resultOf(timeline)} labelOf={() => 'Orders queue'} />);
    expect(screen.getByText('1.5 min – 2.5 min')).toBeInTheDocument();
    expect(screen.getByText('in 100/s · drain 150/s')).toBeInTheDocument();
  });

  it('RES-05: unstable latency is marked per regime and an overlapping recovery shows a warning band', () => {
    const timeline = {
      ...exampleTimeline(),
      peakEverySec: 1000,
      recoveryOverlapsNextPeak: true,
      entry: [
        {
          startSec: 0,
          endSec: 60,
          regime: 'peak' as const,
          offeredRps: 300,
          admittedRps: 300,
          shedRps: 0,
        },
        {
          startSec: 60,
          endSec: 1000,
          regime: 'baseline' as const,
          offeredRps: 100,
          admittedRps: 100,
          shedRps: 0,
        },
        {
          startSec: 1000,
          endSec: 1060,
          regime: 'peak' as const,
          offeredRps: 300,
          admittedRps: 300,
          shedRps: 0,
        },
      ],
    };
    expect(overlapBand(timeline)).toEqual({ start: 1000, end: 1060 });
    render(<PeakTimeline result={resultOf(timeline)} labelOf={(id) => id} />);
    expect(screen.getByText('Recovery overlaps the next peak')).toBeInTheDocument();
    const unstable = screen.getAllByRole('button', {
      name: 'End-to-end latency, peak. Explain this number',
    });
    expect(unstable[0]).toHaveTextContent('unstable');
  });
});
