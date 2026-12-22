import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { eersteGoedkeurder } from '../../scripts/kit/codeowners.mjs';
import { nieuw } from '../rails/padtabel-kit';

// Spec signal-answers AC-16 (signalReasons with `docsOnly`) and AC-17 (signalOutcomeFrom, landVerdict) on a fake GitHub API
// per endpoint, ADR 0123. The module is loaded dynamically, so that a missing export
// fails an assertion, not the import.
const MODULE = path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const APPROVER = eersteGoedkeurder(nieuw()) ?? 'owner';
const BEFORE = new Date('2026-12-31T23:59:59Z');
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const RETRIED = 'refused then retried';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const imported: unknown = await import(MODULE);
const loaded = isRecord(imported) ? imported : {};
const expiry = typeof loaded['TIJDELIJK_TOT'] === 'string' ? loaded['TIJDELIJK_TOT'] : '';
const AFTER = new Date(`${expiry}T00:00:00Z`);

function call(name: string, ...args: unknown[]): unknown {
  const fn = loaded[name];
  expect(typeof fn, `pr-merge.mjs exports ${name}`).toBe('function');
  if (typeof fn !== 'function') return undefined;
  const result: unknown = Reflect.apply(fn, undefined, args);
  return result;
}

const PACKAGE = [
  '# Review package feat-x @ abcdef1',
  '',
  '## Signals',
  '',
  '- tests changed: 2 (a.test.ts)',
  '- tests deleted: 0',
  `- ${RETRIED}: unknown (no measurement data)`,
  '',
].join('\n');
const THREE = PACKAGE.replace('- tests deleted: 0', '- tests deleted: 1 (b.test.ts)');
const withRetried = (value: string): string => PACKAGE.replace('unknown (no measurement data)', value);

const section = (...lines: string[]): string => `## Signals\n\n${lines.join('\n')}\n`;
const CHANGED_NONE = 'tests changed: Circumvention: none';
const NOT_ANSWERED = `${RETRIED}: not measured`;
const BODY = section(CHANGED_NONE, NOT_ANSWERED);
const MEASURED_NONE = section(CHANGED_NONE, `${RETRIED}: Circumvention: none`);

const NOT_MEASURED = `not measured (${RETRIED}) counts only on a docs-only PR without a lifted owner path or spec status line: the owner lands it`;
const NOTICE = `NOT MEASURED (ADR 0123): ${RETRIED}; accepted because the PR changes only documents`;
const UNANSWERED = (labels: string) =>
  `the PR description does not answer every non-zero line of ## Signals (${labels}): copy the reviewer's answers under ## Signals`;
const NEEDS_APPROVAL = (circumventions: string) =>
  `a circumvention (${circumventions}) needs the owner's approving review on the head abcdef1: the owner approves or lands it`;
const READ_ERROR = 'the Signals answers or the reviews of the PR cannot be read: the owner lands it';

const review = (state: string) => ({
  id: 1,
  user: { login: APPROVER },
  state,
  commit_id: HEAD,
  submitted_at: '2026-12-22T10:00:00Z',
});

const reasons = (body: string, options: Record<string, unknown> = {}, packageText: string = PACKAGE) =>
  call('signalReasons', packageText, body, { reviews: [], head: HEAD, approver: APPROVER, ...options });

describe('signal-answers/AC-16: signalReasons and docsOnly', () => {
  test('signal-answers/AC-16: without docsOnly the not-measured label gives its own reason, not reason (a)', () => {
    expect(reasons(BODY)).toEqual([NOT_MEASURED]);
  });

  test.each([
    ['false', false],
    ['undefined', undefined],
    ['the string "true"', 'true'],
  ])('signal-answers/AC-16: docsOnly %s gives that reason', (_name, docsOnly) => {
    expect(reasons(BODY, { docsOnly })).toEqual([NOT_MEASURED]);
  });

  test('signal-answers/AC-16: with docsOnly true the label gives no reason', () => {
    expect(reasons(BODY, { docsOnly: true })).toEqual([]);
  });

  test('signal-answers/AC-16: reason (a) names only the other labels, then the own reason, then (b)', () => {
    const body = section('tests changed: signal a.ts:1', NOT_ANSWERED);

    expect(reasons(body, {}, THREE)).toEqual([
      UNANSWERED('tests deleted'),
      NOT_MEASURED,
      NEEDS_APPROVAL('tests changed a.ts:1'),
    ]);
  });

  test('signal-answers/AC-16: docsOnly true changes nothing else: (a) and (b) stay', () => {
    const body = section('tests changed: signal a.ts:1', NOT_ANSWERED);

    expect(reasons(body, { docsOnly: true }, THREE)).toEqual([
      UNANSWERED('tests deleted'),
      NEEDS_APPROVAL('tests changed a.ts:1'),
    ]);
  });

  test('signal-answers/AC-16: an unanswered label without any not-measured answer gives (a), also with docsOnly', () => {
    expect(reasons(section(CHANGED_NONE), { docsOnly: true })).toEqual([UNANSWERED(RETRIED)]);
  });

  test.each(['1 (r-x a k)', 'unknown (detached HEAD)', 'unreadable'])(
    'signal-answers/AC-16: "not measured" for the value %s stays unanswered, also with docsOnly',
    (value) => {
      expect(reasons(BODY, { docsOnly: true }, withRetried(value))).toEqual([UNANSWERED(RETRIED)]);
    },
  );
});

// AC-17: a fake API per endpoint; pages of 100 as `alle` in pr-merge.mjs asks them.
type World = Record<string, unknown>;
type File = Record<string, unknown>;
const file = (filename: string, extra: File = {}): File => ({ filename, status: 'modified', ...extra });
const documents = (count: number): File[] =>
  Array.from({ length: count }, (_, i) => file(`docs/plans/p${String(i)}.md`));
const PLAN = 'docs/plans/a.md';
const FILES = `repos/${REPO}/pulls/7/files`;

function world(files: unknown = [file(PLAN)], body: unknown = BODY, reviews: unknown[] = []): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(nieuw()) },
    [`repos/${REPO}/pulls/7`]: { state: 'open', body },
    [`repos/${REPO}/pulls/7/reviews`]: reviews,
    [FILES]: files,
  };
}

function fakeApi(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const page = /[?&]per_page=100&page=(\d+)$/.exec(endpoint)?.[1];
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(page === undefined ? key : `${key}#${page}`);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    if (Array.isArray(answer) && page !== undefined) {
      const items: unknown[] = answer;
      return items.slice((Number(page) - 1) * 100, Number(page) * 100);
    }
    return answer;
  };
}

const fileCalls = (calls: string[]) => calls.filter((c) => c.startsWith(FILES));

interface Ask {
  readonly packageText?: string | null;
  readonly reliefAllowed?: boolean | undefined;
  readonly calls?: string[];
}

function outcome(w: World, ask: Ask = {}) {
  const { packageText = PACKAGE, calls = [] } = ask;
  const relief = 'reliefAllowed' in ask ? { reliefAllowed: ask.reliefAllowed } : { reliefAllowed: true };
  return call('signalOutcomeFrom', fakeApi(w, calls), { repo: REPO, nummer: 7, head: HEAD, packageText, ...relief });
}

const ACCEPTED = { redenen: [], notities: [NOTICE] };
const REFUSED = { redenen: [NOT_MEASURED], notities: [] };
const UNREADABLE = { redenen: [READ_ERROR], notities: [] };

describe('signal-answers/AC-17: signalOutcomeFrom, which PRs are docs-only', () => {
  test('signal-answers/AC-17: only docs/plans/a.md gives no reason and the one notice line', () => {
    expect(outcome(world())).toEqual(ACCEPTED);
  });

  test.each(['scripts/a.mjs', 'docs/operations/a.md', 'docs/a.png', 'README.md'])(
    'signal-answers/AC-17: a second file %s gives the reason of AC-16',
    (other) => {
      expect(outcome(world([file(PLAN), file(other)]))).toEqual(REFUSED);
    },
  );

  test.each([
    ['from src/a.ts to docs/a.md', 'docs/a.md', 'src/a.ts'],
    ['from docs/a.md to src/a.ts', 'src/a.ts', 'docs/a.md'],
  ])('signal-answers/AC-17: a rename %s is not docs-only', (_name, filename, previous) => {
    const renamed = file(filename, { status: 'renamed', previous_filename: previous });

    expect(outcome(world([renamed]))).toEqual(REFUSED);
  });

  test('signal-answers/AC-17: a rename between two documents is docs-only', () => {
    const renamed = file('docs/plans/b.md', { status: 'renamed', previous_filename: PLAN });

    expect(outcome(world([renamed]))).toEqual(ACCEPTED);
  });

  test('signal-answers/AC-17: an empty file list is not docs-only', () => {
    expect(outcome(world([]))).toEqual(REFUSED);
  });

  test('signal-answers/AC-17: the one other file on page 2 gives the reason', () => {
    const calls: string[] = [];

    expect(outcome(world([...documents(100), file('scripts/a.mjs')]), { calls })).toEqual(REFUSED);
    expect(fileCalls(calls)).toEqual([`${FILES}#1`, `${FILES}#2`]);
  });

  test('signal-answers/AC-17: documents over more than one page are accepted', () => {
    expect(outcome(world(documents(101)))).toEqual(ACCEPTED);
    expect(outcome(world(documents(999)))).toEqual(ACCEPTED);
  });

  test('signal-answers/AC-17: more than ten pages of files gives only the unreadable reason', () => {
    expect(outcome(world(documents(1000)))).toEqual(UNREADABLE);
  });

  test.each([
    ['a read error of the files', new Error('boom')],
    ['a file list that is no list', { message: 'nope' }],
    ['an item without filename', [file(PLAN), { status: 'modified' }]],
    ['an item with an empty filename', [file('')]],
    ['an old name that is no text', [{ filename: PLAN, status: 'renamed', previous_filename: 5 }]],
  ])('signal-answers/AC-17: %s gives only the unreadable reason', (_name, files) => {
    expect(outcome(world(files))).toEqual(UNREADABLE);
  });

  test('signal-answers/AC-17: an unreadable file list hides the other reasons', () => {
    expect(outcome(world(new Error('boom'), section(NOT_ANSWERED)))).toEqual(UNREADABLE);
  });
});

describe('signal-answers/AC-17: signalOutcomeFrom, when the files are read', () => {
  test('signal-answers/AC-17: with something to relieve the files are read once, next to the reads of AC-10', () => {
    const calls: string[] = [];

    expect(outcome(world(), { calls })).toEqual(ACCEPTED);
    expect(calls.toSorted()).toEqual(
      [
        `repos/${REPO}/branches/main`,
        `repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`,
        `repos/${REPO}/pulls/7`,
        `repos/${REPO}/pulls/7/reviews#1`,
        `${FILES}#1`,
      ].toSorted(),
    );
  });

  test.each([
    ['reliefAllowed false', { reliefAllowed: false }],
    ['reliefAllowed absent', { reliefAllowed: undefined }],
  ])('signal-answers/AC-17: %s gives the reason without reading the files', (_name, ask) => {
    const calls: string[] = [];

    expect(outcome(world(), { ...ask, calls })).toEqual(REFUSED);
    expect(fileCalls(calls)).toEqual([]);
  });

  test('signal-answers/AC-17: without the reliefAllowed key at all there is no relief', () => {
    const calls: string[] = [];

    const result = call('signalOutcomeFrom', fakeApi(world(), calls), {
      repo: REPO,
      nummer: 7,
      head: HEAD,
      packageText: PACKAGE,
    });

    expect(result).toEqual(REFUSED);
    expect(fileCalls(calls)).toEqual([]);
  });

  test.each([
    // CHANGED (signal-answers/AC-15, owner decision 22 December 2026): the retried line is measured here.
    { name: 'every line answered', packageText: withRetried('1 (r-x a k)'), body: MEASURED_NONE, expected: [] },
    { name: 'a measured count', packageText: withRetried('1 (r-x a k)'), body: BODY, expected: [UNANSWERED(RETRIED)] },
    {
      name: 'a detached HEAD',
      packageText: withRetried('unknown (detached HEAD)'),
      body: BODY,
      expected: [UNANSWERED(RETRIED)],
    },
    {
      name: 'a fenced answer',
      packageText: PACKAGE,
      body: section(CHANGED_NONE, '```', NOT_ANSWERED, '```'),
      expected: [UNANSWERED(RETRIED)],
    },
    { name: 'no package', packageText: null, body: BODY, expected: [] },
  ])(
    'signal-answers/AC-17: nothing to relieve ($name): the files are not read and there is no notice',
    ({ packageText, body, expected }) => {
      const calls: string[] = [];

      const result = outcome(world(new Error('must not be read'), body), { packageText, calls });

      expect(result).toEqual({ redenen: expected, notities: [] });
      expect(fileCalls(calls)).toEqual([]);
    },
  );

  test.each([
    ['a PR without a body key', { state: 'open' }],
    ['a body that is a number', { state: 'open', body: 5 }],
  ])('signal-answers/AC-17: %s gives only the unreadable reason of AC-10', (_name, pull) => {
    const w = world();
    w[`repos/${REPO}/pulls/7`] = pull;

    expect(outcome(w)).toEqual(UNREADABLE);
  });

  test('signal-answers/AC-17: a COMMENTED-only PR with a circumvention next to a not-measured label still refuses', () => {
    const body = section('tests changed: signal src/a.ts:1', NOT_ANSWERED);
    const w = world([file(PLAN)], body, [review('COMMENTED')]);

    expect(outcome(w)).toEqual({ redenen: [NEEDS_APPROVAL('tests changed src/a.ts:1')], notities: [] });
  });

  test('signal-answers/AC-17: another unanswered label still refuses a docs-only PR', () => {
    expect(outcome(world(), { packageText: THREE })).toEqual({ redenen: [UNANSWERED('tests deleted')], notities: [] });
  });

  test('signal-answers/AC-17: signalReasonsFrom returns the reasons without relief and reads no files', () => {
    const calls: string[] = [];

    const result = call('signalReasonsFrom', fakeApi(world(), calls), {
      repo: REPO,
      nummer: 7,
      head: HEAD,
      packageText: PACKAGE,
    });

    expect(result).toEqual([NOT_MEASURED]);
    expect(fileCalls(calls)).toEqual([]);
  });
});

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

interface Pr {
  readonly files?: readonly File[];
  readonly body?: string;
  readonly draft?: boolean;
  readonly reviews?: unknown[];
}

/** The endpoints of pr-merge-tijdelijk.test.ts plus the body, the reviews and `.kit/floor.json`. */
function landWorld({ files = [file(PLAN)], body = BODY, draft = false, reviews = [] }: Pr = {}): World {
  return {
    ...world(files, body, reviews),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: { content: b64(FLOOR) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
      body,
    },
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((name) => check(name, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

interface Land {
  readonly nu?: Date;
  readonly packageText?: string | null | undefined;
  readonly packages?: string[];
  readonly calls?: string[];
}

function verdict(w: World, land: Land = {}): { redenen: unknown; notities: unknown } {
  const { nu = BEFORE, packages = ['feat-x-abcdef1.md'], calls = [] } = land;
  const packageText = 'packageText' in land ? land.packageText : PACKAGE;
  const result = call('landVerdict', fakeApi(w, calls), {
    repo: REPO,
    nummer: 7,
    head: HEAD,
    nu,
    branch: 'feat-x',
    pakketten: packages,
    packageText,
  });
  return isRecord(result)
    ? { redenen: result['redenen'], notities: result['notities'] }
    : { redenen: undefined, notities: undefined };
}

const OWNER_DOC = 'docs/template/adr/x.md';
const SPEC = 'docs/template/specs/x.md';
const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const PROTECTED = `touches a protected path (${OWNER_DOC}): the owner lands it`;
const LIFTED = (reason: string) =>
  `TEMPORARY EXCEPTION until 2027-01-01 (owner decision of 2026-12-17) lifted: ${reason}`;

describe('signal-answers/AC-17: landVerdict', () => {
  test.each([
    ['before the temporary exception expires', BEFORE],
    ['after it', AFTER],
  ])('signal-answers/AC-17: docs/plans/a.md lands with the one notice line, %s', (_name, nu) => {
    expect(verdict(landWorld(), { nu })).toEqual({ redenen: [], notities: [NOTICE] });
  });

  test('signal-answers/AC-17: an owner-path document whose path is lifted gets the reason of AC-16', () => {
    const w = landWorld({ files: [file(OWNER_DOC)] });

    expect(verdict(w)).toEqual({ redenen: [NOT_MEASURED], notities: [] });
  });

  test('signal-answers/AC-17: a lifted spec status line gets the reason of AC-16', () => {
    const w = landWorld({ files: [file(SPEC, { changes: 2, patch: PATCH_STATUS })] });

    expect(verdict(w)).toEqual({ redenen: [NOT_MEASURED], notities: [] });
  });

  test('signal-answers/AC-17: after expiry the owner path refuses and nothing was lifted, so no second reason', () => {
    const w = landWorld({ files: [file(OWNER_DOC)] });

    expect(verdict(w, { nu: AFTER })).toEqual({ redenen: [PROTECTED], notities: [] });
  });

  test('signal-answers/AC-17: the notices of the temporary exception stay when every line is answered', () => {
    const w = landWorld({ files: [file(OWNER_DOC)], body: MEASURED_NONE });
    // CHANGED (signal-answers/AC-15, owner decision 22 December 2026): the retried line is measured here.
    const packageText = withRetried('1 (r-x a k)');

    expect(verdict(w, { packageText })).toEqual({ redenen: [], notities: [LIFTED(PROTECTED)] });
  });

  test('signal-answers/AC-17: a PR with code is refused with the reason of AC-16', () => {
    const w = landWorld({ files: [file(PLAN), file('src/web/x.tsx')] });

    expect(verdict(w)).toEqual({ redenen: [NOT_MEASURED], notities: [] });
  });

  test('signal-answers/AC-17: the reasons of landRedenen come first, and any reason clears the notices', () => {
    const w = landWorld({ draft: true, body: section(NOT_ANSWERED) });

    expect(verdict(w)).toEqual({ redenen: ['the PR is a draft', UNANSWERED('tests changed')], notities: [] });
  });

  test('signal-answers/AC-17: a refused docs-only PR prints no not-measured line', () => {
    const w = landWorld({ draft: true });

    expect(verdict(w)).toEqual({ redenen: ['the PR is a draft'], notities: [] });
  });

  test('signal-answers/AC-17: packageText undefined gives the unreadable reason of AC-10', () => {
    expect(verdict(landWorld(), { packageText: undefined })).toEqual({ redenen: [READ_ERROR], notities: [] });
  });

  test('signal-answers/AC-17: without a head package the head check refuses and Signals adds nothing', () => {
    const result = verdict(landWorld(), { packageText: null, packages: [] });

    expect(result).toEqual({
      redenen: ['no review package for the head abcdef1 on feat-x: review this head first (#1517)'],
      notities: [],
    });
  });

  test('signal-answers/AC-17: a COMMENTED-only docs PR with a circumvention next to not measured is refused', () => {
    const w = landWorld({
      body: section('tests changed: signal src/a.ts:1', NOT_ANSWERED),
      reviews: [review('COMMENTED')],
    });

    expect(verdict(w)).toEqual({ redenen: [NEEDS_APPROVAL('tests changed src/a.ts:1')], notities: [] });
  });

  test('signal-answers/AC-17: the files are read once more than without a not-measured label, and only then', () => {
    const answered: string[] = [];
    const unmeasured: string[] = [];

    // CHANGED (signal-answers/AC-15, owner decision 22 December 2026): the retried line is measured here.
    verdict(landWorld({ body: MEASURED_NONE }), { calls: answered, packageText: withRetried('1 (r-x a k)') });
    verdict(landWorld(), { calls: unmeasured });

    expect(fileCalls(unmeasured)).toHaveLength(fileCalls(answered).length + 1);
  });
});

describe.each(['Circumvention: none', 'Omzeiling: geen'])(
  'signal-answers/AC-16: "%s" without measurement counts as not measured',
  (word) => {
    const answered = `${RETRIED}: ${word}`;
    const body = section(CHANGED_NONE, answered);
    const code = [file(PLAN), file('src/web/x.tsx')];

    test.each([
      ['absent', {}],
      ['false', { docsOnly: false }],
    ])('signal-answers/AC-16: docsOnly %s gives the own reason', (_name, options) => {
      expect(reasons(body, options)).toEqual([NOT_MEASURED]);
    });

    test('signal-answers/AC-16: docsOnly true gives no reason, where false gives one', () => {
      expect({ code: reasons(body, { docsOnly: false }), docs: reasons(body, { docsOnly: true }) }).toEqual({
        code: [NOT_MEASURED],
        docs: [],
      });
    });

    test('signal-answers/AC-17: signalOutcomeFrom refuses a PR with a code file', () => {
      expect(outcome(world(code, body))).toEqual(REFUSED);
    });

    test('signal-answers/AC-17: signalOutcomeFrom lets only docs/plans/a.md through with the notice', () => {
      expect(outcome(world([file(PLAN)], body))).toEqual(ACCEPTED);
    });

    test('signal-answers/AC-17: landVerdict lands a docs-only PR with the notice', () => {
      expect(verdict(landWorld({ body }))).toEqual({ redenen: [], notities: [NOTICE] });
    });

    test('signal-answers/AC-17: landVerdict refuses a PR with code', () => {
      expect(verdict(landWorld({ files: code, body }))).toEqual({ redenen: [NOT_MEASURED], notities: [] });
    });

    test('signal-answers/AC-17: landVerdict refuses a lifted owner path', () => {
      const w = landWorld({ files: [file(OWNER_DOC)], body });

      expect(verdict(w)).toEqual({ redenen: [NOT_MEASURED], notities: [] });
    });

    test.each(['1 (r-x a k)', 'unknown (detached HEAD)'])(
      'signal-answers/AC-15: for the value %s the line stays answered, with no reason and no file read',
      (value) => {
        const calls: string[] = [];

        const result = outcome(world(new Error('must not be read'), body), { packageText: withRetried(value), calls });

        expect(result).toEqual({ redenen: [], notities: [] });
        expect(reasons(body, {}, withRetried(value))).toEqual([]);
        expect(fileCalls(calls)).toEqual([]);
      },
    );

    test('signal-answers/AC-15: inside a fence the word does not count, also with docsOnly', () => {
      const fenced = section(CHANGED_NONE, '```', answered, '```');

      expect(reasons(fenced, { docsOnly: true })).toEqual([UNANSWERED(RETRIED)]);
    });

    test('signal-answers/AC-16: with a signal place it stays a circumvention that needs the approval', () => {
      const circumvented = section(CHANGED_NONE, answered, `${RETRIED}: signal src/a.ts:12`);
      const needed = [NEEDS_APPROVAL(`${RETRIED} src/a.ts:12`)];

      expect(reasons(circumvented)).toEqual(needed);
      expect(reasons(circumvented, { docsOnly: true })).toEqual(needed);
      expect(reasons(circumvented, { reviews: [review('APPROVED')] })).toEqual([]);
    });
  },
);
