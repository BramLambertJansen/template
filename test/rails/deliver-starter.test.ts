import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { padNiveau } from '../../rails/hooks/lib/padtabel.mjs';
import { CODESPAN, HEK, sluitHek } from '../../scripts/kit/markdown.mjs';
import { receptRolhekViolations } from '../../scripts/kit/recept-rolhek.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { decide } from '../../starter/hooks/guard.mjs';

// Spec deliver/AC-12 to AC-17 and AC-19 to AC-21: the app gets the shared core and its own four detail files, and what
// those files say holds in an app.
const ROOT = path.join(import.meta.dirname, '../..');
const DIR = '.claude/skills/deliver';
const CORE = `${DIR}/SKILL.md`;
const DETAILS = ['pull-request.md', 'landing.md', 'cleanup.md', 'lessons.md'];
const TEMPLATE_FILES = [CORE, ...DETAILS.map((name) => `${DIR}/${name}`)];
const APP_FILES = DETAILS.map((name) => `starter/${DIR}/${name}`);
const CLOSING = 'Workflow clean; start a new session for new work.';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const app = (name: string) => read(`starter/${DIR}/${name}`);

/** One line of text, so that a key word match does not depend on where a line wraps. */
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The text under `## heading`; '' when the heading is absent. */
function section(text: string, heading: string): string {
  const part = text.split(/^## /m).find((found) => found.startsWith(`${heading}\n`)) ?? '';
  return part.split('\n').slice(1).join('\n');
}

/** The code spans outside fences and the lines inside fences. */
function code(text: string): { spans: string[]; lines: string[] } {
  const lines: string[] = [];
  const outside: string[] = [];
  let open: string | null = null;
  for (const line of text.split('\n')) {
    if (open === null) {
      open = HEK.exec(line)?.[1] ?? null;
      if (open === null) outside.push(line);
    } else if (sluitHek(line, open)) open = null;
    else lines.push(line.trim());
  }
  const spans = [...outside.join('\n').matchAll(CODESPAN)].map(([span]) => flat(span.replace(/^`+|`+$/g, '')));
  return { spans, lines };
}

/** AC-14: the commands of a text, each placeholder filled in. */
function commands(text: string): string[] {
  const { spans, lines } = code(text);
  return [...spans, ...lines]
    .filter((line) => /^(git|gh|pnpm|node|rm|scripts\/)[ /]/.test(line) || line.startsWith('scripts/'))
    .map((line) => line.replace(/<[^>]+>/g, '1'));
}

/** Whether the guard of the app refuses the command for the main session. */
function refused(command: string): boolean {
  const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };
  return decide({ tool_name: 'Bash', tool_input: { command } }, env).deny.length > 0;
}

interface Assembled {
  paths: string[];
  scripts: string[];
  templateSkills: string[];
}

function assembled(): Assembled {
  const paths = [...plan(ROOT).classes.keys()];
  const json: unknown = JSON.parse(read('starter/package.json'));
  const listed = typeof json === 'object' && json !== null && 'scripts' in json ? json.scripts : null;
  const scripts = typeof listed === 'object' && listed !== null ? Object.keys(listed) : [];
  const skills = readdirSync(path.join(ROOT, '.claude/skills'));
  return { paths, scripts, templateSkills: skills };
}

/** AC-13: whether a code span is a path without a placeholder; a git ref such as `origin/main` is none. */
const isPath = (span: string) =>
  !/[\s<>{}$*…"']/.test(span) && !span.startsWith('origin/') && /\/|\.(md|mjs|json|sh|ya?ml|toml)$/.test(span);

/** AC-13: what a file of the app names that the assembled app does not have. */
function unknownInApp(text: string, { paths, scripts, templateSkills }: Assembled): string[] {
  const { spans, lines } = code(text);
  const all = [...spans, ...lines].join('\n');
  const has = (file: string) => paths.some((p) => p === file || p.startsWith(`${file.replace(/\/$/, '')}/`));
  const skill = (name: string) => has(`.claude/skills/${name}/SKILL.md`);
  const rulebook = [...text.matchAll(/feiten\.mjs|\bR-[A-Z]+-\d+|\bframework (§|chapter)/gi)].map(([found]) => found);
  const relative = [...text.matchAll(/\]\((?!https?:)([^)#\s]+)/g)].map((match) =>
    path.posix.join(DIR, match[1] ?? ''),
  );
  const files = [...spans.filter(isPath), ...relative].filter((file) => !has(file));
  const scriptFiles = [...all.matchAll(/\bnode +(?:-\S+ +)*([\w./-]+\.(?:mjs|cjs|js|ts))\b/g)]
    .map((match) => match[1] ?? '')
    .filter((file) => !has(file));
  const pnpm = [...all.matchAll(/\bpnpm +(?:run +)?([a-z][\w:.-]*\w)/g)]
    .map((match) => match[1] ?? '')
    .filter((name) => !['exec', 'install'].includes(name) && !scripts.includes(name))
    .map((name) => `pnpm ${name}`);
  const named = [...text.matchAll(/\bskills? +`\/?([a-z][\w-]*)`/gi)].map((match) => match[1] ?? '');
  const templateOnly = spans.map((span) => span.replace(/^\//, '')).filter((span) => templateSkills.includes(span));
  const skills = [...new Set([...named, ...templateOnly])]
    .filter((name) => !skill(name))
    .map((name) => `skill ${name}`);
  return [...rulebook, ...files, ...scriptFiles, ...pnpm, ...skills];
}

describe('deliver: the assembly of the app', () => {
  test.skipIf(!inTemplate(ROOT))(
    'deliver/AC-12: the app gets the core unchanged and its own four detail files, all of class kit',
    () => {
      const { copy, overlay, classes } = plan(ROOT);
      const overlaysTo = (to: string) => overlay.filter((file) => file.to === to).map(({ from }) => from);

      expect(copy).toContain(CORE);
      expect(overlaysTo(CORE)).toStrictEqual([]);
      for (const name of DETAILS) {
        expect(copy).not.toContain(`${DIR}/${name}`);
        expect(overlaysTo(`${DIR}/${name}`)).toStrictEqual([`starter/${DIR}/${name}`]);
      }
      expect(TEMPLATE_FILES.filter((file) => classes.get(file) !== 'kit')).toStrictEqual([]);
    },
  );
});

describe('deliver: the files of the app', () => {
  test.skipIf(!inTemplate(ROOT))(
    'deliver/AC-13: everything the four files of the app name exists in the assembled app',
    () => {
      const made: Assembled = { paths: ['docs/a.md'], scripts: ['pr:merge'], templateSkills: ['intake'] };
      const bad =
        'See `docs/b.md`, skill `nope`, `intake`, `pnpm meting`, `node scripts/x.mjs` (R-WORK-1, feiten.mjs).';
      const good = 'See `docs/a.md`, `origin/main`, `docs/<name>.md`, `pnpm pr:merge <nr>`.';
      expect(unknownInApp(bad, made)).toStrictEqual([
        'R-WORK-1',
        'feiten.mjs',
        'docs/b.md',
        'scripts/x.mjs',
        'pnpm meting',
        'skill nope',
        'skill intake',
      ]);
      expect(unknownInApp(good, made)).toStrictEqual([]);

      const real = assembled();

      expect(APP_FILES.filter((file) => read(file) === '')).toStrictEqual([]);
      expect(
        APP_FILES.flatMap((file) => unknownInApp(read(file), real).map((found) => `${file}: ${found}`)),
      ).toStrictEqual([]);
    },
  );

  test('deliver/AC-14: the guard of the app refuses no command of the four files', () => {
    expect(refused('gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/x"')).toBe(true);
    expect(refused('gh pr merge 1')).toBe(true);

    const found = APP_FILES.flatMap((file) => commands(read(file)));

    expect(found).toContain('git push origin HEAD');
    expect(found).toContain('pnpm pr:merge 1');
    expect(found.filter(refused)).toStrictEqual([]);
  });

  test('deliver/AC-15: "landing.md" of the app points to the two places and lands only with the script', () => {
    const text = flat(app('landing.md'));

    expect(text).toMatch(/"Merging"[^.]{0,30}`CLAUDE\.kit\.md`|`CLAUDE\.kit\.md`[^.]{0,30}"Merging"/);
    expect(text).toContain('`docs/landing-boundary.md`');
    expect(text).toMatch(/\bonly\b[^.]*`pnpm pr:merge <nr>`|`pnpm pr:merge <nr>`[^.]*\bonly\b/i);
    expect(text).toMatch(/\breview\w*\b[^.]*\bexactly the head\b/i);
  });

  test('deliver/AC-16: "cleanup.md" of the app cleans up only after the landing and leaves the remote branch', () => {
    const text = flat(app('cleanup.md'));

    expect(text).toMatch(/\bonly\b[^.]*(`merged_at`|\blanded\b)/i);
    expect(text).toContain('`merged_at`');
    const second = /(?<= )2\. .*?(?= 3\. )/.exec(text)?.[0] ?? '';
    expect(second).toMatch(/^2\. Stop and force nothing when `git status --porcelain` shows anything/);
    for (const word of [/\bnever[ -]committed\b/i, /\bunpushed\b/i]) {
      expect(second).toMatch(word);
    }
    expect(text).toMatch(/`git ls-remote --heads origin <[^>`]+>`/);
    expect(text).toMatch(/\b(it stays|stays|leave it|is left)\b/i);
    expect(text).toMatch(/\bnamed?\b[^.]*\breport\b|\breport\b[^.]*\bname[sd]?\b/i);
  });

  test('deliver/AC-17: "cleanup.md" of both repositories ends with the closing sentence', () => {
    const lastLine = (file: string) => read(file).trimEnd().split('\n').at(-1) ?? '';

    expect(lastLine(`${DIR}/cleanup.md`)).toContain(CLOSING);
    expect(lastLine(`starter/${DIR}/cleanup.md`)).toContain(CLOSING);
  });
});

describe('deliver: checks and names', () => {
  test('deliver/AC-19: the recipe check reports a refused command in a detail file, as in a SKILL.md', () => {
    const command = 'git push -u origin HEAD';
    const report = (file: string) => {
      const sources = ['.claude/gates.json', '.claude/settings.json', file];
      const textOf = (name: string) => (name === file ? `Run \`${command}\`.` : read(name));
      return receptRolhekViolations(sources, textOf).map(({ key }) => key);
    };
    const skill = '.claude/skills/x/SKILL.md';
    const detail = '.claude/skills/x/landing.md';

    expect(report(skill)).toStrictEqual([`docs:recept-rolhek:${skill}:${command}`]);
    expect(report(detail)).toStrictEqual([`docs:recept-rolhek:${detail}:${command}`]);
  });

  test('deliver/AC-20: no file of the skill is one the agent may land', () => {
    const gates: unknown = JSON.parse(read('.claude/gates.json'));
    const open = { paden: { '**': { besluit: 'agent' } } };
    const files = [...TEMPLATE_FILES, ...APP_FILES];

    expect(files).toHaveLength(9);
    expect(files.filter((file) => padNiveau(file, open).besluit !== 'agent')).toStrictEqual([]);
    expect(files.filter((file) => padNiveau(file, gates).besluit === 'agent')).toStrictEqual([]);
  });

  test('deliver/AC-21: the skill list of the starter and the repo file name "deliver"', () => {
    expect(section(read('starter/CLAUDE.kit.md'), 'Skills (`.claude/skills/`)')).toContain('`deliver`');
    expect(section(read('.claude/repo.md'), 'Pull request')).toContain('`deliver`');
  });
});
