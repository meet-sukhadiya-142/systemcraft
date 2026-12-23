import {
  type ArchitectureDoc,
  type CapacityEntry,
  type CatalogBundle,
  type CostLine,
  type Derivation,
  fromPointer,
  type LatencyEntry,
  type ValidResult,
} from '@systemcraft/domain';

// Reading a stored result for the run inspector (RES-04): where a JSON Pointer points, which inputs are
// themselves explained, and which catalog and price entries stand behind a component. Nothing here
// recomputes an engine value.

export interface PointerContext {
  regime: string | null;
  nodeId: string | null;
  edgeId: string | null;
  /** The cost line a `/cost/lines/<i>/…` pointer names. */
  lineIndex: number | null;
}

const tokensOf = (pointer: string): string[] => {
  try {
    return fromPointer(pointer);
  } catch {
    return [];
  }
};

export function pointerContext(
  result: ValidResult,
  pointer: string,
  derivation: Derivation | null,
): PointerContext {
  const t = tokensOf(pointer);
  const context: PointerContext = { regime: null, nodeId: null, edgeId: null, lineIndex: null };
  if (t[0] === 'regimes') {
    context.regime = t[1] ?? null;
    if (t[2] === 'nodes' || t[2] === 'queues') context.nodeId = t[3] ?? null;
    if (t[2] === 'edges') context.edgeId = t[3] ?? null;
    if (t[2] === 'latency' && t[3] === 'asyncCompletionSec') context.nodeId = t[4] ?? null;
  } else if (t[0] === 'cost' && t[1] === 'lines') {
    const index = Number(t[2]);
    if (result.cost.status === 'AVAILABLE' && Number.isInteger(index)) {
      context.lineIndex = index;
      context.nodeId = result.cost.lines[index]?.nodeId ?? null;
    }
  } else if (t[0] === 'timeline' && t[1] === 'queues') {
    context.nodeId = t[2] ?? null;
  } else if (t[0] === 'ceilings') {
    const named = derivation?.inputs['nodeId'];
    context.nodeId = typeof named === 'string' ? named : (result.ceilings.breaksAtNodeId ?? null);
  }
  return context;
}

/** The value a pointer names in the stored result, or undefined when it names nothing. */
export function valueAt(root: unknown, pointer: string): unknown {
  let current: unknown = root;
  for (const token of tokensOf(pointer)) {
    if (current === null || typeof current !== 'object') return undefined;
    if (!Object.hasOwn(current, token)) return undefined;
    current = (current as Record<string, unknown>)[token];
  }
  return current;
}

/**
 * Inputs that have their own derivation: a string input that is a derivation pointer, or a number with
 * the same name and the very same value as another derivation of the same component and regime.
 */
export function linkedInputs(
  result: ValidResult,
  pointer: string,
  derivation: Derivation,
): Record<string, string> {
  const links: Record<string, string> = {};
  const t = tokensOf(pointer);
  const scope = t[0] === 'regimes' && t[2] === 'nodes' ? `/regimes/${t[1]}/nodes/${t[3]}/` : null;
  const siblings = scope
    ? Object.entries(result.derivations).filter(([key]) => key.startsWith(scope) && key !== pointer)
    : [];
  for (const [name, value] of Object.entries(derivation.inputs)) {
    if (typeof value === 'string') {
      if (value !== pointer && Object.hasOwn(result.derivations, value)) links[name] = value;
      continue;
    }
    const same = siblings.filter(
      ([key, other]) => key.slice(key.lastIndexOf('/') + 1) === name && other.value === value,
    );
    if (same.length === 1) links[name] = same[0]![0];
  }
  return links;
}

export interface CatalogEntries {
  variant: string;
  tier: string | null;
  capacity: CapacityEntry[];
  latency: LatencyEntry[];
}

/** The capacity and latency registry entries for a component's variant and tier. */
export function catalogEntries(
  catalog: CatalogBundle,
  doc: ArchitectureDoc | undefined,
  nodeId: string | null,
): CatalogEntries | null {
  const node = nodeId ? doc?.nodes.find((n) => n.id === nodeId) : undefined;
  if (!node) return null;
  const tier =
    node.tier ?? catalog.variants.find((v) => v.id === node.variant)?.defaultTier ?? null;
  const matches = (e: { variant: string; tier?: string }) =>
    e.variant === node.variant && (e.tier === undefined || e.tier === tier);
  return {
    variant: node.variant,
    tier,
    capacity: catalog.capacity.filter(matches),
    latency: catalog.latency.filter(matches),
  };
}

/**
 * The cost lines a number rests on: the named line, every line for a total (`/cost/…`, the budget
 * check), else every line of the component.
 */
export function costLinesFor(
  result: ValidResult,
  pointer: string,
  context: PointerContext,
): { line: CostLine; index: number }[] {
  if (result.cost.status !== 'AVAILABLE') return [];
  const lines = result.cost.lines.map((line, index) => ({ line, index }));
  if (context.lineIndex !== null) return lines.filter((l) => l.index === context.lineIndex);
  if (pointer.startsWith('/cost/') || pointer === '/verdict/budget') return lines;
  return context.nodeId ? lines.filter((l) => l.line.nodeId === context.nodeId) : [];
}
