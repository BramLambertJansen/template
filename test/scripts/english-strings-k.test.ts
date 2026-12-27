// Part test of part K (`rails/hooks/lib/rolhek*.mjs`) of the English conversion of strings (spec
// english-conversion-strings, AC-17, D5, D8 K3, D10, Check rule 7). The standard checks of rule 7 come from the shared
// helper over the fixture `strings/k.json`; its area is `rails/hooks/lib` narrowed by `inArea` to the role-gate files.
// A6 (K3): the role gate of the fixture base (its `rails/hooks/lib/*.mjs` read with `git show` into a temporary
// directory) and the head role gate decide every case of the attack corpus (`test/hooks/rolhek-aanvalscorpus.ts`: the
// base rows, every form on every base row, every state setter on every allowed base, each for its roles, with the ctx
// the corpus test builds). At the head each case has the same decision kind and the same number of deny and ask reasons
// as at the base, every refusal of a rule holds a head `FRAGMENT` of that rule (accepted gaps excepted, as in the corpus
// test), and the number of cases is not lower than `corpusCases` of the fixture (counted at the base). Held in the
// template like the helper: outside it the checks read nothing (no skipped test).
// CHANGED (spec shared-agents, OV-4, R-TEST-02): the role docs is gone, so `corpusCases` is 2880 at the base minus its 397
// cases there: 2483.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { handedTexts, parseCommands, splitCommand } from '../../rails/hooks/lib/shell.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  AANVAARD,
  BASISSEN,
  FRAGMENT,
  TOEGESTAAN,
  TOESTANDZETTERS,
  VORMEN,
  type BasisCtx,
  type Regel,
  type Rol,
} from '../hooks/rolhek-aanvalscorpus.ts';
import { ROOT, STRINGS_FIXTURES, parseFixture, registerStringsPart } from './helpers/english-part.ts';

const inArea = (file: string): boolean => /^rolhek.*\.mjs$/.test(path.basename(file));

registerStringsPart({
  letter: 'k',
  ac: 'english-conversion-strings/AC-17',
  kinds: ['string', 'testName'],
  inArea,
  templateGate: true,
});

const RAW: unknown = JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'k.json'), 'utf8'));
const BASE = parseFixture(RAW).base;
const CORPUS_CASES: unknown = Reflect.get(Object(RAW), 'corpusCases');
const LIB = 'rails/hooks/lib';
const REPO = '/repo';
const NO_CTX: BasisCtx = { onderhoud: false, bestanden: {} };
const active = (): boolean => unsafeCast<(root: string) => boolean>(inTemplate, 'JS module without types')(ROOT);

interface Decision {
  deny: string[];
  ask: string[];
}
interface Gate {
  decide: (input: unknown, ctx: unknown) => Decision;
  loadConfig: (text: string) => unknown;
}
interface Case {
  label: string;
  command: string;
  rol: Rol;
  ctx: BasisCtx;
  /** The rule whose fragment a refusal holds; null for a state setter (the corpus checks only that it is refused). */
  regel: Regel | null;
  accepted: boolean;
}
interface Verdict {
  kind: 'deny' | 'ask' | 'allow';
  deny: number;
  ask: number;
  message: string;
}

function git(args: readonly string[]): string {
  const result = spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0)
    throw new Error(
      `git ${args.join(' ')} failed; with a shallow clone run git fetch --unshallow (spec english-conversion-strings, Check rule 7g): ${result.stderr}`,
    );
  return result.stdout;
}

const isAccepted = (basis: string, vorm: string, rol: Rol): boolean =>
  AANVAARD.some((rij) => rij.basis === basis && rij.vorm === vorm && rij.rol === rol);

/** Every case of the attack corpus, as `rolhek-aanvalscorpus.test.ts` expands it (AC-1, AC-2, AC-4 of that spec). */
function corpusCases(): Case[] {
  const rows = BASISSEN.flatMap((basis) =>
    basis.rollen.map(({ rol }) => ({
      label: `base ${basis.regel}`,
      command: basis.commando,
      rol,
      ctx: basis.ctx ?? NO_CTX,
      regel: basis.regel,
      accepted: false,
    })),
  );
  const forms = VORMEN.flatMap((vorm) =>
    BASISSEN.flatMap((basis) =>
      basis.rollen.map(({ rol }) => ({
        label: `form ${vorm.naam} on ${basis.regel}`,
        command: vorm.maak(basis.commando),
        rol,
        ctx: basis.ctx ?? NO_CTX,
        regel: basis.regel,
        accepted: isAccepted(basis.commando, vorm.naam, rol),
      })),
    ),
  );
  const setters = TOESTANDZETTERS.flatMap((zetter) =>
    TOEGESTAAN.flatMap(({ commando, rollen }) =>
      rollen.map((rol) => ({
        label: `state setter ${zetter.naam}`,
        command: zetter.voor + commando,
        rol,
        ctx: NO_CTX,
        regel: null,
        accepted: isAccepted(commando, zetter.naam, rol),
      })),
    ),
  );
  return [...rows, ...forms, ...setters];
}

/** The decision of one gate on one case, with the ctx `beslis` of the corpus test builds. */
function verdictOf(gate: { module: Gate; config: unknown }, geval: Case): Verdict {
  const { bestanden } = geval.ctx;
  const d = gate.module.decide(
    {
      tool_name: 'Bash',
      tool_input: { command: geval.command },
      ...(geval.rol === '' ? {} : { agent_type: geval.rol }),
    },
    {
      root: REPO,
      cwd: REPO,
      config: gate.config,
      read: (rel: string) => (Object.hasOwn(bestanden, rel) ? (bestanden[rel] ?? null) : null),
      committed: (rel: string) => Object.hasOwn(bestanden, rel),
      isDir: () => false,
      branch: 'feat/x',
      ...(geval.ctx.onderhoud ? { onderhoud: true } : {}),
      ...(geval.ctx.netwerkvormen === undefined ? {} : { netwerkvormen: [...geval.ctx.netwerkvormen] }),
    },
  );
  const kind = d.deny.length > 0 ? 'deny' : d.ask.length > 0 ? 'ask' : 'allow';
  return { kind, deny: d.deny.length, ask: d.ask.length, message: [...d.deny, ...d.ask].join('\n') };
}

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const asGate = (module: unknown): Gate => unsafeCast<Gate>(module, 'JS module without types: decide and loadConfig');

/** The role gate of the fixture base: its `rails/hooks/lib/*.mjs` in a temporary directory, with the base gates.json. */
async function baseGate(): Promise<{ module: Gate; config: unknown }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'english-strings-k-'));
  dirs.push(dir);
  const files = git(['ls-tree', '--name-only', `${BASE}:${LIB}`])
    .split('\n')
    .filter((name) => name.endsWith('.mjs'));
  for (const name of files) writeFileSync(path.join(dir, name), git(['show', `${BASE}:${LIB}/${name}`]));
  const module = asGate(await import(/* @vite-ignore */ pathToFileURL(path.join(dir, 'rolhek.mjs')).href));
  return { module, config: module.loadConfig(git(['show', `${BASE}:.claude/gates.json`])) };
}

async function headGate(): Promise<{ module: Gate; config: unknown }> {
  const module = asGate(await import(/* @vite-ignore */ pathToFileURL(path.join(ROOT, LIB, 'rolhek.mjs')).href));
  return { module, config: module.loadConfig(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8')) };
}

interface Compared {
  geval: Case;
  base: Verdict;
  head: Verdict;
}
let compared: Promise<Compared[]> | null = null;
// CHANGED (spec github-route, ADR 0120, R-TEST-02): `pr:reply` replaces the close script, so the base gate judges the same
// case under the old file name; the decision kind and the counts must still be equal.
const atBase = (command: string): string => command.replaceAll('pr-reply.mjs', 'pr-resolve.mjs');
/** Both gates over every corpus case, once for the three tests. */
function compareAll(): Promise<Compared[]> {
  compared ??= Promise.all([baseGate(), headGate()]).then(([base, head]) =>
    corpusCases().map((geval) => ({
      geval,
      base: verdictOf(base, { ...geval, command: atBase(geval.command) }),
      head: verdictOf(head, geval),
    })),
  );
  return compared;
}

// CHANGED (github-route/AC-16, R-TEST-02): the head refuses the replaced `gh` forms for every role with its own reason,
// so a case that holds such a form may differ from the base, but only as a refusal that carries the card line. Every
// other case must still be equal.
const REPLACED_FORM =
  /\bgh\s+(pr\s+(view|diff|checks|list|ls|status|create|new)|run\s+(view|list|ls|watch)|repo\s+view)\b/;
const newRefusal = ({ geval, base, head }: Compared): boolean =>
  head.kind === 'deny' &&
  head.deny >= base.deny &&
  head.message.includes('All GitHub forms: docs/operations/recepten.md.') &&
  REPLACED_FORM.test(geval.command.replace(/["'\\]/g, ''));

// CHANGED (gate-launchers, R-TEST-02): the head reads past the options of a launcher, which the base gate did not, so
// a case behind such a launcher may differ from the base, but only as a decision that is at least as strict.
const STRICTNESS: Readonly<Record<Verdict['kind'], number>> = { allow: 0, ask: 1, deny: 2 };
const behindLauncher = (command: string): boolean =>
  parseCommands(command).some(({ words }) => splitCommand(words).closed.length > 0);
// CHANGED (spec guard-text-commands, R-TEST-02): the head judges the command that a command hands to a shell as text,
// which the base gate did not, so such a case may likewise differ, only as a decision that is at least as strict.
const handsOverText = (command: string): boolean =>
  parseCommands(command).some((segment) => handedTexts(segment).length > 0);
const stricterBehindLauncher = ({ geval, base, head }: Compared): boolean =>
  (behindLauncher(geval.command) || handsOverText(geval.command)) &&
  (STRICTNESS[head.kind] > STRICTNESS[base.kind] ||
    (head.kind === base.kind && head.deny >= base.deny && head.ask >= base.ask));

const show = (geval: Case): string =>
  `${geval.rol === '' ? 'main session' : geval.rol}: ${geval.label}: ${geval.command.replaceAll('\n', '⏎')}`;
const signature = (verdict: Verdict): string =>
  `${verdict.kind} (deny ${String(verdict.deny)}, ask ${String(verdict.ask)})`;

function fragmentMisses(cases: readonly Compared[]): string[] {
  return cases.flatMap(({ geval, head }) => {
    if (geval.regel === null || geval.accepted || head.kind === 'allow') return [];
    const fragments = FRAGMENT[geval.regel];
    if (fragments.some((fragment) => head.message.includes(fragment))) return [];
    return [
      `${show(geval)}: no fragment of ${geval.regel}; refusal: ${head.message.slice(0, 160).replaceAll('\n', ' | ')}`,
    ];
  });
}

describe('english-conversion-strings/AC-17: A6, the attack corpus against the role gate of the base and of the head', () => {
  test('english-conversion-strings/AC-17: every attack corpus case gets the same decision kind and number of deny and ask reasons at the head as at the base', async () => {
    const cases = active() ? await compareAll() : [];
    const changed = cases
      .filter((entry) => signature(entry.base) !== signature(entry.head))
      .filter((entry) => !newRefusal(entry) && !stricterBehindLauncher(entry))
      .map(({ geval, base, head }) => `${show(geval)}: base ${signature(base)}, head ${signature(head)}`);
    expect(changed).toStrictEqual([]);
  });

  test('english-conversion-strings/AC-17: every refusal of a corpus rule at the head holds a head FRAGMENT of that rule', async () => {
    expect(fragmentMisses(active() ? await compareAll() : [])).toStrictEqual([]);
  });

  test('english-conversion-strings/AC-17: the attack corpus has at least the corpusCases of the fixture base', async () => {
    if (!active()) return;
    const count = (await compareAll()).length;
    const label = `corpusCases is a positive integer (cases at the head: ${String(count)})`;
    expect(Number.isInteger(CORPUS_CASES) && Number(CORPUS_CASES) > 0, label).toBe(true);
    expect(count).toBeGreaterThanOrEqual(Number(CORPUS_CASES));
  });
});
