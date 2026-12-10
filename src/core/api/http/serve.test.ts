import { afterEach, describe, expect, test, vi } from 'vitest';
import { type RunningServer, startServer } from './serve.ts';

// Graceful stop (roadmap part 7): after stop() no new connections, running requests finish, only then onStopped.

interface Gate {
  readonly started: Promise<unknown>;
  readonly markStarted: () => void;
  readonly released: Promise<unknown>;
  readonly release: () => void;
}

// A request that only answers when the test releases it, so that it is "running" at the moment of stopping.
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

const servers: RunningServer[] = [];

async function start(app: ReturnType<typeof slowApp>, overrides: { shutdownTimeoutMs?: number } = {}) {
  const onStopped = vi.fn(() => Promise.resolve());
  const server = await startServer(app, {
    host: '127.0.0.1',
    port: 0,
    shutdownTimeoutMs: overrides.shutdownTimeoutMs ?? 5000,
    onStopped,
    signals: [],
  });
  servers.push(server);
  return { server, onStopped, url: (path: string) => `http://127.0.0.1:${String(server.port)}${path}` };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map(async (server) => server.stop()));
});

describe('startServer', () => {
  test('listens on the given host and a free port', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { server, url } = await start(slowApp(gate()));

    expect(server.port).toBeGreaterThan(0);
    expect(await (await fetch(url('/'))).text()).toBe('fast');
  });

  test('a running request finishes; only then onStopped, and new connections are refused', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const slow = gate();
    const { server, onStopped, url } = await start(slowApp(slow));
    // A keep-alive connection that is idle may not hold up the stop.
    await (await fetch(url('/'))).text();

    const pending = fetch(url('/slow'));
    await slow.started;
    const stopped = server.stop();

    await expect(fetch(url('/'))).rejects.toThrow();
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('done');
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('after the timeout a hanging request is aborted and the server still stops', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const hanging = gate();
    const { server, onStopped, url } = await start(slowApp(hanging), { shutdownTimeoutMs: 50 });

    const pending = fetch(url('/slow'));
    await hanging.started;
    await server.stop();

    await expect(pending).rejects.toThrow();
    expect(onStopped).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('API: running requests aborted after 50 ms');
    hanging.release();
  });

  test('a resource that does not close holds up the stop for at most the timeout', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const server = await startServer(slowApp(gate()), {
      host: '127.0.0.1',
      port: 0,
      shutdownTimeoutMs: 50,
      onStopped: () => new Promise(() => undefined),
      signals: [],
    });

    await expect(server.stop()).rejects.toThrow('resources not closed within 50 ms');
  });

  test('stop() twice (second signal) closes the resources once', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { server, onStopped } = await start(slowApp(gate()));

    await Promise.all([server.stop(), server.stop()]);

    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('fails when the port is already in use', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { server } = await start(slowApp(gate()));

    await expect(
      startServer(slowApp(gate()), {
        host: '127.0.0.1',
        port: server.port,
        shutdownTimeoutMs: 50,
        onStopped: () => Promise.resolve(),
        signals: [],
      }),
    ).rejects.toThrow('EADDRINUSE');
  });
});
