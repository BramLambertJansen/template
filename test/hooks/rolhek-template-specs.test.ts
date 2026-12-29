import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { A4_MESSAGE, decideTransition } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { ruleId } from '../support/rule-ids.ts';

// docs/template/specs/templateregime.md AC-10 and AC-11 (ADR 0089 point 1): the role gate treats
// `docs/template/specs/` and `docs/template/adr/` exactly like `docs/specs/` and `docs/adr/`. Per role the same
// decision for both paths (parity), plus the expected outcome itself, so two equally wrong outcomes do not stay green.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Ctx = Parameters<typeof decide>[1];
type Payload = Parameters<typeof decide>[0];

const spec = (status: string, text = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Reuse and UX\n\n${text}\n`;
const adr = (status: string, text = 'The decision.'): string => `# 0001 — Demo\n\nStatus: ${status}\n\n${text}\n`;

/** The two sides of the comparison: the directory of the app and that of the template. */
const DIRS = [
  { name: 'app', spec: 'docs/specs', adr: 'docs/adr' },
  { name: 'template', spec: 'docs/template/specs', adr: 'docs/template/adr' },
] as const;

// Changes as [van, naar, basis]: `basis` is the text on main and in the worktree.
const SPEC_CONTENT: [string, string, string] = ['Existing kit.', 'Other kit.', spec('proposed')];
const SPEC_APPROVE: [string, string, string] = ['status: proposed', 'status: approved', spec('proposed')];
const ADR_REWRITE: [string, string, string] = ['The decision.', 'Another decision.', adr('accepted')];

const ROLES: readonly (string | undefined)[] = [undefined, 'architect', 'developer', 'tester', 'reviewer'];
const name = (role: string | undefined): string => role ?? 'main session';
const as = (role: string | undefined) => (role === undefined ? {} : { agent_type: role });
const perRole = ROLES.map((role) => [name(role), role] as const);

/** A context in which `bestanden` are on main (the trusted base) and in the worktree. */
function ctx(files: Record<string, string>): Ctx {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => files[rel] ?? null,
    committed: (rel: string) => rel in files,
    isDir: () => false,
    branch: 'feat/x',
    authority: {
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: (file) => files[file] ?? null,
      working: (file) => files[file] ?? null,
      safe: () => true,
    },
  };
}

interface Decision {
  deny: string[];
  ask: string[];
  context: string[];
}

/** The decision of the role gate, with the path replaced by `<pad>` so both directories become comparable. */
function verdictOf(payload: Payload, files: Record<string, string>, path: string): Decision {
  const out = decide(payload, ctx(files));
  const neutral = (lines: readonly string[]) => lines.map((line) => line.replaceAll(path, '<path>'));
  return { deny: neutral(out.deny), ask: neutral(out.ask), context: neutral(out.context) };
}

const write = (path: string, content: string, role: string | undefined) =>
  verdictOf({ tool_name: 'Write', tool_input: { file_path: `${ROOT}/${path}`, content }, ...as(role) }, {}, path);

const update = (path: string, [from, to, base]: [string, string, string], role: string | undefined) =>
  verdictOf(
    { tool_name: 'Edit', tool_input: { file_path: `${ROOT}/${path}`, old_string: from, new_string: to }, ...as(role) },
    { [path]: base },
    path,
  );

const remove = (path: string, base: string, role: string | undefined) =>
  verdictOf({ tool_name: 'Bash', tool_input: { command: `rm ${path}` }, ...as(role) }, { [path]: base }, path);

const only = (lines: readonly string[]): string => lines.join('\n');
const NO_SPEC = 'the developer writes no spec; the architect does that';

describe('templateregime/AC-10 role gate: docs/template/specs/ is a spec directory like docs/specs/', () => {
  test.each(perRole)('templateregime/AC-10 %s: a new spec gets the same decision in both directories', (_n, role) => {
    const [app, template] = DIRS.map((map) => write(`${map.spec}/x.md`, spec('proposed'), role));
    expect(template).toStrictEqual(app);
  });

  test.each(perRole)(
    'templateregime/AC-10 %s: changing the content of an existing spec gets the same decision in both directories',
    (_n, role) => {
      const [app, template] = DIRS.map((map) => update(`${map.spec}/x.md`, SPEC_CONTENT, role));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRole)(
    'templateregime/AC-10 %s: setting a spec to approved gets the same decision in both directories',
    (_n, role) => {
      const [app, template] = DIRS.map((map) => update(`${map.spec}/x.md`, SPEC_APPROVE, role));
      expect(template).toStrictEqual(app);
    },
  );

  describe.each(DIRS)('directory $naam ($spec/)', (map) => {
    const path = `${map.spec}/x.md`;

    test('templateregime/AC-10 the developer writes no spec: new spec and change refused with a reference to the architect', () => {
      const fresh = write(path, spec('proposed'), 'developer');
      const change = update(path, SPEC_CONTENT, 'developer');
      expect([only(fresh.deny), only(change.deny)]).toStrictEqual([
        expect.stringContaining(NO_SPEC),
        expect.stringContaining(NO_SPEC),
      ]);
    });

    test('templateregime/AC-10 the architect may write and change a spec', () => {
      expect([
        write(path, spec('proposed'), 'architect').deny,
        update(path, SPEC_CONTENT, 'architect').deny,
      ]).toStrictEqual([[], []]);
    });

    test('templateregime/AC-10 the main session may write and change a spec', () => {
      expect([write(path, spec('proposed'), undefined).deny, update(path, SPEC_CONTENT, undefined).deny]).toStrictEqual(
        [[], []],
      );
    });

    test.each(['tester', 'reviewer'])(
      'templateregime/AC-10 the role %s has no write access to the spec directory',
      (role) => {
        expect(only(write(path, spec('proposed'), role).deny)).toContain(`role ${role} may not write <path>`);
      },
    );

    test('templateregime/AC-10 setting a spec to approved is refused for the developer', () => {
      expect(update(path, SPEC_APPROVE, 'developer').deny).not.toStrictEqual([]);
    });
  });
});

describe('templateregime/AC-11 role gate: docs/template/adr/ is an ADR directory like docs/adr/', () => {
  test.each(perRole)(
    'templateregime/AC-11 %s: a new proposed ADR gets the same decision in both directories',
    (_n, role) => {
      const [app, template] = DIRS.map((map) => write(`${map.adr}/0001-x.md`, adr('proposed'), role));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRole)(
    'templateregime/AC-11 %s: rewriting an accepted ADR gets the same decision in both directories',
    (_n, role) => {
      const [app, template] = DIRS.map((map) => update(`${map.adr}/0001-x.md`, ADR_REWRITE, role));
      expect(template).toStrictEqual(app);
    },
  );

  test.each(perRole)(
    'templateregime/AC-11 %s: deleting an accepted ADR gets the same decision in both directories',
    (_n, role) => {
      const [app, template] = DIRS.map((map) => remove(`${map.adr}/0001-x.md`, adr('accepted'), role));
      expect(template).toStrictEqual(app);
    },
  );

  describe.each(DIRS)('directory $naam ($adr/)', (map) => {
    const path = `${map.adr}/0001-x.md`;

    test('templateregime/AC-11 the architect and the main session write a new proposed ADR', () => {
      expect([
        write(path, adr('proposed'), 'architect').deny,
        write(path, adr('proposed'), undefined).deny,
      ]).toStrictEqual([[], []]);
    });

    test('templateregime/AC-11 the developer does not rewrite an accepted ADR (A4)', () => {
      expect(update(path, ADR_REWRITE, 'developer').deny).not.toStrictEqual([]);
    });
  });
});

// rolhek-lezen/AC-19 (ADR 0099, OV-2): architect and main session change the content of a withdrawn spec (transition
// `besluit`); a withdrawn ADR stays unchangeable for every role (`a4`); a refused spec transition names the
// transition, not the roles.
const SPEC_LAPSED_CONTENT: [string, string, string] = ['Existing kit.', 'Other kit.', spec('withdrawn')];
const SPEC_BUILT_CONTENT: [string, string, string] = ['Existing kit.', 'Other kit.', spec('gebouwd')];
const ADR_LAPSED_CONTENT: [string, string, string] = ['The decision.', 'Another decision.', adr('withdrawn')];
const DECIDING_ROLE = ['main session', 'architect'] as const;
const ONLY_DECIDING_ROLE = 'only the architect and the main session';
const agentOf = (role: string): string | undefined => (role === 'main session' ? undefined : role);
// CHANGED (english-conversion-expand/AC-30): the id in the hook message is resolved through ruleId
const transitionMessage = (old: string, fresh: string): string =>
  `<path>: the transition from ${old} to ${fresh} with this content is allowed for no role (ADR 0046 point 6, ${ruleId('R-WORK-08')})`;

/** A Write that replaces an existing file (`basis` on main and in the worktree) with `inhoud`. */
const rewrite = (path: string, [content, base]: [string, string], role: string | undefined) =>
  verdictOf(
    { tool_name: 'Write', tool_input: { file_path: `${ROOT}/${path}`, content: content }, ...as(role) },
    { [path]: base },
    path,
  );

describe.each(DIRS)('rolhek-lezen/AC-19 directory $naam ($spec/): the content of a withdrawn spec', (map) => {
  const path = `${map.spec}/x.md`;

  test.each(DECIDING_ROLE)(
    'rolhek-lezen/AC-19 %s changes the content of a withdrawn spec (base: a proposal)',
    (role) => {
      const [from, to] = SPEC_LAPSED_CONTENT;
      expect(update(path, [from, to, spec('proposed')], agentOf(role)).deny).toStrictEqual([]);
      expect(update(path, SPEC_LAPSED_CONTENT, agentOf(role)).deny).toStrictEqual([]);
    },
  );

  test('rolhek-lezen/AC-19 the developer is refused for the content of a withdrawn spec, with the message that names architect and main session', () => {
    const [from, to] = SPEC_LAPSED_CONTENT;
    expect(only(update(path, [from, to, spec('proposed')], 'developer').deny)).not.toContain(ONLY_DECIDING_ROLE);
    expect(only(update(path, SPEC_LAPSED_CONTENT, 'developer').deny)).toContain(ONLY_DECIDING_ROLE);
  });

  test.each(['tester', 'reviewer'])('rolhek-lezen/AC-19 %s has no write access to a withdrawn spec', (role) => {
    // Base: the same Edit by the architect passes; only the role differs.
    expect(update(path, SPEC_LAPSED_CONTENT, 'architect').deny).toStrictEqual([]);
    expect(update(path, SPEC_LAPSED_CONTENT, role).deny).not.toStrictEqual([]);
  });

  test('rolhek-lezen/AC-19 beslisOvergang: the content of a withdrawn spec is a decision, unchanged is free', () => {
    const [from, to, base] = SPEC_LAPSED_CONTENT;
    expect(decideTransition(path, base, base).result).toBe('vrij');
    expect(decideTransition(path, base, base.replace(from, to)).result).toBe('besluit');
  });

  test.each(DECIDING_ROLE)('rolhek-lezen/AC-19 %s changes the content of a built spec', (role) => {
    expect(update(path, SPEC_BUILT_CONTENT, agentOf(role)).deny).toStrictEqual([]);
  });
});

describe.each(DIRS)('rolhek-lezen/AC-19 directory $naam ($adr/): a withdrawn ADR stays unchangeable', (map) => {
  const path = `${map.adr}/0001-x.md`;
  const [from, to] = ADR_LAPSED_CONTENT;

  test.each(perRole)(
    'rolhek-lezen/AC-19 %s: the content of a withdrawn ADR gives a4 with A4_MELDING (base: a proposed ADR)',
    (_n, role) => {
      expect(only(update(path, [from, to, adr('proposed')], role).deny)).not.toContain(A4_MESSAGE);
      expect(update(path, ADR_LAPSED_CONTENT, role).deny).toContain(`<path>: ${A4_MESSAGE}`);
    },
  );

  test('rolhek-lezen/AC-19 beslisOvergang: the content of a withdrawn ADR is a4, a proposed ADR is free', () => {
    const base = ADR_LAPSED_CONTENT[2];
    expect(decideTransition(path, adr('proposed'), adr('proposed').replace(from, to)).result).toBe('vrij');
    expect(decideTransition(path, base, base.replace(from, to)).result).toBe('a4');
  });
});

describe.each(DIRS)(
  'rolhek-lezen/AC-19 directory $naam ($spec/): a refused spec transition names the transition',
  (map) => {
    const path = `${map.spec}/x.md`;
    const backApproved = spec('approved', 'Other kit.');

    // Only the roles that reach the status check (main session, architect, developer); tester and reviewer get
    // their own message from their write access or from `approvesSpec` (see the report).
    test.each(['main session', 'architect', 'developer'])(
      'rolhek-lezen/AC-19 %s: withdrawn back to approved gives the transition message, without only architect and main session',
      (role) => {
        const message = transitionMessage('vervallen', 'goedgekeurd');
        expect(only(rewrite(path, [backApproved, spec('proposed')], agentOf(role)).deny)).not.toContain(message);
        const deny = rewrite(path, [backApproved, spec('withdrawn')], agentOf(role)).deny;
        expect(deny).toContain(message);
        expect(only(deny)).not.toContain(ONLY_DECIDING_ROLE);
      },
    );

    test('rolhek-lezen/AC-19 beslisOvergang: withdrawn to approved with other content is refused', () => {
      expect(decideTransition(path, spec('proposed'), backApproved).result).toBe('besluit');
      expect(decideTransition(path, spec('withdrawn'), backApproved).result).toBe('geweigerd');
    });
  },
);
