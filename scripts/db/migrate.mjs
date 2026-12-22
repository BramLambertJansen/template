// Checks MIGRATOR_DATABASE_URL and then starts dbmate with exactly that value (spec production-database-guard). dbmate
// reads no env file itself (`--env-file /dev/null`), so nothing can replace the value after the check.
// Usage: node scripts/db/migrate.mjs <env file> <command>; called by scripts/db-migrate.sh.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { constants } from 'node:os';
import { parseEnv } from 'node:util';
import { guardDatabase } from './database-guard.mjs';

const VARIABLE = 'MIGRATOR_DATABASE_URL';
// The commands of a rollout: only these may reach another database, after a person confirms.
const ROLLOUT = ['up', 'migrate', 'status'];

/** @param {string} text */
function fail(text) {
  console.error(`✗ ${text}`);
  process.exit(1);
}

/**
 * The exported value (also an empty one), else the value in the env file, without `${VAR}` expansion.
 *
 * @param {string} envFile
 */
function migratorUrl(envFile) {
  if (process.env[VARIABLE] !== undefined) return process.env[VARIABLE];
  let content = '';
  try {
    content = readFileSync(envFile, 'utf8');
  } catch {
    fail(`${envFile} is missing (pnpm dev creates it from .env.example)`);
  }
  return parseEnv(content)[VARIABLE];
}

/**
 * @param {string} command
 * @param {string} url
 */
function dbmate(command, url) {
  const args = ['--env-file', '/dev/null', '--env', VARIABLE, '--migrations-dir', 'db/migrations'];
  const child = spawn('dbmate', [...args, '--no-dump-schema', '--wait', command], {
    stdio: 'inherit',
    env: { ...process.env, [VARIABLE]: url },
  });
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.on(signal, () => child.kill(signal));
  }
  child.on('error', (error) => fail(`dbmate did not start: ${error.message}`));
  // Ended by a signal: 128 plus its number, like a shell.
  child.on('exit', (code, signal) => process.exit(code ?? 128 + (signal === null ? 0 : constants.signals[signal])));
}

const [envFile = '', command = ''] = process.argv.slice(2);
// No echo of a refused argument: it could be a flag with a URL in it.
if (!/^[a-z][a-z-]*$/.test(command)) fail('db-migrate refuses: the command must be a dbmate command, not an option');
if (envFile.includes('://')) fail('db-migrate refuses: the first argument must be an env file, not a URL');
const url = migratorUrl(envFile);
const person = ROLLOUT.includes(command);
await guardDatabase({
  script: `db-migrate ${command}`,
  urls: { [VARIABLE]: url },
  allow: 'local-and-test',
  person,
  reason: person ? undefined : 'there only up, migrate and status are allowed',
});
// The guard refuses a missing value, so this is the checked string.
dbmate(command, String(url));
