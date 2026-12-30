import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { errorCodeRows, errorCodeStatusViolations } from '../../scripts/kit/error-code-status.mjs';

// Lesson #1037: check-docs rule 22. The HTTP status of an error code in a spec table matches `statusFor`
// (src/core/api/errors.ts), which gives every app code 409. Key `docs:<spec>:error-code-status:<CODE>`.
const APP_SPEC = 'docs/specs/uploads.md';
const TEMPLATE_SPEC = 'docs/template/specs/uploads.md';

function spec(status: string, table: string, intro = '**New error codes**:') {
  return `---\nstatus: ${status}\n---\n\n# Uploads\n\n${intro}\n\n${table}\n\nText after.\n`;
}

function violations(files: Record<string, string>) {
  return errorCodeStatusViolations(Object.keys(files), (file) => files[file] ?? '');
}

const APP_422 = '| Code | Place | HTTP |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';

describe('foutcode-status (lesson #1037)', () => {
  test('an app code with a status other than 409 is red, with code, status and statusFor in the report', () => {
    const found = violations({ [APP_SPEC]: spec('proposed', APP_422) });
    expect(found.map((v) => v.key)).toEqual([`docs:${APP_SPEC}:error-code-status:FILE_TOO_LARGE`]);
    expect(found[0]?.message).toMatch(/`FILE_TOO_LARGE` is on HTTP 422, but `statusFor`.* gives 409/);
  });

  test('an app code on 409 and a core code on its own status are green', () => {
    const table =
      '| Code | HTTP |\n|:--|--:|\n| `FILE_TOO_LARGE` | 409 |\n| `RATE_LIMITED` | 429 (header `Retry-After`) |';
    expect(violations({ [APP_SPEC]: spec('approved', table) })).toEqual([]);
  });

  test('a known core code with a wrong status is red, also in a template spec', () => {
    const table =
      '| Code | Place | HTTP |\n|---|---|---|\n| `STORAGE_UNAVAILABLE` | core: `src/core/shared/errors.ts` | 500 |';
    expect(violations({ [TEMPLATE_SPEC]: spec('proposed', table) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:error-code-status:STORAGE_UNAVAILABLE`,
    ]);
  });

  test('a new core code in a template spec is exempt, through the row or through the introduction above the table', () => {
    const viaRow = '| Code | Place | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    const viaIntro = '| Code | HTTP |\n|---|---|\n| `QUOTA_FULL` | 507 |';
    expect(violations({ [TEMPLATE_SPEC]: spec('proposed', viaRow) })).toEqual([]);
    expect(
      violations({ [TEMPLATE_SPEC]: spec('proposed', viaIntro, 'New in core (`src/core/shared/errors.ts`):') }),
    ).toEqual([]);
  });

  test('the introduction exempts no row that names the app registry', () => {
    const table =
      '| Error code | Place | HTTP status |\n|---|---|---|\n| `FILE_TOO_LARGE` | app: `src/shared/errors.ts` | 422 |';
    const intro = 'New in core (`src/core/shared/errors.ts`) and in the app:';
    expect(violations({ [TEMPLATE_SPEC]: spec('proposed', table, intro) }).map((v) => v.key)).toEqual([
      `docs:${TEMPLATE_SPEC}:error-code-status:FILE_TOO_LARGE`,
    ]);
  });

  test('in an app that exemption does not apply: core is closed', () => {
    const table = '| Code | Place | HTTP |\n|---|---|---|\n| `QUOTA_FULL` | core: `src/core/shared/errors.ts` | 507 |';
    expect(violations({ [APP_SPEC]: spec('proposed', table) }).map((v) => v.key)).toEqual([
      `docs:${APP_SPEC}:error-code-status:QUOTA_FULL`,
    ]);
  });

  test('a withdrawn spec, a template, an ADR and a table without an HTTP column do not count', () => {
    const withoutHttp =
      '| Situation | Behavior | Error code |\n|---|---|---|\n| too large | refuse | `FILE_TOO_LARGE` |';
    expect(
      violations({
        'docs/specs/oud.md': spec('withdrawn', APP_422),
        'docs/specs/_template.md': spec('proposed', APP_422),
        'docs/adr/0001-uploads.md': spec('proposed', APP_422),
        [APP_SPEC]: spec('proposed', withoutHttp),
      }),
    ).toEqual([]);
  });

  test('errorCodeRows reads only rows with a code between backticks and a status of three digits', () => {
    const table =
      '| Code | HTTP-status |\n|---|---|\n| `A_CODE` | 409 |\n| no code | 422 |\n| `B_CODE` | n/a |\n| `C_CODE` | 4220 |';
    expect(errorCodeRows(spec('proposed', table)).map(({ code, http }) => [code, http])).toEqual([['A_CODE', '409']]);
  });

  test('the specs in this repo are green (docsViolations runs rule 22)', async () => {
    const keys = (await docsViolations(process.cwd())).map((v) => v.key);
    expect(keys.filter((key) => key.includes(':error-code-status:'))).toEqual([]);
  });
});
