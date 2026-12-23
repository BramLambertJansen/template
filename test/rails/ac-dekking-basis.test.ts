import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { docsKrimp, docsMeldingen, docsViolations } from '../../scripts/kit/check-docs.mjs';
import { roadmapVanRepo } from '../../scripts/kit/check-roadmap.mjs';

// Spec gebouwd-zonder-nummer (ADR 0104), tests before the build: the AC coverage against the merge base with
// origin/main. AC-18 (an AC loses its test), AC-19 (new `status: gebouwd`), AC-21 (new marker), AC-26 (no merge
// base), AC-29 (unreadable base) and AC-33 to AC-35 (built while still proposed). Each case is a temporary git repo
// with `origin/main` on the base commit and then the worktree as head
// (tracked, not committed). The violations are in the strict channel: `docsKrimp` (the ratchet run
// `check-docs (krimp)`), and never in `docsViolations`, because only that one goes into `.kit/baseline.json` via
// `pnpm ratchet:update`. The tests therefore run no ratchet process: they test both functions against the same repo.
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

/** Writes the files; `null` removes one. */
function schrijf(dir: string, bestanden: Record<string, string | null>) {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    if (inhoud === null) {
      rmSync(path.join(dir, pad), { force: true });
      continue;
    }
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

const SPEC = 'docs/template/specs/x.md';
const TEST = 'test/x.test.ts';
const ADR = 'docs/template/adr/0100-proces.md';
const ADR_TEKST = '# 0100 — Proces\n\nStatus: geaccepteerd\n';

const ac = (n: number, namespace = 'xn') => `- **${namespace}/AC-${String(n)}** — Given something, then something.`;
const acMerk = (n: number) => `- **xn/AC-${String(n)}** (nog niet gebouwd) — Given something, then something.`;
/** An AC item with its own `Test:` field. */
const acVeld = (n: number, veld: string, namespace = 'xn') => `${ac(n, namespace)} ${veld}`;
const testTekst = (...ids: string[]) => ids.map((id) => `test('${id}: does something', () => {});\n`).join('');

/** A spec; without `namespace` it has no namespace line and the spec name is the prefix of its ACs. */
function spec(status: string, regels: string[] = [ac(1), ac(2)], namespace: string | null = 'xn'): string {
  return [
    '---',
    `status: ${status}`,
    ...(namespace === null ? [] : [`namespace: ${namespace}`]),
    '---',
    '',
    '# X',
    '',
    '## Hergebruik en UX',
    '',
    'No new UI.',
    '',
    '## Acceptatiecriteria',
    '',
    ...regels,
    '',
  ].join('\n');
}

interface Stand {
  basis: Record<string, string>;
  head?: Record<string, string | null>;
  zonderBasis?: boolean;
}
interface Repo {
  dir: string;
  voor: { violations: string[]; krimp: string[] };
}

const sleutelsVan = (lijst: readonly { key: string }[]) => lijst.map((violation) => violation.key);

/** A repo with `basis` as origin/main (except with `zonderBasis`) and then `head` in the worktree, tracked. */
async function repo(stand: Stand): Promise<Repo> {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-dekking-basis-'));
  dirs.push(dir);
  schrijf(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    [ADR]: ADR_TEKST,
    ...stand.basis,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  if (stand.zonderBasis !== true) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const voor = { violations: sleutelsVan(await docsViolations(dir)), krimp: sleutelsVan(await docsKrimp(dir)) };
  schrijf(dir, stand.head ?? {});
  git(dir, 'add', '-A');
  return { dir, voor };
}

const krimpSleutels = async (r: Repo) => sleutelsVan(await docsKrimp(r.dir));

/** The violation is in the strict channel with this text, and not in what the baseline gets. */
async function rood(r: Repo, sleutel: string, melding?: string) {
  const krimp = await docsKrimp(r.dir);
  const gevonden = krimp.find((violation) => violation.key === sleutel);
  expect(gevonden, `${sleutel} in docsKrimp: ${JSON.stringify(sleutelsVan(krimp))}`).toBeDefined();
  if (melding !== undefined) expect(gevonden?.message).toBe(melding);
  expect(sleutelsVan(await docsViolations(r.dir)), 'never in the baseline').not.toContain(sleutel);
}

/** No key that matches `deel` in the strict channel. */
async function groen(r: Repo, deel: (sleutel: string) => boolean) {
  expect((await krimpSleutels(r)).filter(deel)).toStrictEqual([]);
}

// --- AC-18 -----------------------------------------------------------------------------------------------------------------

const verlies = (ac: string, id = 'xn') =>
  `${SPEC}: ${ac} was built on main, but no test file that counts for it names ${id}/${ac} any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`;
const isAcSleutel = (sleutel: string) => sleutel.startsWith('docs:ac:');
const GEBOUWD_BASIS = { [SPEC]: spec('goedgekeurd'), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };

/** Control for the green cases: without the exception the loss of AC-2 is red. */
async function controleVerlies() {
  const r = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: testTekst('xn/AC-1') } });
  await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
}

describe('AC-18: an AC that was built on the merge-base and no longer is, is red (strict channel)', () => {
  test('gebouwd-zonder-nummer/AC-18: the id removed from the test: docs:ac:<spec>:<AC-n> with the text from the spec', async () => {
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: testTekst('xn/AC-1') } });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
    expect((await krimpSleutels(r)).filter(isAcSleutel)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: the test file removed: every AC it covered', async () => {
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: null } });
    await rood(r, 'docs:ac:x:AC-1', verlies('AC-1'));
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: the AC line removed from a spec that stays, without the withdrawn form', async () => {
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [SPEC]: spec('goedgekeurd', [ac(1)]) } });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: also when the spec on the merge-base still had an old built line', async () => {
    const basis = { [SPEC]: spec('gebouwd # #5'), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };
    const r = await repo({ basis, head: { [TEST]: testTekst('xn/AC-1') } });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: without a namespace the spec name is the prefix in the text', async () => {
    const basis = {
      [SPEC]: spec('goedgekeurd', [ac(1, 'x'), ac(2, 'x')], null),
      [TEST]: testTekst('x/AC-1', 'x/AC-2'),
    };
    const r = await repo({ basis, head: { [TEST]: testTekst('x/AC-1') } });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2', 'x'));
  });

  test('gebouwd-zonder-nummer/AC-18: a renamed spec is compared by its old name; the key carries the new name', async () => {
    const nieuw = 'docs/template/specs/y.md';
    const r = await repo({
      basis: GEBOUWD_BASIS,
      head: { [SPEC]: null, [nieuw]: spec('goedgekeurd'), [TEST]: testTekst('xn/AC-1') },
    });
    const melding = `${nieuw}: AC-2 was built on main, but no test file that counts for it names xn/AC-2 any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`;
    await rood(r, 'docs:ac:y:AC-2', melding);
    expect(await krimpSleutels(r)).not.toContain('docs:ac:x:AC-2');
  });

  test('gebouwd-zonder-nummer/AC-18: green: the AC has the withdrawn form of AC-5 in the worktree', async () => {
    await controleVerlies();
    const vervallen = '- **xn/AC-2** — Vervallen door ADR 0100 (reason). Was: Given something, then something.';
    const r = await repo({
      basis: GEBOUWD_BASIS,
      head: { [SPEC]: spec('goedgekeurd', [ac(1), vervallen]), [TEST]: testTekst('xn/AC-1') },
    });
    await groen(r, isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the test file is renamed and still names the id', async () => {
    await controleVerlies();
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: null, 'test/y.test.ts': GEBOUWD_BASIS[TEST] } });
    await groen(r, isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is renamed and its tests still name the id', async () => {
    await controleVerlies();
    const r = await repo({
      basis: GEBOUWD_BASIS,
      head: { [SPEC]: null, 'docs/template/specs/y.md': spec('goedgekeurd') },
    });
    await groen(r, isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is removed in the worktree, with its tests', async () => {
    // Control: the same test removed for a spec that stays is red.
    const controle = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: null } });
    expect((await krimpSleutels(controle)).filter(isAcSleutel)).toHaveLength(2);
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [SPEC]: null, [TEST]: null } });
    await groen(r, isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is withdrawn in the worktree (OV-8), with or without tests', async () => {
    const controle = await repo({ basis: GEBOUWD_BASIS, head: { [TEST]: null } });
    expect((await krimpSleutels(controle)).filter(isAcSleutel)).toHaveLength(2);
    const r = await repo({ basis: GEBOUWD_BASIS, head: { [SPEC]: spec('vervallen'), [TEST]: null } });
    await groen(r, isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the AC was not built on the merge-base', async () => {
    const basis = { [SPEC]: spec('goedgekeurd'), [TEST]: testTekst('xn/AC-1') };
    const controle = await repo({ basis, head: { [TEST]: null } });
    expect((await krimpSleutels(controle)).filter(isAcSleutel)).toStrictEqual(['docs:ac:x:AC-1']);
    const r = await repo({ basis, head: { [SPEC]: spec('goedgekeurd', [ac(1)]) } });
    await groen(r, isAcSleutel);
  });

  test.each(['voorstel', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-18: green: the spec was %s on the merge-base, also with tests that disappear now',
    async (status) => {
      const basis = { [SPEC]: spec('goedgekeurd'), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };
      const controle = await repo({ basis, head: { [TEST]: null } });
      expect((await krimpSleutels(controle)).filter(isAcSleutel)).toHaveLength(2);
      const r = await repo({ basis: { ...basis, [SPEC]: spec(status) }, head: { [TEST]: null } });
      await groen(r, isAcSleutel);
    },
  );
});

describe('AC-18: only a test file from the Test: field keeps an AC built (AC-31)', () => {
  const VELDEN = [acVeld(1, `Test: \`${TEST}\``), acVeld(2, `Test: \`${TEST}\``)];
  const BASIS = { [SPEC]: spec('goedgekeurd', VELDEN), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };
  const ELDERS = 'test/elders.test.ts';

  // Lesson #1247: the real test is gone, a sample string elsewhere still holds the id.
  test('gebouwd-zonder-nummer/AC-18: lesson #1247: the id gone from its test is red, also when a sample string elsewhere holds it', async () => {
    const voorbeeld = "expect(parse('- **xn/AC-2** — Text without a path.')).toEqual([]);\n";
    const nieuw = await repo({ basis: BASIS, head: { [TEST]: testTekst('xn/AC-1'), [ELDERS]: voorbeeld } });
    await rood(nieuw, 'docs:ac:x:AC-2', verlies('AC-2'));
    const alOpMain = await repo({
      basis: { ...BASIS, [ELDERS]: voorbeeld },
      head: { [TEST]: testTekst('xn/AC-1') },
    });
    expect((await krimpSleutels(alOpMain)).filter(isAcSleutel)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: the real test deleted and its path marked (withdrawn) is red, also when a sample elsewhere holds the id', async () => {
    const voorbeeld = "expect(parse('- **xn/AC-2** — Text without a path.')).toEqual([]);\n";
    const weg = 'test/weg.test.ts';
    const metVeld = (veld: string) => spec('goedgekeurd', [acVeld(1, `Test: \`${TEST}\``), acVeld(2, veld)]);
    const r = await repo({
      basis: { [SPEC]: metVeld(`Test: \`${weg}\``), [TEST]: testTekst('xn/AC-1'), [weg]: testTekst('xn/AC-2') },
      head: { [SPEC]: metVeld(`Test: \`${weg}\` (withdrawn)`), [weg]: null, [ELDERS]: voorbeeld },
    });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
    expect((await krimpSleutels(r)).filter(isAcSleutel)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: a test moved to a file that Test: does not name is red, with Test: moved along green', async () => {
    const head = { [TEST]: testTekst('xn/AC-1'), [ELDERS]: testTekst('xn/AC-2') };
    const r = await repo({ basis: BASIS, head });
    await rood(r, 'docs:ac:x:AC-2', verlies('AC-2'));
    const mee = spec('goedgekeurd', [acVeld(1, `Test: \`${TEST}\``), acVeld(2, `Test: \`${ELDERS}\``)]);
    await groen(await repo({ basis: BASIS, head: { ...head, [SPEC]: mee } }), isAcSleutel);
  });

  test('gebouwd-zonder-nummer/AC-18: a renamed test file is green when Test: names the new path, red when it does not', async () => {
    const head = { [TEST]: null, 'test/y.test.ts': BASIS[TEST] };
    const r = await repo({ basis: BASIS, head });
    expect((await krimpSleutels(r)).filter(isAcSleutel)).toStrictEqual(['docs:ac:x:AC-1', 'docs:ac:x:AC-2']);
    const mee = spec(
      'goedgekeurd',
      [1, 2].map((n) => acVeld(n, 'Test: `test/y.test.ts`')),
    );
    await groen(await repo({ basis: BASIS, head: { ...head, [SPEC]: mee } }), isAcSleutel);
  });

  // Both sides are derived with the same code, so an AC that only another file named was not built on main either.
  test('gebouwd-zonder-nummer/AC-18: green: on main only a file outside the Test: field named the AC, and that goes away', async () => {
    const basis = { [SPEC]: spec('goedgekeurd', VELDEN), [TEST]: testTekst('xn/AC-1'), [ELDERS]: testTekst('xn/AC-2') };
    await groen(await repo({ basis, head: { [ELDERS]: null } }), isAcSleutel);
  });
});

// Shared by AC-26, AC-29 and AC-33 to AC-35. Without a gates.json with `onderhoud.repository` a fixture is an app.
const GATES = '.claude/gates.json';
const TEMPLATE_REPO = { repository: 'acme/template' };
const APP_GATES = JSON.stringify({ template: TEMPLATE_REPO });
const TEMPLATE = { [GATES]: JSON.stringify({ onderhoud: TEMPLATE_REPO, template: TEMPLATE_REPO }) };
const voorstelSleutel = (specpad: string) => `docs:${specpad}:proposed-built`;
const VOORSTEL_SLEUTEL = voorstelSleutel(SPEC);
const isVoorstelSleutel = (sleutel: string) => sleutel.endsWith(':proposed-built');
const voorstelMelding = (acs: string, specpad = SPEC) =>
  `${specpad}: this PR builds ${acs}, but the spec is still proposed; set status: approved, the owner's merge is the decision (R-WORK-08, ADR 0104)`;

// --- AC-19 -----------------------------------------------------------------------------------------------------------------

const STATUS_MELDING = (specpad: string) =>
  `${specpad}: nobody writes status: built any more; built follows from the AC coverage, the status line carries only proposed, approved or withdrawn (ADR 0104)`;
const isStatusSleutel = (sleutel: string) => sleutel.endsWith(':status-gebouwd');
const SHA = 'a'.repeat(40);

describe('AC-19: a new status: gebouwd line is red (strict channel)', () => {
  test.each([
    ['a new spec', null, 'gebouwd'],
    ['approved to built', 'goedgekeurd', 'gebouwd'],
    ['proposed to built', 'voorstel', 'gebouwd'],
    ['built to built # #5', 'gebouwd', 'gebouwd # #5'],
    ['a new validated sha', 'gebouwd # #5', `gebouwd # #5; gevalideerd: ${SHA}`],
  ])('gebouwd-zonder-nummer/AC-19: %s', async (_naam, voor, na) => {
    const basis = voor === null ? {} : { [SPEC]: spec(voor) };
    const r = await repo({ basis, head: { [SPEC]: spec(na) } });
    await rood(r, `docs:${SPEC}:status-gebouwd`, STATUS_MELDING(SPEC));
  });

  test('gebouwd-zonder-nummer/AC-19: also a new spec in docs/specs/ (an app)', async () => {
    const app = 'docs/specs/x.md';
    const r = await repo({ basis: {}, head: { [app]: spec('gebouwd') } });
    await rood(r, `docs:${app}:status-gebouwd`, STATUS_MELDING(app));
  });

  test.each([
    ['the same old line gebouwd # #<n>, unchanged', 'gebouwd # #5', 'gebouwd # #5'],
    ['the same line status: gebouwd, unchanged', 'gebouwd', 'gebouwd'],
    ['built to approved', 'gebouwd # #5', 'goedgekeurd'],
    ['built to approved without a comment', 'gebouwd', 'goedgekeurd'],
  ])('gebouwd-zonder-nummer/AC-19: green: %s', async (_naam, voor, na) => {
    // Control: the same repo with a new sha after the old line is red.
    const controle = await repo({ basis: { [SPEC]: spec(voor) }, head: { [SPEC]: spec('gebouwd # #9') } });
    await rood(controle, `docs:${SPEC}:status-gebouwd`);
    const r = await repo({ basis: { [SPEC]: spec(voor) }, head: { [SPEC]: spec(na) } });
    await groen(r, isStatusSleutel);
  });

  test('gebouwd-zonder-nummer/AC-19: an old built line that stays while the spec changes elsewhere gives no new violation', async () => {
    const basis = { [SPEC]: spec('gebouwd # #5'), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };
    const head = { [SPEC]: spec('gebouwd # #5').replace('No new UI.', 'No new UI, but one more sentence.') };
    const controle = await repo({ basis, head: { [SPEC]: spec('gebouwd # #6') } });
    await rood(controle, `docs:${SPEC}:status-gebouwd`);
    const r = await repo({ basis, head });
    expect((await krimpSleutels(r)).filter((sleutel) => !r.voor.krimp.includes(sleutel))).toStrictEqual([]);
    expect(
      sleutelsVan(await docsViolations(r.dir)).filter((sleutel) => !r.voor.violations.includes(sleutel)),
    ).toStrictEqual([]);
  });
});

// --- AC-21 -----------------------------------------------------------------------------------------------------------------

const MERK_MELDING = (ac: string) =>
  `${SPEC}: ${ac} gets "(not yet built)"; that marker is withdrawn, an AC without a test is not built anyway (ADR 0104)`;
const isMerkSleutel = (sleutel: string) => sleutel.includes(':merkteken:');

describe('AC-21: a new marker (not yet built) is red (strict channel)', () => {
  const BASIS = { [SPEC]: spec('goedgekeurd', [ac(1), ac(2)]), [TEST]: testTekst('xn/AC-1') };

  test('gebouwd-zonder-nummer/AC-21: a new AC with a marker', async () => {
    const r = await repo({ basis: BASIS, head: { [SPEC]: spec('goedgekeurd', [ac(1), ac(2), acMerk(3)]) } });
    await rood(r, `docs:${SPEC}:merkteken:AC-3`, MERK_MELDING('AC-3'));
    expect((await krimpSleutels(r)).filter(isMerkSleutel)).toStrictEqual([`docs:${SPEC}:merkteken:AC-3`]);
  });

  test('gebouwd-zonder-nummer/AC-21: the marker put on an existing AC', async () => {
    const r = await repo({ basis: BASIS, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMerk(2)]) } });
    await rood(r, `docs:${SPEC}:merkteken:AC-2`, MERK_MELDING('AC-2'));
    expect((await krimpSleutels(r)).filter(isMerkSleutel)).toStrictEqual([`docs:${SPEC}:merkteken:AC-2`]);
  });

  test('gebouwd-zonder-nummer/AC-21: a new spec with a marker', async () => {
    const r = await repo({ basis: {}, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMerk(2)]) } });
    await rood(r, `docs:${SPEC}:merkteken:AC-2`, MERK_MELDING('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-21: green: the marker was already on the merge-base (an app), unchanged or with other text', async () => {
    const basis = { [SPEC]: spec('gebouwd # #5', [ac(1), acMerk(2)]), [TEST]: testTekst('xn/AC-1') };
    // Control: a second marker is red.
    const controle = await repo({ basis, head: { [SPEC]: spec('gebouwd # #5', [acMerk(1), acMerk(2)]) } });
    await rood(controle, `docs:${SPEC}:merkteken:AC-1`);
    const gelijk = await repo({ basis, head: { [TEST]: testTekst('xn/AC-1', 'extra/AC-9') } });
    await groen(gelijk, isMerkSleutel);
    const andereTekst = acMerk(2).replace('Given something', 'Given something else');
    const gewijzigd = await repo({ basis, head: { [SPEC]: spec('gebouwd # #5', [ac(1), andereTekst]) } });
    await groen(gewijzigd, isMerkSleutel);
  });

  test('gebouwd-zonder-nummer/AC-21: green: the marker removed', async () => {
    const basis = { [SPEC]: spec('gebouwd # #5', [ac(1), acMerk(2)]), [TEST]: testTekst('xn/AC-1') };
    const controle = await repo({ basis, head: { [SPEC]: spec('gebouwd # #5', [ac(1), acMerk(2), acMerk(3)]) } });
    await rood(controle, `docs:${SPEC}:merkteken:AC-3`);
    const r = await repo({ basis, head: { [SPEC]: spec('gebouwd # #5', [ac(1), ac(2)]) } });
    await groen(r, isMerkSleutel);
  });

  test('gebouwd-zonder-nummer/AC-21: green: (not yet built) after a target path in docs/framework.md (R-DOC-10)', async () => {
    const regel = '- **R-X-01** New target `src/nieuw.ts` (nog niet gebouwd)\n';
    const controle = await repo({ basis: BASIS, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMerk(2)]) } });
    await rood(controle, `docs:${SPEC}:merkteken:AC-2`);
    const r = await repo({
      basis: { ...BASIS, 'docs/framework.md': '# Rulebook\n' },
      head: { 'docs/framework.md': `# Rulebook\n\n${regel}` },
    });
    await groen(r, isMerkSleutel);
  });
});

// --- AC-26 -----------------------------------------------------------------------------------------------------------------

describe('AC-26: without a merge-base with origin/main only the tree rules check', () => {
  const ROOD_HEAD = {
    [SPEC]: spec('gebouwd', [ac(1), acMerk(2), '', 'See `scripts/kit/weg.mjs`.']),
    [TEST]: testTekst('xn/AC-1'),
  };

  test('gebouwd-zonder-nummer/AC-26: AC-18, AC-19 and AC-21 give no violation, and check:roadmap keeps roadmap:basis', async () => {
    // Control: with a merge base the same head is red on AC-19 and AC-21.
    const metBasis = await repo({
      basis: { [SPEC]: spec('goedgekeurd', [ac(1)]), [TEST]: testTekst('xn/AC-1') },
      head: ROOD_HEAD,
    });
    await rood(metBasis, `docs:${SPEC}:status-gebouwd`);
    await rood(metBasis, `docs:${SPEC}:merkteken:AC-2`);
    const r = await repo({ basis: ROOD_HEAD, zonderBasis: true, head: { [TEST]: null } });
    await groen(r, (sleutel) => isAcSleutel(sleutel) || isStatusSleutel(sleutel) || isMerkSleutel(sleutel));
    expect(sleutelsVan(roadmapVanRepo(r.dir))).toStrictEqual(['roadmap:basis']);
  });

  // CHANGED (gate-basis/AC-5): without a base no "let op" message any more; docs:normen:geen-basis is red, locally
  // and in CI.
  test('gebouwd-zonder-nummer/AC-26: docsMeldingen holds no "note: no merge-base" message any more', async () => {
    const r = await repo({ basis: ROOD_HEAD, zonderBasis: true });
    const regels = (await docsMeldingen(r.dir)).filter((regel) => regel.includes('no merge-base'));
    expect(regels).toStrictEqual([]);
  });

  // CHANGED (gate-basis/AC-5): red locally and in CI, with `<wat>: no base: …` from gate-basis (Reuse and UX); AC text holds.
  test.each(['false', 'true'])(
    'gebouwd-zonder-nummer/AC-26: docs:normen:geen-basis is red with GITHUB_ACTIONS=%s and starts with <wat>: no base:',
    async (ci) => {
      vi.stubEnv('GITHUB_ACTIONS', ci);
      const r = await repo({ basis: ROOD_HEAD, zonderBasis: true });
      const meldingen = (await docsKrimp(r.dir)).filter((violation) => violation.key === 'docs:normen:geen-basis');
      expect(
        meldingen.map(({ key }) => key),
        'docs:normen:geen-basis',
      ).toStrictEqual(['docs:normen:geen-basis']);
      expect(
        meldingen[0]?.message.startsWith(
          'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main: no base: ',
        ),
      ).toBe(true);
      expect(meldingen[0]?.message).toContain('git fetch origin main');
    },
  );

  test('gebouwd-zonder-nummer/AC-26: AC-33 gives no violation without a merge-base', async () => {
    const gebouwdVoorstel = { [SPEC]: spec('voorstel'), [TEST]: testTekst('xn/AC-1') };
    // Control: with a merge base the same head is red.
    const metBasis = await repo({ basis: TEMPLATE, head: gebouwdVoorstel });
    await rood(metBasis, VOORSTEL_SLEUTEL);
    const r = await repo({ basis: TEMPLATE, zonderBasis: true, head: gebouwdVoorstel });
    await groen(r, isVoorstelSleutel);
  });

  test('gebouwd-zonder-nummer/AC-26: AC-16, AC-22 and AC-23 give the same result as with a merge-base (dead path and :vorm on the tree)', async () => {
    const vorm = spec('goedgekeurd', [ac(1), ac(2), '', 'See `scripts/kit/weg.mjs`.']).replace(
      '## Hergebruik en UX',
      '## Kopieer de vorm van\n\n- `scripts/kit/ontbreekt.mjs`\n\n## Hergebruik en UX',
    );
    const bestanden = { [SPEC]: vorm, [TEST]: testTekst('xn/AC-1') };
    const zonder = await repo({ basis: bestanden, zonderBasis: true });
    const met = await repo({ basis: bestanden });
    const sleutels = async (r: Repo) =>
      sleutelsVan(await docsViolations(r.dir)).filter(
        (sleutel) => sleutel.includes(':dood-pad:') || sleutel.endsWith(':vorm'),
      );
    expect(await sleutels(zonder)).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`, `docs:${SPEC}:vorm`]);
    expect(await sleutels(met)).toStrictEqual(await sleutels(zonder));
  });
});

// --- AC-29 -----------------------------------------------------------------------------------------------------------------

const ONLEESBAAR_SLEUTEL = 'docs:ac:basis-onleesbaar';
const onleesbaarMelding = (sha: string) =>
  `ac-dekking: the tree at the merge-base ${sha} cannot be read (git ls-tree or git cat-file fails); the AC coverage against main checks nothing, fetch origin/main again (ADR 0104)`;

function gitUit(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

/** Removes the loose object behind `rev` (e.g. `HEAD:test/x.test.ts` or `HEAD:test`); the base commit stays. */
function verwijderObject(dir: string, rev: string) {
  const id = gitUit(dir, 'rev-parse', rev);
  rmSync(path.join(dir, '.git', 'objects', id.slice(0, 2), id.slice(2)), { force: true });
}

const isBasisSleutel = (sleutel: string) => isAcSleutel(sleutel) || isStatusSleutel(sleutel) || isMerkSleutel(sleutel);

describe('AC-29: a merge-base with an unreadable tree is red, no silent green with an empty base (strict channel)', () => {
  // Base and head both have an old gebouwd line and a marker: an empty base would give status-gebouwd and marker
  // violations and (for a test file without a base) AC loss.
  const BASIS = {
    [SPEC]: spec('gebouwd # #5', [ac(1), acMerk(2)]),
    [TEST]: testTekst('xn/AC-1'),
  };

  // CHANGED (gate-basis/AC-3): with a clean worktree on origin/main the base is now HEAD^1 (here: no parent, nothing to
  // compare); a tracked change keeps HEAD, with the unreadable tree, as the base. AC text holds.
  // CHANGED (gate-basis/AC-10): with merge-base = HEAD a git error in `git diff HEAD` is now `geen-basis`, so the fixture
  // puts the unreadable object only in the merge-base: the head is its own commit and touches `test/`, so HEAD's `test`
  // tree is a different object. The object is resolved from origin/main, not from HEAD.
  async function onleesbaar(pad: string, basis: Record<string, string> = BASIS) {
    const r = await repo({
      basis,
      head: { 'docs/notitie.md': '# Note\n', 'test/notitie.md': '# Note\n' },
    });
    git(r.dir, 'commit', '-qm', 'head');
    // Control: before the object is removed the state is green.
    await groen(r, isBasisSleutel);
    const sha = gitUit(r.dir, 'rev-parse', 'refs/remotes/origin/main');
    expect(gitUit(r.dir, 'merge-base', 'HEAD', 'refs/remotes/origin/main')).toBe(sha);
    expect(gitUit(r.dir, 'rev-parse', 'HEAD^{commit}')).not.toBe(sha);
    verwijderObject(r.dir, `${sha}:${pad}`);
    return { r, sha };
  }

  test('gebouwd-zonder-nummer/AC-29: a missing blob (git cat-file fails): exactly one docs:ac:basis-onleesbaar with the text from the spec', async () => {
    const { r, sha } = await onleesbaar(TEST);
    await rood(r, ONLEESBAAR_SLEUTEL, onleesbaarMelding(sha));
    expect((await krimpSleutels(r)).filter(isBasisSleutel)).toStrictEqual([ONLEESBAAR_SLEUTEL]);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing tree object (git ls-tree fails): exactly one docs:ac:basis-onleesbaar with the text from the spec', async () => {
    const { r, sha } = await onleesbaar('test');
    await rood(r, ONLEESBAAR_SLEUTEL, onleesbaarMelding(sha));
    expect((await krimpSleutels(r)).filter(isBasisSleutel)).toStrictEqual([ONLEESBAAR_SLEUTEL]);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing blob gives no AC loss, status-gebouwd or marker from an empty base', async () => {
    const { r } = await onleesbaar(SPEC);
    const sleutels = await krimpSleutels(r);
    expect(sleutels.filter((s) => isAcSleutel(s) && s !== ONLEESBAAR_SLEUTEL)).toStrictEqual([]);
    expect(sleutels.filter(isStatusSleutel)).toStrictEqual([]);
    expect(sleutels.filter(isMerkSleutel)).toStrictEqual([]);
    expect(sleutels.filter((s) => s === ONLEESBAAR_SLEUTEL)).toHaveLength(1);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing blob gives no proposed-built from an empty base', async () => {
    const gebouwdVoorstel = { [SPEC]: spec('voorstel'), [TEST]: testTekst('xn/AC-1') };
    // Control: against a readable base without the spec and its test the same files are red.
    await rood(await repo({ basis: TEMPLATE, head: gebouwdVoorstel }), VOORSTEL_SLEUTEL);
    for (const pad of [SPEC, TEST]) {
      const { r } = await onleesbaar(pad, { ...TEMPLATE, ...gebouwdVoorstel });
      const sleutels = await krimpSleutels(r);
      expect(sleutels.filter(isVoorstelSleutel), pad).toStrictEqual([]);
      expect(sleutels.filter(isBasisSleutel), pad).toStrictEqual([ONLEESBAAR_SLEUTEL]);
    }
  });

  test('gebouwd-zonder-nummer/AC-29: green: a readable base without test files, specs or ADRs does not give docs:ac:basis-onleesbaar', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ac-dekking-basis-'));
    dirs.push(dir);
    schrijf(dir, { 'package.json': JSON.stringify({ scripts: {} }), 'README.md': '# Empty\n' });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const r: Repo = { dir, voor: { violations: [], krimp: [] } };
    expect(await krimpSleutels(r)).not.toContain(ONLEESBAAR_SLEUTEL);
    expect(sleutelsVan(await docsViolations(dir))).not.toContain(ONLEESBAAR_SLEUTEL);
  });

  test('gebouwd-zonder-nummer/AC-29: green: a readable base with tests, specs and ADRs does not give docs:ac:basis-onleesbaar', async () => {
    const r = await repo({ basis: BASIS });
    expect(await krimpSleutels(r)).not.toContain(ONLEESBAAR_SLEUTEL);
  });

  // Assumed contract: boomOpBasis does not throw, but sets `onleesbaar: true` on the returned tree (otherwise false).
  test('gebouwd-zonder-nummer/AC-29: boomOpBasis reports an unreadable tree with onleesbaar: true, a readable one with false', async () => {
    const { boomOpBasis } = await import('../../scripts/kit/ac-dekking.mjs');
    const leesbaar = await repo({ basis: BASIS });
    const sha = gitUit(leesbaar.dir, 'rev-parse', 'refs/remotes/origin/main');
    expect(boomOpBasis(leesbaar.dir, sha)).toMatchObject({ onleesbaar: false });
    const { r, sha: kapot } = await onleesbaar(TEST);
    expect(boomOpBasis(r.dir, kapot)).toMatchObject({ onleesbaar: true });
  });
});

// --- AC-33 to AC-35 ----------------------------------------------------------------------------------------------------------

const voorstelSleutels = async (r: Repo) => (await krimpSleutels(r)).filter(isVoorstelSleutel);
const NIEUW_VELD = `Toets: \`${TEST}\` (nieuw)`;

describe('AC-33: a spec that this PR builds may not stay proposed (strict channel)', () => {
  // Lesson #1138: a new spec with `status: voorstel` and `(nieuw)` paths, and its tests, in one branch.
  test("gebouwd-zonder-nummer/AC-33: lesson #1138: a new proposed spec with its tests is red once, with the spec's text", async () => {
    const head = {
      [SPEC]: spec('voorstel', [acVeld(1, NIEUW_VELD), acVeld(2, NIEUW_VELD)]),
      [TEST]: testTekst('xn/AC-1', 'xn/AC-2'),
    };
    const r = await repo({ basis: TEMPLATE, head });
    await rood(r, VOORSTEL_SLEUTEL, voorstelMelding('AC-1, AC-2'));
    expect(await voorstelSleutels(r)).toStrictEqual([VOORSTEL_SLEUTEL]);
  });

  test.each(['voorstel', 'proposed'])(
    'gebouwd-zonder-nummer/AC-33: a spec that was already %s on main and gets its first test is red',
    async (status) => {
      const r = await repo({ basis: { ...TEMPLATE, [SPEC]: spec(status) }, head: { [TEST]: testTekst('xn/AC-2') } });
      await rood(r, VOORSTEL_SLEUTEL, voorstelMelding('AC-2'));
    },
  );

  test('gebouwd-zonder-nummer/AC-33: the text names only the ACs that this PR builds, in natural order', async () => {
    const regels = [ac(10), ac(1), '- **xn/AC-5b** — Given something.', ac(5), ac(2), ac(7)];
    const r = await repo({
      basis: { ...TEMPLATE, [SPEC]: spec('voorstel', regels), [TEST]: testTekst('xn/AC-1') },
      head: { [TEST]: testTekst('xn/AC-10', 'xn/AC-5b', 'xn/AC-5', 'xn/AC-2', 'xn/AC-1') },
    });
    await rood(r, VOORSTEL_SLEUTEL, voorstelMelding('AC-2, AC-5, AC-5b, AC-10'));
    expect(await voorstelSleutels(r)).toStrictEqual([VOORSTEL_SLEUTEL]);
  });

  test('gebouwd-zonder-nummer/AC-33: a renamed proposed spec is compared under its old name; the key carries the new one', async () => {
    const nieuw = 'docs/template/specs/y.md';
    const r = await repo({
      basis: { ...TEMPLATE, [SPEC]: spec('voorstel'), [TEST]: testTekst('xn/AC-1') },
      head: { [SPEC]: null, [nieuw]: spec('voorstel'), [TEST]: testTekst('xn/AC-1', 'xn/AC-2') },
    });
    await rood(r, voorstelSleutel(nieuw), voorstelMelding('AC-2', nieuw));
    expect(await voorstelSleutels(r)).toStrictEqual([voorstelSleutel(nieuw)]);
  });

  test('gebouwd-zonder-nummer/AC-33: a spec that was withdrawn on main and returns as proposed with a new test is red', async () => {
    const r = await repo({
      basis: { ...TEMPLATE, [SPEC]: spec('vervallen') },
      head: { [SPEC]: spec('voorstel'), [TEST]: testTekst('xn/AC-1') },
    });
    await rood(r, VOORSTEL_SLEUTEL, voorstelMelding('AC-1'));
  });
});

describe('AC-34: no violation of AC-33', () => {
  const NIEUW = { [SPEC]: spec('voorstel'), [TEST]: testTekst('xn/AC-1') };

  /** Control for the green cases: a proposed spec that arrives with its test is red. */
  async function controleVoorstel() {
    await rood(await repo({ basis: TEMPLATE, head: NIEUW }), VOORSTEL_SLEUTEL, voorstelMelding('AC-1'));
  }

  test.each(['goedgekeurd', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-34: green: the spec is %s in the worktree',
    async (status) => {
      await controleVoorstel();
      const head = { ...NIEUW, [SPEC]: spec(status) };
      await groen(await repo({ basis: TEMPLATE, head }), isVoorstelSleutel);
      const basis = { ...TEMPLATE, [SPEC]: spec('voorstel') };
      await groen(await repo({ basis, head }), isVoorstelSleutel);
    },
  );

  test('gebouwd-zonder-nummer/AC-34: green: a proposed spec of which no AC is built, also next to other tests', async () => {
    await controleVoorstel();
    const r = await repo({ basis: TEMPLATE, head: { ...NIEUW, [TEST]: testTekst('extra/AC-1') } });
    await groen(r, isVoorstelSleutel);
  });

  test('gebouwd-zonder-nummer/AC-34: green: every built AC was already built on main, also when the spec text or its name changes', async () => {
    await controleVoorstel();
    const tekst = spec('voorstel', [`${ac(1)} And more.`, ac(2), ac(3)]);
    const basis = { ...TEMPLATE, ...NIEUW };
    await groen(await repo({ basis, head: { [SPEC]: tekst } }), isVoorstelSleutel);
    const hernoemd = { [SPEC]: null, 'docs/template/specs/y.md': spec('voorstel') };
    await groen(await repo({ basis, head: hernoemd }), isVoorstelSleutel);
  });

  test.each(['goedgekeurd', 'gebouwd # #5'])(
    'gebouwd-zonder-nummer/AC-34: green: from %s to proposed, also with a new test and under a new name',
    async (status) => {
      await controleVoorstel();
      const basis = { ...TEMPLATE, [SPEC]: spec(status), [TEST]: testTekst('xn/AC-1') };
      const tests = { [TEST]: testTekst('xn/AC-1', 'xn/AC-2') };
      await groen(await repo({ basis, head: { ...tests, [SPEC]: spec('voorstel') } }), isVoorstelSleutel);
      const hernoemd = { ...tests, [SPEC]: null, 'docs/template/specs/y.md': spec('voorstel') };
      await groen(await repo({ basis, head: hernoemd }), isVoorstelSleutel);
    },
  );

  test('gebouwd-zonder-nummer/AC-34: green: only a test file outside the Test: fields names the id; the file of the field makes it red', async () => {
    const voorstel = spec('voorstel', [acVeld(1, NIEUW_VELD)]);
    const buiten = { [SPEC]: voorstel, 'test/elders.test.ts': testTekst('xn/AC-1') };
    await groen(await repo({ basis: TEMPLATE, head: buiten }), isVoorstelSleutel);
    const binnen = await repo({ basis: TEMPLATE, head: { ...buiten, [TEST]: testTekst('xn/AC-1') } });
    await rood(binnen, VOORSTEL_SLEUTEL, voorstelMelding('AC-1'));
  });
});

describe('AC-35: in an app a proposed template spec may arrive with its tests', () => {
  const APP_SPEC = 'docs/specs/y.md';
  const HEAD = {
    [SPEC]: spec('voorstel'),
    [APP_SPEC]: spec('voorstel', [ac(1, 'yn')], 'yn'),
    [TEST]: testTekst('xn/AC-1', 'yn/AC-1'),
  };

  test.each([
    ['without a gates.json', {}],
    ['with a gates.json without onderhoud.repository', { [GATES]: APP_GATES }],
  ])('gebouwd-zonder-nummer/AC-35: an app %s: only the spec in docs/specs/ is red', async (_naam, basis) => {
    const r = await repo({ basis, head: HEAD });
    await rood(r, voorstelSleutel(APP_SPEC), voorstelMelding('AC-1', APP_SPEC));
    expect(await voorstelSleutels(r)).toStrictEqual([voorstelSleutel(APP_SPEC)]);
  });

  test('gebouwd-zonder-nummer/AC-35: the template (onderhoud.repository): both specs are red', async () => {
    const r = await repo({ basis: TEMPLATE, head: HEAD });
    await rood(r, VOORSTEL_SLEUTEL, voorstelMelding('AC-1'));
    await rood(r, voorstelSleutel(APP_SPEC), voorstelMelding('AC-1', APP_SPEC));
    expect(await voorstelSleutels(r)).toHaveLength(2);
  });
});
