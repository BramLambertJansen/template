import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { BASE, bestandOpBasis, vergelijkingsbasis } from '../../scripts/kit/basis.mjs';

// Spec app-extensions, "The adopted additions": the list of additions the kit took over only grows.
const ROOT = path.join(import.meta.dirname, '../..');
const ADOPTED = '.kit/adopted-extensions.json';
const COMMENT =
  'Additions of apps that the kit took over (spec app-extensions). One entry per addition: `name` is the kit skill or agent, `sha256` the hash of the addition as it stood in the app. An app that has exactly that addition loses it at its next kit update. The list only grows: an app may skip releases.';

const entry = z.strictObject({ name: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const list = z.strictObject({ $comment: z.string(), adopted: z.array(entry) });

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
const read = (file: string): string =>
  existsSync(path.join(ROOT, file)) ? readFileSync(path.join(ROOT, file), 'utf8') : '';

/** The value of a JSON text; undefined when it is no JSON. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

const pairs = (value: z.infer<typeof list>) => value.adopted.map(({ name, sha256 }) => `${name} ${sha256}`);

/** What is wrong with the form of the list. */
function formProblems(value: unknown): string[] {
  const result = list.safeParse(value);
  if (!result.success) return result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`);
  const all = pairs(result.data);
  return [...new Set(all.filter((pair, index) => all.indexOf(pair) !== index))].map((pair) => `double pair: ${pair}`);
}

/** The pairs of `base` that `head` no longer has; an unreadable list is a problem of its own. */
function dropped(base: string, head: string): string[] {
  const [before, after] = [list.safeParse(parsed(base)), list.safeParse(parsed(head))];
  if (!before.success) return ['the list on the base cannot be read'];
  if (!after.success) return ['the list cannot be read'];
  const kept = pairs(after.data);
  return pairs(before.data).filter((pair) => !kept.includes(pair));
}

/** What `head` lost since the merge base with `ref`. No file there: nothing to compare. No readable base: red. */
function lostSince(ref: string, file: string, head: string): string[] {
  const { basis, fout } = vergelijkingsbasis(ROOT, ref);
  if (fout !== null) return [fout];
  if (basis === null) return [];
  const base = bestandOpBasis(ROOT, basis, file);
  if (base.fout !== null) return [base.fout];
  return base.tekst === null ? [] : dropped(base.tekst, head);
}

const hash = (digit: string) => digit.repeat(64);
const made = (...adopted: object[]) => ({ $comment: 'c', adopted });
const A = { name: 'plan', sha256: hash('a') };
const B = { name: 'spec', sha256: hash('b') };

describe('the adopted additions', () => {
  test('app-extensions/AC-13: the list holds $comment and adopted, each entry a name and a hash, no pair twice', () => {
    expect(formProblems(made(A, B))).toStrictEqual([]);
    expect(formProblems(made({ ...A, why: 'x' }))).toStrictEqual(['adopted.0: unrecognized_keys']);
    expect(formProblems(made({ ...A, sha256: 'abc' }))).toStrictEqual(['adopted.0.sha256: invalid_format']);
    expect(formProblems(made({ ...A, sha256: hash('A') }))).toStrictEqual(['adopted.0.sha256: invalid_format']);
    expect(formProblems(made(A, B, A))).toStrictEqual([`double pair: plan ${hash('a')}`]);
    expect(formProblems({ ...made(), extra: 1 })).toStrictEqual([': unrecognized_keys']);

    const value = parsed(read(ADOPTED));

    expect(formProblems(value)).toStrictEqual([]);
    expect(value).toHaveProperty('$comment', COMMENT);
  });

  test('app-extensions/AC-14: every pair on the merge base is still in the list', () => {
    const json = (...adopted: object[]) => JSON.stringify(made(...adopted));
    expect(dropped(json(A, B), json(B, A, { name: 'tdd', sha256: hash('c') }))).toStrictEqual([]);
    expect(dropped(json(A, B), json(B))).toStrictEqual([`plan ${hash('a')}`]);
    expect(dropped(json(A), json({ ...A, sha256: hash('c') }))).toStrictEqual([`plan ${hash('a')}`]);
    expect(dropped('{', json(A))).toStrictEqual(['the list on the base cannot be read']);
    expect(lostSince(BASE, '.kit/no-such-list.json', json())).toStrictEqual([]);
    // A file that the base does have reaches the comparison.
    expect(lostSince(BASE, '.kit/starter.json', json())).toStrictEqual(['the list on the base cannot be read']);
    expect(lostSince('refs/remotes/origin/no-such-branch', ADOPTED, json())).toStrictEqual([
      expect.stringContaining('no base'),
    ]);

    expect(existsSync(path.join(ROOT, ADOPTED))).toBe(true);
    expect(lostSince(BASE, ADOPTED, read(ADOPTED))).toStrictEqual([]);
  });
});
