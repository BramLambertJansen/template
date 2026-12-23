// The work route of a PR (spec minimum-route, ADR 0126): the parsers of the `Route:` line. Shared by `pnpm pr:merge`,
// `pnpm pr:preflight` and the review package, so only built-in modules and no import of `pr-merge.mjs`.

/** @typedef {'lite' | 'full' | 'ultra'} Route */
/** @typedef {{ route: Route, reason: string }} ChosenRoute */

/** @type {readonly Route[]} */
export const ROUTES = Object.freeze(['lite', 'full', 'ultra']);

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
// A backtick fence has no backtick after it on the same line, else it is inline code.
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const LINE = /^(?:[-*] )?Route:([\s\S]*)$/;

/**
 * `<lite|full|ultra>: <reason>` (minimum-route/AC-1); null when it is malformed.
 * @param {string} value @returns {ChosenRoute | null}
 */
export function parseRoute(value) {
  const colon = value.indexOf(':');
  const route = ROUTES.find((name) => name === value.slice(0, colon));
  const reason = value.slice(colon + 1).trim();
  if (colon === -1 || route === undefined) return null;
  if (reason === '' || reason === '<reason>' || /\p{Cc}/u.test(value)) return null;
  return { route, reason };
}

/** The lines of a description outside HTML comments and then outside code fences, both also unclosed. @param {string} body */
function visibleLines(body) {
  let fence = '';
  return body
    .replace(COMMENT, '')
    .split(/\r?\n/)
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
  const values = visibleLines(body).flatMap((line) => {
    const value = LINE.exec(line)?.[1];
    return value === undefined ? [] : [value.trim()];
  });
  if (values.length === 0) return { problem: 'missing' };
  if (values.length > 1) return { problem: 'double' };
  return parseRoute(values[0] ?? '') ?? { problem: 'malformed' };
}
