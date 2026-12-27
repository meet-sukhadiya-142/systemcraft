import type { ArchitectureDoc } from '@systemcraft/domain';
import { cn } from '@/shared/ui';

const WIDTH = 176;
const HEIGHT = 64;
const PAD = 16;

/** Where each component is drawn; one without a place of its own goes below the others. */
function placesOf(doc: ArchitectureDoc) {
  const known = doc.nodes.flatMap((n) => {
    const at = doc.layout[n.id];
    return at ? [at] : [];
  });
  const bottom = Math.max(0, ...known.map((p) => p.y + HEIGHT * 2));
  let extra = 0;
  return new Map(
    doc.nodes.map((n) => {
      const at = doc.layout[n.id] ?? { x: (WIDTH + PAD) * extra++, y: bottom };
      return [n.id, { x: at.x, y: at.y }] as const;
    }),
  );
}

/** A small read-only picture of a design with the changed components marked, also in words beside it. */
export function DesignSketch({
  doc,
  title,
  changed,
}: {
  doc: ArchitectureDoc;
  title: string;
  changed: ReadonlySet<string>;
}) {
  const places = placesOf(doc);
  const xs = [...places.values()].map((p) => p.x);
  const ys = [...places.values()].map((p) => p.y);
  const [left, top] = [Math.min(0, ...xs) - PAD, Math.min(0, ...ys) - PAD];
  const box = [
    left,
    top,
    Math.max(...xs, 0) + WIDTH + PAD - left,
    Math.max(...ys, 0) + HEIGHT + PAD - top,
  ];
  return (
    <figure className="min-w-0 space-y-1">
      <figcaption className="text-xs font-medium text-muted">{title}</figcaption>
      <svg
        viewBox={box.join(' ')}
        role="img"
        aria-label={`${title}: ${doc.nodes.length} components, ${changed.size} changed`}
        className="h-40 w-full rounded-lg border border-line bg-page"
      >
        {doc.edges.map((e) => {
          const [a, b] = [places.get(e.source), places.get(e.target)];
          return a && b ? (
            <line
              key={e.id}
              x1={a.x + WIDTH / 2}
              y1={a.y + HEIGHT / 2}
              x2={b.x + WIDTH / 2}
              y2={b.y + HEIGHT / 2}
              className="stroke-line-strong"
              strokeWidth={2}
              strokeDasharray={e.mode === 'async' ? '6 5' : undefined}
            />
          ) : null;
        })}
        {doc.nodes.map((n) => {
          const at = places.get(n.id)!;
          const marked = changed.has(n.id);
          return (
            <g key={n.id}>
              <rect
                x={at.x}
                y={at.y}
                width={WIDTH}
                height={HEIGHT}
                rx={10}
                strokeWidth={marked ? 4 : 1.5}
                className={cn('fill-surface', marked ? 'stroke-accent' : 'stroke-line-strong')}
              />
              <text
                x={at.x + WIDTH / 2}
                y={at.y + HEIGHT / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={24}
                className="fill-text"
              >
                {n.label.length > 14 ? `${n.label.slice(0, 13)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
