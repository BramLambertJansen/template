import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// CHANGED (ADR 0091): the three cases "via de toets op effect" (decideChange) are gone with the effect check; the
// up-front cases (decide) stay.

// Spec samenhang-checks-rollen/AC-4 (ADR 0068 point 4): the role gate refuses the developer specs and existing tests,
// via Edit, Write and the effect check; architect, tester and main session keep what they had.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;

const spec = (status: string, text = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${text}\n`;
const SPEC = 'docs/specs/demo.md';
const SPEC_NEW = 'docs/specs/nieuw.md';
const TEST = 'test/rails/demo.test.ts';
const TEST_NEW = 'test/rails/nieuw.test.ts';
const TEST_TEXT = "import { test } from 'vitest';\n\ntest('a', () => {\n  expect(1).toBe(1);\n});\n";

const FILES: Record<string, string> = { [SPEC]: spec('voorstel'), [TEST]: TEST_TEXT };

function authority(worktree: Record<string, string> = FILES): Authority {
  return {
    registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
    repository: 'BramLambertJansen/template',
    branch: 'feat/x',
    trusted: (file) => FILES[file] ?? null,
    working: (file) => worktree[file] ?? null,
    safe: () => true,
  };
}

function ctx(worktree: Record<string, string> = FILES): Ctx {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => worktree[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
    authority: authority(worktree),
  };
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const write = (file: string, content: string, agent?: string) =>
  decide({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/${file}`, content }, ...as(agent) }, ctx());
const edit = (file: string, [from, to]: [string, string], agent?: string) =>
  decide(
    { tool_name: 'Edit', tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to }, ...as(agent) },
    ctx(),
  );

describe('samenhang-checks-rollen/AC-4: the developer writes no spec', () => {
  test.each([
    ['a new spec', () => write(SPEC_NEW, spec('voorstel'), 'developer')],
    ['content of a proposal', () => edit(SPEC, ['Existing kit.', 'Other kit.'], 'developer')],
  ])('samenhang-checks-rollen/AC-4 %s: refused, with a pointer to the architect', (_name, make) => {
    expect(make().deny.join('\n')).toContain('the architect does that');
  });

  test('samenhang-checks-rollen/AC-4 status back to voorstel, also without a recorded base: refused', () => {
    const worktree = { [SPEC]: spec('goedgekeurd') };
    const withoutBase: Ctx = { ...ctx(worktree), authority: null };
    const decision = decide(
      {
        tool_name: 'Edit',
        tool_input: { file_path: `${ROOT}/${SPEC}`, old_string: 'status: goedgekeurd', new_string: 'status: voorstel' },
        agent_type: 'developer',
      },
      withoutBase,
    );
    expect(decision.deny).not.toHaveLength(0);
  });

  test('samenhang-checks-rollen/AC-4 restoring exactly the text on main: allowed', () => {
    const changed = { ...FILES, [SPEC]: spec('voorstel', 'Changed locally.') };
    const decision = decide(
      {
        tool_name: 'Write',
        tool_input: { file_path: `${ROOT}/${SPEC}`, content: spec('voorstel') },
        agent_type: 'developer',
      },
      ctx(changed),
    );
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test.each([
    ['architect', 'architect'],
    ['hoofdsessie', undefined],
  ])('samenhang-checks-rollen/AC-4 %s: writing a spec stays allowed', (_role, agent) => {
    expect(write(SPEC_NEW, spec('voorstel'), agent).deny).toStrictEqual([]);
    expect(edit(SPEC, ['Existing kit.', 'Other kit.'], agent).deny).toStrictEqual([]);
  });
});

describe('samenhang-checks-rollen/AC-4: the developer changes no existing test', () => {
  test('samenhang-checks-rollen/AC-4 developer changes an existing test: refused, with a pointer to main session or tester', () => {
    const text = edit(TEST, ['toBe(1)', 'toBe(2)'], 'developer').deny.join('\n');
    expect(text).toContain('the main session does that');
    expect(text).toContain('the tester');
  });

  test('samenhang-checks-rollen/AC-4 developer adds a new test: allowed', () => {
    expect(write(TEST_NEW, TEST_TEXT, 'developer').deny).toStrictEqual([]);
  });

  test.each([
    ['hoofdsessie', undefined],
    ['tester', 'tester'],
  ])('samenhang-checks-rollen/AC-4 %s changes an existing test: no refusal', (_role, agent) => {
    const decision = edit(TEST, ['toBe(1)', 'toBe(2)'], agent);
    expect(decision.deny).toStrictEqual([]);
  });
});

// Evidence file of lesson #960 (spec rolhek-leerpunten/AC-9): the refusal of cherry-pick, apply, format-patch or merge
// points the developer to the route `git checkout <sha> -- <paden>`. The ctx is a wider type than `Ctx` (no new fields
// needed).
const TAKEOVER =
  'taking over from a commit works with git checkout <sha> -- <paths> (explicit paths), otherwise the main session does it (spec rolhek-leerpunten/AC-9)';
const TAKEOVER_APPENDIX = `; ${TAKEOVER}`;

function bash(command: string, agent: string | undefined, existing: boolean = false) {
  const ctxBash = {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => (rel.endsWith('.test.ts') ? 'x' : null),
    committed: () => false,
    existing: (rel: string) => existing && rel === 'test/bestaand.test.ts',
    isDir: () => false,
    branch: 'feat/x',
    mergeTrusted: true,
    kitTrusted: true,
    networkForms: ['git commit *', 'git push origin HEAD'],
  };
  const decision = decide({ tool_name: 'Bash', tool_input: { command }, ...as(agent) }, ctxBash);
  return { deny: decision.deny, ask: decision.ask, context: decision.context };
}

const all = (b: ReturnType<typeof bash>): string => [...b.deny, ...b.ask, ...b.context].join('\n');
const times = (text: string, part: string): number => text.split(part).length - 1;

const TAKEOVER_COMMANDS = [
  'git cherry-pick abc1234',
  'git apply p.patch',
  'git merge feat/y',
  'git format-patch -o x -1 abc1234',
];

describe('rolhek-leerpunten/AC-9 the developer gets the take-over route with every refusal of cherry-pick, apply, format-patch and merge', () => {
  test.each(TAKEOVER_COMMANDS)(
    'rolhek-leerpunten/AC-9 developer: %s ends a refusal with the take-over text, once',
    (command) => {
      const result = bash(command, 'developer');
      expect(result.deny.length).toBeGreaterThan(0);
      expect(result.deny.some((reason) => reason.includes(TAKEOVER_APPENDIX))).toBe(true);
      expect(times(result.deny.join('\n'), TAKEOVER)).toBe(1);
    },
  );

  test.each(TAKEOVER_COMMANDS)(
    'rolhek-leerpunten/AC-9 regression: the take-over text appears nowhere for tester, reviewer and main session: %s',
    (command) => {
      for (const agent of ['tester', 'reviewer', undefined]) {
        expect(all(bash(command, agent))).not.toContain('taking over from a commit works');
      }
    },
  );

  test('rolhek-leerpunten/AC-9 regression: the refusals of the developer stay (cherry-pick and merge)', () => {
    expect(bash('git cherry-pick abc1234', 'developer').deny.join('\n')).toContain(
      'git cherry-pick writes the worktree',
    );
    expect(bash('git merge feat/y', 'developer').deny.join('\n')).toContain('git merge is done by the main session');
  });

  test('rolhek-leerpunten/AC-9 regression: git format-patch -1 abc1234 goes through for the developer', () => {
    const result = bash('git format-patch -1 abc1234', 'developer');
    expect([result.deny, result.ask]).toStrictEqual([[], []]);
  });

  test('rolhek-leerpunten/AC-9 regression: git checkout <sha> -- explicit paths goes through for the developer', () => {
    const result = bash('git checkout abc1234 -- src/a.ts test/a.test.ts', 'developer');
    expect([result.deny, result.ask]).toStrictEqual([[], []]);
  });

  test('rolhek-leerpunten/AC-9 regression: counter row, an existing test stays refused with git checkout <sha> --', () => {
    const result = bash('git checkout abc1234 -- test/bestaand.test.ts', 'developer', true);
    expect(result.deny.join('\n')).toContain('is an existing test');
    expect(result.deny.join('\n')).not.toContain('taking over from a commit works');
  });

  test.each(['.claude/settings.json', 'lefthook.yml'])(
    'rolhek-leerpunten/AC-9 regression: git checkout <sha> -- %s (self-loading) stays refused',
    (path) => {
      const result = bash(`git checkout abc1234 -- ${path}`, 'developer');
      expect(result.deny.length).toBeGreaterThan(0);
    },
  );
});
