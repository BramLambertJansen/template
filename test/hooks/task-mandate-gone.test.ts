import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import * as taskAuthority from '../../rails/hooks/lib/task-authority.mjs';
import {
  BRANCH,
  REPOSITORY,
  S1,
  commit,
  git,
  cleanUp,
  read,
  specBody,
  tempDir,
  write,
  type Fixture,
} from './follow-up-kit';

// compacte-kennisbasis-rails/AC-14, AC-15 and AC-18 (PR 6b, docs/specs/compacte-kennisbasis-rails.md): the task mandate no
// longer exists. An owner record in `.claude/decisions.json` grants nothing any more: no write access for the developer, no
// status right, no route for `docs:status`. `readRegistry` still reads an old registry (old main commits).
afterAll(cleanUp);

const ROOT = path.join(import.meta.dirname, '../..');
const GATES = readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8');
const RECORD = '.claude/decisions.json';

/** All paths for which a record before the PR gave (or could have given) a `Taakmandaat:` allow. */
const PATHS = [
  'src/core/web/ui/example.tsx',
  'src/core/api/http/example.ts',
  'src/core/shared/example.ts',
  'src/shared/permissions.ts',
  'src/api/app.ts',
  'src/api/kit.ts',
  'src/api/server.ts',
  'src/api/env.ts',
  'scripts/kit/example.mjs',
  '.github/workflows/example.yml',
];

/**
 * main (= origin/main) with a spec and, if `withRecord`, an owner record that names all `PATHS`; then the branch
 * `feat/example`. The spec is at `status` (digest of the content, so valid for `voorstel` too).
 */
function makeRepo(options: { status: string; withRecord: boolean; recordStatus?: string }): Fixture {
  const root = tempDir('taakmandaat-weg-');
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['remote', 'add', 'origin', `https://github.com/${REPOSITORY}.git`]);
  write(root, S1, specBody('s1', options.status));
  write(root, 'README.md', 'Example.\n');
  write(root, '.claude/gates.json', GATES);
  const decisions = options.withRecord
    ? [
        {
          file: S1,
          digest: documentInfo(S1, specBody('s1'))?.digest,
          repository: REPOSITORY,
          branch: BRANCH,
          status: options.recordStatus ?? 'goedgekeurd',
          paths: PATHS.filter((filePath) => filePath.startsWith('src/')),
        },
      ]
    : [];
  write(root, RECORD, JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], decisions }));
  const base = commit(root, 'baseline');
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  git(root, ['switch', '-q', '-c', BRANCH]);
  return { root, base };
}

// CHANGED (ADR 0100 point 4, R-TEST-02): the cases that only stated that the scripts, exports and words of the mandate
// are gone went; what an old record still does and does not do stays.
describe('compacte-kennisbasis-rails/AC-14: an old registry still reads', () => {
  test('readAuthority still reads an old registry with a record (tolerant), without attaching rights to it', () => {
    const { root } = makeRepo({ status: 'goedgekeurd', withRecord: true });
    const authority = readAuthority({ root });
    expect(authority).not.toBeNull();
    expect(authority?.registry.decisions).toHaveLength(1);
    expect(authority?.registry.requiredChecks).toStrictEqual(['gate:fast']);
  });
});

describe('compacte-kennisbasis-rails/AC-15: a record no longer gives the developer write access', () => {
  function ctxOf(root: string, onderhoud: boolean) {
    return {
      root,
      cwd: root,
      config: loadConfig(GATES),
      authority: readAuthority({ root }),
      branch: BRANCH,
      onderhoud,
      read: (file: string) => {
        try {
          return read(root, file);
        } catch {
          return null;
        }
      },
      committed: () => false,
      isDir: () => false,
    };
  }

  const ROLES = ['', 'developer', 'architect', 'tester', 'reviewer', 'Explore'];
  // CHANGED (ADR 0100): the table only reads, so its rows share one repository with and one without the record.
  const shared = (withRecord: boolean): (() => Fixture) => {
    let repo: Fixture | undefined;
    return () => (repo ??= makeRepo({ status: 'goedgekeurd', withRecord }));
  };
  const repoWithRecord = shared(true);
  const repoWithoutRecord = shared(false);
  const testCases = ROLES.flatMap((role) =>
    PATHS.flatMap((filePath) => [true, false].map((onderhoud) => ({ role, filePath, onderhoud }))),
  );

  test.each(testCases)(
    'role "$role", $filePath, maintenance=$onderhoud: with a record the same verdict as without, never an allow or Taakmandaat',
    ({ role, filePath, onderhoud }) => {
      const withRecord = repoWithRecord();
      const without = repoWithoutRecord();
      const call = (root: string) => ({
        tool_name: 'Write',
        ...(role === '' ? {} : { agent_type: role }),
        tool_input: { file_path: path.join(root, filePath), content: 'export const version = 2;\n' },
      });
      const withIt = decide(call(withRecord.root), ctxOf(withRecord.root, onderhoud));
      const result = decide(call(without.root), ctxOf(without.root, onderhoud));
      // The paths in the result hold the fixture directory; so compare on the text with the path normalised.
      const normal = (value: unknown, root: string): string => JSON.stringify(value).replaceAll(root, '<root>');
      expect(normal(withIt, withRecord.root)).toStrictEqual(normal(result, without.root));
      expect(withIt.allow).toBeUndefined();
      expect(JSON.stringify(withIt)).not.toContain('Taakmandaat');
    },
  );

  test('a developer who writes a core source gets the ordinary notice, no allow (template-repo)', () => {
    const { root } = makeRepo({ status: 'goedgekeurd', withRecord: true });
    const result = decide(
      {
        tool_name: 'Write',
        agent_type: 'developer',
        tool_input: { file_path: path.join(root, 'src/core/api/http/example.ts'), content: 'export {};\n' },
      },
      ctxOf(root, true),
    );
    expect(result.allow).toBeUndefined();
    expect(result.deny).toStrictEqual([]);
    expect(result.context).toHaveLength(1);
  });

  test('a developer outside maintenance who writes a voorReview path: deny, also with a record', () => {
    const { root } = makeRepo({ status: 'goedgekeurd', withRecord: true });
    const result = decide(
      {
        tool_name: 'Write',
        agent_type: 'developer',
        tool_input: { file_path: path.join(root, 'scripts/kit/example.mjs'), content: 'export {};\n' },
      },
      ctxOf(root, false),
    );
    expect(result.deny).not.toHaveLength(0);
    expect(result.allow).toBeUndefined();
  });

  test('a non-gate path (permissions.ts, app.ts) stays without a verdict for the developer, also with a record', () => {
    const { root } = makeRepo({ status: 'goedgekeurd', withRecord: true });
    for (const filePath of ['src/shared/permissions.ts', 'src/api/app.ts']) {
      const result = decide(
        {
          tool_name: 'Write',
          agent_type: 'developer',
          tool_input: { file_path: path.join(root, filePath), content: 'export {};\n' },
        },
        ctxOf(root, false),
      );
      expect(result).toStrictEqual({ deny: [], ask: [], context: [] });
    }
  });

  test('canRecordStatus: a matching record no longer gives a status right', () => {
    const { root } = makeRepo({ status: 'voorstel', withRecord: true });
    const authority = readAuthority({ root });
    if (authority === null) throw new Error('Fixture has no authority');
    const approved = specBody('s1', 'goedgekeurd');
    const worktree = { ...authority, working: () => approved };
    expect(taskAuthority.canRecordStatus({ file: S1, text: approved }, worktree)).toBe(false);
  });

  test('canRecordStatus: the same status with the same digest as main stays valid', () => {
    const { root } = makeRepo({ status: 'goedgekeurd', withRecord: false });
    const authority = readAuthority({ root });
    if (authority === null) throw new Error('Fixture has no authority');
    expect(taskAuthority.canRecordStatus({ file: S1, text: specBody('s1', 'goedgekeurd') }, authority)).toBe(true);
    expect(taskAuthority.canRecordStatus({ file: S1, text: specBody('s1', 'vervallen') }, authority)).toBe(false);
  });
});

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the cases "docs:status schrijft alleen nog gebouwd" are gone with the script.

describe('compacte-kennisbasis-rails/AC-18: a changed or deleted mandate test asks the owner', () => {
  // Process, not a test of the spec; this regression test pins that the role gate keeps refusing every subagent.
  const TESTS = ['test/hooks/authority.test.ts', 'test/hooks/authority-git.test.ts'];
  const SUBAGENTS = ['developer', 'tester', 'reviewer', 'architect', 'Explore'];
  const ctx = () => ({
    root: ROOT,
    cwd: ROOT,
    config: loadConfig(GATES),
    authority: null,
    branch: BRANCH,
    onderhoud: true,
    read: (file: string) => {
      try {
        return readFileSync(path.join(ROOT, file), 'utf8');
      } catch {
        return null;
      }
    },
    committed: () => false,
    isDir: () => false,
  });

  test.each(TESTS.flatMap((file) => SUBAGENTS.map((role) => ({ file, role }))))(
    '$role: a changed $file without test cases is refused',
    ({ file, role }) => {
      const result = decide(
        {
          tool_name: 'Write',
          agent_type: role,
          tool_input: { file_path: path.join(ROOT, file), content: "import { test } from 'vitest';\n" },
        },
        ctx(),
      );
      expect(result.deny).not.toHaveLength(0);
    },
  );

  test.each(TESTS)('the main session must ask the owner on a changed %s without test cases', (file) => {
    const result = decide(
      {
        tool_name: 'Write',
        tool_input: { file_path: path.join(ROOT, file), content: "import { test } from 'vitest';\n" },
      },
      ctx(),
    );
    expect(result.ask).not.toHaveLength(0);
  });

  test('the role gate hook itself (real process) refuses a developer who empties a mandate test', () => {
    const payload = {
      cwd: ROOT,
      tool_name: 'Write',
      agent_type: 'developer',
      tool_input: { file_path: path.join(ROOT, TESTS[0] ?? ''), content: "import { test } from 'vitest';\n" },
    };
    const output = spawnSync(process.execPath, [path.join(ROOT, 'rails/hooks/role-gate.mjs')], {
      cwd: ROOT,
      input: JSON.stringify(payload),
      encoding: 'utf8',
    });
    expect(output.status).not.toBe(0);
  });
});
