import {
  type CreateJobRequest,
  type JobInput,
  type Me,
  type RecordingSummary,
  jobInputSchema,
} from '@systemcraft/domain';
import { Clapperboard, Play, Send, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useMe } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { Badge, Button, Dialog, EmptyState, Skeleton, Spinner } from '@/shared/ui';
import { traceIdOf, usePublishRecording, useRecordings, useSubmitJob } from './api';
import { JobStateChip } from './JobStateChip';
import { KIND_LABEL, STATUS_LABEL, errorText, fullTime } from './labels';
import { useJobState } from './sse/jobStore';

// Module 08 JOB-06 and JOB-08 (CONTRACTS §5.13): replay a verified recording into this project. The server
// re-checks the release, the question and every evidence run, then stores the result with no model call and
// no charge; any difference fails with E_REPLAY_MISMATCH and never falls back to a live call. Team sessions
// may publish a recording for judges, behind a confirmation; judge sessions see published recordings only.

export interface ReplayPickerProps {
  projectId: string;
  /** The version the replay is pinned to; the server uses the project's head without it. */
  versionId?: string | null;
  /** Viewers can see recordings but neither replay nor publish them. */
  readOnly?: boolean;
  /** Opens a job's trace, for example in the Runs tab of the AI runs panel. */
  onOpenTrace?: (traceId: string, title: string) => void;
}

/** The Judges guest session, or any session working in the Judges (demo) workspace. */
const isJudgeSession = (me: Me): boolean =>
  me.session.kind === 'guest' || me.activeWorkspace.kind === 'demo';

/**
 * The replay input when the recording alone is enough (a review). Other kinds replay only with their original
 * question, which a recording summary does not carry, so they start from their own panel.
 */
function replayInputOf(recording: RecordingSummary): JobInput | null {
  const parsed = jobInputSchema.safeParse({
    kind: recording.kind,
    replay: { recordingId: recording.recordingId },
  });
  return parsed.success ? parsed.data : null;
}

const nonce = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

interface Active {
  recording: RecordingSummary;
  jobId: string;
}

function ReplayOutcome({
  active,
  onOpenTrace,
  onDismiss,
}: {
  active: Active;
  onOpenTrace?: ReplayPickerProps['onOpenTrace'];
  onDismiss: () => void;
}) {
  const handle = useJobState(active.jobId);
  const state = handle.state;
  const { recording } = active;
  const replayed = state?.done && (state.status === 'succeeded' || state.status === 'degraded');
  const mismatch = state?.error?.code === 'E_REPLAY_MISMATCH';
  return (
    <section
      aria-label={`Replay of ${recording.label}`}
      className="flex flex-col gap-2 rounded-lg border border-line bg-page/40 p-3 text-xs"
    >
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-[13px] font-medium text-text">
          Replay of “{recording.label}”
        </h3>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss the replay" onClick={onDismiss}>
          <X className="size-4" />
        </Button>
      </div>
      <JobStateChip job={handle} />
      {replayed && (
        <p className="text-text">
          Replayed: the recorded result is now stored in this project
          {state.status === 'degraded' ? ', with its recorded outcome (Degraded)' : ''}. No model
          was called and nothing was charged.
        </p>
      )}
      {state?.done && !replayed && (
        <div role="alert" className="flex flex-col gap-1 text-critical">
          {mismatch ? (
            <>
              <p className="font-medium">The recording does not match this project.</p>
              <p className="break-words">{state.error?.message}</p>
              <p className="text-muted">Nothing was stored, and no live AI call was made.</p>
            </>
          ) : (
            <p>
              The replay ended {STATUS_LABEL[state.status].toLowerCase()}
              {state.error ? `: ${state.error.message}` : '.'}
            </p>
          )}
        </div>
      )}
      {state?.done && onOpenTrace && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => onOpenTrace(traceIdOf(active.jobId), `Replay of “${recording.label}”`)}
        >
          Open its trace
        </Button>
      )}
    </section>
  );
}

export function ReplayPicker({
  projectId,
  versionId = null,
  readOnly = false,
  onOpenTrace,
}: ReplayPickerProps) {
  const recordings = useRecordings();
  const { data: me } = useMe();
  const judge = me ? isJudgeSession(me) : true;
  const canPublish = !readOnly && !judge;
  const submit = useSubmitJob();
  const publish = usePublishRecording();
  const [active, setActive] = useState<Active | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ recordingId: string; message: string } | null>(null);
  const [confirm, setConfirm] = useState<RecordingSummary | null>(null);
  // One key per recording until a job is created, so a retried submission returns the same job.
  const keys = useRef(new Map<string, string>());

  const replay = (recording: RecordingSummary, input: JobInput) => {
    const id = recording.recordingId;
    const idempotencyKey = keys.current.get(id) ?? `replay.${id}.${nonce()}`;
    keys.current.set(id, idempotencyKey);
    const request: CreateJobRequest = {
      kind: recording.kind,
      projectId,
      ...(versionId ? { versionId } : {}),
      idempotencyKey,
      input,
    };
    setFailed(null);
    setSubmitting(id);
    submit.mutate(request, {
      onSuccess: (created) => {
        keys.current.delete(id);
        setActive({ recording, jobId: created.jobId });
      },
      onError: (error) => setFailed({ recordingId: id, message: errorText(error) }),
      onSettled: () => setSubmitting(null),
    });
  };

  const confirmPublish = () => {
    if (!confirm) return;
    publish.mutate(confirm.recordingId, {
      onSuccess: (published) => {
        toast.success(`Published “${published.label}” for judges`);
        setConfirm(null);
      },
    });
  };

  const list = () => {
    if (recordings.isPending) {
      return (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading the recordings">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      );
    }
    if (recordings.isError) {
      return (
        <EmptyState title="Could not load the recordings" className="py-8">
          {errorText(recordings.error)}
        </EmptyState>
      );
    }
    if (recordings.data.recordings.length === 0) {
      return (
        <EmptyState
          icon={<Clapperboard className="size-5" />}
          title={judge ? 'No published recordings yet' : 'No recordings yet'}
          className="py-8"
        >
          {judge
            ? 'The team publishes verified runs here for judges to replay.'
            : 'A verified live run, once recorded, can be replayed here with no model call.'}
        </EmptyState>
      );
    }
    return (
      <ul aria-label="Recordings" className="flex flex-col gap-2">
        {recordings.data.recordings.map((recording) => {
          const input = replayInputOf(recording);
          const busy = submitting === recording.recordingId;
          return (
            <li
              key={recording.recordingId}
              className="flex flex-col gap-1.5 rounded-lg border border-line p-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-medium text-text">{recording.label}</span>
                <Badge tone={recording.visibility === 'judge' ? 'info' : 'neutral'}>
                  {recording.visibility === 'judge' ? 'Published for judges' : 'Team only'}
                </Badge>
              </div>
              <p className="text-muted">
                {KIND_LABEL[recording.kind]} · release{' '}
                <span className="font-mono">{recording.release.imageId}</span> · prompts{' '}
                <span className="font-mono">{recording.release.promptVersion}</span> · recorded{' '}
                <time dateTime={recording.createdAt} title={fullTime(recording.createdAt)}>
                  {relativeTime(recording.createdAt)}
                </time>
              </p>
              {!readOnly && !input && (
                <p className="text-subtle">
                  {KIND_LABEL[recording.kind]} recordings replay with their original question: start
                  one from that panel.
                </p>
              )}
              {(!readOnly || canPublish) && (
                <div className="flex flex-wrap gap-2">
                  {!readOnly && (
                    <Button
                      size="sm"
                      variant="primary"
                      aria-label={`Replay ${recording.label}`}
                      disabled={!input || submitting !== null}
                      onClick={() => input && replay(recording, input)}
                    >
                      {busy ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
                      Replay
                    </Button>
                  )}
                  {canPublish && recording.visibility === 'team' && (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Publish ${recording.label} for judges`}
                      onClick={() => {
                        publish.reset();
                        setConfirm(recording);
                      }}
                    >
                      <Send className="size-3.5" aria-hidden /> Publish for judges
                    </Button>
                  )}
                </div>
              )}
              {failed?.recordingId === recording.recordingId && (
                <p role="alert" className="text-critical">
                  Could not start the replay: {failed.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-4 text-xs">
      <p className="text-muted">
        A replay re-checks a verified recording against this project and stores its result with no
        model call and no charge. If anything differs it fails, and it never falls back to a live
        call.
        {readOnly && ' Viewers can see the recordings but not replay them.'}
      </p>
      {active && (
        <ReplayOutcome
          active={active}
          onOpenTrace={onOpenTrace}
          onDismiss={() => setActive(null)}
        />
      )}
      {list()}
      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={confirm ? `Publish “${confirm.label}” for judges?` : 'Publish for judges?'}
        description="Judge sessions will see this recording and can replay it in their own projects. Only a recording of the running release can be published, and publishing cannot be undone here."
      >
        {publish.isError && (
          <p role="alert" className="mb-3 text-sm text-critical">
            {errorText(publish.error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant="primary" disabled={publish.isPending} onClick={confirmPublish}>
            {publish.isPending && <Spinner className="size-3.5" />}
            Publish
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
