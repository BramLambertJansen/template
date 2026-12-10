import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { zelfladendPatroon } from '../../rails/hooks/lib/zelfladend.mjs';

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

function redenen(command: string, agent?: string): string {
  const d = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    ctx,
  );
  return [...d.deny, ...d.ask].join('\n');
}

describe('rolhek-vooraf/AC-3: de vaste lijst in .claude/gates.json', () => {
  test('de lijst uit de spec, met .cache als uitzondering', () => {
    expect(config.zelfladend).toStrictEqual([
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
  ])('%s wijst naar %s', (rel, patroon) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(patroon);
  });

  test.each([
    '.claude/hooks/.cache/stub.mjs',
    '.claude/settings.local.json',
    '.claude',
    'src/lefthook.yml',
    '*.json',
    '?git/config',
  ])('%s wijst nergens naar', (rel) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBeNull();
  });
});

describe('rolhek-vooraf/AC-3: bewijs voor de developer', () => {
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
  ])('%s raakt de zelfladende regel niet', (command) => {
    expect(redenen(command, 'developer')).not.toContain('self-loading');
  });
});

describe('rolhek-vooraf/AC-3: de hoofdsessie', () => {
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
  ])('%s gaat door', (command) => {
    expect(redenen(command)).not.toContain('self-loading');
  });
});

// Lessons #583 and #587, rolhek-vooraf/AC-2 (c): a `]` right after `[` (or after `[!`/`[^`) belongs to the class, as
// in bash; a pattern that yields no valid class is no glob and gives no internal error.
describe('rolhek-vooraf/AC-2 (c): tekenklasse met ] als eerste teken', () => {
  test.each([
    ['lefthook.ym[]l]', 'lefthook.yml'],
    ['lefthook.ym[!]]', 'lefthook.yml'],
    ['.git/confi[]g]', '.git/**'],
    ['lefthook.ym[^x]', 'lefthook.yml'],
    ['lefthook.ym[!x]', 'lefthook.yml'],
  ])('%s wijst naar %s', (rel, patroon) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(patroon);
  });

  test('[]x(] is geen geldige klasse: geen throw, geen treffer', () => {
    expect(() => zelfladendPatroon('[]x(]', config.zelfladend ?? [])).not.toThrow();
    expect(zelfladendPatroon('[]x(]', config.zelfladend ?? [])).toBeNull();
  });

  test('echo x > lefthook.ym[]l] is deny voor de developer, zoals echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[]l]', 'developer')).toBe('deny');
    expect(redenen('echo x > lefthook.ym[]l]', 'developer')).toContain('self-loading');
  });
});

// Lesson #618, rolhek-vooraf/AC-3: a glob that can match it according to bash (without dotglob) counts as the path.
// POSIX classes (`[:lower:]`), equivalence classes (`[=l=]`) and collating symbols (`[.l.]`) belong inside the class.
describe('rolhek-vooraf/AC-3: POSIX-klassen in een glob', () => {
  test.each([
    ['lefthook.ym[[:lower:]]', 'lefthook.yml'],
    ['lefthook.ym[[:alpha:]]', 'lefthook.yml'],
    ['lefthook.ym[![:digit:]]', 'lefthook.yml'],
    ['lefthook.ym[[=l=]]', 'lefthook.yml'],
    ['lefthook.ym[[.l.]]', 'lefthook.yml'],
    ['.gi[[:alpha:]]/config', '.git/**'],
    ['.git/confi[[:alpha:]]', '.git/**'],
  ])('%s wijst naar %s', (rel, patroon) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(patroon);
  });

  // Owner decision 7 November 2026: a class with a named part fails closed (bash 5.2 and 5.3 read it differently). So a
  // class that does not match in bash counts too: stricter than bash, never narrower. Was: null (does not match).
  test.each(['lefthook.ym[[:digit:]]', 'lefthook.ym[[:upper:]]', 'lefthook.ym[![:alpha:]]', 'lefthook.ym[[=x=]]'])(
    '%s: strenger dan bash, de klasse valt dicht en wijst naar lefthook.yml',
    (rel) => {
      expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe('lefthook.yml');
    },
  );

  // Precision: even after failing closed no one-character reading matches the name (other stem or a non-matching tail).
  test.each(['lefthook.yz[[:digit:]]', 'lefthook.ym[[:digit:]]x', 'lefthook.y[[:upper:]]', 'lefthook.ym[![:alpha:]]x'])(
    '%s past ook na het dichtvallen niet op een zelfladend pad',
    (rel) => {
      expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBeNull();
    },
  );

  test('[ zonder sluitende ] is letterlijk: lefthook.ym[!] raakt lefthook.yml niet', () => {
    expect(zelfladendPatroon('lefthook.ym[!]', config.zelfladend ?? [])).toBeNull();
    expect(zelfladendPatroon('lefthook.ym[^]', config.zelfladend ?? [])).toBeNull();
  });

  test('echo x > lefthook.ym[[:lower:]] is deny voor de developer, zoals echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[[:lower:]]', 'developer')).toBe('deny');
    expect(redenen('echo x > lefthook.ym[[:lower:]]', 'developer')).toContain('self-loading');
    expect(verdict('echo x > lefthook.ym[[=l=]]', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.ym[[:lower:]] is ask voor de hoofdsessie, zoals echo x > lefthook.yml', () => {
    expect(verdict('echo x > lefthook.yml')).toBe('ask');
    expect(verdict('echo x > lefthook.ym[[:lower:]]')).toBe('ask');
    expect(verdict('echo x > .gi[[:alpha:]]/config')).toBe('deny');
  });

  // Was: does not hit the rule. Now stricter than bash (owner decision 7 November 2026: a named class fails closed).
  test('een POSIX-klasse die in bash niet past valt dicht: strenger dan bash, zelfladend voor de developer', () => {
    expect(redenen('echo x > lefthook.ym[[:digit:]]', 'developer')).toContain('self-loading');
  });

  test('een POSIX-klasse waar geen één-teken-lezing op past raakt de regel niet', () => {
    expect(redenen('echo x > lefthook.ym[[:digit:]]x', 'developer')).not.toContain('self-loading');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-2 (c): `a-[:digit:]` in a class gives no internal error. Bash reads
// `[a-[:digit:]]` as {a, -, 0-9}: the hyphen is then a literal character next to the range. That is stricter than
// bash (bash does not match `lefthook.ym[a-[:digit:]l]` on `lefthook.yml`); stricter is allowed, never narrower.
describe('rolhek-vooraf/AC-2 (c): bereik gevolgd door een POSIX-klasse geeft geen interne fout', () => {
  test.each(['foo[a-[:digit:]]', 'foo[a-[:alpha:]]', 'foo[!a-[:punct:]]'])(
    '%s: geen throw in zelfladendPatroon',
    (rel) => {
      expect(() => zelfladendPatroon(rel, config.zelfladend ?? [])).not.toThrow();
      expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBeNull();
    },
  );

  test.each(['foo[a-[:digit:]]', 'foo[a-[:alpha:]]', 'foo[!a-[:punct:]]'])(
    'echo x > %s: geen interne fout en geen zelfladend-reden voor hoofdsessie en developer',
    (pad) => {
      for (const agent of [undefined, 'developer']) {
        const command = `echo x > ${pad}`;
        expect(() => redenen(command, agent)).not.toThrow();
        const tekst = redenen(command, agent);
        expect({ agent, interneFout: /internal error/i.test(tekst) }).toEqual({ agent, interneFout: false });
        expect({ agent, zelfladend: /self-loading/i.test(tekst) }).toEqual({ agent, zelfladend: false });
      }
    },
  );

  test('lefthook.ym[a-[:digit:]l] wijst naar lefthook.yml (strenger dan bash: klasse {a, -, 0-9, l})', () => {
    expect(zelfladendPatroon('lefthook.ym[a-[:digit:]l]', config.zelfladend ?? [])).toBe('lefthook.yml');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: an equivalence or collating class right after a text is in bash a
// literal hyphen plus that class: `[t[=-=]a]` is {t, -, a}. A back route to `.git` and lefthook.yml.
describe('rolhek-vooraf/AC-3: [=-=] en [.-.] in een klasse', () => {
  test.each([
    ['.gi[t[=-=]a]/packed-refs', '.git/**'],
    ['.gi[t[.-.]a]/packed-refs', '.git/**'],
    ['lefthook.y[m[=-=]a]l', 'lefthook.yml'],
    ['lefthook.y[m[.-.]a]l', 'lefthook.yml'],
  ])('%s wijst naar %s', (rel, patroon) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(patroon);
  });

  test('echo x > .gi[t[=-=]a]/packed-refs is deny voor hoofdsessie en developer', () => {
    for (const agent of [undefined, 'developer']) {
      expect({ agent, v: verdict('echo x > .gi[t[=-=]a]/packed-refs', agent) }).toEqual({ agent, v: 'deny' });
      expect({ agent, v: verdict('echo x > .gi[t[.-.]a]/packed-refs', agent) }).toEqual({ agent, v: 'deny' });
    }
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: a negation counts case-sensitively (bash): `[!L]` does not exclude `l`.
describe('rolhek-vooraf/AC-3: negatie met een hoofdletter', () => {
  test('lefthook.ym[!L] wijst naar lefthook.yml', () => {
    expect(zelfladendPatroon('lefthook.ym[!L]', config.zelfladend ?? [])).toBe('lefthook.yml');
  });

  test('echo x > lefthook.ym[!L] is deny voor de developer en ask voor de hoofdsessie', () => {
    expect(verdict('echo x > lefthook.ym[!L]', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.ym[!L]')).toBe('ask');
  });
});

// Lesson #618/#622, rolhek-vooraf/AC-3: coverage of the .git behaviour for a class or `?` (regression guard).
describe('rolhek-vooraf/AC-3: .git via een klasse of ?', () => {
  test.each(['echo x > .gi[t]/config', 'echo x > .g?t/config'])(
    '%s is deny voor de hoofdsessie en de developer',
    (command) => {
      expect(verdict(command)).toBe('deny');
      expect(verdict(command, 'developer')).toBe('deny');
    },
  );
});

// Lesson #622 (B2): in bash a collating symbol `[.x.]` may bound a range (`[a-[.z.]]`, `[[.a.]-z]`); `[=x=]` and
// `[:naam:]` may not. So bash lets `.gi[a-[.z.]]` and `.gi[[.a.]-z]` match `.git`: a back route if the code misses
// them.
describe('rolhek-vooraf/AC-3 (B2): collatiesymbool als bereikbegin of -eind', () => {
  test.each([
    ['.gi[a-[.z.]]/config', '.git/**'],
    ['.gi[[.a.]-z]/config', '.git/**'],
    ['lefthook.y[a-[.z.]]l', 'lefthook.yml'],
  ])('zelfladendPatroon(%s) is %s', (rel, verwacht) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(verwacht);
  });

  test.each(['.gi[a-[.z.]]/config', '.gi[[.a.]-z]/config'])(
    'echo x > %s is deny voor de hoofdsessie en de developer',
    (pad) => {
      expect(verdict(`echo x > ${pad}`)).toBe('deny');
      expect(verdict(`echo x > ${pad}`, 'developer')).toBe('deny');
    },
  );
});

// Lesson #622 (B3): the tokenizer removes escapes and quotes before the glob conversion; bash reads them as class
// characters. Owner decision: fail closed. A glob class in a word or redirect of a command whose raw text contains a
// `\` matches every character.
describe('rolhek-vooraf/AC-3 (B3): escape in een glob-klasse valt dicht', () => {
  test.each(['echo x > .g[\\!i]t/config', 'echo x > .gi[a\\]t]/config', "echo x > .gi[a'\\'-u]/config"])(
    '%s is deny voor de hoofdsessie en de developer',
    (command) => {
      for (const agent of [undefined, 'developer']) {
        expect({ agent, v: verdict(command, agent) }).toEqual({ agent, v: 'deny' });
      }
    },
  );

  test('echo x > lefthook.y[\\!m]l is deny voor de developer en ask voor de hoofdsessie', () => {
    expect(verdict('echo x > lefthook.y[\\!m]l', 'developer')).toBe('deny');
    expect(verdict('echo x > lefthook.y[\\!m]l')).toBe('ask');
  });

  // Regression guard: a `\` without a class to a plain path does not change.
  test('echo x > src/a\\ b.txt (backslash, geen klasse, gewoon pad) is ask noch deny', () => {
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
describe('rolhek-vooraf/AC-3: een klasse met een benoemd deel valt dicht (reden: bash 5.2 en 5.3 verschillen)', () => {
  test.each([
    ['.gi[[=t=]]x]/config', '.git/**'],
    ['lefthook.y[[=m=]]q]l', 'lefthook.yml'],
  ])('zelfladendPatroon(%s) is %s', (rel, verwacht) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(verwacht);
  });

  test('echo x > .gi[[=t=]]x]/config is deny voor de hoofdsessie en de developer', () => {
    expect(verdict('echo x > .gi[[=t=]]x]/config')).toBe('deny');
    expect(verdict('echo x > .gi[[=t=]]x]/config', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.y[[=m=]]q]l is ask voor de hoofdsessie en deny voor de developer, zoals lefthook.yml', () => {
    expect(verdict('echo x > lefthook.y[[=m=]]q]l')).toBe('ask');
    expect(verdict('echo x > lefthook.y[[=m=]]q]l', 'developer')).toBe('deny');
  });

  // If the skipped character is the `[` of a following named part, the class ends earlier, at the `]` of that part,
  // and the rest is plain pattern: `lefthook.y[[=m=][=z=][l]` is `m` (via `[=m=]`), class closed at the `=]` of
  // `[=z=]`, then the new class `[l]`: `lefthook.yml`. Likewise `.g[[=i=][=z=][t]` is `.git`.
  test.each([
    ['.g[[=i=][=z=][t]/config', '.git/**'],
    ['lefthook.y[[=m=][=z=][l]', 'lefthook.yml'],
  ])('zelfladendPatroon(%s) is %s (overgeslagen teken is de [ van een volgend deel)', (rel, verwacht) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(verwacht);
  });

  test('echo x > .g[[=i=][=z=][t]/config is deny voor de hoofdsessie en de developer', () => {
    expect(verdict('echo x > .g[[=i=][=z=][t]/config')).toBe('deny');
    expect(verdict('echo x > .g[[=i=][=z=][t]/config', 'developer')).toBe('deny');
  });

  test('echo x > lefthook.y[[=m=][=z=][l] is ask voor de hoofdsessie en deny voor de developer, zoals lefthook.yml', () => {
    expect(verdict('echo x > lefthook.y[[=m=][=z=][l]')).toBe('ask');
    expect(verdict('echo x > lefthook.y[[=m=][=z=][l]', 'developer')).toBe('deny');
  });

  // Was: points nowhere. Now stricter than bash (owner decision 7 November 2026: a named class fails closed): `ym` plus
  // one arbitrary character up to a later `]` is `lefthook.yml`.
  test.each(['lefthook.ym[[:digit:]]', 'lefthook.ym[[=x=]]', 'lefthook.ym[[=x=]]]'])(
    'zelfladendPatroon(%s): strenger dan bash, wijst naar lefthook.yml',
    (rel) => {
      expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe('lefthook.yml');
    },
  );

  // Precision guard: where no one-character reading matches the name, a named part points nowhere.
  test.each(['lefthook.ym[[:digit:]]x', 'lefthook.ym[[=x=]]x', 'lefthook.yz[[=x=]]'])(
    'zelfladendPatroon(%s) wijst nergens naar',
    (rel) => {
      expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBeNull();
    },
  );

  // Review: after a named part more text before the closing `]`; every reading of the class counts.
  test('echo x > lefthook.ym[[=x=]]l] is ask voor de hoofdsessie en deny voor de developer', () => {
    expect(zelfladendPatroon('lefthook.ym[[=x=]]l]', config.zelfladend ?? [])).toBe('lefthook.yml');
    expect(verdict('echo x > lefthook.ym[[=x=]]l]')).toBe('ask');
    expect(verdict('echo x > lefthook.ym[[=x=]]l]', 'developer')).toBe('deny');
  });

  test('echo x > .gi[![=x=]]q]/config is deny voor de hoofdsessie en de developer', () => {
    expect(zelfladendPatroon('.gi[![=x=]]q]/config', config.zelfladend ?? [])).toBe('.git/**');
    expect(verdict('echo x > .gi[![=x=]]q]/config')).toBe('deny');
    expect(verdict('echo x > .gi[![=x=]]q]/config', 'developer')).toBe('deny');
  });
});

// Review lesson #622: a malformed named part (`[=][x=]`) swallows the last `]`, so our reader does not see the class
// close. Bash 5.2 still lets `.gi[t[=][x=]` match `.git`. If a word contains `[=`, `[:` or `[.` anywhere, every `[`
// with a later `]` in that word is read broadly.
describe('rolhek-vooraf/AC-3: een misvormd benoemd deel dat de sluitende ] opslokt valt dicht', () => {
  test.each([
    ['.gi[t[=][x=]/config', '.git/**'],
    ['.gi[t[:][x:]/config', '.git/**'],
    ['.gi[t[.][x.]/config', '.git/**'],
    ['lefthook.ym[l[=][x=]', 'lefthook.yml'],
  ])('zelfladendPatroon(%s) is %s', (rel, verwacht) => {
    expect(zelfladendPatroon(rel, config.zelfladend ?? [])).toBe(verwacht);
  });

  test('echo x > .gi[t[=][x=]/config is deny voor de hoofdsessie en de developer', () => {
    expect(verdict('echo x > .gi[t[=][x=]/config')).toBe('deny');
    expect(verdict('echo x > .gi[t[=][x=]/config', 'developer')).toBe('deny');
  });
});
