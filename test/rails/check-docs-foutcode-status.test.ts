import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { foutcodeRijen, foutcodeStatusViolations } from '../../scripts/kit/foutcode-status.mjs';

// Leerpunt #1037: check-docs regel 22. De HTTP-status van een foutcode in een spectabel klopt met `statusFor`
// (src/core/api/errors.ts), die elke app-code 409 geeft. Sleutel `docs:<spec>:foutcode-status:<CODE>`.
const APP_SPEC = 'docs/specs/uploads.md';
const TEMPLATE_SPEC = 'docs/template/specs/uploads.md';

function spec(status: string, tabel: string, intro = '**Nieuwe foutcodes**:') {
  return `---\nstatus: ${status}\n---\n\n# Uploads\n\n${intro}\n\n${tabel}\n\nDaarna tekst.\n`;
}

function overtredingen(bestanden: Record<string, string>) {
  return foutcodeStatusViolations(Object.keys(bestanden), (file) => bestanden[file] ?? '');
}

const APP_422 = '| Code | Plek | HTTP |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';

describe('foutcode-status (leerpunt #1037)', () => {
  test('een app-code met een andere status dan 409 is rood, met code, status en statusFor in de melding', () => {
    const gevonden = overtredingen({ [APP_SPEC]: spec('voorstel', APP_422) });
    expect(gevonden.map((v) => v.key)).toEqual([`docs:${APP_SPEC}:foutcode-status:FILE_TOO_LARGE`]);
    expect(gevonden[0]?.message).toMatch(/`FILE_TOO_LARGE` staat op HTTP 422, maar `statusFor`.* geeft 409/);
  });

  test('een app-code op 409 en een core-code op zijn eigen status zijn groen', () => {
    const tabel =
      '| Code | HTTP |\n|:--|--:|\n| `FILE_TOO_LARGE` | 409 |\n| `RATE_LIMITED` | 429 (header `Retry-After`) |';
    expect(overtredingen({ [APP_SPEC]: spec('goedgekeurd', tabel) })).toEqual([]);
  });

  test('een bekende core-code met een verkeerde status is rood, ook in een templatespec', () => {
    const tabel =
      '| Code | Plek | HTTP |\n|---|---|---|\n| `STORAGE_UNAVAILABLE` | core: `src/core/shared/errors.ts` | 500 |';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', tabel) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:foutcode-status:STORAGE_UNAVAILABLE`,
    ]);
  });

  test('een nieuwe core-code in een templatespec is vrij, via de rij of via de inleiding boven de tabel', () => {
    const viaRij = '| Code | Plek | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    const viaIntro = '| Code | HTTP |\n|---|---|\n| `QUOTA_FULL` | 507 |';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', viaRij) })).toEqual([]);
    expect(
      overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', viaIntro, 'Nieuw in core (`src/core/shared/errors.ts`):') }),
    ).toEqual([]);
  });

  test('de inleiding stelt geen rij vrij die het app-register noemt', () => {
    const tabel =
      '| Foutcode | Plek | HTTP status |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';
    const intro = 'Nieuw in core (`src/core/shared/errors.ts`) en in de app:';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', tabel, intro) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:foutcode-status:FILE_TOO_LARGE`,
    ]);
  });

  test('in een app geldt die vrijstelling niet: core is dicht', () => {
    const tabel = '| Code | Plek | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    expect(overtredingen({ [APP_SPEC]: spec('voorstel', tabel) }).map((v) => v.key)).toEqual([
      `docs:${APP_SPEC}:foutcode-status:QUOTA_FULL`,
    ]);
  });

  test('een vervallen spec, een sjabloon, een ADR en een tabel zonder HTTP-kolom tellen niet', () => {
    const zonderHttp = '| Situatie | Gedrag | Foutcode |\n|---|---|---|\n| te groot | weigeren | `FILE_TOO_LARGE` |';
    expect(
      overtredingen({
        'docs/specs/oud.md': spec('vervallen', APP_422),
        'docs/specs/_template.md': spec('voorstel', APP_422),
        'docs/adr/0001-uploads.md': spec('voorstel', APP_422),
        [APP_SPEC]: spec('voorstel', zonderHttp),
      }),
    ).toEqual([]);
  });

  test('foutcodeRijen leest alleen rijen met een code tussen backticks en een status van drie cijfers', () => {
    const tabel =
      '| Code | HTTP-status |\n|---|---|\n| `A_CODE` | 409 |\n| geen code | 422 |\n| `B_CODE` | n.v.t. |\n| `C_CODE` | 4220 |';
    expect(foutcodeRijen(spec('voorstel', tabel)).map(({ code, http }) => [code, http])).toEqual([['A_CODE', '409']]);
  });

  test('de specs in deze repo zijn groen (docsViolations draait regel 22)', async () => {
    const keys = (await docsViolations(process.cwd())).map((v) => v.key);
    expect(keys.filter((key) => key.includes(':foutcode-status:'))).toEqual([]);
  });
});
