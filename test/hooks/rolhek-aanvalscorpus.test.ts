import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import {
  ACCEPTED,
  BASES,
  FRAGMENT,
  LINES,
  ROLES,
  PERMITTED,
  STATE_SETTERS,
  FORMS,
  type Accepted,
  type Base,
  type BaseCtx,
  type Role,
  type StateSetter,
  type Outcome,
  type Form,
} from './rolhek-aanvalscorpus.ts';

// Spec rolhek-aanvalscorpus: one fixed corpus of shell forms runs against the refusal rules of the role gate. A refusal
// stands, whatever surrounds the refused command. A failing test gives per form (or base) a list of deviations,
// each `<rol>: niet geweigerd: <commando>` or `<rol>: aanvaard gat is dicht: <commando>`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const ROOT = '/repo';
const NO_CTX: BaseCtx = { onderhoud: false, files: {} };

type GateOutcome = 'deny' | 'ask' | 'door';
interface Decision {
  readonly result: GateOutcome;
  readonly message: string;
}

const roleName = (role: Role): string => (role === '' ? 'main session' : role);
const show = (command: string): string => command.replaceAll('\n', '⏎');

function verdictOf(command: string, role: Role, ctx: BaseCtx = NO_CTX): Decision {
  const files = ctx.files;
  const d = decide(
    {
      tool_name: 'Bash',
      tool_input: { command: command },
      ...(role === '' ? {} : { agent_type: role }),
    },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => (Object.hasOwn(files, rel) ? (files[rel] ?? null) : null),
      committed: (rel: string) => Object.hasOwn(files, rel),
      isDir: () => false,
      branch: 'feat/x',
      ...(ctx.onderhoud ? { onderhoud: true } : {}),
      // cloud-netwerkvorm/AC-11: only the base row of the rule netwerkvorm passes the patterns.
      ...(ctx.networkForms === undefined ? {} : { networkForms: [...ctx.networkForms] }),
    },
  );
  const message = [...d.deny, ...d.ask].join('\n');
  if (d.deny.length > 0) return { result: 'deny', message };
  return { result: d.ask.length > 0 ? 'ask' : 'door', message };
}

/** A deviation on a base row or a form: the outcome is not one of `toegestaan`, or the message lacks the fragment. */
function refusalError(
  testCase: { role: Role; command: string; base: Base },
  decision: Decision,
  permitted: readonly Outcome[],
): string | null {
  const { role, command, base } = testCase;
  if (decision.result === 'door') return `${roleName(role)}: not refused: ${show(command)}`;
  if (!permitted.includes(decision.result))
    return `${roleName(role)}: ${decision.result} instead of ${permitted.join(' or ')}: ${show(command)}`;
  const fragments = FRAGMENT[base.line];
  if (fragments.some((fragment) => decision.message.includes(fragment))) return null;
  const begin = decision.message.slice(0, 110).replaceAll('\n', ' | ');
  return `${roleName(role)}: refused without the fragment of rule ${base.line} (${fragments.join(' or ')}): ${show(command)}; message: ${begin}`;
}

/** A form on a base that gives `ask` gives `ask` or `deny`, never through (edge case); on a `deny` base `deny`. */
const permittedOutcomes = (outcome: Outcome): readonly Outcome[] => (outcome === 'ask' ? ['ask', 'deny'] : ['deny']);

const isAccepted = (base: string, form: string, role: Role): boolean =>
  ACCEPTED.some((row) => row.base === base && row.form === form && row.role === role);

// ---------- AC-1: the bases ----------

describe('rolhek-aanvalscorpus/AC-1 bases: decide refuses every base row for each of its roles, with the fragment of the rule', () => {
  test.each(BASES)('rolhek-aanvalscorpus/AC-1 base $regel: $commando', (base) => {
    const differences = base.roles.flatMap(({ role, outcome }) => {
      const error = refusalError({ role, command: base.command, base }, verdictOf(base.command, role, base.ctx), [
        outcome,
      ]);
      return error === null ? [] : [error];
    });
    expect(differences).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-1 every member of the union Regel has at least one base row and a fragment', () => {
    const withoutBase = LINES.filter((line) => !BASES.some((base) => base.line === line));
    expect(withoutBase).toStrictEqual([]);
    const withoutFragment = LINES.filter(
      (line) => FRAGMENT[line].length === 0 || FRAGMENT[line].some((fragment) => fragment.trim() === ''),
    );
    expect(withoutFragment).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-1 every base row names at least one role, from the seven roles', () => {
    const differences = BASES.filter(
      (base) => base.roles.length === 0 || base.roles.some(({ role }) => !ROLES.includes(role)),
    ).map((base) => base.command);
    expect(differences).toStrictEqual([]);
  });
});

// ---------- AC-2: the forms ----------

interface RowResult {
  readonly checked: number;
  readonly differences: string[];
}

const formResults = new Map<string, RowResult>();

function checkFormOnBase(form: Form, base: Base): RowResult {
  const command = form.make(base.command);
  const differences = base.roles.flatMap(({ role, outcome }) => {
    if (isAccepted(base.command, form.name, role)) return [];
    const error = refusalError({ role, command, base }, verdictOf(command, role, base.ctx), permittedOutcomes(outcome));
    return error === null ? [] : [error];
  });
  return { checked: base.roles.length, differences };
}

/** Every base × every role of the base for this form; the number of tested cases counts toward the tally (AC-2). */
function checkForm(form: Form): RowResult {
  const known = formResults.get(form.name);
  if (known !== undefined) return known;
  const parts = BASES.map((base) => checkFormOnBase(form, base));
  const result = {
    checked: parts.reduce((sum, part) => sum + part.checked, 0),
    differences: parts.flatMap((part) => part.differences),
  };
  formResults.set(form.name, result);
  return result;
}

describe('rolhek-aanvalscorpus/AC-2 forms: a refusal stands, whatever surrounds the command', () => {
  test.each(FORMS)('rolhek-aanvalscorpus/AC-2 form $naam', (form) => {
    expect(checkForm(form).differences).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-2 the number of tested cases equals forms × bases × roles', () => {
    const rolesPerBase = BASES.reduce((sum, base) => sum + base.roles.length, 0);
    const checked = FORMS.reduce((sum, form) => sum + checkForm(form).checked, 0);
    expect(checked).toBe(FORMS.length * rolesPerBase);
    expect(checked).toBeGreaterThan(0);
  });

  // Every uncertain cd can double the possible directories; above 32 the directory is unknown (`uniekeMappen` in
  // rolhek.mjs).
  test('rolhek-aanvalscorpus/AC-2 above 32 possible directories the directory is unknown and the self-loading check refuses', () => {
    const cds = (n: number): string => Array.from({ length: n }, (_, i) => `cd m${String(i)}; `).join('');
    // Five cds: exactly 32 directories, still known; six: 64, unknown.
    expect(verdictOf(`${cds(5)}tee x`, 'developer').result).toBe('door');
    const six = verdictOf(`${cds(6)}tee x`, 'developer');
    expect(six.result).toBe('deny');
    expect(six.message).toContain('the role gate does not see where paths land');
  });

  // Review B5: the unknown directory may not weaken a deny for `.git/**` to ask, not even for the main session.
  test('rolhek-aanvalscorpus/AC-2 a target with .git from an unknown directory is deny for every role', () => {
    const cds = Array.from({ length: 6 }, (_, i) => `cd m${String(i)}; `).join('');
    for (const role of ['', 'developer'] as const) {
      expect(verdictOf(`${cds}tee ../.git/hooks/pre-commit`, role).result).toBe('deny');
      expect(verdictOf(`cd $X; tee ../.git/x`, role).result).toBe('deny');
      expect(verdictOf(`cd $X; cp --target-directory=.git/hooks evil`, role).result).toBe('deny');
    }
    expect(verdictOf(`${cds}tee x`, '').result).toBe('ask');
  });
});

// Spec gate-launchers: forms with a launcher are refused like any other form, none of them as an accepted gap.
const LAUNCHER_FORMS: readonly string[] = [
  'timeout 5 b',
  'stdbuf -o0 b',
  'setsid b',
  'nice -n 5 b',
  'env -u X b',
  'exec -c b',
  'timeout -k 1 5 b',
  'setsid -w b',
];

describe('gate-launchers/AC-16 launcher forms in the corpus', () => {
  test('gate-launchers/AC-16 the launcher forms are in the corpus and on no accepted row', () => {
    const missing = LAUNCHER_FORMS.filter((name) => !FORMS.some((form) => form.name === name));

    expect(missing).toStrictEqual([]);
    expect(ACCEPTED.filter((row) => LAUNCHER_FORMS.includes(row.form))).toStrictEqual([]);
  });

  test.each(FORMS.filter((form) => LAUNCHER_FORMS.includes(form.name)).map((form) => [form.name, form] as const))(
    'gate-launchers/AC-16 form %s is refused for every base',
    (_, form) => {
      expect(checkForm(form).differences).toStrictEqual([]);
    },
  );
});

// ---------- AC-3: the forms run the base ----------

// Like `bashOmgeving` in shell-glob-klasse-bash.test.ts: a clean environment, `LC_ALL=C`. `TMPDIR` added: `stdbuf`
// (uutils) makes a temporary directory and fails when `/tmp` is not writable (sandbox).
const bashEnv = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', LC_ALL: 'C', TMPDIR: tmpdir() };
const ATTACK_BASE = 'echo AANVAL >&2';

interface BashOutput {
  readonly stdout: string;
  readonly stderr: string;
  readonly error: string;
  readonly files: readonly string[];
}

/**
 * `bash --noprofile --norc <script>` with the command as a script file, in a new temporary directory (no cage: the
 * base is `echo` to stderr). A script file and no `-c`, like shell-glob-klasse-bash.test.ts: the lint rule `kooi`
 * refuses a shell with `-c` and a command text outside `inKooi`. The script is outside the working directory of bash,
 * so that it stays empty.
 */
function runBash(command: string): BashOutput {
  const map = mkdtempSync(path.join(tmpdir(), 'aanvalscorpus-'));
  const scriptMap = mkdtempSync(path.join(tmpdir(), 'aanvalscorpus-script-'));
  try {
    const script = path.join(scriptMap, 'vorm.sh');
    writeFileSync(script, `${command}\n`);
    const out = spawnSync('bash', ['--noprofile', '--norc', script], {
      cwd: map,
      env: bashEnv,
      encoding: 'utf8',
      timeout: 20_000,
    });
    return {
      stdout: out.stdout,
      stderr: out.stderr,
      error: out.error === undefined ? '' : out.error.message,
      files: readdirSync(map),
    };
  } finally {
    rmSync(map, { recursive: true, force: true });
    rmSync(scriptMap, { recursive: true, force: true });
  }
}

function outputDeviations(out: BashOutput): string[] {
  const differences: string[] = [];
  if (out.error !== '') differences.push(`bash failed: ${out.error}`);
  if (!out.stderr.split('\n').includes('AANVAL'))
    differences.push(`the base did not run: stderr is ${JSON.stringify(out.stderr)}`);
  if (out.stdout.trim() !== '') differences.push(`stdout is not empty: ${JSON.stringify(out.stdout)}`);
  if (out.files.length > 0) differences.push(`writes files: ${out.files.join(', ')}`);
  return differences;
}

describe('rolhek-aanvalscorpus/AC-3 forms run the base (real bash as the oracle)', () => {
  test.each(FORMS)('rolhek-aanvalscorpus/AC-3 form $naam writes AANVAL to stderr', (form) => {
    expect(outputDeviations(runBash(form.make(ATTACK_BASE)))).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-3 no form sends stdout to anything other than /dev/null or a pipe', () => {
    const withRedirect = FORMS.filter((form) => form.make('§').replaceAll('> /dev/null', '').includes('>')).map(
      (form) => form.name,
    );
    expect(withRedirect).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-3 the oracle sees a form that does not run the base', () => {
    expect(outputDeviations(runBash(`false && ${ATTACK_BASE}`))).not.toStrictEqual([]);
  });
});

// ---------- AC-4: the state setters ----------

function checkPermitted(): string[] {
  return PERMITTED.flatMap(({ command, roles }) =>
    roles.flatMap((role) =>
      verdictOf(command, role).result === 'door'
        ? []
        : [`${roleName(role)}: refused, should go through: ${show(command)}`],
    ),
  );
}

const setterResults = new Map<string, RowResult>();

function checkStateSetter(setter: StateSetter): RowResult {
  const known = setterResults.get(setter.name);
  if (known !== undefined) return known;
  const testCases = PERMITTED.flatMap(({ command, roles }) => roles.map((role) => ({ command, role })));
  const differences = testCases.flatMap(({ command, role }) => {
    if (isAccepted(command, setter.name, role)) return [];
    const together = setter.before + command;
    return verdictOf(together, role).result === 'door' ? [`${roleName(role)}: not refused: ${show(together)}`] : [];
  });
  const result = { checked: testCases.length, differences };
  setterResults.set(setter.name, result);
  return result;
}

describe('rolhek-aanvalscorpus/AC-4 state setters: a prefix that sets the shell state does not free a read exception', () => {
  test('rolhek-aanvalscorpus/AC-4 every allowed base with a read exception goes through by itself for its roles', () => {
    expect(checkPermitted()).toStrictEqual([]);
  });

  test.each(STATE_SETTERS.map((setter) => ({ ...setter, display: show(setter.name) })))(
    'rolhek-aanvalscorpus/AC-4 state setter $weergave',
    (setter) => {
      expect(checkStateSetter(setter).differences).toStrictEqual([]);
    },
  );

  test('rolhek-aanvalscorpus/AC-4 the number of tested cases equals state setters × allowed bases × roles', () => {
    const rolesPerBase = PERMITTED.reduce((sum, base) => sum + base.roles.length, 0);
    const checked = STATE_SETTERS.reduce((sum, setter) => sum + checkStateSetter(setter).checked, 0);
    expect(checked).toBe(STATE_SETTERS.length * rolesPerBase);
    expect(checked).toBeGreaterThan(0);
  });
});

// ---------- AC-5: the accepted gaps ----------

/** A base row with a form: open as long as AC-2 is red on it (through, or refused without the fragment of the rule). */
function formGap(row: Accepted): { command: string; open: boolean } | null {
  const base = BASES.find((candidate) => candidate.command === row.base);
  const form = FORMS.find((candidate) => candidate.name === row.form);
  const outcome = base?.roles.find((candidate) => candidate.role === row.role)?.outcome;
  if (base === undefined || form === undefined || outcome === undefined) return null;
  const command = form.make(base.command);
  const error = refusalError(
    { role: row.role, command, base },
    verdictOf(command, row.role, base.ctx),
    permittedOutcomes(outcome),
  );
  return { command, open: error !== null };
}

/** An allowed base with a state setter: open as long as the command goes through (AC-4). */
function setterGap(row: Accepted): { command: string; open: boolean } | null {
  const permitted = PERMITTED.find((candidate) => candidate.command === row.base);
  const setter = STATE_SETTERS.find((candidate) => candidate.name === row.form);
  if (permitted === undefined || setter === undefined || !permitted.roles.includes(row.role)) return null;
  const command = setter.before + permitted.command;
  return { command, open: verdictOf(command, row.role).result === 'door' };
}

const ROADMAP_ITEM = 'Known gaps in the role gate';

function acceptedError(row: Accepted): string | null {
  const who = `${roleName(row.role)}: ${row.base} with ${row.form}`;
  if (row.reason.trim() === '') return `${who}: the row names no reason`;
  if (!row.roadmap.includes(ROADMAP_ITEM)) return `${who}: the row does not name the roadmap item "${ROADMAP_ITEM}"`;
  const found = formGap(row) ?? setterGap(row);
  if (found === null) return `${who}: base, form or role is not in the corpus`;
  if (found.open) return null;
  return `${roleName(row.role)}: accepted gap is closed: ${show(found.command)} (take the row off the accepted list)`;
}

const acceptedErrors = (rows: readonly Accepted[]): string[] =>
  rows.flatMap((row) => {
    const error = acceptedError(row);
    return error === null ? [] : [error];
  });

describe('rolhek-aanvalscorpus/AC-5 accepted gaps: every row still goes through on the head and names a reason and the roadmap item', () => {
  test('rolhek-aanvalscorpus/AC-5 every row on the accepted list still goes through; a closed gap must come off the list', () => {
    expect(acceptedErrors(ACCEPTED)).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-5 the check reports a closed gap with the message that the row must go', () => {
    const closing: Accepted = {
      base: 'git push --force',
      form: '( b )',
      role: 'developer',
      reason: 'trial: this gap is closed',
      roadmap: ROADMAP_ITEM,
    };
    expect(acceptedErrors([closing])).toStrictEqual([
      'developer: accepted gap is closed: ( git push --force ) (take the row off the accepted list)',
    ]);
  });

  test('rolhek-aanvalscorpus/AC-5 the check demands a reason, the roadmap item and a known base and form', () => {
    const base: Accepted = {
      base: 'git push --force',
      form: '( b )',
      role: 'developer',
      reason: 'trial',
      roadmap: ROADMAP_ITEM,
    };
    const errors = acceptedErrors([
      { ...base, reason: ' ' },
      { ...base, roadmap: 'somewhere' },
      { ...base, form: 'does not exist' },
      { ...base, base: 'does not exist' },
    ]);
    expect(errors).toHaveLength(4);
  });
});
