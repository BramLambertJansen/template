import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MELDING, beslisOvergang } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { ruleId } from '../support/rule-ids.ts';

// docs/template/specs/templateregime.md AC-10 and AC-11 (ADR 0089 point 1): the role gate treats
// `docs/template/specs/` and `docs/template/adr/` exactly like `docs/specs/` and `docs/adr/`. Per role the same
// decision for both paths (parity), plus the expected outcome itself, so two equally wrong outcomes do not stay green.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Payload = Parameters<typeof decide>[0];

const spec = (status: string, tekst = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\n${tekst}\n`;
const adr = (status: string, tekst = 'The decision.'): string => `# 0001 — Demo\n\nStatus: ${status}\n\n${tekst}\n`;

/** The two sides of the comparison: the directory of the app and that of the template. */
const MAPPEN = [
  { naam: 'app', spec: 'docs/specs', adr: 'docs/adr' },
  { naam: 'template', spec: 'docs/template/specs', adr: 'docs/template/adr' },
] as const;

// Changes as [van, naar, basis]: `basis` is the text on main and in the worktree.
const SPEC_INHOUD: [string, string, string] = ['Existing kit.', 'Other kit.', spec('proposed')];
const SPEC_GOEDKEUREN: [string, string, string] = ['status: proposed', 'status: approved', spec('proposed')];
const ADR_HERSCHRIJVEN: [string, string, string] = ['The decision.', 'Another decision.', adr('accepted')];

const ROLLEN: readonly (string | undefined)[] = [undefined, 'architect', 'developer', 'tester', 'reviewer', 'docs'];
const naam = (rol: string | undefined): string => rol ?? 'main session';
const als = (rol: string | undefined) => (rol === undefined ? {} : { agent_type: rol });
const perRol = ROLLEN.map((rol) => [naam(rol), rol] as const);

/** A context in which `bestanden` are on main (the trusted base) and in the worktree. */
function ctx(bestanden: Record<string, string>): Ctx {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => bestanden[rel] ?? null,
    committed: (rel: string) => rel in bestanden,
    isDir: () => false,
    branch: 'feat/x',
    authority: {
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: (file) => bestanden[file] ?? null,
      working: (file) => bestanden[file] ?? null,
      safe: () => true,
    },
  };
}

interface Beslissing {
  deny: string[];
  ask: string[];
  context: string[];
}

/** The decision of the role gate, with the path replaced by `<pad>` so both directories become comparable. */
function beslis(payload: Payload, bestanden: Record<string, string>, pad: string): Beslissing {
  const uit = decide(payload, ctx(bestanden));
  const neutraal = (regels: readonly string[]) => regels.map((regel) => regel.replaceAll(pad, '<path>'));
  return { deny: neutraal(uit.deny), ask: neutraal(uit.ask), context: neutraal(uit.context) };
}

const schrijf = (pad: string, content: string, rol: string | undefined) =>
  beslis({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/${pad}`, content }, ...als(rol) }, {}, pad);

const wijzig = (pad: string, [van, naar, basis]: [string, string, string], rol: string | undefined) =>
  beslis(
    { tool_name: 'Edit', tool_input: { file_path: `${ROOT}/${pad}`, old_string: van, new_string: naar }, ...als(rol) },
    { [pad]: basis },
    pad,
  );

const verwijder = (pad: string, basis: string, rol: string | undefined) =>
  beslis({ tool_name: 'Bash', tool_input: { command: `rm ${pad}` }, ...als(rol) }, { [pad]: basis }, pad);

const alleen = (regels: readonly string[]): string => regels.join('\n');
const GEEN_SPEC = 'the developer writes no spec; the architect does that';

describe('templateregime/AC-10 role gate: docs/template/specs/ is a spec directory like docs/specs/', () => {
  test.each(perRol)('templateregime/AC-10 %s: a new spec gets the same decision in both directories', (_n, rol) => {
    const [app, template] = MAPPEN.map((map) => schrijf(`${map.spec}/x.md`, spec('proposed'), rol));
    expect(template).toStrictEqual(app);
  });

  test.each(perRol)(
    'templateregime/AC-10 %s: changing the content of an existing spec gets the same decision in both directories',
    (_n, rol) => {
      const [app, template] = MAPPEN.map((map) => wijzig(`${map.spec}/x.md`, SPEC_INHOUD, rol));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRol)(
    'templateregime/AC-10 %s: setting a spec to approved gets the same decision in both directories',
    (_n, rol) => {
      const [app, template] = MAPPEN.map((map) => wijzig(`${map.spec}/x.md`, SPEC_GOEDKEUREN, rol));
      expect(template).toStrictEqual(app);
    },
  );

  describe.each(MAPPEN)('directory $naam ($spec/)', (map) => {
    const pad = `${map.spec}/x.md`;

    test('templateregime/AC-10 the developer writes no spec: new spec and change refused with a reference to the architect', () => {
      const nieuw = schrijf(pad, spec('proposed'), 'developer');
      const wijziging = wijzig(pad, SPEC_INHOUD, 'developer');
      expect([alleen(nieuw.deny), alleen(wijziging.deny)]).toStrictEqual([
        expect.stringContaining(GEEN_SPEC),
        expect.stringContaining(GEEN_SPEC),
      ]);
    });

    test('templateregime/AC-10 the architect may write and change a spec', () => {
      expect([
        schrijf(pad, spec('proposed'), 'architect').deny,
        wijzig(pad, SPEC_INHOUD, 'architect').deny,
      ]).toStrictEqual([[], []]);
    });

    test('templateregime/AC-10 the main session may write and change a spec', () => {
      expect([schrijf(pad, spec('proposed'), undefined).deny, wijzig(pad, SPEC_INHOUD, undefined).deny]).toStrictEqual([
        [],
        [],
      ]);
    });

    test.each(['tester', 'reviewer', 'docs'])(
      'templateregime/AC-10 the role %s has no write access to the spec directory',
      (rol) => {
        expect(alleen(schrijf(pad, spec('proposed'), rol).deny)).toContain(`role ${rol} may not write <path>`);
      },
    );

    test('templateregime/AC-10 setting a spec to approved is refused for the developer', () => {
      expect(wijzig(pad, SPEC_GOEDKEUREN, 'developer').deny).not.toStrictEqual([]);
    });
  });
});

describe('templateregime/AC-11 role gate: docs/template/adr/ is an ADR directory like docs/adr/', () => {
  test.each(perRol)(
    'templateregime/AC-11 %s: a new proposed ADR gets the same decision in both directories',
    (_n, rol) => {
      const [app, template] = MAPPEN.map((map) => schrijf(`${map.adr}/0001-x.md`, adr('proposed'), rol));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRol)(
    'templateregime/AC-11 %s: rewriting an accepted ADR gets the same decision in both directories',
    (_n, rol) => {
      const [app, template] = MAPPEN.map((map) => wijzig(`${map.adr}/0001-x.md`, ADR_HERSCHRIJVEN, rol));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRol)(
    'templateregime/AC-11 %s: deleting an accepted ADR gets the same decision in both directories',
    (_n, rol) => {
      const [app, template] = MAPPEN.map((map) => verwijder(`${map.adr}/0001-x.md`, adr('accepted'), rol));
      expect(template).toStrictEqual(app);
    },
  );

  describe.each(MAPPEN)('directory $naam ($adr/)', (map) => {
    const pad = `${map.adr}/0001-x.md`;

    test('templateregime/AC-11 the architect and the main session write a new proposed ADR', () => {
      expect([
        schrijf(pad, adr('proposed'), 'architect').deny,
        schrijf(pad, adr('proposed'), undefined).deny,
      ]).toStrictEqual([[], []]);
    });

    test('templateregime/AC-11 the developer does not rewrite an accepted ADR (A4)', () => {
      expect(wijzig(pad, ADR_HERSCHRIJVEN, 'developer').deny).not.toStrictEqual([]);
    });
  });
});

// rolhek-lezen/AC-19 (ADR 0099, OV-2): architect and main session change the content of a withdrawn spec (transition
// `besluit`); a withdrawn ADR stays unchangeable for every role (`a4`); a refused spec transition names the
// transition, not the roles.
const SPEC_VERVALLEN_INHOUD: [string, string, string] = ['Existing kit.', 'Other kit.', spec('withdrawn')];
const SPEC_GEBOUWD_INHOUD: [string, string, string] = ['Existing kit.', 'Other kit.', spec('gebouwd')];
const ADR_VERVALLEN_INHOUD: [string, string, string] = ['The decision.', 'Another decision.', adr('withdrawn')];
const BESLISROL = ['main session', 'architect'] as const;
const ALLEEN_BESLISROL = 'only the architect and the main session';
const agentVan = (rol: string): string | undefined => (rol === 'main session' ? undefined : rol);
// CHANGED (english-conversion-expand/AC-30): the id in the hook message is resolved through ruleId
const overgangMelding = (oud: string, nieuw: string): string =>
  `<path>: the transition from ${oud} to ${nieuw} with this content is allowed for no role (ADR 0046 point 6, ${ruleId('R-WORK-08')})`;

/** A Write that replaces an existing file (`basis` on main and in the worktree) with `inhoud`. */
const herschrijf = (pad: string, [inhoud, basis]: [string, string], rol: string | undefined) =>
  beslis(
    { tool_name: 'Write', tool_input: { file_path: `${ROOT}/${pad}`, content: inhoud }, ...als(rol) },
    { [pad]: basis },
    pad,
  );

describe.each(MAPPEN)('rolhek-lezen/AC-19 directory $naam ($spec/): the content of a withdrawn spec', (map) => {
  const pad = `${map.spec}/x.md`;

  test.each(BESLISROL)('rolhek-lezen/AC-19 %s changes the content of a withdrawn spec (base: a proposal)', (rol) => {
    const [van, naar] = SPEC_VERVALLEN_INHOUD;
    expect(wijzig(pad, [van, naar, spec('proposed')], agentVan(rol)).deny).toStrictEqual([]);
    expect(wijzig(pad, SPEC_VERVALLEN_INHOUD, agentVan(rol)).deny).toStrictEqual([]);
  });

  test('rolhek-lezen/AC-19 the developer is refused for the content of a withdrawn spec, with the message that names architect and main session', () => {
    const [van, naar] = SPEC_VERVALLEN_INHOUD;
    expect(alleen(wijzig(pad, [van, naar, spec('proposed')], 'developer').deny)).not.toContain(ALLEEN_BESLISROL);
    expect(alleen(wijzig(pad, SPEC_VERVALLEN_INHOUD, 'developer').deny)).toContain(ALLEEN_BESLISROL);
  });

  test.each(['tester', 'reviewer', 'docs'])('rolhek-lezen/AC-19 %s has no write access to a withdrawn spec', (rol) => {
    // Base: the same Edit by the architect passes; only the role differs.
    expect(wijzig(pad, SPEC_VERVALLEN_INHOUD, 'architect').deny).toStrictEqual([]);
    expect(wijzig(pad, SPEC_VERVALLEN_INHOUD, rol).deny).not.toStrictEqual([]);
  });

  test('rolhek-lezen/AC-19 beslisOvergang: the content of a withdrawn spec is a decision, unchanged is free', () => {
    const [van, naar, basis] = SPEC_VERVALLEN_INHOUD;
    expect(beslisOvergang(pad, basis, basis).uitslag).toBe('vrij');
    expect(beslisOvergang(pad, basis, basis.replace(van, naar)).uitslag).toBe('besluit');
  });

  test.each(BESLISROL)('rolhek-lezen/AC-19 %s changes the content of a built spec', (rol) => {
    expect(wijzig(pad, SPEC_GEBOUWD_INHOUD, agentVan(rol)).deny).toStrictEqual([]);
  });
});

describe.each(MAPPEN)('rolhek-lezen/AC-19 directory $naam ($adr/): a withdrawn ADR stays unchangeable', (map) => {
  const pad = `${map.adr}/0001-x.md`;
  const [van, naar] = ADR_VERVALLEN_INHOUD;

  test.each(perRol)(
    'rolhek-lezen/AC-19 %s: the content of a withdrawn ADR gives a4 with A4_MELDING (base: a proposed ADR)',
    (_n, rol) => {
      expect(alleen(wijzig(pad, [van, naar, adr('proposed')], rol).deny)).not.toContain(A4_MELDING);
      expect(wijzig(pad, ADR_VERVALLEN_INHOUD, rol).deny).toContain(`<path>: ${A4_MELDING}`);
    },
  );

  test('rolhek-lezen/AC-19 beslisOvergang: the content of a withdrawn ADR is a4, a proposed ADR is free', () => {
    const basis = ADR_VERVALLEN_INHOUD[2];
    expect(beslisOvergang(pad, adr('proposed'), adr('proposed').replace(van, naar)).uitslag).toBe('vrij');
    expect(beslisOvergang(pad, basis, basis.replace(van, naar)).uitslag).toBe('a4');
  });
});

describe.each(MAPPEN)(
  'rolhek-lezen/AC-19 directory $naam ($spec/): a refused spec transition names the transition',
  (map) => {
    const pad = `${map.spec}/x.md`;
    const terugGoedgekeurd = spec('approved', 'Other kit.');

    // Only the roles that reach the status check (main session, architect, developer); tester, reviewer and docs get
    // their own message from their write access or from `approvesSpec` (see the report).
    test.each(['main session', 'architect', 'developer'])(
      'rolhek-lezen/AC-19 %s: withdrawn back to approved gives the transition message, without only architect and main session',
      (rol) => {
        const melding = overgangMelding('vervallen', 'goedgekeurd');
        expect(alleen(herschrijf(pad, [terugGoedgekeurd, spec('proposed')], agentVan(rol)).deny)).not.toContain(
          melding,
        );
        const deny = herschrijf(pad, [terugGoedgekeurd, spec('withdrawn')], agentVan(rol)).deny;
        expect(deny).toContain(melding);
        expect(alleen(deny)).not.toContain(ALLEEN_BESLISROL);
      },
    );

    test('rolhek-lezen/AC-19 beslisOvergang: withdrawn to approved with other content is refused', () => {
      expect(beslisOvergang(pad, spec('proposed'), terugGoedgekeurd).uitslag).toBe('besluit');
      expect(beslisOvergang(pad, spec('withdrawn'), terugGoedgekeurd).uitslag).toBe('geweigerd');
    });
  },
);
