// english-conversion-contract/AC-1 and AC-2: `.claude/gates.json` and `.claude/gates.app.json` have a closed list of
// top keys, of values of `merge` and of roles in `writeAccess`; an unknown column or value of a path row is the
// strictest level. Every wrong input is one change on a file that loads.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { derived, pathLevel, rowErrors } from '../../rails/hooks/lib/path-table.mjs';
import { loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const GATES = '.claude/gates.json';
const APP = '.claude/gates.app.json';
type Raw = Record<string, unknown>;

/** A gates.json in English that the role gate loads. */
const base = (): Raw => ({
  $comment: 'x',
  paths: { 'src/**': { decision: 'agent' }, 'rails/**': { write: 'gate' } },
  maintenance: { repository: 'o/r' },
  approvers: ['owner'],
  worktreeIgnore: [],
  lesson: { accounts: [{ id: 1, login: 'owner' }] },
  testPaths: ['test/**'],
  generated: [],
  migrations: [],
  mcpReadOnly: [],
  writeAccess: { architect: [], tester: [], reviewer: [], developer: ['**'] },
  selfLoading: [],
  merge: 'non-critical',
  jsonGates: {},
  template: { repository: 'o/r' },
  ownSkills: [],
  autoRunner: true,
});
const without = (key: string): Raw => Object.fromEntries(Object.entries(base()).filter(([name]) => name !== key));
const unknownKey = (key: string, file = GATES): string => `${file}: unknown key "${key}"`;
const unknownValue = (value: string, key: string, file = GATES): string =>
  `${file}: unknown value "${value}" for "${key}"`;

interface Wrong {
  readonly input: string;
  readonly raw: Raw;
  readonly message: string;
}
const wrongKey = (key: string): Wrong => ({
  input: `the key "${key}"`,
  raw: { ...base(), [key]: {} },
  message: unknownKey(key),
});
const WRONG: readonly Wrong[] = [
  wrongKey('xyzzy'),
  wrongKey('onderhoud'),
  wrongKey('paden'),
  { input: 'paden in place of paths', raw: { ...without('paths'), paden: {} }, message: unknownKey('paden') },
  { input: 'merge "eigenaar"', raw: { ...base(), merge: 'eigenaar' }, message: unknownValue('eigenaar', 'merge') },
  { input: 'merge "xyzzy"', raw: { ...base(), merge: 'xyzzy' }, message: unknownValue('xyzzy', 'merge') },
  {
    input: 'the role "hoofdsessie" in writeAccess',
    raw: { ...base(), writeAccess: { hoofdsessie: [] } },
    message: unknownValue('hoofdsessie', 'writeAccess'),
  },
  {
    input: 'the role "xyzzy" in writeAccess',
    raw: { ...base(), writeAccess: { xyzzy: [] } },
    message: unknownValue('xyzzy', 'writeAccess'),
  },
];
/** The top keys of the frozen gates.json of 30cc352 that are not in the closed list. */
const OLD_LISTS = ['gates', 'voorReview', 'altijdVragen', 'testpaden', 'agentMerge'];
const FROZEN = readFileSync(path.join(ROOT, 'test/rails/fixtures/path-table/gates-30cc352.json'), 'utf8');

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(gates: string, app?: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'gates-closed-')));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: {} }));
  writeFileSync(path.join(dir, GATES), gates);
  if (app !== undefined) writeFileSync(path.join(dir, APP), app);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV } });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

/** `gatesFrom` of path-table.mjs; it does not exist before phase 9. */
async function gatesFrom(raw: unknown, file?: string): Promise<unknown> {
  const table: unknown = await import('../../rails/hooks/lib/path-table.mjs');
  const loader: unknown = Reflect.get(unsafeCast<object>(table, 'a module is an object'), 'gatesFrom');
  if (typeof loader !== 'function') throw new Error('path-table.mjs has no export gatesFrom');
  return Reflect.apply(loader, undefined, file === undefined ? [raw] : [raw, file]);
}

describe('english-conversion-contract/AC-1: the closed list of gatesFrom', () => {
  test('english-conversion-contract/AC-1: a file with every known key is loaded', async () => {
    expect(Object.keys(base())).toHaveLength(17);
    await expect(gatesFrom(base())).resolves.toMatchObject({ merge: 'non-critical' });
    await expect(gatesFrom({ ...base(), writeAccess: { 'main-session': [] } })).resolves.toBeDefined();
  });

  test.each(WRONG)('english-conversion-contract/AC-1: gatesFrom refuses $input', async ({ raw, message }) => {
    await expect(gatesFrom(raw)).rejects.toThrow(message);
  });

  test.each(OLD_LISTS)('english-conversion-contract/AC-1: the old list "%s" of 30cc352 is unknown', async (key) => {
    expect(Object.keys(unsafeCast<Raw>(JSON.parse(FROZEN), 'the frozen file is an object'))).toContain(key);
    await expect(gatesFrom({ ...base(), [key]: [] })).rejects.toThrow(unknownKey(key));
  });

  test('english-conversion-contract/AC-1: the frozen file of 30cc352 as a whole is refused', async () => {
    await expect(gatesFrom(JSON.parse(FROZEN))).rejects.toThrow(/^\.claude\/gates\.json: unknown key "/);
  });

  test('english-conversion-contract/AC-1: the app file with the key "paden" names the app file', async () => {
    await expect(gatesFrom({ paden: {} }, APP)).rejects.toThrow(unknownKey('paden', APP));
  });
});

describe('english-conversion-contract/AC-1: the role gate loads with the closed list', () => {
  test('english-conversion-contract/AC-1: loadConfig reads the whole English file', () => {
    expect(() => loadConfig(JSON.stringify(base()))).not.toThrow();
  });

  test.each(WRONG)('english-conversion-contract/AC-1: loadConfig refuses $input', ({ raw, message }) => {
    expect(() => loadConfig(JSON.stringify(raw))).toThrow(message);
  });

  test.each([
    { input: 'the app key "xyzzy"', app: { xyzzy: 1, paths: {} }, message: unknownKey('xyzzy', APP) },
    { input: 'the app key "paden"', app: { paden: {} }, message: unknownKey('paden', APP) },
  ])('english-conversion-contract/AC-1: loadConfig refuses $input', ({ app, message }) => {
    expect(() => loadConfig(JSON.stringify(base()), JSON.stringify(app))).toThrow(message);
  });

  test('english-conversion-contract/AC-1: without "paths" the readers of the path table say it is missing', () => {
    const missing = `${GATES}: "paths" is missing`;
    expect(() => loadConfig(JSON.stringify(without('paths')))).toThrow(missing);
    expect(() => derived(without('paths'))).toThrow(missing);
    expect(() => pathLevel('src/x.ts', without('paths'))).toThrow(missing);
  });
});

describe('english-conversion-contract/AC-1: the role gate process and check-docs', () => {
  const runGate = (gates: Raw) => {
    const dir = repo(JSON.stringify(gates));
    cpSync(path.join(ROOT, '.claude/settings.json'), path.join(dir, '.claude/settings.json'));
    const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: dir });
    const env: NodeJS.ProcessEnv = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
    delete env['RAILS_ANCHOR'];
    return spawnSync(process.execPath, [path.join(ROOT, 'rails/hooks/role-gate.mjs')], {
      input,
      env,
      encoding: 'utf8',
    });
  };

  test('english-conversion-contract/AC-1: the role gate lets `ls` through with the known keys', () => {
    const result = runGate(base());
    expect(result.status, result.stderr).toBe(0);
  });

  test.each([
    { input: 'the key "xyzzy"', gates: { ...base(), xyzzy: 1 }, message: unknownKey('xyzzy') },
    { input: 'no "paths"', gates: without('paths'), message: `${GATES}: "paths" is missing` },
  ])('english-conversion-contract/AC-1: the role gate exits 2 on $input', ({ gates, message }) => {
    const result = runGate(gates);
    expect([result.status, result.stderr.includes(message)], result.stderr).toStrictEqual([2, true]);
  });

  const messages = async (gates: Raw, app?: Raw): Promise<string> => {
    const dir = repo(JSON.stringify(gates), app === undefined ? undefined : JSON.stringify(app));
    return (await docsViolations(dir)).map((violation) => violation.message).join('\n');
  };

  test.each(WRONG)('english-conversion-contract/AC-1: check-docs is red on $input', async ({ raw, message }) => {
    expect(await messages(raw)).toContain(message);
  });

  test('english-conversion-contract/AC-1: check-docs is red on the app key "xyzzy"', async () => {
    const app = { xyzzy: 1, paths: {} };
    expect(await messages(without('maintenance'), app)).toContain(unknownKey('xyzzy', APP));
  });
});

const table = (row: Raw): Raw => ({ paths: { 'src/**': row } });

describe('english-conversion-contract/AC-2: an unknown column or value is the strictest level', () => {
  test.each([
    { row: { write: 'gate', decision: 'agent' }, level: ['gate', 'agent'] },
    { row: { write: 'beforeReview', decision: 'owner' }, level: ['beforeReview', 'owner'] },
  ])('english-conversion-contract/AC-2: the known row $row has its own level', ({ row, level }) => {
    expect(rowErrors(row)).toStrictEqual([]);
    const found = Object.values(pathLevel('src/x.ts', table(row)));
    for (const word of level) expect(found, JSON.stringify(row)).toContain(word);
  });

  test.each([
    { input: 'the column "schrijven"', row: { schrijven: 'gate' }, named: 'schrijven' },
    { input: 'the column "besluit"', row: { besluit: 'agent' }, named: 'besluit' },
    { input: 'the column "xyzzy"', row: { xyzzy: 'gate' }, named: 'xyzzy' },
    { input: 'the value "altijdVragen"', row: { write: 'altijdVragen' }, named: 'altijdVragen' },
    { input: 'the value "besluit-pr"', row: { decision: 'besluit-pr' }, named: 'besluit-pr' },
    { input: 'the value "xyzzy"', row: { write: 'xyzzy' }, named: 'xyzzy' },
  ])('english-conversion-contract/AC-2: $input is named and gives alwaysAsk and decision-pr', ({ row, named }) => {
    expect(rowErrors(row).join('; ')).toContain(named);
    const found = Object.values(pathLevel('src/x.ts', table(row)));
    expect(found).toContain('alwaysAsk');
    expect(found).toContain('decision-pr');
  });
});
