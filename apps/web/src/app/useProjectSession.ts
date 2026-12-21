import { useEffect, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router';
import { isSessionExpired } from '../api/client';
import { getProjectState } from '../store/projectStore';
import {
  closeProject,
  discardPending,
  hasUnsavedEdits,
  leaveProject,
  openProject,
  suspendProject,
} from '../store/sync';

/** Opens the project into the store; leaving closes it, an expired session keeps it in memory. */
export function useOpenProject(projectId: string): void {
  useEffect(() => {
    void openProject(projectId);
    return () => {
      if (isSessionExpired()) {
        suspendProject();
      } else {
        closeProject();
      }
    };
  }, [projectId]);
}

/**
 * DEV-2 §3 step 8: any navigation away from the project runs the leave sequence (freeze, drain, then leave or stay),
 * and a beforeunload guard warns while edits are unsaved. An expired session leaves at once: nothing can be saved.
 */
export function useLeaveGuard() {
  const navigate = useNavigate();
  const [target, setTarget] = useState<string | null>(null);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname &&
      !isSessionExpired() &&
      getProjectState().sync.status === 'ready',
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }
    let cancelled = false;
    const destination = blocker.location.pathname + blocker.location.search;
    void leaveProject().then((result) => {
      if (cancelled) {
        return;
      }
      if (result === 'left') {
        setTarget(null);
        blocker.proceed();
      } else {
        setTarget(destination);
        blocker.reset();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [blocker]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedEdits()) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  return {
    /** Where the user tried to go when the drain failed. */
    target,
    retry: () => {
      if (target !== null) void navigate(target);
    },
    discardAndLeave: () => {
      discardPending();
      if (target !== null) void navigate(target);
    },
  };
}
