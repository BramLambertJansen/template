// TEMPORARY end proof of spec account-module, OV-6; reverted after its CI run, it never lands.
// node scripts/kit/app-proof/run.mjs db|ui: assembles the starter into a new directory, builds the app of the spec
// in it, runs the checks of this job and proves that no kit or merged file changed. UI_DEEL passes through.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assemble, classRules, globToRegExp, plan } from '../starter-assemble.mjs';
import { makeOwnApp } from '../../../test/starter/fixtures/own-app.ts';

const REPO = realpathSync(path.join(import.meta.dirname, '../../..'));
const CHECKS = {
  db: ['test:db'],
  ui: ['ui:check'],
};
/**
 * The environment of the app: nothing of the pnpm run of the checkout, and no binaries from its node_modules.
 * @param {string} app
 */
function appEnv(app) {
  const inherited = Object.entries(process.env).filter(([name]) => !/^(?:npm_|pnpm_|INIT_CWD$)/i.test(name));
  const dirs = (process.env['PATH'] ?? '').split(path.delimiter).filter((dir) => !dir.startsWith(`${REPO}/`));
  return { ...Object.fromEntries(inherited), PATH: dirs.join(path.delimiter), MISE_TRUSTED_CONFIG_PATHS: app };
}

/**
 * Runs a command in the app; returns its exit code.
 * @param {string} app @param {string} command @param {string[]} args
 */
function status(app, command, args) {
  console.log(`$ ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd: app, env: appEnv(app), stdio: 'inherit' });
  return result.status ?? 1;
}

/**
 * Like status, but a failure stops the proof.
 * @param {string} app @param {string} command @param {string[]} args
 */
function must(app, command, args) {
  const code = status(app, command, args);
  if (code !== 0) throw new Error(`${command} ${args.join(' ')}: exit ${String(code)}`);
}

/** @template T @param {string} name @param {() => T} run @returns {T} */
export function step(name, run) {
  const start = Date.now();
  const seconds = () => `${((Date.now() - start) / 1000).toFixed(1)} s`;
  console.log(`\n=== ${name}`);
  try {
    const result = run();
    const code = typeof result === 'number' ? result : 0;
    console.log(`=== ${name}: exit ${String(code)}, ${seconds()}`);
    return result;
  } catch (error) {
    console.log(`=== ${name}: exit 1, ${seconds()}`);
    throw error;
  }
}

/** @param {string} app @param {string[]} args */
const git = (app, args) => execFileSync('git', args, { cwd: app, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** @param {string} app @param {string} message */
function commit(app, message) {
  git(app, ['add', '-A']);
  git(app, ['-c', 'user.name=proof', '-c', 'user.email=proof@example.invalid', 'commit', '-q', '-m', message]);
}

/** @param {string} file */
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * Step 1. Returns the hashes of every kit and merged file and every path the assembly made.
 * @param {string} app
 */
export function assembleProof(app) {
  assemble(app, { repo: REPO, trial: true });
  git(app, ['init', '-q', '-b', 'main']);
  commit(app, 'chore: assembled starter');
  // The one install path of this repository (pnpm-sandbox/AC-5); it does not ship, so it comes from the checkout.
  must(app, 'node', [path.join(REPO, 'scripts/kit/pnpm-installeer.mjs'), '--modus', 'setup']);
  const { classes } = plan(REPO);
  const hashes = new Map(
    [...classes]
      .filter(([file, cls]) => (cls === 'kit' || cls === 'merged') && existsSync(path.join(app, file)))
      .map(([file]) => [file, sha256(path.join(app, file))]),
  );
  const missing = [...classes].filter(([file, cls]) => (cls === 'kit' || cls === 'merged') && !hashes.has(file));
  console.log(`${String(hashes.size)} kit and merged files hashed`);
  if (missing.length > 0) throw new Error(`not assembled: ${missing.map(([file]) => file).join(', ')}`);
  return { hashes, assembled: new Set(classes.keys()) };
}

/**
 * Replaces every occurrence of `find`; none means the change does not fit.
 * @param {string} app @param {string} file @param {[find: string, replace: string]} edit
 */
function change(app, file, [find, replace]) {
  const text = readFileSync(path.join(app, file), 'utf8');
  if (!text.includes(find)) throw new Error(`${file}: does not hold: ${find}`);
  writeFileSync(path.join(app, file), text.replaceAll(find, replace));
}

/**
 * Step 2: the app of account-module/AC-99, with its role in the database and the security oracle. The role gets another
 * name than `planner`, which the kit's own role tests make and remove.
 * @param {string} app
 */
export async function buildApp(app) {
  await makeOwnApp(app);
  for (const file of [
    'src/shared/roles.ts',
    'src/shared/permissions.ts',
    'src/api/dev/seed-accounts.ts',
    'src/web/copy/ui.ts',
  ])
    change(app, file, ['planner', 'bezoeker']);
  change(app, 'src/shared/permissions.ts', [
    'const kitGrants = {} as const;',
    "const kitGrants = { bezoeker: ['me:read', 'me:update'] } as const;",
  ]);
  const oracle = 'test/security/app/oracle.ts';
  change(app, oracle, ["['user', 'admin']", "['user', 'admin', 'bezoeker']"]);
  change(app, oracle, [
    'APP_ROLE_GRANTS = {}',
    "APP_ROLE_GRANTS = { 'app.use': ['bezoeker'], 'me:read': ['bezoeker'], 'me:update': ['bezoeker'] }",
  ]);
  writeFileSync(
    path.join(app, 'db/migrations/20261226200000_own_role.sql'),
    "-- migrate:up\nselect app.register_role('bezoeker', false);\n\n-- migrate:down\n-- Append-only: no down migrations.\n",
  );
  // The app's own browser tests expect the start screens of the template; this proof is about the kit tests.
  for (const [file, cls] of plan(REPO).classes) {
    if (cls === 'seed' && /^e2e\/.*\.spec\.ts$/.test(file)) {
      console.log(`left out, of the app: ${file}`);
      rmSync(path.join(app, file));
    }
  }
  commit(app, 'feat: the app of the proof');
}

/**
 * Step 5: every line is a way in which the app touched what is the kit's, or a check changed a file.
 * @param {string} app @param {ReturnType<typeof assembleProof>} start
 */
export function kitProblems(app, { hashes, assembled }) {
  const changed = [...hashes].flatMap(([file, hash]) => {
    if (!existsSync(path.join(app, file))) return [`gone: ${file}`];
    return sha256(path.join(app, file)) === hash ? [] : [`changed: ${file}`];
  });
  const manifest = JSON.parse(readFileSync(path.join(REPO, '.kit/starter.json'), 'utf8'));
  const kit = classRules(manifest)
    .patterns.filter(({ cls }) => cls === 'kit')
    .map(({ glob, except }) => ({ re: globToRegExp(glob), except: except.map(globToRegExp) }));
  const added = git(app, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter((file) => file !== '' && !assembled.has(file) && !file.startsWith('db/migrations/'))
    .filter((file) => kit.some(({ re, except }) => re.test(file) && !except.some((no) => no.test(file))))
    .map((file) => `new under a kit pattern: ${file}`);
  const dirty = git(app, ['status', '--porcelain', '--untracked-files=all'])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => `git status: ${line}`);
  return [...changed, ...added, ...dirty];
}

/** @param {string} app @param {ReturnType<typeof assembleProof>} start */
function checkKit(app, start) {
  const problems = kitProblems(app, start);
  for (const problem of problems) console.log(problem);
  return problems.length === 0 ? 0 : 1;
}

/** @param {string} app @param {keyof typeof CHECKS} job */
async function prove(app, job) {
  const start = step('step 1: assemble, commit, install, hash', () => assembleProof(app));
  console.log('=== step 2: apply the app, commit');
  await buildApp(app);
  must(app, 'pnpm', ['typecheck']);
  /** @type {[name: string, code: number][]} */
  const results = CHECKS[job].map((check) => [
    `step 3: pnpm ${check}`,
    step(`step 3: pnpm ${check}`, () => status(app, 'pnpm', [check])),
  ]);
  results.push(['step 4: kit files unchanged', step('step 4: kit files unchanged', () => checkKit(app, start))]);
  return results;
}

const job = process.argv[2];
if (job !== 'db' && job !== 'ui') throw new Error('usage: node scripts/kit/app-proof/run.mjs db|ui');
const app = realpathSync(mkdtempSync(path.join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'app-proof-')));
console.log(`proof app: ${app}`);
let green = false;
try {
  const results = await prove(app, job);
  console.log('\n=== summary');
  for (const [name, code] of results) console.log(`${name}: exit ${String(code)}`);
  green = results.every(([, code]) => code === 0);
} finally {
  const output = path.join(app, '.runner-output');
  if (!green && existsSync(output)) cpSync(output, path.join(REPO, '.runner-output'), { recursive: true });
}
if (!green) process.exitCode = 1;
