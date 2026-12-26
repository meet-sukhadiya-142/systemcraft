import {
  type ArchitectureDoc,
  type CatalogBundle,
  type NodeSpec,
  sendsEmail,
  STAND_INS,
  standsForSchema,
  type VariantDef,
} from '@systemcraft/domain';

// D-47: the palette has no payment provider, scheduler or workflow of its own, but a requirement asks for them and the
// pattern cards are written with them. The model still picks one by name; code draws the component that stands in for it
// (`stand-ins.ts`) and says so on the node. Its role stays the real component's, so the connection rules are the same.

/** Email is a setting of an SNS topic rather than a mark on the node. */
const EMAIL = { variant: 'pubsub.sns', as: 'email.ses', family: 'email', label: 'Email (SNS)' };

/** Response time assumed for a system someone else runs (the reference designs' own figures, Appendix B). */
const OUTSIDE_MS = { payment: 300, third_party: 150 } as const;
/** Two small tasks, so that `2,000 ÷ limit` ms of work a request serves exactly the provider's limit (Appendix B). */
const ADAPTER = { tier: 'compute.small', replicas: 2, budgetMs: 2000 } as const;

export type PaletteVariant = VariantDef & {
  /** The parts of the node that code sets for a stand-in. */
  draws?: Pick<NodeSpec, 'type' | 'variant' | 'tier' | 'config' | 'standsFor'>;
};

/** Every component a proposal may name: the catalog's, and the ones another component stands in for. */
export function paletteOf({ variants }: Pick<CatalogBundle, 'variants'>): PaletteVariant[] {
  const named = [
    ...standsForSchema.options.map((standsFor) => ({ ...STAND_INS[standsFor], standsFor })),
    { ...EMAIL, standsFor: undefined },
  ].flatMap(({ variant: id, as, family, label, standsFor }): PaletteVariant[] => {
    const real = variants.find((v) => v.id === id);
    if (!real) return [];
    const outside = standsFor === 'payment' || standsFor === 'third_party';
    return [
      {
        ...real,
        id: as,
        family,
        label,
        // Its settings are code's, so there is nothing for the model to choose.
        configSchema: { type: 'object', properties: {} },
        draws: {
          type: real.family,
          variant: real.id,
          ...(outside ? { tier: ADAPTER.tier } : {}),
          config: {
            ...real.defaults,
            ...(outside
              ? { replicas: ADAPTER.replicas, ioOverheadMs: OUTSIDE_MS[standsFor] }
              : standsFor === undefined
                ? { emailSubscribers: 1 }
                : {}),
          },
          ...(standsFor === undefined ? {} : { standsFor }),
        },
      },
    ];
  });
  return [...variants, ...named];
}

/** The palette's name for a drawn component: what it stands for, else its own variant. */
export const paletteIdOf = (node: Pick<NodeSpec, 'variant' | 'standsFor'>): string =>
  (node.standsFor === undefined ? undefined : STAND_INS[node.standsFor].as) ?? node.variant;

/** The one name to call a drawn component by: what it stands for, else its own variant. */
export const nameOf = (node: Pick<NodeSpec, 'variant' | 'config' | 'standsFor'>): string =>
  sendsEmail(node) ? EMAIL.as : paletteIdOf(node);

/** The design as a model should read it: a schedule is a schedule, not the client that stands in for it. */
export const asNamed = (doc: ArchitectureDoc): ArchitectureDoc => ({
  ...doc,
  nodes: doc.nodes.map((n) => ({ ...n, variant: nameOf(n), standsFor: undefined })),
});

/** Every name facts may use for a drawn component: its own variant and what it stands for. */
export const namesOf = (node: Pick<NodeSpec, 'variant' | 'config' | 'standsFor'>): string[] => [
  ...new Set([node.variant, paletteIdOf(node), ...(sendsEmail(node) ? [EMAIL.as] : [])]),
];

/** The setting that makes an adapter serve exactly the provider's limit. */
export function limitSettings(limitRps: number): { cpuMsPerRequest: number; replicas: number } {
  const each = ADAPTER.budgetMs / limitRps;
  if (each >= CPU_MS.min) {
    return { cpuMsPerRequest: Math.min(each, CPU_MS.max), replicas: ADAPTER.replicas };
  }
  // Past the shortest work a task can be given, more tasks carry the limit.
  const replicas = Math.ceil((ADAPTER.replicas * CPU_MS.min) / each);
  return { cpuMsPerRequest: (each * replicas) / ADAPTER.replicas, replicas };
}
const CPU_MS = { min: 0.1, max: 10_000 } as const;

/** A schedule runs once a minute: its share of the requests is set so that the other clients keep theirs. */
export function withScheduleShares(doc: ArchitectureDoc): ArchitectureDoc {
  const scheduled = (node: NodeSpec) => node.standsFor === 'schedule';
  if (!doc.nodes.some(scheduled)) return doc;
  const clients = doc.nodes.filter((n) => n.type === 'client' && !scheduled(n));
  const others = clients.reduce((sum, n) => sum + Number(n.config['share'] ?? 1), 0);
  const share = Number((others / (60 * doc.workload.rps)).toPrecision(6));
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (scheduled(n) ? { ...n, config: { ...n.config, share } } : n)),
  };
}
