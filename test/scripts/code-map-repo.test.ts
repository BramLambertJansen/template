import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test, vi } from 'vitest';
import { codeMap, namesOf } from '../../scripts/kit/code-map.mjs';
import { feitenAanroepen } from '../../scripts/kit/leespad-feiten.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { contracts } from '../../src/shared/contracts/index.ts';
import { expectAbsent } from '../support/absence.ts';

// The code map on this repo (docs/template/specs/code-map.md, factory only).
// Most tests here start the real scripts on the whole repo; next to the full suite that takes a few times as long.
vi.setConfig({ testTimeout: 30_000 });
const REPO = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(REPO, file), 'utf8');
const run = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(REPO, 'scripts/kit', script), ...args], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });

function json(script: string, ...args: string[]) {
  const result = run(script, ...args, '--json');
  expect(result.status, result.stderr).toBe(0);
  return unsafeCast<{ where: { words?: string[]; areas?: unknown } }>(JSON.parse(result.stdout), 'the --json answer');
}

describe('code map on this repo: names', () => {
  const sources = readdirSync(path.join(REPO, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.gen.ts'))
    .map((file) => `src/${file.split(path.sep).join('/')}`);

  test('code-map/AC-13: every export the TypeScript program sees is a name of its file', () => {
    const program = ts.createProgram(
      sources.map((file) => path.join(REPO, file)),
      { noEmit: true, allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler },
    );
    const checker = program.getTypeChecker();
    const missing: string[] = [];
    let seen = 0;
    for (const file of sources) {
      const source = program.getSourceFile(path.join(REPO, file));
      const symbol = source && checker.getSymbolAtLocation(source);
      const names = new Set(namesOf(file, read(file), ts).names.map((found) => found.name));
      for (const exported of symbol?.exports?.keys() ?? []) {
        const name = ts.unescapeLeadingUnderscores(exported);
        if (name === '__export') continue;
        seen += 1;
        if (!names.has(name)) missing.push(`${file}: ${name}`);
      }
    }
    expect(missing).toStrictEqual([]);
    expect(seen).toBeGreaterThan(100);
  });

  // One search for all of them: a file that matches a word comes with all its matching names, and a name holds its own
  // method, path or permission.
  test('code-map/AC-13: every contract is found by method, path and permission', async () => {
    const wanted = contracts.flatMap((contract) => [`${contract.method} ${contract.path}`, contract.permission]);
    const answer = await codeMap([...wanted, '--all', '--json'], { cwd: REPO });
    const { where } = unsafeCast<{ where: { groups: { files: { names: { name: string }[] }[] }[] } }>(
      JSON.parse(answer.stdout),
      'the --json answer of the map',
    );
    const found = new Set(
      where.groups.flatMap((group) => group.files.flatMap((file) => file.names.map((n) => n.name))),
    );
    expect(wanted.filter((name) => !found.has(name))).toStrictEqual([]);
  });
});

describe('code map on this repo: feiten.mjs where', () => {
  test('code-map/AC-14: the same answer as the standalone script', () => {
    expect(json('feiten.mjs', 'where', 'files')).toStrictEqual(json('code-map.mjs', 'files'));
    expect(json('feiten.mjs', 'where')).toStrictEqual(json('code-map.mjs'));
    expect(json('feiten.mjs', 'where').where.areas).toBeDefined();
  });

  test.each(['phase', 'path'])('code-map/AC-14: where %s searches for that word', (word) => {
    expect(json('feiten.mjs', 'where', word).where.words).toStrictEqual([word]);
  });

  // `button` is a word with more hits than the short answer shows, in few enough files to search quickly.
  test('code-map/AC-14: --alle and --all give the same whole answer', () => {
    const dutch = run('feiten.mjs', 'where', 'button', '--alle');
    expect(dutch.status, dutch.stderr).toBe(0);
    expectAbsent(dutch.stdout, /\d+ more in \S+: --al/, {
      recognizes: ['2 more in src: --alle', '2 more in src: --all'],
    });
    expect(dutch.stdout).toBe(run('feiten.mjs', 'where', 'button', '--all').stdout);
  });

  test('code-map/AC-14: the count line names --alle', () => {
    expect(run('feiten.mjs', 'where', 'button').stdout).toMatch(/more in \S+: --alle\n/);
  });

  test('code-map/AC-14: an unknown option of where gives the usage', () => {
    const unknown = run('feiten.mjs', 'where', '--nope');
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain('Usage: ');
    // Four runs over the whole repo: more than the default 15 s when the full suite runs beside it.
  }, 60_000);

  test('code-map/AC-14: a reader that stops ends the output of where quietly', async () => {
    const feiten = path.join(REPO, 'scripts/kit/feiten.mjs');
    const child = spawn(process.execPath, [feiten, 'where', 'files', '--all', '--json'], { cwd: REPO });
    child.stdout.destroy();
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));
    const status = await new Promise((done) => child.on('close', done));
    expect(stderr).not.toContain('EPIPE');
    expect(status).toBe(0);
  });

  test('code-map/AC-14: where is no section', () => {
    const all = run('feiten.mjs', '--json');
    expect(all.status, all.stderr).toBe(0);
    expect(Object.keys(unsafeCast<object>(JSON.parse(all.stdout), 'the sections by name'))).not.toContain('where');
    const section = run('feiten.mjs', 'specs', 'where');
    expect(section.status).toBe(2);
    expect(section.stderr).toContain('Unknown section: where');
  });
});

describe('code map: instructions and shipping', () => {
  test.each([
    ['AGENTS.md', '`where <word>`'],
    ['starter/AGENTS.md', 'node scripts/kit/code-map.mjs <word>'],
    ['starter/.claude/agents/developer.md', 'node scripts/kit/code-map.mjs <word>'],
    ['starter/.claude/agents/architect.md', 'node scripts/kit/code-map.mjs <word>'],
  ])('code-map/AC-15: %s names the command once', (file, command) => {
    expect(read(file).split(command)).toHaveLength(2);
  });

  test('code-map/AC-15: AGENTS.md stays within its budget and asks for the same facts', () => {
    const text = read('AGENTS.md');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(9216);
    expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    expect(feitenAanroepen(text).aanroepen.map((call) => call.secties)).toStrictEqual([['gates', 'specs', 'fase']]);
  });

  test('code-map/AC-16: the script and its test ship, the test of this repo does not', () => {
    const { files } = unsafeCast<{ files: string[] }>(JSON.parse(read('.kit/starter.json')), 'files of the manifest');
    expect(files).toStrictEqual(expect.arrayContaining(['scripts/kit/code-map.mjs', 'test/scripts/code-map.test.ts']));
    expect(files).not.toContain('test/scripts/code-map-repo.test.ts');
  });
});
