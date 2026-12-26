import { resolveEdgeRule } from '@systemcraft/catalog';
import {
  architectureDocSchema,
  edgeId,
  toPointer,
  type ArchitectureDoc,
  type CatalogBundle,
  type EdgeSpec,
  type InputOrigins,
  type Issue,
  type NodeSpec,
} from '@systemcraft/domain';

// AIA-02: the Appendix B graph DSL, one statement per line when printed.
//   N id family.variant key=value…        E a->b sync|async r|w|rw key=value…
//   W rps=… read=… payloadKB=… peak=10x/900s/8 batch=200M/14400s/30 …        C budget=… latencyMs=…
// `|` separates statements and `#` starts a comment, both outside quotes. A value is a number, `on`, `off`, a bare
// word or JSON. Node keys `tier`, `label`, `policies` and `standsFor` are node fields; every other key is a setting, and
// `config={…}` holds settings whose key cannot be written bare. IDs of edges are never written.

export type DslBase = Pick<ArchitectureDoc, 'id' | 'name' | 'settings'>;
export type DslParse =
  { ok: true; doc: ArchitectureDoc; inputOrigins: InputOrigins } | { ok: false; issues: Issue[] };

const BARE_WORD = /^[A-Za-z][\w.-]*$/;
const KEY = /^[A-Za-z]\w*$/;
const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;
const NODE_FIELDS = new Set(['tier', 'label', 'policies', 'config', 'standsFor']);
const CARRIES = { r: 'reads', w: 'writes', rw: 'both', auto: 'auto' } as const;
const EDGE_FIELDS = [
  'weight',
  'callsPerRequest',
  'batchUnit',
  'payloadKB',
  'itemsPerFile',
  'hopLatencyMs',
  'retry',
  'routing',
] as const;

// ── Printer ────────────────────────────────────────────────────────────────────────────────────

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const value = (raw: unknown): string => {
  if (raw === true) return 'on';
  if (raw === false) return 'off';
  if (typeof raw === 'string' && BARE_WORD.test(raw) && raw !== 'on' && raw !== 'off') return raw;
  return JSON.stringify(raw);
};

const pair = (key: string, raw: unknown): string[] =>
  raw === undefined ? [] : [`${key}=${value(raw)}`];

function printNode(node: NodeSpec): string {
  const entries = Object.entries(node.config).filter(([, v]) => v !== undefined);
  const bare = ([key]: [string, unknown]) => KEY.test(key) && !NODE_FIELDS.has(key);
  const rest = entries.filter((entry) => !bare(entry));
  return [
    `N ${node.id} ${node.variant}`,
    ...pair('tier', node.tier),
    ...pair('standsFor', node.standsFor),
    ...entries
      .filter(bare)
      .sort(([a], [b]) => compare(a, b))
      .flatMap(([k, v]) => pair(k, v)),
    ...(rest.length > 0 ? pair('config', Object.fromEntries(rest)) : []),
    ...pair('policies', node.policies),
    `label=${JSON.stringify(node.label)}`,
  ].join(' ');
}

/** `w→r`, `w→rw` or `r→w,w→w`: only a map of ones whose source classes are exactly the classes carried. */
function arrows(edge: EdgeSpec): string | null {
  const map = edge.classMap;
  if (!map) return null;
  const sources = (['read', 'write'] as const).filter((c) => map[c] !== undefined);
  const carried = { reads: 'read', writes: 'write', both: 'read,write', auto: '' }[edge.carries];
  if (sources.join(',') !== carried) return null;
  const parts: string[] = [];
  for (const source of sources) {
    const targets = map[source] ?? {};
    const to = (['read', 'write'] as const).filter((c) => targets[c] !== undefined);
    if (to.length === 0 || to.some((c) => targets[c] !== 1)) return null;
    parts.push(`${source[0]}→${to.map((c) => c[0]).join('')}`);
  }
  return parts.join(',');
}

function printEdge(edge: EdgeSpec): string {
  const short = arrows(edge);
  const { read, write } = edge.share ?? {};
  // One number stands for every class the edge carries.
  const shared =
    (edge.carries === 'reads' && write === undefined && read !== undefined) ||
    (edge.carries === 'both' && read !== undefined && read === write)
      ? read
      : edge.carries === 'writes' && read === undefined
        ? write
        : undefined;
  const flow = { reads: 'r', writes: 'w', both: 'rw', auto: 'auto' }[edge.carries];
  return [
    `E ${edge.source}->${edge.target} ${edge.mode} ${short ?? flow}`,
    ...pair('share', shared ?? edge.share),
    ...EDGE_FIELDS.flatMap((key) => pair(key, edge[key])),
    ...(short === null ? pair('classMap', edge.classMap) : []),
  ].join(' ');
}

function printWorkload({ workload: w, constraints: c }: ArchitectureDoc): string[] {
  const { peak, batch, tenants } = w;
  return [
    [
      `W rps=${w.rps} read=${w.readShare} payloadKB=${w.payloadKB}`,
      ...(peak ? [`peak=${peak.multiplier}x/${peak.durationSec}s/${peak.perMonth}`] : []),
      ...pair('asyncTargetSec', w.asyncTargetSec),
      ...pair('allowShedding', w.allowShedding),
      ...(batch ? [`batch=${batch.records}/${batch.windowSec}s/${batch.runsPerMonth}`] : []),
      ...pair('recordsPerFile', batch?.recordsPerFile),
      ...(tenants ? [`tenants=${tenants.count}/${tenants.topTenantShare}`] : []),
    ].join(' '),
    [
      `C budget=${c.monthlyBudgetUsd} latencyMs=${c.maxLatencyMs}`,
      ...(c.feasibilityMode === 'no_critical' ? [] : [`feasibility=${c.feasibilityMode}`]),
    ].join(' '),
  ];
}

/**
 * The same graph always prints the same text: nodes by ID, edges by their ends, parallel edges in the order their
 * IDs were given. The document's ID, name, settings, groups and layout are not part of the DSL.
 */
export function printDsl(doc: ArchitectureDoc): string {
  return [
    ...[...doc.nodes].sort((a, b) => compare(a.id, b.id)).map(printNode),
    ...[...doc.edges]
      .sort(
        (a, b) =>
          compare(a.source, b.source) ||
          compare(a.target, b.target) ||
          a.id.length - b.id.length ||
          compare(a.id, b.id),
      )
      .map(printEdge),
    ...printWorkload(doc),
  ].join('\n');
}

// ── Parser ─────────────────────────────────────────────────────────────────────────────────────

class DslError extends Error {
  constructor(
    message: string,
    readonly code: 'E_VALIDATION' | 'E_UNKNOWN_VARIANT' | 'E_DANGLING_EDGE' | 'E_EDGE_PAIR',
  ) {
    super(message);
  }
}
const bad = (message: string) => new DslError(message, 'E_VALIDATION');

/** Statements of one line as tokens; quotes and brackets keep spaces, `|` and `#` inside one token. */
function statements(line: string): string[][] {
  const out: string[][] = [[]];
  let token = '';
  let quoted = false;
  let depth = 0;
  const flush = () => {
    if (token) out.at(-1)?.push(token);
    token = '';
  };
  for (let i = 0; i < line.length; i += 1) {
    const char = line.charAt(i);
    if (quoted) {
      token += char;
      if (char === '\\') {
        i += 1;
        token += line.charAt(i);
      } else if (char === '"') quoted = false;
      continue;
    }
    if (depth === 0 && char === '#') break;
    if (depth === 0 && char === '|') {
      flush();
      out.push([]);
      continue;
    }
    if (depth === 0 && /\s/.test(char)) {
      flush();
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') depth -= 1;
    token += char;
  }
  if (quoted || depth !== 0) throw bad('A quote or bracket is not closed');
  flush();
  return out.filter((tokens) => tokens.length > 0);
}

function readValue(raw: string): unknown {
  if (raw === 'on') return true;
  if (raw === 'off') return false;
  if (NUMBER.test(raw)) return Number(raw);
  if (BARE_WORD.test(raw)) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed;
  } catch {
    throw bad(`Cannot read the value ${raw}`);
  }
}

function pairs(tokens: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const token of tokens) {
    const at = token.indexOf('=');
    const key = token.slice(0, Math.max(at, 0));
    if (!KEY.test(key) || at === token.length - 1) throw bad(`Expected key=value, got ${token}`);
    if (out.has(key)) throw bad(`${key} is given twice`);
    out.set(key, token.slice(at + 1));
  }
  return out;
}

const SCALE = { k: 1e3, M: 1e6, B: 1e9 } as const;

/** `10x`, `900s`, `200M`, `0.15`. */
function amount(raw: string | undefined): number {
  const match = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)([xskMB]?)$/i.exec(raw ?? '');
  if (!match) throw bad(`Expected a number, got ${raw ?? 'nothing'}`);
  const unit = match[2];
  return Number(match[1]) * (unit === 'k' || unit === 'M' || unit === 'B' ? SCALE[unit] : 1);
}

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw);

function parseNode(tokens: readonly string[], catalog: Pick<CatalogBundle, 'variants'>) {
  const [, id, variantId, ...rest] = tokens;
  const variant = catalog.variants.find((v) => v.id === variantId);
  if (!variant) throw new DslError(`Unknown component ${variantId ?? ''}`, 'E_UNKNOWN_VARIANT');
  const fields = pairs(rest);
  const field = (key: string) => {
    const raw = fields.get(key);
    return raw === undefined ? {} : { [key]: readValue(raw) };
  };
  const { config } = field('config');
  if (config !== undefined && !isRecord(config)) throw bad('config must be an object');
  const settings = [...fields].filter(([key]) => !NODE_FIELDS.has(key));
  return {
    id,
    type: variant.family,
    variant: variant.id,
    label: variant.label,
    ...field('label'),
    ...field('tier'),
    ...field('standsFor'),
    config: { ...config, ...Object.fromEntries(settings.map(([k, v]) => [k, readValue(v)])) },
    ...field('policies'),
  };
}

/** `r`, `r(miss)`, `w`, `rw`, `auto`, or class arrows such as `w→r` and `r→w,w→w` (`->` is accepted too). */
function parseFlow(raw: string | undefined): Pick<EdgeSpec, 'carries' | 'classMap'> {
  const flow = (raw ?? '').replace(/\(miss\)$/, '');
  if (flow === 'r' || flow === 'w' || flow === 'rw' || flow === 'auto') {
    return { carries: CARRIES[flow] };
  }
  const classMap: NonNullable<EdgeSpec['classMap']> = {};
  for (const part of flow.split(',')) {
    const match = /^([rw])(?:→|->)(r|w|rw)$/.exec(part);
    if (!match) throw bad(`Expected r, w, rw, auto or a class map, got ${raw ?? 'nothing'}`);
    classMap[match[1] === 'r' ? 'read' : 'write'] = {
      ...(match[2]?.includes('r') ? { read: 1 } : {}),
      ...(match[2]?.includes('w') ? { write: 1 } : {}),
    };
  }
  const carries = classMap.read ? (classMap.write ? 'both' : 'reads') : 'writes';
  return { carries, classMap };
}

function parseEdge(
  tokens: readonly string[],
  nodes: ReadonlyMap<string, string>,
  catalog: Pick<CatalogBundle, 'variants' | 'edgeRules'>,
  taken: Set<string>,
) {
  const [, ends = '', mode, flow, ...rest] = tokens;
  const match = /^([\w-]+?)->([\w-]+)$/.exec(ends);
  const [source, target] = [match?.[1], match?.[2]];
  if (!source || !target) throw bad(`Expected a->b, got ${ends}`);
  if (mode !== 'sync' && mode !== 'async') throw bad(`Expected sync or async, got ${mode ?? ''}`);
  const endpoint = (id: string) => {
    const variant = catalog.variants.find((v) => v.id === nodes.get(id));
    if (!variant) throw new DslError(`No component is named ${id}`, 'E_DANGLING_EDGE');
    return variant;
  };
  const [from, to] = [endpoint(source), endpoint(target)];
  const rule = resolveEdgeRule(catalog.edgeRules, from, to, mode);
  if (!rule.ok) {
    const allowed = rule.allowedModes.length > 0 ? ` (only ${rule.allowedModes.join(', ')})` : '';
    throw new DslError(`${from.id} cannot connect to ${to.id} as ${mode}${allowed}`, rule.code);
  }
  const { carries, classMap } = parseFlow(flow);
  const fields = pairs(rest);
  const settings = Object.fromEntries([...fields].map(([key, raw]) => [key, readValue(raw)]));
  const { share } = settings;
  const id = edgeId(source, target, taken);
  taken.add(id);
  return {
    id,
    source,
    target,
    mode,
    carries,
    ...(classMap ? { classMap } : {}),
    ...settings,
    ...(typeof share === 'number'
      ? {
          share: {
            ...(carries === 'writes' ? {} : { read: share }),
            ...(carries === 'reads' ? {} : { write: share }),
          },
        }
      : {}),
  };
}

/** Removes `(assumed)` from each value and records its origin under the field's pointer. */
function takeOrigins(
  fields: Map<string, string>,
  pointers: Readonly<Record<string, readonly string[]>>,
  origins: InputOrigins,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, raw] of fields) {
    const pointer = pointers[key];
    if (!pointer) throw bad(`Unknown field ${key}`);
    if (raw.endsWith('(assumed)')) origins[toPointer(pointer)] = 'assumed';
    out.set(key, raw.replace(/\(assumed\)$/, ''));
  }
  return out;
}

const WORKLOAD_FIELDS = {
  rps: ['workload', 'rps'],
  read: ['workload', 'readShare'],
  payloadKB: ['workload', 'payloadKB'],
  peak: ['workload', 'peak'],
  asyncTargetSec: ['workload', 'asyncTargetSec'],
  allowShedding: ['workload', 'allowShedding'],
  batch: ['workload', 'batch'],
  recordsPerFile: ['workload', 'batch', 'recordsPerFile'],
  tenants: ['workload', 'tenants'],
};
const CONSTRAINT_FIELDS = {
  budget: ['constraints', 'monthlyBudgetUsd'],
  latencyMs: ['constraints', 'maxLatencyMs'],
  feasibility: ['constraints', 'feasibilityMode'],
};

function parseWorkload(tokens: readonly string[], origins: InputOrigins) {
  const f = takeOrigins(pairs(tokens.slice(1)), WORKLOAD_FIELDS, origins);
  const parts = (key: string, count: number): number[] | null => {
    const raw = f.get(key);
    if (raw === undefined) return null;
    const values = raw.split('/');
    if (values.length !== count) throw bad(`${key} needs ${count} values separated by "/"`);
    return values.map(amount);
  };
  const [peak, batch, tenants] = [parts('peak', 3), parts('batch', 3), parts('tenants', 2)];
  const [perFile, target, shed] = ['recordsPerFile', 'asyncTargetSec', 'allowShedding'].map((k) =>
    f.get(k),
  );
  if (perFile !== undefined && !batch) throw bad('recordsPerFile needs a batch');
  return {
    rps: amount(f.get('rps')),
    readShare: amount(f.get('read')),
    payloadKB: amount(f.get('payloadKB')),
    ...(peak ? { peak: { multiplier: peak[0], durationSec: peak[1], perMonth: peak[2] } } : {}),
    ...(target === undefined ? {} : { asyncTargetSec: amount(target) }),
    ...(shed === undefined ? {} : { allowShedding: readValue(shed) }),
    ...(batch
      ? {
          batch: {
            records: batch[0],
            windowSec: batch[1],
            runsPerMonth: batch[2],
            ...(perFile === undefined ? {} : { recordsPerFile: amount(perFile) }),
          },
        }
      : {}),
    ...(tenants ? { tenants: { count: tenants[0], topTenantShare: tenants[1] } } : {}),
  };
}

function parseConstraints(tokens: readonly string[], origins: InputOrigins) {
  const f = takeOrigins(pairs(tokens.slice(1)), CONSTRAINT_FIELDS, origins);
  return {
    monthlyBudgetUsd: amount(f.get('budget')),
    maxLatencyMs: amount(f.get('latencyMs')),
    feasibilityMode: f.get('feasibility') ?? 'no_critical',
  };
}

/**
 * Parses the DSL onto `base` (the parts the DSL does not carry), with an empty layout. Every edge is checked with
 * the catalog's edge rules; problems come back as issues whose `field` is the DSL line. V1–V11 stay the engine's.
 */
export function parseDsl(
  text: string,
  base: DslBase,
  catalog: Pick<CatalogBundle, 'variants' | 'edgeRules'>,
): DslParse {
  const issues: Issue[] = [];
  const at = (line: number, run: () => void) => {
    try {
      run();
    } catch (error) {
      if (!(error instanceof DslError)) throw error;
      issues.push({
        code: error.code,
        severity: 'error',
        message: `Line ${line}: ${error.message}`,
        field: `line ${line}`,
      });
    }
  };

  const found: { line: number; tokens: string[] }[] = [];
  text.split(/\r?\n/).forEach((source, index) => {
    at(index + 1, () => {
      for (const tokens of statements(source)) found.push({ line: index + 1, tokens });
    });
  });

  const inputOrigins: InputOrigins = {};
  const nodes: ReturnType<typeof parseNode>[] = [];
  const edges: ReturnType<typeof parseEdge>[] = [];
  const variants = new Map<string, string>();
  const nodeLine: number[] = [];
  const edgeLine: number[] = [];
  let workload: unknown;
  let constraints: unknown;
  for (const { line, tokens } of found) {
    at(line, () => {
      if (tokens[0] === 'N') {
        const node = parseNode(tokens, catalog);
        nodes.push(node);
        nodeLine.push(line);
        variants.set(node.id ?? '', node.variant);
      } else if (tokens[0] === 'W' || tokens[0] === 'C') {
        if ((tokens[0] === 'W' ? workload : constraints) !== undefined) {
          throw bad(`${tokens[0]} is given twice`);
        }
        if (tokens[0] === 'W') workload = parseWorkload(tokens, inputOrigins);
        else constraints = parseConstraints(tokens, inputOrigins);
      } else if (tokens[0] !== 'E') throw bad(`Unknown statement ${tokens[0] ?? ''}`);
    });
  }
  const taken = new Set<string>();
  for (const { line, tokens } of found) {
    if (tokens[0] !== 'E') continue;
    at(line, () => {
      edges.push(parseEdge(tokens, variants, catalog, taken));
      edgeLine.push(line);
    });
  }
  if (issues.length > 0) return { ok: false, issues };

  const parsed = architectureDocSchema.safeParse({
    schemaVersion: '1.0',
    ...base,
    nodes,
    edges,
    workload,
    constraints,
    layout: {},
  });
  if (parsed.success) return { ok: true, doc: parsed.data, inputOrigins };
  return {
    ok: false,
    issues: parsed.error.issues.map((issue): Issue => {
      const [list, index] = issue.path;
      const lines = list === 'nodes' ? nodeLine : list === 'edges' ? edgeLine : [];
      const line = typeof index === 'number' ? lines[index] : undefined;
      const field = line === undefined ? toPointer(issue.path) : `line ${line}`;
      return {
        code: 'E_VALIDATION',
        severity: 'error',
        message: `${line === undefined ? field : `Line ${line}`}: ${issue.message}`,
        field,
      };
    }),
  };
}
