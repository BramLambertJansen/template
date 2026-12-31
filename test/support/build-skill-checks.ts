// The checks that the build-skill test files share (spec build-skills: AC-1, AC-2 and AC-6, repeated by AC-7, AC-11 and
// AC-13), with the skill names as parameters. This file stays in the template (`.kit/starter.json` leaves
// it out of the starter).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { manifestRules } from '../../scripts/kit/starter-assemble.mjs';

const ROOT = path.join(import.meta.dirname, '../..');

const DEVELOPERS = ['.claude/agents/developer.md', 'starter/.claude/agents/developer.md'];

export const flat = (text: string) => text.replace(/\s+/g, ' ');

/** The text of a file, or '' when it is missing or a folder, so that a test fails on its assertion and not on reading. */
export function readOrEmpty(full: string): string {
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
  // CHANGED (roadmap-removed, ADR 0134): docs/roadmap-archief.md is removed and left the list.
  'docs/template-changelog.md',
  'docs/glossary.md',
  'docs/template/specs/agents-leveren.md',
  'docs/template/specs/build-skills.md',
  // CHANGED (spec design-skill): that spec tells the rename and names the old skill.
  'docs/template/specs/design-skill.md',
  'test/scripts/ci-cause.test.ts',
];
const HISTORY_PREFIXES = [
  'docs/template-changelog.d/',
  'docs/template/adr/',
  'docs/plans/',
  'docs/template/specs/english-conversion-',
  'test/scripts/fixtures/',
];
const NOT_HISTORY = ['test/scripts/fixtures/english-conversion/expand/deel-l/shell-pointer.json'];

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

/** Those facts of the real repository. */
export function sharedFacts(): SharedFacts {
  const manifest: unknown = JSON.parse(read('.kit/starter.json'));
  return {
    trees: manifestRules(manifest).trees.map((tree) => String(tree.dir)),
    starterFolder: (name) => existsSync(path.join(ROOT, 'starter/.claude/skills', name)),
    starterClaude: read('starter/CLAUDE.kit.md'),
    developers: Object.fromEntries(DEVELOPERS.map((file) => [file, read(file)])),
  };
}

/** Where the first numbered step that holds `mark` starts; -1 when there is none. */
export function stepStart(text: string, mark: string): number {
  const starts = [...text.matchAll(/^(?:#{2,3} )?\d+\. /gm)].map(({ index }) => index);
  return starts.find((start, i) => text.slice(start, starts[i + 1]).includes(mark)) ?? -1;
}

/** The names that `source` exports. */
export function exportsOf(source: string): string[] {
  const file = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  return file.statements.flatMap((statement) => {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      return clause && ts.isNamedExports(clause) ? clause.elements.map((element) => element.name.text) : [];
    }
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
    if (!modifiers.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) return [];
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map((declaration) => declaration.name.getText(file));
    }
    return ts.isFunctionDeclaration(statement) && statement.name ? [statement.name.text] : [];
  });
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

/**
 * What is wrong with a trial task file: two to `most` tasks, the five labels of the recipe, one that must not load.
 * Only the skill `design` asks for more than three (spec design-skill, AC-9).
 */
export function taskFileProblems(text: string, most = 3): string[] {
  const tasks = text.split(/^## (?=\d+\. )/m).slice(1);
  const count = tasks.length >= 2 && tasks.length <= most ? [] : [`${String(tasks.length)} tasks`];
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
