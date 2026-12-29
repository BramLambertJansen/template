// The rows of "One line, one comparison" (spec starter-guard-commands, part A), and those of its free list.

export interface Line {
  readonly sub: 'commit' | 'push';
  readonly command: string;
  readonly role?: string;
}
const commit = (command: string, role?: string): Line =>
  role === undefined ? { sub: 'commit', command } : { sub: 'commit', command, role };
const push = (command: string): Line => ({ sub: 'push', command });

/** "Refused: a call of its own". */
const OWN_CALL: readonly Line[] = [
  commit('cp x lefthook.yml && git commit -m x'),
  commit('cp x lefthook.yml && git add lefthook.yml && git commit -m x'),
  commit('echo x > lefthook.yml && git commit -m x'),
  commit('mv x eslint.config.js && git commit -m x'),
  push('cp x src/eslint.config.js && git push origin HEAD'),
  commit('rm lefthook.yml; git commit -m x'),
  commit('sed -i s/a/b/ package.json && git commit -m x'),
  commit('tee mise.toml < x && git commit -m x'),
  commit('git rm lefthook.yml && git commit -m x'),
  commit('git mv a lefthook.yml && git commit -m x'),
  commit('mv src src2 && git commit -m x'),
  commit('git mv src src2 && git commit -m x'),
  commit('cp x link/commit-msg.mjs && git commit -m x'),
  commit('cp x test/eslint.config.js && git commit -m x test/a.test.ts', 'tester'),
  commit('ln -s a node_modules/.bin/git && git commit -m x'),
  commit('ln -s a .config && git commit -m x'),
  commit('cd scripts && cp ../x kit/commit-msg.mjs && git commit -m x'),
  commit('timeout 5 cp x lefthook.yml && git commit -m x'),
  commit('pnpm exec cp x lefthook.yml && git commit -m x'),
  commit('cp -r x scripts && git commit -m x'),
  commit('cp -r x src && git commit -m x'),
  commit('tar -xf x.tar && git commit -m x'),
  commit('git switch main && git commit -m x'),
  commit('git switch -c feat/y origin/main && git commit -m x'),
  commit('git checkout -b feat/y main && git commit -m x'),
  commit('git checkout -- a.ts && git commit -m x'),
  commit('git restore --staged a.ts && git commit -m x'),
  commit('git stash && git commit -m x'),
  commit('git reset HEAD~1 && git commit -m x'),
  push('git pull && git push origin HEAD'),
  push('git rebase origin/main && git push origin HEAD'),
  commit('git merge --no-commit origin/main && git commit -F m'),
  push('git cherry-pick a && git push'),
  push('git revert a && git push'),
  commit('git apply p && git commit -m x'),
];

/** "Refused too: not on the free list". */
const NOT_FREE: readonly Line[] = [
  commit('gh pr checkout 12 && git commit -m x'),
  commit('gh run download 1 && git commit -m x'),
  push('gh pr view 12 && git push origin HEAD'),
  commit('node scripts/x.mjs && git commit -m x'),
  commit('bash scripts/check-snapshot.sh && git commit -m x'),
  commit('pnpm install && git commit -m x'),
  commit('pnpm add zod && git commit -m x'),
  commit('pnpm lint --fix && git commit -m x'),
  commit('npx prettier --write . && git commit -m x'),
  commit('python x && git commit -m x'),
  commit('mv /tmp/cla* test/ && git commit -m x'),
  commit('mv src/*.ts test/ && git commit -m x'),
  commit('cp $X src/b.ts && git commit -m x'),
  commit('ln -s a b && git commit -m x'),
  commit('chmod +x a && git commit -m x'),
  commit('rsync a b && git commit -m x'),
  commit('git branch -f feat/y && git commit -m x'),
  commit('git config user.name x && git commit -m x'),
  commit('git fetch -u origin feat/x:feat/x && git commit -m x'),
  commit(String.raw`find src -name x -exec cat {} \; && git commit -m x`),
  commit('find $X && git commit -m x'),
  commit('pnpm exec eslint $X && git commit -m x'),
  commit('tsc -p x.json && git commit -m x'),
  commit('tsc --noEmit --noEmit false -p x.json && git commit -m x'),
  commit('tsc --noEmit @args && git commit -m x'),
];

/** "Refused too: a writer", but for the row that needs `src/eslint.config.js`. */
const WRITERS: readonly Line[] = [
  commit('mv link l2 && git commit -m x'),
  commit('cp -P link l2 && git commit -m x'),
  commit('cd src && cp --parents scripts/kit/commit-msg.mjs .. && git commit -m x'),
  commit('cp -b x src/a.ts && git commit -m x'),
  commit('cp --t=scripts/kit x/commit-msg.mjs && git commit -m x'),
  commit('sed -i.yml s/a/b/ lefthook && git commit -m x'),
  commit('sed -f s.sed src/a.ts && git commit -m x'),
  commit('cp x link/../kit/commit-msg.mjs && git commit -m x'),
  commit('git -C link/.. rm kit/commit-msg.mjs && git commit -m x'),
  commit('mkdir -p src/n && cp src/m/.prettierrc src/n && git commit -m x'),
  commit('mkdir -p src/n && mv $TMPDIR/.prettierrc src/n && git commit -m x'),
  commit("git rm --cached '*.yml' && git commit -m x"),
  commit('echo x > gone && git commit -m x'),
  commit('sed -i .yml -e s/a/b/ lefthook && git commit -m x'),
  commit('sed -I s/a/b/ src/a.ts && git commit -m x'),
  commit('sed -nfx.sed src/a.ts && git commit -m x'),
  commit(String.raw`git rm 'lefthoo\k.yml' && git commit -m x`),
  commit('mkdir -p newsub/a && cp x lefthook.yml && git -C newsub commit -m x'),
  commit('git -C src status > lefthook.yml && git commit -m x'),
  // A path of the list that is a link to a file off the list, and a source that is a link to one.
  commit('echo x > .prettierrc && git commit -m x'),
  commit('cp src/l src/c.ts && git commit -m x'),
  commit('mv src/l src/c.ts && git commit -m x'),
];

/** "Refused too: at the same time, or a redirect of the command itself". */
const AT_THE_SAME_TIME: readonly Line[] = [
  commit('git commit -m x | cp x lefthook.yml'),
  commit('git commit -m x |& tee lefthook.yml'),
  commit('git commit -m x & cp x lefthook.yml'),
  commit('(git commit -m x) & cp x lefthook.yml'),
  commit('(git commit -m x); cp x lefthook.yml'),
  commit('git commit -m x && true & cp x lefthook.yml'),
  push('git push origin HEAD | node scripts/x.mjs'),
  push('git commit -m x && cp x lefthook.yml && git push origin HEAD'),
  commit('setsid -f git commit -m x; cp x lefthook.yml'),
  commit('setsid git commit -m x && cp x lefthook.yml'),
  commit('git commit -m x > lefthook.yml'),
  commit('timeout 5 git commit -m x > lefthook.yml'),
  commit('pnpm exec git commit -m x > lefthook.yml'),
];

/** The four "Refused" rows, on a worktree without `src/eslint.config.js`. */
export const REFUSED: readonly Line[] = [...OWN_CALL, ...NOT_FREE, ...WRITERS, ...AT_THE_SAME_TIME];

const HERE_DOCUMENT = "cat > .pr-text/m <<'EOF' && git commit -F .pr-text/m\nchore: x\nEOF";

/** "Stays allowed, when nothing differs": one line, and more on one line. */
export const ALLOWED: readonly string[] = [
  'git status && git commit -m x',
  'git diff && git commit -m x',
  'git fetch origin main && git push origin HEAD',
  'git commit -m x && git push origin HEAD',
  'git switch -c feat/y && git commit -m x',
  'git checkout -b feat/y && git commit -m x',
  'git commit -m x && git switch main',
  'git push origin HEAD && cp x lefthook.yml',
  'mkdir -p src/a && git commit -m x',
  'rm -rf dist && git commit -m x',
  'cp a.ts src/b.ts && git add src/b.ts && git commit -m x',
  'mv src/a.ts src/b.ts && git commit -m x',
  'git mv src/a.ts src/b.ts && git commit -m x',
  'pnpm lint && git commit -m x',
  'pnpm test:unit && git commit -m x',
  HERE_DOCUMENT,
  'git add a.ts; git commit -m x',
  'git add a.ts\ngit commit -m x',
  'git commit -m x | tail -5',
  'git commit -m x 2>&1 | tail -5',
  'git push origin HEAD > $TMPDIR/log',
  'git switch -c feat/y && git add -A && git commit -m x && git push -u origin feat/y',
  'git branch --show-current && git commit -m x',
  'cd src && git add a.ts && git commit -m x',
  'grep -rn foo src && git commit -m x',
  'find src -name x && git commit -m x',
  'git diff --stat | cat && git commit -m x',
  'sleep 1 && git push origin HEAD',
  'pnpm exec eslint src && git commit -m x',
  'npx prettier --check . && git commit -m x',
  'git ls-files | xargs eslint && git commit -m x',
  'touch src/c.ts && git commit -m x',
  'cp a.ts src && git commit -m x',
  'git push -u origin feat/x && gh pr create --fill',
  'git push -u origin feat/x 2>&1 | tail -3 && gh pr create --fill',
  'git remote -v && git push origin HEAD',
  'git branch -vv && git commit -m x',
  'NODE_ENV=test; git commit -m x',
  'git commit -m x || cp x lefthook.yml',
  'tsc --noEmit && git commit -m x',
];

/** Rows that stayed allowed until spec guard-fewer-questions: `sed` in place is refused (#36). */
export const IN_PLACE: readonly string[] = [
  'sed -i s/a/b/ src/a.ts && git commit -m x',
  'sed -i -e s/a/b/ src/a.ts && git commit -m x',
];

/** "Asks, as before: the name of the variable". */
export const NAMED_VARIABLE = 'MSG=x; git commit -m y';

const GIT_READING = [
  ...['status', 'diff', 'log', 'show HEAD', 'rev-parse HEAD', 'ls-files', 'grep foo', 'blame a.ts'],
  ...['ls-tree HEAD', 'show-ref', 'rev-list HEAD', 'describe', 'merge-base HEAD origin/main', 'ls-remote'],
  ...['remote -v', 'branch', 'branch --show-current', 'branch -a', 'branch -r', 'branch -v', 'branch -vv'],
].map((rest) => `git ${rest}`);

const GIT_OTHER = [
  ...['add a.ts', 'commit -m y', 'push origin HEAD', 'fetch', 'fetch origin main', 'fetch --prune origin'],
  ...['switch -c feat/y', 'checkout -b feat/y'],
].map((rest) => `git ${rest}`);

const READERS = [
  ...['echo a', "printf '%s' a", 'cat a.ts', 'head -n1 a.ts', 'tail -n1 a.ts', 'wc -l a.ts', 'ls src'],
  ...['grep x a.ts', 'rg x src', 'diff a a.ts', 'find src -name x', 'test -f a.ts', '[ -f a.ts ]'],
  ...['pwd', 'true', 'false', ':', 'basename a.ts', 'dirname src/a.ts', 'realpath a.ts', 'readlink a'],
  ...['stat a', 'which node', 'sleep 1', 'cd src'],
];

const CHECKS = [
  ...['test', 'lint', 'typecheck', 'build', 'check', 'format:check', 'dev', 'test:unit'].map((name) => `pnpm ${name}`),
  'pnpm run lint',
  ...[
    ...['vitest --run', 'playwright test', 'tsc --noEmit', 'eslint --max-warnings 0 src'],
    ...['prettier --check .', 'vite --help'],
  ].map((tool) => `pnpm exec ${tool}`),
];

/** The options that `cp` and `mv` share, alone and in a bundle. */
const copying = (program: string) =>
  ['-f', '-i', '-n', '-u', '-v', '-fv', '--'].map((option) => `${program} ${option} a.ts src/b.ts`);

const WRITING = [
  ...copying('cp'),
  'cp -p a.ts src/b.ts',
  ...copying('mv'),
  ...['cp', 'mv'].flatMap((program) =>
    ['-t src', '--target-directory src', '--target-directory=src'].map((option) => `${program} ${option} a.ts`),
  ),
  ...['-f', '-k', '-n', '-v', '-fv'].map((option) => `git mv ${option} src/a.ts src/b.ts`),
  ...['rm -f a.ts', 'rm -r dist', 'git rm -q a.ts', 'mkdir -p src/n', 'touch src/c.ts', 'tee p'],
  ...['sed -n 1p src/a.ts', 'sed -i s/a/b/ src/a.ts', 'sed -E --in-place s/a/b/ src/a.ts'],
  ...['echo a > p', 'NODE_ENV=test'],
];

/** Every command, reader, script, dev tool and option of a writer that the free list names. */
export const FREE: readonly string[] = [...GIT_READING, ...GIT_OTHER, ...READERS, ...CHECKS, ...WRITING];

/** The other subcommands of `GIT_ALLOWED`, and forms of `branch`, `remote`, `switch` and `checkout` that are not named. */
const GIT_NOT_FREE = [
  ...['cat-file -p HEAD', 'pull', 'config user.name', 'shortlog HEAD', 'name-rev HEAD', 'diff-tree HEAD'],
  ...['diff-index HEAD', 'for-each-ref', 'tag', 'symbolic-ref HEAD', 'version', 'help log', 'stash list'],
  ...['reset', 'restore a.ts', 'rebase origin/main', 'clean -n'],
  ...['branch feat/y', 'branch -d feat/y', 'remote', 'remote show origin', 'switch main'],
  ...['switch -c feat/y main', 'checkout main', 'checkout -b feat/y main'],
  ...['fetch -u origin', 'fetch -qu origin', 'fetch --update-head-ok origin', 'fetch --update-h origin'],
].map((rest) => `git ${rest}`);

const FIND_ACTIONS = [
  ...['-delete', String.raw`-exec cat {} \;`, String.raw`-execdir cat {} \;`, String.raw`-ok cat {} \;`],
  ...[String.raw`-okdir cat {} \;`, '-fprint p', '-fprint0 p', "-fprintf p '%p'", '-fls p'],
].map((action) => `find src -name x ${action}`);

const OPTIONS_NOT_NAMED = [
  'cp -b a.ts src/b.ts',
  'cp --verbose a.ts src/b.ts',
  'mv -b src/a.ts src/b.ts',
  'git mv --sparse src/a.ts src/b.ts',
  'sed -i.bak s/a/b/ src/a.ts',
  'sed --in-place=.bak s/a/b/ src/a.ts',
  'sed -I s/a/b/ src/a.ts',
];

export const NOT_ON_THE_LIST: readonly string[] = [...GIT_NOT_FREE, ...FIND_ACTIONS, ...OPTIONS_NOT_NAMED];

/** What stands behind a commit, at the same time or possibly so. */
export const NOT_AFTER: readonly string[] = [
  'git commit -m x | cp x lefthook.yml',
  'git commit -m x |& cp x lefthook.yml',
  'git commit -m x & cp x lefthook.yml',
  'git commit -m x & true && cp x lefthook.yml',
  'git commit -m x & true; cp x lefthook.yml',
  'git commit -m x && true & cp x lefthook.yml',
  '(git commit -m x) && cp x lefthook.yml',
  '(git commit -m x); cp x lefthook.yml',
  '(git commit -m x && true) || cp x lefthook.yml',
  '(git commit -m x) | cp x lefthook.yml',
  'git commit -m x && (cp x lefthook.yml)',
];

/** What stands behind a commit and starts when it has ended. */
export const AFTER: readonly string[] = [
  'git commit -m x && cp x lefthook.yml',
  'git commit -m x || cp x lefthook.yml',
  'git commit -m x; cp x lefthook.yml',
  'git commit -m x\ncp x lefthook.yml',
  'git commit -m x | tail -5 && cp x lefthook.yml',
  'git commit -m x |& tail -5; cp x lefthook.yml',
  'git commit -m x 2>&1 | tail -5 || cp x lefthook.yml',
];
