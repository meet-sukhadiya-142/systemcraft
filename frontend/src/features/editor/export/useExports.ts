import type { StoredRun } from '@systemcraft/domain';
import { useReactFlow } from '@xyflow/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { pathOverlays, usePreview } from '@/features/results';
import { loadLabel, useScenarios } from '@/features/scenarios';
import { api } from '@/shared/api/client';
import { fetchVersion, type ReferenceResponse } from '@/shared/api/queries';
import { useEditor } from '../model/store';
import { useView } from '../model/view';
import { flush } from '../sync/autosave';

// EDT-10 PNG, SVG and PDF. The libraries load only when someone exports. A file never grants access,
// so every export reminds the user to check what they share.

const SHARE_NOTE = 'Review it for sensitive details before you share it.';

const loadDiagram = () => import('./diagram');

export function useExports(projectId: string, name: string) {
  const flow = useReactFlow();
  const [busy, setBusy] = useState(false);

  const overlays = () => {
    const shown = usePreview.getState().lastValid;
    const result = shown?.valid ? shown : null;
    const paths = pathOverlays(result, useView.getState().regime);
    return { critical: Boolean(paths.critical), miss: Boolean(paths.miss) };
  };

  const run = async (label: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(`Could not export ${label}`, {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const exportImage = (format: 'png' | 'svg') =>
    void run(format.toUpperCase(), async () => {
      const { load } = useScenarios.getState();
      const drawnAt = [
        load.multiplier === 1 ? '' : `Drawn at ${loadLabel(load)} traffic. `,
        usePreview.getState().failure ? 'Drawn during a failure test. ' : '',
      ].join('');
      const { downloadDataUrl, imageFileName, renderDiagram } = await loadDiagram();
      const dataUrl = await renderDiagram(flow, format, overlays());
      downloadDataUrl(imageFileName(name, format), dataUrl);
      toast.success(`Exported as ${format.toUpperCase()}`, {
        description: `${drawnAt}The image leaves prices out, because it cannot keep their sources. ${SHARE_NOTE}`,
      });
    });

  const exportPdf = () =>
    void run('the PDF', async () => {
      // The report states the saved 1× run, so its diagram must show the same load.
      if (useScenarios.getState().load.multiplier !== 1)
        throw new Error('Return traffic to 1× first: the PDF reports the saved workload.');
      if (usePreview.getState().failure)
        throw new Error('Reset the failure test first: the PDF reports the design as saved.');
      await flush();
      const s = useEditor.getState();
      if (!s.readOnly && s.rev !== s.savedRev)
        throw new Error('Your latest edits are not saved yet.');
      if (!s.headVersionId) throw new Error('The project has no saved version yet.');
      const version = await fetchVersion(s.headVersionId);
      if (version.state !== 'verified' || !version.runId) {
        throw new Error(
          version.state === 'invalid'
            ? 'Fix the issues first: the PDF reports the server engine result.'
            : 'Verify the design first: the PDF reports the server engine result.',
        );
      }
      const [stored, reference, diagram, pdf, report] = await Promise.all([
        api<StoredRun>('GET', `/api/engine/runs/${encodeURIComponent(version.runId)}`),
        api<ReferenceResponse>('GET', '/api/reference').catch(() => null),
        loadDiagram().then((m) => m.renderDiagram(flow, 'png', overlays())),
        import('./pdf'),
        import('./report'),
      ]);
      const content = report.reportContent({
        projectId,
        projectName: name,
        origin: window.location.origin,
        version,
        run: stored,
        reference,
        now: new Date(),
      });
      const blob = await pdf.renderPdf(content, diagram);
      const { imageFileName } = await loadDiagram();
      pdf.downloadBlob(imageFileName(name, 'pdf'), blob);
      toast.success('Exported as PDF', {
        description: `Every number links to the run inspector and every price to its source. ${SHARE_NOTE}`,
      });
    });

  return { exportImage, exportPdf, busy };
}
