// english-conversion-names/AC-17: `new-resource.mjs` names `--roles` in its usage and its messages, never the Dutch flag,
// and still accepts that Dutch flag. Every run here ends before a write: a missing name, a refusal or `--dry-run`.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseRoles } from '../../scripts/kit/new-resource.mjs';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const noDutchFlag = (text: string) => {
  expectAbsent(text, /--rollen\b/, { recognizes: ['--rollen admin', 'or --rollen.'], allows: ['--roles admin'] });
};
// A name without a spec: the generator then plans the spec skeleton only (phase 1).
const NAME = 'kit-probe-rows';

function generator(...args: string[]) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/new-resource.mjs'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

function refusalOf(given: string | undefined): string {
  try {
    parseRoles(given);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'accepted';
}

describe('english-conversion-names/AC-17: the texts name --roles', () => {
  test.each([
    { case: 'no roles', given: undefined, start: '--roles is required (e.g. --roles ' },
    { case: 'an empty list', given: ' ', start: '--roles is required' },
    { case: 'a role twice', given: 'admin,admin', start: '--roles names a role twice' },
  ])('english-conversion-names/AC-17: $case', ({ given, start }) => {
    const message = refusalOf(given);

    expect(message.startsWith(start), message).toBe(true);
    noDutchFlag(message);
  });

  test('english-conversion-names/AC-17: a known list is accepted', () => {
    expect(refusalOf('admin')).toBe('accepted');
  });

  test('english-conversion-names/AC-17: the usage line', () => {
    const { status, out } = generator();

    expect(status).toBe(1);
    expect(out).toContain('usage: pnpm new:resource <name> [--roles ');
    noDutchFlag(out);
  });

  test('english-conversion-names/AC-17: the report of the spec skeleton', () => {
    const { status, out } = generator(NAME, '--dry-run');

    expect(status, out).toBe(0);
    expect(out).toContain('Then run again with --roles.');
    noDutchFlag(out);
  });

  test.each(['--roles', '--rollen'])(
    'english-conversion-names/AC-17: %s is accepted and, in phase 1, refused under the name --roles',
    (flag) => {
      const separate = generator(NAME, flag, 'admin', '--dry-run');
      const joined = generator(NAME, `${flag}=admin`, '--dry-run');

      expect(separate.status).toBe(1);
      expect(separate.out).toContain('--roles belongs to phase 2');
      noDutchFlag(separate.out);
      expect(joined).toStrictEqual(separate);
    },
  );

  test('english-conversion-names/AC-17: an unknown flag stays refused', () => {
    const { status, out } = generator(NAME, '--role', 'admin', '--dry-run');

    expect(status).toBe(1);
    expect(out).not.toContain('belongs to phase 2');
  });
});
