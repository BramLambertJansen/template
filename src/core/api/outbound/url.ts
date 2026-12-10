import { OutboundUsageError } from './errors.ts';
import type { Target } from './config.ts';

// URL building (spec uitgaande-client, URL): string origin + path prefix + template, then `new URL`; never
// `new URL(path, base)`. Messages never name a parameter value or query.

export interface UrlParts {
  readonly path: string;
  readonly params?: Readonly<Record<string, string | number>> | undefined;
  readonly query?: Readonly<Record<string, string | number | boolean>> | undefined;
}

const TEMPLATE = /^\/[A-Za-z0-9\-._~/:]*$/;
const PLACEHOLDER = /^:([A-Za-z_][A-Za-z0-9_]*)$/;

const fail = (message: string): never => {
  throw new OutboundUsageError(`client.call: ${message}`);
};

// Also used by the integration client when the state is off, before the log line
// (spec koppelingsregister, Order step 3).
export function checkTemplate(path: string): readonly string[] {
  if (!TEMPLATE.test(path))
    fail('the template does not start with / or contains a character outside [A-Za-z0-9-._~/:]');
  const segments = path.split('/').slice(1);
  if (path.includes('//') || segments.includes('..')) fail('the template contains // or a .. segment');
  return segments;
}

function paramValue(value: string | number): string {
  if (typeof value === 'number' && !Number.isFinite(value)) fail('a parameter is not a finite number');
  const text = String(value);
  if (text === '' || text === '.' || text === '..') fail('a parameter is empty, . or ..');
  return encodeURIComponent(text);
}

function fillTemplate(segments: readonly string[], params: Readonly<Record<string, string | number>>): string {
  const used = new Set<string>();
  const filled = segments.map((segment) => {
    if (!segment.startsWith(':')) return segment;
    const name = PLACEHOLDER.exec(segment)?.[1];
    if (name === undefined) return fail('a :name in the template is invalid');
    const value = Object.hasOwn(params, name) ? params[name] : undefined;
    if (value === undefined) return fail('params is missing a :name from the template');
    used.add(name);
    return paramValue(value);
  });
  if (Object.keys(params).some((key) => !used.has(key))) fail('params contains a name that is not in the template');
  return `/${filled.join('/')}`;
}

function queryString(query: Readonly<Record<string, string | number | boolean>> | undefined): string {
  if (query === undefined) return '';
  const search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])).toString();
  return search === '' ? '' : `?${search}`;
}

export function buildUrl(target: Target, parts: UrlParts): URL {
  const path = fillTemplate(checkTemplate(parts.path), parts.params ?? {});
  let url: URL;
  try {
    url = new URL(`${target.origin}${target.prefix}${path}${queryString(parts.query)}`);
  } catch {
    return fail('the URL is invalid');
  }
  const { prefix } = target;
  const onBoundary = url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
  if (url.origin !== target.origin || !onBoundary) fail('the URL falls outside baseUrl');
  return url;
}
