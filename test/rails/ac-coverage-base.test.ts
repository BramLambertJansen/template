import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { docsShrink, docsMessages, docsViolations } from '../../scripts/kit/check-docs.mjs';

// Spec gebouwd-zonder-nummer (ADR 0104), tests before the build: the AC coverage against the merge base with
// origin/main. AC-18 (an AC loses its test), AC-19 (new `status: gebouwd`), AC-21 (new marker), AC-26 (no merge
// base), AC-29 (unreadable base) and AC-33 to AC-35 (built while still proposed). Each case is a temporary git repo
// with `origin/main` on the base commit and then the worktree as head
// (tracked, not committed). The violations are in the strict channel: `docsShrink` (the ratchet run
// `check-docs (shrink)`), and never in `docsViolations`, because only that one goes into `.kit/baseline.json` via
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
function write(dir: string, files: Record<string, string | null>) {
  for (const [filePath, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(path.join(dir, filePath), { force: true });
      continue;
    }
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

const SPEC = 'docs/template/specs/x.md';
const TEST = 'test/x.test.ts';
const ADR = 'docs/template/adr/0100-proces.md';
const ADR_TEXT = '# 0100 — Proces\n\nStatus: geaccepteerd\n';

const ac = (n: number, namespace = 'xn') => `- **${namespace}/AC-${String(n)}** — Given something, then something.`;
const acMark = (n: number) => `- **xn/AC-${String(n)}** (nog niet gebouwd) — Given something, then something.`;
/** An AC item with its own `Test:` field. */
const acField = (n: number, field: string, namespace = 'xn') => `${ac(n, namespace)} ${field}`;
const testText = (...ids: string[]) => ids.map((id) => `test('${id}: does something', () => {});\n`).join('');

/** A spec; without `namespace` it has no namespace line and the spec name is the prefix of its ACs. */
function spec(status: string, lines: string[] = [ac(1), ac(2)], namespace: string | null = 'xn'): string {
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
    ...lines,
    '',
  ].join('\n');
}

interface Stand {
  base: Record<string, string>;
  head?: Record<string, string | null>;
  withoutBase?: boolean;
}
interface Repo {
  dir: string;
  before: { violations: string[]; shrink: string[] };
}

const keysOf = (list: readonly { key: string }[]) => list.map((violation) => violation.key);

/** A repo with `base` as origin/main (except with `withoutBase`) and then `head` in the worktree, tracked. */
async function repo(stand: Stand): Promise<Repo> {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-dekking-basis-'));
  dirs.push(dir);
  write(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    [ADR]: ADR_TEXT,
    ...stand.base,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  if (stand.withoutBase !== true) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const before = { violations: keysOf(await docsViolations(dir)), shrink: keysOf(await docsShrink(dir)) };
  write(dir, stand.head ?? {});
  git(dir, 'add', '-A');
  return { dir, before };
}

const shrinkKeys = async (r: Repo) => keysOf(await docsShrink(r.dir));

/** The violation is in the strict channel with this text, and not in what the baseline gets. */
async function red(r: Repo, key: string, message?: string) {
  const shrink = await docsShrink(r.dir);
  const found = shrink.find((violation) => violation.key === key);
  expect(found, `${key} in docsShrink: ${JSON.stringify(keysOf(shrink))}`).toBeDefined();
  if (message !== undefined) expect(found?.message).toBe(message);
  expect(keysOf(await docsViolations(r.dir)), 'never in the baseline').not.toContain(key);
}

/** No key that matches `part` in the strict channel. */
async function green(r: Repo, part: (key: string) => boolean) {
  expect((await shrinkKeys(r)).filter(part)).toStrictEqual([]);
}

// --- AC-18 -----------------------------------------------------------------------------------------------------------------

const loss = (ac: string, id = 'xn') =>
  `${SPEC}: ${ac} was built on main, but no test file that counts for it names ${id}/${ac} any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`;
const isAcKey = (key: string) => key.startsWith('docs:ac:');
const BUILT_BASE = { [SPEC]: spec('goedgekeurd'), [TEST]: testText('xn/AC-1', 'xn/AC-2') };

/** Control for the green cases: without the exception the loss of AC-2 is red. */
async function checkLoss() {
  const r = await repo({ base: BUILT_BASE, head: { [TEST]: testText('xn/AC-1') } });
  await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
}

describe('AC-18: an AC that was built on the merge-base and no longer is, is red (strict channel)', () => {
  test('gebouwd-zonder-nummer/AC-18: the id removed from the test: docs:ac:<spec>:<AC-n> with the text from the spec', async () => {
    const r = await repo({ base: BUILT_BASE, head: { [TEST]: testText('xn/AC-1') } });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
    expect((await shrinkKeys(r)).filter(isAcKey)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: the test file removed: every AC it covered', async () => {
    const r = await repo({ base: BUILT_BASE, head: { [TEST]: null } });
    await red(r, 'docs:ac:x:AC-1', loss('AC-1'));
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: the AC line removed from a spec that stays, without the withdrawn form', async () => {
    const r = await repo({ base: BUILT_BASE, head: { [SPEC]: spec('goedgekeurd', [ac(1)]) } });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: also when the spec on the merge-base still had an old built line', async () => {
    const base = { [SPEC]: spec('gebouwd # #5'), [TEST]: testText('xn/AC-1', 'xn/AC-2') };
    const r = await repo({ base, head: { [TEST]: testText('xn/AC-1') } });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-18: without a namespace the spec name is the prefix in the text', async () => {
    const base = {
      [SPEC]: spec('goedgekeurd', [ac(1, 'x'), ac(2, 'x')], null),
      [TEST]: testText('x/AC-1', 'x/AC-2'),
    };
    const r = await repo({ base, head: { [TEST]: testText('x/AC-1') } });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2', 'x'));
  });

  test('gebouwd-zonder-nummer/AC-18: a renamed spec is compared by its old name; the key carries the new name', async () => {
    const fresh = 'docs/template/specs/y.md';
    const r = await repo({
      base: BUILT_BASE,
      head: { [SPEC]: null, [fresh]: spec('goedgekeurd'), [TEST]: testText('xn/AC-1') },
    });
    const message = `${fresh}: AC-2 was built on main, but no test file that counts for it names xn/AC-2 any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`;
    await red(r, 'docs:ac:y:AC-2', message);
    expect(await shrinkKeys(r)).not.toContain('docs:ac:x:AC-2');
  });

  test('gebouwd-zonder-nummer/AC-18: green: the AC has the withdrawn form of AC-5 in the worktree', async () => {
    await checkLoss();
    const lapsed = '- **xn/AC-2** — Vervallen door ADR 0100 (reason). Was: Given something, then something.';
    const r = await repo({
      base: BUILT_BASE,
      head: { [SPEC]: spec('goedgekeurd', [ac(1), lapsed]), [TEST]: testText('xn/AC-1') },
    });
    await green(r, isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the test file is renamed and still names the id', async () => {
    await checkLoss();
    const r = await repo({ base: BUILT_BASE, head: { [TEST]: null, 'test/y.test.ts': BUILT_BASE[TEST] } });
    await green(r, isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is renamed and its tests still name the id', async () => {
    await checkLoss();
    const r = await repo({
      base: BUILT_BASE,
      head: { [SPEC]: null, 'docs/template/specs/y.md': spec('goedgekeurd') },
    });
    await green(r, isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is removed in the worktree, with its tests', async () => {
    // Control: the same test removed for a spec that stays is red.
    const check = await repo({ base: BUILT_BASE, head: { [TEST]: null } });
    expect((await shrinkKeys(check)).filter(isAcKey)).toHaveLength(2);
    const r = await repo({ base: BUILT_BASE, head: { [SPEC]: null, [TEST]: null } });
    await green(r, isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the spec is withdrawn in the worktree (OV-8), with or without tests', async () => {
    const check = await repo({ base: BUILT_BASE, head: { [TEST]: null } });
    expect((await shrinkKeys(check)).filter(isAcKey)).toHaveLength(2);
    const r = await repo({ base: BUILT_BASE, head: { [SPEC]: spec('vervallen'), [TEST]: null } });
    await green(r, isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: green: the AC was not built on the merge-base', async () => {
    const base = { [SPEC]: spec('goedgekeurd'), [TEST]: testText('xn/AC-1') };
    const check = await repo({ base, head: { [TEST]: null } });
    expect((await shrinkKeys(check)).filter(isAcKey)).toStrictEqual(['docs:ac:x:AC-1']);
    const r = await repo({ base, head: { [SPEC]: spec('goedgekeurd', [ac(1)]) } });
    await green(r, isAcKey);
  });

  test.each(['voorstel', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-18: green: the spec was %s on the merge-base, also with tests that disappear now',
    async (status) => {
      const base = { [SPEC]: spec('goedgekeurd'), [TEST]: testText('xn/AC-1', 'xn/AC-2') };
      const check = await repo({ base, head: { [TEST]: null } });
      expect((await shrinkKeys(check)).filter(isAcKey)).toHaveLength(2);
      const r = await repo({ base: { ...base, [SPEC]: spec(status) }, head: { [TEST]: null } });
      await green(r, isAcKey);
    },
  );
});

describe('AC-18: only a test file from the Test: field keeps an AC built (AC-31)', () => {
  const FIELDS = [acField(1, `Test: \`${TEST}\``), acField(2, `Test: \`${TEST}\``)];
  const BASE = { [SPEC]: spec('goedgekeurd', FIELDS), [TEST]: testText('xn/AC-1', 'xn/AC-2') };
  const ELSEWHERE = 'test/elders.test.ts';

  // Lesson #1247: the real test is gone, a sample string elsewhere still holds the id.
  test('gebouwd-zonder-nummer/AC-18: lesson #1247: the id gone from its test is red, also when a sample string elsewhere holds it', async () => {
    const example = "expect(parse('- **xn/AC-2** — Text without a path.')).toEqual([]);\n";
    const fresh = await repo({ base: BASE, head: { [TEST]: testText('xn/AC-1'), [ELSEWHERE]: example } });
    await red(fresh, 'docs:ac:x:AC-2', loss('AC-2'));
    const alreadyOnMain = await repo({
      base: { ...BASE, [ELSEWHERE]: example },
      head: { [TEST]: testText('xn/AC-1') },
    });
    expect((await shrinkKeys(alreadyOnMain)).filter(isAcKey)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: the real test deleted and its path marked (withdrawn) is red, also when a sample elsewhere holds the id', async () => {
    const example = "expect(parse('- **xn/AC-2** — Text without a path.')).toEqual([]);\n";
    const gone = 'test/weg.test.ts';
    const withField = (field: string) => spec('goedgekeurd', [acField(1, `Test: \`${TEST}\``), acField(2, field)]);
    const r = await repo({
      base: { [SPEC]: withField(`Test: \`${gone}\``), [TEST]: testText('xn/AC-1'), [gone]: testText('xn/AC-2') },
      head: { [SPEC]: withField(`Test: \`${gone}\` (withdrawn)`), [gone]: null, [ELSEWHERE]: example },
    });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
    expect((await shrinkKeys(r)).filter(isAcKey)).toStrictEqual(['docs:ac:x:AC-2']);
  });

  test('gebouwd-zonder-nummer/AC-18: a test moved to a file that Test: does not name is red, with Test: moved along green', async () => {
    const head = { [TEST]: testText('xn/AC-1'), [ELSEWHERE]: testText('xn/AC-2') };
    const r = await repo({ base: BASE, head });
    await red(r, 'docs:ac:x:AC-2', loss('AC-2'));
    const along = spec('goedgekeurd', [acField(1, `Test: \`${TEST}\``), acField(2, `Test: \`${ELSEWHERE}\``)]);
    await green(await repo({ base: BASE, head: { ...head, [SPEC]: along } }), isAcKey);
  });

  test('gebouwd-zonder-nummer/AC-18: a renamed test file is green when Test: names the new path, red when it does not', async () => {
    const head = { [TEST]: null, 'test/y.test.ts': BASE[TEST] };
    const r = await repo({ base: BASE, head });
    expect((await shrinkKeys(r)).filter(isAcKey)).toStrictEqual(['docs:ac:x:AC-1', 'docs:ac:x:AC-2']);
    const along = spec(
      'goedgekeurd',
      [1, 2].map((n) => acField(n, 'Test: `test/y.test.ts`')),
    );
    await green(await repo({ base: BASE, head: { ...head, [SPEC]: along } }), isAcKey);
  });

  // Both sides are derived with the same code, so an AC that only another file named was not built on main either.
  test('gebouwd-zonder-nummer/AC-18: green: on main only a file outside the Test: field named the AC, and that goes away', async () => {
    const base = { [SPEC]: spec('goedgekeurd', FIELDS), [TEST]: testText('xn/AC-1'), [ELSEWHERE]: testText('xn/AC-2') };
    await green(await repo({ base, head: { [ELSEWHERE]: null } }), isAcKey);
  });
});

// Shared by AC-26, AC-29 and AC-33 to AC-35. Without a gates.json with `maintenance.repository` a fixture is an app.
const GATES = '.claude/gates.json';
const TEMPLATE_REPO = { repository: 'acme/template' };
const APP_GATES = JSON.stringify({ template: TEMPLATE_REPO });
const TEMPLATE = { [GATES]: JSON.stringify({ maintenance: TEMPLATE_REPO, template: TEMPLATE_REPO }) };
const proposalKey = (specPath: string) => `docs:${specPath}:proposed-built`;
const PROPOSAL_KEY = proposalKey(SPEC);
const isProposalKey = (key: string) => key.endsWith(':proposed-built');
const proposalMessage = (acs: string, specPath = SPEC) =>
  `${specPath}: this PR builds ${acs}, but the spec is still proposed; set status: approved, the owner's merge is the decision (R-WORK-08, ADR 0104)`;

// --- AC-19 -----------------------------------------------------------------------------------------------------------------

const STATUS_MESSAGE = (specPath: string) =>
  `${specPath}: nobody writes status: built any more; built follows from the AC coverage, the status line carries only proposed, approved or withdrawn (ADR 0104)`;
const isStatusKey = (key: string) => key.endsWith(':status-gebouwd');
const SHA = 'a'.repeat(40);

describe('AC-19: a new status: gebouwd line is red (strict channel)', () => {
  test.each([
    ['a new spec', null, 'gebouwd'],
    ['approved to built', 'goedgekeurd', 'gebouwd'],
    ['proposed to built', 'voorstel', 'gebouwd'],
    ['built to built # #5', 'gebouwd', 'gebouwd # #5'],
    ['a new validated sha', 'gebouwd # #5', `gebouwd # #5; gevalideerd: ${SHA}`],
  ])('gebouwd-zonder-nummer/AC-19: %s', async (_name, before, after) => {
    const base = before === null ? {} : { [SPEC]: spec(before) };
    const r = await repo({ base, head: { [SPEC]: spec(after) } });
    await red(r, `docs:${SPEC}:status-gebouwd`, STATUS_MESSAGE(SPEC));
  });

  test('gebouwd-zonder-nummer/AC-19: also a new spec in docs/specs/ (an app)', async () => {
    const app = 'docs/specs/x.md';
    const r = await repo({ base: {}, head: { [app]: spec('gebouwd') } });
    await red(r, `docs:${app}:status-gebouwd`, STATUS_MESSAGE(app));
  });

  test.each([
    ['the same old line gebouwd # #<n>, unchanged', 'gebouwd # #5', 'gebouwd # #5'],
    ['the same line status: gebouwd, unchanged', 'gebouwd', 'gebouwd'],
    ['built to approved', 'gebouwd # #5', 'goedgekeurd'],
    ['built to approved without a comment', 'gebouwd', 'goedgekeurd'],
  ])('gebouwd-zonder-nummer/AC-19: green: %s', async (_name, before, after) => {
    // Control: the same repo with a new sha after the old line is red.
    const check = await repo({ base: { [SPEC]: spec(before) }, head: { [SPEC]: spec('gebouwd # #9') } });
    await red(check, `docs:${SPEC}:status-gebouwd`);
    const r = await repo({ base: { [SPEC]: spec(before) }, head: { [SPEC]: spec(after) } });
    await green(r, isStatusKey);
  });

  test('gebouwd-zonder-nummer/AC-19: an old built line that stays while the spec changes elsewhere gives no new violation', async () => {
    const base = { [SPEC]: spec('gebouwd # #5'), [TEST]: testText('xn/AC-1', 'xn/AC-2') };
    const head = { [SPEC]: spec('gebouwd # #5').replace('No new UI.', 'No new UI, but one more sentence.') };
    const check = await repo({ base, head: { [SPEC]: spec('gebouwd # #6') } });
    await red(check, `docs:${SPEC}:status-gebouwd`);
    const r = await repo({ base, head });
    expect((await shrinkKeys(r)).filter((key) => !r.before.shrink.includes(key))).toStrictEqual([]);
    expect(keysOf(await docsViolations(r.dir)).filter((key) => !r.before.violations.includes(key))).toStrictEqual([]);
  });
});

// --- AC-21 -----------------------------------------------------------------------------------------------------------------

const MARK_MESSAGE = (ac: string) =>
  `${SPEC}: ${ac} gets "(not yet built)"; that marker is withdrawn, an AC without a test is not built anyway (ADR 0104)`;
const isMarkKey = (key: string) => key.includes(':merkteken:');

describe('AC-21: a new marker (not yet built) is red (strict channel)', () => {
  const BASE = { [SPEC]: spec('goedgekeurd', [ac(1), ac(2)]), [TEST]: testText('xn/AC-1') };

  test('gebouwd-zonder-nummer/AC-21: a new AC with a marker', async () => {
    const r = await repo({ base: BASE, head: { [SPEC]: spec('goedgekeurd', [ac(1), ac(2), acMark(3)]) } });
    await red(r, `docs:${SPEC}:merkteken:AC-3`, MARK_MESSAGE('AC-3'));
    expect((await shrinkKeys(r)).filter(isMarkKey)).toStrictEqual([`docs:${SPEC}:merkteken:AC-3`]);
  });

  test('gebouwd-zonder-nummer/AC-21: the marker put on an existing AC', async () => {
    const r = await repo({ base: BASE, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMark(2)]) } });
    await red(r, `docs:${SPEC}:merkteken:AC-2`, MARK_MESSAGE('AC-2'));
    expect((await shrinkKeys(r)).filter(isMarkKey)).toStrictEqual([`docs:${SPEC}:merkteken:AC-2`]);
  });

  test('gebouwd-zonder-nummer/AC-21: a new spec with a marker', async () => {
    const r = await repo({ base: {}, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMark(2)]) } });
    await red(r, `docs:${SPEC}:merkteken:AC-2`, MARK_MESSAGE('AC-2'));
  });

  test('gebouwd-zonder-nummer/AC-21: green: the marker was already on the merge-base (an app), unchanged or with other text', async () => {
    const base = { [SPEC]: spec('gebouwd # #5', [ac(1), acMark(2)]), [TEST]: testText('xn/AC-1') };
    // Control: a second marker is red.
    const check = await repo({ base, head: { [SPEC]: spec('gebouwd # #5', [acMark(1), acMark(2)]) } });
    await red(check, `docs:${SPEC}:merkteken:AC-1`);
    const equal = await repo({ base, head: { [TEST]: testText('xn/AC-1', 'extra/AC-9') } });
    await green(equal, isMarkKey);
    const otherText = acMark(2).replace('Given something', 'Given something else');
    const changed = await repo({ base, head: { [SPEC]: spec('gebouwd # #5', [ac(1), otherText]) } });
    await green(changed, isMarkKey);
  });

  test('gebouwd-zonder-nummer/AC-21: green: the marker removed', async () => {
    const base = { [SPEC]: spec('gebouwd # #5', [ac(1), acMark(2)]), [TEST]: testText('xn/AC-1') };
    const check = await repo({ base, head: { [SPEC]: spec('gebouwd # #5', [ac(1), acMark(2), acMark(3)]) } });
    await red(check, `docs:${SPEC}:merkteken:AC-3`);
    const r = await repo({ base, head: { [SPEC]: spec('gebouwd # #5', [ac(1), ac(2)]) } });
    await green(r, isMarkKey);
  });

  test('gebouwd-zonder-nummer/AC-21: green: (not yet built) after a target path in docs/framework.md (R-DOC-10)', async () => {
    const line = '- **R-X-01** New target `src/nieuw.ts` (nog niet gebouwd)\n';
    const check = await repo({ base: BASE, head: { [SPEC]: spec('goedgekeurd', [ac(1), acMark(2)]) } });
    await red(check, `docs:${SPEC}:merkteken:AC-2`);
    const r = await repo({
      base: { ...BASE, 'docs/framework.md': '# Rulebook\n' },
      head: { 'docs/framework.md': `# Rulebook\n\n${line}` },
    });
    await green(r, isMarkKey);
  });
});

// --- AC-26 -----------------------------------------------------------------------------------------------------------------

describe('AC-26: without a merge-base with origin/main only the tree rules check', () => {
  const RED_HEAD = {
    [SPEC]: spec('gebouwd', [ac(1), acMark(2), '', 'See `scripts/kit/weg.mjs`.']),
    [TEST]: testText('xn/AC-1'),
  };

  // CHANGED (roadmap-removed, ADR 0134): the assertion on roadmap:basis is gone with check:roadmap.
  test('gebouwd-zonder-nummer/AC-26: AC-18, AC-19 and AC-21 give no violation', async () => {
    // Control: with a merge base the same head is red on AC-19 and AC-21.
    const withBase = await repo({
      base: { [SPEC]: spec('goedgekeurd', [ac(1)]), [TEST]: testText('xn/AC-1') },
      head: RED_HEAD,
    });
    await red(withBase, `docs:${SPEC}:status-gebouwd`);
    await red(withBase, `docs:${SPEC}:merkteken:AC-2`);
    const r = await repo({ base: RED_HEAD, withoutBase: true, head: { [TEST]: null } });
    await green(r, (key) => isAcKey(key) || isStatusKey(key) || isMarkKey(key));
  });

  // CHANGED (gate-basis/AC-5): without a base no "let op" message any more; docs:normen:geen-basis is red, locally
  // and in CI.
  test('gebouwd-zonder-nummer/AC-26: docsMessages holds no "note: no merge-base" message any more', async () => {
    const r = await repo({ base: RED_HEAD, withoutBase: true });
    const lines = (await docsMessages(r.dir)).filter((line) => line.includes('no merge-base'));
    expect(lines).toStrictEqual([]);
  });

  // CHANGED (gate-basis/AC-5): red locally and in CI, with `<wat>: no base: …` from gate-basis (Reuse and UX); AC text holds.
  test.each(['false', 'true'])(
    'gebouwd-zonder-nummer/AC-26: docs:normen:geen-basis is red with GITHUB_ACTIONS=%s and starts with <wat>: no base:',
    async (ci) => {
      vi.stubEnv('GITHUB_ACTIONS', ci);
      const r = await repo({ base: RED_HEAD, withoutBase: true });
      const messages = (await docsShrink(r.dir)).filter((violation) => violation.key === 'docs:normen:geen-basis');
      expect(
        messages.map(({ key }) => key),
        'docs:normen:geen-basis',
      ).toStrictEqual(['docs:normen:geen-basis']);
      expect(
        messages[0]?.message.startsWith(
          'the shrink check, the fragment and changelog retention, the AC coverage and the AC text against main: no base: ',
        ),
      ).toBe(true);
      expect(messages[0]?.message).toContain('git fetch origin main');
    },
  );

  test('gebouwd-zonder-nummer/AC-26: AC-33 gives no violation without a merge-base', async () => {
    const builtProposal = { [SPEC]: spec('voorstel'), [TEST]: testText('xn/AC-1') };
    // Control: with a merge base the same head is red.
    const withBase = await repo({ base: TEMPLATE, head: builtProposal });
    await red(withBase, PROPOSAL_KEY);
    const r = await repo({ base: TEMPLATE, withoutBase: true, head: builtProposal });
    await green(r, isProposalKey);
  });

  test('gebouwd-zonder-nummer/AC-26: AC-16, AC-22 and AC-23 give the same result as with a merge-base (dead path and :vorm on the tree)', async () => {
    const form = spec('goedgekeurd', [ac(1), ac(2), '', 'See `scripts/kit/weg.mjs`.']).replace(
      '## Hergebruik en UX',
      '## Kopieer de vorm van\n\n- `scripts/kit/ontbreekt.mjs`\n\n## Hergebruik en UX',
    );
    const files = { [SPEC]: form, [TEST]: testText('xn/AC-1') };
    const without = await repo({ base: files, withoutBase: true });
    const withIt = await repo({ base: files });
    const keys = async (r: Repo) =>
      keysOf(await docsViolations(r.dir)).filter((key) => key.includes(':dood-pad:') || key.endsWith(':vorm'));
    expect(await keys(without)).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`, `docs:${SPEC}:vorm`]);
    expect(await keys(withIt)).toStrictEqual(await keys(without));
  });
});

// --- AC-29 -----------------------------------------------------------------------------------------------------------------

const UNREADABLE_KEY = 'docs:ac:basis-onleesbaar';
const unreadableMessage = (sha: string) =>
  `ac-dekking: the tree at the merge-base ${sha} cannot be read (git ls-tree or git cat-file fails); the AC coverage against main checks nothing, fetch origin/main again (ADR 0104)`;

function gitOutput(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

/** Removes the loose object behind `rev` (e.g. `HEAD:test/x.test.ts` or `HEAD:test`); the base commit stays. */
function removeObject(dir: string, rev: string) {
  const id = gitOutput(dir, 'rev-parse', rev);
  rmSync(path.join(dir, '.git', 'objects', id.slice(0, 2), id.slice(2)), { force: true });
}

const isBaseKey = (key: string) => isAcKey(key) || isStatusKey(key) || isMarkKey(key);

describe('AC-29: a merge-base with an unreadable tree is red, no silent green with an empty base (strict channel)', () => {
  // Base and head both have an old gebouwd line and a marker: an empty base would give status-gebouwd and marker
  // violations and (for a test file without a base) AC loss.
  const BASE = {
    [SPEC]: spec('gebouwd # #5', [ac(1), acMark(2)]),
    [TEST]: testText('xn/AC-1'),
  };

  // CHANGED (gate-basis/AC-3): with a clean worktree on origin/main the base is now HEAD^1 (here: no parent, nothing to
  // compare); a tracked change keeps HEAD, with the unreadable tree, as the base. AC text holds.
  // CHANGED (gate-basis/AC-10): with merge-base = HEAD a git error in `git diff HEAD` is now `geen-basis`, so the fixture
  // puts the unreadable object only in the merge-base: the head is its own commit and touches `test/`, so HEAD's `test`
  // tree is a different object. The object is resolved from origin/main, not from HEAD.
  async function unreadable(filePath: string, base: Record<string, string> = BASE) {
    const r = await repo({
      base,
      head: { 'docs/notitie.md': '# Note\n', 'test/notitie.md': '# Note\n' },
    });
    git(r.dir, 'commit', '-qm', 'head');
    // Control: before the object is removed the state is green.
    await green(r, isBaseKey);
    const sha = gitOutput(r.dir, 'rev-parse', 'refs/remotes/origin/main');
    expect(gitOutput(r.dir, 'merge-base', 'HEAD', 'refs/remotes/origin/main')).toBe(sha);
    expect(gitOutput(r.dir, 'rev-parse', 'HEAD^{commit}')).not.toBe(sha);
    removeObject(r.dir, `${sha}:${filePath}`);
    return { r, sha };
  }

  test('gebouwd-zonder-nummer/AC-29: a missing blob (git cat-file fails): exactly one docs:ac:basis-onleesbaar with the text from the spec', async () => {
    const { r, sha } = await unreadable(TEST);
    await red(r, UNREADABLE_KEY, unreadableMessage(sha));
    expect((await shrinkKeys(r)).filter(isBaseKey)).toStrictEqual([UNREADABLE_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing tree object (git ls-tree fails): exactly one docs:ac:basis-onleesbaar with the text from the spec', async () => {
    const { r, sha } = await unreadable('test');
    await red(r, UNREADABLE_KEY, unreadableMessage(sha));
    expect((await shrinkKeys(r)).filter(isBaseKey)).toStrictEqual([UNREADABLE_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing blob gives no AC loss, status-gebouwd or marker from an empty base', async () => {
    const { r } = await unreadable(SPEC);
    const keys = await shrinkKeys(r);
    expect(keys.filter((s) => isAcKey(s) && s !== UNREADABLE_KEY)).toStrictEqual([]);
    expect(keys.filter(isStatusKey)).toStrictEqual([]);
    expect(keys.filter(isMarkKey)).toStrictEqual([]);
    expect(keys.filter((s) => s === UNREADABLE_KEY)).toHaveLength(1);
  });

  test('gebouwd-zonder-nummer/AC-29: a missing blob gives no proposed-built from an empty base', async () => {
    const builtProposal = { [SPEC]: spec('voorstel'), [TEST]: testText('xn/AC-1') };
    // Control: against a readable base without the spec and its test the same files are red.
    await red(await repo({ base: TEMPLATE, head: builtProposal }), PROPOSAL_KEY);
    for (const filePath of [SPEC, TEST]) {
      const { r } = await unreadable(filePath, { ...TEMPLATE, ...builtProposal });
      const keys = await shrinkKeys(r);
      expect(keys.filter(isProposalKey), filePath).toStrictEqual([]);
      expect(keys.filter(isBaseKey), filePath).toStrictEqual([UNREADABLE_KEY]);
    }
  });

  test('gebouwd-zonder-nummer/AC-29: green: a readable base without test files, specs or ADRs does not give docs:ac:basis-onleesbaar', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ac-dekking-basis-'));
    dirs.push(dir);
    write(dir, { 'package.json': JSON.stringify({ scripts: {} }), 'README.md': '# Empty\n' });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const r: Repo = { dir, before: { violations: [], shrink: [] } };
    expect(await shrinkKeys(r)).not.toContain(UNREADABLE_KEY);
    expect(keysOf(await docsViolations(dir))).not.toContain(UNREADABLE_KEY);
  });

  test('gebouwd-zonder-nummer/AC-29: green: a readable base with tests, specs and ADRs does not give docs:ac:basis-onleesbaar', async () => {
    const r = await repo({ base: BASE });
    expect(await shrinkKeys(r)).not.toContain(UNREADABLE_KEY);
  });

  // Assumed contract: treeAtBase does not throw, but sets `onleesbaar: true` on the returned tree (otherwise false).
  test('gebouwd-zonder-nummer/AC-29: treeAtBase reports an unreadable tree with onleesbaar: true, a readable one with false', async () => {
    const { treeAtBase } = await import('../../scripts/kit/ac-coverage.mjs');
    const readable = await repo({ base: BASE });
    const sha = gitOutput(readable.dir, 'rev-parse', 'refs/remotes/origin/main');
    expect(treeAtBase(readable.dir, sha)).toMatchObject({ unreadable: false });
    const { r, sha: broken } = await unreadable(TEST);
    expect(treeAtBase(r.dir, broken)).toMatchObject({ unreadable: true });
  });
});

// --- AC-33 to AC-35 ----------------------------------------------------------------------------------------------------------

const proposalKeys = async (r: Repo) => (await shrinkKeys(r)).filter(isProposalKey);
const NEW_FIELD = `Toets: \`${TEST}\` (nieuw)`;

describe('AC-33: a spec that this PR builds may not stay proposed (strict channel)', () => {
  // Lesson #1138: a new spec with `status: voorstel` and `(nieuw)` paths, and its tests, in one branch.
  test("gebouwd-zonder-nummer/AC-33: lesson #1138: a new proposed spec with its tests is red once, with the spec's text", async () => {
    const head = {
      [SPEC]: spec('voorstel', [acField(1, NEW_FIELD), acField(2, NEW_FIELD)]),
      [TEST]: testText('xn/AC-1', 'xn/AC-2'),
    };
    const r = await repo({ base: TEMPLATE, head });
    await red(r, PROPOSAL_KEY, proposalMessage('AC-1, AC-2'));
    expect(await proposalKeys(r)).toStrictEqual([PROPOSAL_KEY]);
  });

  test.each(['voorstel', 'proposed'])(
    'gebouwd-zonder-nummer/AC-33: a spec that was already %s on main and gets its first test is red',
    async (status) => {
      const r = await repo({ base: { ...TEMPLATE, [SPEC]: spec(status) }, head: { [TEST]: testText('xn/AC-2') } });
      await red(r, PROPOSAL_KEY, proposalMessage('AC-2'));
    },
  );

  test('gebouwd-zonder-nummer/AC-33: the text names only the ACs that this PR builds, in natural order', async () => {
    const lines = [ac(10), ac(1), '- **xn/AC-5b** — Given something.', ac(5), ac(2), ac(7)];
    const r = await repo({
      base: { ...TEMPLATE, [SPEC]: spec('voorstel', lines), [TEST]: testText('xn/AC-1') },
      head: { [TEST]: testText('xn/AC-10', 'xn/AC-5b', 'xn/AC-5', 'xn/AC-2', 'xn/AC-1') },
    });
    await red(r, PROPOSAL_KEY, proposalMessage('AC-2, AC-5, AC-5b, AC-10'));
    expect(await proposalKeys(r)).toStrictEqual([PROPOSAL_KEY]);
  });

  test('gebouwd-zonder-nummer/AC-33: a renamed proposed spec is compared under its old name; the key carries the new one', async () => {
    const fresh = 'docs/template/specs/y.md';
    const r = await repo({
      base: { ...TEMPLATE, [SPEC]: spec('voorstel'), [TEST]: testText('xn/AC-1') },
      head: { [SPEC]: null, [fresh]: spec('voorstel'), [TEST]: testText('xn/AC-1', 'xn/AC-2') },
    });
    await red(r, proposalKey(fresh), proposalMessage('AC-2', fresh));
    expect(await proposalKeys(r)).toStrictEqual([proposalKey(fresh)]);
  });

  test('gebouwd-zonder-nummer/AC-33: a spec that was withdrawn on main and returns as proposed with a new test is red', async () => {
    const r = await repo({
      base: { ...TEMPLATE, [SPEC]: spec('vervallen') },
      head: { [SPEC]: spec('voorstel'), [TEST]: testText('xn/AC-1') },
    });
    await red(r, PROPOSAL_KEY, proposalMessage('AC-1'));
  });
});

describe('AC-34: no violation of AC-33', () => {
  const NEW = { [SPEC]: spec('voorstel'), [TEST]: testText('xn/AC-1') };

  /** Control for the green cases: a proposed spec that arrives with its test is red. */
  async function checkProposal() {
    await red(await repo({ base: TEMPLATE, head: NEW }), PROPOSAL_KEY, proposalMessage('AC-1'));
  }

  test.each(['goedgekeurd', 'vervallen'])(
    'gebouwd-zonder-nummer/AC-34: green: the spec is %s in the worktree',
    async (status) => {
      await checkProposal();
      const head = { ...NEW, [SPEC]: spec(status) };
      await green(await repo({ base: TEMPLATE, head }), isProposalKey);
      const base = { ...TEMPLATE, [SPEC]: spec('voorstel') };
      await green(await repo({ base, head }), isProposalKey);
    },
  );

  test('gebouwd-zonder-nummer/AC-34: green: a proposed spec of which no AC is built, also next to other tests', async () => {
    await checkProposal();
    const r = await repo({ base: TEMPLATE, head: { ...NEW, [TEST]: testText('extra/AC-1') } });
    await green(r, isProposalKey);
  });

  test('gebouwd-zonder-nummer/AC-34: green: every built AC was already built on main, also when the spec text or its name changes', async () => {
    await checkProposal();
    const text = spec('voorstel', [`${ac(1)} And more.`, ac(2), ac(3)]);
    const base = { ...TEMPLATE, ...NEW };
    await green(await repo({ base, head: { [SPEC]: text } }), isProposalKey);
    const renamed = { [SPEC]: null, 'docs/template/specs/y.md': spec('voorstel') };
    await green(await repo({ base, head: renamed }), isProposalKey);
  });

  test.each(['goedgekeurd', 'gebouwd # #5'])(
    'gebouwd-zonder-nummer/AC-34: green: from %s to proposed, also with a new test and under a new name',
    async (status) => {
      await checkProposal();
      const base = { ...TEMPLATE, [SPEC]: spec(status), [TEST]: testText('xn/AC-1') };
      const tests = { [TEST]: testText('xn/AC-1', 'xn/AC-2') };
      await green(await repo({ base, head: { ...tests, [SPEC]: spec('voorstel') } }), isProposalKey);
      const renamed = { ...tests, [SPEC]: null, 'docs/template/specs/y.md': spec('voorstel') };
      await green(await repo({ base, head: renamed }), isProposalKey);
    },
  );

  test('gebouwd-zonder-nummer/AC-34: green: only a test file outside the Test: fields names the id; the file of the field makes it red', async () => {
    const proposal = spec('voorstel', [acField(1, NEW_FIELD)]);
    const outside = { [SPEC]: proposal, 'test/elders.test.ts': testText('xn/AC-1') };
    await green(await repo({ base: TEMPLATE, head: outside }), isProposalKey);
    const inside = await repo({ base: TEMPLATE, head: { ...outside, [TEST]: testText('xn/AC-1') } });
    await red(inside, PROPOSAL_KEY, proposalMessage('AC-1'));
  });
});

describe('AC-35: in an app a proposed template spec may arrive with its tests', () => {
  const APP_SPEC = 'docs/specs/y.md';
  const HEAD = {
    [SPEC]: spec('voorstel'),
    [APP_SPEC]: spec('voorstel', [ac(1, 'yn')], 'yn'),
    [TEST]: testText('xn/AC-1', 'yn/AC-1'),
  };

  test.each([
    ['without a gates.json', {}],
    ['with a gates.json without maintenance.repository', { [GATES]: APP_GATES }],
  ])('gebouwd-zonder-nummer/AC-35: an app %s: only the spec in docs/specs/ is red', async (_name, base) => {
    const r = await repo({ base, head: HEAD });
    await red(r, proposalKey(APP_SPEC), proposalMessage('AC-1', APP_SPEC));
    expect(await proposalKeys(r)).toStrictEqual([proposalKey(APP_SPEC)]);
  });

  test('gebouwd-zonder-nummer/AC-35: the template (maintenance.repository): both specs are red', async () => {
    const r = await repo({ base: TEMPLATE, head: HEAD });
    await red(r, PROPOSAL_KEY, proposalMessage('AC-1'));
    await red(r, proposalKey(APP_SPEC), proposalMessage('AC-1', APP_SPEC));
    expect(await proposalKeys(r)).toHaveLength(2);
  });
});
