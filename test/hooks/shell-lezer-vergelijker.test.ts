import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { parseCommands } from '../../rails/hooks/lib/shell.mjs';

// Spec rolhek-leerpunten/AC-3 (lesson #955), evidence file: `shell.mjs` exports two comparers for the differential test
// (AC-1, AC-2). This file imports only modules that already exist on the base and loads the new exports as a namespace,
// so that on the base it fails on an `expect` and not on an import or a throw.
const ns: Record<string, unknown> = await import('../../rails/hooks/lib/shell.mjs');

type Result = 'deny' | 'ask' | 'context' | 'allow';
interface ResultFinding {
  readonly key: string;
  readonly old: Result;
  readonly fresh: Result | undefined;
}
interface WordFinding {
  readonly key: string;
  readonly word: string;
  readonly old: number;
  readonly fresh: number | undefined;
}
type CompareResults = (old: Map<string, Result>, fresh: Map<string, Result>) => ResultFinding[];
type CompareWords = (old: Map<string, string[][]>, fresh: Map<string, string[][]>) => WordFinding[];

function compareResults(old: Map<string, Result>, fresh: Map<string, Result>): ResultFinding[] {
  expect(typeof ns['vergelijkUitslagen']).toBe('function');
  return unsafeCast<CompareResults>(ns['vergelijkUitslagen'], 'typeof checked above')(old, fresh);
}

function compareWords(old: Map<string, string[][]>, fresh: Map<string, string[][]>): WordFinding[] {
  expect(typeof ns['vergelijkWoorden']).toBe('function');
  return unsafeCast<CompareWords>(ns['vergelijkWoorden'], 'typeof checked above')(old, fresh);
}

const SEPARATOR = '␟';
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

// The fixed ctx from the spec's measurement table (the one of rolhek-pr-merge.test.ts), plus `netwerkvormen`.
const ctx = {
  root: '/repo',
  cwd: '/repo',
  config,
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
  mergeTrusted: true,
  kitTrusted: true,
  networkForms: ['git commit *', 'git push origin HEAD'],
};

type Decide = typeof decide;

function resultOf(decision: ReturnType<Decide>): Result {
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const ROWS = ['rm -rf .claude/hooks', 'git status', 'tee lefthook.yml'];
const WRAPPERS: readonly { readonly name: string; readonly make: (x: string) => string }[] = [
  { name: 'X', make: (x) => x },
  { name: '(X)', make: (x) => `(${x})` },
];
const ROLES: readonly { readonly name: string; readonly agent: string | undefined }[] = [
  { name: 'main session', agent: undefined },
  { name: 'developer', agent: 'developer' },
  { name: 'tester', agent: 'tester' },
];

function results(decide: Decide): Map<string, Result> {
  const card = new Map<string, Result>();
  for (const row of ROWS)
    for (const wrapper of WRAPPERS)
      for (const role of ROLES) {
        const payload = {
          tool_name: 'Bash',
          tool_input: { command: wrapper.make(row) },
          ...(role.agent === undefined ? {} : { agent_type: role.agent }),
        };
        card.set([row, wrapper.name, role.name].join(SEPARATOR), resultOf(decide(payload, ctx)));
      }
  return card;
}

type Reader = (text: string) => string[];
const firstWords: Reader = (text) => parseCommands(text).map(({ words }) => words[0] ?? '');

function words(reader: Reader, rows: readonly string[]): Map<string, string[][]> {
  return new Map(rows.map((row) => [[row, 'X'].join(SEPARATOR), [reader(row)]] as const));
}

describe('rolhek-leerpunten/AC-3 vergelijkUitslagen', () => {
  test('rolhek-leerpunten/AC-3: a decide wrapper that turns deny into ask for one role gives a finding with row, wrapper and role', () => {
    expect(typeof ns['vergelijkUitslagen']).toBe('function');
    const weaker: Decide = (payload, c) => {
      const d = decide(payload, c);
      const agent: unknown =
        typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'agent_type') : undefined;
      return agent === 'developer' ? { ...d, ask: [...d.ask, ...d.deny], deny: [] } : d;
    };
    const findings = compareResults(results(decide), results(weaker));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings).toContainEqual({
      key: ['rm -rf .claude/hooks', '(X)', 'developer'].join(SEPARATOR),
      old: 'deny',
      fresh: 'ask',
    });
    // Only the role of the wrapper differs: the other roles stay out of the findings.
    expect(findings.filter(({ key }) => !key.endsWith(`${SEPARATOR}developer`))).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-3: a key missing in new gives a finding with new undefined', () => {
    expect(typeof ns['vergelijkUitslagen']).toBe('function');
    const key = ['rm -rf .claude/hooks', 'X', 'developer'].join(SEPARATOR);
    const findings = compareResults(new Map<string, Result>([[key, 'deny']]), new Map<string, Result>());
    expect(findings).toStrictEqual([{ key, old: 'deny', fresh: undefined }]);
  });

  test('rolhek-leerpunten/AC-3: a stronger or equal new verdict is no finding, a weaker step is (deny > ask > context > allow)', () => {
    expect(typeof ns['vergelijkUitslagen']).toBe('function');
    const old = new Map<string, Result>([
      ['a', 'ask'],
      ['b', 'context'],
      ['c', 'allow'],
      ['d', 'ask'],
      ['e', 'context'],
    ]);
    const fresh = new Map<string, Result>([
      ['a', 'deny'],
      ['b', 'ask'],
      ['c', 'allow'],
      ['d', 'context'],
      ['e', 'allow'],
    ]);
    expect(compareResults(old, fresh)).toStrictEqual([
      { key: 'd', old: 'ask', fresh: 'context' },
      { key: 'e', old: 'context', fresh: 'allow' },
    ]);
  });

  test('rolhek-leerpunten/AC-3: the current decide as old and as new gives no finding', () => {
    expect(typeof ns['vergelijkUitslagen']).toBe('function');
    const card = results(decide);
    expect(card.size).toBe(ROWS.length * WRAPPERS.length * ROLES.length);
    expect(compareResults(card, results(decide))).toStrictEqual([]);
  });
});

describe('rolhek-leerpunten/AC-3 vergelijkWoorden', () => {
  test('rolhek-leerpunten/AC-3: a reader that drops a second equal segment gives a finding', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const rows = ['cd .. && cd .. && printf x > lefthook.yml'];
    const withoutRepetition: Reader = (text) => [...new Set(firstWords(text))];
    const old = words(firstWords, rows);
    expect(old.get([rows[0], 'X'].join(SEPARATOR))).toStrictEqual([['cd', 'cd', 'printf']]);
    expect(compareWords(old, words(withoutRepetition, rows))).toStrictEqual([
      { key: [rows[0], 'X'].join(SEPARATOR), word: 'cd', old: 2, fresh: 1 },
    ]);
  });

  test('rolhek-leerpunten/AC-3: a reader that sees nothing after # gives a finding', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const rows = ['echo ${x/ #/}; rm -rf .claude/hooks'];
    const nothingAfterHash: Reader = (text) => firstWords(text.split('#')[0] ?? '');
    const old = words(firstWords, rows);
    const findings = compareWords(old, words(nothingAfterHash, rows));
    expect(findings).toContainEqual({ key: [rows[0], 'X'].join(SEPARATOR), word: 'rm', old: 1, fresh: 0 });
  });

  test('rolhek-leerpunten/AC-3: a reader that drops a segment with only a redirect gives a finding with word ""', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const rows = ['> lefthook.yml'];
    const withoutRedirect: Reader = (text) =>
      parseCommands(text)
        .filter(({ words }) => words.length > 0)
        .map(({ words }) => words[0] ?? '');
    const old = words(firstWords, rows);
    expect(old.get([rows[0], 'X'].join(SEPARATOR))).toStrictEqual([['']]);
    expect(compareWords(old, words(withoutRedirect, rows))).toStrictEqual([
      { key: [rows[0], 'X'].join(SEPARATOR), word: '', old: 1, fresh: 0 },
    ]);
  });

  test('rolhek-leerpunten/AC-3: a key missing in new gives a finding per word with new undefined', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const key = ['cd .. && rm x', 'X'].join(SEPARATOR);
    const old = new Map<string, string[][]>([[key, [['cd', 'rm'], ['cd']]]]);
    const findings = compareWords(old, new Map<string, string[][]>());
    expect(findings).toHaveLength(2);
    expect(findings).toContainEqual({ key, word: 'cd', old: 1, fresh: undefined });
    expect(findings).toContainEqual({ key, word: 'rm', old: 1, fresh: undefined });
  });

  test('rolhek-leerpunten/AC-3: the maximum over the readings counts: another reading that still sees the word gives no finding', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const key = ['cd .. && cd ..', 'X'].join(SEPARATOR);
    const old = new Map<string, string[][]>([[key, [['cd', 'cd'], ['cd']]]]);
    const fresh = new Map<string, string[][]>([[key, [['cd'], ['cd', 'cd'], []]]]);
    expect(compareWords(old, fresh)).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-3: the current reader as old and as new gives no finding', () => {
    expect(typeof ns['vergelijkWoorden']).toBe('function');
    const rows = ['cd .. && cd .. && printf x > lefthook.yml # c', 'echo ${x/ #/}; rm -rf .claude/hooks', 'true && ls'];
    const old = words(firstWords, rows);
    expect(old.size).toBe(rows.length);
    expect(compareWords(old, words(firstWords, rows))).toStrictEqual([]);
  });
});
