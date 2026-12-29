import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { Answer } from './fixtures.ts';

// suitecontract/AC-11 (docs/template/specs/suite-volgt-contract.md, design 5): the verdict on the response of `adminMfa`
// to an admin GET is one function, `mfaDoorgangProbleem(antwoord)` in test/security/fixtures.ts. An allowlist: good is
// only 200, or 404 with code NOT_FOUND; every other response gives a notice with status and code (400 and 429 come
// before the MFA check and prove nothing). Unit test without a database: fixtures.ts reads APP_ORIGIN on load, so stub
// first and then import dynamically. The function is read via a schema, so this file compiles before it exists and then
// fails on an assertion.
type Verdict = (answer: Answer) => string | undefined;
const fixturesModule = z.object({ mfaDoorgangProbleem: z.custom<Verdict>((value) => typeof value === 'function') });
let fn: Verdict | undefined;
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const parsed = fixturesModule.safeParse(await import('./fixtures.ts'));
  fn = parsed.success ? parsed.data.mfaDoorgangProbleem : undefined;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// The verdict; a missing export is a failed assertion, not an import error.
function verdict(received: Answer): string | undefined {
  expect(typeof fn, 'test/security/fixtures.ts exports mfaDoorgangProbleem(antwoord)').toBe('function');
  return fn?.(received);
}

function answer(status: number, json?: unknown): Answer {
  return { status, text: json === undefined ? '' : JSON.stringify(json), json, requestId: 'req-1' };
}

const error = (status: number, code: string): Answer => answer(status, { code, requestId: 'req-1' });

describe('suitecontract/AC-11: mfaDoorgangProbleem, the good responses', () => {
  test('suitecontract/AC-11: 200 is good (no notice)', () => {
    expect(verdict(answer(200, { items: [], nextCursor: null }))).toBeUndefined();
  });

  test('suitecontract/AC-11: 200 without a readable body is good too', () => {
    expect(verdict(answer(200))).toBeUndefined();
  });

  test('suitecontract/AC-11: 404 with code NOT_FOUND is good (unknown sample id; the MFA check was passed)', () => {
    expect(verdict(error(404, 'NOT_FOUND'))).toBeUndefined();
  });
});

describe('suitecontract/AC-11: mfaDoorgangProbleem, every other response is a notice with status and code', () => {
  test.each([
    { naam: '400 VALIDATION', status: 400, code: 'VALIDATION' },
    { naam: '401 UNAUTHENTICATED', status: 401, code: 'UNAUTHENTICATED' },
    { naam: '403 FORBIDDEN', status: 403, code: 'FORBIDDEN' },
    { naam: '403 MFA_REQUIRED', status: 403, code: 'MFA_REQUIRED' },
    { naam: '429 RATE_LIMITED', status: 429, code: 'RATE_LIMITED' },
    { naam: '500 INTERNAL_ERROR', status: 500, code: 'INTERNAL_ERROR' },
    { naam: '501 NOT_IMPLEMENTED', status: 501, code: 'NOT_IMPLEMENTED' },
    { naam: '404 with a code other than NOT_FOUND', status: 404, code: 'FORBIDDEN' },
  ])('suitecontract/AC-11: $naam gives a notice with "$status" and "$code"', ({ status, code }) => {
    const message = verdict(error(status, code));

    expect(message).toStrictEqual(expect.any(String));
    expect(message).toContain(String(status));
    expect(message).toContain(code);
  });

  test('suitecontract/AC-11: 404 without a code (broken or empty body) is no NOT_FOUND and gives a notice with the status', () => {
    expect(verdict(answer(404))).toContain('404');
    expect(verdict(answer(404, {}))).toContain('404');
    expect(verdict(answer(404, { code: 7 }))).toContain('404');
  });

  test.each([201, 204, 302, 502, 503])(
    'suitecontract/AC-11: status %i without a code gives a notice with the status (allowlist, not a denylist)',
    (status) => {
      expect(verdict(answer(status))).toContain(String(status));
    },
  );

  test('suitecontract/AC-11: a 5xx with an unknown code names that code', () => {
    expect(verdict(error(503, 'SOMETHING_ELSE'))).toContain('SOMETHING_ELSE');
  });
});
