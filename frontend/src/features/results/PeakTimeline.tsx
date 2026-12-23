import type { Timeline, ValidResult } from '@systemcraft/domain';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { rps, seconds } from '@/shared/format';
import { Badge, cn } from '@/shared/ui';
import { ms2, plain } from './numbers';
import { ExplainNumber } from './run-inspector/ExplainNumber';
import {
  focusWindow,
  latencySeries,
  overlapBand,
  queueSeries,
  type TimeWindow,
  trafficSeries,
} from './timeline';
import { useWidth } from './useWidth';

const QUEUE_COLOURS = ['var(--elastic)', 'var(--info)', 'var(--healthy)', 'var(--warning)'];
const axis = { stroke: 'var(--line-strong)', fontSize: 10, tickLine: false } as const;
const tooltipStyle = {
  contentStyle: {
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: 8,
    fontSize: 11,
  },
  labelFormatter: (t: unknown) => (typeof t === 'number' ? seconds(t) : String(t)),
};

function Chart({
  title,
  width,
  range,
  band,
  children,
}: {
  title: string;
  width: number;
  range: TimeWindow;
  band: TimeWindow | null;
  children: React.ReactNode;
}) {
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="text-[11px] font-medium text-muted">{title}</figcaption>
      <LineChart width={width} height={110} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          type="number"
          dataKey="t"
          domain={[range.start, range.end]}
          allowDataOverflow
          tickFormatter={(t: number) => seconds(t)}
          {...axis}
        />
        <YAxis width={52} tickFormatter={(v: number) => plain(v)} {...axis} />
        <ChartTooltip {...tooltipStyle} />
        {band && (
          <ReferenceArea
            x1={band.start}
            x2={band.end}
            fill="var(--warning)"
            fillOpacity={0.15}
            ifOverflow="hidden"
          />
        )}
        {children}
      </LineChart>
    </figure>
  );
}

/** The peak timeline (RES-05): entry traffic, latency and queue backlog through a peak and its recovery. */
export function PeakTimeline({
  result,
  labelOf,
  stale = false,
}: {
  result: Pick<ValidResult, 'timeline' | 'regimes'>;
  labelOf: (nodeId: string) => string;
  stale?: boolean;
}) {
  const timeline: Timeline = result.timeline;
  const [whole, setWhole] = useState(false);
  const [ref, width] = useWidth<HTMLDivElement>();
  const focus = focusWindow(timeline);
  const range = whole ? { start: 0, end: timeline.horizonSec } : focus;
  const traffic = trafficSeries(timeline);
  const latency = latencySeries(timeline, result);
  const queues = queueSeries(timeline);
  const band = overlapBand(timeline);
  const zoomable = focus.end < timeline.horizonSec;
  // The table lists the intervals the charts show.
  const inRange = (i: { startSec: number; endSec: number }) =>
    i.startSec < range.end && i.endSec > range.start;

  return (
    <div ref={ref} className={cn('flex flex-col gap-3 p-3', stale && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-text">Peak timeline</span>
        <span className="text-muted">
          {timeline.peakEverySec === null
            ? 'one month'
            : `a peak every ${seconds(timeline.peakEverySec)}`}
        </span>
        {stale && <Badge tone="warning">Stale</Badge>}
        {timeline.recoveryOverlapsNextPeak && (
          <Badge tone="warning">
            <TriangleAlert className="size-3" aria-hidden /> Recovery overlaps the next peak
          </Badge>
        )}
        {zoomable && (
          <div
            role="radiogroup"
            aria-label="Time range"
            className="ml-auto flex rounded-lg border border-line bg-tile p-0.5"
          >
            {[
              { value: false, label: 'Peak and recovery' },
              { value: true, label: 'Whole month' },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={whole === option.value}
                onClick={() => setWhole(option.value)}
                className={cn(
                  'h-6 rounded-md px-2 text-xs',
                  whole === option.value
                    ? 'bg-surface text-text shadow-sm'
                    : 'text-muted hover:text-text',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {width !== null && (
        <div className="flex flex-wrap gap-3">
          <Chart title="Entry traffic (RPS)" width={chartWidth(width)} range={range} band={band}>
            <Line
              data={traffic}
              dataKey="offered"
              name="Offered"
              stroke="var(--info)"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              data={traffic}
              dataKey="admitted"
              name="Admitted"
              stroke="var(--healthy)"
              dot={false}
              isAnimationActive={false}
              strokeDasharray="4 3"
            />
            <Line
              data={traffic}
              dataKey="shed"
              name="Shed"
              stroke="var(--critical)"
              dot={false}
              isAnimationActive={false}
            />
          </Chart>
          <Chart
            title="End-to-end latency (ms)"
            width={chartWidth(width)}
            range={range}
            band={band}
          >
            {latency.unstable.map((u) => (
              <ReferenceArea
                key={`${u.start}-${u.regime}`}
                x1={u.start}
                x2={u.end}
                fill="var(--critical)"
                fillOpacity={0.12}
                ifOverflow="hidden"
                label={{ value: 'unstable', fontSize: 10, fill: 'var(--critical)' }}
              />
            ))}
            <Line
              data={latency.points}
              dataKey="ms"
              name="Latency"
              stroke="var(--warning)"
              dot={false}
              isAnimationActive={false}
              connectNulls={false}
            />
          </Chart>
          {queues.length > 0 && (
            <Chart
              title="Queue backlog (messages)"
              width={chartWidth(width)}
              range={range}
              band={band}
            >
              {queues.map((q, i) => (
                <Line
                  key={q.nodeId}
                  data={q.points}
                  dataKey="backlog"
                  name={labelOf(q.nodeId)}
                  stroke={QUEUE_COLOURS[i % QUEUE_COLOURS.length]}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </Chart>
          )}
        </div>
      )}

      <table className="w-full text-left text-xs" aria-label="Timeline intervals">
        <thead className="text-subtle">
          <tr className="border-b border-line">
            <th className="py-1 pr-3 font-medium">Interval</th>
            <th className="py-1 pr-3 font-medium">Regime</th>
            <th className="py-1 pr-3 font-medium">Series</th>
            <th className="py-1 font-medium">Values</th>
          </tr>
        </thead>
        <tbody>
          {timeline.entry.map((i, index) => {
            if (!inRange(i)) return null;
            const e2e = result.regimes[i.regime]?.latency.e2eMs;
            return (
              <tr key={`entry-${index}`} className="border-b border-line/60">
                <td className="py-1 pr-3 font-mono text-muted">
                  {seconds(i.startSec)} – {seconds(i.endSec)}
                </td>
                <td className="py-1 pr-3 capitalize">{i.regime}</td>
                <td className="py-1 pr-3 text-muted">Entry</td>
                <td className="py-1">
                  <ExplainNumber
                    pointer={`/timeline/entry/${index}`}
                    label={`Entry traffic, ${i.regime}`}
                  >
                    {rps(i.offeredRps)} offered · {rps(i.admittedRps)} admitted · {rps(i.shedRps)}{' '}
                    shed RPS
                  </ExplainNumber>
                  {e2e !== undefined && (
                    <>
                      {' · '}
                      <ExplainNumber
                        pointer={`/regimes/${i.regime}/latency/e2eMs`}
                        label={`End-to-end latency, ${i.regime}`}
                        className={cn(e2e === 'unstable' && 'text-critical')}
                      >
                        {ms2(e2e)}
                      </ExplainNumber>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
          {Object.entries(timeline.queues).flatMap(([nodeId, segments]) =>
            segments.filter(inRange).map((s) => (
              <tr key={s.pointer} className="border-b border-line/60">
                <td className="py-1 pr-3 font-mono text-muted">
                  {seconds(s.startSec)} – {seconds(s.endSec)}
                </td>
                <td className="py-1 pr-3 capitalize">{s.regime}</td>
                <td className="py-1 pr-3 text-muted">{labelOf(nodeId)} backlog</td>
                <td className="py-1">
                  <ExplainNumber pointer={s.pointer} label={`${labelOf(nodeId)} backlog segment`}>
                    {plain(s.openingBacklog)} → {plain(s.closingBacklog)}
                  </ExplainNumber>{' '}
                  <span className="text-muted">
                    in {plain(s.inflowMps)}/s · drain {plain(s.drainMps)}/s
                  </span>
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Two charts side by side when the panel is wide enough, else one per row. */
const chartWidth = (width: number) => (width >= 760 ? Math.floor((width - 12) / 2) : width);
