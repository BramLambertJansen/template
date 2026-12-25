// TEMPORARY end proof of spec kit-and-app-parts, "PR 4: end proof"; reverted after its CI run, it never lands.
// node scripts/kit/app-proof/run.mjs db|ui|rest: assembles the starter into a new directory, builds the app of the spec
// in it, runs the checks of this job and proves that no kit or merged file changed. UI_DEEL passes through.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assemble, classRules, globToRegExp, plan } from '../starter-assemble.mjs';
import { edits, MIGRATION, replacedTexts } from './edits.mjs';

const REPO = realpathSync(path.join(import.meta.dirname, '../../..'));
const FILES = path.join(import.meta.dirname, 'files');
const CHECKS = {
  db: ['test:db'],
  ui: ['ui:check'],
  rest: ['lint', 'typecheck', 'test:unit', 'check:catalogus', 'check:policies'],
};
// The cage of .github/workflows/ci.yml, because test:unit refuses to start in CI without it.
const PROFILE =
  'abi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n}\n';

function installCage() {
  /** @type {import('node:child_process').ExecFileSyncOptions} */
  const options = { cwd: REPO, stdio: ['pipe', 'inherit', 'inherit'] };
  execFileSync('sudo', ['apt-get', 'update', '-q'], options);
  execFileSync('sudo', ['apt-get', 'install', '-y', '-q', 'bubblewrap'], options);
  execFileSync('sudo', ['tee', '/etc/apparmor.d/bwrap'], { ...options, input: PROFILE });
  execFileSync('sudo', ['apparmor_parser', '-r', '/etc/apparmor.d/bwrap'], options);
  execFileSync('node', ['scripts/kit/kooi.mjs', '--proef'], options);
}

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
  assemble(app, { repo: REPO });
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

/** @param {string} app @param {string} rel */
function copyFixture(app, rel) {
  const to = path.join(app, rel);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(path.join(FILES, `${rel}.fixture`), to);
}

const fixtures = () =>
  readdirSync(FILES, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.fixture'))
    .map((file) => file.slice(0, -'.fixture'.length));

/**
 * Replaces the one occurrence of `find`; anything else means the change does not fit.
 * @param {string} app @param {string} file @param {string[]} change find and replace
 */
function replaceOnce(app, file, [find = '', replace = '']) {
  const text = readFileSync(path.join(app, file), 'utf8');
  if (text.split(find).length !== 2) throw new Error(`${file}: does not hold exactly once:\n${find}`);
  writeFileSync(
    path.join(app, file),
    text.replace(find, () => replace),
  );
}

/**
 * `pnpm new:resource invoices`, and every change it prints for existing tests and the security declaration.
 * @param {string} app
 */
function generate(app) {
  const args = ['new:resource', 'invoices', '--roles', 'user,admin'];
  console.log(`$ pnpm ${args.join(' ')}`);
  const output = execFileSync('pnpm', args, { cwd: app, env: appEnv(app), encoding: 'utf8' });
  console.log(output);
  const block = /^--- (.+)\nreplace:\n([\s\S]*?)\nwith:\n([\s\S]*?)(?=\n\n(?:--- |Security suite:|Then:))/gm;
  const printed = [...output.matchAll(block)];
  if (printed.length !== output.split('\nreplace:\n').length - 1 || printed.length === 0) {
    throw new Error('the printed changes of the generator could not all be read');
  }
  for (const [, file = '', ...change] of printed) replaceOnce(app, file, change);
}

/**
 * The samples the generator prints as INVULLEN; the tester's part of a real app.
 * @param {string} app
 */
function fillSamples(app) {
  const file = 'test/security/app/resources.ts';
  const text = readFileSync(path.join(app, file), 'utf8');
  const placeholder = /sample: \{\s*create: \{\s*\/\/ INVULLEN[\s\S]*?(?=\n\s*lijst: 'GET \/invoices')/;
  if (!placeholder.test(text)) throw new Error(`${file}: the INVULLEN samples of invoices are not there`);
  const sample = `sample: {
      create: { number: 'securitytest-a' },
      createTweede: { number: 'securitytest-b%_' },
      spoof: { number: 'securitytest-spoof' },
      update: { number: 'securitytest-new' },
    },`;
  writeFileSync(
    path.join(app, file),
    text.replace(placeholder, () => sample),
  );
}

/**
 * Step 2: the app of the spec on top of the assembled starter.
 * @param {string} app
 */
export function buildApp(app) {
  copyFixture(app, 'docs/specs/invoices.md');
  generate(app);
  fillSamples(app);
  const migration = readdirSync(path.join(app, 'db/migrations')).find((file) => file.endsWith('_invoices.sql'));
  if (migration === undefined) throw new Error('the generator made no migration');
  for (const rel of fixtures().filter((rel) => rel !== 'docs/specs/invoices.md')) copyFixture(app, rel);
  for (const raw of edits) {
    const edit = raw.file === MIGRATION ? { ...raw, file: `db/migrations/${migration}` } : raw;
    if ('append' in edit) appendFileSync(path.join(app, edit.file), edit.append);
    else replaceOnce(app, edit.file, [edit.find, edit.replace]);
  }
  for (const [file, find, replace] of replacedTexts) {
    const text = readFileSync(path.join(app, file), 'utf8');
    if (!text.includes(find)) throw new Error(`${file}: '${find}' is not there`);
    writeFileSync(path.join(app, file), text.replaceAll(find, replace));
  }
  commit(app, 'feat: the app of the end proof');
}

/**
 * Step 3.
 * @param {string} app
 */
function generateSchema(app) {
  must(app, 'pnpm', ['db:generate']);
  git(app, ['add', 'db/schema.snapshot.sql', 'src/api/db/schema.ts', 'src/core/api/db/schema.ts']);
  git(app, [
    '-c',
    'user.name=proof',
    '-c',
    'user.email=proof@example.invalid',
    'commit',
    '-q',
    '-m',
    'chore: db:generate',
  ]);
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

/**
 * Step 6: one byte in a kit file has to be named by step 5.
 * @param {string} app @param {ReturnType<typeof assembleProof>} start
 */
export function counterProof(app, start) {
  const file = 'src/web/ui/kit.ts';
  appendFileSync(path.join(app, file), ' ');
  const problems = kitProblems(app, start);
  for (const problem of problems) console.log(problem);
  return problems.includes(`changed: ${file}`) ? 0 : 1;
}

/** @param {string} app @param {keyof typeof CHECKS} job */
function prove(app, job) {
  const start = step('step 1: assemble, commit, install, hash', () => assembleProof(app));
  step('step 2: apply the app, commit', () => buildApp(app));
  step('step 3: pnpm db:generate, commit', () => generateSchema(app));
  /** @type {[name: string, code: number][]} */
  const results = CHECKS[job].map((check) => [
    `step 4: pnpm ${check}`,
    step(`step 4: pnpm ${check}`, () => status(app, 'pnpm', [check])),
  ]);
  results.push(['step 5: kit files unchanged', step('step 5: kit files unchanged', () => checkKit(app, start))]);
  // kit-app-parts/AC-43 can fail: without the skip link in the shell the browser tests have to be red, on kit-shell too.
  if (job === 'ui' && process.env['UI_DEEL'] !== '2/2') {
    const name = 'step 7: no skip link, so pnpm ui:check has to be red';
    replaceOnce(app, 'src/core/web/ui/shell-frame.tsx', ['{uiTexts.skipToContent}', 'Elsewhere']);
    results.push([name, step(name, () => (status(app, 'pnpm', ['ui:check']) === 0 ? 1 : 0))]);
  }
  if (job === 'rest') {
    results.push(['step 6: counter-proof', step('step 6: counter-proof', () => counterProof(app, start))]);
  }
  return results;
}

/** @param {string} job */
function main(job) {
  if (job !== 'db' && job !== 'ui' && job !== 'rest')
    throw new Error('usage: node scripts/kit/app-proof/run.mjs db|ui|rest');
  if (job === 'rest' && process.env['CI'] === 'true') {
    step('the cage', installCage);
  }
  const app = realpathSync(mkdtempSync(path.join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'app-proof-')));
  console.log(`proof app: ${app}`);
  let green = false;
  try {
    const results = prove(app, job);
    console.log('\n=== summary');
    for (const [name, code] of results) console.log(`${name}: exit ${String(code)}`);
    green = results.every(([, code]) => code === 0);
  } finally {
    const output = path.join(app, '.runner-output');
    if (!green && existsSync(output)) cpSync(output, path.join(REPO, '.runner-output'), { recursive: true });
  }
  if (!green) process.exitCode = 1;
}

if (import.meta.main) main(process.argv[2] ?? '');
