import { execFileSync } from 'node:child_process';

// A git hook (pre-push → gate:fast) passes on GIT_DIR, GIT_INDEX_FILE and the like. In a worktree they are absolute: a test that
// runs `git init` or `git add -A` in a temporary directory then writes into the real repo (core.bare = true, fixtures in the index).
// So every test worker removes the repo variables of git; git names them itself with `rev-parse --local-env-vars`.
// Without git (the runner, ADR 0044) no test can write into the repo through git: then there is nothing to remove.
function repoVariables(): string[] {
  try {
    return execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

for (const name of repoVariables()) Reflect.deleteProperty(process.env, name);

// Lesson #755: a fixture must not depend on the git config of the machine (for example commit.gpgsign=true with a signing program
// that does not work in the test environment). So no global and no system config; a test that needs a global config itself sets
// GIT_CONFIG_GLOBAL after this setup. The fixed test identity replaces user.name/user.email from the global config; a test that
// sets GIT_AUTHOR_*/GIT_COMMITTER_* in its env itself keeps them (these variables take precedence over `-c user.name=…` and the
// repo config).
process.env['GIT_CONFIG_GLOBAL'] = '/dev/null';
process.env['GIT_CONFIG_NOSYSTEM'] = '1';
process.env['GIT_AUTHOR_NAME'] ??= 'Test';
process.env['GIT_AUTHOR_EMAIL'] ??= 'test@example.test';
process.env['GIT_COMMITTER_NAME'] ??= 'Test';
process.env['GIT_COMMITTER_EMAIL'] ??= 'test@example.test';

// The summary of the CI job too (meting-stuurt/AC-3): a test that starts `leespad` or `ratchet` would otherwise put the output of
// its fixture on the PR. A test that checks the summary sets the variable itself.
Reflect.deleteProperty(process.env, 'GITHUB_STEP_SUMMARY');

// A vitest started without pnpm lacks this setting, which pnpm gives everything it starts. A pnpm command in a fixture then
// installs first, and with node_modules linked to this checkout that install empties node_modules/.bin here.
process.env['pnpm_config_verify_deps_before_run'] = 'false';
