import {
  type ArchitectureDoc,
  architectureDocSchema,
  type CatalogBundle,
  type ClassMapPreset,
  type Constraints,
  edgeId,
  isOutside,
  type EdgeSpec,
  type G0Report,
  type InputOrigins,
  isAurora,
  type Issue,
  type KnowledgeContext,
  type NodeSpec,
  type PatternInput,
  type PresetNumber,
  sanitiseLabel,
  toPointer,
  type TopologyProposal,
  type TrafficUse,
  type VariantDef,
  type Workload,
} from '@systemcraft/domain';
import { ITEMS_PER_FILE } from '@systemcraft/knowledge';
import { joinedClients } from './clients.js';
import type { Figures } from './figures.js';
import { type Fragment, fragmentOf, matchEdge, matchNode } from './match.js';
import {
  limitSettings,
  paletteIdOf,
  paletteOf,
  type PaletteVariant,
  withScheduleShares,
} from './palette.js';

// AIA-03 (§2.7): the model names components, connections and patterns. Every number in the document is a catalog
// default, a reviewed pattern preset or a value G0 resolved.

export type RequiredInput = { name: PatternInput; subject?: string };

export interface MapContext {
  /** The parts of the document the model does not choose. */
  base: Pick<ArchitectureDoc, 'id' | 'name' | 'settings'>;
  workload: Workload;
  constraints: Constraints;
  inputOrigins: InputOrigins;
  resolved: G0Report['resolved'];
  /** Figures that belong to single components; `withFigures` places them. */
  figures?: Figures;
  /** Confirmed capabilities, which name whose provider limit a value is. */
  capabilities: readonly string[];
  catalog: Pick<CatalogBundle, 'variants'>;
  /** What this call retrieved: only its patterns and facts may be cited. */
  retrieved: Pick<KnowledgeContext, 'patterns' | 'facts'> &
    Partial<Pick<KnowledgeContext, 'rules'>>;
}

export type MapResult =
  | {
      status: 'ok';
      doc: ArchitectureDoc;
      inputOrigins: InputOrigins;
      /** What the model says a connection is for, by the connection's ID. */
      uses: Record<string, TrafficUse>;
      /** What each connection is for, in the model's words. */
      purposes: Record<string, string>;
    }
  /** Typed inputs nobody gave. G0 asks for them (`G0Context.requiredInputs`); they are never repaired or guessed. */
  | { status: 'missing_inputs'; requiredInputs: RequiredInput[] }
  /** G1 errors, for a repair. */
  | { status: 'invalid'; issues: Issue[] };

const CLASS_MAPS: Record<ClassMapPreset, NonNullable<EdgeSpec['classMap']>> = {
  w_to_r: { write: { read: 1 } },
  w_to_rw: { write: { read: 1, write: 1 } },
  rw_to_w: { read: { write: 1 }, write: { write: 1 } },
};

/** Whose limit a provider's rate is: the first of these the requirement confirms, else the first. */
const PROVIDER_OF: Readonly<Record<string, readonly [string, ...string[]]>> = {
  'external.payment': ['payments.checkout', 'billing.subscriptions'],
  'external.api': ['integration.third_party', 'integration.webhooks'],
  'email.ses': ['notifications.email'],
};

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw);

export const settingsOf = (variant: VariantDef): Record<string, unknown> => {
  const { properties } = variant.configSchema;
  return isRecord(properties) ? properties : {};
};
export const requires = (variant: VariantDef, setting: string): boolean => {
  const { required } = variant.configSchema;
  return Array.isArray(required) && required.includes(setting);
};

/** The values a model may give a setting, or null when it may not set it: numbers are code's. */
export function allowedValues(
  variant: VariantDef,
  setting: string,
): (string | boolean)[] | 'name' | null {
  const property = settingsOf(variant)[setting];
  if (!isRecord(property)) return null;
  if (property['type'] === 'boolean') return [true, false];
  if (property['type'] !== 'string') return null;
  const options = property['enum'];
  return Array.isArray(options) ? options.map(String) : 'name';
}
const SETTING_NAME = /^[A-Za-z][\w-]{0,39}$/;

/** Whose limit a design for these capabilities will need: known from the requirement, before a design is paid for. */
export function neededLimits(
  capabilities: readonly { id: string; level: 'must' | 'should' }[],
  /** The text names an outside service that is not about payments. */
  othersNamed: boolean,
): RequiredInput[] {
  const pays = capabilities.some((c) => PROVIDER_OF['external.payment']!.includes(c.id));
  const ids = capabilities.map((c) => c.id);
  return (['external.payment', 'external.api'] as const).flatMap((variantId) => {
    const needs = PROVIDER_OF[variantId]!.some((id) =>
      capabilities.some((c) => c.id === id && c.level === 'must'),
    );
    // Beside payments, the third party of the requirement may be the payment provider itself: better to ask later than
    // about a limit that no part of the design has.
    if (variantId === 'external.api' && pays && !othersNamed) return [];
    const subject = subjectOf(variantId, ids);
    return needs && subject !== undefined ? [{ name: 'rateLimitRps' as const, subject }] : [];
  });
}

export const subjectOf = (
  variantId: string,
  capabilities: readonly string[],
): string | undefined => {
  const subjects = PROVIDER_OF[variantId];
  return subjects?.find((s) => capabilities.includes(s)) ?? subjects?.[0];
};

/** Puts the limits G0 resolved on a reference system's own providers, with their origin. */
export const providerLimits = (
  nodes: readonly NodeSpec[],
  ctx: Pick<MapContext, 'capabilities' | 'resolved'>,
  inputOrigins: InputOrigins,
): NodeSpec[] =>
  nodes.map((node, index) => {
    const limit = limitOf(node, ctx);
    if (!limit) return node;
    const settings = limitSettings(limit.value);
    for (const key of Object.keys(settings))
      inputOrigins[toPointer(['nodes', index, 'config', key])] = limit.origin;
    return { ...node, config: { ...node.config, ...settings } };
  });

/** The limit somebody gave for a system outside ours. */
export const limitOf = (
  node: NodeSpec,
  { capabilities, resolved }: Pick<MapContext, 'capabilities' | 'resolved'>,
) =>
  isOutside(node)
    ? resolved.find(
        (r) =>
          r.name === 'rateLimitRps' && r.subject === subjectOf(paletteIdOf(node), capabilities),
      )
    : undefined;

/** What each call to a system outside ours sends, when the requirement says so. */
const callSizeOf = (
  variantId: string,
  { capabilities, resolved }: Pick<MapContext, 'capabilities' | 'resolved'>,
) => {
  const sizes = resolved.filter((r) => r.name === 'callPayloadKB');
  const subject = subjectOf(variantId, capabilities);
  return sizes.find((r) => r.subject === subject) ?? sizes.find((r) => r.subject === undefined);
};

/** A slug no other node has. Runs of `_` go, because `a__b` is how an edge ID is written. */
function slugFor(raw: string, taken: ReadonlySet<string>): string {
  const cleaned = raw
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/^[^a-z]+|[-_]+$/g, '');
  const slug = cleaned.slice(0, 32) || 'node';
  let id = slug;
  for (let n = 2; taken.has(id); n += 1) id = `${slug}-${n}`;
  return id;
}

export function mapProposal(drawn: TopologyProposal, ctx: MapContext): MapResult {
  const { readShare } = ctx.workload;
  const proposal = joinedClients(drawn, { read: readShare > 0, write: readShare < 1 });
  const issues: Issue[] = [];
  const bad = (path: (string | number)[], message: string, extra: Partial<Issue> = {}) =>
    issues.push({
      code: 'E_VALIDATION',
      severity: 'error',
      ruleId: 'G1',
      message,
      field: toPointer(path),
      ...extra,
    });
  const needed = new Map<string, RequiredInput>();
  const need = (input: RequiredInput) => needed.set(`${input.name}:${input.subject ?? ''}`, input);
  const inputOrigins: InputOrigins = { ...ctx.inputOrigins };

  const fragments = new Map<string, Fragment>(
    ctx.retrieved.patterns.map((card) => [card.cardId, fragmentOf(card, ctx.catalog)]),
  );
  const required = [
    ...new Set(
      (ctx.retrieved.rules ?? []).flatMap((r) => (r.level === 'MUST' ? r.patternIds : [])),
    ),
  ].sort();
  const patternList = [...fragments.keys()].join(', ') || 'none';
  const factIds = new Set(ctx.retrieved.facts.map((f) => f.factId));
  /** A few supplied facts that name the variant or its family, for a repair. */
  const factsAbout = (variantId: string) =>
    ctx.retrieved.facts
      .filter(
        (f) =>
          (f.variants !== 'all' && f.variants.includes(variantId)) ||
          f.cardId === variantId.split('.')[0],
      )
      .slice(0, 5)
      .map((f) => f.factId);

  // 1 · Nodes: slugs, labels, catalog defaults and enum settings.
  type Mapped = { node: NodeSpec; variant: PaletteVariant; roles: Map<string, string | null> };
  const palette = paletteOf(ctx.catalog);
  const byRawId = new Map<string, Mapped>();
  const mapped: Mapped[] = [];
  const nodeIds = new Set<string>();
  proposal.nodes.forEach((raw, index) => {
    const at = (...rest: (string | number)[]) => ['nodes', index, ...rest];
    const variant = palette.find((v) => v.id === raw.variant);
    if (!variant || variant.family !== raw.type) {
      const same = palette.filter((v) => v.family === raw.type).map((v) => v.id);
      bad(at('variant'), 'The variant is not one of its type', {
        code: 'E_UNKNOWN_VARIANT',
        nodeId: raw.id,
        hint: `Allowed: ${same.join(', ')}`,
      });
      return;
    }
    if (byRawId.has(raw.id)) {
      bad(at('id'), 'Two components have the same ID', { nodeId: raw.id });
      return;
    }
    const config: Record<string, unknown> = { ...variant.defaults };
    for (const [setting, value] of Object.entries(raw.qualitative ?? {})) {
      // Aurora was offered with the deployments of RDS once. Naming one says nothing about a cluster, so it is dropped.
      if (setting === 'deployment' && isAurora(raw)) continue;
      const allowed = allowedValues(variant, setting);
      if (allowed === null) {
        const names = Object.keys(settingsOf(variant)).filter((s) => allowedValues(variant, s));
        bad(at('qualitative'), 'Not a setting the proposal may choose', {
          nodeId: raw.id,
          hint: `Allowed: ${names.join(', ') || 'none'}`,
        });
      } else if (
        allowed === 'name'
          ? typeof value !== 'string' || !SETTING_NAME.test(value)
          : !allowed.includes(value)
      ) {
        bad(at('qualitative', setting), 'Not an allowed value', {
          nodeId: raw.id,
          hint: allowed === 'name' ? 'A short name' : `Allowed: ${allowed.join(', ')}`,
        });
      } else {
        config[setting] = value;
      }
    }
    const roles = new Map<string, string | null>();
    raw.rationale.patternIds.forEach((id, i) => {
      const fragment = fragments.get(id);
      if (fragment) roles.set(id, matchNode(fragment, variant));
      else {
        bad(at('rationale', 'patternIds', i), 'The pattern was not retrieved for this call', {
          nodeId: raw.id,
          hint: `Allowed: ${patternList}`,
        });
      }
    });
    raw.rationale.factIds.forEach((id, i) => {
      if (factIds.has(id)) return;
      bad(at('rationale', 'factIds', i), 'The fact was not supplied to this call', {
        nodeId: raw.id,
        hint: `Allowed: ${factsAbout(variant.id).join(', ') || 'any id in facts'}`,
      });
    });
    const id = slugFor(raw.id, nodeIds);
    nodeIds.add(id);
    const drawn = variant.draws ?? {
      type: variant.family,
      variant: variant.id,
      ...(variant.defaultTier === undefined ? {} : { tier: variant.defaultTier }),
      config,
    };
    const entry: Mapped = {
      node: {
        ...drawn,
        id,
        label: sanitiseLabel(raw.label) || variant.label,
        config: { ...drawn.config },
      },
      variant,
      roles,
    };
    byRawId.set(raw.id, entry);
    mapped.push(entry);
  });

  // A graph can be valid and still do nothing: something has to handle the requests, and something has to keep data.
  const roles = new Set(mapped.map(({ variant }) => variant.role));
  for (const [what, some] of [
    ['service', ['compute', 'orchestrator', 'batch']],
    ['data store or buffer', ['store', 'buffer']],
  ] as const) {
    if (some.some((role) => roles.has(role))) continue;
    const types = ctx.catalog.variants.filter((v) => some.some((r) => r === v.role));
    bad(['nodes'], `The design has no ${what}`, {
      code: 'incomplete_design',
      hint: `Add a ${what}, one of: ${[...new Set(types.map((v) => v.family))].join(', ')}`,
    });
  }

  /** A preset constant is assumed; an `{ input }` is G0's value, or a question. */
  const number = (preset: PresetNumber, pointer: string, subject?: string): number | undefined => {
    if ('value' in preset) {
      inputOrigins[pointer] = 'assumed';
      return preset.value;
    }
    const input = { name: preset.input, ...(subject === undefined ? {} : { subject }) };
    const given = ctx.resolved.find((r) => r.name === input.name && r.subject === subject);
    need(input);
    if (given) inputOrigins[pointer] = given.origin;
    return given?.value;
  };

  const hasBatchSource = mapped.some(({ node }) => node.variant === 'source.batch');

  // 2 · Edges: IDs, batch units and class maps, and the numbers of the pattern each one names.
  const edges: EdgeSpec[] = [];
  const uses: Record<string, TrafficUse> = {};
  const purposes: Record<string, string> = {};
  const edgeIds = new Set<string>();
  /** Connections the model says collect small records into files. */
  const collected = new Set<string>();
  proposal.edges.forEach((raw, index) => {
    const at = (...rest: (string | number)[]) => ['edges', index, ...rest];
    const name = `${raw.source}->${raw.target}`;
    const [source, target] = [byRawId.get(raw.source), byRawId.get(raw.target)];
    if (!source || !target) {
      // A component that failed above already has its own error.
      for (const end of ['source', 'target'] as const) {
        if (proposal.nodes.some((n) => n.id === raw[end])) continue;
        bad(at(end), 'No component has this ID', { code: 'E_DANGLING_EDGE', edgeId: name });
      }
      return;
    }
    const id = edgeId(source.node.id, target.node.id, edgeIds);
    edgeIds.add(id);
    const edge: EdgeSpec = {
      id,
      source: source.node.id,
      target: target.node.id,
      // Mail is handed to a topic, and nobody waits for a topic.
      mode: target.variant.id === 'email.ses' ? 'async' : raw.mode,
      carries: raw.carries,
    };
    const pointer = (...rest: string[]) => toPointer(['edges', edges.length, ...rest]);
    let { batchUnit, classMap } = raw;
    if (raw.patternId !== undefined) {
      // A label that fits no single edge of the pattern adds nothing, so it is dropped: live answers put them on
      // neighbouring edges, and refusing the whole graph for that cost two repairs a draft.
      const fragment = fragments.get(raw.patternId);
      const match = fragment && matchEdge(fragment, raw, source.variant, target.variant);
      if (!fragment) {
        bad(at('patternId'), 'The pattern was not retrieved for this call', {
          edgeId: name,
          hint: `Allowed: ${patternList}`,
        });
      } else if (match) {
        const { defaults } = fragment.card;
        source.roles.set(raw.patternId, match.source);
        target.roles.set(raw.patternId, match.target);
        batchUnit ??= defaults.batchUnit?.[match.source];
        classMap ??= defaults.edgeClassMap?.[match.key];
        const preset = defaults.edges?.[match.key];
        const share: NonNullable<EdgeSpec['share']> = {};
        for (const cls of ['read', 'write'] as const) {
          const value = preset?.share?.[cls];
          const set = value && number(value, pointer('share', cls));
          if (set !== undefined) share[cls] = set;
        }
        if (Object.keys(share).length > 0) edge.share = share;
        const calls =
          preset?.callsPerRequest && number(preset.callsPerRequest, pointer('callsPerRequest'));
        if (calls !== undefined) edge.callsPerRequest = calls;
        if (preset?.retry) {
          const failureRate = number(preset.retry.failureRate, pointer('retry', 'failureRate'));
          if (failureRate !== undefined) {
            edge.retry = { maxRetries: preset.retry.maxRetries, failureRate };
            inputOrigins[pointer('retry', 'maxRetries')] = 'assumed';
          }
        }
      }
    }
    // What a MUST rule requires does not depend on the model naming the pattern: its policies and provider limits
    // (never its traffic figures) reach every edge of the design that is one of its edges.
    for (const id of required) {
      const fragment = id === raw.patternId ? undefined : fragments.get(id);
      const match = fragment && matchEdge(fragment, raw, source.variant, target.variant);
      if (!match) continue;
      if (!source.roles.get(id)) source.roles.set(id, match.source);
      if (!target.roles.get(id)) target.roles.set(id, match.target);
    }
    // Files are counted per batch run, so without a batch source the unit means nothing (a user's upload is a request).
    if (!hasBatchSource) batchUnit = undefined;
    if (batchUnit !== undefined) edge.batchUnit = batchUnit;
    // A scheduled run is work to do, whichever kind of request the client that stands in for it sends.
    if (source.node.standsFor === 'schedule') {
      edge.carries = 'both';
      classMap = 'rw_to_w';
    }
    if (classMap !== undefined) edge.classMap = CLASS_MAPS[classMap];
    const size = isOutside(target.node) ? callSizeOf(target.variant.id, ctx) : undefined;
    if (size) {
      edge.payloadKB = size.value;
      inputOrigins[pointer('payloadKB')] = size.origin;
    }
    if (batchUnit === 'file') need({ name: 'recordsPerFile' });
    if (raw.traffic !== undefined) uses[id] = raw.traffic;
    purposes[id] = raw.purpose;
    if (raw.stores === 'many_per_file') collected.add(id);
    edges.push(edge);
  });

  // A cache that callers fill themselves is only read: its writes go to what keeps the data (A§8.3). Drawing them as
  // going to the cache too is a slip that says nothing new, and refusing it would cost the whole graph.
  const cachesAside = new Set(
    mapped
      .filter(
        ({ node, variant }) =>
          variant.archetype === 'cache.distributed' &&
          (node.config['writePolicy'] ?? 'invalidate') === 'invalidate',
      )
      .map(({ node }) => node.id),
  );
  for (const edge of edges) {
    const writesElsewhere = edges.some(
      (e) => e.source === edge.source && !cachesAside.has(e.target) && e.carries !== 'reads',
    );
    if (cachesAside.has(edge.target) && edge.carries === 'both' && writesElsewhere)
      edge.carries = 'reads';
  }

  // Files have a size of their own on the way to whoever opens them: out of object storage, and where they leave AWS.
  const fileSize = ctx.resolved.find((r) => r.name === 'filePayloadKB');
  if (fileSize) {
    const familyOf = new Map(mapped.map(({ node }) => [node.id, node.type]));
    const readsInto = (id: string) =>
      edges.filter((e) => e.target === id && e.mode === 'sync' && e.carries !== 'writes');
    const stores = mapped.filter(({ node }) => node.type === 'objectStorage');
    const carrying = new Set(stores.flatMap(({ node }) => readsInto(node.id)));
    /** Back to the users, or to the CDN that answers them. */
    const wayOut = (from: readonly string[]): { edges: EdgeSpec[]; cdn: boolean } => {
      const out: EdgeSpec[] = [];
      let cdn = false;
      const seen = new Set(from);
      for (const id of seen)
        for (const e of readsInto(id)) {
          if (familyOf.get(id) === 'cdn') cdn = true;
          if (familyOf.get(id) === 'cdn' || familyOf.get(e.source) === 'client') out.push(e);
          else seen.add(e.source);
        }
      return { edges: out, cdn };
    };
    const ways = [...carrying].map((e) => wayOut([e.source]));
    // Beside a CDN, a service that also reads the bucket works on the files; it does not send them out.
    const direct = ways.some((w) => w.cdn) ? ways.filter((w) => w.cdn) : ways;
    for (const e of [...carrying, ...direct.flatMap((w) => w.edges)]) {
      e.payloadKB = fileSize.value;
      inputOrigins[toPointer(['edges', edges.indexOf(e), 'payloadKB'])] = fileSize.origin;
    }
  }

  // Only what takes its work from a queue or stream can collect it into files. In doubt each item is a file of its own,
  // which costs more.
  const roleOf = new Map(mapped.map(({ node, variant }) => [node.id, variant.role]));
  const typeOf = new Map(mapped.map(({ node }) => [node.id, node.type]));
  edges.forEach((edge, index) => {
    const fed = edges.some((e) => e.target === edge.source && roleOf.get(e.source) === 'buffer');
    if (!collected.has(edge.id) || !fed || edge.carries === 'reads') return;
    if (typeOf.get(edge.target) !== 'objectStorage') return;
    edge.itemsPerFile = ITEMS_PER_FILE;
    inputOrigins[toPointer(['edges', index, 'itemsPerFile'])] = 'assumed';
  });

  // 3 · Policies and provider limits, now that every component's part in its patterns is known.
  const patternIds = [...fragments.keys()].sort();
  mapped.forEach(({ node, variant, roles }, index) => {
    const pointer = (...rest: string[]) => toPointer(['nodes', index, ...rest]);
    const subject = subjectOf(variant.id, ctx.capabilities);
    for (const patternId of patternIds) {
      const role = roles.get(patternId);
      const defaults = fragments.get(patternId)?.card.defaults;
      if (role === undefined || role === null || !defaults) continue;
      const policies = defaults.policies?.[role];
      if (policies) {
        for (const key of Object.keys(policies)) {
          if (node.policies === undefined || !(key in node.policies)) {
            inputOrigins[pointer('policies', key)] = 'assumed';
          }
        }
        // The first pattern in ID order decides a policy two patterns set.
        node.policies = { ...policies, ...node.policies };
      }
      const latency = isOutside(node) ? defaults.sinks?.[role]?.baseLatencyMs : undefined;
      const value = latency && number(latency, pointer('config', 'ioOverheadMs'), subject);
      if (value !== undefined) node.config['ioOverheadMs'] = value;
    }
    // A provider's limit has no default to fall back on.
    if (isOutside(node)) {
      const limit = number(
        { input: 'rateLimitRps' },
        pointer('config', 'cpuMsPerRequest'),
        subject,
      );
      if (limit !== undefined) Object.assign(node.config, limitSettings(limit));
      for (const key of ['ioOverheadMs', 'replicas'])
        inputOrigins[pointer('config', key)] ??= 'assumed';
    }
    const hitRatio = ctx.resolved.find((r) => r.name === 'cacheHitRatio');
    if (hitRatio && variant.role === 'cache' && 'hitRatio' in settingsOf(variant)) {
      node.config['hitRatio'] = hitRatio.value;
      inputOrigins[pointer('config', 'hitRatio')] = hitRatio.origin;
    }
  });

  if (issues.length > 0) return { status: 'invalid', issues };
  const given = (input: RequiredInput) =>
    ctx.resolved.some((r) => r.name === input.name && r.subject === input.subject);
  if ([...needed.values()].some((input) => !given(input))) {
    return { status: 'missing_inputs', requiredInputs: [...needed.values()] };
  }

  const { batch } = ctx.workload;
  const perFile = ctx.resolved.find((r) => r.name === 'recordsPerFile');
  if (batch && perFile) inputOrigins['/workload/batch/recordsPerFile'] = perFile.origin;
  const parsed = architectureDocSchema.safeParse({
    schemaVersion: '1.0',
    ...ctx.base,
    nodes: mapped.map(({ node }) => node),
    edges,
    workload: {
      ...ctx.workload,
      ...(batch && perFile ? { batch: { ...batch, recordsPerFile: perFile.value } } : {}),
    },
    constraints: ctx.constraints,
    layout: {},
  });
  if (parsed.success) {
    return { status: 'ok', doc: withScheduleShares(parsed.data), inputOrigins, uses, purposes };
  }
  for (const issue of parsed.error.issues) bad([...issue.path].map(String), issue.message);
  return { status: 'invalid', issues };
}
