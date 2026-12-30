// english-conversion-names/AC-18: the outputs of rule 4 (`tokens.mjs --json`, `styles.json` of measure-design, the result
// file of new-app and `check-toolchain --json`) have the new fields and values only. Each output is made by the script
// itself; the expected shape is closed, so an old field beside its new one is red.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { run as checkToolchain } from '../../scripts/kit/check-toolchain.mjs';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'output-fields-'));
  dirs.push(dir);
  return dir;
}

const parsed = (text: string): unknown => JSON.parse(text);

// --- tokens.mjs ----------------------------------------------------------------------------------------------------

const TOKENS = z.object({ tokens: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) });
const TOKEN_FIELDS = ['token', 'classes', 'light', 'dark', 'app', 'source', 'layer', 'component', 'standard'];

function tokens() {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tokens.mjs'), '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  return TOKENS.parse(parsed(result.stdout)).tokens;
}

const ANY_TEXT: unknown = expect.any(String);
const UNREADABLE: unknown = expect.stringContaining('cannot be read');

describe('english-conversion-names/AC-18: tokens.mjs --json', () => {
  test('english-conversion-names/AC-18: every item has the English fields only', () => {
    const items = Object.values(tokens()).flat();
    const fields = [...new Set(items.flatMap((item) => Object.keys(item)))];

    expect(fields.filter((field) => !TOKEN_FIELDS.includes(field))).toStrictEqual([]);
    expect(fields).toStrictEqual(
      expect.arrayContaining(['token', 'classes', 'light', 'dark', 'source', 'layer', 'component', 'standard']),
    );
  });

  test('english-conversion-names/AC-18: the group of the component tokens is `components`', () => {
    const groups = tokens();

    expect(Object.keys(groups)).not.toContain('componenten');
    expect(groups['components']?.length).toBeGreaterThan(0);
  });
});

// --- styles.json ---------------------------------------------------------------------------------------------------

const ELEMENT = {
  color: '#000000',
  backgroundColor: '#ffffff',
  borderColor: '#000000',
  fontFamily: 'Inter',
  fontSize: '16px',
  fontWeight: '400',
  lineHeight: '24px',
  padding: '8px',
  margin: '0px',
  gap: 'normal',
  borderRadius: '4px',
};

/** A browser that loads nothing and measures one element at every width. */
function fakeLauncher() {
  const nothing = () => Promise.resolve();
  const context = {
    route: nothing,
    routeWebSocket: nothing,
    on: () => undefined,
    newPage: () => Promise.resolve(page),
  };
  const page = {
    context: () => context,
    goto: nothing,
    setViewportSize: nothing,
    waitForTimeout: nothing,
    screenshot: () => Promise.resolve(Buffer.from('png')),
    evaluate: () => Promise.resolve([ELEMENT]),
  };
  const browser = { newContext: () => Promise.resolve(context), close: nothing };
  return { launch: () => Promise.resolve(browser) };
}

interface Measure {
  USAGE: string;
  execute: (argv: string[], deps: object) => Promise<number>;
}

/** The script beside the modules it imports: a starter copy only gets them when the starter is assembled. */
function beside(script: string, dir: string): string {
  if (!script.startsWith('starter/')) return path.join(ROOT, script);
  for (const file of [script, 'scripts/kit/flags.mjs'])
    copyFileSync(path.join(ROOT, file), path.join(dir, path.basename(file)));
  return path.join(dir, path.basename(script));
}

async function measured(script: string) {
  const dir = tmp();
  const source = path.join(dir, 'design.html');
  writeFileSync(source, '<p>design</p>\n');
  const out = path.join(dir, 'out');
  const module = unsafeCast<Measure>(
    await import(pathToFileURL(beside(script, dir)).href),
    'dynamic import; the shape is in Measure',
  );
  const lines: string[] = [];
  const code = await module.execute([source, '--name', 'probe', '--out', out], {
    launcher: fakeLauncher(),
    isIgnored: () => true,
    report: (line: string) => lines.push(line),
  });
  return { code, out, source, lines };
}

const counted = (value: string) => [{ value, count: 2 }];

describe.each(['scripts/kit/measure-design.mjs', 'starter/scripts/kit/measure-design.mjs'])(
  'english-conversion-names/AC-18: styles.json of %s',
  (script) => {
    test('english-conversion-names/AC-18: the file is styles.json and has the English fields only', async () => {
      const { code, out, source, lines } = await measured(script);

      expect(code, lines.join('\n')).toBe(0);
      expect(readdirSync(out).sort()).toStrictEqual(['1280.png', '375.png', 'styles.json']);
      expect(parsed(readFileSync(path.join(out, 'styles.json'), 'utf8'))).toStrictEqual({
        source,
        measured: ANY_TEXT,
        widths: [375, 1280],
        colors: {
          text: counted('oklch(0 0 0)'),
          background: counted('oklch(1 0 0)'),
          border: counted('oklch(0 0 0)'),
        },
        fonts: {
          families: counted('Inter'),
          sizes: counted('1rem'),
          weights: counted('400'),
          lineHeights: counted('1.5rem'),
        },
        spacing: counted('0.5rem'),
        radii: counted('0.25rem'),
        blocked: [],
      });
      expect(lines.join('\n')).toContain('styles.json');
    });
  },
);

// --- new-app -------------------------------------------------------------------------------------------------------

const STEP = z.object({ id: z.string(), status: z.string() });
const RESULT = z.object({
  command: z.string(),
  time: z.string(),
  result: z.string(),
  steps: z.array(STEP),
  data: z.record(z.string(), z.unknown()),
});

/** `preflight` in a repository of its own with only git on PATH and no slug: some steps fail, some are skipped. */
function preflight() {
  const home = tmp();
  const repo = path.join(home, 'app');
  const bin = path.join(home, 'bin');
  for (const dir of [repo, bin]) mkdirSync(dir);
  const git = (process.env['PATH'] ?? '').split(path.delimiter).map((dir) => path.join(dir, 'git'));
  symlinkSync(git.find((file) => spawnSync(file, ['--version']).status === 0) ?? '/usr/bin/git', path.join(bin, 'git'));
  const env = { PATH: bin, HOME: home, ...GIT_ENV };
  spawnSync('git', ['init', '-q'], { cwd: repo, env });
  const ran = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/new-app.mjs'), 'preflight'], {
    cwd: repo,
    env,
    encoding: 'utf8',
    timeout: 60_000,
  });
  const file = path.join(repo, '.template/new-app-preflight.json');
  return { status: ran.status, out: `${ran.stdout}${ran.stderr}`, file };
}

describe('english-conversion-names/AC-18: the result file of new-app', () => {
  test('english-conversion-names/AC-18: English fields and values only', () => {
    const { status, out, file } = preflight();

    expect(status, out).toBe(1);
    const raw = z.record(z.string(), z.unknown()).parse(parsed(readFileSync(file, 'utf8')));
    expect(Object.keys(raw).sort()).toStrictEqual(
      ['command', 'data', 'dryRun', 'head', 'result', 'schema', 'steps', 'time'].sort(),
    );
    const result = RESULT.parse(raw);
    expect(result.command).toBe('preflight');
    expect(result.result).toBe('error');
    const statuses = [...new Set(result.steps.map((step) => step.status))].sort();
    expect(statuses).toStrictEqual(['error', 'ok', 'skipped']);
  });
});

// --- check-toolchain -----------------------------------------------------------------------------------------------

const PINS: Record<string, string> = {
  'mise.toml': '[tools]\nnode = "26.11.1"\n',
  'package.json': JSON.stringify({
    packageManager: 'pnpm@12.21.0',
    devDependencies: { 'typescript-eslint': '8.71.0' },
  }),
  'pnpm-lock.yaml': 'importers:\n  .:\n    devDependencies:\n      typescript:\n        version: 6.0.3\n',
};
const npm = (versions: string[], latest: string) => ({
  'dist-tags': { latest },
  time: Object.fromEntries(versions.map((version) => [version, '2026-10-01T00:00:00Z'])),
});
const SOURCES: Record<string, unknown> = {
  'https://nodejs.org/dist/index.json': [
    { version: 'v26.12.0', date: '2026-10-01', lts: false },
    { version: 'v28.0.0', date: '2026-10-01', lts: 'Probe' },
  ],
  'https://registry.npmjs.org/pnpm': npm(['12.21.0'], '12.21.0'),
  'https://registry.npmjs.org/typescript': npm(['6.0.3'], '6.0.3'),
  'https://registry.npmjs.org/typescript-eslint': {
    ...npm(['8.71.0'], '8.71.0'),
    versions: { '8.71.0': { peerDependencies: { typescript: '>=4.8.4 <6.1.0' } } },
  },
};

async function toolchain(read: (file: string) => string) {
  const fetch = (url: unknown) => Promise.resolve(Response.json(SOURCES[String(url)]));
  return checkToolchain({
    args: ['--json'],
    env: {},
    fetch: unsafeCast<typeof globalThis.fetch>(fetch, 'only GET with a URL string is used'),
    now: Date.parse('2026-11-25T00:00:00Z'),
    read,
  });
}

describe('english-conversion-names/AC-18: check-toolchain --json', () => {
  test('english-conversion-names/AC-18: the backlog and the next major', async () => {
    const result = await toolchain((file) => PINS[file] ?? '');

    expect(parsed(result.text)).toStrictEqual({
      backlog: [{ tool: 'Node', pinned: '26.11.1', permitted: '26.12.0', since: '2026-10-08', days: 48 }],
      nextMajor: [{ tool: 'Node', major: 28, reason: 'LTS Probe' }],
    });
  });

  test('english-conversion-names/AC-18: an error', async () => {
    const result = await toolchain(() => {
      throw new Error('gone');
    });

    expect(result.code).toBe(2);
    expect(parsed(result.text)).toStrictEqual({ error: UNREADABLE });
  });
});
