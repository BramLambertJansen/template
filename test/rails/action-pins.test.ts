import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

// Spec floor-list AC-7: every external action in the workflows is pinned to a full SHA. The reader is line based (no
// YAML package is a dependency). Inside a block scalar (`run: |`) a `uses:` line is still judged, so it fails closed,
// but it never counts as the external action that a folder must hold.

const REPO = path.join(import.meta.dirname, '../..');
const FOLDERS = ['.github/workflows', 'starter/github/workflows'];

interface Workflow {
  name: string;
  text: string;
}
interface Uses {
  line: number;
  value: string;
  inBlock: boolean;
}

// A `uses` key at the start of a line (also as list item) or in flow style, with its value.
const USES = /(^\s*(?:-\s+)*|[{,]\s*)(["']?)uses\2\s*:(?=\s|$|["'])[ \t]*/g;
const QUOTED_OR_COMMENT = /("(?:\\.|[^"\\])*"|'[^']*')|(^|\s)#.*$/g;
const BLOCK_START = /^(\s*(?:-\s+)*)[^\s#][^:]*:\s+[|>][+\-\d]*\s*$/;
const PINNED_ACTION = /^[^@\s]+@[0-9a-f]{40}$/;
const PINNED_IMAGE = /^docker:\/\/[^@\s]+@sha256:[0-9a-f]{64}$/;

const withoutComment = (line: string): string =>
  line.replace(QUOTED_OR_COMMENT, (_match, quoted: string | undefined) => quoted ?? '');

function valueOf(rest: string, flow: boolean): string {
  const quoted = /^"([^"]*)"|^'([^']*)'/.exec(rest);
  if (quoted !== null) return quoted[1] ?? quoted[2] ?? '';
  return ((flow ? rest.split(/[,}\]]/)[0] : rest) ?? '').trim();
}

function usesIn(text: string): Uses[] {
  const found: Uses[] = [];
  let blockColumn: number | null = null;
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const indent = raw.search(/\S/);
    if (blockColumn !== null && indent !== -1 && indent <= blockColumn) blockColumn = null;
    const inBlock: boolean = blockColumn !== null;
    const line = withoutComment(raw).trimEnd();
    for (const match of line.matchAll(USES)) {
      const rest = line.slice(match.index + match[0].length);
      found.push({ line: index + 1, value: valueOf(rest, /[{,]/.test(match[1] ?? '')), inBlock });
    }
    const opened: RegExpExecArray | null = inBlock ? null : BLOCK_START.exec(line);
    if (opened !== null) blockColumn = (opened[1] ?? '').length;
  }
  return found;
}

const isExternal = (uses: Uses): boolean => !uses.value.startsWith('./');
const isPinned = (value: string): boolean =>
  value.startsWith('docker://') ? PINNED_IMAGE.test(value) : PINNED_ACTION.test(value);

/** One line per unpinned external action, and one when the folder holds no external action at all. */
function pinViolations(folder: string, workflows: Workflow[]): string[] {
  const all = workflows.flatMap(({ name, text }) =>
    usesIn(text)
      .filter(isExternal)
      .map((uses) => ({ ...uses, where: `${folder}/${name}:${String(uses.line)}` })),
  );
  const unpinned = all.filter(({ value }) => !isPinned(value)).map(({ where, value }) => `${where}: ${value}`);
  return all.some(({ inBlock }) => !inBlock) ? unpinned : [...unpinned, `${folder}: no external action found`];
}

const readWorkflows = (root: string, folder: string): Workflow[] =>
  readdirSync(path.join(root, folder))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => ({ name, text: readFileSync(path.join(root, folder, name), 'utf8') }));

const SHA = '0123456789abcdef0123456789abcdef01234567';
const DIGEST = 'a'.repeat(64);
const PINNED_STEP = `      - uses: actions/checkout@${SHA}`;
const check = (...lines: string[]): string[] => pinViolations('wf', [{ name: 'a.yml', text: lines.join('\n') }]);
const reported = (line: number, value: string): string => `wf/a.yml:${String(line)}: ${value}`;
const NONE = 'wf: no external action found';

const temporary: string[] = [];
afterAll(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
});

describe('floor-list/AC-7: the workflows in the tree', () => {
  test('floor-list/AC-7: every external action in the workflows is pinned to a full SHA', () => {
    for (const folder of FOLDERS) expect(pinViolations(folder, readWorkflows(REPO, folder)), folder).toEqual([]);
  });
});

describe('floor-list/AC-7: the reader on fixtures', () => {
  test('floor-list/AC-7: a tag, a branch, a short SHA or no ref is reported with file and line', () => {
    const refs = ['a/b@v4', 'a/b@main', `a/b@${SHA.slice(0, 7)}`, 'a/b', `a/b@${SHA}0`, `a/b@${SHA.slice(1)}`];
    for (const ref of refs) {
      expect(check('steps:', PINNED_STEP, `      - uses: ${ref}`), ref).toEqual([reported(3, ref)]);
    }
  });

  test('floor-list/AC-7: an upper-case SHA is reported', () => {
    const ref = `a/b@${SHA.toUpperCase()}`;
    expect(check(PINNED_STEP, `      - uses: ${ref}`)).toEqual([reported(2, ref)]);
  });

  test.each([
    ['a step key', `        uses: a/b@${SHA}`],
    ['a list item', PINNED_STEP],
    ['double quotes', `      - uses: "a/b@${SHA}"`],
    ['single quotes', `      - uses: 'a/b@${SHA}'`],
    ['flow style', `      - { uses: a/b@${SHA} }`],
    ['flow style with more keys', `      - {name: x, uses: a/b@${SHA}, with: {}}`],
    ['a trailing comment', `      - uses: a/b@${SHA} # v1.2.3`],
    ['a reusable workflow', `    uses: a/b/.github/workflows/c.yml@${SHA}`],
    ['a docker image with a digest', `      - uses: docker://alpine@sha256:${DIGEST}`],
  ])('floor-list/AC-7: pinned, as %s', (_form, line) => {
    expect(check(line)).toEqual([]);
  });

  test.each([
    ['a quoted value', '      - uses: "a/b@v1"', 'a/b@v1'],
    ['a single-quoted value', "      - uses: 'a/b@v1'", 'a/b@v1'],
    ['a quoted key', '      - "uses": a/b@v1', 'a/b@v1'],
    ['flow style', '      - { uses: a/b@v1 }', 'a/b@v1'],
    ['flow style after another key', '      - { name: "x # y", uses: a/b@v1 }', 'a/b@v1'],
    ['a list item with a comment', `      - uses: a/b@v1 # a/b@${SHA}`, 'a/b@v1'],
    ['a docker image with a tag', '      - uses: docker://alpine:3.20', 'docker://alpine:3.20'],
    ['a docker image with a short digest', '      - uses: docker://alpine@sha256:abc', 'docker://alpine@sha256:abc'],
    ['a docker image with a git SHA', `      - uses: docker://alpine@${SHA}`, `docker://alpine@${SHA}`],
  ])('floor-list/AC-7: reported, as %s', (_form, line, value) => {
    expect(check(PINNED_STEP, line)).toEqual([reported(2, value)]);
  });

  test('floor-list/AC-7: two unpinned actions on one flow line are both reported', () => {
    const line = 'steps: [{ uses: a/b@v1 }, { uses: c/d@v2 }]';
    expect(check(PINNED_STEP, line)).toEqual([reported(2, 'a/b@v1'), reported(2, 'c/d@v2')]);
  });

  test('floor-list/AC-7: a commented-out line does not count', () => {
    expect(check(PINNED_STEP, '      # - uses: a/b@v1', '#uses: a/b@v1')).toEqual([]);
    expect(check('      # - uses: a/b@' + SHA)).toEqual([NONE]);
  });

  test('floor-list/AC-7: a local action is not external', () => {
    expect(check(PINNED_STEP, '      - uses: ./.github/actions/x')).toEqual([]);
    expect(check('      - uses: ./.github/actions/x')).toEqual([NONE]);
  });

  test('floor-list/AC-7: a folder without an external action is red', () => {
    expect(check('steps:', '  - run: echo hi')).toEqual([NONE]);
    expect(pinViolations('wf', [])).toEqual([NONE]);
  });

  test('floor-list/AC-7: a uses line in a run script does not stand in for an action', () => {
    expect(check('    steps:', '      - run: |', `          uses: a/b@${SHA}`)).toEqual([NONE]);
    expect(check(PINNED_STEP, '      - run: >-', '', '          uses: a/b@v1')).toEqual([reported(4, 'a/b@v1')]);
  });

  test('floor-list/AC-7: an action after a run script counts again', () => {
    expect(check('      - run: |', '          echo hi', PINNED_STEP)).toEqual([]);
  });

  test('floor-list/AC-7: both .yml and .yaml files are read', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'action-pins-'));
    temporary.push(root);
    mkdirSync(path.join(root, 'wf'));
    for (const name of ['a.yml', 'b.yaml', 'c.txt']) writeFileSync(path.join(root, 'wf', name), '- uses: a/b@v1\n');
    const names = readWorkflows(root, 'wf').map(({ name }) => name);
    expect(names.toSorted()).toEqual(['a.yml', 'b.yaml']);
  });
});
