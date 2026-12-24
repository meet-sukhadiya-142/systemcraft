import type { ScenarioSet } from '@systemcraft/domain';
import { create } from 'zustand';

// AID-04: which report is on screen. The report itself is server state.

export type ReportTarget =
  /** A comparison to report on. A second try is a new job; the first is found again by its comparison. */
  | { kind: 'comparison'; projectId: string; scenarioSetId: string; attempt: number }
  /** A report an answer already wrote. */
  | { kind: 'stored'; reportId: string };

export const useReportTarget = create<{ target: ReportTarget | null }>(() => ({ target: null }));

export const openReport = ({ projectId, scenarioSetId }: ScenarioSet) =>
  useReportTarget.setState({
    target: { kind: 'comparison', projectId, scenarioSetId, attempt: 1 },
  });
export const openStoredReport = (reportId: string) =>
  useReportTarget.setState({ target: { kind: 'stored', reportId } });
export const closeReport = () => useReportTarget.setState({ target: null });
