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

/** @param {number} port @returns {Promise<boolean>} */
function listens(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: port });
    const done = (/** @type {boolean} */ open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** @param {unknown} value @param {string} key @returns {unknown} */
function field(value, key) {
  return typeof value === 'object' && value !== null ? Object.entries(value).find(([name]) => name === key)?.[1] : undefined;
}

function readPayload() {
  try {
    /** @type {unknown} */
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    return payload;
  } catch {
    return {};
  }
}

/** @param {string} root */
function readEnvLocal(root) {
  try {
    return readFileSync(path.join(root, '.env.local'), 'utf8');
  } catch {
    return null;
  }
}

async function main() {
  // Dynamic, inside the caller's try: a lib that does not load gives an empty line and exit 0.
  const { ports, statusLine } = await import('./lib/statusregel.mjs');
  const payload = readPayload();
  const cwdField = field(payload, 'cwd');
  const cwd = typeof cwdField === 'string' ? cwdField : process.cwd();
  const root = git(cwd, ['rev-parse', '--show-toplevel']) ?? cwd;
  const behind = Number(git(root, ['rev-list', '--count', 'HEAD..refs/remotes/origin/main']) ?? Number.NaN);
  const status = git(root, ['status', '--porcelain', '--untracked-files=all']) ?? '';
  const stack = ports(readEnvLocal(root));
  const open = await Promise.all(stack.map(({ port }) => listens(port)));
  const model = field(field(payload, 'model'), 'display_name');
  const context = field(field(payload, 'context_window'), 'used_percentage');
  const line = statusLine({
    branch: git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? '?',
    behind: Number.isFinite(behind) ? behind : null,
    changed: status === '' ? 0 : status.split('\n').length,
    out: stack.filter((_, index) => open[index] !== true).map(({ name }) => name),
    ...(typeof context === 'number' ? { context } : {}),
    ...(typeof model === 'string' && model !== '' ? { model } : {}),
  });
  process.stdout.write(`${line}\n`);
}

try {
  await main();
} catch {
  // Fail-open: a status line that fails hinders nothing.
}
process.exitCode = 0;
