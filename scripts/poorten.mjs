// The definition of a free port for scripts/dev.mjs: the default ports of the stack, `isVrij` and the test bind.
// scripts/kit/nieuwe-app.mjs keeps its own copy, because it runs on its own in ~/setup before the clone and imports only
// `node:` modules (nieuwe-app-script/AC-1); test/scripts/poorten-module.test.ts keeps both copies equal.
// Only `node:` modules.
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';

/**
 * @typedef {(poort: number, host: string) => Promise<boolean>} Bind true: listen succeeded (and was released again)
 * @typedef {{ bind?: Bind, ipv6?: boolean }} VrijOpties
 */

export const STANDAARD_POORTEN = Object.freeze({ pg: 54322, mailUi: 54324, smtp: 54325, api: 8787, web: 5173 });

/** @type {Bind} */
function echteBind(poort, host) {
  return new Promise((klaar) => {
    const server = createServer();
    server.once('error', () => {
      klaar(false);
    });
    server.listen({ port: poort, host, exclusive: true }, () => {
      server.close(() => {
        klaar(true);
      });
    });
  });
}

function heeftIpv6() {
  return Object.values(networkInterfaces()).some((lijst) => (lijst ?? []).some((adres) => adres.address === '::1'));
}

/**
 * Free is: listen succeeds on 127.0.0.1 and 0.0.0.0, and when the machine has IPv6 also on ::1 and :: (Vite binds to localhost,
 * often ::1).
 * @param {number} poort @param {VrijOpties} [opties]
 */
export async function isVrij(poort, opties = {}) {
  const bind = opties.bind ?? echteBind;
  const hosts = ['127.0.0.1', '0.0.0.0', ...((opties.ipv6 ?? heeftIpv6()) ? ['::1', '::'] : [])];
  for (const host of hosts) if (!(await bind(poort, host))) return false;
  return true;
}

/**
 * Only for tests: NIEUWE_APP_BEZETTE_POORTEN (commas, empty = nothing occupied) replaces the real bind, so that the port check
 * of dev.mjs does not depend on what runs on the host and does not race with other tests that occupy ports (#856).
 * Not set: the real bind.
 * @returns {VrijOpties}
 */
export function testBind() {
  const lijst = process.env['NIEUWE_APP_BEZETTE_POORTEN'];
  if (lijst === undefined) return {};
  const bezet = new Set(
    lijst
      .split(',')
      .filter((deel) => deel.trim() !== '')
      .map(Number),
  );
  return { bind: (poort) => Promise.resolve(!bezet.has(poort)), ipv6: false };
}
