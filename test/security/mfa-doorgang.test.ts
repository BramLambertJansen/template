import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { Antwoord } from './fixtures.ts';

// suitecontract/AC-11 (docs/template/specs/suite-volgt-contract.md, design 5): the verdict on the response of `adminMfa`
// to an admin GET is one function, `mfaDoorgangProbleem(antwoord)` in test/security/fixtures.ts. An allowlist: good is
// only 200, or 404 with code NOT_FOUND; every other response gives a notice with status and code (400 and 429 come
// before the MFA check and prove nothing). Unit test without a database: fixtures.ts reads APP_ORIGIN on load, so stub
// first and then import dynamically. The function is read via a schema, so this file compiles before it exists and then
// fails on an assertion.
type Oordeel = (antwoord: Antwoord) => string | undefined;
const fixturesModule = z.object({ mfaDoorgangProbleem: z.custom<Oordeel>((waarde) => typeof waarde === 'function') });
let functie: Oordeel | undefined;
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const gelezen = fixturesModule.safeParse(await import('./fixtures.ts'));
  functie = gelezen.success ? gelezen.data.mfaDoorgangProbleem : undefined;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// The verdict; a missing export is a failed assertion, not an import error.
function oordeel(gekregen: Antwoord): string | undefined {
  expect(typeof functie, 'test/security/fixtures.ts exports mfaDoorgangProbleem(antwoord)').toBe('function');
  return functie?.(gekregen);
}

function antwoord(status: number, json?: unknown): Antwoord {
  return { status, tekst: json === undefined ? '' : JSON.stringify(json), json, requestId: 'req-1' };
}

const fout = (status: number, code: string): Antwoord => antwoord(status, { code, requestId: 'req-1' });

describe('suitecontract/AC-11: mfaDoorgangProbleem, the good responses', () => {
  test('suitecontract/AC-11: 200 is good (no notice)', () => {
    expect(oordeel(antwoord(200, { items: [], nextCursor: null }))).toBeUndefined();
  });

  test('suitecontract/AC-11: 200 without a readable body is good too', () => {
    expect(oordeel(antwoord(200))).toBeUndefined();
  });

  test('suitecontract/AC-11: 404 with code NOT_FOUND is good (unknown sample id; the MFA check was passed)', () => {
    expect(oordeel(fout(404, 'NOT_FOUND'))).toBeUndefined();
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
    const melding = oordeel(fout(status, code));

    expect(melding).toStrictEqual(expect.any(String));
    expect(melding).toContain(String(status));
    expect(melding).toContain(code);
  });

  test('suitecontract/AC-11: 404 without a code (broken or empty body) is no NOT_FOUND and gives a notice with the status', () => {
    expect(oordeel(antwoord(404))).toContain('404');
    expect(oordeel(antwoord(404, {}))).toContain('404');
    expect(oordeel(antwoord(404, { code: 7 }))).toContain('404');
  });

  test.each([201, 204, 302, 502, 503])(
    'suitecontract/AC-11: status %i without a code gives a notice with the status (allowlist, not a denylist)',
    (status) => {
      expect(oordeel(antwoord(status))).toContain(String(status));
    },
  );

  test('suitecontract/AC-11: a 5xx with an unknown code names that code', () => {
    expect(oordeel(fout(503, 'SOMETHING_ELSE'))).toContain('SOMETHING_ELSE');
  });
});
