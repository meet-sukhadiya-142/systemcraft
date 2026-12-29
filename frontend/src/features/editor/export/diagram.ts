import type { ReactFlowInstance } from '@xyflow/react';
import { toPng, toSvg } from 'html-to-image';
import { HEALTH, HEALTH_BANDS } from '@/features/results';
import { edgeColour } from '../canvas/FlowEdge';

// EDT-10 PNG and SVG: the whole graph, including nodes outside the current view, with directional
// edges, edge labels, health text, icons and a legend. Images carry no prices: a price on an image
// would lose its source link, so every element marked `data-export-omit` is left out.

const PADDING = 48;
const LEGEND_HEIGHT = 44;
/** Longest side of the image in CSS pixels before it is scaled down. */
const MAX_SIDE = 4096;

export type ImageFormat = 'png' | 'svg';

export interface DiagramFrame {
  width: number;
  height: number;
  /** CSS transform that moves the graph's bounds into the frame. */
  transform: string;
  scale: number;
  /** Where the legend sits, in the viewport's own (graph) coordinates. */
  legend: { x: number; y: number; width: number };
}

/** The frame that fits every node plus padding and the legend strip (pure; tested). */
export function frameFor(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): DiagramFrame {
  const graphWidth = Math.max(bounds.width, 320) + PADDING * 2;
  const graphHeight = bounds.height + PADDING * 2 + LEGEND_HEIGHT;
  const scale = Math.min(1, MAX_SIDE / Math.max(graphWidth, graphHeight));
  return {
    width: Math.round(graphWidth * scale),
    height: Math.round(graphHeight * scale),
    scale,
    transform: `translate(${(-bounds.x + PADDING) * scale}px, ${(-bounds.y + PADDING) * scale}px) scale(${scale})`,
    legend: {
      x: bounds.x,
      y: bounds.y + bounds.height + PADDING / 2,
      width: graphWidth - PADDING * 2,
    },
  };
}

/** A static legend (no buttons) placed under the graph, built from text nodes only. */
export function legendElement(frame: DiagramFrame, paths: { critical: boolean; miss: boolean }) {
  const legend = document.createElement('div');
  legend.setAttribute('data-export-legend', '');
  Object.assign(legend.style, {
    position: 'absolute',
    left: `${frame.legend.x}px`,
    top: `${frame.legend.y}px`,
    width: `${frame.legend.width}px`,
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 14px',
    alignItems: 'center',
    font: '11px system-ui, sans-serif',
    color: 'var(--muted)',
  });
  const item = (swatch: string, label: string, detail: string, line = false) => {
    const row = document.createElement('span');
    Object.assign(row.style, { display: 'inline-flex', alignItems: 'center', gap: '5px' });
    const mark = document.createElement('span');
    Object.assign(
      mark.style,
      line
        ? { width: '16px', height: '3px', borderRadius: '2px', background: swatch }
        : { width: '9px', height: '9px', borderRadius: '9999px', background: swatch },
    );
    const name = document.createElement('span');
    name.textContent = label;
    name.style.color = 'var(--text)';
    const note = document.createElement('span');
    note.textContent = detail;
    row.append(mark, name, note);
    legend.append(row);
  };
  for (const { health, range } of HEALTH_BANDS)
    item(HEALTH[health].color, HEALTH[health].label, range);
  // The same colours as the canvas edges, so the legend always matches them (EDT-09).
  if (paths.critical)
    item(edgeColour({ critical: true }, false), 'Critical path', 'slowest active path', true);
  if (paths.miss)
    item(edgeColour({ miss: true }, false), 'Cache-miss path', 'reads that miss the cache', true);
  return legend;
}

const keep = (node: HTMLElement) =>
  !(node instanceof HTMLElement) ||
  !(node.hasAttribute('data-export-omit') || node.classList.contains('react-flow__handle'));

/** Renders the diagram as a data URL. Throws when the canvas is empty or not on screen. */
export async function renderDiagram(
  flow: ReactFlowInstance,
  format: ImageFormat,
  paths: { critical: boolean; miss: boolean },
): Promise<string> {
  const nodes = flow.getNodes();
  if (nodes.length === 0) throw new Error('The canvas is empty.');
  const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
  if (!viewport) throw new Error('Open the design canvas to export it.');
  const frame = frameFor(flow.getNodesBounds(nodes));
  const legend = legendElement(frame, paths);
  viewport.append(legend);
  const page = getComputedStyle(document.body).backgroundColor;
  const options = {
    backgroundColor: page,
    width: frame.width,
    height: frame.height,
    style: { width: `${frame.width}px`, height: `${frame.height}px`, transform: frame.transform },
    filter: keep,
    cacheBust: false,
  };
  try {
    return format === 'png'
      ? await toPng(viewport, { ...options, pixelRatio: 2 })
      : await toSvg(viewport, options);
  } finally {
    legend.remove();
  }
}

export function downloadDataUrl(fileName: string, dataUrl: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  link.click();
}

/** `checkout-api.png` from the project name, like the JSON export's name. */
export const imageFileName = (name: string, extension: 'png' | 'svg' | 'pdf') =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'architecture'
  }.${extension}`;
