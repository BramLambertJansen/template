import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { STARTER, cardText, kitRepository } from '../../scripts/kit/kit-card.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { derivedOverlays } from '../../scripts/kit/starter-overlays.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Renovate in an app (spec check-kit-shared, "Renovate in the app"): what starter/renovate.json makes Renovate do. The
// manager and the rules are applied here as Renovate does: every matchString over the whole file, the rules in order.
const REPO = path.join(import.meta.dirname, '../..');

const list = z.array(z.string()).optional();
const rule = z.looseObject({
  matchManagers: list,
  matchDepTypes: list,
  matchUpdateTypes: list,
  matchPackageNames: list,
  matchDepNames: list,
  matchFileNames: list,
  addLabels: list,
  prBodyNotes: list,
});
const manager = z.looseObject({
  managerFilePatterns: z.array(z.string()),
  matchStrings: z.array(z.string()),
  depNameTemplate: z.string(),
  datasourceTemplate: z.string(),
  versioningTemplate: z.string().optional(),
});
const config = z
  .looseObject({ customManagers: z.array(manager), packageRules: z.array(rule) })
  .parse(JSON.parse(readFileSync(path.join(REPO, 'starter/renovate.json'), 'utf8')));

const kitManagers = config.customManagers.filter((m) => m.depNameTemplate === 'kit release');
const [kitManager] = kitManagers;

interface Dep {
  manager: string;
  fileName: string;
  depName: string;
  packageName?: string;
  depType?: string;
  updateType?: string;
}

/** The configuration of one dependency: the top level, then every rule whose conditions all hold, in order. */
function effective(dep: Dep): Record<string, unknown> {
  const top = Object.entries(config).filter(([key]) => key !== 'packageRules' && key !== 'customManagers');
  const result: Record<string, unknown> = Object.fromEntries(top);
  const given: Record<string, string | undefined> = {
    matchManagers: dep.manager,
    matchDepTypes: dep.depType,
    matchUpdateTypes: dep.updateType,
    matchPackageNames: dep.packageName ?? dep.depName,
    matchDepNames: dep.depName,
    matchFileNames: dep.fileName,
  };
  for (const entry of config.packageRules) {
    const { addLabels = [], prBodyNotes = [], ...options } = entry;
    const conditions = Object.entries(options).filter(([key]) => key.startsWith('match'));
    const holds = conditions.every(([key, wanted]) => {
      if (!(key in given)) throw new Error(`this test does not know the condition ${key}`);
      const names = z.array(z.string()).parse(wanted);
      // Only literal names are compared here; a glob, regex or negation would need the matcher of Renovate.
      if (names.some((name) => /[*?{!]|^\//.test(name))) throw new Error(`${key} holds a pattern: ${names.join()}`);
      const value = given[key];
      return value !== undefined && names.includes(value);
    });
    if (!holds) continue;
    Object.assign(result, Object.fromEntries(Object.entries(options).filter(([key]) => !key.startsWith('match'))));
    // These two add up over the rules; every other option of a later rule replaces the earlier one.
    result.addLabels = [...z.array(z.string()).parse(result.addLabels ?? []), ...addLabels];
    result.prBodyNotes = [...z.array(z.string()).parse(result.prBodyNotes ?? []), ...prBodyNotes];
  }
  return result;
}

/** A pattern of Renovate in the form `/…/`. */
function slashed(pattern: string): RegExp {
  const body = /^\/(.*)\/$/.exec(pattern)?.[1];
  if (body === undefined) throw new Error(`not a /regex/: ${pattern}`);
  return new RegExp(body);
}

/** What the manager of the kit release takes from a text. */
function found(text: string): Record<string, string>[] {
  return (kitManager?.matchStrings ?? []).flatMap((source) =>
    [...text.matchAll(new RegExp(source, 'g'))].map((match) => ({ ...match.groups })),
  );
}

const cardOf = (tag: string | null): string =>
  cardText({ starter: STARTER, kit: kitRepository(), tag, commit: 'a'.repeat(40) }, new Map(), new Map());

const OTHER_TAGS = [
  'v1.2.3',
  '1.2.3',
  'template-v1.2',
  'template-v1.2.3-rc.1',
  'template-v1x2.3',
  'template-v1.2x3',
  'my-template-v1.2.3',
];

test('starter renovate: the manager reads the starter and the tag from the card that the kit writes', () => {
  expect(kitManagers).toHaveLength(1);
  expect(found(cardOf('template-v10.20.30'))).toStrictEqual([
    { packageName: 'BramLambertJansen/app-starter', currentValue: 'template-v10.20.30' },
  ]);
  expect(kitManager).toMatchObject({ customType: 'regex', datasourceTemplate: 'github-tags' });
  // The repository is read from the key "starter", not from whatever stands before the kit.
  expect(found(cardOf('template-v1.2.3').replace('"starter":', '"other":'))).toStrictEqual([]);
  // A tag may not be cut down to its version: the card holds the whole tag.
  expect(kitManager).not.toHaveProperty('extractVersionTemplate');
  const reads = (file: string) => (kitManager?.managerFilePatterns ?? []).some((p) => slashed(p).test(file));
  expect(reads('.kit/owned.json')).toBe(true);
  for (const file of ['sub/.kit/owned.json', '.kit/owned.json.bak', 'xkit/owned.json', '.kit/ownedXjson'])
    expect(reads(file), file).toBe(false);
});

test('starter renovate: a trial card gives no version, and a tag of another form is no kit release', () => {
  expect(found(cardOf('template-v1.2.3'))).toHaveLength(1);
  expect(found(cardOf(null))).toStrictEqual([]);
  for (const tag of OTHER_TAGS) expect(found(cardOf(tag)), tag).toStrictEqual([]);
});

/** The numbers Renovate reads from a tag with the `regex:` versioning, or null when the tag is no version to it. */
function version(tag: string): number[] | null {
  const template = /^regex:(.*)$/.exec(kitManager?.versioningTemplate ?? '')?.[1];
  const groups = template === undefined ? undefined : new RegExp(template).exec(tag)?.groups;
  if (groups === undefined) return null;
  return [groups.major, groups.minor, groups.patch].map(Number);
}

/** Major first, then minor, then patch, each as a number. */
function newer(a: string, b: string): boolean {
  const [left, right] = [version(a), version(b)];
  if (left === null || right === null) return false;
  const first = left.findIndex((part, index) => part !== right[index]);
  return first !== -1 && (left[first] ?? 0) > (right[first] ?? 0);
}

test('starter renovate: 0.10.0 is newer than 0.9.0', () => {
  expect(version('template-v10.20.30')).toStrictEqual([10, 20, 30]);
  expect(newer('template-v0.10.0', 'template-v0.9.0')).toBe(true);
  expect(newer('template-v0.10.0', 'template-v0.9.9')).toBe(true);
  expect(newer('template-v0.9.10', 'template-v0.9.9')).toBe(true);
  expect(newer('template-v1.0.0', 'template-v0.10.5')).toBe(true);
  // A stray tag in the starter is no release.
  for (const tag of [...OTHER_TAGS, 'template-v1.2.3x']) expect(version(tag), tag).toBeNull();
});

const KIT_RELEASE: Dep = {
  manager: 'custom.regex',
  fileName: '.kit/owned.json',
  depName: 'kit release',
  packageName: 'BramLambertJansen/app-starter',
};
const NOTE =
  '> [!IMPORTANT]\n> This PR only reports a newer kit release. Do not land it: `check:kit` stays red on it, because an update is only right as a whole. Do the update with `pnpm kit:update {{{newValue}}} --apply` on a new branch from `main`. It closes itself once the update is on `main`. Closing it by hand hides this release.';

const OWN_PR = {
  groupName: null,
  schedule: ['at any time'],
  minimumReleaseAge: null,
  separateMajorMinor: false,
  // GitHub marks a 0.x release as a pre-release when the owner publishes it; Renovate would skip that one in silence.
  ignoreUnstable: false,
  commitMessageTopic: 'the kit release',
  commitMessageExtra: 'to {{{newValue}}}',
  prBodyNotes: [NOTE],
};

test('starter renovate: the kit release gets a PR of its own, at any time and without a waiting time, that says not to land it', () => {
  for (const updateType of ['minor', 'patch']) {
    const result = effective({ ...KIT_RELEASE, updateType });
    expect(result, updateType).toMatchObject(OWN_PR);
    expect(result.enabled, updateType).not.toBe(false);
  }
});

test('kit-update-apply/AC-34: the note of the kit release names the command with the new tag', () => {
  expect(effective({ ...KIT_RELEASE, updateType: 'minor' }).prBodyNotes).toStrictEqual([NOTE]);
});

test('kit-update-apply/AC-34: starter/renovate.json equals its derivation, which has the command', () => {
  if (!inTemplate(REPO)) return;
  const derived = derivedOverlays(REPO).find(({ overlay }) => overlay === 'starter/renovate.json')?.text ?? '';

  expect(derived).toContain('`pnpm kit:update {{{newValue}}} --apply`');
  expect(readFileSync(path.join(REPO, 'starter/renovate.json'), 'utf8')).toBe(derived);
});

test('starter renovate: a new major of the kit also gets that PR', () => {
  // Renovate asks this before it knows the type of an update: one PR to the newest release, not one per major.
  expect(effective(KIT_RELEASE).separateMajorMinor).toBe(false);
  const result = effective({ ...KIT_RELEASE, updateType: 'major' });
  expect(result).toMatchObject(OWN_PR);
  expect(result.enabled).not.toBe(false);
});

// The managers that read a file of this shape; a file for a manager that is not here passes unseen. `custom.regex` on a Dockerfile is the pnpm manager of this configuration.
const SHAPES: [RegExp, string[]][] = [
  [/(^|[/.])([Dd]ocker|[Cc]ontainer)file$|(^|\/)([Dd]ocker|[Cc]ontainer)file[^/]*$/, ['dockerfile', 'custom.regex']],
  [/(^|\/)(docker-)?compose[^/]*\.ya?ml$/, ['docker-compose']],
  [/(^|\/)\.?mise(\.[\w-]+)*\.toml$|(^|\/)\.?mise\/(config(\.[\w-]+)*\.toml|conf\.d\/[^/]*\.toml)$/, ['mise']],
  [/(^|\/)\.tool-versions$/, ['asdf']],
  [/(^|\/)\.(nvmrc|node-version)$/, ['nvm', 'nodenv']],
  [/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)action\.ya?ml$/, ['github-actions']],
  [/(^|\/)package\.json$|(^|\/)pnpm-workspace\.yaml$/, ['npm']],
];
// ignorePaths of `config:recommended`, which this configuration extends.
const IGNORED = /(^|\/)(node_modules|bower_components|vendor|examples|__tests__|tests?|__fixtures__)\//;

const managersOf = (file: string): string[] =>
  IGNORED.test(file) ? [] : SHAPES.flatMap(([shape, managers]) => (shape.test(file) ? managers : []));

/** The combinations of manager and update of a file in which Renovate would still propose an update. */
function proposed(file: string): string[] {
  return managersOf(file).flatMap((name) =>
    ['minor', 'digest', 'major'].flatMap((updateType) => {
      const dep = { manager: name, fileName: file, depName: 'some-package', updateType };
      return effective(dep).enabled === false ? [] : [`${file}: ${name} ${updateType}`];
    }),
  );
}

describe('the files of the assembled app', () => {
  const classified = () => [...plan(REPO).classes];
  const readable = (wanted: string[]) =>
    classified()
      .filter(([file, cls]) => wanted.includes(cls) && managersOf(file).length > 0)
      .map(([file]) => file);

  test('starter renovate: every kit file in which Renovate finds a version is skipped', () => {
    if (!inTemplate(REPO)) return; // An app has files without a class (starter-release/AC-25).
    const kit = readable(['kit']).sort();

    // Counted by hand. A new one in the kit: add it here and to the rule in scripts/kit/starter-overlays.mjs.
    expect(kit).toStrictEqual([
      '.github/workflows/ci.yml',
      '.github/workflows/kit.yml',
      '.github/workflows/osv.yml',
      'Dockerfile',
      'compose.yaml',
      'db/docker/Dockerfile',
      'mise.toml',
    ]);
    expect(kit.flatMap(proposed)).toStrictEqual([]);
  });

  test('starter renovate: no file of the app and not the birth card is skipped', () => {
    if (!inTemplate(REPO)) return;
    const app = readable(['seed', 'merged']);
    const own = [
      'deploy/host/Dockerfile',
      'deploy/host/compose.yaml',
      '.github/workflows/deploy.yml',
      'worker/Dockerfile',
      'docker-compose.yml',
      'tools/mise.toml',
    ];
    expect(app).toEqual(expect.arrayContaining(['.github/workflows/codeql.yml', 'package.json']));
    expect(app).toContain('pnpm-workspace.yaml');

    for (const file of [...app, ...own]) {
      expect(managersOf(file).length, file).toBeGreaterThan(0);
      expect(proposed(file), file).toHaveLength(managersOf(file).length * 3);
    }
    for (const updateType of ['minor', 'major'])
      expect(effective({ ...KIT_RELEASE, updateType }).enabled, updateType).not.toBe(false);
  });
});

test('starter renovate: the test of the two tied versions ships with the starter', () => {
  if (!inTemplate(REPO)) return;
  expect(plan(REPO).classes.get('test/scripts/tied-versions.test.ts')).toBe('kit');
});
