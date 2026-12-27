// Spec kit-update-text, "The ruleset": what the owner does to the ruleset on GitHub, before and after landing. Each case
// is a real update of an app, and what is read is the text that `--apply` stores; so no signature of prText() is assumed.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const RULESET = '.github/ruleset.json';
const RUN = { timeout: 60_000 };
const dirs: string[] = [];

afterAll(() => {
  fx.removeApps();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A ruleset that the script takes, in the layout of the kit: one line per required check. */
function ruleset(checks: readonly string[], strict = false): string {
  const rows = checks.map((name) => `          { "context": ${JSON.stringify(name)}, "integration_id": 15368 }`);
  return `{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": { "require_code_owner_review": false } },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": ${String(strict)},
        "required_status_checks": [
${rows.join(',\n')}
        ]
      }
    }
  ]
}
`;
}

interface Scene {
  /** The ruleset of the old and of the new release. */
  old: string;
  next: string;
  /** The checks that the app has of its own, behind those of the old release. */
  own?: readonly string[];
  /** The ruleset that a commit on a branch of the app holds, on top of `origin/main`. */
  ahead?: string;
}

interface Update {
  /** `pr.md` of the update. */
  pr: string;
  /** The ruleset of the app before it, and in the commit of the update. */
  main: string;
  branch: string;
}

/** The app's file: that of the old release with its own rows behind the last one. */
const appRuleset = (old: string, own: readonly string[]): string => {
  const rows = own.map((name) => `,\n          { "context": ${JSON.stringify(name)}, "integration_id": 15368 }`);
  return old.replace('\n        ]\n', `${rows.join('')}\n        ]\n`);
};

function updated({ old, next, own = [], ahead }: Scene): Update {
  const born = ku.published(kp.OLD, ku.files({ [RULESET]: kp.shared(old) }));
  const release = ku.published(
    kp.NEW,
    ku.files({ [RULESET]: kp.shared(next), 'docs/kit-note.md': kp.kit('note of the kit, second\n') }),
  );
  const at = fa.built({ born, next: [release], own: { [RULESET]: appRuleset(old, own) } });
  if (ahead !== undefined) {
    fx.git(at, fa.rootOf(at), ['switch', '-q', '-c', 'ahead']);
    fa.commitFile(at, RULESET, ahead);
  }
  const ran = fa.apply(at);
  expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
  const text = `refs/kit-update-text/${kp.NEW}`;
  const stored = fx.git(at, fa.rootOf(at), ['for-each-ref', '--format=%(refname)', 'refs/kit-update-text']);
  expect(stored.trim(), 'the text for the PR is stored').toBe(text);
  return {
    pr: fx.git(at, fa.rootOf(at), ['cat-file', 'blob', `${text}:pr.md`]),
    main: fa.blobOn(at, RULESET, 'HEAD').toString('utf8'),
    branch: fa.blobOn(at, RULESET).toString('utf8'),
  };
}

const BEFORE = '### Before landing (owner)';
const AFTER = '### After landing (owner)';

/** The lines under a heading up to the next one outside a fence; null without the heading. */
function section(pr: string, heading: string): string[] | null {
  const lines = pr.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  let fence: string | null = null;
  const end = rest.findIndex((line) => {
    if (fence === null && /^`{3,}$/.test(line)) fence = line;
    else if (line === fence) fence = null;
    else if (fence === null) return line.startsWith('### ') || line === '';
    return false;
  });
  return end === -1 ? rest : rest.slice(0, end);
}

const block = (...lines: string[]): string[] => ['```', ...lines, '```'];
const SCRIPT = 'node scripts/github-ruleset.mjs <owner>/<repo>';

const LOOK = (...checks: string[]): string[] => [
  'New in this release and not required yet, so GitHub does not stop you. Look yourself that each is green:',
  ...block(...checks),
  'Is one not on this PR at all: that is only right for a check that runs from `main` (a workflow on `pull_request_target`). Then look at it on the next PR.',
];

/** The number of checks in the line may stand between backticks, and one check may be said in the singular. */
const GONE =
  /^`?(\d+)`? checks? (?:is|are) no longer required by this release\. One that no longer runs keeps this PR waiting for ever\. Do this when every other check is green, in a terminal of your own, in a checkout of this branch:$/;
const THEN = 'Then land this PR at once and do the step after landing. Land nothing else in between.';
const without = (...names: string[]): string => `${SCRIPT} --without ${names.map((name) => `'${name}'`).join(' ')}`;

/** The lines with the count of the line on the checks that go taken out. */
const counted = (lines: string[] | null): string[] | null =>
  lines?.map((line) => line.replace(GONE, '<$1 go>')) ?? null;
const GO = (...names: string[]): string[] => [`<${String(names.length)} go>`, ...block(without(...names)), THEN];

const AFTER_START = ['In a terminal of your own, in a checkout of `main` after `git pull`:', ...block(SCRIPT)];
const EQUAL = 'It makes the ruleset on GitHub equal to `.github/ruleset.json`.';
const AFTER_NEW = (...checks: string[]): string[] => [
  ...AFTER_START,
  `${EQUAL} New required checks:`,
  ...block(...checks),
  'An open PR waits for them until `main` is merged into it.',
];

/** The step after landing without a list of new checks. */
function expectAfterWithoutList(pr: string): void {
  const lines = section(pr, AFTER) ?? [];
  expect(lines.slice(0, 4)).toStrictEqual(AFTER_START);
  expect(lines[4]?.startsWith(EQUAL)).toBe(true);
  expect(lines.filter((line) => line === '```')).toHaveLength(2);
  expect(lines.join('\n')).not.toContain('New required checks');
  expect(lines.join('\n')).not.toContain('An open PR waits');
}

const OLD_CHECKS = ['lint', 'gone', 'check:kit'];
/** `gone` is renamed to `come`, beside an own check of the app. */
const RENAMED: Scene = {
  old: ruleset(OLD_CHECKS),
  next: ruleset(['lint', 'come', 'check:kit']),
  own: ['own-e2e'],
};
const renamed = fa.once(() => updated(RENAMED));

describe('the steps for a required check', () => {
  test('kit-update-text/AC-15: one that is added is looked at before landing and required after it', RUN, () => {
    const { pr } = updated({ old: ruleset(OLD_CHECKS), next: ruleset([...OLD_CHECKS, 'come']) });

    expect(section(pr, BEFORE)).toStrictEqual(LOOK('come'));
    expect(section(pr, AFTER)).toStrictEqual(AFTER_NEW('come'));
  });

  test(
    'kit-update-text/AC-15: one that goes is taken out before landing, and the file is written after it',
    RUN,
    () => {
      const { pr } = updated({ old: ruleset(OLD_CHECKS), next: ruleset(['lint', 'check:kit']) });

      expect(counted(section(pr, BEFORE))).toStrictEqual(GO('gone'));
      expectAfterWithoutList(pr);
    },
  );

  test('kit-update-text/AC-15: a renamed one gives all of these, the look first', RUN, () => {
    const { pr } = renamed();

    expect(counted(section(pr, BEFORE))).toStrictEqual([...LOOK('come'), ...GO('gone')]);
    expect(section(pr, AFTER)).toStrictEqual(AFTER_NEW('come'));
    expect(pr.indexOf(BEFORE)).toBeLessThan(pr.indexOf(AFTER));
    expect(pr.indexOf(AFTER)).toBeLessThan(pr.indexOf('Everything that changed in the kit'));
  });

  test('kit-update-text/AC-16: a branch of the app that dropped it already still has it taken out', RUN, () => {
    const dropped = ruleset(['lint', 'check:kit']);
    const { pr, main } = updated({ old: ruleset(OLD_CHECKS), next: dropped, ahead: dropped });

    // What the owner's ruleset on GitHub demands is that of `origin/main`, not of the branch.
    expect(contexts(main)).not.toContain('gone');
    expect(counted(section(pr, BEFORE))).toStrictEqual(GO('gone'));
  });

  test(
    'kit-update-text/AC-15: a name from elsewhere stands quiet, and one that goes is then left to GitHub',
    RUN,
    () => {
      const { pr } = updated({
        old: ruleset(['lint', 'GH-12 e2e', 'check:kit']),
        next: ruleset(['lint', 'ask @team #12', 'check:kit']),
      });

      const come = 'ask @ team # 12';
      expect(counted(section(pr, BEFORE))).toStrictEqual([
        ...LOOK(come),
        '<1 go>',
        BY_HAND,
        ...block('GH- 12 e2e'),
        THEN,
      ]);
      expect(section(pr, AFTER)).toStrictEqual(AFTER_NEW(come));
      expect(pr).not.toContain('GH-12');
      expect(pr).not.toContain('@team');
      expect(pr).not.toContain('--without');
    },
  );

  test('kit-update-text/AC-15: two that go are counted and stand in one command', RUN, () => {
    const { pr } = updated({ old: ruleset([...OLD_CHECKS, 'old: e2e_1.2/3-a']), next: ruleset(['lint', 'check:kit']) });

    expect(counted(section(pr, BEFORE))).toStrictEqual(GO('gone', 'old: e2e_1.2/3-a'));
  });
});

describe('what is not named, and what only the step after landing covers', () => {
  test('kit-update-text/AC-16: an own check beside them is in neither step', RUN, () => {
    const { pr } = renamed();
    const steps = [...(section(pr, BEFORE) ?? []), ...(section(pr, AFTER) ?? [])].join('\n');

    expect(steps).toContain('come');
    expect(steps).not.toContain('own-e2e');
  });

  test('kit-update-text/AC-16: an own check that becomes that of the kit is in neither step', RUN, () => {
    const { pr } = updated({
      old: ruleset(OLD_CHECKS),
      next: ruleset([...OLD_CHECKS, 'adopted-e2e', 'come']),
      own: ['adopted-e2e'],
    });

    expect(section(pr, BEFORE)).toStrictEqual(LOOK('come'));
    expect(section(pr, AFTER)).toStrictEqual(AFTER_NEW('come'));
  });

  test('kit-update-text/AC-16: another change gives only the step after landing, without a list', RUN, () => {
    const { pr } = updated({ old: ruleset(OLD_CHECKS), next: ruleset(OLD_CHECKS, true) });

    expect(section(pr, BEFORE)).toBeNull();
    expectAfterWithoutList(pr);
  });

  const reordered = ruleset(['check:kit', 'gone', 'lint']);
  const laidOut = ruleset(OLD_CHECKS)
    .replace('{ "type": "deletion" },', '{\n      "type": "deletion"\n    },')
    .replace('"name": "main",\n  "target": "branch",', '"target": "branch",\n  "name": "main",');

  test.each([
    { what: 'order', next: reordered },
    { what: 'layout', next: laidOut },
  ])('kit-update-text/AC-16: only another $what gives no step, and another change does', RUN, ({ next }) => {
    expect(next).not.toBe(ruleset(OLD_CHECKS));
    const changed = updated({ old: ruleset(OLD_CHECKS), next: ruleset(OLD_CHECKS, true) });
    expect(section(changed.pr, AFTER)).not.toBeNull();

    const { pr } = updated({ old: ruleset(OLD_CHECKS), next });

    expect(section(pr, BEFORE)).toBeNull();
    expect(section(pr, AFTER)).toBeNull();
  });
});

const FITS = /^[A-Za-z0-9][A-Za-z0-9 :._/-]*$/;
const BY_HAND = 'Take these out in GitHub yourself: Settings, Rules, Rulesets, main:';

/** What stands in the first fence behind the line on taking a check out in GitHub. */
function byHand(lines: readonly string[]): string {
  const rest = lines.slice(lines.indexOf(BY_HAND) + 1);
  return rest.slice(1, rest.indexOf(rest[0] ?? '', 1)).join('\n');
}

const namedIn = z.object({
  rules: z.array(
    z.object({
      type: z.string(),
      parameters: z
        .looseObject({ required_status_checks: z.array(z.object({ context: z.string() })).optional() })
        .optional(),
    }),
  ),
});

const contexts = (text: string): string[] =>
  namedIn
    .parse(JSON.parse(text))
    .rules.flatMap((rule) => rule.parameters?.required_status_checks ?? [])
    .map((check) => check.context);

describe('a name that fits the command, and one that does not', () => {
  test('kit-update-text/AC-20: every required check of the starter fits, and stands in the command', RUN, () => {
    if (!inTemplate(ROOT)) return;
    const names = contexts(readFileSync(path.join(ROOT, 'starter/github/ruleset.json'), 'utf8'));
    expect(names.filter((name) => !FITS.test(name))).toStrictEqual([]);
    const gone = names.filter((name) => name !== 'check:kit');
    expect(gone.length).toBeGreaterThan(5);

    const { pr } = updated({ old: ruleset(names), next: ruleset(['check:kit']) });

    expect(section(pr, BEFORE)).toContain(without(...gone));
    expect(pr).not.toContain(BY_HAND);
  });

  /** How it is called, the name, and how it stands in the block for GitHub. */
  const odd: [string, string, string][] = [
    ['with ( in front', '(slow) e2e', '(slow) e2e'],
    ['with a bracket inside', 'codeql (actions)', 'codeql (actions)'],
    ["with ' in front", "'quoted", "'quoted"],
    ['with a newline in front', '\nlead', '\\u{a}lead'],
    ['with - in front', '-flag', '-flag'],
    ['with a form that quiet() changes', 'GH-12 e2e', 'GH- 12 e2e'],
  ];

  test.each(odd)('kit-update-text/AC-20: a check %s that goes alone is left to GitHub', RUN, (_how, name, becomes) => {
    const { pr } = updated({ old: ruleset(['lint', name, 'check:kit']), next: ruleset(['lint', 'check:kit']) });
    const lines = section(pr, BEFORE) ?? [];

    expect(counted(lines)).toStrictEqual(['<1 go>', BY_HAND, ...block(becomes), THEN]);
    expect(pr).not.toContain('--without');
  });

  test.each(odd)(
    'kit-update-text/AC-20: a check %s beside an ordinary one stays out of the command',
    RUN,
    (_how, name, becomes) => {
      const old = ruleset(['lint', name, 'plain', 'check:kit']);
      const { pr } = updated({ old, next: ruleset(['lint', 'check:kit']) });
      const lines = section(pr, BEFORE) ?? [];

      const wanted = ['<2 go>', ...block(without('plain')), BY_HAND, ...block(becomes), THEN];
      expect(counted(lines)).toStrictEqual(wanted);
    },
  );
});

describe('a name that reads as another one', () => {
  test('kit-update-text/AC-20: lint with an invisible character stands written out, not as lint', RUN, () => {
    const old = ruleset(['lint', 'lint\u200B', 'check:kit']);
    const { pr } = updated({ old, next: ruleset(['lint', 'check:kit']) });

    const wanted = ['<1 go>', BY_HAND, ...block('lint\\u{200b}'), THEN];
    expect(counted(section(pr, BEFORE))).toStrictEqual(wanted);
    expect(pr).not.toContain('--without');
  });
});

const unfinished = `✗ kit:update: the update code of ${kp.NEW} could not finish. A branch kit-update/${kp.NEW} that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.\n`;

describe('a ruleset on origin/main that is no whole ruleset', () => {
  test.each<[string, string | null]>([
    ['{}', '{}\n'],
    ['broken JSON', '{ "name": "main", \n'],
    ['not there', null],
  ])('kit-update-text/AC-16: with a file that is %s, R16 and neither name', RUN, (_what, file) => {
    const born = ku.published(kp.OLD, ku.files({ [RULESET]: kp.shared(ruleset(OLD_CHECKS)) }));
    const release = ku.published(kp.NEW, ku.files({ [RULESET]: kp.shared(ruleset(['lint', 'check:kit'])) }));
    const at = fa.built({ born, next: [release] });
    const root = fa.rootOf(at);
    // origin/main gets the file of this case; a commit on top of it puts the whole one back.
    if (file === null) {
      fx.git(at, root, ['rm', '-q', RULESET]);
      fx.git(at, root, ['commit', '-q', '-m', 'own']);
    } else fa.commitFile(at, RULESET, file);
    fx.git(at, root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    fa.commitFile(at, RULESET, ruleset(OLD_CHECKS));
    const refs = () => fx.git(at, root, ['for-each-ref', '--format=%(refname) %(objectname)']);
    const before = refs();

    const ran = fa.apply(at);

    expect(ran).toStrictEqual({ status: 1, stdout: '', stderr: unfinished });
    expect(refs()).toBe(before);
  });
});

describe('the count of the checks that go', () => {
  test('kit-update-text/AC-20: two names in the command and one by hand are three checks', RUN, () => {
    const old = ruleset(['lint', 'first', '-flag', 'second', 'check:kit']);
    const { pr } = updated({ old, next: ruleset(['lint', 'check:kit']) });

    const wanted = ['<3 go>', ...block(without('first', 'second')), BY_HAND, ...block('-flag'), THEN];
    expect(counted(section(pr, BEFORE))).toStrictEqual(wanted);
  });
});

/** A `gh` that holds one live ruleset `main` and takes what is written to it. */
function fakeGh(dir: string, live: string): void {
  writeFileSync(path.join(dir, 'live.json'), live);
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(
    path.join(dir, 'bin/gh'),
    `#!${process.execPath}
const fs = require('node:fs');
const live = ${JSON.stringify(path.join(dir, 'live.json'))};
const args = process.argv.slice(2);
if (args.includes('--input')) fs.writeFileSync(live, fs.readFileSync(0));
else if (args.includes('repos/acme/app/rulesets')) process.stdout.write('12\\n');
else if (args.includes('repos/acme/app/rulesets/12')) process.stdout.write(fs.readFileSync(live));
else process.exit(1);
`,
  );
  chmodSync(path.join(dir, 'bin/gh'), 0o755);
}

/** The script of the starter in a checkout with this ruleset file; returns the checks of the live ruleset after it. */
function ran(dir: string, file: string, args: readonly string[]): string[] {
  writeFileSync(path.join(dir, RULESET), file);
  const result = spawnSync(process.execPath, [path.join(dir, 'scripts/github-ruleset.mjs'), 'acme/app', ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: RUN.timeout,
    env: { PATH: path.join(dir, 'bin'), HOME: dir },
  });
  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
  return contexts(readFileSync(path.join(dir, 'live.json'), 'utf8')).sort();
}

describe('the two steps, run', () => {
  test('kit-update-text/AC-22: first only what both have stays, then the live ruleset is the new file', RUN, () => {
    const { pr, main, branch } = renamed();
    const command = section(pr, BEFORE)?.find((line) => line.startsWith(`${SCRIPT} --without `)) ?? '';
    const names = [...command.matchAll(/'([^']*)'/g)].map(([, name = '']) => name);
    expect(names).toStrictEqual(['gone']);
    const dir = mkdtempSync(path.join(tmpdir(), 'ruleset-steps-'));
    dirs.push(dir);
    cpSync(path.join(ROOT, 'starter/scripts'), path.join(dir, 'scripts'), { recursive: true });
    mkdirSync(path.join(dir, '.github'));
    fakeGh(dir, main);

    const between = ran(dir, branch, ['--without', ...names]);
    const after = ran(dir, branch, []);

    expect(between).toStrictEqual(
      contexts(main)
        .filter((name) => contexts(branch).includes(name))
        .sort(),
    );
    expect(between).toStrictEqual(['check:kit', 'lint', 'own-e2e']);
    expect(after).toStrictEqual(contexts(branch).sort());
    expect(after).toStrictEqual(['check:kit', 'come', 'lint', 'own-e2e']);
  });
});

/** Names that `quiet()` changes: in a command they would name another check, or act on GitHub. */
const CHANGED_BY_QUIET: [string, string, string][] = [
  ['GH-1', 'GH-1', 'GH- 1'],
  ['one with @', 'e2e @chrome', 'e2e @ chrome'],
];

describe('a name that quiet() would change', () => {
  test.each(CHANGED_BY_QUIET)(
    'kit-update-text/AC-20: %s stays out of the command and stands in the block below it',
    RUN,
    (_what, name, becomes) => {
      const old = ruleset(['lint', name, 'plain', 'check:kit']);
      const { pr } = updated({ old, next: ruleset(['lint', 'check:kit']) });
      const lines = section(pr, BEFORE) ?? [];
      const command = lines.indexOf(without('plain'));

      expect(command).toBeGreaterThan(-1);
      expect(lines.indexOf(BY_HAND)).toBeGreaterThan(command);
      expect(byHand(lines)).toBe(becomes);
      expect(pr).not.toContain(name);
    },
  );
});
