import { CircleAlert } from 'lucide-react';

export function FormAlert({ id, message }: { id: string; message?: string | undefined }) {
  return (
    <div id={id} role="alert" aria-live="polite">
      {message && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2.5 text-sm text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{message}</span>
        </div>
      )}
    </div>
  );
}
