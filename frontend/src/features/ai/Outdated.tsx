import { type ArchitectureDoc, hashCanonical } from '@systemcraft/domain';
import { History } from 'lucide-react';
import type { ReactNode } from 'react';
import { useProject } from '@/shared/api/queries';

// AIA-10: figures follow every edit at once, but words an AI wrote do not: running it again may cost money, so an
// older answer is only marked, and the user decides.

/** Whether a stored result is about another saved design than the current one. */
export function useOutdated(projectId: string, versionId: string | null | undefined): boolean {
  const head = useProject(projectId).data?.project.headVersionId;
  return Boolean(head && versionId && head !== versionId);
}

/** What the engine and the reviewer look at; moving a component changes nothing. */
const content = ({ nodes, edges, workload, constraints, settings }: ArchitectureDoc) =>
  hashCanonical({ nodes, edges, workload, constraints, settings });
export const designChanged = (from: ArchitectureDoc, to: ArchitectureDoc): boolean =>
  content(from) !== content(to);

export function Outdated({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div
      role="status"
      className="flex gap-2 rounded-lg border border-warning/40 bg-warning/8 px-2.5 py-2 text-xs text-text"
    >
      <History className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 space-y-2">
        <p>{children}</p>
        {action}
      </div>
    </div>
  );
}
