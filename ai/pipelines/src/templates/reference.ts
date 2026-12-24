import {
  type ArchitectureDoc,
  type CatalogBundle,
  type InputOrigins,
  type Issue,
  type ReferenceSystem,
  toPointer,
} from '@systemcraft/domain';
import { parseDsl } from '../context/dsl.js';
import {
  type MapContext,
  providerLimits,
  type RequiredInput,
  requires,
  settingsOf,
  subjectOf,
} from '../proposal/map.js';

// AIA-04: when no answer passes, a draft may offer a reviewed reference system instead, labelled as one.

export type TemplateDraft =
  | {
      status: 'ok';
      referenceId: string;
      title: string;
      doc: ArchitectureDoc;
      inputOrigins: InputOrigins;
    }
  /** The best match calls a provider whose limit nobody gave. */
  | { status: 'missing_inputs'; requiredInputs: RequiredInput[] };

/**
 * The first compatible reference system that is valid for this requirement. `examples` are the ones retrieval ranked,
 * which all share the domain or a trait. The user's workload and targets replace the reference's own, and a setting
 * the catalog does not have (the notation also describes intent, such as `prewarm=on`) is left out.
 */
export async function templateFor(
  examples: readonly ReferenceSystem[],
  ctx: MapContext & { catalog: Pick<CatalogBundle, 'variants' | 'edgeRules'> },
  validate: (doc: ArchitectureDoc) => Promise<Issue[]>,
): Promise<TemplateDraft | null> {
  for (const reference of examples) {
    const parsed = parseDsl(reference.dsl, ctx.base, ctx.catalog);
    if (!parsed.ok) continue;
    const inputOrigins: InputOrigins = { ...ctx.inputOrigins };
    // Every number the reference brings along is an assumption about this system.
    const assume = (path: string[], value: unknown): void => {
      if (typeof value === 'number') inputOrigins[toPointer(path)] = 'assumed';
      else if (typeof value === 'object' && value !== null) {
        for (const [key, inner] of Object.entries(value)) assume([...path, key], inner);
      }
    };
    const { edges } = parsed.doc;
    const variants = new Map(ctx.catalog.variants.map((v) => [v.id, v]));
    const nodes = parsed.doc.nodes.map((node) => {
      const variant = variants.get(node.variant);
      const known = variant ? settingsOf(variant) : {};
      const config = Object.entries(node.config).filter(([setting]) => setting in known);
      return { ...node, config: Object.fromEntries(config) };
    });
    nodes.forEach(({ config, policies }, i) => assume(['nodes', String(i)], { config, policies }));
    edges.forEach((edge, i) => assume(['edges', String(i)], edge));
    const limited = providerLimits(nodes, ctx, inputOrigins);
    const unlimited = limited.filter((node) => {
      const variant = variants.get(node.variant);
      return (
        variant && requires(variant, 'rateLimitRps') && node.config['rateLimitRps'] === undefined
      );
    });
    if (unlimited.length > 0) {
      const subjects = new Set(unlimited.map((n) => subjectOf(n.variant, ctx.capabilities)));
      return {
        status: 'missing_inputs',
        requiredInputs: [...subjects].map((subject) => ({
          name: 'rateLimitRps',
          ...(subject === undefined ? {} : { subject }),
        })),
      };
    }
    const doc: ArchitectureDoc = {
      ...parsed.doc,
      nodes: limited,
      workload: ctx.workload,
      constraints: ctx.constraints,
    };
    const issues = await validate(doc);
    if (issues.some((i) => i.severity === 'error')) continue;
    return { status: 'ok', referenceId: reference.id, title: reference.title, doc, inputOrigins };
  }
  return null;
}
