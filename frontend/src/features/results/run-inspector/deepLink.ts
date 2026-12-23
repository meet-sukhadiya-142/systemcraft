import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useInspector } from './store';

const LINK_PARAMS = ['run', 'pointer', 'vs'] as const;

/**
 * For the editor: opens the run inspector from `?run=…&pointer=…&vs=…` (where the deep link lands), drops
 * those parameters once the inspector closes, so a reload does not reopen it, and closes the inspector
 * when the editor goes.
 */
export function useInspectorDeepLink() {
  const [params, setParams] = useSearchParams();
  const runId = params.get('run');
  const pointer = params.get('pointer') ?? '';
  const vsRunId = params.get('vs') ?? undefined;
  const latest = useRef({ params, setParams });
  useEffect(() => {
    latest.current = { params, setParams };
  });

  useEffect(() => {
    if (!runId) return;
    useInspector
      .getState()
      .open({ source: 'run', runId, pointer, ...(vsRunId ? { vsRunId } : {}) });
  }, [runId, pointer, vsRunId]);

  useEffect(() => {
    const unsubscribe = useInspector.subscribe((s, prev) => {
      const { params: current, setParams: set } = latest.current;
      if (!prev.target || s.target || !current.has('run')) return;
      const next = new URLSearchParams(current);
      for (const key of LINK_PARAMS) next.delete(key);
      set(next, { replace: true });
    });
    // Unsubscribe first: closing on the way out must not navigate back here.
    return () => {
      unsubscribe();
      useInspector.getState().close();
    };
  }, []);
}
