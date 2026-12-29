import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MESSAGE } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// compacte-kennisbasis-rails/AC-2 (ADR 0053 point 2, ADR 0063 point 1): the role gate also gives `a4` on an archived
// ADR, because via `documentKind` it recognises the archive path as an ADR. Real payloads; main has the archived ADRs.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];

const adr = (nr: string, status: string, decision = 'Something.'): string =>
  `# ${nr} — Old\n\nStatus: ${status}\n\n## Besluit\n\n${decision}\n`;

const LAPSED = 'docs/adr/archief/0096-vervallen.md';
const REPLACED = 'docs/adr/archief/0095-vervangen.md';
const FILES: Record<string, string> = {
  [LAPSED]: adr('0096', 'vervallen'),
  [REPLACED]: adr('0095', 'vervangen door 0098'),
  'docs/adr/0098-actief.md': adr('0098', 'geaccepteerd'),
};

function run(payload: unknown) {
  const ctx: Ctx = {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
    authority: {
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: (file) => FILES[file] ?? null,
      working: (file) => FILES[file] ?? null,
      safe: () => true,
    },
  };
  return decide(payload, ctx);
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...as(agent),
});
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });

// main session and architect (no agent_type or `architect`) write an owner status, but no one changes an archived ADR.
const ROLES = [
  ['main session', undefined],
  ['architect', 'architect'],
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['reviewer', 'reviewer'],
] as const;

describe.each(ROLES)('compacte-kennisbasis-rails/AC-2: %s changes an archived ADR', (role, agent) => {
  test.each([
    ['vervallen', LAPSED, 'Status: vervallen'],
    ['vervangen door NNNN', REPLACED, 'Status: vervangen door 0098'],
  ])('compacte-kennisbasis-rails/AC-2 Write with other content (%s): refused with A4_MESSAGE', (_name, path, line) => {
    const number = path.slice('docs/adr/archief/'.length, 'docs/adr/archief/'.length + 4);
    const text = `# ${number} — Old\n\n${line}\n\n## Besluit\n\nSomething else.\n`;
    const message = run(write(path, text, agent)).deny.join('\n');
    // tester and reviewer are already refused by their role rule (docs/adr is not their path), no A4 message.
    if (!['tester', 'reviewer'].includes(role)) expect(message).toContain(A4_MESSAGE);
    else expect(message).not.toBe('');
  });

  test('compacte-kennisbasis-rails/AC-2 Edit of the content: refused with A4_MESSAGE', () => {
    const message = run(edit(LAPSED, ['Something.', 'Something else.'], agent)).deny.join('\n');
    if (!['tester', 'reviewer'].includes(role)) expect(message).toContain(A4_MESSAGE);
    else expect(message).not.toBe('');
  });

  test('compacte-kennisbasis-rails/AC-2 Edit of the status back to voorgesteld: refused with A4_MESSAGE', () => {
    const message = run(edit(LAPSED, ['vervallen', 'voorgesteld'], agent)).deny.join('\n');
    if (!['tester', 'reviewer'].includes(role)) expect(message).toContain(A4_MESSAGE);
    else expect(message).not.toBe('');
  });
});

// Owner decision (ADR 0053): deleting from archief/ is refused absolutely, also for main session and architect.
describe.each(ROLES.filter(([role]) => ['main session', 'architect', 'developer'].includes(role)))(
  'compacte-kennisbasis-rails/AC-2: %s deletes an archived ADR',
  (_role, agent) => {
    test.each([
      ['rm', (path: string) => `rm ${path}`],
      ['git rm', (path: string) => `git rm -q ${path}`],
      ['unlink', (path: string) => `unlink ${path}`],
    ])('compacte-kennisbasis-rails/AC-2 %s: refused with A4_MESSAGE', (_action, command) => {
      for (const path of [LAPSED, REPLACED])
        expect(run(bash(command(path), agent)).deny.join('\n')).toContain(A4_MESSAGE);
    });

    test('compacte-kennisbasis-rails/AC-2 Write with empty content: refused', () => {
      for (const path of [LAPSED, REPLACED]) expect(run(write(path, '', agent)).deny).not.toHaveLength(0);
    });
  },
);
