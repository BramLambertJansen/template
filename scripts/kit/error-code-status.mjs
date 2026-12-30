// Lesson #1037: the HTTP status of an error code in a spec matches `statusFor` (src/core/api/errors.ts), which gives
// every app code 409. Checked is every Markdown table in a spec (not `withdrawn`) with a column `Code` or `Foutcode`
// and a column `HTTP`, `HTTP-status` or `HTTP status`: per row with a code in backticks and a status of three
// digits. Exception, only in docs/template/specs/: a new core code (not in `coreErrorCodes`) whose row names
// `src/core/shared/errors.ts`, or the two lines above the table do while the row does not name `src/shared/errors.ts`;
// the template gives it its status in core. In an app core is closed (R-ARCH-07).
// Key `docs:<spec>:error-code-status:<CODE>`. Called from `docsViolations` (check-docs.mjs).

import { ownerStatus, SPEC_FILE } from '../../rails/hooks/lib/ac-coverage.mjs';
import { statusFor } from '../../src/core/api/errors.ts';
import { coreErrorCodes } from '../../src/core/shared/errors.ts';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ code: string, http: string, row: string, intro: string }} Row */

const CORE_REGISTER = 'src/core/shared/errors.ts';
const APP_REGISTER = 'src/shared/errors.ts';
const CODE_CELL = /^`([A-Z][A-Z0-9_]*)`$/;
const STATUS_CELL = /^(\d{3})(?!\d)/;
const SEPARATOR = /^\|[\s:|-]+\|$/;

/** The cells of a table line, without the outer pipes. @param {string} line */
function cells(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

/** @param {string | undefined} line */
function isTableLine(line) {
  return (line ?? '').trimStart().startsWith('|');
}

/**
 * The column numbers of `Code` and `HTTP` (or `HTTP-status`) when line `i` heads such a table, otherwise null.
 * @param {readonly string[]} lines @param {number} i
 */
function columns(lines, i) {
  if (!isTableLine(lines[i]) || !SEPARATOR.test((lines[i + 1] ?? '').trim())) return null;
  const names = cells(lines[i] ?? '').map((name) => name.toLowerCase());
  const code = names.findIndex((name) => name === 'code' || name === 'error code');
  const http = names.findIndex((name) => /^http[ -]?status$|^http$/.test(name));
  return code < 0 || http < 0 ? null : { code, http };
}

/**
 * Rows with a code and an HTTP status from all tables with the columns `Code` and `HTTP` (or `HTTP-status`).
 * @param {string} text @returns {Row[]}
 */
export function errorCodeRows(text) {
  const lines = text.split('\n');
  /** @type {Row[]} */
  const rows = [];
  for (let i = 0; i + 1 < lines.length; i += 1) {
    const column = columns(lines, i);
    if (column === null) continue;
    const intro = lines.slice(Math.max(0, i - 2), i).join('\n');
    for (let j = i + 2; j < lines.length && isTableLine(lines[j]); j += 1) {
      const row = lines[j] ?? '';
      const parts = cells(row);
      const code = CODE_CELL.exec(parts[column.code] ?? '')?.[1];
      const http = STATUS_CELL.exec(parts[column.http] ?? '')?.[1];
      if (code !== undefined && http !== undefined) rows.push({ code, http, row, intro });
    }
  }
  return rows;
}

/**
 * A new core code: the row names the core registry, or the introduction does and the row does not name the app one.
 * @param {string} file @param {Row} row
 */
function newCoreCode(file, { code, row, intro }) {
  const inCore = coreErrorCodes.some((known) => known === code);
  const core = row.includes(CORE_REGISTER) || (intro.includes(CORE_REGISTER) && !row.includes(APP_REGISTER));
  return file.startsWith('docs/template/') && !inCore && core;
}

/**
 * @param {readonly string[]} files @param {(file: string) => string} read
 * @returns {Violation[]}
 */
export function errorCodeStatusViolations(files, read) {
  return files
    .filter((file) => SPEC_FILE.test(file))
    .flatMap((file) => {
      const text = read(file);
      if (ownerStatus(text) === 'withdrawn') return [];
      return errorCodeRows(text)
        .filter((row) => !newCoreCode(file, row) && String(statusFor(row.code)) !== row.http)
        .map(({ code, http }) => ({
          key: `docs:${file}:error-code-status:${code}`,
          message:
            `${file}: \`${code}\` is on HTTP ${http}, but \`statusFor\` (src/core/api/errors.ts) gives ` +
            `${String(statusFor(code))}; an app code is always 409, another status needs a core code (lesson #1037)`,
        }));
    });
}
