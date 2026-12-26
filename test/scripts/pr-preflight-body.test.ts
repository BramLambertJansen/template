import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';
import { git, nieuweMap, ROOT, schrijf } from './app-padtabel-fixture';

// Spec pr-body-preflight: `pnpm pr:preflight <route> <body-file>` in a real temporary repository (cwd), as template
// (with `onderhoud`) and as app. Every run gets an explicit environment: CI sets PR_BODY and GITHUB_EVENT_NAME itself.
const PREFLIGHT = path.join(ROOT, 'scripts/kit/pr-preflight.mjs');
const BUDGET = path.join(ROOT, 'scripts/kit/budget.mjs');
const FLOOR = readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8');
const BODY_FILE = '.pr-text/body.md';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function gatesText(app: boolean): string {
  const raw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => !['onderhoud', 'merge'].includes(key)));
  return JSON.stringify({
    ...rest,
    ...(app ? {} : { onderhoud: { repository: 'BramLambertJansen/template' } }),
    merge: 'niet-kritiek',
  });
}

type Files = Record<string, string>;
type Setup = { app?: boolean; basis?: Files; manifest?: Files };

const EMPTY_MANIFEST = { '.kit/starter.json': '{"files":[],"rootFiles":[],"trees":[]}' };

function commit(dir: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'commit');
}

/** A repo on branch `werk` with `origin/main` on the base commit. */
function repo({ app = false, basis = {}, manifest = EMPTY_MANIFEST }: Setup = {}): string {
  const dir = nieuweMap('pr-preflight-body-', dirs);
  git(dir, 'init', '-q', '-b', 'werk');
  schrijf(dir, { '.claude/gates.json': gatesText(app), '.kit/floor.json': FLOOR, ...manifest, ...basis });
  commit(dir);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function change(dir: string, files: Files): string {
  schrijf(dir, files);
  commit(dir);
  return dir;
}

function run(dir: string, args: string[], env: Files = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: dir,
    encoding: 'utf8',
    env: { ...GIT_ENV, PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: dir, CLAUDECODE: '', ...env },
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const preflight = (dir: string, args: string[], env: Files = {}) => run(dir, [PREFLIGHT, ...args], env);

/** Preflight on `route` with `body` as an untracked body file. */
function judge(dir: string, body: string, route = 'full') {
  schrijf(dir, { [BODY_FILE]: body });
  return preflight(dir, [route, BODY_FILE]);
}

const text = (lines: string[]) => lines.map((line) => `${line}\n`).join('');

/** Today's landing lines of this repository: preflight without a body file, minus the growth lines. */
function landing(dir: string, route = 'full'): string[] {
  const lines = preflight(dir, [route]).stdout.trimEnd().split('\n');
  expect(lines[0]).toMatch(/^lands: /);
  return lines.filter((line) => !line.startsWith('check:budget: '));
}

const ASK = 'name it in the PR body on a line that starts with Factory-growth: and gives the reason';
const DECLARED = 'the PR body declares it with a Factory-growth: line';

const TEN = { 'scripts/new.mjs': 'x'.repeat(10) };
const factoryGrows = (setup: Setup = {}) => change(repo(setup), TEN);
const grownLines = (mark: '' | 'notice: ', tail: string) => [
  `check:budget: ${mark}factory grows by 10 bytes, 1 files; ${tail}`,
  // As today: a line per file has no `notice: `, the other lines of the measurement have.
  'check:budget: scripts/new.mjs +10 bytes',
];

const agentFile = (model: string) => ({ '.claude/agents/quartz.md': `---\nmodel: ${model}\neffort: low\n---\n` });
const raisedAgent = () => change(repo({ basis: agentFile('sonnet') }), agentFile('opus'));
const raisedLines = (mark: '' | 'notice: ', tail: string) => [
  `check:budget: ${mark}an agent is raised; ${tail}`,
  `check:budget: ${mark}quartz: model sonnet -> opus`,
];

const SKILL_A = '.claude/skills/a/SKILL.md';
const SKILL_B = '.claude/skills/b/SKILL.md';
// Six words of frontmatter around the body.
const skill = (words: number) => `---\nname: x\ndescription: one\n---\n${'w '.repeat(words)}\n`;

/** `a` grows, `b` shrinks; both are in the manifest, so the factory does not grow. */
function growingSkill(): string {
  const manifest = { '.kit/starter.json': JSON.stringify({ files: [SKILL_A, SKILL_B], rootFiles: [], trees: [] }) };
  const dir = repo({ manifest, basis: { [SKILL_A]: skill(10), [SKILL_B]: skill(10) } });
  return change(dir, { [SKILL_A]: skill(30), [SKILL_B]: skill(5) });
}
const skillRowLines = (mark: '' | 'notice: ', tail: string) => [
  `check:budget: ${mark}a skill grows; ${tail}`,
  `check:budget: ${mark}skill a: 16 -> 36 words`,
];

const PLAIN = '## What and why\n\nRoute: lite: a small fix\n';
const DECLARATION = 'Factory-growth: the new script is needed';
const DECLARING = `${PLAIN}\n${DECLARATION}\n`;
const IN_COMMENT = `${PLAIN}\n<!--\n${DECLARATION}\n-->\n`;
const NO_BRIEF = 'check:brief: no brief under ## Spec, nothing to check';
const NOTE = 'pr-preflight: test and spec files are read from the last commit, not from the working tree';

/** A body on route full with a brief; `extra` stands above `## Spec`. */
const brief = (items: [string, string][], extra = '') =>
  [
    '## What and why',
    '',
    'Route: full: a new thing',
    extra,
    '',
    '## Spec',
    '',
    'Goal: show things.',
    '',
    'Done when:',
    ...items.map(([criterion, file]) => `- ${criterion} — \`${file}\``),
    '',
  ].join('\n');

const testFile = (...titles: string[]) =>
  ["import { test } from 'vitest';", ...titles.map((title) => `test('${title}', () => {});`), ''].join('\n');

const BAD_BRIEF: [string, string][] = [['shows x', 'test/missing.test.ts']];
const BAD_ERROR = 'check:brief: "shows x": test/missing.test.ts does not exist';
const GOOD_BRIEF: [string, string][] = [['shows x', 'test/x.test.ts']];
const GOOD_FILE = { 'test/x.test.ts': testFile('shows x') };
const ONE_PROVEN = 'check:brief: 1 done criteria, each with its test';

/** Exit 1: the landing lines and the refused growth on stdout, the brief line of a body without brief last. */
function expectRefusedGrowth(dir: string, body: string, growth: string[]) {
  const expected = text([...landing(dir), ...growth, NO_BRIEF]);
  expect(judge(dir, body)).toStrictEqual({ status: 1, stdout: expected, stderr: '' });
}

/** Exit 0: the landing lines, the declared growth as a notice and the brief line. */
function expectDeclaredGrowth(dir: string, growth: string[]) {
  const expected = text([...landing(dir), ...growth, NO_BRIEF]);
  expect(judge(dir, DECLARING)).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
}

describe('pr-body-preflight: undeclared growth', () => {
  test('pr-body-preflight/AC-1: a factory that grows without a Factory-growth line is refused', () => {
    expectRefusedGrowth(factoryGrows(), PLAIN, grownLines('', ASK));
  });

  test('pr-body-preflight/AC-2: a raised agent without a Factory-growth line is refused', () => {
    expectRefusedGrowth(raisedAgent(), PLAIN, raisedLines('', ASK));
  });

  test('pr-body-preflight/AC-3: a growing skill without a Factory-growth line is refused', () => {
    expectRefusedGrowth(growingSkill(), PLAIN, skillRowLines('', ASK));
  });
});

describe('pr-body-preflight: declared growth', () => {
  test('pr-body-preflight/AC-4: a valid line declares factory growth', () => {
    expectDeclaredGrowth(factoryGrows(), grownLines('notice: ', DECLARED));
  });

  test('pr-body-preflight/AC-4: a valid line declares a raised agent', () => {
    expectDeclaredGrowth(raisedAgent(), raisedLines('notice: ', DECLARED));
  });

  test('pr-body-preflight/AC-4: a valid line declares a growing skill', () => {
    expectDeclaredGrowth(growingSkill(), skillRowLines('notice: ', DECLARED));
  });

  test('pr-body-preflight/AC-4: a line inside an HTML comment does not count', () => {
    expectRefusedGrowth(factoryGrows(), IN_COMMENT, grownLines('', ASK));
  });
});

/** `check:budget` on a pull request with this body. */
const budgetOnPr = (dir: string, body: string) =>
  run(dir, [BUDGET], { GITHUB_EVENT_NAME: 'pull_request', PR_BODY: body });

/** The exit codes of preflight and of `check:budget` on a pull request with the same commit and body. */
function exitCodes(dir: string, body: string) {
  const own = judge(dir, body);
  // `judged`: preflight got as far as the landing lines, so its exit code is a verdict on the body.
  return { judged: own.stdout.startsWith('lands: '), preflight: own.status, budget: budgetOnPr(dir, body).status };
}

const RED = { judged: true, preflight: 1, budget: 1 };
const GREEN = { judged: true, preflight: 0, budget: 0 };

describe('pr-body-preflight: the exit code of check:budget', () => {
  test('pr-body-preflight/AC-5: factory growth without a line', () => {
    expect(exitCodes(factoryGrows(), PLAIN)).toStrictEqual(RED);
  });

  test('pr-body-preflight/AC-5: a raised agent without a line', () => {
    expect(exitCodes(raisedAgent(), PLAIN)).toStrictEqual(RED);
  });

  test('pr-body-preflight/AC-5: a growing skill without a line', () => {
    expect(exitCodes(growingSkill(), PLAIN)).toStrictEqual(RED);
  });

  test('pr-body-preflight/AC-5: factory growth with a line', () => {
    expect(exitCodes(factoryGrows(), DECLARING)).toStrictEqual(GREEN);
  });

  test('pr-body-preflight/AC-5: a raised agent with a line', () => {
    expect(exitCodes(raisedAgent(), DECLARING)).toStrictEqual(GREEN);
  });

  test('pr-body-preflight/AC-5: a growing skill with a line', () => {
    expect(exitCodes(growingSkill(), DECLARING)).toStrictEqual(GREEN);
  });

  test('pr-body-preflight/AC-5: a line inside an HTML comment', () => {
    expect(exitCodes(factoryGrows(), IN_COMMENT)).toStrictEqual(RED);
  });

  test('pr-body-preflight/AC-5: an app that grows without a line', () => {
    const dir = factoryGrows({ app: true });

    expect(exitCodes(dir, PLAIN)).toStrictEqual(GREEN);
    // Exit 0 of an app says nothing when the growth was not measured.
    expect(budgetOnPr(dir, PLAIN).stdout).toContain('factory grows by');
  });

  test('pr-body-preflight/AC-5: no growth', () => {
    expect(exitCodes(change(repo(), { 'docs/x.md': 'text\n' }), PLAIN)).toStrictEqual(GREEN);
  });
});

describe('pr-body-preflight: an app and unmeasured growth', () => {
  test('pr-body-preflight/AC-6: an app that grows gets a notice and exit 0', () => {
    const dir = factoryGrows({ app: true });
    const expected = text([...landing(dir), ...grownLines('notice: ', ASK), NO_BRIEF]);

    expect(judge(dir, PLAIN)).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
  });

  const NOT_MEASURED = 'pr-preflight: factory growth not measured: base: .kit/starter.json is missing';

  test('pr-body-preflight/AC-7: unmeasured growth with a good brief exits 0', () => {
    const dir = change(repo({ manifest: {} }), { ...TEN, ...GOOD_FILE });
    const expected = text([...landing(dir), ONE_PROVEN]);

    expect(judge(dir, brief(GOOD_BRIEF))).toStrictEqual({ status: 0, stdout: expected, stderr: text([NOT_MEASURED]) });
  });

  test('pr-body-preflight/AC-7: unmeasured growth with a bad brief exits 1', () => {
    const dir = factoryGrows({ manifest: {} });
    const expected = text(landing(dir));
    const stderr = text([NOT_MEASURED, BAD_ERROR, NOTE]);

    expect(judge(dir, brief(BAD_BRIEF))).toStrictEqual({ status: 1, stdout: expected, stderr });
  });
});

/** Exit 1: only the landing lines on stdout, the brief errors and the note on stderr. */
function expectRefusedBrief(dir: string, body: string, error: string) {
  const expected = text(landing(dir));
  expect(judge(dir, body)).toStrictEqual({ status: 1, stdout: expected, stderr: text([error, NOTE]) });
}

/** Exit 0: the landing lines and then the one line of the brief. */
function expectGoodBrief(dir: string, body: string, line: string) {
  const expected = text([...landing(dir), line]);
  expect(judge(dir, body)).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
}

const OTHER_TITLE: [string, string][] = [['shows y', 'test/x.test.ts']];
const NO_TITLE = 'check:brief: "shows y": no live test in test/x.test.ts has this title';

describe('pr-body-preflight: the brief', () => {
  test('pr-body-preflight/AC-8: the template refuses a missing test file', () => {
    expectRefusedBrief(change(repo(), GOOD_FILE), brief(BAD_BRIEF), BAD_ERROR);
  });

  test('pr-body-preflight/AC-8: an app refuses a missing test file', () => {
    expectRefusedBrief(change(repo({ app: true }), GOOD_FILE), brief(BAD_BRIEF), BAD_ERROR);
  });

  test('pr-body-preflight/AC-8: the template refuses a test without that title', () => {
    expectRefusedBrief(change(repo(), GOOD_FILE), brief(OTHER_TITLE), NO_TITLE);
  });

  test('pr-body-preflight/AC-8: an app refuses a test without that title', () => {
    expectRefusedBrief(change(repo({ app: true }), GOOD_FILE), brief(OTHER_TITLE), NO_TITLE);
  });

  test('pr-body-preflight/AC-8: two faulty lines give both errors and then the note', () => {
    const dir = change(repo(), GOOD_FILE);
    const body = brief([...BAD_BRIEF, ...OTHER_TITLE]);
    const stderr = text([BAD_ERROR, NO_TITLE, NOTE]);

    expect(judge(dir, body)).toStrictEqual({ status: 1, stdout: text(landing(dir)), stderr });
  });

  test('pr-body-preflight/AC-9: a test that exists only in the working tree does not exist', () => {
    const dir = change(repo(), { 'docs/x.md': 'text\n' });
    // Staged and not committed: neither the file on disk nor the index may count.
    schrijf(dir, GOOD_FILE);
    git(dir, 'add', 'test/x.test.ts');

    const missing = 'check:brief: "shows x": test/x.test.ts does not exist';
    expectRefusedBrief(dir, brief(GOOD_BRIEF), missing);
  });

  test('pr-body-preflight/AC-9: a committed test that is deleted in the working tree still counts', () => {
    const dir = change(repo(), GOOD_FILE);
    rmSync(path.join(dir, 'test/x.test.ts'));

    expectGoodBrief(dir, brief(GOOD_BRIEF), ONE_PROVEN);
  });

  const SPEC = 'docs/specs/thing.md';
  const SPEC_BODY = `## What and why\n\nRoute: full: a new thing\n\n## Spec\n\n\`${SPEC}\`\n`;

  test('pr-body-preflight/AC-10: a named spec that is not committed is refused', () => {
    const dir = change(repo(), { 'docs/x.md': 'text\n' });
    mkdirSync(path.join(dir, 'docs/specs'), { recursive: true });
    schrijf(dir, { [SPEC]: '# Thing\n' });
    const needsSpec =
      'check:brief: Route: full needs a brief ("Goal:", "Done when:") or an existing spec in backticks under ## Spec';

    expectRefusedBrief(dir, SPEC_BODY, needsSpec);
  });

  test('pr-body-preflight/AC-10: a committed spec exits 0', () => {
    const dir = change(repo(), { [SPEC]: '# Thing\n' });

    expectGoodBrief(dir, SPEC_BODY, `check:brief: no brief under ## Spec, a spec instead: ${SPEC}`);
  });

  test('pr-body-preflight/AC-11: a brief with every test committed exits 0 with the check:brief line last', () => {
    const dir = change(repo(), {
      'test/x.test.ts': testFile('shows x', 'shows y'),
      'test/z.test.ts': testFile('shows z'),
    });
    const items: [string, string][] = [
      ['shows x', 'test/x.test.ts'],
      ['shows y', 'test/x.test.ts'],
      ['shows z', 'test/z.test.ts'],
    ];

    expectGoodBrief(dir, brief(items), 'check:brief: 3 done criteria, each with its test');
  });
});

describe('pr-body-preflight: growth and brief together', () => {
  test('pr-body-preflight/AC-12: one run prints undeclared growth and a bad brief', () => {
    const dir = factoryGrows();
    const expected = text([...landing(dir), ...grownLines('', ASK)]);
    const stderr = text([BAD_ERROR, NOTE]);

    expect(judge(dir, brief(BAD_BRIEF))).toStrictEqual({ status: 1, stdout: expected, stderr });
  });

  test('pr-body-preflight/AC-12: route lite refuses undeclared growth and a bad brief', () => {
    const dir = factoryGrows();
    const expected = text([...landing(dir, 'lite'), ...grownLines('', ASK)]);
    const stderr = text([BAD_ERROR, NOTE]);

    expect(judge(dir, brief(BAD_BRIEF), 'lite')).toStrictEqual({ status: 1, stdout: expected, stderr });
  });

  test('pr-body-preflight/AC-12: route ultra refuses undeclared growth and a bad brief', () => {
    const dir = factoryGrows();
    const expected = text([...landing(dir, 'ultra'), ...grownLines('', ASK)]);
    const stderr = text([BAD_ERROR, NOTE]);

    expect(judge(dir, brief(BAD_BRIEF), 'ultra')).toStrictEqual({ status: 1, stdout: expected, stderr });
  });

  test('pr-body-preflight/AC-17: declared growth keeps its notice next to a bad brief', () => {
    const dir = factoryGrows();
    const expected = text([...landing(dir), ...grownLines('notice: ', DECLARED)]);
    const result = judge(dir, brief(BAD_BRIEF, DECLARATION));

    expect(result).toStrictEqual({ status: 1, stdout: expected, stderr: text([BAD_ERROR, NOTE]) });
  });

  test('pr-body-preflight/AC-17: growth in an app keeps its notice next to a bad brief', () => {
    const dir = factoryGrows({ app: true });
    const expected = text([...landing(dir), ...grownLines('notice: ', ASK)]);

    expect(judge(dir, brief(BAD_BRIEF))).toStrictEqual({
      status: 1,
      stdout: expected,
      stderr: text([BAD_ERROR, NOTE]),
    });
  });

  test('pr-body-preflight/AC-18: an empty body file is read as a body and refuses the growth', () => {
    const dir = factoryGrows();
    const expected = text([...landing(dir), ...grownLines('', ASK), 'check:brief: no PR body, nothing to check']);

    expect(judge(dir, '')).toStrictEqual({ status: 1, stdout: expected, stderr: '' });
  });

  test('pr-body-preflight/AC-19: an unknown agent model is printed and exits 0 with a good brief', () => {
    const dir = change(repo({ basis: agentFile('sonnet') }), { ...agentFile('zzz'), ...GOOD_FILE });
    const expected = text([...landing(dir), 'check:budget: quartz: unknown model "zzz"', ONE_PROVEN]);

    expect(judge(dir, brief(GOOD_BRIEF))).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
  });
});

describe('pr-body-preflight: an unreadable body file', () => {
  const unreadable = (file: string) => ({
    status: 1,
    stdout: '',
    stderr: `pr-preflight: ${file}: cannot be read\n`,
  });

  test('pr-body-preflight/AC-13: a missing body file', () => {
    expect(preflight(factoryGrows(), ['full', 'no-such-body.md'])).toStrictEqual(unreadable('no-such-body.md'));
  });

  test('pr-body-preflight/AC-13: a directory as body file', () => {
    expect(preflight(factoryGrows(), ['full', 'scripts'])).toStrictEqual(unreadable('scripts'));
  });

  test('pr-body-preflight/AC-13: without origin/main the body file is still the first fault', () => {
    const dir = factoryGrows();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    expect(preflight(dir, ['full', 'no-such-body.md'])).toStrictEqual(unreadable('no-such-body.md'));
  });
});

/** The repository of AC-12 without a body file, in an environment like CI with a bad brief in PR_BODY. */
function withoutBodyFile(args: string[]) {
  const dir = factoryGrows();
  schrijf(dir, { [BODY_FILE]: brief(BAD_BRIEF) });
  return preflight(dir, args, { GITHUB_EVENT_NAME: 'pull_request', PR_BODY: brief(BAD_BRIEF) });
}

const OWNER_LINES = ['lands: the owner (1 of 1 changed files)', 'owner path: scripts/new.mjs'];

describe('pr-body-preflight: without a body file or without something to judge', () => {
  test('pr-body-preflight/AC-14: with a route and no body file it only informs', () => {
    const expected = text([...OWNER_LINES, ...grownLines('notice: ', ASK)]);

    expect(withoutBodyFile(['full'])).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
  });

  test('pr-body-preflight/AC-14: without any argument it only informs', () => {
    const expected = text([...OWNER_LINES, 'on route ultra the owner lands it', ...grownLines('notice: ', ASK)]);

    expect(withoutBodyFile([])).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
  });

  test('pr-body-preflight/AC-15: with nothing to land a bad brief is not judged', () => {
    const nothing = 'lands: nothing to land (no committed changes against origin/main)';

    // `origin/main` on a second commit that grows the factory: there is growth to measure, and nothing to land.
    const dir = factoryGrows();
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    expect(judge(dir, brief(BAD_BRIEF))).toStrictEqual({ status: 0, stdout: text([nothing]), stderr: '' });
  });

  test('pr-body-preflight/AC-20: without origin/main a bad brief is not judged', () => {
    const dir = factoryGrows();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
    const cause = 'pr-preflight: refs/remotes/origin/main is missing: fetch it with git fetch origin main';

    expect(judge(dir, brief(BAD_BRIEF))).toStrictEqual({ status: 1, stdout: '', stderr: text([cause]) });
  });
});

/**
 * A growing factory and a good brief in a repository whose `onderhoud` names no repository, so nobody can tell whether
 * it is the template. Without `merge` the owner lands.
 */
function unsureTemplate(): string {
  const raw: unknown = JSON.parse(gatesText(true));
  if (typeof raw !== 'object' || raw === null) throw new Error('gates.json is not an object');
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'merge'));
  const dir = repo({ basis: { '.claude/gates.json': JSON.stringify({ ...rest, onderhoud: {} }) } });
  return change(dir, { ...TEN, ...GOOD_FILE });
}

const BY_MODE = 'lands: the owner (mode)';

describe('pr-body-preflight: a gates.json that leaves the template open', () => {
  /** The run on route `full`, with stderr as its lines. */
  function judged(body: string) {
    const { status, stdout, stderr } = judge(unsureTemplate(), body);
    return { status, stdout, stderr: stderr.trimEnd().split('\n') };
  }

  const GATES_LINE: unknown = expect.stringMatching(/^pr-preflight: \.claude\/gates\.json/);

  test('pr-body-preflight/AC-21: with a body file it is one line on gates.json and exit 1', () => {
    const stdout = text([BY_MODE, ONE_PROVEN]);

    expect(judged(brief(GOOD_BRIEF))).toStrictEqual({ status: 1, stdout, stderr: [GATES_LINE] });
  });

  test('pr-body-preflight/AC-21: a bad brief is still judged after the line on gates.json', () => {
    const stderr = [GATES_LINE, BAD_ERROR, NOTE];

    expect(judged(brief(BAD_BRIEF))).toStrictEqual({ status: 1, stdout: text([BY_MODE]), stderr });
  });

  test('pr-body-preflight/AC-21: without a body file it exits 0 as today', () => {
    const expected = text([BY_MODE, ...grownLines('notice: ', ASK)]);

    expect(preflight(unsureTemplate(), ['full'])).toStrictEqual({ status: 0, stdout: expected, stderr: '' });
  });
});

describe('pr-body-preflight: the skill deliver', () => {
  const PUSHED =
    '- After both succeeded: the PR template (`.github/pull_request_template.md`), the lesson search, ' +
    '`pnpm meting --trend` and `pnpm leespad`.';
  const BODY_FIRST =
    '- The title and body files, complete except what only exists after CI. Next response: ' +
    '`pnpm pr:preflight <route> <body-file>`, its output in the body. Then the PR:';
  const STEP_3 =
    '3. **Preflight.** `pnpm pr:preflight <route> <body-file>` says who lands by path and refuses missing text ' +
    "(`pnpm check:brief <body-file>` included). Full with added or changed behavior is the owner's, also when it names " +
    'the main session.';

  test('pr-body-preflight/AC-16: pull-request.md runs preflight on the body file before the PR is opened', () => {
    const skillText = readFileSync(path.join(ROOT, '.claude/skills/deliver/pull-request.md'), 'utf8');
    const lines = skillText.split('\n');
    const start = lines.indexOf('## Together in one response');
    const end = lines.findIndex((line, at) => at > start && line.startsWith('## '));
    const section = lines.slice(start, end);
    const first = (part: string) => section.join('\n').indexOf(part);

    expect(lines).toEqual(expect.arrayContaining([PUSHED, BODY_FIRST, STEP_3]));
    expect(section.indexOf(BODY_FIRST)).toBe(section.indexOf(PUSHED) + 1);
    expect(first('The title and body files')).toBeGreaterThan(-1);
    expect(first('pnpm pr:preflight')).toBeGreaterThan(first('The title and body files'));
    expect(first('pnpm pr:create')).toBeGreaterThan(first('pnpm pr:preflight'));
    // What follows each occurrence: a second call on the same line counts too.
    const after = section.join('\n').split('pnpm pr:preflight').slice(1);
    expect(after.filter((rest) => !rest.startsWith(' <route> <body-file>'))).toStrictEqual([]);
  });
});
