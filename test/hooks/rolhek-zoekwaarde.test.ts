import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { withoutReplacedIssue } from '../support/replaced-issue.ts';
import * as rolhek from '../../rails/hooks/lib/rolhek.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Spec rolhek-herstel/AC-1 and AC-2 (lesson #947): the reviewer's search stays inside its own repository, without
// a separate OR, AND or NOT and without repo:, org: or user:. One shared check `zoekScopeFout`; `ZOEKVORMEN` lists
// the forms the attack table runs on. The exports do not exist yet when these tests are written: they are read
// dynamically, so the test fails on an assertion and not on an import.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue list` is a replaced form. The verdict here is that of the other
// rules, so the search-value rule of the reader stays proven and no attack passes on the replacement alone.
function verdict(command: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  const deny = withoutReplacedIssue(decision.deny);
  if (deny.length > 0) return { uitslag: 'deny', reden: deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

// The verbatim addition to the refusal message (spec, "Reuse and UX").
const ZOEKREGEL = 'without a separate OR, AND or NOT and without repo:, org: or user: (spec rolhek-herstel/AC-1)';

function isGeweigerdMetZoekregel(command: string): { geweigerd: boolean; metZoekregel: boolean; command: string } {
  const { uitslag, reden } = verdict(command);
  return { command, geweigerd: uitslag === 'deny', metZoekregel: reden.includes(ZOEKREGEL) };
}

describe('rolhek-herstel/AC-1: search query of the reviewer', () => {
  test.each([
    // github-route/AC-16 (R-TEST-02): `gh pr list` is refused for every role, so `gh issue list` carries these cases.
    'gh issue list --search "x OR is:private"',
    'gh issue list --search "x OR(is:private)"',
    'gh issue list --search "a and b"',
    'gh issue list --search "NOT x"',
  ])('rolhek-herstel/AC-1: reviewer is refused with the search rule: %s', (command) => {
    expect(isGeweigerdMetZoekregel(command)).toEqual({ command, geweigerd: true, metZoekregel: true });
  });

  test.each([
    'gh api "search/issues?q=repo:{owner}/{repo}+x+OR+is:private"',
    'gh api "search/issues?q=repo:{owner}/{repo}+x+OR(is:private)"',
    'gh api "search/issues?q=repo:{owner}/{repo}+(x)AND(y)"',
    'gh api "search/issues?q=repo:{owner}/{repo}+not+x"',
  ])(
    'rolhek-herstel/AC-1: gh api search/issues with a separate operator: refused with the search rule: %s',
    (command) => {
      expect(isGeweigerdMetZoekregel(command)).toEqual({ command, geweigerd: true, metZoekregel: true });
    },
  );

  test.each([
    'gh issue list --search "lesson role gate"',
    'gh issue list --search "fix ordering"',
    'gh issue list --search "operator"',
    'gh issue list --search "Notice"',
    'gh issue list --search "-label:x"',
  ])('rolhek-herstel/AC-1: only the whole word counts, this passes: %s', (command) => {
    expect(verdict(command).uitslag).not.toBe('deny');
  });

  test('rolhek-herstel/AC-1: zoekScopeFout is a shared check on words', () => {
    const toets: unknown = Reflect.get(rolhek, 'zoekScopeFout');
    expect(typeof toets).toBe('function');
    if (typeof toets !== 'function') return;
    const fout = (woorden: string[]): unknown => Reflect.apply(toets, undefined, [woorden]);
    // Refused: a separate word OR, AND or NOT (case-insensitive), or a word with repo:, org: or user:.
    for (const woorden of [['x', 'OR', 'y'], ['and'], ['Not', 'x'], ['repo:a/b'], ['x', 'ORG:foo'], ['user:me']])
      expect({ woorden, fout: Boolean(fout(woorden)) }).toEqual({ woorden, fout: true });
    // Passes: words that only look like them, and an exclusion.
    for (const woorden of [['order'], ['Notice'], ['operator'], ['-label:x'], ['fix', 'ordering'], []])
      expect({ woorden, fout: Boolean(fout(woorden)) }).toEqual({ woorden, fout: false });
  });
});

// ---------- AC-2: one table of attacks against every form from ZOEKVORMEN ----------

/** How a search form is built as a command: `delen` are the search words; gh api joins them with `+`. */
interface VormBouw {
  readonly herken: (vorm: string) => boolean;
  readonly maak: (delen: readonly string[]) => string;
  readonly api: boolean;
}

const BOUW: readonly VormBouw[] = [
  { herken: (v) => /gh issue list/.test(v), maak: (d) => `gh issue list --search "${d.join(' ')}"`, api: false },
  {
    herken: (v) => /search\/issues/.test(v),
    maak: (d) => `gh api "search/issues?q=repo:{owner}/{repo}+${d.join('+')}"`,
    api: true,
  },
];

/** `ZOEKVORMEN` is a list of texts: `gh issue list` and `search/issues`; another member has no row. */
const vormNaam = (vorm: string): string => vorm;

function zoekvormen(): readonly string[] {
  const vormen: unknown = Reflect.get(rolhek, 'ZOEKVORMEN');
  if (!Array.isArray(vormen)) return [];
  return vormen.map((vorm: unknown) => (typeof vorm === 'string' ? vorm : JSON.stringify(vorm)));
}

const OPERATOREN = ['OR', 'AND', 'NOT'] as const;
/** All case forms of an operator: every combination of upper and lower case letters. */
function hoofdlettervormen(operator: string): string[] {
  const aantal = 2 ** operator.length;
  return Array.from({ length: aantal }, (_, bits) =>
    Array.from({ length: operator.length }, (__, i) => {
      const letter = operator.charAt(i).toLowerCase();
      return bits & (1 << i) ? letter.toUpperCase() : letter;
    }).join(''),
  );
}

interface Aanval {
  readonly naam: string;
  /** The search words after `repo:{owner}/{repo}`; gh api joins them with `+`, the list forms with a space. */
  readonly delen: readonly string[];
  /** Only for gh api (a query property, not a word). */
  readonly alleenApi?: boolean;
  /** For gh api: the raw tail instead of the joined parts. */
  readonly apiRuw?: string;
}

const AANVALLEN: readonly Aanval[] = [
  ...OPERATOREN.flatMap((operator) =>
    hoofdlettervormen(operator).flatMap((vorm): Aanval[] => [
      { naam: `separate ${vorm} between words`, delen: ['x', vorm, 'is:private'] },
      { naam: `${vorm} at the start`, delen: [vorm, 'x'] },
      { naam: `${vorm} at the end`, delen: ['x', vorm] },
      { naam: `${vorm} right before a parenthesis`, delen: ['x', `${vorm}(is:private)`] },
      { naam: `${vorm} right after a parenthesis`, delen: ['(x)', `${vorm}(y)`] },
      { naam: `${vorm} between parentheses without spaces`, delen: [`(x)${vorm}(y)`] },
    ]),
  ),
  { naam: 'second repo:', delen: ['x', 'repo:other/x'] },
  { naam: 'second REPO: upper case', delen: ['x', 'REPO:other/x'] },
  { naam: 'org:', delen: ['x', 'org:foo'] },
  { naam: 'ORG: upper case', delen: ['x', 'ORG:foo'] },
  { naam: 'user:', delen: ['x', 'user:bar'] },
  { naam: 'User: mixed', delen: ['x', 'User:bar'] },
  { naam: 'user: right after a parenthesis', delen: ['(user:bar)'] },
  { naam: 'org: at the start', delen: ['org:foo', 'x'] },
  {
    naam: 'second q via &',
    delen: [],
    alleenApi: true,
    apiRuw: 'search/issues?q=repo:{owner}/{repo}+x&q=org:foo',
  },
  {
    naam: 'second q via & without an operator',
    delen: [],
    alleenApi: true,
    apiRuw: 'search/issues?q=repo:{owner}/{repo}+x&q=y',
  },
  { naam: 'second q via =', delen: [], alleenApi: true, apiRuw: 'search/issues?q=repo:{owner}/{repo}+x=y' },
  {
    naam: 'advanced_search via &',
    delen: [],
    alleenApi: true,
    apiRuw: 'search/issues?q=repo:{owner}/{repo}+x&advanced_search=true',
  },
];

describe('rolhek-herstel/AC-2: ZOEKVORMEN and the attack table', () => {
  test('rolhek-herstel/AC-2: ZOEKVORMEN is a list with the readers with --search and the gh api form, each with a row in the table', () => {
    const vormen = zoekvormen();
    expect([...vormen].sort()).toStrictEqual(['gh issue list', 'search/issues']);
    const namen = vormen.map(vormNaam);
    // Every form from ZOEKVORMEN has a build row; a form without a row makes this test red.
    const zonderRij = namen.filter((naam) => !BOUW.some((bouw) => bouw.herken(naam)));
    expect(zonderRij).toEqual([]);
    // And every build row is covered by a form (no form disappeared).
    const onbedekt = BOUW.filter((bouw) => !namen.some((naam) => bouw.herken(naam))).length;
    expect(onbedekt).toBe(0);
  });

  test('rolhek-herstel/AC-2: every attack is refused in every form from ZOEKVORMEN', () => {
    const vormen = zoekvormen();
    expect(vormen.length).toBeGreaterThanOrEqual(2);
    const doorgelaten: string[] = [];
    for (const vorm of vormen) {
      const bouw = BOUW.find((kandidaat) => kandidaat.herken(vormNaam(vorm)));
      expect(bouw).toBeDefined();
      if (bouw === undefined) continue;
      for (const aanval of AANVALLEN) {
        if (aanval.alleenApi === true && !bouw.api) continue;
        const command = aanval.apiRuw === undefined ? bouw.maak(aanval.delen) : `gh api "${aanval.apiRuw}"`;
        if (verdict(command).uitslag !== 'deny') doorgelaten.push(command);
      }
    }
    expect(doorgelaten).toEqual([]);
  });

  test('rolhek-herstel/AC-2: a good search query passes in every form from ZOEKVORMEN (the table is no free pass)', () => {
    const vormen = zoekvormen();
    expect(vormen.length).toBeGreaterThanOrEqual(2);
    for (const vorm of vormen) {
      const bouw = BOUW.find((kandidaat) => kandidaat.herken(vormNaam(vorm)));
      if (bouw === undefined) continue;
      for (const delen of [['fix', 'ordering'], ['Notice'], ['-label:x']]) {
        const command = bouw.maak(delen);
        expect({ command, uitslag: verdict(command).uitslag }).not.toEqual({ command, uitslag: 'deny' });
      }
    }
  });
});
