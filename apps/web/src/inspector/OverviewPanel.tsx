import type { ReactNode } from 'react';
import type { DocMaps } from '../store/toDoc';
import { UsdAmount } from '../ui/MoneyLink';
import { PendingSection } from './placeholders';

/** A§6.5 overview (nothing selected): the workload and targets as entered, and the result sections to come. */
export function OverviewPanel({ doc }: { doc: DocMaps }) {
  const { workload, constraints } = doc;
  const rows: [string, ReactNode][] = [
    ['Requests per second', workload.rps.toLocaleString('en-US')],
    ['Read share', `${Math.round(workload.readShare * 100)}% reads`],
    ['Payload', `${workload.payloadKB} KB`],
    ['Monthly budget', <UsdAmount key="budget" usd={constraints.monthlyBudgetUsd} />],
    ['Max latency', `${constraints.maxLatencyMs} ms`],
  ];
  return (
    <div className="flex flex-col gap-4" aria-label="Overview">
      <div>
        <h3 className="text-sm font-semibold">{doc.meta.name}</h3>
        <p className="text-xs text-muted-foreground">
          {doc.nodeOrder.length} components · {doc.edgeOrder.length} connections
        </p>
      </div>
      <section aria-label="Workload and targets" className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold">Workload and targets</h3>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
          {rows.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <PendingSection title="Verdict" arrives="the preview engine lands (D2)" />
      <PendingSection title="Latency" arrives="the latency panel lands (D3)" />
      <PendingSection title="Cost" arrives="the cost panel lands (D3)" />
    </div>
  );
}
