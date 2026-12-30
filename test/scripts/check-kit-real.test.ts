import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit and check-kit-shared: the check over the real assembly of this repository. An app has files of its own,
// so the tests return at once there (starter-release/AC-25).

const ROOT = path.join(import.meta.dirname, '../..');
const TAG = 'template-v9.9.9';

vi.setConfig({ testTimeout: 180_000 });
afterAll(fx.removeApps);

type RealApp = ReturnType<typeof fx.harness> & { app: string; starter: string; card: ReturnType<typeof fx.parseCard> };

/** The assembly as a tagged release in a bare starter behind the name of its card, and an app that is a clone of it. */
function assembled(): RealApp {
  const at = fx.harness();
  const source = path.join(at.base, 'assembly');
  assemble(source, { repo: ROOT, tag: TAG, commit: 'b'.repeat(40) });
  const card = fx.parseCard(readFileSync(path.join(source, fx.CARD), 'utf8'));
  const starter = path.join(at.base, 'remotes', `${card.starter}.git`);
  fx.git(at, at.base, ['init', '-q', '--bare', '-b', 'main', starter]);
  const into = [`--git-dir=${starter}`, `--work-tree=${source}`, '-c', 'core.bare=false'];
  fx.git(at, source, [...into, 'add', '-A', '-f', '.']);
  fx.git(at, source, [...into, 'commit', '-q', '--no-verify', '-m', `chore: release ${TAG}`]);
  fx.git(at, starter, ['tag', TAG]);
  const app = path.join(at.base, 'app');
  fx.git(at, at.base, ['clone', '-q', starter, app]);
  return { ...at, app, starter, card };
}

let made: RealApp | undefined;
// One assembly for the whole file: a case only replaces the PR ref.
beforeAll(() => {
  if (!inTemplate(ROOT)) return;
  made = assembled();
}, 180_000);

function realApp(): RealApp {
  if (made === undefined) throw new Error('the real assembly is only there in the kit');
  return made;
}

const read = (file: string): string => readFileSync(path.join(realApp().app, file), 'utf8');

/** A PR on the real app with these texts, judged. */
function judged(changes: Readonly<Record<string, string>> = {}) {
  const at = realApp();
  fx.git(at, at.app, ['checkout', '-q', '-B', 'pr', 'main']);
  for (const [file, text] of Object.entries(changes)) writeFileSync(path.join(at.app, file), text);
  fx.git(at, at.app, ['commit', '-q', '--allow-empty', '-a', '--no-verify', '-m', 'test: pr']);
  fx.git(at, at.app, ['update-ref', fx.PR, 'HEAD']);
  fx.git(at, at.app, ['checkout', '-q', 'main']);
  return fx.run(at);
}

/** The release hash as the spec gives it, from the git objects of the tag. */
function hashFromGit(at: fx.Harness, gitDir: string): string {
  const entries = fx
    .git(at, gitDir, ['ls-tree', '-r', '-z', TAG])
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [head = '', name = ''] = line.split('\t');
      const [mode, , oid = ''] = head.split(' ');
      return { mode, oid, name };
    })
    .filter(({ name }) => name !== fx.CARD);
  const output = execFileSync('git', ['--git-dir', gitDir, 'cat-file', '--batch'], {
    input: entries.map(({ oid }) => `${oid}\n`).join(''),
    maxBuffer: 1 << 28,
  });
  const values = new Map<string, string>();
  let offset = 0;
  for (const { mode, name } of entries) {
    const end = output.indexOf('\n', offset);
    const size = Number(output.subarray(offset, end).toString().split(' ')[2]);
    const bytes = output.subarray(end + 1, end + 1 + size);
    values.set(name, `sha256:${createHash('sha256').update(bytes).digest('hex')}${mode === '100755' ? '+x' : ''}`);
    offset = end + size + 2;
  }
  const text = [...values.keys()].sort().map((name) => `${name}\0${values.get(name) ?? ''}\n`);
  return `sha256:${createHash('sha256').update(text.join('')).digest('hex')}`;
}

/** The generated files of the real release without the core schema, read by hand. */
const NOT_COMPARED = fx.notCompared(
  ['db/schema.snapshot.sql', 'pnpm-lock.yaml', 'src/api/db/schema.ts', 'src/web/routeTree.gen.ts'].sort().join(', '),
);

function green(verdict: ReturnType<typeof judged>): void {
  const count = Object.keys(realApp().card.kitFiles).length;
  const { output, ...result } = verdict;
  const lines = [`check:kit: every kit file is the same as in kit release ${TAG} (${String(count)} files).`];
  lines.push(NOT_COMPARED);
  expect(result, output).toEqual({
    status: 0,
    log: lines,
    annotations: [{ command: '::notice title=check%3Akit::', lines }],
  });
}

/** The lines with the differences sorted: the spec gives no order for lines of one row. */
function inOrder(lines: readonly string[]): string[] {
  const found = lines.filter((line) => line.startsWith('- ')).sort();
  return lines.map((line) => (line.startsWith('- ') ? (found.shift() ?? line) : line));
}

function red(verdict: ReturnType<typeof judged>, findings: readonly string[]): void {
  const { output, status, log, annotations } = verdict;
  const sorted = annotations.map(({ command, lines }) => ({ command, lines: inOrder(lines) }));
  const expected = fx.redOn(TAG, [...findings].sort(), NOT_COMPARED);
  expect({ status, log: inOrder(log), annotations: sorted }, output).toEqual(expected);
}

const PACKAGE = z.looseObject({
  scripts: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});
const appPackage = () => PACKAGE.parse(JSON.parse(read('package.json')));

describe('the real assembly', () => {
  test('check-kit/AC-32: a copy of the real release is green, with the release hash from git', () => {
    if (!inTemplate(ROOT)) return;
    const at = realApp();

    expect(Object.keys(at.card.kitFiles)).toEqual(
      expect.arrayContaining([
        'scripts/kit/check-kit.mjs',
        'scripts/kit/kit-compare.mjs',
        'scripts/kit/kit-merged.mjs',
        'scripts/kit/kit-card.mjs',
        'scripts/kit/kit-release.mjs',
        '.github/workflows/kit.yml',
      ]),
    );
    expect(hashFromGit(at, at.starter)).toBe(at.card.releaseHash);
    green(judged());
  });
});

// The kit has this list only while a security fix of its own is younger than the release age.
const YOUNG = 'minimumReleaseAgeExclude:\n';
const withYoung = (text: string) =>
  (text.includes(YOUNG) ? text : `${text}${YOUNG}`).replace(YOUNG, `${YOUNG}  - own-young@1.0.0\n`);

/** The shared files of an app that did normal work in each of them. */
function normalWork(): Record<string, string> {
  const value = appPackage();
  const packages = {
    ...value,
    scripts: { ...value.scripts, 'own:job': 'node own.mjs', 'own:check': 'node own-check.mjs' },
    devDependencies: { ...value.devDependencies, '@own/thing': '^1.0.0' },
  };
  // Another name per list, so that each replace shows by itself.
  const workspace = read('pnpm-workspace.yaml')
    .replace('trustPolicyExclude:\n', 'trustPolicyExclude:\n  - own-trusted@1.0.0\n')
    .replace('allowBuilds:\n', 'allowBuilds:\n  # ours\n  esbuild: false\n');
  const advisory = [
    '[[IgnoredVulns]]',
    'id = "GHSA-dddd-eeee-ffff"',
    'ignoreUntil = 2027-01-31T00:00:00Z',
    'reason = "Only in our own build."',
  ].join('\n');
  const ruleset = read('.github/ruleset.json').replace(
    '"required_status_checks": [\n',
    '"required_status_checks": [\n          { "context": "own:check", "integration_id": 15368 },\n',
  );
  return {
    'package.json': fx.plain(packages),
    'pnpm-workspace.yaml': withYoung(workspace),
    'osv-scanner.toml': `${read('osv-scanner.toml')}\n# ours\n${advisory}\n`,
    '.github/ruleset.json': ruleset,
  };
}

describe('normal work of an app on the real assembly', () => {
  test('check-kit-shared/AC-39: an own package, scripts, list entries, advisory and required check are green', () => {
    if (!inTemplate(ROOT)) return;
    const work = normalWork();
    for (const [file, text] of Object.entries(work)) expect(text, file).not.toBe(read(file));
    expect(work['.github/ruleset.json']).toContain('"context": "own:check"');
    for (const entry of ['  - own-trusted@1.0.0', '  - own-young@1.0.0', '  esbuild: false']) {
      expect(work['pnpm-workspace.yaml']).toContain(entry);
    }

    green(judged(work));
  });
});

// Read by hand from the workflows, the ruleset and lefthook.yml of the starter.
const TIED_SCRIPTS = [
  'build',
  'check:catalogus',
  'check:layers',
  'check:migrations',
  'check:secdef',
  'check:snapshot',
  'format:check',
  'issue:leerpunt',
  'kit:update',
  'lint',
  'new:resource',
  'pr:merge',
  'schema:from-ci',
  'test:db',
  'test:unit',
  'typecheck',
  'ui:check',
];
const OTHER_SCRIPTS = [
  'dev',
  'preview',
  'start',
  'test:e2e',
  'db:generate',
  'db:seed',
  'admin:create',
  'account:recover',
  'integration:switch',
  'github:ruleset',
];

function allScriptsChanged(): string {
  const value = appPackage();
  const scripts = Object.entries(value.scripts).map(([name, command]) => [name, `${command} --own`] as const);
  return fx.plain({ ...value, scripts: Object.fromEntries(scripts) });
}

describe('every script of the real assembly, changed in one PR', () => {
  test('check-kit-shared/AC-40: the two lists below are exactly its scripts', () => {
    if (!inTemplate(ROOT)) return;

    expect(Object.keys(appPackage().scripts).sort()).toEqual([...TIED_SCRIPTS, ...OTHER_SCRIPTS].sort());
  });

  test('check-kit-shared/AC-40: exactly the tied ones are red', () => {
    if (!inTemplate(ROOT)) return;

    red(
      judged({ 'package.json': allScriptsChanged() }),
      TIED_SCRIPTS.map(
        (name) =>
          `package.json: script ${name} is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.`,
      ),
    );
  });
});

// Typed by hand from starter/package.json.
const KIT_PACKAGES = [
  '@hono/node-server',
  '@hookform/resolvers',
  '@radix-ui/react-dropdown-menu',
  '@radix-ui/react-slot',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'class-variance-authority',
  'drizzle-orm',
  'hono',
  'lucide-react',
  'nodemailer',
  'pg',
  'react',
  'react-dom',
  'react-hook-form',
  'tailwind-merge',
  'uqr',
  'zod',
  '@axe-core/playwright',
  '@eslint/js',
  '@tailwindcss/vite',
  '@tanstack/router-plugin',
  '@testing-library/dom',
  '@testing-library/react',
  '@types/node',
  '@types/pg',
  '@types/react',
  '@types/react-dom',
  '@vitejs/plugin-react',
  'dependency-cruiser',
  'eslint',
  'eslint-plugin-react-hooks',
  'jsdom',
  'lefthook',
  'prettier',
  'tailwindcss',
  'typescript',
  'typescript-eslint',
  'vite',
  'vitest',
];
const TIED_PACKAGES = ['@playwright/test', 'better-auth'];

/** The section and version of a package of the app. */
function packageOfApp(name: string) {
  const { dependencies, devDependencies } = appPackage();
  const where = dependencies[name] === undefined ? 'devDependencies' : 'dependencies';
  return { where, version: (where === 'dependencies' ? dependencies : devDependencies)[name] ?? '' } as const;
}

function allPackagesOnePatchHigher(): string {
  const value = appPackage();
  const raised = (section: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(section).map(([name, version]) => {
        const higher = version.replace(/\d+$/, (patch) => String(Number(patch) + 1));
        expect(higher, name).not.toBe(version);
        return [name, higher] as const;
      }),
    );
  const { dependencies, devDependencies } = value;
  return fx.plain({ ...value, dependencies: raised(dependencies), devDependencies: raised(devDependencies) });
}

describe('every package of the real assembly, one patch higher in one PR', () => {
  test('check-kit-shared/AC-41: the two lists below are exactly its packages', () => {
    if (!inTemplate(ROOT)) return;
    const { dependencies, devDependencies } = appPackage();

    expect(Object.keys({ ...dependencies, ...devDependencies }).sort()).toEqual(
      [...KIT_PACKAGES, ...TIED_PACKAGES].sort(),
    );
  });

  test('check-kit-shared/AC-41: exactly the tied ones are red', () => {
    if (!inTemplate(ROOT)) return;

    red(
      judged({ 'package.json': allPackagesOnePatchHigher() }),
      TIED_PACKAGES.map(
        (name) =>
          `package.json: ${name} must be ${packageOfApp(name).version}, the version in a file of the kit. A newer one comes with a kit release.`,
      ),
    );
  });
});

const COMMENT = /^\s*(\/\/|\/?\*|#)/;

/** Whether a line that is no comment holds this version, not as a part of a longer number. */
function holds(text: string, version: string): boolean {
  const whole = new RegExp(`(?<![\\d.])${version.replaceAll('.', '\\.')}(?![\\d.])`);
  return text.split('\n').some((line) => !COMMENT.test(line) && whole.test(line));
}

describe('the versions of the packages in the files of the kit', () => {
  test('check-kit-shared/AC-42: only compose.yaml and purge.test.ts hold one, each of its tied package', () => {
    if (!inTemplate(ROOT)) return;
    const { dependencies, devDependencies } = appPackage();
    const versions = new Set(
      Object.values({ ...dependencies, ...devDependencies }).map((version) => version.replace(/^~/, '')),
    );
    const files = Object.keys(realApp().card.kitFiles).filter((file) => !file.startsWith('docs/'));
    expect(files).toContain('compose.yaml');
    expect(files).toContain('src/core/api/auth/purge.test.ts');

    const held = files.flatMap((file) => {
      const text = read(file);
      return [...versions].filter((version) => holds(text, version)).map((version) => `${file}: ${version}`);
    });

    expect(held.sort()).toEqual([
      `compose.yaml: ${packageOfApp('@playwright/test').version}`,
      `src/core/api/auth/purge.test.ts: ${packageOfApp('better-auth').version}`,
    ]);
  });
});
