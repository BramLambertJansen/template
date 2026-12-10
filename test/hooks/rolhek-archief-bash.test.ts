import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// PR 6a: the role gate refuses every Bash write or delete action on an archive path (docs/adr/archief/), for every
// role, also the main session (framework §10, R-CI-06, AC-2). Only exception: `git mv` of an ADR to archief/ with the
// same file name.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const adr = (nr: string, status: string): string =>
  `# ${nr} — Title\n\nStatus: ${status}\n\n## Besluit\n\nSomething.\n`;
const ARCHIEF = 'docs/adr/archief/0001-x.md';
const GEWOON = 'docs/adr/0002-y.md';
const FILES: Record<string, string> = {
  [ARCHIEF]: adr('0001', 'vervallen'),
  [GEWOON]: adr('0002', 'geaccepteerd'),
  'docs/adr/0001-x.md': adr('0001', 'geaccepteerd'),
};
const DIRS = new Set(['docs', 'docs/adr', 'docs/adr/archief']);

const ctx = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  // The files under a directory (repo-relative; '' is the whole repo).
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file === rel || file.startsWith(`${rel}/`)),
  branch: 'feat/x',
};

type Verdict = 'allow' | 'ask' | 'deny' | 'context';

function verdict(command: string, agent?: string): Verdict {
  const d = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    ctx,
  );
  if (d.deny.length > 0) return 'deny';
  if (d.ask.length > 0) return 'ask';
  return d.context.length > 0 ? 'context' : 'allow';
}

const ROLLEN: readonly (string | undefined)[] = [undefined, 'developer', 'architect'];
const naam = (rol: string | undefined): string => rol ?? 'main session';

describe('archive: every Bash write or delete action is deny', () => {
  const COMMANDOS = [
    `echo x > ${ARCHIEF}`,
    `cp a ${ARCHIEF}`,
    `rm ${ARCHIEF}`,
    `sed -i s/a/b/ ${ARCHIEF}`,
    `mv ${ARCHIEF} /tmp/x`,
    'tee docs/adr/archief/0003-nieuw.md',
  ];

  test.each(ROLLEN.flatMap((rol) => COMMANDOS.map((command) => ({ rol, command }))))(
    '$rol: $command',
    ({ rol, command }) => {
      expect([naam(rol), verdict(command, rol)]).toStrictEqual([naam(rol), 'deny']);
    },
  );
});

describe('archive: git mv to archief/', () => {
  test.each([`git mv ${GEWOON} docs/adr/archief/0002-y.md`, `git mv ${GEWOON} docs/adr/archief/`])(
    'main session: %s is not deny (the same file name)',
    (command) => {
      expect(verdict(command)).not.toBe('deny');
    },
  );

  test('main session: another target name is deny', () => {
    expect(verdict(`git mv ${GEWOON} docs/adr/archief/0009-ander.md`)).toBe('deny');
  });
});

describe('B1: the exception holds only for a target that does not exist yet and without other write targets', () => {
  test.each([
    'git mv -f docs/adr/0001-x.md docs/adr/archief/',
    'git mv -f docs/adr/0001-x.md docs/adr/archief/0001-x.md',
    'git mv docs/adr/0001-x.md docs/adr/archief/0001-x.md',
    'git mv docs/adr/0001-x.md docs/adr/archief/',
    `git mv ${GEWOON} docs/adr/archief/0002-y.md 2>${ARCHIEF}`,
  ])('main session: %s is deny', (command) => {
    expect(verdict(command)).toBe('deny');
  });

  test.each([`git mv ${GEWOON} docs/adr/archief/`, `git mv ${GEWOON} docs/adr/archief/0002-y.md`])(
    'main session: %s stays not deny (target does not exist)',
    (command) => {
      expect(verdict(command)).not.toBe('deny');
    },
  );

  test.each([
    'cp --target-directory=docs/adr/archief /tmp/0001-x.md',
    'cp -tdocs/adr/archief /tmp/0001-x.md',
    'mv -t docs/adr/archief /tmp/0001-x.md',
  ])('main session and developer: %s is deny', (command) => {
    expect([verdict(command), verdict(command, 'developer')]).toStrictEqual(['deny', 'deny']);
  });
});

describe('git restore of an archive file: only the index is not a write action', () => {
  test(`main session: git restore --staged ${ARCHIEF} is not deny`, () => {
    expect(verdict(`git restore --staged ${ARCHIEF}`)).not.toBe('deny');
  });
  test.each([
    `git restore ${ARCHIEF}`,
    `git restore --staged --worktree ${ARCHIEF}`,
    `git restore --staged x 2>${ARCHIEF}`,
  ])('main session: %s is deny', (command) => {
    expect(verdict(command)).toBe('deny');
  });
});

describe('I2: checkout and restore of the archive', () => {
  test.each(['git checkout HEAD -- docs/adr/archief', 'git restore docs/adr/archief'])(
    'main session: %s is deny',
    (command) => {
      expect(verdict(command)).toBe('deny');
    },
  );
});
