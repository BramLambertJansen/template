import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

// Only for test files (dependency-cruiser: testing-alleen-in-tests; R-EXC-07): a local fake partner, a real HTTP server
// on 127.0.0.1 with recorded responses. Own code and database stay real; only the partner is imitated.

export interface FakeResponse {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  readonly body?: string | Uint8Array;
  readonly delayMs?: number;
  // Sends status and headers right away, the body only after this delay (a body that hangs).
  readonly bodyDelayMs?: number;
  // Breaks the connection without a response.
  readonly destroy?: boolean;
}

// Key `'METHODE /pad'` (path without query); a sequence: the last one repeats. Unknown key: 404 without a body.
export type FakeRoutes = Readonly<Record<string, FakeResponse | readonly FakeResponse[]>>;

export interface FakeRequest {
  readonly method: string;
  // Path with query, as the partner sees it.
  readonly path: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
  // `performance.now()` on arrival (before reading the body): for timing between attempts.
  readonly at: number;
}

export interface FakePartner {
  // Origin without a trailing `/`, e.g. `http://127.0.0.1:41234`.
  readonly url: string;
  readonly calls: (key: string) => number;
  readonly requests: readonly FakeRequest[];
  readonly close: () => Promise<void>;
}

function isList(entry: FakeResponse | readonly FakeResponse[]): entry is readonly FakeResponse[] {
  return Array.isArray(entry);
}

function pick(entry: FakeResponse | readonly FakeResponse[] | undefined, index: number): FakeResponse {
  if (entry === undefined) return { status: 404 };
  if (!isList(entry)) return entry;
  return entry[Math.min(index, entry.length - 1)] ?? { status: 404 };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf8');
}

function respond(response: ServerResponse, answer: FakeResponse): void {
  if (answer.destroy === true) {
    response.socket?.destroy();
    return;
  }
  const headers: Record<string, string> = { ...answer.headers };
  let payload: string | Uint8Array = '';
  if (answer.json !== undefined) {
    payload = JSON.stringify(answer.json);
    headers['content-type'] ??= 'application/json';
  } else if (answer.body !== undefined) {
    payload = answer.body;
  }
  response.writeHead(answer.status ?? 200, headers);
  if (answer.bodyDelayMs === undefined) {
    response.end(payload);
    return;
  }
  response.flushHeaders();
  setTimeout(() => {
    if (!response.destroyed) response.end(payload);
  }, answer.bodyDelayMs);
}

export async function startFakePartner(routes: FakeRoutes): Promise<FakePartner> {
  const counts = new Map<string, number>();
  const requests: FakeRequest[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((request, response) => {
    void (async () => {
      const at = performance.now();
      const body = await readBody(request);
      const path = request.url ?? '/';
      const key = `${request.method ?? 'GET'} ${path.split('?')[0] ?? path}`;
      const index = counts.get(key) ?? 0;
      counts.set(key, index + 1);
      requests.push({ method: request.method ?? 'GET', path, headers: { ...request.headers }, body, at });
      const answer = pick(routes[key], index);
      if (answer.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, answer.delayMs));
      if (!response.destroyed) respond(response, answer);
    })();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') throw new Error('startFakePartner: no TCP address');
  const { port } = address;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    calls: (key) => counts.get(key) ?? 0,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((error) => {
          if (error === undefined) resolve();
          else reject(error);
        });
      }),
  };
}
