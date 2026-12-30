// english-conversion-contract/AC-3: the status line of a spec or ADR holds a word of the closed list. The role gate
// refuses a word outside it for every role, and a document that already has one on the base counts as decided: what
// touches it gets the verdict of the same document with `approved` or `accepted`.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

const ROOT = '/repo';
const SPEC = 'docs/template/specs/demo.md';
const ADR = 'docs/adr/0027-demo.md';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;
const BASES = ['with authority', 'without authority'] as const;
type Base = (typeof BASES)[number];
const ROLES = ['', 'architect', 'developer', 'tester', 'reviewer'] as const;
type Role = (typeof ROLES)[number];

const spec = (status: string, body = 'Kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\n${body}\n\n## Acceptance criteria\n\n- **demo/AC-1** — x.\n`;
const adr = (status: string, body = 'Exact.'): string =>
  `# 0027 — Demo\n\nStatus: ${status}\n\n## Decision\n\n${body}\n`;

function gate(files: Record<string, string>, role: Role, base: Base) {
  const authority: Authority = {
    registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
    repository: 'BramLambertJansen/template',
    branch: 'feat/x',
    trusted: (file) => files[file] ?? null,
    working: (file) => files[file] ?? null,
    safe: () => true,
  };
  return (tool: string, input: Record<string, string>) =>
    decide(
      { tool_name: tool, tool_input: input, ...(role === '' ? {} : { agent_type: role }) },
      {
        root: ROOT,
        cwd: ROOT,
        config,
        read: (rel: string) => files[rel] ?? null,
        committed: (rel: string) => rel in files,
        isDir: () => false,
        branch: 'feat/x',
        authority: base === 'with authority' ? authority : null,
      },
    );
}

const line = (file: string, status: string): string => `${file === ADR ? 'Status' : 'status'}: ${status}`;
const text = (file: string, status: string, body?: string): string =>
  file === ADR ? adr(status, body) : spec(status, body);
const edit = (file: string, from: string, to: string) => ({
  file_path: `${ROOT}/${file}`,
  old_string: from,
  new_string: to,
});

/** The deny lines of writing `status`, by Edit over a proposed document and by Write of a new one. */
function written(file: string, status: string, role: Role): { way: string; deny: string[] }[] {
  return BASES.flatMap((base) => {
    const run = gate({ [file]: text(file, 'proposed') }, role, base);
    const fresh = gate({}, role, base);
    return [
      { way: `Edit, ${base}`, deny: run('Edit', edit(file, line(file, 'proposed'), line(file, status))).deny },
      {
        way: `Write, ${base}`,
        deny: fresh('Write', { file_path: `${ROOT}/${file}`, content: text(file, status) }).deny,
      },
    ];
  });
}

const OUTSIDE = [
  { file: SPEC, status: 'goedgekeurd', word: 'goedgekeurd' },
  { file: SPEC, status: 'gebouwd', word: 'gebouwd' },
  { file: SPEC, status: 'gebouwd # #12', word: 'gebouwd' },
  { file: SPEC, status: 'xyzzy', word: 'xyzzy' },
  { file: ADR, status: 'geaccepteerd', word: 'geaccepteerd' },
  { file: ADR, status: 'vervangen door 0001', word: 'vervangen' },
];

describe('english-conversion-contract/AC-3: approving is not for the developer and the tester', () => {
  test.each([
    { file: SPEC, status: 'approved', role: 'developer' as const },
    { file: SPEC, status: 'approved', role: 'tester' as const },
    { file: ADR, status: 'accepted', role: 'developer' as const },
    { file: ADR, status: 'accepted', role: 'tester' as const },
  ])(
    'english-conversion-contract/AC-3: a developer writing approved or accepted is refused ($role, $status)',
    ({ file, status, role }) => {
      // With the authority the hook reads from the trusted base; the tester never gets one.
      const found = written(file, status, role).filter(({ way }) => way.endsWith(', with authority'));
      expect(found).toHaveLength(2);
      for (const { way, deny } of found) expect(deny, way).not.toStrictEqual([]);
    },
  );

  test('english-conversion-contract/AC-3: control: the main session and the architect may write approved', () => {
    for (const role of ['', 'architect'] as const) {
      const run = gate({ [SPEC]: spec('proposed') }, role, 'with authority');
      expect(run('Edit', edit(SPEC, 'status: proposed', 'status: approved')).deny, role).toStrictEqual([]);
    }
  });
});

describe('english-conversion-contract/AC-3: a status word outside the list is refused for every role', () => {
  test.each(OUTSIDE)(
    'english-conversion-contract/AC-3: a new status line "$status" outside the list is refused for every role',
    ({ file, status, word }) => {
      for (const role of ROLES)
        for (const { way, deny } of written(file, status, role))
          expect(deny.join('\n'), `${role || 'main session'}, ${way}`).toContain(`unknown status "${word}`);
    },
  );

  test('english-conversion-contract/AC-3: a new built status line is refused', () => {
    for (const role of ROLES)
      for (const { way, deny } of written(SPEC, 'built', role))
        expect(deny.join('\n'), `${role || 'main session'}, ${way}: the word "built"`).toContain(
          'unknown status "built"',
        );
  });
});

type Verdict = 'deny' | 'ask' | 'door';
type Act = (file: string, status: string) => [string, Record<string, string>];
const ACTS: readonly (readonly [string, Act])[] = [
  ['rm', (file) => ['Bash', { command: `rm ${file}` }]],
  ['git rm', (file) => ['Bash', { command: `git rm ${file}` }]],
  ['rewriting the body', (file) => ['Edit', edit(file, file === ADR ? 'Exact.' : 'Kit.', 'Something else entirely.')]],
  ['status to proposed', (file, status) => ['Edit', edit(file, line(file, status), line(file, 'proposed'))]],
  ['status to withdrawn', (file, status) => ['Edit', edit(file, line(file, status), line(file, 'withdrawn'))]],
];
const ON_BASE = [
  { file: SPEC, old: 'goedgekeurd', english: 'approved' },
  { file: SPEC, old: 'gebouwd', english: 'approved' },
  { file: SPEC, old: 'built', english: 'approved' },
  { file: SPEC, old: 'xyzzy', english: 'approved' },
  { file: ADR, old: 'geaccepteerd', english: 'accepted' },
  { file: ADR, old: 'vervangen door 0001', english: 'accepted' },
];

function verdict(file: string, status: string, { act, role, base }: { act: Act; role: Role; base: Base }): Verdict {
  const [tool, input] = act(file, status);
  const decision = gate({ [file]: text(file, status) }, role, base)(tool, input);
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'door';
}

describe('english-conversion-contract/AC-3: a word outside the list on the base counts as decided', () => {
  const rows = ON_BASE.flatMap((document) => ACTS.map(([name, act]) => ({ ...document, name, act })));

  test.each(rows)(
    'english-conversion-contract/AC-3: $name on "$old" gets the verdict of "$english"',
    ({ file, old, english, act }) => {
      const found = ROLES.flatMap((role) =>
        BASES.flatMap((base) => {
          const given = verdict(file, old, { act, role, base });
          const wanted = verdict(file, english, { act, role, base });
          return given === wanted ? [] : [`${role || 'main session'}, ${base}: ${old} gives ${given}, not ${wanted}`];
        }),
      );
      expect(found).toStrictEqual([]);
    },
  );
});
