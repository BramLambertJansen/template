import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getRequestListener } from '@hono/node-server';
import { onProcessSignal } from '../env.ts';

interface Fetchable {
  fetch: (request: Request) => Response | Promise<Response>;
}

export interface ServeOptions {
  readonly host: string;
  readonly port: number;
  // One deadline for the whole stop (spec achtergrondtaken, part C "Stopping"): drain, onStopping and onStopped
  // together. At the deadline, running connections are cut.
  readonly shutdownTimeoutMs: number;
  // Starts at stop(), together with the drain (e.g. letting the runner of background jobs finish); optional.
  readonly onStopping?: () => Promise<void>;
  // After the drain and onStopping (succeeded or failed), at the latest at the deadline; always exactly once, with the
  // time left until the deadline: close database pools and other resources; composeServer
  // (src/core/api/server/compose.ts) passes them.
  readonly onStopped: () => Promise<void>;
  // By default SIGTERM (container host) and SIGINT (Ctrl+C); tests pass an empty list.
  readonly signals?: readonly NodeJS.Signals[];
}

export interface RunningServer {
  readonly port: number;
  // Idempotent: a second call (e.g. SIGINT after SIGTERM) waits for the same outcome.
  readonly stop: () => Promise<void>;
}

const DEFAULT_SIGNALS: readonly NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];

function listen(server: Server, options: ServeOptions): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      const address: AddressInfo | string | null = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : options.port);
    });
  });
}

// No new connections, finish running requests; the deadline cuts whatever is still running then.
function drain(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeIdleConnections();
  });
}

function deadlineError(shutdownTimeoutMs: number): Error {
  return new Error(`bronnen niet gesloten binnen ${String(shutdownTimeoutMs)} ms`);
}

// An unreachable database may not hold up the stop: closing gets the time left until the deadline; the error names the
// whole deadline.
async function closeWithin(close: () => Promise<void>, restMs: number, shutdownTimeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      resolve('timeout');
    }, restMs);
  });
  try {
    const outcome = await Promise.race([close().then(() => 'closed' as const), timedOut]);
    if (outcome === 'timeout') throw deadlineError(shutdownTimeoutMs);
  } finally {
    clearTimeout(timer);
  }
}

type Outcome = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

// Also catches a synchronous error; never rejects, so an early error does not become an unhandled rejection.
async function settle(run: () => Promise<void>): Promise<Outcome> {
  try {
    await run();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

interface Deadline {
  readonly reached: Promise<'deadline'>;
  readonly restMs: () => number;
  readonly cancel: () => void;
}

function startDeadline(timeoutMs: number, onReached: () => void): Deadline {
  const end = performance.now() + timeoutMs;
  let timer: NodeJS.Timeout | undefined;
  const reached = new Promise<'deadline'>((resolve) => {
    timer = setTimeout(() => {
      onReached();
      resolve('deadline');
    }, timeoutMs);
  });
  return {
    reached,
    restMs: () => Math.max(0, end - performance.now()),
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

// One deadline (spec achtergrondtaken, part C "Stopping"): drain and onStopping together; onStopped once both have
// finished or at the latest at the deadline. Error precedence: onStopping, then the deadline (onStopping or closing not
// in time), then onStopped.
async function stopOnce(server: Server, options: ServeOptions): Promise<void> {
  const timeoutMs = options.shutdownTimeoutMs;
  let drained = false;
  const deadline = startDeadline(timeoutMs, () => {
    if (drained) return;
    console.warn(`API: lopende requests na ${String(timeoutMs)} ms afgebroken`);
    server.closeAllConnections();
  });
  const draining = drain(server).then(() => {
    drained = true;
  });
  const { onStopping } = options;
  let stopping: Outcome | undefined;
  const stoppingDone =
    onStopping === undefined
      ? undefined
      : settle(onStopping).then((outcome) => {
          stopping = outcome;
        });
  try {
    await Promise.race([Promise.all([draining, stoppingDone]), deadline.reached]);
  } finally {
    deadline.cancel();
  }
  const closing = await settle(async () => closeWithin(options.onStopped, deadline.restMs(), timeoutMs));
  if (stopping?.ok === false) throw stopping.error;
  if (onStopping !== undefined && stopping === undefined) throw deadlineError(timeoutMs);
  if (!closing.ok) throw closing.error;
}

function shutdown(server: Server, options: ServeOptions): () => Promise<void> {
  let stopping: Promise<void> | undefined;
  return () => {
    stopping ??= stopOnce(server, options);
    return stopping;
  };
}

// Node entry; host adapters in deploy/<host>/ do not use this.
export async function startServer(app: Fetchable, options: ServeOptions): Promise<RunningServer> {
  // The listener catches errors of the app itself (500); node:http expects a function without a Promise.
  const listener = getRequestListener(app.fetch);
  const server = createServer((request, response) => {
    void listener(request, response);
  });
  const port = await listen(server, options);
  const stop = shutdown(server, options);
  for (const signal of options.signals ?? DEFAULT_SIGNALS) {
    onProcessSignal(signal, async () => {
      console.info(`API: ${signal} ontvangen, stoppen`);
      await stop();
    });
  }
  console.info(`API op http://${options.host}:${String(port)}`);
  return { port, stop };
}
