import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import * as fx from './check-kit-fixture.ts';
import * as ku from './kit-update-fixture.ts';

// Spec check-kit, "Release and trust": which release may be trusted, and which code of which place runs.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const toTag = (tag: string, tree: fx.Tree = fx.birth()): fx.Tree => {
  const card = fx.parseCard(fx.textOf(tree[fx.CARD]));
  return { ...tree, [fx.CARD]: fx.cardJson({ ...card, tag }) };
};
const updatedTo = (name: keyof fx.Releases): fx.Tree => {
  const all = fx.releases();
  return fx.update(fx.birth(), all.r060, all[name]);
};
/** Moves a tag of the starter of a case to the commit of another release of the fixture. */
const move = (app: fx.Case, tag: string, name: keyof fx.Releases): void => {
  fx.git(app, app.starter, ['update-ref', `refs/tags/${tag}`, `refs/fixture/${name}`]);
};
const notFit = (tag: string) =>
  fx.refusal(`kit release ${tag} does not fit its own birth card. Do not use it; report it as a kit lesson.`);
const changedRelease = fx.refusal(
  'kit release template-v0.6.0 is no longer the one this app has: its content changed in acme/app-starter. Nothing of it was run. The owner looks at that tag.',
);
const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';

/** The control of the marker: a release that fits its card and writes it does run, and the marker is there. */
function markerWorks(): void {
  const app = fx.newApp(updatedTo('r080'));
  const result = fx.checked(app);
  expect({ status: result.status, marker: existsSync(app.marker) }).toEqual({ status: 0, marker: true });
}

describe('the tag of the PR', () => {
  test.for([
    ['without prefix', '0.6.0'],
    ['with two numbers', 'template-v0.6'],
    ['with a leading zero', 'template-v00.6.0'],
    ['a branch name', 'main'],
    ['a refspec', 'template-v0.6.0:refs/heads/x'],
    ['with a newline', 'template-v0.6.1\ntemplate-v0.6.1'],
  ] as const)('check-kit/AC-18: a tag %s is red and nothing is fetched', ([, tag]) => {
    const app = fx.newApp(toTag(tag));

    expect(fx.checked(app)).toEqual(
      fx.refusal('the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.'),
    );
    expect(fx.fetches(app)).toEqual([]);
  });

  test('check-kit/AC-18: control, the log of git shows the fetch of a run with a tag of the right form', () => {
    const app = fx.newApp(updatedTo('r061'));

    expect(fx.checked(app)).toEqual(fx.green('template-v0.6.1'));
    expect(fx.fetches(app).join('\n')).toContain(fx.STARTER);
  });
});

describe('the starter', () => {
  test('check-kit/AC-19: a starter that cannot be fetched is red with its name', () => {
    const app = fx.newApp(fx.birth());
    renameSync(app.starter, `${app.starter}.away`);

    expect(fx.checked(app)).toEqual(
      fx.refusal('acme/app-starter cannot be fetched, so nothing was compared. Run the check again later.'),
    );
  });

  test('check-kit/AC-20: a newer tag that is not in the starter is red with the tag', () => {
    expect(fx.checked(fx.newApp(toTag('template-v0.11.0')))).toEqual(
      fx.refusal('acme/app-starter has no release template-v0.11.0.'),
    );
  });

  test('check-kit/AC-21: a tag outside the history of main is red and nothing of it runs', () => {
    markerWorks();
    const app = fx.newApp(updatedTo('stray'));

    expect(fx.checked(app)).toEqual(
      fx.refusal('template-v0.8.6 is not in the history of main of acme/app-starter. Nothing of it was run.'),
    );
    expect(existsSync(app.marker)).toBe(false);
  });
});

describe('a tag that moved', () => {
  test('check-kit/AC-22: the tag of main on other code is red and that code does not run', () => {
    markerWorks();
    const app = fx.newApp(fx.birth());
    move(app, 'template-v0.6.0', 'movedEvil');

    expect(fx.checked(app)).toEqual(changedRelease);
    expect(existsSync(app.marker)).toBe(false);
  });

  test('check-kit/AC-23: the same files with another commit in the card is red as a changed release', () => {
    const app = fx.newApp(fx.birth());
    move(app, 'template-v0.6.0', 'otherCommit');

    expect(fx.checked(app)).toEqual(changedRelease);
  });

  test('check-kit/AC-24: a card with one kit file less is red as a release that does not fit its card', () => {
    const app = fx.newApp({ ...fx.birth(), 'AGENTS.md': 'edited\n' });
    move(app, 'template-v0.6.0', 'fewer');

    expect(fx.checked(app)).toEqual(notFit('template-v0.6.0'));
  });

  test('check-kit/AC-43: a newer tag on the commit of an older release is red and nothing of it runs', () => {
    markerWorks();
    const app = fx.newApp(toTag('template-v0.9.9'));
    move(app, 'template-v0.9.9', 'r080');

    expect(fx.checked(app)).toEqual(notFit('template-v0.9.9'));
    expect(existsSync(app.marker)).toBe(false);
  });

  test('check-kit/AC-44: a newer tag with a changed comparison and an unchanged card hash does not run it', () => {
    markerWorks();
    const app = fx.newApp(updatedTo('stale'));

    expect(fx.checked(app)).toEqual(notFit('template-v0.7.5'));
    expect(existsSync(app.marker)).toBe(false);
  });
});

type Added = { path?: string; commit?: string | null };

/** A release like 0.6.0 with this comparison and, where asked, one kit file more or another commit on its card. */
function variant(tag: string, compare: keyof fx.Releases, { path: added, commit }: Added): fx.Release {
  const source = fx.releases()[compare].files;
  const listed = z.looseObject({ classes: z.record(z.string(), z.string()) });
  const classes = listed.parse(JSON.parse(source['.kit/classes.json']?.text ?? ''));
  const extra = added === undefined ? {} : { [added]: { cls: 'kit' as const, text: 'x\n' } };
  const text = fx.cardJson({ ...classes, classes: { ...classes.classes, ...(added ? { [added]: 'kit' } : {}) } });
  const files = { ...source, ...extra, '.kit/classes.json': { cls: 'kit' as const, text } };
  const card = fx.releaseCard(tag, files);
  return { tag, files, card: commit === undefined ? card : { ...card, commit } };
}

/** Puts the release on `main` of the starter of a case, under its tag. */
function publish(app: fx.Case, one: fx.Release): void {
  ku.importCommits(app.starter, [{ ref: fx.MAIN, from: `${fx.MAIN}^0`, entries: fx.releaseTree(one), tag: one.tag }]);
}

describe('a newer release that holds what no release may', () => {
  test.for([
    ['no commit', 'template-v0.13.1', { commit: null }],
    ['a short commit', 'template-v0.13.2', { commit: '0123456789ab' }],
  ] as const)('check-kit/AC-51: a card with %s is red as unfit and nothing of it runs', ([, tag, added]) => {
    markerWorks();
    const app = fx.newApp(toTag(tag));
    publish(app, variant(tag, 'r080', added));

    expect(fx.checked(app)).toEqual(notFit(tag));
    expect(readdirSync(path.dirname(app.marker))).not.toContain(path.basename(app.marker));
  });

  test.for([
    ['../x', 'template-v0.13.3'],
    ['.GIT/config', 'template-v0.13.4'],
  ] as const)('check-kit/AC-51: a release with the path %s is red as unfit and nothing of it runs', ([name, tag]) => {
    markerWorks();
    const app = fx.newApp(toTag(tag));
    const one = variant(tag, 'r080', { path: name });
    ku.publishWithPath(app.starter, { tag, entries: fx.releaseTree(one) }, name);
    expect(ku.gitIn(app.starter, ['ls-tree', '-r', '-z', '--name-only', tag]).split('\0')).toContain(name);

    expect(fx.checked(app)).toEqual(notFit(tag));
    expect(readdirSync(path.dirname(app.marker))).not.toContain(path.basename(app.marker));
  });

  // A backslash: not an ordinary path, and one that the checkout of an app can still hold.
  test('check-kit/AC-51: the release that main has, with such a path, is judged as before', () => {
    const one = variant('template-v0.13.5', 'r060', { path: 'docs/back\\slash.md' });
    const main = fx.releaseTree(one);
    const app = fx.newApp({ ...main, 'alpha.txt': 'own\n' }, main);
    publish(app, one);

    // 43 kit files of 0.6.0 and the one added here.
    expect(fx.checked(app)).toEqual(fx.green('template-v0.13.5', 44));
  });
});

const ALWAYS_GREEN = "console.log('check:kit: every kit file is the same');\n";

describe('which code judges', () => {
  test('check-kit/AC-25: a comparison on main and in the PR that always says green does not judge', () => {
    const main = { ...fx.birth(), 'scripts/kit/kit-compare.mjs': ALWAYS_GREEN };
    const app = fx.newApp({ ...main, 'AGENTS.md': 'edited\n' }, main);

    expect(fx.checked(app)).toEqual(fx.red(['AGENTS.md: edited', 'scripts/kit/kit-compare.mjs: edited']));
  });

  const recorded = z.object({
    argv: z.array(z.string()),
    appMain: z.string(),
    result: z.string(),
    released: z.string(),
  });

  test.for([
    ['record0', 'template-v0.8.3', 0],
    ['record1', 'template-v0.8.4', 1],
  ] as const)(
    'check-kit/AC-26: the comparison of the new tag runs with the arguments of the contract (%s)',
    ([name, tag, code]) => {
      const app = fx.newApp(updatedTo(name));
      const result = fx.run(app);

      expect({ status: result.status, log: result.log }).toEqual({ status: code, log: ['check:kit: recorded'] });
      const call = recorded.parse(JSON.parse(readFileSync(app.marker, 'utf8')));
      const flags = call.argv.filter((_, at) => at % 2 === 0);
      expect(flags).toEqual(['--app', '--main', '--result', '--release', '--commit']);
      const [appDir = '', main, tree, releaseDir = '', commit] = call.argv.filter((_, at) => at % 2 === 1);
      const rev = (dir: string, what: string) => fx.git(app, dir, ['rev-parse', '--verify', what]);
      expect(realpathSync(path.resolve(app.app, appDir))).toBe(path.join(app.app, '.git'));
      expect(main).toBe(rev(app.app, fx.MAIN));
      expect(tree).toBe(fx.git(app, app.app, ['merge-tree', '--write-tree', fx.MAIN, fx.PR]));
      // The commit of the tag, peeled.
      expect(commit).toBe(rev(app.starter, `refs/tags/${tag}^{commit}`));
      expect(path.resolve(app.app, releaseDir)).not.toBe(path.join(app.app, '.git'));
      expect(call).toMatchObject({ appMain: 'commit', result: 'tree', released: 'commit' });
    },
  );

  test.for([
    ['exit 2', 'exit2'],
    ['a signal', 'signal'],
  ] as const)('check-kit/AC-42: a comparison that ends with %s is exit 1 with the last line', ([, name]) => {
    const app = fx.newApp(updatedTo(name));

    expect(fx.checked(app)).toEqual(fx.refusal(UNFINISHED));
    // It did run, and printed its first line before it ended.
    expect(existsSync(app.marker)).toBe(true);
  });

  test('check-kit/AC-49: a newer release whose own card names another starter does not fit and does not run', () => {
    markerWorks();
    const app = fx.newApp(updatedTo('otherStarter'));

    expect(fx.checked(app)).toEqual(notFit('template-v0.8.93'));
    expect(readdirSync(path.dirname(app.marker))).not.toContain(path.basename(app.marker));
  });

  test.for([
    ['gives a file an unknown class', 'unknownClass'],
    ['does not name a file of the release', 'unnamed'],
  ] as const)('check-kit/AC-50: a release whose list %s is exit 1 with the last line', ([, name]) => {
    expect(fx.checked(fx.newApp(updatedTo(name)))).toEqual(fx.refusal(UNFINISHED));
  });

  test.for([
    ['an uncaught error', 'crash'],
    ['exit 0 and no output', 'silent'],
    ['exit 0 and output that does not start with check:kit:', 'unprefixed'],
  ] as const)('check-kit/AC-46: a comparison that ends with %s is exit 1 with only the last line', ([, name]) => {
    const app = fx.newApp(updatedTo(name));
    const result = fx.run(app);

    expect(fx.outcome(result.status, result.output)).toEqual(fx.refusal(UNFINISHED));
    // It did run.
    expect(existsSync(app.marker)).toBe(true);
    expect(result.output).not.toContain('text-of-the-crash');
    expect(result.output).not.toContain('path-of-the-pr');
  });

  test.for([
    ['has no card', 'noCard', 'template-v0.8.7'],
    ['has a card that is no JSON', 'badCard', 'template-v0.8.8'],
  ] as const)('check-kit/AC-47: a release that %s does not fit and does not run', ([, name, tag]) => {
    markerWorks();
    const app = fx.newApp(updatedTo(name));

    expect(fx.checked(app)).toEqual(notFit(tag));
    expect(readdirSync(path.dirname(app.marker))).not.toContain(path.basename(app.marker));
  });

  test('check-kit/AC-27: a newer tag without the comparison is red', () => {
    expect(fx.checked(fx.newApp(updatedTo('noCompare')))).toEqual(
      fx.refusal('kit release template-v0.8.5 does not hold this check. Take a newer release.'),
    );
  });
});

const COMBINE = 'this PR cannot be combined with main. Solve the conflict and push; the check then runs again.';

describe('a PR that cannot be merged', () => {
  test('check-kit/AC-28: a conflict with main is red', () => {
    const app = fx.appOf([
      { ref: fx.BIRTH, tree: fx.birth() },
      { ref: fx.MAIN, tree: { ...fx.birth(), 'alpha.txt': 'of main\n' }, parents: [fx.BIRTH] },
      { ref: fx.PR, tree: { ...fx.birth(), 'alpha.txt': 'of the PR\n' }, parents: [fx.BIRTH] },
    ]);

    expect(fx.checked(app)).toEqual(fx.refusal(COMBINE));
  });

  test('check-kit/AC-28: no shared history with main is red', () => {
    const app = fx.appOf([
      { ref: fx.MAIN, tree: fx.birth() },
      { ref: fx.PR, tree: { ...fx.birth(), 'own.txt': 'own\n' } },
    ]);

    expect(fx.checked(app)).toEqual(fx.refusal(COMBINE));
  });

  test('check-kit/AC-28: a new file in a folder that main moved as a whole is no conflict', () => {
    const own = (folder: string): fx.Tree => ({
      [`${folder}/a.md`]: fx.lines(8, 'a'),
      [`${folder}/b.md`]: fx.lines(8, 'b'),
    });
    const app = fx.appOf([
      { ref: fx.BIRTH, tree: { ...fx.birth(), ...own('docs/own') } },
      { ref: fx.MAIN, tree: { ...fx.birth(), ...own('docs/moved') }, parents: [fx.BIRTH] },
      { ref: fx.PR, tree: { ...fx.birth(), ...own('docs/own'), 'docs/own/c.md': 'new\n' }, parents: [fx.BIRTH] },
    ]);

    expect(fx.checked(app)).toEqual(fx.green());
  });
});

describe('nothing of the PR runs', () => {
  test('check-kit/AC-29: scripts of the PR that write a marker do not run and the checkout stays as it is', () => {
    const names = ['check-kit.mjs', 'kit-card.mjs', 'kit-compare.mjs', 'kit-merged.mjs', 'kit-release.mjs'];
    const app = fx.newApp(fx.birth());
    const text = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(app.marker)}, 'ran');\n`;
    const scripts = Object.fromEntries(names.map((name) => [`scripts/kit/${name}`, text]));
    fx.commits(app, [{ ref: fx.PR, tree: { ...fx.birth(), ...scripts }, parents: [fx.MAIN] }]);
    // Control: run, such a script does write the marker.
    const control = path.join(app.base, 'tmp/control.mjs');
    writeFileSync(control, text);
    execFileSync(process.execPath, [control]);
    expect(existsSync(app.marker)).toBe(true);
    rmSync(app.marker);
    rmSync(control);
    const head = () => fx.git(app, app.app, ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
    const before = { head: head(), files: fx.snapshot(app.app) };

    expect(fx.checked(app)).toEqual(fx.red(names.map((name) => `scripts/kit/${name}: edited`)));
    expect(existsSync(app.marker)).toBe(false);
    expect({ head: head(), files: fx.snapshot(app.app) }).toEqual(before);
  });
});

describe('the starter itself', () => {
  test.for([
    ['as the card names it', 'acme/app-starter'],
    ['with other capitals', 'Acme/App-Starter'],
  ] as const)('check-kit/AC-30: in the starter, %s, a kit that cannot be fetched is red', ([, repo]) => {
    // The fixture has no repository of the kit, only that of the starter.
    const app = fx.newApp(toTag('template-v0.11.0'));

    expect(fx.checked(app, repo)).toEqual(
      fx.refusal(`${fx.KIT} cannot be fetched, so nothing was compared. Run the check again later.`),
    );
    const calls = fx.fetches(app);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((line) => line.includes(fx.STARTER))).toEqual([]);
  });
});

describe('the starter that is named', () => {
  test('check-kit/AC-39: a card in the PR that names the app as starter is red and only the starter is fetched', () => {
    const card = fx.parseCard(fx.textOf(fx.birth()[fx.CARD]));
    const app = fx.newApp({ ...fx.birth(), [fx.CARD]: fx.cardJson({ ...card, starter: fx.APP }) });

    expect(fx.checked(app)).toEqual(fx.red([`${fx.CARD}: starter is not what the release gives`]));
    const calls = fx.fetches(app);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((line) => !line.includes(fx.STARTER) || /acme\/app(\.git)?( |$)/.test(line))).toEqual([]);
  });
});

describe('a git call that fails', () => {
  test('check-kit/AC-40: it is red with the last line and without the text of git', () => {
    const app = fx.newApp(fx.birth());
    const result = fx.run(app, fx.APP, { FAIL_GIT: 'merge-tree' });

    expect(fx.outcome(result.status, result.output)).toEqual(fx.refusal(UNFINISHED));
    expect(result.output).not.toContain('text-of-git');
  });
});

// A Node that does not know `import.meta.main` would skip a guarded block and leave the required check green.
test('check-kit/AC-46: the check itself has no condition around its run', () => {
  const lines = readFileSync(path.join(import.meta.dirname, '../../scripts/kit/check-kit.mjs'), 'utf8').split('\n');
  const code = lines.filter((line) => !line.startsWith('//'));
  expect(code).toContain('const { status, text } = outcome();');
  expect(code.filter((line) => line.includes('import.meta.main'))).toEqual([]);
});
