import { type ScenarioOption, decisionReportDetailSchema } from '@systemcraft/domain';
import { Dialog, Skeleton } from '@/shared/ui';
import { useReport } from './api';
import { Rendered } from './Rendered';

/** "Open as report": the stored comparison's decision and the cited trade-offs of each option. */
export function ReportDialog({
  reportId,
  onClose,
}: {
  reportId: string | null;
  onClose: () => void;
}) {
  const report = useReport(reportId);
  const detail = decisionReportDetailSchema.safeParse(report.data);
  const sides = (option: ScenarioOption, polarity: 'pro' | 'con') =>
    detail.success
      ? detail.data.prosCons.filter(
          (p) => p.optionId === option.optionId && p.polarity === polarity,
        )
      : [];
  return (
    <Dialog
      open={reportId !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Decision report"
      description={report.data?.question}
      className="max-h-[85vh] w-[min(94vw,760px)] overflow-y-auto"
      closeOnOutsideClick={false}
    >
      {report.isPending && <Skeleton className="h-40" />}
      {report.isError && (
        <p role="alert" className="text-sm text-critical">
          {report.error.message}
        </p>
      )}
      {report.data && <Rendered answer={report.data.narrative} />}
      {detail.success && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {detail.data.options.map((option) => (
            <section
              key={option.optionId}
              aria-label={option.label}
              className="rounded-xl border border-line p-3"
            >
              <h3 className="text-sm font-semibold text-text">{option.label}</h3>
              {(['pro', 'con'] as const).map((polarity) => (
                <div key={polarity} className="mt-2">
                  <h4 className="text-xs font-medium text-muted">
                    {polarity === 'pro' ? 'For' : 'Against'}
                  </h4>
                  {sides(option, polarity).length === 0 ? (
                    <p className="text-xs text-subtle">No reviewed evidence.</p>
                  ) : (
                    sides(option, polarity).map((p, i) => (
                      <Rendered key={i} answer={p.rendered} className="text-xs leading-5" />
                    ))
                  )}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
