// english-conversion-names/AC-21: the guard of an app gives `pnpm issue:lesson` the verdict that `pnpm issue:leerpunt`
// had in every form it knows; the old name, and a package.json with another script of either name, never pass without a
// question. The verdicts are written out here as the guard of the release before gave them (test/starter/
// guard-lesson.test.ts), so a change of the guard cannot move both at once.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';
import { GIT_ENV } from '../support/git-env.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const unchanged = { unchanged: true, kits: ['acme/kit'], remotes: () => [] };
const app = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };
const env = { ...app, lesson: () => unchanged };
const changed = { ...app, lesson: () => ({ ...unchanged, unchanged: false }) };

function judge(command: string, at = env, role?: string) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: 'Bash', tool_input: { command }, ...agent }, at);
}

function verdict(command: string, at = env, role?: string): 'deny' | 'ask' | 'allow' {
  const out = judge(command, at, role);
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const ROLES = ['developer', 'tester', 'reviewer', 'architect', 'an-unknown-agent'];

/** Whether the refusal is that of the lesson rule, and names the new command. */
const refusedAsLesson = (command: string, role?: string) =>
  judge(command, env, role).deny.some((line) => line.endsWith('(#34)') && line.includes('`pnpm issue:lesson create'));

const forms = (name: string) =>
  ['no', 'yes'].flatMap((answer) => [
    `pnpm ${name} create .pr-text/title .pr-text/body --opens-app=${answer}`,
    `pnpm ${name} comment 12 .pr-text/body --opens-app=${answer}`,
    `pnpm ${name} update 12 .pr-text/Lesson_1.title.md .pr-text/body-2.md --opens-app=${answer}`,
  ]);
const FORMS = forms('issue:lesson');
const OLD_FORMS = forms('issue:leerpunt');

const FILES = '.pr-text/title .pr-text/body';
const CREATE = `pnpm issue:lesson create ${FILES} --opens-app=no`;

const OTHER: readonly string[] = [
  `pnpm run issue:lesson create ${FILES} --opens-app=no`,
  `npm run issue:lesson create ${FILES} --opens-app=no`,
  `yarn issue:lesson create ${FILES} --opens-app=no`,
  `pnpm exec issue:lesson create ${FILES} --opens-app=no`,
  `pnpm --silent issue:lesson create ${FILES} --opens-app=no`,
  `pnpm -s run issue:lesson create ${FILES} --opens-app=no`,
  `pnpm issue:lesson create ${FILES} --opens-app=no --quiet`,
  `pnpm issue:lesson create ${FILES} extra --opens-app=no`,
  `pnpm issue:lesson create .pr-text/$TITLE .pr-text/body --opens-app=no`,
  `pnpm issue:lesson comment $NR .pr-text/body --opens-app=no`,
  `pnpm issue:lesson create .pr-text/* .pr-text/body --opens-app=no`,
  `pnpm issue:lesson create ".pr-text/title" .pr-text/body --opens-app=no`,
  `GH_REPO=other/repo ${CREATE}`,
  `env ${CREATE}`,
  `${CREATE} | cat`,
  `${CREATE} > out.txt`,
  `${CREATE} < .pr-text/body`,
  `${CREATE} && echo done`,
  `${CREATE}; ls`,
  `echo start && ${CREATE}`,
  ` ${CREATE}`,
  `${CREATE} `,
  `pnpm  issue:lesson create ${FILES} --opens-app=no`,
  'node scripts/kit/app-lesson.mjs comment 12 .pr-text/body --opens-app=no',
  'node ./scripts/kit/app-lesson.mjs comment 12 .pr-text/body --opens-app=no',
  'bash scripts/kit/app-lesson.mjs',
  'sh scripts/kit/app-lesson.mjs',
  // A pattern of `pnpm run`, and a file that `node` loads behind an option with a value.
  'pnpm run "/issue:lesson/"',
  'pnpm run "/^issue/"',
  'pnpm "/lesson$/"',
  'pnpm -s run "/./"',
  'pnpm run "/(/"',
  'node -r ./x.js scripts/kit/app-lesson.mjs',
  'node --require ./x.js scripts/kit/app-lesson.mjs',
  'node --import x scripts/kit/app-lesson.mjs',
  'node --import ./x.mjs scripts/kit/app-lesson.mjs',
  'node --loader ./x.mjs scripts/kit/app-lesson.mjs',
  'node -r ./scripts/kit/app-lesson.mjs x.js',
  'node --import=./scripts/kit/app-lesson.mjs x.js',
  'node --check -r ./scripts/kit/app-lesson.mjs x.js',
  // An option of `pnpm` with a value, an option of `node` with a value, and another case.
  'pnpm --filter x "/issue/"',
  'pnpm run --filter x "/issue/"',
  'pnpm -C . "/issue/"',
  'pnpm --dir . run "/issue/"',
  'node --env-file x.js scripts/kit/app-lesson.mjs',
  'node --watch-path a.ts scripts/kit/app-lesson.mjs',
  'pnpm run "/ISSUE/"',
  `pnpm Issue:Lesson create ${FILES} --opens-app=no`,
  `pnpm run ISSUE:LESSON create ${FILES} --opens-app=no`,
  'node scripts/kit/App-Lesson.MJS',
  // Without the answer, or with another one.
  `pnpm issue:lesson create ${FILES}`,
  `pnpm issue:lesson create ${FILES} --opens-app=maybe`,
  `pnpm issue:lesson --opens-app=no create ${FILES}`,
  'pnpm issue:lesson',
  // Closing forms and another word.
  'pnpm issue:lesson close 12 --opens-app=no',
  'pnpm issue:lesson close-duplicate 12 3 --opens-app=no',
  'pnpm issue:lesson close-resolved 12 #3 --opens-app=no',
  // A file outside .pr-text/.
  'pnpm issue:lesson comment 12 notes/body --opens-app=no',
  'pnpm issue:lesson comment 12 .pr-text/sub/body --opens-app=no',
  'pnpm issue:lesson comment 12 .pr-text/../body --opens-app=no',
  'pnpm issue:lesson comment 12 /tmp/t/body --opens-app=no',
  'pnpm issue:lesson comment 12 .pr-text/.body --opens-app=no',
  'pnpm issue:lesson create .pr-text/title body --opens-app=no',
];

// What only reads or checks the files, and a text that mentions the command.
const AS_BEFORE: readonly string[] = [
  'git diff -- scripts/kit/app-lesson.mjs',
  'grep issue:lesson package.json',
  'pnpm exec eslint scripts/kit/app-lesson.mjs',
  'git commit -m "docs: how pnpm issue:lesson works"',
  'gh pr create --title "docs: pnpm issue:lesson" --body x',
];

// Reads and other scripts that the lesson rule leaves alone, whatever their verdict is.
const UNTOUCHED: readonly string[] = [
  'node scripts/other.mjs scripts/kit/app-lesson.mjs',
  'node -r ./x.js scripts/other.mjs scripts/kit/app-lesson.mjs',
  'node --check scripts/kit/app-lesson.mjs',
  'pnpm run "/^lint/"',
  'grep -r "/issue/" scripts/kit',
  'pnpm exec grep "/issue/" package.json',
  'pnpm test:unit "/issue/"',
  'pnpm --filter x run lint "/issue/"',
];

/** A name of the old command in any case and in a pattern of `pnpm run`, put back. */
const oldName = (command: string) =>
  command
    .replaceAll('issue:lesson', 'issue:leerpunt')
    .replaceAll('Issue:Lesson', 'Issue:Leerpunt')
    .replaceAll('ISSUE:LESSON', 'ISSUE:LEERPUNT')
    .replaceAll('/lesson$/', '/leerpunt$/');
const OLD_OTHER = OTHER.filter((command) => oldName(command) !== command).map(oldName);

describe('english-conversion-names/AC-21: the new command has the verdicts of the old one', () => {
  test.each(FORMS)('english-conversion-names/AC-21: `%s` from the main session passes', (command) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [] });
  });

  test.each(FORMS)('english-conversion-names/AC-21: `%s` asks when a file it starts is changed', (command) => {
    const out = judge(command, changed);

    expect(out.deny).toStrictEqual([]);
    expect(out.ask.join('\n')).toContain('pnpm issue:lesson');
    expect(out.ask.join('\n')).toContain('(#34)');
  });

  test.each(ROLES)('english-conversion-names/AC-21: from %s every form is refused', (role) => {
    expect(FORMS.filter((command) => !refusedAsLesson(command, role))).toStrictEqual([]);
  });

  test.each(OTHER)('english-conversion-names/AC-21: `%s` is refused as a lesson', (command) => {
    expect(refusedAsLesson(command)).toBe(true);
  });

  test.each(UNTOUCHED)('english-conversion-names/AC-21: `%s` is not refused as a lesson', (command) => {
    expect(judge(command).deny.filter((line) => line.endsWith('(#34)'))).toStrictEqual([]);
  });

  test.each(AS_BEFORE)('english-conversion-names/AC-21: `%s` passes', (command) => {
    expect(verdict(command)).toBe('allow');
    expect(verdict(oldName(command))).toBe('allow');
  });
});

describe('english-conversion-names/AC-21: the old name never passes without a question', () => {
  test.each(OLD_FORMS)('english-conversion-names/AC-21: `%s` from the main session', (command) => {
    expect(verdict(command)).not.toBe('allow');
  });

  test.each(ROLES)('english-conversion-names/AC-21: the old forms are refused from %s', (role) => {
    expect(OLD_FORMS.filter((command) => !refusedAsLesson(command, role))).toStrictEqual([]);
  });

  test.each(OLD_OTHER)('english-conversion-names/AC-21: `%s` is still refused as a lesson', (command) => {
    expect(refusedAsLesson(command)).toBe(true);
  });
});

// --- package.json, against origin/main ------------------------------------------------------------------------------

const SCRIPTS = ['scripts/kit/app-lesson.mjs', 'scripts/kit/lesson-lint.mjs', 'scripts/kit/kit-card.mjs'];
const LINE = 'node scripts/kit/app-lesson.mjs';
const GUARD = path.resolve('starter/hooks/guard.mjs');
const made: string[] = [];

afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function git(root: string, ...args: string[]): void {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (run.status !== 0) throw new Error(`git ${args[0] ?? ''}: ${run.stderr}`);
}

const packageWith = (scripts: Record<string, string>) => JSON.stringify({ name: 'dental-planner', scripts });

/** An app whose origin/main holds exactly these scripts, so that only the rule on package.json can ask. */
function appWith(scripts: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-lesson-names-')));
  made.push(root);
  for (const file of SCRIPTS) put(root, file, '// kit\n');
  put(root, 'package.json', packageWith(scripts));
  put(root, '.kit/owned.json', JSON.stringify({ kit: 'acme/kit', kitFiles: {}, seedFiles: {} }));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '--no-verify', '-m', 'test: base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

/** The entry point of the guard on a call of the main session. */
function hook(root: string, command: string): 'deny' | 'ask' | 'allow' {
  const payload = { cwd: root, tool_name: 'Bash', tool_input: { command } };
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'GH_REPO'));
  const run = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: inherited,
  });
  if (run.status === 2) return 'deny';
  if (run.status !== 0) throw new Error(`guard: exit ${String(run.status)} ${run.stderr}`);
  return run.stdout === '' ? 'allow' : 'ask';
}

const OLD_CREATE = `pnpm issue:leerpunt create ${FILES} --opens-app=no`;

const BESIDE = ['issue:leerpunt', 'preissue:lesson', 'postissue:lesson', 'preissue:leerpunt', 'postissue:leerpunt'];

describe('english-conversion-names/AC-21: the scripts of package.json', () => {
  test('english-conversion-names/AC-21: the script of the kit alone passes, and the old name still asks', () => {
    const root = appWith({ 'issue:lesson': LINE, lint: 'eslint .' });

    expect(hook(root, CREATE)).toBe('allow');
    expect(hook(root, OLD_CREATE)).not.toBe('allow');
  });

  test.each(BESIDE)('english-conversion-names/AC-21: a script %s beside issue:lesson asks for both names', (name) => {
    const root = appWith({ 'issue:lesson': LINE, [name]: LINE });

    expect(hook(root, CREATE)).toBe('ask');
    expect(hook(root, OLD_CREATE)).not.toBe('allow');
  });

  test('english-conversion-names/AC-21: with only the old script neither name passes', () => {
    const root = appWith({ 'issue:leerpunt': LINE });

    expect(hook(root, CREATE)).toBe('ask');
    expect(hook(root, OLD_CREATE)).not.toBe('allow');
  });

  test('english-conversion-names/AC-21: another script behind the new name asks', () => {
    const root = appWith({ 'issue:lesson': 'node scripts/other.mjs' });

    expect(hook(root, CREATE)).toBe('ask');
  });

  test('english-conversion-names/AC-21: a package.json that differs from origin/main asks', () => {
    const root = appWith({ 'issue:lesson': LINE });
    put(root, 'package.json', packageWith({ 'issue:lesson': LINE, 'preissue:lesson': 'node x.mjs' }));

    expect(hook(root, CREATE)).toBe('ask');
  });
});
