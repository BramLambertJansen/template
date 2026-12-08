import { spawnSync } from 'node:child_process';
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
  '.claude/skills/opleveren/SKILL.md',
  'docs/operations/agent-doorloop.md',
];
type Treffer = { bestand: string; regel: number; tekst: string };

// CHANGED (english-conversion-docs/AC-5, D16): a verbatim file of a doc under docs/template/ is a byte-for-byte copy of
// that doc's frozen history (its revision lines); docs/template/ is outside the command, so its copy is too. A verbatim
// file of any other source stays a hit.
const VERBATIM_HISTORY = /^test\/scripts\/fixtures\/english-conversion\/rulebook\/verbatim\/docs__template__[^/]+\.json$/;

/** All hits outside the exceptions. */
function buitenUitzonderingen(treffers: Treffer[]): Treffer[] {
  return treffers.filter((t) => {
    if (t.bestand === ZICHZELF) return false;
    if (VERBATIM_HISTORY.test(t.bestand)) return false; // CHANGED (english-conversion-docs/AC-5)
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
  if (uit.status !== 0 && uit.status !== 1) throw new Error(`git grep faalde: ${uit.stderr}`);
  return uit.stdout
    .split('\n')
    .filter(Boolean)
    .map((r) => {
      const m = /^([^:]+):(\d+):(.*)$/.exec(r);
      return { bestand: m?.[1] ?? r, regel: Number(m?.[2] ?? 0), tekst: m?.[3] ?? '' };
    });
}

const T = (bestand: string, regel: number, tekst: string): Treffer => ({ bestand, regel, tekst });

describe('agent-samenvoegen/AC-11 de uitzonderingen per regel', () => {
  test('een bestand buiten de uitzonderingen is altijd een treffer, ook met een regel die elders vrij is of was', () => {
    const vroegerVrij = [`CI-rood of ${WOORD}-bevindingen`, `key: 'docs:agentMerge.${WOORD}',`, `'chatgpt-${WOORD}-connector[bot]'`];
    const treffers = GEEN_UITZONDERING.flatMap((b) => vroegerVrij.map((tekst, i) => T(b, i + 1, tekst)));
    expect(buitenUitzonderingen(treffers)).toEqual(treffers);
  });

  test('uitzondering 5: de botnaam en de marker in het steekproefbestand zijn vrij, een andere regel niet', () => {
    const steekproef = 'test/scripts/pr-merge-omvang-steekproef.test.ts';
    const bot = T(steekproef, 7, `const BOT = 'chatgpt-${WOORD}-connector[bot]';`);
    const marker = T(steekproef, 8, `const MARKER = '<!-- ${WOORD}-review-state:v1';`);
    const sleutel = T(steekproef, 21, `const SLEUTEL = '${WOORD}';`);
    const afwezig = T(steekproef, 263, `expectAbsent(TEKST, /${WOORD}/i, {`);
    const ander = T(steekproef, 99, `// de ${WOORD} doet ook mee`);
    const andereTest = T(steekproef, 98, `test('${WOORD} wacht niet', () => {`);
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

  test('uitzondering 4: dit bestand sluit zichzelf uit', () => {
    expect(buitenUitzonderingen([T(ZICHZELF, 1, WOORD)])).toEqual([]);
  });
});

describe('agent-samenvoegen/AC-11 geen externe reviewdienst in de actieve werkstraat', () => {
  test('de git grep uit de spec geeft alleen de uitzonderingen 4 en 5', () => {
    const over = buitenUitzonderingen(treffers()).map((t) => `${t.bestand}:${String(t.regel)}`);
    expect(over).toEqual([]);
  });
});
