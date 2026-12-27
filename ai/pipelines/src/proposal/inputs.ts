import {
  type Constraints,
  constraintsSchema,
  type G0Report,
  type InputOrigins,
  type Workload,
  workloadSchema,
} from '@systemcraft/domain';
import { G0_FIELDS } from '@systemcraft/quality';

// §2.7: the workload and constraints a draft starts from are G0's values and nothing else, each with its origin.

export type DraftInputs = {
  workload: Workload;
  constraints: Constraints;
  inputOrigins: InputOrigins;
};

/** Null while the report still needs an answer. Inputs without a workload field (a provider limit) are the mapper's. */
export function draftInputs(report: G0Report): DraftInputs | null {
  if (report.status !== 'pass') return null;
  const root = new Map<string, Record<string, unknown>>();
  const inputOrigins: InputOrigins = {};
  const set = (pointer: string, value: unknown, origin: InputOrigins[string]) => {
    const [, section = '', field = '', inner] = pointer.split('/');
    const at = root.get(section) ?? {};
    const known = at[field];
    at[field] =
      inner === undefined
        ? value
        : { ...(typeof known === 'object' && known !== null ? known : {}), [inner]: value };
    root.set(section, at);
    inputOrigins[pointer] = origin;
  };
  // How long and how often a load runs says nothing without the load itself.
  const loads = report.resolved.some((r) => r.name === 'batchRecords');
  for (const { pointer, value, origin } of report.assumed) set(pointer, value, origin);
  for (const { name, value, origin } of report.resolved) {
    const { pointer } = G0_FIELDS[name];
    // The engine knows two limits for every part, as a mode rather than a number.
    if (name === 'maxUtilisation' && pointer !== undefined)
      set(pointer, value <= 0.7 ? 'healthy_only' : 'no_critical', origin);
    else if (pointer !== undefined && (loads || !pointer.startsWith('/workload/batch/')))
      set(pointer, value, origin);
  }
  const workload = workloadSchema.safeParse(root.get('workload'));
  const constraints = constraintsSchema.safeParse(root.get('constraints'));
  if (!workload.success || !constraints.success) return null;
  return { workload: workload.data, constraints: constraints.data, inputOrigins };
}
