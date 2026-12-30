import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { yamlSpans } from '../../scripts/kit/invariance-literals.mjs';
import { commentRanges } from '../../scripts/kit/invariance-scan.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';
import { expandAliases } from './workflow-text.ts';

// Spec workflow-shared-steps: the four shared blocks of ci.yml stand once, and each job still runs the same steps.
const ROOT = path.join(import.meta.dirname, '../..');
const CI = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

/** The text without comment lines and blank lines. */
const code = (text: string): string =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
    .join('\n');

/** The pinned SHA, its version comment and the mise version change with every Renovate bump. */
const unpinned = (text: string): string =>
  text
    .replaceAll(/@[0-9a-f]{40} # v\d+(?:\.\d+)*$/gm, '@<sha> # <tag>')
    .replaceAll(/^( {10}version: )\d+\.\d+\.\d+$/gm, '$1<version>');

/** The steps of one job, each with its full text. */
function stepsOf(text: string, id: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf(`  ${id}:`);
  expect(start, `job ${id} is missing`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => /^ {2}[\w-]+:$/.test(line));
  const job = (next === -1 ? rest : rest.slice(0, next)).join('\n');
  const steps = job.split('\n    steps:\n')[1] ?? '';
  return steps.split(/\n(?= {6}-)/);
}

const TOOLCHAIN = [
  '      - uses: jdx/mise-action@<sha> # <tag>',
  '        with:',
  '          version: <version>',
  '          install_args: node pnpm',
].join('\n');

const CAGE_SCRIPT = [
  '          sudo apt-get update -q',
  '          sudo apt-get install -y -q bubblewrap',
  String.raw`          printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n}\n' | sudo tee /etc/apparmor.d/bwrap > /dev/null`,
  '          sudo apparmor_parser -r /etc/apparmor.d/bwrap',
  '          node scripts/kit/cage.mjs --trial',
].join('\n');

const CAGE = `      - run: |\n${CAGE_SCRIPT}`;
const CAGE_UNIT_ONLY = `      - if: matrix.part == 'unit'\n        run: |\n${CAGE_SCRIPT}`;

const STORE_PATH = [
  '      - id: pnpm-store',
  '        run: echo "pad=$(pnpm store path --silent)" >> "$GITHUB_OUTPUT"',
].join('\n');

const STORE_CACHE = [
  '      - uses: actions/cache@<sha> # <tag>',
  '        with:',
  '          path: ${{ steps.pnpm-store.outputs.pad }}',
  "          key: pnpm-store-${{ runner.os }}-${{ hashFiles('pnpm-lock.yaml') }}",
  '          restore-keys: pnpm-store-${{ runner.os }}-',
].join('\n');

const INSTALL = '      - run: pnpm install --frozen-lockfile';

const sharedSteps = (cage: readonly string[]): string[] => [TOOLCHAIN, ...cage, STORE_PATH, STORE_CACHE, INSTALL];

/** Per job: the shared steps after the checkout, and how its own first step starts. */
const JOBS = [
  { id: 'gate-fast-part', shared: sharedSteps([CAGE]), own: '      - run: pnpm gate:fast --shard' },
  { id: 'new-resource-part', shared: sharedSteps([CAGE]), own: '      - run: pnpm check:new-resource --shard' },
  {
    id: 'early-tests',
    shared: sharedSteps([CAGE_UNIT_ONLY]),
    own: '      - run: pnpm exec node scripts/kit/early-tests.mjs',
  },
  { id: 'gate-slow-part', shared: sharedSteps([]), own: '      - run: pnpm "$SCRIPT"' },
  { id: 'image-build', shared: sharedSteps([]), own: '      - run: docker build ' },
];

// AC-1, AC-2, AC-6 and AC-7 hold in the template: an app may write its own workflows as it likes.
describe('workflow-shared-steps/AC-1: each shared block stands once in ci.yml', () => {
  test.each(['install_args: node pnpm', 'id: pnpm-store', 'uses: actions/cache@', 'apt-get install -y -q bubblewrap'])(
    'workflow-shared-steps/AC-1 `%s` stands exactly once outside comment lines',
    (phrase) => {
      if (!inTemplate(ROOT)) return;
      expect(code(CI).split(phrase).length - 1).toBe(1);
    },
  );
});

describe('workflow-shared-steps/AC-2: every job still runs the same shared steps', () => {
  test.each(JOBS)('workflow-shared-steps/AC-2 $id', ({ id, shared, own }) => {
    if (!inTemplate(ROOT)) return;
    const steps = stepsOf(unpinned(code(expandAliases(CI))), id);

    expect(steps[0]).toMatch(/^ {6}- uses: actions\/checkout@<sha> # <tag>\n/);
    expect(steps.slice(1, shared.length + 1)).toStrictEqual(shared);
    expect(steps[shared.length + 1]?.startsWith(own), `the step after the shared steps of ${id}`).toBe(true);
  });
});

// Broader than the helper, which passes a plain value (`ls *x`) and does not know every YAML form (a tag, a flow list over
// two lines): our own workflows hold no such text at all, so anything that looks like an anchor, alias or merge key is red.
function expectNoAnchors(text: string): void {
  expectAbsent(code(text), /(?:^|[\s[{,:!"'])[&*][\w-]|<<["']? *:/m, {
    recognizes: ['      - *x', '        run: &x |', '        needs: [a, *x]', '          b, *x]', "        '<<' : *x"],
    allows: ['        run: echo a && true', "    - cron: '0 3 * * *'", '          cat <<EOF'],
  });
}

describe('workflow-shared-steps/AC-6: the anchors of ci.yml', () => {
  test('workflow-shared-steps/AC-6 the anchors are exactly the four, and expandAliases accepts the file', () => {
    if (!inTemplate(ROOT)) return;
    const anchors = [...code(CI).matchAll(/^ *(?:- )?(?:[\w-]+: +)?&([\w-]+)/gm)].map((match) => match[1]);

    expect(anchors).toStrictEqual(['node-pnpm', 'cage', 'pnpm-store', 'pnpm-cache']);
    expectNoAnchors(expandAliases(CI));
  });
});

describe('workflow-shared-steps/AC-7: the other workflows', () => {
  test('workflow-shared-steps/AC-7 in the template they come back unchanged from expandAliases', () => {
    if (!inTemplate(ROOT)) return;
    const files = ['.github/workflows', 'starter/github/workflows']
      .flatMap((folder) => readdirSync(path.join(ROOT, folder)).map((name) => `${folder}/${name}`))
      .filter((file) => /\.ya?ml$/.test(file) && file !== '.github/workflows/ci.yml');

    expect(files).toContain('.github/workflows/guard.yml');
    expect(files).toContain('starter/github/workflows/ci.yml');
    for (const file of files) {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      expect(expandAliases(text), file).toBe(text);
      expectNoAnchors(text);
    }
  });
});

/** A workflow with one script; `head` holds the line or lines that open the block scalar. */
const scripted = (head: readonly string[], script: readonly string[]): string =>
  [
    'jobs:',
    '  a:',
    '    steps:',
    ...head,
    ...script.map((line) => `          ${line}`),
    '      - name: Next step',
    '        run: echo done',
    '',
  ].join('\n');

const HEADS = [
  { form: '- run:', plain: ['      - run: |'], anchored: ['      - run: &x |'] },
  {
    form: 'run: under if:',
    plain: ['      - if: a', '        run: |'],
    anchored: ['      - if: a', '        run: &x |'],
  },
];

const literals = (text: string, mode: 'units' | 'strings'): string[] =>
  yamlSpans(text, { mode, file: '.github/workflows/x.yml' }).map((span) => text.slice(span.start, span.end));

describe('workflow-shared-steps/AC-8: yamlSpans reads an anchored script as shell', () => {
  const script = ['echo "hello world"', 'sudo apt-get update -q', "printf 'two words'"];
  const expected = ['hello world', 'two words', 'Next step', 'done'];

  test.each(HEADS)('workflow-shared-steps/AC-8 $form, in both modes', ({ plain, anchored }) => {
    for (const mode of ['units', 'strings'] as const) {
      expect(literals(scripted(plain, script), mode), mode).toStrictEqual(expected);
      expect(literals(scripted(anchored, script), mode), mode).toStrictEqual(expected);
    }
  });
});

const comments = (text: string): string[] =>
  commentRanges('yaml', text, '.github/workflows/x.yml').map((range) => text.slice(range.start, range.end));

describe('workflow-shared-steps/AC-9: a comment in an anchored script is found', () => {
  const script = ['# a note', 'echo "# not a comment"', 'true # trailing note'];
  const expected = ['# a note', '# trailing note'];

  test.each(HEADS)('workflow-shared-steps/AC-9 $form', ({ plain, anchored }) => {
    expect(comments(scripted(plain, script))).toStrictEqual(expected);
    expect(comments(scripted(anchored, script))).toStrictEqual(expected);
  });
});
