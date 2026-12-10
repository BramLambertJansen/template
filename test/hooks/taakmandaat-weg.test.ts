import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import * as taskAuthority from '../../rails/hooks/lib/task-authority.mjs';
import {
  BRANCH,
  REPOSITORY,
  S1,
  commit,
  git,
  opruimen,
  read,
  specBody,
  tempDir,
  write,
  type Fixture,
} from './follow-up-kit';

// compacte-kennisbasis-rails/AC-14, AC-15 and AC-18 (PR 6b, docs/specs/compacte-kennisbasis-rails.md): the task mandate no
// longer exists. An owner record in `.claude/decisions.json` grants nothing any more: no write access for the developer, no
// status right, no route for `docs:status`. `readRegistry` still reads an old registry (old main commits).
afterEach(opruimen);

const ROOT = path.join(import.meta.dirname, '../..');
const GATES = readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8');
const RECORD = '.claude/decisions.json';
const NIET_NEUTRAAL = /manda+te?|taakscope/i;

/** All paths for which a record before the PR gave (or could have given) a `Taakmandaat:` allow. */
const PADEN = [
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
 * main (= origin/main) with a spec and, if `metRecord`, an owner record that names all `PADEN`; then the branch
 * `feat/example`. The spec is at `status` (digest of the content, so valid for `voorstel` too).
 */
function maakRepo(opties: { status: string; metRecord: boolean; recordStatus?: string }): Fixture {
  const root = tempDir('taakmandaat-weg-');
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['remote', 'add', 'origin', `https://github.com/${REPOSITORY}.git`]);
  write(root, S1, specBody('s1', opties.status));
  write(root, 'README.md', 'Example.\n');
  write(root, '.claude/gates.json', GATES);
  const decisions = opties.metRecord
    ? [
        {
          file: S1,
          digest: documentInfo(S1, specBody('s1'))?.digest,
          repository: REPOSITORY,
          branch: BRANCH,
          status: opties.recordStatus ?? 'goedgekeurd',
          paths: PADEN.filter((pad) => pad.startsWith('src/')),
        },
      ]
    : [];
  write(root, RECORD, JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], decisions }));
  const base = commit(root, 'baseline');
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  git(root, ['switch', '-q', '-c', BRANCH]);
  return { root, base };
}

describe('compacte-kennisbasis-rails/AC-14: the mandate parts no longer exist', () => {
  test('scripts/kit/document-decision.mjs no longer exists', () => {
    expect(existsSync(path.join(ROOT, 'scripts/kit/document-decision.mjs'))).toBe(false);
  });

  test('package.json has no script docs:decision', () => {
    const pkg: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const scripts: unknown = typeof pkg === 'object' && pkg !== null ? Reflect.get(pkg, 'scripts') : null;
    expect(typeof scripts === 'object' && scripts !== null ? Object.keys(scripts) : []).not.toContain('docs:decision');
  });

  test('task-authority no longer exports canWriteProtected, but does export readRegistry and canRecordStatus', () => {
    expect(Object.keys(taskAuthority)).not.toContain('canWriteProtected');
    expect(Object.keys(taskAuthority)).toEqual(expect.arrayContaining(['readRegistry', 'canRecordStatus']));
  });

  test('rolhek.mjs and task-authority.mjs no longer know a Taakmandaat notice or canWriteProtected', () => {
    const rolhek = readFileSync(path.join(ROOT, 'rails/hooks/lib/rolhek.mjs'), 'utf8');
    const authority = readFileSync(path.join(ROOT, 'rails/hooks/lib/task-authority.mjs'), 'utf8');
    expect(rolhek).not.toContain('Taakmandaat');
    expect(rolhek).not.toContain('canWriteProtected');
    expect(authority).not.toContain('canWriteProtected');
  });

  // CHANGED (templateregime AC-13, ADR 0089 point 5): the row for the removed check-document-status.mjs is gone.
  test.each(['.github/workflows/guard.yml'])('%s names no mandate or task scope', (bestand) => {
    expect(readFileSync(path.join(ROOT, bestand), 'utf8')).not.toMatch(NIET_NEUTRAAL);
  });

  test('readAuthority still reads an old registry with a record (tolerant), without attaching rights to it', () => {
    const { root } = maakRepo({ status: 'goedgekeurd', metRecord: true });
    const authority = readAuthority({ root });
    expect(authority).not.toBeNull();
    expect(authority?.registry.decisions).toHaveLength(1);
    expect(authority?.registry.requiredChecks).toStrictEqual(['gate:fast']);
  });
});

describe('compacte-kennisbasis-rails/AC-15: a record no longer gives the developer write access', () => {
  function ctxVan(root: string, onderhoud: boolean) {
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

  const ROLLEN = ['', 'developer', 'architect', 'tester', 'reviewer', 'Explore'];
  const gevallen = ROLLEN.flatMap((rol) =>
    PADEN.flatMap((pad) => [true, false].map((onderhoud) => ({ rol, pad, onderhoud }))),
  );

  test.each(gevallen)(
    'role "$rol", $pad, maintenance=$onderhoud: with a record the same verdict as without, never an allow or Taakmandaat',
    ({ rol, pad, onderhoud }) => {
      const metRecord = maakRepo({ status: 'goedgekeurd', metRecord: true });
      const zonder = maakRepo({ status: 'goedgekeurd', metRecord: false });
      const call = (root: string) => ({
        tool_name: 'Write',
        ...(rol === '' ? {} : { agent_type: rol }),
        tool_input: { file_path: path.join(root, pad), content: 'export const version = 2;\n' },
      });
      const met = decide(call(metRecord.root), ctxVan(metRecord.root, onderhoud));
      const uitslag = decide(call(zonder.root), ctxVan(zonder.root, onderhoud));
      // The paths in the result hold the fixture directory; so compare on the text with the path normalised.
      const normaal = (value: unknown, root: string): string => JSON.stringify(value).replaceAll(root, '<root>');
      expect(normaal(met, metRecord.root)).toStrictEqual(normaal(uitslag, zonder.root));
      expect(met.allow).toBeUndefined();
      expect(JSON.stringify(met)).not.toContain('Taakmandaat');
    },
  );

  test('a developer who writes a core source gets the ordinary notice, no allow (template-repo)', () => {
    const { root } = maakRepo({ status: 'goedgekeurd', metRecord: true });
    const uitslag = decide(
      {
        tool_name: 'Write',
        agent_type: 'developer',
        tool_input: { file_path: path.join(root, 'src/core/api/http/example.ts'), content: 'export {};\n' },
      },
      ctxVan(root, true),
    );
    expect(uitslag.allow).toBeUndefined();
    expect(uitslag.deny).toStrictEqual([]);
    expect(uitslag.context).toHaveLength(1);
  });

  test('a developer outside maintenance who writes a voorReview path: deny, also with a record', () => {
    const { root } = maakRepo({ status: 'goedgekeurd', metRecord: true });
    const uitslag = decide(
      {
        tool_name: 'Write',
        agent_type: 'developer',
        tool_input: { file_path: path.join(root, 'scripts/kit/example.mjs'), content: 'export {};\n' },
      },
      ctxVan(root, false),
    );
    expect(uitslag.deny).not.toHaveLength(0);
    expect(uitslag.allow).toBeUndefined();
  });

  test('a non-gate path (permissions.ts, app.ts) stays without a verdict for the developer, also with a record', () => {
    const { root } = maakRepo({ status: 'goedgekeurd', metRecord: true });
    for (const pad of ['src/shared/permissions.ts', 'src/api/app.ts']) {
      const uitslag = decide(
        {
          tool_name: 'Write',
          agent_type: 'developer',
          tool_input: { file_path: path.join(root, pad), content: 'export {};\n' },
        },
        ctxVan(root, false),
      );
      expect(uitslag).toStrictEqual({ deny: [], ask: [], context: [] });
    }
  });

  test('canRecordStatus: a matching record no longer gives a status right', () => {
    const { root } = maakRepo({ status: 'voorstel', metRecord: true });
    const authority = readAuthority({ root });
    if (authority === null) throw new Error('Fixture has no authority');
    const goedgekeurd = specBody('s1', 'goedgekeurd');
    const werkmap = { ...authority, working: () => goedgekeurd };
    expect(taskAuthority.canRecordStatus({ file: S1, text: goedgekeurd }, werkmap)).toBe(false);
  });

  test('canRecordStatus: the same status with the same digest as main stays valid', () => {
    const { root } = maakRepo({ status: 'goedgekeurd', metRecord: false });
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
  const SUBAGENTS = ['developer', 'tester', 'reviewer', 'architect', 'docs', 'Explore'];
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

  test.each(TESTS.flatMap((bestand) => SUBAGENTS.map((rol) => ({ bestand, rol }))))(
    '$rol: a changed $bestand without test cases is refused',
    ({ bestand, rol }) => {
      const uitslag = decide(
        {
          tool_name: 'Write',
          agent_type: rol,
          tool_input: { file_path: path.join(ROOT, bestand), content: "import { test } from 'vitest';\n" },
        },
        ctx(),
      );
      expect(uitslag.deny).not.toHaveLength(0);
    },
  );

  test.each(TESTS)('the main session must ask the owner on a changed %s without test cases', (bestand) => {
    const uitslag = decide(
      {
        tool_name: 'Write',
        tool_input: { file_path: path.join(ROOT, bestand), content: "import { test } from 'vitest';\n" },
      },
      ctx(),
    );
    expect(uitslag.ask).not.toHaveLength(0);
  });

  test('the role gate hook itself (real process) refuses a developer who empties a mandate test', () => {
    const payload = {
      cwd: ROOT,
      tool_name: 'Write',
      agent_type: 'developer',
      tool_input: { file_path: path.join(ROOT, TESTS[0] ?? ''), content: "import { test } from 'vitest';\n" },
    };
    const uitvoer = spawnSync(process.execPath, [path.join(ROOT, 'rails/hooks/rolhek.mjs')], {
      cwd: ROOT,
      input: JSON.stringify(payload),
      encoding: 'utf8',
    });
    expect(uitvoer.status).not.toBe(0);
  });
});
