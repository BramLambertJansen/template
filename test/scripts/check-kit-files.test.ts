import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit, "Files": the result of a PR against the files of the release of the birth card.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const birthText = (name: string): string => fx.textOf(fx.birth()[name]);
const changed = (entries: fx.Tree): fx.Tree => ({ ...fx.birth(), ...entries });
/** The PR with these entries, judged. */
const check = (entries: fx.Tree) => fx.checked(fx.newApp(changed(entries)));

describe('what the app may change', () => {
  test('check-kit/AC-1: seed, merged and generated files and own files are green, with the number of kit files', () => {
    const own = [
      'src/api/routes/own.ts',
      'db/migrations/900_app.sql',
      'db/tests/app/own.sql',
      'scripts/own.mjs',
      'test/scripts/own.test.ts',
      '.claude/skills/app-x/SKILL.md',
      '.github/workflows/own.yml',
    ];
    const pr = fx.without(
      changed({
        'alpha.txt': 'alpha of the app\n',
        'package.json': '{ "name": "app" }\n',
        'osv-scanner.toml': '# own\n',
        'src/api/db/schema.ts': 'schema of the app\n',
        'db/schema.snapshot.sql': '-- snapshot of the app\n',
        ...Object.fromEntries(own.map((name) => [name, 'own\n'])),
      }),
      '.github/CODEOWNERS',
    );

    expect(fx.checked(fx.newApp(pr))).toEqual(fx.green());
  });
});

describe('a kit file with other bytes', () => {
  test.for([
    ['a product file', 'src/core/web/thing.ts'],
    ['the workflow of the check', '.github/workflows/kit.yml'],
    ['the check itself', 'scripts/kit/check-kit.mjs'],
    ['the classes', '.kit/classes.json'],
  ] as const)('check-kit/AC-2: one changed byte in %s is red with its path', ([, name]) => {
    const text = birthText(name);
    const at = text.indexOf('e');
    const other = `${text.slice(0, at)}E${text.slice(at + 1)}`;
    expect(other).not.toBe(text);

    expect(check({ [name]: other })).toEqual(fx.red([`${name}: edited`]));
  });
});

describe('a kit file that is not there', () => {
  test('check-kit/AC-3: a deleted kit file is red as missing', () => {
    expect(fx.checked(fx.newApp(fx.without(fx.birth(), 'AGENTS.md')))).toEqual(fx.red(['AGENTS.md: missing']));
  });

  test('check-kit/AC-3: a renamed kit file is red as missing', () => {
    const pr = { ...fx.without(fx.birth(), 'AGENTS.md'), 'RENAMED.md': birthText('AGENTS.md') };

    expect(fx.checked(fx.newApp(pr))).toEqual(fx.red(['AGENTS.md: missing']));
  });

  test('check-kit/AC-3: a directory in the place of a kit file is red as missing', () => {
    const pr = { ...fx.without(fx.birth(), 'AGENTS.md'), 'AGENTS.md/inner.md': 'inner\n' };

    expect(fx.checked(fx.newApp(pr))).toEqual(fx.red(['AGENTS.md: missing']));
  });
});

describe('the executable bit', () => {
  test('check-kit/AC-4: a kit file that loses the bit is red', () => {
    expect(check({ 'scripts/runner.sh': '#!/bin/sh\n' })).toEqual(
      fx.red(['scripts/runner.sh: the executable bit changed']),
    );
  });

  test('check-kit/AC-4: a kit file that gets the bit is red', () => {
    expect(check({ 'AGENTS.md': { text: birthText('AGENTS.md'), exec: true } })).toEqual(
      fx.red(['AGENTS.md: the executable bit changed']),
    );
  });
});

describe('another kind of entry in the place of a kit file', () => {
  test('check-kit/AC-5: a symlink is red with that word', () => {
    expect(check({ 'AGENTS.md': { link: 'docs/kit-note.md' } })).toEqual(fx.red(['AGENTS.md: is a symlink']));
  });

  test('check-kit/AC-5: a submodule is red with that word', () => {
    expect(check({ 'AGENTS.md': { gitlink: fx.fakeCommit('sub') } })).toEqual(fx.red(['AGENTS.md: is a submodule']));
  });
});

describe('an extra entry in a folder of the kit', () => {
  const extra = (name: string, folder: string) => `${name}: is not from the kit, and ${folder} holds only kit files`;

  test.for([['src/core/'], ['scripts/kit/'], ['rails/'], ['.claude/hooks/']] as const)(
    'check-kit/AC-6: an extra file in %s is red with the path and the folder',
    ([folder]) => {
      const name = `${folder}own.mjs`;

      expect(check({ [name]: 'own\n' })).toEqual(fx.red([extra(name, folder)]));
    },
  );

  test('check-kit/AC-6: an extra symlink is red with the path and the folder', () => {
    expect(check({ 'rails/own': { link: 'rule.mjs' } })).toEqual(fx.red([extra('rails/own', 'rails/')]));
  });

  test('check-kit/AC-6: an extra submodule is red with the path and the folder', () => {
    expect(check({ 'rails/own': { gitlink: fx.fakeCommit('sub') } })).toEqual(fx.red([extra('rails/own', 'rails/')]));
  });
});

describe('the schema of the core', () => {
  test('check-kit/AC-7: a changed src/core/api/db/schema.ts is red with its own line', () => {
    expect(check({ [fx.CORE_SCHEMA]: 'core schema of the app\n' })).toEqual(
      fx.red([
        'src/core/api/db/schema.ts: edited. It is generated, but the same in every app: a migration of this app changed a table of the kit. Undo that with a new migration and put this file back.',
      ]),
    );
  });

  test('check-kit/AC-7: a changed src/api/db/schema.ts is green', () => {
    expect(check({ 'src/api/db/schema.ts': 'schema of the app\n' })).toEqual(fx.green());
  });
});

describe('the whole result is judged', () => {
  const edited = (): fx.Tree => changed({ 'AGENTS.md': 'edited on main\n' });

  test('check-kit/AC-8: a PR that does not touch a file edited on main is red with that file', () => {
    const app = fx.newApp({ ...edited(), 'own.txt': 'own\n' }, edited());

    expect(fx.checked(app)).toEqual(fx.red(['AGENTS.md: edited']));
  });

  test('check-kit/AC-8: a PR that restores a file edited on main is green', () => {
    expect(fx.checked(fx.newApp(fx.birth(), edited()))).toEqual(fx.green());
  });
});

describe('two landings that cross', () => {
  /**
   * A PR that edits a seed file is green; an update that makes that file kit lands first; then the PR lands on top. The
   * next PR, which touches neither, is judged.
   */
  function crossing(name: string): { first: fx.Outcome; next: fx.Outcome; landed: string } {
    const { r060, r070 } = fx.releases();
    const edit = `${birthText(name)}export const own = 1;\n`;
    const app = fx.appOf([
      { ref: fx.MAIN, tree: fx.birth() },
      { ref: fx.PR, tree: changed({ [name]: edit }), parents: [fx.MAIN] },
    ]);
    const first = fx.checked(app);
    fx.commits(app, [{ ref: fx.MAIN, tree: fx.update(fx.birth(), r060, r070), parents: [fx.MAIN] }]);
    const tree = fx.git(app, app.app, ['merge-tree', '--write-tree', fx.MAIN, fx.PR]);
    const squash = fx.git(app, app.app, ['commit-tree', tree, '-p', fx.MAIN, '-m', 'test: landed']);
    fx.git(app, app.app, ['update-ref', fx.MAIN, squash]);
    fx.git(app, app.app, ['checkout', '-qf', 'main']);
    const own = fx.git(app, app.app, ['commit-tree', tree, '-p', squash, '-m', 'test: next PR']);
    fx.git(app, app.app, ['update-ref', fx.PR, own]);
    const moved = name === 'alpha.txt' ? name : 'src/core/shared/moved.ts';
    return { first, next: fx.checked(app), landed: fx.git(app, app.app, ['show', `${squash}:${moved}`]) };
  }

  test.for([
    ['a file that stays in its place', 'alpha.txt', 'alpha.txt'],
    ['a file that moves into src/core/', 'src/shared/moved.ts', 'src/core/shared/moved.ts'],
  ] as const)('check-kit/AC-45: after both landings the next PR is red and names %s', ([, name, path]) => {
    const { first, next, landed } = crossing(name);

    expect(landed).toContain('export const own = 1;');
    expect(first).toEqual(fx.green());
    expect(next.status).toBe(1);
    expect(next.log.slice(0, 2)).toEqual([
      'check:kit: 1 differences from kit release template-v0.7.0',
      `- ${path}: edited`,
    ]);
  });
});

describe('a file that mise reads', () => {
  const read = (name: string) =>
    `${name}: is not from the kit, and mise reads it: it can change the tools that this check runs with`;

  test.for([
    ['mise.local.toml'],
    ['.mise.toml'],
    ['.miserc.toml'],
    ['mise.lock'],
    ['mise.local.lock'],
    ['.mise.lock'],
    ['.config/mise.lock'],
    ['.tool-versions'],
    ['.config/mise.toml'],
    ['.config/mise/conf.d/x.toml'],
    ['mise/config.toml'],
    ['.mise/config.toml'],
  ] as const)('check-kit/AC-48: an extra %s is red with its path', ([name]) => {
    expect(check({ [name]: '[env]\n' })).toEqual(fx.red([read(name)]));
  });

  test('check-kit/AC-48: a symlink .config is red with its path', () => {
    expect(check({ '.config': { link: 'docs' } })).toEqual(fx.red([read('.config')]));
  });

  test('check-kit/AC-48: the mise.toml of the kit and an own docs/mise.toml are no difference', () => {
    expect(fx.birth()['mise.toml']).toBeDefined();

    expect(check({ 'docs/mise.toml': '[env]\n' })).toEqual(fx.green());
  });
});
