import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { expectAbsent } from '../support/absence';
import {
  docsShrink,
  docsViolations,
  HEADINGS_MINI,
  HEADINGS_FULL,
  specHeadingsViolations,
} from '../../scripts/kit/check-docs.mjs';

// Spec spec-koppen (docs/template/specs/spec-koppen.md), tests before the build. Entry: `docsShrink(dir)` (strict
// channel) in a temporary git repo with `refs/remotes/origin/main` as base and the worktree (tracked) as head, plus
// the pure `specHeadingsViolations({ file, text, oud })`. Keys: `docs:<bestand>:kop-ontbreekt:<kop>` and
// `...:kop-leeg:<kop>` (<bestand> is the path of the spec, as with `docs:<bestand>:status-gebouwd`).
const root = path.resolve(import.meta.dirname, '../..');
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function write(dir: string, files: Record<string, string>) {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

const SPEC = 'docs/template/specs/x.md';
// A list of its own on purpose: the test must not move along with the export (AC-5 tests that separately).
const COMPLETE = [
  'Doel',
  'Rollen en wie wat ziet',
  'Datawijzigingen (met grants)',
  'Routes en foutcodes',
  'Koppeling',
  'Kopieer de vorm van',
  'Hergebruik en UX',
  'Acceptatiecriteria',
  'Randgevallen',
  'Raakt ook',
  'Buiten scope',
  'Testplan',
  'Open vragen',
];
const MINI = [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Kopieer de vorm van',
  'Acceptatiecriteria',
  'Hergebruik en UX',
  'Datawijzigingen (met grants)',
  'Open vragen',
];
const AC1 = '- **x/AC-1** — Does something. Toets: `test/x.test.ts`';

type Options = {
  headings?: readonly string[];
  mini?: boolean;
  ac?: string;
  status?: string;
  content?: Record<string, string>;
};

/** A spec with the given headings, each with content (unless `content` says otherwise). */
function text({
  headings = COMPLETE,
  mini = false,
  ac = AC1,
  status = 'voorstel',
  content = {},
}: Options = {}): string {
  const heading = (name: string) =>
    `## ${name}\n\n${name === 'Acceptatiecriteria' ? ac : (content[name] ?? 'Content.')}\n`;
  return `---\nstatus: ${status}\nnamespace: x\n${mini ? 'sjabloon: mini\n' : ''}---\n\n# X\n\n${headings.map(heading).join('\n')}`;
}

/** A repo with `base` committed as origin/main and then `head` in the worktree (tracked, not committed). */
function repo(base: Record<string, string>, head: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'spec-koppen-'));
  dirs.push(dir);
  write(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    ...base,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(dir, head);
  git(dir, 'add', '-A');
  return dir;
}

const OMIT = /\blaat\b[^.!?\n]*\bweg\b/i;

/** spec-koppen/AC-5: "weglaten" only as "nooit weglaten" and no "laat ... weg" (shared by the agent and skill tests). */
function noOmission(content: string): void {
  expectAbsent(content, /(?<!nooit )weglaten/i, {
    recognizes: ['weglaten', 'Je mag weglaten', 'altijd weglaten'],
    allows: ['nooit weglaten', 'Nooit weglaten'],
  });
  expectAbsent(content, OMIT, {
    recognizes: ['laat je weg', 'Laat de kop weg', 'laat het weg'],
    allows: ['laat `goedgekeurd` toe. Weg is kort', 'laat de kop staan'],
  });
}
const HEADING_KEY = /:kop-(?:ontbreekt|leeg):/;

async function keys(dir: string): Promise<string[]> {
  return (await docsShrink(dir)).map((violation) => violation.key).filter((key) => HEADING_KEY.test(key));
}

const missing = (heading: string, file = SPEC) => `docs:${file}:kop-ontbreekt:${heading}`;
const empty = (heading: string, file = SPEC) => `docs:${file}:kop-leeg:${heading}`;

function pure(text: string, old: string | null = null, file = SPEC): string[] {
  return specHeadingsViolations({ file, text, old })
    .map((violation) => violation.key)
    .sort();
}

describe('spec-koppen: AC-1 a missing heading', { timeout: 60_000 }, () => {
  test('spec-koppen/AC-1: a new spec without a heading of the full template is red, with spec and heading in the message', async () => {
    const without = COMPLETE.filter((heading) => heading !== 'Koppeling');
    const dir = repo({}, { [SPEC]: text({ headings: without }) });
    expect(await keys(dir)).toEqual([missing('Koppeling')]);
    const message = (await docsShrink(dir)).find((violation) => violation.key === missing('Koppeling'))?.message ?? '';
    expect(message).toContain(SPEC);
    expect(message).toContain('Koppeling');
    expect(message).toContain('n/a — reason');
  });

  test('spec-koppen/AC-1: every missing heading gets its own violation and a complete spec is green', async () => {
    const dir = repo({}, { [SPEC]: text({ headings: ['Doel', 'Acceptatiecriteria'] }) });
    const expected = COMPLETE.filter((heading) => heading !== 'Doel' && heading !== 'Acceptatiecriteria').map(
      (heading) => missing(heading),
    );
    expect((await keys(dir)).sort()).toEqual(expected.sort());
    expect(await keys(repo({}, { [SPEC]: text() }))).toEqual([]);
  });

  test('spec-koppen/AC-1: a mini spec is checked against the mini headings, a heading only of the full template may be missing', async () => {
    expect(await keys(repo({}, { [SPEC]: text({ headings: MINI, mini: true }) }))).toEqual([]);
    const withoutQuestions = MINI.filter((heading) => heading !== 'Open vragen');
    const red = repo({}, { [SPEC]: text({ headings: withoutQuestions, mini: true }) });
    expect(await keys(red)).toEqual([missing('Open vragen')]);
    // Without `sjabloon: mini` the same text is a full spec: then headings are missing.
    const asFull = await keys(repo({}, { [SPEC]: text({ headings: MINI }) }));
    expect(asFull).toContain(missing('Koppeling'));
    expect(asFull).toContain(missing('Randgevallen'));
  });

  test('spec-koppen/AC-1: a heading counts as a line `## <kop>` with optional whitespace after it, capitals and extra text do not count', () => {
    const fullPath = text();
    expect(pure(fullPath.replace('## Doel\n', '## Doel  \n'))).toEqual([]);
    expect(pure(fullPath.replace('## Doel\n', '## Doel\t\n'))).toEqual([]);
    expect(pure(fullPath.replace('## Doel\n', '## Doel and scope\n'))).toEqual([missing('Doel')]);
    expect(pure(fullPath.replace('## Doel\n', '## doel\n'))).toEqual([missing('Doel')]);
    expect(pure(fullPath.replace('## Doel\n', '### Doel\n'))).toEqual([missing('Doel')]);
    expect(pure(fullPath.replace('## Doel\n', '#  Doel\n'))).toEqual([missing('Doel')]);
  });

  test('spec-koppen/AC-1: the order does not count and an extra heading is allowed', () => {
    const reversed = text({ headings: [...COMPLETE].reverse() });
    expect(pure(reversed)).toEqual([]);
    expect(pure(text({ headings: [...COMPLETE, 'Own extra heading'] }))).toEqual([]);
  });

  test('spec-koppen/AC-1: a heading with regex characters (parentheses) is compared literally', () => {
    const replaced = text().replace('## Datawijzigingen (met grants)\n', '## Datawijzigingen met grants\n');
    expect(pure(replaced)).toEqual([missing('Datawijzigingen (met grants)')]);
    expect(pure(text().replace('## Datawijzigingen (met grants)\n', '## Datawijzigingen (met grantsX)\n'))).toEqual([
      missing('Datawijzigingen (met grants)'),
    ]);
  });

  test('spec-koppen/AC-1: an untracked new spec counts only after git add', async () => {
    const dir = repo({});
    write(dir, { [SPEC]: text({ headings: ['Doel'] }) });
    expect(await keys(dir)).toEqual([]);
    git(dir, 'add', SPEC);
    expect((await keys(dir)).length).toBe(COMPLETE.length - 1);
  });
});

describe('spec-koppen: AC-2 an empty heading', { timeout: 60_000 }, () => {
  const EMPTY = [
    '',
    '\n\n   \n',
    '<!-- something -->',
    '<!--\nmore\nlines\n-->',
    '<!-- a -->\n\n<!-- b -->',
    'n.v.t.',
    'n.v.t',
    'N.v.t.',
    'n.v.t. —',
    'n.v.t. -',
    'n.v.t.—',
    'n.v.t. –',
    'n.v.t.:',
    'N.v.t',
    '<!-- c -->\nn.v.t.',
  ];
  const CONTENT = [
    'n.v.t. — no database.',
    'n.v.t. no UI',
    '### Subheading\n\nText under a subheading.',
    '| a | b |\n|---|---|',
    '<one sentence>',
    '<!-- c -->\nText',
    'Plain text.',
  ];

  test('spec-koppen/AC-2: a heading without content, with only a comment or with a bare n.v.t. is red', () => {
    const errors = EMPTY.filter((body) => {
      const keysNow = pure(text({ content: { Koppeling: body } }));
      return keysNow.length !== 1 || keysNow[0] !== empty('Koppeling');
    });
    expect(errors).toEqual([]);
  });

  test('spec-koppen/AC-2: n.v.t. with a reason, a subheading with text, a table header or a placeholder count as content', () => {
    const errors = CONTENT.filter((body) => pure(text({ content: { Koppeling: body } })).length > 0);
    expect(errors).toEqual([]);
  });

  test('spec-koppen/AC-2: the last heading of the file without content is empty too', () => {
    const fullPath = text({
      headings: [...COMPLETE.filter((heading) => heading !== 'Open vragen'), 'Open vragen'],
      content: { 'Open vragen': '' },
    });
    expect(pure(fullPath)).toEqual([empty('Open vragen')]);
    expect(pure(`${fullPath.trimEnd()}\n`)).toEqual([empty('Open vragen')]);
  });

  test('spec-koppen/AC-2: an empty heading in a new spec gives the key kop-leeg through docsShrink, with spec and heading in the message', async () => {
    const dir = repo({}, { [SPEC]: text({ content: { Testplan: '<!-- later -->' } }) });
    expect(await keys(dir)).toEqual([empty('Testplan')]);
    const message = (await docsShrink(dir)).find((violation) => violation.key === empty('Testplan'))?.message ?? '';
    expect(message).toContain(SPEC);
    expect(message).toContain('Testplan');
  });

  test('spec-koppen/AC-2: a missing and an empty heading in one spec each give their own key', () => {
    const without = COMPLETE.filter((heading) => heading !== 'Koppeling');
    expect(pure(text({ headings: without, content: { 'Buiten scope': 'n.v.t.' } }))).toEqual(
      [missing('Koppeling'), empty('Buiten scope')].sort(),
    );
  });
});

describe('spec-koppen: AC-3 new or changed', { timeout: 60_000 }, () => {
  const WITHOUT = COMPLETE.filter((heading) => heading !== 'Koppeling' && heading !== 'Testplan');
  const OLD = text({ headings: WITHOUT, content: { Doel: 'See [the explanation](docs/a.md).' } });

  test('spec-koppen/AC-3: an unchanged existing spec that misses headings gives no message', async () => {
    expect(await keys(repo({ [SPEC]: OLD }))).toEqual([]);
    expect(pure(OLD, OLD)).toEqual([]);
  });

  test('spec-koppen/AC-3: an existing spec with a changed AC item of its own is red for every missing heading', async () => {
    const now = text({
      headings: WITHOUT,
      ac: '- **x/AC-1** — Does something else. Toets: `test/x.test.ts`',
      content: { Doel: 'See [the explanation](docs/a.md).' },
    });
    const dir = repo({ [SPEC]: OLD }, { [SPEC]: now });
    expect((await keys(dir)).sort()).toEqual([missing('Koppeling'), missing('Testplan')].sort());
    expect(pure(now, OLD)).toEqual([missing('Koppeling'), missing('Testplan')].sort());
  });

  test('spec-koppen/AC-3: a new AC item in an existing spec counts as changed, a changed AC item of another namespace does not', () => {
    const extra = `${AC1}\n- **x/AC-2** — New. Toets: \`test/x.test.ts\``;
    expect(
      pure(text({ headings: WITHOUT, ac: extra, content: { Doel: 'See [the explanation](docs/a.md).' } }), OLD),
    ).toEqual([missing('Koppeling'), missing('Testplan')].sort());
    const foreignOld = text({ headings: WITHOUT, ac: `${AC1}\n- **andere/AC-1** — First.` });
    const foreignNow = text({ headings: WITHOUT, ac: `${AC1}\n- **andere/AC-1** — Then different.` });
    expect(pure(foreignNow, foreignOld)).toEqual([]);
  });

  test('spec-koppen/AC-3: only whitespace or a marker in an AC item is no change (as ac-toets/AC-2)', () => {
    const base = text({ headings: WITHOUT, ac: '- **x/AC-1** — Does something and more. Toets: `test/x.test.ts`' });
    const rearranged = text({
      headings: WITHOUT,
      ac: '- **x/AC-1** — Does something\n  and   more. Toets: `test/x.test.ts` (nieuw)',
    });
    const example = text({
      headings: WITHOUT,
      ac: '- **x/AC-1** (vervallen) — Does something and more. Toets: `test/x.test.ts`',
    });
    expect(pure(rearranged, base)).toEqual([]);
    expect(pure(example, base)).toEqual([]);
  });

  test('spec-koppen/AC-3: changing only a link, path or sentence outside the AC items gives no message', async () => {
    const now = text({
      headings: WITHOUT,
      content: { Doel: 'See [the explanation](docs/b.md) and `src/nieuw.ts`. An extra sentence.' },
    });
    expect(await keys(repo({ [SPEC]: OLD }, { [SPEC]: now }))).toEqual([]);
    expect(pure(now, OLD)).toEqual([]);
  });

  test('spec-koppen/AC-3: a changed set of `## ` lines is red as long as a heading is missing', async () => {
    const withTestPlan = text({
      headings: [...WITHOUT, 'Testplan'],
      content: { Doel: 'See [the explanation](docs/a.md).' },
    });
    const dir = repo({ [SPEC]: OLD }, { [SPEC]: withTestPlan });
    expect(await keys(dir)).toEqual([missing('Koppeling')]);
    // Removing a heading changes the set too.
    const fullPath = text();
    const fewer = text({ headings: COMPLETE.filter((heading) => heading !== 'Testplan') });
    expect(pure(fewer, fullPath)).toEqual([missing('Testplan')]);
    expect(pure(fullPath, fullPath)).toEqual([]);
    // An extra heading changes the set, but gives no violation by itself.
    expect(pure(text({ headings: [...COMPLETE, 'Extra'] }), fullPath)).toEqual([]);
  });

  test('spec-koppen/AC-3: a spec that is only renamed gives no message, a renamed one with a changed AC does', async () => {
    const padding = Array.from(
      { length: 12 },
      (_, i) => `Line ${String(i)} with enough text to count as a rename.`,
    ).join('\n\n');
    const base = text({ headings: WITHOUT, content: { Doel: padding } });
    const old = 'docs/template/specs/oud.md';
    const silent = repo({ [old]: base });
    git(silent, 'mv', old, SPEC);
    expect(await keys(silent)).toEqual([]);
    const changed = repo({ [old]: base });
    git(changed, 'mv', old, SPEC);
    write(changed, { [SPEC]: base.replace('Does something.', 'Does something else.') });
    git(changed, 'add', '-A');
    expect((await keys(changed)).sort()).toEqual([missing('Koppeling'), missing('Testplan')].sort());
  });

  test('spec-koppen/AC-3: a renamed spec without a namespace (ids on the old name) with a changed AC item is red on a missing heading, without an AC change it is not', async () => {
    const oldPath = 'docs/template/specs/oud.md';
    const withoutNs = (does: string) =>
      text({
        headings: WITHOUT,
        ac: `- **oud/AC-1** — ${does}. Toets: \`test/x.test.ts\``,
        content: { Doel: 'See the explanation.' },
      }).replace('namespace: x\n', '');
    const [old, otherwise] = [withoutNs('Does something'), withoutNs('Does something else')];
    const expected = [missing('Koppeling'), missing('Testplan')].map((key) => key).sort();
    const pureKeys = (text: string) =>
      specHeadingsViolations({ file: SPEC, text, old, oldFile: oldPath })
        .map((violation) => violation.key)
        .sort();
    expect(pureKeys(otherwise)).toEqual(expected);
    expect(pureKeys(old)).toEqual([]);
    const padding = Array.from({ length: 12 }, (_, i) => `Line ${String(i)} with enough text to count as a rename.`);
    const [base, baseDiffers] = [old, otherwise].map((t) => t.replace('See the explanation.', padding.join('\n\n')));
    const silent = repo({ [oldPath]: base ?? '' });
    git(silent, 'mv', oldPath, SPEC);
    expect(await keys(silent)).toEqual([]);
    const changed = repo({ [oldPath]: base ?? '' });
    git(changed, 'mv', oldPath, SPEC);
    write(changed, { [SPEC]: baseDiffers ?? '' });
    git(changed, 'add', '-A');
    expect((await keys(changed)).sort()).toEqual(expected);
  });

  test('spec-koppen/AC-3: a spec with status vervallen never gives a message, not even when new', async () => {
    const dir = repo({}, { [SPEC]: text({ headings: ['Doel'], status: 'vervallen' }) });
    expect(await keys(dir)).toEqual([]);
    expect(pure(text({ headings: ['Doel'], status: 'vervallen' }))).toEqual([]);
    expect(pure(text({ headings: ['Doel'], status: 'voorstel' })).length).toBeGreaterThan(0);
  });

  test('spec-koppen/AC-3: files outside SPEC_FILE (_template, _mini, archief, another directory) are not checked', async () => {
    const bare = text({ headings: ['Doel'] });
    const dir = repo(
      {},
      {
        'docs/specs/_template.md': bare,
        'docs/specs/_mini.md': bare,
        'docs/template/specs/archief/y.md': bare,
        'docs/notities.md': bare,
        'docs/specs/sub/z.md': bare,
      },
    );
    expect(await keys(dir)).toEqual([]);
    // A spec in docs/specs/ (app) does count.
    expect((await keys(repo({}, { 'docs/specs/y.md': bare }))).length).toBeGreaterThan(0);
  });

  test('spec-koppen/AC-3: without a merge-base with origin/main the rule checks nothing', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'spec-koppen-'));
    dirs.push(dir);
    write(dir, { [SPEC]: text({ headings: ['Doel'] }) });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'without origin');
    expect(await keys(dir)).toEqual([]);
  });
});

describe('spec-koppen: AC-4 strict channel', { timeout: 60_000 }, () => {
  const bare = () => repo({}, { [SPEC]: text({ headings: COMPLETE.filter((heading) => heading !== 'Koppeling') }) });

  test('spec-koppen/AC-4: the violation comes from docsShrink and not from docsViolations (the baseline)', async () => {
    const dir = bare();
    expect(await keys(dir)).toEqual([missing('Koppeling')]);
    const baseline = (await docsViolations(dir)).map((violation) => violation.key);
    expect(baseline.filter((key) => HEADING_KEY.test(key))).toEqual([]);
  });

  test('spec-koppen/AC-4: pnpm ratchet is red, also after ratchet --update, and the baseline does not get the key', () => {
    const dir = bare();
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, GITHUB_ACTIONS: '' },
      });
    expect(run('--update').status).toBe(0);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(missing('Koppeling'));
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).not.toContain('kop-ontbreekt');
  });
});

describe('spec-koppen: AC-5 the templates', () => {
  const read = (filePath: string) => readFileSync(path.join(root, filePath), 'utf8');
  const headings = (content: string) => [...content.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
  const FULL = ['docs/specs/_template.md', 'scripts/kit/templates/spec.md.tmpl'];
  const ALL = [...FULL, 'docs/specs/_mini.md'];
  // The English name of each Dutch heading, from the pairs of concept `specHeading` (rails/hooks/lib/bilingual.mjs).
  const english = (headingsList: readonly string[]) =>
    headingsList.map((heading) => WORDS.specHeading?.pairs.find(([dutch]) => dutch === heading)?.[1] ?? heading);

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the templates carry the English headings since part Y;
  // the set is compared with the English names of HEADINGS_FULL and HEADINGS_MINI (the lists stay Dutch in the code).
  // AC text holds: the reader reads the heading pair of the shared word table, so the headings are still those lists.
  test('spec-koppen/AC-5: HEADINGS_FULL as a set equals the headings of _template.md and spec.md.tmpl', () => {
    for (const filePath of FULL)
      expect([...new Set(headings(read(filePath)))].sort(), filePath).toEqual(english([...HEADINGS_FULL]).sort());
    expect([...HEADINGS_FULL].sort()).toEqual([...COMPLETE].sort());
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): as above, for the mini template. AC text holds: the
  // English heading is the pair of the Dutch one in the shared word table.
  test('spec-koppen/AC-5: HEADINGS_MINI as a set equals the headings of _mini.md', () => {
    expect([...new Set(headings(read('docs/specs/_mini.md')))].sort()).toEqual(english([...HEADINGS_MINI]).sort());
    expect([...HEADINGS_MINI].sort()).toEqual([...MINI].sort());
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the templates are English; "n.v.t. — reden" becomes
  // "n/a — reason" and English absence assertions stand beside the Dutch ones. AC text holds: "n/a" is the pair of
  // "n.v.t." in the shared word table and the templates still never propose leaving a heading out.
  test('spec-koppen/AC-5: no template says "weglaten", "laat ... weg", "omit" or "leave ... out", each names "n/a — reason"', () => {
    for (const filePath of ALL) {
      const content = read(filePath);
      expectAbsent(content, /weglaten/i, { recognizes: ['weglaten', 'Weglaten'] });
      expectAbsent(content, OMIT, {
        recognizes: ['laat je weg', 'Laat de kop weg', 'laat het weg'],
        allows: ['laat `goedgekeurd` toe. Weg is kort', 'laat de kop staan'],
      });
      expectAbsent(content, /\bomit/i, { recognizes: ['omit', 'Omit', 'You may omit'] });
      expectAbsent(content, /\bleave\b[^.!?\n]*\bout\b/i, {
        recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
        allows: ['leave the heading in place', 'out of scope'],
      });
      expect(content, filePath).toContain('n/a — reason');
    }
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the shared loop is split per file; the agent instruction is English
  // ("n/a — reason" and English absence assertions beside the Dutch ones).
  test('spec-koppen/AC-5 english-conversion-rulebook/AC-14: architect.md names "n/a — reason", says "omit" only as "never omit" and has no "leave ... out"', () => {
    const content = read('.claude/agents/architect.md');
    expect(content).toContain('n/a — reason');
    noOmission(content);
    expectAbsent(content, /(?<!never )\bomit/i, {
      recognizes: ['omit', 'You may omit', 'always omit'],
      allows: ['never omit', 'Never omit'],
    });
    expectAbsent(content, /\bleave\b[^.!?\n]*\bout\b/i, {
      recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
      allows: ['leave the heading in place', 'out of scope'],
    });
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): the spec skill is English ("n/a — reason" and English absence
  // assertions beside the Dutch ones).
  test('spec-koppen/AC-5 english-conversion-rulebook/AC-16: the spec skill names "n/a — reason", says "omit" only as "never omit" and has no "leave ... out"', () => {
    const content = read('.claude/skills/spec/SKILL.md');
    expect(content).toContain('n/a — reason');
    noOmission(content);
    expectAbsent(content, /(?<!never )\bomit/i, {
      recognizes: ['omit', 'You may omit', 'always omit'],
      allows: ['never omit', 'Never omit'],
    });
    expectAbsent(content, /\bleave\b[^.!?\n]*\bout\b/i, {
      recognizes: ['leave it out', 'Leave the heading out', 'leave out'],
      allows: ['leave the heading in place', 'out of scope'],
    });
  });

  // CHANGED (spec-koppen/AC-5, english-conversion-strings/AC-31): the red case renames the English heading and compares
  // with the English names, so it is not green merely because the template is English. AC text holds: the check still
  // sees a template that misses a heading.
  test('spec-koppen/AC-5: the test sees a template that misses a heading or proposes leaving one out', () => {
    const bare = read('docs/specs/_template.md').replace('## Integration', '## Integration and more');
    expect(bare).not.toBe(read('docs/specs/_template.md'));
    expect([...new Set(headings(bare))].sort()).not.toEqual(english([...HEADINGS_FULL]).sort());
  });
});
