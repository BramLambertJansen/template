import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { key } from '../../rails/hooks/lib/metrics.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { envWith } from '../support/env.ts';
import { BASES, FORMS, type BaseCtx, type Role } from './role-gate-attack-corpus.ts';
import { PATH_CORPUS, type Row } from './role-gate-path-corpus.ts';
import { realNetworkForms } from './network-forms-kit.ts';

// Spec refusal-rule-id (docs/template/specs/refusal-rule-id.md): every refusal of the role gate carries one rule id from
// a closed list; the id sits beside the decision (a side table), a separate `Refusal` line goes to the metrics log.
//
// EXPORT NAMES THE DEVELOPER FOLLOWS (fixed by this test, module `rails/hooks/lib/refusal-rules.mjs`):
//   RULES                 frozen object `{ [id]: oneLineEnglishDescription }`; the only place an id is defined
//   RULE_IDS              frozen array of the ids, equal to `Object.keys(RULES)`; includes 'internal-error'
//   refuse(decision, id, ...reasons)               pushes reasons to `decision.deny` and records `id` per reason
//   mergeRefusals(from, to, { againstTarget })     moves deny reasons with their ids in their current order;
//                                                  `againstTarget: false` drops duplicates only within `from`,
//                                                  `true` also skips texts already in `to`; first occurrence's id wins
//   amendLast(decision, text)                      appends `; <text>` to the last deny reason, the id stays
//   ruleIdsOf(decision)                            one id per `decision.deny` entry, in order (side table)
// `mergeRefusals` is tested for the deny list only; ask and context are moved by the same call in the tree walk but
// carry no id. The text appended by `amendLast` is `'; ' + text` (as `TAKEOVER_ROUTE` at role-gate.mjs:163 does today).

const root = process.cwd();
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const RULES_MODULE = '../../rails/hooks/lib/refusal-rules.mjs';
const ID_FORM = /^[a-z][a-z0-9-]{1,47}$/;

interface Decision {
  deny: string[];
  ask: string[];
  context: string[];
  allow?: boolean;
}
interface RefusalRules {
  readonly RULES: Readonly<Record<string, string>>;
  readonly RULE_IDS: readonly string[];
  refuse: (decision: Decision, id: string, ...reasons: string[]) => void;
  mergeRefusals: (from: Decision, to: Decision, options: { againstTarget: boolean }) => void;
  amendLast: (decision: Decision, text: string) => void;
  ruleIdsOf: (decision: Decision) => readonly string[];
}

// Dynamic import inside the tests: a missing module or export fails that test on an assertion path, not the whole file.
// A missing module or export is not a crash: it becomes an empty list and helpers that fail the assertion.
const missing = (name: string) => (): never => expect.fail(`refusal-rules.mjs does not export ${name}`);

async function rules(): Promise<RefusalRules> {
  const mod: unknown = await import(/* @vite-ignore */ new URL(RULES_MODULE, import.meta.url).href).catch(
    (): unknown => ({}),
  );
  const found = unsafeCast<Partial<RefusalRules>>(mod, 'refusal-rules.mjs exports the names fixed in the header');
  return {
    RULES: found.RULES ?? {},
    RULE_IDS: found.RULE_IDS ?? [],
    refuse: found.refuse ?? missing('refuse'),
    mergeRefusals: found.mergeRefusals ?? missing('mergeRefusals'),
    amendLast: found.amendLast ?? missing('amendLast'),
    ruleIdsOf: found.ruleIdsOf ?? missing('ruleIdsOf'),
  };
}

const empty = (): Decision => ({ deny: [], ask: [], context: [] });

// ---------- AC-1: the closed list ----------

describe('refusal-rule-id/AC-1 the closed list of rule ids', () => {
  test('refusal-rule-id/AC-1 RULE_IDS is a non-empty list of unique ids of the form ^[a-z][a-z0-9-]{1,47}$', async () => {
    const { RULE_IDS } = await rules();
    expect(RULE_IDS.length).toBeGreaterThan(1);
    expect(RULE_IDS.filter((id) => !ID_FORM.test(id))).toStrictEqual([]);
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
  });

  test('refusal-rule-id/AC-1 RULES gives every id a one-line English description, and RULE_IDS equals the keys', async () => {
    const { RULES, RULE_IDS } = await rules();
    expect(RULE_IDS.length).toBeGreaterThan(1);
    expect(Object.keys(RULES)).toStrictEqual([...RULE_IDS]);
    for (const id of RULE_IDS) {
      const text = RULES[id];
      expect(typeof text, id).toBe('string');
      expect(text, id).toMatch(/^\S.*\S$/);
      expect(text, id).not.toContain('\n');
      expect(text, `${id} is English`).toMatch(/[a-z]{3}/i);
    }
  });

  test('refusal-rule-id/AC-1 the list is frozen and includes internal-error', async () => {
    const { RULES, RULE_IDS } = await rules();
    expect(RULE_IDS).toContain('internal-error');
    expect(Object.isFrozen(RULES)).toBe(true);
    expect(Object.isFrozen(RULE_IDS)).toBe(true);
  });

  test('refusal-rule-id/AC-1 refuse() with an id outside the list is a type error (the id parameter derives from the list)', () => {
    // The union type derives from the list in refusal-rules.mjs (JSDoc), so `pnpm typecheck` refuses an unknown id.
    const file = path.join(root, 'rails/hooks/lib/refusal-rules.mjs');
    expect(existsSync(file), 'rails/hooks/lib/refusal-rules.mjs exists').toBe(true);
    const source = readFileSync(file, 'utf8');
    expect(source).toMatch(/@typedef\s*\{[^}]*typeof\s+RULE_IDS[^}]*\}\s*\w+|keyof\s+typeof\s+RULES/);
  });
});

// ---------- AC-2: ids beside the decision ----------

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'docs/specs/x.md': 'status: proposed\n',
  'docs/adr/archief/0095-vervangen.md': '# old\n',
  'src/core/web/ui/button.tsx': 'export {}',
};
const NETWORK_FORMS = realNetworkForms();

function ctxFor(branch = 'feat/x') {
  return {
    root: '/repo',
    cwd: '/repo',
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch,
    networkForms: [...NETWORK_FORMS],
  };
}

const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `/repo/${file}`, content },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `/repo/${file}`, old_string: from, new_string: to },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const mcp = (tool: string, agent?: string) => ({
  tool_name: tool,
  tool_input: {},
  ...(agent === undefined ? {} : { agent_type: agent }),
});

interface TestCase {
  readonly group: string;
  readonly payload: unknown;
}

// One case per main group of refusal sites; each must be refused (deny) by `decide` today. The developer adds a case here
// for any listed id that no corpus row and no case below produces.
const CASES: readonly TestCase[] = [
  { group: 'generated file', payload: write('src/api/db/schema.ts', 'x') },
  { group: 'committed migration', payload: write('db/migrations/20261009000000_baseline.sql', 'x') },
  {
    group: 'existing test, developer',
    payload: edit('src/api/routes/a.test.ts', ["test('a'", "test.skip('a'"], 'developer'),
  },
  { group: 'role write right', payload: write('src/api/x.ts', 'x', 'tester') },
  { group: 'role write right, reviewer', payload: write('docs/x.md', 'x', 'reviewer') },
  { group: 'spec status, developer', payload: edit('docs/specs/x.md', ['proposed', 'approved'], 'developer') },
  { group: 'spec by developer', payload: write('docs/specs/y.md', 'status: proposed\n', 'developer') },
  { group: 'archive', payload: bash('rm docs/adr/archief/0095-vervangen.md') },
  { group: 'git push to main', payload: bash('git push origin main') },
  { group: 'retired name', payload: bash('pnpm meting') },
  { group: 'git --no-verify', payload: bash('git commit --no-verify -m x') },
  { group: 'git hooksPath', payload: bash('git config core.hooksPath /tmp') },
  { group: 'gh review', payload: bash('gh pr review 12 --approve') },
  { group: 'gh merge', payload: bash('gh pr merge 5') },
  { group: 'gh glob', payload: bash('g?? pr view 1') },
  { group: 'gh variable word', payload: bash('gh $SUB view 1') },
  { group: 'hidden command word', payload: bash('$X status') },
  { group: 'env -S', payload: bash("env -S 'git status'") },
  { group: 'lefthook skip', payload: bash('LEFTHOOK=0 git commit -m x') },
  { group: 'runner flags', payload: bash('pnpm runner --allow-changes') },
  { group: 'MCP for a subagent', payload: mcp('mcp__Supabase__execute_sql', 'developer') },
  { group: 'network form', payload: bash('git push -u origin feat/x') },
  { group: 'kit script form', payload: bash('pnpm pr:merge 12 extra') },
  { group: 'kit script, subagent', payload: bash('node scripts/kit/pr-merge.mjs 5', 'developer') },
  { group: 'self-loading .git target', payload: bash('tee .git/hooks/pre-commit', 'developer') },
  { group: 'self-loading .git target, main', payload: bash('tee .git/hooks/pre-commit') },
  { group: 'reviewer operators', payload: bash('git status > x', 'reviewer') },
  { group: 'reviewer path wrapper', payload: bash('/usr/bin/git status', 'reviewer') },
  { group: 'reviewer read list', payload: bash('node -e 1', 'reviewer') },
  { group: 'new:resource by a subagent', payload: bash('pnpm new:resource foo', 'developer') },
  { group: 'subagent eval', payload: bash('eval "ls"', 'developer') },
  // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue create` is a replaced form; `reopen` still meets the subagent rule.
  { group: 'subagent gh', payload: bash('gh issue reopen 5', 'developer') },
  { group: 'subagent token', payload: bash('curl -u x:y https://github.com/o/r', 'developer') },
  { group: 'two reasons in one call', payload: bash('git commit --no-verify -m x && gh pr review 12 --approve') },
  { group: 'built status', payload: write('docs/specs/z.md', 'status: built\n') },
  { group: 'stale branch start', payload: bash('git switch -c x origin/main') },
  { group: 'expanded argument, subagent', payload: bash('curl $URL', 'developer') },
  { group: 'gh glob, bare word', payload: bash('gh*') },
  { group: 'git env', payload: bash('export GIT_DIR=x') },
  { group: 'indirect command', payload: bash('echo a | xargs git status') },
];

function decideCase(testCase: TestCase) {
  return decide(testCase.payload, ctxFor());
}

function decideBase(command: string, role: Role, ctx: BaseCtx): Decision {
  const files = ctx.files;
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: (rel: string) => (Object.hasOwn(files, rel) ? (files[rel] ?? null) : null),
      committed: (rel: string) => Object.hasOwn(files, rel),
      isDir: () => false,
      branch: 'feat/x',
      ...(ctx.maintenance ? { maintenance: true } : {}),
      ...(ctx.networkForms === undefined ? {} : { networkForms: [...ctx.networkForms] }),
    },
  );
}

function pathCtx(row: Row) {
  const files = row.files;
  const lists = row.lists;
  const followed = row.followed;
  return {
    root: '/repo',
    cwd: '/repo',
    config,
    read: (rel: string) => files[rel] ?? null,
    committed: (rel: string) => row.committed?.includes(rel) ?? false,
    isDir: (rel: string) => row.dirs?.includes(rel) ?? false,
    ...(lists === undefined ? {} : { files: (rel: string) => [...(lists[rel] ?? [])] }),
    ...(followed === undefined
      ? {}
      : {
          followed: (paths: readonly string[]) =>
            new Set(paths.filter((path) => followed.includes(path.replace(/^\/repo\//, '')))),
        }),
    branch: row.branch ?? 'feat/x',
    ...(row.maintenance === true ? { maintenance: true } : {}),
  };
}

function decideRow(row: Row): Decision {
  return decide(
    { tool_name: 'Bash', tool_input: { command: row.command }, ...(row.role === '' ? {} : { agent_type: row.role }) },
    pathCtx(row),
  );
}

/** Every decision of the three sources, with a label for the failure message. */
function allDecisions(): { label: string; decision: Decision }[] {
  const out: { label: string; decision: Decision }[] = [];
  for (const base of BASES) {
    const ctx = base.ctx ?? { maintenance: false, files: {} };
    for (const { role } of base.roles)
      out.push({
        label: `corpus ${role || 'main'}: ${base.command}`,
        decision: decideBase(base.command, role, ctx),
      });
    for (const form of FORMS)
      for (const { role } of base.roles)
        out.push({
          label: `form ${form.name} ${role || 'main'}: ${base.command}`,
          decision: decideBase(form.make(base.command), role, ctx),
        });
  }
  for (const row of PATH_CORPUS)
    out.push({ label: `path ${row.role || 'main'}: ${row.command.slice(0, 80)}`, decision: decideRow(row) });
  for (const testCase of CASES) out.push({ label: `case ${testCase.group}`, decision: decideCase(testCase) });
  return out;
}

describe('refusal-rule-id/AC-2 the id is carried beside the decision', () => {
  test('refusal-rule-id/AC-2 every targeted case is refused today, so it can carry an id (precondition)', () => {
    const not = CASES.filter((testCase) => decideCase(testCase).deny.length === 0).map((testCase) => testCase.group);
    expect(not).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-2 Decision keeps exactly its fields: the id is not in the decision', () => {
    for (const testCase of CASES) {
      const keys = Object.keys(decideCase(testCase));
      expect(
        keys.filter((k) => !['allow', 'ask', 'context', 'deny'].includes(k)),
        testCase.group,
      ).toStrictEqual([]);
      expect(keys, testCase.group).toEqual(expect.arrayContaining(['ask', 'context', 'deny']));
    }
  });

  test('refusal-rule-id/AC-2 ruleIdsOf gives exactly one listed id per deny reason, in order, over the attack corpus, the path corpus and the cases', async () => {
    const { RULE_IDS, ruleIdsOf } = await rules();
    const list = new Set(RULE_IDS);
    const errors: string[] = [];
    for (const { label, decision } of allDecisions()) {
      if (decision.deny.length === 0) continue;
      const ids = ruleIdsOf(decision);
      if (ids.length !== decision.deny.length)
        errors.push(`${label}: ${String(ids.length)} ids for ${String(decision.deny.length)} reasons`);
      else if (ids.some((id) => !list.has(id))) errors.push(`${label}: id outside the list: ${ids.join(',')}`);
      // decide() never crashes here, so internal-error can only be a padded missing id.
      else if (ids.includes('internal-error')) errors.push(`${label}: internal-error from decide(): ${ids.join(',')}`);
    }
    expect(errors.slice(0, 20)).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-2 ruleIdsOf of a decision without deny reasons is empty', async () => {
    const { ruleIdsOf } = await rules();
    expect(ruleIdsOf(decide(bash('git status'), ctxFor()))).toStrictEqual([]);
    expect(ruleIdsOf(empty())).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-2 every id except internal-error is produced by at least one case', async () => {
    const { RULE_IDS, ruleIdsOf } = await rules();
    const produced = new Set<string>();
    for (const { decision } of allDecisions()) for (const id of ruleIdsOf(decision)) produced.add(id);
    const missing = RULE_IDS.filter((id) => id !== 'internal-error' && !produced.has(id));
    // The developer adds a case to GEVALLEN for any id listed here.
    expect(missing).toStrictEqual([]);
    expect(produced.size).toBeGreaterThan(1);
  });

  test('refusal-rule-id/AC-2 the main groups produce different ids (one id per rule group, not one for all)', async () => {
    const { ruleIdsOf } = await rules();
    const per = (payload: unknown) => ruleIdsOf(decide(payload, ctxFor()));
    const generated = per(write('src/api/db/schema.ts', 'x'));
    const migration = per(write('db/migrations/20261009000000_baseline.sql', 'x'));
    const push = per(bash('git push origin main'));
    expect(generated).toHaveLength(1);
    expect(migration).toHaveLength(1);
    expect(push).toHaveLength(1);
    expect(new Set([generated[0], migration[0], push[0]]).size).toBe(3);
  });

  test('refusal-rule-id/AC-2 refuse() adds reasons with an id; ruleIdsOf lists them in order', async () => {
    const { RULE_IDS, refuse, ruleIdsOf } = await rules();
    const [a, b] = [RULE_IDS[0] ?? 'a', RULE_IDS[1] ?? 'b'];
    const d = empty();
    refuse(d, a, 'one', 'two');
    refuse(d, b, 'three');
    expect(d.deny).toStrictEqual(['one', 'two', 'three']);
    expect(ruleIdsOf(d)).toStrictEqual([a, a, b]);
    expect(Object.keys(d).sort()).toStrictEqual(['ask', 'context', 'deny']);
  });

  test('refusal-rule-id/AC-2 mergeRefusals within-from only: drops duplicates inside from, keeps those already in to, ids follow', async () => {
    const { RULE_IDS, refuse, mergeRefusals, ruleIdsOf } = await rules();
    const [a, b, c] = [RULE_IDS[0] ?? 'a', RULE_IDS[1] ?? 'b', RULE_IDS[2] ?? RULE_IDS[0] ?? 'c'];
    const from = empty();
    refuse(from, a, 'x');
    refuse(from, b, 'x');
    refuse(from, b, 'y');
    const to = empty();
    refuse(to, c, 'y');
    mergeRefusals(from, to, { againstTarget: false });
    expect(to.deny).toStrictEqual(['y', 'x', 'y']);
    expect(ruleIdsOf(to)).toStrictEqual([c, a, b]);
  });

  test('refusal-rule-id/AC-2 mergeRefusals againstTarget: also skips texts already in to; the target keeps its id', async () => {
    const { RULE_IDS, refuse, mergeRefusals, ruleIdsOf } = await rules();
    const [a, b, c] = [RULE_IDS[0] ?? 'a', RULE_IDS[1] ?? 'b', RULE_IDS[2] ?? RULE_IDS[0] ?? 'c'];
    const from = empty();
    refuse(from, a, 'x');
    refuse(from, b, 'y');
    refuse(from, b, 'z');
    const to = empty();
    refuse(to, c, 'y');
    mergeRefusals(from, to, { againstTarget: true });
    expect(to.deny).toStrictEqual(['y', 'x', 'z']);
    expect(ruleIdsOf(to)).toStrictEqual([c, a, b]);
  });

  test('refusal-rule-id/AC-2 a merge that drops a duplicate text keeps the id of the first occurrence', async () => {
    const { RULE_IDS, refuse, mergeRefusals, ruleIdsOf } = await rules();
    const [a, b] = [RULE_IDS[0] ?? 'a', RULE_IDS[1] ?? 'b'];
    const from = empty();
    refuse(from, a, 'same');
    refuse(from, b, 'same');
    const to = empty();
    mergeRefusals(from, to, { againstTarget: true });
    expect(to.deny).toStrictEqual(['same']);
    expect(ruleIdsOf(to)).toStrictEqual([a]);
    const to2 = empty();
    mergeRefusals(from, to2, { againstTarget: false });
    expect(to2.deny).toStrictEqual(['same']);
    expect(ruleIdsOf(to2)).toStrictEqual([a]);
  });

  test('refusal-rule-id/AC-2 mergeRefusals moves ask and context unchanged', async () => {
    const { mergeRefusals } = await rules();
    const from: Decision = { deny: [], ask: ['q', 'q'], context: ['c'] };
    const to: Decision = { deny: [], ask: ['q0'], context: [] };
    mergeRefusals(from, to, { againstTarget: true });
    expect(to.deny).toStrictEqual([]);
    expect(to.ask).toStrictEqual(['q0', 'q']);
    expect(to.context).toStrictEqual(['c']);
    const to2: Decision = { deny: [], ask: ['q'], context: [] };
    mergeRefusals(from, to2, { againstTarget: false });
    expect(to2.ask).toStrictEqual(['q', 'q']);
    expect(to2.context).toStrictEqual(['c']);
  });

  test('refusal-rule-id/AC-2 amendLast appends text to the last reason and keeps its id (the takeoverRoute)', async () => {
    const { RULE_IDS, refuse, amendLast, ruleIdsOf } = await rules();
    const [a, b] = [RULE_IDS[0] ?? 'a', RULE_IDS[1] ?? 'b'];
    const d = empty();
    refuse(d, a, 'first');
    refuse(d, b, 'last');
    amendLast(d, 'route');
    expect(d.deny).toStrictEqual(['first', 'last; route']);
    expect(ruleIdsOf(d)).toStrictEqual([a, b]);
  });

  test('refusal-rule-id/AC-2 the route text of takeoverRoute keeps the id in a real decision', async () => {
    const { ruleIdsOf } = await rules();
    const d = decide(write('src/api/routes/a.test.ts', 'x', 'developer'), ctxFor());
    // Whether the route is appended or not, ids and reasons stay one to one.
    expect(d.deny.length).toBeGreaterThan(0);
    expect(ruleIdsOf(d)).toHaveLength(d.deny.length);
  });
});

// ---------- AC-3: static detector ----------

const FORBIDDEN: readonly { form: string; regex: RegExp }[] = [
  { form: '.deny.push', regex: /\.\s*deny\s*\.\s*push\b/ },
  { form: '.deny.unshift', regex: /\.\s*deny\s*\.\s*unshift\b/ },
  { form: '.deny.splice', regex: /\.\s*deny\s*\.\s*splice\b/ },
  { form: '.deny[…] =', regex: /\.\s*deny\s*\[[^\]]*\]\s*=(?!=)/ },
  { form: '.deny =', regex: /\.\s*deny\s*=(?!=)/ },
  { form: '[…].push', regex: /\[[^\]\n]+\]\s*\.\s*push\b/ },
];

/** Code without comments (line comments after whitespace or at the start, and block comments). */
function withoutComment(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

function findForbidden(source: string): string[] {
  const code = withoutComment(source);
  return FORBIDDEN.filter(({ regex }) => regex.test(code)).map(({ form }) => form);
}

describe('refusal-rule-id/AC-3 only the helpers change a deny list', () => {
  test.each([
    ['.deny.push', 'decision.deny.push("x");', '.deny.push'],
    ['.deny.unshift', 'decision.deny.unshift("x");', '.deny.unshift'],
    ['.deny.splice', 'd.deny.splice(0, 1);', '.deny.splice'],
    ['.deny[…] =', 'decision.deny[laatste] = `${x}`;', '.deny[…] ='],
    ['.deny =', 'decision.deny = [];', '.deny ='],
    ['[…].push', 'decision[key].push(message);', '[…].push'],
    ['spread push', 'decision.deny.push(...gitForbidden(a));', '.deny.push'],
  ])('refusal-rule-id/AC-3 detector self-test: catches %s', (_name, source, expected) => {
    expect(findForbidden(source)).toContain(expected);
  });

  test('refusal-rule-id/AC-3 detector self-test: leaves the helpers, comparisons, comments and reads alone', () => {
    const good = [
      'refuse(decision, "id", "x");',
      'mergeRefusals(from, to, { againstTarget: true });',
      'amendLast(decision, text);',
      'if (decision.deny.length > 0) return;',
      'if (d.deny === other) x();',
      'const copy = [...decision.deny];',
      '// decision.deny.push("x") in a comment',
      '/* decision.deny[0] = 1 */',
    ].join('\n');
    expect(findForbidden(good)).toStrictEqual([]);
  });

  const MODULES = ((): string[] => {
    const dir = path.join(root, 'rails/hooks/lib');
    const fixed = ['role-gate.mjs', 'self-loading.mjs'];
    const more = readdirSync(dir)
      .filter((f) => f.endsWith('.mjs') && f !== 'refusal-rules.mjs' && !fixed.includes(f))
      .filter((f) => /\bdeny\s*:\s*\[\s*\]|\.deny\s*\.\s*push\b/.test(readFileSync(path.join(dir, f), 'utf8')));
    return [...fixed, ...more].map((f) => path.join('rails/hooks/lib', f));
  })();

  test.each(MODULES)('refusal-rule-id/AC-3 %s changes no deny list directly', (rel) => {
    const source = readFileSync(path.join(root, rel), 'utf8');
    expect(findForbidden(source)).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-3 the modules checked include role-gate.mjs and self-loading.mjs, never refusal-rules.mjs', () => {
    expect(MODULES).toContain('rails/hooks/lib/role-gate.mjs');
    expect(MODULES).toContain('rails/hooks/lib/self-loading.mjs');
    expect(MODULES.some((m) => m.endsWith('refusal-rules.mjs'))).toBe(false);
  });

  test('refusal-rule-id/AC-3 role-gate.mjs and self-loading.mjs use the helpers', () => {
    const source = ['role-gate.mjs', 'self-loading.mjs']
      .map((f) => readFileSync(path.join(root, 'rails/hooks/lib', f), 'utf8'))
      .join('\n');
    expect(source).toMatch(/\brefuse\(/);
    expect(source).toMatch(/\bmergeRefusals\(/);
    expect(source).toMatch(/\bamendLast\(/);
  });
});

// ---------- AC-4 to AC-6: the role gate as a process ----------

const APP_ORIGIN = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'remote.origin.url',
  GIT_CONFIG_VALUE_0: 'https://github.com/acme/app.git',
};
const SESSION = 'refusal-sess-1';

function tmp(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runGate(payload: Record<string, unknown>, measurementDir: string | undefined): Result {
  const result = spawnSync('node', ['rails/hooks/role-gate.mjs'], {
    cwd: root,
    input: JSON.stringify({ session_id: SESSION, hook_event_name: 'PreToolUse', cwd: root, ...payload }),
    encoding: 'utf8',
    env: envWith(process.env, { ...APP_ORIGIN, CLAUDE_PROJECT_DIR: root, METRICS_DIR: measurementDir }),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const bashPayload = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

function lines(dir: string): Record<string, unknown>[] {
  const file = path.join(dir, `${SESSION}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => unsafeCast<Record<string, unknown>>(JSON.parse(l), 'a metrics line is a JSON object'));
}

const refusals = (dir: string) => lines(dir).filter((l) => l['e'] === 'Refusal');

describe('refusal-rule-id/AC-4 the role gate records one Refusal line per deny reason', () => {
  test('refusal-rule-id/AC-4 a deny verdict writes one line with exactly {t,e,s,b,a,k,r}', async () => {
    const dir = tmp('refusal-metrics-');
    const command = 'git push origin main';
    const result = runGate(bashPayload(command), dir);
    expect(result.status).toBe(2);
    const lines = refusals(dir);
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(Object.keys(line).sort()).toStrictEqual(['a', 'b', 'e', 'k', 'r', 's', 't']);
    expect(line['e']).toBe('Refusal');
    expect(line['s']).toBe(SESSION);
    expect(line['a']).toBe('main-session');
    expect(line['k']).toBe(key('Bash', { command }, root));
    expect(typeof line['b']).toBe('string');
    expect(Number.isNaN(Date.parse(String(line['t'])))).toBe(false);
    const { RULE_IDS } = await rules();
    expect(RULE_IDS).toContain(line['r']);
  });

  test('refusal-rule-id/AC-4 the line carries the role of a subagent in a', () => {
    const dir = tmp('refusal-metrics-');
    const result = runGate(bashPayload('git push origin main', 'developer'), dir);
    expect(result.status).toBe(2);
    // Two deny reasons here (push to main, push by a subagent): one line per reason (OV-3), each with the role.
    const roles = refusals(dir).map((l) => l['a']);
    expect(roles).toStrictEqual(
      result.stderr
        .trim()
        .split('\n')
        .map(() => 'developer'),
    );
  });

  test('refusal-rule-id/AC-4 one line per deny reason, ids in the order of the reasons', async () => {
    const { ruleIdsOf } = await rules();
    const command = 'git commit --no-verify -m x && gh pr review 12 --approve';
    const reasons = decide(bash(command), ctxFor());
    expect(reasons.deny.length, 'precondition: two deny reasons').toBeGreaterThan(1);
    const dir = tmp('refusal-metrics-');
    const result = runGate(bashPayload(command), dir);
    expect(result.status).toBe(2);
    const lines = refusals(dir);
    // Same decision in the process (the real context may add reasons), so compare with the stderr, one line each.
    expect(lines).toHaveLength(result.stderr.trim().split('\n').length);
    expect(lines.length).toBeGreaterThan(1);
    expect(ruleIdsOf(reasons).length).toBe(reasons.deny.length);
  });

  test('refusal-rule-id/AC-4 never the reason text, the command arguments beyond the key, or content', () => {
    const dir = tmp('refusal-metrics-');
    const secret = 'topsecret-value-123';
    runGate(bashPayload(`git commit --no-verify -m ${secret}`), dir);
    const file = path.join(dir, `${SESSION}.jsonl`);
    expect(existsSync(file)).toBe(true);
    const content = readFileSync(file, 'utf8');
    expect(content).not.toContain(secret);
    expect(content).not.toContain('--no-verify');
    expect(content).not.toContain('forbidden');
    expect(refusals(dir).length).toBeGreaterThan(0);
  });

  test('refusal-rule-id/AC-4 a Write that is refused records the path key, not the content', () => {
    const dir = tmp('refusal-metrics-');
    const result = runGate(
      {
        tool_name: 'Write',
        tool_input: { file_path: path.join(root, 'src/api/db/schema.ts'), content: 'SECRET-BODY' },
      },
      dir,
    );
    expect(result.status).toBe(2);
    const lines = refusals(dir);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.['k']).toBe('src/api/db/schema.ts');
    expect(readFileSync(path.join(dir, `${SESSION}.jsonl`), 'utf8')).not.toContain('SECRET-BODY');
  });

  test('refusal-rule-id/AC-4 an ask verdict writes nothing', () => {
    const dir = tmp('refusal-metrics-');
    const result = runGate(bashPayload('echo x > scripts/x.ts'), dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('"permissionDecision":"ask"');
    expect(lines(dir)).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-4 an allow verdict writes nothing', () => {
    const dir = tmp('refusal-metrics-');
    const result = runGate(bashPayload('git status'), dir);
    expect(result.status).toBe(0);
    expect(lines(dir)).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-4 a context-only verdict writes nothing', () => {
    const dir = tmp('refusal-metrics-');
    const result = runGate(bashPayload('echo x > src/core/x.ts'), dir);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('"permissionDecision":"ask"');
    expect(result.stdout).toContain('additionalContext');
    expect(lines(dir)).toStrictEqual([]);
  });

  test('refusal-rule-id/AC-4 without a storage directory nothing is written', () => {
    // Outside a git repo and without METRICS_DIR there is no storage directory (`storageDir` gives null).
    const cwd = tmp('refusal-norepo-');
    const result = runGate({ ...bashPayload('git push origin main'), cwd }, undefined);
    expect(result.stderr).not.toBe('');
    const besides = readdirSync(cwd);
    expect(besides).toStrictEqual([]);
  });
});

function wrongRepo(): string {
  // A temporary git repo without `.claude/gates.json`: `roleGateContext` throws (the role gate fails closed).
  const dir = tmp('refusal-nogates-');
  for (const args of [
    ['init', '-q'],
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'test: empty',
    ],
    ['update-ref', 'refs/remotes/origin/main', 'HEAD'],
  ])
    execFileSync('git', args, { cwd: dir });
  return dir;
}

describe('refusal-rule-id/AC-5 the recorder never changes a verdict', () => {
  const testCases: [string, () => Record<string, unknown>][] = [
    ['deny', () => bashPayload('git push origin main')],
    ['ask', () => bashPayload('echo x > scripts/x.ts')],
    ['allow', () => bashPayload('git status')],
    ['context-only', () => bashPayload('echo x > src/core/x.ts')],
    ['internal error', () => ({ ...bashPayload('git status'), cwd: wrongRepo() })],
  ];

  test.each(testCases)(
    'refusal-rule-id/AC-5 %s: a METRICS_DIR that is a file gives the same exit code, stdout and stderr as a writable directory',
    (_name, make) => {
      const payload = make();
      const good = runGate(payload, tmp('refusal-ok-'));
      const file = path.join(tmp('refusal-file-'), 'geen-map');
      writeFileSync(file, 'x');
      const piece = runGate(payload, file);
      expect(piece).toStrictEqual(good);
      expect(readFileSync(file, 'utf8')).toBe('x');
    },
  );

  test('refusal-rule-id/AC-5 a directory that is not writable gives the same result too', () => {
    const payload = bashPayload('git push origin main');
    const good = runGate(payload, tmp('refusal-ok-'));
    const closing = tmp('refusal-ro-');
    execFileSync('chmod', ['555', closing]);
    const piece = runGate(payload, path.join(closing, 'onderliggend'));
    expect(piece).toStrictEqual(good);
    expect(good.status).toBe(2);
  });

  test('refusal-rule-id/AC-5 the deny exit code and message are the same as without recording (sanity: exit 2, rolhek: lines)', () => {
    const result = runGate(bashPayload('git push origin main'), tmp('refusal-ok-'));
    expect(result.status).toBe(2);
    expect(result.stderr).toBe('role gate: push to main is forbidden; open a PR\n');
    expect(result.stdout).toBe('');
  });
});

describe('refusal-rule-id/AC-6 an internal error is refused and recorded', () => {
  test('refusal-rule-id/AC-6 exit 2, the same message, and one line with r internal-error', () => {
    const dir = tmp('refusal-metrics-');
    const cwd = wrongRepo();
    const result = runGate({ ...bashPayload('git status'), cwd }, dir);
    expect(result.status).toBe(2);
    expect(result.stderr.startsWith('role gate: internal error, so refused:')).toBe(true);
    expect(result.stdout).toBe('');
    const lines = refusals(dir);
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(Object.keys(line).sort()).toStrictEqual(['a', 'b', 'e', 'k', 'r', 's', 't']);
    expect(line['r']).toBe('internal-error');
    expect(line['e']).toBe('Refusal');
    expect(line['s']).toBe(SESSION);
    expect(line['k']).toBe('git status');
  });

  test('refusal-rule-id/AC-6 internal-error is in the list', async () => {
    const { RULE_IDS } = await rules();
    expect(RULE_IDS).toContain('internal-error');
  });
});

// ---------- AC-7: the overview ignores Refusal lines ----------

function shopWith(withRefusal: boolean): string {
  const dir = tmp('refusal-overview-');
  const base = { t: '2026-12-19T10:00:00.000Z', s: 'sess-r', b: 'feat/x', a: 'main-session' };
  const records: Record<string, unknown>[] = [
    { ...base, e: 'UserPromptSubmit' },
    { ...base, e: 'PreToolUse', tool: 'Bash', id: 'tool-1', k: 'git status' },
    { ...base, e: 'PreToolUse', tool: 'Bash', id: 'tool-2', k: 'git push' },
    { ...base, e: 'PermissionDenied', tool: 'Bash', id: 'tool-2', k: 'git push' },
    { ...base, a: 'developer', e: 'PreToolUse', tool: 'Edit', id: 'tool-3', k: 'src/a.ts' },
    { ...base, e: 'Stop' },
  ];
  const extra = withRefusal
    ? [
        { ...base, e: 'Refusal', k: 'git push', r: 'git-command' },
        { ...base, a: 'developer', e: 'Refusal', k: 'src/a.ts', r: 'internal-error' },
        { ...base, a: 'developer', e: 'Refusal', k: 'src/a.ts', r: 'internal-error' },
      ]
    : [];
  const all = [...records.slice(0, 3), ...extra, ...records.slice(3)];
  writeFileSync(path.join(dir, 'sess-r.jsonl'), `${all.map((r) => JSON.stringify(r)).join('\n')}\n`);
  return dir;
}

function measurement(dir: string, ...args: string[]): string {
  const cwd = tmp('refusal-overview-cwd-');
  const result = spawnSync('node', [path.join(root, 'scripts/kit/metrics.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: envWith(process.env, { METRICS_DIR: dir, METRICS_GH: 'false' }),
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

// CHANGED (spec schaduwmodus-weg): the title no longer compares with the removed Schaduw line.
describe('refusal-rule-id/AC-7 pnpm metrics skips a Refusal line', () => {
  test('refusal-rule-id/AC-7 the text overview with and without Refusal lines is equal', () => {
    const without = measurement(shopWith(false));
    const withIt = measurement(shopWith(true));
    expect(without).toContain('feat/x');
    expect(withIt).toBe(without);
  });

  test('refusal-rule-id/AC-7 the --json overview with and without Refusal lines is equal', () => {
    const without = measurement(shopWith(false), '--json');
    const withIt = measurement(shopWith(true), '--json');
    expect(
      Object.keys(unsafeCast<Record<string, unknown>>(JSON.parse(without), 'overview JSON')).length,
    ).toBeGreaterThan(0);
    expect(withIt).toBe(without);
  });

  test('refusal-rule-id/AC-7 per branch and per session selections are equal too', () => {
    for (const args of [
      ['--branch', 'feat/x'],
      ['--session', 'sess-r', '--json'],
    ]) {
      expect(measurement(shopWith(true), ...args)).toBe(measurement(shopWith(false), ...args));
    }
  });

  test('refusal-rule-id/AC-7 the help text says Refusal lines count nowhere', () => {
    const help = spawnSync('node', [path.join(root, 'scripts/kit/metrics.mjs'), '--help'], { encoding: 'utf8' }).stdout;
    expect(help).toContain('Refusal');
  });
});

// ---------- AC-8: docs ----------

describe('refusal-rule-id/AC-8 the docs name the Refusal record', () => {
  test('refusal-rule-id/AC-8 R-ROLE-09 in docs/framework.md names Refusal or the rule id', () => {
    const line = readFileSync(path.join(root, 'docs/framework.md'), 'utf8')
      .split('\n')
      .find((l) => l.includes('**R-ROLE-09**'));
    expect(line).toBeDefined();
    expect(line).toMatch(/Refusal|rule id/);
  });

  test('refusal-rule-id/AC-8 "Reading measurements" in docs/operations/agent-walkthrough.md names Refusal', () => {
    const text = readFileSync(path.join(root, 'docs/operations/agent-walkthrough.md'), 'utf8');
    const start = text.indexOf('## Reading measurements');
    expect(start).toBeGreaterThanOrEqual(0);
    const next = text.indexOf('\n## ', start + 1);
    const section = text.slice(start, next === -1 ? undefined : next);
    expect(section).toContain('Refusal');
  });

  test('refusal-rule-id/AC-8 the help text of scripts/kit/metrics.mjs names Refusal', () => {
    const source = readFileSync(path.join(root, 'scripts/kit/metrics.mjs'), 'utf8');
    const start = source.indexOf('const HELP = `');
    const end = source.indexOf('`;', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(source.slice(start, end)).toContain('Refusal');
  });
});
