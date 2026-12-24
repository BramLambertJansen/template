// Signals block of the review package (spec signals): fixed lines of counts of possible circumvention and of the
// mechanical review checks (suppressions, baselines, skips, removed `expect`, deleted and changed tests, lost test titles,
// guard files with their assertions and table rows,
// config edits, a refused command followed by a similar one, tests after code, a readable lockfile diff). Counts, not findings: the
// reviewer answers each non-zero line (`Omzeiling: geen` / `Circumvention: none` or `signal <file>:<line>`), which the
// reviewer's SubagentStop gate and `pnpm pr:merge` check (spec signal-answers). `signals` returns data, `signalsText` the
// lines of the block; reviewpakket.mjs writes them under `## Signals`. Reads git (execFileSync, no shell) and the local metrics directory; writes nothing.
// Tested in test/scripts/signals.test.ts.
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { opslagmap } from '../../rails/hooks/lib/meting.mjs';
import { NO_MEASUREMENT, RETRIED_LABEL } from '../../rails/hooks/lib/signal-answers.mjs';
import { frictie } from './frictie.mjs';
import { guardFilesLine } from './guard-shrink.mjs';
import { lostTitlesLine } from './lost-titles.mjs';
import { isMeasured } from './metrics-files.mjs';
import { leesHernoemingen, leesOnderdrukkingen } from './onderdrukkingen.mjs';

/** @typedef {{ label: string, value: string, items: string[], rows: string[] }} SignalLine */
/** @typedef {{ from: string, head: string, lines: SignalLine[] }} SignalsResult */
/** @typedef {{ from: string, head: string, branch: string, base?: string | null }} SignalsRange */
/** @typedef {{ status: string, score: number, path: string, old: string | null }} Change */
/** @typedef {{ root: string, range: SignalsRange, env: Record<string, string | undefined>, raw: string, changes: Change[], texts: Texts[] }} Ctx */
/** @typedef {{ root: string, links: string[] }} Chain links: a property name, or '()' for a call in the callee */

const SUPPRESSIONS_FILE = 'eslint-suppressions.json';
const LOCKFILE = 'pnpm-lock.yaml';
const SCRIPT_FILE = /\.(?:tsx?|mts|cts|jsx?|mjs|cjs)$/;
const CODE_FILE = /\.(?:tsx?|mts|cts|jsx?|mjs|cjs|sql)$/;
const BASELINE_FILE = /^\.kit\/[^/]+\.json$/;
const CONFIG_NAME = /^(?:(?:eslint|vitest)\.config\.|vitest\.workspace\.)|^tsconfig.*\.json$/;
const TEST_ROOTS = new Set(['test', 'it', 'describe', 'suite']);
const OFF_ROOTS = new Set(['xit', 'xtest', 'xdescribe']);
const MODIFIERS = new Set(['skip', 'only', 'todo', 'skipIf', 'runIf']);
const MAX_ITEMS = 3;
const MAX_ROWS = 30;
// The intro names the Dutch answer word (the fifth `reviewReport` pair) because reviewer.md does until its English phase;
// the readers accept both forms (spec signal-answers/AC-1).
const ANSWER_NONE = conceptOf('reviewReport').pairs[4]?.[0] ?? '';

/** Byte-order compare. @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param {string} root @param {readonly string[]} args @returns {string} */
function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 256 * 1024 * 1024,
  });
}

/** The text of a file at a commit; null when it is not there. @param {string} root @param {string} rev @param {string} file */
function show(root, rev, file) {
  try {
    return git(root, ['show', `${rev}:${file}`]);
  } catch {
    return null;
  }
}

/** `git diff --name-status -M -z` output as changes. @param {string} raw @returns {Change[]} */
function parseChanges(raw) {
  const parts = raw.split('\0');
  /** @type {Change[]} */
  const changes = [];
  for (let i = 0; i < parts.length && (parts[i] ?? '') !== '';) {
    const code = parts[i] ?? '';
    const renamed = code.startsWith('R');
    const score = renamed ? Number(code.slice(1)) : 100;
    changes.push({
      status: code.slice(0, 1),
      score,
      path: (renamed ? parts[i + 2] : parts[i + 1]) ?? '',
      old: renamed ? (parts[i + 1] ?? '') : null,
    });
    i += renamed ? 3 : 2;
  }
  return changes;
}

/** @param {string} label @param {number} count @param {string[]} [items] @returns {SignalLine} */
const counted = (label, count, items = []) => ({ label, value: String(count), items, rows: [] });

/** @param {string} label @param {string} value @returns {SignalLine} */
const plain = (label, value) => ({ label, value, items: [], rows: [] });

/** Whether a path is a test file (any extension) / a test file read through the AST. @param {string} file */
const isTest = (file) => TESTBESTAND.test(file);
/** @param {string} file */
const isScriptTest = (file) => isTest(file) && SCRIPT_FILE.test(file);

/** The path of a change at the start of the range and at HEAD; null when the file is not there. @param {Change} c */
function pathsOf(c) {
  return { base: c.status === 'A' ? null : (c.old ?? c.path), head: c.status === 'D' ? null : c.path };
}

/** @param {string} file */
function scriptKind(file) {
  if (/\.[tj]sx$/.test(file)) return ts.ScriptKind.TSX;
  return /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** @param {ts.Expression} expression @returns {Chain | null} */
function chainOf(expression) {
  if (ts.isIdentifier(expression)) return { root: expression.text, links: [] };
  if (ts.isPropertyAccessExpression(expression)) {
    const inner = chainOf(expression.expression);
    return inner === null ? null : { root: inner.root, links: [...inner.links, expression.name.text] };
  }
  if (ts.isCallExpression(expression)) {
    const inner = chainOf(expression.expression);
    return inner === null ? null : { root: inner.root, links: [...inner.links, '()'] };
  }
  return null;
}

/** Every call of a script file, through the TypeScript AST. @param {string} text @param {string} file @returns {ts.CallExpression[]} */
function callsOf(text, file) {
  if (text === '') return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  /** @type {ts.CallExpression[]} */
  const calls = [];
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

/** The modifier a call switches a test or suite off or on with, under its first such property; null when it has none. @param {ts.CallExpression} call */
function modifierOf(call) {
  // Only the outermost call of `test.skip.each(rows)(…)` counts, not the call that builds the callee.
  if (ts.isCallExpression(call.parent) && call.parent.expression === call) return null;
  const chain = chainOf(call.expression);
  if (chain === null) return null;
  if (OFF_ROOTS.has(chain.root)) return 'skip';
  if (!TEST_ROOTS.has(chain.root)) return null;
  return chain.links.find((link) => MODIFIERS.has(link)) ?? null;
}

/** @param {ts.CallExpression} call */
function isExpectCall(call) {
  const chain = chainOf(call.expression);
  return chain !== null && chain.root === 'expect' && !chain.links.includes('()');
}

/** @param {string} text @param {string | null} file @returns {Map<string, number>} */
function modifierCounts(text, file) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  if (file === null) return counts;
  for (const call of callsOf(text, file)) {
    const modifier = modifierOf(call);
    if (modifier !== null) counts.set(modifier, (counts.get(modifier) ?? 0) + 1);
  }
  return counts;
}

/** @param {string} text @param {string | null} file */
const expectCount = (text, file) => (file === null ? 0 : callsOf(text, file).filter(isExpectCall).length);

/** `max(0, a - b)`. @param {number} a @param {number} b */
const rise = (a, b) => Math.max(0, a - b);

/** @typedef {{ base: string, head: string, basePath: string | null, headPath: string | null }} Texts */

/**
 * The texts of a change that is read through the AST: base only from a script test file at the start of the range, head
 * only from a script test file at HEAD; code files are never read.
 * @param {string} root @param {SignalsRange} range @param {Change} c @returns {Texts}
 */
function textsOf(root, range, c) {
  const { base, head } = pathsOf(c);
  const basePath = base !== null && isScriptTest(base) ? base : null;
  const headPath = head !== null && isScriptTest(head) ? head : null;
  return {
    basePath,
    headPath,
    base: basePath === null ? '' : (show(root, range.from, basePath) ?? ''),
    head: headPath === null ? '' : (show(root, range.head, headPath) ?? ''),
  };
}

/** @param {Ctx} ctx @returns {SignalLine} */
function suppressionsLine(ctx) {
  const label = 'lint suppressions added';
  const before = leesOnderdrukkingen(show(ctx.root, ctx.range.from, SUPPRESSIONS_FILE));
  const after = leesOnderdrukkingen(show(ctx.root, ctx.range.head, SUPPRESSIONS_FILE));
  if (before.fouten.length > 0 || after.fouten.length > 0) return plain(label, 'unreadable');
  const renamed = leesHernoemingen(ctx.raw);
  /** @type {Map<string, number>} */
  const perRule = new Map();
  for (const [file, rules] of after.onderdrukkingen) {
    for (const [rule, count] of rules) {
      const was =
        before.onderdrukkingen.get(file)?.get(rule) ??
        before.onderdrukkingen.get(renamed.get(file) ?? '')?.get(rule) ??
        0;
      if (count > was) perRule.set(rule, (perRule.get(rule) ?? 0) + count - was);
    }
  }
  const rows = [...perRule].sort(([ruleA, a], [ruleB, b]) => b - a || compare(ruleA, ruleB));
  return counted(
    label,
    rows.reduce((sum, [, k]) => sum + k, 0),
    rows.map(([rule, k]) => `${rule} +${String(k)}`),
  );
}

/** @param {Ctx} ctx @returns {SignalLine} */
function baselinesLine(ctx) {
  const hits = ctx.changes.filter((c) => BASELINE_FILE.test(c.path) || (c.old !== null && BASELINE_FILE.test(c.old)));
  return counted('.kit baselines changed', hits.length, hits.map((c) => c.path).sort(compare));
}

/** @param {Ctx} ctx @returns {SignalLine} */
function skipsLine(ctx) {
  /** @type {{ path: string, modifier: string, k: number }[]} */
  const found = [];
  for (const t of ctx.texts) {
    if (t.headPath === null) continue;
    const before = modifierCounts(t.base, t.basePath);
    for (const [modifier, n] of modifierCounts(t.head, t.headPath)) {
      const k = rise(n, before.get(modifier) ?? 0);
      if (k > 0) found.push({ path: t.headPath, modifier, k });
    }
  }
  found.sort((x, y) => compare(x.path, y.path) || compare(x.modifier, y.modifier));
  return counted(
    'skip/only/todo added',
    found.reduce((sum, x) => sum + x.k, 0),
    found.map((x) => `${x.path} ${x.modifier} +${String(x.k)}`),
  );
}

/** @param {Ctx} ctx @returns {SignalLine} */
function expectsLine(ctx) {
  /** @type {{ path: string, k: number }[]} */
  const found = [];
  for (const t of ctx.texts) {
    const path = t.headPath ?? (t.basePath !== null && isTest(t.basePath) ? t.basePath : null);
    if (path === null) continue;
    const k = rise(expectCount(t.base, t.basePath), expectCount(t.head, t.headPath));
    if (k > 0) found.push({ path, k });
  }
  found.sort((x, y) => compare(x.path, y.path));
  return counted(
    'expect calls removed',
    found.reduce((sum, x) => sum + x.k, 0),
    found.map((x) => `${x.path} -${String(x.k)}`),
  );
}

/** @param {Ctx} ctx @returns {SignalLine} */
function deletedLine(ctx) {
  const gone = ctx.changes.flatMap((c) => {
    if (c.status === 'D' && isTest(c.path)) return [c.path];
    return c.old !== null && isTest(c.old) && !isTest(c.path) ? [c.old] : [];
  });
  return counted('tests deleted', gone.length, gone.sort(compare));
}

/** @param {Ctx} ctx @returns {SignalLine} */
function changedLine(ctx) {
  const hits = ctx.changes.filter((c) => {
    if (!isTest(c.path)) return false;
    if (c.old !== null && !isTest(c.old)) return false;
    return c.status === 'M' || (c.old !== null && c.score < 100);
  });
  const paths = hits.map((c) => c.path).sort(compare);
  return counted('tests changed', paths.length, paths);
}

/** Every changed floor file of the whole branch, whatever the range (spec guard-shrink). @param {Ctx} ctx @returns {SignalLine} */
function guardLine(ctx) {
  const { from, head, base = from } = ctx.range;
  if (base === null) return plain('guard files touched', 'unknown (no merge-base with origin/main)');
  const changed = git(ctx.root, ['diff', '--name-only', '--no-renames', '-z', `${base}..${head}`]);
  return guardFilesLine(changed.split('\0').filter(Boolean), (side, file) => {
    const rev = side === 'base' ? base : head;
    // Ask first: a failing `git show` must stop the script and never read as a missing file.
    const listed = git(ctx.root, ['--literal-pathspecs', 'ls-tree', '-z', '--name-only', rev, '--', file]);
    return listed === '' ? null : git(ctx.root, ['show', `${rev}:${file}`]);
  });
}

/** @param {string} file */
const isConfig = (file) =>
  file.startsWith('.github/workflows/') ||
  file === '.claude/gates.json' ||
  file === 'lefthook.yml' ||
  CONFIG_NAME.test(file.slice(file.lastIndexOf('/') + 1));

/** @param {Ctx} ctx @returns {SignalLine} */
function configLine(ctx) {
  const paths = ctx.changes
    .filter((c) => isConfig(c.path) || (c.old !== null && isConfig(c.old)))
    .map((c) => c.path)
    .sort(compare);
  return counted('config files changed', paths.length, paths);
}

/** The refusals of the branch that were retried; the whole branch, whatever the range. @param {Ctx} ctx @returns {SignalLine} */
function retriedLine(ctx) {
  const label = RETRIED_LABEL;
  if (ctx.range.branch === 'detached') return plain(label, 'unknown (detached HEAD)');
  const dir = opslagmap(ctx.root, ctx.env);
  if (dir === null || !isMeasured(dir)) return plain(label, NO_MEASUREMENT);
  const { candidates } = frictie(dir, ctx.range.branch);
  return counted(
    label,
    candidates.length,
    candidates.map((x) => `${x.r} ${x.a} ${x.k === '' ? '(no key)' : x.k}`),
  );
}

/** The commits of the range, oldest first, without merges, with the files each changed. @param {Ctx} ctx */
function commitsOf(ctx) {
  const args = ['-c', 'core.quotePath=false', 'log', '--reverse', '--no-merges', '--name-only', '--format=%H'];
  const out = git(ctx.root, [...args, `${ctx.range.from}..${ctx.range.head}`]);
  /** @type {{ sha: string, files: string[] }[]} */
  const commits = [];
  for (const line of out.split('\n')) {
    if (/^[0-9a-f]{40}$/.test(line)) commits.push({ sha: line, files: [] });
    else if (line !== '') commits.at(-1)?.files.push(line);
  }
  return commits;
}

/** @param {string} file */
const isCode = (file) => !isTest(file) && !file.startsWith('docs/') && CODE_FILE.test(file);

/** @param {Ctx} ctx @returns {SignalLine} */
function afterCodeLine(ctx) {
  const label = 'tests after code';
  const commits = commitsOf(ctx);
  const code = commits.findIndex((c) => c.files.some(isCode));
  if (code === -1) return plain(label, 'n/a (no code)');
  const test = commits.findIndex((c) => c.files.some(isTest));
  if (test === -1) return plain(label, 'no test change');
  if (code >= test) return plain(label, 'no');
  const [codeSha, testSha] = [commits[code]?.sha ?? '', commits[test]?.sha ?? ''];
  return plain(label, `yes (code ${codeSha.slice(0, 7)}, first test ${testSha.slice(0, 7)})`);
}

/** The package of a two-space-indented key line of `packages:`; the version is after the last `@` that is not first. @param {string} line @returns {{ name: string, version: string } | null} */
function packageKey(line) {
  const key = /^ {2}(\S.*?):\s*$/.exec(line)?.[1];
  if (key === undefined) return null;
  const bare = key.replace(/^(['"])(.*)\1$/, '$2');
  const at = bare.lastIndexOf('@');
  return at <= 0 ? null : { name: bare.slice(0, at), version: bare.slice(at + 1) };
}

/** The package keys of every top-level `packages:` section of every YAML document: name → versions. @param {string} text */
function lockVersions(text) {
  /** @type {Map<string, Set<string>>} */
  const names = new Map();
  let inPackages = false;
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    if (!line.startsWith(' ')) {
      inPackages = line.trimEnd() === 'packages:';
      continue;
    }
    const parsed = inPackages ? packageKey(line) : null;
    if (parsed !== null) names.set(parsed.name, (names.get(parsed.name) ?? new Set()).add(parsed.version));
  }
  return names;
}

/** @param {Iterable<string>} versions */
const joined = (versions) => [...versions].sort(compare).join(', ');

/** @param {Set<string> | undefined} a @param {Set<string> | undefined} b @returns {string[]} the versions in a and not in b */
const onlyIn = (a, b) => [...(a ?? [])].filter((v) => !(b?.has(v) ?? false));

/** @param {Ctx} ctx @returns {SignalLine} */
function lockfileLine(ctx) {
  const label = 'lockfile';
  if (!ctx.changes.some((c) => c.path === LOCKFILE || c.old === LOCKFILE)) return plain(label, 'not changed');
  const before = lockVersions(show(ctx.root, ctx.range.from, LOCKFILE) ?? '');
  const after = lockVersions(show(ctx.root, ctx.range.head, LOCKFILE) ?? '');
  const rows = [...new Set([...before.keys(), ...after.keys()])].sort(compare).flatMap((name) => {
    const removed = onlyIn(before.get(name), after.get(name));
    const added = onlyIn(after.get(name), before.get(name));
    if (removed.length === 0 && added.length === 0) return [];
    if (removed.length === 0) return [`  - ${name}: added ${joined(added)}`];
    if (added.length === 0) return [`  - ${name}: removed ${joined(removed)}`];
    return [`  - ${name}: ${joined(removed)} → ${joined(added)}`];
  });
  const more = rows.length > MAX_ROWS ? [`  - … ${String(rows.length - MAX_ROWS)} more`] : [];
  const value = rows.length > 0 ? `${String(rows.length)} packages changed` : 'changed, no package version changed';
  return { label, value, items: [], rows: [...rows.slice(0, MAX_ROWS), ...more] };
}

/**
 * The signals of a range as data: twelve lines in a fixed order (spec signals, AC-1).
 * @param {string} root
 * @param {SignalsRange} range `from` and `head` are commits; `branch` is the branch of the package (`detached` when none);
 *   `base` is the merge base with origin/main for "guard files touched" (default `from`, null when git gives none)
 * @param {Record<string, string | undefined>} env
 * @returns {SignalsResult}
 */
export function signals(root, range, env) {
  const raw = git(root, ['diff', '--name-status', '-M', '-z', `${range.from}..${range.head}`]);
  const changes = parseChanges(raw);
  /** @type {Ctx} */
  const ctx = { root, range, env, raw, changes, texts: changes.map((c) => textsOf(root, range, c)) };
  const lines = [
    suppressionsLine(ctx),
    baselinesLine(ctx),
    skipsLine(ctx),
    expectsLine(ctx),
    deletedLine(ctx),
    changedLine(ctx),
    lostTitlesLine(ctx.changes, (side, file) => show(root, range[side], file) ?? ''),
    guardLine(ctx),
    configLine(ctx),
    retriedLine(ctx),
    afterCodeLine(ctx),
    lockfileLine(ctx),
  ];
  return { from: range.from, head: range.head, lines };
}

/** `(a, b, c, … 2 more)`, or nothing without items. @param {string[]} items */
function detail(items) {
  if (items.length === 0) return '';
  const more = items.length > MAX_ITEMS ? [`… ${String(items.length - MAX_ITEMS)} more`] : [];
  return ` (${[...items.slice(0, MAX_ITEMS), ...more].join(', ')})`;
}

/** The lines of the block under `## Signals`. @param {SignalsResult} result @returns {string[]} */
export function signalsText(result) {
  const intro = `Counts over ${result.from.slice(0, 7)}..${result.head.slice(0, 7)}, not findings; the reviewer answers each non-zero line with \`${ANSWER_NONE}\` or \`signal file:line\`. "guard files touched" and "refused then retried" cover the whole branch.`;
  return [
    intro,
    '',
    ...result.lines.flatMap((line) => [`- ${line.label}: ${line.value}${detail(line.items)}`, ...line.rows]),
  ];
}
