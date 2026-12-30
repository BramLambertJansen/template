// Lesson #1316: facts.mjs and pnpm-install.mjs also run in a copy of scripts/kit/ without rails/. The loader they shared,
// scripts/kit/word-table.mjs, left with the Dutch words: both read English words of their own.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

const REPO = path.join(import.meta.dirname, '../..');
const CALLERS = ['facts.mjs', 'pnpm-install.mjs'] as const;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of only scripts/kit/ (all .mjs files), without rails/. */
function kitCopy(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'word-table-'));
  dirs.push(root);
  const kit = path.join(root, 'scripts/kit');
  mkdirSync(kit, { recursive: true });
  for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
    if (name.endsWith('.mjs')) copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
  return root;
}

describe('#1316: the kit scripts without rails/', () => {
  test.each(CALLERS)('%s starts in a copy without rails/ and refuses an unknown flag by name', (name) => {
    const env = { ...process.env, CLAUDECODE: undefined };

    const ran = spawnSync(process.execPath, [`scripts/kit/${name}`, '--unknown'], {
      cwd: kitCopy(),
      encoding: 'utf8',
      env,
    });

    expect(ran.stderr).toBe(`${name}: unknown flag --unknown\n`);
    expect(ran.status).toBe(2);
  });

  test.each(CALLERS)('%s has no loader of a word table', (name) => {
    const source = readFileSync(path.join(REPO, 'scripts/kit', name), 'utf8');
    expectAbsent(source, /wordTable|word-table|parsed-words/, {
      recognizes: ['async function wordTable() {', "from './word-table.mjs'", "import('./parsed-words.mjs')"],
    });
  });
});
