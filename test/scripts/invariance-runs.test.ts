// Tests for part A of docs/template/specs/english-conversion-strings.md, check rule 4 (lesson #1290): consecutive
// first-parent commits with the same trailer kind are judged as one change, from the parent of the first to the last; a
// commit of another kind or a merge commit ends the run, and the trailer check per commit stays (AC-4). Each test builds
// a temporary repo and runs `node scripts/kit/invariance.mjs <base>..HEAD --require-trailer`. Dutch samples live in
// test/scripts/fixtures/english-conversion/strings-tools/strings.json (D14).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { git } from '../rails/schaduw-kit.ts';
import { cleanUp, commit, makeRepo, rev, runCli, text, type CliResult } from './invariance-kit.ts';

interface RunFixture {
  file: string;
  base: string[];
  dropped: string[];
  restored: string[];
  tokenChanged: string[];
}
const FIXTURE = path.join(import.meta.dirname, 'fixtures/english-conversion/strings-tools/strings.json');
// Read only when present, so that on a base without the fixture the suite still loads and fails on its assertions
// (leerpunt-bewijs runs this file on the base; spec leerlus-bewijs).
const EMPTY: RunFixture = { file: 'src/run.ts', base: [], dropped: [], restored: [], tokenChanged: [] };
const r: RunFixture = existsSync(FIXTURE)
  ? unsafeCast<{ run: RunFixture }>(JSON.parse(readFileSync(FIXTURE, 'utf8')), 'fixture file shape is fixed').run
  : EMPTY;
const STRINGS = 'Invariance: strings: translate strings';

afterEach(cleanUp);

/** One step of a branch: the version of the file it writes and its trailer (undefined: no trailer). */
interface Step {
  version: string[];
  trailer: string | undefined;
}

interface Outcome extends CliResult {
  shas: string[];
}

/** A repo whose base holds the Dutch file; each step is one commit on top of it; the CLI runs on base..HEAD. */
function branch(steps: readonly Step[]): Outcome {
  const dir = makeRepo({ [r.file]: text(r.base) });
  const base = rev(dir);
  const shas = steps.map((step) => commit(dir, { write: { [r.file]: text(step.version) } }, step.trailer));
  return { ...runCli(dir, `${base}..${rev(dir)}`, '--require-trailer'), shas };
}

const strings = (version: string[]): Step => ({ version, trailer: STRINGS });

describe('english-conversion-strings/AC-4: consecutive commits of one kind are judged as one change', () => {
  test('english-conversion-strings/AC-4: the run samples exist (precondition)', () => {
    expect(existsSync(FIXTURE), FIXTURE).toBe(true);
  });

  test('english-conversion-strings/AC-4: a `strings` commit that drops a reference followed by a `strings` commit that restores it exits 0', () => {
    const run = branch([strings(r.dropped), strings(r.restored)]);
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('string references');
  });

  test('english-conversion-strings/AC-4: a token changed and changed back within one run exits 0', () => {
    const run = branch([strings(r.tokenChanged), strings(r.restored)]);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-strings/AC-4: the dropped reference restored under a `none` commit exits 1 naming the `strings` commit', () => {
    const run = branch([strings(r.dropped), { version: r.restored, trailer: 'Invariance: none: restore' }]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${run.shas[0] ?? ''} ${r.file} A4: string references:`);
  });

  test('english-conversion-strings/AC-4: a run whose net difference changes a token exits 1 with an A4 tokens line', () => {
    const run = branch([strings(r.dropped), strings(r.tokenChanged)]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(` ${r.file} A4: tokens:`);
  });

  test('english-conversion-strings/AC-4: the trailer check per commit stays: a following commit without a trailer is named', () => {
    const run = branch([strings(r.dropped), { version: r.restored, trailer: undefined }]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${run.shas[1] ?? ''}: missing Invariance trailer`);
  });

  test('english-conversion-strings/AC-4: a merge commit ends the run, so the drop before it is judged on its own', () => {
    const dir = makeRepo({ [r.file]: text(r.base), 'docs/other.md': 'one\n' });
    const base = rev(dir);
    git(dir, undefined, 'switch', '-q', '-c', 'upstream');
    commit(dir, { write: { 'docs/other.md': 'two\n' } }, 'Invariance: none: upstream change');
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    const dropped = commit(dir, { write: { [r.file]: text(r.dropped) } }, STRINGS);
    git(dir, undefined, 'merge', '-q', '--no-edit', '--no-ff', 'upstream');
    commit(dir, { write: { [r.file]: text(r.restored) } }, STRINGS);
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${dropped} ${r.file} A4: string references:`);
  });
});
