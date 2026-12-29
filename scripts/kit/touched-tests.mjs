// touched-tests (lesson #1318): `node scripts/kit/touched-tests.mjs` runs, while building, the unit tests that the
// changes of this branch touch, before the review: those that import a changed file (`vitest related`), those that name
// one by its full path or list a containing folder (readdir, glob, their sync forms or git ls-files), and the
// by-path tests of gate:push (scripts/kit/push-by-path.mjs). Changed = committed, uncommitted, untracked and deleted,
// against the base of scripts/kit/basis.mjs; on main or a clean fresh branch the base is HEAD. Integration and e2e
// tests that are changed, name a changed file or list its folder are printed, not run. This is for the build only:
// the pre-push and CI keep their own choice (ADR 0118).
// A file that makes `vitest related` run the whole suite is not passed on: Vitest's forceRerunTriggers, the config file
// with what it imports, and the setup and global setup files with their relative imports, all read at run time.
// Known limits: folder paths supplied by runtime variables cannot be resolved; a setup file's
// import without an extension or through a `#` alias is not followed.
// `node scripts/kit/touched-tests.mjs --readers <path> [<path> …]` lists why tests read each repository-relative file.
// It includes integration, e2e and pgTAP tests, uses the current worktree without a base comparison, and runs no tests.
// The scan recognizes full paths, folder listings, direct imports and other references by a relative path or a `#` alias.
// Of every other file under test, e2e, src and db/tests only a full path counts. Transitive imports are not followed, and
// a path or folder from a variable, a parameter, a helper or separate parts is not found; the output says so.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { loadConfigFromFile } from 'vite';
import { configDefaults } from 'vitest/config';
import { z } from 'zod';
import { readGit, comparisonBase } from './basis.mjs';
import { command, diffFromGit } from './gate-push.mjs';
import { byPathTests } from './push-by-path.mjs';

/** @typedef {import('./gate-push.mjs').Diff} Diff */
/** @typedef {{ file: string, text: string }} TestFile */
/** @typedef {{ run: (unitCommand: { command: string, args: string[] }) => number, print: (line: string) => void }} Io */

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
/** Where --readers looks. */
const READERS_IN = ['test', 'e2e', 'src', 'db/tests'];

/** @param {TestFile} test */
function isTestFile({ file }) {
  return !NO_TEST.test(file) && (UNIT.test(file) || ELSEWHERE.test(file));
}

/** @param {ts.Expression} expression */
function callName(expression) {
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return ts.isIdentifier(expression) ? expression.text : '';
}

/** @param {string} argument */
function unquote(argument) {
  const quote = argument.charAt(0);
  return (quote === "'" || quote === '"') && argument.endsWith(quote) ? argument.slice(1, -1) : argument;
}

/** @param {TestFile} test */
function listedFolders({ file, text }) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  /** @type {Map<string, string>} */
  const constants = new Map();
  /** @type {Set<string>} */
  const folders = new Set();

  /**
   * Resolve only static paths, relative to the repository root.
   * @param {ts.Expression | undefined} node
   * @returns {string | undefined}
   */
  function literal(node) {
    if (!node) return undefined;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) return constants.get(node.text);
    if (ts.isPropertyAccessExpression(node) && node.getText(source) === 'import.meta.dirname')
      return path.posix.dirname(file);
    if (!ts.isCallExpression(node) || !['join', 'resolve'].includes(callName(node.expression))) return undefined;
    const parts = node.arguments.map(literal);
    return parts.every((part) => part !== undefined) ? path.posix.join(...parts) : undefined;
  }

  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const value = literal(declaration.initializer);
      if (value !== undefined && ts.isIdentifier(declaration.name)) constants.set(declaration.name.text, value);
    }
  }

  /** @param {string | undefined} value */
  function add(value) {
    if (!value || value.startsWith('-')) return;
    const star = value.indexOf('*');
    const folder = star < 0 ? value : value.slice(0, value.lastIndexOf('/', star) + 1);
    if (folder) folders.add(path.posix.join(folder, '/'));
  }

  /** @param {ts.CallExpression} call */
  function listing(call) {
    const name = callName(call.expression);
    const [first] = call.arguments;
    if (['readdirSync', 'readdir', 'globSync', 'glob'].includes(name)) {
      if (first && ts.isArrayLiteralExpression(first)) first.elements.forEach((item) => add(literal(item)));
      else add(literal(first));
    }
  }

  /** @param {ts.CallExpression} call */
  function gitListing(call) {
    const name = callName(call.expression);
    const [first, second] = call.arguments;
    if (literal(first) === 'git' && second && ts.isArrayLiteralExpression(second)) {
      const [command, ...args] = second.elements.map(literal);
      if (command === 'ls-files') args.forEach(add);
    }
    if (name === 'git' && literal(first) === 'ls-files') call.arguments.slice(1).map(literal).forEach(add);
    if (name === 'exec' || name === 'execSync') {
      const [program, command, ...args] = literal(first)?.split(' ') ?? [];
      if (program === 'git' && command === 'ls-files') args.map(unquote).forEach(add);
    }
  }

  /** @param {ts.Node} node */
  function visit(node) {
    if (ts.isCallExpression(node)) {
      listing(node);
      gitListing(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return [...folders];
}

/**
 * The tests for a diff.
 * @param {object} input
 * @param {Diff} input.diff
 * @param {ReturnType<typeof byPathTests>} input.byPath
 * @param {readonly TestFile[]} input.tests every test file of the repository with its text
 * @param {(file: string) => boolean} input.runsAll whether a change to the file makes Vitest run the whole suite
 * @returns {{ naming: string[], listing: string[], run: string[], notRun: string[], wholeSuite: string[], related: string[] }}
 *   naming = every test that names a changed file, listing = tests listing its folder, run = local matches,
 *   notRun = changed or matching integration and e2e tests, wholeSuite = changed files kept from Vitest, related = what it gets
 */
export function selectTests({ diff, byPath, tests, runsAll }) {
  const candidates = tests.filter(isTestFile);
  const listing = (diff.changed.length ? candidates : [])
    .filter((test) => listedFolders(test).some((folder) => diff.changed.some((file) => file.startsWith(folder))))
    .map((test) => test.file)
    .toSorted();
  const naming = candidates
    .filter(({ text }) => diff.changed.some((changed) => text.includes(changed)))
    .map(({ file }) => file)
    .toSorted();
  const matched = [...new Set([...naming, ...listing])];
  const elsewhere = [...matched, ...diff.existing].filter((file) => ELSEWHERE.test(file));
  const run = matched.filter((file) => !ELSEWHERE.test(file));
  const wholeSuite = diff.changed.filter(runsAll);
  const passed = diff.changed.filter((file) => !runsAll(file));
  const related = [...new Set([...passed, ...byPath, ...run])];
  return { naming, listing, run, notRun: [...new Set(elsewhere)].toSorted(), wholeSuite, related };
}

/** @param {string} text */
function importNames(text) {
  return ts.preProcessFile(text, true, true).importedFiles.map(({ fileName }) => fileName);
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
    for (const fileName of importNames(readFileSync(file, 'utf8')))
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
 * @returns {{ diff: Diff, error: null } | { diff: null, error: string }}
 */
function changes(root) {
  const { baseRef, opMain, error } = comparisonBase(root);
  // On main (also a clean fresh branch) the gates compare with HEAD^1; here only local work counts.
  if (!opMain && error !== null) return { diff: null, error };
  const base = opMain || baseRef === null ? 'HEAD' : baseRef;
  const tracked = readGit(root, ['diff', '-z', '--name-status', '--no-renames', base, '--']);
  if (tracked.error !== null) return { diff: null, error: tracked.error };
  const untracked = readGit(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (untracked.error !== null) return { diff: null, error: untracked.error };
  const added = untracked.out.split('\0').filter(Boolean);
  return { diff: diffFromGit(tracked.out + added.map((file) => `A\0${file}\0`).join('')), error: null };
}

/**
 * The tracked and untracked files that are on disk, with their text.
 * @param {string} root
 * @param {readonly string[]} folders none = the whole repository
 * @param {(file: string) => boolean} wanted
 * @returns {{ tests: TestFile[], error: null } | { tests: null, error: string }}
 */
function filesWithText(root, folders, wanted) {
  const list = readGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...folders]);
  if (list.error !== null) return { tests: null, error: list.error };
  const tests = [...new Set(list.out.split('\0'))]
    .filter((file) => wanted(file) && statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile())
    .map((file) => ({ file, text: readFileSync(path.join(root, file), 'utf8') }));
  return { tests, error: null };
}

/** @param {string} root */
function testFiles(root) {
  return filesWithText(root, [], (file) => /\.(test|spec)\.tsx?$/.test(file));
}

/** @param {TestFile} test */
function literals({ file, text }) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  function visit(node) {
    if (ts.isStringLiteralLike(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}

/**
 * The files behind names that start with `./`, `../` or `#`, relative to the repository root.
 * @param {string} root
 * @param {string} from the file that holds the names
 * @param {readonly string[]} names
 */
function resolved(root, from, names) {
  const importer = path.join(root, from);
  const options = { moduleResolution: ts.ModuleResolutionKind.Bundler };
  const { resolve } = createRequire(importer);
  /** @param {string} name */
  function target(name) {
    if (/^\.{1,2}\//.test(name))
      return (
        ts.resolveModuleName(name, importer, options, ts.sys).resolvedModule?.resolvedFileName ??
        path.resolve(path.dirname(importer), name)
      );
    if (!name.startsWith('#')) return undefined;
    try {
      return resolve(name);
    } catch {
      // No such alias, or no such file: then it is not a file that was asked for either.
      return undefined;
    }
  }
  return new Set(
    names
      .map(target)
      .filter((file) => file !== undefined)
      .map((file) => path.relative(root, file).split(path.sep).join('/')),
  );
}

/**
 * The files to look up, relative to the root, or what is wrong with the arguments.
 * @param {string} root
 * @param {readonly string[]} inputs
 * @returns {{ paths: string[], error: null } | { paths: null, error: string }}
 */
function askedFiles(root, inputs) {
  if (inputs.length === 0) return { paths: null, error: '--readers requires at least one file path' };
  const below = readGit(root, ['rev-parse', '--show-prefix']);
  if (below.error !== null) return { paths: null, error: below.error };
  if (below.out.trim() !== '') return { paths: null, error: 'run --readers from the root of the repository' };
  const paths = [];
  for (const input of inputs) {
    const file = path.relative(root, path.resolve(root, input)).split(path.sep).join('/');
    if (path.isAbsolute(input) || file === '..' || file.startsWith('../'))
      return { paths: null, error: `expected a repository-relative file path: ${input}` };
    if (!statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile())
      return { paths: null, error: `file does not exist or is not a regular file: ${input}` };
    paths.push(file);
  }
  return { paths: [...new Set(paths)], error: null };
}

/**
 * Why a file reads another one, as a line of the list; undefined = it does not, as far as the scan can tell.
 * @param {string} root
 * @param {TestFile} reader
 * @returns {(file: string) => string | undefined}
 */
function readerLine(root, reader) {
  const test = isTestFile(reader);
  // A Vite glob from the root starts with a slash.
  const folders = test ? listedFolders(reader).map((folder) => folder.replace(/^\//, '')) : [];
  const imports = resolved(root, reader.file, test ? importNames(reader.text) : []);
  const references = resolved(root, reader.file, test ? literals(reader) : []);
  const elsewhere = (test && ELSEWHERE.test(reader.file)) || reader.file.startsWith('db/tests/');
  const mark = elsewhere ? ' [not run here]' : test ? '' : ' [not a test]';
  return (file) => {
    const reasons = [];
    if (reader.text.includes(file)) reasons.push('names the full path');
    if (folders.some((folder) => file.startsWith(folder))) reasons.push('lists a containing folder');
    if (imports.has(file)) reasons.push('imports directly');
    else if (references.has(file)) reasons.push('refers to it');
    return reasons.length === 0 ? undefined : `  ${reader.file} (${reasons.join(', ')})${mark}`;
  };
}

/**
 * @param {string} root
 * @param {string[]} inputs
 */
function showReaders(root, inputs) {
  const asked = askedFiles(root, inputs);
  const files = filesWithText(root, READERS_IN, () => true);
  if (asked.paths === null || files.tests === null) {
    console.error(`touched-tests: ${asked.error ?? files.error}`);
    return 1;
  }
  const lines = files.tests.toSorted((a, b) => a.file.localeCompare(b.file)).map((file) => readerLine(root, file));
  console.info(
    'touched-tests: test readers. Transitive imports are not followed. A path or folder that comes from a variable, a parameter, a helper or separate parts is not found.',
  );
  for (const file of asked.paths) {
    const found = lines.map((line) => line(file)).filter((line) => line !== undefined);
    console.info([`${file}:`, ...(found.length === 0 ? ['  No readers found by this scan.'] : found)].join('\n'));
  }
  return 0;
}

/**
 * @param {string} root
 * @param {Io} io
 * @returns {Promise<number>} the exit code
 */
export async function touchedTests(root, { run, print }) {
  const { diff, error } = changes(root);
  const files = testFiles(root);
  if (diff === null || files.tests === null) {
    print(`touched-tests: ${error ?? files.error}`);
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
  for (const file of chosen.run) {
    if (naming.includes(file)) print(`names a changed file: ${file}`);
    if (chosen.listing.includes(file)) print(`lists a changed folder: ${file}`);
  }
  const unitCommand = command('test:unit', { format: [], lint: [], related });
  const code = unitCommand === null ? 0 : run(unitCommand);
  return code === 0 ? 0 : 1;
}

/** @param {{ command: string, args: string[] }} command */
function spawnRun({ command, args }) {
  const r = spawnSync(command, args, { stdio: 'inherit' });
  if (r.error !== undefined) console.error(`touched-tests: ${r.error.message}`);
  return r.status ?? 1;
}

if (import.meta.main) {
  const [, , option, ...paths] = process.argv;
  process.exitCode =
    option === '--readers'
      ? showReaders(process.cwd(), paths)
      : await touchedTests(process.cwd(), { run: spawnRun, print: (line) => console.info(line) });
}
