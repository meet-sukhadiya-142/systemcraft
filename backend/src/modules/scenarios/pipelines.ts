import type { JobOutcome, Pipeline, SearchResult } from '@systemcraft/domain';
import { cheaperDesign, winnerProposal } from '@systemcraft/optimizer';

// Module 12: the two search jobs that make no model call (CONTRACTS §8 "Search port"). `alternatives` is G10, "could this
// be cheaper?"; `continue` runs the next slice of an unfinished search.

const outcomeOf = (search: SearchResult): JobOutcome => ({
  status: search.status === 'INCOMPLETE' ? 'degraded' : 'succeeded',
  result: { type: 'search', id: search.coverageId },
  search,
  ...(search.status === 'INCOMPLETE'
    ? { error: { code: 'E_DEADLINE', message: search.reason } }
    : {}),
});

const noBaseline: JobOutcome = {
  status: 'failed',
  result: null,
  error: { code: 'E_VALIDATION', message: 'The search has no design to start from.' },
};

const alternatives: Pipeline = async function* (job, deps) {
  if (!job.baseline) return noBaseline;
  yield {
    type: 'stage',
    data: { stage: 'search', label: 'Looking for a cheaper design', index: 1, total: 1 },
  };
  const { runId, result } = await deps.engine.getRun(job.baseline.runId);
  const { inputHash, resultHash } = result;
  const scope = await deps.optimizer.declareScope({ runId, inputHash, resultHash, result }, {});
  const { result: search, summary } = await deps.optimizer.search(scope).done;
  const { alternative, gapMicroUsd } = cheaperDesign(result, summary);
  yield {
    type: 'gate',
    data: {
      gate: 'G10',
      status: alternative ? 'warn' : 'pass',
      details: alternative
        ? [
            {
              code: summary.status === 'OPTIMAL' ? 'LOWEST_COST' : 'CHEAPER_DESIGN',
              message:
                gapMicroUsd === null
                  ? `A design that meets the targets costs ${alternative.costMicroUsd} micro-USD a month.`
                  : `A verified design changes the monthly cost by ${-gapMicroUsd} micro-USD.`,
            },
          ]
        : [],
    },
  };
  return outcomeOf(search);
};

const continued: Pipeline = async function* (job, deps) {
  if (!job.baseline) return noBaseline;
  yield {
    type: 'stage',
    data: { stage: 'search', label: 'Continuing the search', index: 1, total: 1 },
  };
  const { scope, continuation, startedBy } = await deps.optimizer.resumable();
  const { result: search, summary } = await deps.optimizer.search(scope, continuation).done;
  if (search.status !== 'OPTIMAL' || startedBy !== 'architect') return outcomeOf(search);

  const { result } = await deps.engine.getRun(job.baseline.runId);
  const winner = await deps.engine.getRun(search.winnerRunId);
  const proposal = winnerProposal(
    job,
    scope,
    summary,
    result,
    { runId: winner.runId, doc: winner.input.doc },
    deps.bundles,
  );
  if (proposal) {
    const proposalId = await deps.store.saveProposal(proposal);
    yield { type: 'partial_result', data: { kind: 'proposal', ref: proposalId } };
  }
  return outcomeOf(search);
};

export const searchPipelines = { alternatives, continue: continued };
