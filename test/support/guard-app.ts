// The files of the app repository for part A of spec starter-guard-commands, and the texts of rule #35.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Files } from './guard-entry.ts';

export const askText = (sub: string, files: string) =>
  `git ${sub} starts the git hooks, and what they start is not that of origin/main: ${files}. Confirm (#35)`;
export const noCompareText = (sub: string) =>
  `git ${sub} starts the git hooks, and what they start cannot be compared with origin/main: run git fetch origin main, or confirm (#35)`;
export const lineText = (sub: string) =>
  `git ${sub} goes in a call of its own here: the guard compares what the git hooks start before the line runs (#35)`;

/** The names in a question of #35, sorted; none when the reason holds no such question. */
export function namedIn(reason: string): string[] {
  const found = /is not that of origin\/main: (.*?)\. Confirm \(#35\)/.exec(reason)?.[1];
  return found === undefined ? [] : found.split(', ').sort();
}

export const sorted = (names: readonly string[]) => [...names].sort();

export interface Manifest {
  readonly name: string;
  readonly version?: string;
  readonly prettier?: unknown;
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
}

export const manifest = (value: Manifest) => `${JSON.stringify(value, null, 2)}\n`;

export const SCRIPTS = { lint: 'eslint .', typecheck: 'tsc -b', 'test:unit': 'vitest run', dev: 'vite' };

export const APP_MANIFEST: Manifest = {
  name: 'app',
  version: '1.0.0',
  prettier: { semi: true },
  scripts: SCRIPTS,
  dependencies: { zod: '4.0.0' },
};

const LEFTHOOK = readFileSync(path.resolve('starter/lefthook.yml'), 'utf8');

/** An app with files of the list in fixed places and in folders, and files that are not on the list. */
export const APP: Files = {
  '.gitignore': 'node_modules/\n.worktrees/\n',
  'README.md': '# app\n',
  'lefthook.yml': LEFTHOOK,
  'package.json': manifest(APP_MANIFEST),
  'mise.toml': '[tools]\nnode = "26"\n',
  'mise/config.toml': '[tools]\n',
  'pnpm-workspace.yaml': 'packages: []\n',
  '.npmrc': 'engine-strict=true\n',
  'scripts/kit/commit-msg.mjs': '// commit message\n',
  'scripts/kit/main-achterstand.mjs': '// behind main\n',
  'scripts/kit/betterleaks.toml': '# secrets\n',
  'rails/eslint/klassen-kit.mjs': 'export default {};\n',
  'eslint.config.js': 'export default [];\n',
  'src/eslint.config.js': 'export default [{}];\n',
  '.prettierrc': '{}\n',
  'package.yaml': 'name: app\n',
  'src/a.ts': 'export const a = 1;\n',
  'src/package.json': manifest({ name: 'src', prettier: { semi: false } }),
  'e2e/package.json': manifest({ name: 'e2e' }),
  'e2e/a.spec.ts': '// e2e\n',
  'test/a.test.ts': '// test\n',
  'db/a.sql': '-- db\n',
  'docs/a.md': '# docs\n',
  'msg.txt': 'chore: x\n',
};

/** A repository in which no file of the list exists. */
export const BARE: Files = {
  '.gitignore': 'node_modules/\n',
  'README.md': '# app\n',
  'package.json': manifest({ name: 'app' }),
};

export interface Asked {
  readonly sub: 'commit' | 'push';
  readonly command: string;
  readonly role?: string;
}

/** "Ask, when a file differs". */
export const ASKED: readonly Asked[] = [
  { sub: 'commit', command: 'git commit -m x' },
  { sub: 'commit', command: 'git commit -F msg.txt' },
  { sub: 'commit', command: 'git commit --amend --no-edit' },
  { sub: 'commit', command: 'git commit --dry-run' },
  { sub: 'push', command: 'git push origin HEAD' },
  { sub: 'push', command: 'git push' },
  { sub: 'push', command: 'git push -u origin feat/x' },
  { sub: 'push', command: 'git push --dry-run origin HEAD' },
  { sub: 'commit', command: 'git -C src commit -m x' },
  { sub: 'commit', command: 'cd src && git commit -m x' },
  { sub: 'commit', command: 'git --no-pager commit -m x' },
  { sub: 'commit', command: 'git add -A && git commit -m x' },
  { sub: 'commit', command: 'timeout 60 git commit -m x' },
  { sub: 'push', command: 'nice git push origin HEAD' },
  { sub: 'commit', command: 'pnpm exec git commit -m x' },
  { sub: 'push', command: 'mise exec node@22 -- git push origin HEAD' },
  { sub: 'commit', command: 'git commit -m "test: x" test/a.test.ts', role: 'tester' },
];
