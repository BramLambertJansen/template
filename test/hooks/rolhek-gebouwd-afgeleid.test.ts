import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { beslisOvergang, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { canRecordStatus } from '../../rails/hooks/lib/task-authority.mjs';

// Spec gebouwd-zonder-nummer (ADR 0104), AC-20, tests before the build: nobody writes `status: gebouwd` any more. The
// role gate refuses every role a status line that starts with `status: gebouwd` and is not literally so in the trusted
// base, also for a new file, also when the trusted base has a decision or only the status line differs (the route
// "status from main"), with the role gate text from the spec (Reuse and UX). Allowed for main session and architect:
// `status: gebouwd` to `status: goedgekeurd` with otherwise equal content, and a change elsewhere in a spec with an
// unchanged old built line. The developer gets built to approved refused by `recordedStatus` with the shortened text,
// because `canRecordStatus` gives `false` for it. `beslisOvergang` never gives the outcome `gebouwd` any more.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;

const spec = (status: string, tekst = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${tekst}\n\n## Acceptatiecriteria\n\n- **demo/AC-1** — Given something, then something.\n`;

const SPEC_VOORSTEL = 'docs/template/specs/voorstel.md';
const SPEC_GOEDGEKEURD = 'docs/template/specs/goedgekeurd.md';
const SPEC_OUD = 'docs/template/specs/oud.md';
const SPEC_OUD_NUMMER = 'docs/template/specs/oud-nummer.md';
const SPEC_NIEUW = 'docs/template/specs/nieuw.md';
const APP_GOEDGEKEURD = 'docs/specs/goedgekeurd.md';

const FILES: Record<string, string> = {
  [SPEC_VOORSTEL]: spec('voorstel'),
  [SPEC_GOEDGEKEURD]: spec('goedgekeurd'),
  [SPEC_OUD]: spec('gebouwd'),
  [SPEC_OUD_NUMMER]: spec('gebouwd # #5'),
  [APP_GOEDGEKEURD]: spec('goedgekeurd'),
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

type Basis = 'authority' | 'zonder';

function run(payload: unknown, met: Basis = 'authority') {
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

const ROLLEN: [string, string | undefined][] = [
  ['hoofdsessie', undefined],
  ['architect', 'architect'],
  ['developer', 'developer'],
  ['tester', 'tester'],
  ['docs', 'docs'],
];
const BASIS: Basis[] = ['authority', 'zonder'];

const weigering = (pad: string) =>
  `${pad}: no one writes status built any more; built follows from the AC coverage on main (ADR 0104)`;
const ingekort = (pad: string) => `${pad}: this status transition has no valid decision from the trusted base`;

/** Every write action that sets a new `status: gebouwd` line, with the path the refusal names. */
const GEBOUWD_SCHRIJVEN: [string, string, (agent?: string) => unknown][] = [
  [
    'goedgekeurd to gebouwd (Edit)',
    SPEC_GOEDGEKEURD,
    (a) => edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd'], a),
  ],
  [
    'goedgekeurd to gebouwd # #<n> (Edit)',
    SPEC_GOEDGEKEURD,
    (a) => edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd # #5'], a),
  ],
  ['voorstel to gebouwd (Edit)', SPEC_VOORSTEL, (a) => edit(SPEC_VOORSTEL, ['status: voorstel', 'status: gebouwd'], a)],
  ['a new file with gebouwd (Write)', SPEC_NIEUW, (a) => write(SPEC_NIEUW, spec('gebouwd'), a)],
  [
    'only the status line differs, whole file written (status from main)',
    SPEC_GOEDGEKEURD,
    (a) => write(SPEC_GOEDGEKEURD, spec('gebouwd'), a),
  ],
  [
    'gebouwd to gebouwd # #<n> (the line is not literally the one on main)',
    SPEC_OUD,
    (a) => edit(SPEC_OUD, ['status: gebouwd', 'status: gebouwd # #9'], a),
  ],
  [
    'a new gevalideerd sha after an old line',
    SPEC_OUD_NUMMER,
    (a) => edit(SPEC_OUD_NUMMER, ['status: gebouwd # #5', `status: gebouwd # #5; gevalideerd: ${'a'.repeat(40)}`], a),
  ],
  [
    'content and gebouwd at once',
    SPEC_GOEDGEKEURD,
    (a) => write(SPEC_GOEDGEKEURD, spec('gebouwd', 'Other content.'), a),
  ],
  [
    'an app spec in docs/specs/',
    APP_GOEDGEKEURD,
    (a) => edit(APP_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd'], a),
  ],
];

describe('AC-20: the role gate refuses a new status: gebouwd to every role', () => {
  describe.each(ROLLEN)('%s', (_rol, agent) => {
    test.each(GEBOUWD_SCHRIJVEN)(
      'gebouwd-zonder-nummer/AC-20: %s: refused with the role gate text, with and without a trusted base',
      (_naam, pad, maak) => {
        for (const basis of BASIS) expect(run(maak(agent), basis).deny, basis).toContain(weigering(pad));
      },
    );
  });

  test('gebouwd-zonder-nummer/AC-20: the refusal also comes when the trusted base already has a decision for the spec', () => {
    // An approved spec in the trusted base, with a record in the registry: the built status line opens nothing there.
    const metRecord = authority();
    metRecord.registry.decisions.push({
      file: SPEC_GOEDGEKEURD,
      digest: documentInfo(SPEC_GOEDGEKEURD, spec('goedgekeurd'))?.digest ?? '',
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      status: 'goedgekeurd',
      paths: [SPEC_GOEDGEKEURD],
    });
    for (const [, agent] of ROLLEN) {
      const beslissing = decide(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: gebouwd'], agent), {
        root: ROOT,
        cwd: ROOT,
        config,
        read: (rel: string) => FILES[rel] ?? null,
        committed: (rel: string) => rel in FILES,
        isDir: () => false,
        branch: 'feat/x',
        authority: metRecord,
      });
      expect(beslissing.deny, String(agent)).toContain(weigering(SPEC_GOEDGEKEURD));
    }
  });
});

describe('AC-20: gebouwd to goedgekeurd and an unchanged old line', () => {
  const NAAR_GOEDGEKEURD: [string, string, string][] = [
    ['status: gebouwd', SPEC_OUD, 'status: gebouwd'],
    ['status: gebouwd # #5', SPEC_OUD_NUMMER, 'status: gebouwd # #5'],
  ];

  test.each(NAAR_GOEDGEKEURD)(
    'gebouwd-zonder-nummer/AC-20: main session and architect may set "%s" to goedgekeurd with otherwise equal content',
    (_regel, pad, oud) => {
      for (const basis of BASIS)
        for (const agent of [undefined, 'architect']) {
          const beslissing = run(edit(pad, [oud, 'status: goedgekeurd'], agent), basis);
          expect([beslissing.deny, beslissing.ask], `${String(agent)} ${basis}`).toStrictEqual([[], []]);
        }
    },
  );

  test.each(NAAR_GOEDGEKEURD)(
    'gebouwd-zonder-nummer/AC-20: the developer gets "%s" to goedgekeurd refused by recordedStatus, with the shortened text',
    (_regel, pad, oud) => {
      const beslissing = run(edit(pad, [oud, 'status: goedgekeurd'], 'developer'));
      expect(beslissing.deny).toContain(ingekort(pad));
      expect(beslissing.deny.join('\n')).not.toContain('build PR');
      expect(beslissing.deny.join('\n')).not.toContain('ADR 0095');
    },
  );

  test('gebouwd-zonder-nummer/AC-20: the two existing refusals lose their tail about the build PR', () => {
    const besluit = run(edit(SPEC_GOEDGEKEURD, ['status: goedgekeurd', 'status: voorstel'], 'developer'));
    const eigenaarstatus = run(write(SPEC_GOEDGEKEURD, spec('goedgekeurd', 'Other content.'), 'developer'));
    const alles = [...besluit.deny, ...eigenaarstatus.deny].join('\n');
    expect(alles).not.toContain('main session and architect set status: gebouwd in the build PR (ADR 0095)');
    expect(eigenaarstatus.deny).toContain(
      `${SPEC_GOEDGEKEURD}: only the architect and the main session write an owner status or the content of an approved spec (ADR 0046 point 6)`,
    );
    const developerOud = run(edit(SPEC_OUD, ['status: gebouwd', 'status: goedgekeurd'], 'developer'));
    expect(developerOud.deny.join('\n')).not.toContain(
      'main session and architect set status: gebouwd in the build PR (ADR 0095)',
    );
  });

  test('gebouwd-zonder-nummer/AC-20: a change elsewhere in a spec with an unchanged old gebouwd line is allowed for main session and architect, touching the line itself is not', () => {
    for (const [, pad] of [
      ['without number', SPEC_OUD],
      ['with number', SPEC_OUD_NUMMER],
    ] as const)
      for (const agent of [undefined, 'architect']) {
        const elders = run(edit(pad, ['Existing kit.', 'New behavior.'], agent));
        expect([elders.deny, elders.ask], `${pad} ${String(agent)}`).toStrictEqual([[], []]);
        // Check: the same Write with a different built line is refused.
        const regel = run(write(pad, spec('gebouwd # #77', 'New behavior.'), agent));
        expect(regel.deny, `${pad} ${String(agent)} other line`).toContain(weigering(pad));
      }
  });
});

describe('AC-20: beslisOvergang and canRecordStatus no longer know gebouwd', () => {
  const OVERGANGEN: [string, string | null, string][] = [
    ['goedgekeurd to gebouwd', spec('goedgekeurd'), spec('gebouwd')],
    ['voorstel to gebouwd', spec('voorstel'), spec('gebouwd')],
    ['a new spec with gebouwd', null, spec('gebouwd')],
    ['gebouwd to gebouwd # #5', spec('gebouwd'), spec('gebouwd # #5')],
    ['gebouwd stays, content changes', spec('gebouwd'), spec('gebouwd', 'Other content.')],
    [
      'gebouwd stays, the marker goes away',
      spec('gebouwd').replace('AC-1** —', 'AC-1** (nog niet gebouwd) —'),
      spec('gebouwd'),
    ],
    ['gebouwd to goedgekeurd', spec('gebouwd'), spec('goedgekeurd')],
    ['gebouwd to vervallen', spec('gebouwd'), spec('vervallen')],
  ];

  test('gebouwd-zonder-nummer/AC-20: beslisOvergang gives the outcome gebouwd for no transition any more', () => {
    const gebouwd = OVERGANGEN.flatMap(([naam, voor, na]) =>
      [SPEC_GOEDGEKEURD, APP_GOEDGEKEURD]
        .filter((bestand) => beslisOvergang(bestand, voor, na).uitslag === 'gebouwd')
        .map((bestand) => `${naam} (${bestand})`),
    );
    expect(gebouwd).toStrictEqual([]);
  });

  test('gebouwd-zonder-nummer/AC-20: gebouwd to goedgekeurd with equal content is no longer a refused transition for the main session', () => {
    expect(beslisOvergang(SPEC_OUD, spec('gebouwd'), spec('goedgekeurd')).uitslag).not.toBe('geweigerd');
  });

  test('gebouwd-zonder-nummer/AC-20: canRecordStatus is false when the gebouwd line differs from the trusted base, and stays recordable when it is equal', () => {
    const maak = (trusted: string) => ({
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: () => trusted,
      working: () => trusted,
      safe: () => true,
    });
    // The line differs (built to approved, and the other way round): not recordable.
    expect(canRecordStatus({ file: SPEC_OUD, text: spec('goedgekeurd') }, maak(spec('gebouwd')))).toBe(false);
    expect(canRecordStatus({ file: SPEC_OUD, text: spec('gebouwd') }, maak(spec('goedgekeurd')))).toBe(false);
    expect(canRecordStatus({ file: SPEC_OUD, text: spec('gebouwd # #5') }, maak(spec('gebouwd')))).toBe(false);
    // An unchanged old line with equal content stays recordable, like an approved one.
    expect(canRecordStatus({ file: SPEC_OUD, text: spec('gebouwd') }, maak(spec('gebouwd')))).toBe(true);
    // A comment change with approved stays as it is now.
    expect(
      canRecordStatus({ file: SPEC_GOEDGEKEURD, text: spec('goedgekeurd') }, maak(spec('goedgekeurd # #12'))),
    ).toBe(true);
  });
});
