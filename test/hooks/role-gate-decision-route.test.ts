import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MESSAGE } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// ADR 0046 points 6 and 7: the owner's merge is the acceptance. In the role gate only main session and architect may
// write an owner status (accepted, approved, withdrawn, superseded by NNNN), also without a record and also for a new
// file, and change the content of an approved spec. Developer and tester stay refused (the developer does not
// write `gebouwd`: main session and architect set that in the build PR, ADR 0095). Local A4 (owner decision
// 2026-10-22): main session and architect may change the text of an accepted ADR and delete an ADR with an owner status
// (CI checks the lane and the revision rule); other roles may not. For every role `geaccepteerd` does not go back to
// `voorgesteld` and a withdrawn or superseded ADR does not change.
// The authority below has an empty registry: there is no record on main.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;

const adr = (nr: string, status: string, decision = 'Something.'): string =>
  `# ${nr} — Demo\n\nStatus: ${status}\n\n## Besluit\n\n${decision}\n`;
const spec = (status: string, text = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${text}\n`;

const ADR_PROPOSAL = 'docs/adr/0099-voorstel.md';
const ADR_ACCEPTED = 'docs/adr/0098-geaccepteerd.md';
const ADR_NEW = 'docs/adr/0097-nieuw.md';
const SPEC_PROPOSAL = 'docs/specs/voorstel.md';
const SPEC_APPROVED = 'docs/specs/goedgekeurd.md';
const SPEC_NEW = 'docs/specs/nieuw.md';

const NOBODY = (rel: string): string =>
  `${rel}: no one writes status built any more; built follows from the AC coverage on main (ADR 0104)`;
// gebouwd-zonder-nummer/AC-8: built specs on main with a new AC `(nog niet gebouwd)` (follow-up build).
const SPEC_BUILT_WITH_NUMBER = 'docs/specs/gebouwd-met-nummer.md';
const SPEC_BUILT_WITHOUT_NUMBER = 'docs/specs/gebouwd-zonder.md';
const AC_MARKED = '- **demo/AC-2** (nog niet gebouwd) — Given more, then more.';
const AC_BARE = '- **demo/AC-2** — Given more, then more.';

const ADR_LAPSED = 'docs/adr/0096-vervallen.md';
const ADR_REPLACED = 'docs/adr/0095-vervangen.md';

const FILES: Record<string, string> = {
  [ADR_LAPSED]: adr('0096', 'vervallen'),
  [ADR_REPLACED]: adr('0095', 'vervangen door 0098'),
  [ADR_PROPOSAL]: adr('0099', 'voorgesteld'),
  [ADR_ACCEPTED]: adr('0098', 'geaccepteerd'),
  [SPEC_PROPOSAL]: spec('voorstel'),
  [SPEC_APPROVED]: spec('goedgekeurd'),
  [SPEC_BUILT_WITH_NUMBER]: spec('gebouwd # #5', AC_MARKED),
  [SPEC_BUILT_WITHOUT_NUMBER]: spec('gebouwd', AC_MARKED),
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

function run(payload: unknown, withIt: 'authority' | 'zonder' = 'authority') {
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
    authority: withIt === 'authority' ? authority() : null,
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
const WRITE_ACTIONS: [string, (agent?: string) => unknown][] = [
  ['new ADR with Status: geaccepteerd', (a) => write(ADR_NEW, adr('0097', 'geaccepteerd'), a)],
  ['new ADR with Status: vervallen', (a) => write(ADR_NEW, adr('0097', 'vervallen'), a)],
  ['new spec with status: goedgekeurd', (a) => write(SPEC_NEW, spec('goedgekeurd'), a)],
  ['voorgesteld ADR to geaccepteerd (Edit)', (a) => edit(ADR_PROPOSAL, ['voorgesteld', 'geaccepteerd'], a)],
  ['voorstel spec to goedgekeurd (Edit)', (a) => edit(SPEC_PROPOSAL, ['status: voorstel', 'status: goedgekeurd'], a)],
  [
    'voorstel spec to goedgekeurd with content in the same Write',
    (a) => write(SPEC_PROPOSAL, spec('goedgekeurd', 'Other content.'), a),
  ],
  ['geaccepteerd ADR to vervangen door 0097', (a) => edit(ADR_ACCEPTED, ['geaccepteerd', 'vervangen door 0097'], a)],
  ['geaccepteerd ADR to vervallen', (a) => edit(ADR_ACCEPTED, ['geaccepteerd', 'vervallen'], a)],
  ['goedgekeurd spec back to voorstel', (a) => edit(SPEC_APPROVED, ['status: goedgekeurd', 'status: voorstel'], a)],
  ['goedgekeurd spec to vervallen', (a) => edit(SPEC_APPROVED, ['status: goedgekeurd', 'status: vervallen'], a)],
  ['change the content of a goedgekeurd spec', (a) => edit(SPEC_APPROVED, ['Existing kit.', 'New behavior.'], a)],
];

describe('main session and architect: write an owner status or the content of an approved spec without a record (points 6, 9)', () => {
  describe.each([
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
  ])('%s', (_role, agent) => {
    test.each(WRITE_ACTIONS)('%s: allowed', (_name, make) => {
      const decision = run(make(agent));
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    });
  });

  test.each(WRITE_ACTIONS.filter(([name]) => name.includes('goedgekeurd')))(
    '%s: allowed for the main session also without authority in the role gate',
    (_name, make) => {
      const decision = run(make(undefined), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );
});

describe('developer and tester: the same write actions stay refused (point 6)', () => {
  describe.each(['developer', 'tester'])('%s', (agent) => {
    test.each(WRITE_ACTIONS)('%s: refused', (_name, make) => {
      expect(run(make(agent)).deny).not.toHaveLength(0);
    });
  });

  test.each(['developer', 'tester'])('%s sets a spec to goedgekeurd itself, without authority: refused', (agent) => {
    const decision = run(edit(SPEC_PROPOSAL, ['status: voorstel', 'status: goedgekeurd'], agent), 'zonder');
    expect(decision.deny).not.toHaveLength(0);
  });

  test('developer: writing gebouwd via Edit stays refused (only main session and architect, ADR 0095)', () => {
    const built = `status: gebouwd # #5; gevalideerd: ${'a'.repeat(40)}`;
    expect(run(edit(SPEC_APPROVED, ['status: goedgekeurd', built], 'developer')).deny).not.toHaveLength(0);
  });

  test('gebouwd-zonder-nummer/AC-13 developer: gebouwd # #<PR> without SHA via Edit stays refused (only architect and main session)', () => {
    expect(
      run(edit(SPEC_APPROVED, ['status: goedgekeurd', 'status: gebouwd # #5'], 'developer')).deny,
    ).not.toHaveLength(0);
  });

  // CHANGED (samenhang-checks-rollen/AC-4, ADR 0068 point 4): the developer no longer writes a spec, not even a
  // proposal; the architect does.
  test('developer: changing a proposal is refused, the architect may do it', () => {
    const decision = run(edit(SPEC_PROPOSAL, ['Existing kit.', 'More text.'], 'developer'));
    expect(decision.deny.join('\n')).toContain('the developer writes no spec');
    const architect = run(edit(SPEC_PROPOSAL, ['Existing kit.', 'More text.'], 'architect'));
    expect([architect.deny, architect.ask]).toStrictEqual([[], []]);
  });

  // CHANGED (ADR 0104, AC-20; the case was AC-13): nobody writes `status: gebouwd` any more, not even main session
  // and architect.
  test('gebouwd-zonder-nummer/AC-13 main session and architect: gebouwd # #<PR> without SHA is refused (ADR 0104, now AC-20)', () => {
    for (const agent of [undefined, 'architect']) {
      const approved = run(edit(SPEC_APPROVED, ['status: goedgekeurd', 'status: gebouwd # #5'], agent));
      const fresh = run(edit(SPEC_PROPOSAL, ['status: voorstel', 'status: gebouwd # #5'], agent));
      expect(approved.deny).toContain(NOBODY(SPEC_APPROVED));
      expect(fresh.deny).toContain(NOBODY(SPEC_PROPOSAL));
    }
  });

  test('main session: gebouwd with a new SHA via Edit stays refused (ADR 0095)', () => {
    const built = `status: gebouwd # #5; gevalideerd: ${'a'.repeat(40)}`;
    expect(run(edit(SPEC_APPROVED, ['status: goedgekeurd', built]))).toMatchObject({ deny: [expect.any(String)] });
  });

  test('main session and architect: a new ADR with Status: voorgesteld stays free', () => {
    for (const agent of [undefined, 'architect'])
      expect(run(write(ADR_NEW, adr('0097', 'voorgesteld'), agent)).deny).toStrictEqual([]);
  });
});

// CHANGED (ADR 0104, AC-20): the role gate refuses every role setting `status: gebouwd`; the old AC-7 cases are
// rewritten.
describe('gebouwd-zonder-nummer/AC-20: writing status: gebouwd per role and per state of the trusted base (was AC-7)', () => {
  const BUILT_EDIT: [string, string] = ['status: goedgekeurd', 'status: gebouwd'];

  test.each([
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
  ])('gebouwd-zonder-nummer/AC-20: %s may not set status: gebouwd, with and without a trusted base', (_role, agent) => {
    for (const withIt of ['authority', 'zonder'] as const) {
      const decision = run(edit(SPEC_APPROVED, BUILT_EDIT, agent), withIt);
      expect(decision.deny, withIt).toContain(NOBODY(SPEC_APPROVED));
    }
  });

  test('gebouwd-zonder-nummer/AC-20: developer with a readable trusted base: refused with the shortened message, without the ADR 0095 tail', () => {
    const decision = run(edit(SPEC_APPROVED, BUILT_EDIT, 'developer'));
    expect(decision.deny).toContain(NOBODY(SPEC_APPROVED));
    expect(decision.deny.join('\n')).not.toContain('ADR 0095');
  });

  test('gebouwd-zonder-nummer/AC-20: developer without a readable trusted base: the same shortened refusal', () => {
    const decision = run(edit(SPEC_APPROVED, BUILT_EDIT, 'developer'), 'zonder');
    expect(decision.deny).toContain(NOBODY(SPEC_APPROVED));
  });

  // The tester reads no status decision from main (`decide` gives it no trusted base): it is refused on its
  // write access, not with the status message.
  test.each(['tester'])('gebouwd-zonder-nummer/AC-7: %s: refused, without docs:status', (agent) => {
    const decision = run(edit(SPEC_APPROVED, BUILT_EDIT, agent));
    expect(decision.deny).not.toStrictEqual([]);
    expect(decision.deny.join('\n')).not.toContain('docs:status');
  });

  test('gebouwd-zonder-nummer/AC-20: the refusal of a full write action with gebouwd names the AC coverage and no docs:status', () => {
    const decision = run(write(SPEC_APPROVED, spec('gebouwd', 'Other content.'), 'developer'));
    expect(decision.deny).toContain(NOBODY(SPEC_APPROVED));
    expect(decision.deny.join('\n')).not.toContain('docs:status');
  });
});

describe('gebouwd-zonder-nummer/AC-8: a follow-up build leaves the status line and only removes the marker', () => {
  test.each([
    ['gebouwd # #5', SPEC_BUILT_WITH_NUMBER],
    ['gebouwd', SPEC_BUILT_WITHOUT_NUMBER],
  ])('gebouwd-zonder-nummer/AC-8: main session removes the marker at status: %s: allowed', (_status, file) => {
    const decision = run(edit(file, [AC_MARKED, AC_BARE]));
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('gebouwd-zonder-nummer/AC-8: leaving the status line unchanged also means the developer does not touch it', () => {
    const decision = run(edit(SPEC_BUILT_WITHOUT_NUMBER, ['status: gebouwd', 'status: gebouwd # #9'], 'developer'));
    expect(decision.deny).not.toHaveLength(0);
  });
});

describe('local A4 (point 2): an accepted ADR does not change, except for main session and architect', () => {
  const ROLES = [
    ['hoofdsessie', undefined],
    ['architect', 'architect'],
    ['developer', 'developer'],
    ['tester', 'tester'],
  ] as const;

  // CHANGED (owner decision 2026-10-22): changing the content is now only refused for developer and tester (R2).
  describe.each(ROLES.filter(([role]) => !['hoofdsessie', 'architect'].includes(role)))('%s', (_role, agent) => {
    test('changing the content, status stays geaccepteerd: refused', () => {
      expect(run(edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent)).deny).not.toHaveLength(0);
    });
  });

  describe.each(ROLES)('%s', (_role, agent) => {
    test('geaccepteerd to voorgesteld, only the status line: refused', () => {
      expect(run(edit(ADR_ACCEPTED, ['Status: geaccepteerd', 'Status: voorgesteld'], agent)).deny).not.toHaveLength(0);
    });

    test('geaccepteerd to voorgesteld with new content (the detour around A4): refused', () => {
      const decision = run(write(ADR_ACCEPTED, adr('0098', 'voorgesteld', 'Other content.'), agent));
      expect(decision.deny).not.toHaveLength(0);
    });
  });

  // CHANGED: 'de inhoud wijzigen' now applies only to the developer; main session and architect may do that (R1).
  describe.each(ROLES.filter(([role]) => ['hoofdsessie', 'architect', 'developer'].includes(role)))(
    'message for %s',
    (role, agent) => {
      const rows: [string, () => unknown][] = [
        ['back to voorgesteld', () => edit(ADR_ACCEPTED, ['Status: geaccepteerd', 'Status: voorgesteld'], agent)],
        [
          'back to voorgesteld with content',
          () => write(ADR_ACCEPTED, adr('0098', 'voorgesteld', 'Other content.'), agent),
        ],
      ];
      if (role === 'developer')
        rows.unshift(['changing the content', () => edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent)]);
      test.each(rows)('%s: points to a new ADR that replaces it, not to "reopen the proposal"', (_name, make) => {
        const message = run(make()).deny.join('\n');
        expect(message).not.toBe('');
        expect(message).not.toMatch(/reopen/i);
        expect(message).toMatch(/new ADR/i);
        expect(message).toMatch(/replace/i);
      });
    },
  );
});

describe('ADR 0046 point 2: a vervallen or vervangen ADR back to voorgesteld is refused, for every role', () => {
  describe.each([undefined, 'architect', 'developer', 'tester'])('role %s', (agent) => {
    test.each([
      ['vervallen', ADR_LAPSED, 'Status: vervallen'],
      ['vervangen door NNNN', ADR_REPLACED, 'Status: vervangen door 0098'],
    ])('%s to voorgesteld: refused', (_name, path, line) => {
      expect(run(edit(path, [line, 'Status: voorgesteld'], agent)).deny).not.toHaveLength(0);
    });
  });
});

// --- Review of ADR 0046: A4 against main (the trusted base), not against the worktree. -------------------------------
// `read` is the worktree, `authority.trusted` is main. An ADR that has no owner status on main yet is not protected,
// even if it is already `geaccepteerd` in the worktree; an ADR that is accepted on main stays protected, also when the
// worktree differs or the file is missing (after `rm`).

function runBase(payload: unknown, options: { main: Record<string, string>; worktree: Record<string, string> }) {
  const authorityOf: Authority = {
    ...authority(),
    trusted: (file) => options.main[file] ?? null,
    working: (file) => options.worktree[file] ?? null,
  };
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => options.worktree[rel] ?? null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    authority: authorityOf,
  });
}

const NEW_PATH = 'docs/adr/0090-nieuw.md';
const DECIDING_ROLES = [
  ['hoofdsessie', undefined],
  ['architect', 'architect'],
] as const;
const ALL_ROLES = [...DECIDING_ROLES, ['developer', 'developer'], ['tester', 'tester']] as const;

describe.each(DECIDING_ROLES)('A4 against main: %s', (_role, agent) => {
  test('a. new ADR (not on main), worktree already geaccepteerd: changing content is allowed', () => {
    const decision = runBase(edit(NEW_PATH, ['Something.', 'Something else.'], agent), {
      main: {},
      worktree: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('b. new ADR (not on main), worktree already geaccepteerd: setting the status back to voorgesteld is allowed', () => {
    const decision = runBase(edit(NEW_PATH, ['Status: geaccepteerd', 'Status: voorgesteld'], agent), {
      main: {},
      worktree: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('c. voorgesteld on main, geaccepteerd in the worktree: changing content is allowed', () => {
    const decision = runBase(edit(NEW_PATH, ['Something.', 'Something else.'], agent), {
      main: { [NEW_PATH]: adr('0090', 'voorgesteld') },
      worktree: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });
});

// CHANGED (owner decision 2026-10-22): for main session and architect this is allowed (R1); developer and tester
// stay refused.
describe.each(ALL_ROLES.filter(([role]) => !['hoofdsessie', 'architect'].includes(role)))(
  'A4 against main: %s',
  (_role, agent) => {
    const newContent = adr('0090', 'geaccepteerd', 'Entirely different content.');
    test.each([
      ['the file is missing from the worktree (after rm)', {}],
      ['the worktree is voorgesteld and different', { [NEW_PATH]: adr('0090', 'voorgesteld', 'Draft.') }],
      ['the worktree has other content', { [NEW_PATH]: adr('0090', 'geaccepteerd', 'Changed earlier.') }],
    ])(
      'd. geaccepteerd on main; %s: a Write with new content and Status: geaccepteerd is refused',
      (_name, worktree) => {
        const decision = runBase(write(NEW_PATH, newContent, agent), {
          main: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
          worktree,
        });
        expect(decision.deny).not.toHaveLength(0);
      },
    );
  },
);

describe('A4 against main: the A4 message and the fallback without authority', () => {
  test('d. the message for an ADR accepted on main points to a new ADR that replaces it', () => {
    const decision = runBase(write(NEW_PATH, adr('0090', 'geaccepteerd', 'Entirely different content.'), 'developer'), {
      main: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
      worktree: {},
    });
    const message = decision.deny.join('\n');
    expect(message).toMatch(/new ADR/i);
    expect(message).not.toMatch(/reopen/i);
  });

  test.each(DECIDING_ROLES)(
    'e. %s without authority: the worktree is the fallback; changing the content of an accepted ADR is allowed (R1)',
    (_role, agent) => {
      const decision = run(edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );

  test.each(['developer', 'tester'])(
    'e. %s without authority: the worktree is the fallback; changing the content of an accepted ADR is refused (R2, R4)',
    (agent) => {
      const decision = run(edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent), 'zonder');
      expect(decision.deny).not.toHaveLength(0);
    },
  );

  test.each(DECIDING_ROLES)(
    'e. %s without authority: a proposed ADR in the worktree stays free to change',
    (_role, agent) => {
      const decision = run(edit(ADR_PROPOSAL, ['Something.', 'Something else.'], agent), 'zonder');
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    },
  );
});

// --- A4 in a decision PR (owner decision 2026-10-22, contract R1 to R4). ---------------------------------------------
// The role gate does not check the lane and the revision rule (CI does that); it only refuses the roles that write no
// decision and keeps comparing A4 against main.

const REVISED = 'Herzien: 2026-10-22 (#262): text changed.';
const OTHER_ROLES = [
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['reviewer', 'reviewer'],
] as const;

describe.each(DECIDING_ROLES)('R1: %s may write an accepted ADR with other content', (_role, agent) => {
  test.each([
    [
      'R1 Edit of the content, status stays geaccepteerd',
      () => edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent),
    ],
    [
      'R1 Write with other content and a revision line',
      () => write(ADR_ACCEPTED, adr('0098', 'geaccepteerd', `Something else.\n\n${REVISED}`), agent),
    ],
    [
      'R1 Write with other content without a revision line (the guard checks it)',
      () => write(ADR_ACCEPTED, adr('0098', 'geaccepteerd', 'Something else.'), agent),
    ],
  ])('%s: not refused', (_name, make) => {
    const decision = run(make());
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });

  test('R1 against main: geaccepteerd on main, worktree different: a Write with new content is not refused', () => {
    const decision = runBase(write(NEW_PATH, adr('0090', 'geaccepteerd', `New.\n\n${REVISED}`), agent), {
      main: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
      worktree: { [NEW_PATH]: adr('0090', 'geaccepteerd', 'Changed earlier.') },
    });
    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
  });
});

describe.each(OTHER_ROLES)('R2: %s may not write an accepted ADR with other content', (_role, agent) => {
  test.each([
    ['R2 Edit of the content', () => edit(ADR_ACCEPTED, ['Something.', 'Something else.'], agent)],
    [
      'R2 Write with other content and a revision line',
      () => write(ADR_ACCEPTED, adr('0098', 'geaccepteerd', `Something else.\n\n${REVISED}`), agent),
    ],
  ])('%s: refused with A4_MESSAGE', (_name, make) => {
    expect(run(make()).deny.join('\n')).toContain(A4_MESSAGE);
  });
});

const REMOVE_ACTIONS: [string, (path: string) => string][] = [
  ['rm', (path) => `rm ${path}`],
  ['git rm', (path) => `git rm -q ${path}`],
  ['unlink', (path) => `unlink ${path}`],
  ['mv with the ADR as source', (path) => `mv ${path} /tmp/weg.md`],
];
const OWNER_STATUS_ADRS = [
  ['geaccepteerd', ADR_ACCEPTED],
  ['vervallen', ADR_LAPSED],
  ['vervangen door NNNN', ADR_REPLACED],
] as const;
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });

describe.each(DECIDING_ROLES)('R3: %s may delete an ADR with an owner status on main', (_role, agent) => {
  describe.each(REMOVE_ACTIONS)('%s', (_action, command) => {
    test.each(OWNER_STATUS_ADRS)('R3 ADR with Status: %s: not refused', (_status, path) => {
      const decision = run(bash(command(path), agent));
      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    });
  });
});

describe.each(OTHER_ROLES)('R3: %s may not delete an ADR with an owner status on main', (_role, agent) => {
  describe.each(REMOVE_ACTIONS)('%s', (_action, command) => {
    test.each(OWNER_STATUS_ADRS)('R3 ADR with Status: %s: refused with A4_MESSAGE', (_status, path) => {
      expect(run(bash(command(path), agent)).deny.join('\n')).toContain(A4_MESSAGE);
    });
  });
});

describe('R3: deleting is compared with main, not with the worktree', () => {
  test.each(OTHER_ROLES)('R3 %s: geaccepteerd on main, worktree already voorgesteld: rm is refused', (role, agent) => {
    const decision = runBase(bash(`rm ${NEW_PATH}`, agent), {
      main: { [NEW_PATH]: adr('0090', 'geaccepteerd') },
      worktree: { [NEW_PATH]: adr('0090', 'voorgesteld') },
    });
    expect(decision.deny).not.toHaveLength(0);
    // Tester and reviewer get no authority in `decide`: for them A4 falls back to the worktree (R4) and their
    // role rule already refuses. So the A4_MELDING against main applies only to the developer.
    if (role === 'developer') expect(decision.deny.join('\n')).toContain(A4_MESSAGE);
  });

  test.each(OTHER_ROLES)('R3 %s: deleting a proposed ADR stays free of A4_MESSAGE', (_role, agent) => {
    expect(run(bash(`rm ${ADR_PROPOSAL}`, agent)).deny.join('\n')).not.toContain(A4_MESSAGE);
  });
});

describe.each(ALL_ROLES)('R4: %s, unchanged', (role, agent) => {
  test('R4 geaccepteerd to voorgesteld with a revision line: refused', () => {
    const decision = run(write(ADR_ACCEPTED, adr('0098', 'voorgesteld', `Something else.\n\n${REVISED}`), agent));
    expect(decision.deny).not.toHaveLength(0);
  });

  test.each([
    ['vervallen', ADR_LAPSED, 'Status: vervallen'],
    ['vervangen door NNNN', ADR_REPLACED, 'Status: vervangen door 0098'],
  ])('R4 changing the content of a %s ADR: refused with A4_MESSAGE', (_name, path, line) => {
    const number = path.slice('docs/adr/'.length, 'docs/adr/'.length + 4);
    const text = `# ${number} — Demo\n\n${line}\n\n## Besluit\n\nSomething else.\n\n${REVISED}\n`;
    expect(run(write(path, text, agent)).deny.join('\n')).toContain(A4_MESSAGE);
  });

  test('R4 status of a vervallen ADR back to geaccepteerd: refused', () => {
    const decision = run(edit(ADR_LAPSED, ['Status: vervallen', 'Status: geaccepteerd'], agent));
    expect(decision.deny).not.toHaveLength(0);
  });

  test('R4 A4 stays compared with main: vervallen on main, voorgesteld in the worktree: a Write with content is refused', () => {
    const decision = runBase(write(NEW_PATH, adr('0090', 'vervallen', `Something else.\n\n${REVISED}`), agent), {
      main: { [NEW_PATH]: adr('0090', 'vervallen') },
      worktree: { [NEW_PATH]: adr('0090', 'voorgesteld') },
    });
    const message = decision.deny.join('\n');
    expect(decision.deny).not.toHaveLength(0);
    // the tester is already refused by the role rule (docs/adr is not its path); the A4 message applies to the
    // other roles.
    if (role !== 'tester') expect(message).toContain(A4_MESSAGE);
  });
});
