import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { CODESPAN } from '../../scripts/kit/markdown.mjs';
import { receptRolhekViolations } from '../../scripts/kit/recept-rolhek.mjs';
import { manifestFiles, manifestRules, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Spec shared-skills/AC-1 to AC-8: a skill that template and starter share is one file, with one repo file per repository.
const ROOT = path.join(import.meta.dirname, '../..');
const REPO_FILE = '.claude/repo.md';
const STARTER_REPO_FILE = 'starter/.claude/repo.md';
const INTAKE = '.claude/skills/intake/SKILL.md';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The files of the shared skills: each `trees` entry `.claude/skills/<name>` of the manifest. */
function sharedSkillFiles(): string[] {
  const manifest: unknown = JSON.parse(read('.kit/starter.json'));
  const dirs = manifestRules(manifest)
    .trees.map((tree) => String(tree.dir))
    .filter((dir) => /^\.claude\/skills\/[^/]+$/.test(dir));
  return manifestFiles(ROOT).filter((file) => dirs.some((dir) => file.startsWith(`${dir}/`)));
}

/** Each line with whether it is a fence delimiter or inside a fence. */
function marked(text: string): { line: string; delimiter: boolean; fenced: boolean }[] {
  let fenced = false;
  return text.split('\n').map((line) => {
    const delimiter = line.trimStart().startsWith('```');
    const inside = fenced || delimiter;
    if (delimiter) fenced = !fenced;
    return { line, delimiter, fenced: inside };
  });
}

const prose = (text: string) =>
  marked(text)
    .filter(({ fenced }) => !fenced)
    .map(({ line }) => line)
    .join('\n');

const codeSpans = (text: string) => [...text.matchAll(CODESPAN)].map(([span]) => span.replace(/^`+|`+$/g, '').trim());

/** AC-2: the references to the rulebook of the template. */
function templateRefs(text: string): string[] {
  const patterns = [/feiten\.mjs/g, /\bR-[A-Z]+-\d+/g, /\bframework §/gi];
  return patterns.flatMap((pattern) => [...text.matchAll(pattern)].map(([found]) => found));
}

/** AC-3: the paths in code spans that one of the two repositories does not have. */
function missingPaths(text: string, has: { template: (p: string) => boolean; starter: (p: string) => boolean }) {
  return codeSpans(prose(text))
    .filter((span) => span.includes('/') && !/\s|<[^>]*>/.test(span))
    .filter((span) => !has.template(span) || !has.starter(span));
}

interface Repos {
  scripts: { template: string[]; starter: string[] };
  hasFile: (file: string) => boolean;
  oneSided: string[];
}

/** AC-8: `pnpm` scripts, `node` script files and skill names that do not hold in both repositories. */
function oneRepoOnly(text: string, { scripts, hasFile, oneSided }: Repos): string[] {
  const spans = codeSpans(prose(text));
  const fencedLines = marked(text).filter(({ fenced, delimiter }) => fenced && !delimiter);
  const fenced = fencedLines.map(({ line }) => line);
  const code = [...spans, ...fenced].join('\n');
  const inFences = fenced.flatMap((line) => codeSpans(line));
  const pnpm = [...code.matchAll(/\bpnpm +(?:run +)?([a-z][\w:.-]*\w)/g)]
    .map((match) => match[1] ?? '')
    .filter((script) => !['exec', 'install', 'add', 'dlx', 'view'].includes(script))
    .filter((script) => !scripts.template.includes(script) || !scripts.starter.includes(script));
  const node = [...code.matchAll(/\bnode +(?:-[^\s]+ +)*([\w./-]+\.(?:mjs|cjs|js|ts))\b/g)]
    .map((match) => match[1] ?? '')
    .filter((file) => !hasFile(file));
  const skills = [...spans, ...inFences].filter((span) => oneSided.includes(span.replace(/^\//, '')));
  return [...pnpm.map((script) => `pnpm ${script}`), ...node, ...skills];
}

/** AC-4: what is wrong with the form of the `SKILL.md` at `file`. */
function formProblems(file: string, text: string): string[] {
  const lines = text.split('\n');
  const title = lines.findIndex((line) => line.startsWith('# '));
  const first = title === -1 ? '' : (lines.slice(title + 1).find((line) => line.trim() !== '') ?? '');
  const links = [...first.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? '');
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return [
    ...(/\bRead\b/.test(first) ? [] : ['the first line has no "Read"']),
    ...(links.some((link) => path.posix.join(path.posix.dirname(file), link) === REPO_FILE)
      ? []
      : ['the first line has no link to the repo file']),
    ...(/^allowed-tools:/m.test(frontmatter) ? ['allowed-tools'] : []),
    ...(/!`/.test(text) || /^\s*```!/m.test(text) ? ['inline command'] : []),
  ];
}

/** Every finding of `check` over the shared files that end in `suffix`, prefixed with the file. */
function findings(files: string[], suffix: string, check: (file: string, text: string) => string[]) {
  return files
    .filter((file) => file.endsWith(suffix))
    .flatMap((file) => check(file, read(file)).map((found) => `${file}: ${found}`));
}

function packageScripts(file: string): string[] {
  const json: unknown = JSON.parse(read(file));
  if (typeof json !== 'object' || json === null || !('scripts' in json)) return [];
  return typeof json.scripts === 'object' && json.scripts !== null ? Object.keys(json.scripts) : [];
}

/** The paths of the assembled starter. */
const starterPaths = () => [...plan(ROOT).classes.keys()];

/** Whether `file` (or, as a directory, something under it) is among the paths of the starter. */
function inStarter(paths: string[], file: string): boolean {
  const dir = file.endsWith('/') ? file : `${file}/`;
  return paths.some((p) => p === file || p.startsWith(dir));
}

/** The names of the skills with a `SKILL.md` below `dir`. */
const skillDirs = (dir: string) =>
  readdirSync(path.join(ROOT, dir)).filter((name) => existsSync(path.join(ROOT, dir, name, 'SKILL.md')));

/** The skills that only one of the template and the assembled starter has. */
function oneSidedSkills(paths: string[]): string[] {
  const template = skillDirs('.claude/skills');
  const starter = paths.flatMap((p) => /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(p)?.[1] ?? []);
  return [...template, ...starter].filter((name) => !template.includes(name) || !starter.includes(name));
}

describe('shared skills', () => {
  test.skipIf(!inTemplate(ROOT))(
    'shared-skills/AC-1: the starter gets each shared skill unchanged and its own repo file',
    () => {
      const files = sharedSkillFiles();
      const { copy, overlay, classes } = plan(ROOT);
      const changed = files.filter(
        (file) => !copy.includes(file) || classes.get(file) !== 'kit' || overlay.some(({ to }) => to === file),
      );
      const repoFile = overlay.filter(({ to }) => to === REPO_FILE).map(({ from }) => from);

      expect(files).toContain(INTAKE);
      expect(changed).toStrictEqual([]);
      expect(repoFile).toStrictEqual([STARTER_REPO_FILE]);
      expect(classes.get(REPO_FILE)).toBe('kit');
    },
  );

  test('shared-skills/AC-2: no shared skill or starter repo file names the rulebook of the template', () => {
    const bad = 'Run `node scripts/kit/feiten.mjs specs` (R-WORK-20, Framework §8).';
    expect(templateRefs(bad)).toStrictEqual(['feiten.mjs', 'R-WORK-20', 'Framework §']);
    expect(templateRefs('See ADR 0107, decision 12, and "Stop rules" in the repo file.')).toStrictEqual([]);

    const files = sharedSkillFiles();
    const scanned = [...files, STARTER_REPO_FILE];

    expect(files).toContain(INTAKE);
    expect(findings(scanned, '', (_file, text) => templateRefs(text))).toStrictEqual([]);
  });

  test.skipIf(!inTemplate(ROOT))(
    'shared-skills/AC-3: every path in a shared skill exists in the template and in the starter',
    () => {
      const has = {
        template: (p: string) => p !== 'only/starter.md',
        starter: (p: string) => p !== 'only/template.md',
      };
      const bad = 'See `only/starter.md` and `only/template.md`.';
      const good = 'See `both/a.md`, `node only/template.md`, `docs/<name>.md`.\n```text\n`only/template.md`\n```';
      expect(missingPaths(bad, has)).toStrictEqual(['only/starter.md', 'only/template.md']);
      expect(missingPaths(good, has)).toStrictEqual([]);

      const files = sharedSkillFiles();
      const paths = starterPaths();
      const real = {
        template: (p: string) => existsSync(path.join(ROOT, p)),
        starter: (p: string) => inStarter(paths, p),
      };

      expect(files).toContain(INTAKE);
      expect(findings(files, '.md', (_file, text) => missingPaths(text, real))).toStrictEqual([]);
    },
  );

  test('shared-skills/AC-4: every shared skill reads the repo file first and runs nothing inline', () => {
    const file = '.claude/skills/x/SKILL.md';
    const good = '---\nname: x\n---\n\n# X\n\nRead [the repo file](../../repo.md) first.\n';
    const bad = '---\nallowed-tools: Bash\n---\n\n# X\n\nSee [it](../repo.md).\n\n!`ls`\n';
    expect(formProblems(file, good)).toStrictEqual([]);
    expect(formProblems(file, `${good}\n\`\`\`!\nls\n\`\`\`\n`)).toStrictEqual(['inline command']);
    expect(formProblems(file, bad)).toStrictEqual([
      'the first line has no "Read"',
      'the first line has no link to the repo file',
      'allowed-tools',
      'inline command',
    ]);

    const files = sharedSkillFiles();

    expect(files).toContain(INTAKE);
    expect(findings(files, '/SKILL.md', formProblems)).toStrictEqual([]);
  });

  test('shared-skills/AC-5: both repo files have the headings the shared skills point to', () => {
    const files = sharedSkillFiles();
    const skillText = files.map(read).join(' ').replace(/\s+/g, ' ');
    const pointers = [...skillText.matchAll(/"([^"]+)" in the repo file/g)].map((match) => match[1] ?? '');
    const parts = [REPO_FILE, STARTER_REPO_FILE].map((file) =>
      prose(read(file))
        .split(/^## /m)
        .slice(1)
        .map((part) => ({ heading: part.split('\n')[0]?.trim() ?? '', body: part.split('\n').slice(1).join('') })),
    );
    const [template = [], starter = []] = parts.map((list) => list.map(({ heading }) => heading));

    expect(files).toContain(INTAKE);
    expect(template).not.toHaveLength(0);
    expect(starter).toStrictEqual(template);
    expect([...template].sort()).toStrictEqual([...new Set(pointers)].sort());
    expect(parts.flat().filter(({ body }) => body.trim() === '')).toStrictEqual([]);
    // CHANGED (build-skills, "Where a difference goes"): the limit is 2048, was 1536.
    expect(Buffer.byteLength(read(REPO_FILE))).toBeLessThanOrEqual(2048);
    expect(Buffer.byteLength(read(STARTER_REPO_FILE))).toBeLessThanOrEqual(2048);
  });

  test('shared-skills/AC-6: only spec stands in both skill folders', () => {
    const starter = skillDirs('starter/.claude/skills');
    const both = skillDirs('.claude/skills').filter((name) => starter.includes(name));

    expect(both).toStrictEqual(['spec']);
  });

  test('shared-skills/AC-7: the recipe check reports a refused command in the repo file', () => {
    const command = 'git push -u origin HEAD';
    const report = (file: string) => {
      const sources = ['.claude/gates.json', '.claude/settings.json', file];
      const textOf = (name: string) => (name === file ? `Run \`${command}\`.` : read(name));
      return receptRolhekViolations(sources, textOf).map(({ key }) => key);
    };
    const skill = '.claude/skills/x/SKILL.md';

    expect(report(skill)).toStrictEqual([`docs:recept-rolhek:${skill}:${command}`]);
    expect(report(REPO_FILE)).toStrictEqual([`docs:recept-rolhek:${REPO_FILE}:${command}`]);
  });

  test.skipIf(!inTemplate(ROOT))(
    'shared-skills/AC-8: scripts and skill names in a shared skill hold in both repositories',
    () => {
      const made: Repos = {
        scripts: { template: ['both', 'mine'], starter: ['both'] },
        hasFile: (file) => file === 'scripts/both.mjs',
        oneSided: ['only-here'],
      };
      const bad = 'Skill `only-here`, `pnpm mine`.\n```bash\nnode scripts/mine.mjs\n```';
      const good = 'Skill `spec`, `pnpm both`, pnpm in prose.\n```bash\nnode scripts/both.mjs\n```';
      expect(oneRepoOnly(bad, made)).toStrictEqual(['pnpm mine', 'scripts/mine.mjs', 'only-here']);
      expect(oneRepoOnly(good, made)).toStrictEqual([]);

      const files = sharedSkillFiles();
      const paths = starterPaths();
      const real: Repos = {
        scripts: { template: packageScripts('package.json'), starter: packageScripts('starter/package.json') },
        hasFile: (file) => existsSync(path.join(ROOT, file)) && paths.includes(file),
        oneSided: oneSidedSkills(paths),
      };

      expect(files).toContain(INTAKE);
      expect(findings(files, '.md', (_file, text) => oneRepoOnly(text, real))).toStrictEqual([]);
    },
  );
});
