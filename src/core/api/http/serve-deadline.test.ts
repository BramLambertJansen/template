import { request as httpRequest } from 'node:http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { type RunningServer, type ServeOptions, startServer } from './serve.ts';

// One stop deadline (spec achtergrondtaken, part C "Stopping"; jobs/AC-46, AC-47): real port on 127.0.0.1, real timers.
// T is at least 200 ms; the margin on the deadline is 100 ms.

const T = 300;
const MARGE = 100;

interface Gate {
  readonly started: Promise<unknown>;
  readonly markStarted: () => void;
  readonly released: Promise<unknown>;
  readonly release: () => void;
}

function gate(): Gate {
  const started = Promise.withResolvers();
  const released = Promise.withResolvers();
  return {
    started: started.promise,
    markStarted: () => {
      started.resolve(undefined);
    },
    released: released.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
}

// A request that only answers when the test releases it, so that it is "running" at the moment of stopping.
function slowApp(slow: Gate) {
  return {
    fetch: async (request: Request): Promise<Response> => {
      if (new URL(request.url).pathname !== '/slow') return new Response('fast');
      slow.markStarted();
      await slow.released;
      return new Response('done');
    },
  };
}

const NEVER = (): Promise<void> => new Promise(() => undefined);
const pause = async (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const servers: RunningServer[] = [];
const gates: Gate[] = [];

interface StartOverrides {
  readonly shutdownTimeoutMs?: number;
  readonly onStopped?: () => Promise<void>;
  readonly onStopping?: () => Promise<void>;
}

async function start(overrides: StartOverrides = {}) {
  const slow = gate();
  gates.push(slow);
  const onStopped = vi.fn(overrides.onStopped ?? (() => Promise.resolve()));
  const onStopping = overrides.onStopping === undefined ? undefined : vi.fn(overrides.onStopping);
  const options: ServeOptions = {
    host: '127.0.0.1',
    port: 0,
    shutdownTimeoutMs: overrides.shutdownTimeoutMs ?? T,
    onStopped,
    ...(onStopping === undefined ? {} : { onStopping }),
    signals: [],
  };
  const server = await startServer(slowApp(slow), options);
  servers.push(server);
  const url = (path: string) => `http://127.0.0.1:${String(server.port)}${path}`;
  // A request that the server aborts counts as 'afgebroken', not as an unhandled rejection.
  const request = async () => {
    // Without keep-alive: an idle connection would hold up the drain after the request and skew the timing of the test.
    const pending = new Promise<string>((resolve) => {
      const outgoing = httpRequest(url('/slow'), { agent: false, headers: { connection: 'close' } }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          resolve(body);
        });
        response.on('error', () => {
          resolve('aborted');
        });
      });
      outgoing.on('error', () => {
        resolve('aborted');
      });
      outgoing.end();
    });
    await slow.started;
    return { pending };
  };
  return { server, slow, onStopped, onStopping, request };
}

// Measures how long a promise takes until it settles, and how.
async function timed(promise: Promise<void>): Promise<{ elapsed: number; error: unknown }> {
  const t0 = performance.now();
  const outcome = await promise.then(
    () => ({ error: undefined }),
    (error: unknown) => ({ error }),
  );
  return { elapsed: performance.now() - t0, error: outcome.error };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const g of gates.splice(0)) g.release();
  await Promise.allSettled(servers.splice(0).map(async (server) => server.stop()));
});

function quiet() {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

describe('jobs/AC-46: one deadline for the whole stop', () => {
  test('jobs/AC-46: hanging request and hanging close: stop() fails within T + 100 ms with the deadline error, not after 2T', async () => {
    quiet();
    const { server, request } = await start({ onStopped: NEVER });
    await request();
    await pause(0);

    const { elapsed, error } = await timed(server.stop());

    expect(message(error)).toBe(`resources not closed within ${String(T)} ms`);
    expect(elapsed).toBeGreaterThanOrEqual(T - 20);
    expect(elapsed).toBeLessThan(T + MARGE);
  });

  test('jobs/AC-46: request released at T/2 and hanging close: stop() fails within T + 100 ms, not after 1,5T', async () => {
    quiet();
    const { server, slow, request } = await start({ onStopped: NEVER });
    const { pending } = await request();

    const stopped = timed(server.stop());
    await pause(T / 2);
    slow.release();
    await pending;
    const { elapsed, error } = await stopped;

    expect(message(error)).toBe(`resources not closed within ${String(T)} ms`);
    expect(elapsed).toBeLessThan(T + MARGE);
  });

  test('jobs/AC-46: request until after the deadline while closing succeeds: onStopped once and stop() succeeds', async () => {
    quiet();
    const { server, onStopped, request } = await start();
    const { pending } = await request();

    const { elapsed, error } = await timed(server.stop());

    expect(error).toBeUndefined();
    expect(await pending).toBe('aborted');
    expect(onStopped).toHaveBeenCalledOnce();
    expect(elapsed).toBeLessThan(T + MARGE);
  });
});

describe('jobs/AC-47: onStopping next to the drain', () => {
  test('jobs/AC-47: onStopping starts at stop(), while a request is still running and onStopped has not started yet', async () => {
    quiet();
    const { server, slow, onStopped, onStopping, request } = await start({
      shutdownTimeoutMs: 5000,
      onStopping: () => Promise.resolve(),
    });
    const { pending } = await request();

    const stopped = server.stop();
    await pause(50);

    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    expect(await pending).toBe('done');
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: onStopped waits for onStopping when the drain finishes first', async () => {
    quiet();
    const stopping = gate();
    const { server, slow, onStopped, request } = await start({
      shutdownTimeoutMs: 5000,
      onStopping: async () => {
        await stopping.released;
      },
    });
    const { pending } = await request();

    const stopped = server.stop();
    slow.release();
    await pending;
    await pause(50);
    expect(onStopped).not.toHaveBeenCalled();

    stopping.release();
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: onStopped waits for the drain when onStopping finishes first', async () => {
    quiet();
    const { server, slow, onStopped, onStopping, request } = await start({
      shutdownTimeoutMs: 5000,
      onStopping: () => Promise.resolve(),
    });
    const { pending } = await request();

    const stopped = server.stop();
    await pause(50);
    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    await pending;
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: an onStopping that fails early still makes onStopped wait for the drain; stop() returns the error of onStopping', async () => {
    quiet();
    const { server, slow, onStopped, request } = await start({
      shutdownTimeoutMs: 5000,
      onStopping: () => Promise.reject(new Error('onStopping broken')),
    });
    const { pending } = await request();

    const stopped = timed(server.stop());
    await pause(50);
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    await pending;
    const { error } = await stopped;

    expect(onStopped).toHaveBeenCalledOnce();
    expect(message(error)).toBe('onStopping broken');
  });

  test('jobs/AC-47: an onStopping that never ends: stop() fails within T + 100 ms with the deadline error and onStopped is called once', async () => {
    quiet();
    const { server, onStopped, onStopping } = await start({ onStopping: NEVER });

    const { elapsed, error } = await timed(server.stop());

    expect(message(error)).toBe(`resources not closed within ${String(T)} ms`);
    expect(elapsed).toBeLessThan(T + MARGE);
    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: a second stop() does not call onStopping and onStopped again and does not move the deadline', async () => {
    quiet();
    const { server, onStopped, onStopping } = await start({ onStopping: NEVER });

    const t0 = performance.now();
    const first = timed(server.stop());
    await pause(T / 2);
    const second = server.stop().then(
      () => ({ elapsed: performance.now() - t0, error: undefined }),
      (error: unknown) => ({ elapsed: performance.now() - t0, error }),
    );
    const [one, two] = await Promise.all([first, second]);

    expect(message(one.error)).toBe(`resources not closed within ${String(T)} ms`);
    expect(message(two.error)).toBe(`resources not closed within ${String(T)} ms`);
    expect(two.elapsed).toBeLessThan(T + MARGE);
    await server.stop().catch(() => undefined);
    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: without onStopping, onStopped starts after the drain, as before', async () => {
    quiet();
    const { server, slow, onStopped, request } = await start({ shutdownTimeoutMs: 5000 });
    const { pending } = await request();

    const stopped = server.stop();
    await pause(50);
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    expect(await pending).toBe('done');
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });
});
