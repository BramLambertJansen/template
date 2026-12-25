import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Fixtures of the birth card tests (spec app-knows-its-kit). The expected hashes are literals made with `printf` and
// `sha256sum`, not with the module under test.

export const ROOT = path.join(import.meta.dirname, '../..');
export const CARD = '.kit/owned.json';
export const CLASSES_FILE = '.kit/classes.json';
export const TAG = 'template-v0.6.0';
export const COMMIT = 'a'.repeat(40);

const dirs: string[] = [];

export function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'kit-card-'));
  dirs.push(dir);
  return dir;
}

export function cleanup(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function put(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

/** The text of a file, undefined when there is none. */
export function read(root: string, rel: string): string | undefined {
  const file = path.join(root, rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

export function listFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => !statSync(path.join(root, name)).isDirectory())
    .map((name) => name.split(path.sep).join('/'))
    .sort();
}

/** One key of the JSON in a file of the target; undefined when the file or the key is not there. */
export function field(root: string, rel: string, key: string): unknown {
  const text = read(root, rel);
  if (text === undefined) return undefined;
  const parsed: unknown = JSON.parse(text);
  return typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, key) : undefined;
}

/** A map of the card or the classes, empty when it is not there. */
export function mapOf(root: string, rel: string, key: string): Record<string, unknown> {
  const value = field(root, rel, key);
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

export const SOURCES: Readonly<Record<string, string>> = {
  'AGENTS.md': 'agents\n',
  'CLAUDE.md': 'template claude\n',
  'Zeta.txt': 'zeta\n',
  'alpha.txt': 'alpha\n',
  'scripts/runner.sh': '#!/bin/sh\n',
  'src/shared/roles.ts': 'roles\n',
  'src/core/api/db/schema.ts': 'core schema\n',
  'src/api/db/schema.ts': 'app schema\n',
  'package.json': '{}\n',
  'osv-scanner.toml': '# none\n',
  'eslint-suppressions.json': '{"alpha.txt":{"a/b":{"count":1}},"gone.txt":{"a/b":{"count":2}}}',
  'starter/CLAUDE.md': 'app claude\n',
  'starter/github/CODEOWNERS': 'owners\n',
};

/** The manifest of the golden repository; `extra` are more manifest files of class kit, `listedOnly` get no class. */
export function manifest(
  extra: readonly string[] = [],
  without: readonly string[] = [],
  listedOnly: readonly string[] = [],
): string {
  const listed = Object.keys(SOURCES).filter(
    (rel) => !rel.startsWith('starter/') && rel !== 'eslint-suppressions.json',
  );
  return JSON.stringify({
    files: [...listed, ...extra, ...listedOnly].filter((rel) => !without.includes(rel)),
    rootFiles: ['eslint-suppressions.json'],
    classes: {
      kit: ['AGENTS.md', 'CLAUDE.md', 'Zeta.txt', 'eslint-suppressions.json', 'scripts/**', CLASSES_FILE, ...extra],
      seed: ['alpha.txt', 'src/shared/**', '.github/CODEOWNERS'],
      merged: [
        // Not in the order of the paths, as in the real manifest.
        { path: 'package.json', appMayAdd: ['scripts', 'dependencies', 'devDependencies'] },
        { path: 'osv-scanner.toml', appMayAdd: ['IgnoredVulns'] },
      ],
      generated: ['src/api/db/schema.ts', 'src/core/api/db/schema.ts'],
    },
  });
}

/** A repository with a file of each class; `scripts/runner.sh` is executable. */
export function goldenRepo({ reversed = false } = {}): string {
  const repo = tmp();
  const files = Object.entries({ '.kit/starter.json': manifest(), ...SOURCES });
  const when = new Date(reversed ? '2001-02-03T04:05:06Z' : '2020-01-01T00:00:00Z');
  for (const [rel, text] of reversed ? files.reverse() : files) {
    put(repo, rel, text);
    utimesSync(path.join(repo, rel), when, when);
  }
  chmodSync(path.join(repo, 'scripts/runner.sh'), 0o755);
  return repo;
}

/** The golden repository with its own copy of the assembler, so the command line assembles it. */
export function commandRepo(): string {
  const repo = goldenRepo();
  cpSync(path.join(ROOT, 'scripts/kit'), path.join(repo, 'scripts/kit'), { recursive: true });
  // The assembler reads the name of the kit there.
  cpSync(path.join(ROOT, '.claude/gates.json'), path.join(repo, '.claude/gates.json'));
  return repo;
}

export function commandLine(repo: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [path.join(repo, 'scripts/kit/starter-assemble.mjs'), ...args], {
    encoding: 'utf8',
  });
}

export const CLASSES_TEXT = `{
  "$comment": "Whose each file of this release is, by its path in the app: kit (replaced by an update), seed (the app's from birth), merged (the kit's, except entries that the app adds to the lists in appMayAdd), generated (made again by its own command). The kit writes it, nobody edits it by hand. owned.json has no class.",
  "classes": {
    ".github/CODEOWNERS": "seed",
    ".kit/classes.json": "kit",
    "AGENTS.md": "kit",
    "CLAUDE.md": "kit",
    "Zeta.txt": "kit",
    "alpha.txt": "seed",
    "eslint-suppressions.json": "kit",
    "osv-scanner.toml": "merged",
    "package.json": "merged",
    "scripts/runner.sh": "kit",
    "src/api/db/schema.ts": "generated",
    "src/core/api/db/schema.ts": "generated",
    "src/shared/roles.ts": "seed"
  },
  "appMayAdd": {
    "osv-scanner.toml": {
      "IgnoredVulns": true
    },
    "package.json": {
      "scripts": true,
      "dependencies": true,
      "devDependencies": true
    }
  }
}
`;

/** The card of the golden repository; `tag` and `commit` are the JSON values, `"…"` or `null`. */
export function cardOf(tag: string | null, commit: string | null): string {
  return `{
  "$comment": "Birth card of this app: the kit release it is made from. The kit writes it, nobody edits it by hand. kitFiles are the files of the kit, seedFiles what the files of the app were at birth. A value is the SHA-256 of the bytes, with +x for an executable file.",
  "starter": "BramLambertJansen/app-starter",
  "kit": "BramLambertJansen/template",
  "tag": ${JSON.stringify(tag)},
  "commit": ${JSON.stringify(commit)},
  "releaseHash": "sha256:0ed21194ced564bb35ddf7c6b1dd7d140a7e60f732ef978e64db779175108f9a",
  "kitFiles": {
    ".kit/classes.json": "sha256:7ff60eef73cfcbc4faf19778ef9e5955e96f6da3e1f9aec4168908104bde8b5c",
    "AGENTS.md": "sha256:38700dfad5711976e2f7aeab31013f04aed8c83118a1ef892f6d23bdfe944602",
    "CLAUDE.md": "sha256:734af5cd8482a0a8ac11fe98bd85a548a0bc92b0cc70854b3d8cc6eaeed8b32e",
    "Zeta.txt": "sha256:2088d0c4b41022d90f663fa8d8156cb525241b55d30ecdf922c38f94f7efda4c",
    "eslint-suppressions.json": "sha256:ae19ec520ccc580d909dcd4f8b7c486d504aac4cf883e7108ec235727ea8d786",
    "scripts/runner.sh": "sha256:a8076d3d28d21e02012b20eaf7dbf75409a6277134439025f282e368e3305abf+x",
    "src/core/api/db/schema.ts": "sha256:704a777e79a4f83e5e5161a5e9d3672e1cfaab78d46c7348ad364cace7aecfd3"
  },
  "seedFiles": {
    ".github/CODEOWNERS": "sha256:9058e26e9b96f0c5bce94a0988082f8dacd7280803e79242a57acde92dfb790e",
    "alpha.txt": "sha256:b6a98d9ce9a2d9149288fa3df42d377c3e42737afdcdaf714e33c0a100b51060",
    "src/shared/roles.ts": "sha256:0f8ffbd6cd643eb1b595ee683fc34eef9d208436d1ecbf35585077d17151e2d7"
  }
}
`;
}
