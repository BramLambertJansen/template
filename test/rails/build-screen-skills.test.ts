import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import {
  exportsOf,
  flat,
  oldNameHits,
  read,
  scanInput,
  scanOldNames,
  section,
  sharedFacts,
  sharedSkillProblems,
  stepStart,
  taskFileProblems,
  type SharedFacts,
} from '../support/build-skill-checks';

// Spec build-skills, PR 2: `new-screen` and `new-component` are one shared skill each, under their English names.
const SELF = 'test/rails/build-screen-skills.test.ts';
const NEW_SCREEN = '.claude/skills/new-screen/SKILL.md';
const NEW_COMPONENT = '.claude/skills/new-component/SKILL.md';
const SKILLS = ['new-screen', 'new-component'];
const OLD_NAMES = { words: ['nieuw-scherm', 'nieuw-component'], asSkill: [] };

/** The numbered step that starts at `start`, up to the next step or `## ` heading; '' when `start` is -1. */
function stepAt(text: string, start: number): string {
  if (start === -1) return '';
  const rest = text.slice(start);
  const end = rest.search(/\n(?:(?:#{2,3} )?\d+\. |## )/);
  return end === -1 ? rest : rest.slice(0, end);
}

/** AC-8: what step 1, the step with the queries ("Where every rule goes"), lacks. */
function queryStepProblems(text: string): string[] {
  const step = flat(stepAt(text, /^(?:#{2,3} )?1\. /m.exec(text)?.index ?? -1));
  const missing = ['**One request per list.**', '**Sent twice.**', '`useUploadFile`'].filter(
    (mark) => !step.includes(mark),
  );
  return [
    ...(step.includes('features/<resource>/queries.ts') ? [] : ['step 1 is not the step with the queries']),
    ...missing.map((mark) => `step 1 lacks ${mark}`),
  ];
}

const TO_CORE = '"Core" in the repo file';

/** AC-9: what is wrong with the step of `new-component` that names the kit folder of core. */
function coreStepProblems(text: string): string[] {
  const step = flat(stepAt(text, stepStart(text, 'src/core/web/ui/')));
  if (step === '') return ['no step names src/core/web/ui/'];
  return step.includes(TO_CORE) ? [] : [`the step with src/core/web/ui/ does not send to ${TO_CORE}`];
}

/** The `pnpm <script>` in the code spans of `text`, without the two that pnpm has itself. */
function pnpmScripts(text: string): string[] {
  const spans = [...text.matchAll(/(`+)([\s\S]*?)\1/g)].map((match) => match[2] ?? '');
  const scripts = spans.flatMap((span) => [...span.matchAll(/\bpnpm\s+([\w:.-]+)/g)].map((match) => match[1] ?? ''));
  return [...new Set(scripts)].filter((script) => script !== 'exec' && script !== 'install');
}

/** The script names of a `package.json` text. */
function scriptNames(text: string): string[] {
  const manifest: unknown = JSON.parse(text);
  if (typeof manifest !== 'object' || manifest === null || !('scripts' in manifest)) return [];
  const { scripts } = manifest;
  return typeof scripts === 'object' && scripts !== null ? Object.keys(scripts) : [];
}

const missingScripts = (goldenPath: string, packageJson: string): string[] =>
  pnpmScripts(goldenPath).filter((script) => !scriptNames(packageJson).includes(script));

describe('build-skills', () => {
  test('build-skills/AC-7: no tracked file outside history holds the old name nieuw-scherm or nieuw-component', () => {
    const hit = (line: string) => oldNameHits(line, OLD_NAMES);
    expect(hit('Load `nieuw-scherm`.')).toStrictEqual(['1: nieuw-scherm']);
    expect(hit('a\n.claude/skills/nieuw-component/SKILL.md')).toStrictEqual(['2: nieuw-component']);
    expect(hit('new-screen, new-component, nieuw-schermen, oud-nieuw-component')).toStrictEqual([]);

    const files = scanInput(SELF);

    expect(files).toContain('.claude/agents/developer.md');
    expect(scanOldNames(files, OLD_NAMES)).toStrictEqual([]);
  });

  test('build-skills/AC-7: new-screen and new-component are shared skills that starter and developers list', () => {
    const half: SharedFacts = {
      trees: ['.claude/skills/new-screen'],
      starterFolder: (name) => name === 'new-screen',
      starterClaude: '## Skills (`.claude/skills/`)\n\n`new-screen`',
      developers: { a: '4. Load the skill for the step: `new-screen`.' },
    };
    expect(sharedSkillProblems(SKILLS, half)).toStrictEqual([
      'new-screen: a folder under starter/.claude/skills/',
      'new-component: no trees entry',
      'new-component: not under "Skills" in starter/CLAUDE.kit.md',
      'new-component: not in the skill list of a',
    ]);

    const facts = sharedFacts();

    expect(facts.trees).toContain('.claude/skills/intake');
    expect(sharedSkillProblems(SKILLS, facts)).toStrictEqual([]);
  });

  test('build-skills/AC-7: new-screen and new-component have trial tasks in the form of the recipe', () => {
    const task = (n: number, loads: string) =>
      `## ${String(n)}. t\n- Prompt: \`p\`\n- Start state: template\n- Criterion: passed if x\n- Loads: ${loads}\n- Source: invented\n`;
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'no')}`)).toStrictEqual([]);
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'yes')}`)).toStrictEqual(['no task with "Loads: no"']);

    const problems = SKILLS.flatMap((name) =>
      taskFileProblems(read(`plugins/evals/${name}/tasks.md`)).map((problem) => `${name}: ${problem}`),
    );

    expect(problems).toStrictEqual([]);
  });

  test('build-skills/AC-8: new-screen holds the two bold titles in the step with the queries', () => {
    const titles = '**One request per list.** a\n**Sent twice.** `useUploadFile`';
    expect(
      queryStepProblems(`1. In \`src/web/features/<resource>/queries.ts\`.\n\n${titles}\n\n2. Screen.`),
    ).toStrictEqual([]);
    expect(
      queryStepProblems(`1. In \`src/web/features/<resource>/queries.ts\`.\n\n2. Screen.\n\n${titles}`),
    ).toStrictEqual([
      'step 1 lacks **One request per list.**',
      'step 1 lacks **Sent twice.**',
      'step 1 lacks `useUploadFile`',
    ]);
    expect(exportsOf('function useUploadFile() {}')).toStrictEqual([]);

    expect(exportsOf(read('src/web/features/files/queries.ts'))).toContain('useUploadFile');
    // The bullet "Sent twice." names a queries file of its own: that does not make its step the one with the queries.
    expect(queryStepProblems(`1. Screen, as \`src/web/features/files/queries.ts\`.\n\n${titles}`)).toStrictEqual([
      'step 1 is not the step with the queries',
    ]);
    expect(queryStepProblems(read(NEW_SCREEN))).toStrictEqual([]);
  });

  test('build-skills/AC-9: new-component sends to "Core" in the repo file, which is closed only in the starter', () => {
    expect(coreStepProblems(`1. a\n\n2. In \`src/core/web/ui/\`: see ${TO_CORE}.\n`)).toStrictEqual([]);
    expect(coreStepProblems(`See ${TO_CORE}.\n\n1. In \`src/core/web/ui/\`.\n\n2. See ${TO_CORE}.`)).toStrictEqual([
      `the step with src/core/web/ui/ does not send to ${TO_CORE}`,
    ]);
    expect(coreStepProblems(`A spec for src/core/web/ui/, see ${TO_CORE}.`)).toStrictEqual([
      'no step names src/core/web/ui/',
    ]);

    const template = section(read('.claude/repo.md'), 'Core');
    const starter = section(read('starter/.claude/repo.md'), 'Core');

    expect(coreStepProblems(read(NEW_COMPONENT))).toStrictEqual([]);
    expect(starter).toMatch(/\bclosed\b/);
    // The heading has text, so that the absence below is not one of an absent section.
    expect(template).toContain('src/core');
    expectAbsent(template, /\bclosed\b/i, {
      recognizes: ['src/core is closed: an app registers', 'Closed here.'],
      allows: ['Open here: what every app needs goes in src/core', 'enclosed'],
    });
  });

  test('build-skills/AC-10: every pnpm script in the golden path of the starter exists in its package.json', () => {
    const made = 'Run `pnpm a:b <x>`, `pnpm exec vite`, `pnpm install` and `pnpm gone`; `pnpm c\nd` and pnpm prose.';
    expect(pnpmScripts(made)).toStrictEqual(['a:b', 'gone', 'c']);
    expect(missingScripts(made, '{ "scripts": { "a:b": "x", "c": "y" } }')).toStrictEqual(['gone']);

    // `starter/package.json` is the file an app gets: an overlay of the starter, not assembled from the template's.
    const goldenPath = read('starter/docs/golden-path.md');
    const packageJson = read('starter/package.json');

    expect(pnpmScripts(goldenPath)).toStrictEqual(expect.arrayContaining(['new:resource', 'db:generate', 'ui:check']));
    expect(missingScripts(goldenPath, packageJson)).toStrictEqual([]);
  });
});
