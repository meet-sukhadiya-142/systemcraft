import { describe, expect, it, vi } from 'vitest';
import { createLifecycle } from './shutdown.js';

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

describe('lifecycle', () => {
  it('runs hooks in phase order once and exits 0', async () => {
    const lifecycle = createLifecycle({ graceMs: 1000, log: () => log });
    const order: string[] = [];
    lifecycle.onShutdown('database', 'pool', () => void order.push('database'));
    lifecycle.onShutdown('http', 'fastify', () => void order.push('http'));
    lifecycle.onShutdown('sse', 'streams', () => void order.push('sse'));
    expect(lifecycle.stopping).toBe(false);

    const first = lifecycle.shutdown('SIGTERM');
    expect(lifecycle.stopping).toBe(true);
    const second = lifecycle.shutdown('SIGTERM');
    expect(await first).toBe(0);
    expect(await second).toBe(0);
    expect(order).toEqual(['sse', 'http', 'database']);
    expect(log.warn).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('ignored'));
  });

  it('keeps going when a hook fails', async () => {
    const lifecycle = createLifecycle({ graceMs: 1000, log: () => log });
    const ran = vi.fn();
    lifecycle.onShutdown('http', 'broken', () => {
      throw new Error('boom');
    });
    lifecycle.onShutdown('database', 'pool', ran);
    expect(await lifecycle.shutdown('SIGTERM')).toBe(0);
    expect(ran).toHaveBeenCalled();
  });

  it('exits 1 naming the stuck hook after the grace period', async () => {
    const lifecycle = createLifecycle({ graceMs: 50, log: () => log });
    lifecycle.onShutdown('jobs', 'runner', () => new Promise(() => undefined));
    expect(await lifecycle.shutdown('SIGTERM')).toBe(1);
    expect(log.error).toHaveBeenCalledWith({ hook: 'jobs/runner' }, expect.any(String));
  });
});

describe('graceful shutdown of a listening server', () => {
  it('lets an in-flight request finish, then refuses new connections', async () => {
    const { testApp } = await import('../testing.js');
    const { app, lifecycle } = await testApp();
    app.get('/slow', { config: { public: true } }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { done: true };
    });
    lifecycle.onShutdown('http', 'fastify', () => app.close());
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as { port: number };

    const inFlight = fetch(`http://127.0.0.1:${port}/slow`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const exitCode = lifecycle.shutdown('SIGTERM');

    const response = await inFlight;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ done: true });
    expect(await exitCode).toBe(0);
    await expect(fetch(`http://127.0.0.1:${port}/healthz`)).rejects.toThrow();
  });
});
