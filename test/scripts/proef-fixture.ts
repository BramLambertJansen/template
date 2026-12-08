import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Shared fixtures for check-app-init.test.ts and proef-kopie.test.ts (not a test itself).
// A working directory has `bron` (a git repo with the app:init input) and `tmp` (an own TMPDIR for the child processes, so
// "the temporary directory no longer exists" can be tested without touching other runs).
export const ROOT = path.join(import.meta.dirname, '../..');
export const CHECK = path.join(ROOT, 'scripts/kit/draai-proef.mjs');
export const MODULE = path.join(ROOT, 'scripts/kit/proef-kopie.mjs');

export interface Werkmap {
  base: string;
  bron: string;
  tmp: string;
}

const FILES: Readonly<Record<string, string>> = {
  'README.md':
    '# App-template\n\nFundering voor apps.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
  'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Template.\n\n## [0.1.0]\n\n- Basis.\n',
  'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
  'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
  '.github/CODEOWNERS': '/AGENTS.md                @bramlambertjansen\n',
  '.gitignore': 'node_modules\n',
};
// CHANGED (templateregime, ADR 0089 punt 3): `app:init --owner` sets `goedkeurders` in gates.json and generates
// CODEOWNERS from the path table; so the template gates have `paden` and `goedkeurders` (no longer the old form with
// `altijdVragen`).
// CHANGED (spec template-repo, AC-9): `app:init` reads `template.repository`; without that key it stops, so the
// template gates have it, on a line of its own that does not border on the onderhoud line.
export const TEMPLATE_GATES = `${[
  '{',
  '  "onderhoud": { "repository": "BramLambertJansen/template" },',
  '  "paden": {',
  '    "AGENTS.md": { "besluit": "eigenaar" },',
  '    "src/**": { "besluit": "agent" }',
  '  },',
  '  "template": { "repository": "BramLambertJansen/template" },',
  '  "goedkeurders": ["bramlambertjansen"]',
  '}',
].join('\n')}\n`;

/**
 * The modules `scripts/kit/app-init.mjs` needs in a copy (it imports `./codeowners.mjs`, that `padtabel.mjs`, and the
 * template version).
 */
export const APP_INIT_MODULES = [
  'scripts/kit/app-init.mjs',
  'scripts/kit/codeowners.mjs',
  'rails/hooks/lib/padtabel.mjs',
  // CHANGED (english-conversion-expand/AC-26): app-init imports rails/hooks/lib/bilingual.mjs (deel J); it goes along in the copy.
  'rails/hooks/lib/bilingual.mjs',
  'src/core/shared/template-version.ts',
] as const;

export interface BronOptions {
  scripts?: Record<string, string>;
  probes?: Record<string, string>;
  gates?: string | null;
  readme?: string;
  nodeModules?: boolean;
}

export function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

export function nieuweWerkmap(dirs: string[]): Werkmap {
  const base = mkdtempSync(path.join(tmpdir(), 'proef-test-'));
  dirs.push(base);
  const tmp = path.join(base, 'tmp');
  mkdirSync(tmp);
  return { base, bron: path.join(base, 'bron'), tmp };
}

/** A git repo with the input of app:init (the real scripts/kit/app-init.mjs), own package.json scripts and probes. */
export function maakBron(werkmap: Werkmap, options: BronOptions = {}): string {
  const { bron } = werkmap;
  const files: Record<string, string> = { ...FILES };
  if (options.readme !== undefined) files['README.md'] = options.readme;
  if (options.gates !== null) files['.claude/gates.json'] = options.gates ?? TEMPLATE_GATES;
  const pkg = { name: 'app-template', type: 'module', scripts: options.scripts ?? {} };
  files['package.json'] = `${JSON.stringify(pkg, null, 2)}\n`;
  for (const [naam, inhoud] of Object.entries(options.probes ?? {})) files[`probe/${naam}`] = inhoud;
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(bron, file)), { recursive: true });
    writeFileSync(path.join(bron, file), content);
  }
  // CHANGED (templateregime, ADR 0089 punt 3): app-init imports codeowners.mjs and padtabel.mjs; they go along in the
  // source.
  for (const module of APP_INIT_MODULES) {
    mkdirSync(path.dirname(path.join(bron, module)), { recursive: true });
    cpSync(path.join(ROOT, module), path.join(bron, module));
  }
  if (options.nodeModules !== false) {
    mkdirSync(path.join(bron, 'node_modules/.bin'), { recursive: true });
    writeFileSync(path.join(bron, 'node_modules/.bin/tool'), '#!/bin/sh\n');
  }
  git(bron, ['init', '-q', '-b', 'main']);
  git(bron, ['add', '-A']);
  git(bron, ['commit', '-q', '-m', 'bron']);
  return bron;
}

export interface Uitslag {
  code: number | null;
  stdout: string;
  stderr: string;
  alles: string;
}

/** Runs node synchronously with an own TMPDIR; combines stdout and stderr in `alles`. */
export function draaiNode(args: string[], cwd: string, env: Record<string, string>): Uitslag {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 60_000,
  });
  return {
    code: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    alles: `${result.stdout}\n${result.stderr}`,
  };
}

/**
 * Writes a driver that calls `draaiProef(bron, scripts, { bewaar, genereer })` from draai-proef.mjs, with a generator
 * step that does nothing (een-proefkopie.test.ts tests the generator itself); the output and exit code of that process
 * are those of the check. Arguments: <bron> <json-scripts> [--bewaar].
 */
export function schrijfDriver(werkmap: Werkmap): string {
  const driver = path.join(werkmap.base, 'driver.mjs');
  writeFileSync(
    driver,
    [
      `import { draaiProef } from ${JSON.stringify(CHECK)};`,
      'const [bron, scripts, ...vlaggen] = process.argv.slice(2);',
      'const genereer = async () => {};',
      'const opties = { bewaar: vlaggen.includes("--bewaar"), genereer };',
      'const code = await draaiProef(bron, JSON.parse(scripts), opties);',
      'process.exitCode = code;',
      '',
    ].join('\n'),
  );
  return driver;
}

/** All directories in the TMPDIR of the working directory with this prefix. */
export function overgebleven(werkmap: Werkmap, prefix: string): string[] {
  return readdirSync(werkmap.tmp).filter((naam) => naam.startsWith(prefix));
}

export function bewaardPad(uitvoer: string): string {
  const match = /kopie bewaard in (.+)$/m.exec(uitvoer);
  if (match?.[1] === undefined) throw new Error(`geen "kopie bewaard in" in de uitvoer:\n${uitvoer}`);
  return match[1].trim();
}
