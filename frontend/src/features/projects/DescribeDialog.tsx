import { sanitiseLabel } from '@systemcraft/domain';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { DRAFT_EXAMPLES, RequirementBox, describeProject, sendable } from '@/features/ai';
import { useCreateProject } from '@/shared/api/queries';
import { Button, Dialog, Spinner } from '@/shared/ui';

/** The project's name: the first line of the text, within the 60-character limit of a name. */
export const nameFor = (text: string): string =>
  sanitiseLabel([...sanitiseLabel(text.trim().split('\n')[0] ?? '')].slice(0, 60).join('')) ||
  'Untitled architecture';

/** "Describe it" (AIA-FR-17): makes a blank project, opens it and drafts the design there. */
export function DescribeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [text, setText] = useState('');
  const create = useCreateProject();
  const navigate = useNavigate();
  const start = () => {
    if (!sendable(text) || create.isPending) return;
    create.mutate(
      { name: nameFor(text), sample: null },
      {
        onSuccess: ({ project }) => {
          describeProject(project.projectId, text);
          onOpenChange(false);
          void navigate(`/p/${project.projectId}`);
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Describe the system you need"
      description="Say what it does, how much traffic it gets and what it may cost a month. Anything important that is missing is asked, not guessed."
      className="w-[min(92vw,560px)]"
    >
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          start();
        }}
        className="space-y-3"
      >
        <RequirementBox
          label="Description"
          autoFocus
          placeholder="For example: flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month"
          value={text}
          onChange={setText}
          onSubmit={start}
        />
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Examples">
          {DRAFT_EXAMPLES.map((example) => (
            <Button
              key={example.label}
              variant="outline"
              size="sm"
              onClick={() => setText(example.text)}
            >
              {example.label}
            </Button>
          ))}
        </div>
        {create.isError && (
          <p role="alert" className="text-xs text-critical">
            {create.error.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!sendable(text) || create.isPending}>
            {create.isPending ? <Spinner /> : 'Create and draft'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
