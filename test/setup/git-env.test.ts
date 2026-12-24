import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

// When gate:fast runs from a git hook, this proves that test/setup/git-env.ts removed the repo variables of the hook.
test('during the tests no repo variable of git is in process.env', () => {
  const names = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

  expect(names).toContain('GIT_DIR');
  expect(names.filter((name) => process.env[name] !== undefined)).toStrictEqual([]);
});

// In the runner (ADR 0044) git does not exist; the setup must not make the integration tests fail then.
test('without git on the PATH the setup succeeds', () => {
  expect(() =>
    execFileSync(process.execPath, ['test/setup/git-env.ts'], { env: { PATH: '' }, stdio: 'pipe' }),
  ).not.toThrow();
});

// Red when a test run started without pnpm lets a pnpm command in a fixture install first: with node_modules linked to the
// checkout, that install empties the checkout. A small project takes the place of the checkout, so a red run damages nothing.
test('a pnpm command in a fixture leaves the linked node_modules alone, also when vitest was not started through pnpm', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'linked-modules-'));
  const write = (file: string, content: object | string) => {
    mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
    writeFileSync(path.join(base, file), typeof content === 'string' ? content : JSON.stringify(content));
  };
  write('tool/package.json', { name: 'tool', version: '1.0.0', bin: 'tool.js' });
  write('tool/tool.js', '#!/usr/bin/env node\n');
  write('checkout/package.json', { name: 'checkout', dependencies: { tool: 'file:../tool' } });
  write('fixture/package.json', { name: 'fixture' });
  // The user's own store and cache stay out of it: the sandbox cannot write them (ADR 0085).
  const local = 'storeDir: ../store\ncacheDir: ../cache\nstateDir: ../state\n';
  write('checkout/pnpm-workspace.yaml', local);
  write('fixture/pnpm-workspace.yaml', local);
  mkdirSync(path.join(base, 'runtime'), { mode: 0o700 });
  // pnpm gives its own children its settings; without them the environment is that of a vitest started directly. The own
  // runtime directory: test/scripts/dependency-readiness.test.ts.
  const outside = Object.entries(process.env).filter(([name]) => !/^p?npm_config_/i.test(name));
  const env = { ...Object.fromEntries(outside), XDG_RUNTIME_DIR: path.join(base, 'runtime') };
  execFileSync('pnpm', ['install', '--offline'], { cwd: path.join(base, 'checkout'), env, stdio: 'pipe' });
  const bin = path.join(base, 'checkout/node_modules/.bin');
  expect(readdirSync(bin)).toStrictEqual(['tool']);
  symlinkSync(path.join(base, 'checkout/node_modules'), path.join(base, 'fixture/node_modules'));

  const command = "require('node:child_process').execFileSync('pnpm', ['exec', 'node', '-e', ''])";
  execFileSync(process.execPath, ['--import', path.resolve('test/setup/git-env.ts'), '-e', command], {
    cwd: path.join(base, 'fixture'),
    env,
    stdio: 'pipe',
  });

  expect(readdirSync(bin)).toStrictEqual(['tool']);
});
