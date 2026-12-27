// What the git hooks of the starter start, and which names the installed tools read as their configuration
// (spec starter-guard-commands, AC-18 and AC-19).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { clearConfigCache, resolveConfigFile } from 'prettier';
import ts from 'typescript';

import { git, put } from './guard-entry.ts';

/** The file of the repository behind a path of the starter: the starter's own, otherwise the one it is assembled from. */
export const sourceOf = (file: string) =>
  [path.resolve('starter', file), path.resolve(file)].find((full) => existsSync(full));

/** The relative imports of a text: static, dynamic and `export … from`, from the syntax. */
function relativeImports(text: string): string[] {
  const found = ts.preProcessFile(text, true, true).importedFiles.map((each) => each.fileName);
  return found.filter((name) => name.startsWith('.'));
}

function followed(file: string, seen: Set<string>): void {
  if (seen.has(file)) return;
  seen.add(file);
  const source = sourceOf(file);
  if (source === undefined) throw new Error(`no source of ${file}`);
  if (!/\.[cm]?[jt]s$/.test(file)) return;
  for (const name of relativeImports(readFileSync(source, 'utf8')))
    followed(path.posix.join(path.posix.dirname(file), name), seen);
}

/** The files of the repository and the `pnpm` scripts that the `run:` lines of the starter's git hooks start. */
export function startedByHooks(): { files: string[]; scripts: string[] } {
  const lines = readFileSync(path.resolve('starter/lefthook.yml'), 'utf8').matchAll(/^\s*run:\s*(.*)$/gm);
  const runs = [...lines].map((match) => match[1] ?? '');
  const files = new Set<string>();
  for (const word of runs.flatMap((run) => run.split(/\s+/)))
    if (word.includes('/') && sourceOf(word) !== undefined) followed(word, files);
  const overlay = readFileSync(path.resolve('starter/eslint.config.js.overlay'), 'utf8');
  for (const name of relativeImports(overlay)) followed(path.posix.normalize(name), files);
  const scripts = runs.flatMap((run) => [...run.matchAll(/\bpnpm (?!exec\b)([\w:-]+)/g)].map((m) => m[1] ?? ''));
  return { files: [...files].sort(), scripts: [...new Set(scripts)].sort() };
}

const LEFTHOOK_TEXT: Readonly<Record<string, string>> = {
  yml: 'pre-commit:\n  jobs:\n    - name: probe-marker\n      run: echo\n',
  yaml: 'pre-commit:\n  jobs:\n    - name: probe-marker\n      run: echo\n',
  toml: '[pre-commit.commands.probe-marker]\nrun = "echo"\n',
  json: '{"pre-commit":{"commands":{"probe-marker":{"run":"echo"}}}}\n',
  jsonc: '{"pre-commit":{"commands":{"probe-marker":{"run":"echo"}}}}\n',
  json5: '{"pre-commit":{"commands":{"probe-marker":{"run":"echo"}}}}\n',
};
const LEFTHOOK_NAMES = [
  ...['lefthook', '.lefthook', 'lefthook-local', '.lefthook-local'],
  ...['.config/lefthook', '.config/lefthook-local', '.config/.lefthook', '.config/.lefthook-local'],
];
const MAIN_HOOKS = 'pre-push:\n  jobs:\n    - name: main\n      run: echo\n';

/** A failure of `lefthook dump` counts as "not read": the test that uses this holds the whole set of names it expects. */
function lefthookReads(dir: string): boolean {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('LEFTHOOK')));
  try {
    const out = execFileSync(path.resolve('node_modules/.bin/lefthook'), ['dump'], {
      cwd: dir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.includes('probe-marker');
  } catch {
    return false;
  }
}

/** The candidate names that the installed lefthook reads; a local one is tried next to a main file. */
export function readByLefthook(dir: string): string[] {
  git(dir, 'init', '-q');
  const candidates = LEFTHOOK_NAMES.flatMap((name) => Object.keys(LEFTHOOK_TEXT).map((ext) => `${name}.${ext}`));
  return candidates.filter((file) => {
    if (file.includes('-local')) put(dir, 'lefthook.yml', MAIN_HOOKS);
    put(dir, file, LEFTHOOK_TEXT[file.split('.').at(-1) ?? ''] ?? '');
    const read = lefthookReads(dir);
    for (const made of ['lefthook.yml', file]) rmSync(path.join(dir, made), { force: true });
    return read;
  });
}

const ENDINGS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
export const PRETTIER_CANDIDATES = [
  '.prettierrc',
  ...[...ENDINGS, 'json', 'json5', 'jsonc', 'yaml', 'yml', 'toml'].map((ext) => `.prettierrc.${ext}`),
  ...[...ENDINGS, 'json', 'yaml'].map((ext) => `prettier.config.${ext}`),
  '.prettierrc.config.js',
  'package.json',
  'package.yaml',
];
export const ESLINT_CANDIDATES = [
  ...[...ENDINGS, 'json', 'yaml', 'yml', 'jsx', 'tsx'].map((ext) => `eslint.config.${ext}`),
  ...['.eslintrc', '.eslintrc.json', '.eslintrc.js'],
];

const contentOf = (file: string) => {
  if (file === 'package.json') return '{"name":"probe","prettier":{"semi":false}}\n';
  return file === 'package.yaml' ? 'name: probe\nprettier:\n  semi: false\n' : '\n';
};

/** The candidates that `read` finds when they are alone in a new directory. */
export async function readBy(
  candidates: readonly string[],
  folder: () => string,
  read: (dir: string) => Promise<string | null | undefined>,
): Promise<string[]> {
  const found: string[] = [];
  for (const file of candidates) {
    const dir = folder();
    put(dir, file, contentOf(file));
    if ((await read(dir)) === path.join(dir, file)) found.push(file);
  }
  return found;
}

export async function prettierFile(dir: string): Promise<string | null> {
  await clearConfigCache();
  return resolveConfigFile(path.join(dir, 'probe.js'));
}

export const eslintFile = (dir: string): Promise<string | undefined> => new ESLint({ cwd: dir }).findConfigFile();
