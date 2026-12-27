import { type NodeSpec, standInOf, toPointer } from '@systemcraft/domain';
import type { CatalogVariant } from '../model/catalog';
import { useEditor } from '../model/store';
import { OriginChip } from '../workload/OriginChip';
import { Field, NumberInput, Toggle } from './fields';

// Copies that run only while the traffic needs them (A§8.7). The engine bills the copies of each period, plus 15
// minutes a peak for starting and stopping them.

type Range = NonNullable<NonNullable<NodeSpec['policies']>['autoscaling']>;
/** One zone may fail, so the default never goes below two copies. */
const FEWEST = 2;
const TARGET = 0.6;

/** Whether the number of copies is the user's to choose: not for a provider, whose capacity is its own limit. */
export const canAutoscale = (node: NodeSpec, variant: CatalogVariant | undefined): boolean =>
  variant?.archetype === 'pool.instances' &&
  (node.type === 'compute' || node.type === 'worker') &&
  !standInOf(node);

export function Autoscaling({
  node,
  variant,
}: {
  node: NodeSpec;
  variant: CatalogVariant | undefined;
}) {
  const hasPeak = useEditor((s) => s.doc.workload.peak !== undefined);
  const pointer = useEditor((s) =>
    toPointer(['nodes', s.doc.nodes.findIndex((n) => n.id === node.id), 'policies', 'autoscaling']),
  );
  const setDocField = useEditor((s) => s.setDocField);
  if (!canAutoscale(node, variant)) return null;
  const range = node.policies?.autoscaling;
  const id = `autoscale-${node.id}`;

  const change = (recipe: (n: NodeSpec) => void) =>
    setDocField(
      (doc) => {
        const target = doc.nodes.find((n) => n.id === node.id);
        if (target) recipe(target);
      },
      { [pointer]: 'user' },
    );
  const set = (next: Partial<Range>) =>
    change((n) => {
      if (n.policies?.autoscaling) Object.assign(n.policies.autoscaling, next);
    });
  const toggle = (on: boolean) =>
    change((n) => {
      const copies = Number(n.config['replicas'] ?? variant?.defaults['replicas'] ?? 1);
      if (on) {
        const most = Math.max(copies, FEWEST);
        n.policies = {
          ...n.policies,
          autoscaling: { min: Math.min(FEWEST, most), max: most, target: TARGET },
        };
      } else if (n.policies?.autoscaling) {
        // The fixed count has to carry the peak that the range carried.
        n.config['replicas'] = n.policies.autoscaling.max;
        delete n.policies.autoscaling;
      }
    });

  return (
    <div className="flex flex-col gap-3.5">
      <Field
        label="Scale with traffic"
        htmlFor={id}
        aside={range && <OriginChip pointer={pointer} />}
        hint={
          hasPeak
            ? 'Runs more copies only while a peak needs them, and pays only for those hours.'
            : 'There is no peak in the workload, so the same copies run all month and this saves nothing.'
        }
      >
        <div className="flex items-center gap-2">
          <Toggle
            id={id}
            label="Scale with traffic"
            checked={range !== undefined}
            onChange={toggle}
          />
          <span className="text-xs text-muted">{range ? 'On' : 'Off'}</span>
        </div>
      </Field>
      {range && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Fewest copies">
              <NumberInput
                label="Fewest copies"
                value={range.min}
                rules={{ min: 1, max: range.max, integer: true }}
                onCommit={(min) => set({ min })}
              />
            </Field>
            <Field label="Most copies">
              <NumberInput
                label="Most copies"
                value={range.max}
                rules={{ min: range.min, max: 1000, integer: true }}
                onCommit={(max) => set({ max })}
              />
            </Field>
          </div>
          <Field
            label="Target load"
            hint="A copy is added when the average load goes above this. Lower reacts earlier and costs more."
          >
            <NumberInput
              label="Target load"
              value={range.target}
              unit="%"
              scale={100}
              rules={{ min: 0.1, max: 0.95 }}
              onCommit={(target) => set({ target })}
            />
          </Field>
        </>
      )}
    </div>
  );
}
