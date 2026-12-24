import type { NodeSpec, ValidResult } from '@systemcraft/domain';
import { ArrowRight, ChevronDown, FlaskConical, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { ceiling, ExplainNumber, setPreviewFailure, usePreview } from '@/features/results';
import { ms } from '@/shared/format';
import { Button, Popover } from '@/shared/ui';
import { slowestLatency } from './busiest';
import { Survival } from './FailureDialog';
import { FixMenu } from './FixMenu';
import { effectsOf, failureTitle } from './failures';
import { loadLabel } from './load';
import { useScenarios } from './store';

export interface FailureStripProps {
  labelOf: (nodeId: string) => string;
  /** The component to offer changes for; none for viewers. */
  nodeToFix?: ((nodeId: string) => NodeSpec | undefined) | undefined;
}

/** The failure on the canvas, what it did to the design, and the way back. */
export function FailureStrip({ labelOf, nodeToFix }: FailureStripProps) {
  const { failure, result, intact, input } = usePreview();
  const load = useScenarios((s) => s.load);
  if (!failure) return null;
  // Until the engine has answered for this test, the result on screen belongs to the healthy design.
  const failed = result?.valid && input?.scenario?.kind === 'whatif' ? result : null;
  const effects = failed ? effectsOf(failed, labelOf) : [];
  const node = failure.op === 'az_loss' ? undefined : nodeToFix?.(failure.nodeId);
  return (
    <section
      aria-label="Failure test"
      className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-warning/40 bg-warning/10 px-3 py-2 text-xs"
    >
      <span className="flex items-center gap-1.5 font-medium text-text">
        <FlaskConical className="size-3.5 text-warning" aria-hidden />
        Failure test at {loadLabel(load)}: {failureTitle(failure, labelOf)}
      </span>
      {failed && (
        <>
          <Part title="Keeps working">
            <Survival result={failed} />
          </Part>
          <Part title="System maximum">
            <Change
              before={intact && ceiling(intact.ceilings.systemMaxRps)}
              after={ceiling(failed.ceilings.systemMaxRps)}
              pointer="/ceilings/systemMaxRps"
              label="System maximum during the failure"
            />
          </Part>
          <Part title="Slowest latency">
            <Change
              before={intact && latency(intact)}
              after={latency(failed)}
              pointer={slowestLatency(failed).pointer}
              label="Slowest latency during the failure"
            />
          </Part>
          {effects.length > 0 && (
            <Popover
              align="start"
              className="w-96 max-w-[90vw] p-3"
              trigger={
                <Button size="sm" variant="ghost">
                  What happened <ChevronDown className="size-3.5" aria-hidden />
                </Button>
              }
            >
              <ul className="list-disc space-y-1.5 pl-4 text-xs text-text">
                {effects.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </Popover>
          )}
        </>
      )}
      {node && <FixMenu node={node} />}
      <span className="text-muted">Your design and its cost are unchanged.</span>
      <Button size="sm" className="ml-auto" onClick={() => setPreviewFailure(null)}>
        <RotateCcw className="size-3.5" aria-hidden /> Reset
      </Button>
    </section>
  );
}

const latency = (result: ValidResult) => ms(slowestLatency(result).e2eMs);

function Change({
  before,
  after,
  pointer,
  label,
}: {
  before: string | null;
  after: string;
  pointer: string;
  label: string;
}) {
  return (
    <>
      {before && before !== after && (
        <>
          <span className="font-mono text-muted tabular-nums">{before}</span>
          <ArrowRight className="size-3 text-muted" aria-label="to" />
        </>
      )}
      <ExplainNumber
        pointer={pointer}
        label={`${label} ${after}`}
        className="font-medium text-text"
      >
        {after}
      </ExplainNumber>
      {before === after && <span className="text-muted">unchanged</span>}
    </>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <span className="flex items-center gap-1.5">
    <span className="text-subtle">{title}</span>
    {children}
  </span>
);
