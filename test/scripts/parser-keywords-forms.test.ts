// Tests for deel F of docs/template/specs/english-conversion-tools.md (AC-18 as reworked, 2026-12-03): every code form is
// scanned, a frozen Dutch word list decides single words, the words rule is tight, invalid entries are red, and the
// committed keyword file recalls the independent audit. Kept in a sibling file: the older tests stay as they are.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GATES_TEMPLATE } from '../rails/repo-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/parser-keywords.mjs');
const KEYWORDS = '.kit/parser-keywords.json';
const PARSER = 'scripts/kit/parser.mjs';
const RECALL = path.join(import.meta.dirname, 'fixtures/english-conversion/parser-keywords-recall.json');
const RULE_1 = path.join(ROOT, 'test/scripts/fixtures/english-conversion/names/rule-1.json');

interface Entry {
  literal: string;
  file: string;
  class?: string;
}
interface Violation {
  key: string;
  message: string;
}
interface Literal {
  file: string;
  literal: string;
}
interface Mod {
  parserLiterals: (root: string) => Literal[];
  parserKeywordsViolations: (root: string) => Violation[];
}

async function load(): Promise<Mod> {
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['parserLiterals', 'parserKeywordsViolations'])
    expect(typeof mod[name], `parser-keywords.mjs does not export ${name}`).toBe('function');
  return unsafeCast<Mod>(mod, 'shape checked above');
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(source: string, entries: readonly Entry[] | null, file = PARSER): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-forms-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), GATES_TEMPLATE);
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), source);
  if (entries !== null) {
    mkdirSync(path.join(dir, '.kit'), { recursive: true });
    writeFileSync(path.join(dir, KEYWORDS), JSON.stringify({ version: 1, entries }));
  }
  return dir;
}

const found = async (source: string): Promise<string[]> =>
  (await load()).parserLiterals(repo(source, [])).map((hit) => hit.literal);
const notListed = (literal: string): string => `${PARSER}: Dutch parser literal "${literal}" is not in ${KEYWORDS}`;
const entry = (literal: string): Entry => ({ literal, file: PARSER, class: 'document' });

/** Found, red while the keyword file is empty, green once the literals are listed. */
async function expectRedUntilListed(source: string, literals: readonly string[]): Promise<void> {
  const mod = await load();
  expect(await found(source)).toEqual(expect.arrayContaining([...literals]));
  const red = mod.parserKeywordsViolations(repo(source, [])).map((v) => v.message);
  for (const literal of literals) expect(red).toContain(notListed(literal));
  expect(mod.parserKeywordsViolations(repo(source, literals.map(entry)))).toEqual([]);
}

describe('english-conversion-tools/AC-18: the new forms', () => {
  const forms: [string, string, string[]][] = [
    [
      'new RegExp with a string pattern',
      "export const T = new RegExp('Toets:\\\\s+voorstel');\n",
      ['Toets:\\s+voorstel'],
    ],
    [
      'new RegExp with a template pattern: each text part on its own',
      'export const T = (x) => new RegExp(`Toets: ${x} gebouwd`);\n',
      ['Toets: ', ' gebouwd'],
    ],
    [
      'a plain array member used with .includes(x)',
      "const lijst = ['vervallen', 'gebouwd'];\nexport const is = (x) => lijst.includes(x);\n",
      ['vervallen', 'gebouwd'],
    ],
    [
      'a string argument of a helper call, second position',
      "export const s = (text) => sectie(text, 'Open vragen');\n",
      ['Open vragen'],
    ],
    [
      'a string argument of a helper call, first and third position',
      "export const s = (a) => [kies('Open vragen', a), kies(a, a, 'Besluiten')];\n",
      ['Open vragen', 'Besluiten'],
    ],
    ['=== with a Dutch string', "export const g = (s) => s === 'gebouwd';\n", ['gebouwd']],
    ['!== with a Dutch string', "export const g = (s) => s !== 'vervallen';\n", ['vervallen']],
    ['== with a Dutch string', "export const g = (s) => s == 'goedgekeurd';\n", ['goedgekeurd']],
    ['!= with a Dutch string', "export const g = (s) => s != 'geparkeerd';\n", ['geparkeerd']],
    [
      'a case label',
      "export const g = (s) => { switch (s) { case 'vervallen': return 1; default: return 0; } };\n",
      ['vervallen'],
    ],
    ["'onderhoud' in x", "export const g = (x) => 'onderhoud' in x;\n", ['onderhoud']],
    ["x['naam']", "export const g = (x) => x['naam'];\n", ['naam']],
    ['an UPPER_CASE string constant', "export const VRIJSTELLING = 'AC-tekst klopt';\n", ['AC-tekst klopt']],
  ];

  test.each(forms)('english-conversion-tools/AC-18: %s is found and red until listed', async (_name, source, lits) => {
    await expectRedUntilListed(source, lits);
  });
});

describe('english-conversion-tools/AC-18: what is not a parser literal', () => {
  const nots: [string, string][] = [
    ['console.error arguments', "console.error('Toets: voorstel ontbreekt', 'gebouwd');\n"],
    ['lines.push arguments', "const lines = [];\nlines.push('gebouwd', 'vervallen');\n"],
    ['fout(...) arguments', "export const f = () => fout('gebouwd niet gevonden');\n"],
    ['v.fout(...) arguments', "export const f = (v) => v.fout('vervallen');\n"],
    [
      'a string of more than six space-separated parts outside a regex',
      "export const g = (s) => s === 'dit is een lange melding over het voorstel van de eigenaar';\n",
    ],
    ['a lowercase const string', "const status = 'gebouwd';\nexport const g = () => status;\n"],
    ['an identifier property name', 'export const o = { onderhoud: 1 };\nexport const g = (x) => x.onderhoud;\n'],
  ];

  test.each(nots)('english-conversion-tools/AC-18: not a literal: %s', async (_name, source) => {
    expect(await found(source)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a regex literal with more than six parts is still found', async () => {
    const source = 'export const T = /^Toets: een twee drie vier vijf zes zeven/;\n';
    expect(await found(source)).toEqual(['Toets: een twee drie vier vijf zes zeven']);
  });

  // Review finding on #1146: the six-part limit counts per text part around `${…}`, not over the joined template.
  test('english-conversion-tools/AC-18: a template counts per text part, so two short parts are both found', async () => {
    const source = 'export const g = (x, id) => x.startsWith(`Toets: voorstel ${id} Rollen en wie wat ziet`);\n';
    await expectRedUntilListed(source, ['Toets: voorstel ', ' Rollen en wie wat ziet']);
  });

  test('english-conversion-tools/AC-18: a template part of more than six parts is a message; its short part is still scanned', async () => {
    const source =
      'export const g = (x, n) => x.includes(`loopt af op ${n} en dit is een lange melding over het voorstel`);\n';
    expect(await found(source)).toEqual(['loopt af op ']);
  });
});

describe('english-conversion-tools/AC-18: single Dutch words of the frozen list', () => {
  test("english-conversion-tools/AC-18: status.startsWith('deels ') is found and red until listed", async () => {
    await expectRedUntilListed("export const d = (status) => status.startsWith('deels ');\n", ['deels ']);
  });

  test('english-conversion-tools/AC-18: regel.includes of the Dutch change-marker word is found and red until listed', async () => {
    await expectRedUntilListed("export const d = (regel) => regel.includes('GEWIJZIGD');\n", ['GEWIJZIGD']);
  });

  test("english-conversion-tools/AC-18: a camelCase string 'werkmapNegeer' is Dutch through its word werkmap", async () => {
    await expectRedUntilListed("export const d = (cfg) => cfg['werkmapNegeer'];\n", ['werkmapNegeer']);
  });

  test('english-conversion-tools/AC-18: an English single word is not found', async () => {
    expect(await found("export const d = (s) => s.startsWith('draft');\n")).toEqual([]);
  });
});

describe('english-conversion-tools/AC-18: the words rule', () => {
  const check = [entry('Toets:')];

  test('english-conversion-tools/AC-18: a new Dutch word (deels) beside a listed Toets: is red', async () => {
    const source = 'export const T = /^Toets:\\s*(\\S+) \\(deels\\)/;\n';
    const messages = (await load()).parserKeywordsViolations(repo(source, check)).map((v) => v.message);
    expect(messages).toEqual([notListed('Toets:\\s*(\\S+) \\(deels\\)')]);
  });

  test('english-conversion-tools/AC-18: once deels is listed as well, the larger regex is covered', async () => {
    const source =
      "export const T = /^Toets:\\s*(\\S+) \\(deels\\)/;\nexport const U = (s) => s.startsWith('deels ');\n";
    const violations = (await load()).parserKeywordsViolations(repo(source, [...check, entry('deels ')]));
    expect(violations).toEqual([]);
  });

  test('english-conversion-tools/AC-18: /^Toets:\\s*(\\S+)/ next to a listed Toets: stays covered', async () => {
    const source = 'export const T = /^Toets:\\s*(\\S+)/;\n';
    expect((await load()).parserKeywordsViolations(repo(source, check))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-18: invalid entries', () => {
  const source = 'export const T = /^Toets:/;\n';

  test.each([
    ['without class', { literal: 'voorstel', file: PARSER }],
    ['with class foo', { literal: 'voorstel', file: PARSER, class: 'foo' }],
  ])('english-conversion-tools/AC-18: an entry %s is a parser-keywords:invalid: violation', async (_name, bad) => {
    const violations = (await load()).parserKeywordsViolations(repo(source, [entry('Toets:'), bad]));
    const invalid = violations.filter((v) => v.key.startsWith('parser-keywords:invalid:'));
    expect(invalid).toHaveLength(1);
    expect(invalid[0]?.message).toContain(KEYWORDS);
    // The valid entry still counts: Toets: is neither unlisted nor stale.
    expect(violations.filter((v) => v.key.startsWith('parser-keywords:not-listed:'))).toEqual([]);
    expect(violations.filter((v) => v.key.includes('Toets:'))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-18: recall of the independent audit', () => {
  const words = (text: string): string[] =>
    (
      text
        .replaceAll(/\\[a-zA-Z]/g, ' ')
        .replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
        .match(/\p{L}{2,}/gu) ?? []
    ).map((word) => word.toLowerCase());

  test('english-conversion-tools/AC-18: every keyword of the frozen audit is covered by an entry of its file', () => {
    const audit = unsafeCast<{ source: string; files: Record<string, string[]> }>(
      JSON.parse(readFileSync(RECALL, 'utf8')),
      'frozen audit fixture',
    );
    const kit = unsafeCast<{ entries: Entry[] }>(
      JSON.parse(readFileSync(path.join(ROOT, KEYWORDS), 'utf8')),
      'committed kit file',
    );
    // CHANGED (english-conversion-tools/AC-18): the functional-ui.mjs row left the audit with the dead isFunctionalUiSpec
    // (english-conversion-expand D11), one file and two keywords fewer. AC text holds.
    // CHANGED (english-conversion-tools/AC-18): the R-id rename (docs/english-conversion.md) writes R-WORK-09 and
    // R-LAYER-08 in the always-hard list of scripts/kit/schaduw.mjs, so its keywords `work` and `laag` left the audit;
    // `role` stays with the prefix R-ROL-. Two keywords fewer. AC text holds.
    // CHANGED (spec schaduwmodus-weg): shadow mode is removed, so the rows of scripts/kit/schaduw.mjs and
    // scripts/kit/meting-schaduw.mjs (13 keywords) and the keyword `schaduw` of rails/hooks/lib/metrics.mjs,
    // rails/hooks/lib/role-gate.mjs and scripts/kit/metrics.mjs left the audit. Two files and 16 keywords fewer. AC text holds.
    // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the lesson-evidence job is removed, so the row of
    // scripts/kit/leerpunt-bewijs.mjs (3 keywords) and the keywords `beginstand`, `criterium`, `ja` and `nee` of
    // scripts/kit/lesson.mjs left the audit. One file and 7 keywords fewer. AC text holds.
    // CHANGED (spec github-route, ADR 0120, owner decision 2026-12-22): the close script is removed, so its row (2 keywords)
    // left the audit. One file and 2 keywords fewer. AC text holds.
    // CHANGED (spec old-app-route-removed, ADR 0133): the trial copy no longer reads gates.json, so the row of
    // scripts/kit/run-trial.mjs (`onderhoud`) left the audit. One file and 1 keyword fewer. AC text holds.
    // CHANGED (roadmap-removed, ADR 0134): the roadmap gate is removed, so the rows of scripts/kit/check-roadmap.mjs (11
    // keywords) and scripts/kit/roadmap-herijking.mjs (6 keywords) left the audit, and with the reader of the roadmap
    // items the keywords `doorlopend`, `fase`, `now`, `piece`, `out` and `next` of scripts/kit/facts-text.mjs. Two
    // files and 23 keywords fewer. AC text holds.
    // CHANGED (old-app-route-removed, ADR 0133): koppel and repo-instellingen are removed, so the keywords
    // `beschrijving`, `check`, `settings` and `koppel` of scripts/kit/new-app.mjs left the audit. Four
    // keywords fewer. AC text holds.
    // CHANGED (old-app-route-removed, ADR 0133): template:status and app:init are removed, so the rows of
    // scripts/kit/template-status.mjs (4 keywords) and scripts/kit/app-init.mjs (5 keywords) left the audit. Two files and
    // 9 keywords fewer. AC text holds.
    // CHANGED (english-conversion-names, AC-3): the code of rails/hooks/werkstraat.mjs moved to rails/hooks/workflow.mjs, and
    // its keyword `herstel` with it; rails/hooks/lib/check-env.mjs reads the anchor names from objects.mjs, whose row
    // already holds `anker`. One file and 1 keyword fewer. AC text holds.
    // CHANGED (english-conversion-names, rules 3 to 5): these words left the code with the renames: `melding` of the
    // notification module, `schillen` and `twee` of check-shells.mjs, `recepten` of facts.mjs, `gegevens` and `uitslag` of
    // new-app.mjs, `begin` and `eind` of snapshot-from-ci.mjs, the whole row. One file and 8 keywords fewer. AC text holds.
    expect(Object.keys(audit.files)).toHaveLength(47);
    expect(Object.values(audit.files).flat()).toHaveLength(285);
    const missing: string[] = [];
    // CHANGED (english-conversion-tools/AC-18, english-conversion-expand/AC-8): a reader that imports the shared word table (english-conversion-expand,
    // every word pair comes from bilingual.mjs) no longer holds its status words as literals; they count as covered when
    // the entries of bilingual.mjs hold them and the file no longer has them as a quoted literal; AC text holds.
    const TABLE = 'rails/hooks/lib/bilingual.mjs';
    // A reader also counts when it imports (one hop) a relative module that imports the table: facts-sections.mjs takes its
    // statuses from adrStatus in rails/hooks/lib/ac-coverage.mjs.
    const source = (file: string): string => {
      try {
        return readFileSync(path.join(ROOT, file), 'utf8');
      } catch {
        return '';
      }
    };
    const moved = new Map(
      unsafeCast<[string, string][]>(JSON.parse(readFileSync(RULE_1, 'utf8')), 'the renames of phase 8'),
    );
    const importsTable = (file: string): boolean =>
      /from\s+['"][^'"]*rails\/hooks\/lib\/bilingual\.mjs['"]/.test(source(file)) ||
      (file.startsWith('rails/hooks/lib/') && /from\s+['"]\.\/bilingual\.mjs['"]/.test(source(file)));
    const quoted = (file: string, keyword: string): boolean =>
      ["'", '"', '`'].some((quote) => source(file).includes(`${quote}${keyword}${quote}`));
    const usesTable = (file: string): boolean =>
      file !== TABLE &&
      (importsTable(file) ||
        [...source(file).matchAll(/from\s+['"](\.{1,2}\/[^'"]+\.mjs)['"]/g)].some((match) =>
          importsTable(path.posix.join(path.posix.dirname(file), match[1] ?? '')),
        ));
    const coveredBy = (file: string) => kit.entries.filter((e) => e.file === file).flatMap((e) => words(e.literal));
    // CHANGED (english-conversion-names, rule 1): the audit keeps the names of its day, the files have their English names.
    for (const [old, keywords] of Object.entries(audit.files)) {
      const file = moved.get(old) ?? old;
      const covered = new Set([...coveredBy(file), ...(usesTable(file) ? coveredBy(TABLE) : [])]);
      const table = new Set(usesTable(file) ? coveredBy(TABLE) : []);
      for (const keyword of keywords) {
        if (covered.has(keyword) && (!table.has(keyword) || coveredBy(file).includes(keyword))) continue;
        if (table.has(keyword) && !quoted(file, keyword)) continue;
        missing.push(`${file}: ${keyword}`);
      }
    }
    expect(missing).toEqual([]);
  });

  // Audit words that are also English or too common in code to be a Dutch word of the lists. A keyword that holds only
  // such words is Dutch for the scan only through the detector, so it is listed by hand in the keyword file.
  // CHANGED (spec schaduwmodus-weg): `hard` left with the audit row of scripts/kit/schaduw.mjs.
  // CHANGED (roadmap-removed, ADR 0134): `trend` left with the audit row of scripts/kit/roadmap-herijking.mjs.
  // CHANGED (old-app-route-removed, ADR 0133): `in` left with the audit row of scripts/kit/template-status.mjs.
  const ALSO_ENGLISH = ['begin', 'de', 'door', 'en', 'of', 'op', 'open', 'toe'];

  test('english-conversion-tools/AC-18: every audit word is a Dutch word of the lists or a named exception', async () => {
    const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
    expect(typeof mod['dutchWord'], 'parser-keywords.mjs does not export dutchWord').toBe('function');
    const dutchWord = unsafeCast<(word: string) => boolean>(mod['dutchWord'], 'type checked above');
    const audit = unsafeCast<{ files: Record<string, string[]> }>(
      JSON.parse(readFileSync(RECALL, 'utf8')),
      'frozen audit fixture',
    );
    const all = new Set(Object.values(audit.files).flat());
    expect([...all].filter((word) => !dutchWord(word) && !ALSO_ENGLISH.includes(word))).toEqual([]);
    // Every exception is a real audit word that the lists do not hold, so the exception list cannot go stale.
    expect(ALSO_ENGLISH.filter((word) => !all.has(word) || dutchWord(word))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-18: --write and a hand-listed entry', () => {
  test('english-conversion-tools/AC-18: --write keeps a listed entry that occurs but is not Dutch for the scan', () => {
    const dir = repo("export const S = new Set(['hard', 'voorstel']);\n", [
      { literal: 'hard', file: PARSER, class: 'report' },
    ]);
    const result = spawnSync(process.execPath, [MODULE, '--write'], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(0);
    const written = unsafeCast<{ entries: Entry[] }>(
      JSON.parse(readFileSync(path.join(dir, KEYWORDS), 'utf8')),
      'written keyword file',
    );
    expect(written.entries).toContainEqual({ literal: 'hard', file: PARSER, class: 'report' });
    expect(written.entries).toContainEqual({ literal: 'voorstel', file: PARSER, class: 'report' });
  });
});

describe('english-conversion-tools/AC-18: a missing word list is red', () => {
  // The lists are read from the kit root at module load; a copy of the kit without the lists is that root.
  function kitCopy(without: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-kit-'));
    dirs.push(dir);
    for (const part of ['scripts/kit', 'rails/hooks', '.kit', 'docs/glossary.md'])
      cpSync(path.join(ROOT, part), path.join(dir, part), { recursive: true });
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    rmSync(path.join(dir, without), { force: true });
    return dir;
  }

  test.each(['docs/glossary.md', '.kit/parser-dutch-words.json'])(
    'english-conversion-tools/AC-18: a kit without %s gives a parser-keywords:words: violation',
    (missing) => {
      const kit = kitCopy(missing);
      const root = repo('export const T = /^Toets:/;\n', [entry('Toets:')]);
      const script = `import { parserKeywordsViolations } from ${JSON.stringify(
        pathToFileURL(path.join(kit, 'scripts/kit/parser-keywords.mjs')).href,
      )}; console.log(JSON.stringify(parserKeywordsViolations(${JSON.stringify(root)})));`;
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: kit, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      const violations = unsafeCast<Violation[]>(JSON.parse(result.stdout), 'output of the child process');
      expect(violations.length).toBeGreaterThan(0);
      expect(violations.every((v) => v.key.startsWith('parser-keywords:words:'))).toBe(true);
      expect(violations.map((v) => v.message).join('\n')).toContain(path.basename(missing));
    },
  );
});
