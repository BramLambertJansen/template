import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MELDING } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// ADR 0046 points 6 and 7: the owner's merge is the acceptance. In the role gate only main session and architect may
// write an owner status (accepted, approved, withdrawn, superseded by NNNN), also without a record and also for a new
// file, and change the content of an approved spec. Developer, tester and docs stay refused (the developer does not
// write `gebouwd`: main session and architect set that in the build PR, ADR 0095). Local A4 (owner decision
// 2026-10-22): main session and architect may change the text of an accepted ADR and delete an ADR with an owner status
// (CI checks the lane and the revision rule); other roles may not. For every role `geaccepteerd` does not go back to
// `voorgesteld` and a withdrawn or superseded ADR does not change.
// The authority below has an empty registry: there is no record on main.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;

const adr = (nr: string, status: string, besluit = 'Something.'): string =>
  `# ${nr} — Demo\n\nStatus: ${status}\n\n## Besluit\n\n${besluit}\n`;
const spec = (status: string, tekst = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${tekst}\n`;

const ADR_VOORSTEL = 'docs/adr/0099-voorstel.md';
const ADR_GEACC = 'docs/adr/0098-geaccepteerd.md';
const ADR_NIEUW = 'docs/adr/0097-nieuw.md';
const SPEC_VOORSTEL = 'docs/specs/voorstel.md';
const SPEC_GOEDGEKEURD = 'docs/specs/goedgekeurd.md';
const SPEC_NIEUW = 'docs/specs/nieuw.md';

const NIEMAND = (rel: string): string =>
  `${rel}: no one writes status built any more; built follows from the AC coverage on main (ADR 0104)`;
// gebouwd-zonder-nummer/AC-8: built specs on main with a new AC `(nog niet gebouwd)` (follow-up build).
const SPEC_GEBOUWD_MET_NUMMER = 'docs/specs/gebouwd-met-nummer.md';
const SPEC_GEBOUWD_ZONDER_NUMMER = 'docs/specs/gebouwd-zonder.md';
const AC_GEMARKEERD = '- **demo/AC-2** (nog niet gebouwd) — Given more, then more.';
const AC_KAAL = '- **demo/AC-2** — Given more, then more.';

const ADR_VERVALLEN = 'docs/adr/0096-vervallen.md';
const ADR_VERVANGEN = 'docs/adr/0095-vervangen.md';

const FILES: Record<string, string> = {
  [ADR_VERVALLEN]: adr('0096', 'vervallen'),
  [ADR_VERVANGEN]: adr('0095', 'vervangen door 0098'),
  [ADR_VOORSTEL]: adr('0099', 'voorgesteld'),
  [ADR_GEACC]: adr('0098', 'geaccepteerd'),
  [SPEC_VOORSTEL]: spec('voorstel'),
  [SPEC_GOEDGEKEURD]: spec('goedgekeurd'),
  [SPEC_GEBOUWD_MET_NUMMER]: spec('gebouwd # #5', AC_GEMARKEERD),
  [SPEC_GEBOUWD_ZONDER_NUMMER]: spec('gebouwd', AC_GEMARKEERD),
};

function authority(): Authority {
  return {
    registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
    repository: 'BramLambertJansen/template',
    branch: 'feat/x',
    trusted: (file) => FILES[file] ?? null,
    working: (file) => FILES[file] ?? null,
    safe: () => true,
  };
}

function run(payload: unknown, met: 'authority' | 'zonder' = 'authority') {
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
    authority: met === 'authority' ? authority() : null,
  });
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

/** A write action that sets an owner status (or changes content of an approved spec), made anew per role. */
const SCHRIJFACTIES: [string, (agent?: string) => unknown][] = [
  ['new ADR with Status: geaccepteerd', (a) => write(ADR_NIEUW, adr('0097', 'geaccepteerd'), a)],
  ['new ADR with Status: vervallen', (a) => write(ADR_NIEUW, adr('0097', 'vervallen'), a)],
  ['new spec with status: goedgekeurd', (a) => write(SPEC_NIEUW, spec('goedgekeurd'), a)],
  ['voorgesteld ADR to geaccepteerd (Edit)', (a) => edit(ADR_VOORSTEL, ['voorgesteld', 'geaccepteerd'], a)],
  ['voorstel spec to goedgekeurd (Edit)', (a) => edit(SPEC_VOORSTEL, ['status: voorstel', 'status: goedgekeurd'], a)],
  [
    'voorstel spec to goedgekeurd with content in the same Write',
    (a) => write(SPEC_VOORSTEL, spec('goedgekeurd', 'Other content.'), a),
  ],
  ['geaccepteerd ADR to vervangen door 0097', (a) => edit(ADR_GEACC, ['geaccepteerd', 'vervangen door 0097'], a)],
  ['geaccepteerd ADR to vervallen', (a) => edit(ADR_GEACC, ['geaccepteerd', 'vervallen'], a)],
  ['goedgekeurd spec back to voorstel', (a) => edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: voorstel'], a)],
  ['goedgekeurd spec to vervallen', (a) => edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: vervallen'], a)],
  ['change the content of a goedgekeurd spec', (a) => edit(SPEC_GOEDGEKEURD, ['Existing kit.', 'New behavior.'], a)],
];

describe('main session and architect: write an owner status or the content of an approved spec without a record (points 6, 9)', () => {
  describe.each([
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
  ])('%s', (_rol, agent) => {
    test.each(SCHRIJFACTIES)('%s: allowed', (_naam, maak) => {
      const decision = run(maak(agent));
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    });
  });

  test.each(SCHRIJFACTIES.filter(([naam]) => naam.includes('goedgekeurd')))(
    '%s: allowed for the main session also without authority in the role gate',
    (_naam, maak) => {
      const decision = run(maak(undefined), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );
});

describe('developer, tester and docs: the same write actions stay refused (point 6)', () => {
  describe.each(['developer', 'tester', 'docs'])('%s', (agent) => {
    test.each(SCHRIJFACTIES)('%s: refused', (_naam, maak) => {
      expect(run(maak(agent)).deny).not.toHaveLength(0);
    });
  });

  test.each(['developer', 'tester', 'docs'])(
    '%s sets a spec to goedgekeurd itself, without authority: refused',
    (agent) => {
      const decision = run(edit(SPEC_VOORSTEL, ['status: voorstel', 'status: goedgekeurd'], agent), 'zonder');
      expect(decision.deny).not.toHaveLength(0);
    },
  );

  test('developer: writing gebouwd via Edit stays refused (only main session and architect, ADR 0095)', () => {
    const gebouwd = `status: gebouwd # #5; gevalideerd: ${'a'.repeat(40)}`;
    expect(run(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', gebouwd], 'developer')).deny).not.toHaveLength(0);
  });

  test('gebouwd-zonder-nummer/AC-13 developer: gebouwd # #<PR> without SHA via Edit stays refused (only architect and main session)', () => {
    expect(
      run(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd # #5'], 'developer')).deny,
    ).not.toHaveLength(0);
  });

  // CHANGED (samenhang-checks-rollen/AC-4, ADR 0068 point 4): the developer no longer writes a spec, not even a
  // proposal; the architect does.
  test('developer: changing a proposal is refused, the architect may do it', () => {
    const decision = run(edit(SPEC_VOORSTEL, ['Existing kit.', 'More text.'], 'developer'));
    expect(decision.deny.join('\n')).toContain('the developer writes no spec');
    const architect = run(edit(SPEC_VOORSTEL, ['Existing kit.', 'More text.'], 'architect'));
    expect([architect.deny, architect.ask]).toStrictEqual([[], []]);
  });

  // CHANGED (ADR 0104, AC-20; the case was AC-13): nobody writes `status: gebouwd` any more, not even main session
  // and architect.
  test('gebouwd-zonder-nummer/AC-13 main session and architect: gebouwd # #<PR> without SHA is refused (ADR 0104, now AC-20)', () => {
    for (const agent of [undefined, 'architect']) {
      const goedgekeurd = run(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd # #5'], agent));
      const nieuw = run(edit(SPEC_VOORSTEL, ['status: voorstel', 'status: gebouwd # #5'], agent));
      expect(goedgekeurd.deny).toContain(NIEMAND(SPEC_GOEDGEKEURD));
      expect(nieuw.deny).toContain(NIEMAND(SPEC_VOORSTEL));
    }
  });

  test('main session: gebouwd with a new SHA via Edit stays refused (ADR 0095)', () => {
    const gebouwd = `status: gebouwd # #5; gevalideerd: ${'a'.repeat(40)}`;
    expect(run(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', gebouwd]))).toMatchObject({ deny: [expect.any(String)] });
  });

  test('main session and architect: a new ADR with Status: voorgesteld stays free', () => {
    for (const agent of [undefined, 'architect'])
      expect(run(write(ADR_NIEUW, adr('0097', 'voorgesteld'), agent)).deny).toStrictEqual([]);
  });
});

// CHANGED (ADR 0104, AC-20): the role gate refuses every role setting `status: gebouwd`; the old AC-7 cases are
// rewritten.
describe('gebouwd-zonder-nummer/AC-20: writing status: gebouwd per role and per state of the trusted base (was AC-7)', () => {
  const GEBOUWD_EDIT: [string, string] = ['status: goedgekeurd', 'status: gebouwd'];

  test.each([
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
  ])('gebouwd-zonder-nummer/AC-20: %s may not set status: gebouwd, with and without a trusted base', (_rol, agent) => {
    for (const met of ['authority', 'zonder'] as const) {
      const decision = run(edit(SPEC_GOEDGEKEURD, GEBOUWD_EDIT, agent), met);
      expect(decision.deny, met).toContain(NIEMAND(SPEC_GOEDGEKEURD));
    }
  });

  test('gebouwd-zonder-nummer/AC-20: developer with a readable trusted base: refused with the shortened message, without the ADR 0095 tail', () => {
    const decision = run(edit(SPEC_GOEDGEKEURD, GEBOUWD_EDIT, 'developer'));
    expect(decision.deny).toContain(NIEMAND(SPEC_GOEDGEKEURD));
    expect(decision.deny.join('\n')).not.toContain('ADR 0095');
  });

  test('gebouwd-zonder-nummer/AC-20: developer without a readable trusted base: the same shortened refusal', () => {
    const decision = run(edit(SPEC_GOEDGEKEURD, GEBOUWD_EDIT, 'developer'), 'zonder');
    expect(decision.deny).toContain(NIEMAND(SPEC_GOEDGEKEURD));
  });

  // Tester and docs read no status decision from main (`decide` gives them no trusted base): they are refused on their
  // write access, not with the status message.
  test.each(['tester', 'docs'])('gebouwd-zonder-nummer/AC-7: %s: refused, without docs:status', (agent) => {
    const decision = run(edit(SPEC_GOEDGEKEURD, GEBOUWD_EDIT, agent));
    expect(decision.deny).not.toStrictEqual([]);
    expect(decision.deny.join('\n')).not.toContain('docs:status');
  });

  test('gebouwd-zonder-nummer/AC-20: the refusal of a full write action with gebouwd names the AC coverage and no docs:status', () => {
    const decision = run(write(SPEC_GOEDGEKEURD, spec('gebouwd', 'Other content.'), 'developer'));
    expect(decision.deny).toContain(NIEMAND(SPEC_GOEDGEKEURD));
    expect(decision.deny.join('\n')).not.toContain('docs:status');
  });
});

describe('gebouwd-zonder-nummer/AC-8: a follow-up build leaves the status line and only removes the marker', () => {
  test.each([
    ['gebouwd # #5', SPEC_GEBOUWD_MET_NUMMER],
    ['gebouwd', SPEC_GEBOUWD_ZONDER_NUMMER],
  ])('gebouwd-zonder-nummer/AC-8: main session removes the marker at status: %s: allowed', (_status, bestand) => {
    const decision = run(edit(bestand, [AC_GEMARKEERD, AC_KAAL]));
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('gebouwd-zonder-nummer/AC-8: leaving the status line unchanged also means the developer does not touch it', () => {
    const decision = run(edit(SPEC_GEBOUWD_ZONDER_NUMMER, ['status: gebouwd', 'status: gebouwd # #9'], 'developer'));
    expect(decision.deny).not.toHaveLength(0);
  });
});

describe('local A4 (point 2): an accepted ADR does not change, except for main session and architect', () => {
  const ROLLEN = [
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
    ['developer', 'developer'],
    ['tester', 'tester'],
    ['docs', 'docs'],
  ] as const;

  // CHANGED (owner decision 2026-10-22): changing the content is now only refused for developer, tester and docs (R2).
  describe.each(ROLLEN.filter(([rol]) => !['hoofdsessie', 'architect'].includes(rol)))('%s', (_rol, agent) => {
    test('changing the content, status stays geaccepteerd: refused', () => {
      expect(run(edit(ADR_GEACC, ['Something.', 'Something else.'], agent)).deny).not.toHaveLength(0);
    });
  });

  describe.each(ROLLEN)('%s', (_rol, agent) => {
    test('geaccepteerd to voorgesteld, only the status line: refused', () => {
      expect(run(edit(ADR_GEACC, ['Status: geaccepteerd', 'Status: voorgesteld'], agent)).deny).not.toHaveLength(0);
    });

    test('geaccepteerd to voorgesteld with new content (the detour around A4): refused', () => {
      const decision = run(write(ADR_GEACC, adr('0098', 'voorgesteld', 'Other content.'), agent));
      expect(decision.deny).not.toHaveLength(0);
    });
  });

  // CHANGED: 'de inhoud wijzigen' now applies only to the developer; main session and architect may do that (R1).
  describe.each(ROLLEN.filter(([rol]) => ['hoofdsessie', 'architect', 'developer'].includes(rol)))(
    'message for %s',
    (rol, agent) => {
      const rijen: [string, () => unknown][] = [
        ['back to voorgesteld', () => edit(ADR_GEACC, ['Status: geaccepteerd', 'Status: voorgesteld'], agent)],
        [
          'back to voorgesteld with content',
          () => write(ADR_GEACC, adr('0098', 'voorgesteld', 'Other content.'), agent),
        ],
      ];
      if (rol === 'developer')
        rijen.unshift(['changing the content', () => edit(ADR_GEACC, ['Something.', 'Something else.'], agent)]);
      test.each(rijen)('%s: points to a new ADR that replaces it, not to "reopen the proposal"', (_naam, maak) => {
        const melding = run(maak()).deny.join('\n');
        expect(melding).not.toBe('');
        expect(melding).not.toMatch(/reopen/i);
        expect(melding).toMatch(/new ADR/i);
        expect(melding).toMatch(/replace/i);
      });
    },
  );
});

describe('ADR 0046 point 2: a vervallen or vervangen ADR back to voorgesteld is refused, for every role', () => {
  describe.each([undefined, 'architect', 'developer', 'tester', 'docs'])('role %s', (agent) => {
    test.each([
      ['vervallen', ADR_VERVALLEN, 'Status: vervallen'],
      ['vervangen door NNNN', ADR_VERVANGEN, 'Status: vervangen door 0098'],
    ])('%s to voorgesteld: refused', (_naam, pad, regel) => {
      expect(run(edit(pad, [regel, 'Status: voorgesteld'], agent)).deny).not.toHaveLength(0);
    });
  });
});

// --- Review of ADR 0046: A4 against main (the trusted base), not against the worktree. -------------------------------
// `read` is the worktree, `authority.trusted` is main. An ADR that has no owner status on main yet is not protected,
// even if it is already `geaccepteerd` in the worktree; an ADR that is accepted on main stays protected, also when the
// worktree differs or the file is missing (after `rm`).

function runBasis(payload: unknown, opties: { main: Record<string, string>; werkmap: Record<string, string> }) {
  const gezag: Authority = {
    ...authority(),
    trusted: (file) => opties.main[file] ?? null,
    working: (file) => opties.werkmap[file] ?? null,
  };
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => opties.werkmap[rel] ?? null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    authority: gezag,
  });
}

const NIEUW_PAD = 'docs/adr/0090-nieuw.md';
const BESLISROLLEN = [
  ['hoofdsessie', undefined],
  ['architect', 'architect'],
] as const;
const ALLE_ROLLEN = [...BESLISROLLEN, ['developer', 'developer'], ['tester', 'tester'], ['docs', 'docs']] as const;

describe.each(BESLISROLLEN)('A4 against main: %s', (_rol, agent) => {
  test('a. new ADR (not on main), worktree already geaccepteerd: changing content is allowed', () => {
    const decision = runBasis(edit(NIEUW_PAD, ['Something.', 'Something else.'], agent), {
      main: {},
      werkmap: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('b. new ADR (not on main), worktree already geaccepteerd: setting the status back to voorgesteld is allowed', () => {
    const decision = runBasis(edit(NIEUW_PAD, ['Status: geaccepteerd', 'Status: voorgesteld'], agent), {
      main: {},
      werkmap: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('c. voorgesteld on main, geaccepteerd in the worktree: changing content is allowed', () => {
    const decision = runBasis(edit(NIEUW_PAD, ['Something.', 'Something else.'], agent), {
      main: { [NIEUW_PAD]: adr('0090', 'voorgesteld') },
      werkmap: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });
});

// CHANGED (owner decision 2026-10-22): for main session and architect this is allowed (R1); developer, tester and docs
// stay refused.
describe.each(ALLE_ROLLEN.filter(([rol]) => !['hoofdsessie', 'architect'].includes(rol)))(
  'A4 against main: %s',
  (_rol, agent) => {
    const nieuweInhoud = adr('0090', 'geaccepteerd', 'Entirely different content.');
    test.each([
      ['the file is missing from the worktree (after rm)', {}],
      ['the worktree is voorgesteld and different', { [NIEUW_PAD]: adr('0090', 'voorgesteld', 'Draft.') }],
      ['the worktree has other content', { [NIEUW_PAD]: adr('0090', 'geaccepteerd', 'Changed earlier.') }],
    ])(
      'd. geaccepteerd on main; %s: a Write with new content and Status: geaccepteerd is refused',
      (_naam, werkmap) => {
        const decision = runBasis(write(NIEUW_PAD, nieuweInhoud, agent), {
          main: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
          werkmap,
        });
        expect(decision.deny).not.toHaveLength(0);
      },
    );
  },
);

describe('A4 against main: the A4 message and the fallback without authority', () => {
  test('d. the message for an ADR accepted on main points to a new ADR that replaces it', () => {
    const decision = runBasis(
      write(NIEUW_PAD, adr('0090', 'geaccepteerd', 'Entirely different content.'), 'developer'),
      {
        main: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
        werkmap: {},
      },
    );
    const melding = decision.deny.join('\n');
    expect(melding).toMatch(/new ADR/i);
    expect(melding).not.toMatch(/reopen/i);
  });

  test.each(BESLISROLLEN)(
    'e. %s without authority: the worktree is the fallback; changing the content of an accepted ADR is allowed (R1)',
    (_rol, agent) => {
      const decision = run(edit(ADR_GEACC, ['Something.', 'Something else.'], agent), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );

  test.each(['developer', 'tester', 'docs'])(
    'e. %s without authority: the worktree is the fallback; changing the content of an accepted ADR is refused (R2, R4)',
    (agent) => {
      const decision = run(edit(ADR_GEACC, ['Something.', 'Something else.'], agent), 'zonder');
      expect(decision.deny).not.toHaveLength(0);
    },
  );

  test.each(BESLISROLLEN)(
    'e. %s without authority: a proposed ADR in the worktree stays free to change',
    (_rol, agent) => {
      const decision = run(edit(ADR_VOORSTEL, ['Something.', 'Something else.'], agent), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );
});

// --- A4 in a decision PR (owner decision 2026-10-22, contract R1 to R4). ---------------------------------------------
// The role gate does not check the lane and the revision rule (CI does that); it only refuses the roles that write no
// decision and keeps comparing A4 against main.

const HERZIEN = 'Herzien: 2026-10-22 (#262): text changed.';
const ANDERE_ROLLEN = [
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['reviewer', 'reviewer'],
  ['docs', 'docs'],
] as const;

describe.each(BESLISROLLEN)('R1: %s may write an accepted ADR with other content', (_rol, agent) => {
  test.each([
    [
      'R1 Edit of the content, status stays geaccepteerd',
      () => edit(ADR_GEACC, ['Something.', 'Something else.'], agent),
    ],
    [
      'R1 Write with other content and a revision line',
      () => write(ADR_GEACC, adr('0098', 'geaccepteerd', `Something else.\n\n${HERZIEN}`), agent),
    ],
    [
      'R1 Write with other content without a revision line (the guard checks it)',
      () => write(ADR_GEACC, adr('0098', 'geaccepteerd', 'Something else.'), agent),
    ],
  ])('%s: not refused', (_naam, maak) => {
    const decision = run(maak());
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('R1 against main: geaccepteerd on main, worktree different: a Write with new content is not refused', () => {
    const decision = runBasis(write(NIEUW_PAD, adr('0090', 'geaccepteerd', `New.\n\n${HERZIEN}`), agent), {
      main: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
      werkmap: { [NIEUW_PAD]: adr('0090', 'geaccepteerd', 'Changed earlier.') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });
});

describe.each(ANDERE_ROLLEN)('R2: %s may not write an accepted ADR with other content', (_rol, agent) => {
  test.each([
    ['R2 Edit of the content', () => edit(ADR_GEACC, ['Something.', 'Something else.'], agent)],
    [
      'R2 Write with other content and a revision line',
      () => write(ADR_GEACC, adr('0098', 'geaccepteerd', `Something else.\n\n${HERZIEN}`), agent),
    ],
  ])('%s: refused with A4_MELDING', (_naam, maak) => {
    expect(run(maak()).deny.join('\n')).toContain(A4_MELDING);
  });
});

const VERWIJDER_ACTIES: [string, (pad: string) => string][] = [
  ['rm', (pad) => `rm ${pad}`],
  ['git rm', (pad) => `git rm -q ${pad}`],
  ['unlink', (pad) => `unlink ${pad}`],
  ['mv with the ADR as source', (pad) => `mv ${pad} /tmp/weg.md`],
];
const EIGENAARSTATUS_ADRS = [
  ['geaccepteerd', ADR_GEACC],
  ['vervallen', ADR_VERVALLEN],
  ['vervangen door NNNN', ADR_VERVANGEN],
] as const;
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });

describe.each(BESLISROLLEN)('R3: %s may delete an ADR with an owner status on main', (_rol, agent) => {
  describe.each(VERWIJDER_ACTIES)('%s', (_actie, commando) => {
    test.each(EIGENAARSTATUS_ADRS)('R3 ADR with Status: %s: not refused', (_status, pad) => {
      const decision = run(bash(commando(pad), agent));
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    });
  });
});

describe.each(ANDERE_ROLLEN)('R3: %s may not delete an ADR with an owner status on main', (_rol, agent) => {
  describe.each(VERWIJDER_ACTIES)('%s', (_actie, commando) => {
    test.each(EIGENAARSTATUS_ADRS)('R3 ADR with Status: %s: refused with A4_MELDING', (_status, pad) => {
      expect(run(bash(commando(pad), agent)).deny.join('\n')).toContain(A4_MELDING);
    });
  });
});

describe('R3: deleting is compared with main, not with the worktree', () => {
  test.each(ANDERE_ROLLEN)('R3 %s: geaccepteerd on main, worktree already voorgesteld: rm is refused', (rol, agent) => {
    const decision = runBasis(bash(`rm ${NIEUW_PAD}`, agent), {
      main: { [NIEUW_PAD]: adr('0090', 'geaccepteerd') },
      werkmap: { [NIEUW_PAD]: adr('0090', 'voorgesteld') },
    });
    expect(decision.deny).not.toHaveLength(0);
    // Tester, reviewer and docs get no authority in `decide`: for them A4 falls back to the worktree (R4) and their
    // role rule already refuses. So the A4_MELDING against main applies only to the developer.
    if (rol === 'developer') expect(decision.deny.join('\n')).toContain(A4_MELDING);
  });

  test.each(ANDERE_ROLLEN)('R3 %s: deleting a proposed ADR stays free of A4_MELDING', (_rol, agent) => {
    expect(run(bash(`rm ${ADR_VOORSTEL}`, agent)).deny.join('\n')).not.toContain(A4_MELDING);
  });
});

describe.each(ALLE_ROLLEN)('R4: %s, unchanged', (rol, agent) => {
  test('R4 geaccepteerd to voorgesteld with a revision line: refused', () => {
    const decision = run(write(ADR_GEACC, adr('0098', 'voorgesteld', `Something else.\n\n${HERZIEN}`), agent));
    expect(decision.deny).not.toHaveLength(0);
  });

  test.each([
    ['vervallen', ADR_VERVALLEN, 'Status: vervallen'],
    ['vervangen door NNNN', ADR_VERVANGEN, 'Status: vervangen door 0098'],
  ])('R4 changing the content of a %s ADR: refused with A4_MELDING', (_naam, pad, regel) => {
    const nummer = pad.slice('docs/adr/'.length, 'docs/adr/'.length + 4);
    const tekst = `# ${nummer} — Demo\n\n${regel}\n\n## Besluit\n\nSomething else.\n\n${HERZIEN}\n`;
    expect(run(write(pad, tekst, agent)).deny.join('\n')).toContain(A4_MELDING);
  });

  test('R4 status of a vervallen ADR back to geaccepteerd: refused', () => {
    const decision = run(edit(ADR_VERVALLEN, ['Status: vervallen', 'Status: geaccepteerd'], agent));
    expect(decision.deny).not.toHaveLength(0);
  });

  test('R4 A4 stays compared with main: vervallen on main, voorgesteld in the worktree: a Write with content is refused', () => {
    const decision = runBasis(write(NIEUW_PAD, adr('0090', 'vervallen', `Something else.\n\n${HERZIEN}`), agent), {
      main: { [NIEUW_PAD]: adr('0090', 'vervallen') },
      werkmap: { [NIEUW_PAD]: adr('0090', 'voorgesteld') },
    });
    const melding = decision.deny.join('\n');
    expect(decision.deny).not.toHaveLength(0);
    // tester and docs are already refused by the role rule (docs/adr is not their path); the A4 message applies to the
    // other roles.
    if (!['tester', 'docs'].includes(rol)) expect(melding).toContain(A4_MELDING);
  });
});
