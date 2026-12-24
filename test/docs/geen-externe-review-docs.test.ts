import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// agent-samenvoegen/AC-11: no external review service in the active workflow. The command from the spec (without the
// fixtures) may only return exceptions 4 and 5 now, verbatim. The search word is assembled, so this file does not find
// itself; it also excludes itself (exception 4). A hit in docs/adr/ or docs/specs/ does not count: those directories
// are not in the command (history stays).
const WOORD = ['co', 'dex'].join('');
const ZICHZELF = 'test/docs/geen-externe-review-docs.test.ts';
const PADEN = [
  'scripts',
  '.claude',
  'README.md',
  'docs/operations',
  'test',
  'src',
  'rails',
  'db',
  'e2e',
  '.github',
  'package.json',
  'AGENTS.md',
  'CLAUDE.md',
  'docs/framework.md',
  'docs/dod.md',
];

// CHANGED (agent-samenvoegen/AC-11, R-TEST-02): exception 1 (the five measurement files) and 2 (step 8 of the skill
// opleveren and the two measurement sentences in the walkthrough) applied "tot de aparte meting-PR". That PR is merged
// (#772, skill #773): every line with the word in those files is a hit.
// CHANGED (templateregime AC-13, ADR 0089 point 5): exception 3 (the heading in test/rails/adr-herzien.test.ts) has lapsed;
// that test file was deleted together with adr-herzien.mjs.
// Exception 5: per line, only what the bot reproduces: in the successor of the old size and sample tests the lines with
// the bot name or the marker. Every other line in that file that names the word is a hit.
// CHANGED (owner approval 2026-11-18, R-TEST-02): the word is no longer in `scripts/`, so the exception for the
// key lines in scripts/kit/check-docs.mjs and the forms with the key, `agentMerge.<woord>` and the absence check are
// gone, with their tests; one test proves that a file outside the exceptions is always a hit.
const BOT_REGEL = new RegExp(`chatgpt-${WOORD}-connector|${WOORD}-review-state`, 'i');
const UITZ5_TESTS = new Set(['test/scripts/pr-merge-omvang-steekproef.test.ts']);
const GEEN_UITZONDERING = [
  'scripts/kit/meting.mjs',
  'scripts/kit/check-docs.mjs',
  'test/rails/leesbudget.test.ts',
  // CHANGED (deliver/AC-9, R-TEST-02): the skill is `deliver`; every file of it.
  '.claude/skills/deliver/SKILL.md',
  '.claude/skills/deliver/pull-request.md',
  '.claude/skills/deliver/landing.md',
  '.claude/skills/deliver/cleanup.md',
  '.claude/skills/deliver/lessons.md',
  'docs/operations/agent-doorloop.md',
];
type Treffer = { bestand: string; regel: number; tekst: string };

// CHANGED (english-conversion-docs/AC-5, D16): a verbatim file of a doc under docs/template/ is a byte-for-byte copy of
// that doc's frozen history (its revision lines); docs/template/ is outside the command, so its copy is too. A verbatim
// file of any other source stays a hit.
const VERBATIM_HISTORY = /^test\/scripts\/fixtures\/english-conversion\/rulebook\/verbatim\/docs__template__[^/]+\.json$/;

// CHANGED (agent-samenvoegen/AC-11, owner approval 2026-12-15, R-TEST-02; AC-tekst klopt): a phase 6 strings fixture keeps, as an
// entry of class `quote`, the exact text of a unit of a frozen snapshot (excluded from the command). The exception is
// as narrow as possible: only the one fixture STRINGS_FIXTURE, and only the `"text"` line of a kept quote entry whose
// `file` is exactly BEVROREN_SNAPSHOT. Every other line of that file (another class, a `file` line, a quote of any
// other file, also one under test/rails/fixtures/) and every other fixture, also another strings fixture, stays a hit.
const STRINGS_FIXTURE = 'test/scripts/fixtures/english-conversion/strings/x.json';
const BEVROREN_SNAPSHOT = 'test/rails/fixtures/padtabel/gates-30cc352.json';
type Citaten = (bestand: string) => ReadonlySet<string>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** The texts of the kept `quote` entries of a frozen snapshot in a parsed strings fixture. */
function bevrorenCitaten(fixture: unknown): Set<string> {
  const kept: unknown[] = isRecord(fixture) && Array.isArray(fixture.kept) ? fixture.kept : [];
  const teksten = kept
    .filter(isRecord)
    .filter((k) => k.class === 'quote' && k.file === BEVROREN_SNAPSHOT)
    .map((k) => k.text)
    .filter((t): t is string => typeof t === 'string');
  return new Set(teksten);
}

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const leesCitaten: Citaten = (bestand) => {
  const json: unknown = JSON.parse(readFileSync(join(REPO, bestand), 'utf8'));
  return bevrorenCitaten(json);
};

/** The decoded string of a line `"text": <string>` (trailing comma allowed), otherwise undefined. */
function tekstRegel(regel: string): string | undefined {
  const romp = regel.trim().replace(/,$/, '');
  if (!romp.startsWith('"text":')) return undefined;
  try {
    const waarde: unknown = JSON.parse(`{${romp}}`);
    return isRecord(waarde) && typeof waarde.text === 'string' ? waarde.text : undefined;
  } catch {
    return undefined;
  }
}

function isBevrorenCitaat(t: Treffer, citaten: Citaten): boolean {
  if (t.bestand !== STRINGS_FIXTURE) return false;
  const tekst = tekstRegel(t.tekst);
  return tekst !== undefined && citaten(t.bestand).has(tekst);
}

/** All hits outside the exceptions. */
function buitenUitzonderingen(treffers: Treffer[], citaten: Citaten = leesCitaten): Treffer[] {
  return treffers.filter((t) => {
    if (t.bestand === ZICHZELF) return false;
    if (VERBATIM_HISTORY.test(t.bestand)) return false; // CHANGED (english-conversion-docs/AC-5)
    if (isBevrorenCitaat(t, citaten)) return false; // CHANGED (agent-samenvoegen/AC-11, owner approval 2026-12-15; AC-tekst klopt)
    if (UITZ5_TESTS.has(t.bestand)) return !BOT_REGEL.test(t.tekst);
    return true;
  });
}

function treffers(): Treffer[] {
  const uit = spawnSync(
    'git',
    ['grep', '--untracked', '-I', '-i', '-n', WOORD, '--', ...PADEN, ':(exclude)test/rails/fixtures'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (uit.status !== 0 && uit.status !== 1) throw new Error(`git grep failed: ${uit.stderr}`);
  return uit.stdout
    .split('\n')
    .filter(Boolean)
    .map((r) => {
      const m = /^([^:]+):(\d+):(.*)$/.exec(r);
      return { bestand: m?.[1] ?? r, regel: Number(m?.[2] ?? 0), tekst: m?.[3] ?? '' };
    });
}

const T = (bestand: string, regel: number, tekst: string): Treffer => ({ bestand, regel, tekst });

describe('agent-samenvoegen/AC-11 the exceptions per line', () => {
  test('a file outside the exceptions is always a hit, also with a line that is or was free elsewhere', () => {
    const vroegerVrij = [`CI red or ${WOORD} findings`, `key: 'docs:agentMerge.${WOORD}',`, `'chatgpt-${WOORD}-connector[bot]'`];
    const treffers = GEEN_UITZONDERING.flatMap((b) => vroegerVrij.map((tekst, i) => T(b, i + 1, tekst)));
    expect(buitenUitzonderingen(treffers)).toEqual(treffers);
  });

  test('exception 5: the bot name and the marker in the sample file are free, another line is not', () => {
    const steekproef = 'test/scripts/pr-merge-omvang-steekproef.test.ts';
    const bot = T(steekproef, 7, `const BOT = 'chatgpt-${WOORD}-connector[bot]';`);
    const marker = T(steekproef, 8, `const MARKER = '<!-- ${WOORD}-review-state:v1';`);
    const sleutel = T(steekproef, 21, `const SLEUTEL = '${WOORD}';`);
    const afwezig = T(steekproef, 263, `expectAbsent(TEKST, /${WOORD}/i, {`);
    const ander = T(steekproef, 99, `// the ${WOORD} takes part too`);
    const andereTest = T(steekproef, 98, `test('${WOORD} does not wait', () => {`);
    expect(buitenUitzonderingen([bot, marker, sleutel, afwezig, ander, andereTest])).toEqual([
      sleutel,
      afwezig,
      ander,
      andereTest,
    ]);
  });

  // CHANGED (english-conversion-docs/AC-5): the verbatim copy of a docs/template doc is history, any other file is not.
  test('english-conversion-docs/AC-5: a verbatim copy of a docs/template doc is free, a verbatim file of another source is a hit', () => {
    const dir = 'test/scripts/fixtures/english-conversion/rulebook/verbatim';
    const adr = T(`${dir}/docs__template__adr__0069-agent-merge-niet-kritiek.md.json`, 3, WOORD);
    const spec = T(`${dir}/docs__template__specs__x.md.json`, 3, WOORD);
    const operations = T(`${dir}/docs__operations__agent-doorloop.md.json`, 3, WOORD);
    const nested = T(`${dir}/docs__template__adr__x/y.json`, 3, WOORD);
    const elsewhere = T('test/scripts/fixtures/english-conversion/docs/deel-d/base.json', 3, WOORD);
    expect(buitenUitzonderingen([adr, spec, operations, nested, elsewhere])).toEqual([operations, nested, elsewhere]);
  });

  // CHANGED (agent-samenvoegen/AC-11, owner approval 2026-12-15; AC-tekst klopt): only the text line of a kept quote of the one frozen
  // snapshot gates-30cc352.json in the one strings fixture x.json.
  describe('agent-samenvoegen/AC-11 quote entries of padtabel/gates-30cc352.json in strings fixture x.json only', () => {
    const fixture = 'test/scripts/fixtures/english-conversion/strings/x.json';
    const citaat = `the ${WOORD} review of the snapshot`;
    const parsed = {
      kept: [
        { file: 'test/rails/fixtures/padtabel/gates-30cc352.json', text: citaat, class: 'quote' },
        { file: 'test/rails/fixtures/padtabel/gates-30cc352.json', text: `${WOORD} as ui`, class: 'ui-text' },
        { file: 'test/rails/fixtures/a.json', text: `${WOORD} other track`, class: 'other-track', owner: 'phase-8' },
        { file: 'docs/operations/agent-doorloop.md', text: `${WOORD} outside`, class: 'quote' },
        { file: 'test/rails/fixtures/padtabel/decisions-30cc352.json', text: `${WOORD} other snapshot`, class: 'quote' },
        { file: 'test/rails/fixtures/padtabel/gates-30cc352.json.bak', text: `${WOORD} prefix`, class: 'quote' },
      ],
    };
    const citaten = (): ReadonlySet<string> => bevrorenCitaten(parsed);
    const tekst = (s: string): string => `      "text": ${JSON.stringify(s)},`;

    test('agent-samenvoegen/AC-11: a quote entry of exactly test/rails/fixtures/padtabel/gates-30cc352.json in x.json is free', () => {
      expect(buitenUitzonderingen([T(fixture, 194, tekst(citaat))], citaten)).toEqual([]);
    });

    test('agent-samenvoegen/AC-11: the same text as an other-track or ui-text entry is a hit', () => {
      const anders = { kept: parsed.kept.map((k) => ({ ...k, class: k.class === 'quote' ? 'other-track' : k.class })) };
      const zonder = (): ReadonlySet<string> => bevrorenCitaten(anders);
      const hit = T(fixture, 194, tekst(citaat));
      const ui = T(fixture, 199, tekst(`${WOORD} as ui`));
      const spoor = T(fixture, 204, tekst(`${WOORD} other track`));
      expect(buitenUitzonderingen([hit, ui, spoor], zonder)).toEqual([hit, ui, spoor]);
    });

    test('agent-samenvoegen/AC-11: a quote entry of any other file, also under test/rails/fixtures, is a hit', () => {
      const buiten = T(fixture, 209, tekst(`${WOORD} outside`));
      const andereSnapshot = T(fixture, 214, tekst(`${WOORD} other snapshot`));
      const prefix = T(fixture, 219, tekst(`${WOORD} prefix`));
      expect(buitenUitzonderingen([buiten, andereSnapshot, prefix], citaten)).toEqual([buiten, andereSnapshot, prefix]);
    });

    test('agent-samenvoegen/AC-11: a non-text line of the strings fixture is a hit, also with the quoted text', () => {
      const bestandRegel = T(fixture, 193, `      "file": ${JSON.stringify(citaat)},`);
      const rauw = T(fixture, 195, citaat);
      expect(buitenUitzonderingen([bestandRegel, rauw], citaten)).toEqual([bestandRegel, rauw]);
    });

    test('agent-samenvoegen/AC-11: the same quote line in any fixture other than strings/x.json is a hit', () => {
      const elders = [
        T('test/scripts/fixtures/english-conversion/strings/p.json', 194, tekst(citaat)),
        T('test/scripts/fixtures/english-conversion/docs/x.json', 194, tekst(citaat)),
        T('test/scripts/fixtures/english-conversion/strings/sub/x.json', 194, tekst(citaat)),
        T('test/scripts/fixtures/english-conversion/strings/xy.json', 194, tekst(citaat)),
      ];
      expect(buitenUitzonderingen(elders, citaten)).toEqual(elders);
    });
  });

  test('exception 4: this file excludes itself', () => {
    expect(buitenUitzonderingen([T(ZICHZELF, 1, WOORD)])).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-11 no external review service in the active workflow', () => {
  test('the git grep from the spec returns only exceptions 4 and 5', () => {
    const over = buitenUitzonderingen(treffers()).map((t) => `${t.bestand}:${String(t.regel)}`);
    expect(over).toEqual([]);
  });
});
