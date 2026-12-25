// touched-tests (lesson #1318): `node scripts/kit/touched-tests.mjs` runs, while building, the unit tests that the
// changes of this branch touch, before the review: those that import a changed file (`vitest related`), those that name
// one by its full path, and the by-path tests of gate:push (scripts/kit/push-by-path.mjs). Changed = committed,
// uncommitted, untracked and deleted, against the base of scripts/kit/basis.mjs; on main or a clean fresh branch the
// base is HEAD. Integration and e2e tests that name a changed file are printed, not run. This is for the build only:
// the pre-push and CI keep their own choice (ADR 0118).
// Known limit: a test that breaks for another reason, such as an exact list of a folder, is not found.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { leesGit, vergelijkingsbasis } from './basis.mjs';
import { commando, diffUitGit } from './gate-push.mjs';
import { byPathTests } from './push-by-path.mjs';

/** @typedef {import('./gate-push.mjs').Diff} Diff */
/** @typedef {{ file: string, text: string }} TestFile */
/** @typedef {{ run: (opdracht: { command: string, args: string[] }) => number, print: (line: string) => void }} Io */

/** A test that needs the runner or a browser. */
const ELSEWHERE = /^(src|test)\/.*\.int\.test\.tsx?$|^e2e\/.*\.spec\.ts$/;
/** What the unit and web projects of vitest.config.ts run. */
const UNIT = /^(src|test)\/.*\.test\.ts$|^src\/.*\.test\.tsx$/;
const NO_TEST = /^test\/rails\/fixtures\//;

/**
 * The tests for a diff.
 * @param {Diff} diff
 * @param {ReturnType<typeof byPathTests>} byPath
 * @param {readonly TestFile[]} tests every test file of the repository with its text
 * @returns {{ naming: string[], notRun: string[], related: string[] }} naming = every test that names a changed file,
 *   notRun = those of them that do not run here, related = what `vitest related` gets
 */
export function selectTests(diff, byPath, tests) {
  const naming = tests
    .filter(({ file }) => !NO_TEST.test(file) && (UNIT.test(file) || ELSEWHERE.test(file)))
    .filter(({ text }) => diff.changed.some((changed) => text.includes(changed)))
    .map(({ file }) => file)
    .toSorted();
  const notRun = naming.filter((file) => ELSEWHERE.test(file));
  const run = naming.filter((file) => !ELSEWHERE.test(file));
  return { naming, notRun, related: [...new Set([...diff.changed, ...(byPath.tests ?? []), ...run])] };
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
 * @returns {number} the exit code
 */
export function touchedTests(root, { run, print }) {
  const { diff, fout } = changes(root);
  const files = testFiles(root);
  if (diff === null || files.tests === null) {
    print(`touched-tests: ${fout ?? files.fout}`);
    return 1;
  }
  const byPath = byPathTests(root, diff);
  const { naming, notRun, related } = selectTests(diff, byPath, files.tests);
  const changed = new Set(diff.changed).size;
  print(`touched-tests: ${String(changed)} changed files, ${String(naming.length)} tests name one`);
  if (changed === 0) {
    print('nothing changed');
    return 0;
  }
  for (const file of notRun) print(`not run here: ${file}`);
  if (byPath.fout !== null) print(`touched-tests: ${byPath.fout}; its by-path tests are not chosen`);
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
  process.exitCode = touchedTests(process.cwd(), { run: spawnRun, print: (line) => console.info(line) });
}
