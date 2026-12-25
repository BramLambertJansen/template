// touched-tests (lesson #1318): `node scripts/kit/touched-tests.mjs` runs, while building, the unit tests that the
// changes of this branch touch, before the review: those that import a changed file (`vitest related`), those that name
// one by its full path, and the by-path tests of gate:push (scripts/kit/push-by-path.mjs). Changed = committed,
// uncommitted, untracked and deleted, against the base of scripts/kit/basis.mjs; on main or a clean fresh branch the
// base is HEAD. Integration and e2e tests that are changed or name a changed file are printed, not run. This is for the
// build only: the pre-push and CI keep their own choice (ADR 0118).
// A file that makes `vitest related` run the whole suite is not passed on: Vitest's forceRerunTriggers, the config file
// with what it imports, and the setup and global setup files with their relative imports, all read at run time.
// Known limits: a test that breaks for another reason, such as an exact list of a folder, is not found; a setup file's
// import without an extension or through a `#` alias is not followed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { loadConfigFromFile } from 'vite';
import { configDefaults } from 'vitest/config';
import { z } from 'zod';
import { leesGit, vergelijkingsbasis } from './basis.mjs';
import { commando, diffUitGit } from './gate-push.mjs';
import { byPathTests } from './push-by-path.mjs';

/** @typedef {import('./gate-push.mjs').Diff} Diff */
/** @typedef {{ file: string, text: string }} TestFile */
/** @typedef {{ run: (opdracht: { command: string, args: string[] }) => number, print: (line: string) => void }} Io */

/** A test that needs the runner or a browser. */
const ELSEWHERE = /^(src|test)\/.*\.int\.test\.tsx?$|^e2e\/.*\.spec\.ts$/;
const CONFIGS = ['vitest.config', 'vite.config'].flatMap((name) =>
  ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((extension) => `${name}.${extension}`),
);
const Files = z.union([z.string().transform((file) => [file]), z.array(z.string())]).default([]);
const Setup = z.object({ setupFiles: Files, globalSetup: Files });
const Config = Setup.extend({
  forceRerunTriggers: z.array(z.string()).optional(),
  projects: z.array(z.object({ test: Setup.prefault({}) })).default([]),
}).prefault({});
/** What the unit and web projects of vitest.config.ts run. */
const UNIT = /^(src|test)\/.*\.test\.ts$|^src\/.*\.test\.tsx$/;
const NO_TEST = /^test\/rails\/fixtures\//;

/**
 * The tests for a diff.
 * @param {object} input
 * @param {Diff} input.diff
 * @param {ReturnType<typeof byPathTests>} input.byPath
 * @param {readonly TestFile[]} input.tests every test file of the repository with its text
 * @param {(file: string) => boolean} input.runsAll whether a change to the file makes Vitest run the whole suite
 * @returns {{ naming: string[], run: string[], notRun: string[], wholeSuite: string[], related: string[] }}
 *   naming = every test that names a changed file, run = those of them that run here, notRun = the integration and e2e
 *   tests that are changed or name one, wholeSuite = changed files kept from Vitest, related = what it gets
 */
export function selectTests({ diff, byPath, tests, runsAll }) {
  const naming = tests
    .filter(({ file }) => !NO_TEST.test(file) && (UNIT.test(file) || ELSEWHERE.test(file)))
    .filter(({ text }) => diff.changed.some((changed) => text.includes(changed)))
    .map(({ file }) => file)
    .toSorted();
  const elsewhere = [...naming, ...diff.existing].filter((file) => ELSEWHERE.test(file));
  const run = naming.filter((file) => !ELSEWHERE.test(file));
  const wholeSuite = diff.changed.filter(runsAll);
  const passed = diff.changed.filter((file) => !runsAll(file));
  const related = [...new Set([...passed, ...(byPath.tests ?? []), ...run])];
  return { naming, run, notRun: [...new Set(elsewhere)].toSorted(), wholeSuite, related };
}

/**
 * The files and everything they import by a relative path, also a deleted one.
 * @param {readonly string[]} files absolute paths
 */
function withImports(files) {
  const found = new Set(files);
  // A Set also visits what is added while it is read.
  for (const file of found) {
    if (!existsSync(file)) continue;
    for (const { fileName } of ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles)
      if (fileName.startsWith('.')) found.add(path.resolve(path.dirname(file), fileName));
  }
  return [...found];
}

/**
 * Whether a change to a file makes `vitest related` run the whole suite, read from Vitest's default and the config.
 * @param {string} root
 * @returns {Promise<(file: string) => boolean>}
 */
async function wholeSuiteTrigger(root) {
  const real = realpathSync(root);
  const name = CONFIGS.find((file) => existsSync(path.join(real, file)));
  const env = { command: /** @type {const} */ ('serve'), mode: 'test' };
  const loaded = name === undefined ? null : await loadConfigFromFile(env, path.join(real, name), real, 'silent');
  const config = Config.parse(loaded?.config && Reflect.get(loaded.config, 'test'));
  const setup = [config, ...config.projects.map((project) => project.test)]
    .flatMap(({ setupFiles, globalSetup }) => [...setupFiles, ...globalSetup])
    .map((file) => path.resolve(real, file));
  const files = new Set(
    [...(loaded?.dependencies ?? []).map((file) => path.resolve(real, file)), ...withImports(setup)].map((file) =>
      path.relative(real, file).replaceAll(path.sep, '/'),
    ),
  );
  const globs = config.forceRerunTriggers ?? configDefaults.forceRerunTriggers;
  return (file) => {
    // Vitest matches with `dot: true`; matchesGlob skips a folder that starts with a dot.
    const shown = file.replaceAll(/(^|\/)\.(?=[^/]*\/)/g, '$1_');
    return files.has(file) || globs.some((glob) => path.matchesGlob(shown, glob));
  };
}

/**
 * Every changed path of the worktree against the base, untracked files as added.
 * @param {string} root
 * @returns {{ diff: Diff, fout: null } | { diff: null, fout: string }}
 */
function changes(root) {
  const { basis, opMain, fout } = vergelijkingsbasis(root);
  // On main (also a clean fresh branch) the gates compare with HEAD^1; here only local work counts.
  if (!opMain && fout !== null) return { diff: null, fout };
  const base = opMain || basis === null ? 'HEAD' : basis;
  const tracked = leesGit(root, ['diff', '-z', '--name-status', '--no-renames', base, '--']);
  if (tracked.fout !== null) return { diff: null, fout: tracked.fout };
  const untracked = leesGit(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (untracked.fout !== null) return { diff: null, fout: untracked.fout };
  const added = untracked.uit.split('\0').filter(Boolean);
  return { diff: diffUitGit(tracked.uit + added.map((file) => `A\0${file}\0`).join('')), fout: null };
}

/**
 * The tracked and untracked test files that are on disk, with their text.
 * @param {string} root
 * @returns {{ tests: TestFile[], fout: null } | { tests: null, fout: string }}
 */
function testFiles(root) {
  const list = leesGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (list.fout !== null) return { tests: null, fout: list.fout };
  const tests = list.uit
    .split('\0')
    .filter((file) => /\.(test|spec)\.tsx?$/.test(file) && existsSync(path.join(root, file)))
    .map((file) => ({ file, text: readFileSync(path.join(root, file), 'utf8') }));
  return { tests, fout: null };
}

/**
 * @param {string} root
 * @param {Io} io
 * @returns {Promise<number>} the exit code
 */
export async function touchedTests(root, { run, print }) {
  const { diff, fout } = changes(root);
  const files = testFiles(root);
  if (diff === null || files.tests === null) {
    print(`touched-tests: ${fout ?? files.fout}`);
    return 1;
  }
  const byPath = byPathTests(root, diff);
  const runsAll = await wholeSuiteTrigger(root);
  const chosen = selectTests({ diff, byPath, tests: files.tests, runsAll });
  const { naming, notRun, wholeSuite, related } = chosen;
  const changed = new Set(diff.changed).size;
  print(`touched-tests: ${String(changed)} changed files, ${String(naming.length)} tests name one`);
  if (changed === 0) {
    print('nothing changed');
    return 0;
  }
  for (const file of notRun) print(`not run here: ${file}`);
  if (wholeSuite.length > 0)
    print(`whole suite left to the pre-push and CI, not passed to Vitest: ${wholeSuite.join(', ')}`);
  if (byPath.fout !== null) print(`touched-tests: ${byPath.fout}; its by-path tests are not chosen`);
  for (const file of chosen.run) print(`names a changed file: ${file}`);
  const opdracht = commando('test:unit', { format: [], lint: [], related });
  const code = opdracht === null ? 0 : run(opdracht);
  return code === 0 && byPath.fout === null ? 0 : 1;
}

/** @param {{ command: string, args: string[] }} opdracht */
function spawnRun({ command, args }) {
  const r = spawnSync(command, args, { stdio: 'inherit' });
  if (r.error !== undefined) console.error(`touched-tests: ${r.error.message}`);
  return r.status ?? 1;
}

if (import.meta.main) {
  process.exitCode = await touchedTests(process.cwd(), { run: spawnRun, print: (line) => console.info(line) });
}
