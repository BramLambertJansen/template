// Tests for the "Shared literal in deel F" edge case and AC-18 of docs/template/specs/english-conversion-tools.md: a literal
// listed for one scanned file that another scanned file holds as a whole string, template or regex must be listed there too.
// Kept in a sibling file: the older tests stay as they are. The committed-repo case is covered by "the committed
// .kit/parser-keywords.json matches the real parsers" in parser-keywords.test.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/parser-keywords.mjs');
const KEYWORDS = '.kit/parser-keywords.json';
const A = 'scripts/kit/producer.mjs';
const B = 'scripts/kit/consumer.mjs';
const CODE = 'INSTELLINGEN_ONLEESBAAR';

interface Entry {
  literal: string;
  file: string;
  class: string;
}
interface Violation {
  key: string;
  message: string;
}
interface Mod {
  regeneratedEntries: (root: string) => Entry[];
  parserKeywordsViolations: (root: string) => Violation[];
}

async function load(): Promise<Mod> {
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['regeneratedEntries', 'parserKeywordsViolations'])
    expect(typeof mod[name], `parser-keywords.mjs does not export ${name}`).toBe('function');
  return unsafeCast<Mod>(mod, 'shape checked above');
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(consumer: string, entries: readonly Entry[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-shared-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), GATES_TEMPLATE);
  mkdirSync(path.join(dir, 'scripts/kit'), { recursive: true });
  writeFileSync(path.join(dir, A), `export const CODES = ['${CODE}'];\n`);
  writeFileSync(path.join(dir, B), consumer);
  mkdirSync(path.join(dir, '.kit'), { recursive: true });
  writeFileSync(path.join(dir, KEYWORDS), JSON.stringify({ version: 1, entries }));
  return dir;
}

const listedA: Entry = { literal: CODE, file: A, class: 'github' };
const listedB: Entry = { literal: CODE, file: B, class: 'github' };
const sharedKey = `parser-keywords:shared:${B}:${CODE}`;
const keys = async (dir: string): Promise<string[]> =>
  (await load()).parserKeywordsViolations(dir).map((violation) => violation.key);

describe('english-conversion-tools/AC-18: a shared literal is listed for every file that holds it', () => {
  test('english-conversion-tools/AC-18: a code in an object property value of another file is red with the shared key until listed there', async () => {
    const consumer = `export const failure = () => ({ code: '${CODE}' });\n`;
    expect(await keys(repo(consumer, [listedA]))).toEqual([sharedKey]);
    expect(await keys(repo(consumer, [listedA, listedB]))).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a code only in a comment or only inside a longer string of another file is not red', async () => {
    const consumer = [
      `// ${CODE} is explained here`,
      `/* ${CODE} */`,
      `export const a = { code: '${CODE} is returned when unreadable' };`,
      `export const b = \`prefix ${CODE}\`;`,
      '',
    ].join('\n');
    expect(await keys(repo(consumer, [listedA]))).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a code as a whole template or regex text of another file is red', async () => {
    const asTemplate = `export const a = { code: \`${CODE}\` };\n`;
    expect(await keys(repo(asTemplate, [listedA]))).toEqual([sharedKey]);
    const asRegex = `export const a = { re: /${CODE}/ };\n`;
    // a regex is also a normal scan form, so it may be red as not-listed as well
    expect(await keys(repo(asRegex, [listedA]))).toContain(sharedKey);
  });

  test('english-conversion-tools/AC-18: regeneratedEntries adds the entry for the other file with the class of the listed entry, and is stable', async () => {
    const dir = repo(`export const failure = () => ({ code: '${CODE}' });\n`, [listedA]);
    const mod = await load();
    const first = mod.regeneratedEntries(dir);
    expect(first).toEqual(expect.arrayContaining([listedA, listedB]));
    expect(first).toHaveLength(2);
    const again = repo(`export const failure = () => ({ code: '${CODE}' });\n`, first);
    expect(mod.regeneratedEntries(again)).toEqual(first);
    expect(mod.parserKeywordsViolations(again)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: regeneratedEntries leaves a code that is only in a comment of the other file alone', async () => {
    const dir = repo(`// ${CODE}\nexport const x = 1;\n`, [listedA]);
    expect((await load()).regeneratedEntries(dir)).toEqual([listedA]);
  });
});
