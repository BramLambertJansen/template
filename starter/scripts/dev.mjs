// Local development environment (`pnpm dev`): local database URLs only, Docker and free ports checked, .env.local from
// .env.example when it is missing, the stack (Postgres + Mailpit) via compose, migrations, seed, then Hono and Vite.
// Starter overlay of scripts/dev.mjs, derived by scripts/kit/starter-overlays.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { guardDatabase } from './db/database-guard.mjs';
import { STANDAARD_POORTEN, isVrij, testBind } from './poorten.mjs';

const ENV_FILE = '.env.local';

/**
 * The database URLs that migrations, seed and API will get: exported, else from .env.local, else (no such file yet)
 * from .env.example. A variable found nowhere is left to its user.
 */
function databaseUrls() {
  const source = existsSync(ENV_FILE) ? ENV_FILE : '.env.example';
  const file = existsSync(source) ? parseEnv(readFileSync(source, 'utf8')) : {};
  const names = ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL'];
  return Object.fromEntries(
    names.map((name) => [name, process.env[name] ?? file[name]]).filter(([, value]) => value !== undefined),
  );
}

/**
 * A port key from the env file (only a line with digits counts).
 * @param {string} tekst
 * @param {string} sleutel
 * @param {number} terugval
 */
function poort(tekst, sleutel, terugval) {
  const waarden = [...tekst.matchAll(new RegExp(`^${sleutel}=([0-9]+)\\s*$`, 'gm'))].map((m) => Number(m[1]));
  return waarden.at(-1) ?? terugval;
}

/** Stops when API_PORT or WEB_PORT is taken: before compose, so that no half stack starts. */
async function eisVrijePoorten() {
  let tekst = '';
  try {
    tekst = readFileSync(existsSync(ENV_FILE) ? ENV_FILE : '.env.example', 'utf8');
  } catch {
    // not readable: the default ports
  }
  for (const [sleutel, terugval] of /** @type {const} */ ([
    ['API_PORT', 8787],
    ['WEB_PORT', 5173],
  ])) {
    const nummer = poort(tekst, sleutel, terugval);
    if (await isVrij(nummer, testBind())) continue;
    console.error(
      `✗ port ${String(nummer)} (${sleutel}) is in use\n  → stop the other pnpm dev, or give this app its own ports: copy .env.example to .env.local if that is missing and change the port everywhere it occurs`,
    );
    process.exit(1);
  }
}

/**
 * Without .env.local the copy of .env.example would fix the default ports of Postgres and Mailpit. If one is taken
 * (the stack of another app), stop before the copy, so that nothing connects to that stack.
 */
async function eisVrijeStackPoorten() {
  for (const [sleutel, nummer] of /** @type {const} */ ([
    ['PG_PORT', STANDAARD_POORTEN.pg],
    ['MAIL_UI_PORT', STANDAARD_POORTEN.mailUi],
    ['SMTP_PORT', STANDAARD_POORTEN.smtp],
  ])) {
    if (await isVrij(nummer, testBind())) continue;
    console.error(
      `✗ port ${String(nummer)} (${sleutel}) is in use and .env.local is missing\n  → copy .env.example to .env.local and change the port everywhere it occurs`,
    );
    process.exit(1);
  }
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} hint
 */
function step(command, args, hint) {
  const { status } = spawnSync(command, args, { stdio: 'inherit' });
  if (status !== 0) {
    console.error(`\n✗ ${[command, ...args].join(' ')} failed.\n  → ${hint}`);
    process.exit(1);
  }
}

await guardDatabase({ script: 'dev', urls: databaseUrls(), allow: 'local', person: false });

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  console.error(
    '✗ Docker is not running (or you are not in the docker group).\n  → sudo systemctl start docker; then run pnpm dev again',
  );
  process.exit(1);
}

await eisVrijePoorten();

if (!existsSync(ENV_FILE)) {
  await eisVrijeStackPoorten();
  copyFileSync('.env.example', ENV_FILE);
  console.info(`${ENV_FILE} created from .env.example (local demo values).`);
}

step(
  'docker',
  ['compose', '--env-file', ENV_FILE, 'up', '-d', '--build', '--wait'],
  'docker compose --env-file .env.local logs postgres shows why the stack did not start',
);
step('scripts/db-migrate.sh', [ENV_FILE, 'up'], 'read the dbmate error above; never change a committed migration');
step(process.execPath, [`--env-file=${ENV_FILE}`, 'scripts/seed.mjs'], 'read the seed error above (scripts/seed.mjs)');

const children = [
  spawn(process.execPath, [`--env-file-if-exists=${ENV_FILE}`, '--watch', 'src/api/server.ts'], { stdio: 'inherit' }),
  spawn('pnpm', ['exec', 'vite'], { stdio: 'inherit' }),
];

let stopping = false;
/** @param {number} code */
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}

for (const child of children) child.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
