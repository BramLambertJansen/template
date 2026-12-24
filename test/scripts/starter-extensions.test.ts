import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { assemble, AssembleError, plan } from '../../scripts/kit/starter-assemble.mjs';
import { checkReadingLines, extensionReaders } from '../../scripts/kit/starter-extensions.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Spec app-extensions: the assembly stops when a kit skill or agent does not read the extension of the app.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/x/SKILL.md';
const AGENT = '.claude/agents/y.md';
const REPO_FILE = '.claude/repo.md';

const SHARED_LINE =
  'For each skill you follow, also read `docs/app-skills/<skill>.md`: what this app adds. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.';

const ownLine = (name: string) =>
  `Also read \`docs/app-skills/${name}.md\` with your first reads: what this app adds to this text. Not there: go on without a word. Limits: "App rules" in \`CLAUDE.kit.md\`.`;

const skill = (...lines: string[]) => `---\nname: x\n---\n\n# X\n\n${lines.join('\n\n')}\n`;
const agent = (...lines: string[]) => `---\nname: y\n---\n\nYou are y.\n\n${lines.join('\n\n')}\n`;
const SHARED_SKILL = skill('Read [`.claude/repo.md`](../../repo.md), the repo file, first.', 'Then work.');

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-extensions-'));
  dirs.push(dir);
  return dir;
}

/** A small repo: `files` are manifest files, `overlays` stand under starter/ by their place in the app. */
function fakeRepo(files: Record<string, string>, overlays: Record<string, string> = {}): string {
  const repo = tmp();
  const all = {
    '.kit/starter.json': JSON.stringify({ files: ['core/a.ts', ...Object.keys(files)], classes: { kit: ['**'] } }),
    'core/a.ts': 'a',
    ...files,
    ...Object.fromEntries(Object.entries(overlays).map(([rel, text]) => [`starter/${rel}`, text])),
  };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    writeFileSync(path.join(repo, rel), text);
  }
  return repo;
}

/** The message of the `AssembleError` that `run` throws; '' when it throws nothing. */
function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof AssembleError) return error.message;
    throw error;
  }
  return '';
}

/** Assembles `repo` and tells what stopped it and whether a file was written. */
function assembly(repo: string): { message: string; written: boolean } {
  const target = path.join(tmp(), 'out');
  const message = refusal(() => assemble(target, { repo }));
  return { message, written: existsSync(path.join(target, 'core/a.ts')) };
}

const PASSES = { message: '', written: true };

describe('the reading line', () => {
  test.each([
    ['a skill without the line and without the link', SKILL, skill('Then work.')],
    ['a skill with the line of another skill', SKILL, skill(ownLine('z'))],
    ['a skill whose link to the repo file is not its first line', SKILL, skill('Work.', 'See [it](../../repo.md).')],
    ['an agent without the line', AGENT, agent('Then work.')],
    ['an agent with the line of another agent', AGENT, agent(ownLine('x'))],
  ])('app-extensions/AC-5: %s stops the assembly and nothing is written', (_case, file, text) => {
    const repoFile = { [REPO_FILE]: `# Repo file\n\n${SHARED_LINE}\n` };
    const right = file === SKILL ? skill(ownLine('x')) : agent(ownLine('y'));
    const stopped = assembly(fakeRepo({ [file]: text }, repoFile));
    const fixed = assembly(fakeRepo({ [file]: right }, repoFile));

    expect(stopped.message).toContain(file);
    expect([stopped.written, fixed.written]).toStrictEqual([false, true]);
  });

  test('app-extensions/AC-5: with the line both pass, and the text that lands counts', () => {
    const withLines = { [SKILL]: skill(ownLine('x')), [AGENT]: agent(ownLine('y')) };
    const without = { [SKILL]: skill('Then work.'), [AGENT]: agent('Then work.') };

    expect(assembly(fakeRepo(withLines))).toStrictEqual(PASSES);
    expect(assembly(fakeRepo(without, withLines))).toStrictEqual(PASSES);
    expect(refusal(() => plan(fakeRepo(withLines, without)))).toContain(SKILL);
  });

  test('app-extensions/AC-5: one error names every file at fault', () => {
    const files = new Map([
      [SKILL, skill('Then work.')],
      [AGENT, agent('Then work.')],
      ['.claude/agents/right.md', agent(ownLine('right'))],
    ]);
    const message = refusal(() => {
      checkReadingLines(files);
    });

    expect(message).toContain(SKILL);
    expect(message).toContain(AGENT);
    expect(message.includes('right.md')).toBe(false);
  });

  test('app-extensions/AC-6: a shared skill stops the assembly when the repo file lacks its line', () => {
    const lacking = assembly(fakeRepo({ [SKILL]: SHARED_SKILL }, { [REPO_FILE]: '# Repo file\n\n## Facts\n' }));
    const present = assembly(
      fakeRepo({ [SKILL]: SHARED_SKILL }, { [REPO_FILE]: `# Repo file\n\n${SHARED_LINE}\n\n## Facts\n` }),
    );

    expect(lacking.message).toContain(REPO_FILE);
    expect(lacking.written).toBe(false);
    expect(present).toStrictEqual(PASSES);
  });

  test('app-extensions/AC-6: a shared skill stops the assembly when the app has no repo file', () => {
    const { message, written } = assembly(fakeRepo({ [SKILL]: SHARED_SKILL }));

    expect(message).toContain(REPO_FILE);
    expect(written).toBe(false);
  });
});

describe('the place of the line', () => {
  test.each([
    ['at the end of the skill', SKILL, (line: string) => `${skill('Then work.')}\n## Last\n\n${line}\n`],
    ['in a code fence', SKILL, (line: string) => skill(`\`\`\`text\n${line}\n\`\`\``)],
    ['in a comment', SKILL, (line: string) => skill(`<!--\n${line}\n-->`)],
    ['in a comment that opens behind text', SKILL, (line: string) => skill(`Work. <!--\n${line}\n-->`)],
    ['as the fourth paragraph', SKILL, (line: string) => skill('One.', 'Two.', 'Three.', line)],
    ['at the end of the agent', AGENT, (line: string) => `${agent('Then work.')}\n## Last\n\n${line}\n`],
  ])('app-extensions/AC-5: the line %s counts as missing', (_case, file, text) => {
    const name = file === SKILL ? path.basename(path.dirname(SKILL)) : path.basename(AGENT, '.md');

    expect(
      refusal(() => {
        checkReadingLines(new Map([[file, text(ownLine(name))]]));
      }),
    ).toContain(file);
  });

  test('app-extensions/AC-6: the line of the repo file under a heading counts as missing', () => {
    const files = (repoFile: string) =>
      new Map([
        [SKILL, SHARED_SKILL],
        [REPO_FILE, repoFile],
      ]);
    const check = (repoFile: string) =>
      refusal(() => {
        checkReadingLines(files(repoFile));
      });

    expect(check(`# Repo file\n\n## Facts\n\n${SHARED_LINE}\n`)).toContain(REPO_FILE);
    expect(check(`# Repo file\n\nIntroduction.\n\n${SHARED_LINE}\n\n## Facts\n`)).toBe('');
  });

  test.each([
    ['that links to another file', skill('Read [the guide](../../guide.md) first.')],
    ['with the link in a comment', skill('<!-- Read [it](../../repo.md) first. -->', 'Then work.')],
    ['with the title and the link in a fence', '```md\n# X\n\nRead [it](../../repo.md) first.\n```\n\nThen work.\n'],
    ['with the title and the link in a comment', '<!--\n# X\n\nRead [it](../../repo.md) first.\n-->\n\nThen work.\n'],
  ])('app-extensions/AC-5: a first line %s is no reading line', (_case, text) => {
    const files = new Map([
      [SKILL, text],
      [REPO_FILE, `# Repo file\n\n${SHARED_LINE}\n`],
    ]);

    expect(
      refusal(() => {
        checkReadingLines(files);
      }),
    ).toContain(SKILL);
  });
});

describe('the readers', () => {
  test.each([
    [
      'a skill and an agent with one name',
      ['.claude/skills/same/SKILL.md', '.claude/agents/same.md'],
      /same(\/SKILL)?\.md/,
    ],
    ['a skill app-x', ['.claude/skills/app-x/SKILL.md'], /\.claude\/skills\/app-x\/SKILL\.md/],
    ['a skill _x', ['.claude/skills/_x/SKILL.md'], /\.claude\/skills\/_x\/SKILL\.md/],
    ['an agent in a subfolder', ['.claude/agents/sub/z.md'], /\.claude\/agents\/sub\/z\.md/],
    ['a skill in a subfolder', ['.claude/skills/a/b/SKILL.md'], /\.claude\/skills\/a\/b\/SKILL\.md/],
    ['an agent with a capital', ['.claude/agents/Big.md'], /\.claude\/agents\/Big\.md/],
  ])('app-extensions/AC-7: %s is refused with the file in the message', (_case, paths, named) => {
    expect(refusal(() => extensionReaders(paths))).toMatch(named);
  });

  test('app-extensions/AC-7: the readers are the SKILL.md files and the agents, each with its name', () => {
    const paths = [
      '.claude/skills/new-route/SKILL.md',
      '.claude/skills/new-route/detail.md',
      '.claude/agents/reviewer.md',
      '.claude/repo.md',
      'docs/agents/other.md',
    ];

    expect(extensionReaders(paths)).toEqual(
      expect.arrayContaining([
        { name: 'new-route', file: '.claude/skills/new-route/SKILL.md' },
        { name: 'reviewer', file: '.claude/agents/reviewer.md' },
      ]),
    );
    expect(extensionReaders(paths)).toHaveLength(2);
  });

  test.skipIf(!inTemplate(ROOT))(
    'app-extensions/AC-8: the names of the readers are exactly the names in CLAUDE.kit.md',
    () => {
      const { copy, overlay, classes } = plan(ROOT);
      const over = overlay.find(({ to }) => to === 'CLAUDE.kit.md');
      const from = over?.from ?? (copy.includes('CLAUDE.kit.md') ? 'CLAUDE.kit.md' : undefined);
      const kit = from === undefined ? '' : readFileSync(path.join(ROOT, from), 'utf8');
      // The list in CLAUDE.kit.md is written apart from the scan, so a reader that the scan misses is red.
      const section = (title: string) => kit.split(/^## /m).find((part) => part.startsWith(title)) ?? '';
      const body = (title: string) => section(title).split('\n').slice(1).join('\n').trim();
      const named = (text: string) =>
        [
          ...new Set(
            [...text.matchAll(/`([^`]+)`/g)].flatMap(([, span = '']) => (/^[a-z0-9-]+$/.test(span) ? span : [])),
          ),
        ].sort();
      const skills = named(body('Skills').split('\n\n')[0] ?? '');
      const agents = named(body('Agents').split(/\n(?=- )/)[0] ?? '');
      const readers = extensionReaders([...classes.keys()]);
      const namesOf = (dir: string) =>
        readers
          .filter(({ file }) => file.startsWith(dir))
          .map(({ name }) => name)
          .sort();

      expect(skills).toContain('spec');
      expect(agents).toContain('reviewer');
      expect({ skills: namesOf('.claude/skills/'), agents: namesOf('.claude/agents/') }).toStrictEqual({
        skills,
        agents,
      });
    },
  );
});
