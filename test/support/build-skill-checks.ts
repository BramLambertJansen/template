// The checks that the build-skill test files share (spec build-skills: AC-1, AC-2 and AC-6, repeated by AC-7, AC-11 and
// AC-13), with the skill names as parameters. This file stays in the template (`.kit/starter.json` leaves
// it out of the starter); the test passes in what it reads from the manifest.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../..');

/** The text of a file, or '' when it is missing or a folder, so that a test fails on its assertion and not on reading. */
function readOrEmpty(full: string): string {
  try {
    return readFileSync(full, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EISDIR')) return '';
    throw error;
  }
}

/** `readOrEmpty` with a path from the root of the repository. */
export function read(file: string): string {
  return readOrEmpty(path.join(ROOT, file));
}

/** The names a PR withdraws: `words` are a hit as a whole word, `asSkill` only where they name a skill. */
export interface OldNames {
  words: readonly string[];
  asSkill: readonly string[];
}

/** The old names that `text` holds, as `<line>: <name>`, in the order of their lines. */
export function oldNameHits(text: string, { words, asSkill }: OldNames): string[] {
  const patterns = [
    ...words.map((name) => ({ name, pattern: `(?<![\\w-])${name}(?![\\w-])` })),
    ...asSkill.map((name) => ({
      name,
      pattern: [`\\bskills/${name}(?![\\w-])`, `\\bskill\\s+${name}(?![\\w-])`, `(?<!\\b[Ss]pec\\s+)\`${name}\``].join(
        '|',
      ),
    })),
  ];
  return patterns
    .flatMap(({ name, pattern }) =>
      [...text.matchAll(new RegExp(pattern, 'g'))].map(({ index }) => ({
        line: text.slice(0, index).split('\n').length,
        name,
      })),
    )
    .sort((a, b) => a.line - b.line)
    .map(({ line, name }) => `${String(line)}: ${name}`);
}

// The fixed list "History" of spec build-skills; the same list for each of its PRs.
const HISTORY_FILES = [
  'docs/roadmap-archief.md',
  'docs/template-changelog.md',
  'docs/english-conversion.md',
  'docs/glossary.md',
  'docs/template/specs/agents-leveren.md',
  'docs/template/specs/build-skills.md',
  'test/scripts/ci-cause.test.ts',
];
const HISTORY_PREFIXES = [
  'docs/template-changelog.d/',
  'docs/template/adr/',
  'docs/plans/',
  'docs/template/specs/english-conversion-',
  'test/scripts/fixtures/',
];
const NOT_HISTORY = [
  'test/scripts/fixtures/english-conversion/expand/deel-l/shell-pointer.json',
  'test/scripts/fixtures/english-conversion/rulebook/deel-f/fixture.json',
];

export function isHistory(file: string): boolean {
  if (NOT_HISTORY.includes(file)) return false;
  return HISTORY_FILES.includes(file) || HISTORY_PREFIXES.some((prefix) => file.startsWith(prefix));
}

/** The tracked files that the scan of `self` reads: all but history and the test itself. */
export function scanInput(self: string): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((file) => file !== '' && file !== self && !isHistory(file));
}

/** Every old name in those files, as `<file>:<line>: <name>`. */
export function scanOldNames(files: readonly string[], names: OldNames): string[] {
  return files.flatMap((file) => oldNameHits(read(file), names).map((hit) => `${file}:${hit}`));
}

/** The text under the `## ` heading, up to the next one; '' when it is absent. */
export function section(text: string, heading: string): string {
  const part = text.split(/^## /m).find((candidate) => candidate.split('\n')[0]?.trim() === heading) ?? '';
  return part.split('\n').slice(1).join('\n');
}

/** The skills a developer file lists: the router table of the template, or the one line of the starter. */
export function developerSkills(text: string): string[] {
  const table = section(text, 'Which skill you load')
    .split('\n')
    .flatMap((line) => /^\|.*\|\s*`([\w-]+)`\s*\|\s*$/.exec(line)?.[1] ?? []);
  const line = text.split('\n').find((candidate) => candidate.includes('Load the skill for the step:')) ?? '';
  const listed = [...line.matchAll(/`([\w-]+)`/g)].map((match) => match[1] ?? '');
  return [...table, ...listed];
}

export interface SharedFacts {
  /** The directories of the `trees` entries of the manifest. */
  trees: readonly string[];
  /** Whether `starter/.claude/skills/` has a folder of this name. */
  starterFolder: (name: string) => boolean;
  starterClaude: string;
  /** The developer files whose skill list must name the skills, by path. */
  developers: Readonly<Record<string, string>>;
}

/** What keeps each of `names` from being one shared skill that template and starter list. */
export function sharedSkillProblems(names: readonly string[], facts: SharedFacts): string[] {
  const inStarterClaude = section(facts.starterClaude, 'Skills (`.claude/skills/`)');
  return names.flatMap((name) => [
    ...(facts.trees.includes(`.claude/skills/${name}`) ? [] : [`${name}: no trees entry`]),
    ...(facts.starterFolder(name) ? [`${name}: a folder under starter/.claude/skills/`] : []),
    ...(inStarterClaude.includes(`\`${name}\``) ? [] : [`${name}: not under "Skills" in starter/CLAUDE.kit.md`]),
    ...Object.entries(facts.developers)
      .filter(([, text]) => !developerSkills(text).includes(name))
      .map(([file]) => `${name}: not in the skill list of ${file}`),
  ]);
}

const TASK_LABELS = ['Prompt', 'Start state', 'Criterion', 'Loads', 'Source'];

/** What is wrong with a trial task file: two or three tasks, the five labels of the recipe, one that must not load. */
export function taskFileProblems(text: string): string[] {
  const tasks = text.split(/^## (?=\d+\. )/m).slice(1);
  const count = tasks.length === 2 || tasks.length === 3 ? [] : [`${String(tasks.length)} tasks`];
  const labels = tasks.flatMap((task, index) =>
    TASK_LABELS.filter((label) => !new RegExp(`^- ${label}:[ \\t]*\\S`, 'm').test(task)).map(
      (label) => `task ${String(index + 1)}: no "${label}"`,
    ),
  );
  const loads = tasks.map((task) => /^- Loads:[ \t]*(.*?)\s*$/m.exec(task)?.[1] ?? '');
  const values = loads.flatMap((value, index) =>
    value === '' || value === 'yes' || value === 'no' ? [] : [`task ${String(index + 1)}: "Loads" is not yes or no`],
  );
  const refusal = loads.includes('no') ? [] : ['no task with "Loads: no"'];
  return [...count, ...labels, ...values, ...refusal];
}
