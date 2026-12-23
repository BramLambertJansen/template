// The work route of a PR (spec minimum-route, ADR 0126): the parsers of the `Route:` line. Shared by `pnpm pr:merge`
// and `pnpm pr:preflight`, so only built-in modules and no import of `pr-merge.mjs`.

/** @typedef {'lite' | 'full' | 'ultra'} Route */
/** @typedef {{ route: Route, reason: string }} ChosenRoute */

/** @type {readonly Route[]} */
export const ROUTES = Object.freeze(['lite', 'full', 'ultra']);

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
// A backtick fence has no backtick after it on the same line, else it is inline code.
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const LINE = /^(?:[-*] )?Route:([\s\S]*)$/;
// What only looks like that line (indented, quoted, bold, another list mark or case) counts too, so it cannot hide.
const LOOKS_LIKE = /^[\s>#*_+\-\d.)]*route[\s*_]*:/i;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * `<lite|full|ultra>: <reason>` (minimum-route/AC-1); null when it is malformed.
 * @param {string} value @returns {ChosenRoute | null}
 */
export function parseRoute(value) {
  const colon = value.indexOf(':');
  const route = ROUTES.find((name) => name === value.slice(0, colon));
  const reason = value.slice(colon + 1).trim();
  if (colon === -1 || route === undefined) return null;
  if (!/[\p{L}\p{N}]/u.test(reason) || reason === '<reason>' || HIDDEN.test(value)) return null;
  return { route, reason };
}

/** The lines of a description outside HTML comments and then outside code fences, both also unclosed. @param {string} body */
function visibleLines(body) {
  let fence = '';
  return body
    .replace(COMMENT, '')
    .split(/\r\n|\r|\n/)
    .filter((line) => {
      if (fence === '') {
        fence = FENCE.exec(line)?.[1] ?? '';
        return fence === '';
      }
      // Closed by at least as many of the same character, with nothing else on the line.
      const end = line.trim();
      if (end.startsWith(fence) && end === end.charAt(0).repeat(end.length)) fence = '';
      return false;
    });
}

/**
 * The `Route:` line of a PR description (minimum-route/AC-1): the route, or why there is none.
 * @param {string} body @returns {ChosenRoute | { problem: 'missing' | 'malformed' | 'double' }}
 */
export function routeLine(body) {
  const [line, ...others] = visibleLines(body).filter((text) => LOOKS_LIKE.test(text));
  if (line === undefined) return { problem: 'missing' };
  if (others.length > 0) return { problem: 'double' };
  const value = LINE.exec(line)?.[1];
  return (value === undefined ? null : parseRoute(value.trim())) ?? { problem: 'malformed' };
}
