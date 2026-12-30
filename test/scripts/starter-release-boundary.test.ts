// Spec starter-release, "Roles and who sees what": the other GitHub scripts stay bound to `origin`, and only the release
// script and the birth card (spec app-knows-its-kit) name the starter.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { ASSEMBLER_FILES } from '../../scripts/kit/starter-release.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { git, removeFixtures } from '../support/github-route-fixture.ts';
import { ghCalls, scriptEnv, scriptFixture } from '../support/github-route-stub.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

const STARTER = 'BramLambertJansen/app-starter';

/** A checkout whose origin is the starter while the anchor names the kit (here `acme/widget`). */
function inStarter(script: string, args: readonly string[]) {
  const fixture = scriptFixture();
  git(fixture.root, ['config', 'remote.origin.url', `https://github.com/${STARTER}.git`]);
  // A starter PR that can be read: the refusal comes from the origin check, not from a 404.
  fixture.routes[`GET repos/${STARTER}/pulls/7`] = {
    body: { number: 7, state: 'open', draft: false, base: { ref: 'main' }, head: { ref: 'x', sha: fixture.head } },
  };
  const result = spawnSync(process.execPath, [path.resolve('scripts/kit', script), ...args], {
    cwd: fixture.root,
    env: scriptEnv(fixture),
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { result, writes: ghCalls(fixture).filter((call) => call.method !== 'GET') };
}

describe('a checkout of the starter', () => {
  test.each([
    ['pr:create', 'pr-create.mjs', ['title.txt', 'body.txt']],
    ['pr:reply', 'pr-reply.mjs', ['7', '8', 'body.txt']],
    ['pr:merge', 'pr-merge.mjs', ['7']],
  ])('starter-release/AC-22: %s makes no write', (name, script, args) => {
    const { result, writes } = inStarter(script, args);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`${name}: origin is not the repository that .claude/gates.json on main names\n`);
    expect(writes).toStrictEqual([]);
  });
});

test('starter-release/AC-22: only the release script and the birth card under scripts/ and rails/ name the starter', () => {
  const files = ['scripts', 'rails'].flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name)),
  );
  expect(files).toContain('scripts/kit/starter-release.mjs');
  const naming = files.filter((file) => readFileSync(file, 'utf8').includes(STARTER));
  expect(naming.sort()).toStrictEqual(['scripts/kit/kit-card.mjs', 'scripts/kit/starter-release.mjs']);
});

// What decides which release an app trusts, and what is in one: a change of it is always ultra.
const TRUSTED = [
  ...ASSEMBLER_FILES,
  'scripts/kit/check-kit.mjs',
  'scripts/kit/kit-compare.mjs',
  'starter/github/workflows/kit.yml',
  'starter/github/ruleset.json',
];

test('check-kit-shared/AC-46: kit-merged.mjs is decision-pr by its own entry, owned, and ships as a kit file', () => {
  const file = 'scripts/kit/kit-merged.mjs';
  const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
  const level = pathLevel(file, gates);
  expect(level.decision).toBe('decision-pr');
  expect(level.sources.decision).toContain(file);
  const owners = readFileSync('.github/CODEOWNERS', 'utf8').split('\n');
  expect(owners.filter((line) => !line.startsWith('#')).map((line) => line.split(/\s+/)[0])).toContain(`/${file}`);
  // Only the template assembles the starter (starter-release/AC-25).
  if (!inTemplate(process.cwd())) return;
  const { copy, classes } = plan(process.cwd());
  expect(copy).toContain(file);
  expect(classes.get(file)).toBe('kit');
});

test.each(TRUSTED)(
  'check-kit/AC-37: %s has the level decision-pr by its own entry, and CODEOWNERS names it',
  (file) => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    const level = pathLevel(file, gates);
    expect(level.decision).toBe('decision-pr');
    expect(level.sources.decision).toContain(file);
    const owned = readFileSync('.github/CODEOWNERS', 'utf8')
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .map((line) => line.split(/\s+/)[0]);
    expect(owned).toContain(`/${file}`);
  },
);
