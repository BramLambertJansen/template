import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CHECK, runNode, git, ROOT, type Result, type Worktree } from './trial-base-fixture.ts';

// Fixtures for the trial of check:new-resource in the assembled starter (not a test itself), next to trial-base-fixture.ts.
// `makeSource` here makes a small git repo with `.kit/starter.json` and `starter/`, so that it assembles.
export interface SourceOptions {
  /** The scripts of `starter/package.json`, so those of the assembled copy. */
  scripts?: Record<string, string>;
  /** Files under `probe/`, listed in the manifest. */
  probes?: Record<string, string>;
  /** More files in the manifest, with their content. */
  listed?: Record<string, string>;
  /** Manifest entries without a file. */
  missing?: readonly string[];
  nodeModules?: boolean;
}

function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A small repo that assembles: `unlisted.txt` stays behind, `starter/package.json` becomes the copy's package.json. */
export function makeSource(worktree: Worktree, options: SourceOptions = {}): string {
  const { source } = worktree;
  const listed: Record<string, string> = { '.gitignore': 'node_modules\n', ...options.listed };
  for (const [name, content] of Object.entries(options.probes ?? {})) listed[`probe/${name}`] = content;
  const manifest = {
    files: [...Object.keys(listed), ...(options.missing ?? [])],
    trees: [{ path: 'tree' }],
    classes: { kit: ['**'] },
  };
  const files: Record<string, string> = {
    ...listed,
    '.kit/starter.json': json(manifest),
    'package.json': json({ name: 'app-template', type: 'module', scripts: {} }),
    'starter/package.json': json({ name: 'app', type: 'module', scripts: options.scripts ?? {} }),
    'unlisted.txt': 'only in the source\n',
    'tree/kept.txt': 'kept\n',
    'tree/old.txt': 'old\n',
  };
  for (const [file, content] of Object.entries(files)) put(source, file, content);
  if (options.nodeModules !== false) {
    put(source, 'node_modules/.bin/tool', '#!/bin/sh\n');
  }
  git(source, ['init', '-q', '-b', 'main']);
  git(source, ['add', '-A']);
  git(source, ['commit', '-q', '-m', 'source']);
  return source;
}

/** A probe that records its step, its arguments and its directory in the file `LOG`. */
export const LOG_PROBE = [
  "import { appendFileSync } from 'node:fs';",
  'const [step, ...args] = process.argv.slice(2);',
  "if (process.env.LOG) appendFileSync(process.env.LOG, JSON.stringify({ step, args, cwd: process.cwd() }) + '\\n');",
  '',
].join('\n');

export interface Step {
  step: string;
  args: string[];
  cwd: string;
}

export function steps(log: string): Step[] {
  let text = '';
  try {
    text = readFileSync(log, 'utf8');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const value: unknown = JSON.parse(line);
      const field = (name: string): unknown =>
        typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;
      const args = field('args');
      return {
        step: String(field('step')),
        args: Array.isArray(args) ? args.map(String) : [],
        cwd: String(field('cwd')),
      };
    });
}

/**
 * Writes a driver that calls `runTrial(source, scripts, { keep, generate })`; the output and exit code of that
 * process are those of the check. Arguments: <bron> <json-scripts> [--bewaar]. The generator step records itself in
 * `LOG`; with `MODE=write` it writes `generated.txt`, with `MODE=fail` it throws.
 */
export function writeDriver(worktree: Worktree): string {
  const driver = path.join(worktree.base, 'driver.mjs');
  writeFileSync(
    driver,
    [
      "import { appendFileSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      `import { runTrial } from ${JSON.stringify(CHECK)};`,
      'const [source, scripts, ...flags] = process.argv.slice(2);',
      'async function generate(root) {',
      "  if (process.env.LOG) appendFileSync(process.env.LOG, JSON.stringify({ step: 'generator', args: [], cwd: root }) + '\\n');",
      "  if (process.env.MODE === 'write') writeFileSync(path.join(root, 'generated.txt'), 'x');",
      "  if (process.env.MODE === 'fail') throw new Error('node scripts/kit/new-resource.mjs time-entries faalde');",
      '}',
      'const options = { keep: flags.includes("--bewaar"), generate };',
      'process.exitCode = await runTrial(source, JSON.parse(scripts), options);',
      '',
    ].join('\n'),
  );
  return driver;
}

/**
 * Stands in for scripts/kit/new-resource.mjs, so the real command line of the check runs in seconds. Phase 2 leaves two
 * traces, a file and a gate change, and every script below fails without them.
 */
const GENERATOR_STUB = [
  "import { mkdirSync, writeFileSync } from 'node:fs';",
  "export const plan = async () => ({ gates: [{ filePath: 'gate.txt' }] });",
  "export const write = async (root) => { writeFileSync(`${root}/phase-2.txt`, 'x'); };",
  "export const applyIt = (text) => text.replace('old', 'new');",
  "if (import.meta.main && !process.argv.includes('--dry-run')) {",
  "  mkdirSync('docs/specs', { recursive: true });",
  "  writeFileSync('docs/specs/time-entries.md', '---\\nstatus: proposed\\n---\\n');",
  '}',
  '',
].join('\n');

const versionsSchema = z.record(z.string(), z.string());
const packageSchema = z.object({
  scripts: versionsSchema,
  dependencies: versionsSchema,
  devDependencies: versionsSchema,
});

/** The scripts and packages of a `package.json` of this repo. */
export function packageJson(file: string): z.infer<typeof packageSchema> {
  return packageSchema.parse(JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')));
}

/** Records itself, and is red when phase 2 of the generator did not write its file or its gate change. */
const AFTER_PHASE_2_PROBE = [
  "import { existsSync, readFileSync } from 'node:fs';",
  LOG_PROBE,
  "if (!existsSync('phase-2.txt') || readFileSync('gate.txt', 'utf8') !== 'new') process.exit(1);",
  '',
].join('\n');

/**
 * Runs the real command line of check:new-resource, from a copy of the scripts with a stub generator, on a source whose
 * starter has every script of the real `starter/package.json` as a probe that records itself.
 */
export function runCheckCli(worktree: Worktree, args: readonly string[]): Result & { ran: Step[] } {
  const names = Object.keys(packageJson('starter/package.json').scripts);
  makeSource(worktree, {
    scripts: Object.fromEntries(names.map((name) => [name, `node probe/log.mjs ${name}`])),
    probes: { 'log.mjs': AFTER_PHASE_2_PROBE },
    listed: { 'scripts/kit/new-resource.mjs': GENERATOR_STUB, 'gate.txt': 'old' },
  });
  const kit = path.join(worktree.base, 'kit');
  for (const part of ['scripts', 'rails', 'src/core/shared', '.claude/gates.json']) {
    cpSync(path.join(ROOT, part), path.join(kit, part), { recursive: true });
  }
  put(kit, 'package.json', json({ type: 'module' }));
  put(kit, 'scripts/kit/new-resource.mjs', GENERATOR_STUB);
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(kit, 'node_modules'), 'dir');
  const log = path.join(worktree.base, 'log.jsonl');
  const result = runNode([path.join(kit, 'scripts/kit/check-new-resource.mjs'), ...args], worktree.source, {
    TMPDIR: worktree.tmp,
    LOG: log,
  });
  return { ...result, ran: steps(log) };
}

/** The checks of the matrix of job `fast` in the CI of the starter. */
export function starterFastChecks(): string[] {
  const ci = readFileSync(path.join(ROOT, 'starter/github/workflows/ci.yml'), 'utf8');
  const list = /^ {2}fast:\n[\s\S]*?^ {8}check: \[([^\]]+)\]/m.exec(ci)?.[1] ?? '';
  return list.split(',').map((name) => name.trim());
}
