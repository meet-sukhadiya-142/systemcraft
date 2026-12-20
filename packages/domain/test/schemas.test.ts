import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AppError,
  ArchitectureDoc,
  BasisRequest,
  RunRequest,
  SurgeRequest,
  SurgeScenarioRequest,
  SwapTarget,
  appErrorFromZod,
  toBasisRequest,
} from '../src/index.js';

const PROJECT_ID = 'prj_aaaaaaaaaaaaaaaa';
const VERSION_ID = 'ver_aaaaaaaaaaaaaaaa';

function i1(): ArchitectureDoc {
  return ArchitectureDoc.parse(
    JSON.parse(readFileSync(new URL('../fixtures/doc.i1.json', import.meta.url), 'utf8')),
  );
}

function docError(doc: unknown): AppError {
  const parsed = ArchitectureDoc.safeParse(doc);
  if (parsed.success) throw new Error('expected the document to be rejected');
  return appErrorFromZod(parsed.error);
}

describe('ArchitectureDoc', () => {
  it('reports more than 100 nodes as E_GRAPH_TOO_LARGE (413), ahead of a text limit', () => {
    const doc = i1();
    const template = doc.nodes[1];
    if (template === undefined) throw new Error('I1 has a gateway node');
    const nodes = Array.from({ length: 101 }, (_, index) => ({ ...template, id: `n${index}` }));
    nodes[0] = { ...template, id: 'n0', label: 'x'.repeat(61) };
    const error = docError({ ...doc, nodes });
    expect(error.code).toBe('E_GRAPH_TOO_LARGE');
    expect(error.status).toBe(413);
  });

  it('rejects duplicate node IDs with E_VALIDATION and a field pointer', () => {
    const doc = i1();
    const error = docError({ ...doc, nodes: [...doc.nodes, doc.nodes[0]] });
    expect(error.code).toBe('E_VALIDATION');
    expect(error.details.map((detail) => detail.field)).toContain(`/nodes/${doc.nodes.length}/id`);
  });

  it('points a long node label at its field with E_TEXT_LIMIT', () => {
    const doc = i1();
    const nodes = doc.nodes.map((node, index) =>
      index === 2 ? { ...node, label: 'y'.repeat(61) } : node,
    );
    const error = docError({ ...doc, nodes });
    expect(error.code).toBe('E_TEXT_LIMIT');
    expect(error.details.map((detail) => detail.field)).toEqual(['/nodes/2/label']);
  });
});

describe('SwapTarget', () => {
  it('takes queueWorker only in the edge form', () => {
    expect(SwapTarget.safeParse({ edgeId: 'app__db', target: 'queueWorker' }).success).toBe(true);
    expect(SwapTarget.safeParse({ nodeId: 'db', target: 'queueWorker' }).success).toBe(false);
    expect(SwapTarget.safeParse({ nodeId: 'db', target: 'nosql.dynamodb' }).success).toBe(true);
  });
});

describe('surge requests', () => {
  const basis = { versionId: VERSION_ID };

  it('treats 1× as an absent surge in the wire shape', () => {
    expect(SurgeRequest.safeParse({ multiplier: 1, mode: 'sustained' }).success).toBe(false);
    expect(
      SurgeRequest.safeParse({ multiplier: 3, mode: 'burst', durationSec: null }).success,
    ).toBe(false);
    expect(
      SurgeRequest.safeParse({ multiplier: 3, mode: 'sustained', durationSec: 60 }).success,
    ).toBe(false);
    expect(SurgeRequest.safeParse({ multiplier: 3, mode: 'burst', durationSec: 60 }).success).toBe(
      true,
    );
  });

  it('accepts multiplier 1 on the surge route but only a 1× basis', () => {
    const request = { projectId: PROJECT_ID, basis, multiplier: 1, mode: 'sustained' };
    expect(SurgeScenarioRequest.safeParse(request).success).toBe(true);
    const surged = { ...request, basis: { ...basis, surge: { multiplier: 2, mode: 'sustained' } } };
    expect(SurgeScenarioRequest.safeParse(surged).success).toBe(false);
  });

  it('builds the canonical basis request for every view', () => {
    const views = [
      { versionId: VERSION_ID, multiplier: 1, mode: 'burst', durationSec: 60 },
      { versionId: VERSION_ID, multiplier: 3, mode: 'sustained', durationSec: 60 },
      { versionId: VERSION_ID, multiplier: 3, mode: 'burst', durationSec: 60 },
    ] as const;
    const requests = views.map(toBasisRequest);
    expect(requests).toEqual([
      { versionId: VERSION_ID },
      { versionId: VERSION_ID, surge: { multiplier: 3, mode: 'sustained' } },
      { versionId: VERSION_ID, surge: { multiplier: 3, mode: 'burst', durationSec: 60 } },
    ]);
    for (const request of requests) {
      expect(BasisRequest.safeParse(request).success).toBe(true);
    }
  });
});

describe('RunRequest', () => {
  it('needs exactly one of versionId or doc, and a scenario only with doc', () => {
    const doc = i1();
    const scenario = { kind: 'surge', multiplier: 3, mode: 'sustained' };
    expect(RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID }).success).toBe(
      true,
    );
    expect(RunRequest.safeParse({ projectId: PROJECT_ID, doc, scenario }).success).toBe(true);
    expect(RunRequest.safeParse({ projectId: PROJECT_ID }).success).toBe(false);
    expect(
      RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID, doc }).success,
    ).toBe(false);
    expect(
      RunRequest.safeParse({ projectId: PROJECT_ID, versionId: VERSION_ID, scenario }).success,
    ).toBe(false);
  });
});

describe('AppError', () => {
  it('takes the first §4 status by default and only a listed alternative', () => {
    expect(new AppError('E_ACCESS_DENIED', 'wrong code').status).toBe(401);
    expect(new AppError('E_ACCESS_DENIED', 'no permission', { status: 403 }).status).toBe(403);
    expect(() => new AppError('E_ACCESS_DENIED', 'bad', { status: 404 })).toThrow(TypeError);
  });

  it('builds the §4 envelope only for HTTP codes', () => {
    expect(new AppError('E_NOT_FOUND', 'missing').toEnvelope()).toEqual({
      code: 'E_NOT_FOUND',
      message: 'missing',
      details: [],
      nodeId: null,
      edgeId: null,
    });
    expect(() => new AppError('E_CYCLE', 'engine issue').toEnvelope()).toThrow(TypeError);
  });
});
