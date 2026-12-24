import { describe, expect, it } from 'vitest';
import { scenarioSpecSchema } from './graph.js';
import {
  basisRequestSchema,
  candidateEventSchema,
  coveredRangeSchema,
  surgeScenarioRequestSchema,
  toBasisRequest,
} from './scenarios.js';
import kept from '../../fixtures/api/candidate-event.kept.json' with { type: 'json' };
import surge from '../../fixtures/api/scenario-surge-request.sustained-3x.json' with { type: 'json' };

const versionId = surge.basis.versionId;
const accepts = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('basis requests (CONTRACTS §3.4)', () => {
  it('omits the surge at 1× so a return to 1× is the original basis', () => {
    expect(toBasisRequest({ versionId, multiplier: 1, mode: 'burst', durationSec: 60 })).toEqual({
      versionId,
    });
  });

  it('sends a duration only with a burst', () => {
    const view = { versionId, multiplier: 3, durationSec: 60 };
    expect(toBasisRequest({ ...view, mode: 'sustained' }).surge).toEqual({
      multiplier: 3,
      mode: 'sustained',
    });
    const burst = toBasisRequest({ ...view, mode: 'burst' });
    expect(burst.surge).toEqual({ multiplier: 3, mode: 'burst', durationSec: 60 });
    expect(accepts(basisRequestSchema, burst)).toBe(true);
  });

  it.each([null, { multiplier: 1, mode: 'sustained' }, { multiplier: 21, mode: 'burst' }])(
    'rejects surge %j',
    (bad) => expect(accepts(basisRequestSchema, { versionId, surge: bad })).toBe(false),
  );

  it('refuses a surged basis on the surge route, so the surge is applied once', () => {
    const basis = { versionId, surge: { multiplier: 3, mode: 'sustained' } };
    expect(accepts(surgeScenarioRequestSchema, { ...surge, basis })).toBe(false);
    expect(accepts(surgeScenarioRequestSchema, { ...surge, multiplier: 1 })).toBe(true);
  });
});

describe('scenario specs', () => {
  it.each([
    [{ kind: 'swap', nodeId: 'db', target: 'nosql.dynamodb' }, true],
    [{ kind: 'swap', edgeId: 'app__db', target: 'queueWorker' }, true],
    [{ kind: 'swap', edgeId: 'app__db', target: 'nosql.dynamodb' }, false],
    [{ kind: 'swap', nodeId: 'app', edgeId: 'app__db', target: 'queueWorker' }, false],
    [{ kind: 'whatif', patch: { op: 'az_loss' } }, true],
    [{ kind: 'whatif', patch: { op: 'az_loss', nodeId: 'db' } }, false],
    [{ kind: 'whatif', patch: { op: 'cold_cache' } }, false],
  ])('%j → %s', (spec, valid) => expect(accepts(scenarioSpecSchema, spec)).toBe(valid));
});

describe('search records (CONTRACTS §3.5)', () => {
  it('allows no position only for a proposal outside the scope', () => {
    const outside = { ...kept, position: undefined, decision: 'rejected' };
    expect(accepts(candidateEventSchema, outside)).toBe(false);
    expect(accepts(candidateEventSchema, { ...outside, reasonCode: 'OUTSIDE_SCOPE' })).toBe(true);
  });

  it('rejects an empty covered range', () => {
    const range = { branchId: 'b', from: 2, slice: 1 };
    expect(accepts(coveredRangeSchema, { ...range, to: 2 })).toBe(false);
    expect(accepts(coveredRangeSchema, { ...range, to: 4 })).toBe(true);
  });
});
