import { ExternalLink } from 'lucide-react';
import { usd, usdBrief, usdCompact, usdShort } from '@/shared/format';
import { cn } from './cn';

// RES-NFR-07: the one place money is formatted. Amounts are integer micro-USD end to end.

export type MoneyFormat = 'exact' | 'short' | 'compact' | 'brief';

export function formatMoney(microUsd: number, format: MoneyFormat = 'exact'): string {
  if (format === 'short') return usdShort(microUsd);
  if (format === 'compact') return usdCompact(microUsd);
  if (format === 'brief') return usdBrief(microUsd);
  return usd(microUsd);
}

/** A snapshot unit price (`"0.005"`) in dollars, keeping every published decimal; never rounded. */
export function formatUnitPrice(unitPriceUsd: string, unit?: string): string {
  const [whole = '0', fraction] = unitPriceUsd.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${grouped}${fraction === undefined ? '' : `.${fraction}`}${unit ? ` / ${unit}` : ''}`;
}

interface MoneyLinkProps {
  microUsd: number;
  format?: MoneyFormat;
  /** Shown after the amount, for example `/mo`. */
  suffix?: string;
  /** What the amount is, for screen readers. */
  label?: string;
  /** Opens the derivation behind the amount (RES-04). */
  onExplain?: () => void;
  /** The official price page, when the amount is a published price. */
  href?: string;
  className?: string;
}

/** An amount of money that links to where it comes from: its derivation or its official price page. */
export function MoneyLink({
  microUsd,
  format = 'exact',
  suffix,
  label,
  onExplain,
  href,
  className,
}: MoneyLinkProps) {
  const text = formatMoney(microUsd, format);
  const exact = formatMoney(microUsd);
  const spoken = `${label ? `${label}: ` : ''}${exact}${suffix === '/mo' ? ' per month' : (suffix ?? '')}`;
  const body = (
    <>
      {text}
      {suffix && <span className="text-subtle">{suffix}</span>}
    </>
  );
  const base = cn('font-mono tabular-nums', className);
  if (onExplain) {
    return (
      <button
        type="button"
        onClick={onExplain}
        aria-label={`${spoken}. Explain this number`}
        title={`${exact} · Explain this number`}
        className={cn(
          base,
          'rounded-sm underline decoration-line-strong decoration-dotted underline-offset-2 outline-none hover:decoration-accent focus-visible:ring-2 focus-visible:ring-accent',
        )}
      >
        {body}
      </button>
    );
  }
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={`${spoken}. Official price page`}
        title={exact}
        className={cn(base, 'inline-flex items-center gap-1 text-info hover:underline')}
      >
        {body}
        <ExternalLink className="size-3" aria-hidden />
      </a>
    );
  }
  return (
    <span className={base} title={exact} aria-label={label ? spoken : undefined}>
      {body}
    </span>
  );
}
