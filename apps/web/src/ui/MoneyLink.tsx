import type { PalettePrice, PaletteSource } from '@systemcraft/domain';
import { ExternalLink } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

// The only place that formats money (AGENTS.md "Money and time"): integer micro-USD shown as dollars to cents, always
// with its sources and their official links (G7). A missing price is never shown as $0.

const MICRO = 1_000_000;

function dollars(microUsd: number): string {
  const cents = Math.round(microUsd / 10_000);
  const sign = cents < 0 ? '−' : '';
  const absolute = Math.abs(cents);
  const whole = Math.trunc(absolute / 100).toLocaleString('en-US');
  return `${sign}$${whole}.${String(absolute % 100).padStart(2, '0')}`;
}

function sourceLabel(source: PaletteSource): string {
  return source.origin === 'organiser_chart'
    ? `Organiser chart · ${source.chartId}`
    : `AWS reference · ${source.sku}`;
}

function Sources({ sources, basis }: { sources: readonly PaletteSource[]; basis?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {basis === undefined ? null : <p className="text-xs text-muted-foreground">{basis}</p>}
      <ul className="flex flex-col gap-1.5" aria-label="Price sources">
        {sources.map((source) => (
          <li key={source.priceId} className="flex flex-col">
            <span className="font-medium">{sourceLabel(source)}</span>
            <a
              href={source.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-700 underline"
            >
              Official price ({source.priceId}) <ExternalLink aria-hidden className="size-3" />
            </a>
            <span className="text-xs text-muted-foreground">retrieved {source.retrievedAt}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A monthly amount with the popover of every contributing price. */
export function MoneyLink({
  microUsd,
  sources,
  basis,
  suffix = '',
}: {
  microUsd: number;
  sources: readonly PaletteSource[];
  basis?: string;
  suffix?: string;
}) {
  const text = `${dollars(microUsd)}${suffix}`;
  return (
    <Popover>
      <PopoverTrigger
        className="text-blue-700 underline decoration-dotted underline-offset-2"
        aria-label={`${text}, show price sources`}
      >
        {text}
      </PopoverTrigger>
      <PopoverContent>
        <Sources sources={sources} {...(basis === undefined ? {} : { basis })} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The palette's starting monthly price (CONTRACTS §5.3): a priced row links its sources; a row with missing prices
 * shows "price unavailable" with the missing IDs; a usage-priced row (tier null, nothing missing) says so and links
 * its unit prices.
 */
export function PalettePriceLink({ price }: { price: PalettePrice | undefined }) {
  if (price === undefined) {
    return null;
  }
  const missing = price.missingPriceIds ?? [];
  if (missing.length > 0) {
    return (
      <span className="text-amber-800" title={price.basis}>
        price unavailable · {missing.join(', ')}
      </span>
    );
  }
  if (price.monthlyMicroUsd !== null) {
    return (
      <MoneyLink
        microUsd={price.monthlyMicroUsd}
        sources={price.sources}
        basis={price.basis}
        suffix="/mo"
      />
    );
  }
  if (price.sources.length === 0) {
    return <span title={price.basis}>usage-priced</span>;
  }
  return (
    <Popover>
      <PopoverTrigger
        className="underline decoration-dotted underline-offset-2"
        aria-label="usage-priced, show unit prices"
      >
        usage-priced
      </PopoverTrigger>
      <PopoverContent>
        <Sources sources={price.sources} basis={price.basis} />
      </PopoverContent>
    </Popover>
  );
}

/** A user-entered dollar amount (a budget, not a price): no sources to link. */
export function UsdAmount({ usd, suffix = '' }: { usd: number; suffix?: string }) {
  return (
    <span>
      {dollars(Math.round(usd * MICRO))}
      {suffix}
    </span>
  );
}
