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
  // Eén deadline voor het hele stoppen (spec achtergrondtaken, part C "Stopping"): drain, onStopping en onStopped samen. Op de
  // deadline worden lopende verbindingen verbroken.
  readonly shutdownTimeoutMs: number;
  // Start bij stop(), tegelijk met de drain (bijv. de runner van achtergrondtaken laten afronden); optioneel.
  readonly onStopping?: () => Promise<void>;
  // Na de drain en onStopping (gelukt of mislukt), uiterlijk op de deadline; altijd precies één keer, met de resttijd tot de
  // deadline: databasepools en andere bronnen sluiten; composeServer (src/core/api/server/compose.ts) geeft ze mee.
  readonly onStopped: () => Promise<void>;
  // Standaard SIGTERM (containerhost) en SIGINT (Ctrl+C); tests geven een lege lijst.
  readonly signals?: readonly NodeJS.Signals[];
}

export interface RunningServer {
  readonly port: number;
  // Idempotent: een tweede aanroep (bijv. SIGINT na SIGTERM) wacht op dezelfde afloop.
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

// Geen nieuwe verbindingen, lopende requests afmaken; de deadline verbreekt wat dan nog loopt.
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

// Een onbereikbare database mag het stoppen niet ophouden: het sluiten krijgt de resttijd tot de deadline; de fout noemt de
// hele deadline.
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

// Vangt ook een synchrone fout; wijst nooit af, zodat een vroege fout geen onverwerkte afwijzing wordt.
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

// Eén deadline (spec achtergrondtaken, part C "Stopping"): drain en onStopping tegelijk; onStopped zodra beide afgerond zijn of
// uiterlijk op de deadline. Foutvoorrang: onStopping, dan de deadline (onStopping of het sluiten niet op tijd), dan onStopped.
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

// Node-ingang; host-adapters in deploy/<host>/ gebruiken dit niet.
export async function startServer(app: Fetchable, options: ServeOptions): Promise<RunningServer> {
  // De listener vangt fouten van de app zelf af (500); node:http verwacht een functie zonder Promise.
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
