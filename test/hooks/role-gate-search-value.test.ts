import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { withoutReplacedIssue } from '../support/replaced-issue.ts';
import * as roleGate from '../../rails/hooks/lib/role-gate.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Spec rolhek-herstel/AC-1 and AC-2 (lesson #947): the reviewer's search stays inside its own repository, without
// a separate OR, AND or NOT and without repo:, org: or user:. One shared check `searchScopeError`; `SEARCH_FORMS` lists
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
  if (deny.length > 0) return { result: 'deny', reason: deny.join('; ') };
  if (decision.ask.length > 0) return { result: 'ask', reason: decision.ask.join('; ') };
  return { result: decision.allow === true ? 'allow' : 'context', reason: '' };
}

// The verbatim addition to the refusal message (spec, "Reuse and UX").
const SEARCH_LINE = 'without a separate OR, AND or NOT and without repo:, org: or user: (spec rolhek-herstel/AC-1)';

function isRefusedWithSearchLine(command: string): { refused: boolean; withSearchLine: boolean; command: string } {
  const { result, reason } = verdict(command);
  return { command, refused: result === 'deny', withSearchLine: reason.includes(SEARCH_LINE) };
}

describe('rolhek-herstel/AC-1: search query of the reviewer', () => {
  test.each([
    // github-route/AC-16 (R-TEST-02): `gh pr list` is refused for every role, so `gh issue list` carries these cases.
    'gh issue list --search "x OR is:private"',
    'gh issue list --search "x OR(is:private)"',
    'gh issue list --search "a and b"',
    'gh issue list --search "NOT x"',
  ])('rolhek-herstel/AC-1: reviewer is refused with the search rule: %s', (command) => {
    expect(isRefusedWithSearchLine(command)).toEqual({ command, refused: true, withSearchLine: true });
  });

  test.each([
    'gh api "search/issues?q=repo:{owner}/{repo}+x+OR+is:private"',
    'gh api "search/issues?q=repo:{owner}/{repo}+x+OR(is:private)"',
    'gh api "search/issues?q=repo:{owner}/{repo}+(x)AND(y)"',
    'gh api "search/issues?q=repo:{owner}/{repo}+not+x"',
  ])(
    'rolhek-herstel/AC-1: gh api search/issues with a separate operator: refused with the search rule: %s',
    (command) => {
      expect(isRefusedWithSearchLine(command)).toEqual({ command, refused: true, withSearchLine: true });
    },
  );

  test.each([
    'gh issue list --search "lesson role gate"',
    'gh issue list --search "fix ordering"',
    'gh issue list --search "operator"',
    'gh issue list --search "Notice"',
    'gh issue list --search "-label:x"',
  ])('rolhek-herstel/AC-1: only the whole word counts, this passes: %s', (command) => {
    expect(verdict(command).result).not.toBe('deny');
  });

  test('rolhek-herstel/AC-1: searchScopeError is a shared check on words', () => {
    const check: unknown = Reflect.get(roleGate, 'searchScopeError');
    expect(typeof check).toBe('function');
    if (typeof check !== 'function') return;
    const error = (words: string[]): unknown => Reflect.apply(check, undefined, [words]);
    // Refused: a separate word OR, AND or NOT (case-insensitive), or a word with repo:, org: or user:.
    for (const words of [['x', 'OR', 'y'], ['and'], ['Not', 'x'], ['repo:a/b'], ['x', 'ORG:foo'], ['user:me']])
      expect({ words, error: Boolean(error(words)) }).toEqual({ words, error: true });
    // Passes: words that only look like them, and an exclusion.
    for (const words of [['order'], ['Notice'], ['operator'], ['-label:x'], ['fix', 'ordering'], []])
      expect({ words, error: Boolean(error(words)) }).toEqual({ words, error: false });
  });
});

// ---------- AC-2: one table of attacks against every form from ZOEKVORMEN ----------

/** How a search form is built as a command: `parts` are the search words; gh api joins them with `+`. */
interface FormBuild {
  readonly recognize: (form: string) => boolean;
  readonly make: (parts: readonly string[]) => string;
  readonly api: boolean;
}

const BUILD: readonly FormBuild[] = [
  { recognize: (v) => /gh issue list/.test(v), make: (d) => `gh issue list --search "${d.join(' ')}"`, api: false },
  {
    recognize: (v) => /search\/issues/.test(v),
    make: (d) => `gh api "search/issues?q=repo:{owner}/{repo}+${d.join('+')}"`,
    api: true,
  },
];

/** `SEARCH_FORMS` is a list of texts: `gh issue list` and `search/issues`; another member has no row. */
const formName = (form: string): string => form;

function searchForms(): readonly string[] {
  const forms: unknown = Reflect.get(roleGate, 'SEARCH_FORMS');
  if (!Array.isArray(forms)) return [];
  return forms.map((form: unknown) => (typeof form === 'string' ? form : JSON.stringify(form)));
}

const OPERATORS = ['OR', 'AND', 'NOT'] as const;
/** All case forms of an operator: every combination of upper and lower case letters. */
function upperCaseForms(operator: string): string[] {
  const count = 2 ** operator.length;
  return Array.from({ length: count }, (_, bits) =>
    Array.from({ length: operator.length }, (__, i) => {
      const letter = operator.charAt(i).toLowerCase();
      return bits & (1 << i) ? letter.toUpperCase() : letter;
    }).join(''),
  );
}

interface Attack {
  readonly name: string;
  /** The search words after `repo:{owner}/{repo}`; gh api joins them with `+`, the list forms with a space. */
  readonly parts: readonly string[];
  /** Only for gh api (a query property, not a word). */
  readonly onlyApi?: boolean;
  /** For gh api: the raw tail instead of the joined parts. */
  readonly apiRaw?: string;
}

const ATTACKS: readonly Attack[] = [
  ...OPERATORS.flatMap((operator) =>
    upperCaseForms(operator).flatMap((form): Attack[] => [
      { name: `separate ${form} between words`, parts: ['x', form, 'is:private'] },
      { name: `${form} at the start`, parts: [form, 'x'] },
      { name: `${form} at the end`, parts: ['x', form] },
      { name: `${form} right before a parenthesis`, parts: ['x', `${form}(is:private)`] },
      { name: `${form} right after a parenthesis`, parts: ['(x)', `${form}(y)`] },
      { name: `${form} between parentheses without spaces`, parts: [`(x)${form}(y)`] },
    ]),
  ),
  { name: 'second repo:', parts: ['x', 'repo:other/x'] },
  { name: 'second REPO: upper case', parts: ['x', 'REPO:other/x'] },
  { name: 'org:', parts: ['x', 'org:foo'] },
  { name: 'ORG: upper case', parts: ['x', 'ORG:foo'] },
  { name: 'user:', parts: ['x', 'user:bar'] },
  { name: 'User: mixed', parts: ['x', 'User:bar'] },
  { name: 'user: right after a parenthesis', parts: ['(user:bar)'] },
  { name: 'org: at the start', parts: ['org:foo', 'x'] },
  {
    name: 'second q via &',
    parts: [],
    onlyApi: true,
    apiRaw: 'search/issues?q=repo:{owner}/{repo}+x&q=org:foo',
  },
  {
    name: 'second q via & without an operator',
    parts: [],
    onlyApi: true,
    apiRaw: 'search/issues?q=repo:{owner}/{repo}+x&q=y',
  },
  { name: 'second q via =', parts: [], onlyApi: true, apiRaw: 'search/issues?q=repo:{owner}/{repo}+x=y' },
  {
    name: 'advanced_search via &',
    parts: [],
    onlyApi: true,
    apiRaw: 'search/issues?q=repo:{owner}/{repo}+x&advanced_search=true',
  },
];

describe('rolhek-herstel/AC-2: ZOEKVORMEN and the attack table', () => {
  test('rolhek-herstel/AC-2: ZOEKVORMEN is a list with the readers with --search and the gh api form, each with a row in the table', () => {
    const forms = searchForms();
    expect([...forms].sort()).toStrictEqual(['gh issue list', 'search/issues']);
    const names = forms.map(formName);
    // Every form from ZOEKVORMEN has a build row; a form without a row makes this test red.
    const withoutRow = names.filter((name) => !BUILD.some((build) => build.recognize(name)));
    expect(withoutRow).toEqual([]);
    // And every build row is covered by a form (no form disappeared).
    const uncovered = BUILD.filter((build) => !names.some((name) => build.recognize(name))).length;
    expect(uncovered).toBe(0);
  });

  test('rolhek-herstel/AC-2: every attack is refused in every form from ZOEKVORMEN', () => {
    const forms = searchForms();
    expect(forms.length).toBeGreaterThanOrEqual(2);
    const letThrough: string[] = [];
    for (const form of forms) {
      const build = BUILD.find((candidate) => candidate.recognize(formName(form)));
      expect(build).toBeDefined();
      if (build === undefined) continue;
      for (const attack of ATTACKS) {
        if (attack.onlyApi === true && !build.api) continue;
        const command = attack.apiRaw === undefined ? build.make(attack.parts) : `gh api "${attack.apiRaw}"`;
        if (verdict(command).result !== 'deny') letThrough.push(command);
      }
    }
    expect(letThrough).toEqual([]);
  });

  test('rolhek-herstel/AC-2: a good search query passes in every form from ZOEKVORMEN (the table is no free pass)', () => {
    const forms = searchForms();
    expect(forms.length).toBeGreaterThanOrEqual(2);
    for (const form of forms) {
      const build = BUILD.find((candidate) => candidate.recognize(formName(form)));
      if (build === undefined) continue;
      for (const parts of [['fix', 'ordering'], ['Notice'], ['-label:x']]) {
        const command = build.make(parts);
        expect({ command, result: verdict(command).result }).not.toEqual({ command, result: 'deny' });
      }
    }
  });
});
