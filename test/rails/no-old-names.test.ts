// english-conversion-names/AC-16: after the renames no tracked file names an old file path (whole, or as an import or link
// that resolves to it), `pnpm` with an old script name, or an old environment name. The names come from the rename map,
// the exceptions are the closed list of the criterion, written out below: a file outside that list that gets an old name
// back is red, and so is a listed double that gets another old name than its own.
import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const ROOT = path.join(import.meta.dirname, '../..');

const MAP = z
  .object({ entries: z.array(z.object({ kind: z.string(), old: z.string().optional(), new: z.string().optional() })) })
  .parse(JSON.parse(readFileSync(path.join(ROOT, '.kit/rename-map.json'), 'utf8')));

interface Names {
  paths: ReadonlySet<string>;
  scripts: readonly string[];
  environment: readonly string[];
}

const oldOf = (kind: string) =>
  MAP.entries.flatMap((entry) => (entry.kind === kind && entry.old !== undefined ? [entry.old] : []));

const NAMES: Names = { paths: new Set(oldOf('file')), scripts: oldOf('pnpm-script'), environment: oldOf('token') };

// --- the closed list -----------------------------------------------------------------------------------------------

/** Files whose whole text keeps old names. */
const KEPT: readonly RegExp[] = [
  // D3: records. Specs of the conversion: the subject of the conversion.
  /^docs\/template\/specs\/english-conversion[\w-]*\.md$/,
  /^docs\/template-changelog\.d\//,
  /^docs\/(?:template-changelog|normen-vervallen)\.md$/,
  /^db\/migrations\//,
  // D3: the privacy register with its test, and the violation keys of the ratchet.
  /^docs\/operations\/privacyregister\.md$/,
  /^test\/rails\/privacyregister\.test\.ts$/,
  /^\.kit\/baseline\.json$/,
  // D3: the tools, tests and fixtures of the conversion itself (`english` or `expand-` in the name).
  /^(?:test|scripts|rails)\/.*(?:english|expand-)/,
  /^docs\/english-conversion\.md$/,
  // Rule 5, point 2: these two leave with the owner's own commit at the end of the PR ("Order and owner actions", 4).
  // A reference to them from another file still counts.
  /^\.claude\/hooks\/(?:laden|effect)\.mjs$/,
  // Named by the criterion.
  /^docs\/glossary\.md$/,
  /^\.kit\/(?:rename-map|parser-keywords)\.json$/,
  /^rails\/hooks\/lib\/bilingual\.mjs$/,
  // Rule 5, point 4: the role gate knows both names.
  /^rails\/hooks\/lib\/role-gate[\w-]*\.mjs$/,
  // Rule 5, point 5: a glob on an old path stays beside the one on the new path (levels: renamed-path-levels.test.ts).
  /^\.claude\/gates\.json$/,
];

/** ADRs and plans keep their text (D3); only the target of a link changes, so only links are judged there. */
const LINKS_ONLY = /^docs\/(?:template\/)?(?:adr|plans)\//;

/** Tests whose subject is the old names: the doubles of rule 5, the proof of rule 6, and the tests of this spec. */
const TESTS_OF_THE_OLD_NAMES: readonly string[] = [
  'test/hooks/anchor-names.test.ts',
  'test/hooks/hook-doors.test.ts',
  'test/hooks/loader-names.test.ts',
  'test/hooks/role-gate-both-names.test.ts',
  'test/rails/claude-sandbox-workflow.test.ts',
  'test/rails/fixtures/claude-sandbox-workflow/boundaries.json',
  'test/rails/excluded-commands-names.test.ts',
  'test/rails/no-old-names.test.ts',
  'test/rails/rename-map-files.test.ts',
  'test/rails/renamed-path-levels.test.ts',
  'test/rails/renamed-path-classes.test.ts',
  'test/rails/fixtures/renamed-path-classes.json',
  'test/scripts/check-language-paths.test.ts',
  'test/scripts/invariance-paths.test.ts',
  'test/scripts/kit-update-renames.test.ts',
  'test/scripts/lesson-labels.test.ts',
  'test/scripts/refusal-prefix.test.ts',
  'test/scripts/rename-paths.test.ts',
  'test/scripts/output-field-names.test.ts',
  // Its CHANGED comment names the door that PR 1 left.
  'test/scripts/parser-keywords-forms.test.ts',
  'test/starter/guard-lesson-names.test.ts',
  'test/starter/required-check-names.test.ts',
];

/** The doubles of rule 5 that may hold only these old names; every other old name in them counts. */
const DOUBLES: Readonly<Record<string, readonly string[]>> = {
  // Point 3: the old anchor variable beside the new one.
  'rails/hooks/lib/objects.mjs': ['RAILS_ANKER'],
  'rails/hooks/lib/toolchain-repair.mjs': ['RAILS_ANKER'],
  'rails/hooks/lib/check-env.mjs': ['RAILS_ANKER'],
  // Point 3: the new loader removes the old variable.
  '.claude/hooks/loader.mjs': ['RAILS_ANKER'],
  // Point 6: package.json and the settings keep both pnpm names (the settings lines themselves are cut out below).
  // Point 9: the app guard still treats the old lesson command as the lesson command.
  'starter/hooks/guard.mjs': ['pnpm issue:leerpunt'],
};

/** Point 6: these two entries of `excludedCommands` stay; anywhere else in the settings an old name counts. */
const SETTINGS_DOUBLES = ['"pnpm meting *"', '"pnpm issue:leerpunt *"'];

// --- the search ----------------------------------------------------------------------------------------------------

const WORD = /[\w$@#./-]+/g;
const LINK = /\]\(\s*<?([^)#\s>]+)/g;
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;
const ALIASES = ['core', 'api', 'web', 'shared'];

/** `relative` seen from the folder of `file`, also without the extension of an import. */
function resolved(file: string, relative: string): string[] {
  const alias = ALIASES.find((name) => relative.startsWith(`#${name}/`));
  const target =
    alias === undefined
      ? path.posix.join(path.posix.dirname(file), relative)
      : `src/${alias}/${relative.slice(alias.length + 2)}`;
  return [target, `${target}.ts`, `${target}.tsx`];
}

/** The old path that a path-like word names as a whole, or behind a prefix such as `$CLAUDE_PROJECT_DIR/`. */
function wholePath(word: string, tracked: ReadonlySet<string>): string | undefined {
  const clean = word.replace(/[./-]+$/, '').replace(/^\.\//, '');
  if (NAMES.paths.has(clean)) return clean;
  // A longer path that is a file of its own names that file, not its tail.
  if (tracked.has(clean)) return undefined;
  for (let at = clean.indexOf('/'); at !== -1; at = clean.indexOf('/', at + 1)) {
    const tail = clean.slice(at + 1);
    if (NAMES.paths.has(tail)) return tail;
  }
  return undefined;
}

function pathsIn(file: string, text: string, tracked: ReadonlySet<string>): string[] {
  const linked = [...text.matchAll(LINK)].map((match) => match[1] ?? '');
  const imported = [...text.matchAll(SPECIFIER)].map((match) => match[2] ?? '');
  const words = LINKS_ONLY.test(file) ? [] : (text.match(WORD) ?? []);
  const relative = [
    ...linked.filter((target) => !/^[a-z]+:/i.test(target)),
    ...(LINKS_ONLY.test(file) ? [] : [...imported, ...words].filter((word) => /^(?:\.{1,2}\/|#)/.test(word))),
  ];
  return [
    ...words.flatMap((word) => wholePath(word, tracked) ?? []),
    ...relative.flatMap((target) => resolved(file, target).filter((candidate) => NAMES.paths.has(candidate))),
  ];
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SCRIPT_CALLS = NAMES.scripts.map((name) => ({
  name: `pnpm ${name}`,
  call: new RegExp(`\\bpnpm(?:\\s+-\\S+)*(?:\\s+run)?(?:\\s+-\\S+)*\\s+${escaped(name)}(?![\\w:-])`),
}));
const VARIABLES = NAMES.environment.map((name) => ({
  name,
  word: new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`),
}));

/**
 * Rule 5, point 5: an old path that stays a glob of gates.json, beside the glob on its new path, also stays a line of the
 * CODEOWNERS that is generated from that table.
 */
const GLOBS = Object.keys(
  z
    .object({
      paden: z.record(z.string(), z.unknown()).optional(),
      paths: z.record(z.string(), z.unknown()).optional(),
    })
    .transform((table) => table.paths ?? table.paden ?? {})
    .parse(JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'))),
);
const keptGlobs = MAP.entries.flatMap(({ kind, old, new: next }) =>
  kind === 'file' && old !== undefined && next !== undefined && GLOBS.includes(old) && GLOBS.includes(next)
    ? [old]
    : [],
);

/** `<file>: <old name>` for every old name that the closed list does not cover. */
function oldNames(files: ReadonlyMap<string, string>, tracked: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  for (const [file, raw] of files) {
    if (KEPT.some((pattern) => pattern.test(file)) || TESTS_OF_THE_OLD_NAMES.includes(file)) continue;
    const text =
      file === '.claude/settings.json' ? SETTINGS_DOUBLES.reduce((rest, line) => rest.replaceAll(line, ''), raw) : raw;
    const hits = [
      ...pathsIn(file, text, tracked),
      ...(LINKS_ONLY.test(file) ? [] : SCRIPT_CALLS.filter(({ call }) => call.test(text)).map(({ name }) => name)),
      ...(LINKS_ONLY.test(file) ? [] : VARIABLES.filter(({ word }) => word.test(text)).map(({ name }) => name)),
    ];
    const allowed = file === '.github/CODEOWNERS' ? keptGlobs : (DOUBLES[file] ?? []);
    for (const hit of hits) if (!allowed.includes(hit)) found.add(`${file}: ${hit}`);
  }
  return [...found].sort();
}

/** The text of a regular file; null for a link, a folder or a file that is gone. Links are not followed. */
function textOf(full: string): string | null {
  try {
    const handle = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return fstatSync(handle).isFile() ? readFileSync(handle, 'utf8') : null;
    } finally {
      closeSync(handle);
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ELOOP')) return null;
    throw error;
  }
}

/** The regular text files of the worktree that git tracks or would track. */
function repository(): { files: Map<string, string>; tracked: Set<string> } {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(listed.stderr);
  const files = new Map<string, string>();
  const tracked = new Set<string>();
  for (const file of listed.stdout.split('\0').filter((name) => name !== '')) {
    const full = path.join(ROOT, file);
    const text = textOf(full);
    if (text === null) continue;
    tracked.add(file);
    if (!text.includes('\0')) files.set(file, text);
  }
  return { files, tracked };
}

const sample = (file: string, text: string) => oldNames(new Map([[file, text]]), new Set([file]));

describe('english-conversion-names/AC-16: the check itself', () => {
  test('english-conversion-names/AC-16: the names come from the map', () => {
    expect(NAMES.paths.size).toBeGreaterThanOrEqual(742);
    expect(NAMES.scripts).toContain('issue:leerpunt');
    expect(NAMES.environment).toContain('RAILS_ANKER');
  });

  test.each([
    ['docs/x.md', 'Run `node scripts/kit/feiten.mjs specs`.', 'scripts/kit/feiten.mjs'],
    ['docs/x.md', 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/rolhek.mjs"', '.claude/hooks/rolhek.mjs'],
    ['docs/operations/x.md', 'See [the roles](rollen.md).', 'docs/operations/rollen.md'],
    ['docs/template/adr/0001.md', 'See [the path](../../gouden-pad.md).', 'docs/gouden-pad.md'],
    ['scripts/kit/x.mjs', "import { a } from './feiten.mjs';", 'scripts/kit/feiten.mjs'],
    ['test/scripts/x.ts', "const at = '../../scripts/kit/meting.mjs';", 'scripts/kit/meting.mjs'],
    ['package.json', '{"scripts":{"x":"pnpm run leespad"}}', 'pnpm leespad'],
    ['docs/x.md', 'Run pnpm meting:tokens now.', 'pnpm meting:tokens'],
    ['docs/x.md', 'Run pnpm --silent run -s leespad now.', 'pnpm leespad'],
    ['src/x.ts', 'process.env.UI_DEEL', 'UI_DEEL'],
    ['.claude/settings.json', '["pnpm meting *", "Bash(pnpm meting)"]', 'pnpm meting'],
    ['starter/hooks/guard.mjs', 'pnpm check:catalogus', 'pnpm check:catalogus'],
    ['rails/hooks/lib/objects.mjs', 'RAILS_ANKER KOOI_HOME', 'KOOI_HOME'],
    ['rails/hooks/lib/other.mjs', 'RAILS_ANKER', 'RAILS_ANKER'],
    ['.github/CODEOWNERS', '/scripts/kit/feiten-tekst.mjs @x', 'scripts/kit/feiten-tekst.mjs'],
    ['.claude/hooks/rolhek.mjs', '// runs rails/hooks/lib/werkstraat.mjs', 'rails/hooks/lib/werkstraat.mjs'],
  ])('english-conversion-names/AC-16: in %s the text `%s` is red', (file, text, name) => {
    expect(sample(file, text)).toStrictEqual([`${file}: ${name}`]);
  });

  test.each([
    ['docs/x.md', 'Run `node scripts/kit/facts.mjs specs` and pnpm metrics:tokens with RAILS_ANCHOR.'],
    ['docs/x.md', 'The word meting, the script name "meting" and a matrix.deel are no calls.'],
    ['docs/x.md', 'pnpm meting-of-my-own and MY_DEEL_2 are other names.'],
    ['docs/glossary.md', 'scripts/kit/feiten.mjs and pnpm meting'],
    ['docs/template-changelog.d/x.md', 'scripts/kit/feiten.mjs'],
    ['docs/template/adr/0001.md', 'The script scripts/kit/feiten.mjs, run with pnpm meting and RAILS_ANKER.'],
    ['.claude/settings.json', '["pnpm meting *", "pnpm issue:leerpunt *"]'],
    ['starter/hooks/guard.mjs', 'pnpm issue:leerpunt'],
    ['rails/hooks/lib/objects.mjs', 'process.env.RAILS_ANKER'],
    ['rails/hooks/lib/role-gate-readers.mjs', "'scripts/kit/feiten.mjs'"],
    ['.claude/hooks/laden.mjs', 'RAILS_ANKER'],
    ['.github/CODEOWNERS', '/scripts/kit/issue-leerpunt.mjs @x'],
  ])('english-conversion-names/AC-16: in %s the text `%s` passes', (file, text) => {
    expect(sample(file, text)).toStrictEqual([]);
  });
});

describe('english-conversion-names/AC-16: the repository', () => {
  test('english-conversion-names/AC-16: no tracked file has an old name outside the closed list', () => {
    const { files, tracked } = repository();

    expect(oldNames(files, tracked)).toStrictEqual([]);
  });
});
