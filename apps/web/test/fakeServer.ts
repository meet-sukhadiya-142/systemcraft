import type {
  ArchitectureDoc,
  ConfirmedRequirement,
  ErrorEnvelope,
  GetProjectResponse,
  InputOrigins,
  SaveVersionRequest,
  SetHeadRequest,
  PutRequirementRequest,
  VersionDetail,
} from '@systemcraft/domain';
import { vi } from 'vitest';
import { fixtures } from './api';

// An in-memory stand-in for the D1 project, version, head and requirement routes (CONTRACTS §5.4, §5.5), for the
// store's edit-cycle tests. It keeps the server rules the client depends on: the parent check (409 E_STALE_PARENT with
// the head in details), the clientRev echo, the head check on PUT head, and monotonic requirement revisions.

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

function fakeId(prefix: string, n: number): string {
  let body = '';
  let rest = n;
  for (let i = 0; i < 16; i += 1) {
    body = BASE32.charAt(rest % 32) + body;
    rest = Math.floor(rest / 32);
  }
  return `${prefix}_${body}`;
}

const HASH = 'a'.repeat(64);
const NOW = '2026-12-21T09:00:00.000Z';

type StoredVersion = {
  versionId: string;
  parentId: string | null;
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;
  requirementRev: number | null;
  origin: VersionDetail['origin'];
  seq: number;
};

type Hold = { method: string; pattern: RegExp; release: Promise<void> };

export type Call = { method: string; path: string; body: unknown };

function envelope(
  status: number,
  code: ErrorEnvelope['code'],
  message: string,
  details: object[] = [],
) {
  return new Response(JSON.stringify({ code, message, details, nodeId: null, edgeId: null }), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_fakefakefakefake' },
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function cloneDoc(doc: ArchitectureDoc): ArchitectureDoc {
  return structuredClone(doc);
}

export function i1Doc(): ArchitectureDoc {
  return cloneDoc(fixtures.versionDetail.doc);
}

function requirementAt(rev: number, source: ConfirmedRequirement['source']): ConfirmedRequirement {
  return {
    rev,
    spec: {
      domain: 'commerce',
      summary: `Requirement revision ${rev}`,
      capabilities: [],
      stated: [],
      unmapped: [],
      assumptions: [],
    },
    traits: [`trait_${rev}`],
    source,
    confirmed: true,
    createdAt: NOW,
  } as unknown as ConfirmedRequirement;
}

export function createFakeServer(
  options: { doc?: ArchitectureDoc; requirementRev?: number | null } = {},
) {
  const projectId = 'prj_aaaaaaaaaaaaaaab';
  let counter = 1;
  let seq = 0;
  const versions = new Map<string, StoredVersion>();
  const requirements = new Map<number, ConfirmedRequirement>();
  let requirementPointer: number | null = options.requirementRev ?? null;
  let requirementSeq = requirementPointer ?? 0;
  /** The version sequence number at the last user requirement edit. */
  let userRequirementEditSeq = -1;
  for (let rev = 1; rev <= requirementSeq; rev += 1) {
    requirements.set(rev, requirementAt(rev, 'user'));
  }
  const holds: Hold[] = [];
  const calls: Call[] = [];

  function addVersion(
    doc: ArchitectureDoc,
    parentId: string | null,
    inputOrigins: InputOrigins,
    origin: VersionDetail['origin'] = 'user',
  ): StoredVersion {
    counter += 1;
    seq += 1;
    const version: StoredVersion = {
      versionId: fakeId('ver', counter),
      parentId,
      doc: cloneDoc(doc),
      inputOrigins,
      requirementRev: requirementPointer,
      origin,
      seq,
    };
    versions.set(version.versionId, version);
    return version;
  }

  let head = addVersion(options.doc ?? i1Doc(), null, {});

  function detail(version: StoredVersion): VersionDetail {
    return {
      versionId: version.versionId,
      projectId,
      parentId: version.parentId,
      origin: version.origin,
      doc: cloneDoc(version.doc),
      docHash: HASH,
      inputOrigins: version.inputOrigins,
      requirementRev: version.requirementRev,
      issues: [],
      state: 'verified',
      inputHash: HASH,
      runId: 'run_aaaaaaaaaaaaaaab',
      resultHash: HASH,
      jobId: null,
      createdAt: NOW,
    };
  }

  async function route(method: string, path: string, body: unknown): Promise<Response> {
    const hold = holds.find((item) => item.method === method && item.pattern.test(path));
    if (hold !== undefined) {
      holds.splice(holds.indexOf(hold), 1);
      await hold.release;
    }
    let match = /^\/api\/projects\/([^/]+)$/.exec(path);
    if (method === 'GET' && match) {
      const response: GetProjectResponse = {
        project: {
          projectId,
          name: 'Fake project',
          accessScope: 'team',
          headVersionId: head.versionId,
          createdAt: NOW,
          updatedAt: NOW,
        },
        head: {
          versionId: head.versionId,
          state: 'verified',
          runId: 'run_aaaaaaaaaaaaaaab',
          resultHash: HASH,
          origin: head.origin,
          createdAt: NOW,
        },
        requirement:
          requirementPointer === null ? null : (requirements.get(requirementPointer) ?? null),
        coverage: null,
      };
      return json(response);
    }
    match = /^\/api\/versions\/([^/]+)$/.exec(path);
    if (method === 'GET' && match) {
      const version = versions.get(match[1] ?? '');
      return version ? json(detail(version)) : envelope(404, 'E_NOT_FOUND', 'Version not found');
    }
    if (method === 'POST' && /^\/api\/projects\/[^/]+\/versions$/.test(path)) {
      const request = body as SaveVersionRequest;
      if (request.parentId !== head.versionId) {
        return envelope(
          409,
          'E_STALE_PARENT',
          `Head moved to ${head.versionId}; reload and replay your edits.`,
          [{ field: '/parentId', expected: head.versionId, actual: request.parentId }],
        );
      }
      head = addVersion(request.doc, request.parentId, request.inputOrigins);
      return json(
        {
          versionId: head.versionId,
          docHash: HASH,
          issues: [],
          clientRev: request.clientRev,
          state: 'verified',
          inputHash: HASH,
          runId: 'run_aaaaaaaaaaaaaaab',
          resultHash: HASH,
        },
        201,
      );
    }
    if (method === 'PUT' && /^\/api\/projects\/[^/]+\/head$/.test(path)) {
      const request = body as SetHeadRequest;
      if (request.expectedHeadVersionId !== head.versionId) {
        return envelope(409, 'E_HEAD_CHANGED', 'The head moved');
      }
      const target = versions.get(request.versionId);
      if (target === undefined) {
        return envelope(404, 'E_NOT_FOUND', 'Version not found');
      }
      // CONTRACTS §5.5: the requirement pointer follows the head unless a user edited it after the version left.
      const leaving = head;
      let notice: string | undefined;
      if (userRequirementEditSeq < leaving.seq) {
        requirementPointer = target.requirementRev;
      } else {
        notice = 'Your later requirement edit was kept';
      }
      head = target;
      return json({
        headVersionId: head.versionId,
        requirementRev: requirementPointer,
        ...(notice ? { notice } : {}),
      });
    }
    match = /^\/api\/projects\/[^/]+\/requirements\/(\d+)$/.exec(path);
    if (method === 'GET' && match) {
      const requirement = requirements.get(Number(match[1]));
      return requirement
        ? json(requirement)
        : envelope(404, 'E_NOT_FOUND', 'Requirement not found');
    }
    if (method === 'PUT' && /^\/api\/projects\/[^/]+\/requirement$/.test(path)) {
      const request = body as PutRequirementRequest;
      if (request.expectedRev !== requirementPointer) {
        return envelope(409, 'E_STALE_REQUIREMENT', 'The requirement changed');
      }
      requirementSeq += 1;
      const requirement = {
        ...requirementAt(requirementSeq, 'user'),
        spec: request.spec,
        traits: request.traits,
      };
      requirements.set(requirementSeq, requirement);
      requirementPointer = requirementSeq;
      userRequirementEditSeq = seq;
      return json({ requirement, coverage: null, findings: [] });
    }
    return envelope(404, 'E_NOT_FOUND', `No fake route for ${method} ${path}`);
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: url.pathname, body });
    return route(method, url.pathname, body);
  });

  return {
    projectId,
    fetch: fetchMock,
    calls,
    install() {
      vi.stubGlobal('fetch', fetchMock);
    },
    get head() {
      return detail(head);
    },
    get requirementPointer() {
      return requirementPointer;
    },
    version(versionId: string) {
      const version = versions.get(versionId);
      return version ? detail(version) : undefined;
    },
    /** The next matching request waits until `release()` is called. */
    hold(method: string, pattern: RegExp) {
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      holds.push({ method, pattern, release: released });
      return { release };
    },
    /** Another tab saves on top of the head. */
    commitExternal(change: (doc: ArchitectureDoc) => void): string {
      const doc = cloneDoc(head.doc);
      change(doc);
      head = addVersion(doc, head.versionId, head.inputOrigins);
      return head.versionId;
    },
    /** A job applied on the server (POST /api/jobs/:id/apply), optionally with a drafted requirement revision. */
    applyJob(
      change: (doc: ArchitectureDoc) => void,
      withRequirement = false,
    ): { parentVersionId: string; appliedVersionId: string } {
      const parentVersionId = head.versionId;
      if (withRequirement) {
        requirementSeq += 1;
        requirements.set(requirementSeq, requirementAt(requirementSeq, 'draft'));
        requirementPointer = requirementSeq;
      }
      const doc = cloneDoc(head.doc);
      change(doc);
      head = addVersion(doc, parentVersionId, head.inputOrigins, 'ai_draft');
      return { parentVersionId, appliedVersionId: head.versionId };
    },
  };
}

export type FakeServer = ReturnType<typeof createFakeServer>;
