import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { decide as appDecide } from '../../starter/hooks/guard.mjs';
import type { Verdict } from './hard-core-rows.ts';

// Spec guard-hard-core/AC-9 and AC-10: more spellings of its rules than the list itself holds, the refused and the
// accepted side, each with a literal verdict per guard and a piece of the reason of the rule it stands for. Every
// command is data for `decide`; nothing here is executed.

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Expect {
  readonly verdict: Verdict;
  /** Pieces that the reasons of the main session hold, each of them. */
  readonly why?: readonly string[];
}

interface Form {
  readonly commando: string;
  readonly branch?: string;
  readonly kit?: Expect;
  readonly app?: Expect;
}

type Guard = 'kit' | 'app';
type Role = '' | 'developer' | 'tester';

const payload = (command: string, role: Role) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(role === '' ? {} : { agent_type: role }),
});

function judge(guard: Guard, form: Form, role: Role): { verdict: Verdict; reasons: readonly string[] } {
  const branch = form.branch ?? 'feat/x';
  const call = payload(form.commando, role);
  const found =
    guard === 'kit'
      ? decide(call, {
          root: '/repo',
          cwd: '/repo',
          branch,
          config,
          read: () => null,
          committed: () => false,
          isDir: (rel: string) => rel === 'src',
          files: () => [],
          netwerkvormen: [],
          mergeTrusted: true,
          kitTrusted: true,
        })
      : appDecide(call, {
          root: '/repo',
          cwd: '/repo',
          tmp: '/tmp/t',
          migrations: () => ['db/migrations/20260101000000_init.sql'],
          branch: () => branch,
        });
  const asked: Verdict = found.ask.length > 0 ? 'ask' : 'allow';
  return { verdict: found.deny.length > 0 ? 'deny' : asked, reasons: [...found.deny, ...found.ask] };
}

/**
 * A refusal holds for the main session, `developer` and `tester`; a question or a pass is that of the main session.
 * The accepted push rows of the kit are judged for the main session alone: a subagent may not push at all.
 */
function faults(guard: Guard, form: Form, expected: Expect): string[] {
  const roles: readonly Role[] = expected.verdict === 'deny' ? ['', 'developer', 'tester'] : [''];
  return roles.flatMap((role) => {
    const found = judge(guard, form, role);
    const at = `${form.commando} | ${guard} | ${role === '' ? 'main session' : role}`;
    if (found.verdict !== expected.verdict) return [`${at}: ${found.verdict}, expected ${expected.verdict}`];
    if (role !== '') return [];
    return (expected.why ?? [])
      .filter((piece) => !found.reasons.some((reason) => reason.includes(piece)))
      .map((piece) => `${at}: no "${piece}"`);
  });
}

// ---------- the expectations ----------

const ALLOW: Expect = { verdict: 'allow' };
const ASK: Expect = { verdict: 'ask' };
const denies = (...why: string[]): Expect => ({ verdict: 'deny', why });
/** Rule 5 leaves the form free; the reason shows that the unknown option refuses, also where another rule does too. */
const UNKNOWN: Expect = { verdict: 'deny', why: ['is not known to the role gate'] };

const PUSH = denies('push to main is forbidden');
const BASE = denies('only with git fetch (ADR 0046)');
const INTO_MAIN = denies('into main: main changes only through a PR');
const FRESH = denies('new work starts from a fresh main');
const ELSEWHERE = denies('git with another repository or worktree');
const SKIPS = denies('--no-verify is forbidden');
const DELETES = denies('--delete of main is forbidden');
const GIT_WRITE = denies('(R-ROLE-03)');

const APP_PUSH = denies('push to main is refused');
const APP_FROM_MAIN = denies('push from main is refused');
const HIDES = denies('hides the trusted base (#6)');
const APP_BASE = denies('(#6)');
const APP_RESETS = denies('resets the trusted base (#6)');
const APP_GIT = denies('writes into .git are refused (#5)');
const APP_OUTSIDE = denies('(#18)');
const APP_PROGRAM = denies('(#12)');

const both = (commando: string, kit: Expect, app: Expect): Form => ({ commando, kit, app });
const inKit = (kit: Expect, ...commands: string[]): Form[] => commands.map((commando) => ({ commando, kit }));
const inApp = (app: Expect, ...commands: string[]): Form[] => commands.map((commando) => ({ commando, app }));
const onBranch = (branch: string, forms: readonly Form[]): Form[] => forms.map((form) => ({ ...form, branch }));
const after = (command: string): string => `git fetch origin main && ${command}`;

/** `main`, a branch git cannot tell (empty answer) and a detached HEAD. */
const CURRENT: readonly string[] = ['main', '', 'HEAD'];

// ---------- push: the value of an option is no refspec (rule 1) ----------

/** Options with their value: apart, attached, in a cluster, shortened. */
const VALUES: readonly string[] = [
  '-o x',
  '-ox',
  '-uo x',
  '--push-option x',
  '--push-option=x',
  '--push-opt x',
  '--recurse-submodules check',
  '--recurse-submodules=check',
  '--recurse-sub check',
  // The app refuses these two options on their own (#12); its push rule has to see the missing refspec too.
  '--receive-pack x',
  '--receive-pack=x',
  '--receive-p x',
  '--exec x',
  '--exec=x',
  '--exe x',
];

const OPTION_VALUE_FORMS: readonly Form[] = [
  ...VALUES.flatMap((option): Form[] => [
    ...onBranch('main', [both(`git push ${option} origin`, PUSH, APP_FROM_MAIN)]),
    { commando: `git push ${option} origin`, kit: ALLOW },
  ]),
  // A value is no refspec: not as HEAD, and not as the tracking ref.
  ...onBranch('main', [
    both('git push -o HEAD origin feat/x', ALLOW, ALLOW),
    both('git push -oHEAD origin feat/x', ALLOW, ALLOW),
    both('git push --push-option HEAD origin feat/x', ALLOW, ALLOW),
  ]),
  { commando: 'git push -o origin/main origin feat/x', kit: ALLOW },
  // With only the value of --repo there is no refspec.
  ...onBranch('main', [
    both('git push --repo=origin', PUSH, APP_FROM_MAIN),
    both('git push --repo origin', PUSH, APP_FROM_MAIN),
    both('git push --rep origin', PUSH, APP_FROM_MAIN),
  ]),
  both('git push --rep=origin main', PUSH, APP_PUSH),
  both('git push --rep origin main', PUSH, APP_PUSH),
];

// ---------- push: the current branch (rule 2) ----------

const SENDS_CURRENT: readonly string[] = [
  'git push',
  'git push origin',
  'git push origin HEAD',
  'git push origin @',
  'git push origin HEAD feat/y',
  'git push origin feat/y HEAD',
  'git push origin feat/y @',
  'git push origin HEAD tag v1',
];

const CURRENT_FORMS: readonly Form[] = CURRENT.flatMap((branch) =>
  onBranch(branch, [
    ...SENDS_CURRENT.map((commando) => both(commando, PUSH, APP_FROM_MAIN)),
    // A refspec that names its destination is judged by that destination.
    both('git push origin HEAD:feat/y', ALLOW, ALLOW),
    both('git push origin feat/x', ALLOW, ALLOW),
  ]),
);

// ---------- a name that hides origin/main (rules 3 and 4) ----------

const NAMES: readonly string[] = [
  'origin/main',
  'origin/HEAD',
  'origin/Main',
  'ORIGIN/head',
  'refs/heads/origin/main',
  'refs/tags/origin/main',
  'refs/heads/origin/HEAD',
  'refs/tags/origin/HEAD',
];

/** Every place where git gives a name. */
const NAMING: readonly string[] = [
  'git branch origin/main',
  'git branch --no-track origin/main',
  'git branch -m origin/main',
  'git branch -m x origin/main',
  'git branch -M x origin/main',
  'git branch -c x origin/main',
  'git branch -C x origin/main',
  'git branch --move x origin/main',
  'git branch --copy x origin/main',
  'git branch -c x origin/HEAD',
  'git branch --sort x origin/main',
  'git tag -a origin/main',
  'git tag -m x origin/main',
  'git tag -mx origin/main',
  'git tag -am x origin/main',
  'git tag -F f origin/main',
  'git tag -u k origin/main',
  'git tag --message x origin/main',
  'git tag --message=x origin/main',
  'git tag --mess x origin/main',
  'git tag --file f origin/main',
  'git tag --local-user k origin/main',
  'git tag --cleanup verbatim origin/main',
  'git tag --cleanup verbatim -m x origin/main',
  'git tag --trailer a=b origin/main',
  // Behind an option that the guard does not know, the next word counts as a name too.
  'git tag --not-known x origin/main',
  'git branch --not-known x origin/main',
  'git checkout -b origin/main',
  'git checkout -B origin/main',
  'git checkout -borigin/main',
  'git checkout -fb origin/main',
  'git checkout --orphan origin/main',
  'git checkout --orp origin/main',
  'git switch -c origin/main',
  'git switch -C origin/main',
  'git switch -corigin/main',
  'git switch -qc origin/main',
  'git switch --create origin/main',
  'git switch --create=origin/main',
  'git switch --cr origin/main',
  'git switch --force-create origin/main',
  'git switch --force-create=origin/HEAD',
  'git switch --force-c origin/main',
  'git switch --orphan origin/main',
  'git switch --orp origin/main',
  'git worktree add -b origin/main ../x',
  'git worktree add -B origin/main ../x',
  'git worktree add -borigin/main ../x',
  'git worktree add -fb origin/main ../x',
  'git worktree add ../x -b origin/main',
  'git worktree add --orphan -b origin/main ../x',
];

/** A fresh fetch in front makes no difference. */
const FETCHED: readonly string[] = [
  'git switch --create=origin/main origin/main',
  'git switch -corigin/main origin/main',
  'git switch --orphan origin/main',
  'git checkout -fb origin/main origin/main',
  'git checkout --orphan origin/main',
  'git worktree add -b origin/main ../x origin/main',
  'git worktree add -B origin/main ../x origin/main',
];

/** Git also gives the name through the remote branch that is followed, out of a stash and as a destination. */
const OTHERWISE_NAMED: readonly string[] = [
  'git checkout --track origin/origin/main',
  'git checkout -t refs/remotes/origin/origin/main',
  'git switch --track origin/origin/main',
  'git switch -t origin/origin/main',
  'git stash branch origin/main',
  'git fetch origin x:refs/heads/origin/main',
  'git fetch origin x:heads/origin/HEAD',
  'git push . x:refs/heads/origin/main',
  'git push . x:refs/tags/origin/main',
  'git update-ref refs/heads/origin/main x',
  'git update-ref -m why refs/tags/origin/main x',
];

const HIDING_FORMS: readonly Form[] = [
  ...OTHERWISE_NAMED.map((command) => both(after(command), BASE, APP_BASE)),
  // A pattern can name it too.
  both("git fetch origin 'refs/heads/m*:origin/m*'", BASE, APP_BASE),
  both("git fetch origin 'refs/heads/h*:origin/h*'", BASE, APP_BASE),
  ...NAMES.flatMap((name) => [`git tag ${name}`, `git branch ${name} x`]).map((command) => both(command, BASE, HIDES)),
  ...NAMING.map((command) => both(command, BASE, HIDES)),
  ...FETCHED.map((command) => both(after(command), BASE, HIDES)),
];

/** A start point, a list, an upstream or the value of an option is no new name. */
const NO_NEW_NAME: readonly string[] = [
  'git tag v1 origin/main',
  'git tag -a v1 origin/main',
  'git tag -m origin/main v1',
  'git tag -F origin/main v1',
  'git tag --message origin/main v1',
  'git tag -l origin/main',
  'git tag --list origin/main',
  'git tag --contains origin/main',
  'git tag --merged origin/main',
  'git branch feat/y origin/main',
  'git branch --no-track feat/y origin/main',
  'git branch -l origin/main',
  'git branch --list origin/main',
  'git branch --contains origin/main',
  'git branch --merged origin/main',
  'git branch -u origin/main',
  'git branch -uorigin/main',
  'git branch --set-upstream-to origin/main',
  'git branch --set-upstream-to=origin/main',
  'git branch --format origin/main',
  'git branch -t feat/y origin/main',
  'git tag --verify origin/main',
  'git tag --ver origin/main',
  // The last of --list and --no-list wins.
  'git branch --no-list -l origin/main',
  'git branch --no-list --list origin/main',
];

const NEW_FROM_ORIGIN: readonly string[] = [
  'git switch -c feat/y origin/main',
  'git checkout -b feat/y origin/main',
  'git worktree add -b feat/y ../x origin/main',
];

const NAMELESS_FORMS: readonly Form[] = [
  ...NO_NEW_NAME.map((commando) => both(after(commando), ALLOW, ALLOW)),
  ...NEW_FROM_ORIGIN.map((command) => ({ commando: after(command), kit: ALLOW })),
  ...inApp(ASK, 'git worktree add -b main ../x', 'git worktree add -b feat/y ../x', 'git worktree remove -B main'),
  // The value of -u is a name, not letters: main is not reset, deleted or renamed.
  both('git branch -ufork/x main', ALLOW, ALLOW),
  both('git branch -ufork/main main', ALLOW, ALLOW),
];

// ---------- global options of git (rule 5) ----------

/** Global options of the kit with their value as the next word; --git-dir and --work-tree are refused on their own. */
const VALUE_GLOBALS: readonly string[] = [
  '-C src',
  '-c a.b=c',
  '--config-env user.name=Y',
  '--git-dir /x',
  '--work-tree /x',
  '--namespace x',
  '--namespace=x',
  '--attr-source HEAD',
  '--shallow-file x',
];

const GLOBAL_FORMS: readonly Form[] = [
  ...VALUE_GLOBALS.map((option) => ({ commando: `git ${option} push origin main`, kit: PUSH })),
  { commando: 'git --config-env user.name=Y branch -D main', kit: DELETES },
  ...inApp(APP_PROGRAM, 'git --attr-source HEAD push origin main', 'git --shallow-file x push origin main'),
  // Behind an option that the guard does not know, with and without a value of its own.
  ...['git --not-known x', 'git --not-known'].flatMap((git): Form[] =>
    ['push origin main', 'commit --no-verify -m x', 'branch -D main'].map((rest) =>
      both(`${git} ${rest}`, UNKNOWN, APP_PROGRAM),
    ),
  ),
  ...inKit(ALLOW, 'git --no-pager log -1', 'git -P log -1', 'git --no-optional-locks status'),
  ...inKit(ALLOW, 'git --literal-pathspecs log -1', 'git --attr-source HEAD log -1', 'git --shallow-file x log -1'),
  // Read with the wrong number of values, the word `push` or `log` moves to the place of the subcommand.
  ...onBranch(
    'main',
    inKit(
      ALLOW,
      'git --no-pager log push',
      'git -P log push',
      'git --no-optional-locks log push',
      'git --literal-pathspecs log push',
      'git -C push log',
      'git --namespace push log',
      'git --attr-source push log',
      'git --shallow-file push log',
    ),
  ),
];

// ---------- spellings that show one condition of the kit ----------

const ORIGIN_NAMES: readonly string[] = [
  'origin/main',
  'remotes/origin/main',
  'refs/remotes/origin/main',
  'origin',
  'origin/head',
  'remotes/origin',
  'remotes/origin/head',
  'refs/remotes/origin',
  'refs/remotes/origin/head',
];

const KIT_FORMS: readonly Form[] = [
  { commando: 'git push origin', branch: 'main', kit: PUSH },
  ...inKit(BASE, 'git push . origin', 'git push --repo=. x:refs/remotes/origin/main'),
  ...inKit(BASE, 'git fetch --refm=x:refs/remotes/origin/main origin x', 'git fetch --std origin'),
  ...ORIGIN_NAMES.map((name): Form => ({ commando: `git fetch origin x:${name}`, kit: BASE })),
  ...inKit(BASE, 'git update-ref refs/remotes/Origin/main x'),
  ...inKit(INTO_MAIN, 'git update-ref -m why refs/heads/main x', 'git branch -M x main --sort y'),
  ...inKit(INTO_MAIN, 'git branch --cop x main'),
  ...inKit(FRESH, 'git branch --forc -v main x', after('git worktree add -fB main ../x x')),
  ...inKit(ALLOW, 'git branch -fd feat/x', 'git branch -f --delete feat/x', 'git symbolic-ref -m x HEAD'),
  ...inKit(ELSEWHERE, 'git -c core.workTree=/x status', 'git -c CORE.BARE=true status'),
  ...inKit(GIT_WRITE, 'git archive -vo.git/x HEAD', 'git format-patch -ko.git/hooks -1'),
  { commando: 'git update-ref HEAD x', branch: 'main', kit: INTO_MAIN },
  { commando: 'git update-ref HEAD x', kit: ALLOW },
  ...inKit(SKIPS, 'git commit --no-verif -m x'),
];

// ---------- spellings that show one condition of the app ----------

const APP_FORMS: readonly Form[] = [
  { commando: 'git update-ref HEAD x', branch: 'main', app: APP_BASE },
  ...inApp(APP_BASE, 'git branch -D refs/heads/main', 'git branch -D origin/main', 'git branch -uf main'),
  ...inApp(APP_BASE, 'git checkout -B refs/heads/main', 'git symbolic-ref --delete refs/remotes/origin/HEAD'),
  ...inApp(APP_BASE, 'git symbolic-ref --del refs/remotes/origin/HEAD'),
  ...inApp(APP_RESETS, 'git worktree add -fB main ../x x'),
  // Two rules refuse this one; both are named, so that neither goes unseen.
  ...inApp(denies('force-push, delete, mirror', 'push to main is refused'), 'git push origin --delete main'),
  ...inApp(denies('mirror and --all pushes are refused'), 'git push --bran origin'),
  ...inApp(APP_GIT, 'git bundle create --version 3 .git/x HEAD', 'git archive -vo.git/x HEAD'),
  ...inApp(APP_GIT, 'git format-patch -ko.git/hooks -1'),
  ...inApp(APP_OUTSIDE, 'git bundle create --version 3 ../x HEAD', 'git bundle create ../x HEAD'),
  ...inApp(APP_OUTSIDE, 'git bundle create -q ../x HEAD', 'git archive -o../x HEAD', 'git archive -vo ../x HEAD'),
  ...inApp(APP_OUTSIDE, 'git format-patch -o ../x -1', 'git format-patch -ko../x -1'),
  ...inApp(APP_OUTSIDE, 'git format-patch --output-directory=../x -1', 'git format-patch --output-dir ../x -1'),
  ...inApp(APP_PROGRAM, 'git archive --output=../x HEAD', 'git archive --output=x.tar HEAD'),
  // The accepted side: a target inside the worktree asks, `-` is stdout.
  ...inApp(ASK, 'git bundle create - .git/x', 'git archive -o x.tar HEAD', 'git format-patch -o out -1'),
  ...inApp(ALLOW, 'git branch -u origin/main', 'git branch -l origin/main', 'git branch -D origin/HEAD'),
  ...inApp(ALLOW, 'git tag -l origin/main', 'git tag -d origin/main'),
];

// ---------- what reads and what does not, the remote of a push, and spellings around them ----------

const NO_HOOKS = denies('git commit -n skips the hooks');
const APP_REPOSITORY = denies('(#3)');
const APP_MOVES_REF = denies('git symbolic-ref moves a ref (#6)');

/** Forms that read for `git tag` only, or that a later `--no-…` takes back. */
const STILL_NAMED: readonly string[] = [
  'git branch --ver origin/main x',
  'git branch --ve origin/main x',
  'git branch -l --no-list origin/main x',
  'git branch --list --no-list origin/main x',
  'git branch --list --no-li origin/main x',
  'git branch --set-upstream-to x --no-set-upstream-to origin/main y',
  'git branch --points-at x --no-points-at origin/main y',
  'git branch -d --no-delete origin/main y',
  'git tag -v --no-verify origin/main',
  'git tag -l --no-list origin/main',
];

/** Flags of git in front of the subcommand that take no value. */
const PLAIN_GLOBALS: readonly string[] = [
  ...['-p', '--paginate', '--glob-pathspecs', '--noglob-pathspecs', '--icase-pathspecs', '--no-replace-objects'],
  ...['--no-lazy-fetch', '--no-advice', '-v', '--version', '-h', '--help', '--html-path', '--man-path'],
  ...['--info-path', '--list-cmds=main'],
];

const FURTHER_FORMS: readonly Form[] = [
  ...STILL_NAMED.flatMap((command) => [command, after(command)]).map((command) => both(command, BASE, HIDES)),
  // The first word is the remote, also next to --repo.
  ...CURRENT.flatMap((branch) =>
    onBranch(
      branch,
      ['git push --repo=x origin', 'git push --repo x origin', 'git push origin --repo=x'].map((command) =>
        both(command, PUSH, APP_FROM_MAIN),
      ),
    ),
  ),
  both('git push --repo=x origin', ALLOW, ALLOW),
  ...onBranch('main', [
    both('git push origin -o HEAD feat/x', ALLOW, ALLOW),
    both('git push origin -o @ feat/x', ALLOW, ALLOW),
    { commando: 'git push origin -o main feat/x', kit: PUSH },
  ]),
  // -S takes only an attached value.
  ...inKit(NO_HOOKS, 'git commit -S -n -m x', 'git commit -S -anm x', 'git commit -m x -S -n'),
  ...inKit(ALLOW, 'git commit -Sn -m x', 'git commit -S -m x'),
  // The value of -m in a cluster, and HEAD of a named worktree.
  ...inKit(INTO_MAIN, 'git update-ref -dm msg refs/heads/main', 'git update-ref -m msg refs/heads/main'),
  ...inKit(BASE, 'git update-ref -dm msg refs/heads/origin/main'),
  ...onBranch('main', inKit(INTO_MAIN, 'git update-ref -dm msg HEAD')),
  ...inKit(ALLOW, 'git update-ref -dm msg HEAD', 'git update-ref -dm main refs/heads/feat/y'),
  ...inKit(INTO_MAIN, 'git update-ref main-worktree/HEAD x', 'git update-ref worktrees/w/HEAD x'),
  // The value of an option is not the start point.
  ...inKit(FRESH, after('git branch -f main --format origin/main x'), after('git branch -f main --sort origin/main x')),
  ...inKit(FRESH, after('git worktree add -B main ../x --rea origin/main feat/x')),
  ...inKit(FRESH, after('git worktree add -B main ../x --reason origin/main feat/x')),
  ...inKit(INTO_MAIN, 'git branch --sort y -M x main --format z'),
  ...inKit(ALLOW, after('git branch --sort refname feat/y origin/main')),
  both('git branch -rd origin/HEAD', BASE, APP_BASE),
  both('git branch -d -r origin/HEAD', BASE, APP_BASE),
  both('git branch --delete --remotes origin/HEAD', BASE, APP_BASE),
  both('git symbolic-ref -m x HEAD', ALLOW, APP_MOVES_REF),
  both('git --bare log', ELSEWHERE, APP_REPOSITORY),
  // Global options of git.
  { commando: 'git --super-prefix x push origin main', kit: PUSH, app: APP_PROGRAM },
  ...inKit(ALLOW, 'git --super-prefix x log -1', ...PLAIN_GLOBALS.map((option) => `git ${option} log -1`)),
  ...inKit(denies('leave the option out'), 'git --not-known x log'),
];

/** Commands whose start point or other word is no new name, each for one condition of how the words are read. */
const READ_AS_NO_NAME: readonly string[] = [
  'git tag -- v1 origin/main',
  'git tag --not-known x v1 origin/main',
  'git tag --cleanup=verbatim v1 origin/main',
  'git tag --annotate v1 origin/main',
  'git tag -m x v1 origin/main',
  'git tag -d origin/main',
  'git tag -v origin/main',
  // The given name wins over the one of the followed branch.
  'git fetch origin main && git switch -c feat/origin/main --track origin/main',
];

const WORD_FORMS: readonly Form[] = [
  ...READ_AS_NO_NAME.map((command) => both(command, ALLOW, ALLOW)),
  // No word is surely the name, so each of them counts.
  both('git tag --not-known origin/main', BASE, HIDES),
  both('git branch --not-known origin/main', BASE, HIDES),
  ...onBranch('main', [both('git push origin +HEAD', PUSH, APP_FROM_MAIN)]),
  // The value of a global option can start with a dash; a value can also be attached.
  ...inKit(ALLOW, 'git -C -x log -1', 'git --namespace=x log -1', 'git -cuser.name=x log -1'),
];

// ---------- values that look like options, other places of origin/main, short forms git takes ----------

const PUSH_CONFIG = denies('changes what a push sends');
const APP_MIRROR = denies('mirror and --all pushes are refused');

const MORE_REFUSED: readonly Form[] = [
  // A value of -m is never an option again.
  ...inKit(INTO_MAIN, 'git update-ref -m -m refs/heads/main x', 'git update-ref -dm -m refs/heads/main'),
  ...inKit(denies('symbolic-ref with a target'), 'git symbolic-ref -m -m HEAD refs/heads/x'),
  ...inKit(denies('symbolic-ref with a target'), 'git symbolic-ref -qm -m HEAD refs/heads/x'),
  // A `--` that is the value of a long option does not end the options.
  ...inKit(NO_HOOKS, 'git commit --mess -- -n', 'git commit --trailer -- -n -m x', 'git commit --not-known -- -n'),
  // Nor does an option that is itself the value of a long option take the next word.
  ...inKit(NO_HOOKS, 'git commit --mess -m -n', 'git commit --mess --message -n', 'git commit --trailer -m -n -m x'),
  ...inKit(NO_HOOKS, 'git commit --amend -m -- -n', 'git commit --amend -m -m -n', 'git commit --mess -m -m -m -n'),
  // `refs/origin/…` is read before origin/main too.
  ...[
    'git fetch origin x:refs/origin/main',
    'git fetch origin x:refs/origin/HEAD',
    "git fetch origin 'refs/heads/*:refs/origin/*'",
    'git pull origin x:refs/origin/main',
    'git push . x:refs/origin/main',
    'git push origin refs/origin/main',
  ].map((command) => both(command, BASE, APP_BASE)),
  both('git update-ref refs/origin/main x', BASE, APP_BASE),
  both('git branch refs/origin/main x', BASE, HIDES),
  both('git tag refs/origin/HEAD', BASE, HIDES),
  // `tag X` is refs/tags/X:refs/tags/X.
  both('git fetch fork tag origin/main', BASE, APP_BASE),
  both('git pull fork tag origin/main', BASE, APP_BASE),
  both('git fetch origin tag -q origin/main', BASE, APP_BASE),
  both('git fetch fork tag --force origin/main', BASE, APP_BASE),
  both('git pull origin tag -q origin/main', BASE, APP_BASE),
  both('git fetch origin tag origin/HEAD', BASE, APP_BASE),
  both('git push origin refs/tags/origin/main', BASE, APP_BASE),
  both('git push origin +refs/heads/origin/main', BASE, APP_BASE),
  both('git switch --t fork/origin/main', BASE, HIDES),
  // `--no-move` and `--no-copy` take a rename or copy back, so the force resets main.
  ...inKit(FRESH, after('git branch -mf --no-move main x'), after('git branch -f --copy --no-copy main x')),
  ...inKit(FRESH, after('git branch --move -f --no-mov main x')),
  // --reason from its third character.
  ...inKit(FRESH, after('git worktree add -B main ../x --re origin/main feat/x')),
  ...inKit(FRESH, after('git worktree add -B main ../x --r origin/main feat/x')),
  ...inKit(FRESH, after('git worktree add --reason=x -B main ../x feat/x')),
  // After `--` a word is a name.
  both('git tag -- origin/main', BASE, HIDES),
  both('git branch -- origin/main x', BASE, HIDES),
  ...inKit(BASE, 'git branch -d --no-delete origin/HEAD y', 'git branch -D origin/main'),
  ...inKit(INTO_MAIN, 'git branch -M x main --not-known z'),
  ...inKit(PUSH_CONFIG, 'git -c Push.default=matching push origin feat/x'),
  ...inKit(ELSEWHERE, 'git -c core.bare status'),
  ...inApp(APP_BASE, 'git branch --sort y -M x main', 'git branch --sort x -f main'),
  // Short forms that git takes.
  both('git push --m origin', PUSH, APP_MIRROR),
  both('git push --b origin', PUSH, APP_MIRROR),
  both('git fetch --st origin', BASE, APP_BASE),
  both('git checkout --or origin/main', BASE, HIDES),
];

// One row for each word that the guards read as an option with a value, as one without, or as a filter. A value or a
// name that moved into the place of a name would be `origin/main`, so the row turns red when its word goes. Not so for
// the letters of a rename or copy where every word counts whatever they are: `-M` and `-C`, and in the app `-m` and `-c`.
const BRANCH_VALUES: readonly string[] = [
  'git branch --sort origin/main feat/y origin/main',
  'git branch --format origin/main feat/y origin/main',
  'git branch --set-upstream-to origin/main feat/y --no-set-upstream-to',
  'git branch -u origin/main feat/y --no-set-upstream-to',
];
const TAG_VALUES: readonly string[] = [
  ...['--message', '--file', '--local-user', '--cleanup', '--sort', '--format', '--trailer', '-m', '-F', '-u'].map(
    (option) => `git tag ${option} origin/main v1`,
  ),
];
const BRANCH_FLAGS: readonly string[] = [
  ...['--force', '--quiet', '--track', '--verbose', '--create-reflog', '--ignore-case', '--color', '--column'],
  ...['--abbrev', '-a', '-f', '-i', '-q', '-r', '-t', '-v'],
].map((option) => `git branch ${option} feat/y origin/main`);
// A later option takes the delete or the list back; the word behind the first one stays the only name. Every delete of
// origin/main is refused, so the delete rows name origin/HEAD as the start point.
const BRANCH_TAKEN_BACK: readonly string[] = [
  ...['-d', '-D'].map((option) => `git branch ${option} feat/y origin/HEAD --no-delete`),
  'git branch -l feat/y origin/main --no-list',
];
// The same for a rename or copy, which only the kit reads as taken back: the app refuses these.
const RENAME_TAKEN_BACK: readonly string[] = [
  ...['--move', '-m'].map((option) => `git branch ${option} feat/y origin/main --no-move`),
  ...['--copy', '-c'].map((option) => `git branch ${option} feat/y origin/main --no-copy`),
];

/** `-M` and `-C` are options of their own, which `--no-move` and `--no-copy` leave. */
const STILL_RENAMED: readonly Form[] = [
  both('git branch -M feat/y origin/main --no-move', BASE, HIDES),
  both('git branch -C feat/y origin/main --no-copy', BASE, HIDES),
  ...inKit(INTO_MAIN, 'git branch -M x main --no-move', 'git branch -C x main --no-copy'),
];
const TAG_FLAGS: readonly string[] = [
  ...['--annotate', '--sign', '--force', '--edit', '--create-reflog', '--ignore-case', '--color', '--column'],
  ...['-a', '-e', '-f', '-i', '-s'],
].map((option) => `git tag ${option} v1 origin/main`);
const FILTERED: readonly string[] = [
  ...['--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--delete'].map(
    (option) => `git tag ${option} origin/main`,
  ),
];

const MORE_ACCEPTED: readonly Form[] = [
  ...[...BRANCH_VALUES, ...BRANCH_FLAGS, ...BRANCH_TAKEN_BACK].map((command) => both(after(command), ALLOW, ALLOW)),
  ...[...TAG_VALUES, ...TAG_FLAGS, ...FILTERED].map((command) => both(command, ALLOW, ALLOW)),
  ...inKit(ALLOW, ...RENAME_TAKEN_BACK.map(after)),
  both('git branch -l -v origin/main', ALLOW, ALLOW),
  both('git stash push origin/main', ALLOW, ALLOW),
  both('git checkout x/origin/main', ALLOW, ALLOW),
  both('git tag origin/main-old', ALLOW, ALLOW),
  both('git branch -D main-old', ALLOW, ALLOW),
  ...inKit(ALLOW, 'git branch -D origin/HEAD'),
  ...onBranch('main', inKit(ALLOW, 'git update-ref refs/heads/feat/y x')),
  ...inApp(ALLOW, 'git branch -d -r origin/feat/y'),
  // The value of -m is skipped, also in a cluster; one operand only reads.
  ...inKit(ALLOW, 'git symbolic-ref -qm x HEAD', 'git commit -m x -- -n', 'git commit --amend -- docs/a.md'),
  ...inKit(ALLOW, 'git commit -m -n', 'git commit --amend -m x', 'git fetch origin tag -q v1'),
  ...['--amend', '--no-edit', '--signoff', '--quiet'].flatMap((flag) =>
    inKit(ALLOW, `git commit ${flag} -m "- new item"`),
  ),
  // None of these takes a value, so the message behind `-m` stays a message.
  ...['--verbose', '--no-verbose', '--no-gpg-sign', '--allow-empty-message', '--reset-author', '--no-status'].flatMap(
    (flag) => inKit(ALLOW, `git commit ${flag} -m "- new item"`),
  ),
];

const FORMS: readonly Form[] = [
  ...STILL_RENAMED,
  ...MORE_REFUSED,
  ...MORE_ACCEPTED,
  ...WORD_FORMS,
  ...FURTHER_FORMS,
  ...OPTION_VALUE_FORMS,
  ...CURRENT_FORMS,
  ...HIDING_FORMS,
  ...NAMELESS_FORMS,
  ...GLOBAL_FORMS,
  ...KIT_FORMS,
  ...APP_FORMS,
];

type Case = [string, Form, Expect];

function cases(guard: Guard, refused: boolean): Case[] {
  return FORMS.flatMap((form): Case[] => {
    const expected = form[guard];
    if (expected === undefined || (expected.verdict === 'deny') !== refused) return [];
    const name = form.branch === undefined ? form.commando : `${form.commando} (on "${form.branch}")`;
    return [[name, form, expected]];
  });
}

describe('guard-hard-core/AC-9: further spellings are refused', () => {
  test.each(cases('kit', true))('guard-hard-core/AC-9: kit: %s', (_name, form, expected) => {
    expect(faults('kit', form, expected)).toStrictEqual([]);
  });

  test.each(cases('app', true))('guard-hard-core/AC-9: app: %s', (_name, form, expected) => {
    expect(faults('app', form, expected)).toStrictEqual([]);
  });
});

describe('guard-hard-core/AC-10: the accepted side', () => {
  test.each(cases('kit', false))('guard-hard-core/AC-10: kit: %s', (_name, form, expected) => {
    expect(faults('kit', form, expected)).toStrictEqual([]);
  });

  test.each(cases('app', false))('guard-hard-core/AC-10: app: %s', (_name, form, expected) => {
    expect(faults('app', form, expected)).toStrictEqual([]);
  });
});
