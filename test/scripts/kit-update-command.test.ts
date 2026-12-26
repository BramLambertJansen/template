// Spec kit-update, "The launcher": `pnpm kit:update <tag>` in an app on disk, whose starter holds releases of its own.
// The expected texts are typed from the spec, "The messages".
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

const FITS = 'template-v1.1.0';
const BLOCKED = 'template-v1.2.0';
const RECORDS = 'template-v1.3.0';
const CRASHES = 'template-v1.4.0';
const URL = `https://github.com/${ku.STARTER}.git`;
const SECOND = { 'docs/kit-note.md': kp.kit('note of the kit, second\n') };

const showing = (text: string) => ({ [ku.SHOW]: kp.kit(text) });

let built: string | undefined;

/** The starter, another starter and the app born from release 1.0.0, built once. */
function template(): string {
  if (built !== undefined) return built;
  const at = fx.harness();
  const old = ku.published(kp.OLD);
  ku.publish(ku.starterDir(at.base), [
    old,
    ku.published(FITS, ku.files(SECOND)),
    ku.published(BLOCKED, ku.files({ 'docs/added.md': kp.kit('added\n') })),
    ku.published(
      RECORDS,
      ku.files({ ...SECOND, ...showing(ku.recorder('new')), 'scripts/kit/extra/deeper.txt': kp.kit('deep\n') }),
    ),
    ku.published(CRASHES, ku.files(showing(ku.marked("throw new Error('text-of-the-crash');")))),
  ]);
  ku.publish(ku.starterDir(at.base, 'other'), [old, ku.published(RECORDS, ku.files(showing(ku.recorder('other'))))]);
  ku.appOn(at, old, { 'docs/Added.md': 'own\n' });
  built = at.base;
  return built;
}

const app = () => ku.copied(template());
const rootOf = (at: fx.Harness): string => path.join(at.base, 'app');
const headOf = (at: fx.Harness, root = rootOf(at)): string => fx.git(at, root, ['rev-parse', 'HEAD']);
const mainOf = (at: fx.Harness): string => fx.git(at, rootOf(at), ['rev-parse', 'refs/remotes/origin/main']);
const tagged = (at: fx.Harness, tag: string): string => ku.revision(ku.starterDir(at.base), `${tag}^{commit}`);

function commitFile(at: fx.Harness, file: string, root = rootOf(at)): void {
  writeFileSync(path.join(root, file), 'own\n');
  fx.git(at, root, ['add', file]);
  fx.git(at, root, ['commit', '-q', '-m', 'own']);
}

const startLine = (to: string, rest: string) => `kit:update: template-v1.0.0 to ${to} ${rest}. Nothing was written.`;

const fitting = (head: string, main: string) =>
  ku.answered(0, [
    startLine(FITS, 'fits this app'),
    ku.compared(head, main),
    '',
    'Replaced (1):',
    '- docs/kit-note.md',
    'Make again after the update:',
    ...ku.ALWAYS,
    '',
    ku.ONLY_SHOWS,
  ]);

const blocked = (head: string, main: string) =>
  ku.answered(1, [
    startLine(BLOCKED, 'does not fit this app yet (blocks: 1)'),
    ku.compared(head, main),
    '',
    'Blocks (1):',
    '- docs/added.md: the kit adds this file, and this app has docs/Added.md there. Rename yours first.',
    'Replaced (1):',
    '- .kit/classes.json',
    'Make again after the update:',
    ...ku.ALWAYS,
    '',
    ku.WHAT_TO_DO,
  ]);

const RECORDED = ku.answered(0, ['kit:update: recorded by new']);
const NO_TAG = ku.refused(`${ku.STARTER} has no release template-v9.9.9.`);
const NO_ANSWER = ku.refused(
  `the update code of ${CRASHES} could not finish, so there is no plan. Run it again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.`,
);

const record = z.strictObject({
  name: z.string(),
  argv: z.array(z.string()),
  env: z.array(z.string()),
  path: z.string(),
  tmpdir: z.string(),
  cwd: z.string(),
  script: z.string(),
  files: z.array(z.string()),
  git: z.string(),
  types: z.array(z.string()),
});

const recordOf = (at: fx.Harness) => record.parse(JSON.parse(ku.markOf(at) ?? '{}'));

describe('the answer of the update code', () => {
  test('kit-update/AC-56 for an update that fits it is stdout, with exit code 0', () => {
    const at = app();

    expect(ku.update(at, { args: [FITS] })).toEqual(fitting(headOf(at), mainOf(at)));
  });

  test('kit-update/AC-56 for an update with a block it is stdout, with exit code 1', () => {
    const at = app();

    expect(ku.update(at, { args: [BLOCKED] })).toEqual(blocked(headOf(at), mainOf(at)));
  });

  test('kit-update/AC-57 only the kit-plan-show.mjs of the new release runs, not that of the app', () => {
    const at = app();
    const own = path.join(rootOf(at), ku.SHOW);
    writeFileSync(own, ku.recorder('app'));
    // Control: the script of the app, run, leaves its own mark.
    const releases = ku.starterDir(at.base);
    const args = ['--app', path.join(rootOf(at), '.git'), '--releases', releases, '--from', kp.OLD, '--to', FITS];
    execFileSync(process.execPath, [own, ...args], { cwd: ku.folder(at, 'control') });
    const runs = path.join(at.base, 'mark-runs');
    expect(readFileSync(runs, 'utf8')).toBe('app\n');
    writeFileSync(runs, '');

    expect(ku.update(at, { args: [RECORDS] })).toEqual(RECORDED);
    // Every run appends its name, so a script of the app that ran first would show.
    expect(readFileSync(runs, 'utf8')).toBe('new\n');
  });

  test('kit-update/AC-58 the update code gets the arguments of the contract, PATH and TMPDIR, and scripts/kit/', () => {
    const at = app();
    commitFile(at, 'docs/own-note.md');

    const ran = ku.update(at, {
      args: [RECORDS],
      env: {
        GH_TOKEN: 'token-of-the-caller',
        NODE_OPTIONS: '--no-warnings',
        GIT_DIR: path.join(at.base, 'nowhere'),
        npm_config_x: '1',
        HOME: path.join(at.base, 'home'),
        http_proxy: 'http://127.0.0.1:1',
      },
    });

    expect(ran).toEqual(RECORDED);
    const seen = recordOf(at);
    const releases = seen.argv[7] ?? '';
    expect(headOf(at)).not.toBe(mainOf(at));
    expect(seen.argv).toEqual([
      '--app',
      path.join(rootOf(at), '.git'),
      '--main',
      mainOf(at),
      '--head',
      headOf(at),
      '--releases',
      releases,
      '--from',
      tagged(at, kp.OLD),
      '--to',
      tagged(at, RECORDS),
    ]);
    expect(releases.startsWith(`${at.base}/tmp/`)).toBe(true);
    expect(seen.types).toEqual(['commit', 'commit']);
    expect(seen.env).toEqual(['PATH', 'TMPDIR']);
    expect([seen.path, seen.tmpdir]).toEqual([`${at.base}/bin:/usr/bin:/bin`, `${at.base}/tmp`]);
    expect(seen.cwd.startsWith(`${at.base}/tmp/`)).toBe(true);
    expect(seen.script).toBe(path.join(seen.cwd, ku.SHOW));
    expect(seen.files).toEqual(
      [...ku.MODULES.map((name) => `scripts/kit/${name}`), 'scripts/kit/extra/deeper.txt'].sort(),
    );
  });

  test('kit-update/AC-58 a relative TMPDIR goes on as its real path', () => {
    const at = app();

    expect(ku.update(at, { args: [RECORDS], env: { TMPDIR: 'tmp' }, cwd: at.base })).toEqual(RECORDED);

    expect(recordOf(at).tmpdir).toBe(`${at.base}/tmp`);
  });
});

describe('a run writes nothing', () => {
  const RUNS = kp.titled([
    ['fits', FITS, (head: string, main: string) => fitting(head, main)],
    ['has a block', BLOCKED, (head: string, main: string) => blocked(head, main)],
    ['is refused', 'template-v9.9.9', () => NO_TAG],
    ['has update code that crashes', CRASHES, () => NO_ANSWER],
  ]);

  test.each(RUNS)(
    'kit-update/AC-59 a run that %s leaves every file as it was and no temporary folder',
    (_what, row) => {
      const [, tag, expected] = row;
      const at = app();
      const [head, main] = [headOf(at), mainOf(at)];
      const before = ku.everyFile(rootOf(at));
      expect(before.filter((line) => line.startsWith('.git/HEAD '))).toHaveLength(1);

      expect(ku.update(at, { args: [tag] })).toEqual(expected(head, main));

      expect(ku.everyFile(rootOf(at))).toEqual(before);
      expect(readdirSync(path.join(at.base, 'tmp'))).toEqual([]);
    },
  );
});

describe('where the releases come from', () => {
  test('kit-update/AC-60 only the address of the starter is fetched, whatever origin and GIT_CONFIG_COUNT say', () => {
    const at = app();
    fx.git(at, rootOf(at), ['config', 'remote.origin.url', 'https://github.com/acme/elsewhere.git']);
    const env = {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.file://${at.base}/other/BramLambertJansen/.insteadOf`,
      GIT_CONFIG_VALUE_0: 'https://github.com/BramLambertJansen/',
    };
    // Control: a git with these variables does read the other starter.
    const other = spawnSync(path.join(at.base, 'bin/git'), ['ls-remote', URL, `refs/tags/${RECORDS}`], {
      env: ku.environment(at, env),
      encoding: 'utf8',
    });
    expect(other.stdout).toContain(ku.revision(ku.starterDir(at.base, 'other'), RECORDS));

    expect(ku.update(at, { args: [RECORDS], env })).toEqual(RECORDED);

    expect(recordOf(at).name).toBe('new');
    expect(fx.fetches(at).map((line) => line.split(' ').filter((word) => word.includes('://')))).toEqual([[URL]]);
  });

  test('kit-update/AC-60 no git that fetches has GH_TOKEN or GITHUB_TOKEN', () => {
    const at = app();
    const log = path.join(at.base, 'tokens.log');
    const shim = path.join(at.base, 'bin/git');
    renameSync(shim, `${shim}-logged`);
    // For each fetch it writes the names that are set, never a value.
    const names = `printf '%s %s\\n' "\${GH_TOKEN+GH_TOKEN}" "\${GITHUB_TOKEN+GITHUB_TOKEN}" >> '${log}'`;
    writeFileSync(shim, `#!/bin/sh\ncase " $* " in *" fetch "*) ${names};; esac\nexec '${shim}-logged' "$@"\n`);
    chmodSync(shim, 0o755);
    const env = { GH_TOKEN: 'not-a-token', GITHUB_TOKEN: 'not-a-token' };
    // Control: a fetch that has them is noted with both names.
    spawnSync(shim, ['fetch'], { cwd: at.base, env: ku.environment(at, env) });
    expect(readFileSync(log, 'utf8')).toBe('GH_TOKEN GITHUB_TOKEN\n');
    writeFileSync(log, '');

    expect(ku.update(at, { args: [RECORDS], env })).toEqual(RECORDED);

    expect(readFileSync(log, 'utf8')).toBe(' \n');
  });

  test('kit-update/AC-61 from another working directory, no git of node_modules/.bin, an empty or a relative entry', () => {
    const at = app();
    const log = path.join(at.base, 'fake.log');
    for (const dir of ['other-tools/node_modules/.bin', 'elsewhere', 'elsewhere/relative']) {
      const fake = path.join(ku.folder(at, dir), 'git');
      writeFileSync(fake, `#!/bin/sh\necho "$0" >> '${log}'\nexit 1\n`);
      chmodSync(fake, 0o755);
    }
    const cwd = path.join(at.base, 'elsewhere');
    const planted = [`${at.base}/other-tools/node_modules/.bin`, '', 'relative'];
    // Control: each of the three entries, alone on PATH, does start its git.
    for (const entry of planted) spawnSync('git', ['--version'], { cwd, env: { PATH: entry } });
    expect(readFileSync(log, 'utf8').split('\n').filter(Boolean)).toHaveLength(3);
    writeFileSync(log, '');
    const env = { PATH: [...planted, `${at.base}/bin`, '/usr/bin', '/bin'].join(':') };

    expect(ku.update(at, { args: [RECORDS], env, cwd })).toEqual(RECORDED);

    expect(readFileSync(log, 'utf8')).toBe('');
    expect(recordOf(at).path).toBe(`${at.base}/bin:/usr/bin:/bin`);
  });

  test('kit-update/AC-61 a git of the app is started by neither the launcher nor the update code', () => {
    const at = app();
    const root = rootOf(at);
    const log = path.join(at.base, 'fake.log');
    for (const dir of ['app/node_modules/.bin', 'app', 'app/tools']) {
      const fake = path.join(ku.folder(at, dir), 'git');
      writeFileSync(fake, `#!/bin/sh\necho "$0" >> '${log}'\nexit 1\n`);
      chmodSync(fake, 0o755);
    }
    symlinkSync(path.join(root, 'tools'), path.join(at.base, 'linked-tools'));
    // Control: found on PATH, such a git does leave its mark.
    spawnSync('git', ['--version'], { env: { PATH: path.join(root, 'tools') } });
    expect(readFileSync(log, 'utf8')).toBe(`${root}/tools/git\n`);
    writeFileSync(log, '');
    const own = [`${root}/node_modules/.bin`, '', `${root}/tools`, `${at.base}/linked-tools`];
    const env = { PATH: [...own, `${at.base}/bin`, '/usr/bin', '/bin'].join(':') };

    expect(ku.update(at, { args: [RECORDS], env })).toEqual(RECORDED);

    expect(readFileSync(log, 'utf8')).toBe('');
    expect(recordOf(at).path).toBe(`${at.base}/bin:/usr/bin:/bin`);
    expect(recordOf(at).git).toBe('git version');
  });
});

/** Staged, changed and untracked files that would all change the plan if they were read. */
function dirty(at: fx.Harness, root: string): void {
  writeFileSync(path.join(root, 'docs/kit-note.md'), 'staged\n');
  fx.git(at, root, ['add', 'docs/kit-note.md']);
  writeFileSync(path.join(root, 'src/core/web/thing.ts'), 'changed\n');
  writeFileSync(path.join(root, 'scripts/kit/untracked.mjs'), 'untracked\n');
}

/** The worktree that the command runs in, on its branch. */
function worktreeFor(at: fx.Harness, kind: string): string {
  if (kind === 'main') return rootOf(at);
  if (kind === 'linked') {
    const root = path.join(at.base, 'linked');
    fx.git(at, rootOf(at), ['worktree', 'add', '-q', '-b', 'work', root]);
    commitFile(at, 'docs/own-note.md', root);
    return root;
  }
  fx.git(at, rootOf(at), ['switch', '-q', '-c', 'work']);
  commitFile(at, 'docs/own-note.md');
  return rootOf(at);
}

describe('what counts is the commit', () => {
  const PLACES = kp.titled([
    ['on a branch', 'branch'],
    ['on main', 'main'],
    ['in a linked worktree', 'linked'],
  ]);

  test.each(PLACES)('kit-update/AC-62 %s with uncommitted files the output is that of the commit', (_what, row) => {
    const at = app();
    const root = worktreeFor(at, row[1]);
    dirty(at, root);

    expect(ku.update(at, { args: [FITS], root })).toEqual(fitting(headOf(at, root), mainOf(at)));
  });
});
