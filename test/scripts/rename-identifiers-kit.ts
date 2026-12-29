// Shared helpers of the tests for `scripts/kit/rename-identifiers.mjs` (docs/template/specs/english-conversion-identifiers.md,
// part A); no test itself. A temporary project has the two TypeScript projects of this repository in small: `tsconfig.json`
// with references to a web and a node project that both hold `src/shared`.
//
// The command: `node scripts/kit/rename-identifiers.mjs <list.json> [--dry-run]`, run with the project as working
// directory. The list is a JSON array of `{ in, old, new }` and `{ value, new }`. The list file lies outside the project.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';
import { makeRepo, ROOT, type CliResult } from './invariance-kit.ts';

export const TOOL = path.join(ROOT, 'scripts/kit/rename-identifiers.mjs');
const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');

export type Entry = { in: string; old: string; new: string } | { value: string; new: string };

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const COMPILER = {
  target: 'ES2024',
  lib: ['ES2024'],
  module: 'ESNext',
  moduleResolution: 'bundler',
  types: [],
  jsx: 'react-jsx',
  strict: true,
  allowImportingTsExtensions: true,
  verbatimModuleSyntax: true,
  noEmit: true,
  allowJs: true,
  checkJs: true,
};

const config = (include: string[]): string =>
  json({ compilerOptions: COMPILER, include, exclude: ['test/rails/fixtures'] });

/** The configuration files of the temporary project. */
function setup(): Record<string, string> {
  return {
    'package.json': json({ type: 'module' }),
    '.prettierrc.json': readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8'),
    '.prettierignore': 'docs/\n*.md\n.claude/\n',
    'tsconfig.json': json({
      files: [],
      references: [{ path: './tsconfig.web.json' }, { path: './tsconfig.node.json' }],
    }),
    'tsconfig.web.json': config(['src/web', 'src/shared']),
    'tsconfig.node.json': config(['src/api', 'src/shared', 'scripts', 'test', '.claude/hooks', 'e2e', 'rails']),
  };
}

/** A committed git repository with the configuration and `files`; `cleanUp` of invariance-kit removes it. */
export function makeProject(files: Record<string, string>): string {
  return makeRepo({ ...setup(), ...files }, []);
}

export function runTool(dir: string, list: readonly Entry[], ...flags: string[]): CliResult {
  expect(existsSync(TOOL), 'scripts/kit/rename-identifiers.mjs does not exist yet').toBe(true);
  const outside = mkdtempSync(path.join(tmpdir(), 'rename-list-'));
  const listFile = path.join(outside, 'list.json');
  writeFileSync(listFile, json(list));
  const result = spawnSync(process.execPath, [TOOL, listFile, ...flags], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  rmSync(outside, { recursive: true, force: true });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

/** The typecheck of both projects. */
export function typecheck(dir: string): CliResult {
  let output = '';
  let status = 0;
  for (const project of ['tsconfig.web.json', 'tsconfig.node.json']) {
    const result = spawnSync(process.execPath, [TSC, '-p', project], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
    output += `${result.stdout}${result.stderr}`;
    status ||= result.status ?? 1;
  }
  return { status, output };
}

export const read = (dir: string, file: string): string => readFileSync(path.join(dir, file), 'utf8');

/** `git status --porcelain`: empty when the tool wrote nothing. */
export function changed(dir: string): string[] {
  const result = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\n').filter(Boolean);
}

export const outputLines = (result: CliResult): string[] => result.output.split('\n');
