import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { readAuthority, repositoryName } from '../../rails/hooks/lib/authority-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { unchangedHead } from '../../scripts/kit/status-git.mjs';

const SPEC = 'docs/specs/example.md';
const SOURCE = 'src/core/web/ui/example.tsx';
const BODY = '---\nstatus: voorstel\nnamespace: example\n---\n\n# Example\n\n## Hergebruik en UX\n\nExisting kit.\n';
const HOOK = path.resolve('rails/hooks/role-gate.mjs');
const CONFIG = readFileSync('.claude/gates.json', 'utf8');
const directories: string[] = [];

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function commit(root: string): string {
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'test: fixture']);
  return git(root, ['rev-parse', 'HEAD']);
}

function fixture(): { root: string; base: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), 'task-authority-'));
  directories.push(root);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.name', 'Test']);
  git(root, ['config', 'user.email', 'test@example.test']);
  git(root, ['remote', 'add', 'origin', 'https://github.com/BramLambertJansen/template.git']);
  write(root, SPEC, BODY);
  write(root, SOURCE, 'export const version = 1;\n');
  write(root, '.claude/gates.json', CONFIG);
  write(
    root,
    '.claude/decisions.json',
    JSON.stringify({
      version: 1,
      requiredChecks: ['gate:fast'],
      decisions: [
        {
          file: SPEC,
          digest: documentInfo(SPEC, BODY)?.digest,
          repository: 'BramLambertJansen/template',
          branch: 'feat/example',
          status: 'goedgekeurd',
          paths: [SOURCE],
        },
      ],
    }),
  );
  const base = commit(root);
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  git(root, ['switch', '-c', 'feat/example']);
  return { root, base };
}

afterEach(() => {
  for (const root of directories.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('task mandate against real git objects', () => {
  test('a branch switch on the same commit invalidates a running evidence check', () => {
    const { root, base } = fixture();
    const expected = { head: base, base, branch: 'feat/example' };
    expect(unchangedHead(root, expected)).toBe(true);
    git(root, ['switch', '-c', 'feat/other']);
    expect(git(root, ['rev-parse', 'HEAD'])).toBe(base);
    expect(unchangedHead(root, expected)).toBe(false);
  });

  test('a new trusted base asks for a recheck without a changed HEAD', () => {
    const { root, base } = fixture();
    write(root, 'README.md', 'New base.');
    const head = commit(root);
    const expected = { head, base, branch: 'feat/example' };
    expect(unchangedHead(root, expected)).toBe(true);
    git(root, ['update-ref', 'refs/remotes/origin/main', head]);
    expect(unchangedHead(root, expected)).toBe(false);
  });

  test('the real role gate uses the gates from main when a core protection is removed locally', () => {
    const { root } = fixture();
    // A path from altijdVragen: in the template repo maintenance mode is on (ADR 0045), in which scripts/** is only a
    // notice. The path table (ADR 0079): remove the row `.github/**` from `paden`; the line itself has the form
    // `".github/**": { … },`.
    const withoutRow = CONFIG.replace(/^\s*"\.github\/\*\*":\s*\{[^}]*\},\n/m, '');
    expect(withoutRow).not.toContain('".github/**"');
    write(root, '.claude/gates.json', withoutRow);
    const payload = {
      cwd: root,
      tool_name: 'Write',
      agent_type: 'developer',
      tool_input: { file_path: path.join(root, '.github/workflows/unapproved.yml'), content: 'on: push' },
    };
    expect(() =>
      execFileSync(process.execPath, [HOOK], {
        cwd: root,
        input: JSON.stringify(payload),
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    ).toThrow(/gate path/);
  });

  // CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the case "de statushelper weigert goedgekeurd" is gone with
  // `pnpm docs:status`.
  // AC-15: a record grants nothing any more; the developer gets no allow and no Taakmandaat notice, an unknown subagent
  // stays deny.
  test('the role gate gives the developer no allow for a path from the record and refuses an unknown subagent', () => {
    const { root } = fixture();
    const ctx = {
      root,
      cwd: root,
      config: loadConfig(CONFIG),
      authority: readAuthority({ root }),
      branch: 'feat/example',
      read: (file: string) => {
        try {
          return readFileSync(path.join(root, file), 'utf8');
        } catch {
          return null;
        }
      },
      committed: () => false,
      isDir: () => false,
    };
    const call = {
      tool_name: 'Write',
      tool_input: { file_path: path.join(root, SOURCE), content: 'export const version = 2;' },
    };
    expect(decide({ ...call, agent_type: 'developer' }, ctx).allow).toBeUndefined();
    expect(decide({ ...call, agent_type: 'developer' }, ctx).context).not.toContainEqual(
      expect.stringContaining('Taakmandaat:'),
    );
    expect(decide({ ...call, agent_type: 'Explore' }, ctx).deny).not.toHaveLength(0);
    const compound = {
      tool_name: 'Bash',
      agent_type: 'developer',
      tool_input: { command: `echo x > ${SOURCE}; docker run untrusted` },
    };
    expect(decide(compound, ctx).context).not.toContainEqual(expect.stringContaining('Taakmandaat:'));
    expect(decide(compound, ctx).allow).toBeUndefined();
    write(root, 'private/example.tsx', 'Unchanged fixture.');
    mkdirSync(path.join(root, 'private/directory'));
    const link = path.join(root, 'src/core/web/ui/link');
    symlinkSync(path.join(root, 'private/directory'), link);
    const alias = {
      ...call,
      agent_type: 'developer',
      tool_input: { ...call.tool_input, file_path: `${link}/../example.tsx` },
    };
    // ADR 0046 point 28: src/core is no longer a voorReview path, so no deny; the mandate does not apply to the alias.
    expect(decide(alias, ctx).context).not.toContainEqual(expect.stringContaining('Taakmandaat:'));
    expect(decide(alias, ctx).allow).toBeUndefined();
  });

  test('without a readable base no rights arise', () => {
    const { root } = fixture();
    const base = git(root, ['rev-parse', 'refs/remotes/origin/main']);
    expect(readAuthority({ root })).not.toBeNull();
    git(root, ['update-ref', '-d', 'refs/remotes/origin/main']);
    expect(readAuthority({ root })).toBeNull();
    // Check: the missing base is the cause; with the base back there is an authority again.
    git(root, ['update-ref', 'refs/remotes/origin/main', base]);
    expect(readAuthority({ root })).not.toBeNull();
  });
});

test.each([
  ['git@github.com:BramLambertJansen/template.git', 'BramLambertJansen/template'],
  ['https://github.com/BramLambertJansen/template.git', 'BramLambertJansen/template'],
  ['https://example.test/BramLambertJansen/template.git', null],
  ['/tmp/template', null],
])('repository identity from %s', (remote, expected) => {
  expect(repositoryName(remote)).toBe(expected);
});
