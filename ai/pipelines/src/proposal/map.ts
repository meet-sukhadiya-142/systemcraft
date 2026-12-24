import {
  type ArchitectureDoc,
  architectureDocSchema,
  type CatalogBundle,
  type ClassMapPreset,
  type Constraints,
  edgeId,
  type EdgeSpec,
  type G0Report,
  type InputOrigins,
  type Issue,
  type KnowledgeContext,
  type NodeSpec,
  type PatternInput,
  type PresetNumber,
  sanitiseLabel,
  toPointer,
  type TopologyProposal,
  type VariantDef,
  type Workload,
} from '@systemcraft/domain';
import { type Fragment, fragmentOf, matchEdge, matchNode } from './match.js';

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
  /** Confirmed capabilities, which name whose provider limit a value is. */
  capabilities: readonly string[];
  catalog: Pick<CatalogBundle, 'variants'>;
  /** What this call retrieved: only its patterns and facts may be cited. */
  retrieved: Pick<KnowledgeContext, 'patterns' | 'facts'> &
    Partial<Pick<KnowledgeContext, 'rules'>>;
}

export type MapResult =
  | { status: 'ok'; doc: ArchitectureDoc; inputOrigins: InputOrigins }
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

/** Preset names of a sink, as the setting its variant calls them. */
const SINK_SETTINGS = {
  rateLimitRps: 'rateLimitRps',
  sendRatePerSec: 'sendRateLimit',
  baseLatencyMs: 'baseLatencyMs',
} as const;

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
  ctx: Pick<MapContext, 'capabilities' | 'resolved' | 'catalog'>,
  inputOrigins: InputOrigins,
): NodeSpec[] =>
  nodes.map((node, index) => {
    const variant = ctx.catalog.variants.find((v) => v.id === node.variant);
    const subject = subjectOf(node.variant, ctx.capabilities);
    if (!variant || subject === undefined) return node;
    const config = { ...node.config };
    for (const { name, value, origin, subject: whose } of ctx.resolved) {
      if (whose !== subject || (name !== 'rateLimitRps' && name !== 'sendRatePerSec')) continue;
      const setting = SINK_SETTINGS[name];
      if (!(setting in settingsOf(variant))) continue;
      config[setting] = value;
      inputOrigins[toPointer(['nodes', index, 'config', setting])] = origin;
    }
    return { ...node, config };
  });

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

export function mapProposal(proposal: TopologyProposal, ctx: MapContext): MapResult {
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
  type Mapped = { node: NodeSpec; variant: VariantDef; roles: Map<string, string | null> };
  const byRawId = new Map<string, Mapped>();
  const mapped: Mapped[] = [];
  const nodeIds = new Set<string>();
  proposal.nodes.forEach((raw, index) => {
    const at = (...rest: (string | number)[]) => ['nodes', index, ...rest];
    const variant = ctx.catalog.variants.find((v) => v.id === raw.variant);
    if (!variant || variant.family !== raw.type) {
      const same = ctx.catalog.variants.filter((v) => v.family === raw.type).map((v) => v.id);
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
    const entry: Mapped = {
      node: {
        id,
        type: variant.family,
        variant: variant.id,
        label: sanitiseLabel(raw.label) || variant.label,
        ...(variant.defaultTier === undefined ? {} : { tier: variant.defaultTier }),
        config,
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
  const edgeIds = new Set<string>();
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
      mode: raw.mode,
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
    if (classMap !== undefined) edge.classMap = CLASS_MAPS[classMap];
    if (batchUnit === 'file') need({ name: 'recordsPerFile' });
    edges.push(edge);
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
      const sink = defaults.sinks?.[role];
      for (const key of ['rateLimitRps', 'sendRatePerSec', 'baseLatencyMs'] as const) {
        const preset = sink?.[key];
        const setting = SINK_SETTINGS[key];
        if (!preset || !(setting in settingsOf(variant))) continue;
        const value = number(preset, pointer('config', setting), subject);
        if (value !== undefined) node.config[setting] = value;
      }
    }
    // A provider whose limit the catalog requires has no default to fall back on.
    if (requires(variant, 'rateLimitRps') && node.config['rateLimitRps'] === undefined) {
      const value = number({ input: 'rateLimitRps' }, pointer('config', 'rateLimitRps'), subject);
      if (value !== undefined) node.config['rateLimitRps'] = value;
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
  if (parsed.success) return { status: 'ok', doc: parsed.data, inputOrigins };
  for (const issue of parsed.error.issues) bad([...issue.path].map(String), issue.message);
  return { status: 'invalid', issues };
}
