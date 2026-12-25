import { chmodSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { kitRepository, releaseHash } from '../../scripts/kit/kit-card.mjs';
import * as fx from './kit-card-fixture.ts';

// Spec app-knows-its-kit: the birth card `.kit/owned.json` and `.kit/classes.json` of an assembly.

afterEach(fx.cleanup);

const { CARD, CLASSES_FILE, TAG, COMMIT } = fx;

/** Assembles `repo` as a release into a new directory. */
function release(repo: string): string {
  const target = path.join(fx.tmp(), 'out');
  assemble(target, { repo, tag: TAG, commit: COMMIT });
  return target;
}

function releaseHashOf(target: string): unknown {
  const hash = fx.field(target, CARD, 'releaseHash');
  expect(hash).toEqual(expect.stringMatching(/^sha256:[0-9a-f]{64}$/));
  return hash;
}

describe('the card and the classes', () => {
  test('app-knows-its-kit/AC-1: the card of a release is byte for byte the text of the spec', () => {
    const target = release(fx.goldenRepo());

    expect(fx.read(target, CARD)).toBe(fx.cardOf(TAG, COMMIT));
  });

  test('app-knows-its-kit/AC-12: the classes are byte for byte the text of the spec and name every file but the card', () => {
    const target = release(fx.goldenRepo());

    expect(fx.read(target, CLASSES_FILE)).toBe(fx.CLASSES_TEXT);
    expect(Object.keys(fx.mapOf(target, CLASSES_FILE, 'classes'))).toEqual(
      fx.listFiles(target).filter((rel) => rel !== CARD),
    );
  });

  test('app-knows-its-kit/AC-2: only an executable file ends in +x, and the bit changes its value and the release hash', () => {
    const repo = fx.goldenRepo();
    // The same bytes as the executable runner: one plain, one that only group and others may execute.
    fx.put(repo, 'scripts/plain.sh', '#!/bin/sh\n');
    fx.put(repo, 'scripts/others.sh', '#!/bin/sh\n');
    chmodSync(path.join(repo, 'scripts/others.sh'), 0o655);
    fx.put(repo, '.kit/starter.json', fx.manifest(['scripts/plain.sh', 'scripts/others.sh']));
    const value = 'sha256:a8076d3d28d21e02012b20eaf7dbf75409a6277134439025f282e368e3305abf';

    const before = release(repo);
    chmodSync(path.join(repo, 'scripts/plain.sh'), 0o755);
    const after = release(repo);

    expect(fx.mapOf(before, CARD, 'kitFiles')).toMatchObject({
      'scripts/runner.sh': `${value}+x`,
      'scripts/plain.sh': value,
      'scripts/others.sh': value,
    });
    expect(fx.mapOf(after, CARD, 'kitFiles')['scripts/plain.sh']).toBe(`${value}+x`);
    expect(releaseHashOf(after)).not.toBe(releaseHashOf(before));
  });

  test('app-knows-its-kit/AC-3: the core schema is a kit file and still generated; other generated and merged files are in neither map', () => {
    const target = release(fx.goldenRepo());

    const kit = Object.keys(fx.mapOf(target, CARD, 'kitFiles'));
    const seed = Object.keys(fx.mapOf(target, CARD, 'seedFiles'));
    expect(kit).toContain('src/core/api/db/schema.ts');
    expect(fx.mapOf(target, CLASSES_FILE, 'classes')['src/core/api/db/schema.ts']).toBe('generated');
    const neither = ['src/api/db/schema.ts', 'package.json', 'osv-scanner.toml'];
    expect([...kit, ...seed].filter((rel) => neither.includes(rel))).toEqual([]);
    expect(seed).not.toContain('src/core/api/db/schema.ts');
  });

  test('app-knows-its-kit/AC-4: a seed file is in seedFiles only, and a replaced or rewritten file has the value of the target', () => {
    const target = release(fx.goldenRepo());

    const kit = fx.mapOf(target, CARD, 'kitFiles');
    expect(fx.mapOf(target, CARD, 'seedFiles')['src/shared/roles.ts']).toBe(
      'sha256:0f8ffbd6cd643eb1b595ee683fc34eef9d208436d1ecbf35585077d17151e2d7',
    );
    expect(Object.keys(kit)).not.toContain('src/shared/roles.ts');
    // The overlay `starter/CLAUDE.md`, not the manifest file.
    expect(kit['CLAUDE.md']).toBe('sha256:734af5cd8482a0a8ac11fe98bd85a548a0bc92b0cc70854b3d8cc6eaeed8b32e');
    // The suppressions without the entry of a file that does not travel.
    expect(kit['eslint-suppressions.json']).toBe(
      'sha256:ae19ec520ccc580d909dcd4f8b7c486d504aac4cf883e7108ec235727ea8d786',
    );
  });
});

/** The release hashes before and after `change` in the same repository. */
function hashesAround(change: (repo: string) => void): [unknown, unknown] {
  const repo = fx.goldenRepo();
  const before = releaseHashOf(release(repo));
  change(repo);
  return [before, releaseHashOf(release(repo))];
}

describe('the release hash', () => {
  test.each([
    ['kit', 'AGENTS.md', 'agentz\n'],
    ['seed', 'alpha.txt', 'alphb\n'],
    ['merged', 'package.json', '{}\t'],
    ['generated', 'src/api/db/schema.ts', 'app schemb\n'],
  ])('app-knows-its-kit/AC-5: one changed byte in a %s file changes the release hash', (_cls, rel, text) => {
    const [before, after] = hashesAround((repo) => {
      fx.put(repo, rel, text);
    });

    expect(after).not.toBe(before);
  });

  test('app-knows-its-kit/AC-5: a renamed file changes the release hash', () => {
    const [before, after] = hashesAround((repo) => {
      renameSync(path.join(repo, 'Zeta.txt'), path.join(repo, 'Yeta.txt'));
      fx.put(repo, '.kit/starter.json', fx.manifest(['Yeta.txt'], ['Zeta.txt']));
    });

    expect(after).not.toBe(before);
  });

  test('app-knows-its-kit/AC-5: an added file changes the release hash', () => {
    const [before, after] = hashesAround((repo) => {
      fx.put(repo, 'added.txt', 'added\n');
      fx.put(repo, '.kit/starter.json', fx.manifest(['added.txt']));
    });

    expect(after).not.toBe(before);
  });

  test('app-knows-its-kit/AC-5: a renamed or added file counts by itself, not only through the classes', () => {
    const one = releaseHash(new Map([['a.txt', 'sha256:x']]));

    expect(releaseHash(new Map([['b.txt', 'sha256:x']]))).not.toBe(one);
    expect(
      releaseHash(
        new Map([
          ['a.txt', 'sha256:x'],
          ['b.txt', 'sha256:x'],
        ]),
      ),
    ).not.toBe(one);
  });

  test('app-knows-its-kit/AC-5: a trial and a release of the same source have the same release hash', () => {
    const repo = fx.goldenRepo();
    const trial = path.join(fx.tmp(), 'out');

    assemble(trial, { repo, trial: true });
    const released = release(repo);

    expect(releaseHashOf(trial)).toBe(releaseHashOf(released));
  });

  test('app-knows-its-kit/AC-6: files made in another order at another time give byte-equal assemblies', () => {
    const first = release(fx.goldenRepo());
    const second = release(fx.goldenRepo({ reversed: true }));

    const files = fx.listFiles(first);
    expect(files).toEqual(expect.arrayContaining([CARD, CLASSES_FILE]));
    expect(fx.listFiles(second)).toEqual(files);
    for (const rel of files) {
      expect(readFileSync(path.join(second, rel)).equals(readFileSync(path.join(first, rel))), rel).toBe(true);
    }
  });
});

describe('a trial', () => {
  test('app-knows-its-kit/AC-9: a trial by function has no tag and no commit', () => {
    const target = path.join(fx.tmp(), 'out');

    assemble(target, { repo: fx.goldenRepo(), trial: true });

    expect(fx.read(target, CARD)).toBe(fx.cardOf(null, null));
  });

  test('app-knows-its-kit/AC-9: a trial by command line has no tag and no commit', () => {
    const target = path.join(fx.tmp(), 'out');

    const result = fx.commandLine(fx.commandRepo(), [target, '--trial']);

    expect(result.status, result.stderr).toBe(0);
    expect(fx.read(target, CARD)).toBe(fx.cardOf(null, null));
  });

  test('app-knows-its-kit/AC-9: a trial with a commit by function names that commit and no tag', () => {
    const target = path.join(fx.tmp(), 'out');

    assemble(target, { repo: fx.goldenRepo(), trial: true, commit: COMMIT });

    expect(fx.read(target, CARD)).toBe(fx.cardOf(null, COMMIT));
  });

  test('app-knows-its-kit/AC-9: a trial with a commit by command line names that commit and no tag', () => {
    const target = path.join(fx.tmp(), 'out');

    const result = fx.commandLine(fx.commandRepo(), [target, '--trial', '--commit', COMMIT]);

    expect(result.status, result.stderr).toBe(0);
    expect(fx.read(target, CARD)).toBe(fx.cardOf(null, COMMIT));
  });
});

test('app-knows-its-kit/AC-18: the kit that the card names is the template repository of the gates', () => {
  const gates: unknown = JSON.parse(readFileSync(path.join(fx.ROOT, '.claude/gates.json'), 'utf8'));

  expect(gates).toHaveProperty('template.repository', kitRepository());
});

test('app-knows-its-kit/AC-22: with --force a file of the target stays and is in neither file, and the older card is replaced', () => {
  const target = fx.tmp();
  fx.put(target, 'own.txt', 'own\n');
  fx.put(target, CARD, '{ "tag": "template-v0.0.1" }\n');

  assemble(target, { repo: fx.goldenRepo(), trial: true, force: true });

  expect(fx.read(target, 'own.txt')).toBe('own\n');
  // Both texts in full, so `own.txt` is in neither.
  expect(fx.read(target, CARD)).toBe(fx.cardOf(null, null));
  expect(fx.read(target, CLASSES_FILE)).toBe(fx.CLASSES_TEXT);
});
