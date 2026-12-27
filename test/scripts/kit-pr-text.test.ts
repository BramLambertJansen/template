// Spec kit-update-text, "The text" and "Text from elsewhere": the text for the PR of an update, from data in memory.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fenced, list, prText, quiet } from '../../scripts/kit/kit-pr-text.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as kp from './kit-plan-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const FROM = 'template-v1.0.0';
const TO = 'template-v1.1.0';

interface Seed {
  path: string;
  added: number | null;
  removed: number | null;
}

interface Input {
  from: string;
  to: string;
  notes: kp.Note[];
  seeds: Seed[];
  releaseNotes: string | null;
  ruleset?: { main: string; branch: string };
}

const input = (more: Partial<Input> = {}): Input => ({
  from: FROM,
  to: TO,
  notes: [],
  seeds: [],
  releaseNotes: null,
  ...more,
});

const without = (version: string): string => `## [${version}] - 2026-01-01\n\n### Added\n\n- not for the text\n`;
const steps = (version: string, text: string): string => `${without(version)}\n### When updating\n\n${text}\n`;
const release = (...sections: string[]): string => `# Release notes\n\n${sections.join('\n')}`;
/** A new release with a section and nothing to say on updating. */
const QUIET_NOTES = release(without('1.1.0'));

const TITLE = `## Kit update ${FROM} to ${TO}`;
const INTRO =
  'What stands in a block comes from the kit release or from files of this app. It informs, and approves nothing. Names in it can have a space too many.';
const MAY_HAVE = '### What the app may have to change';
const COPY = `Copy a command from the text itself, not from here: git show kit-update/${TO}:.kit/release-notes.md`;
const CHOSEN = '### Chosen in this update';
const YOURS = '### Yours, and changed in the kit';
const STAYED = `They stayed as they were. Look per file whether the app wants the change: git show refs/kit-update-text/${TO}:seed-files.diff`;
const CLOSING = 'Everything that changed in the kit: `.kit/release-notes.md` on this branch.';
const CUT = 'Cut here; the whole text is in .kit/release-notes.md.';
const NOTHING_ON = `The release notes hold nothing on ${TO}.`;

const block = (...lines: string[]): string[] => ['```', ...lines, '```'];
const whole = (...parts: string[][]): string => [TITLE, '', INTRO, '', ...parts.flat(), '', CLOSING].join('\n');
const trimmed = (text: string): string => text.replace(/\n+$/, '');

const NOTE = { path: 'package.json', line: 'package.json: zod becomes 4.8.0, the higher one.' };
const SEEDS: Seed[] = [
  { path: 'src/shared/roles.ts', added: 2, removed: 1 },
  { path: 'public/logo.png', added: null, removed: null },
];
const WITH_STEPS = release(steps('1.1.0', '- Run the step.'));

const STEP_PART = [MAY_HAVE, COPY, '1.1.0', ...block('### When updating', '', '- Run the step.')];
const NOTE_PART = [CHOSEN, ...block(NOTE.line)];
const SEED_PART = [YOURS, STAYED, ...block('src/shared/roles.ts +2 -1', 'public/logo.png (binary)')];

describe('the whole text', () => {
  const cases: [string, Partial<Input>, string[][]][] = [
    [
      'a note, a seed file and steps',
      { notes: [NOTE], seeds: SEEDS, releaseNotes: WITH_STEPS },
      [STEP_PART, NOTE_PART, SEED_PART],
    ],
    ['only a note', { notes: [NOTE], releaseNotes: QUIET_NOTES }, [NOTE_PART]],
    ['only a seed file', { seeds: SEEDS, releaseNotes: QUIET_NOTES }, [SEED_PART]],
    ['only steps', { releaseNotes: WITH_STEPS }, [STEP_PART]],
  ];

  test.each(cases)('kit-update-text/AC-5: with %s it is exactly that of the spec', (_name, more, parts) => {
    expect(trimmed(prText(input(more)))).toBe(whole(...parts));
  });
});

/** The lines outside every fence, and what stands in each fence. A fence ends at a line of at least as many backticks. */
function parsed(text: string): { outside: string[]; blocks: string[][]; open: boolean } {
  const outside: string[] = [];
  const blocks: string[][] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    if (fence === null && /^`{3,}$/.test(line)) {
      fence = line;
      blocks.push([]);
    } else if (fence !== null && /^`+$/.test(line) && line.length >= fence.length) fence = null;
    else if (fence !== null) blocks.at(-1)?.push(line);
    else outside.push(line);
  }
  return { outside, blocks, open: fence !== null };
}

const blocksOf = (text: string): string[] => parsed(text).blocks.map((lines) => lines.join('\n'));

describe('the release notes', () => {
  const EXAMPLE = '````md\n### x\n## x\n```\n### When updating\n````';
  const three = release(
    steps('1.3.0', '- of 1.3.0, newer than the update'),
    steps('1.2.0', `- first of 1.2.0\n\n${EXAMPLE}\n\n- last of 1.2.0`),
    steps('1.1.0', '- first of 1.1.0\n- last of 1.1.0'),
    steps('1.0.0', '- of 1.0.0, the old release'),
  );
  const of = (from: string, to: string, releaseNotes: string): string =>
    prText(input({ from: `template-v${from}`, to: `template-v${to}`, releaseNotes }));

  test('kit-update-text/AC-6: the whole steps of each newer release up to the new one, the newest first', () => {
    const text = of('1.0.0', '1.2.0', three);
    const [first = '', second = '', ...more] = blocksOf(text);

    expect(more).toStrictEqual([]);
    expect(first).toContain(`- first of 1.2.0\n\n${EXAMPLE}\n\n- last of 1.2.0`);
    expect(second).toContain('- first of 1.1.0\n- last of 1.1.0');
    expect(second).not.toContain('1.2.0');
    expect(text).not.toContain('of 1.0.0, the old release');
    expect(text).not.toContain('of 1.3.0');
    expect(text).not.toContain('not for the text');
  });

  test('kit-update-text/AC-6: 0.10.0 is newer than 0.9.0, and 0.8.0 is the old release', () => {
    const notes = release(
      steps('0.10.0', '- of ten'),
      steps('0.9.0', '- of nine'),
      steps('0.8.0', '- of eight'),
      '## [Unreleased]\n\n### When updating\n\n- of no release\n',
    );

    const found = blocksOf(of('0.8.0', '0.10.0', notes));

    expect(found).toHaveLength(2);
    expect(found[0]).toContain('- of ten');
    expect(found[1]).toContain('- of nine');
    expect(found.join('\n')).not.toContain('of eight');
    expect(found.join('\n')).not.toContain('of no release');
  });

  test('kit-update-text/AC-6: releases out of order in the notes still give the newest first', () => {
    const notes = release(
      steps('1.1.0', '- of one'),
      steps('1.3.0', '- of three'),
      steps('1.0.0', '- old'),
      steps('1.2.0', '- of two'),
    );

    const found = blocksOf(of('1.0.0', '1.3.0', notes));

    expect(found).toStrictEqual(['three', 'two', 'one'].map((n) => `### When updating\n\n- of ${n}`));
  });

  test('kit-update-text/AC-6: a heading without a date inside an example does not end the section', () => {
    const example = '````md\n## [0.4.0]\n- of the example\n````';
    const part = `- before\n\n${example}\n\n- after`;
    const notes = release(steps('1.1.0', part), steps('1.0.0', '- old'));

    const found = blocksOf(of('1.0.0', '1.1.0', notes));

    expect(found).toStrictEqual([`### When updating\n\n${part}`]);
  });

  test('kit-update-text/AC-6: a release in between without that part is left out', () => {
    const notes = release(steps('1.2.0', '- of two'), without('1.1.0'), steps('1.0.0', '- old'));

    const text = of('1.0.0', '1.2.0', notes);

    expect(blocksOf(text)).toHaveLength(1);
    expect(text.split('\n')).not.toContain('1.1.0');
  });

  const nothing: [string, string | null][] = [
    ['there are no release notes', null],
    ['the notes have no section on the new release', release(without('1.0.0'))],
  ];

  test.each(nothing)('kit-update-text/AC-7: when %s, the text says so', (_name, releaseNotes) => {
    const lines = prText(input({ releaseNotes })).split('\n');

    expect(lines).toContain(MAY_HAVE);
    expect(lines.indexOf(NOTHING_ON)).toBeGreaterThan(lines.indexOf(MAY_HAVE));
  });
});

/** Every first form of the table of the spec, in any capitals. */
const FORMS: [string, RegExp][] = [
  [
    'a control, invisible or direction character',
    /[^\P{Cc}\n\t]|\p{Cf}|\p{Default_Ignorable_Code_Point}|\u2028|\u2029/u,
  ],
  ['#12', /#\d/],
  ['GH-12', /gh-\d/i],
  ['github.com/', /github\.com\/|github\.com:/i],
  ['@name', /@[a-z0-9]/i],
  ['[skip ci]', /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]/i],
  ['skip-checks:', /skip-checks:/i],
  ['[... skip ...]', /\[(?! )[^\]\n]*\bskip\b[^\]\n]*\]/i],
];

const formsIn = (text: string): string[] => FORMS.flatMap(([name, form]) => (form.test(text) ? [name] : []));

/** What is in a text, and what it becomes. */
const REWRITTEN: [string, string, string][] = [
  ['an issue number', '#12', '# 12'],
  ['a closing line', 'Closes #12', 'Closes # 12'],
  ['two numbers against each other', '#12#13', '# 12# 13'],
  ['an issue of another repository', 'acme/app#12', 'acme/app# 12'],
  ['GH-12', 'GH-12', 'GH- 12'],
  ['gh-12', 'gh-12', 'gh- 12'],
  ['an address of GitHub', 'https://github.com/acme/app/issues/3', 'https://github.com /acme/app/issues/3'],
  ['an address in capitals', 'GitHub.com/acme', 'GitHub.com /acme'],
  ['an ssh address', 'git@github.com:acme/app', 'git@ github.com :acme/app'],
  ['a mention', '@name', '@ name'],
  ['a team', 'ask @org/team now', 'ask @ org/team now'],
  ['a scoped package', 'pnpm add @scope/pkg', 'pnpm add @ scope/pkg'],
  ['an at sign between words', 'user:word@host.test', 'user:word@ host.test'],
  ['[skip ci]', '[skip ci]', '[ skip ci]'],
  ['[Skip CI]', '[Skip CI]', '[ Skip CI]'],
  ['[ci skip]', '[CI SKIP]', '[ CI SKIP]'],
  ['[no ci]', '[no ci]', '[ no ci]'],
  ['[skip actions]', '[skip actions]', '[ skip actions]'],
  ['[actions skip]', '[actions skip]', '[ actions skip]'],
  ['skip-checks:', 'skip-checks: true', 'skip-checks : true'],
  ['Skip-Checks:', 'Skip-Checks:true', 'Skip-Checks :true'],
  ['a number behind a zero width space', '#\u200B12', '# 12'],
  ['a mention behind a word joiner', '@\u2060name', '@ name'],
  ['skip ci behind a zero width space', '[\u200Bskip ci]', '[ skip ci]'],
  ['an address with a zero width joiner', 'git\u200Dhub.com\u200C/x', 'github.com /x'],
  ['GH with a byte order mark', 'G\uFEFFH-12', 'GH- 12'],
  ['skip-checks with a soft hyphen', 'skip-checks\u00AD:', 'skip-checks :'],
  ['a number with a variation selector', '#\uFE0F12', '# 12'],
  ['a number with a combining joiner', '#\u034F12', '# 12'],
  ['a mention with a tag character', '@\u{E0041}name', '@ name'],
  ['direction characters', 'a\u202Eb\u2066c\u2069d', 'abcd'],
  ['a number behind a zero byte', '#\u000012', '# 12'],
  ['a mention behind a carriage return', '@\rname', '@ name'],
  ['escape and delete', 'a\u001Bb\u007Fc\u0085d', 'abcd'],
  ['newlines and tabs', 'a\n\tb', 'a\n\tb'],
  ['a line and a paragraph separator', 'a\u2028b\u2029c', 'abc'],
  ['a number behind a line separator', '#\u202812', '# 12'],
  ['an address with a line separator', 'github.com\u2028/x', 'github.com /x'],
  ['[skip netlify]', '[skip netlify]', '[ skip netlify]'],
  ['[vercel skip]', '[vercel skip]', '[ vercel skip]'],
  ['[skip render]', '[Skip Render]', '[ Skip Render]'],
  ['[cf-pages-skip]', '[CF-Pages-Skip]', '[ CF-Pages-Skip]'],
  ['other words around skip', '[skip the ci]', '[ skip the ci]'],
  ['a mention of an address with a number', '@\u200Bgithub.com/o/r#5', '@ github.com /o/r# 5'],
  ['every form at once', '[\u2060No Ci] @x GH-\u200B1 SKIP-CHECKS:', '[ No Ci] @ x GH- 1 SKIP-CHECKS :'],
];

describe('quiet()', () => {
  test.each(REWRITTEN)('kit-update-text/AC-8: quiet() on %s', (_name, from, becomes) => {
    expect(quiet(from)).toBe(becomes);
    expect(formsIn(quiet(from))).toStrictEqual([]);
    expect(quiet(quiet(from))).toBe(quiet(from));
  });

  const untouched = [
    '# heading',
    'a # b',
    '#abc',
    'x @ y',
    'the @',
    'github.com',
    'skip ci',
    '[skipper]',
    '[x] skip',
    '[the docs](https://host.test/a)',
    '[skip\nnetlify]',
  ];

  test.each(untouched)('kit-update-text/AC-8: quiet() leaves %s', (text) => {
    expect(quiet(text)).toBe(text);
  });
});

describe('fenced()', () => {
  const runs: [string, number][] = [
    ['no backtick', 3],
    ['one ` and two ``', 3],
    ['```\nx\n```', 4],
    ['a ````` run', 6],
    ['ends on ````', 5],
  ];

  test.each(runs)('kit-update-text/AC-8: the fence around %j has %i backticks', (text, length) => {
    expect(fenced(text)).toBe(`${'`'.repeat(length)}\n${text}\n${'`'.repeat(length)}`);
  });
});

/** The text outside every fence may hold only these lines, versions and nothing. */
const FIXED = new Set(['', TITLE, INTRO, MAY_HAVE, COPY, CHOSEN, YOURS, STAYED, CLOSING, CUT, NOTHING_ON]);

describe('text from elsewhere', () => {
  const extra: [string, string, string][] = [
    ['a run of five backticks', '`````', '`````'],
    ['the end of a details element', '</details>', '</details>'],
    ['a heading', '## x', '## x'],
  ];

  test.each([...REWRITTEN, ...extra])(
    'kit-update-text/AC-8: %s in the notes, a note of the plan and a path stands quiet in a block',
    (_name, from, becomes) => {
      const text = prText(
        input({
          releaseNotes: release(steps('1.1.0', `- step\n${from}\n- after`)),
          notes: [{ path: 'package.json', line: `package.json: ${from}` }],
          seeds: [{ path: `docs/${from}`, added: 1, removed: 0 }],
        }),
      );
      const { outside, blocks, open } = parsed(text);

      expect(outside.filter((line) => !FIXED.has(line) && !/^\d+\.\d+\.\d+$/.test(line))).toStrictEqual([]);
      expect({ open, blocks: blocks.length }).toStrictEqual({ open: false, blocks: 3 });
      expect(blocks[0]?.join('\n')).toContain(`- step\n${becomes}\n- after`);
      expect(blocks[1]?.join('\n')).toBe(`package.json: ${becomes}`);
      expect(blocks[2]?.join('\n')).toBe(`docs/${becomes} +1 -0`);
      expect(formsIn(text)).toStrictEqual([]);
      expect(quiet(text)).toBe(text);
    },
  );
});

const numbered = (count: number, line: (at: number) => string): string[] =>
  Array.from({ length: count }, (_none, at) => line(at));

/** What a list in a fence holds, and the number in its last line. */
function listed(lines: readonly string[]): { kept: string[]; more: number } {
  const last = /^and (\d+) more$/.exec(lines.at(-1) ?? '');
  return last === null ? { kept: [...lines], more: 0 } : { kept: lines.slice(0, -1), more: Number(last[1]) };
}

const inFence = (text: string): string[] => parsed(text).blocks[0] ?? [];

describe('list()', () => {
  const hundred = numbered(100, (at) => `line ${String(at)}`);

  test('kit-update-text/AC-9: no line gives none, and 100 lines all stand there', () => {
    expect(list([])).toBe('none');
    expect(list(hundred)).toBe(fenced(hundred.join('\n')));
    expect(list(hundred, 5000)).toBe(fenced(hundred.join('\n')));
  });

  test('kit-update-text/AC-9: line 101 is counted', () => {
    expect(list([...hundred, 'x'])).toBe(fenced([...hundred, 'and 1 more'].join('\n')));
  });

  const long = numbered(300, (at) => `${String(at).padStart(3, '0')} ${'x'.repeat(196)}`);

  test('kit-update-text/AC-9: without a limit of characters none is cut', () => {
    expect(listed(inFence(list(long)))).toStrictEqual({ kept: long.slice(0, 100), more: 200 });
  });

  test('kit-update-text/AC-9: within 5,000 characters, cut at the end of a line, with the rest counted', () => {
    const { kept, more } = listed(inFence(list(long, 5000)));

    expect(kept).toStrictEqual(long.slice(0, kept.length));
    expect(kept.join('\n').length).toBeLessThanOrEqual(5000);
    expect(kept.length).toBeGreaterThanOrEqual(23);
    expect(more).toBe(long.length - kept.length);
  });
});

describe('the room', () => {
  const many = numbered(1000, (at) => `src/app/file-${String(at)}.ts`);
  const seeds = many.map((file) => ({ path: file, added: 1, removed: 0 }));
  const notes = many.map((file) => ({ path: file, line: `${file}: a note` }));
  const huge = numbered(5000, (at) => `- step ${String(at).padStart(5, '0')} @a`).join('\n');
  const long = (at: number): string => `src/app/${'d'.repeat(180)}${String(at)}.ts`;

  /** A block that is a list: the number that is left out, checked against what was given. */
  const rest = (lines: readonly string[] | undefined, given: number): void => {
    const { kept, more } = listed(lines ?? []);
    expect(more).toBeGreaterThan(0);
    expect(kept.length).toBeLessThanOrEqual(100);
    expect(kept.join('\n').length).toBeLessThanOrEqual(5000);
    expect(kept.length + more).toBe(given);
  };

  test('kit-update-text/AC-9: huge steps, 1,000 seed files and 1,000 notes fit, and every list counts the rest', () => {
    expect(huge.length).toBeGreaterThan(75_000);
    const text = prText(input({ releaseNotes: release(steps('1.1.0', `${huge}\n${huge}`)), notes, seeds }));
    const { outside, blocks, open } = parsed(text);

    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(open).toBe(false);
    expect(blocks).toHaveLength(3);
    expect(outside).toContain(CLOSING);
    expect(`${blocks[0]?.join('\n') ?? ''}\n${outside.join('\n')}`).toContain(CUT);
    rest(blocks[1], 1000);
    rest(blocks[2], 1000);
    // The steps give way last: they fill what the lists leave, up to less than a few lines.
    expect(text.length).toBeGreaterThan(59_900);
    const cut = (blocks[0] ?? []).filter((line) => line !== '' && line !== CUT);
    expect(cut.filter((line) => line !== '### When updating' && !/^- step \d{5} @ a$/.test(line))).toStrictEqual([]);
  });

  const checks = (...names: string[]): string =>
    JSON.stringify({
      rules: [
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: names.map((context) => ({ context, integration_id: 15368 })) },
        },
      ],
    });
  const renamed = { main: checks('lint', 'gone'), branch: checks('lint', 'come') };

  test('kit-update-text/AC-9: with a renamed check too it fits, and both steps for the ruleset are whole', () => {
    const releaseNotes = release(steps('1.1.0', `${huge}\n${huge}`));
    const alone = prText(input({ releaseNotes: QUIET_NOTES, ruleset: renamed }));
    const text = prText(input({ releaseNotes, notes, seeds, ruleset: renamed }));
    const ownerSteps = alone.slice(alone.indexOf('### Before landing (owner)'), alone.indexOf(`\n\n${CLOSING}`));

    expect(ownerSteps).toContain("--without 'gone'");
    expect(ownerSteps).toContain('### After landing (owner)');
    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(text.length).toBeGreaterThan(59_900);
    expect(text).toContain(`${ownerSteps}\n`);
    expect(parsed(text).open).toBe(false);
  });

  test('kit-update-text/AC-15: "Before landing" stands above every other heading', () => {
    const releaseNotes = release(steps('1.1.0', '- a step'));
    const text = prText(input({ releaseNotes, notes: notes.slice(0, 1), seeds: seeds.slice(0, 1), ruleset: renamed }));

    expect(parsed(text).outside.filter((line) => line.startsWith('### '))).toStrictEqual([
      '### Before landing (owner)',
      '### After landing (owner)',
      MAY_HAVE,
      CHOSEN,
      YOURS,
    ]);
  });

  test('kit-update-text/AC-9: long lines in the lists are cut at 5,000 characters', () => {
    const text = prText(
      input({
        releaseNotes: QUIET_NOTES,
        notes: numbered(200, long).map((file) => ({ path: file, line: `${file}: a note` })),
        seeds: numbered(200, long).map((file) => ({ path: file, added: 1, removed: 0 })),
      }),
    );
    const { blocks } = parsed(text);

    rest(blocks[0], 200);
    rest(blocks[1], 200);
  });

  test('kit-update-text/AC-9: 30,000 characters of steps stand there whole', () => {
    const fits = numbered(1000, (at) => `- step ${String(at).padStart(5, '0')} of many steps`).join('\n');

    const text = prText(input({ releaseNotes: release(steps('1.1.0', fits)), notes, seeds }));

    expect(text).toContain(fits);
    expect(text).not.toContain(CUT);
  });

  test('kit-update-text/AC-9: the steps of several releases share the room, the newest first', () => {
    const part = (version: string): string =>
      steps(
        version,
        numbered(1000, (at) => `- ${version} step ${String(at).padStart(4, '0')} ${'y'.repeat(10)}`).join('\n'),
      );
    const text = prText(
      input({ to: 'template-v1.3.0', releaseNotes: release(part('1.3.0'), part('1.2.0'), part('1.1.0')) }),
    );

    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(parsed(text).open).toBe(false);
    expect(text).toContain('- 1.3.0 step 0999');
    expect(text).toContain(CUT);
    expect(text).not.toContain('- 1.1.0 step 0999');
  });

  test('kit-update-text/AC-9: a run of backticks that is too long to fence leaves no huge fence', () => {
    const text = prText(input({ releaseNotes: release(steps('1.1.0', `- a\n${'`'.repeat(35_000)}\n- b`)), seeds }));

    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(parsed(text).open).toBe(false);
  });
});

/** The lines of a text that stand outside every code block. */
function prose(text: string): string[] {
  let fence: string | null = null;
  return text.split('\n').filter((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark === undefined) return fence === null;
    if (fence === null) fence = mark;
    else if (mark.startsWith(fence)) fence = null;
    return false;
  });
}

const newer = (section: string): boolean => {
  const [, major = '0', minor = '0'] = /^## \[(\d+)\.(\d+)\.\d+\]/.exec(section) ?? [];
  return Number(major) * 1000 + Number(minor) > 4;
};

const PART = '### When updating';

/** Per released section newer than 0.4.0: its headings below that of the release. */
function headingsOf(changelog: string): [string, string[]][] {
  return prose(changelog)
    .join('\n')
    .split(/^(?=## \[)/m)
    .filter(newer)
    .map((section) => [
      /\[([\d.]+)\]/.exec(section)?.[1] ?? '',
      section
        .split('\n')
        .slice(1)
        .filter((line) => line.startsWith('#')),
    ]);
}

/** What keeps the part of a release out of the text for a PR: another form of its heading, or a part behind it. */
function problemsOf(changelog: string): string[] {
  return headingsOf(changelog).flatMap(([version, headings]) => {
    const near = headings.filter((line) => /when\W*updating/i.test(line) && line !== PART);
    const third = headings.filter((line) => line.startsWith('### '));
    const at = third.indexOf(PART);
    const behind = at === -1 ? [] : third.slice(at + 1);
    return [...near, ...behind].map((line) => `${version}: ${line}`);
  });
}

describe('the real changelog', () => {
  const changelog = (): string => readFileSync(path.join(ROOT, 'docs/template-changelog.md'), 'utf8');

  test('kit-update-text/AC-13: in each released section above 0.4.0 the part When updating is last', () => {
    if (!inTemplate(ROOT)) return;
    const found = headingsOf(changelog());

    expect(found.map(([version]) => version)).toContain('0.5.0');
    expect(found.flatMap(([, headings]) => headings)).toContain(PART);
    expect(problemsOf(changelog())).toStrictEqual([]);
  });

  test.each(['### When Updating', '### When  updating', '### When-updating', '#### When updating', '## When updating'])(
    'kit-update-text/AC-13: %s for that heading is refused',
    (heading) => {
      const notes = release(`${without('0.5.0')}\n${heading}\n\n- a step\n`);

      expect(problemsOf(notes)).toStrictEqual([`0.5.0: ${heading}`]);
    },
  );

  test('kit-update-text/AC-13: a part behind it is refused, and the heading itself is not', () => {
    expect(problemsOf(release(steps('0.5.0', '- a step')))).toStrictEqual([]);
    expect(problemsOf(release(`${steps('0.5.0', '- a step')}\n### Fixed\n`))).toStrictEqual(['0.5.0: ### Fixed']);
  });

  test('kit-update-text/AC-13: the text of an update to 0.5.0 gives that part', () => {
    if (!inTemplate(ROOT)) return;

    const text = prText(input({ from: 'template-v0.4.0', to: 'template-v0.5.0', releaseNotes: changelog() }));

    expect(blocksOf(text)).toHaveLength(1);
    expect(blocksOf(text)[0]).toContain('### When updating\n');
  });
});
