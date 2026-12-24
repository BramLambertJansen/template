// Entry for the Claude Code status line (`statusLine`, framework §8): the layout is in lib/statusregel.mjs (tested in
// test/hooks/statusregel.test.ts). Never network: how far behind comes from the last fetched origin/main, the stack from a
// TCP check on 127.0.0.1. Writes one line and always ends with exit 0.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const TIMEOUT_MS = 300;

/** @param {string} cwd @param {string[]} args */
function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim();
  } catch {
    return null;
  }
}

/** @param {number} poort @returns {Promise<boolean>} */
function luistert(poort) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: poort });
    const klaar = (/** @type {boolean} */ open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(TIMEOUT_MS, () => klaar(false));
    socket.once('connect', () => klaar(true));
    socket.once('error', () => klaar(false));
  });
}

/** @param {unknown} waarde @param {string} sleutel @returns {unknown} */
function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null ? Object.entries(waarde).find(([naam]) => naam === sleutel)?.[1] : undefined;
}

function leesPayload() {
  try {
    /** @type {unknown} */
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    return payload;
  } catch {
    return {};
  }
}

/** @param {string} root */
function leesEnvLocal(root) {
  try {
    return readFileSync(path.join(root, '.env.local'), 'utf8');
  } catch {
    return null;
  }
}

async function main() {
  // Dynamic, inside the caller's try: a lib that does not load gives an empty line and exit 0.
  const { poorten, statusregel } = await import('./lib/statusregel.mjs');
  const payload = leesPayload();
  const cwdVeld = veld(payload, 'cwd');
  const cwd = typeof cwdVeld === 'string' ? cwdVeld : process.cwd();
  const root = git(cwd, ['rev-parse', '--show-toplevel']) ?? cwd;
  const achter = Number(git(root, ['rev-list', '--count', 'HEAD..refs/remotes/origin/main']) ?? Number.NaN);
  const status = git(root, ['status', '--porcelain', '--untracked-files=all']) ?? '';
  const stack = poorten(leesEnvLocal(root));
  const open = await Promise.all(stack.map(({ poort }) => luistert(poort)));
  const model = veld(veld(payload, 'model'), 'display_name');
  const context = veld(veld(payload, 'context_window'), 'used_percentage');
  const regel = statusregel({
    branch: git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? '?',
    achter: Number.isFinite(achter) ? achter : null,
    gewijzigd: status === '' ? 0 : status.split('\n').length,
    uit: stack.filter((_, index) => open[index] !== true).map(({ naam }) => naam),
    ...(typeof context === 'number' ? { context } : {}),
    ...(typeof model === 'string' && model !== '' ? { model } : {}),
  });
  process.stdout.write(`${regel}\n`);
}

try {
  await main();
} catch {
  // Fail-open: a status line that fails hinders nothing.
}
process.exitCode = 0;
