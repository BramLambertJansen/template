import type { z } from 'zod';
import { MAX_ID_LENGTH } from '../../shared/limits.ts';
import type { Target } from './config.ts';
import { OutboundUsageError } from './errors.ts';
import type { OutboundMethod, OutboundRequest } from './types.ts';
import { buildUrl } from './url.ts';

// Call check and the request itself (spec uitgaande-client, Call). An error is an OutboundUsageError, without network
// and without a parameter value, query or header in the message.

export interface PreparedCall<E extends number> {
  readonly url: URL;
  readonly init: RequestInit;
  // Only GET, HEAD or with an idempotencyKey may an attempt be retried.
  readonly repeatable: boolean;
  readonly expect: readonly E[];
}

const METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const WITH_BODY: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH']);
// 1 up to and including MAX_ID_LENGTH visible ASCII characters.
const KEY = /^[\x21-\x7E]+$/;

const fail = (message: string): never => {
  throw new OutboundUsageError(`client.call: ${message}`);
};

function checkExpect(expect: readonly number[]): void {
  for (const status of expect) {
    if (!Number.isInteger(status) || status < 400 || status > 499 || status === 429) {
      fail('expect may only contain statuses 400–499, not 429');
    }
  }
}

function checkKey(key: string | undefined): void {
  if (key === undefined) return;
  if (key.length > MAX_ID_LENGTH || !KEY.test(key))
    fail(`idempotencyKey must be 1 up to and including ${String(MAX_ID_LENGTH)} visible ASCII characters`);
}

// JSON.stringify returns undefined for e.g. a function; the lib type says only string.
function stringify(value: unknown): string | undefined {
  return JSON.stringify(value);
}

function jsonBody(method: OutboundMethod, body: unknown): string | undefined {
  if (body === undefined) return undefined;
  if (!WITH_BODY.has(method)) fail('a body is only allowed with POST, PUT or PATCH');
  let text: string | undefined;
  try {
    text = stringify(body);
  } catch {
    return fail('the body cannot be written as JSON');
  }
  return text ?? fail('the body cannot be written as JSON');
}

function headersFor(target: Target, body: string | undefined, key: string | undefined): Headers {
  const headers = new Headers(target.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (key !== undefined) headers.set('idempotency-key', key);
  return headers;
}

export function prepareCall<S extends z.ZodType, E extends number>(
  target: Target,
  request: OutboundRequest<S, E>,
): PreparedCall<E> {
  const { method, idempotencyKey } = request;
  if (!METHODS.has(method)) fail('unknown method');
  const expect = request.expect ?? [];
  checkExpect(expect);
  checkKey(idempotencyKey);
  const body = jsonBody(method, request.body);
  const url = buildUrl(target, request);
  const headers = headersFor(target, body, idempotencyKey);
  return {
    url,
    init: { method, headers, redirect: 'manual', ...(body === undefined ? {} : { body }) },
    repeatable: method === 'GET' || method === 'HEAD' || idempotencyKey !== undefined,
    expect,
  };
}
