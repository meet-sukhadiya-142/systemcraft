import { lazy, Suspense } from 'react';
import type { OptionsDialogProps } from './OptionsDialog';
import { useOptions } from './options';

// The dialog rebuilds options with the optimiser, which the editor does not need until one is opened.
const Dialog = lazy(() => import('./OptionsDialog').then((m) => ({ default: m.OptionsDialog })));

export function OptionsDialog(props: OptionsDialogProps) {
  const open = useOptions((s) => s.subject !== null);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <Dialog {...props} />
    </Suspense>
  );
}
