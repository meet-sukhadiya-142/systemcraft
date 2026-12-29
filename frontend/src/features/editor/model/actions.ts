import type { NodeSpec } from '@systemcraft/domain';
import { toast } from 'sonner';
import type { CatalogIndex, CatalogVariant } from './catalog';
import { sizeProblem } from './limits';
import { type Position, useEditor } from './store';

/** Places a catalog variant on the canvas with its defaults and default tier. */
export function addVariant(
  index: CatalogIndex,
  variantId: string,
  position: Position,
): string | null {
  const variant = index.variants.get(variantId);
  if (!variant || !variant.selectable) return null;
  const { doc, readOnly } = useEditor.getState();
  const tooLarge = sizeProblem(doc, 1, 0);
  if (tooLarge && !readOnly) {
    toast.error(tooLarge, { description: 'Remove a component before you add another.' });
    return null;
  }
  const spec: Omit<NodeSpec, 'id'> & { family: string } = {
    family: variant.family,
    type: variant.family,
    variant: variant.id,
    label: variant.label.slice(0, 60),
    config: JSON.parse(JSON.stringify(variant.defaults)) as Record<string, unknown>,
  };
  if (variant.defaultTier) spec.tier = variant.defaultTier;
  return useEditor.getState().addNode(spec, position);
}

export interface ConfigProperty {
  type: 'number' | 'integer' | 'boolean' | 'string';
  title?: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  step?: number;
  unit?: string;
  enum?: string[];
  enumLabels?: string[];
}

/** The variant's config properties in schema order. Unknown property types are skipped, never guessed. */
export function configProperties(variant: CatalogVariant | undefined): [string, ConfigProperty][] {
  const props = (
    variant?.configSchema as { properties?: Record<string, ConfigProperty> } | undefined
  )?.properties;
  if (!props) return [];
  return Object.entries(props).filter(([, p]) =>
    ['number', 'integer', 'boolean', 'string'].includes(p.type),
  );
}

/** The value the engine will use: the node's own setting, else the variant default. */
export const effectiveConfig = (
  variant: CatalogVariant | undefined,
  node: NodeSpec,
): Record<string, unknown> => ({
  ...(variant?.defaults ?? {}),
  ...node.config,
});
