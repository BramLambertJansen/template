import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { APP_PAYMENTS } from '../rails/app-path-table-kit.ts';
import { fresh, object } from '../rails/path-table-kit.ts';
import { run, copyKit, newDir, write } from './app-path-table-fixture.ts';

// app-padtabel/AC-11 (and AC-5 for the CLI): `node scripts/kit/codeowners.mjs [--schrijf]` reads `.claude/gates.json` and,
// if it exists, `.claude/gates.app.json` from its own repo directory. The CLI therefore runs in a copy of the kit in a
// fixture directory.
const dirs: string[] = [];
const OWNER = 'bram';

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const gates = (): Record<string, unknown> => ({ ...fresh(), goedkeurders: [OWNER] });

function fixture(app?: string | object): string {
  const dir = newDir('app-padtabel-codeowners-', dirs);
  copyKit(dir);
  write(dir, { '.claude/gates.json': JSON.stringify(gates()), '.github/leeg': '' });
  if (app !== undefined) write(dir, { '.claude/gates.app.json': typeof app === 'string' ? app : JSON.stringify(app) });
  return dir;
}

const cli = (dir: string, ...args: string[]) => run(dir, [process.execPath, 'scripts/kit/codeowners.mjs', ...args]);
const read = (dir: string) => readFileSync(path.join(dir, '.github/CODEOWNERS'), 'utf8');

/** What the CODEOWNERS must be: the gates.json with the app rows after the template rows (independent of `combined`). */
function expected(app: { paden: object }): string {
  const together = { ...gates(), paden: { ...object(gates()['paden']), ...app.paden } };
  return codeownersText(together, OWNER);
}

describe('app-padtabel/AC-11 codeowners.mjs --schrijf with an app file', () => {
  test('app-padtabel/AC-11: --schrijf writes the app row, with the owner, to .github/CODEOWNERS', () => {
    const dir = fixture(APP_PAYMENTS);

    const out = cli(dir, '--schrijf');

    expect(out.status).toBe(0);
    expect(read(dir)).toBe(expected(APP_PAYMENTS));
    expect(
      read(dir)
        .split('\n')
        .some((line) => /^\/payments\/\s+@bram$/.test(line)),
    ).toBe(true);
  });

  test('app-padtabel/AC-11: the app row comes after the template rows and has the owner', () => {
    const dir = fixture(APP_PAYMENTS);
    cli(dir, '--schrijf');
    const lines = read(dir).split('\n');
    const index = lines.findIndex((line) => /^\/payments\/\s+@bram$/.test(line));

    expect(index).toBeGreaterThan(-1);
    expect(index).toBe(lines.length - 2); // last row before the trailing empty line
  });

  test('app-padtabel/AC-11: the header names .claude/gates.app.json, with and without an app file', () => {
    for (const app of [APP_PAYMENTS, undefined]) {
      const dir = fixture(app);
      cli(dir, '--schrijf');
      const heading = read(dir)
        .split('\n')
        .filter((line) => line.startsWith('#'))
        .join('\n');

      expect(heading).toContain('.claude/gates.app.json');
    }
  });

  test('app-padtabel/AC-11: without --schrijf the same text goes to stdout and .github/CODEOWNERS stays untouched', () => {
    const dir = fixture(APP_PAYMENTS);

    const out = cli(dir);

    expect(out.status).toBe(0);
    expect(out.stdout).toBe(expected(APP_PAYMENTS));
    expect(() => read(dir)).toThrow();
  });

  test('app-padtabel/AC-11: an app file with a forbidden agent does not loosen the CODEOWNERS', () => {
    const app = { paden: { 'payments/**': { besluit: 'agent' } } };
    const dir = fixture(app);

    cli(dir, '--schrijf');

    expect(
      read(dir)
        .split('\n')
        .some((line) => /^\/payments\/\s*$/.test(line)),
    ).toBe(false);
    expect(
      read(dir)
        .split('\n')
        .some((line) => /^\/payments\/\s+@bram$/.test(line)),
    ).toBe(true);
  });

  test('app-padtabel/AC-11: an app file without paden makes the CLI fail (no silent ignoring)', () => {
    const dir = fixture('{}');

    expect(cli(dir, '--schrijf').status).not.toBe(0);
  });

  test('app-padtabel/AC-11: invalid JSON in the app file makes the CLI fail', () => {
    const dir = fixture('{kapot');

    expect(cli(dir, '--schrijf').status).not.toBe(0);
  });
});

describe('app-padtabel/AC-5 codeowners.mjs without an app file', () => {
  test('app-padtabel/AC-5: without an app file the output equals codeownersText of gates.json alone (plus the new header)', () => {
    const dir = fixture();

    const out = cli(dir);

    expect(out.status).toBe(0);
    expect(out.stdout).toBe(codeownersText(gates(), OWNER));
    expect(out.stdout).not.toContain('payments');
  });
});
