// Spec english-conversion-names (docs/template/specs/english-conversion-names.md), rule 6: the `paths` kind of
// `check:invariance` (AC-1, AC-2, AC-4). Each case builds a temporary repository whose base commit holds the rename map and
// is `origin/main`, commits one `Invariance: paths` change and runs the CLI.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { git } from '../rails/repo-kit.ts';
import {
  cleanUp,
  commit,
  makeRepo,
  rangeFromBase,
  rev,
  ROOT,
  runCli,
  type Change,
  type RenameEntry,
} from './invariance-kit.ts';

afterEach(cleanUp);

const file = (old: string, next: string): RenameEntry => ({ kind: 'file', old, new: next, state: 'planned' });
const script = (old: string, next: string): RenameEntry => ({ kind: 'pnpm-script', old, new: next, state: 'planned' });
const token = (old: string, next: string): RenameEntry => ({ kind: 'token', old, new: next, state: 'planned' });
const ident = (old: string, next: string, scope: string): RenameEntry => ({
  kind: 'identifier',
  old,
  new: next,
  scope,
  state: 'planned',
});

const MAP: RenameEntry[] = [
  file('rails/hooks/lib/rolhek.mjs', 'rails/hooks/lib/role-gate.mjs'),
  file('docs/gouden-pad.md', 'docs/golden-path.md'),
  file('scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs'),
  file('scripts/kit/meting.mjs', 'scripts/kit/metrics.mjs'),
  file('rails/hooks/lib/meting.mjs', 'rails/hooks/lib/metrics.mjs'),
  // One bare name, two different new names.
  file('src/a/oud.ts', 'src/a/new.ts'),
  file('src/c/oud.ts', 'src/c/other.ts'),
  // A move to a directory that has files of its own.
  file('src/schil/use.ts', 'src/shell/use.ts'),
  file('test/kooi.test.ts', 'test/cage.test.ts'),
  script('meting', 'metrics'),
  script('issue:leerpunt', 'issue:lesson'),
  script('check:catalogus', 'check:catalog'),
  token('RAILS_ANKER', 'RAILS_ANCHOR'),
  ident('aantalRegels', 'lineCount', 'docs/template/specs/'),
  ident('leesDoel', 'readTarget', 'docs/template/specs/one.md'),
];

const CONFIG = {
  '.prettierrc.json': readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8'),
  '.prettierignore': 'docs/\n*.md\n*.json\n*.yml\n',
};

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const TARGET = lines('export const gate = 1;');

interface Scenario {
  /** Files of the base commit. */
  base: Record<string, string>;
  change: Change;
}

interface Result {
  sha: string;
  status: number | null;
  output: string;
}

/** A repository whose base commit (with the map) is `origin/main`. */
function repository(base: Record<string, string>, map: RenameEntry[] = MAP): string {
  const dir = makeRepo({ ...CONFIG, ...base }, map);
  git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function paths({ base, change }: Scenario): Result {
  const dir = repository(base);
  const sha = commit(dir, change, 'Invariance: paths: rename');
  return { sha, ...runCli(dir, rangeFromBase(dir)) };
}

/** One text file that is edited; `old` and `next` are its lines. */
const edit = (name: string, old: string[], next: string[]): Scenario => ({
  base: { [name]: lines(...old) },
  change: { write: { [name]: lines(...next) } },
});

/** The same scenario with these files in the repository too. */
const among = (files: Record<string, string>, scenario: Scenario): Scenario => ({
  ...scenario,
  base: { ...files, ...scenario.base },
});

const moveGate: [string, string] = ['rails/hooks/lib/rolhek.mjs', 'rails/hooks/lib/role-gate.mjs'];

const GREEN: [string, Scenario][] = [
  [
    'a whole path in prose, in YAML and in a string',
    {
      base: {
        'docs/a.md': lines('Run `scripts/kit/kooi.mjs` first, then scripts/kit/kooi.mjs again.'),
        'ci.yml': lines('steps:', '  - run: node scripts/kit/kooi.mjs'),
        'src/x.mjs': lines("export const cage = 'scripts/kit/kooi.mjs';"),
      },
      change: {
        write: {
          'docs/a.md': lines('Run `scripts/kit/cage.mjs` first, then scripts/kit/cage.mjs again.'),
          'ci.yml': lines('steps:', '  - run: node scripts/kit/cage.mjs'),
          'src/x.mjs': lines("export const cage = 'scripts/kit/cage.mjs';"),
        },
      },
    },
  ],
  [
    'a tail of a path that starts after a slash',
    edit('docs/a.md', ['See kit/kooi.mjs and lib/rolhek.mjs.'], ['See kit/cage.mjs and lib/role-gate.mjs.']),
  ],
  [
    'a move to a directory beside the old one, with an import from another directory',
    {
      base: { 'src/schil/use.ts': lines("import '../b/y.ts';"), 'src/b/y.ts': TARGET },
      change: { move: [['src/schil/use.ts', 'src/shell/use.ts']] },
    },
  ],
  [
    'a move with a relative import that follows it',
    {
      base: {
        'rails/hooks/lib/rolhek.mjs': TARGET,
        'rails/hooks/entry.mjs': lines("import { gate } from './lib/rolhek.mjs';", 'export const g = gate;'),
      },
      change: {
        move: [moveGate],
        write: {
          'rails/hooks/entry.mjs': lines("import { gate } from './lib/role-gate.mjs';", 'export const g = gate;'),
        },
      },
    },
  ],
  [
    'a moved file whose own relative import names another moved file',
    {
      base: {
        'rails/hooks/lib/rolhek.mjs': lines("import { count } from './meting.mjs';", 'export const gate = count;'),
        'rails/hooks/lib/meting.mjs': lines('export const count = 1;', 'export const other = 2;'),
      },
      change: {
        move: [moveGate, ['rails/hooks/lib/meting.mjs', 'rails/hooks/lib/metrics.mjs']],
        write: {
          'rails/hooks/lib/role-gate.mjs': lines(
            "import { count } from './metrics.mjs';",
            'export const gate = count;',
          ),
        },
      },
    },
  ],
  [
    'a relative link in Markdown',
    {
      base: { 'docs/gouden-pad.md': lines('# Path'), 'docs/index.md': lines('Read the [path](gouden-pad.md).') },
      change: {
        move: [['docs/gouden-pad.md', 'docs/golden-path.md']],
        write: { 'docs/index.md': lines('Read the [path](golden-path.md).') },
      },
    },
  ],
  [
    'a bare file name whose entries all give the same new name',
    edit('docs/a.md', ['The record lives in meting.mjs.'], ['The record lives in metrics.mjs.']),
  ],
  [
    'the target of a link in an ADR and in a plan',
    {
      base: {
        'docs/template/adr/0001-x.md': lines('See [the cage](../../../scripts/kit/kooi.mjs).'),
        'docs/plans/p.md': lines('See [the cage](../../scripts/kit/kooi.mjs).'),
        'scripts/kit/kooi.mjs': TARGET,
      },
      change: {
        move: [['scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs']],
        write: {
          'docs/template/adr/0001-x.md': lines('See [the cage](../../../scripts/kit/cage.mjs).'),
          'docs/plans/p.md': lines('See [the cage](../../scripts/kit/cage.mjs).'),
        },
      },
    },
  ],
  [
    'a script name after pnpm and pnpm run, in Markdown and in a shell script',
    {
      base: {
        'docs/a.md': lines('Run `pnpm meting` or pnpm run meting --json.'),
        'run.sh': lines('#!/bin/sh', 'pnpm meting --json', 'pnpm check:catalogus'),
      },
      change: {
        write: {
          'docs/a.md': lines('Run `pnpm metrics` or pnpm run metrics --json.'),
          'run.sh': lines('#!/bin/sh', 'pnpm metrics --json', 'pnpm check:catalog'),
        },
      },
    },
  ],
  [
    'a script name as a key of scripts in package.json',
    edit(
      'package.json',
      ['{', '  "scripts": {', '    "meting": "node scripts/kit/kooi.mjs"', '  }', '}'],
      ['{', '  "scripts": {', '    "metrics": "node scripts/kit/cage.mjs"', '  }', '}'],
    ),
  ],
  [
    'a script name with a colon as a whole string and as a code span',
    {
      base: {
        'src/x.mjs': lines("export const lesson = 'issue:leerpunt';"),
        'docs/a.md': lines('The check `check:catalogus` runs in CI.'),
      },
      change: {
        write: {
          'src/x.mjs': lines("export const lesson = 'issue:lesson';"),
          'docs/a.md': lines('The check `check:catalog` runs in CI.'),
        },
      },
    },
  ],
  [
    'an environment name as a whole word',
    {
      base: {
        'run.sh': lines('#!/bin/sh', 'export RAILS_ANKER="$1"', 'echo "${RAILS_ANKER}"'),
        'docs/a.md': lines('The loader sets RAILS_ANKER.'),
      },
      change: {
        write: {
          'run.sh': lines('#!/bin/sh', 'export RAILS_ANCHOR="$1"', 'echo "${RAILS_ANCHOR}"'),
          'docs/a.md': lines('The loader sets RAILS_ANCHOR.'),
        },
      },
    },
  ],
  [
    'an old code name in a code span under a directory scope and under a file scope',
    {
      base: {
        'docs/template/specs/one.md': lines('`aantalRegels` calls `leesDoel(x)`.'),
        'docs/template/specs/two.md': lines('`aantalRegels` is a number.'),
      },
      change: {
        write: {
          'docs/template/specs/one.md': lines('`lineCount` calls `readTarget(x)`.'),
          'docs/template/specs/two.md': lines('`lineCount` is a number.'),
        },
      },
    },
  ],
  [
    'an old name that stays beside a replaced one',
    edit(
      'docs/a.md',
      ['Now scripts/kit/kooi.mjs, before that scripts/kit/kooi.mjs.'],
      ['Now scripts/kit/cage.mjs, before that scripts/kit/kooi.mjs.'],
    ),
  ],
  [
    'a text that Prettier breaks over lines after the longer name',
    edit(
      'src/x.mjs',
      [`export const list = ['rails/hooks/lib/rolhek.mjs', '${'a'.repeat(63)}'];`],
      ['export const list = [', "  'rails/hooks/lib/role-gate.mjs',", `  '${'a'.repeat(63)}',`, '];'],
    ),
  ],
  [
    'a path in .kit/floor.json',
    edit('.kit/floor.json', ['{ "tests": ["scripts/kit/kooi.mjs"] }'], ['{ "tests": ["scripts/kit/cage.mjs"] }']),
  ],
  [
    'a file that holds both names of an entry and keeps them, while another entry is replaced in it',
    edit(
      'docs/a.md',
      ['Both RAILS_ANKER and RAILS_ANCHOR: scripts/kit/kooi.mjs.'],
      ['Both RAILS_ANKER and RAILS_ANCHOR: scripts/kit/cage.mjs.'],
    ),
  ],
];

describe('english-conversion-names/AC-1: a paths commit with only permitted replacements is green', () => {
  test.each(GREEN)('english-conversion-names/AC-1: %s', (_name, scenario) => {
    const result = paths(scenario);
    expect(result.status, result.output).toBe(0);
  });
});

/** The case, the file the output must name, and the scenario. */
const RED: [string, string, Scenario][] = [
  ['a word of prose', 'docs/a.md', edit('docs/a.md', ['The old path.'], ['The new path.'])],
  [
    'a replacement and one more changed word',
    'docs/a.md',
    edit('docs/a.md', ['Run scripts/kit/kooi.mjs now.'], ['Run scripts/kit/cage.mjs later.']),
  ],
  [
    'a move without an entry',
    'scripts/kit/elsewhere.mjs',
    {
      base: { 'scripts/kit/loose.mjs': TARGET },
      change: { move: [['scripts/kit/loose.mjs', 'scripts/kit/elsewhere.mjs']] },
    },
  ],
  [
    'a move of a mapped file to another name',
    'scripts/kit/kennel.mjs',
    {
      base: { 'scripts/kit/kooi.mjs': TARGET },
      change: { move: [['scripts/kit/kooi.mjs', 'scripts/kit/kennel.mjs']] },
    },
  ],
  [
    'an import that names another file',
    'rails/hooks/entry.mjs',
    edit('rails/hooks/entry.mjs', ["import './lib/meting.mjs';"], ["import './metrics.mjs';"]),
  ],
  [
    'an import with a permitted text that resolved to a file that is not moved',
    'src/b/use.ts',
    among({ 'src/b/kooi.mjs': TARGET }, edit('src/b/use.ts', ["import './kooi.mjs';"], ["import './cage.mjs';"])),
  ],
  [
    'an import that changes while its target is not moved',
    'rails/hooks/entry.mjs',
    among(
      { 'rails/hooks/lib/rolhek.mjs': TARGET },
      edit('rails/hooks/entry.mjs', ["import './lib/rolhek.mjs';"], ["import './lib/role-gate.mjs';"]),
    ),
  ],
  [
    'a link that changes while its target is not moved',
    'docs/index.md',
    among({ 'docs/gouden-pad.md': '# Path\n' }, edit('docs/index.md', ['[a](gouden-pad.md)'], ['[a](golden-path.md)'])),
  ],
  [
    'an unchanged import in a file that moves, which then names another file',
    'src/shell/use.ts',
    {
      base: { 'src/schil/use.ts': lines("import './y.ts';"), 'src/schil/y.ts': TARGET, 'src/shell/y.ts': TARGET },
      change: { move: [['src/schil/use.ts', 'src/shell/use.ts']] },
    },
  ],
  [
    'a link that resolved to a file that is not moved',
    'docs/sub/x.md',
    among(
      {
        'docs/sub/gouden-pad.md': '# Own\n',
        'docs/gouden-pad.md': '# Path\n',
      },
      edit('docs/sub/x.md', ['[a](gouden-pad.md)'], ['[a](golden-path.md)']),
    ),
  ],
  [
    'a bare file name whose entries give different new names',
    'docs/a.md',
    edit('docs/a.md', ['See oud.ts.'], ['See new.ts.']),
  ],
  [
    'a file name that is only the end of a longer name',
    'docs/a.md',
    edit('docs/a.md', ['See old-kooi.mjs.'], ['See old-cage.mjs.']),
  ],
  [
    'an old code name outside a code span',
    'docs/template/specs/one.md',
    edit('docs/template/specs/one.md', ['The aantalRegels value.'], ['The lineCount value.']),
  ],
  [
    'an old code name outside its directory scope',
    'docs/other.md',
    edit('docs/other.md', ['`aantalRegels`'], ['`lineCount`']),
  ],
  [
    'an old code name outside its file scope',
    'docs/template/specs/two.md',
    edit('docs/template/specs/two.md', ['`leesDoel`'], ['`readTarget`']),
  ],
  [
    'an old code name in a code file',
    'src/x.mjs',
    edit('src/x.mjs', ['export const aantalRegels = 1;'], ['export const lineCount = 1;']),
  ],
  [
    'a key of a JSON file that equals a script name',
    'data.json',
    edit('data.json', ['{ "meting": 1 }'], ['{ "metrics": 1 }']),
  ],
  [
    'a key of package.json outside scripts',
    'package.json',
    edit('package.json', ['{ "config": { "meting": 1 } }'], ['{ "config": { "metrics": 1 } }']),
  ],
  [
    'a job name that equals a script name',
    'ci.yml',
    edit('ci.yml', ['jobs:', '  meting:', '    runs-on: x'], ['jobs:', '  metrics:', '    runs-on: x']),
  ],
  [
    'a label that equals a part of a script name',
    'issue.yml',
    edit('issue.yml', ['labels: [leerpunt]'], ['labels: [lesson]']),
  ],
  [
    'a parser word without a colon that equals a script name',
    'src/x.mjs',
    edit('src/x.mjs', ["export const word = 'meting';"], ["export const word = 'metrics';"]),
  ],
  [
    'a code span with a script name without a colon',
    'docs/a.md',
    edit('docs/a.md', ['The `meting` hook.'], ['The `metrics` hook.']),
  ],
  [
    'a longer script name that has no entry',
    'docs/a.md',
    edit('docs/a.md', ['Run pnpm meting:tokens.'], ['Run pnpm metrics:tokens.']),
  ],
  [
    'a list with both names that loses the old one',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const labels = ['leerpunt', 'lesson'];"],
      ["export const labels = ['lesson', 'lesson'];"],
    ),
  ],
  [
    'an environment name in a file that holds both',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const names = ['RAILS_ANKER', 'RAILS_ANCHOR'];"],
      ["export const names = ['RAILS_ANCHOR', 'RAILS_ANCHOR'];"],
    ),
  ],
  [
    'a script name in a file that holds both',
    'docs/a.md',
    edit('docs/a.md', ['pnpm meting and pnpm metrics'], ['pnpm metrics and pnpm metrics']),
  ],
  [
    'a path in a file that holds the old and the new path',
    'gates.json',
    edit(
      'gates.json',
      ['["scripts/kit/kooi.mjs", "scripts/kit/cage.mjs"]'],
      ['["scripts/kit/cage.mjs", "scripts/kit/cage.mjs"]'],
    ),
  ],
  [
    'a whole path in a file that holds the bare new name',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const names = ['scripts/kit/kooi.mjs', 'cage.mjs'];"],
      ["export const names = ['scripts/kit/cage.mjs', 'cage.mjs'];"],
    ),
  ],
  [
    'a bare name in a file that holds the whole new path',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const names = ['kooi.mjs', 'scripts/kit/cage.mjs'];"],
      ["export const names = ['cage.mjs', 'scripts/kit/cage.mjs'];"],
    ),
  ],
  [
    'a whole path in a file that holds a bare new name of several entries',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const names = ['meting.mjs', 'metrics.mjs', 'scripts/kit/meting.mjs'];"],
      ["export const names = ['meting.mjs', 'metrics.mjs', 'scripts/kit/metrics.mjs'];"],
    ),
  ],
  [
    'a whole path whose file stays where it is',
    'docs/a.md',
    among(
      { 'scripts/kit/kooi.mjs': TARGET },
      edit('docs/a.md', ['Run scripts/kit/kooi.mjs.'], ['Run scripts/kit/cage.mjs.']),
    ),
  ],
  [
    'a partial path of another file',
    'docs/a.md',
    among({ 'src/b/kooi.mjs': TARGET }, edit('docs/a.md', ['See b/kooi.mjs.'], ['See b/cage.mjs.'])),
  ],
  [
    'a bare name that a file without an entry has too',
    'docs/a.md',
    among(
      { 'docs/specs/gouden-pad.md': lines('# Spec') },
      edit('docs/a.md', ['See the spec `gouden-pad.md`.'], ['See the spec `golden-path.md`.']),
    ),
  ],
  [
    'a tail that a file without an entry has too',
    'docs/a.md',
    among({ 'starter/lib/rolhek.mjs': TARGET }, edit('docs/a.md', ['See lib/rolhek.mjs.'], ['See lib/role-gate.mjs.'])),
  ],
  [
    'an environment name that is only part of a word',
    'src/x.mjs',
    edit('src/x.mjs', ['export const MY_RAILS_ANKER = 1;'], ['export const MY_RAILS_ANCHOR = 1;']),
  ],
  ['an environment name with a letter behind it', 'docs/a.md', edit('docs/a.md', ['RAILS_ANKERS'], ['RAILS_ANCHORS'])],
  [
    'another order of imports beside a permitted replacement',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["import './a.mjs';", "import './b.mjs';", "export const p = 'scripts/kit/kooi.mjs';"],
      ["import './b.mjs';", "import './a.mjs';", "export const p = 'scripts/kit/cage.mjs';"],
    ),
  ],
  [
    'a short flag that becomes a long one',
    'run.sh',
    edit('run.sh', ['#!/bin/sh', 'node scripts/kit/kooi.mjs -x'], ['#!/bin/sh', 'node scripts/kit/cage.mjs --x']),
  ],
  [
    'other spaces inside a string beside a permitted replacement',
    'src/x.mjs',
    edit(
      'src/x.mjs',
      ["export const p = 'scripts/kit/kooi.mjs';", "export const t = 'one two';"],
      ["export const p = 'scripts/kit/cage.mjs';", "export const t = 'one  two';"],
    ),
  ],
  [
    'a path in the prose of an ADR',
    'docs/template/adr/0001-x.md',
    edit('docs/template/adr/0001-x.md', ['We added scripts/kit/kooi.mjs.'], ['We added scripts/kit/cage.mjs.']),
  ],
  [
    'the label of a link in an ADR',
    'docs/template/adr/0001-x.md',
    {
      base: {
        'scripts/kit/kooi.mjs': TARGET,
        'docs/template/adr/0001-x.md': lines('[scripts/kit/kooi.mjs](../../../scripts/kit/kooi.mjs)'),
      },
      change: {
        move: [['scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs']],
        write: { 'docs/template/adr/0001-x.md': lines('[scripts/kit/cage.mjs](../../../scripts/kit/cage.mjs)') },
      },
    },
  ],
  [
    'a path in the prose of a plan',
    'docs/plans/p.md',
    edit('docs/plans/p.md', ['We added scripts/kit/kooi.mjs.'], ['We added scripts/kit/cage.mjs.']),
  ],
  [
    'a script name in the prose of an ADR',
    'docs/template/adr/0001-x.md',
    edit('docs/template/adr/0001-x.md', ['Run pnpm meting.'], ['Run pnpm metrics.']),
  ],
  [
    'an environment name in the prose of an ADR',
    'docs/template/adr/0001-x.md',
    edit('docs/template/adr/0001-x.md', ['The loader sets RAILS_ANKER.'], ['The loader sets RAILS_ANCHOR.']),
  ],
  [
    'a script name with a colon as a key of a JSON file',
    'data.json',
    edit('data.json', ['{ "check:catalogus": 1 }'], ['{ "check:catalog": 1 }']),
  ],
  [
    'a script name with a colon as a string in a JSON file',
    'data.json',
    edit('data.json', ['{ "name": "issue:leerpunt" }'], ['{ "name": "issue:lesson" }']),
  ],
  [
    'a script name with a colon as a key of a YAML file',
    'ci.yml',
    edit('ci.yml', ["'check:catalogus': 1"], ["'check:catalog': 1"]),
  ],
  [
    'a script name with a colon as a string in a YAML file',
    'ci.yml',
    edit('ci.yml', ["name: 'issue:leerpunt'"], ["name: 'issue:lesson'"]),
  ],
  [
    'an old code name in a fenced block',
    'docs/template/specs/one.md',
    edit(
      'docs/template/specs/one.md',
      ['```ts', 'const aantalRegels = 1;', '```'],
      ['```ts', 'const lineCount = 1;', '```'],
    ),
  ],
  [
    'an old code name as a flag in a code span',
    'docs/template/specs/one.md',
    edit('docs/template/specs/one.md', ['`--aantalRegels`'], ['`--lineCount`']),
  ],
  [
    'an old code name as part of a longer word in a code span',
    'docs/template/specs/one.md',
    edit('docs/template/specs/one.md', ['`max-aantalRegels`'], ['`max-lineCount`']),
  ],
  [
    'another change in .kit/floor.json',
    '.kit/floor.json',
    edit('.kit/floor.json', ['{ "tests": 2 }'], ['{ "tests": 1 }']),
  ],
  [
    'a removed test in a moved test file',
    'scripts/kit/cage.mjs',
    {
      base: { 'scripts/kit/kooi.mjs': lines('export const a = 1;', 'export const b = 2;', 'export const c = 3;') },
      change: {
        move: [['scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs']],
        write: { 'scripts/kit/cage.mjs': lines('export const a = 1;', 'export const b = 2;') },
      },
    },
  ],
];

describe('english-conversion-names/AC-2: a paths commit with any other difference is red and names the file', () => {
  test.each(RED)('english-conversion-names/AC-2: %s', (_name, named, scenario) => {
    const result = paths(scenario);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(`${result.sha} ${named} `);
  });

  test('english-conversion-names/AC-2: a test file that moves and loses a case is red by its inventory', () => {
    const result = paths({
      base: { 'test/kooi.test.ts': lines("test('a', () => {});", "test('b', () => {});") },
      change: {
        move: [['test/kooi.test.ts', 'test/cage.test.ts']],
        write: { 'test/cage.test.ts': lines("test('a', () => {});") },
      },
    });
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(`${result.sha} test/cage.test.ts A2: tests: 2 -> 1`);
  });

  test('english-conversion-names/AC-2: a removed test is red', () => {
    const result = paths(
      edit('test/a.test.ts', ["test('a', () => {});", "test('b', () => {});"], ["test('a', () => {});"]),
    );
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(`${result.sha} test/a.test.ts `);
  });
});

const MOVE: Change = { move: [['scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs']] };
const ENTRY = file('scripts/kit/kooi.mjs', 'scripts/kit/cage.mjs');
const mapText = (entries: RenameEntry[]): string => `${JSON.stringify({ version: 1, entries }, null, 2)}\n`;

/** A repository whose `origin/main` has an empty map and the file to move. */
const unmapped = (): string => repository({ 'scripts/kit/kooi.mjs': TARGET }, []);
const addEntry = (dir: string): string =>
  commit(dir, { write: { '.kit/rename-map.json': mapText([ENTRY]) } }, 'Invariance: none: the map');

describe('english-conversion-names/AC-4: the entries come from the merge-base with origin/main', () => {
  test('english-conversion-names/AC-4: an entry that the merge-base already has counts', () => {
    const result = paths({ base: { 'scripts/kit/kooi.mjs': TARGET }, change: MOVE });
    expect(result.status, result.output).toBe(0);
  });

  test('english-conversion-names/AC-4: an entry added by an earlier commit of the branch does not count', () => {
    const dir = unmapped();
    addEntry(dir);
    const sha = commit(dir, MOVE, 'Invariance: paths: rename');
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${sha} scripts/kit/cage.mjs `);
  });

  test('english-conversion-names/AC-4: also not when the range starts after the commit that added it', () => {
    const dir = unmapped();
    addEntry(dir);
    const added = rev(dir);
    commit(dir, MOVE, 'Invariance: paths: rename');
    const run = runCli(dir, `${added}..${rev(dir)}`);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-names/AC-4: an entry added in the same commit as the move does not count', () => {
    const dir = unmapped();
    const sha = commit(
      dir,
      { ...MOVE, write: { '.kit/rename-map.json': mapText([ENTRY]) } },
      'Invariance: paths: rename',
    );
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${sha} scripts/kit/cage.mjs paths: not a pure mapped rename`);
  });

  test('english-conversion-names/AC-4: an entry that origin/main got after the merge-base does not count', () => {
    const dir = unmapped();
    const base = rev(dir);
    addEntry(dir);
    git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, undefined, 'reset', '-q', '--hard', base);
    commit(dir, MOVE, 'Invariance: paths: rename');
    const run = runCli(dir, `${base}..${rev(dir)}`);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-names/AC-4: without origin/main no entry counts', () => {
    const dir = makeRepo({ ...CONFIG, 'scripts/kit/kooi.mjs': TARGET }, [ENTRY]);
    commit(dir, MOVE, 'Invariance: paths: rename');
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).not.toBe(0);
  });
});
