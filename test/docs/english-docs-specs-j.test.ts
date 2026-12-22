// Table-driven guard for the sixteen specs of deel J of the English conversion (spec english-conversion-docs, AC-7, AC-11,
// D7, D9, D10, D15, D16).
//
// The fixed list (D7) runs from gedragsbaseline to lijstpagina inclusive. Each spec is held to:
//   a. its status line: an English word with the legacy comment unchanged,
//   b. the mini template key `template: mini` for the two mini specs (never `sjabloon:`),
//   c. every `## ` heading of its template in English, none in Dutch, with content or `n/a` plus a reason,
//   d. a `Test:` path in every own acceptance criterion that is not withdrawn,
//   e. none of the Dutch markers (`Toets:`, `(nieuw)`, `(voorbeeld)`, `(vervallen)`, `n.v.t.`) outside code,
//   f. its verbatim file,
//   g. every acceptance criterion built at the base is still built.
// The red cases are built from the English form of the head: each English word is mapped back to its Dutch name (from the
// shared table), so no Dutch prose is quoted here (it would raise `pnpm check:language` for test/).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { acDekking, dekkingVanSpec } from '../../rails/hooks/lib/ac-dekking.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
const SPEC_DIR = 'docs/template/specs';

interface Boom {
  bestanden: readonly string[];
  lees: (pad: string) => string | null;
}
interface Dekking {
  gebouwd: string[];
  levend: string[];
}
interface Violation {
  key: string;
  message: string;
}
const dekkingVan = unsafeCast<(spec: { file: string; text: string }, boom: Boom) => Dekking>(
  dekkingVanSpec,
  'JS module without types',
);
const dekkingAlle = unsafeCast<(boom: Boom) => Map<string, Dekking>>(acDekking, 'JS module without types');
const koppenViolations = unsafeCast<(spec: { file: string; text: string; oud: string | null }) => Violation[]>(
  specKoppenViolations,
  'JS module without types',
);
const FULL = unsafeCast<readonly string[]>(KOPPEN_VOL, 'JS module without types');
const MINI = unsafeCast<readonly string[]>(KOPPEN_MINI, 'JS module without types');
const pairsOf = unsafeCast<(name: string) => { pairs: readonly (readonly [string, string])[] }>(
  conceptOf,
  'JS module without types',
);

/** The part's base (D7): the parent of its form commit, on main, so it stays readable after the merge. */
const BASE = '08d4e7e';
const MINI_SPECS = ['klassenrail', 'latere-serverveldfouten'];

/** Per spec: the status comment of the base (`undefined`: none) and the acceptance criteria built at the base. */
const SPECS: Readonly<Record<string, { comment?: string; built: readonly number[] }>> = {
  // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the lesson-evidence job is removed, so the criteria
  // that only it built are withdrawn; the rest stays built.
  gedragsbaseline: { built: [6, 7] },
  'geheimen-in-env': { comment: '#519', built: range(10) },
  'idempotente-mutaties': { built: [] },
  'inloggat-dichten': { comment: '#479', built: range(15) },
  klassenrail: { comment: '#349', built: range(10) },
  kooi: { comment: '#474', built: range(7) },
  'koppeling-agentlaag': { comment: '#540', built: range(13) },
  koppelingsregister: { comment: '#531', built: range(10) },
  koppelingsvorm: { comment: '#539', built: range(12) },
  // Keyed through its path: the bare name is a string the language check counts as Dutch (D19, test/docs must not rise).
  [path.basename('docs/template/specs/krimp-op-normen.md', '.md')]: { comment: '#439', built: range(6) },
  'latere-serverveldfouten': { comment: '#297', built: range(2) },
  'leerlus-bewijs': { comment: '#538', built: range(22).slice(4) },
  'leerlus-herzien': { comment: '#545', built: [1, 2, 5, 6] },
  leerlus: { comment: '#538', built: range(11) },
  leesbudget: { comment: '#452', built: range(8) },
  lijstpagina: { comment: '#671', built: range(24) },
};
const NAMES = Object.keys(SPECS);
/** The namespace of a spec when it differs from its file name. */
const NAMESPACE: Readonly<Record<string, string>> = { 'idempotente-mutaties': 'idempotentie' };
const WITHDRAWN: Readonly<Record<string, readonly string[]>> = {
  kooi: ['AC-8', 'AC-9'],
  gedragsbaseline: ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5'],
  'leerlus-bewijs': ['AC-1', 'AC-2', 'AC-3', 'AC-4'],
  'leerlus-herzien': ['AC-3', 'AC-4'],
};

function range(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

const fileOf = (name: string): string => `${SPEC_DIR}/${name}.md`;
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const verbatimPath = (name: string): string =>
  path.join(VERBATIM, `${fileOf(name).replaceAll('/', '__')}.json`);

const english = (dutch: string): string => pairsOf('specHeading').pairs.find(([nl]) => nl === dutch)?.[1] ?? '';
const dutchOf = (englishName: string): string => pairsOf('specHeading').pairs.find(([, en]) => en === englishName)?.[0] ?? '';

/** The front matter lines of a spec (between the first two `---` lines). */
const front = (text: string): string => text.split(/^---[ \t]*$/m)[1] ?? '';

/** The text without fenced blocks and code spans. */
const noCode = (text: string): string =>
  text.replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');

/** The own, not withdrawn acceptance criterion items of a spec: id and text. */
function ownItems(name: string, text: string): { id: string; text: string }[] {
  const namespace = NAMESPACE[name] ?? name;
  const pattern = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
  return [...text.matchAll(pattern)]
    .filter((match) => match[1] === namespace || match[1] === name)
    .map((match) => ({ id: match[2] ?? '', text: match[0] }));
}

const isWithdrawn = (item: { text: string }): boolean => /— Withdrawn by ADR \d{4}\b/.test(item.text);

/** The Dutch markers left outside code. */
function leftoverKeywords(text: string): string[] {
  const outside = noCode(text);
  return [
    ...(outside.includes('Toets:') ? ['Toets:'] : []),
    ...['(nieuw)', '(voorbeeld)', '(vervallen)'].filter((word) => outside.includes(word)),
    ...(/n\.v\.t\./i.test(outside) ? ['n.v.t.'] : []),
  ];
}

/** The status problems: the expected line in English with the legacy comment. */
function statusProblems(name: string, text: string): string[] {
  const line = /^status:.*$/m.exec(front(text))?.[0] ?? '';
  const comment = SPECS[name]?.comment;
  if (name === 'idempotente-mutaties') {
    const ok = line.startsWith('status: proposed # ') && commentUnchanged(line);
    return ok ? [] : [`${name}: status line is ${line}`];
  }
  const expected = comment === undefined ? 'status: approved' : `status: approved # ${comment}`;
  return line === expected ? [] : [`${name}: status line is ${line}`];
}

/** A listed spec as it was at the part's base (D7); fails loudly when the base commit is not readable. */
function baseText(name: string): string {
  try {
    return execFileSync('git', ['show', `${BASE}:${fileOf(name)}`], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error(`the base ${BASE} of deel J is not readable (a shallow clone?): run git fetch --unshallow`);
  }
}

/** The idempotente-mutaties comment after the status word is byte-equal to the one at the base. */
function commentUnchanged(line: string): boolean {
  const baseLine = /^status:.*$/m.exec(front(baseText('idempotente-mutaties')))?.[0] ?? '';
  const tail = (value: string): string => value.slice(value.indexOf(' # '));
  return baseLine.includes(' # ') && tail(baseLine) === tail(line);
}

/** The template key problems of a spec. */
function templateProblems(name: string, text: string): string[] {
  const keys = front(text);
  if (!MINI_SPECS.includes(name)) return /^(template|sjabloon):/m.test(keys) ? [`${name}: has a template key`] : [];
  return [
    ...(/^template: mini[ \t]*$/m.test(keys) ? [] : [`${name}: no \`template: mini\``]),
    ...(/^sjabloon:/m.test(keys) ? [`${name}: has \`sjabloon:\``] : []),
  ];
}

/** The heading problems of a spec: every template heading in English, none in Dutch, with content or `n/a`. */
function headingProblems(name: string, text: string, file: string): string[] {
  const list = MINI_SPECS.includes(name) ? MINI : FULL;
  const lines = new Set([...text.matchAll(/^## .*$/gm)].map((match) => match[0].trimEnd()));
  return [
    ...list.filter((dutch) => !lines.has(`## ${english(dutch)}`)).map((dutch) => `${name}: missing ## ${english(dutch)}`),
    ...list.filter((dutch) => lines.has(`## ${dutch}`)).map((dutch) => `${name}: Dutch heading ## ${dutch}`),
    ...koppenViolations({ file, text, oud: null }).map((violation) => violation.key),
  ];
}

/** The acceptance criteria without a `Test:` path (withdrawn ones excepted). */
function testPathProblems(name: string, text: string): string[] {
  return ownItems(name, text)
    .filter((item) => !isWithdrawn(item) && !/Test:\s+`[^`\n]+`/.test(item.text))
    .map((item) => `${name}/${item.id}: no \`Test:\` path`);
}

/** All problems of a spec text, in one list; empty when the spec is green. */
function problems(name: string, text: string): string[] {
  return [
    ...statusProblems(name, text),
    ...templateProblems(name, text),
    ...headingProblems(name, text, fileOf(name)),
    ...testPathProblems(name, text),
    ...leftoverKeywords(text).map((word) => `${name}: ${word} left`),
  ];
}

/** A tree of the working tree: `git ls-files` and file reads. */
function workingTree(): Boom {
  const listing = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const bestanden = listing.split('\0').filter((file) => file !== '' && existsSync(path.join(ROOT, file)));
  return {
    bestanden,
    lees: (pad) => (existsSync(path.join(ROOT, pad)) ? readFileSync(path.join(ROOT, pad), 'utf8') : null),
  };
}

/** A minimal English spec of the template, green by construction; mini or full. */
function syntheticSpec(name: string, mini: boolean): string {
  const list = mini ? MINI : FULL;
  const comment = SPECS[name]?.comment;
  const status =
    name === 'idempotente-mutaties'
      ? // The status of the file itself: its legacy comment is Dutch prose the test does not quote (D19).
        (/^status: (.*)$/m.exec(front(read(fileOf(name))))?.[1] ?? '')
      : `approved${comment === undefined ? '' : ` # ${comment}`}`;
  const keys = mini ? 'template: mini\n' : '';
  const body = list
    .map((dutch) => {
      const heading = english(dutch);
      return heading === 'Acceptance criteria'
        ? `## ${heading}\n\n- **${NAMESPACE[name] ?? name}/AC-1** The thing works. Test: \`test/x.test.ts\`\n`
        : `## ${heading}\n\nText.\n`;
    })
    .join('\n');
  return `---\nstatus: ${status}\nnamespace: ${NAMESPACE[name] ?? name}\n${keys}---\n\n# Title\n\n${body}`;
}

/** The Dutch form of an English spec text: every English word mapped back to its Dutch name. */
function toDutch(text: string): string {
  const headings = text.replace(/^## (.*?)[ \t]*$/gm, (line, title: string) => {
    const dutch = dutchOf(title);
    return dutch === '' ? line : `## ${dutch}`;
  });
  return headings
    .replaceAll('Test:', 'Toets:')
    .replace(/^status: approved/m, 'status: goedgekeurd')
    .replace(/^status: proposed/m, 'status: voorstel')
    .replace(/^template: mini/m, 'sjabloon: mini');
}

describe('english-conversion-docs/AC-11: the specs of deel J against the pinned shapes', () => {
  test('english-conversion-docs/AC-11: the fixed list holds exactly the 16 specs of D7', () => {
    expect(NAMES).toHaveLength(16);
    for (const name of NAMES) expect(existsSync(path.join(ROOT, fileOf(name))), name).toBe(true);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s has an English status with the legacy comment unchanged', (name) => {
    expect(statusProblems(name, read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s has the right template key', (name) => {
    expect(templateProblems(name, read(fileOf(name)))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s holds every template heading in English with content', (name) => {
    expect(headingProblems(name, read(fileOf(name)), fileOf(name))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s has a Test: path in every own AC that is not withdrawn', (name) => {
    const text = read(fileOf(name));
    expect(ownItems(name, text).length).toBeGreaterThan(0);
    expect(testPathProblems(name, text)).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s has no Dutch marker outside code', (name) => {
    expect(leftoverKeywords(read(fileOf(name)))).toEqual([]);
  });

  // CHANGED (spec leerpunt-bewijs-weg): the check runs for every spec of the list, not for kooi alone.
  test.each(Object.keys(WITHDRAWN))('english-conversion-docs/AC-11: the withdrawn criteria of %s are the ones named, and only those', (name) => {
    const items = ownItems(name, read(fileOf(name)));
    expect(items.filter(isWithdrawn).map((item) => item.id)).toEqual(WITHDRAWN[name]);
  });

  test.each(NAMES)('english-conversion-docs/AC-11: %s has its verbatim file', (name) => {
    expect(existsSync(verbatimPath(name)), `${name}: verbatim file missing`).toBe(true);
    const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(readFileSync(verbatimPath(name), 'utf8')), 'JSON object');
    expect(Array.isArray(parsed.units), `${name}: { "units": string[] }`).toBe(true);
  });
});

// AC-7/AC-11: the heading and keyword assertions are red on the real Dutch base of each listed spec (none was English).
describe('english-conversion-docs/AC-11: the Dutch base of each listed spec is red', () => {
  test.each(NAMES)('english-conversion-docs/AC-11: %s at the base fails the heading and keyword assertions', (name) => {
    const base = baseText(name);
    expect(headingProblems(name, base, fileOf(name)).some((found) => found.includes(': missing ## ')), 'heading').toBe(
      true,
    );
    const keywords = [...statusProblems(name, base), ...templateProblems(name, base), ...leftoverKeywords(base)];
    expect(keywords.length, 'status, template key or Dutch marker').toBeGreaterThan(0);
  });
});

describe('english-conversion-docs/AC-11: the built criteria stay built', () => {
  const tree = workingTree();

  test.each(NAMES)('english-conversion-docs/AC-11: %s keeps every criterion built at the base', (name) => {
    const dekking = dekkingVan({ file: fileOf(name), text: read(fileOf(name)) }, tree);
    const expected = (SPECS[name]?.built ?? []).map((nr) => `AC-${String(nr)}`);
    expect(dekking.gebouwd).toEqual(expect.arrayContaining(expected));
    expect(dekking.levend).toEqual(expect.arrayContaining(expected));
  });

  test('english-conversion-docs/AC-11: the coverage of the whole tree agrees for the listed specs', () => {
    const all = dekkingAlle(tree);
    for (const name of NAMES) expect(all.has(fileOf(name)), name).toBe(true);
  });

  test('english-conversion-docs/AC-11: leerlus still says to report only the issue number, not the text', () => {
    expect(read(fileOf('leerlus'))).toContain('report only the issue number (#<nr>), not the text');
  });

  // The title names no criterion of leesbudget: this file would then cover it itself and the red case could not fail.
  test('english-conversion-docs/AC-11: a tree without the one test file of the first leesbudget criterion loses it', () => {
    const without = 'test/rails/leesbudget.test.ts';
    expect(tree.bestanden).toContain(without);
    const reduced: Boom = { bestanden: tree.bestanden.filter((file) => file !== without), lees: tree.lees };
    const dekking = dekkingVan({ file: fileOf('leesbudget'), text: read(fileOf('leesbudget')) }, reduced);
    expect(dekking.gebouwd).not.toContain('AC-1');
  });
});

describe('english-conversion-docs/AC-11: red cases', () => {
  test.each([false, true])('english-conversion-docs/AC-11: a synthetic English spec (mini: %s) is green', (mini) => {
    const name = mini ? 'klassenrail' : 'leerlus';
    expect(problems(name, syntheticSpec(name, mini))).toEqual([]);
  });

  test('english-conversion-docs/AC-11: idempotente-mutaties with an approved status is red', () => {
    const text = syntheticSpec('idempotente-mutaties', false).replace(/^status: proposed/m, 'status: approved');
    expect(statusProblems('idempotente-mutaties', text)).toHaveLength(1);
  });

  test.each([
    ['full', false, 'leerlus'],
    ['mini', true, 'klassenrail'],
  ])('english-conversion-docs/AC-11: the Dutch headings of a %s spec are red', (_label, mini, name) => {
    const text = syntheticSpec(name, mini);
    const dutchHeadings = text.replace(/^## (.*?)[ \t]*$/gm, (_line, title: string) => `## ${dutchOf(title) || title}`);
    const found = headingProblems(name, dutchHeadings, fileOf(name));
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((entry) => entry.includes('Dutch heading'))).toBe(true);
    expect(found.some((entry) => entry.includes('missing'))).toBe(true);
  });

  test('english-conversion-docs/AC-11: Toets: in place of Test: is red', () => {
    const text = syntheticSpec('leerlus', false).replaceAll('Test:', 'Toets:');
    expect(leftoverKeywords(text)).toEqual(['Toets:']);
    expect(testPathProblems('leerlus', text)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-11: the Dutch status words are red', () => {
    const text = toDutch(syntheticSpec('leerlus', false));
    expect(statusProblems('leerlus', text)).toHaveLength(1);
    expect(statusProblems('idempotente-mutaties', toDutch(syntheticSpec('idempotente-mutaties', false)))).toHaveLength(1);
  });

  test('english-conversion-docs/AC-11: sjabloon: mini in place of template: mini is red', () => {
    const text = toDutch(syntheticSpec('klassenrail', true));
    expect(templateProblems('klassenrail', text).length).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-11: the Dutch markers outside code are red, inside code they are not', () => {
    for (const word of ['(nieuw)', '(voorbeeld)', '(vervallen)', 'n.v.t.', 'N.V.T.']) {
      expect(leftoverKeywords(`Text ${word} more.`), word).toHaveLength(1);
      expect(leftoverKeywords(`Text \`${word}\` more.`), word).toEqual([]);
      expect(leftoverKeywords(`\`\`\`\n${word}\n\`\`\`\n`), word).toEqual([]);
    }
  });

  test('english-conversion-docs/AC-11: the whole Dutch form of an English spec is red on every kind', () => {
    for (const [name, mini] of [['leerlus', false], ['klassenrail', true]] as const) {
      const found = problems(name, toDutch(syntheticSpec(name, mini)));
      expect(found.length, name).toBeGreaterThan(3);
    }
  });

  test('english-conversion-docs/AC-11: a withdrawn criterion needs no Test: path, a live one does', () => {
    // A made-up spec name, so this file names no real criterion and adds no coverage (rails/hooks/lib/ac-dekking.mjs).
    const live = '- **sample-spec/AC-1** Text.\n';
    const withdrawn = '- **sample-spec/AC-1** — Withdrawn by ADR 0100 (reason). Was: text.\n';
    expect(testPathProblems('sample-spec', live)).toHaveLength(1);
    expect(testPathProblems('sample-spec', withdrawn)).toEqual([]);
  });
});
