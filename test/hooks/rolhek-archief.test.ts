import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MELDING } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// compacte-kennisbasis-rails/AC-2 (ADR 0053 point 2, ADR 0063 point 1): the role gate also gives `a4` on an archived
// ADR, because via `documentKind` it recognises the archive path as an ADR. Real payloads; main has the archived ADRs.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];

const adr = (nr: string, status: string, besluit = 'Something.'): string =>
  `# ${nr} — Old\n\nStatus: ${status}\n\n## Besluit\n\n${besluit}\n`;

const VERVALLEN = 'docs/adr/archief/0096-vervallen.md';
const VERVANGEN = 'docs/adr/archief/0095-vervangen.md';
const FILES: Record<string, string> = {
  [VERVALLEN]: adr('0096', 'vervallen'),
  [VERVANGEN]: adr('0095', 'vervangen door 0098'),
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
const ROLLEN = [
  ['main session', undefined],
  ['architect', 'architect'],
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['reviewer', 'reviewer'],
  ['docs', 'docs'],
] as const;

describe.each(ROLLEN)('compacte-kennisbasis-rails/AC-2: %s changes an archived ADR', (rol, agent) => {
  test.each([
    ['vervallen', VERVALLEN, 'Status: vervallen'],
    ['vervangen door NNNN', VERVANGEN, 'Status: vervangen door 0098'],
  ])('compacte-kennisbasis-rails/AC-2 Write with other content (%s): refused with A4_MELDING', (_naam, pad, regel) => {
    const nummer = pad.slice('docs/adr/archief/'.length, 'docs/adr/archief/'.length + 4);
    const tekst = `# ${nummer} — Old\n\n${regel}\n\n## Besluit\n\nSomething else.\n`;
    const melding = run(write(pad, tekst, agent)).deny.join('\n');
    // tester, reviewer and docs are already refused by their role rule (docs/adr is not their path), no A4 message.
    if (!['tester', 'reviewer', 'docs'].includes(rol)) expect(melding).toContain(A4_MELDING);
    else expect(melding).not.toBe('');
  });

  test('compacte-kennisbasis-rails/AC-2 Edit of the content: refused with A4_MELDING', () => {
    const melding = run(edit(VERVALLEN, ['Something.', 'Something else.'], agent)).deny.join('\n');
    if (!['tester', 'reviewer', 'docs'].includes(rol)) expect(melding).toContain(A4_MELDING);
    else expect(melding).not.toBe('');
  });

  test('compacte-kennisbasis-rails/AC-2 Edit of the status back to voorgesteld: refused with A4_MELDING', () => {
    const melding = run(edit(VERVALLEN, ['vervallen', 'voorgesteld'], agent)).deny.join('\n');
    if (!['tester', 'reviewer', 'docs'].includes(rol)) expect(melding).toContain(A4_MELDING);
    else expect(melding).not.toBe('');
  });
});

// Owner decision (ADR 0053): deleting from archief/ is refused absolutely, also for main session and architect.
describe.each(ROLLEN.filter(([rol]) => ['main session', 'architect', 'developer'].includes(rol)))(
  'compacte-kennisbasis-rails/AC-2: %s deletes an archived ADR',
  (_rol, agent) => {
    test.each([
      ['rm', (pad: string) => `rm ${pad}`],
      ['git rm', (pad: string) => `git rm -q ${pad}`],
      ['unlink', (pad: string) => `unlink ${pad}`],
    ])('compacte-kennisbasis-rails/AC-2 %s: refused with A4_MELDING', (_actie, commando) => {
      for (const pad of [VERVALLEN, VERVANGEN])
        expect(run(bash(commando(pad), agent)).deny.join('\n')).toContain(A4_MELDING);
    });

    test('compacte-kennisbasis-rails/AC-2 Write with empty content: refused', () => {
      for (const pad of [VERVALLEN, VERVANGEN]) expect(run(write(pad, '', agent)).deny).not.toHaveLength(0);
    });
  },
);
