import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { foutcodeRijen, foutcodeStatusViolations } from '../../scripts/kit/foutcode-status.mjs';

// Lesson #1037: check-docs rule 22. The HTTP status of an error code in a spec table matches `statusFor`
// (src/core/api/errors.ts), which gives every app code 409. Key `docs:<spec>:foutcode-status:<CODE>`.
const APP_SPEC = 'docs/specs/uploads.md';
const TEMPLATE_SPEC = 'docs/template/specs/uploads.md';

function spec(status: string, tabel: string, intro = '**New error codes**:') {
  return `---\nstatus: ${status}\n---\n\n# Uploads\n\n${intro}\n\n${tabel}\n\nText after.\n`;
}

function overtredingen(bestanden: Record<string, string>) {
  return foutcodeStatusViolations(Object.keys(bestanden), (file) => bestanden[file] ?? '');
}

const APP_422 = '| Code | Place | HTTP |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';

describe('foutcode-status (lesson #1037)', () => {
  test('an app code with a status other than 409 is red, with code, status and statusFor in the report', () => {
    const gevonden = overtredingen({ [APP_SPEC]: spec('voorstel', APP_422) });
    expect(gevonden.map((v) => v.key)).toEqual([`docs:${APP_SPEC}:foutcode-status:FILE_TOO_LARGE`]);
    expect(gevonden[0]?.message).toMatch(/`FILE_TOO_LARGE` is on HTTP 422, but `statusFor`.* gives 409/);
  });

  test('an app code on 409 and a core code on its own status are green', () => {
    const tabel =
      '| Code | HTTP |\n|:--|--:|\n| `FILE_TOO_LARGE` | 409 |\n| `RATE_LIMITED` | 429 (header `Retry-After`) |';
    expect(overtredingen({ [APP_SPEC]: spec('goedgekeurd', tabel) })).toEqual([]);
  });

  test('a known core code with a wrong status is red, also in a template spec', () => {
    const tabel =
      '| Code | Place | HTTP |\n|---|---|---|\n| `STORAGE_UNAVAILABLE` | core: `src/core/shared/errors.ts` | 500 |';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', tabel) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:foutcode-status:STORAGE_UNAVAILABLE`,
    ]);
  });

  test('a new core code in a template spec is exempt, through the row or through the introduction above the table', () => {
    const viaRij = '| Code | Place | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    const viaIntro = '| Code | HTTP |\n|---|---|\n| `QUOTA_FULL` | 507 |';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', viaRij) })).toEqual([]);
    expect(
      overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', viaIntro, 'New in core (`src/core/shared/errors.ts`):') }),
    ).toEqual([]);
  });

  test('the introduction exempts no row that names the app registry', () => {
    const tabel =
      '| Foutcode | Place | HTTP status |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';
    const intro = 'New in core (`src/core/shared/errors.ts`) and in the app:';
    expect(overtredingen({ [TEMPLATE_SPEC]: spec('voorstel', tabel, intro) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:foutcode-status:FILE_TOO_LARGE`,
    ]);
  });

  test('in an app that exemption does not apply: core is closed', () => {
    const tabel = '| Code | Place | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    expect(overtredingen({ [APP_SPEC]: spec('voorstel', tabel) }).map((v) => v.key)).toEqual([
      `docs:${APP_SPEC}:foutcode-status:QUOTA_FULL`,
    ]);
  });

  test('a withdrawn spec, a template, an ADR and a table without an HTTP column do not count', () => {
    const zonderHttp = '| Situation | Behavior | Foutcode |\n|---|---|---|\n| too large | refuse | `FILE_TOO_LARGE` |';
    expect(
      overtredingen({
        'docs/specs/oud.md': spec('vervallen', APP_422),
        'docs/specs/_template.md': spec('voorstel', APP_422),
        'docs/adr/0001-uploads.md': spec('voorstel', APP_422),
        [APP_SPEC]: spec('voorstel', zonderHttp),
      }),
    ).toEqual([]);
  });

  test('foutcodeRijen reads only rows with a code between backticks and a status of three digits', () => {
    const tabel =
      '| Code | HTTP-status |\n|---|---|\n| `A_CODE` | 409 |\n| no code | 422 |\n| `B_CODE` | n/a |\n| `C_CODE` | 4220 |';
    expect(foutcodeRijen(spec('voorstel', tabel)).map(({ code, http }) => [code, http])).toEqual([['A_CODE', '409']]);
  });

  test('the specs in this repo are green (docsViolations runs rule 22)', async () => {
    const keys = (await docsViolations(process.cwd())).map((v) => v.key);
    expect(keys.filter((key) => key.includes(':foutcode-status:'))).toEqual([]);
  });
});
