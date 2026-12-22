// Keeps the database scripts away from every database that is not local or the test database (spec
// production-database-guard). A safety net, not a boundary (R-ROLE-10). Node built-ins only: the starter takes it along.

/**
 * @typedef {object} DatabaseRequest
 * @property {string} script  name in the refusal text, e.g. `seed` or `db-migrate up`
 * @property {Record<string, string | undefined>} urls  variable name to value
 * @property {'local' | 'local-and-test'} allow  hosts that pass without a question
 * @property {boolean} person  whether the script has the person route
 * @property {string | undefined} [reason]  why there is no person route, added to the refusal
 */

/**
 * @typedef {object} GuardIo
 * @property {Record<string, string | undefined>} env
 * @property {boolean} interactive  whether a person can answer in a terminal
 * @property {(question: string) => Promise<string | null>} ask  the typed line, or `null` when the input closed
 */

/**
 * @param {DatabaseRequest} request
 * @param {GuardIo} io
 * @returns {Promise<string | null>}  `null` when allowed, else the refusal text
 */
export function checkDatabase(request, io) {
  void [request, io];
  return Promise.resolve('not implemented');
}

/**
 * `checkDatabase` with the real process: prints the refusal and exits 1.
 *
 * @param {DatabaseRequest} request
 * @returns {Promise<void>}
 */
export function guardDatabase(request) {
  void request;
  return Promise.reject(new Error('not implemented'));
}
