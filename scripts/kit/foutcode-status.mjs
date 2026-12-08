// Lesson #1037: the HTTP status of an error code in a spec matches `statusFor` (src/core/api/errors.ts), which gives
// every app code 409. Checked is every Markdown table in a spec (not `vervallen`) with a column `Code` or `Foutcode`
// and a column `HTTP`, `HTTP-status` or `HTTP status`: per row with a code in backticks and a status of three
// digits. Exception, only in docs/template/specs/: a new core code (not in `coreErrorCodes`) whose row names
// `src/core/shared/errors.ts`, or the two lines above the table do while the row does not name `src/shared/errors.ts`;
// the template gives it its status in core. In an app core is closed (R-ARCH-07).
// Key `docs:<spec>:foutcode-status:<CODE>`. Called from `docsViolations` (check-docs.mjs).

import { eigenaarStatus, SPEC_BESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { statusFor } from '../../src/core/api/errors.ts';
import { coreErrorCodes } from '../../src/core/shared/errors.ts';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ code: string, http: string, rij: string, intro: string }} Rij */

const CORE_REGISTER = 'src/core/shared/errors.ts';
const APP_REGISTER = 'src/shared/errors.ts';
const CODE_CEL = /^`([A-Z][A-Z0-9_]*)`$/;
const STATUS_CEL = /^(\d{3})(?!\d)/;
const SCHEIDING = /^\|[\s:|-]+\|$/;

/** The cells of a table line, without the outer pipes. @param {string} regel */
function cellen(regel) {
  return regel
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cel) => cel.trim());
}

/** @param {string | undefined} regel */
function isTabelregel(regel) {
  return (regel ?? '').trimStart().startsWith('|');
}

/**
 * The column numbers of `Code` and `HTTP` (or `HTTP-status`) when line `i` heads such a table, otherwise null.
 * @param {readonly string[]} regels @param {number} i
 */
function kolommen(regels, i) {
  if (!isTabelregel(regels[i]) || !SCHEIDING.test((regels[i + 1] ?? '').trim())) return null;
  const namen = cellen(regels[i] ?? '').map((naam) => naam.toLowerCase());
  const code = namen.findIndex((naam) => naam === 'code' || naam === 'foutcode');
  const http = namen.findIndex((naam) => /^http[ -]?status$|^http$/.test(naam));
  return code < 0 || http < 0 ? null : { code, http };
}

/**
 * Rows with a code and an HTTP status from all tables with the columns `Code` and `HTTP` (or `HTTP-status`).
 * @param {string} text @returns {Rij[]}
 */
export function foutcodeRijen(text) {
  const regels = text.split('\n');
  /** @type {Rij[]} */
  const rijen = [];
  for (let i = 0; i + 1 < regels.length; i += 1) {
    const kolom = kolommen(regels, i);
    if (kolom === null) continue;
    const intro = regels.slice(Math.max(0, i - 2), i).join('\n');
    for (let j = i + 2; j < regels.length && isTabelregel(regels[j]); j += 1) {
      const rij = regels[j] ?? '';
      const delen = cellen(rij);
      const code = CODE_CEL.exec(delen[kolom.code] ?? '')?.[1];
      const http = STATUS_CEL.exec(delen[kolom.http] ?? '')?.[1];
      if (code !== undefined && http !== undefined) rijen.push({ code, http, rij, intro });
    }
  }
  return rijen;
}

/**
 * A new core code: the row names the core registry, or the introduction does and the row does not name the app one.
 * @param {string} file @param {Rij} rij
 */
function nieuweCoreCode(file, { code, rij, intro }) {
  const inCore = coreErrorCodes.some((bekend) => bekend === code);
  const core = rij.includes(CORE_REGISTER) || (intro.includes(CORE_REGISTER) && !rij.includes(APP_REGISTER));
  return file.startsWith('docs/template/') && !inCore && core;
}

/**
 * @param {readonly string[]} files @param {(file: string) => string} read
 * @returns {Violation[]}
 */
export function foutcodeStatusViolations(files, read) {
  return files
    .filter((file) => SPEC_BESTAND.test(file))
    .flatMap((file) => {
      const text = read(file);
      if (eigenaarStatus(text) === 'vervallen') return [];
      return foutcodeRijen(text)
        .filter((rij) => !nieuweCoreCode(file, rij) && String(statusFor(rij.code)) !== rij.http)
        .map(({ code, http }) => ({
          key: `docs:${file}:foutcode-status:${code}`,
          message:
            `${file}: \`${code}\` staat op HTTP ${http}, maar \`statusFor\` (src/core/api/errors.ts) geeft ` +
            `${String(statusFor(code))}; een app-code is altijd 409, een andere status vraagt een core-code (leerpunt #1037)`,
        }));
    });
}
