import { afterAll, describe, expect, test, vi } from 'vitest';
import { expectedCard } from '../../scripts/kit/kit-compare.mjs';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit, "Card and update": the birth card of the result against the card of the release.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const birthCard = (): fx.Card => fx.releases().r060.card;
const withCard = (text: fx.Entry, tree: fx.Tree = fx.birth()): fx.Tree => ({ ...tree, [fx.CARD]: text });
const editedCard = (edit: Record<string, unknown>): fx.Tree => withCard(fx.cardJson({ ...birthCard(), ...edit }));
const wrong = (line: string) => `${fx.CARD}: ${line}`;
const field = (name: string) => wrong(`${name} is not what the release gives`);
const entry = (map: string, name: string) => wrong(`${map} is wrong for ${name}`);
const OTHER = `sha256:${'0'.repeat(64)}`;

function mapWithout(map: Record<string, string>, name: string): Record<string, string> {
  expect(Object.keys(map)).toContain(name);
  return Object.fromEntries(Object.entries(map).filter(([key]) => key !== name));
}

const textDiffers = wrong('the text differs, only the kit writes this file');

const CARD_CASES: readonly (readonly [string, () => fx.Tree, string])[] = [
  ['another $comment', () => editedCard({ $comment: 'mine' }), field('$comment')],
  ['another starter', () => editedCard({ starter: 'acme/other' }), field('starter')],
  ['another kit', () => editedCard({ kit: 'acme/other' }), field('kit')],
  ['another commit', () => editedCard({ commit: fx.fakeCommit('mine') }), field('commit')],
  ['another releaseHash', () => editedCard({ releaseHash: OTHER }), field('releaseHash')],
  ['a removed field', () => editedCard({ commit: undefined }), field('commit')],
  [
    'a changed entry of kitFiles',
    () => editedCard({ kitFiles: { ...birthCard().kitFiles, 'AGENTS.md': OTHER } }),
    entry('kitFiles', 'AGENTS.md'),
  ],
  [
    'a removed entry of kitFiles',
    () => editedCard({ kitFiles: mapWithout(birthCard().kitFiles, 'AGENTS.md') }),
    entry('kitFiles', 'AGENTS.md'),
  ],
  [
    'an added entry of kitFiles',
    () => editedCard({ kitFiles: { ...birthCard().kitFiles, 'docs/extra.md': OTHER } }),
    entry('kitFiles', 'docs/extra.md'),
  ],
  [
    'another birth hash in seedFiles',
    () => editedCard({ seedFiles: { ...birthCard().seedFiles, 'alpha.txt': OTHER } }),
    entry('seedFiles', 'alpha.txt'),
  ],
  [
    'a removed entry of seedFiles',
    () => editedCard({ seedFiles: mapWithout(birthCard().seedFiles, 'alpha.txt') }),
    entry('seedFiles', 'alpha.txt'),
  ],
  [
    'an added entry of seedFiles',
    () => editedCard({ seedFiles: { ...birthCard().seedFiles, 'docs/extra.md': OTHER } }),
    entry('seedFiles', 'docs/extra.md'),
  ],
  ['an extra key', () => editedCard({ note: 'mine' }), wrong('note does not belong there')],
  [
    'a key that stands there twice',
    () => withCard(fx.cardJson(birthCard()).replace(/^( {2}"kit": .*\n)/m, '$1$1')),
    textDiffers,
  ],
  ['another indent', () => withCard(`${JSON.stringify(birthCard(), null, 4)}\n`), textDiffers],
];

describe('a card with one change', () => {
  test.for(CARD_CASES)('check-kit/AC-9: %s is red and names it', ([, tree, line]) => {
    const pr = tree();
    // Without a change the case would prove nothing.
    expect(pr[fx.CARD]).not.toBe(fx.birth()[fx.CARD]);

    expect(fx.checked(fx.newApp(pr))).toEqual(fx.red([line]));
  });
});

describe('the order of the lines', () => {
  test('check-kit/AC-9: the lines of the card come before those of the files, also of a file that sorts earlier', () => {
    const pr = { ...editedCard({ note: 'mine' }), '.claude/hooks/guard.mjs': 'edited\n' };

    expect(fx.checked(fx.newApp(pr))).toEqual(
      fx.red([wrong('note does not belong there'), '.claude/hooks/guard.mjs: edited']),
    );
  });
});

/** The complete update of a fresh app to 0.7.0, with `change` on top of the result. */
function seventh(change: (tree: fx.Tree) => fx.Tree = (tree) => tree, main: fx.Tree = fx.birth()): fx.Outcome {
  const { r060, r070 } = fx.releases();
  return fx.checked(fx.newApp(change(fx.update(main, r060, r070)), main));
}

/** 44 kit files in 0.7.0: freed.txt left, alpha.txt and the moved file came. */
const SEVENTH = () => fx.green('template-v0.7.0', 44);

const cardOfTree = (tree: fx.Tree): fx.Card => fx.parseCard(fx.textOf(tree[fx.CARD]));

describe('the seed files of an update', () => {
  test('check-kit/AC-10: the update with the birth hash of main is green', () => {
    const { r060, r070 } = fx.releases();
    expect(r070.card.seedFiles['src/shared/roles.ts']).not.toBe(r060.card.seedFiles['src/shared/roles.ts']);

    const result = seventh((tree) => {
      expect(cardOfTree(tree).seedFiles['src/shared/roles.ts']).toBe(r060.card.seedFiles['src/shared/roles.ts']);
      return tree;
    });

    expect(result).toEqual(SEVENTH());
  });

  test('check-kit/AC-10: the update with the hash of the new release for a seed file of main is red', () => {
    const { r070 } = fx.releases();

    const result = seventh((tree) => withCard(fx.cardJson(r070.card), tree));

    expect(result).toEqual(fx.red([entry('seedFiles', 'src/shared/roles.ts')], 'template-v0.7.0'));
  });

  test('check-kit/AC-10: expectedCard keeps the birth hash of main and takes the rest of the release', () => {
    const { r060, r070 } = fx.releases();
    const wanted = fx.cardJson(fx.appCard(r070.card, r060.card));
    const given = (): unknown => {
      try {
        return expectedCard(fx.cardJson(r070.card), fx.cardJson(r060.card));
      } catch (error) {
        return error;
      }
    };

    expect(wanted).not.toBe(fx.cardJson(r070.card));
    expect(given()).toBe(wanted);
  });

  test.for([
    ['of the release is missing', 'release', undefined],
    ['of the release is a list', 'release', []],
    ['of main is missing', 'main', undefined],
    ['of main is a text', 'main', 'none'],
  ] as const)('check-kit/AC-10: expectedCard throws when seedFiles %s', ([, side, seedFiles]) => {
    const { r060, r070 } = fx.releases();
    const of = (which: string, card: fx.Card) => fx.cardJson(which === side ? { ...card, seedFiles } : card);

    expect(() => expectedCard(of('release', r070.card), of('main', r060.card))).toThrow();
  });

  test('check-kit/AC-11: a new seed file gets the hash of the new release and is green', () => {
    const { r060, r070 } = fx.releases();

    const result = seventh((tree) => {
      expect(r060.card.seedFiles['src/shared/new-seed.ts']).toBeUndefined();
      expect(cardOfTree(tree).seedFiles['src/shared/new-seed.ts']).toBe(r070.card.seedFiles['src/shared/new-seed.ts']);
      return tree;
    });

    expect(result).toEqual(SEVENTH());
  });

  test('check-kit/AC-11: a kit file that became seed gets the hash of the new release and is green', () => {
    const { r060, r070 } = fx.releases();

    const result = seventh((tree) => {
      expect(r060.card.kitFiles['scripts/freed.txt']).toBeDefined();
      expect(cardOfTree(tree).seedFiles['scripts/freed.txt']).toBe(r070.card.seedFiles['scripts/freed.txt']);
      return { ...tree, 'scripts/freed.txt': 'the app changed it\n' };
    });

    expect(result).toEqual(SEVENTH());
  });

  test('check-kit/AC-11: a seed file that became kit is red when the app edited it', () => {
    const main = { ...fx.birth(), 'alpha.txt': 'alpha of the app\n' };

    const result = seventh((tree) => ({ ...tree, 'alpha.txt': 'alpha of the app\n' }), main);

    expect(result).toEqual(fx.red(['alpha.txt: edited'], 'template-v0.7.0'));
  });
});

describe('an update that is not whole', () => {
  test('check-kit/AC-12: a PR that changes only the tag to a newer one is red with the fields', () => {
    const pr = editedCard({ tag: 'template-v0.6.1' });

    expect(fx.checked(fx.newApp(pr))).toEqual(
      fx.red(
        [field('commit'), entry('kitFiles', 'docs/kit-note.md'), field('releaseHash'), 'docs/kit-note.md: edited'],
        'template-v0.6.1',
      ),
    );
  });

  test('check-kit/AC-12: an update that leaves one kit file as it was is red with that file', () => {
    const { r060, r061 } = fx.releases();
    const full = fx.update(fx.birth(), r060, r061);
    const pr = { ...full, 'docs/kit-note.md': fx.textOf(fx.birth()['docs/kit-note.md']) };

    expect(fx.checked(fx.newApp(pr))).toEqual(fx.red(['docs/kit-note.md: edited'], 'template-v0.6.1'));
  });
});

const COMMAND_LINE =
  "What to do: this PR goes to a newer kit release, which is only right as a whole. On a new branch from main, run pnpm kit:update template-v0.6.1 --apply: it writes every kit file, the kit's part of each shared file and the card, with the birth hashes of main. Not meant as an update: put the card back as it is on main.";

describe('what an update by hand is told', () => {
  test.each([
    { what: 'changes only the tag to a newer one', pr: () => editedCard({ tag: 'template-v0.6.1' }) },
    {
      what: 'leaves one kit file as it was',
      pr: (): fx.Tree => {
        const { r060, r061 } = fx.releases();
        const full = fx.update(fx.birth(), r060, r061);
        return { ...full, 'docs/kit-note.md': fx.textOf(fx.birth()['docs/kit-note.md']) };
      },
    },
  ])('kit-update-apply/AC-33: a PR that $what is red with the command and its tag', ({ pr }) => {
    const { status, log } = fx.checked(fx.newApp(pr()));

    expect(status).toBe(1);
    expect(log).toContain(COMMAND_LINE);
  });
});

const goesBack = (from: string, to: string) =>
  fx.refusal(`this PR goes back from kit release ${from} to ${to}. An app never goes to an older release.`);

describe('an older release', () => {
  test('check-kit/AC-13: 0.9.0 is older than 0.10.0', () => {
    const { r060, r090, r0100 } = fx.releases();
    const main = fx.update(fx.birth(), r060, r0100);
    const pr = fx.update(main, r0100, r090);

    expect(fx.checked(fx.newApp(pr, main))).toEqual(goesBack('template-v0.10.0', 'template-v0.9.0'));
  });

  test('check-kit/AC-13: a branch that took in the landed update and then undid it is red as older', () => {
    const { r060, r061 } = fx.releases();
    const main = fx.update(fx.birth(), r060, r061);
    const app = fx.appOf([
      { ref: fx.BIRTH, tree: fx.birth() },
      { ref: fx.MAIN, tree: main, parents: [fx.BIRTH] },
      { ref: fx.PR, tree: main, parents: [fx.BIRTH, fx.MAIN] },
      { ref: fx.PR, tree: fx.birth(), parents: [fx.PR] },
    ]);

    expect(fx.checked(app)).toEqual(goesBack('template-v0.6.1', 'template-v0.6.0'));
  });

  test('check-kit/AC-14: a PR opened before an update landed that leaves the kit alone is green on the new tag', () => {
    const { r060, r061 } = fx.releases();
    const app = fx.appOf([
      { ref: fx.BIRTH, tree: fx.birth() },
      { ref: fx.MAIN, tree: fx.update(fx.birth(), r060, r061), parents: [fx.BIRTH] },
      { ref: fx.PR, tree: { ...fx.birth(), 'own.txt': 'own\n' }, parents: [fx.BIRTH] },
    ]);

    expect(fx.checked(app)).toEqual(fx.green('template-v0.6.1'));
  });
});

const UNREADABLE = 'the birth card in this PR (.kit/owned.json) cannot be read. Put it back as it is on main.';

describe('no card to read in the PR', () => {
  test('check-kit/AC-15: a removed card is red as missing', () => {
    expect(fx.checked(fx.newApp(fx.without(fx.birth(), fx.CARD)))).toEqual(
      fx.refusal('this PR removes the birth card (.kit/owned.json). Put it back as it is on main.'),
    );
  });

  test('check-kit/AC-15: a card that is no JSON is red as unreadable', () => {
    expect(fx.checked(fx.newApp(withCard('no json\n')))).toEqual(fx.refusal(UNREADABLE));
  });

  test('check-kit/AC-15: a card that is a symlink is red as unreadable', () => {
    const copy = { ...fx.birth(), 'card.json': fx.textOf(fx.birth()[fx.CARD]) };

    expect(fx.checked(fx.newApp(withCard({ link: '../card.json' }, copy)))).toEqual(fx.refusal(UNREADABLE));
  });
});

const REPAIR = 'The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".';
const MAIN_UNREADABLE = `the birth card on main (.kit/owned.json) cannot be read. ${REPAIR}`;

describe('no card to read on main', () => {
  /** The PR brings the good card of the birth. */
  const onMain = (main: fx.Tree) => fx.checked(fx.newApp(fx.birth(), main));

  test('check-kit/AC-16: a missing card on main is red, also when the PR brings a good one', () => {
    expect(onMain(fx.without(fx.birth(), fx.CARD))).toEqual(
      fx.refusal(`main has no birth card (.kit/owned.json), so there is no release to compare with. ${REPAIR}`),
    );
  });

  test.for([
    ['is no JSON', () => withCard('no json\n')],
    ['lacks a field', () => editedCard({ releaseHash: undefined })],
    ['names a starter a/b/../c', () => editedCard({ starter: 'a/b/../c' })],
    ['names a starter ../x', () => editedCard({ starter: '../x' })],
    ['names a starter that is an option', () => editedCard({ starter: '--upload-pack=x' })],
    ['lacks kit', () => editedCard({ kit: undefined })],
    ['lacks $comment', () => editedCard({ $comment: undefined })],
    ['lacks kitFiles', () => editedCard({ kitFiles: undefined })],
    ['lacks seedFiles', () => editedCard({ seedFiles: undefined })],
  ] as const)('check-kit/AC-16: a card on main that %s is red, also when the PR brings a good one', ([, main]) => {
    expect(onMain(main())).toEqual(fx.refusal(MAIN_UNREADABLE));
  });
});

const NO_TAG = 'the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.';

describe('a trial', () => {
  test('check-kit/AC-17: "tag": null on main is red as a trial', () => {
    const trial = editedCard({ tag: null, commit: null });

    expect(fx.checked(fx.newApp(trial, trial))).toEqual(
      fx.refusal('this app was made from a trial: its birth card names no release. Start again from a release.'),
    );
  });

  test('check-kit/AC-17: "tag": null only in the PR is red with the line for the PR', () => {
    expect(fx.checked(fx.newApp(editedCard({ tag: null, commit: null })))).toEqual(fx.refusal(NO_TAG));
  });

  test('check-kit/AC-17: a card in the PR without tag is red with the line for the PR', () => {
    expect(fx.checked(fx.newApp(editedCard({ tag: undefined })))).toEqual(fx.refusal(NO_TAG));
  });
});
