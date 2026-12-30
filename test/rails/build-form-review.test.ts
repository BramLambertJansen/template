import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decideTransition, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// docs/specs/specarchief-en-bouwvorm.md (ADR 0080), additional cases from the review of the build PR: a removed marker
// asks for new build evidence (AC-7), new content of a built spec does not belong in a PR with code (AC-7), the marker
// is left out of the digest only for a spec (AC-7), a marker only on a spec that is built on main and not in the merge
// commit (AC-7, AC-10), and the role gate looks at every path under docs/specs/archief/ (AC-3).
const SPEC = 'docs/specs/demo.md';
const AC1 = '- **demo/AC-1** — Given something, then something.';
const AC2 = '- **demo/AC-2** — Given more, then more.';
const AC2_MARKED = '- **demo/AC-2** (nog niet gebouwd) — Given more, then more.';

function spec(status: string, acs: string[] = [AC1], prose = 'Existing kit.'): string {
  return [
    '---',
    `status: ${status}`,
    'namespace: demo',
    '---',
    '',
    '# Spec demo',
    '',
    '## Hergebruik en UX',
    '',
    prose,
    '',
    '## Acceptatiecriteria',
    '',
    ...acs,
    '',
  ].join('\n');
}

// CHANGED (gebouwd-zonder-nummer/AC-20, AC text holds, ADR 0104): `decideTransition` no longer has a result `gebouwd`; removing the
// marker is not build evidence but a free change (the marker does not count in the digest).
describe('specarchief-en-bouwvorm/AC-7: removing the marker no longer gives new build evidence', () => {
  test('specarchief-en-bouwvorm/AC-7 marker gone, reference equal: vrij (no build evidence any more)', () => {
    const result = decideTransition(
      SPEC,
      spec('gebouwd # #120', [AC1, AC2_MARKED]),
      spec('gebouwd # #120', [AC1, AC2]),
    );
    expect(result.result).toBe('vrij');
  });
});

describe('specarchief-en-bouwvorm/AC-7: the marker drops out of the digest only for a spec', () => {
  test('specarchief-en-bouwvorm/AC-7 an ADR with and without a marker has another digest', () => {
    const adr = (line: string) => `# 0001 — Demo\n\nStatus: geaccepteerd\n\n${line}\n`;
    const file = 'docs/adr/0001-demo.md';
    expect(documentInfo(file, adr(AC2_MARKED))?.digest).not.toBe(documentInfo(file, adr(AC2))?.digest);
  });
});

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the case of specarchief-en-bouwvorm/AC-10 (docs:status after the
// merge) is gone with the script.

describe('specarchief-en-bouwvorm/AC-3: the role gate looks at every path under docs/specs/archief/', () => {
  const ROOT = '/repo';
  const MESSAGE = 'the archive is immutable; via Bash only';
  const ctx: Parameters<typeof decide>[1] = {
    root: ROOT,
    cwd: ROOT,
    config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
    read: () => null,
    committed: () => false,
    isDir: (rel: string) => ['docs', 'docs/specs', 'docs/specs/archief'].includes(rel),
    files: () => [],
    branch: 'feat/x',
  };

  test.each(['docs/specs/archief/_a.md', 'docs/specs/archief/x/a.md'])(
    'specarchief-en-bouwvorm/AC-3 echo x > %s is deny with the message',
    (path) => {
      const decision = decide({ tool_name: 'Bash', tool_input: { command: `echo x > ${path}` } }, ctx);
      expect(decision.deny.join('\n')).toContain(MESSAGE);
    },
  );
});
