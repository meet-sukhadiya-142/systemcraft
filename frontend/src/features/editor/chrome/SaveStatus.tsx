import {
  CircleAlert,
  CircleCheck,
  CloudUpload,
  Eye,
  Hourglass,
  OctagonAlert,
  RotateCw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { relativeTime } from '@/shared/format';
import { Spinner, Tooltip, cn } from '@/shared/ui';
import { usePreview } from '@/features/results';
import { useEditor } from '../model/store';
import { flush, verifyHead } from '../sync/autosave';

/**
 * EDT-07 (D6 closed): a verified head shows "Verified" only when the browser's preview gave the same
 * `resultHash` for the same `inputHash` as the canonical server run. `waiting` while the preview of
 * that input is still computing; `unknown` when the server sent no hashes (an older answer).
 */
export function hashMatch(
  server: { inputHash: string; resultHash: string } | null,
  preview: { inputHash: string | null; resultHash: string | null },
): 'match' | 'differs' | 'waiting' | 'unknown' {
  if (!server) return 'unknown';
  if (preview.inputHash !== server.inputHash || preview.resultHash === null) return 'waiting';
  return preview.resultHash === server.resultHash ? 'match' : 'differs';
}

/** One honest save indicator: what the server holds for this draft, and whether it is verified. */
export function SaveStatus({ className }: { className?: string }) {
  const {
    readOnly,
    rev,
    savedRev,
    saving,
    saveError,
    verifying,
    serverState,
    serverHashes,
    rechecked,
    savedAt,
  } = useEditor(
    useShallow((s) => ({
      readOnly: s.readOnly,
      rev: s.rev,
      savedRev: s.savedRev,
      saving: s.saving,
      saveError: s.saveError,
      verifying: s.verifying,
      serverState: s.serverState,
      serverHashes: s.serverHashes,
      rechecked: s.recheckedVersionId !== null && s.recheckedVersionId === s.headVersionId,
      savedAt: s.savedAt,
    })),
  );
  const preview = usePreview(
    useShallow((s) => ({
      inputHash: s.baseHashes?.inputHash ?? null,
      resultHash: s.baseHashes?.resultHash ?? null,
    })),
  );
  const emptyDesign = useEditor((s) => s.doc.nodes.length === 0);
  const match = hashMatch(serverHashes, preview);
  useTick(30_000);
  if (readOnly) {
    return (
      <Tooltip content="You can explore and inspect this design. Ask the owner for edit access to change it.">
        <span
          data-tour="save-status"
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-md border border-line bg-tile px-2 text-xs whitespace-nowrap text-muted',
            className,
          )}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden />
          View only
        </span>
      </Tooltip>
    );
  }
  const dirty = rev !== savedRev;
  let action: 'verify' | null = null;

  let icon = <CircleCheck className="h-3.5 w-3.5 text-healthy" />;
  let text = 'Saved';
  let hint = savedAt ? `Saved ${relativeTime(savedAt)}` : 'Saved';
  let tone = 'text-muted';

  if (saveError) {
    icon = <CircleAlert className="h-3.5 w-3.5 text-critical" />;
    text = 'Not saved';
    hint = `${saveError} Click to retry.`;
    tone = 'text-critical';
  } else if (saving) {
    icon = <Spinner className="h-3.5 w-3.5" />;
    text = 'Saving…';
    hint = 'Saving your changes';
  } else if (dirty) {
    icon = <CloudUpload className="h-3.5 w-3.5 text-muted" />;
    text = 'Unsaved';
    hint = 'Changes save automatically two seconds after you stop editing.';
  } else if (serverState === 'verified' && match === 'differs') {
    icon = <CircleAlert className="h-3.5 w-3.5 text-warning" />;
    text = 'Unverified · preview differs';
    hint =
      'Saved, but the result in your browser differs from the server engine for the same input. The server result is the one stored; the difference has been reported.';
    tone = 'text-warning';
  } else if (serverState === 'verified' && match === 'waiting' && rechecked) {
    // Run again and still about another input: this page and the server are not the same release.
    icon = <CircleAlert className="h-3.5 w-3.5 text-warning" />;
    text = 'Saved · reload to verify';
    hint = 'Saved. SystemCraft was updated since this page was opened; reload it to verify.';
    tone = 'text-warning';
  } else if (serverState === 'verified' && match === 'waiting') {
    icon = <Spinner className="h-3.5 w-3.5" />;
    text = 'Verifying…';
    hint = 'Comparing the server result with the one in your browser.';
  } else if (serverState === 'verified') {
    text = 'Verified';
    hint = `Saved, and the server engine gave the same result as your browser${savedAt ? ` · ${relativeTime(savedAt)}` : ''}`;
  } else if (verifying) {
    icon = <Spinner className="h-3.5 w-3.5" />;
    text = 'Verifying…';
    hint = 'The server engine is checking this version.';
  } else if (serverState === 'pending') {
    icon = <Hourglass className="h-3.5 w-3.5 text-warning" />;
    text = 'Unverified';
    hint = 'Saved, but the server engine has not verified this version yet. Click to verify.';
    action = 'verify';
  } else if (serverState === 'invalid' && emptyDesign) {
    // An empty design has no client yet, so the engine cannot compute it; that is not a problem to fix.
    text = 'Saved';
    hint = 'The design is empty. Add a component, or draft one with AI, to see results.';
  } else if (serverState === 'invalid') {
    icon = <OctagonAlert className="h-3.5 w-3.5 text-warning" />;
    text = 'Saved · has issues';
    hint = 'Saved. Fix the issues listed in the results to get a verified result.';
  }

  return (
    <Tooltip content={hint}>
      <button
        type="button"
        data-tour="save-status"
        onClick={() => void (action === 'verify' ? verifyHead() : flush())}
        aria-live="polite"
        aria-label={`Save status: ${text}. ${hint}`}
        className={cn(
          'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap transition-colors hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
          tone,
          className,
        )}
      >
        {icon}
        {text}
        {saveError && <RotateCw className="h-3 w-3" />}
        {action === 'verify' && (
          <span className="rounded border border-line px-1.5 py-px text-[11px] font-medium text-text">
            Verify
          </span>
        )}
      </button>
    </Tooltip>
  );
}

function useTick(ms: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
