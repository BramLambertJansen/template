import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { expectAbsent } from '../support/absence.ts';
import * as fx from './check-kit-fixture.ts';
import * as st from './check-kit-starter-fixture.ts';

// Spec check-kit-starter, "Trust": which code of the kit runs, with what, and what a PR cannot choose.

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
afterAll(st.removeFixture);

const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';
const OTHER_COMMIT = `kit release template-v0.5.0 is not the one on the card of main: its tag moved in ${st.KIT}, or that card was edited. Nothing of it was run. The owner looks at both.`;

const marker = () => existsSync(st.fixture().marker);
const fetched = () => fx.fetches(st.fixture().at);
const r050 = () => st.fixture().assemblies.r050;

/** The control of the marker: the same assembler under a tag that may run does write it. */
function markerWorks(): void {
  st.judged({ pr: st.toTag('template-v0.8.0') });
  expect(marker()).toBe(true);
}

describe('the tag of main', () => {
  test('check-kit-starter/AC-9: moved to another commit of main of the kit, it is red and nothing of it runs', () => {
    markerWorks();

    st.movedTag('template-v0.5.0', 'template-v0.8.0', () => {
      const { verdict, output } = st.judged({ pr: r050() });

      expect(verdict, output).toEqual(fx.refusal(OTHER_COMMIT));
      expect(marker()).toBe(false);
    });
  });

  test('check-kit-starter/AC-9: a card on main with another commit is red, also for a PR that puts it back', () => {
    const main = st.withCard(r050(), { commit: fx.fakeCommit('other') });

    const { verdict, output } = st.judged({ main, pr: r050() });

    expect(verdict, output).toEqual(fx.refusal(OTHER_COMMIT));
  });
});

describe('a newer tag', () => {
  test('check-kit-starter/AC-10: on a commit outside the history of main of the kit nothing of it runs', () => {
    markerWorks();

    const { verdict, output } = st.judged({ pr: st.toTag(st.OUTSIDE) });

    expect(verdict, output).toEqual(
      fx.refusal(`${st.OUTSIDE} is not in the history of main of ${st.KIT}. Nothing of it was run.`),
    );
    expect(marker()).toBe(false);
  });

  test('check-kit-starter/AC-11: a tag that the kit does not have is red with the name of the kit', () => {
    const { verdict, output } = st.judged({ pr: st.toTag('template-v0.99.0') });

    expect(verdict, output).toEqual(fx.refusal(`${st.KIT} has no release template-v0.99.0.`));
  });

  test('check-kit-starter/AC-11: a kit that cannot be fetched is red with the name of the kit', () => {
    const { kit } = st.fixture();
    renameSync(kit, `${kit}.away`);
    try {
      const { verdict, output } = st.judged({ pr: st.toTag('template-v0.6.0') });

      expect(verdict, output).toEqual(
        fx.refusal(`${st.KIT} cannot be fetched, so nothing was compared. Run the check again later.`),
      );
    } finally {
      renameSync(`${kit}.away`, kit);
    }
  });
});

const UNREADABLE =
  'the birth card on main (.kit/owned.json) cannot be read. The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".';
const TRIAL =
  'main has the birth card of a trial, which names no kit release. The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".';

/** The control of "nothing is fetched": a run that does fetch shows in the log of git. */
function logShowsFetches(): void {
  st.judged({ pr: st.toTag('template-v0.6.0') });
  expect(fetched().join('\n')).toContain(st.KIT);
}

describe('a card on main that cannot be judged', () => {
  test.each([
    ['a kit of the form a/b/../c', { changes: { kit: 'a/b/../c' }, message: UNREADABLE }],
    ['a kit that is a flag of git', { changes: { kit: '--upload-pack=x' }, message: UNREADABLE }],
    ['the card of a trial', { changes: { tag: null }, message: TRIAL }],
  ])('check-kit-starter/AC-12: %s is red and nothing is fetched', (_name, { changes, message }) => {
    logShowsFetches();
    const main = st.withCard(r050(), changes);

    const { verdict, output } = st.judged({ main, pr: main });

    expect(verdict, output).toEqual(fx.refusal(message));
    expect(fetched()).toEqual([]);
  });
});

describe('a PR whose card names another kit', () => {
  test('check-kit-starter/AC-13: it is red on the card and only the kit on main is fetched', () => {
    const { verdict, output } = st.judged({ pr: st.withCard(r050(), { kit: 'acme/other' }) });

    expect(verdict, output).toEqual(st.red('template-v0.5.0', ['.kit/owned.json: edited']));
    const calls = fetched();
    expect(calls.length).toBeGreaterThan(0);
    const elsewhere = calls.filter((line) => !line.includes(`https://github.com/${st.KIT}.git`));
    expect(elsewhere).toEqual([]);
  });
});

describe('a PR that is refused on its card', () => {
  const goesBack =
    'this PR goes back from kit release template-v0.5.0 to template-v0.4.0. An app never goes to an older release.';
  const noTag = 'the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.';
  const removed = 'this PR removes the birth card (.kit/owned.json). Put it back as it is on main.';
  const combine = 'this PR cannot be combined with main. Solve the conflict and push; the check then runs again.';
  const unreadable = 'the birth card in this PR (.kit/owned.json) cannot be read. Put it back as it is on main.';
  const noJson = () => ({ pr: { ...r050(), [fx.CARD]: 'no json\n' } });

  test.each([
    ['an unreadable card in the PR', { proposal: noJson, message: unreadable }],
    ['an older tag', { proposal: () => ({ pr: st.toTag('template-v0.4.0') }), message: goesBack }],
    ['a tag of another form', { proposal: () => ({ pr: st.toTag('0.6.0') }), message: noTag }],
    ['no card in the PR', { proposal: () => ({ pr: fx.without(r050(), fx.CARD) }), message: removed }],
    [
      'a second release PR after the first landed',
      {
        proposal: () => ({ base: r050(), main: st.fixture().assemblies.r060, pr: st.fixture().assemblies.r070 }),
        message: combine,
      },
    ],
  ])('check-kit-starter/AC-14: %s is red and nothing is fetched', (_name, { proposal, message }) => {
    logShowsFetches();

    const { verdict, output } = st.judged(proposal());

    expect(verdict, output).toEqual(fx.refusal(message));
    expect(fetched()).toEqual([]);
  });
});

const RECORD = z.object({
  script: z.string(),
  target: z.string(),
  rest: z.array(z.string()),
  env: z.array(z.string()),
  inTarget: z.array(z.string()).nullable(),
  inKit: z.array(z.string()),
});

/** The root of a kit release of the fixture: its plain files. */
const IN_KIT = [
  '.claude',
  '.gitignore',
  '.kit',
  'README.md',
  'docs',
  'gen.txt',
  'merged.toml',
  'old.txt',
  'run.sh',
  'scripts',
  'seed.txt',
  'tool.sh',
];

describe('the call of the assembler', () => {
  test('check-kit-starter/AC-15: it gets the arguments of the contract, no environment, an empty target and no .git', () => {
    st.propose({ pr: st.toTag('template-v0.10.0') });

    const { output } = st.check({ GITHUB_TOKEN: 'text-of-token', NODE_OPTIONS: '--no-warnings' });

    const { record, commitOf } = st.fixture();
    expect(existsSync(record), output).toBe(true);
    const call = RECORD.parse(JSON.parse(readFileSync(record, 'utf8')));
    expect(call.rest).toEqual(['--tag', 'template-v0.10.0', '--commit', commitOf('template-v0.10.0')]);
    expect(call.script.endsWith(`/${st.ASSEMBLER}`)).toBe(true);
    expect(call.env).toEqual([]);
    expect(call.inTarget).toEqual([]);
    // The plain files of the commit, and no repository beside them.
    expect(call.inKit).toEqual(IN_KIT);
  });
});

describe('an assembler that does not give an assembly', () => {
  test.each([
    ['ends with exit 1', 'template-v0.11.0'],
    ['ends with exit 2', 'template-v0.12.0'],
    ['ends with a signal', 'template-v0.13.0'],
  ])('check-kit-starter/AC-16: one that %s is exit 1 with only the last line', (_name, tag) => {
    const { verdict, output } = st.judged({ pr: st.toTag(tag) });

    expect(verdict, output).toEqual(fx.refusal(UNFINISHED));
    // It did run and print.
    expect(marker()).toBe(true);
    expectAbsent(output, /text-of-the-assembler/, { recognizes: ['text-of-the-assembler'] });
  });

  test('check-kit-starter/AC-16: a tag without the assembler is exit 1 with only the last line', () => {
    const { verdict, output } = st.judged({ pr: st.toTag('template-v0.14.0') });

    expect(verdict, output).toEqual(fx.refusal(UNFINISHED));
  });
});

/** The HEAD and every file of the checkout of `main`. */
const checkout = () => ({
  head: st.git(['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']),
  files: fx.snapshot(st.fixture().at.app),
});

describe('scripts of the PR', () => {
  test('check-kit-starter/AC-17: changed and added ones are red, do not run and leave the checkout as it is', () => {
    const { at } = st.fixture();
    const written = path.join(at.base, 'written-by-the-pr');
    const text = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(written)}, 'ran');\n`;
    // Control: run, such a script does write its marker.
    const control = path.join(at.base, 'tmp/control.mjs');
    writeFileSync(control, text);
    execFileSync(process.execPath, [control]);
    expect(existsSync(written)).toBe(true);
    for (const file of [written, control]) rmSync(file);
    const names = [
      'scripts/kit/check-kit.mjs',
      'scripts/kit/kit-card.mjs',
      'scripts/kit/kit-release.mjs',
      st.ASSEMBLER,
    ];
    st.propose({ pr: { ...r050(), ...Object.fromEntries(names.map((name) => [name, text])) } });
    const before = checkout();

    const { verdict, output } = st.check();

    expect(verdict, output).toEqual(
      st.red('template-v0.5.0', [
        'scripts/kit/check-kit.mjs: edited',
        'scripts/kit/kit-card.mjs: edited',
        'scripts/kit/kit-release.mjs: edited',
        `${st.ASSEMBLER}: is not from the kit`,
      ]),
    );
    expect(existsSync(written)).toBe(false);
    expect(checkout()).toEqual(before);
  });
});
