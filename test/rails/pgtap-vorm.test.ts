import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { checks, strict } from '../../scripts/kit/ratchet.mjs';

// proza-checks, pgTAP-vorm (R-TEST-05, docs/template/specs/proza-checks.md): the check `pgTapFormViolations(root)` in
// scripts/kit/check-policies.mjs reads `<root>/db/tests/*.sql` and gives `{ key, message }` per file with a violation,
// key `db/tests/<bestand>: <reden>`, reason `search_path`, `plan ontbreekt`, `plan na set local role` or `no_plan`.
// Every fixture in fixtures/pgtap-vorm gets exactly the named reason (a new fixture without an expectation stands out).
//
// Import shape: the export does not exist yet. `pgTapFormViolations()` loads the module only in the test and validates
// the result with type guards instead of casts; if the export is missing, every test fails on an assertion. The check
// may be synchronous or asynchronous (like conflictMarkerViolations, which the ratchet wraps in Promise.resolve).
const REPO = path.resolve(import.meta.dirname, '../..');
const MODULE = ['../../scripts/kit', 'check-policies.mjs'].join('/');
const FIXTURES = path.join(REPO, 'test/rails/fixtures/pgtap-vorm');

const MESSAGE =
  'pgTAP form (R-TEST-05): after `begin;` first `set search_path = tap, public;`, and `select plan(<n>);` before the first `set local role`; no no_plan().';

interface Violation {
  key: string;
  message: string;
}

const dirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function asViolation(item: unknown): Violation {
  if (
    typeof item === 'object' &&
    item !== null &&
    'key' in item &&
    typeof item.key === 'string' &&
    'message' in item &&
    typeof item.message === 'string'
  )
    return { key: item.key, message: item.message };
  throw new Error(`not a { key, message }: ${JSON.stringify(item)}`);
}

async function violations(root: string): Promise<Violation[]> {
  const loaded: unknown = await import(/* @vite-ignore */ MODULE).catch(() => undefined);
  expect(loaded, 'scripts/kit/check-policies.mjs exists').toBeTypeOf('object');
  const fn: unknown =
    typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, 'pgTapFormViolations') : undefined;
  expect(fn, 'check-policies.mjs exports pgTapFormViolations').toBeTypeOf('function');
  if (typeof fn !== 'function') return [];
  const list: unknown = await Reflect.apply(fn, undefined, [root]);
  expect(Array.isArray(list), 'pgTapFormViolations returns a list').toBe(true);
  return Array.isArray(list) ? list.map(asViolation) : [];
}

/** A temporary root with the requested fixtures in `db/tests/`. */
function rootWith(names: readonly string[]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'pgtap-vorm-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'db/tests'), { recursive: true });
  for (const name of names) cpSync(path.join(FIXTURES, name), path.join(root, 'db/tests', name));
  return root;
}

const EXPECTED: Record<string, string | null> = {
  'goed.sql': null,
  'zonder-begin.sql': null,
  'goed-hoofdletters.sql': null,
  'goed-rol-geen-regelbegin.sql': null,
  'goed-dollar-in-commentaar.sql': null,
  'goed-dollar-in-staartcommentaar.sql': null,
  // Postgres tokenization: `--` inside a dollar quote is text, a dollar quote with a tag closes only with the same tag,
  // and `E'…'` knows `\'`.
  'goed-dollar-eenregelig-met-streepjes.sql': null,
  'goed-dollar-tag-rol-in-blok.sql': null,
  'goed-dollar-tag-met-losse-dollars.sql': null,
  'goed-escape-string-met-commentaar-dollars.sql': null,
  // The scanner itself (stepCode, stepQuote, stepDollar, stepBlock): every fixture has a `set local role` inside the
  // construct before the plan, which must not count; the rest is valid shape.
  'goed-blok-genest-meerregelig.sql': null,
  'goed-tekst-meerregelig-met-rol.sql': null,
  'goed-naam-met-dubbele-aanhalingstekens.sql': null,
  'goed-identifier-met-dollars.sql': null,
  'goed-identifier-eindigt-op-e.sql': null,
  'goed-psql-metaregel-met-losse-quote.sql': null,
  'goed-niet-gesloten-tekst-aan-het-eind.sql': null,
  'search-path-ontbreekt.sql': 'search_path',
  'search-path-anders.sql': 'search_path',
  'search-path-later.sql': 'search_path',
  'plan-ontbreekt.sql': 'plan ontbreekt',
  'plan-in-commentaar.sql': 'plan ontbreekt',
  'plan-in-blok.sql': 'plan ontbreekt',
  'plan-na-rol.sql': 'plan na set local role',
  'plan-na-definer.sql': 'plan na set local role',
  'rol-tussen-commentaar-dollars.sql': 'plan na set local role',
  'dollar-sluit-na-streepjes.sql': 'plan na set local role',
  'rol-na-tagblok-met-losse-dollars.sql': 'plan na set local role',
  'no-plan.sql': 'no_plan',
};

const keys = (name: string, reason: string | null) => (reason === null ? [] : [`db/tests/${name}: ${reason}`]);

test.each(Object.entries(EXPECTED))('proza-checks/AC-10 %s gives exactly the reason %s', async (name, reason) => {
  const found = await violations(rootWith([name]));

  expect(found.map(({ key }) => key)).toStrictEqual(keys(name, reason));
});

test("proza-checks/AC-10 the message is verbatim the spec's", async () => {
  const found = await violations(rootWith(['search-path-anders.sql']));

  expect(found.map(({ message }) => message)).toStrictEqual([MESSAGE]);
});

test('proza-checks/AC-10 every fixture has an expectation (a new fixture without a test stands out)', () => {
  const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.sql'));

  expect(files.toSorted()).toStrictEqual(Object.keys(EXPECTED).toSorted());
});

test('proza-checks/AC-10 all fixtures in one root: each file its own reason', async () => {
  const found = await violations(rootWith(Object.keys(EXPECTED)));
  const expected = Object.entries(EXPECTED).flatMap(([name, reason]) => keys(name, reason));

  expect(found.map(({ key }) => key).toSorted()).toStrictEqual(expected.toSorted());
});

test('proza-checks/AC-11 a root without db/tests gives no violation and no error', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pgtap-vorm-'));
  dirs.push(root);

  expect(await violations(root)).toStrictEqual([]);
});

test('proza-checks/AC-12 pgtap-vorm is in the strict channel of the ratchet, not in the baseline checks', () => {
  expect(Object.keys(strict)).toContain('pgtap-vorm');
  expect(Object.keys(checks)).not.toContain('pgtap-vorm');
});

test('proza-checks/AC-12 the strict check of the ratchet reports a violation in db/tests of the working directory', async () => {
  const run = Reflect.get(strict, 'pgtap-vorm');
  expect(run, 'strikt has a check pgtap-vorm').toBeTypeOf('function');
  if (typeof run !== 'function') return;
  const root = rootWith(['plan-na-rol.sql']);
  vi.spyOn(process, 'cwd').mockReturnValue(root);

  const list: unknown = await Reflect.apply(run, undefined, []);

  expect(Array.isArray(list) ? list.map(asViolation).map(({ key }) => key) : list).toStrictEqual([
    'db/tests/plan-na-rol.sql: plan na set local role',
  ]);
});

test('proza-checks/AC-12 the violation never enters .kit/baseline.json: the baseline knows only the checks, not pgtap-vorm', () => {
  const baseline: unknown = JSON.parse(readFileSync(path.join(REPO, '.kit/baseline.json'), 'utf8'));
  const keyList = typeof baseline === 'object' && baseline !== null ? Object.values(baseline).flat() : [];

  expect(Object.keys(baseline ?? {})).not.toContain('pgtap-vorm');
  expect(keyList.filter((key) => typeof key === 'string' && key.startsWith('db/tests/'))).toStrictEqual([]);
});

test('proza-checks/AC-13 all files in db/tests of the current repo comply', async () => {
  expect(await violations(REPO)).toStrictEqual([]);
});
