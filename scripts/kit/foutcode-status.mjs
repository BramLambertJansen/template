// Leerpunt #1037: de HTTP-status van een foutcode in een spec klopt met `statusFor` (src/core/api/errors.ts), die elke
// app-code 409 geeft. Getoetst wordt elke markdowntabel in een spec (niet `vervallen`) met een kolom `Code` of `Foutcode`
// en een kolom `HTTP`, `HTTP-status` of `HTTP status`: per rij met een code tussen backticks en een status van drie
// cijfers. Uitzondering, alleen in docs/template/specs/: een nieuwe core-code (niet in `coreErrorCodes`) waarvan de rij
// `src/core/shared/errors.ts` noemt, of de twee regels boven de tabel terwijl de rij `src/shared/errors.ts` niet noemt;
// de template geeft hem zijn status in core. In een app is core dicht (R-ARCH-07).
// Sleutel `docs:<spec>:foutcode-status:<CODE>`. Aangeroepen vanuit `docsViolations` (check-docs.mjs).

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

/** De cellen van een tabelregel, zonder de buitenste pijpen. @param {string} regel */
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
 * De kolomnummers van `Code` en `HTTP` (of `HTTP-status`) als regel `i` de kop van zo'n tabel is, anders null.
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
 * Rijen met een code en een HTTP-status uit alle tabellen met de kolommen `Code` en `HTTP` (of `HTTP-status`).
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
 * Een nieuwe core-code: de rij noemt het core-register, of de inleiding doet het en de rij noemt het app-register niet.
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
