import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { selfLoadingPattern } from '../../rails/hooks/lib/self-loading.mjs';

// Spec rolhek-vooraf AC-3 (ADR 0071 point 2): what git, Claude Code or pnpm loads by itself, the role gate checks
// beforehand on every word of the command. `.git/**` is deny for every role; the other self-loading paths deny for a
// subagent and ask for the main session.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const ctx = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: () => null,
  committed: () => false,
  isDir: () => false,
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

function reasons(command: string, agent?: string): string {
  const d = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    ctx,
  );
  return [...d.deny, ...d.ask].join('\n');
}

describe('rolhek-vooraf/AC-3: the fixed list in .claude/gates.json', () => {
  test('the list from the spec, with .cache as the exception', () => {
    expect(config.selfLoading).toStrictEqual([
      '.git/**',
      '.claude/hooks/**',
      '!.claude/hooks/.cache/**',
      '.claude/settings.json',
      'lefthook.yml',
      '.pnpmfile.cjs',
    ]);
  });

  test.each([
    ['.git/config', '.git/**'],
    ['.git', '.git/**'],
    ['.Git/config', '.git/**'],
    ['.claude/hooks/effect.mjs', '.claude/hooks/**'],
    ['.claude/settings.json', '.claude/settings.json'],
    ['lefthook.yml', 'lefthook.yml'],
    ['.pnpmfile.cjs', '.pnpmfile.cjs'],
    ['.gi[t]/hooks/x', '.git/**'],
    ['.g?t/config', '.git/**'],
    ['*.yml', 'lefthook.yml'],
  ])('%s points to %s', (rel, pattern) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(pattern);
  });

  test.each([
    '.claude/hooks/.cache/stub.mjs',
    '.claude/settings.local.json',
    '.claude',
    'src/lefthook.yml',
    '*.json',
    '?git/config',
  ])('%s points to nothing', (rel) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBeNull();
  });
});

describe('rolhek-vooraf/AC-3: evidence for the developer', () => {
  test.each([
    'cp x .git/hooks/pre-commit',
    'tee .git/config',
    'dd of=.git/packed-refs',
    `node -e "require('fs').writeFileSync('.git/refs/remotes/origin/main','x')"`,
    'cat x > .git/hooks/pre-commit',
    'git show HEAD:x > .git/hooks/pre-commit',
    'git diff --output=.git/hooks/pre-commit',
    'git format-patch -o .git/hooks',
    'cp x .gi[t]/hooks/pre-commit',
    `node -e "require('fs').writeFileSync('.claude/hooks/effect.mjs','x')"`,
    'git checkout main -- .claude/hooks/effect.mjs',
    'git restore --source=main lefthook.yml',
    'git apply x.patch',
    'git stash pop',
    'git checkout main .',
    'git checkout main .claude',
    'git restore .',
    // Review PR 1: detours via another directory, pathspec magic, directories above self-loading paths, sed writes.
    'git -C .git/hooks checkout main -- pre-commit',
    'cd .git && git checkout main -- hooks/pre-commit',
    'cd .claude && cp /tmp/x hooks/effect.mjs',
    'cd src && echo x > ../lefthook.yml',
    'git --work-tree=/tmp/w checkout main -- src/x.ts',
    'git --git-dir=.git --work-tree=. restore src/x.ts',
    'git checkout main -- :/lefthook.yml',
    'git checkout main -- :(top).claude/settings.json',
    'git checkout main -- src/../lefthook.yml',
    'git checkout main -- lefthook\\.yml',
    'git restore --pathspec-from-file=/tmp/lijst',
    'git checkout main --pathspec-from-file=/tmp/lijst',
    'git apply -- x.patch',
    'git am -- x.mbox',
    'cp -r /tmp/x/. .',
    'cp -r /tmp/x .claude',
    'rsync -a /tmp/x/ .',
    'cp /tmp/x/.pnpmfile.cjs /tmp/x/lefthook.yml .',
    'mv /tmp/hooks .claude/',
    'tar -xf x.tar',
    'tar -x -f x.tar -C .claude',
    'tar --extract --file=x.tar --directory=.',
    'unzip -o x.zip',
    'unzip x.zip -d .claude',
    "sed -n 'w .claude/settings.json' src/x.ts",
    "sed 's/a/b/w lefthook.yml' src/x.ts",
    'sed -f script.sed lefthook.yml',
    // Second review round: wrappers, variable directories, paths as branch name, erasing above self-loading paths, git
    // outside the read list, sed commands and more extractors.
    'env -C .claude git checkout -- hooks/x.mjs',
    'env --chdir=.claude cp /tmp/x hooks/x.mjs',
    'D=.claude; cd $D && git checkout -- hooks/x.mjs',
    'cd "$(echo .claude)" && cp /tmp/x hooks/x.mjs',
    'git checkout .',
    'git checkout .claude',
    'rm -rf .claude',
    'rm -rf .',
    'mv .claude /tmp/o',
    'mv /tmp/evil .claude',
    'find . -delete',
    'find .claude -exec rm {} +',
    'git merge-file lefthook.yml a b',
    'git clone /tmp/r .claude/hooks/new',
    'git submodule add /tmp/r .claude/hooks/s',
    'git bundle create .git/x HEAD',
    "sed 's|a|b|w lefthook.yml' src/x",
    "sed '$!w lefthook.yml' src/x",
    "sed 'e cp /tmp/x lefthook.yml' src/x",
    "sed -e 's/a/b/e' lefthook.yml",
    'bsdtar -xf x.tar',
    'cpio -id < x.cpio',
    '7z x x.zip',
    '7z x x.zip -o.claude',
    // Third review round.
    'cp --target-directory=.claude /tmp/x/settings.json',
    'cp -t.claude /tmp/x/settings.json',
    'mv -t.claude /tmp/x/settings.json',
    'mv --target-directory=.claude /tmp/x/hooks',
    'ln -t.claude /tmp/x/settings.json',
    'git rm -r .claude',
    'git rm -rf .',
    'cd .claude && git rm -r .',
    "git rm -r ':/'",
    'git mv .claude x',
    'git sparse-checkout set src',
    'env -C.claude cp /tmp/x hooks/x.mjs',
    'cd ~ && cp /tmp/x lefthook.yml',
    'cd - && cp /tmp/x lefthook.yml',
  ])('%s is deny', (command) => {
    expect(verdict(command, 'developer')).toBe('deny');
  });

  // Spec guard-hard-core: these are refused for another reason too, so the verdict alone does not show this rule.
  test.each(['git --work-tree=/tmp/w checkout main -- src/x.ts', 'git --git-dir=.git --work-tree=. restore src/x.ts'])(
    '%s is refused for the worktree that is written',
    (command) => {
      expect(reasons(command, 'developer')).toContain('the role gate does not see which worktree is written');
    },
  );

  test.each([
    'git checkout -- src/x.ts',
    'git restore src/x.ts',
    'git checkout feat/x',
    'git switch -c feat/y',
    'cat .git/HEAD',
    'jq . .claude/settings.json',
    'sed -n 1p lefthook.yml',
    'ls .claude/hooks',
    'echo x > /tmp/x/.git/config',
    'echo x > .claude/hooks/.cache/stub.mjs',
    'git -C /tmp/elders checkout main -- x',
    'cd src && echo x > lefthook.yml',
    'cp -r /tmp/x src/y',
    'cp /tmp/a src/b',
    'tar -xf x.tar -C /tmp/y',
    'unzip x.zip -d /tmp/y',
    "sed -n '/x/p' lefthook.yml",
    'git checkout main -- src/x.ts',
    'git checkout src',
    'cd "$(git rev-parse --show-toplevel)" && echo x > src/x.ts',
    'cd $D && git status',
    'cd $D && cat lefthook.yml',
    'rm -rf src/tmp',
    'mv src/a.ts src/b.ts',
    'find src -name x.tmp -delete',
    'git log -p lefthook.yml',
    'git add lefthook.yml',
    'git commit -m "lefthook.yml bijgewerkt"',
    "sed -n '1,5p' lefthook.yml",
    'tar -tf x.tar',
    '7z l x.zip',
    'git rm --cached -r .claude',
    'git rm src/x.ts',
    'git mv src/a.ts src/b.ts',
    'cp -t src /tmp/a.ts',
  ])('%s does not touch the self-loading rule', (command) => {
    expect(reasons(command, 'developer')).not.toContain('self-loading');
  });
});

describe('rolhek-vooraf/AC-3: the main session', () => {
  test('tee .git/config is deny', () => {
    expect(verdict('tee .git/config')).toBe('deny');
  });

  test.each(['rm -rf .claude', 'mv .claude /tmp/o', 'git checkout .claude', 'cd $D && echo x > hooks/x.mjs'])(
    '%s is ask',
    (command) => {
      expect(verdict(command)).toBe('ask');
    },
  );

  test('git checkout <ref> -- .claude/hooks/effect.mjs is ask', () => {
    expect(verdict('git checkout main -- .claude/hooks/effect.mjs')).toBe('ask');
  });

  test.each([
    'git push -u origin feat/x',
    'git fetch origin main',
    'cat .git/HEAD',
    'jq . .claude/settings.json',
    'git merge origin/main',
    'git stash pop',
    'git checkout feat/y',
  ])('%s passes', (command) => {
    expect(reasons(command)).not.toContain('self-loading');
  });
});

// Lessons #583 and #587, rolhek-vooraf/AC-2 (c): a `]` right after `[` (or after `[!`/`[^`) belongs to the class, as
// in bash; a pattern that yields no valid class is no glob and gives no internal error.
describe('rolhek-vooraf/AC-2 (c): character class with ] as the first character', () => {
  test.each([
    ['lefthook.ym[]l]', 'lefthook.yml'],
    ['lefthook.ym[!]]', 'lefthook.yml'],
    ['.git/confi[]g]', '.git/**'],
    ['lefthook.ym[^x]', 'lefthook.yml'],
    ['lefthook.ym[!x]', 'lefthook.yml'],
  ])('%s points to %s', (rel, pattern) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(pattern);
  });

  test('[]x(] is not a valid class: no throw, no match', () => {
    expect(() => selfLoadingPattern('[]x(]', config.selfLoading ?? [])).not.toThrow();
    expect(selfLoadingPattern('[]x(]', config.selfLoading ?? [])).toBeNull();
  });

  test('echo x > lefthook.ym[]l] is deny for the developer, like echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[]l]', 'developer')).toBe('deny');
    expect(reasons('echo x > lefthook.ym[]l]', 'developer')).toContain('self-loading');
  });
});

// Lesson #618, rolhek-vooraf/AC-3: a glob that can match it according to bash (without dotglob) counts as the path.
// POSIX classes (`[:lower:]`), equivalence classes (`[=l=]`) and collating symbols (`[.l.]`) belong inside the class.
describe('rolhek-vooraf/AC-3: POSIX classes in a glob', () => {
  test.each([
    ['lefthook.ym[[:lower:]]', 'lefthook.yml'],
    ['lefthook.ym[[:alpha:]]', 'lefthook.yml'],
    ['lefthook.ym[![:digit:]]', 'lefthook.yml'],
    ['lefthook.ym[[=l=]]', 'lefthook.yml'],
    ['lefthook.ym[[.l.]]', 'lefthook.yml'],
    ['.gi[[:alpha:]]/config', '.git/**'],
    ['.git/confi[[:alpha:]]', '.git/**'],
  ])('%s points to %s', (rel, pattern) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(pattern);
  });

  // Owner decision 7 November 2026: a class with a named part fails closed (bash 5.2 and 5.3 read it differently). So a
  // class that does not match in bash counts too: stricter than bash, never narrower. Was: null (does not match).
  test.each(['lefthook.ym[[:digit:]]', 'lefthook.ym[[:upper:]]', 'lefthook.ym[![:alpha:]]', 'lefthook.ym[[=x=]]'])(
    '%s: stricter than bash, the class fails closed and points to lefthook.yml',
    (rel) => {
      expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe('lefthook.yml');
    },
  );

  // Precision: even after failing closed no one-character reading matches the name (other stem or a non-matching tail).
  test.each(['lefthook.yz[[:digit:]]', 'lefthook.ym[[:digit:]]x', 'lefthook.y[[:upper:]]', 'lefthook.ym[![:alpha:]]x'])(
    '%s does not match a self-loading path even after failing closed',
    (rel) => {
      expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBeNull();
    },
  );

  test('[ without a closing ] is literal: lefthook.ym[!] does not touch lefthook.yml', () => {
    expect(selfLoadingPattern('lefthook.ym[!]', config.selfLoading ?? [])).toBeNull();
    expect(selfLoadingPattern('lefthook.ym[^]', config.selfLoading ?? [])).toBeNull();
  });

  test('echo x > lefthook.ym[[:lower:]] is deny for the developer, like echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[[:lower:]]', 'developer')).toBe('deny');
    expect(reasons('echo x > lefthook.ym[[:lower:]]', 'developer')).toContain('self-loading');
    expect(verdict('echo x > lefthook.ym[[=l=]]', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.ym[[:lower:]] is ask for the main session, like echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml')).toBe('ask');
    expect(verdict('echo x > lefthook.ym[[:lower:]]')).toBe('ask');
    expect(verdict('echo x > .gi[[:alpha:]]/config')).toBe('deny');
  });

  // Was: does not hit the rule. Now stricter than bash (owner decision 7 November 2026: a named class fails closed).
  test('a POSIX class that does not match in bash fails closed: stricter than bash, self-loading for the developer', () => {
    expect(reasons('echo x > lefthook.ym[[:digit:]]', 'developer')).toContain('self-loading');
  });

  test('a POSIX class that no one-character reading matches does not touch the rule', () => {
    expect(reasons('echo x > lefthook.ym[[:digit:]]x', 'developer')).not.toContain('self-loading');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-2 (c): `a-[:digit:]` in a class gives no internal error. Bash reads
// `[a-[:digit:]]` as {a, -, 0-9}: the hyphen is then a literal character next to the range. That is stricter than
// bash (bash does not match `lefthook.ym[a-[:digit:]l]` on `lefthook.yml`); stricter is allowed, never narrower.
describe('rolhek-vooraf/AC-2 (c): a range followed by a POSIX class gives no internal error', () => {
  test.each(['foo[a-[:digit:]]', 'foo[a-[:alpha:]]', 'foo[!a-[:punct:]]'])(
    '%s: no throw in selfLoadingPattern',
    (rel) => {
      expect(() => selfLoadingPattern(rel, config.selfLoading ?? [])).not.toThrow();
      expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBeNull();
    },
  );

  test.each(['foo[a-[:digit:]]', 'foo[a-[:alpha:]]', 'foo[!a-[:punct:]]'])(
    'echo x > %s: no internal error and no self-loading reason for main session and developer',
    (path) => {
      for (const agent of [undefined, 'developer']) {
        const command = `echo x > ${path}`;
        expect(() => reasons(command, agent)).not.toThrow();
        const text = reasons(command, agent);
        expect({ agent, interneFout: /internal error/i.test(text) }).toEqual({ agent, interneFout: false });
        expect({ agent, selfLoading: /self-loading/i.test(text) }).toEqual({ agent, selfLoading: false });
      }
    },
  );

  test('lefthook.ym[a-[:digit:]l] points to lefthook.yml (stricter than bash: class {a, -, 0-9, l})', () => {
    expect(selfLoadingPattern('lefthook.ym[a-[:digit:]l]', config.selfLoading ?? [])).toBe('lefthook.yml');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: an equivalence or collating class right after a text is in bash a
// literal hyphen plus that class: `[t[=-=]a]` is {t, -, a}. A back route to `.git` and lefthook.yml.
describe('rolhek-vooraf/AC-3: [=-=] and [.-.] in a class', () => {
  test.each([
    ['.gi[t[=-=]a]/packed-refs', '.git/**'],
    ['.gi[t[.-.]a]/packed-refs', '.git/**'],
    ['lefthook.y[m[=-=]a]l', 'lefthook.yml'],
    ['lefthook.y[m[.-.]a]l', 'lefthook.yml'],
  ])('%s points to %s', (rel, pattern) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(pattern);
  });

  test('echo x > .gi[t[=-=]a]/packed-refs is deny for main session and developer', () => {
    for (const agent of [undefined, 'developer']) {
      expect({ agent, v: verdict('echo x > .gi[t[=-=]a]/packed-refs', agent) }).toEqual({ agent, v: 'deny' });
      expect({ agent, v: verdict('echo x > .gi[t[.-.]a]/packed-refs', agent) }).toEqual({ agent, v: 'deny' });
    }
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: a negation counts case-sensitively (bash): `[!L]` does not exclude `l`.
describe('rolhek-vooraf/AC-3: negation with an upper-case letter', () => {
  test('lefthook.ym[!L] points to lefthook.yml', () => {
    expect(selfLoadingPattern('lefthook.ym[!L]', config.selfLoading ?? [])).toBe('lefthook.yml');
  });

  test('echo x > lefthook.ym[!L] is deny for the developer and ask for the main session', () => {
    expect(verdict('echo x > lefthook.ym[!L]', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[!L]')).toBe('ask');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: coverage of the .git behaviour for a class or `?` (regression guard).
describe('rolhek-vooraf/AC-3: .git via a class or ?', () => {
  test.each(['echo x > .gi[t]/config', 'echo x > .g?t/config'])(
    '%s is deny for the main session and the developer',
    (command) => {
      expect(verdict(command)).toBe('deny');
      expect(verdict(command, 'developer')).toBe('deny');
    },
  );
});

// Lesson #622 (B2): in bash a collating symbol `[.x.]` may bound a range (`[a-[.z.]]`, `[[.a.]-z]`); `[=x=]` and
// `[:naam:]` may not. So bash lets `.gi[a-[.z.]]` and `.gi[[.a.]-z]` match `.git`: a back route if the code misses
// them.
describe('rolhek-vooraf/AC-3 (B2): collating symbol as range start or end', () => {
  test.each([
    ['.gi[a-[.z.]]/config', '.git/**'],
    ['.gi[[.a.]-z]/config', '.git/**'],
    ['lefthook.y[a-[.z.]]l', 'lefthook.yml'],
  ])('selfLoadingPattern(%s) is %s', (rel, expected) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(expected);
  });

  test.each(['.gi[a-[.z.]]/config', '.gi[[.a.]-z]/config'])(
    'echo x > %s is deny for the main session and the developer',
    (path) => {
      expect(verdict(`echo x > ${path}`)).toBe('deny');
      expect(verdict(`echo x > ${path}`, 'developer')).toBe('deny');
    },
  );
});

// Lesson #622 (B3): the tokenizer removes escapes and quotes before the glob conversion; bash reads them as class
// characters. Owner decision: fail closed. A glob class in a word or redirect of a command whose raw text contains a
// `\` matches every character.
describe('rolhek-vooraf/AC-3 (B3): an escape in a glob class fails closed', () => {
  test.each(['echo x > .g[\\!i]t/config', 'echo x > .gi[a\\]t]/config', "echo x > .gi[a'\\'-u]/config"])(
    '%s is deny for the main session and the developer',
    (command) => {
      for (const agent of [undefined, 'developer']) {
        expect({ agent, v: verdict(command, agent) }).toEqual({ agent, v: 'deny' });
      }
    },
  );

  test('echo x > lefthook.y[\\!m]l is deny for the developer and ask for the main session', () => {
    expect(verdict('echo x > lefthook.y[\\!m]l', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.y[\\!m]l')).toBe('ask');
  });

  // Regression guard: a `\` without a class to a plain path does not change.
  test('echo x > src/a\\ b.txt (backslash, no class, ordinary path) is neither ask nor deny', () => {
    for (const agent of [undefined, 'developer']) {
      expect({ agent, v: verdict('echo x > src/a\\ b.txt', agent) }).toEqual({
        agent,
        v: verdict('echo x > src/a-b.txt', agent),
      });
    }
  });
});

// Owner decision 7 November 2026: a class with a named part (`[=x=]`, `[:naam:]`, `[.x.]`) fails closed. Reason:
// bash 5.2 (Ubuntu 24.04, the CI runner) and 5.3 read such a class differently (`.gi[[=t=]]x]` matches `.git` in 5.2,
// not in 5.3), and the code imitates neither. It reads such a class literally, as a bash class and as one arbitrary
// character up to every later `]`, on every bash version: stricter than bash, never narrower. The 5.2 behaviour is the
// reason for these cases, not the tested model.
describe('rolhek-vooraf/AC-3: a class with a named part fails closed (reason: bash 5.2 and 5.3 differ)', () => {
  test.each([
    ['.gi[[=t=]]x]/config', '.git/**'],
    ['lefthook.y[[=m=]]q]l', 'lefthook.yml'],
  ])('selfLoadingPattern(%s) is %s', (rel, expected) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(expected);
  });

  test('echo x > .gi[[=t=]]x]/config is deny for the main session and the developer', () => {
    expect(verdict('echo x > .gi[[=t=]]x]/config')).toBe('deny');
    expect(verdict('echo x > .gi[[=t=]]x]/config', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.y[[=m=]]q]l is ask for the main session and deny for the developer, like lefthook.yml', () => {
    expect(verdict('echo x > lefthook.y[[=m=]]q]l')).toBe('ask');
    expect(verdict('echo x > lefthook.y[[=m=]]q]l', 'developer')).toBe('deny');
  });

  // If the skipped character is the `[` of a following named part, the class ends earlier, at the `]` of that part,
  // and the rest is plain pattern: `lefthook.y[[=m=][=z=][l]` is `m` (via `[=m=]`), class closed at the `=]` of
  // `[=z=]`, then the new class `[l]`: `lefthook.yml`. Likewise `.g[[=i=][=z=][t]` is `.git`.
  test.each([
    ['.g[[=i=][=z=][t]/config', '.git/**'],
    ['lefthook.y[[=m=][=z=][l]', 'lefthook.yml'],
  ])('selfLoadingPattern(%s) is %s (the skipped character is the [ of a following part)', (rel, expected) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(expected);
  });

  test('echo x > .g[[=i=][=z=][t]/config is deny for the main session and the developer', () => {
    expect(verdict('echo x > .g[[=i=][=z=][t]/config')).toBe('deny');
    expect(verdict('echo x > .g[[=i=][=z=][t]/config', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.y[[=m=][=z=][l] is ask for the main session and deny for the developer, like lefthook.yml', () => {
    expect(verdict('echo x > lefthook.y[[=m=][=z=][l]')).toBe('ask');
    expect(verdict('echo x > lefthook.y[[=m=][=z=][l]', 'developer')).toBe('deny');
  });

  // Was: points nowhere. Now stricter than bash (owner decision 7 November 2026: a named class fails closed): `ym` plus
  // one arbitrary character up to a later `]` is `lefthook.yml`.
  test.each(['lefthook.ym[[:digit:]]', 'lefthook.ym[[=x=]]', 'lefthook.ym[[=x=]]]'])(
    'selfLoadingPattern(%s): stricter than bash, points to lefthook.yml',
    (rel) => {
      expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe('lefthook.yml');
    },
  );

  // Precision guard: where no one-character reading matches the name, a named part points nowhere.
  test.each(['lefthook.ym[[:digit:]]x', 'lefthook.ym[[=x=]]x', 'lefthook.yz[[=x=]]'])(
    'selfLoadingPattern(%s) points to nothing',
    (rel) => {
      expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBeNull();
    },
  );

  // Review: after a named part more text before the closing `]`; every reading of the class counts.
  test('echo x > lefthook.ym[[=x=]]l] is ask for the main session and deny for the developer', () => {
    expect(selfLoadingPattern('lefthook.ym[[=x=]]l]', config.selfLoading ?? [])).toBe('lefthook.yml');
    expect(verdict('echo x > lefthook.ym[[=x=]]l]')).toBe('ask');
    expect(verdict('echo x > lefthook.ym[[=x=]]l]', 'developer')).toBe('deny');
  });

  test('echo x > .gi[![=x=]]q]/config is deny for the main session and the developer', () => {
    expect(selfLoadingPattern('.gi[![=x=]]q]/config', config.selfLoading ?? [])).toBe('.git/**');
    expect(verdict('echo x > .gi[![=x=]]q]/config')).toBe('deny');
    expect(verdict('echo x > .gi[![=x=]]q]/config', 'developer')).toBe('deny');
  });
});

// Review lesson #622: a malformed named part (`[=][x=]`) swallows the last `]`, so our reader does not see the class
// close. Bash 5.2 still lets `.gi[t[=][x=]` match `.git`. If a word contains `[=`, `[:` or `[.` anywhere, every `[`
// with a later `]` in that word is read broadly.
describe('rolhek-vooraf/AC-3: a malformed named part that swallows the closing ] fails closed', () => {
  test.each([
    ['.gi[t[=][x=]/config', '.git/**'],
    ['.gi[t[:][x:]/config', '.git/**'],
    ['.gi[t[.][x.]/config', '.git/**'],
    ['lefthook.ym[l[=][x=]', 'lefthook.yml'],
  ])('selfLoadingPattern(%s) is %s', (rel, expected) => {
    expect(selfLoadingPattern(rel, config.selfLoading ?? [])).toBe(expected);
  });

  test('echo x > .gi[t[=][x=]/config is deny for the main session and the developer', () => {
    expect(verdict('echo x > .gi[t[=][x=]/config')).toBe('deny');
    expect(verdict('echo x > .gi[t[=][x=]/config', 'developer')).toBe('deny');
  });
});
