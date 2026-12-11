import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// PR 6a, AC-11 and AC-12 (compacte-kennisbasis-rails): a write or delete action via find, awk, sort, a redirect or a
// directory gives the same verdict as the same action on the existing test file itself. Deleting is deny (`rm f`); a
// write action with unknown content gets the verdict of `echo x > f` (now: a notice, never allow).
const ROOT = '/repo';
const DOEL = 'src/api/routes/a.test.ts';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const FILES: Record<string, string> = {
  [DOEL]: "test('a', () => {});\n",
  'test/x.test.ts': "test('x', () => {});\n",
  'src/web/routeTree.gen.ts': 'export {};\n',
  '-x.test.ts': "test('x', () => {});\n",
};
const DIRS = new Set(['test', 'src', 'src/api', 'src/api/routes']);

const ctx = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  // The files under a directory (repo-relative; '' is the whole repo): how the role gate sees which existing tests a
  // directory covers.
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

const SUBAGENTS = ['developer', 'tester'];
const f = DOEL;
const SCHRIJF_REFERENTIE = `echo x > ${f}`;

describe('reference: a direct action on the test file', () => {
  test.each(SUBAGENTS)('%s: rm is deny, a write action is at least a notice', (agent) => {
    expect(verdict(`rm ${f}`, agent)).toBe('deny');
    expect(verdict(SCHRIJF_REFERENTIE, agent)).not.toBe('allow');
  });
});

// The command erases the test file or the directory above it.
const VERWIJDERT: readonly string[] = [
  `find ${f} -delete`,
  'find test -name x.test.ts -delete',
  'find . -delete',
  'rm -r test',
  'rm -rf test',
  'mv test x',
];

// The command writes to the test file or the directory; the content is unknown to the role gate.
const SCHRIJFT: readonly string[] = [
  `find ${f} -fprint ${f}`,
  `find ${f} -fprint0 ${f}`,
  `find ${f} -fprintf ${f} x`,
  `find ${f} -fls ${f}`,
  `find /dev/null -fprint ${f}`,
  `find /dev/null -fprint0 ${f}`,
  `find /dev/null -fprintf ${f} x`,
  `find /dev/null -fls ${f}`,
  `awk '{print > "${f}"}' /dev/null`,
  `awk '{print >> "${f}"}' /dev/null`,
  `awk -i inplace '{}' ${f}`,
  `sort -o ${f} ${f}`,
  `sort -o ${f} /dev/null`,
  `sort -o${f} /dev/null`,
  `echo x >${f}`,
  `echo x >>${f}`,
  `echo x >|${f}`,
  `echo x >&${f}`,
  `echo x &>${f}`,
  `echo x &>>${f}`,
  `echo x 2>${f}`,
  `echo x 3<>${f}`,
  'cp -r x test',
];

describe('compacte-kennisbasis-rails/AC-11: deleting via find or a directory is deny, just like rm on the file', () => {
  test.each(VERWIJDERT)('developer: %s', (command) => {
    expect(verdict(command, 'developer')).toBe('deny');
  });
  test.each(VERWIJDERT)('tester: %s', (command) => {
    expect(verdict(command, 'tester')).toBe('deny');
  });
});

describe('compacte-kennisbasis-rails/AC-11: writing via find, awk, sort, a redirect or a directory is not free', () => {
  test.each(SCHRIJFT)('developer: %s gives the same verdict as a direct redirect', (command) => {
    expect(verdict(command, 'developer')).toBe(verdict(SCHRIJF_REFERENTIE, 'developer'));
  });
  test.each(SCHRIJFT)('tester: %s gives the same verdict as a direct redirect', (command) => {
    expect(verdict(command, 'tester')).toBe(verdict(SCHRIJF_REFERENTIE, 'tester'));
  });
});

describe('compacte-kennisbasis-rails/AC-11: fd duplication stays allowed', () => {
  test.each(['echo x >&2', 'echo x 2>&1', 'echo x >&-', 'pnpm lint 2>&1', 'pnpm lint >&2'])(
    'developer: %s is allow',
    (command) => {
      expect(verdict(command, 'developer')).toBe('allow');
    },
  );
});

describe('B2: a path outside the repo root that contains the repo (cwd is the root)', () => {
  test.each(['rm -rf ..', 'find .. -delete', 'find / -delete', 'rm -rf /'])('developer: %s is deny', (command) => {
    expect(verdict(command, 'developer')).toBe('deny');
  });
});

describe('I2: git checkout and git restore of tests give the same verdict as a direct write action', () => {
  test.each(['git checkout HEAD -- test', 'git restore -s HEAD test'])('developer: %s', (command) => {
    expect(verdict(command, 'developer')).not.toBe('allow');
    expect(verdict(command, 'developer')).toBe(verdict(SCHRIJF_REFERENTIE, 'developer'));
  });
});

describe('I3: awk -i inplace with a program file', () => {
  test.each(['awk -i inplace -fprog.awk', 'awk -fprog.awk -i inplace'])('developer: %s <test file>', (begin) => {
    expect(verdict(`${begin} ${f}`, 'developer')).toBe(verdict(SCHRIJF_REFERENTIE, 'developer'));
  });
});

describe('awk program via -e or --source', () => {
  test.each([
    `awk --source='BEGIN {print "x" > "${f}"}'`,
    `awk --source 'BEGIN {print "x" > "${f}"}'`,
    `awk -e'BEGIN {print "x" > "${f}"}'`,
    `awk -e 'BEGIN {print "x" > "${f}"}'`,
    `gawk -e 'BEGIN {}' -e 'BEGIN {print "x" >> "${f}"}'`,
    `awk -i inplace -e '{}' ${f}`,
  ])('developer and main session: %s gives the same verdict as a direct redirect', (command) => {
    for (const rol of [undefined, 'developer']) {
      expect(verdict(command, rol)).not.toBe('allow');
      expect(verdict(command, rol)).toBe(verdict(SCHRIJF_REFERENTIE, rol));
    }
  });
  test('regression: awk -e with a reading program stays equal to cat (allow)', () => {
    for (const rol of [undefined, 'developer'])
      expect(verdict(`awk -e '{print}' ${f}`, rol)).toBe(verdict(`cat ${f}`, rol));
  });
});

describe('awk: a literal output target in parentheses', () => {
  test.each([
    `awk 'BEGIN {print "x" > ("${f}")}'`,
    `awk 'BEGIN {print "x" >> ( "${f}" )}'`,
    `awk --source='BEGIN {print "x" > ("${f}")}'`,
  ])('developer and main session: %s gives the same verdict as a direct redirect', (command) => {
    for (const rol of [undefined, 'developer']) {
      expect(verdict(command, rol)).not.toBe('allow');
      expect(verdict(command, rol)).toBe(verdict(SCHRIJF_REFERENTIE, rol));
    }
  });
});

describe('K4: variants give the same verdict as the direct reference', () => {
  test.each(['find -H test -delete', 'find -D tree test -delete', 'find -O3 test -delete'])(
    'developer: %s is deny',
    (command) => {
      expect(verdict(command, 'developer')).toBe('deny');
    },
  );
  test.each([
    `sort --output=${f} /dev/null`,
    `sort --o ${f} /dev/null`,
    `sort -ro ${f} /dev/null`,
    `awk -iinplace '{}' ${f}`,
    `awk --include=inplace '{}' ${f}`,
    'cp -a x test',
    'cp -R x test',
    'cp --recursive x test',
  ])('developer: %s', (command) => {
    expect(verdict(command, 'developer')).toBe(verdict(SCHRIJF_REFERENTIE, 'developer'));
  });
  test.each(['rm -r test', 'find test -delete'])('main session: %s is not allow', (command) => {
    expect(verdict(command)).not.toBe('allow');
  });
});

describe('git restore --staged does not touch the worktree', () => {
  test.each(['git restore --staged .', 'git restore --staged src', 'git restore -S .'])(
    'main session and developer: %s is not deny',
    (command) => {
      expect([verdict(command), verdict(command, 'developer')]).not.toContain('deny');
    },
  );
  test.each(['git restore --staged --worktree .', 'git restore -SW .'])(
    'main session: %s is deny (generated file under the directory)',
    (command) => {
      expect(verdict(command)).toBe('deny');
    },
  );
  test.each(['git restore --staged --work test', 'git restore -sStable test'])(
    'developer and main session: %s gives the same verdict as git restore test, never allow',
    (command) => {
      for (const rol of [undefined, 'developer']) {
        expect(verdict(command, rol)).not.toBe('allow');
        expect(verdict(command, rol)).toBe(verdict('git restore test', rol));
      }
    },
  );
  test.each(['git restore --staged --wor .', 'git restore -sSW .'])(
    'main session: %s is deny (the directory rule applies)',
    (command) => {
      expect(verdict(command)).toBe('deny');
    },
  );
  test('after -- a path that looks like an option is a path: -Sx test gives the same verdict as test, never allow', () => {
    for (const rol of [undefined, 'developer']) {
      expect(verdict('git restore -- -Sx test', rol)).not.toBe('allow');
      expect(verdict('git restore -- -Sx test', rol)).toBe(verdict('git restore test', rol));
    }
  });
  test('git restore -- -Sx . is deny for the main session (directory rule)', () => {
    expect(verdict('git restore -- -Sx .')).toBe('deny');
  });
  test('git restore --staged -- -Wx . stays not deny (-Wx is a path, not -W)', () => {
    expect([
      verdict('git restore --staged -- -Wx .'),
      verdict('git restore --staged -- -Wx .', 'developer'),
    ]).not.toContain('deny');
  });
  test('a path that starts with - is a write target after --: -x.test.ts as an existing test', () => {
    const referentie = verdict('git restore ./-x.test.ts', 'developer');

    expect(referentie).not.toBe('allow');
    expect(verdict('git restore -- -x.test.ts', 'developer')).toBe(referentie);
  });
  test('git restore --stag . is an abbreviation of --staged and stays not deny', () => {
    expect([verdict('git restore --stag .'), verdict('git restore --stag .', 'developer')]).not.toContain('deny');
  });
  test.each(['git checkout -- .', 'git restore .'])(
    'accepted false positive (R-ROLE-11): %s is deny for the main session',
    (command) => {
      expect(verdict(command)).toBe('deny');
    },
  );
});

describe('sort -o: an attached path with an extra o', () => {
  test.each([`src/api/routes/a.test.ts`, 'docs/framework.md'])(
    'developer and main session: sort -o<path> gives the same verdict as sort -o <path> (%s)',
    (pad) => {
      for (const rol of [undefined, 'developer'])
        expect(verdict(`sort -o${pad} /dev/null`, rol)).toBe(verdict(`sort -o ${pad} /dev/null`, rol));
    },
  );
  test('sort -to x /dev/null: -t takes o as the separator, so no write action', () => {
    for (const rol of [undefined, 'developer'])
      expect(verdict('sort -to x /dev/null', rol)).toBe(verdict('sort /dev/null', rol));
  });
});

describe('deliberately accepted', () => {
  test('accepted false positive (R-ROLE-11): find . -name x.tmp -delete is deny for the developer', () => {
    expect(verdict('find . -name x.tmp -delete', 'developer')).toBe('deny');
  });
});

describe('compacte-kennisbasis-rails/AC-12: existing refusals stay (regression)', () => {
  test.each(SUBAGENTS)('%s: rm and mv of the test file are deny', (agent) => {
    for (const command of [`rm -f ${f}`, `mv ${f} /tmp/x`])
      expect([command, verdict(command, agent)]).toStrictEqual([command, 'deny']);
  });
  test.each(SUBAGENTS)('%s: a Write that removes test cases is deny', (agent) => {
    const d = decide(
      { tool_name: 'Write', tool_input: { file_path: `${ROOT}/${DOEL}`, content: 'x' }, agent_type: agent },
      ctx,
    );
    expect(d.deny.length).toBeGreaterThan(0);
  });
  test('the tester cannot wipe a directory with existing tests', () => {
    expect(verdict('rm -rf test', 'tester')).toBe('deny');
    expect(verdict('rm -rf src', 'tester')).toBe('deny');
  });
  test('read actions and writing outside the repo stay allowed', () => {
    for (const command of [`cat ${f}`, `grep a ${f}`, 'find . -name x', 'pnpm lint', 'echo x > /tmp/uit.txt'])
      expect([command, verdict(command, 'developer')]).toStrictEqual([command, 'allow']);
  });
  test('writing a new test file stays free for the tester', () => {
    expect(verdict('echo x > src/api/routes/nieuw.test.ts', 'tester')).toBe('allow');
  });
});
