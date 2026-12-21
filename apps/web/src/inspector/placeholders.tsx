/** Node sections that fill in with the preview worker (D2) and the cost and latency panels (D3). */
export function PendingSection({ title, arrives }: { title: string; arrives: string }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1 rounded-md border border-dashed p-3">
      <h3 className="text-xs font-semibold">{title}</h3>
      <p className="text-xs text-muted-foreground">Shown once {arrives}.</p>
    </section>
  );
}
