// Keeps the database scripts away from every database that is not local or the test database (spec
// production-database-guard). A safety net, not a boundary (R-ROLE-10). Node built-ins only: the starter takes it along.
// No refusal holds the URL, the user, the password or a parameter; only the host name, where the text names it.
import { createInterface } from 'node:readline';
import { isatty } from 'node:tty';

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const HOSTS = { local: new Set(LOCAL_HOSTS), 'local-and-test': new Set([...LOCAL_HOSTS, 'test-db']) };
const PARAMETERS = new Set(['sslmode', 'sslrootcert', 'channel_binding', 'connect_timeout', 'application_name']);

// The drivers (pg, lib/pq in dbmate) do not parse alike, so only one plain shape passes: scheme, authority, one
// database name (no dot segment) and parameters. No whitespace, control character, backslash or fragment.
const SHAPE = /^postgres(?:ql)?:\/\/[^/?]*\/(?!(?:\.|%2e){1,2}(?:\?|$))[^/?]+(?:\?.*)?$/i;
const FORBIDDEN = /[\s\\#\p{Cc}]/u;
// A plain name or IPv4 address, or [::1]: no `%` (socket path), no `,` (several hosts), no other IPv6 address.
const HOST_NAME = /^(?:[a-z0-9._-]+|\[::1\])$/i;

const UNUSABLE =
  'is not a usable database URL (postgres://user:password@host:port/database; parameters only ' +
  `${[...PARAMETERS].join(', ')})`;
const POINTER =
  '; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)';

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
 * @param {string} value
 * @returns {string | null}  the host, or `null` when the URL is not usable
 */
function usableHost(value) {
  if (FORBIDDEN.test(value) || !SHAPE.test(value)) return null;
  try {
    const { hostname, searchParams } = new URL(value);
    if (!HOST_NAME.test(hostname)) return null;
    return [...searchParams.keys()].every((key) => PARAMETERS.has(key)) ? hostname : null;
  } catch {
    // The error of `new URL` holds the URL: never pass it on.
    return null;
  }
}

/**
 * Checks every URL before anything is said about a host.
 *
 * @param {DatabaseRequest} request
 * @param {GuardIo['env']} env
 * @returns {{ refusal: string } | { outside: string[] }}  `outside`: the distinct hosts that are not on the list
 */
function inspect({ urls, allow }, env) {
  /** @type {Set<string>} */
  const outside = new Set();
  for (const [name, value] of Object.entries(urls)) {
    if (value === undefined || value === '') return { refusal: `${name} is missing` };
    const host = usableHost(value);
    if (host === null) return { refusal: `${name} ${UNUSABLE}` };
    if (!HOSTS[allow].has(host)) outside.add(host);
  }
  if ([env['PGHOSTADDR'], env['PGSERVICE']].some(Boolean)) {
    return { refusal: 'PGHOSTADDR or PGSERVICE is set and can redirect the connection; unset it' };
  }
  return { outside: [...outside] };
}

/**
 * @param {DatabaseRequest} request
 * @param {GuardIo} io
 * @returns {Promise<string | null>}  `null` when allowed, else the refusal text
 */
export async function checkDatabase(request, { env, interactive, ask }) {
  const { script, allow, person, reason } = request;
  const found = inspect(request, env);
  if ('refusal' in found) return `${script} refuses: ${found.refusal}`;
  const [first] = found.outside;
  if (first === undefined) return null;

  const agent = [env['CLAUDECODE'], env['AI_AGENT']].some(Boolean);
  if (!person || agent || !interactive) {
    const list = allow === 'local' ? 'local' : 'local or test';
    const because = reason === undefined ? '' : `; ${reason}`;
    return `${script} refuses: database on '${first}' is not ${list}${person ? POINTER : because}`;
  }
  for (const host of found.outside) {
    const answer = await ask(
      `${script} will connect to the database on '${host}'. This is not a local or test database.\n` +
        'Type the host name to continue, or press Enter to stop: ',
    );
    if (answer?.trim() !== host) return `${script} refuses: the typed host name does not match; nothing was changed`;
  }
  return null;
}

/**
 * @param {string} question
 * @returns {Promise<string | null>}  `null` when the input closed (also Ctrl+C and Ctrl+D)
 */
function askTerminal(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => {
    let answered = false;
    terminal.once('close', () => {
      // No Enter was typed: end the line of the question before the refusal.
      if (!answered) process.stderr.write('\n');
      resolve(null);
    });
    terminal.question(question, (answer) => {
      answered = true;
      resolve(answer);
      terminal.close();
    });
  });
}

/**
 * `checkDatabase` with the real process: prints the refusal and exits 1.
 *
 * @param {DatabaseRequest} request
 * @returns {Promise<void>}
 */
export async function guardDatabase(request) {
  const interactive = isatty(0) && isatty(2);
  const refusal = await checkDatabase(request, { env: process.env, interactive, ask: askTerminal });
  if (refusal === null) return;
  console.error(`✗ ${refusal}`);
  process.exit(1);
}
