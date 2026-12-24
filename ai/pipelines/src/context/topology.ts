import type {
  CatalogBundle,
  Constraints,
  KnowledgeContext,
  PolicyContext,
  Workload,
} from '@systemcraft/domain';
import { allowedValues, settingsOf } from '../proposal/map.js';

/** The builder shows at most two of the ranked examples (module 10 §1.5). */
const EXAMPLES = 2;

/** What the `topology` prompt sees, and nothing else (§2.4). */
export const topologyData = (
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: { workload: Workload; constraints: Constraints },
  catalog: Pick<CatalogBundle, 'variants' | 'edgeRules'>,
) => ({
  capabilities: policy.capabilities.map(({ id, level }) => ({ id, level })),
  traits: policy.traits,
  workload: inputs.workload,
  constraints: inputs.constraints,
  rules: retrieved.rules.map(({ ruleId, level, then, patternIds }) => ({
    ruleId,
    level,
    then,
    patternIds,
  })),
  patterns: retrieved.patterns.map((p) => ({
    id: p.cardId,
    title: p.title,
    problem: p.problem,
    fragment: p.fragmentDsl,
    defaults: p.defaults,
    requiredInputs: p.requiredInputs,
  })),
  facts: retrieved.facts.map(({ factId, statement, variants }) => ({
    id: factId,
    statement,
    variants,
  })),
  components: catalog.variants
    .filter((v) => v.priority === 'P0' || v.priority === 'P0-lite')
    .map((v) => ({
      type: v.family,
      variant: v.id,
      label: v.label,
      role: v.role,
      qualitative: Object.fromEntries(
        Object.keys(settingsOf(v)).flatMap((setting) => {
          const allowed = allowedValues(v, setting);
          return allowed === null ? [] : [[setting, allowed]];
        }),
      ),
    })),
  connections: catalog.edgeRules.map(({ from, to, modes, fromVariants, toVariants }) => ({
    from,
    to,
    modes,
    ...(fromVariants === undefined ? {} : { fromVariants }),
    ...(toVariants === undefined ? {} : { toVariants }),
  })),
  examples: retrieved.examples.slice(0, EXAMPLES).map(({ id, title, dsl }) => ({ id, title, dsl })),
});
