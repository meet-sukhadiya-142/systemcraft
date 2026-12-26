import { lazy, Suspense, useEffect } from 'react';
import type { ReportDialogProps } from './ReportDialog';
import { closeReport, useReportTarget } from './reportStore';

const Dialog = lazy(() => import('./ReportDialog').then((m) => ({ default: m.ReportDialog })));

/** The report's code loads when the first one is opened; leaving the project closes it. */
export function ReportDialog(props: ReportDialogProps) {
  const target = useReportTarget((s) => s.target);
  useEffect(() => closeReport, [props.projectId]);
  if (!target) return null;
  return (
    <Suspense fallback={null}>
      <Dialog {...props} />
    </Suspense>
  );
}
