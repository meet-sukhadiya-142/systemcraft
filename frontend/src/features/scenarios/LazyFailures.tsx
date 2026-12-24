import { FlaskConical } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { usePreview } from '@/features/results';
import { Button } from '@/shared/ui';
import type { FailureDialogProps } from './FailureDialog';
import type { FailureStripProps } from './FailureStrip';
import { openFailures, useScenarios } from './store';

// Planning the tests needs the scenarios package, which the editor loads when a test is first opened.
const Dialog = lazy(() => import('./FailureDialog').then((m) => ({ default: m.FailureDialog })));
const Strip = lazy(() => import('./FailureStrip').then((m) => ({ default: m.FailureStrip })));

export function FailureButton() {
  return (
    <Button size="sm" variant="ghost" onClick={() => openFailures()}>
      <FlaskConical className="size-3.5" aria-hidden /> Failure tests
    </Button>
  );
}

export function FailureDialog(props: FailureDialogProps) {
  const open = useScenarios((s) => s.failuresOpen);
  return (
    open && (
      <Suspense fallback={null}>
        <Dialog {...props} />
      </Suspense>
    )
  );
}

export function FailureStrip(props: FailureStripProps) {
  const active = usePreview((s) => s.failure !== null);
  return (
    active && (
      <Suspense fallback={null}>
        <Strip {...props} />
      </Suspense>
    )
  );
}
