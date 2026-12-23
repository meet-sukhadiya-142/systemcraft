import type { ValidResult } from '@systemcraft/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { keys } from '@/shared/api/queries';
import { formatMoney } from '@/shared/ui';
import { previewBundle, runI1 } from '@/workers/testing';
import { CostPanel } from './CostPanel';

const labels: Record<string, string> = {
  client: 'Web clients',
  gw: 'API Gateway',
  lb: 'Load balancer',
  app: 'App service',
  cache: 'Redis cache',
  db: 'PostgreSQL',
};
const labelOf = (id: string) => labels[id] ?? id;

function wrap(ui: ReactNode) {
  const client = new QueryClient();
  client.setQueryData(keys.previewBundle, previewBundle);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const rowOf = (item: string, node: string) =>
  screen
    .getAllByRole('row')
    .find((row) => row.textContent?.includes(item) && row.textContent.includes(node))!;

describe('RES-03 cost panel', () => {
  it('RES-03 S-I1: the HTTP API line shows $2,395.20, labelled "Organiser chart · apigw.tier1, apigw.tier2", linking to API Gateway pricing', () => {
    const { doc, result } = runI1();
    wrap(<CostPanel result={result} doc={doc} labelOf={labelOf} />);
    const row = rowOf('Requests', 'API Gateway');
    expect(
      within(row).getByRole('button', { name: /^Requests, API Gateway: \$2,395\.20\./ }),
    ).toHaveTextContent('$2,395.20');
    expect(row).toHaveTextContent('Organiser chart · apigw.tier1, apigw.tier2');
    expect(within(row).getByRole('link', { name: /Official price/ })).toHaveAttribute(
      'href',
      'https://aws.amazon.com/api-gateway/pricing/',
    );
    expect(row).toHaveTextContent('300 × $1.00 + 2328 × $0.90');
    expect(row).toHaveTextContent('$1.00 / 1M HTTP requests');
    expect(row).toHaveTextContent('Per request');
  });

  it('RES-03 S-I1: the public IPv4 and internet egress lines are labelled "AWS reference"', () => {
    const { doc, result } = runI1();
    wrap(<CostPanel result={result} doc={doc} labelOf={labelOf} />);
    const ipv4 = rowOf('Public IPv4 addresses', 'Load balancer');
    const egress = rowOf('Internet egress', 'Web clients');
    for (const row of [ipv4, egress]) {
      expect(row).toHaveTextContent('AWS reference');
      expect(row).not.toHaveTextContent('Organiser chart');
    }
    // Snapshot prices keep every published decimal.
    expect(ipv4).toHaveTextContent('$0.005 / IP address-hour');
  });

  it('RES-03: one row per cost line, and the rows add up exactly to the total', () => {
    const { doc, result } = runI1();
    const cost = result.cost as Extract<ValidResult['cost'], { status: 'AVAILABLE' }>;
    wrap(<CostPanel result={result} doc={doc} labelOf={labelOf} />);
    const rows = screen
      .getAllByRole('row')
      .filter((row) => row.hasAttribute('data-micro-usd'))
      .map((row) => Number(row.getAttribute('data-micro-usd')));
    expect(rows).toHaveLength(cost.lines.length);
    expect(rows.reduce((sum, micro) => sum + micro, 0)).toBe(cost.totalMicroUsd);
    expect(cost.totalMicroUsd).toBe(3_341_340_879);
    const total = screen.getByRole('row', { name: /Total per month/ });
    expect(total).toHaveTextContent(formatMoney(cost.totalMicroUsd));
    expect(total).toHaveTextContent('$3,341.34');
    expect(
      screen.getByText(
        "Lines that are not in the organisers' price chart use AWS's official published price.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Taxes, support plans, savings plans/)).toBeInTheDocument();
    expect(screen.getByText(/snapshot/)).toHaveTextContent('org-chart-2026-12-18');
  });

  it('RES-03: an unavailable cost names the missing price and hides the totals', () => {
    const { doc, result } = runI1();
    const unpriced = {
      ...result,
      cost: {
        status: 'UNAVAILABLE',
        reason: {
          code: 'E_PRICE_MISSING',
          item: 'Storage',
          nodeId: 'db',
          message: 'No price for chart.sql.storage',
        },
      },
    } as unknown as ValidResult;
    wrap(<CostPanel result={unpriced} doc={doc} labelOf={labelOf} />);
    expect(screen.getByText('Cost unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Missing price for/)).toHaveTextContent(
      'Missing price for Storage on PostgreSQL: No price for chart.sql.storage',
    );
    expect(screen.queryByText(/Total per month/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$3,341\.34/)).not.toBeInTheDocument();
  });
});
