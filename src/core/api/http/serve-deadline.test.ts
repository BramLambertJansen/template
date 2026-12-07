import { request as httpRequest } from 'node:http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { type RunningServer, type ServeOptions, startServer } from './serve.ts';

// Eén stopdeadline (spec achtergrondtaken, part C "Stopping"; jobs/AC-46, AC-47): echte poort op 127.0.0.1, echte timers.
// T is minstens 200 ms; de marge op de deadline is 100 ms.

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

// Een request dat pas antwoordt als de test het loslaat, zodat het "lopend" is op het moment van stoppen.
function slowApp(slow: Gate) {
  return {
    fetch: async (request: Request): Promise<Response> => {
      if (new URL(request.url).pathname !== '/slow') return new Response('snel');
      slow.markStarted();
      await slow.released;
      return new Response('klaar');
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
  // Een request dat de server afbreekt, telt als 'afgebroken', niet als onverwerkte afwijzing.
  const request = async () => {
    // Zonder keep-alive: een idle verbinding zou de drain na het request ophouden en de timing van de test vertekenen.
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
          resolve('afgebroken');
        });
      });
      outgoing.on('error', () => {
        resolve('afgebroken');
      });
      outgoing.end();
    });
    await slow.started;
    return { pending };
  };
  return { server, slow, onStopped, onStopping, request };
}

// Meet hoe lang een belofte duurt tot ze afgehandeld is, en hoe.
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

describe('jobs/AC-46: één deadline voor het hele stoppen', () => {
  test('jobs/AC-46: hangend request en hangend sluiten: stop() faalt binnen T + 100 ms met de deadlinefout, niet na 2T', async () => {
    quiet();
    const { server, request } = await start({ onStopped: NEVER });
    await request();
    await pause(0);

    const { elapsed, error } = await timed(server.stop());

    expect(message(error)).toBe(`bronnen niet gesloten binnen ${String(T)} ms`);
    expect(elapsed).toBeGreaterThanOrEqual(T - 20);
    expect(elapsed).toBeLessThan(T + MARGE);
  });

  test('jobs/AC-46: request los op T/2 en hangend sluiten: stop() faalt binnen T + 100 ms, niet na 1,5T', async () => {
    quiet();
    const { server, slow, request } = await start({ onStopped: NEVER });
    const { pending } = await request();

    const stopped = timed(server.stop());
    await pause(T / 2);
    slow.release();
    await pending;
    const { elapsed, error } = await stopped;

    expect(message(error)).toBe(`bronnen niet gesloten binnen ${String(T)} ms`);
    expect(elapsed).toBeLessThan(T + MARGE);
  });

  test('jobs/AC-46: request tot na de deadline terwijl het sluiten slaagt: onStopped één keer en stop() slaagt', async () => {
    quiet();
    const { server, onStopped, request } = await start();
    const { pending } = await request();

    const { elapsed, error } = await timed(server.stop());

    expect(error).toBeUndefined();
    expect(await pending).toBe('afgebroken');
    expect(onStopped).toHaveBeenCalledOnce();
    expect(elapsed).toBeLessThan(T + MARGE);
  });
});

describe('jobs/AC-47: onStopping naast de drain', () => {
  test('jobs/AC-47: onStopping start bij stop(), terwijl een request nog loopt en onStopped nog niet', async () => {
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
    expect(await pending).toBe('klaar');
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: onStopped wacht op onStopping als de drain eerder klaar is', async () => {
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

  test('jobs/AC-47: onStopped wacht op de drain als onStopping eerder klaar is', async () => {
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

  test('jobs/AC-47: een onStopping die vroeg faalt laat onStopped toch op de drain wachten; stop() geeft de fout van onStopping', async () => {
    quiet();
    const { server, slow, onStopped, request } = await start({
      shutdownTimeoutMs: 5000,
      onStopping: () => Promise.reject(new Error('onStopping kapot')),
    });
    const { pending } = await request();

    const stopped = timed(server.stop());
    await pause(50);
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    await pending;
    const { error } = await stopped;

    expect(onStopped).toHaveBeenCalledOnce();
    expect(message(error)).toBe('onStopping kapot');
  });

  test('jobs/AC-47: een onStopping die nooit eindigt: stop() faalt binnen T + 100 ms met de deadlinefout en onStopped is één keer aangeroepen', async () => {
    quiet();
    const { server, onStopped, onStopping } = await start({ onStopping: NEVER });

    const { elapsed, error } = await timed(server.stop());

    expect(message(error)).toBe(`bronnen niet gesloten binnen ${String(T)} ms`);
    expect(elapsed).toBeLessThan(T + MARGE);
    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: een tweede stop() roept onStopping en onStopped niet opnieuw aan en verschuift de deadline niet', async () => {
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

    expect(message(one.error)).toBe(`bronnen niet gesloten binnen ${String(T)} ms`);
    expect(message(two.error)).toBe(`bronnen niet gesloten binnen ${String(T)} ms`);
    expect(two.elapsed).toBeLessThan(T + MARGE);
    await server.stop().catch(() => undefined);
    expect(onStopping).toHaveBeenCalledOnce();
    expect(onStopped).toHaveBeenCalledOnce();
  });

  test('jobs/AC-47: zonder onStopping start onStopped na de drain, zoals voorheen', async () => {
    quiet();
    const { server, slow, onStopped, request } = await start({ shutdownTimeoutMs: 5000 });
    const { pending } = await request();

    const stopped = server.stop();
    await pause(50);
    expect(onStopped).not.toHaveBeenCalled();

    slow.release();
    expect(await pending).toBe('klaar');
    await stopped;
    expect(onStopped).toHaveBeenCalledOnce();
  });
});
