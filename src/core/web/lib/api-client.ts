import type { z } from 'zod';
import { safeRequestId } from '../../shared/request-id.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { clearIdleKey } from './idle-clock.ts';

// The only place with fetch (framework §5). Typed on the route contracts from src/shared: the web code imports nothing from src/api.
// Same-origin with cookie; the browser sends the CSRF headers itself (Sec-Fetch-Site), the client always sets Content-Type (ADR 0041).
// 401 → log in: createQueryClient (query.ts) and the guard (guard.ts) handle that; the client only throws ApiError.

interface AnyContract {
  readonly method: string;
  readonly path: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}

type Key<C> = C extends AnyContract ? `${C['method']} ${C['path']}` : never;
type ContractFor<C, K> = C extends AnyContract ? (K extends `${C['method']} ${C['path']}` ? C : never) : never;

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  // Only a safe short id (safeRequestId), otherwise null; never in `message` (spec foutreferentie).
  readonly requestId: string | null;

  constructor(code: string, status: number, requestId?: unknown) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = safeRequestId(requestId);
  }
}

// The reference a user passes on to support: only for a server error (≥ 500) with a valid requestId (spec
// foutreferentie, AC-6). For 4xx the error sentence itself is the explanation.
export function supportReference(error: unknown): string | null {
  return error instanceof ApiError && error.status >= 500 ? error.requestId : null;
}

function fillPath(path: string, input: Record<string, unknown>): { url: string; rest: Record<string, unknown> } {
  const used = new Set<string>();
  const url = path.replace(/:(\w+)/g, (_, name: string) => {
    used.add(name);
    return encodeURIComponent(String(input[name]));
  });
  return { url: `/api${url}`, rest: Object.fromEntries(Object.entries(input).filter(([name]) => !used.has(name))) };
}

// Reads the error body once: `code` (fallback INTERNAL_ERROR) and `requestId` (the constructor validates it).
async function apiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // No JSON (e.g. HTML from a proxy): the generic code, no requestId.
  }
  if (typeof body !== 'object' || body === null) return new ApiError('INTERNAL_ERROR', response.status);
  const code = 'code' in body && typeof body.code === 'string' ? body.code : 'INTERNAL_ERROR';
  return new ApiError(code, response.status, 'requestId' in body ? body.requestId : undefined);
}

// The response of POST /api/files (spec bestandsopslag): the same shape as SignedUpload in src/core/api/storage/port.ts,
// repeated structurally here because the web zone imports nothing from the api zone.
export interface SignedUploadTarget {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
}

// Uploads a file to a signed URL: exactly the method and headers from the response, without cookies (the URL carries the
// permission, not the session). A non-ok response throws ApiError with the code from the body, otherwise INTERNAL_ERROR.
export async function uploadFile(upload: SignedUploadTarget, file: Blob): Promise<void> {
  const response = await fetch(upload.url, {
    method: upload.method,
    credentials: 'omit',
    headers: { ...upload.headers },
    body: file,
  });
  if (!response.ok) throw await apiError(response);
}

// Version and build of the running server (GET /api/health, spec release-versie); build only if BUILD_SHA is set.
export interface BuildInfo {
  readonly version: string;
  readonly build?: string;
}

// Only a non-empty text counts as version; a build that is not a non-empty text is dropped.
function toBuildInfo(body: unknown): BuildInfo | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const version: unknown = Reflect.get(body, 'version');
  const build: unknown = Reflect.get(body, 'build');
  if (typeof version !== 'string' || version === '') return null;
  return typeof build === 'string' && build !== '' ? { version, build } : { version };
}

export function createApiClient<Contracts extends readonly AnyContract[]>() {
  async function call<K extends Key<Contracts[number]>>(
    key: K,
    input: z.input<ContractFor<Contracts[number], K>['input']>,
  ): Promise<z.output<ContractFor<Contracts[number], K>['output']>> {
    const [method = 'GET', path = '/'] = key.split(' ');
    const { url, rest } = fillPath(path, typeof input === 'object' && input !== null ? { ...input } : {});
    const query =
      method === 'GET' || method === 'DELETE'
        ? `?${new URLSearchParams(
            Object.entries(rest)
              .filter(([, value]) => value !== undefined)
              .map(([k, v]) => [k, String(v)]),
          ).toString()}`
        : '';
    const response = await fetch(`${url}${query === '?' ? '' : query}`, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      ...(query === '' ? { body: JSON.stringify(rest) } : {}),
    });
    if (!response.ok) throw await apiError(response);
    const body: unknown = await response.json();
    return unsafeCast(body, 'the server validates the output against the same contract (createApp)');
  }

  async function health(): Promise<boolean> {
    const response = await fetch('/api/health', { credentials: 'same-origin' });
    return response.ok;
  }

  // Version and build from GET /api/health for the footer of the shell (spec release-versie, addendum). Never throws: every
  // deviation (status, network, no JSON, other shape) gives null, and the shell then shows nothing.
  async function buildInfo(): Promise<BuildInfo | null> {
    try {
      const response = await fetch('/api/health', { credentials: 'same-origin' });
      if (!response.ok) return null;
      return toBuildInfo(await response.json());
    } catch {
      return null;
    }
  }

  // Local only (ADR 0043): logs in as the seed account of the role from the app's registry; elsewhere the server returns 404.
  async function devLoginAs(role: string): Promise<void> {
    const response = await fetch('/api/dev/login-as', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (!response.ok) throw await apiError(response);
    // A new session starts with a new idle time (spec idle-sign-out).
    clearIdleKey();
  }

  return { call, health, buildInfo, devLoginAs };
}
