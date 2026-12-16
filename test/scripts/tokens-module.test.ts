import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Repo split, decoupling step (split inventory §3, row componenttokens-catalogus): the token listing is product code
// (scripts/tokens.mjs, no factory imports); `feiten.mjs tokens` is a thin view on the same module, so there is one source.
const REPO = path.join(import.meta.dirname, '../..');
const TOKENS = path.join(REPO, 'scripts/tokens.mjs');
const FEITEN = path.join(REPO, 'scripts/kit/feiten.mjs');
const read = (file: string) => readFileSync(file, 'utf8');
const run = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO, encoding: 'utf8' });

describe('repo split: scripts/tokens.mjs', () => {
  test('exists and imports only node: modules (nothing from rails/, scripts/kit/, .claude/, .kit/)', () => {
    expect(existsSync(TOKENS)).toBe(true);
    for (const [, spec] of read(TOKENS).matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) expect(spec).toMatch(/^node:/);
  });

  test('feiten-secties.mjs takes the token code from scripts/tokens.mjs, not its own copy', () => {
    expect(read(path.join(REPO, 'scripts/kit/feiten-secties.mjs'))).toMatch(/from '\.\.\/tokens\.mjs'/);
    expectAbsent(read(path.join(REPO, 'scripts/kit/feiten-tekst.mjs')), /function tokenOverzicht\(/, {
      recognizes: ['export function tokenOverzicht(css, paden) {', 'function tokenOverzicht(css, paden) {'],
    });
  });

  test('--json gives the same groups as `feiten.mjs tokens --json`', () => {
    const eigen = run(TOKENS, '--json');
    const feiten = run(FEITEN, 'tokens', '--json');
    expect(eigen.status, eigen.stderr).toBe(0);
    expect(feiten.status, feiten.stderr).toBe(0);
    expect(JSON.parse(eigen.stdout)).toStrictEqual(JSON.parse(feiten.stdout));
  });

  test('the text form lists every group with a line per token', () => {
    const eigen = run(TOKENS);
    expect(eigen.status, eigen.stderr).toBe(0);
    expect(eigen.stdout).toContain('--button-radius');
    expect(eigen.stdout).toContain('--primary');
  });
});
