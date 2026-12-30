import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// docs/specs/specarchief-en-bouwvorm.md (ADR 0080 point 1), AC-3 beforehand: the role gate refuses every role every
// write action in docs/specs/archief/ with the message from Reuse and UX; only
// `git mv docs/specs/<name> docs/specs/archief/` with the same name passes. Shape of role-gate-archive-bash.test.ts and
// role-gate-archive.test.ts.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];

const MESSAGE =
  'the archive is immutable; via Bash only `git mv docs/adr/<name> docs/adr/archief/` or `git mv docs/specs/<name> docs/specs/archief/` with the same name (framework §10, R-CI-06)';

const spec = (status: string): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\nKit.\n`;
const ARCHIVE = 'docs/specs/archief/a.md';
const LAPSED = 'docs/specs/b.md';
const FILES: Record<string, string> = { [ARCHIVE]: spec('withdrawn'), [LAPSED]: spec('withdrawn') };
const DIRS = new Set(['docs', 'docs/specs', 'docs/specs/archief']);

const ctx: Ctx = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file === rel || file.startsWith(`${rel}/`)),
  branch: 'feat/x',
  authority: {
    registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
    repository: 'BramLambertJansen/template',
    branch: 'feat/x',
    trusted: (file) => FILES[file] ?? null,
    working: (file) => FILES[file] ?? null,
    safe: () => true,
  },
};

const ROLES: readonly (string | undefined)[] = [undefined, 'architect', 'developer', 'tester', 'reviewer'];
const name = (role: string | undefined): string => role ?? 'main session';
const as = (role: string | undefined) => (role === undefined ? {} : { agent_type: role });

function deny(payload: { tool_name: string; tool_input: Record<string, string> }, role: string | undefined): string[] {
  return decide({ ...payload, ...as(role) }, ctx).deny;
}

const bash = (command: string, role?: string): string[] => deny({ tool_name: 'Bash', tool_input: { command } }, role);

describe('specarchief-en-bouwvorm/AC-3: every Bash write action in docs/specs/archief/ is deny with the message', () => {
  const WRITING = [
    `echo x > ${ARCHIVE}`,
    `cp a ${ARCHIVE}`,
    `sed -i s/a/b/ ${ARCHIVE}`,
    'tee docs/specs/archief/nieuw.md',
    `cp ${LAPSED} docs/specs/archief/`,
  ];
  test.each(ROLES.flatMap((role) => WRITING.map((command) => ({ role: name(role), agent: role, command }))))(
    'specarchief-en-bouwvorm/AC-3 $role: $command',
    ({ agent, command }) => {
      expect(bash(command, agent).join('\n')).toContain(MESSAGE);
    },
  );

  const GONE = [`rm ${ARCHIVE}`, `git rm -q ${ARCHIVE}`, `mv ${ARCHIVE} /tmp/x`, `unlink ${ARCHIVE}`];
  test.each(ROLES.flatMap((role) => GONE.map((command) => ({ role: name(role), agent: role, command }))))(
    'specarchief-en-bouwvorm/AC-3 $role deletes: $command is deny',
    ({ agent, command }) => {
      expect(bash(command, agent)).not.toStrictEqual([]);
    },
  );
});

describe('specarchief-en-bouwvorm/AC-3: git mv to docs/specs/archief/ with the same name', () => {
  test.each([`git mv ${LAPSED} docs/specs/archief/`, `git mv ${LAPSED} docs/specs/archief/b.md`])(
    'specarchief-en-bouwvorm/AC-3 main session: %s is not deny',
    (command) => {
      expect(bash(command)).toStrictEqual([]);
    },
  );

  test.each([
    `git mv ${LAPSED} docs/specs/archief/ander.md`,
    `git mv -f docs/specs/a.md ${ARCHIVE}`,
    `git mv ${LAPSED} docs/specs/archief/b.md 2>${ARCHIVE}`,
  ])('specarchief-en-bouwvorm/AC-3 main session: %s is deny with the message', (command) => {
    expect(bash(command).join('\n')).toContain(MESSAGE);
  });
});

describe('specarchief-en-bouwvorm/AC-3: Write and Edit in docs/specs/archief/ are deny for every role', () => {
  test.each(ROLES.map((role) => [name(role), role] as const))(
    'specarchief-en-bouwvorm/AC-3 %s: Write with other content and a new file',
    (_name, role) => {
      const write = (file: string) =>
        deny({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/${file}`, content: spec('proposed') } }, role);
      expect([write(ARCHIVE).length > 0, write('docs/specs/archief/nieuw.md').length > 0]).toStrictEqual([true, true]);
    },
  );

  test.each(ROLES.map((role) => [name(role), role] as const))(
    'specarchief-en-bouwvorm/AC-3 %s: Edit',
    (_name, role) => {
      const input = { file_path: `${ROOT}/${ARCHIVE}`, old_string: 'Kit.', new_string: 'Other kit.' };
      expect(deny({ tool_name: 'Edit', tool_input: input }, role)).not.toStrictEqual([]);
    },
  );
});
