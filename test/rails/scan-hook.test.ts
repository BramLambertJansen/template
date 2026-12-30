import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';

// The pre-commit job `secrets` pipes the staged diff into Betterleaks 2 (ci-bewijs/AC-13 to AC-16). The test runs the
// `run` line of lefthook.yml from a file with `sh`, as lefthook does, in a repository of its own, with a betterleaks
// stub that records its arguments and stdin, and a `mise` stub that runs what follows `exec --`. AC-17 reads the
// config of the scanner.
const HOOKS = ['lefthook.yml', 'starter/lefthook.yml'];

/** The lines under the top-level key `pre-commit`, without comments and blank lines. */
function preCommit(file: string): string[] {
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  const rest = lines.slice(lines.indexOf('pre-commit:') + 1);
  const end = rest.findIndex((line) => !line.startsWith(' '));
  return lines.includes('pre-commit:') ? rest.slice(0, end < 0 ? rest.length : end) : [];
}

/** The lines of the pre-commit job `secrets`. A job of that name under another hook does not count. */
function secretsJob(file: string): string[] {
  const lines = preCommit(file);
  const start = lines.indexOf('    - name: secrets');
  if (start < 0) throw new Error(`${file} has no pre-commit job secrets`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('      '));
  return [lines[start] ?? '', ...rest.slice(0, end < 0 ? rest.length : end)];
}

/** The `run` line as a plain YAML scalar: the text that lefthook hands to `sh`. */
function runLine(file: string): string {
  const line = secretsJob(file).find((entry) => entry.startsWith('      run: '));
  const value = line?.slice('      run: '.length).trim() ?? '';
  if (value === '' || /^["'|>]/.test(value)) throw new Error(`${file}: the run of secrets is not one plain line`);
  return value;
}

function writeProgram(file: string, lines: readonly string[]): void {
  writeFileSync(file, `#!/bin/sh\n${lines.join('\n')}\n`);
  chmodSync(file, 0o755);
}

function numbered(changes: Record<number, string>): string {
  return Array.from({ length: 30 }, (_, index) => `${changes[index + 1] ?? `line ${String(index + 1)}`}\n`).join('');
}

/** The git binary itself: a wrapper named git earlier on PATH may switch external diffs and textconv off. */
function realGit(): string {
  return path.join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), 'git');
}

/** A repository with two staged lines, another text for one of them in the worktree, and hostile diff settings. */
function repository(work: string): string {
  const repo = path.join(work, 'repo');
  mkdirSync(repo);
  const git = (...args: string[]): void => {
    execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  };
  const file = path.join(repo, 'notes.txt');
  git('init', '--quiet');
  writeFileSync(file, numbered({}));
  git('add', 'notes.txt');
  git('commit', '--quiet', '--no-verify', '-m', 'base');
  writeFileSync(file, numbered({ 5: 'staged five', 15: 'staged fifteen' }));
  git('add', 'notes.txt');
  writeFileSync(file, numbered({ 5: 'only in the worktree', 15: 'staged fifteen' }));
  // The external diff and the textconv would replace what the scanner has to read.
  writeProgram(path.join(work, 'external-diff'), ['echo EXTERNAL-DIFF']);
  writeProgram(path.join(work, 'textconv'), ['sed "s/^/TEXTCONV /" "$1"']);
  writeFileSync(path.join(repo, '.git', 'info', 'attributes'), 'notes.txt diff=hostile\n');
  git('config', 'diff.hostile.textconv', path.join(work, 'textconv'));
  git('config', 'diff.external', path.join(work, 'external-diff'));
  git('config', 'diff.noprefix', 'true');
  git('config', 'diff.context', '20');
  git('config', 'diff.interHunkContext', '20');
  git('config', 'color.ui', 'always');
  // The setup works: without flags git runs the external diff, and without that one the textconv.
  const plain = (...flags: string[]): string =>
    execFileSync(realGit(), ['diff', '--cached', ...flags], { cwd: repo, encoding: 'utf8' });
  expect(plain()).toContain('EXTERNAL-DIFF');
  expect(plain('--no-ext-diff')).toContain('TEXTCONV');
  return repo;
}

interface Stubs {
  /** The exit code of the betterleaks stub. */
  scanExit?: number;
  /** Puts a `git` on PATH whose `diff` fails. */
  brokenDiff?: boolean;
}

interface Run {
  status: number | null;
  args: string[];
  stdin: string;
  diffFailed: boolean;
}

function writeStubs(bin: string, brokenDiff: boolean): void {
  writeProgram(path.join(bin, 'mise'), [
    '[ "$1" = exec ] || exit 97',
    'while [ "$#" -gt 0 ] && [ "$1" != -- ]; do shift; done',
    '[ "$#" -gt 1 ] || exit 97',
    'shift',
    'exec "$@"',
  ]);
  writeProgram(path.join(bin, 'betterleaks'), [
    'printf \'%s\\n\' "$@" > "$STUB_OUT/args"',
    'cat > "$STUB_OUT/stdin"',
    'exit "$STUB_EXIT"',
  ]);
  // Always the git binary itself; with `brokenDiff` its diff fails.
  const failing = 'if [ "$arg" = diff ]; then : > "$STUB_OUT/diff-failed"; echo "fatal: stub" >&2; exit 128; fi';
  writeProgram(path.join(bin, 'git'), [
    ...(brokenDiff ? ['for arg in "$@"; do', `  ${failing}`, 'done'] : []),
    `exec '${realGit()}' "$@"`,
  ]);
}

function read(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function runHook({ scanExit = 0, brokenDiff = false }: Stubs = {}): Run {
  const work = mkdtempSync(path.join(tmpdir(), 'scan-hook-'));
  try {
    const bin = path.join(work, 'bin');
    mkdirSync(bin);
    const repo = repository(work);
    writeStubs(bin, brokenDiff);
    const hook = path.join(work, 'hook.sh');
    writeFileSync(hook, `${runLine('lefthook.yml')}\n`);
    // The hook text of lefthook.yml: in the cage (ADR 0072).
    const result = inKooi(`cd '${repo}' && sh '${hook}'`, {
      worktree: work,
      env: {
        PATH: `${bin}:${process.env['PATH'] ?? ''}`,
        GIT_CONFIG_NOSYSTEM: '1',
        STUB_OUT: work,
        STUB_EXIT: String(scanExit),
      },
    });
    return {
      status: result.status,
      args: read(path.join(work, 'args'))
        .split('\n')
        .filter((arg) => arg !== ''),
      stdin: read(path.join(work, 'stdin')),
      diffFailed: existsSync(path.join(work, 'diff-failed')),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

test('ci-bewijs/AC-13: betterleaks reads the staged diff, whatever the diff settings of git are', (ctx) => {
  ctx.skip(capability('cage').missing, capability('cage').message);
  const { status, stdin } = runHook();
  const lines = stdin.split('\n');

  expect(status).toBe(0);
  expect(stdin).not.toContain('\u001b');
  // Both prefixes: with diff.noprefix the old side would otherwise lose its `a/`.
  expect(lines).toContain('--- a/notes.txt');
  expect(lines).toContain('+++ b/notes.txt');
  expect(lines.filter((line) => line.startsWith('+') && !line.startsWith('+++'))).toStrictEqual([
    '+staged five',
    '+staged fifteen',
  ]);
  expect(stdin).not.toContain('only in the worktree');
  expect(lines.filter((line) => line.startsWith(' '))).toStrictEqual([]);
});

test('ci-bewijs/AC-13: betterleaks runs on stdin with the own config, redacted and without validation', (ctx) => {
  ctx.skip(capability('cage').missing, capability('cage').message);
  const { args } = runHook();

  // The whole list: a flag too many, such as --exit-code=0 or --disable-rule, can switch the scan off.
  expect(args).toStrictEqual([
    'stdin',
    '-c',
    'scripts/kit/betterleaks.toml',
    '--git-diff',
    '--redact',
    '--no-banner',
    '--no-allow-signatures',
    '--validate=false',
    '--analyze=false',
    '--ignore-file=',
  ]);
});

test('ci-bewijs/AC-14: a finding of betterleaks fails the hook job, a clean scan does not', (ctx) => {
  ctx.skip(capability('cage').missing, capability('cage').message);
  const finding = runHook({ scanExit: 1 });
  const clean = runHook({ scanExit: 0 });

  expect(finding.args).not.toStrictEqual([]);
  expect(clean.args).not.toStrictEqual([]);
  expect(finding.status).not.toBe(0);
  expect(clean.status).toBe(0);
});

test('ci-bewijs/AC-15: a git diff that fails fails the hook job, although betterleaks finds nothing', (ctx) => {
  ctx.skip(capability('cage').missing, capability('cage').message);
  const run = runHook({ brokenDiff: true, scanExit: 0 });

  expect(run.status).not.toBe(0);
  expect(run.diffFailed, 'the hook job ran git diff').toBe(true);
});

test('ci-bewijs/AC-16: template and starter have the same run line, and nothing can leave the job out', () => {
  const [template, starter] = HOOKS.map(runLine);

  expect(starter).toBe(template);
  for (const hook of HOOKS) {
    // A `skip`, `only` or `exclude_tags` here would leave every job out.
    expect(
      preCommit(hook).filter((line) => /^ {2}\S/.test(line)),
      hook,
    ).toStrictEqual(['  piped: true', '  jobs:']);
    expect(
      secretsJob(hook).map((line) => line.replace(/^( *(?:- )?[^ :]+):.*$/, '$1')),
      hook,
    ).toStrictEqual(['    - name', '      run']);
  }
});

test('ci-bewijs/AC-17: the config only filters the two local demo values and extends the default rules', () => {
  const config = readFileSync('scripts/kit/betterleaks.toml', 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
    .trim();
  const whole =
    /^filter\s*=\s*'''\s*matchesAny\(\s*finding\.match,\s*\[([\s\S]*)\]\s*\)\s*'''\s*\[extend\]\s*useDefault\s*=\s*true$/;

  expect(config).toMatch(whole);
  const list = whole.exec(config)?.[1] ?? '';
  expect([...list.matchAll(/`([^`]*)`/g)].map((match) => match[1])).toStrictEqual([
    '^postgres://(app_migrator:app_migrator|api_user:api_user|auth_service:auth_service|app_jobs:app_jobs|postgres:postgres)@',
    '^(POSTGRES_)?PASSWORD(: |=)postgres$',
  ]);
  // Nothing but the two strings and their commas in the list: no third pattern in another kind of quotes.
  expect(list.replace(/`[^`]*`/g, '').replace(/[\s,]/g, '')).toBe('');
});
