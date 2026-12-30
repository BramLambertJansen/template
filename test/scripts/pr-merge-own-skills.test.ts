import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { judgeMerge, hardReasons, mergeVerdict, conditions } from '../../scripts/kit/pr-merge.mjs';

// Spec land-own-skills AC-3 to AC-15: `mergeVerdict` with a fake GitHub API per endpoint, as in
// pr-merge-verdict.test.ts. Trees and blobs are built from two sets of files and carry their real git sha.
const ROOT = path.join(import.meta.dirname, '../..');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const MAIN = 'b'.repeat(40);
const BASE = 'c'.repeat(40);
const HEAD_TREE = 'd'.repeat(40);
const BASE_TREE = 'e'.repeat(40);
const PULL = `repos/${REPO}/pulls/7`;
const REQUIRED = ['gate:fast', 'check-core'];

const repoJson = (file: string): Record<string, unknown> =>
  unsafeCast(JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')), 'a JSON object of this repository');
const FLOOR = repoJson('.kit/floor.json');
const REAL_GATES = repoJson('.claude/gates.json');

const DEBUG = '.claude/skills/debug/SKILL.md';
const TDD = '.claude/skills/tdd/SKILL.md';
const DELIVER = '.claude/skills/deliver/SKILL.md';
const SECURITY = '.claude/skills/security-review/SKILL.md';
const INTAKE = '.claude/skills/intake/SKILL.md';
const EXTRA = '.claude/skills/debug/extra.md';
const AGENT = '.claude/agents/reviewer.md';
const GATES = '.claude/gates.json';
const TASKS = 'plugins/evals/debug/tasks.md';
const RAIL_TEST = 'test/rails/debug-skill.test.ts';
const DOCUMENT = 'docs/plans/a.md';
const FRAGMENT = 'docs/template-changelog.d/land-debug.md';
const SECOND = 'docs/template-changelog.d/second.md';
const OLD_FRAGMENT = 'docs/template-changelog.d/older.md';
const README = 'docs/template-changelog.d/README.md';
const LIST = [DEBUG, TDD];

interface File {
  bytes: Buffer;
  mode: string;
  type: string;
}
type Files = Record<string, File>;
/** `null` takes the file away on the head. */
type Changes = Record<string, File | null>;

const file = (content: string | Buffer, mode = '100644', type = 'blob'): File => ({
  bytes: typeof content === 'string' ? Buffer.from(content, 'utf8') : content,
  mode,
  type,
});

const BODY = '# Skill\n\nDo the work.\n';
/** A SKILL.md with these frontmatter lines and this body. */
const skill = (front: string[], body = BODY) => `---\n${front.join('\n')}\n---\n\n${body}`;
const front = (name: string, description: string) => [`name: ${name}`, `description: ${description}`];
const debugText = (description = 'Find the cause.', body = BODY) => skill(front('debug', description), body);
const tddText = (description = 'Test first.', body = BODY) => skill(front('tdd', description), body);

const BASE_FILES: Files = {
  [DEBUG]: file(debugText()),
  [TDD]: file(tddText()),
  [DELIVER]: file(skill(front('deliver', 'Ship it.'))),
  [SECURITY]: file(skill(front('security-review', 'Review it.'))),
  [INTAKE]: file(skill(front('intake', 'Take it in.'))),
  [AGENT]: file('# Reviewer\n'),
  [GATES]: file('{}\n'),
  [TASKS]: file('## 1. A task\n'),
  [RAIL_TEST]: file('// a test\n'),
  [DOCUMENT]: file('# A plan\n'),
  [OLD_FRAGMENT]: file('- Older.\n'),
  [README]: file('# Fragments\n'),
};

const NEW_DEBUG = file(debugText('Find the cause before a fix.', `${BODY}Prove it.\n`));
const NEW_TDD = file(tddText('Write the test first.', `${BODY}See it fail.\n`));
/** The PR of AC-3: one listed skill and one new fragment. */
const OWN_PR: Changes = { [DEBUG]: NEW_DEBUG, [FRAGMENT]: file('- Sharper debug skill.\n') };

const gitSha = (bytes: Buffer) =>
  createHash('sha1')
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest('hex');

interface TreeEntry {
  path: string;
  mode?: string;
  type?: string;
  sha?: string;
}

/** A recursive tree: every file, and every folder with a sha that changes with what is in it. */
function treeOf(files: Files): TreeEntry[] {
  const leaves = Object.entries(files).map(([name, f]) => ({
    path: name,
    mode: f.mode,
    type: f.type,
    sha: gitSha(f.bytes),
  }));
  const folders = new Set(
    Object.keys(files).flatMap((name) => {
      const parts = name.split('/').slice(0, -1);
      return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    }),
  );
  const trees = [...folders].map((folder) => {
    const inside = leaves.filter((leaf) => leaf.path.startsWith(`${folder}/`));
    const sha = createHash('sha1').update(JSON.stringify(inside)).digest('hex');
    return { path: folder, mode: '040000', type: 'tree', sha };
  });
  return [...trees, ...leaves].toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

function headFiles(changes: Changes): Files {
  const merged = Object.entries({ ...BASE_FILES, ...changes });
  return Object.fromEntries(merged.flatMap(([name, f]) => (f === null ? [] : [[name, f]])));
}

/** `pulls/<nr>/files` as GitHub gives it for these changes, sorted by path. */
function fileList(changes: Changes) {
  return Object.keys(changes)
    .toSorted()
    .map((filename) => {
      if (changes[filename] === null) return { filename, status: 'removed' };
      return { filename, status: filename in BASE_FILES ? 'modified' : 'added' };
    });
}

const blob64 = (bytes: Buffer) => bytes.toString('base64').replaceAll(/.{60}/g, '$&\n');
const json64 = (value: unknown) => ({ content: Buffer.from(JSON.stringify(value)).toString('base64') });

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const packageWith = (minimum: string) =>
  `## Route\n\nChosen: full: fixture\nminimum route: ${minimum}\n\n## Signals\n\n- tests changed: 0\n`;
const PACKAGE = packageWith('full');
const approved = (text = PACKAGE) => ({ verdict: 'approved' as const, package: sha256(text) });

const ROUTE = 'Route: full: the text of a skill';
const TRIALS = 'Trials: debug 2: all passed';
const prBody = (...lines: string[]) => [ROUTE, ...lines].join('\n\n') + '\n';

type World = Record<string, unknown>;

interface Scenario {
  changes?: Changes;
  list?: unknown;
  gates?: Record<string, unknown>;
  body?: string | null;
  /** What GitHub says the PR changes, when it is not what the trees hold. */
  files?: unknown[];
  comments?: unknown[];
  checks?: string;
  target?: Record<string, unknown>;
  edit?: (world: World) => void;
}

const check = (name: string, sha: string, conclusion = 'success') => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  app: { id: 15368 },
});

// The mode and `maintenance` are set here: an app has no `maintenance`, so there the real file has none.
const TEMPLATE_GATES = { ...REAL_GATES, merge: 'niet-kritiek', maintenance: { repository: REPO } };

function mainGates({ list = LIST, gates = {} }: Scenario): Record<string, unknown> {
  return { ...TEMPLATE_GATES, ...(list === null ? { ownSkills: undefined } : { ownSkills: list }), ...gates };
}

function world(scenario: Scenario): World {
  const changes = scenario.changes ?? OWN_PR;
  const head = headFiles(changes);
  const tree = (sha: string, files: Files) => ({ sha, truncated: false, tree: treeOf(files) });
  const w: World = {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: json64(mainGates(scenario)),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: json64({ requiredChecks: REQUIRED }),
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: json64(FLOOR),
    [PULL]: {
      state: 'open',
      draft: false,
      base: { ref: 'main', sha: MAIN },
      head: { sha: HEAD, repo: { full_name: REPO } },
      body: scenario.body === undefined ? prBody(TRIALS) : scenario.body,
    },
    [`${PULL}/reviews`]: [],
    [`${PULL}/files`]: scenario.files ?? fileList(changes),
    [`${PULL}/comments`]: scenario.comments ?? [],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: {
      check_runs: REQUIRED.map((name) => check(name, HEAD, scenario.checks)),
    },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
    [`repos/${REPO}/compare/${MAIN}...${HEAD}`]: {
      merge_base_commit: { sha: BASE, commit: { tree: { sha: BASE_TREE } } },
      commits: [{ sha: HEAD, commit: { tree: { sha: HEAD_TREE } } }],
    },
    // By commit sha and by tree sha: GitHub takes both.
    [`repos/${REPO}/git/trees/${BASE}?recursive=1`]: tree(BASE_TREE, BASE_FILES),
    [`repos/${REPO}/git/trees/${BASE_TREE}?recursive=1`]: tree(BASE_TREE, BASE_FILES),
    [`repos/${REPO}/git/trees/${HEAD}?recursive=1`]: tree(HEAD_TREE, head),
    [`repos/${REPO}/git/trees/${HEAD_TREE}?recursive=1`]: tree(HEAD_TREE, head),
  };
  for (const f of [...Object.values(BASE_FILES), ...Object.values(head)]) {
    if (f.type !== 'blob') continue;
    const sha = gitSha(f.bytes);
    w[`repos/${REPO}/git/blobs/${sha}`] = { sha, encoding: 'base64', content: blob64(f.bytes) };
  }
  scenario.edit?.(w);
  return w;
}

function fakeApi(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=\d+(&page=\d+)?$/, '');
    calls.push(key);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

/** `mergeVerdict` on the scenario. */
function run(scenario: Scenario = {}, calls: string[] = []) {
  const target = {
    repo: REPO,
    number: 7,
    head: HEAD,
    branch: 'feat-x',
    packages: ['feat-x-abcdef1.md'],
    packageText: PACKAGE,
    verdicts: [approved()],
    ...scenario.target,
  };
  return mergeVerdict(fakeApi(world(scenario), calls), target);
}

const refused = (...reasons: string[]) => ({ reasons, notes: [] });
const landed = (paths: string, trials: string) => ({
  reasons: [],
  notes: [
    `OWN SKILLS (ADR 0129), landing without the owner: ${paths}. NOT PROVEN: this script saw only the form of this line, the reviewer judges the runs: ${trials}`,
  ],
});

const protectedPath = (paths: string) => `touches a protected path (${paths}): the owner lands it`;
const settings = (paths: string) => `changes settings, hooks or workflows (${paths}): the owner lands it`;
/** Today's two reasons of a PR whose only protected paths are these, all under `.claude/`. */
const today = (paths = DEBUG) => [protectedPath(paths), settings(paths)];

const UNREADABLE = 'own skills: the change cannot be read from GitHub';
const alsoChanges = (p: string) =>
  `own skills: the PR also changes ${p}: only listed SKILL.md files and one new changelog fragment go together`;
const notPlain = (p: string) => `own skills: ${p} is added, deleted or no plain file: only its text may change`;
const FRAGMENTS = 'own skills: the PR needs exactly one new changelog fragment in docs/template-changelog.d/';
const characters = `own skills: ${DEBUG} is not valid UTF-8 or holds a control or invisible character`;
const frontmatter = `own skills: the frontmatter of ${DEBUG} changes outside its description`;
const description = `own skills: the description of ${DEBUG} is not one plain line`;
const command = `own skills: ${DEBUG} holds a command that runs when the skill loads`;
const TRIALS_REASON =
  'own skills: the PR description needs one line "Trials: <skill> <task>, <task>; <skill> <task>: all passed" that names every changed skill once';

const BOTH: Changes = { ...OWN_PR, [TDD]: NEW_TDD };
const TWO_TRIALS = 'Trials: debug 2, #1718; tdd 1: all passed';

describe('land-own-skills/AC-3: text of listed skills lands', () => {
  test('land-own-skills/AC-3: one listed skill and one new fragment', () => {
    expect(run()).toStrictEqual(landed(DEBUG, TRIALS));
  });

  test('land-own-skills/AC-3: two listed skills', () => {
    const result = run({ changes: BOTH, body: prBody(TWO_TRIALS) });

    expect(result).toStrictEqual(landed(`${DEBUG}, ${TDD}`, TWO_TRIALS));
  });

  test('signal-answers/AC-17: a skill that lands gets no "not measured" relief', () => {
    const unmeasured = PACKAGE.replace('tests changed: 0', 'refused then retried: unknown (no measurement data)');
    const result = run({
      body: prBody(TRIALS, '## Signals\n\nrefused then retried: not measured'),
      target: { packageText: unmeasured, verdicts: [approved(unmeasured)] },
    });

    expect(result).toStrictEqual(
      refused('not measured (refused then retried) counts only on a docs-only PR: the owner lands it'),
    );
  });
});

const openThread = {
  id: 1,
  user: { id: 5, type: 'User' },
  subject_type: 'line',
  line: 10,
  created_at: '2026-12-20T00:00:00Z',
  html_url: 'https://github.com/x/pull/7#discussion_r1',
};
const ULTRA_PACKAGE = packageWith('ultra');
const NONE =
  'no reviewer verdict recorded for the head abcdef1: have the agent reviewer review this head in a session with the project hooks, or the owner lands it';

describe('land-own-skills/AC-4: every other condition still refuses', () => {
  test.each<[string, Scenario, unknown]>([
    ['Route: ultra', { body: `Route: ultra: x\n\n${TRIALS}\n` }, 'the route of the PR is ultra: the owner lands it'],
    [
      'an ultra minimum in the package',
      { target: { packageText: ULTRA_PACKAGE, verdicts: [approved(ULTRA_PACKAGE)] } },
      'the minimum route is ultra: the owner lands it',
    ],
    ['no recorded verdict', { target: { verdicts: [] } }, NONE],
    ['no verdict folder', { target: { verdicts: null } }, NONE],
    [
      'a blocked verdict',
      { target: { verdicts: [{ verdict: 'blocked', package: sha256(PACKAGE) }] } },
      'a reviewer blocked the head abcdef1: fix it and have the new head reviewed, or send your answer to that same reviewer',
    ],
    [
      'no package of the head',
      { target: { packages: [], packageText: null } },
      'no review package for the head abcdef1 on feat-x: review this head first (#1517)',
    ],
    ['a red required check', { checks: 'failure' }, expect.stringMatching(/^required checks not green: /)],
    [
      'an open thread of a person',
      { comments: [openThread] },
      'review threads open: 1, first https://github.com/x/pull/7#discussion_r1 (root 1): answer with pnpm pr:reply 7 1 <body-file>',
    ],
    ['mode eigenaar', { gates: { merge: 'eigenaar' } }, 'the mode on main is not "niet-kritiek": the owner lands it'],
  ])('land-own-skills/AC-4: %s gives only its own reason', (_name, scenario, reason) => {
    expect(run(scenario)).toStrictEqual({ reasons: [reason], notes: [] });
  });
});

describe('land-own-skills/AC-5: a second file', () => {
  const added = file('# new\n');
  const edited = (name: string): Changes => ({ [name]: file(`${BASE_FILES[name]?.bytes.toString() ?? ''}more\n`) });

  interface Second {
    name: string;
    more: Changes;
    /** The protected paths, and of those the ones under `.claude/`. */
    paths: string;
    under: string;
    named: string;
  }

  test.each<Second>([
    {
      name: 'a floor skill',
      more: edited(SECURITY),
      paths: `${DEBUG}, ${SECURITY}`,
      under: `${DEBUG}, ${SECURITY}`,
      named: SECURITY,
    },
    { name: 'a trial task file', more: edited(TASKS), paths: `${DEBUG}, ${TASKS}`, under: DEBUG, named: TASKS },
    {
      name: 'an agent file',
      more: edited(AGENT),
      paths: `${AGENT}, ${DEBUG}`,
      under: `${AGENT}, ${DEBUG}`,
      named: AGENT,
    },
    { name: 'gates.json', more: edited(GATES), paths: `${GATES}, ${DEBUG}`, under: `${GATES}, ${DEBUG}`, named: GATES },
    {
      name: 'a new file next to the SKILL.md',
      more: { [EXTRA]: added },
      paths: `${DEBUG}, ${EXTRA}`,
      under: `${DEBUG}, ${EXTRA}`,
      named: EXTRA,
    },
    { name: 'a test', more: edited(RAIL_TEST), paths: `${DEBUG}, ${RAIL_TEST}`, under: DEBUG, named: RAIL_TEST },
    { name: 'an ordinary document', more: edited(DOCUMENT), paths: DEBUG, under: DEBUG, named: DOCUMENT },
    {
      name: 'two other files, the first alphabetically named',
      more: { ...edited(DOCUMENT), [EXTRA]: added },
      paths: `${DEBUG}, ${EXTRA}`,
      under: `${DEBUG}, ${EXTRA}`,
      named: EXTRA,
    },
  ])('land-own-skills/AC-5: $name', ({ more, paths, under, named }) => {
    const changes = { ...OWN_PR, ...more };
    const existing = [protectedPath(paths), settings(under)];

    expect(run({ changes, list: null })).toStrictEqual(refused(...existing));
    expect(run({ changes })).toStrictEqual(refused(...existing, alsoChanges(named)));
  });
});

describe('land-own-skills/AC-6: only the text of a listed file may change', () => {
  const text = NEW_DEBUG.bytes;

  test.each<[string, Changes, Changes]>([
    ['deleted', { [DEBUG]: null }, { [DEBUG]: null }],
    ['a symlink', { [DEBUG]: file('../tdd/SKILL.md', '120000') }, { [DEBUG]: NEW_DEBUG }],
    ['executable', { [DEBUG]: file(text, '100755') }, { [DEBUG]: NEW_DEBUG }],
    ['a submodule', { [DEBUG]: file('submodule', '160000', 'commit') }, { [DEBUG]: NEW_DEBUG }],
  ])('land-own-skills/AC-6: %s', (_name, onHead, asListed) => {
    const changes = { ...OWN_PR, ...onHead };
    // For the last three the file list of GitHub says `modified`.
    const files = fileList({ ...OWN_PR, ...asListed });

    expect(run({ changes, files })).toStrictEqual(refused(...today(), notPlain(DEBUG)));
  });

  test.each([
    ['executable', '100755'],
    ['a symlink', '120000'],
  ])('land-own-skills/AC-6: %s in the merge base and a plain file now', (_name, mode) => {
    const base = { [DEBUG]: file(mode === '120000' ? '../tdd/SKILL.md' : debugText(), mode) };

    expect(runOnBase(base, {})).toStrictEqual(refused(...today(), notPlain(DEBUG)));
  });

  test('land-own-skills/AC-6: a listed file that is new', () => {
    const added = '.claude/skills/handoff/SKILL.md';
    const changes = { ...OWN_PR, [added]: file(skill(front('handoff', 'Hand over.'))) };
    const result = run({ changes, list: [DEBUG, added], body: prBody('Trials: debug 2; handoff 1: all passed') });

    expect(result).toStrictEqual(refused(...today(`${DEBUG}, ${added}`), notPlain(added)));
  });

  test('land-own-skills/AC-6: renamed to another path', () => {
    const target = '.claude/skills/debug-two/SKILL.md';
    const changes = { ...OWN_PR, [DEBUG]: null, [target]: NEW_DEBUG };
    const files = [
      { filename: target, previous_filename: DEBUG, status: 'renamed' },
      { filename: FRAGMENT, status: 'added' },
    ];

    expect(run({ changes, files })).toStrictEqual(refused(...today(`${target}, ${DEBUG}`), alsoChanges(target)));
  });
});

describe('land-own-skills/AC-7: exactly one new changelog fragment', () => {
  test.each<[string, Changes]>([
    ['no fragment', { [DEBUG]: NEW_DEBUG }],
    ['two new ones', { ...OWN_PR, [SECOND]: file('- Another.\n') }],
    ['a changed existing one', { [DEBUG]: NEW_DEBUG, [OLD_FRAGMENT]: file('- Older, changed.\n') }],
    ['a changed existing one next to a new one', { ...OWN_PR, [OLD_FRAGMENT]: file('- Older, changed.\n') }],
    ['one that is a symlink', { [DEBUG]: NEW_DEBUG, [FRAGMENT]: file('older.md', '120000') }],
  ])('land-own-skills/AC-7: %s', (_name, changes) => {
    expect(run({ changes })).toStrictEqual(refused(...today(), FRAGMENTS));
  });

  test('land-own-skills/AC-7: README.md of the fragment folder is another file', () => {
    const changes = { ...OWN_PR, [README]: file('# Fragments, changed\n') };

    expect(run({ changes })).toStrictEqual(refused(...today(), alsoChanges(README)));
  });
});

/** `run` with these files in the merge base instead of the usual ones. */
function runOnBase(base: Files, scenario: Scenario) {
  const saved = { ...BASE_FILES };
  Object.assign(BASE_FILES, base);
  try {
    return run(scenario);
  } finally {
    Object.assign(BASE_FILES, saved);
  }
}

/** The reasons of a PR whose listed skill goes from `before` (in the merge base) to `after`. */
function contentRun(before: string | Buffer, after: string | Buffer) {
  return runOnBase({ [DEBUG]: file(before) }, { changes: { ...OWN_PR, [DEBUG]: file(after) } });
}

const NAME = 'name: debug';
const DESC = 'description: Find the cause.';
const TOOLS = 'allowed-tools: Read, Grep';
const WITH_TOOLS = skill([NAME, DESC, TOOLS]);

describe('land-own-skills/AC-8: the frontmatter outside the description', () => {
  test.each<[string, string]>([
    ['a changed allowed-tools line', skill([NAME, DESC, 'allowed-tools: Read, Grep, Bash'])],
    ['an added allowed-tools line', skill([NAME, DESC, TOOLS, 'allowed-tools: Bash'])],
    ['a removed allowed-tools line', skill([NAME, DESC])],
    ['an added model line', skill([NAME, DESC, TOOLS, 'model: opus'])],
    ['an added hooks line', skill([NAME, DESC, TOOLS, 'hooks: {}'])],
    ['a changed name', skill(['name: debugging', DESC, TOOLS])],
    ['two swapped lines', skill([DESC, NAME, TOOLS])],
    ['a second description line', skill([NAME, DESC, TOOLS, 'description: Another.'])],
    ['a removed closing ---', `---\n${NAME}\n${DESC}\n${TOOLS}\n\n${BODY}`],
    ['text before line 1', `Hello\n${WITH_TOOLS}`],
  ])('land-own-skills/AC-8: %s', (_name, after) => {
    expect(contentRun(WITH_TOOLS, after)).toStrictEqual(refused(...today(), frontmatter));
  });

  test('land-own-skills/AC-8: one of two description lines that the merge base already had', () => {
    const before = skill([NAME, DESC, 'description: Second.']);
    const after = skill([NAME, DESC, 'description: Changed.']);

    expect(contentRun(before, after)).toStrictEqual(refused(...today(), frontmatter));
  });
});

describe('land-own-skills/AC-8, AC-10 and AC-11: each of two listed skills is judged', () => {
  const two = { body: prBody(TWO_TRIALS) };
  const paths = `${DEBUG}, ${TDD}`;
  const tddCommand = tddText('Test first.', `${BODY}Today is !\`date\` here.\n`);

  test('land-own-skills/AC-10: a command in the second skill only', () => {
    const changes = { ...BOTH, [TDD]: file(tddCommand) };

    expect(run({ ...two, changes })).toStrictEqual(
      refused(...today(paths), `own skills: ${TDD} holds a command that runs when the skill loads`),
    );
  });

  test('land-own-skills/AC-8: a changed allowed-tools line in the second skill only', () => {
    const tools = (value: string) => skill([...front('tdd', 'Test first.'), `allowed-tools: ${value}`]);
    const base = { [TDD]: file(tools('Read')) };
    const changes = { ...BOTH, [TDD]: file(tools('Read, Bash')) };

    expect(runOnBase(base, { ...two, changes })).toStrictEqual(
      refused(...today(paths), `own skills: the frontmatter of ${TDD} changes outside its description`),
    );
  });

  test('land-own-skills/AC-11: the first reason counts, not the first path', () => {
    const changes = {
      ...BOTH,
      [DEBUG]: file(debugText(undefined, `${BODY}Today is !\`date\` here.\n`)),
      [TDD]: file(tddText(undefined, `${BODY}a\tb\n`)),
    };

    expect(run({ ...two, changes })).toStrictEqual(
      refused(...today(paths), `own skills: ${TDD} is not valid UTF-8 or holds a control or invisible character`),
    );
  });
});

describe('land-own-skills/AC-9: a changed description is one plain line', () => {
  test.each([
    '"Find the cause."',
    "'Find the cause.'",
    '| Find',
    '> Find',
    '{a} find',
    '[a] find',
    '&a find',
    '*a find',
    '!find',
    '',
    'Find: the cause.',
    'Find the cause #now',
    'Find---the cause.',
    'Find the cause:',
  ])('land-own-skills/AC-9: %j is refused', (value) => {
    expect(contentRun(debugText(), debugText(value))).toStrictEqual(refused(...today(), description));
  });

  test.each(['Find, then fix.', 'Find — then fix.', 'Find the `cause`.', 'Find (the cause).', 'Find a:b.', '3 steps.'])(
    'land-own-skills/AC-9: %j is accepted',
    (value) => {
      expect(contentRun(debugText(), debugText(value))).toStrictEqual(landed(DEBUG, TRIALS));
    },
  );
});

describe('land-own-skills/AC-10: nothing runs when the skill loads', () => {
  const withLine = (line: string) => debugText(undefined, `${BODY}${line}\n`);

  test.each<[string, string]>([
    ['in a sentence', withLine('Today is !`date` here.')],
    ['in a list', withLine('- !`date`')],
    ['in the description', debugText('Shows !`date` today.')],
    ['a fence with !', withLine('```!\ndate\n```')],
    ['a fence with a space and !', withLine('``` !\ndate\n```')],
    ['a fence with a language and !', withLine('```sh !x\ndate\n```')],
    ['a tilde fence with !', withLine('~~~!\ndate\n~~~')],
    ['an indented fence with !', withLine('- step\n\n  ```!\n  date\n  ```')],
    ['a quoted fence with !', withLine('> ```!\n> date\n> ```')],
  ])('land-own-skills/AC-10: %s', (_name, after) => {
    expect(contentRun(debugText(), after)).toStrictEqual(refused(...today(), command));
  });

  test('land-own-skills/AC-10: also when the merge base already had it', () => {
    const before = withLine('Today is !`date` here.');

    expect(contentRun(before, `${before}More text.\n`)).toStrictEqual(refused(...today(), command));
  });

  test('land-own-skills/AC-10: a ! elsewhere is accepted', () => {
    const after = withLine('Stop! Never do that.\n\n```sh\n! grep -q x file\n```');

    expect(contentRun(debugText(), after)).toStrictEqual(landed(DEBUG, TRIALS));
  });
});

describe('land-own-skills/AC-11: only valid, visible UTF-8', () => {
  const withText = (extra: string) => debugText(undefined, `${BODY}a${extra}b\n`);

  test.each<[string, string | Buffer]>([
    ['a carriage return', withText('\r')],
    ['a tab', withText('\t')],
    ['a zero-width space', withText('\u200B')],
    ['a byte order mark', `\uFEFF${debugText(undefined, `${BODY}more\n`)}`],
    ['U+2028', withText('\u2028')],
    ['a variation selector U+FE0F', withText('\uFE0F')],
    ['the filler U+3164', withText('\u3164')],
    ['invalid UTF-8', Buffer.concat([Buffer.from(debugText()), Buffer.from([0xff, 0xfe, 0x0a])])],
  ])('land-own-skills/AC-11: %s', (_name, after) => {
    expect(contentRun(debugText(), after)).toStrictEqual(refused(...today(), characters));
  });

  test('land-own-skills/AC-11: invalid UTF-8 in the merge base', () => {
    const before = Buffer.concat([Buffer.from(debugText()), Buffer.from([0xff, 0xfe, 0x0a])]);

    expect(contentRun(before, NEW_DEBUG.bytes)).toStrictEqual(refused(...today(), characters));
  });
});

describe('land-own-skills/AC-12: the Trials: line', () => {
  test.each<[string, Changes, string[]]>([
    ['no line', OWN_PR, []],
    ['two lines', OWN_PR, [TRIALS, TRIALS]],
    ['a good line and an indented one', OWN_PR, [TRIALS, `  ${TRIALS}`]],
    ['a good line and one in a list', OWN_PR, [TRIALS, `- ${TRIALS}`]],
    ['a good line and one in bold', OWN_PR, [TRIALS, '**Trials:** debug 2: all passed']],
    ['a good line and one in other letter case', OWN_PR, [TRIALS, 'TRIALS: debug 2: all passed']],
    ['only in a comment', OWN_PR, [`<!--\n${TRIALS}\n-->`]],
    ['only in a code fence', OWN_PR, [`\`\`\`text\n${TRIALS}\n\`\`\``]],
    ['a changed skill missing', BOTH, [TRIALS]],
    ['a skill that did not change', OWN_PR, ['Trials: debug 2; tdd 1: all passed']],
    ['a skill named twice', OWN_PR, ['Trials: debug 1; debug 2: all passed']],
    ['a skill without a task', OWN_PR, ['Trials: debug: all passed']],
    ['another ending', OWN_PR, ['Trials: debug 2: passed']],
    ['text behind it', OWN_PR, ['Trials: debug 2: all passed, mostly']],
  ])('land-own-skills/AC-12: %s', (_name, changes, lines) => {
    const paths = changes === BOTH ? `${DEBUG}, ${TDD}` : DEBUG;

    expect(run({ changes, body: prBody(...lines) })).toStrictEqual(refused(...today(paths), TRIALS_REASON));
  });

  test('land-own-skills/AC-12: a description that is null', () => {
    const noRoute = 'the PR description has no Route: line: add "Route: <lite|full|ultra>: <reason>" outside a comment';

    expect(run({ body: null })).toStrictEqual(refused(...today(), TRIALS_REASON, noRoute));
  });
});

const keys = (side: 'base' | 'head') =>
  (side === 'base' ? [BASE, BASE_TREE] : [HEAD, HEAD_TREE]).map((sha) => `repos/${REPO}/git/trees/${sha}?recursive=1`);

/** Replaces a tree of one side, under its commit sha and its tree sha. */
function editTree(side: 'base' | 'head', change: (tree: Record<string, unknown>) => unknown) {
  return (w: World) => {
    for (const key of keys(side)) w[key] = change(unsafeCast<Record<string, unknown>>(w[key], 'a fixture tree'));
  };
}

const without = (field: 'mode' | 'type' | 'sha') =>
  editTree('head', (tree) => ({
    ...tree,
    tree: unsafeCast<TreeEntry[]>(tree['tree'], 'fixture entries').map((entry) =>
      entry.path === DEBUG ? { ...entry, [field]: undefined } : entry,
    ),
  }));

const failBlobs = (answer: (key: string) => unknown) => (w: World) => {
  for (const key of Object.keys(w)) if (key.includes('/git/blobs/')) w[key] = answer(key);
};

describe('land-own-skills/AC-13: a change that cannot be read', () => {
  test.each<[string, (w: World) => void]>([
    ['compare fails', (w) => (w[`repos/${REPO}/compare/${MAIN}...${HEAD}`] = new Error('boom'))],
    ['the tree of the merge base fails', editTree('base', () => new Error('boom'))],
    ['the tree of the head fails', editTree('head', () => new Error('boom'))],
    ['a blob fails', failBlobs(() => new Error('boom'))],
    ['a truncated tree', editTree('head', (tree) => ({ ...tree, truncated: true }))],
    ['a tree without the field truncated', editTree('head', (tree) => ({ ...tree, truncated: undefined }))],
    ['an entry without mode', without('mode')],
    ['an entry without type', without('type')],
    ['an entry without sha', without('sha')],
    [
      'bytes of a blob that do not have its sha',
      failBlobs((key) => ({ sha: key.split('/').at(-1), encoding: 'base64', content: blob64(NEW_TDD.bytes) })),
    ],
  ])('land-own-skills/AC-13: %s', (_name, edit) => {
    expect(run({ edit })).toStrictEqual(refused(...today(), UNREADABLE));
  });

  const stripSha = (tree: Record<string, unknown>) => ({
    ...tree,
    tree: unsafeCast<TreeEntry[]>(tree['tree'], 'fixture entries').map((entry) =>
      entry.path === DOCUMENT ? { ...entry, sha: undefined } : entry,
    ),
  });

  test('land-own-skills/AC-13: an entry of an unlisted path without sha on the head', () => {
    expect(run({ edit: editTree('head', stripSha) })).toStrictEqual(refused(...today(), UNREADABLE));
  });

  test('land-own-skills/AC-13: a changed unlisted path without sha on both sides does not count as unchanged', () => {
    const changes = { ...OWN_PR, [DOCUMENT]: file('# A plan, changed\n') };
    const edit = (w: World) => {
      editTree('base', stripSha)(w);
      editTree('head', stripSha)(w);
    };
    // The file list leaves the document out, so that only the trees can show it.
    expect(run({ changes, files: fileList(OWN_PR), edit })).toStrictEqual(refused(...today(), UNREADABLE));
  });

  test('land-own-skills/AC-13: the file list names a listed file that the trees do not change', () => {
    const changes = { [FRAGMENT]: file('- x\n') };

    expect(run({ changes, files: fileList(OWN_PR) })).toStrictEqual(refused(...today(), UNREADABLE));
  });

  test('land-own-skills/AC-13: a PR without a body field', () => {
    const edit = (w: World) => {
      const pull = unsafeCast<Record<string, unknown>>(w[PULL], 'the fixture PR');
      w[PULL] = Object.fromEntries(Object.entries(pull).filter(([key]) => key !== 'body'));
    };

    expect(run({ edit })).toStrictEqual(
      refused(
        ...today(),
        UNREADABLE,
        'the Signals answers or the reviews of the PR cannot be read: the owner lands it',
        'the route of the PR cannot be read: the owner lands it',
      ),
    );
  });
});

const readsOfTheModule = (calls: string[]) => calls.filter((call) => /\/(compare|git\/trees|git\/blobs)\//.test(call));

describe('land-own-skills/AC-14: without a listed file nothing is read and nothing changes', () => {
  const intake: Changes = {
    [INTAKE]: file(skill(front('intake', 'Take it all in.'))),
    [GATES]: file(JSON.stringify({ ownSkills: [...LIST, INTAKE] })),
    [FRAGMENT]: file('- Sharper intake.\n'),
  };

  test.each<[string, Scenario, string[]]>([
    [
      'a PR without a listed file',
      { changes: { [DELIVER]: file(skill(front('deliver', 'Ship it now.'))), [FRAGMENT]: file('- x\n') } },
      today(DELIVER),
    ],
    ['a list that is missing on main', { list: null }, today()],
    ['a list that is malformed on main', { list: [DEBUG, DEBUG] }, today()],
    ['an app without onderhoud', { gates: { maintenance: undefined } }, today()],
    ['a skill that only the PR puts on the list', { changes: intake }, today(`${GATES}, ${INTAKE}`)],
  ])('land-own-skills/AC-14: %s', (_name, scenario, reasons) => {
    // The same observer sees the reads for a PR with a listed file.
    const seen: string[] = [];
    run({}, seen);
    expect(readsOfTheModule(seen)).not.toStrictEqual([]);

    const calls: string[] = [];
    expect(run(scenario, calls)).toStrictEqual(refused(...reasons));
    expect(readsOfTheModule(calls)).toStrictEqual([]);
  });
});

// The third argument comes with this spec; the cast keeps the file compiling before it exists.
const hard = unsafeCast<(files: unknown[], floor: unknown, excused?: ReadonlySet<string>) => string[]>(
  hardReasons,
  'signature of spec land-own-skills',
);
const modified = (filename: string) => ({ filename, status: 'modified' });

describe('land-own-skills/AC-15: what the excused paths lift', () => {
  test('land-own-skills/AC-15: hardReasons leaves an excused path out of the settings reason only', () => {
    const excused = new Set([DEBUG]);

    expect(hard([modified(DEBUG)], FLOOR, excused)).toStrictEqual([]);
    expect(hard([modified(GATES), modified(DEBUG)], FLOOR, excused)).toStrictEqual([settings(GATES)]);
  });

  test('land-own-skills/AC-15: an excused path in the floor list, or a deleted test, is still refused', () => {
    const listed = '.claude/hooks/a.test.ts';
    const outcomes = unsafeCast<Record<string, unknown[]>>(FLOOR['outcomes'], 'the floor list');
    const floor = {
      ...FLOOR,
      outcomes: {
        ...outcomes,
        authentication: [...(outcomes['authentication'] ?? []), { file: listed, titles: ['a'] }],
      },
    };

    expect(hard([modified(listed)], floor, new Set([listed]))).toStrictEqual([
      `touches a floor file (${listed}): the owner lands it`,
    ]);
    expect(hard([{ filename: 'src/a.test.ts', status: 'removed' }], FLOOR, new Set(['src/a.test.ts']))).toStrictEqual([
      'deletes a test (src/a.test.ts): the owner lands it',
    ]);
  });

  test('land-own-skills/AC-15: judgeMerge and voorwaarden refuse a listed skill without excused paths', () => {
    const target = { repo: REPO, number: 7, head: HEAD };
    const api = fakeApi(world({}));
    const excused = { ...target, excused: new Set([DEBUG]) };

    expect(judgeMerge(api, target).reasons).toStrictEqual([protectedPath(DEBUG)]);
    expect(conditions(api, target)).toStrictEqual([protectedPath(DEBUG)]);
    expect(judgeMerge(api, excused).reasons).toStrictEqual([]);
  });
});
