import { lazy, Suspense } from 'react';
import type { ResultsDockProps } from './ResultsDock';
import type { RunInspectorProps } from './run-inspector/RunInspector';

// The dock's panels and charts (Recharts) and the inspector load with the editor that shows them, not
// with every page that imports this feature's routes.
const loadDock = () => import('./ResultsDock');
const loadInspector = () => import('./run-inspector/RunInspector');
const Dock = lazy(() => loadDock().then((m) => ({ default: m.ResultsDock })));
const Inspector = lazy(() => loadInspector().then((m) => ({ default: m.RunInspector })));

/** Starts loading the panels while the editor fetches its data. */
export function preloadResultsPanels() {
  void loadDock();
  void loadInspector();
}

export function ResultsDock(props: ResultsDockProps) {
  return (
    <Suspense
      fallback={
        <div data-tour="results" className="h-10 shrink-0 border-t border-line bg-surface" />
      }
    >
      <Dock {...props} />
    </Suspense>
  );
}

export function RunInspector(props: RunInspectorProps) {
  return (
    <Suspense fallback={null}>
      <Inspector {...props} />
    </Suspense>
  );
}
