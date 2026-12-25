import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Ticket 50 (#1609): the workflows of the starter get their action pins and the mise version from the template's own
// workflows at assembly, so only .github/workflows is kept up to date.

const REPO = path.join(import.meta.dirname, '../..');
const NEW = 'a'.repeat(40);
const OLD = '0'.repeat(40);
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-versions-'));
  dirs.push(dir);
  return dir;
}

const TEMPLATE = [
  `      - uses: actions/checkout@${NEW} # v7.0.1`,
  `      - uses: jdx/mise-action@${NEW} # v5.6.1`,
  '        with:',
  '          version: 2026.12.9',
];
const STARTER = [
  '# - uses: gone/action@v1',
  `      - uses: actions/checkout@${OLD} # template`,
  `      - uses: jdx/mise-action@${OLD} # template`,
  '        with:',
  '          version: template',
  '          install_args: node',
];

/** Assembles a small repo with these workflow lines and gives the text of the starter's ci.yml. */
function assembled(template: string[], starter: string[], second: string[] = []): string {
  const repo = tmp();
  const files: Record<string, string> = {
    '.kit/starter.json': JSON.stringify({ classes: { kit: ['**'] } }),
    '.github/workflows/ci.yml': template.join('\n'),
    '.github/workflows/other.yaml': second.join('\n'),
    'starter/github/workflows/ci.yml': starter.join('\n'),
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    writeFileSync(path.join(repo, rel), text);
  }
  const target = path.join(tmp(), 'out');
  assemble(target, { repo, trial: true });
  return readFileSync(path.join(target, '.github/workflows/ci.yml'), 'utf8');
}

describe('versions of a starter workflow', () => {
  test('SHA, version comment and mise version come from the template; every other line stays', () => {
    expect(assembled(TEMPLATE, STARTER).split('\n')).toEqual([
      '# - uses: gone/action@v1',
      `      - uses: actions/checkout@${NEW} # v7.0.1`,
      `      - uses: jdx/mise-action@${NEW} # v5.6.1`,
      '        with:',
      '          version: 2026.12.9',
      '          install_args: node',
    ]);
  });

  test('a version with quotes or a comment is replaced whole', () => {
    const starter = STARTER.map((line) => line.replace('version: template', "version: '1.0.0' # old"));

    expect(assembled(TEMPLATE, starter)).toBe(assembled(TEMPLATE, STARTER));
  });

  test('a pin may come from any workflow of the template', () => {
    const cache = `      - uses: actions/cache@${NEW} # v6.1.0`;

    expect(assembled(TEMPLATE, [...STARTER, `      - uses: actions/cache@${OLD} # template`], [cache])).toContain(
      cache,
    );
  });

  test.each<[string, string[], string[], RegExp]>([
    ['an action the template does not use', TEMPLATE, [`- uses: a/b@${OLD} # template`], /a\/b has no counterpart/],
    [
      'a version the template does not have',
      TEMPLATE.slice(0, 2),
      STARTER,
      /version of jdx\/mise-action has no counterpart/,
    ],
    ['a version input before any action', TEMPLATE, ['          version: 1'], /version .* has no counterpart/],
    [
      'a version input of a local action',
      TEMPLATE,
      [...STARTER, '- uses: ./x', '    version: 1'],
      /version .* has no counterpart/,
    ],
    ['a mise step without a version', TEMPLATE, STARTER.slice(0, 3), /jdx\/mise-action without a version/],
    [
      'a mise step whose version stands in the next step',
      TEMPLATE,
      [...STARTER.slice(0, 3), '      - run: x', '        with:', '          version: 1'],
      /version .* has no counterpart|without a version/,
    ],
    ['a uses line in another form', TEMPLATE, ['      - { uses: actions/checkout@v7 }'], /line 1 .*cannot be read/],
    ['a quoted uses line', TEMPLATE, [`- uses: "actions/checkout@${OLD}"`], /line 1 .*cannot be read/],
    [
      'a template pin without a version comment',
      [`- uses: actions/checkout@${NEW}`],
      STARTER,
      /ci\.yml line 1 .*cannot be read/,
    ],
  ])('%s stops the assembly', (_name, ...[template, starter, message]) => {
    expect(() => assembled(template, starter)).toThrow(message);
  });

  test('two pins of one action in the template stop the assembly', () => {
    const other = [`- uses: actions/checkout@${'b'.repeat(40)} # v7.0.0`];

    expect(() => assembled(TEMPLATE, STARTER, other)).toThrow(/actions\/checkout has two versions/);
  });

  test('two mise versions in the template stop the assembly', () => {
    const other = [`- uses: jdx/mise-action@${NEW} # v5.6.1`, '  with:', '    version: 2026.1.1'];

    expect(() => assembled(TEMPLATE, STARTER, other)).toThrow(/jdx\/mise-action has two versions/);
  });

  test('a local action of the template is left out of the comparison', () => {
    expect(assembled([...TEMPLATE, '      - uses: ./.github/actions/x'], STARTER)).toContain(NEW);
  });
});

/** Every action with its pin and comment, and every mise version, as they stand in the workflows of a folder. */
function versionsIn(folder: string): Set<string> {
  const text = readdirSync(folder)
    .map((name) => readFileSync(path.join(folder, name), 'utf8'))
    .join('\n');
  return new Set([
    ...[...text.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((m) => m[1] ?? ''),
    ...[...text.matchAll(/^\s+(version: .+)$/gm)].map((m) => m[1] ?? ''),
  ]);
}

describe('the real starter', () => {
  test('its workflows run on exactly the versions of the template', () => {
    if (!inTemplate(REPO)) return;

    const target = path.join(tmp(), 'out');
    assemble(target, { repo: REPO, trial: true });

    const starter = versionsIn(path.join(target, '.github/workflows'));
    const template = versionsIn(path.join(REPO, '.github/workflows'));

    expect(starter.size).toBeGreaterThan(5);
    expect([...starter].filter((version) => !template.has(version))).toEqual([]);
  });

  test('the sources under starter/ hold no version of their own', () => {
    const sources = [...versionsIn(path.join(REPO, 'starter/github/workflows'))];

    expect(sources.filter((version) => !/@0{40} # template$|^version: template$/.test(version))).toEqual([]);
  });
});
