import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { contentSecurityPolicy, securityHeaders } from './security-headers.ts';

// Spec files, AC-5 (CSP): contentSecurityPolicy(nonce?, connectOrigin?) and securityHeaders(nonce?, connectOrigin?).
// The second parameter is the uploadOrigin of the adapter; without it (or null) connect-src stays exactly 'self'.
// vite.config.ts (dev and preview) never passes an origin.

const ORIGIN = 'https://opslag.example.test';

function directive(policy: string, name: string): string[] {
  const found = policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  if (found === undefined) throw new Error(`directive ${name} missing in: ${policy}`);
  return found.split(/\s+/).slice(1);
}

function cspOf(headers: Record<string, string>): string {
  const value = headers['Content-Security-Policy'];
  if (value === undefined) throw new Error('Content-Security-Policy missing');
  return value;
}

describe('files/AC-5: connect-src in security-headers.ts', () => {
  test("files/AC-5: with an origin connect-src contains exactly 'self' and that origin", () => {
    expect(directive(contentSecurityPolicy(undefined, ORIGIN), 'connect-src')).toStrictEqual(["'self'", ORIGIN]);
  });

  test.each([
    ['without a second parameter', () => contentSecurityPolicy()],
    ['with null', () => contentSecurityPolicy(undefined, null)],
    ['with undefined', () => contentSecurityPolicy(undefined, undefined)],
  ])("files/AC-5: %s connect-src is exactly 'self'", (_, policy) => {
    expect(directive(policy(), 'connect-src')).toStrictEqual(["'self'"]);
  });

  test('files/AC-5: the origin does not touch the other directives or the nonce', () => {
    const withOrigin = contentSecurityPolicy('abc', ORIGIN);
    const without = contentSecurityPolicy('abc');

    expect(withOrigin.replace(` ${ORIGIN}`, '')).toBe(without);
    expect(directive(withOrigin, 'script-src')).toStrictEqual(["'self'", "'nonce-abc'"]);
    expect(directive(withOrigin, 'default-src')).toStrictEqual(["'self'"]);
  });

  test('files/AC-5: securityHeaders passes the origin on to the CSP and leaves the other headers unchanged', () => {
    const withOrigin = securityHeaders(undefined, ORIGIN);
    const without = securityHeaders();

    expect(directive(cspOf(withOrigin), 'connect-src')).toStrictEqual(["'self'", ORIGIN]);
    expect(directive(cspOf(without), 'connect-src')).toStrictEqual(["'self'"]);
    expect({ ...withOrigin, 'Content-Security-Policy': '' }).toStrictEqual({
      ...without,
      'Content-Security-Policy': '',
    });
  });

  test("files/AC-5: the headers that vite.config.ts uses (with and without a nonce, without an origin) have connect-src exactly 'self'", () => {
    expect(directive(cspOf(securityHeaders('dev-only-nonce')), 'connect-src')).toStrictEqual(["'self'"]);
    expect(directive(cspOf(securityHeaders()), 'connect-src')).toStrictEqual(["'self'"]);
  });

  test('files/AC-5: vite.config.ts calls securityHeaders only with the nonce and never passes an origin', () => {
    const source = readFileSync(path.join(import.meta.dirname, '../../../../vite.config.ts'), 'utf8');
    const calls = [...source.matchAll(/securityHeaders\(([^)]*)\)/g)].map((match) => match[1] ?? '');

    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const args of calls) expect(args).not.toContain(',');
  });
});
