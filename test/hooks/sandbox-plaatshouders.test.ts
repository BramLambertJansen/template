import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { isNulApparaat, SANDBOX_LEEG } from '../../rails/hooks/lib/sandbox-plaatshouders.mjs';
import { verifyWorktree } from '../../scripts/kit/pr-verify.mjs';
import { expectNegativeTable } from '../support/negative-table';

// sandbox-plaatshouders/AC-1 to AC-5 (ADR 0084 point 2, ADR 0091 point 2): a placeholder from the fixed list
// SANDBOX_LEEG in neither HEAD nor the index (an empty regular file, no executable bit, or a character device 1,3)
// does not block `pnpm pr:verify` (`verifyWorktree`). The effect test is dropped; the list and `verifyWorktree` stay.
//
// A test cannot create a character device (no `mknod`): so `isNulApparaat` gets a stat shape here with the fields
// `rdev` and `isCharacterDevice`, as `lstatSync` returns them.
const MIN = 90_000;
const GATES = readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8');

const LIJST = [
  '.bash_profile',
  '.bashrc',
  '.profile',
  '.zshrc',
  '.zprofile',
  '.gitconfig',
  '.gitmodules',
  '.ripgreprc',
  '.mcp.json',
  '.idea',
  '.claude/commands',
  '.claude/launch.json',
  '.claude/loop.md',
  '.claude/output-styles',
  '.claude/routines',
  '.claude/scheduled_tasks.json',
  '.claude/workflows',
  '.env',
  '.env.local',
];
const LEEG_VAN_STAT = ['.bashrc', '.mcp.json', '.gitmodules', '.claude/commands', '.claude/workflows'];
const TEMPLATE_IGNORE = 'node_modules/\n.env\n.env.*\n!.env.example\n';

// ---- helpers: real temporary git repositories with a local bare `origin` --------------------------------------------------

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
};
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function nieuweDir(naam: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), `sandbox-${naam}-`)));
  dirs.push(dir);
  return dir;
}

function procEnv(): NodeJS.ProcessEnv {
  const basis = Object.entries(process.env).filter(([naam]) => !naam.startsWith('GIT_') && naam !== 'RAILS_ANKER');
  return { ...Object.fromEntries(basis), ...GIT_ENV };
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: procEnv() });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function schrijf(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

function commit(root: string, bestanden: Record<string, string>): void {
  for (const [rel, text] of Object.entries(bestanden)) schrijf(root, rel, text);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'without hook');
}

/** One repository (worktree, branch main) with a local bare `origin`; `.env` is ignored. */
function wereld(objectFormat: 'sha1' | 'sha256' = 'sha1'): string {
  const bare = nieuweDir('bare');
  git(bare, 'init', '-q', '--bare', `--object-format=${objectFormat}`, '-b', 'main');
  const a = nieuweDir('a');
  git(a, 'init', '-q', `--object-format=${objectFormat}`, '-b', 'main');
  schrijf(a, 'src/a.ts', 'a\nb\n');
  schrijf(a, 'rails/x.mjs', 'x\n');
  schrijf(a, 'test/a.test.ts', "test('one', () => {});\n");
  schrijf(a, '.gitignore', 'node_modules/\n.env\n');
  schrijf(a, '.claude/gates.json', GATES);
  git(a, 'add', '-A');
  git(a, 'commit', '-qm', 'start');
  git(a, 'remote', 'add', 'origin', bare);
  git(a, 'push', '-q', '-u', 'origin', 'main');
  return a;
}

/** A worktree with the template's `.gitignore` rules for `.env` and a tracked file in `config/`. */
function templateWereld(): string {
  const a = wereld();
  commit(a, { '.gitignore': TEMPLATE_IGNORE, 'config/app.ts': 'export {};\n', '.env.example': 'A=\n' });
  git(a, 'push', '-q', 'origin', 'main');
  return a;
}

const leeg = (a: string, rel: string, mode = 0o644): void => {
  schrijf(a, rel, '');
  chmodSync(path.join(a, rel), mode);
};
const werkmap = (a: string) => ({ root: a, base: 'origin/main' });
const controle = (a: string): void => {
  verifyWorktree(werkmap(a));
};

// ---- the list and the character device ------------------------------------------------------------------------------------

describe('sandbox-plaatshouders/AC-1: the fixed list SANDBOX_LEEG', () => {
  test('SANDBOX_LEEG is literally in sandbox-plaatshouders.mjs and holds exactly the 19 paths from the spec', () => {
    expect([...SANDBOX_LEEG].toSorted()).toStrictEqual(LIJST.toSorted());
  });
});

describe('sandbox-plaatshouders/AC-2: isNulApparaat recognizes only a character device with major 1 and minor 3', () => {
  type Apparaat = { tekenapparaat: boolean; major: number; minor: number };
  const BASIS: Apparaat = { tekenapparaat: true, major: 1, minor: 3 };
  /** The fields of `lstatSync` that `isNulApparaat` uses; `rdev` has the Linux encoding major*256+minor. */
  const nulApparaat = (a: Apparaat): boolean =>
    isNulApparaat({ rdev: a.major * 256 + a.minor, isCharacterDevice: () => a.tekenapparaat });

  test('character device 1,3 (/dev/null) is a null device', () => {
    expect(nulApparaat(BASIS)).toBe(true);
  });

  test('every deviation from character device 1,3 is no null device', () => {
    expectNegativeTable<Apparaat>({
      base: BASIS,
      check: nulApparaat,
      cases: [
        { name: 'another device, character device 1,5', change: (b) => ({ ...b, minor: 5 }) },
        { name: 'a character device with major 5, minor 3', change: (b) => ({ ...b, major: 5 }) },
        { name: 'rdev 1,3 but no character device', change: (b) => ({ ...b, tekenapparaat: false }) },
      ],
    });
  });
});

describe('sandbox-plaatshouders/AC-3: pr:verify accepts no set of shielded paths from a CLI flag', () => {
  test(
    'an extra CLI flag is a usage error (argumentsFor knows only <nummer> [--watch])',
    () => {
      const a = wereld();
      const result = spawnSync(
        process.execPath,
        [path.resolve(import.meta.dirname, '../../scripts/kit/pr-verify.mjs'), '1', '--shielded=.env'],
        { cwd: a, encoding: 'utf8', env: procEnv(), timeout: 30_000 },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Gebruik: pnpm pr:verify');
    },
    MIN,
  );
});

// ---- sandbox-plaatshouders/AC-4: verifyWorktree ---------------------------------------------------------------------------------------------

describe('sandbox-plaatshouders/AC-4: verifyWorktree does not block on an untracked empty SANDBOX_LEEG path', () => {
  test.each([
    ['.bashrc (100644)', '.bashrc', 0o644],
    ['.bashrc (100664)', '.bashrc', 0o664],
    ['.mcp.json', '.mcp.json', 0o644],
    ['.gitmodules (untracked)', '.gitmodules', 0o644],
    ['.claude/commands', '.claude/commands', 0o644],
    [
      '.claude/output-styles as an empty file (the directory is already in werkmapNegeer)',
      '.claude/output-styles',
      0o644,
    ],
  ])(
    'an untracked empty %s does not block',
    (_naam, rel, mode) => {
      const a = wereld();
      leeg(a, rel, mode);
      expect(() => {
        controle(a);
      }).not.toThrow();
    },
    MIN,
  );

  test(
    'all paths from the example list at once, empty, do not block',
    () => {
      const a = wereld();
      for (const rel of LEEG_VAN_STAT) leeg(a, rel);
      expect(() => {
        controle(a);
      }).not.toThrow();
    },
    MIN,
  );

  test(
    'in a repository with object format sha256 an untracked empty .bashrc does not block either',
    () => {
      const a = wereld('sha256');
      leeg(a, '.bashrc');
      expect(() => {
        controle(a);
      }).not.toThrow();
    },
    MIN,
  );

  const blokkades: [string, string, (a: string) => void][] = [
    [
      '.bashrc with content',
      '.bashrc',
      (a) => {
        schrijf(a, '.bashrc', 'export X=1\n');
      },
    ],
    [
      'an empty rails/leeg.mjs (outside the list)',
      'rails/leeg.mjs',
      (a) => {
        leeg(a, 'rails/leeg.mjs');
      },
    ],
    [
      'an empty file .claude/output-styles with the executable bit',
      '.claude/output-styles',
      (a) => {
        leeg(a, '.claude/output-styles', 0o755);
      },
    ],
    [
      'an empty .bashrc with the executable bit',
      '.bashrc',
      (a) => {
        leeg(a, '.bashrc', 0o755);
      },
    ],
    [
      'a staged change: an empty .bashrc staged with git add',
      '.bashrc',
      (a) => {
        leeg(a, '.bashrc');
        git(a, 'add', '.bashrc');
      },
    ],
    [
      'a tracked .gitmodules that becomes empty',
      '.gitmodules',
      (a) => {
        commit(a, { '.gitmodules': '[submodule "x"]\n' });
        schrijf(a, '.gitmodules', '');
      },
    ],
    [
      'a symlink in place of .bashrc',
      '.bashrc',
      (a) => {
        symlinkSync('target', path.join(a, '.bashrc'));
      },
    ],
  ];

  test.each(blokkades)(
    '%s: does block',
    (_naam, rel, maak) => {
      const a = wereld();
      maak(a);
      expect(() => {
        controle(a);
      }).toThrow(rel);
    },
    MIN,
  );

  test(
    'an empty .bashrc next to a real change: the error names the change and not the .bashrc',
    () => {
      const a = wereld();
      leeg(a, '.bashrc');
      schrijf(a, 'src/nieuw.ts', 'x\n');
      let melding = '';
      try {
        controle(a);
      } catch (error) {
        melding = error instanceof Error ? error.message : String(error);
      }
      expect(melding).toContain('src/nieuw.ts');
      expect(melding).not.toContain('.bashrc');
    },
    MIN,
  );
});

// ---- sandbox-plaatshouders/AC-5: .env and .env.local --------------------------------------------------------------------------------------------

describe('sandbox-plaatshouders/AC-5: worktree check (verifyWorktree)', () => {
  /** A repository that does not ignore `.env`. */
  function zonderEnvRegels(): string {
    const a = wereld();
    commit(a, { '.gitignore': 'node_modules/\n' });
    git(a, 'push', '-q', 'origin', 'main');
    return a;
  }

  test.each(['.env', '.env.local'])(
    'without .env rules in .gitignore: an untracked empty %s does not block',
    (rel) => {
      const a = zonderEnvRegels();
      leeg(a, rel);
      expect(() => {
        controle(a);
      }).not.toThrow();
    },
    MIN,
  );

  test(
    'without .env rules in .gitignore: a .env with content does block',
    () => {
      const a = zonderEnvRegels();
      schrijf(a, '.env', 'A=1\n');
      expect(() => {
        controle(a);
      }).toThrow('.env');
    },
    MIN,
  );

  test(
    'with the rules of the template verifyWorktree does not see an empty or filled .env and .env.local',
    () => {
      const a = templateWereld();
      leeg(a, '.env');
      schrijf(a, '.env.local', 'A=1\n');
      expect(() => {
        controle(a);
      }).not.toThrow();
    },
    MIN,
  );
});
