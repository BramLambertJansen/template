import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { WRITING, englishLevel } from '../../rails/hooks/lib/path-table.mjs';
import { decide, globMatch, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { run } from '../scripts/app-path-table-fixture.ts';

// Spec writing-repo-files: how the main session writes repo files, checked against what the role gate does with Edit.
const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string) => (existsSync(path.join(ROOT, file)) ? readFileSync(path.join(ROOT, file), 'utf8') : null);
const config = loadConfig(read('.claude/gates.json') ?? '');

const BEFORE = '- Text for a commit or PR via';
const NEW = '- Change the content of a repo file with Edit or Write';
const AFTER = '- The Bash sandbox cannot write';
const ITEM = `${NEW}, or with the existing command that generates it (a kit command, \`pnpm\` for the lockfile). The role gate does not see what your own script writes, so its question, refusal or notice never comes. For one mechanical change over many files the main session may use its own script in \`$TMPDIR\` on files from \`git ls-files\` in the repo root, never on a file where Edit asks or is refused: a path with \`alwaysAsk\`, outside the template also \`beforeReview\` (\`node scripts/kit/facts.mjs path <path>\`, one path per call, spelled as there), a path in an \`Edit\` rule of \`.claude/settings.json\` (a name without a folder counts in every folder), and among others ADRs, specs, migrations, generated files, \`test/rails/fixtures/**\`, \`test/setup/**\`, \`.env*\`, \`.git/**\` and \`.claude/**\`. The script removes or skips no test. Then read \`git diff HEAD\` and name the script, the gate paths and the changed tests in the PR. In doubt: Edit.`;

/** The list items of "Sandbox and role gate" in CLAUDE.md. */
function items(): string[] {
  const section = (read('CLAUDE.md') ?? '').split('\n## Sandbox and role gate\n')[1] ?? '';
  return (section.split('\n## ')[0] ?? '').split('\n').filter((line) => line.startsWith('- '));
}

/** What the new item keeps a script away from; '' when the item or its "never" is missing. */
function excluded(): string {
  const item = items().find((line) => line.startsWith(NEW)) ?? '';
  const rest = item.split('never on a file where Edit asks or is refused')[1] ?? '';
  return rest.split('The script removes')[0] ?? '';
}

/** An Edit by the main session; `before` stands for a file that exists only in the test. */
function edit(file: string, maintenance: boolean, change: { from: string; to: string; before?: string }) {
  const { deny, ask } = decide(
    { tool_name: 'Edit', tool_input: { file_path: file, old_string: change.from, new_string: change.to } },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel) => (rel === file && change.before !== undefined ? change.before : read(rel)),
      committed: () => true,
      isDir: () => false,
      branch: 'feat/x',
      onderhoud: maintenance,
    },
  );
  return { asks: ask.length > 0, refused: deny.length > 0 };
}

/** The write levels under the names that the path table and the item use. */
const LEVELS = WRITING.map((word) => englishLevel(word));

/** The write level that `facts.mjs path` prints for a path. */
function level(file: string): string {
  const { stdout, stderr } = run(ROOT, [process.execPath, 'scripts/kit/facts.mjs', 'path', file]);
  return LEVELS.find((word) => stdout.startsWith(`${file}: write ${word} `)) ?? `no level: ${stdout}${stderr}`;
}

const TOUCH = { from: '\n', to: '\n\n' };

describe('writing-repo-files: the item in CLAUDE.md', () => {
  test('writing-repo-files/AC-1: the item stands once, between the commit text item and the sandbox item', () => {
    if (!inTemplate(ROOT)) return;

    const list = items();
    const at = list.indexOf(ITEM);

    expect((read('CLAUDE.md') ?? '').split(ITEM)).toHaveLength(2);
    expect(at).toBeGreaterThan(0);
    expect(list[at - 1]?.startsWith(BEFORE)).toBe(true);
    expect(list[at - 1]?.endsWith(' A script that writes in the repo: the next item.')).toBe(true);
    expect(list[at + 1]?.startsWith(AFTER)).toBe(true);
  });

  test.each([
    '.claude/gates.json',
    'rails/hooks/lib/role-gate.mjs',
    'CLAUDE.md',
    // CHANGED (roadmap-removed, ADR 0134): another file of level gate, was docs/roadmap.md.
    'docs/new-app.md',
    'src/web/main.tsx',
  ])('writing-repo-files/AC-2: the levels in the item are the ones where Edit asks, on %s', (file) => {
    if (!inTemplate(ROOT)) return;

    const named = (text: string) => LEVELS.filter((word) => text.includes(`\`${word}\``));
    const inside = named(excluded().split('outside the template')[0] ?? '');
    const anywhere = named(excluded());
    const printed = level(file);

    expect(anywhere, 'levels named in the item').not.toHaveLength(0);
    expect(LEVELS).toContain(printed);
    expect(edit(file, true, TOUCH)).toStrictEqual({ asks: inside.some((word) => word === printed), refused: false });
    expect(edit(file, false, TOUCH)).toStrictEqual({ asks: anywhere.some((word) => word === printed), refused: false });
  });
});

const ADR = '# 0001 — Probe\n\nStatus: accepted\n\nText.\n';
const SPEC = '---\nstatus: withdrawn\n---\n\n# Probe\n';
const ASKS = { asks: true, refused: false };
const REFUSED = { asks: false, refused: true };

/** `named`: how the item names the group; a glob is also what the probed file has to match. */
const GROUPS = [
  { named: '`test/rails/fixtures/**`', file: 'test/rails/fixtures/claude-sandbox-workflow/boundaries.json' },
  { named: '`test/setup/**`', file: 'test/setup/git-env.ts' },
  { named: 'generated files', file: 'db/schema.snapshot.sql', verdict: REFUSED },
  { named: 'migrations', file: 'db/migrations/20261009000000_baseline.sql', verdict: REFUSED },
  {
    named: 'ADRs',
    file: 'docs/adr/0001-probe.md',
    change: { from: 'accepted', to: 'proposed', before: ADR },
    verdict: REFUSED,
  },
  {
    named: 'specs',
    file: 'docs/specs/probe.md',
    change: { from: 'withdrawn', to: 'approved', before: SPEC },
    verdict: REFUSED,
  },
  { named: '`.git/**`', file: '.git/config', verdict: REFUSED },
];

describe('writing-repo-files: what the level does not show', () => {
  test.each(GROUPS)('writing-repo-files/AC-3: the item names $named and Edit stops there', (group) => {
    if (!inTemplate(ROOT)) return;

    const glob = /^`(.*\*\*)`$/.exec(group.named)?.[1];
    if (glob !== undefined) expect(globMatch(glob, group.file)).toBe(true);
    expect(edit(group.file, true, group.change ?? TOUCH)).toStrictEqual(group.verdict ?? ASKS);
    expect(excluded()).toContain(group.named);
  });

  test('writing-repo-files/AC-4: the item names the settings rules that the level does not show', () => {
    if (!inTemplate(ROOT)) return;

    const settings: unknown = JSON.parse(read('.claude/settings.json') ?? '{}');

    expect(settings).toHaveProperty('permissions.deny', expect.arrayContaining(['Edit(.env)', 'Edit(.env.*)']));
    expect(settings).toHaveProperty('permissions.ask', expect.arrayContaining(['Edit(package.json)']));
    for (const file of ['starter/package.json', '.env'])
      expect(level(file), file).toBe('free');
    for (const named of ['an `Edit` rule of `.claude/settings.json`', '`.env*`', '`.claude/**`'])
      expect(excluded()).toContain(named);
  });
});
