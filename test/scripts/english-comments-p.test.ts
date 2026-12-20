// Part test of part P (`test/rails` without `test/rails/fixtures/`, second half by D6) of the English conversion of
// comments (spec english-conversion-comments, AC-21 = AC-20 for part P, D5, D6, D9, D10). The fixture fixes the file
// list at the part's base: the tracked files of `test/rails` at any depth (`test/rails/fixtures/` is out of scope) that
// sort strictly after the D6 boundary of part O's fixture in byte order (`LC_ALL=C`, full paths), with at least one
// Dutch `comment` unit by the same extractor and detector used here. The field `units` records the Dutch comment unit
// count of each listed file at the base. The standard part suite and its checks (a, b, c) are in
// `test/scripts/helpers/english-comments-part.ts`; only ids with a namespace are pinned, a bare `AC-n` without one
// (also a pair such as `AC-2/AC-3`) is not.
// The boundary is read from part O's fixture, not stored again here, so the two halves cannot drift apart: every P file
// sorts after it, O's last file is the boundary, and no file is in both parts. A recompute from the base commit with git
// checks that the list is exactly the area files after the boundary with a Dutch comment unit at the base, with their
// counts, so O and P together leave no gap. The recompute needs the base commit (CI checks out with fetch-depth 0, the
// check:new-resource copy links the source's objects); without it (a shallow clone) it fails with its reason instead
// of skipping.
// No template gate: neither `pnpm app:init` nor `pnpm new:resource` writes or deletes a file under `test/rails`, so
// the head checks hold in the template and in an app alike.
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { expect, test } from 'vitest';
import {
  byteOrder,
  dutchComments,
  git,
  isRecord,
  readPart,
  registerPartSuite,
} from './helpers/english-comments-part.ts';

const AREA = 'test/rails/';
const EXCLUDED = 'test/rails/fixtures/';
const part = readPart('p');
const partO = readPart('o');
const BOUNDARY = typeof partO.fixture.boundary === 'string' ? partO.fixture.boundary : '';
const BASE = typeof part.fixture.base === 'string' ? part.fixture.base : '';
const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;
const inArea = (file: string): boolean => file.startsWith(AREA) && !file.startsWith(EXCLUDED);

function checkShape(): void {
  for (const file of part.files) {
    expect(inArea(file), `${file} is under ${AREA} and not under ${EXCLUDED}`).toBe(true);
  }
  expect(part.fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  const counts = part.fixture.units;
  expect(isRecord(counts), 'units is an object of file to count').toBe(true);
  const entries = isRecord(counts) ? Object.entries(counts) : [];
  expect(entries.map(([file]) => file).sort(byteOrder), 'units holds exactly the listed files').toEqual([
    ...part.files,
  ]);
  for (const [file, count] of entries) {
    expect(isPositiveInteger(count), `${file}: unit count ${String(count)} is a positive integer`).toBe(true);
  }
}

/** The Dutch comment units of one file at the base commit. */
function unitsAtBase(base: string, file: string): number {
  const shown = git(['show', `${base}:${file}`]);
  if (shown.status !== 0) throw new Error(`git show ${base}:${file} failed`);
  return dutchComments(file, shown.stdout).length;
}

/** The area files after the boundary with at least one Dutch comment unit at the base, with their counts. */
function recompute(base: string): Record<string, number> {
  const listed = git(['ls-tree', '-r', '--name-only', base, AREA]);
  if (listed.status !== 0) throw new Error(`git ls-tree ${base} ${AREA} failed`);
  const after = listed.stdout
    .split('\n')
    .filter((file) => inArea(file) && byteOrder(file, BOUNDARY) > 0)
    .sort(byteOrder);
  const counts: Record<string, number> = {};
  for (const file of after) {
    const count = unitsAtBase(base, file);
    if (count > 0) counts[file] = count;
  }
  return counts;
}

function fixtureTests(): void {
  test('english-conversion-comments/AC-21: every listed file sorts after the boundary of part O (D6)', () => {
    expect(typeof partO.fixture.boundary === 'string' && BOUNDARY.length > 0, 'O boundary is a file name').toBe(true);
    for (const file of part.files) {
      expect(byteOrder(file, BOUNDARY) > 0, `${file} sorts after ${BOUNDARY}`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-21: the boundary is the last file of part O', () => {
    expect(partO.files.length).toBeGreaterThan(0);
    expect(partO.files.at(-1), 'the boundary is the last file of part O (D6)').toBe(BOUNDARY);
  });

  test('english-conversion-comments/AC-21: no file is listed in both part O and part P', () => {
    const inO = new Set(partO.files);
    expect(part.files.filter((file) => inO.has(file))).toEqual([]);
  });

  test('english-conversion-comments/AC-21: a recompute from the base gives exactly the files after the boundary with a Dutch comment and their units', () => {
    const reason = `base commit ${BASE} is not in this repository (shallow clone?); fetch it (fetch-depth 0)`;
    expect(git(['cat-file', '-e', `${BASE}^{commit}`]).status, reason).toBe(0);
    // CHANGED (spec schaduwmodus-weg, AC-9): a file deleted after the base is in the list `removed`, not in `files`;
    // it still had a Dutch comment at the base, and it holds no unit count.
    const removed = part.removed.map((entry) => entry.file);
    const recomputed = recompute(BASE);
    expect(
      removed.filter((file) => !(file in recomputed)),
      'each removed file had a Dutch comment at the base',
    ).toEqual([]);
    const listed = Object.fromEntries(Object.entries(recomputed).filter(([file]) => !removed.includes(file)));
    expect(Object.keys(listed), 'the files after the boundary with a Dutch comment at the base').toEqual([
      ...part.files,
    ]);
    expect(listed, 'the Dutch comment units per listed file at the base').toEqual(part.fixture.units);
  }, 120_000);
}

registerPartSuite(part, {
  ac: 'english-conversion-comments/AC-21',
  area: 'test/rails',
  templateGate: false,
  namespaceRequired: true,
  checkShape,
  fixtureTests,
});
