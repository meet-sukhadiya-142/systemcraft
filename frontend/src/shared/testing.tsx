import type { JobEvent, Meta } from '@systemcraft/domain';
import metaJson from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';

// Test support for every feature: a fake `/api`, a fake EventSource and a query client. Only tests import this file.

export const meta = metaJson as Meta;

/** A browser EventSource that tests drive by hand: frames, connection failures and the server closing. */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static reset() {
    FakeEventSource.instances = [];
  }
  static get latest(): FakeEventSource {
    const source = FakeEventSource.instances.at(-1);
    if (!source) throw new Error('No EventSource was opened');
    return source;
  }

  closed = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  /** One frame exactly as CONTRACTS §6 frames it: `id: <seq>`, `event: <type>`, `data: <JSON of data>`. */
  emit(event: JobEvent) {
    this.frame(event.type, JSON.stringify(event.data), String(event.seq));
  }

  frame(type: string, data: string, id: string) {
    this.dispatch(new MessageEvent(type, { data, lastEventId: id }));
  }

  /** The connection drops, or the server ends it. */
  fail() {
    this.dispatch(new Event('error'));
  }

  private dispatch(event: Event) {
    for (const listener of this.listeners.get(event.type) ?? []) listener(event);
  }
}

export interface FakeRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface FakeReply {
  status: number;
  body?: unknown;
}

export const reply = (body: unknown, status = 200): FakeReply => ({ status, body });
export const problem = (status: number, code: string, message: string): FakeReply => ({
  status,
  body: { code, message, details: [] },
});

/** A `fetch` for `vi.stubGlobal` answering from `handle`; anything unhandled is a 404 envelope. */
export function fakeApi(handle: (request: FakeRequest) => FakeReply | undefined) {
  const requests: FakeRequest[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, 'http://localhost');
    const request: FakeRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    requests.push(request);
    const answer = handle(request) ?? problem(404, 'E_NOT_FOUND', `No route ${request.path}`);
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  const calls = (method: string, path: string) =>
    requests.filter((r) => r.method === method && r.path === path);
  return { fetch, requests, calls };
}

export function testClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.meta, meta);
  return client;
}

export const wrapper = (client: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    );
  };

export const renderWithClient = (ui: ReactNode, client = testClient()) =>
  render(ui, { wrapper: wrapper(client) });
