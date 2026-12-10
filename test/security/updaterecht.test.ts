import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

// suitecontract/AC-9 (docs/template/specs/suite-volgt-contract.md, design 4): reading the catalogue answer about UPDATE
// privilege is a separate, exported function `updaterechtUit(tabel, poging)` in test/security/controles.ts. Fail-closed:
// an error, an empty row, null or an answer that is not a boolean gives `onbekend` with the problem
// `<tabel>: updaterecht niet vast te stellen: <reden>`, never `geen-recht`.
//
// Expected shape (the spec does not name the shape of the result; this test pins it, the developer follows):
//   updaterechtUit(tabel: string, poging: Poging):
//     | { uitkomst: 'recht' } | { uitkomst: 'geen-recht' } | { uitkomst: 'onbekend'; probleem: string }
// `poging` is the existing (non-exported) interface Poging from controles.ts: { rijen, aantal, pg, bericht }, and the
// catalogue answer is a row with the boolean in the column `ok` (like the existing `has_column_privilege(...) as ok`).
//
// Unit test without a database: controles.ts reads APP_ORIGIN via fixtures.ts on load, so stub first and then import
// dynamically. The function is read via a schema, so this file compiles before it exists and then fails on an assertion.
interface Poging {
  readonly rijen: Record<string, unknown>[];
  readonly aantal: number;
  readonly pg: string | undefined;
  readonly bericht: string | undefined;
}

const uitkomstSchema = z.union([
  z.object({ uitkomst: z.literal('recht') }).strict(),
  z.object({ uitkomst: z.literal('geen-recht') }).strict(),
  z.object({ uitkomst: z.literal('onbekend'), probleem: z.string() }).strict(),
]);
type Uitkomst = z.infer<typeof uitkomstSchema>;
type UpdaterechtUit = (tabel: string, poging: Poging) => unknown;

const controlesModule = z.object({
  updaterechtUit: z.custom<UpdaterechtUit>((waarde) => typeof waarde === 'function'),
});
let functie: UpdaterechtUit | undefined;
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const gelezen = controlesModule.safeParse(await import('./controles.ts'));
  functie = gelezen.success ? gelezen.data.updaterechtUit : undefined;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const TABEL = 'public.invoices';
const VOORVOEGSEL = `${TABEL}: update privilege cannot be determined: `;

// The outcome; a missing export or a different shape is a failed assertion, not an import error.
function lees(poging: Poging): Uitkomst | undefined {
  expect(typeof functie, 'test/security/controles.ts exports updaterechtUit(tabel, poging)').toBe('function');
  const ruw = functie?.(TABEL, poging);
  const gelezen = uitkomstSchema.safeParse(ruw);
  expect(gelezen.success, `updaterechtUit gave an unexpected shape: ${JSON.stringify(ruw)}`).toBe(true);
  return gelezen.data;
}

const antwoord = (rij: Record<string, unknown>): Poging => ({
  rijen: [rij],
  aantal: 1,
  pg: undefined,
  bericht: undefined,
});

// The reason after the prefix; empty when the problem does not have the shape of the spec.
function reden(uitkomst: Uitkomst | undefined): string {
  if (uitkomst?.uitkomst !== 'onbekend' || !uitkomst.probleem.startsWith(VOORVOEGSEL)) return '';
  return uitkomst.probleem.slice(VOORVOEGSEL.length);
}

describe('suitecontract/AC-9: updaterechtUit reads a valid catalogue answer', () => {
  test('suitecontract/AC-9: true gives recht', () => {
    expect(lees(antwoord({ ok: true }))).toStrictEqual({ uitkomst: 'recht' });
  });

  test('suitecontract/AC-9: false gives geen-recht', () => {
    expect(lees(antwoord({ ok: false }))).toStrictEqual({ uitkomst: 'geen-recht' });
  });
});

describe('suitecontract/AC-9: updaterechtUit is fail-closed (onbekend, never geen-recht)', () => {
  test('suitecontract/AC-9: an error of the catalogue query gives onbekend with the problem and the reason of the error', () => {
    const uitkomst = lees({
      rijen: [],
      aantal: 0,
      pg: '42501',
      bericht: 'permission denied for function has_any_column_privilege',
    });

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(reden(uitkomst)).toContain('permission denied for function has_any_column_privilege');
  });

  test('suitecontract/AC-9: an error without SQLSTATE (only a message) gives onbekend', () => {
    const uitkomst = lees({ rijen: [], aantal: 0, pg: undefined, bericht: 'connection terminated' });

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(reden(uitkomst)).toContain('connection terminated');
  });

  test('suitecontract/AC-9: an error wins over a row with true (the row then says nothing)', () => {
    const uitkomst = lees({ rijen: [{ ok: true }], aantal: 1, pg: '42P01', bericht: 'relation does not exist' });

    expect(uitkomst?.uitkomst).toBe('onbekend');
  });

  test('suitecontract/AC-9: no row gives onbekend with a non-empty reason', () => {
    const uitkomst = lees({ rijen: [], aantal: 0, pg: undefined, bericht: undefined });

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(reden(uitkomst).trim()).not.toBe('');
  });

  test('suitecontract/AC-9: a row with null (unknown table) gives onbekend with a non-empty reason', () => {
    const uitkomst = lees(antwoord({ ok: null }));

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(reden(uitkomst).trim()).not.toBe('');
  });

  test.each([
    ['the text "true"', { ok: 'true' }],
    ['the text "t" (the raw pg text)', { ok: 't' }],
    ['the number 1', { ok: 1 }],
    ['the number 0', { ok: 0 }],
    ['a row without the column', { anders: true }],
    ['an empty row', {}],
    ['undefined', { ok: undefined }],
    ['an object', { ok: { waarde: true } }],
  ])('suitecontract/AC-9: an answer that is not a boolean (%s) gives onbekend with a non-empty reason', (_, rij) => {
    const uitkomst = lees(antwoord(rij));

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(reden(uitkomst).trim()).not.toBe('');
  });

  test('suitecontract/AC-9: the problem starts with the table name and has exactly the shape "<tabel>: update privilege cannot be determined: <reden>"', () => {
    const uitkomst = lees(antwoord({ ok: null }));

    expect(uitkomst?.uitkomst).toBe('onbekend');
    expect(uitkomst?.uitkomst === 'onbekend' ? uitkomst.probleem.startsWith(VOORVOEGSEL) : undefined).toBe(true);
  });
});
