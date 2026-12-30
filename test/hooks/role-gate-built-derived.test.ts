import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decideTransition, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { canRecordStatus } from '../../rails/hooks/lib/task-authority.mjs';

// Spec gebouwd-zonder-nummer (ADR 0104), AC-20, tests before the build: nobody writes `status: built` any more. The
// role gate refuses every role a status line that starts with `status: built` and is not literally so in the trusted
// base, also for a new file, also when the trusted base has a decision or only the status line differs (the route
// "status from main"), with the role gate text from the spec (Reuse and UX). Allowed for main session and architect:
// `status: built` to `status: approved` with otherwise equal content, and a change elsewhere in a spec with an
// unchanged old built line. The developer gets built to approved refused by `recordedStatus` with the shortened text,
// because `canRecordStatus` gives `false` for it. `decideTransition` never gives the outcome `built` any more.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;

const spec = (status: string, text = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\n${text}\n\n## Acceptance criteria\n\n- **demo/AC-1** — Given something, then something.\n`;

const SPEC_PROPOSAL = 'docs/template/specs/proposal.md';
const SPEC_APPROVED = 'docs/template/specs/approved.md';
const SPEC_OLD = 'docs/template/specs/old.md';
const SPEC_OLD_NUMBER = 'docs/template/specs/old-number.md';
const SPEC_NEW = 'docs/template/specs/new.md';
const APP_APPROVED = 'docs/specs/approved.md';

const FILES: Record<string, string> = {
  [SPEC_PROPOSAL]: spec('proposed'),
  [SPEC_APPROVED]: spec('approved'),
  [SPEC_OLD]: spec('built'),
  [SPEC_OLD_NUMBER]: spec('built # #5'),
  [APP_APPROVED]: spec('approved'),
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

type Base = 'authority' | 'zonder';

function run(payload: unknown, withIt: Base = 'authority') {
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

const ROLES: [string, string | undefined][] = [
  ['main-session', undefined],
  ['architect', 'architect'],
  ['developer', 'developer'],
  ['tester', 'tester'],
];
const BASE: Base[] = ['authority', 'zonder'];

const refusal = (path: string) =>
  `${path}: unknown status "built"; built follows from the AC coverage on main (ADR 0104)`;
const shortened = (path: string) => `${path}: this status transition has no valid decision from the trusted base`;

/** Every write action that sets a new `status: built` line, with the path the refusal names. */
const BUILT_WRITE: [string, string, (agent?: string) => unknown][] = [
  [
    'goedgekeurd to gebouwd (Edit)',
    SPEC_APPROVED,
    (a) => edit(SPEC_APPROVED, ['status: approved', 'status: built'], a),
  ],
  [
    'goedgekeurd to gebouwd # #<n> (Edit)',
    SPEC_APPROVED,
    (a) => edit(SPEC_APPROVED, ['status: approved', 'status: built # #5'], a),
  ],
  ['voorstel to gebouwd (Edit)', SPEC_PROPOSAL, (a) => edit(SPEC_PROPOSAL, ['status: proposed', 'status: built'], a)],
  ['a new file with gebouwd (Write)', SPEC_NEW, (a) => write(SPEC_NEW, spec('built'), a)],
  [
    'only the status line differs, whole file written (status from main)',
    SPEC_APPROVED,
    (a) => write(SPEC_APPROVED, spec('built'), a),
  ],
  [
    'gebouwd to gebouwd # #<n> (the line is not literally the one on main)',
    SPEC_OLD,
    (a) => edit(SPEC_OLD, ['status: built', 'status: built # #9'], a),
  ],
  [
    'a new validated sha after an old line',
    SPEC_OLD_NUMBER,
    (a) => edit(SPEC_OLD_NUMBER, ['status: built # #5', `status: built # #5; validated: ${'a'.repeat(40)}`], a),
  ],
  ['content and gebouwd at once', SPEC_APPROVED, (a) => write(SPEC_APPROVED, spec('built', 'Other content.'), a)],
  ['an app spec in docs/specs/', APP_APPROVED, (a) => edit(APP_APPROVED, ['status: approved', 'status: built'], a)],
];

describe('AC-20: the role gate refuses a new status: built to every role', () => {
  describe.each(ROLES)('%s', (_role, agent) => {
    test.each(BUILT_WRITE)(
      'gebouwd-zonder-nummer/AC-20: %s: refused with the role gate text, with and without a trusted base',
      (_name, path, make) => {
        for (const base of BASE) expect(run(make(agent), base).deny, base).toContain(refusal(path));
      },
    );
  });

  test('gebouwd-zonder-nummer/AC-20: the refusal also comes when the trusted base already has a decision for the spec', () => {
    // An approved spec in the trusted base, with a record in the registry: the built status line opens nothing there.
    const withRecord = authority();
    withRecord.registry.decisions.push({
      file: SPEC_APPROVED,
      digest: documentInfo(SPEC_APPROVED, spec('approved'))?.digest ?? '',
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      status: 'approved',
      paths: [SPEC_APPROVED],
    });
    for (const [, agent] of ROLES) {
      const decision = decide(edit(SPEC_APPROVED, ['status: approved', 'status: built'], agent), {
        root: ROOT,
        cwd: ROOT,
        config,
        read: (rel: string) => FILES[rel] ?? null,
        committed: (rel: string) => rel in FILES,
        isDir: () => false,
        branch: 'feat/x',
        authority: withRecord,
      });
      expect(decision.deny, String(agent)).toContain(refusal(SPEC_APPROVED));
    }
  });
});

describe('AC-20: gebouwd to goedgekeurd and an unchanged old line', () => {
  const TO_APPROVED: [string, string, string][] = [
    ['status: built', SPEC_OLD, 'status: built'],
    ['status: built # #5', SPEC_OLD_NUMBER, 'status: built # #5'],
  ];

  test.each(TO_APPROVED)(
    'gebouwd-zonder-nummer/AC-20: main session and architect may set "%s" to goedgekeurd with otherwise equal content',
    (_line, path, old) => {
      for (const base of BASE)
        for (const agent of [undefined, 'architect']) {
          const decision = run(edit(path, [old, 'status: approved'], agent), base);
          expect([decision.deny, decision.ask], `${String(agent)} ${base}`).toStrictEqual([[], []]);
        }
    },
  );

  test.each(TO_APPROVED)(
    'gebouwd-zonder-nummer/AC-20: the developer gets "%s" to goedgekeurd refused by recordedStatus, with the shortened text',
    (_line, path, old) => {
      const decision = run(edit(path, [old, 'status: approved'], 'developer'));
      expect(decision.deny).toContain(shortened(path));
      expect(decision.deny.join('\n')).not.toContain('build PR');
      expect(decision.deny.join('\n')).not.toContain('ADR 0095');
    },
  );

  test('gebouwd-zonder-nummer/AC-20: the two existing refusals lose their tail about the build PR', () => {
    const decision = run(edit(SPEC_APPROVED, ['status: approved', 'status: proposed'], 'developer'));
    const ownerStatus = run(write(SPEC_APPROVED, spec('approved', 'Other content.'), 'developer'));
    const all = [...decision.deny, ...ownerStatus.deny].join('\n');
    expect(all).not.toContain('build PR');
    expect(all).not.toContain('ADR 0095');
    expect(ownerStatus.deny).toContain(
      `${SPEC_APPROVED}: only the architect and the main session write an owner status or the content of an approved spec (ADR 0046 point 6)`,
    );
    const developerOld = run(edit(SPEC_OLD, ['status: built', 'status: approved'], 'developer'));
    expect(developerOld.deny.join('\n')).not.toContain('build PR');
    expect(developerOld.deny.join('\n')).not.toContain('ADR 0095');
  });

  test('gebouwd-zonder-nummer/AC-20: a change elsewhere in a spec with an unchanged old gebouwd line is allowed for main session and architect, touching the line itself is not', () => {
    for (const [, path] of [
      ['without number', SPEC_OLD],
      ['with number', SPEC_OLD_NUMBER],
    ] as const)
      for (const agent of [undefined, 'architect']) {
        const elsewhere = run(edit(path, ['Existing kit.', 'New behavior.'], agent));
        expect([elsewhere.deny, elsewhere.ask], `${path} ${String(agent)}`).toStrictEqual([[], []]);
        // Check: the same Write with a different built line is refused.
        const line = run(write(path, spec('built # #77', 'New behavior.'), agent));
        expect(line.deny, `${path} ${String(agent)} other line`).toContain(refusal(path));
      }
  });
});

describe('AC-20: decideTransition and canRecordStatus no longer know gebouwd', () => {
  const TRANSITIONS: [string, string | null, string][] = [
    ['goedgekeurd to gebouwd', spec('approved'), spec('built')],
    ['voorstel to gebouwd', spec('proposed'), spec('built')],
    ['a new spec with gebouwd', null, spec('built')],
    ['gebouwd to gebouwd # #5', spec('built'), spec('built # #5')],
    ['gebouwd stays, content changes', spec('built'), spec('built', 'Other content.')],
    [
      'gebouwd stays, the marker goes away',
      spec('built').replace('AC-1** —', 'AC-1** (not yet built) —'),
      spec('built'),
    ],
    ['gebouwd to goedgekeurd', spec('built'), spec('approved')],
    ['gebouwd to vervallen', spec('built'), spec('withdrawn')],
  ];

  test('gebouwd-zonder-nummer/AC-20: decideTransition gives the outcome gebouwd for no transition any more', () => {
    const gone: string = 'built';
    const built = TRANSITIONS.flatMap(([name, before, after]) =>
      [SPEC_APPROVED, APP_APPROVED]
        .filter((file) => decideTransition(file, before, after).result === gone)
        .map((file) => `${name} (${file})`),
    );
    expect(built).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-20: gebouwd to goedgekeurd with equal content is no longer a refused transition for the main session', () => {
    expect(decideTransition(SPEC_OLD, spec('built'), spec('approved')).result).not.toBe('refused');
  });

  test('gebouwd-zonder-nummer/AC-20: canRecordStatus is false when the gebouwd line differs from the trusted base, and stays recordable when it is equal', () => {
    const make = (trusted: string) => ({
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: () => trusted,
      working: () => trusted,
      safe: () => true,
    });
    // The line differs (built to approved, and the other way round): not recordable.
    expect(canRecordStatus({ file: SPEC_OLD, text: spec('approved') }, make(spec('built')))).toBe(false);
    expect(canRecordStatus({ file: SPEC_OLD, text: spec('built') }, make(spec('approved')))).toBe(false);
    expect(canRecordStatus({ file: SPEC_OLD, text: spec('built # #5') }, make(spec('built')))).toBe(false);
    // An unchanged old line with equal content stays recordable, like an approved one.
    expect(canRecordStatus({ file: SPEC_OLD, text: spec('built') }, make(spec('built')))).toBe(true);
    // A comment change with approved stays as it is now.
    expect(canRecordStatus({ file: SPEC_APPROVED, text: spec('approved') }, make(spec('approved # #12')))).toBe(true);
  });
});
