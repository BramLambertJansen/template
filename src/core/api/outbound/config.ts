import { isIP } from 'node:net';
import {
  OUTBOUND_BUDGET_MAX_MS,
  OUTBOUND_BUDGET_MS,
  OUTBOUND_MAX_ATTEMPTS,
  OUTBOUND_MAX_ATTEMPTS_MAX,
  OUTBOUND_MAX_RESPONSE_BYTES,
  OUTBOUND_TIMEOUT_MAX_MS,
  OUTBOUND_TIMEOUT_MS,
} from '../../shared/limits.ts';
import { OutboundConfigError } from './errors.ts';
import { writeOutboundLine } from './log.ts';
import type { OutboundConfig, OutboundLog } from './types.ts';

// Startup check of createOutboundClient (spec uitgaande-client, Startup). Every error is an OutboundConfigError.

export interface Target {
  readonly name: string;
  // Origin of baseUrl, e.g. `https://api.partner.nl`.
  readonly origin: string;
  // Path prefix of baseUrl without a trailing `/`; empty without a prefix.
  readonly prefix: string;
  // The fixed headers of the app; copied per call.
  readonly headers: Headers;
  readonly timeoutMs: number;
  readonly budgetMs: number;
  readonly maxAttempts: number;
  readonly maxResponseBytes: number;
  readonly log: OutboundLog;
}

const NAME = /^[a-z][a-z0-9-]*$/;

// Refused headers: set by the client itself, per connection (RFC 9110 §7.6.1, plus Transfer-Encoding and Proxy-*) or
// naming another method (X-HTTP-Method-Override, X-HTTP-Method, X-Method-Override). Compared with `_` read as `-`.
const FORBIDDEN_HEADERS = new Set([
  'idempotency-key',
  'content-type',
  'content-length',
  'host',
  'connection',
  'proxy-connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-http-method-override',
  'x-http-method',
  'x-method-override',
]);

const fail = (message: string): never => {
  throw new OutboundConfigError(`createOutboundClient: ${message}`);
};

// `new URL('https://' + h).hostname`; null if that fails.
function normalizeHost(host: string): string | null {
  try {
    return new URL(`https://${host}`).hostname;
  } catch {
    return null;
  }
}

// Exact host names: no scheme, port, path, userinfo or `*`; normalized afterwards.
const NOT_A_HOSTNAME = /[*/@?#\\]|:\d*$/;

// Also used by registerIntegrations (spec koppelingsregister): the hosts are in the registry.
export function allowedHosts(hosts: readonly string[]): ReadonlySet<string> {
  if (hosts.length === 0) fail('hosts is empty');
  return new Set(
    hosts.map((host) => {
      const normalized = normalizeHost(host);
      if (normalized === null || NOT_A_HOSTNAME.test(host)) fail('hosts contains a scheme, port, `*` or invalid name');
      return normalized ?? '';
    }),
  );
}

function parseBaseUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return fail('baseUrl is not a valid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail('baseUrl must be http: or https:');
  if (url.search !== '' || url.hash !== '' || baseUrl.includes('?') || baseUrl.includes('#')) {
    fail('baseUrl may not have a query or hash');
  }
  if (url.username !== '' || url.password !== '') fail('baseUrl may not have userinfo');
  return url;
}

function isLocalHost(hostname: string): boolean {
  const host = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  return isIP(bare) !== 0 || bare === 'localhost' || bare.endsWith('.localhost');
}

function checkTarget(config: OutboundConfig, url: URL): void {
  const hosts = allowedHosts(config.hosts);
  if (!hosts.has(normalizeHost(url.hostname) ?? '')) fail('the host of baseUrl is not in hosts');
  if (config.appEnv === 'local' || config.appEnv === 'test') return;
  if (url.protocol !== 'https:') fail('outside local and test only https:');
  if (isLocalHost(url.hostname)) fail('outside local and test no IP address or localhost');
}

// The names are checked on the built object, so the check sees exactly what is sent; it gives them in lower case.
function fixedHeaders(headers: Readonly<Record<string, string>>): Headers {
  let built: Headers;
  try {
    built = new Headers(headers);
  } catch {
    return fail('headers contains an invalid name or value');
  }
  for (const name of built.keys()) {
    const compared = name.replaceAll('_', '-');
    if (FORBIDDEN_HEADERS.has(compared) || compared.startsWith('proxy-'))
      fail('headers contains a header that is not allowed');
  }
  return built;
}

// A limit is an integer from 1 up to and including the hard limit; without a value the default.
function limit(value: number | undefined, fallback: number, max: number): number {
  const chosen = value ?? fallback;
  if (!Number.isInteger(chosen) || chosen < 1 || chosen > max)
    fail('a limit lies outside 1 up to and including the hard limit');
  return chosen;
}

export function resolveConfig(config: OutboundConfig): Target {
  if (!NAME.test(config.name)) fail('name must match /^[a-z][a-z0-9-]*$/');
  const url = parseBaseUrl(config.baseUrl);
  checkTarget(config, url);
  const headers = fixedHeaders(config.headers ?? {});
  const timeoutMs = limit(config.timeoutMs, OUTBOUND_TIMEOUT_MS, OUTBOUND_TIMEOUT_MAX_MS);
  const budgetMs = limit(config.budgetMs, OUTBOUND_BUDGET_MS, OUTBOUND_BUDGET_MAX_MS);
  if (timeoutMs > budgetMs) fail('timeoutMs is greater than budgetMs');
  return {
    name: config.name,
    origin: url.origin,
    prefix: url.pathname.replace(/\/+$/, ''),
    headers,
    timeoutMs,
    budgetMs,
    maxAttempts: limit(config.maxAttempts, OUTBOUND_MAX_ATTEMPTS, OUTBOUND_MAX_ATTEMPTS_MAX),
    maxResponseBytes: limit(config.maxResponseBytes, OUTBOUND_MAX_RESPONSE_BYTES, OUTBOUND_MAX_RESPONSE_BYTES),
    log: config.log ?? writeOutboundLine,
  };
}
