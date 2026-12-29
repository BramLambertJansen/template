import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import * as check from '../../scripts/kit/leerpunt-check.mjs';
import * as kit from '../../scripts/kit/leerpunt.mjs';
import { exported } from '../rails/template-repo-kit';
import { type NegativeCase, expectNegativeTable } from '../support/negative-table';

// Spec leerlus-bewijs AC-22 (ADR 0101, Revised 2026-11-24): a comment `achterhaald:` (AC-6), `duplicaat van #<nr>`
// (AC-13) or `opgelost:` (AC-20) counts only when the comment's `user.id` is in `leerpunt.accounts` of
// .claude/gates.json.
// `author_association` no longer decides. Fail closed on a missing, empty or invalid list and on a missing id.
//
// The tester assumes these shapes (the developer builds them; see the report):
//   - the source of the pure functions gets a field `accounts` (the list from gates.json, unvalidated: `unknown`):
//       sluitOordeel(nummer, { prs, comments, accounts })
//       beoordeelSluiting(nummer, { prs, comments, reden, accounts }, haalDoel)
//       beoordeelOpgelost(nummer, { reden, comments, standaardBranch, accounts }, haalPr)
//   - `duplicaatDoelen(nummer, comments, accounts)` gets the list as its third parameter.
//   - every comment is `{ body, association, id }`: `id` is the author's `user.id` (a number), `association` is still
//     passed along but no longer decides. An extra field `login` on the comment (from `user.login`) has no effect.
//   - a list counts only if it is a non-empty array of which EVERY element is an object with a positive integer as
//     `id`; one bad element makes the whole list invalid.
//   - `check-docs` reports an invalid `leerpunt.accounts` with a message whose key or text names `leerpunt` or
//     `accounts`.
const closingVerdict = (...args: unknown[]) => exported(kit, 'sluitOordeel')(...args);
const duplicateTargets = (...args: unknown[]) => exported(check, 'duplicaatDoelen')(...args);
const judgeClosing = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelSluiting')(...args));
const judgeResolved = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelOpgelost')(...args));

const NR = 9;
const ID_BRAM = 282014853;
const ID_JAN = 194213038;
const ID_OTHER = 555;
const LIST = [
  { id: ID_BRAM, login: 'BramLambertJansen' },
  { id: ID_JAN, login: 'Jan-Bramsen' },
];
const PR_OK = { merged: true, base: { ref: 'main' } };
const TARGET = { number: 7, labels: [{ name: 'leerpunt' }] };

type Comment = Record<string, unknown>;
interface Base {
  readonly accounts: unknown;
  readonly comment: Comment;
}

const queryNothing = () => Promise.resolve(null);
const comment = (body: string, id: unknown, extra: Comment = { association: 'NONE' }): Comment => ({
  body,
  association: 'NONE',
  id,
  login: 'whoever',
  ...extra,
});

// Rows that hold for every kind of comment: each row makes exactly one condition false on a base in which the comment
// of ID_BRAM counts. The base has association OWNER, so a row that changes only the id also proves that OWNER is not
// enough.
const update = (base: Base, patch: Comment): Base => ({ ...base, comment: { ...base.comment, ...patch } });
const withList = (base: Base, accounts: unknown): Base => ({ ...base, accounts });

const ELEMENT_ERRORS: [string, unknown][] = [
  ['an element that is null', null],
  ['an element that is a string', 'BramLambertJansen'],
  ['an element without id', { login: 'x' }],
  ['an element with id as a string', { id: '1', login: 'x' }],
  ['an element with id 0', { id: 0, login: 'x' }],
  ['an element with a negative id', { id: -5, login: 'x' }],
  ['an element with a non-integer id', { id: 1.5, login: 'x' }],
  ['an element with id NaN', { id: Number.NaN, login: 'x' }],
];

const COMMENT_ROWS: readonly NegativeCase<Base>[] = [
  {
    name: 'other id with COLLABORATOR (was: write access counted)',
    change: (b) => update(b, { id: ID_OTHER, association: 'COLLABORATOR' }),
  },
  { name: 'other id with MEMBER', change: (b) => update(b, { id: ID_OTHER, association: 'MEMBER' }) },
  { name: 'other id with OWNER', change: (b) => update(b, { id: ID_OTHER, association: 'OWNER' }) },
  {
    name: 'login from the list but another id',
    change: (b) => update(b, { id: ID_OTHER, association: 'COLLABORATOR', login: 'Jan-Bramsen' }),
  },
  { name: 'id missing (undefined)', change: (b) => update(b, { id: undefined }) },
  { name: 'id is null', change: (b) => update(b, { id: null }) },
  { name: 'id is a string with the number from the list', change: (b) => update(b, { id: String(ID_BRAM) }) },
  { name: 'list missing', change: (b) => withList(b, undefined) },
  { name: 'list is empty', change: (b) => withList(b, []) },
  { name: 'list is null', change: (b) => withList(b, null) },
  { name: 'list is an object instead of an array', change: (b) => withList(b, { id: ID_BRAM, login: 'x' }) },
  { name: 'list is a string', change: (b) => withList(b, '282014853') },
  ...ELEMENT_ERRORS.map(([name, element]) => ({
    name: `list with the valid id and next to it ${name}: the whole list is invalid`,
    change: (b: Base) => withList(b, [...LIST, element]),
  })),
];

const baseFor = (body: string): Base => ({
  accounts: LIST,
  comment: comment(body, ID_BRAM, { association: 'OWNER', login: 'BramLambertJansen' }),
});

describe('leerlus-bewijs/AC-22 and AC-6: achterhaald counts only from an id in the list', () => {
  const counts = ({ accounts, comment: c }: Base) =>
    closingVerdict(NR, { prs: [], comments: [c], accounts }) === 'achterhaald';

  test('leerlus-bewijs/AC-22 and AC-6: achterhaald from an id in the list counts, also without a write-access association', () => {
    for (const id of [ID_BRAM, ID_JAN]) {
      const base = baseFor('achterhaald: solved by #520');
      expect(counts(update(base, { id, association: 'NONE', login: 'renamed' }))).toBe(true);
    }
  });

  test('leerlus-bewijs/AC-22 and AC-6: every row of the table makes achterhaald invalid, the base counts', () => {
    expectNegativeTable({ base: baseFor('achterhaald: solved by #520'), check: counts, cases: COMMENT_ROWS });
  });

  test('leerlus-bewijs/AC-22 and AC-6: a merged PR with a lesson line stays evidence without a list', () => {
    const pr = { merged: true, body: `## Leerpunt\n\n- #${String(NR)}: trede Check; bewijs test/a.test.ts` };
    expect(closingVerdict(NR, { prs: [pr], comments: [], accounts: undefined })).toBe('bewijs');
  });
});

describe('leerlus-bewijs/AC-22 and AC-13: duplicaat counts only from an id in the list', () => {
  const targets = ({ accounts, comment: c }: Base) => duplicateTargets(NR, [c], accounts);
  const counts = (base: Base) => {
    const outcome = targets(base);
    return Array.isArray(outcome) && outcome.includes(7);
  };

  test('leerlus-bewijs/AC-22 and AC-13: duplicaatDoelen gives the target of an id in the list, also with association NONE', () => {
    for (const id of [ID_BRAM, ID_JAN])
      expect(targets(update(baseFor('duplicaat van #7'), { id, association: 'NONE' }))).toStrictEqual([7]);
  });

  test('leerlus-bewijs/AC-22 and AC-13: every row of the table makes the duplicate invalid, the base counts', () => {
    expectNegativeTable({ base: baseFor('duplicaat van #7'), check: counts, cases: COMMENT_ROWS });
  });

  test('leerlus-bewijs/AC-22 and AC-13: beoordeelSluiting gives duplicaat for an id in the list with association NONE', async () => {
    const source = { prs: [], reason: 'duplicate', accounts: LIST, comments: [comment('duplicaat van #7', ID_JAN)] };
    await expect(judgeClosing(NR, source, () => Promise.resolve(TARGET))).resolves.toBe('duplicaat');
  });

  test.each([
    ['other id with COLLABORATOR', LIST, comment('duplicaat van #7', ID_OTHER, { association: 'COLLABORATOR' })],
    [
      'login from the list, other id',
      LIST,
      comment('duplicaat van #7', ID_OTHER, { association: 'OWNER', login: 'BramLambertJansen' }),
    ],
    ['id missing', LIST, comment('duplicaat van #7', undefined, { association: 'OWNER' })],
    ['list missing', undefined, comment('duplicaat van #7', ID_BRAM, { association: 'OWNER' })],
    ['list is empty', [], comment('duplicaat van #7', ID_BRAM, { association: 'OWNER' })],
    ['list is invalid', [{ id: '282014853' }], comment('duplicaat van #7', ID_BRAM, { association: 'OWNER' })],
  ])(
    'leerlus-bewijs/AC-22 and AC-13: beoordeelSluiting does not count, without a crash: %s',
    async (_name, accounts, c) => {
      const source = { prs: [], reason: 'duplicate', accounts, comments: [c] };
      await expect(judgeClosing(NR, source, () => Promise.resolve(TARGET))).resolves.toBe('zonder-bewijs');
    },
  );

  test('leerlus-bewijs/AC-22 and AC-6: beoordeelSluiting gives achterhaald for an id in the list and not for another id', async () => {
    const outdated = (id: unknown, association: string) => ({
      prs: [],
      reason: 'completed',
      accounts: LIST,
      comments: [comment('achterhaald: solved by #520', id, { association })],
    });
    await expect(judgeClosing(NR, outdated(ID_BRAM, 'NONE'), queryNothing)).resolves.toBe('achterhaald');
    await expect(judgeClosing(NR, outdated(ID_OTHER, 'COLLABORATOR'), queryNothing)).resolves.toBe('zonder-bewijs');
  });
});

describe('leerlus-bewijs/AC-22 and AC-20: opgelost counts only from an id in the list', () => {
  type Source = { accounts: unknown; comments: Comment[] };
  const verdict = (source: Source) =>
    judgeResolved(NR, { reason: 'completed', defaultBranch: 'main', ...source }, () => Promise.resolve(PR_OK));
  const resolved = (accounts: unknown, c: Comment) => verdict({ accounts, comments: [c] });

  test.each([
    ['Bram, association NONE', ID_BRAM, 'NONE'],
    ['Jan, association NONE', ID_JAN, 'NONE'],
    ['Jan, association OWNER', ID_JAN, 'OWNER'],
  ])('leerlus-bewijs/AC-22 and AC-20: an id in the list counts: %s', async (_name, id, association) => {
    await expect(resolved(LIST, comment('opgelost: #834', id, { association }))).resolves.toBe('opgelost');
  });

  test('leerlus-bewijs/AC-22 and AC-20: a valid comment from an id in the list after an invalid one from another id counts', async () => {
    const comments = [
      comment('opgelost: #834', ID_OTHER, { association: 'COLLABORATOR' }),
      comment('opgelost: #834', ID_JAN, { association: 'NONE' }),
    ];
    await expect(verdict({ accounts: LIST, comments })).resolves.toBe('opgelost');
  });

  test.each([
    ['other id with COLLABORATOR', LIST, comment('opgelost: ADR 0100', ID_OTHER, { association: 'COLLABORATOR' })],
    ['other id with MEMBER', LIST, comment('opgelost: ADR 0100', ID_OTHER, { association: 'MEMBER' })],
    ['other id with OWNER', LIST, comment('opgelost: ADR 0100', ID_OTHER, { association: 'OWNER' })],
    [
      'login from the list, other id',
      LIST,
      comment('opgelost: ADR 0100', ID_OTHER, { association: 'OWNER', login: 'Jan-Bramsen' }),
    ],
    ['id missing', LIST, comment('opgelost: ADR 0100', undefined, { association: 'OWNER' })],
    ['id is null', LIST, comment('opgelost: ADR 0100', null, { association: 'OWNER' })],
    ['list missing', undefined, comment('opgelost: ADR 0100', ID_BRAM, { association: 'OWNER' })],
    ['list is empty', [], comment('opgelost: ADR 0100', ID_BRAM, { association: 'OWNER' })],
    ['list is null', null, comment('opgelost: ADR 0100', ID_BRAM, { association: 'OWNER' })],
    ['list is not an array', { id: ID_BRAM }, comment('opgelost: ADR 0100', ID_BRAM, { association: 'OWNER' })],
    ...ELEMENT_ERRORS.map(([name, element]): [string, unknown, Comment] => [
      `list with the valid id and next to it ${name}`,
      [...LIST, element],
      comment('opgelost: ADR 0100', ID_BRAM, { association: 'OWNER' }),
    ]),
  ])('leerlus-bewijs/AC-22 and AC-20: does not count, without a crash: %s', async (_name, accounts, c) => {
    await expect(resolved(accounts, c)).resolves.toBe('zonder-bewijs');
  });
});

// The shape rule of check-docs for `leerpunt.accounts` on a fixture gates.json. The fixture is a minimal repo as in
// test/rails/check-docs-onderhoud.test.ts; only messages that name `leerpunt` or `accounts` count.
function fixtureRepo(leerpunt: unknown, withKey = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'lesson-owner-'));
  const gates = {
    gates: [],
    voorReview: [],
    jsonGates: { 'package.json': ['scripts'] },
    onderhoud: { repository: 'o/template' },
    template: { repository: 'o/template' },
    ...(withKey ? { leerpunt } : {}),
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': '/package.json @owner\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: [] } }),
    '.claude/gates.json': JSON.stringify(gates),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function accountsMessages(root: string) {
  const all = await docsViolations(root);
  return all.filter(({ key, message }) => /leerpunt|accounts/i.test(`${key} ${message}`)).map(({ key }) => key);
}

describe('leerlus-bewijs/AC-22: check-docs checks the shape of leerpunt.accounts', () => {
  test.each([
    ['valid list with two accounts', { accounts: LIST }],
    ['valid list with one account', { accounts: [{ id: 1, login: 'x' }] }],
  ])('leerlus-bewijs/AC-22: green: %s', async (_name, leerpunt) => {
    expect(await accountsMessages(fixtureRepo(leerpunt))).toStrictEqual([]);
  });

  test('leerlus-bewijs/AC-22: the key leerpunt is missing: check-docs reports nothing (the shape is checked when it exists)', async () => {
    expect(await accountsMessages(fixtureRepo(undefined, false))).toStrictEqual([]);
  });

  test.each([
    ['leerpunt without accounts', {}],
    ['accounts is not a list', { accounts: { id: 1, login: 'x' } }],
    ['accounts is a string', { accounts: '282014853' }],
    ['id is a string', { accounts: [{ id: '282014853', login: 'x' }] }],
    ['id is 0', { accounts: [{ id: 0, login: 'x' }] }],
    ['id is negative', { accounts: [{ id: -1, login: 'x' }] }],
    ['id is not an integer', { accounts: [{ id: 1.5, login: 'x' }] }],
    ['id missing', { accounts: [{ login: 'x' }] }],
    ['element is not an object', { accounts: [282014853] }],
    ['element is null', { accounts: [null] }],
    ['element with an extra key', { accounts: [{ id: 1, login: 'x', role: 'owner' }] }],
    ['valid element and an invalid element', { accounts: [...LIST, { id: 'x', login: 'y' }] }],
  ])('leerlus-bewijs/AC-22: red: %s', async (_name, leerpunt) => {
    expect(await accountsMessages(fixtureRepo(leerpunt))).not.toStrictEqual([]);
  });
});
