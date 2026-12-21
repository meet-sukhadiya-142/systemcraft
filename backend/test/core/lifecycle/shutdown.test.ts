import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import {
  createLifecycle,
  createShutdown,
  type ShutdownStep,
} from '../../../src/core/lifecycle/shutdown.js';
import { buildTestApp } from '../../support/app.js';

// PLT-11 graceful shutdown: the sequence runs once and in order, a second signal never restarts it, a step that never
// finishes ends the process with exit 1 after SHUTDOWN_GRACE_MS, and on a real listening server an in-flight request
// completes while new connections are refused.

const silent = pino({ level: 'silent' });

function harness(steps: ShutdownStep[], graceMs = 2_000) {
  const lifecycle = createLifecycle();
  const exits: number[] = [];
  const shutdown = createShutdown({
    lifecycle,
    steps,
    graceMs,
    log: silent,
    exit: (code) => exits.push(code),
  });
  return { lifecycle, exits, shutdown };
}

describe('PLT-11 shutdown sequence', () => {
  it('marks the process stopping first, runs the steps once in order and exits 0', async () => {
    const order: string[] = [];
    const { lifecycle, exits, shutdown } = harness(
      ['close HTTP', 'drain the pool', 'close the database'].map((name) => ({
        name,
        run: async () => {
          order.push(`${name} (stopping=${String(lifecycle.stopping)})`);
        },
      })),
    );
    expect(lifecycle.stopping).toBe(false);
    const first = shutdown('SIGTERM');
    const second = shutdown('SIGINT');
    await Promise.all([first, second]);
    expect(order).toEqual([
      'close HTTP (stopping=true)',
      'drain the pool (stopping=true)',
      'close the database (stopping=true)',
    ]);
    expect(exits).toEqual([0]);
  });

  it('exits 1 after the grace period when a step never finishes', async () => {
    const { exits, shutdown } = harness(
      [{ name: 'close HTTP', run: () => new Promise<void>(() => undefined) }],
      150,
    );
    void shutdown('SIGTERM');
    await sleep(400);
    expect(exits).toEqual([1]);
  });

  it('keeps going after a failed step, then exits 1', async () => {
    const ran: string[] = [];
    const { exits, shutdown } = harness([
      { name: 'close HTTP', run: () => Promise.reject(new Error('boom')) },
      { name: 'close the database', run: async () => void ran.push('database') },
    ]);
    await shutdown('SIGTERM');
    expect(ran).toEqual(['database']);
    expect(exits).toEqual([1]);
  });
});

describe('PLT-11 on a listening server', () => {
  it('finishes an in-flight request with 200, refuses new connections and exits 0', async () => {
    const lifecycle = createLifecycle();
    const { app } = await buildTestApp({ lifecycle });
    app.get('/slow-test-route', { config: { public: true } }, async () => {
      await sleep(400);
      return { finished: true };
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const exits: number[] = [];
    const shutdown = createShutdown({
      lifecycle,
      steps: [{ name: 'close HTTP', run: () => app.close() }],
      graceMs: 3_000,
      log: silent,
      exit: (code) => exits.push(code),
    });

    const inFlight = fetch(`http://127.0.0.1:${port}/slow-test-route`);
    await sleep(100);
    const done = shutdown('SIGTERM');
    await sleep(50);

    const refused = await new Promise<string>((resolve) => {
      const socket = connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolve('connected');
      });
      socket.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? 'error'));
    });
    expect(refused).toBe('ECONNREFUSED');

    const response = await inFlight;
    expect(response.status).toBe(200);
    expect(response.headers.get('connection')).toBe('close');
    expect(await response.json()).toEqual({ finished: true });
    await done;
    expect(exits).toEqual([0]);
  });
});
