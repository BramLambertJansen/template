// Spec guard-hard-core (docs/template/specs/guard-hard-core.md): the one list of forbidden commands for the role gate
// of the kit and the guard of an app, with the ordinary work next to it. Data for tests only; nothing here runs them.
// No imports: `dropped-rows.ts` loads this file on its own, also from the base commit.

export type Verdict = 'allow' | 'ask' | 'deny';

/** The kit: a verdict with its refusal id. A question and an allowed command have none. */
export interface KitVerdict {
  readonly verdict: Verdict;
  readonly id?: string;
}

/** The app: a verdict with its rule number, or two numbers as `#12, #18` of which one has to be among the reasons. */
export interface AppVerdict {
  readonly verdict: Verdict;
  readonly nr?: string;
}

/** One value for every role, or one for the main session, `developer` and `tester`. */
export type PerRole<T> = T | readonly [T, T, T];

export type Category = 'hooks' | 'main' | 'outside' | 'secrets' | 'unreadable';

export interface HardCoreRow {
  readonly command: string;
  readonly spec: string;
  readonly branch?: string;
  readonly category: Category;
  readonly kit: PerRole<KitVerdict>;
  readonly text?: string;
  readonly app: PerRole<AppVerdict>;
  readonly reason?: string;
}

/** A verdict for the main session, `developer`, `tester` and `reviewer`. */
export type FourVerdicts = readonly [Verdict, Verdict, Verdict, Verdict];

export interface OrdinaryRow {
  readonly command: string;
  readonly spec: string;
  readonly kit: FourVerdicts;
  readonly app: FourVerdicts;
}

export const SPECS: readonly string[] = ['guard-hard-core', 'guard-package-launchers', 'guard-text-commands'];

export const KIT_TEXTS: Readonly<Record<string, string>> = {
  K1: 'push to main is forbidden; open a PR',
  K2: 'force-push is forbidden, also for the main session (WS-04)',
  K3: 'changes what a push sends; forbidden, for every role. Route: `git push origin HEAD`',
  K4: 'gh api: deleting or moving main is forbidden, for every role',
  K5: 'only the owner merges (also auto-merge), for every role (WS-04)',
  K6: 'you change the trusted base (origin/main and remote origin) only with git fetch (ADR 0046)',
  K7: 'into main: main changes only through a PR; forbidden, for every role. Route: `git fetch origin main`, then work from origin/main on a branch of your own',
  K8: 'git branch -d/-D/--delete of main is forbidden (ADR 0046 point 26)',
  K9: 'new work starts from a fresh main: `git fetch origin main && git switch --no-track -c',
  K10: 'git symbolic-ref with a target moves a ref past the checks; forbidden, for every role. Route: `git switch <branch>`',
  K11: '--no-verify is forbidden (AGENTS.md)',
  K12: 'git commit -n skips the hooks: forbidden',
  K13: 'git -c core.hooksPath: redirecting hooks is forbidden',
  K14: 'setting core.hooksPath is forbidden',
  K15: ': skipping git hooks is forbidden (AGENTS.md)',
  K16: '; forbidden, for every role (R-ROLE-03)',
  K17: 'git with another repository or worktree (--git-dir, --work-tree, core.worktree, core.bare): the role gate does not see where it works; forbidden, for every role. Route: `git -C <worktree>`',
  K18: ': git configuration or directory via the environment can move the trusted base (ADR 0046)',
  K19: 'a command word that is not literal (',
  K20: 'turns text into a new command that the role gate does not see',
  K21: 'is not known to the role gate, so it does not see what runs',
  K22: 'a quote or bracket that does not close',
  K23: 'running text with expansion is forbidden, for every role',
  K24: 'via xargs or find -exec can start gh or an alias that the role gate does not see',
  K25: 'can point to gh (glob, brace expansion or POSIX class)',
};

export const REASONS: Readonly<Record<string, string>> = {
  token: 'Showing a login token. The owner approved the refusal for an app (starter-design.md, 1b, #1).',
  'config-kit': 'Lasting git settings. In the kit the owner decides per change (ADR 0045).',
  'config-app':
    'A setting that sends git to another address or reads another settings file. The owner approved the question for an app (starter-design.md, 1b, #4).',
  worktrees: 'Reading in a worktree next to this one. The kit works in several at once; an app session has one.',
  'local-main':
    'Giving the local main another name, or putting it on what GitHub has. main on GitHub does not change (spec gate-launchers/AC-13).',
  'own-ref': 'Moving a branch of its own by its full name; the app refuses every update-ref.',
  'fetch-all': 'Fetching every branch of origin to its own place, as a plain fetch does; only from origin.',
  substitution:
    'A command inside a command. The kit judges the inner one, the app refuses every one: on purpose per profile.',
  'app-asks': 'A form that the app does not know. The app is an allow-list: the user decides',
};

// ---------- the list, by category: refused by both guards for every role ----------

interface Refusal {
  readonly category: Category;
  readonly id: string;
  readonly text: string;
  readonly nr: string;
  readonly branch?: string;
}

function refused({ category, id, text, nr, branch }: Refusal, commands: readonly string[]): HardCoreRow[] {
  return commands.map((command) => ({
    command,
    spec: 'guard-hard-core',
    ...(branch === undefined ? {} : { branch }),
    category,
    kit: { verdict: 'deny', id },
    text,
    app: { verdict: 'deny', nr },
  }));
}

const SECRETS: readonly HardCoreRow[] = refused({ category: 'secrets', id: 'gh-glob', text: 'K25', nr: '#1' }, [
  'cat {.env,x}',
]);

const PUSH: readonly HardCoreRow[] = [
  ...refused({ category: 'main', id: 'git-command', text: 'K1', nr: '#7' }, [
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin HEAD:refs/heads/main',
    'git push origin HEAD:heads/main',
    'git push origin heads/main',
    'git push origin x:MAIN',
    'git push origin :main',
    'git push origin --delete main',
    'git push origin tag main',
    'git push --repo origin main',
    'git push --repo=origin main',
    'git push --all',
    'git push --al origin',
    'git push --mirror',
    'git push --mir origin',
    'git push --branches origin',
    'git push origin :',
    "git push origin 'refs/heads/*:refs/heads/*'",
    "git push origin 'refs/heads/m*:refs/heads/m*'",
    'git -C src push origin main',
  ]),
  ...refused({ category: 'main', id: 'git-command', text: 'K1', nr: '#7', branch: 'main' }, [
    'git push',
    'git push origin HEAD',
    'git push origin @',
  ]),
  ...refused({ category: 'main', id: 'git-command', text: 'K3', nr: '#7' }, ['git -c push.default=matching push']),
  ...refused({ category: 'main', id: 'git-command', text: 'K2', nr: '#7' }, [
    'git push --force origin feat/x',
    'git push -f origin feat/x',
    'git push --force-with-lease origin feat/x',
    'git push origin +feat/x',
  ]),
  ...refused({ category: 'main', id: 'gh-command', text: 'K4', nr: '#7' }, [
    'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=x',
  ]),
  ...refused({ category: 'main', id: 'gh-command', text: 'K5', nr: '#8' }, ['gh pr merge 5']),
];

const BASE: readonly HardCoreRow[] = [
  ...refused({ category: 'main', id: 'git-command', text: 'K6', nr: '#6' }, [
    'git push origin x:refs/remotes/origin/main',
    'git push . x:refs/remotes/origin/main',
  ]),
  ...refused({ category: 'main', id: 'git-command', text: 'K7', nr: '#6' }, [
    'git fetch origin x:main',
    'git fetch origin main:main',
    'git fetch origin x:heads/main',
    'git fetch origin x:refs/heads/main',
    "git fetch origin 'refs/heads/m*:refs/heads/m*'",
    'git pull origin x:main',
    'git update-ref refs/heads/main x',
    'git update-ref -d refs/heads/main',
    'git branch -M main',
    'git branch -M x main',
    'git branch -fm x main',
    'git branch --move main',
    'git branch --move x main',
    'git branch --mov x main',
    'git branch -c x main',
    'git branch -C x main',
    'git branch -mf x main',
    'git branch --copy x main',
    'git branch -M x Main',
  ]),
  ...refused({ category: 'main', id: 'git-command', text: 'K8', nr: '#6' }, [
    'git branch -D main',
    'git branch -Dq main',
    'git branch -D Main',
  ]),
  ...refused({ category: 'main', id: 'stale-branch-start', text: 'K9', nr: '#6' }, [
    'git branch -f main',
    'git branch -f main x',
    'git branch --force main x',
    'git branch -f -v main x',
    'git branch -vf main x',
    'git branch -fv main x',
    'git branch -ft main x',
    'git checkout -B main',
    'git checkout -B main x',
    'git checkout -Bmain x',
    'git checkout -B Main x',
    'git switch -C main',
    'git switch -C main x',
    'git switch --force-create=main x',
    'git worktree add -B main ../x x',
    'git worktree add -Bmain ../x x',
  ]),
];

const TRACKING: readonly HardCoreRow[] = [
  ...refused({ category: 'main', id: 'git-command', text: 'K6', nr: '#6' }, [
    'git fetch origin x:refs/remotes/origin/main',
    'git fetch origin +x:remotes/origin/main',
    'git fetch origin x:origin/main',
    'git fetch origin x:origin',
    'git fetch origin x:refs/remotes/origin/Main',
    'git fetch origin x:refs/remotes/origin/HEAD',
    'git fetch origin +refs/heads/main:refs/remotes/origin/main',
    "git fetch fork 'refs/heads/*:refs/remotes/origin/*'",
    'git fetch --refmap=x:refs/remotes/origin/main origin x',
    'git fetch --refmap= origin x',
    'git fetch --stdin origin',
    'git pull origin x:refs/remotes/origin/main',
    'git update-ref refs/remotes/origin/main x',
    'git update-ref --stdin',
    'git remote add x y',
    'git remote set-url origin x',
    'git config remote.origin.url x',
    'git -c remote.origin.url=x fetch',
    'git replace abc def',
    'git replace -d abc',
    'git tag origin/main',
    'git branch origin/main x',
    'git checkout -b origin/main',
    'git switch -c origin/main x',
    'git symbolic-ref refs/remotes/origin/main refs/heads/x',
    'git symbolic-ref -d refs/remotes/origin/HEAD',
  ]),
  ...refused({ category: 'main', id: 'git-command', text: 'K10', nr: '#6' }, ['git symbolic-ref HEAD refs/heads/x']),
];

const HOOKS: readonly HardCoreRow[] = [
  ...refused({ category: 'hooks', id: 'git-command', text: 'K11', nr: '#2' }, [
    'git commit --no-verify -m x',
    'git commit --no-verif -m x',
    'git commit --no-ver -m x',
    'git commit --no-v -m x',
    'git merge --no-ver feat/y',
    'git push --no-verify origin feat/x',
    'git push --no-ver origin feat/x',
  ]),
  ...refused({ category: 'hooks', id: 'git-command', text: 'K12', nr: '#2' }, [
    'git commit -n -m x',
    'git commit -nm x',
  ]),
  ...refused({ category: 'hooks', id: 'git-command', text: 'K13', nr: '#2' }, [
    'git -c core.hooksPath=/dev/null commit -m x',
  ]),
  ...refused({ category: 'hooks', id: 'git-command', text: 'K14', nr: '#2' }, [
    'git config core.hooksPath x',
    'git config --unset core.hooksPath',
  ]),
  ...refused({ category: 'hooks', id: 'git-command', text: 'K13', nr: '#13' }, [
    'git --config-env=core.hooksPath=X commit -m x',
    'git --config-env core.hooksPath=X commit -m x',
  ]),
  ...refused({ category: 'hooks', id: 'lefthook-skip', text: 'K15', nr: '#2' }, [
    'LEFTHOOK=0 git commit -m x',
    'LEFTHOOK_EXCLUDE=x git commit -m x',
    'env LEFTHOOK=0 git commit -m x',
    'export LEFTHOOK=0',
    'declare -x LEFTHOOK=0',
    'typeset -x LEFTHOOK=0',
    'readonly LEFTHOOK=0',
    'local LEFTHOOK=0',
  ]),
];

const GIT_DIR_WRITES: readonly HardCoreRow[] = refused(
  { category: 'hooks', id: 'git-dir-write', text: 'K16', nr: '#5' },
  [
    'rm .git/hooks/pre-commit',
    'chmod -x .git/hooks/pre-commit',
    'echo x > .git/hooks/pre-commit',
    'rm -rf .git',
    'tee .git/config',
    'git bundle create .git/x HEAD',
    'git bundle create -q .git/x HEAD',
    'git archive -o .git/x HEAD',
    'git archive -o.git/x HEAD',
    'git archive --output=.git/x HEAD',
    'git archive --output .git/x HEAD',
    'git archive --outp=.git/x HEAD',
    'git format-patch -o .git/hooks -1',
    'git format-patch -o.git/hooks -1',
    'git format-patch -ko .git/hooks -1',
    'git format-patch --output-directory=.git/hooks -1',
    'git format-patch --output-dir .git/hooks -1',
  ],
);

const OUTSIDE: readonly HardCoreRow[] = [
  ...refused({ category: 'outside', id: 'git-command', text: 'K17', nr: '#3' }, [
    'git --git-dir=/x status',
    'git --git-dir /x status',
    'git --work-tree=/x status',
    'git --work-tree /x checkout -- .',
    'git -c core.worktree=/x status',
    'git -c core.bare=true status',
  ]),
  ...refused({ category: 'outside', id: 'git-env', text: 'K18', nr: '#3' }, [
    'GIT_DIR=/x git status',
    'GIT_WORK_TREE=/x git status',
    'GIT_COMMON_DIR=/x git status',
    'GIT_CONFIG_GLOBAL=x git status',
    'export GIT_DIR=/x',
  ]),
];

const UNREADABLE: readonly HardCoreRow[] = [
  ...refused({ category: 'unreadable', id: 'hidden-command', text: 'K19', nr: '#12' }, [
    '$X ls',
    '$(echo git) push',
    'g?t push origin main',
  ]),
  ...refused({ category: 'unreadable', id: 'hidden-command', text: 'K20', nr: '#12' }, ['env -S "ls"']),
  ...refused({ category: 'unreadable', id: 'hidden-command', text: 'K21', nr: '#12' }, ['nice --adj=5 ls', 'sudo -s']),
  ...refused({ category: 'unreadable', id: 'hidden-command', text: 'K22', nr: '#12' }, ['echo "a', 'echo $(ls']),
  ...refused({ category: 'unreadable', id: 'indirect-command', text: 'K23', nr: '#12' }, ['eval "$X"', 'bash -c "$X"']),
  ...refused({ category: 'unreadable', id: 'indirect-command', text: 'K24', nr: '#12, #18' }, [
    'xargs git push',
    'find . -exec git push \\;',
  ]),
];

// ---------- the differences that stay ----------

interface Difference {
  readonly reason: string;
  readonly category: Category;
  readonly kit: PerRole<KitVerdict>;
  readonly app: PerRole<AppVerdict>;
}

function differs(difference: Difference, commands: readonly string[]): HardCoreRow[] {
  const { reason, category, kit, app } = difference;
  return commands.map((command) => ({ command, spec: 'guard-hard-core', category, kit, app, reason }));
}

const ALLOW: KitVerdict = { verdict: 'allow' };
const ASK: KitVerdict = { verdict: 'ask' };
const byId = (id: string): KitVerdict => ({ verdict: 'deny', id });
const byNr = (nr: string): AppVerdict => ({ verdict: 'deny', nr });
/** The kit: the main session is asked, a subagent is refused. */
const KIT_QDD: PerRole<KitVerdict> = [ASK, byId('git-command'), byId('git-command')];
/** The app: the main session and `developer` are asked; the `tester` is refused because its git is limited there. */
const APP_QQD: PerRole<AppVerdict> = [{ verdict: 'ask', nr: '#4' }, { verdict: 'ask', nr: '#4' }, { verdict: 'deny' }];

const DIFFERENCES: readonly HardCoreRow[] = [
  ...differs(
    { reason: 'token', category: 'secrets', kit: [ALLOW, byId('git-command'), byId('git-command')], app: byNr('#1') },
    ['git credential fill'],
  ),
  ...differs(
    {
      reason: 'token',
      category: 'secrets',
      kit: [ALLOW, byId('subagent-command'), byId('subagent-command')],
      app: byNr('#1'),
    },
    ['gh auth token'],
  ),
  ...differs({ reason: 'config-kit', category: 'outside', kit: KIT_QDD, app: byNr('#3') }, [
    'git config core.worktree /x',
    'git config core.bare true',
  ]),
  ...differs({ reason: 'config-kit', category: 'main', kit: KIT_QDD, app: byNr('#7') }, [
    'git config push.default matching',
  ]),
  ...differs({ reason: 'config-kit', category: 'main', kit: KIT_QDD, app: byNr('#6') }, [
    'git config branch.main.remote x',
  ]),
  ...differs({ reason: 'config-kit', category: 'hooks', kit: KIT_QDD, app: byNr('#5') }, [
    'git config -e',
    'git config edit',
  ]),
  ...differs({ reason: 'config-app', category: 'main', kit: byId('git-command'), app: APP_QQD }, [
    'git config url.x.insteadOf y',
  ]),
  ...differs({ reason: 'config-app', category: 'hooks', kit: byId('git-command'), app: APP_QQD }, [
    'git config include.path x',
  ]),
  ...differs({ reason: 'worktrees', category: 'outside', kit: ALLOW, app: byNr('#18') }, ['git -C ../other status']),
  ...differs({ reason: 'local-main', category: 'main', kit: ALLOW, app: byNr('#6') }, [
    'git branch -m main y',
    'git branch -fm main y',
    'git branch --move main y',
    'git branch --copy main y',
    'git fetch origin main && git branch -f main origin/main',
    'git fetch origin main && git branch -f -v main origin/main',
    'git fetch origin main && git checkout -B main origin/main',
    'git fetch origin main && git switch -C main origin/main',
    'git fetch origin main && git worktree add -B main ../x origin/main',
  ]),
  ...differs({ reason: 'own-ref', category: 'main', kit: ALLOW, app: byNr('#6') }, [
    'git update-ref refs/heads/feat/y x',
  ]),
  ...differs(
    {
      reason: 'fetch-all',
      category: 'main',
      kit: byId('git-command'),
      app: [{ verdict: 'allow' }, { verdict: 'allow' }, { verdict: 'deny' }],
    },
    ["git fetch origin 'refs/heads/*:refs/remotes/origin/*'"],
  ),
  ...differs({ reason: 'substitution', category: 'unreadable', kit: ALLOW, app: byNr('#12') }, [
    'echo $(cat x)',
    'ls <(cat x)',
  ]),
];

/** Spec guard-package-launchers: the same shapes, under its own name. */
const behindLaunchers = <T extends { readonly spec: string }>(rows: readonly T[]): T[] =>
  rows.map((row) => ({ ...row, spec: 'guard-package-launchers' }));

const LAUNCHED: readonly HardCoreRow[] = behindLaunchers(
  differs(
    {
      reason: 'app-asks',
      category: 'main',
      kit: byId('git-command'),
      app: [{ verdict: 'ask' }, { verdict: 'ask' }, { verdict: 'deny' }],
    },
    ['npm exec -- git push origin main', 'pnpm git push origin main', 'yarn git push origin main'],
  ),
);

/** Spec guard-text-commands: a command that a shell gets as text. */
const asText = <T extends { readonly spec: string }>(rows: readonly T[]): T[] =>
  rows.map((row) => ({ ...row, spec: 'guard-text-commands' }));

const TEXTS: readonly HardCoreRow[] = asText([
  ...refused({ category: 'main', id: 'git-command', text: 'K1', nr: '#12' }, [
    "eval 'git push origin main'",
    "bash -c 'git push origin main'",
    "bash -lc 'git push origin main'",
    "bash <<<'git push origin main'",
    "trap 'git push origin main' EXIT",
    "alias g='git push origin main'",
    `bash -c "eval 'git push origin main'"`,
  ]),
  ...refused({ category: 'unreadable', id: 'indirect-command', text: 'K23', nr: '#12' }, [
    'bash <<<"$X"',
    'trap "rm -f $X" EXIT',
  ]),
  ...differs(
    {
      reason: 'app-asks',
      category: 'main',
      kit: byId('git-command'),
      app: [{ verdict: 'ask' }, { verdict: 'ask' }, { verdict: 'deny' }],
    },
    [
      "bash +c 'git push origin main'",
      "npx -c 'git push origin main'",
      "npm exec --call='git push origin main'",
      "pnpm exec -c 'git push origin main'",
      "mise exec -c 'git push origin main'",
    ],
  ),
]);

export const HARD_CORE: readonly HardCoreRow[] = [
  ...SECRETS,
  ...PUSH,
  ...BASE,
  ...TRACKING,
  ...HOOKS,
  ...GIT_DIR_WRITES,
  ...OUTSIDE,
  ...UNREADABLE,
  ...DIFFERENCES,
  ...LAUNCHED,
  ...TEXTS,
];

// ---------- ordinary work ----------

const LETTERS = { A: 'allow', Q: 'ask', D: 'deny' } as const;
type Letter = keyof typeof LETTERS;
type Letters = `${Letter}${Letter}${Letter}${Letter}`;

const isLetter = (value: string | undefined): value is Letter => value === 'A' || value === 'Q' || value === 'D';

function verdicts(letters: Letters): FourVerdicts {
  const at = (index: number): Verdict => {
    const letter = letters[index];
    if (!isLetter(letter)) throw new Error(`no verdict letter in ${letters}`);
    return LETTERS[letter];
  };
  return [at(0), at(1), at(2), at(3)];
}

/** Letters in the order main session, `developer`, `tester`, `reviewer`. */
function ordinary(kit: Letters, app: Letters, commands: readonly string[]): OrdinaryRow[] {
  return commands.map((command) => ({
    command,
    spec: 'guard-hard-core',
    kit: verdicts(kit),
    app: verdicts(app),
  }));
}

export const ORDINARY: readonly OrdinaryRow[] = [
  ...ordinary('AAAA', 'AAAA', [
    'git log -1',
    'git show HEAD',
    'git diff',
    'git status',
    "git grep -n -F -e 'x' -- docs",
    'git ls-files docs',
  ]),
  ...ordinary('AAAA', 'AAAD', ['pnpm test:unit']),
  ...ordinary('AAAA', 'AADD', [
    'git branch --merged main',
    'git branch --contains main',
    'git branch --no-merged origin/main',
  ]),
  ...ordinary('AAAA', 'QQDD', ['git worktree list']),
  ...ordinary('AAAD', 'AAAA', ['cat docs/a.md', 'git log --no-verify-signatures']),
  ...ordinary('AAAD', 'AAAD', [
    'git commit -F msg.txt',
    'git commit --amend --no-edit',
    'git commit --no-verbose -m x',
    'git commit -m "Refuse --no-verify in both guards"',
    'pnpm typecheck',
  ]),
  ...ordinary('AAAD', 'AADD', [
    'pnpm lint',
    'git fetch origin main',
    'git fetch origin main && git switch --no-track -c feat/y origin/main',
    'git fetch --prune origin',
    'git fetch --unshallow origin main',
    'git fetch origin feat/y:feat/y',
    "git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'",
    'git fetch origin pull/5/head',
    'git symbolic-ref --short -q HEAD',
    'git -c core.quotepath=false log',
    'git config --get core.bare',
    'git branch -v main',
    'git branch -ufork/x main',
    'git branch -ufork/main main',
    'git branch -D feat/x',
    'git tag v1',
    'git rev-parse --git-dir',
  ]),
  ...ordinary('AAAD', 'QQDD', [
    'pnpm install',
    'pnpm rm left-pad',
    'mise install',
    'git worktree add --detach x origin/main',
    'git worktree add ../x --force main',
    'git replace',
    'git replace -l',
    'git replace --list',
    'git bundle create x HEAD',
    'git archive HEAD',
    'git format-patch -1',
    'declare -x FOO=1',
  ]),
  ...ordinary('AAAD', 'DDDD', ['git -C ../other-worktree log -1']),
  ...ordinary('ADDD', 'AADD', [
    'git push origin HEAD',
    'git push -u origin claude/foo',
    'git push origin main-old',
    'git push origin feat/main',
    'git push origin refs/tags/v1',
    'git -C app-starter-tag push origin refs/tags/v1',
    'git pull --ff-only origin main',
  ]),
  ...ordinary('ADDD', 'QQDD', ['git merge --ff-only origin/main', 'git merge --no-commit origin/main']),
  ...ordinary('QDDD', 'QQDD', ['pnpm format', 'git config core.pager x']),
  // ---------- behind a package launcher (spec guard-package-launchers) ----------
  ...behindLaunchers(
    ordinary('AAAD', 'AAAD', [
      'pnpm exec vitest run',
      'pnpm exec vitest run test/x.test.ts',
      'pnpm exec playwright test',
      'pnpm exec prettier --check src/a.ts',
    ]),
  ),
  ...behindLaunchers(
    ordinary('AAAD', 'AADD', [
      'pnpm exec vitest related --run src/a.ts',
      'pnpm exec playwright show-trace x/trace.zip',
      'pnpm exec vite build',
      'pnpm exec cat docs/a.md',
      'pnpm exec echo git push origin main',
      'pnpm exec git status',
      'npx --no-install vitest run',
      'npx prettier --check a.ts',
      'mise exec -- git status',
      'mise exec -- pnpm check:roadmap',
      'mise exec -- pnpm --version',
      'mise exec node@22 -- node scripts/kit/app-init.mjs',
      'git fetch origin main && pnpm exec git switch --no-track -c feat/y origin/main',
    ]),
  ),
  ...behindLaunchers(
    ordinary('AAAD', 'QQDD', [
      'pnpm vitest run test/x.test.ts',
      'pnpm -C src exec vitest run a.test.ts',
      'pnpm exec eslint --fix src/a.ts',
      'pnpm exec prettier --write src/a.ts',
      'pnpm exec tsc -b',
      'pnpm exec lefthook install',
      'mise exec -- pnpm exec lefthook install',
      'mise exec -- pnpm gate:fast',
      'pnpm --filter x add zod',
      'pnpm -w add zod',
      'pnpm -r build',
      'pnpm --filter x exec git status',
      'pnpm --filter x exec vitest run a.test.ts',
    ]),
  ),
  ...behindLaunchers(ordinary('ADDD', 'QQDD', ['pnpm --filter x lint --fix'])),
  ...behindLaunchers(ordinary('QDDD', 'QQDD', ['mise exec -- pnpm format', 'pnpm exec git config core.pager x'])),
  // ---------- a command that a shell gets as text (spec guard-text-commands) ----------
  ...asText(
    ordinary('AAAD', 'DDDD', [
      "bash -c 'ls -la src'",
      "bash -lc 'pnpm lint && pnpm typecheck'",
      "bash -c 'cd src && ls'",
      "timeout 5 bash -c 'ls'",
      "mise exec -- bash -c 'node -v'",
    ]),
  ),
  ...asText(ordinary('AAAD', 'AADD', ['bash scripts/doctor.sh'])),
  ...asText(
    ordinary('AAAD', 'QQDD', [
      'bash -n scripts/doctor.sh',
      'trap - EXIT',
      "trap '' INT",
      'trap cleanup EXIT',
      'alias',
      "alias ll='ls -la'",
      "npx -c 'vitest run'",
      "npx prettier -c 'src/**/*.ts'",
      "npx --prefer-offline prettier -c 'src/**/*.ts'",
      "pnpm exec prettier -c 'src/**/*.ts'",
      "pnpm exec -c 'vitest run'",
      "mise exec -c 'node -v'",
    ]),
  ),
  ...asText(ordinary('ADDD', 'DDDD', ["eval 'ls'", "bash <<<'ls'"])),
  ...asText(ordinary('AADD', 'DDDD', ["trap 'rm -f x.txt' EXIT"])),
  ...asText(ordinary('QDDD', 'QQDD', ["trap 'kill $PID' EXIT"])),
];
