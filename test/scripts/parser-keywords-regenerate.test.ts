// Tests for deel F of docs/template/specs/english-conversion-tools.md (AC-18): the Dutch-literal decision, the covered-by-
// words rule of the strict channel, the regeneration of .kit/parser-keywords.json and the run-alone exit.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GATES_TEMPLATE } from '../rails/repo-kit.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/parser-keywords.mjs');
const KEYWORDS = '.kit/parser-keywords.json';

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
  isDutchLiteral: (text: string) => boolean;
  regeneratedEntries: (root: string) => Entry[];
  parserKeywordsViolations: (root: string) => Violation[];
}

async function load(): Promise<Mod> {
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['isDutchLiteral', 'regeneratedEntries', 'parserKeywordsViolations'])
    expect(typeof mod[name], `parser-keywords.mjs does not export ${name}`).toBe('function');
  return unsafeCast<Mod>(mod, 'shape checked above');
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>, entries: Entry[] | null): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-regen-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), GATES_TEMPLATE);
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
  if (entries !== null) {
    mkdirSync(path.join(dir, '.kit'), { recursive: true });
    writeFileSync(path.join(dir, KEYWORDS), JSON.stringify({ version: 1, entries }));
  }
  return dir;
}

const sorted = (entries: readonly Entry[]): Entry[] =>
  entries.toSorted((a, b) => `${a.file}\n${a.literal}`.localeCompare(`${b.file}\n${b.literal}`));

test('a keyword inside a longer word is stale and cannot attract a moved entry', async () => {
  const file = 'scripts/kit/cart.mjs';
  const target = 'scripts/kit/parser.mjs';
  const entry = { file, literal: 'art', class: 'document' };
  const dir = repo(
    {
      [file]: "if (s === 'cart') run();",
      [target]: "if (s === 'art') run();",
      'scripts/kit/phrase.mjs': "if (s === 'modern art:') run();",
    },
    [entry],
  );
  const mod = await load();
  expect(mod.parserKeywordsViolations(dir).map(({ key }) => key)).toContain(`parser-keywords:stale:${file}:art`);
  expect(mod.regeneratedEntries(dir).filter(({ literal }) => literal === 'art')).toEqual([{ ...entry, file: target }]);
});

describe('english-conversion-tools/AC-18: isDutchLiteral', () => {
  test('english-conversion-tools/AC-18: json, pnpm@, --json and [A-Za-z]+$ are not Dutch', async () => {
    const mod = await load();
    expectNegativeTable({
      base: 'Toets:',
      check: mod.isDutchLiteral,
      cases: ['json', 'pnpm@', '--json', '[A-Za-z]+$'].map((text) => ({ name: text, change: () => text })),
    });
  });

  test.each(['Toets:', 'voorstel', 'Nu', '--alle'])('english-conversion-tools/AC-18: %s is Dutch', async (text) => {
    expect((await load()).isDutchLiteral(text)).toBe(true);
  });
});

describe('english-conversion-tools/AC-18: the covered-by-words rule', () => {
  const parser = 'scripts/kit/parser.mjs';
  const check = [{ literal: 'Toets:', file: parser, class: 'document' }];

  test('english-conversion-tools/AC-18: a larger regex with only listed Dutch words is covered', async () => {
    const dir = repo({ [parser]: 'export const T = /^Toets:\\s*(\\S+)/;\n' }, check);
    expect((await load()).parserKeywordsViolations(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a new Dutch word beside a listed one is not covered', async () => {
    const dir = repo({ [parser]: 'export const T = /^Toets:\\s*(voorstel)/;\n' }, check);
    const violations = (await load()).parserKeywordsViolations(dir);
    expect(violations.map((v) => v.message)).toEqual([
      `${parser}: Dutch parser literal "Toets:\\s*(voorstel)" is not in ${KEYWORDS}`,
    ]);
  });

  test('english-conversion-tools/AC-18: a literal listed for another file does not cover it', async () => {
    const dir = repo({ [parser]: 'export const T = /^Toets:\\s*(\\S+)/;\n' }, [
      { literal: 'Toets:', file: 'rails/hooks/other.mjs', class: 'document' },
    ]);
    const messages = (await load()).parserKeywordsViolations(dir).map((v) => v.message);
    expect(messages).toContain(`${parser}: Dutch parser literal "Toets:\\s*(\\S+)" is not in ${KEYWORDS}`);
  });
});

describe('english-conversion-tools/AC-18: regeneratedEntries', () => {
  const parser = 'scripts/kit/parser.mjs';
  const other = 'scripts/kit/other.mjs';

  test('regex escapes before keywords preserve their entries and classes', async () => {
    const entries = [
      { literal: 'Check:', file: parser, class: 'github' },
      { literal: 'art', file: parser, class: 'report' },
    ];
    const dir = repo({ [parser]: 'export const tokens = [/^\\sCheck:/, /\\bart\\b/];' }, entries);
    const mod = await load();
    expect(mod.parserKeywordsViolations(dir)).toEqual([]);
    expect(mod.regeneratedEntries(dir)).toEqual(entries);
  });

  test('an escaped backslash leaves the following letter in the word', async () => {
    const dir = repo({ [parser]: 'export const token = /\\\\bart/;' }, [
      { literal: 'art', file: parser, class: 'report' },
    ]);
    expect((await load()).parserKeywordsViolations(dir).map(({ key }) => key)).toContain(
      `parser-keywords:stale:${parser}:art`,
    );
  });

  test('english-conversion-tools/AC-18: a listed entry that still occurs in its file stays, with its class', async () => {
    const dir = repo({ [parser]: 'export const T = /^Toets:/;\n' }, [
      { literal: 'Toets:', file: parser, class: 'github' },
    ]);
    expect((await load()).regeneratedEntries(dir)).toEqual([{ literal: 'Toets:', file: parser, class: 'github' }]);
  });

  test('english-conversion-tools/AC-18: a misfiled entry moves to the parser file and not to a message-only file', async () => {
    const dir = repo(
      {
        [parser]: 'export const T = /^Toets:/;\n',
        [other]: "export const melding = 'Toets: ontbreekt';\n// Toets: in a comment\n",
        '.claude/hooks/mirror.mjs': "export const ok = (r) => r.startsWith('Toets:');\n",
      },
      [{ literal: 'Toets:', file: 'scripts/kit/gone.mjs', class: 'report' }],
    );
    const result = sorted((await load()).regeneratedEntries(dir));
    expect(result).toEqual(
      sorted([
        { literal: 'Toets:', file: parser, class: 'report' },
        { literal: 'Toets:', file: '.claude/hooks/mirror.mjs', class: 'report' },
      ]),
    );
    expect(result.some((entry) => entry.file === other)).toBe(false);
  });

  test('english-conversion-tools/AC-18: an entry held in no parser literal anywhere is dropped', async () => {
    const dir = repo({ [parser]: "export const melding = 'Toets: ontbreekt';\n" }, [
      { literal: 'Toets:', file: 'scripts/kit/gone.mjs', class: 'document' },
    ]);
    expect((await load()).regeneratedEntries(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a new flag gets class cli, a new literal the class of its file, else document', async () => {
    const dir = repo(
      {
        [parser]:
          "export const f = (a) => a.startsWith('--alle');\nexport const T = /^Toets:/;\nexport const G = /^voorstel/;\n",
        [other]: "export const g = (r) => r.endsWith('voorstel');\n",
      },
      [{ literal: 'Toets:', file: parser, class: 'github' }],
    );
    expect(sorted((await load()).regeneratedEntries(dir))).toEqual(
      sorted([
        { literal: 'Toets:', file: parser, class: 'github' },
        { literal: '--alle', file: parser, class: 'cli' },
        { literal: 'voorstel', file: parser, class: 'github' },
        { literal: 'voorstel', file: other, class: 'document' },
      ]),
    );
  });

  test('english-conversion-tools/AC-18: without a keyword file every Dutch literal is added as document', async () => {
    const dir = repo({ [parser]: 'export const T = /^Toets:/;\n' }, null);
    expect((await load()).regeneratedEntries(dir)).toEqual([{ literal: 'Toets:', file: parser, class: 'document' }]);
  });
});

describe('english-conversion-tools/AC-18: the CLI', () => {
  test('english-conversion-tools/AC-18: run alone it exits 1 and points to pnpm ratchet', () => {
    const result = spawnSync(process.execPath, [MODULE], { cwd: ROOT, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('✗ parser-keywords: run through pnpm ratchet (strict channel).');
  });

  test('english-conversion-tools/AC-18: --write writes the regenerated file in the working directory', () => {
    const dir = repo({ 'scripts/kit/parser.mjs': "export const f = (a) => a.startsWith('--alle');\n" }, []);
    const result = spawnSync(process.execPath, [MODULE, '--write'], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(path.join(dir, KEYWORDS), 'utf8'))).toEqual({
      version: 1,
      entries: [{ literal: '--alle', file: 'scripts/kit/parser.mjs', class: 'cli' }],
    });
  });

  test('english-conversion-tools/AC-18: --write creates .kit/ when the repo has none', () => {
    const dir = repo({ 'scripts/kit/parser.mjs': "export const f = (a) => a.startsWith('--alle');\n" }, null);
    expect(existsSync(path.join(dir, '.kit'))).toBe(false);
    const result = spawnSync(process.execPath, [MODULE, '--write'], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(path.join(dir, KEYWORDS), 'utf8'))).toEqual({
      version: 1,
      entries: [{ literal: '--alle', file: 'scripts/kit/parser.mjs', class: 'cli' }],
    });
  });
});
