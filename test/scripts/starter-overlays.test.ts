import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  OVERLAYS,
  deriveCheckSnapshotOverlay,
  deriveDbGenerateOverlay,
  deriveEslintOverlay,
  deriveKooiOverlay,
  deriveSpecSkeletonOverlay,
  derivedOverlays,
} from '../../scripts/kit/starter-overlays.mjs';
import * as merged from '../../scripts/kit/kit-merged.mjs';

// The starter overlays are template files with a small cut (scripts/kit/starter-overlays.mjs). They must equal the derivation.
const REPO = path.join(import.meta.dirname, '../..');
const REGENERATE =
  'The template file changed: run `node scripts/kit/starter-overlays.mjs --write` and commit the overlay.';

// The two header comment lines name what was cut; the checks look at the rest.
const body = (text: string): string => text.split('\n').slice(2).join('\n');

describe('starter overlays do not drift from the template', () => {
  test.each(derivedOverlays(REPO).map(({ overlay, text }) => [overlay, text] as const))('%s', (overlay, text) => {
    const committed = readFileSync(path.join(REPO, overlay), 'utf8');

    expect(committed === text, `${overlay}: ${REGENERATE}`).toBe(true);
  });

  test.each([
    [
      'check-snapshot.sh',
      "✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result, except src/core/api/db/schema.ts: that file is the kit's. When it differs, a migration of this app changed a table of the kit: undo that with a new migration.",
      'commit the result.',
    ],
    [
      'db-generate.sh',
      "✓ db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts updated; commit the first two with the migration. The third is the kit's: when it changed, a migration of this app changed a table of the kit: undo that with a new migration.",
      'commit them with the migration',
    ],
  ])('check-kit/AC-36: %s of the starter keeps the core schema out of the commit', (name, message, old) => {
    const text = readFileSync(path.join(REPO, 'starter/scripts', name), 'utf8');

    // The echo writes the text whole, on one line and in quotes that keep it as it is.
    const echoes = text.split('\n').filter((line) => line.trimStart().startsWith('echo "'));
    expect(echoes.filter((line) => line.includes(`echo "${message}"`))).toHaveLength(1);
    expect(echoes.filter((line) => line.includes(old))).toEqual([]);
  });

  test('check-kit-shared/AC-45: the renovate overlay is the derivation, with the manager of the kit release and last the three rules of Renovate in the app', () => {
    const derived = derivedOverlays(REPO).find(({ overlay }) => overlay === 'starter/renovate.json');
    const committed = readFileSync(path.join(REPO, 'starter/renovate.json'), 'utf8');
    const config = z.looseObject({ customManagers: z.array(z.unknown()), packageRules: z.array(z.unknown()) });
    const template = config.parse(JSON.parse(readFileSync(path.join(REPO, 'renovate.json'), 'utf8')));

    expect(committed).toBe(derived?.text);
    // The packages that check:kit ties, from the check itself; none when it does not export them.
    const exported: Record<string, unknown> = { ...merged };
    const names = z.union([z.array(z.string()), z.set(z.string())]).safeParse(exported['TIED_PACKAGES']);
    // A wording is free, that there is one is not.
    const text: unknown = expect.any(String);
    // The template file with one manager and three rules behind the others, nothing else.
    const release = {
      description: text,
      customType: 'regex',
      managerFilePatterns: ['/^\\.kit/owned\\.json$/'],
      matchStrings: [
        '"starter": "(?<packageName>[^"]+)",\\s*"kit": "[^"]+",\\s*"tag": "(?<currentValue>template-v\\d+\\.\\d+\\.\\d+)"',
      ],
      depNameTemplate: 'kit release',
      datasourceTemplate: 'github-tags',
      versioningTemplate: 'regex:^template-v(?<major>\\d+)\\.(?<minor>\\d+)\\.(?<patch>\\d+)$',
    };
    // `pnpm` and `node` are how Renovate names packageManager and engines.node.
    const tied = {
      description:
        'The kit ties these to a version in one of its files, and check:kit refuses another one: they come with a kit release',
      matchManagers: ['npm'],
      matchPackageNames: [...(names.success ? names.data : []), 'pnpm', 'node'],
      enabled: false,
    };
    const kitFiles = {
      description: text,
      matchFileNames: [
        'mise.toml',
        'Dockerfile',
        'compose.yaml',
        'db/docker/Dockerfile',
        '.github/workflows/ci.yml',
        '.github/workflows/kit.yml',
        '.github/workflows/osv.yml',
      ],
      enabled: false,
    };
    const ownPr = {
      description: text,
      matchDepNames: ['kit release'],
      groupName: null,
      schedule: ['at any time'],
      minimumReleaseAge: null,
      separateMajorMinor: false,
      ignoreUnstable: false,
      commitMessageTopic: 'the kit release',
      commitMessageExtra: 'to {{{newValue}}}',
      prBodyNotes: [text],
    };
    expect(config.parse(JSON.parse(committed))).toStrictEqual({
      ...template,
      customManagers: [...template.customManagers, release],
      packageRules: [...template.packageRules, tied, kitFiles, ownPr],
    });
  });

  test('the eslint overlay has no KIT-ONLY block and no rule that names the AC coverage', () => {
    const overlay = body(readFileSync(path.join(REPO, 'starter/eslint.config.js.overlay'), 'utf8'));

    expect(overlay).not.toContain('KIT-ONLY');
    expect(overlay).not.toContain('ac-template');
    expect(overlay).not.toContain('TEST_FUNCTION');
  });

  test('the kooi overlay imports nothing outside node: and takes English flags only', () => {
    const overlay = body(readFileSync(path.join(REPO, 'starter/scripts/kit/cage.mjs'), 'utf8'));

    expect(overlay).not.toContain('bilingual');
    expect(overlay).not.toContain('dutchFlags');
    expect(overlay).toContain('const argv = raw;');
  });

  test('the shell overlays keep the shebang first and the executable bit', () => {
    for (const rel of ['starter/scripts/db-generate.sh', 'starter/scripts/check-snapshot.sh']) {
      expect(readFileSync(path.join(REPO, rel), 'utf8').startsWith('#!/usr/bin/env bash\n'), rel).toBe(true);
      expect(statSync(path.join(REPO, rel)).mode & 0o111, rel).not.toBe(0);
    }
  });

  describe('the derivation fails loudly when the template no longer matches', () => {
    const eslint = readFileSync(path.join(REPO, 'eslint.config.js'), 'utf8');
    const cage = readFileSync(path.join(REPO, 'scripts/kit/cage.mjs'), 'utf8');
    const START = '// KIT-ONLY (repo split, S2)';
    const END = '// END KIT-ONLY (ac-template)';

    test('the real template derives without error', () => {
      expect(() => deriveEslintOverlay(eslint)).not.toThrow();
      expect(() => deriveKooiOverlay(cage)).not.toThrow();
    });

    test.each([
      ['no start marker', eslint.replace(START, '// something else')],
      ['no end marker', eslint.replace(END, '// something else')],
      ['two start markers', `${START}\n${eslint}`],
      ['two end markers', `${eslint}\n${END}`],
      ['no ac-template ruleNames entry', eslint.replace("'ac-template', // KIT-ONLY", "'other', // KIT-ONLY")],
      ['no TEST_FUNCTION constant', eslint.replace('const TEST_FUNCTION =', 'const OTHER =')],
      ['two TEST_FUNCTION constants', `const TEST_FUNCTION = 1;\n${eslint}`],
      ['the end marker before the start marker', eslint.replace(START, '@@').replace(END, START).replace('@@', END)],
    ])('eslint: %s', (_name, source) => {
      expect(() => deriveEslintOverlay(source)).toThrow(/eslint\.config\.js/);
    });

    test.each([
      [
        'the lazy import',
        "const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');",
      ],
      ['the refuseBothNames call', "refuseBothNames('cage.mjs', raw, ['sandboxCageFlags']);"],
      ['the dutchFlags call', "const argv = dutchFlags('cage.mjs', raw, ['sandboxCageFlags']);"],
      ['the CLI doc comment', 'dutchFlags reads the English names from the shared word'],
      ['the flag comment', 'so it also refuses'],
    ])('kooi: without %s', (_name, anchor) => {
      expect(cage).toContain(anchor);
      expect(() => deriveKooiOverlay(cage.replace(anchor, 'x'))).toThrow(/scripts\/kit\/cage\.mjs/);
    });

    const spec = readFileSync(path.join(REPO, 'scripts/kit/templates/spec.md.tmpl'), 'utf8');
    const dbGenerate = readFileSync(path.join(REPO, 'scripts/db-generate.sh'), 'utf8');
    const checkSnapshot = readFileSync(path.join(REPO, 'scripts/check-snapshot.sh'), 'utf8');

    const derivations: [string, { source: string; anchor: string; derive: (text: string) => string }][] = [
      [
        'the golden-path heading',
        { source: spec, anchor: 'Padparameters en foutvolgorde', derive: deriveSpecSkeletonOverlay },
      ],
      [
        'the ratchet sentence',
        {
          source: spec,
          anchor: 'otherwise `pnpm ratchet` is red (spec ac-toets, AC-7).',
          derive: deriveSpecSkeletonOverlay,
        },
      ],
      [
        'the --from-pr case',
        {
          source: dbGenerate,
          anchor: 'exec node scripts/kit/snapshot-from-ci.mjs "$@"',
          derive: deriveDbGenerateOverlay,
        },
      ],
      [
        'the docker hint',
        { source: dbGenerate, anchor: 'docs/operations/agent-walkthrough.md', derive: deriveDbGenerateOverlay },
      ],
      [
        'the hint of the failure message',
        { source: checkSnapshot, anchor: 'pnpm db:generate --from-pr <nr>)." >&2', derive: deriveCheckSnapshotOverlay },
      ],
    ];

    test.each(derivations)('spec skeleton and shell scripts: without %s', (_name, { source, anchor, derive }) => {
      expect(source).toContain(anchor);
      expect(() => derive(source.replace(anchor, 'x'))).toThrow();
    });

    test('check-snapshot: a dump comment after the fail=0 line is refused', () => {
      const swapped = checkSnapshot
        .replace('fail=0\n', '@@\n')
        .replace('# Lessons #1079 and #1047', 'fail=0\n# Lessons #1079 and #1047');

      expect(() => deriveCheckSnapshotOverlay(swapped)).toThrow(/scripts\/check-snapshot\.sh/);
    });

    test('check-snapshot: a missing dump comment is refused', () => {
      expect(() => deriveCheckSnapshotOverlay(checkSnapshot.replace('# Lessons #1079 and #1047', '# x'))).toThrow(
        /dump comment start/,
      );
    });

    test('kooi: an anchor that occurs twice is refused too', () => {
      expect(() => deriveKooiOverlay(`${cage}\n${cage}`)).toThrow(/exactly once/);
    });
  });
});

// Spec build-skills, "What an app gets for `adopt-design`": the measuring script without the Dutch flag table.
describe('the overlay of the measuring script', () => {
  const SOURCE = 'scripts/kit/measure-design.mjs';
  const source = readFileSync(path.join(REPO, SOURCE), 'utf8');
  const temporary: string[] = [];

  afterAll(() => {
    for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
  });

  // CHANGED (shared-agents, R-TEST-02): an agent is derived from its starter file too, so the overlays go along.
  /** A repository with only the overlays and their sources, the measuring script as given. */
  function repoWith(measuring: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'starter-overlays-'));
    temporary.push(dir);
    for (const file of [...OVERLAYS.flatMap((entry) => [entry.source, entry.overlay]), SOURCE]) {
      cpSync(path.join(REPO, file), path.join(dir, file), { recursive: true });
    }
    writeFileSync(path.join(dir, SOURCE), measuring);
    return dir;
  }

  test('build-skills: the measuring-script overlay has no Dutch flag table and no spec path', () => {
    const wanted: string = `starter/${SOURCE}`;
    const derived = derivedOverlays(REPO).find(({ overlay }) => overlay === wanted);

    expect(derived, `an overlay starter/${SOURCE} is derived`).toBeDefined();
    const text = derived?.text ?? '';
    for (const cut of ['toDutchFlags', 'bilingual', 'dutchFlags', 'docs/template/']) {
      expect(source).toContain(cut);
      expect(text).not.toContain(cut);
    }
    // What stays: the script still reads its own two flags.
    expect(text).toContain("options: { [NAME_KEY]: { type: 'string' }, [OUT_KEY]: { type: 'string' }");
  });

  test.each([
    ['the import of the flag table', "from '../../rails/hooks/lib/bilingual.mjs';"],
    ['the function toDutchFlags', 'function toDutchFlags(argv) {'],
    ['its call in parseArgs', 'const translated = toDutchFlags(argv);'],
    ['the spec path', 'docs/template/specs/ontwerp-overnemen.md'],
  ])('build-skills: the derivation fails loudly without %s', (_name, anchor) => {
    expect(source).toContain(anchor);
    expect(() => derivedOverlays(repoWith(source))).not.toThrow();
    expect(() => derivedOverlays(repoWith(source.replace(anchor, 'x')))).toThrow(/scripts\/kit\/measure-design\.mjs/);
  });
});
