import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { declaresGrowth } from '../../scripts/kit/budget.mjs';

// renovate.json follows the toolchain policy (R-PROV-04, ADR 0111): non-majors in three groups, no major in a shared
// group (a pnpm or dbmate major has its own group for its two sources),
// lefthook 2.2.2 skipped (trustPolicy) and no hidden major of the toolchain.
const raw: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../renovate.json'), 'utf8'));

interface Regel {
  groupName?: unknown;
  matchUpdateTypes?: unknown;
  matchPackageNames?: unknown;
  matchDepNames?: unknown;
  allowedVersions?: unknown;
  matchManagers?: unknown;
  matchDepTypes?: unknown;
  prBodyNotes?: unknown;
}

function regels(): Regel[] {
  if (typeof raw !== 'object' || raw === null || !('packageRules' in raw) || !Array.isArray(raw.packageRules))
    throw new Error('renovate.json mist packageRules');
  return raw.packageRules.filter((r): r is Regel => typeof r === 'object' && r !== null);
}

function lijst(waarde: unknown): string[] {
  return Array.isArray(waarde) ? waarde.filter((w): w is string => typeof w === 'string') : [];
}

test.each(['runtime', 'dev-tools', 'ci-images'])('group %s exists and bundles only non-majors', (groep) => {
  const inGroep = regels().filter((r) => r.groupName === groep);
  expect(inGroep.length).toBeGreaterThan(0);
  for (const r of inGroep) {
    const types = lijst(r.matchUpdateTypes);
    expect(types.length).toBeGreaterThan(0);
    expect(types).not.toContain('major');
  }
});

test('lefthook 2.2.2 is skipped, another version is not', () => {
  const regel = regels().find((r) => lijst(r.matchPackageNames).includes('lefthook'));
  const waarde = typeof regel?.allowedVersions === 'string' ? regel.allowedVersions : '';
  // Renovate notation "!/<regex>/": the versions the regex hits are excluded.
  const delen = /^!\/(.+)\/$/.exec(waarde);
  expect(delen, waarde).not.toBeNull();
  const uitgesloten = new RegExp(delen?.[1] ?? '$^');
  expect(uitgesloten.test('2.2.2')).toBe(true);
  expect(uitgesloten.test('2.2.1')).toBe(false);
  expect(uitgesloten.test('2.2.3')).toBe(false);
  expect(uitgesloten.test('2.2.20')).toBe(false);
});

// The Node from mise.toml and the Node image belong in one PR: test/scripts/dockerfile.test.ts requires them to be
// equal.
test('the Node from mise.toml and the Node image land in the same group', () => {
  const laatsteGroep = regels()
    .filter((r) => lijst(r.matchPackageNames).includes('node') && typeof r.groupName === 'string')
    .at(-1);
  expect(laatsteGroep?.groupName).toBe('node');
  const naNode = regels().slice(regels().findIndex((r) => r === laatsteGroep) + 1);
  // No later rule with a group that matches on managers or depTypes, because that would split node up again.
  const latereBrede = naNode.filter((r) => typeof r.groupName === 'string' && lijst(r.matchPackageNames).length === 0);
  expect(latereBrede).toStrictEqual([]);
});

// The Dockerfile installs pnpm with a fixed version; test/scripts/dockerfile.test.ts requires it to equal
// packageManager. Without a custom manager Renovate does not see that line and every pnpm update turns red (PR #1043).
test('a custom manager finds the pnpm version in the Dockerfile and puts it in the group dev-tools', () => {
  const managers =
    typeof raw === 'object' && raw !== null && 'customManagers' in raw && Array.isArray(raw.customManagers)
      ? raw.customManagers.filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
      : [];
  const pnpm = managers.find((m) => m.depNameTemplate === 'pnpm');
  expect(pnpm?.datasourceTemplate).toBe('npm');
  const [patroon] = lijst(pnpm?.matchStrings);
  const dockerfile = readFileSync(path.join(import.meta.dirname, '../../Dockerfile'), 'utf8');
  const packageJson = readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8');
  const packageManager = /"packageManager":\s*"pnpm@([^"]+)"/.exec(packageJson)?.[1];
  expect(new RegExp(patroon ?? '$^').exec(dockerfile)?.groups?.currentValue).toBe(packageManager);
  expect(lijst(pnpm?.managerFilePatterns)).toContain('/(^|/)Dockerfile$/');
  // The last rule with a group that matches on the custom manager and a minor of pnpm wins (later rules override).
  const groep = regels()
    .filter(
      (r) =>
        typeof r.groupName === 'string' &&
        lijst(r.matchUpdateTypes).includes('minor') &&
        (r.matchManagers === undefined || lijst(r.matchManagers).includes('custom.regex')) &&
        (r.matchPackageNames === undefined || lijst(r.matchPackageNames).includes('pnpm')) &&
        r.matchDepTypes === undefined,
    )
    .at(-1);
  expect(groep?.groupName).toBe('dev-tools');
});

test('no major of the toolchain is hidden with allowedVersions', () => {
  for (const pakket of ['node', 'pnpm', 'typescript']) {
    const verbergend = regels().filter(
      (r) => lijst(r.matchPackageNames).includes(pakket) && typeof r.allowedVersions === 'string',
    );
    expect(verbergend, pakket).toStrictEqual([]);
  }
});

// Migrations run with the dbmate of mise.toml on the machine and with the image in the runner: one version, one PR.
test('the dbmate image in compose.yaml is pinned by digest and has the version of mise.toml', () => {
  const root = path.join(import.meta.dirname, '../..');
  const tool = /^dbmate = "([^"]+)"/m.exec(readFileSync(path.join(root, 'mise.toml'), 'utf8'))?.[1];
  const compose = readFileSync(path.join(root, 'compose.yaml'), 'utf8');
  const images = [...compose.matchAll(/image: ghcr\.io\/amacneil\/dbmate:(\S+)/g)].map((m) => m[1]);
  expect(tool).toMatch(/^\d+\.\d+\.\d+$/);
  expect(images).toHaveLength(1);
  expect(images[0]).toMatch(/^[\d.]+@sha256:[0-9a-f]{64}$/);
  expect(images[0]?.split('@')[0]).toBe(tool);
});

test('the dbmate from mise.toml and the dbmate image land in the same group', () => {
  // For each source the last rule with a group that matches the update wins (later rules override). A rule without
  // matchUpdateTypes matches every update.
  const group = (name: string, manager: string, type: string) =>
    regels()
      .filter(
        (r) =>
          typeof r.groupName === 'string' &&
          (r.matchUpdateTypes === undefined || lijst(r.matchUpdateTypes).includes(type)) &&
          (r.matchManagers === undefined || lijst(r.matchManagers).includes(manager)) &&
          (r.matchDepNames === undefined || lijst(r.matchDepNames).includes(name)) &&
          (r.matchPackageNames === undefined || lijst(r.matchPackageNames).some((p) => p.includes('dbmate'))) &&
          r.matchDepTypes === undefined,
      )
      .at(-1)?.groupName;
  for (const type of ['major', 'minor', 'patch', 'digest']) {
    expect(group('dbmate', 'mise', type), type).toBe('dbmate');
    expect(group('ghcr.io/amacneil/dbmate', 'docker-compose', type), type).toBe('dbmate');
  }
});

test('minimum-route/AC-16: the Playwright image is pinned by digest and has the version of @playwright/test', () => {
  const root = path.join(import.meta.dirname, '../..');
  const version = /"@playwright\/test":\s*"([^"]+)"/.exec(readFileSync(path.join(root, 'package.json'), 'utf8'))?.[1];
  const compose = readFileSync(path.join(root, 'compose.yaml'), 'utf8');
  const images = [...compose.matchAll(/image: mcr\.microsoft\.com\/playwright:(\S+)/g)].map((m) => m[1]);
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(images).toHaveLength(1);
  expect(images[0]).toMatch(/^v\d+\.\d+\.\d+-[a-z]+@sha256:[0-9a-f]{64}$/);
  expect(images[0]?.split('-')[0]).toBe(`v${version ?? ''}`);
});

test('minimum-route/AC-17: one rule puts a Factory-growth line in the body of non-major Actions and npm updates', () => {
  const note =
    'Factory-growth: only longer version numbers and digests; a commit by hand that adds more changes this line';
  const found = regels().filter((r) => lijst(r.prBodyNotes).some((n) => n.includes('Factory-growth:')));
  expect(found).toHaveLength(1);
  const [rule] = found;

  expect(
    Object.keys(rule ?? {})
      .filter((key) => key.startsWith('match'))
      .sort(),
  ).toStrictEqual(['matchManagers', 'matchUpdateTypes']);
  expect(lijst(rule?.matchManagers).sort()).toStrictEqual(['github-actions', 'npm']);
  expect(lijst(rule?.matchUpdateTypes).sort()).toStrictEqual(['digest', 'minor', 'patch', 'pin']);
  expect(rule?.prBodyNotes).toStrictEqual([note]);
  expect(declaresGrowth(note)).toBe(true);
  expect(declaresGrowth(`This PR contains the following updates:\n\n${note}\n\n---\n\nRelease Notes\n`)).toBe(true);
});
