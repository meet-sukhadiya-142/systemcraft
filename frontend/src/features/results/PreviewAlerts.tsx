import { RotateCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/shared/ui';
import { usePreview } from './preview';

// RES-FR-03: the worker's bundle must be the server's. A difference, or a worker that failed, asks for a
// reload instead of showing numbers from other data.

export function PreviewAlerts() {
  const mismatched = usePreview((s) => s.mismatchedDigests);
  const error = usePreview((s) => (s.status === 'error' ? s.error : null));
  if (mismatched.length === 0 && !error) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 border-b border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-text"
    >
      <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
      {mismatched.length > 0 ? (
        <span>
          <span className="font-semibold">Engine data out of date — reload.</span> The browser
          engine holds other {mismatched.join(', ')} data than the server.
        </span>
      ) : (
        <span>
          <span className="font-semibold">The engine preview stopped.</span> {error}
        </span>
      )}
      <Button size="sm" className="ml-auto" onClick={() => window.location.reload()}>
        <RotateCw className="size-3.5" aria-hidden /> Reload
      </Button>
    </div>
  );
}
