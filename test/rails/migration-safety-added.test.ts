import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { migratieOordeel } from '../../scripts/kit/check-migrations.mjs';
import { errorLine } from './migration-safety-kit';
import { ROOT } from './template-repo-kit';

// Spec migration-safety (docs/template/specs/migration-safety.md), AC-27 to AC-31: which migrations are checked.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const BASE_FILE = '20261010000000_baseline.sql';
const OLDER = '20261009000000_drop.sql';
const NEWER = '20261011000000_drop.sql';
const DROP = '-- migrate:up\n-- a leading comment\n\ndrop table t;\n';
const HARMLESS = '-- migrate:up\ncreate table u ();\n';
const CHANGED = `${DROP}select 1;\n`;
const TEMPLATE_REF = 'refs/remotes/template/main';
const FETCHED_REF = 'refs/check-migrations/template';
const REPOSITORY = 'main/real';

const APP = { template: { repository: REPOSITORY } };
const TEMPLATE = { onderhoud: { repository: REPOSITORY }, ...APP };

const dropError = (name: string) => errorLine(name, ['drop-or-rename', 4]);
const orderError = (name: string) =>
  `db/migrations/${name}: the version is not later than the newest existing version 20261010000000; give your own migration, not merged yet, a new timestamp (rename the file)`;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function commit(root: string, files: Record<string, string>, message: string): void {
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
}

function newRepo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'migration-safety-added-'));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  return root;
}

interface Setup {
  gates: unknown;
  /** Migrations on origin/main. */
  main?: Record<string, string>;
  /** Migrations added on the branch. */
  added: Record<string, string>;
}

const inMigrations = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [`db/migrations/${name}`, text]));

function repo({ gates, main = { [BASE_FILE]: HARMLESS }, added }: Setup): string {
  const root = newRepo();
  commit(root, { '.claude/gates.json': JSON.stringify(gates), ...inMigrations(main) }, 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  commit(root, inMigrations(added), 'work');
  return root;
}

/** A separate template repo with these migrations on main. */
function templateRepo(files: Record<string, string>): string {
  const root = newRepo();
  commit(root, inMigrations(files), 'template');
  return root;
}

/** Puts the template's main in `root` as the local template ref. */
function withTemplateRef(root: string, files: Record<string, string>): void {
  git(root, 'fetch', '--no-tags', '--quiet', templateRepo(files), `+refs/heads/main:${TEMPLATE_REF}`);
}

function judge(root: string) {
  const { fouten, templateOntbreekt } = migratieOordeel(root, 'origin/main', TEMPLATE_REF);
  return { fouten: fouten.toSorted(), templateOntbreekt };
}

test('migration-safety/AC-27: migratieOordeel is red on an added migration with drop table t', () => {
  const root = repo({ gates: TEMPLATE, added: { [NEWER]: DROP } });

  expect(judge(root)).toStrictEqual({ fouten: [dropError(NEWER)], templateOntbreekt: false });
});

describe('migration-safety/AC-28: only added migrations', () => {
  test('migration-safety/AC-28: a file that is already in the comparison point gives no error', () => {
    const root = repo({ gates: TEMPLATE, main: { [BASE_FILE]: HARMLESS, [NEWER]: DROP }, added: {} });

    expect(judge(root)).toStrictEqual({ fouten: [], templateOntbreekt: false });
  });

  test('migration-safety/AC-28: a comparison point without migrations gives no error', () => {
    const root = repo({ gates: TEMPLATE, main: {}, added: { [NEWER]: DROP } });

    expect(judge(root)).toStrictEqual({ fouten: [], templateOntbreekt: false });
  });
});

describe('migration-safety/AC-29: a migration from the template', () => {
  const versions = [
    { age: 'older', name: OLDER },
    { age: 'newer', name: NEWER },
  ];

  test.each(versions)('migration-safety/AC-29: app, $age, same name and content: green', ({ name }) => {
    const root = repo({ gates: APP, added: { [name]: DROP } });
    withTemplateRef(root, { [name]: DROP });

    expect(judge(root)).toStrictEqual({ fouten: [], templateOntbreekt: false });
  });

  test.each(versions)('migration-safety/AC-29: app, $age, different content: red', ({ age, name }) => {
    const root = repo({ gates: APP, added: { [name]: DROP } });
    withTemplateRef(root, { [name]: CHANGED });
    const errors = age === 'older' ? [dropError(name), orderError(name)] : [dropError(name)];

    expect(judge(root)).toStrictEqual({ fouten: errors.toSorted(), templateOntbreekt: false });
  });

  test.each(versions)('migration-safety/AC-29: in the template itself, $age: red', ({ age, name }) => {
    const root = repo({ gates: TEMPLATE, added: { [name]: DROP } });
    withTemplateRef(root, { [name]: DROP });
    const errors = age === 'older' ? [dropError(name), orderError(name)] : [dropError(name)];

    expect(judge(root)).toStrictEqual({ fouten: errors.toSorted(), templateOntbreekt: false });
  });
});

// The CLI, with https://github.com/<repository> redirected to a local repo and everything else on github.com absent.
function runCli(root: string, template: string) {
  const redirects: [string, string][] = [
    [`https://github.com/${REPOSITORY}.git`, template],
    ['https://github.com/', 'file:///does-not-exist-migration-safety/'],
  ];
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')),
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: String(redirects.length),
  };
  redirects.forEach(([from, to], index) => {
    env[`GIT_CONFIG_KEY_${String(index)}`] = `url.${to}.insteadOf`;
    env[`GIT_CONFIG_VALUE_${String(index)}`] = from;
  });
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-migrations.mjs')], {
    cwd: root,
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  const fetched = spawnSync('git', ['rev-parse', '--verify', '--quiet', FETCHED_REF], { cwd: root }).status === 0;
  return { status: result.status, stderr: result.stderr, fetched };
}

describe('migration-safety/AC-30: an app without a readable template ref', () => {
  test('migration-safety/AC-30: an added migration with an error: templateOntbreekt, and the error stays', () => {
    const root = repo({ gates: APP, added: { [NEWER]: DROP } });

    expect(judge(root)).toStrictEqual({ fouten: [dropError(NEWER)], templateOntbreekt: true });
  });

  test('migration-safety/AC-30: the CLI fetches the template and is green when the file is unchanged there', () => {
    const root = repo({ gates: APP, added: { [NEWER]: DROP } });
    const result = runCli(root, templateRepo({ [NEWER]: DROP }));

    expect(result).toStrictEqual({ status: 0, stderr: '', fetched: true });
  });

  test('migration-safety/AC-30: the CLI stays red when the content differs in the fetched template', () => {
    const root = repo({ gates: APP, added: { [NEWER]: DROP } });
    const result = runCli(root, templateRepo({ [NEWER]: CHANGED }));

    expect(result.stderr).toContain(dropError(NEWER));
    expect({ status: result.status, fetched: result.fetched }).toStrictEqual({ status: 1, fetched: true });
  });

  test('migration-safety/AC-30: a newer added migration without an error fetches nothing', () => {
    const root = repo({ gates: APP, added: { [NEWER]: HARMLESS } });

    expect(judge(root)).toStrictEqual({ fouten: [], templateOntbreekt: false });
    expect(runCli(root, templateRepo({ [NEWER]: HARMLESS }))).toStrictEqual({ status: 0, stderr: '', fetched: false });
  });
});

test('migration-safety/AC-31: .kit/starter.json lists scripts/kit/migration-safety.mjs in files', () => {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/starter.json'), 'utf8'));
  const files: unknown = Reflect.get(Object(manifest), 'files');

  expect(files).toContain('scripts/kit/migration-safety.mjs');
});
