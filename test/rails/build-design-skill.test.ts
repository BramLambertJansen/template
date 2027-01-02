import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { assemble, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import {
  developerSkills,
  flat,
  oldNameHits,
  read,
  readOrEmpty,
  scanInput,
  scanOldNames,
  section,
  sharedFacts,
  sharedSkillProblems,
  taskFileProblems,
  type SharedFacts,
} from '../support/build-skill-checks';

// Spec build-skills, PR 4: `design` and `security-review` are one shared skill each, and an app gets what `design`
// needs. CHANGED (spec design-skill): `design` takes the place of `adopt-design`; its AC-7 to AC-9 stand here too.
const ROOT = path.join(import.meta.dirname, '../..');
const SELF = 'test/rails/build-design-skill.test.ts';
const DESIGN_TEMPLATE = 'docs/design/_template.md';
const MEASURE = 'scripts/kit/measure-design.mjs';
const REVIEW_SKILL = '.claude/skills/security-review/SKILL.md';
const INVALID_NAME = "Invalid --name: only lower case letters, digits and '-'.";
// `ontwerp-overnemen` is an old name only as a skill: the spec of that name and its ids stay.
const OLD_NAMES = { words: [], asSkill: ['ontwerp-overnemen', 'adopt-design'] };

/** "Texts in the starter, PR 4, literal"; line breaks are free. */
const IN_ULTRA =
  'the tester writes the tests before the build, two extra readers go before the reviewer (`.claude/review/README.md`), ' +
  'the skill `security-review` runs next to the reviewer, and the owner reviews and lands the PR in the GitHub UI, always.';
const IN_UX =
  'UX (diff touches `src/web/` or `docs/design/`): walk `.claude/review/ux.md`; design: `docs/design/<source>.md`.';
const IN_REVIEWER =
  'On ultra the main session also runs the skill `security-review`; if the PR shows no outcome, name it as not ' +
  'verified.';

const temporary: string[] = [];
let starter = '';

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'build-design-skill-'));
  temporary.push(dir);
  return dir;
}

/** '' for a missing file, so that a test fails on its assertion and not on reading. */
function readIn(root: string, file: string): string {
  return readOrEmpty(path.join(root, file));
}

/** A folder with these files, for a made-up sample. */
function sample(files: Readonly<Record<string, string>>): string {
  const dir = tmp();
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

/** AC-14: what is wrong when the measuring script of the app in `root` gets a `--name` that it must refuse. */
function refusalProblems(root: string): string[] {
  const run = spawnSync(process.execPath, [MEASURE, 'x.html', '--name', '../x'], { cwd: root, encoding: 'utf8' });
  return [
    ...(existsSync(path.join(root, 'rails/hooks')) ? ['rails/hooks/ is there'] : []),
    ...(run.status === 2 ? [] : [`exit code ${String(run.status)}`]),
    ...(run.stderr.includes(INVALID_NAME) ? [] : ['no message on --name']),
  ];
}

/** AC-15: what the mapping template holds that does not exist in an app. */
function templateProblems(text: string): string[] {
  const targets = [...text.matchAll(/\]\(\s*<?([^)\s>]+)|^\[[^\]]+\]:\s*<?([^\s>]+)/gm)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
  const intoTemplate = targets.filter((target) =>
    path.posix
      .join(target.startsWith('/') ? '.' : path.posix.dirname(DESIGN_TEMPLATE), target)
      .startsWith('docs/template/'),
  );
  return [
    ...(text.includes('facts.mjs') ? ['facts.mjs'] : []),
    ...intoTemplate.map((target) => `link into docs/template/: ${target}`),
    ...[...text.matchAll(/\bR-[A-Z]+-\d+/g)].map(([id]) => `rule id ${id}`),
  ];
}

/** AC-16: what is wrong with the fork of `security-review` in the app in `root`. */
function forkProblems(root: string): string[] {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(readIn(root, REVIEW_SKILL))?.[1] ?? '';
  const lines = block.split('\n');
  return [
    ...(lines.includes('context: fork') ? [] : ['no "context: fork"']),
    ...(lines.includes('agent: reviewer') ? [] : ['no "agent: reviewer"']),
    ...(existsSync(path.join(root, '.claude/agents/reviewer.md')) ? [] : ['no file of the agent reviewer']),
  ];
}

/** AC-16: where the app does not name the skill: the "Ultra" route, and point 1 of its reviewer. */
function namingProblems(agents: string, reviewer: string): string[] {
  const ultra = /^- \*\*Ultra\*\*.*(?:\n {2}.*)*/m.exec(agents)?.[0] ?? '';
  const point = /^1\. .*(?:\n {3}.*)*/m.exec(reviewer)?.[0] ?? '';
  return [
    ...(flat(ultra).includes(IN_ULTRA) ? [] : ['"Ultra" in AGENTS.md does not name security-review']),
    ...(flat(point).includes(IN_REVIEWER) ? [] : ['point 1 of the reviewer does not name security-review']),
  ];
}

/** The assembled starter, made by the first test that asks for it. */
function assembledStarter(): string {
  if (starter === '') {
    starter = path.join(tmp(), 'app');
    assemble(starter, { repo: ROOT, trial: true });
  }
  return starter;
}

// At file level: the assembled starter is also read by the tests of spec design-skill below.
afterAll(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('build-skills', () => {
  test('build-skills/AC-13: no tracked file outside history names ontwerp-overnemen as a skill', () => {
    const hit = (line: string) => oldNameHits(line, OLD_NAMES);
    expect(hit('Load `ontwerp-overnemen`.')).toStrictEqual(['1: ontwerp-overnemen']);
    expect(hit('a\n.claude/skills/ontwerp-overnemen/SKILL.md')).toStrictEqual(['2: ontwerp-overnemen']);
    expect(hit('(skill ontwerp-overnemen)')).toStrictEqual(['1: ontwerp-overnemen']);
    expect(
      hit('spec `ontwerp-overnemen`, ontwerp-overnemen/AC-1, docs/template/specs/ontwerp-overnemen.md, `design`'),
    ).toStrictEqual([]);
    expect(hit('(skill adopt-design)')).toStrictEqual(['1: adopt-design']);

    const files = scanInput(SELF);

    expect(files).toContain('.claude/agents/developer.md');
    expect(scanOldNames(files, OLD_NAMES)).toStrictEqual([]);
  });

  test('build-skills/AC-13: design and security-review are shared skills that the starter lists', () => {
    const none: SharedFacts = {
      trees: [],
      starterFolder: () => true,
      starterClaude: '## Skills (`.claude/skills/`)\n\n`other`',
      developers: {},
    };
    expect(sharedSkillProblems(['security-review'], none)).toStrictEqual([
      'security-review: no trees entry',
      'security-review: a folder under starter/.claude/skills/',
      'security-review: not under "Skills" in starter/CLAUDE.kit.md',
    ]);

    const facts = sharedFacts();

    expect(facts.trees).toContain('.claude/skills/intake');
    expect([
      ...sharedSkillProblems(['design'], facts),
      // AC-13: without the two developer.md files; the developer does not load the review skill.
      ...sharedSkillProblems(['security-review'], { ...facts, developers: {} }),
    ]).toStrictEqual([]);
  });

  test('build-skills/AC-13: design and security-review have trial tasks in the form of the recipe', () => {
    const task = (n: number, loads: string) =>
      `## ${String(n)}. t\n- Prompt: \`p\`\n- Start state: template\n- Criterion: passed if x\n- Loads: ${loads}\n- Source: invented\n`;
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'no')}`)).toStrictEqual([]);
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'yes')}`)).toStrictEqual(['no task with "Loads: no"']);

    // CHANGED (spec design-directions): `design` has six tasks.
    const most = (name: string) => (name === 'design' ? 6 : 3);
    const problems = ['design', 'security-review'].flatMap((name) =>
      taskFileProblems(read(`plugins/evals/${name}/tasks.md`), most(name)).map((problem) => `${name}: ${problem}`),
    );

    expect(problems).toStrictEqual([]);
  });

  test('build-skills/AC-14: the measuring script of an assembled starter loads and reads its flags', () => {
    if (!inTemplate(ROOT)) return;

    const refuses = `console.error(${JSON.stringify(INVALID_NAME)});\nprocess.exit(2);\n`;
    const needsRails = `import '../../rails/hooks/lib/parsed-words.mjs';\n${refuses}`;
    expect(refusalProblems(sample({ [MEASURE]: refuses }))).toStrictEqual([]);
    expect(refusalProblems(sample({ [MEASURE]: needsRails }))).toStrictEqual(['exit code 1', 'no message on --name']);
    expect(refusalProblems(sample({ [MEASURE]: needsRails, 'rails/hooks/lib/parsed-words.mjs': '' }))).toStrictEqual([
      'rails/hooks/ is there',
    ]);

    expect(refusalProblems(assembledStarter())).toStrictEqual([]);
  });

  test('build-skills/AC-14: the mapping template is copied to the app with class kit', () => {
    if (!inTemplate(ROOT)) return;

    const { copy, classes } = plan(ROOT);

    expect(copy).toContain('.claude/skills/intake/SKILL.md');
    expect(copy).toContain(DESIGN_TEMPLATE);
    expect(classes.get(DESIGN_TEMPLATE)).toBe('kit');
  });

  test('build-skills/AC-15: the mapping template names nothing that an app does not have', () => {
    const bad = 'Run `node scripts/kit/facts.mjs tokens` (R-UI-04), [s](../template/specs/x.md).';
    expect(templateProblems(bad)).toStrictEqual([
      'facts.mjs',
      'link into docs/template/: ../template/specs/x.md',
      'rule id R-UI-04',
    ]);
    expect(templateProblems('[a]: /docs/template/a.md')).toStrictEqual([
      'link into docs/template/: /docs/template/a.md',
    ]);
    expect(templateProblems('[t](../ui-kit-basics.md), `scripts/tokens.mjs`, AR-1.')).toStrictEqual([]);

    const template = read(DESIGN_TEMPLATE);

    expect(template).toContain('## Tokens');
    expect(templateProblems(template)).toStrictEqual([]);
  });

  test('build-skills/AC-16: security-review forks to a reviewer that an assembled starter has', () => {
    if (!inTemplate(ROOT)) return;

    const skill = '---\nname: s\ncontext: fork\nagent: reviewer\n---\n';
    expect(forkProblems(sample({ [REVIEW_SKILL]: skill, '.claude/agents/reviewer.md': 'r' }))).toStrictEqual([]);
    expect(forkProblems(sample({ [REVIEW_SKILL]: skill }))).toStrictEqual(['no file of the agent reviewer']);

    expect(forkProblems(assembledStarter())).toStrictEqual([]);
  });

  test('build-skills/AC-16: "Ultra" and the reviewer of an assembled starter name security-review', () => {
    if (!inTemplate(ROOT)) return;

    const ultra = `- **Ultra** (auth): as full, but ${IN_ULTRA}`;
    expect(namingProblems(ultra, `1. Route. ${IN_REVIEWER}`)).toStrictEqual([]);
    expect(namingProblems(`- **Lite**: ${IN_ULTRA}`, `1. Route.\n2. ${IN_REVIEWER}`)).toStrictEqual([
      '"Ultra" in AGENTS.md does not name security-review',
      'point 1 of the reviewer does not name security-review',
    ]);

    const app = assembledStarter();
    const agents = readIn(app, 'AGENTS.md');
    const reviewer = readIn(app, '.claude/agents/reviewer.md');

    expect(namingProblems(agents, reviewer)).toStrictEqual([]);
    expect(flat(reviewer)).toContain(IN_UX);
  });
});

/** design-skill/AC-8: what the app in `root` lacks of the skill `design`, or still has of the old one. */
function designProblems(root: string): string[] {
  const classes = readIn(root, '.kit/classes.json');
  const kit = (file: string) => classes.includes(`"${file}": "kit"`);
  const files = ['.claude/skills/design/SKILL.md', '.claude/skills/design/adopt.md'];
  const listed = section(readIn(root, 'CLAUDE.kit.md'), 'Skills (`.claude/skills/`)').includes('`design`');
  return [
    ...files.filter((file) => !existsSync(path.join(root, file))).map((file) => `no ${file}`),
    ...files.filter((file) => !kit(file)).map((file) => `not class kit: ${file}`),
    ...(existsSync(path.join(root, '.claude/skills/adopt-design')) ? ['the folder adopt-design is there'] : []),
    ...(listed ? [] : ['not under "Skills" in CLAUDE.kit.md']),
    ...(developerSkills(readIn(root, '.claude/agents/developer.md')).includes('design')
      ? []
      : ['not in the table of the developer']),
  ];
}

describe('design-skill', () => {
  const SPEC = 'docs/template/specs/design-skill.md';

  test('design-skill/AC-7: no tracked file outside history and its spec names adopt-design as a skill', () => {
    const names = { words: [], asSkill: ['adopt-design'] };
    const hit = (line: string) => oldNameHits(line, names);
    expect(hit('Load `adopt-design`.')).toStrictEqual(['1: adopt-design']);
    expect(hit('a\n.claude/skills/adopt-design/SKILL.md')).toStrictEqual(['2: adopt-design']);
    expect(hit('(skill adopt-design)')).toStrictEqual(['1: adopt-design']);
    expect(hit('adopt-design-skill.test.ts, plugins/evals/adopt-design/tasks.md')).toStrictEqual([]);

    const files = scanInput(SELF);

    expect(files).toContain('.claude/agents/developer.md');
    expect(files.filter((file) => file === SPEC)).toStrictEqual([]);
    expect(scanOldNames(files, names)).toStrictEqual([]);
  });

  test('design-skill/AC-8: the assembled starter has the skill and its sheet, and not the old folder', () => {
    if (!inTemplate(ROOT)) return;

    expect(designProblems(assembledStarter())).toStrictEqual([]);
  });

  // CHANGED (spec design-directions): task 6, the trial of a direction for a new app.
  test('design-skill/AC-9: six trial tasks in the form of the recipe, one that must not load', () => {
    const task = (n: number, loads: string) =>
      `## ${String(n)}. t\n- Prompt: \`p\`\n- Start state: template\n- Criterion: passed if x\n- Loads: ${loads}\n- Source: invented\n`;
    const four = `# T\n\n${[1, 2, 3].map((n) => task(n, 'yes')).join('\n')}\n${task(4, 'no')}`;
    expect(taskFileProblems(four)).toStrictEqual(['4 tasks']);
    expect(taskFileProblems(four, 6)).toStrictEqual([]);
    const seven = [5, 6, 7].map((n) => task(n, 'yes')).join('\n');
    expect(taskFileProblems(`${four}\n${seven}`, 6)).toStrictEqual(['7 tasks']);

    const tasks = read('plugins/evals/design/tasks.md');

    expect(taskFileProblems(tasks, 6)).toStrictEqual([]);
    expect([...tasks.matchAll(/^## \d+\. /gm)]).toHaveLength(6);
    expect([...tasks.matchAll(/^- Loads: no$/gm)]).toHaveLength(1);
  });
});
