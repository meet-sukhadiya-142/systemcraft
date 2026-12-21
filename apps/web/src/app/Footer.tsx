import type { MetaResponse } from '@systemcraft/domain';

/** appEnv, build and bundle versions from `/api/meta` (CONTRACTS §5.2). */
export function Footer({
  meta,
  unavailable,
}: {
  meta: MetaResponse | undefined;
  unavailable: boolean;
}) {
  if (meta === undefined) {
    return (
      <footer className="border-t px-4 py-1 text-xs text-muted-foreground">
        {unavailable ? 'Server metadata unavailable' : 'Loading server metadata…'}
      </footer>
    );
  }
  const { versions } = meta;
  const items: [string, string][] = [
    ['engine', versions.engine],
    ['catalog', versions.catalog],
    ['pricing', versions.pricingSnapshot],
    ['assumptions', versions.assumptions],
    ['knowledge', versions.knowledge],
    ['prompts', versions.prompts],
  ];
  return (
    <footer
      aria-label="Build and versions"
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t px-4 py-1 text-xs text-muted-foreground"
    >
      <span data-testid="app-env">
        env <strong className="font-semibold text-foreground">{meta.appEnv}</strong>
      </span>
      <span>build {meta.build.sha}</span>
      {items.map(([name, value]) => (
        <span key={name}>
          {name} {value}
        </span>
      ))}
    </footer>
  );
}
