import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { keys } from '@/shared/api/queries';
import { useEditor } from '../model/store';
import { usePreview } from '@/features/results';
import { flush, recheckOutdated, resetAutosave, schedule, setOnSaved } from './autosave';

/** Longer than the preview takes to catch up with a save, so only a lasting difference counts. */
const OUTDATED_AFTER_MS = 1500;

/** Wires autosave to the store: idle saves, a refresh of cached project data, and the leave guards. */
export function useAutosave() {
  const client = useQueryClient();

  useEffect(() => {
    setOnSaved((projectId) => {
      void client.invalidateQueries({ queryKey: keys.project(projectId) });
      void client.invalidateQueries({ queryKey: keys.versions(projectId) });
      void client.invalidateQueries({ queryKey: keys.projects });
    });
    const unsubscribe = useEditor.subscribe((s, prev) => {
      if (s.rev !== prev.rev && s.rev !== s.savedRev) schedule();
    });
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const s = useEditor.getState();
      if (s.rev !== s.savedRev || s.saving) {
        void flush();
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsubscribe();
      window.removeEventListener('beforeunload', onBeforeUnload);
      setOnSaved(undefined);
      resetAutosave();
    };
  }, [client]);

  const previewHash = usePreview((s) => s.baseHashes?.inputHash ?? null);
  const serverHash = useEditor((s) => s.serverHashes?.inputHash ?? null);
  const clean = useEditor((s) => s.rev === s.savedRev && !s.saving);
  useEffect(() => {
    if (!clean || !previewHash || !serverHash || previewHash === serverHash) return;
    const id = setTimeout(() => void recheckOutdated(previewHash), OUTDATED_AFTER_MS);
    return () => clearTimeout(id);
  }, [clean, previewHash, serverHash]);

  // In-app navigation waits for pending saves instead of dropping them.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const s = useEditor.getState();
    return currentLocation.pathname !== nextLocation.pathname && (s.rev !== s.savedRev || s.saving);
  });
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let cancelled = false;
    void flush().then(() => {
      if (cancelled) return;
      const s = useEditor.getState();
      if (s.rev === s.savedRev) blocker.proceed();
      else blocker.reset();
    });
    return () => {
      cancelled = true;
    };
  }, [blocker]);

  return blocker.state === 'blocked';
}
