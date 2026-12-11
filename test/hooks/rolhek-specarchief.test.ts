import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// docs/specs/specarchief-en-bouwvorm.md (ADR 0080 point 1), AC-3 beforehand: the role gate refuses every role every
// write action in docs/specs/archief/ with the message from Reuse and UX; only
// `git mv docs/specs/<naam> docs/specs/archief/` with the same name passes. Shape of rolhek-archief-bash.test.ts and
// rolhek-archief.test.ts.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];

const MELDING =
  'the archive is immutable; via Bash only `git mv docs/adr/<naam> docs/adr/archief/` or `git mv docs/specs/<naam> docs/specs/archief/` with the same name (framework §10, R-CI-06)';

const spec = (status: string): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\nKit.\n`;
const ARCHIEF = 'docs/specs/archief/a.md';
const VERVALLEN = 'docs/specs/b.md';
const FILES: Record<string, string> = { [ARCHIEF]: spec('withdrawn'), [VERVALLEN]: spec('withdrawn') };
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

const ROLLEN: readonly (string | undefined)[] = [undefined, 'architect', 'developer', 'tester', 'reviewer', 'docs'];
const naam = (rol: string | undefined): string => rol ?? 'main session';
const als = (rol: string | undefined) => (rol === undefined ? {} : { agent_type: rol });

function deny(payload: { tool_name: string; tool_input: Record<string, string> }, rol: string | undefined): string[] {
  return decide({ ...payload, ...als(rol) }, ctx).deny;
}

const bash = (command: string, rol?: string): string[] => deny({ tool_name: 'Bash', tool_input: { command } }, rol);

describe('specarchief-en-bouwvorm/AC-3: every Bash write action in docs/specs/archief/ is deny with the message', () => {
  const SCHRIJVEN = [
    `echo x > ${ARCHIEF}`,
    `cp a ${ARCHIEF}`,
    `sed -i s/a/b/ ${ARCHIEF}`,
    'tee docs/specs/archief/nieuw.md',
    `cp ${VERVALLEN} docs/specs/archief/`,
  ];
  test.each(ROLLEN.flatMap((rol) => SCHRIJVEN.map((command) => ({ rol: naam(rol), agent: rol, command }))))(
    'specarchief-en-bouwvorm/AC-3 $rol: $command',
    ({ agent, command }) => {
      expect(bash(command, agent).join('\n')).toContain(MELDING);
    },
  );

  const WEG = [`rm ${ARCHIEF}`, `git rm -q ${ARCHIEF}`, `mv ${ARCHIEF} /tmp/x`, `unlink ${ARCHIEF}`];
  test.each(ROLLEN.flatMap((rol) => WEG.map((command) => ({ rol: naam(rol), agent: rol, command }))))(
    'specarchief-en-bouwvorm/AC-3 $rol deletes: $command is deny',
    ({ agent, command }) => {
      expect(bash(command, agent)).not.toStrictEqual([]);
    },
  );
});

describe('specarchief-en-bouwvorm/AC-3: git mv to docs/specs/archief/ with the same name', () => {
  test.each([`git mv ${VERVALLEN} docs/specs/archief/`, `git mv ${VERVALLEN} docs/specs/archief/b.md`])(
    'specarchief-en-bouwvorm/AC-3 main session: %s is not deny',
    (command) => {
      expect(bash(command)).toStrictEqual([]);
    },
  );

  test.each([
    `git mv ${VERVALLEN} docs/specs/archief/ander.md`,
    `git mv -f docs/specs/a.md ${ARCHIEF}`,
    `git mv ${VERVALLEN} docs/specs/archief/b.md 2>${ARCHIEF}`,
  ])('specarchief-en-bouwvorm/AC-3 main session: %s is deny with the message', (command) => {
    expect(bash(command).join('\n')).toContain(MELDING);
  });
});

describe('specarchief-en-bouwvorm/AC-3: Write and Edit in docs/specs/archief/ are deny for every role', () => {
  test.each(ROLLEN.map((rol) => [naam(rol), rol] as const))(
    'specarchief-en-bouwvorm/AC-3 %s: Write with other content and a new file',
    (_naam, rol) => {
      const write = (file: string) =>
        deny({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/${file}`, content: spec('proposed') } }, rol);
      expect([write(ARCHIEF).length > 0, write('docs/specs/archief/nieuw.md').length > 0]).toStrictEqual([true, true]);
    },
  );

  test.each(ROLLEN.map((rol) => [naam(rol), rol] as const))('specarchief-en-bouwvorm/AC-3 %s: Edit', (_naam, rol) => {
    const input = { file_path: `${ROOT}/${ARCHIEF}`, old_string: 'Kit.', new_string: 'Other kit.' };
    expect(deny({ tool_name: 'Edit', tool_input: input }, rol)).not.toStrictEqual([]);
  });
});
